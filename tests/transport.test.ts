import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { WebSocket } from 'ws';
import { spawn, type ChildProcess } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

// Transport-level smoke test. Runs the production server with no DB configured so
// it exercises HTTP routing, the SPA fallback, and WS framing on the JSON fallback
// path (never production data). PostgreSQL paths live in db.integration.test.ts
// and run when TEST_DATABASE_URL is provided.
function waitForHealth(base: string, timeoutMs = 20000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const attempt = () => {
      http
        .get(`${base}/api/health`, (res) => {
          res.resume();
          if (res.statusCode === 200) resolve();
          else if (Date.now() - start > timeoutMs) reject(new Error('health timeout'));
          else setTimeout(attempt, 250);
        })
        .on('error', () => {
          if (Date.now() - start > timeoutMs) reject(new Error('health timeout'));
          else setTimeout(attempt, 250);
        });
    };
    attempt();
  });
}

describe('Production server transport (JSON fallback, no DB)', () => {
  let proc: ChildProcess;
  let base: string;
  const port = 3900 + Math.floor(Math.random() * 500);
  const storePath = path.resolve(ROOT, 'data', 'local-store.json');
  const storeBackup = path.resolve(ROOT, 'data', 'local-store.json.testbak');

  beforeAll(async () => {
    const distDir = path.resolve(ROOT, 'dist');
    if (!fs.existsSync(path.join(distDir, 'index.html'))) {
      throw new Error('Run `npm run build` before the transport test.');
    }
    if (fs.existsSync(storePath)) fs.renameSync(storePath, storeBackup);
    process.env['NODE_ENV'] = 'production';
    process.env['PORT'] = String(port);
    process.env['LOCAL_AUTH_SECRET'] = 'test-secret';
    process.env['ALLOW_LOCAL_STORE_IN_PRODUCTION'] = 'true';
    process.env['SQL_HOST'] = '';
    process.env['DATABASE_URL'] = '';
    const tsxCli = path.resolve(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
    proc = spawn(process.execPath, [tsxCli, 'server.ts'], {
      cwd: ROOT,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    proc.stderr?.on('data', (d) => process.stderr.write(`[server] ${d}`));
    base = `http://localhost:${port}`;
    await waitForHealth(base);
  }, 40000);

  afterAll(async () => {
    proc?.kill('SIGTERM');
    if (fs.existsSync(storeBackup)) fs.renameSync(storeBackup, storePath);
    if (fs.existsSync(storePath)) fs.unlinkSync(storePath);
  });

  it('GET /api/health reports ok and postgres=false without a DB', async () => {
    const res = await fetch(`${base}/api/health`);
    const body = (await res.json()) as { ok: boolean; postgres: boolean };
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.postgres).toBe(false);
  });

  it('GET /api/health/db returns 503 when DB is not configured', async () => {
    const res = await fetch(`${base}/api/health/db`);
    expect(res.status).toBe(503);
  });

  it('serves the SPA shell for a client route', async () => {
    const res = await fetch(`${base}/freelancer`);
    expect(res.status).toBe(200);
    expect((await res.text()).toLowerCase()).toContain('briefready');
  });

  it('returns 401 for unauthenticated /api/auth/select-role', async () => {
    const res = await fetch(`${base}/api/auth/select-role`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role: 'customer' }),
    });
    expect(res.status).toBe(401);
  });

  it('accepts a WebSocket handshake on /ws and rejects a bad token with auth:error', async () => {
    const ws = new WebSocket(`ws://localhost:${port}/ws`);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('unexpected-response', (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
      ws.once('error', reject);
    });
    const msg = new Promise<any>((resolve) => {
      ws.once('message', (data) => resolve(JSON.parse(data.toString())));
    });
    ws.send(JSON.stringify({ type: 'auth', token: 'not-a-real-token' }));
    const payload = await msg;
    expect(payload.type).toBe('auth:error');
    ws.close();
  });

  it('assigns customer role, rejects duplicate role switch, and authenticates WebSocket', async () => {
    const loginRes = await fetch(`${base}/api/auth/local-login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'cust-test@example.com', fullName: 'Cust Test', role: 'customer' }),
    });
    expect(loginRes.status).toBe(200);
    const loginJson = (await loginRes.json()) as { token: string; user: { role: string } };
    expect(loginJson.user.role).toBe('customer');

    // Re-selecting same role succeeds
    const sameRoleRes = await fetch(`${base}/api/auth/select-role`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${loginJson.token}`,
      },
      body: JSON.stringify({ role: 'customer', fullName: 'Cust Test' }),
    });
    expect(sameRoleRes.status).toBe(200);

    // Switching to freelancer is rejected with 403
    const dupRoleRes = await fetch(`${base}/api/auth/select-role`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${loginJson.token}`,
      },
      body: JSON.stringify({ role: 'freelancer' }),
    });
    expect(dupRoleRes.status).toBe(403);

    // Authenticated WebSocket handshake succeeds with auth:ok
    const ws = new WebSocket(`ws://localhost:${port}/ws`);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    const authAck = new Promise<{ type: string; userId?: number }>((resolve) => {
      ws.once('message', (data) => resolve(JSON.parse(data.toString())));
    });
    ws.send(JSON.stringify({ type: 'auth', token: loginJson.token }));
    const ack = await authAck;
    expect(ack.type).toBe('auth:ok');
    expect(typeof ack.userId).toBe('number');
    ws.close();
  });

  it('assigns freelancer role on local-login and rejects invalid Bearer token', async () => {
    const loginRes = await fetch(`${base}/api/auth/local-login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'free-test@example.com', fullName: 'Free Test', role: 'freelancer' }),
    });
    expect(loginRes.status).toBe(200);
    const loginJson = (await loginRes.json()) as { user: { role: string } };
    expect(loginJson.user.role).toBe('freelancer');

    const badTokenRes = await fetch(`${base}/api/auth/select-role`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer invalid.jwt.token',
      },
      body: JSON.stringify({ role: 'customer' }),
    });
    expect(badTokenRes.status).toBe(401);
  });

  it('fails clearly in production when PostgreSQL is missing and local fallback is not allowed', async () => {
    const tsxCli = path.resolve(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
    const cleanEnv: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: 'production', PORT: '0' };
    delete cleanEnv['DATABASE_URL'];
    delete cleanEnv['SQL_HOST'];
    delete cleanEnv['ALLOW_LOCAL_STORE_IN_PRODUCTION'];

    const exitCode = await new Promise<number | null>((resolve) => {
      const child = spawn(process.execPath, [tsxCli, 'server.ts'], {
        cwd: ROOT,
        env: cleanEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      child.once('exit', (code) => resolve(code));
    });
    expect(exitCode).toBe(1);
  });
});