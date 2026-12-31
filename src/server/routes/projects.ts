import { Router } from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import crypto from 'crypto';
import { db } from '../../db/index.ts';
import {
  customerProfiles,
  freelancerProfiles,
  generatedPdfs,
  notifications,
  projectApplications,
  projectAttachments,
  projectRequirements,
  projects,
  recentlyViewedProjects,
  savedProjects,
  users,
  type ChatMessageEntry,
  type ProjectBriefData,
} from '../../db/schema.ts';
import { isAdminEmail, optionalAuth, requireAuth, requireRole, type AuthRequest } from '../../middleware/auth.ts';
import {
  generateOpeningConsultantGreeting,
  mergeBriefData,
  runConsultantTurn,
} from '../ai-consultant.ts';
import {
  buildProjectRequirementTxt,
  getWeboraRagStatus,
  searchWeboraKnowledge,
} from '../webora-rag.ts';
import {
  addLocalAttachment,
  addLocalNotification,
  addLocalPdf,
  createLocalProject,
  deleteLocalAttachment,
  deleteLocalProject,
  getLocalApplicationForUser,
  getLocalCustomerProfile,
  getLocalFreelancerProfile,
  getLocalPdfById,
  getLocalProject,
  getLocalRequirements,
  getLocalUserById,
  isPostgresConfigured,
  listLocalAllPublishedProjects,
  listLocalAttachments,
  listLocalPdfs,
  listLocalProjectsForCustomer,
  listLocalPublicProjects,
  listLocalRecentProjectIds,
  listLocalSavedProjectIds,
  recordLocalRecentView,
  toggleLocalSavedProject,
  updateLocalProject,
  upsertLocalRequirements,
} from '../local-store.ts';
import { calculateProjectMatch } from '../matching.ts';
import { generateProjectRequirementPdf } from '../pdf-generator.ts';
import { emitToUser } from '../ws.ts';

export const projectsRouter = Router();

const MAX_ATTACHMENT_DATA_LEN = 6_500_000;
const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
]);

function deriveProjectMetaFromBrief(brief: ProjectBriefData, fallbackTitle: string) {
  const skills = new Set<string>();
  const tech = new Set<string>();

  if (brief.features) {
    for (const f of brief.features) {
      const lower = f.toLowerCase();
      if (lower.includes('payment') || lower.includes('stripe') || lower.includes('checkout')) {
        skills.add('Payments Integration');
      }
      if (lower.includes('auth') || lower.includes('login')) skills.add('Authentication');
      if (lower.includes('dashboard') || lower.includes('admin')) skills.add('Dashboard UI');
      if (lower.includes('ai')) skills.add('AI Integration');
      if (lower.includes('seo')) skills.add('Technical SEO');
      if (lower.includes('cms') || lower.includes('content')) skills.add('CMS');
      if (lower.includes('chat') || lower.includes('real-time') || lower.includes('realtime')) {
        skills.add('Real-Time Messaging');
      }
      if (lower.includes('booking') || lower.includes('calendar')) skills.add('Booking Systems');
      if (lower.includes('search') || lower.includes('filter')) skills.add('Search & Filtering');
    }
  }
  if (brief.designStyle && brief.designStyle.length > 0) skills.add('UI/UX Design');
  if (brief.mobileResponsiveness) skills.add('Responsive Design');
  if (brief.websiteType) skills.add(brief.websiteType);

  if (brief.preferredFrontend && !brief.preferredFrontend.toLowerCase().includes('recommend')) {
    tech.add(brief.preferredFrontend);
  }
  if (brief.preferredBackend && !brief.preferredBackend.toLowerCase().includes('recommend')) {
    tech.add(brief.preferredBackend);
  }
  if (brief.databasePreference && !brief.databasePreference.toLowerCase().includes('recommend')) {
    tech.add(brief.databasePreference);
  }

  let budgetLabel = brief.budgetLabel ?? '';
  if (!budgetLabel && (brief.budgetMin || brief.budgetMax)) {
    if (brief.budgetMin && brief.budgetMax) {
      budgetLabel = `$${brief.budgetMin.toLocaleString()} – $${brief.budgetMax.toLocaleString()}`;
    } else if (brief.budgetMax) {
      budgetLabel = `Up to $${brief.budgetMax.toLocaleString()}`;
    } else if (brief.budgetMin) {
      budgetLabel = `From $${brief.budgetMin.toLocaleString()}`;
    }
  }

  return {
    title: brief.projectName?.trim() || fallbackTitle,
    summary:
      brief.businessPurpose?.trim() ||
      brief.problemSolved?.trim() ||
      brief.customWebsiteDescription?.trim() ||
      '',
    businessCategory: brief.industry?.trim() || undefined,
    websiteType: brief.websiteType?.trim() || undefined,
    budgetMin: typeof brief.budgetMin === 'number' ? brief.budgetMin : undefined,
    budgetMax: typeof brief.budgetMax === 'number' ? brief.budgetMax : undefined,
    budgetLabel: budgetLabel || undefined,
    deliveryTimeline: brief.deliveryTimeline?.trim() || brief.preferredDeliveryDate?.trim() || undefined,
    urgency: brief.urgency?.trim() || undefined,
    designAtmosphere:
      brief.designStyle && brief.designStyle.length > 0
        ? brief.designStyle.slice(0, 2).join(' · ')
        : undefined,
    colorMode: brief.colorMode || undefined,
    primaryColor: brief.primaryColor || undefined,
    secondaryColor: brief.secondaryColor || undefined,
    requiredSkills: skills.size > 0 ? Array.from(skills) : undefined,
    preferredTechStack: tech.size > 0 ? Array.from(tech) : undefined,
  };
}

// Public landing page preview: returns REAL published projects only (never fake rows)
projectsRouter.get('/public/projects', async (_req, res) => {
  if (!isPostgresConfigured()) {
    res.json(listLocalPublicProjects());
    return;
  }
  try {
    const rows = await db
      .select({
        id: projects.id,
        title: projects.title,
        summary: projects.summary,
        businessCategory: projects.businessCategory,
        websiteType: projects.websiteType,
        budgetLabel: projects.budgetLabel,
        deliveryTimeline: projects.deliveryTimeline,
        requiredSkills: projects.requiredSkills,
        preferredTechStack: projects.preferredTechStack,
        designAtmosphere: projects.designAtmosphere,
        publishedAt: projects.publishedAt,
      })
      .from(projects)
      .where(and(eq(projects.status, 'published'), eq(projects.visibility, 'public')))
      .orderBy(desc(projects.publishedAt))
      .limit(6);

    const [{ totalPublished }] = await db
      .select({ totalPublished: sql<number>`count(*)::int` })
      .from(projects)
      .where(and(eq(projects.status, 'published'), eq(projects.visibility, 'public')));

    const [{ totalFreelancers }] = await db
      .select({ totalFreelancers: sql<number>`count(*)::int` })
      .from(freelancerProfiles);

    res.json({
      projects: rows,
      stats: {
        publishedProjects: totalPublished,
        registeredFreelancers: totalFreelancers,
      },
    });
  } catch (error) {
    console.error('GET /api/public/projects failed:', error);
    res.status(500).json({ error: 'Unable to load published projects.' });
  }
});

// List customer's own projects
projectsRouter.get('/projects', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    if (!isPostgresConfigured()) {
      res.json({ projects: listLocalProjectsForCustomer(user.id) });
      return;
    }
    const rows = await db
      .select()
      .from(projects)
      .where(eq(projects.customerUserId, user.id))
      .orderBy(desc(projects.updatedAt));

    if (rows.length === 0) {
      res.json({ projects: [] });
      return;
    }

    const projectIds = rows.map((p) => p.id);
    const pdfRows = await db
      .select({
        id: generatedPdfs.id,
        projectId: generatedPdfs.projectId,
        version: generatedPdfs.version,
        fileName: generatedPdfs.fileName,
        createdAt: generatedPdfs.createdAt,
      })
      .from(generatedPdfs)
      .where(inArray(generatedPdfs.projectId, projectIds))
      .orderBy(desc(generatedPdfs.version));

    const appCounts = await db
      .select({
        projectId: projectApplications.projectId,
        count: sql<number>`count(*)::int`,
      })
      .from(projectApplications)
      .where(inArray(projectApplications.projectId, projectIds))
      .groupBy(projectApplications.projectId);

    const countMap = new Map(appCounts.map((c) => [c.projectId, c.count]));
    const latestPdfMap = new Map<number, (typeof pdfRows)[number]>();
    for (const pdf of pdfRows) {
      if (!latestPdfMap.has(pdf.projectId)) latestPdfMap.set(pdf.projectId, pdf);
    }

    res.json({
      projects: rows.map((p) => ({
        ...p,
        applicationCount: countMap.get(p.id) ?? 0,
        latestPdf: latestPdfMap.get(p.id) ?? null,
      })),
    });
  } catch (error) {
    console.error('GET /api/projects failed:', error);
    res.status(500).json({ error: 'Unable to load your projects.' });
  }
});

// Create a new project & initialize AI consultant row
projectsRouter.post('/projects', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      title: z.string().trim().min(2).max(160),
      websiteType: z.string().trim().max(100).optional().default('Business Website'),
      businessCategory: z.string().trim().max(100).optional().default('General'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a project title (at least 2 characters).' });
      return;
    }

    const user = req.dbUser!;
    if (!isPostgresConfigured()) {
      const created = createLocalProject({
        customerUserId: user.id,
        title: parsed.data.title,
        websiteType: parsed.data.websiteType,
        businessCategory: parsed.data.businessCategory,
      });
      res.status(201).json({ project: created });
      return;
    }
    const [created] = await db
      .insert(projects)
      .values({
        customerUserId: user.id,
        title: parsed.data.title,
        websiteType: parsed.data.websiteType,
        businessCategory: parsed.data.businessCategory,
        status: 'interviewing',
        interviewProgress: 0,
      })
      .returning();

    await db.insert(projectRequirements).values({
      projectId: created.id,
      data: {
        projectName: parsed.data.title,
        websiteType: parsed.data.websiteType,
        industry: parsed.data.businessCategory,
      },
      aiConversation: [],
      completedSections: [],
    });

    res.status(201).json({ project: created });
  } catch (error) {
    console.error('POST /api/projects failed:', error);
    res.status(500).json({ error: 'Unable to create project.' });
  }
});

// Get full project details (RBAC-checked, private customer contact hidden unless unlocked)
projectsRouter.get('/projects/:id', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params['id']);
    if (!Number.isInteger(projectId) || projectId <= 0) {
      res.status(400).json({ error: 'Invalid project ID.' });
      return;
    }

    if (!isPostgresConfigured()) {
      const project = getLocalProject(projectId);
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const viewer = req.dbUser;
      const isOwner = viewer?.id === project.customerUserId;
      const isAdmin = viewer ? viewer.role === 'admin' || isAdminEmail(viewer.email) : false;
      const isPublishedPublic = project.status === 'published' && project.visibility !== 'private';
      if (!isOwner && !isAdmin && !isPublishedPublic) {
        res.status(403).json({ error: 'You do not have permission to view this project.' });
        return;
      }
      const requirements = getLocalRequirements(projectId);
      const attachments = listLocalAttachments(projectId);
      const pdfs = listLocalPdfs(projectId);
      const ownerProfile = getLocalCustomerProfile(project.customerUserId);
      const ownerUser = getLocalUserById(project.customerUserId);

      let viewerApplication = null;
      let isSaved = false;
      let matchInfo = null;
      let contactUnlocked = isOwner || isAdmin || (Boolean(viewer) && isPublishedPublic);

      if (viewer && !isOwner) {
        const appRow = getLocalApplicationForUser(projectId, viewer.id);
        if (appRow) {
          viewerApplication = appRow;
          if (appRow.contactUnlocked || appRow.status === 'shortlisted' || appRow.status === 'accepted') {
            contactUnlocked = true;
          }
        }
        isSaved = listLocalSavedProjectIds(viewer.id).has(projectId);
        const fProfile = getLocalFreelancerProfile(viewer.id);
        if (fProfile) {
          matchInfo = calculateProjectMatch(project, fProfile);
        }
        recordLocalRecentView(viewer.id, projectId);
      }

      res.json({
        project,
        requirements: isOwner || isAdmin
          ? requirements ?? null
          : requirements
            ? {
                data: requirements.data,
                completedSections: requirements.completedSections,
                updatedAt: requirements.updatedAt,
              }
            : null,
        attachments,
        pdfs,
        customer: {
          displayName: contactUnlocked
            ? ownerProfile?.fullName || ownerUser?.displayName || 'Project Owner'
            : ownerProfile?.companyName || 'Verified Client',
          companyName: ownerProfile?.companyName || '',
          industry: ownerProfile?.industry || project.businessCategory,
          location: ownerProfile?.location || '',
          contactUnlocked,
          email: contactUnlocked ? ownerUser?.email || '' : null,
          phone: contactUnlocked ? ownerProfile?.phone || '' : null,
          websiteUrl: contactUnlocked ? ownerProfile?.websiteUrl || '' : null,
        },
        viewerApplication,
        isSaved,
        match: matchInfo,
        isOwner,
      });
      return;
    }

    const [project] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);

    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const viewer = req.dbUser;
    const isOwner = viewer?.id === project.customerUserId;
    const isAdmin = viewer ? viewer.role === 'admin' || isAdminEmail(viewer.email) : false;

    if (!isOwner && !isAdmin && (project.status !== 'published' || project.visibility === 'private')) {
      res.status(403).json({ error: 'You do not have permission to view this project.' });
      return;
    }

    const [requirements] = await db
      .select()
      .from(projectRequirements)
      .where(eq(projectRequirements.projectId, projectId))
      .limit(1);

    const attachments = await db
      .select()
      .from(projectAttachments)
      .where(eq(projectAttachments.projectId, projectId))
      .orderBy(desc(projectAttachments.createdAt));

    const pdfs = await db
      .select({
        id: generatedPdfs.id,
        projectId: generatedPdfs.projectId,
        version: generatedPdfs.version,
        fileName: generatedPdfs.fileName,
        title: generatedPdfs.title,
        summaryNote: generatedPdfs.summaryNote,
        sizeBytes: generatedPdfs.sizeBytes,
        createdAt: generatedPdfs.createdAt,
      })
      .from(generatedPdfs)
      .where(eq(generatedPdfs.projectId, projectId))
      .orderBy(desc(generatedPdfs.version));

    const [ownerProfile] = await db
      .select()
      .from(customerProfiles)
      .where(eq(customerProfiles.userId, project.customerUserId))
      .limit(1);
    const [ownerUser] = await db
      .select({ email: users.email, displayName: users.displayName })
      .from(users)
      .where(eq(users.id, project.customerUserId))
      .limit(1);

    let viewerApplication = null;
    let isSaved = false;
    let matchInfo = null;
    const isPublishedPublic = project.status === 'published' && project.visibility !== 'private';
    let contactUnlocked = isOwner || isAdmin || (Boolean(viewer) && isPublishedPublic);

    if (viewer && !isOwner) {
      const [appRow] = await db
        .select()
        .from(projectApplications)
        .where(
          and(
            eq(projectApplications.projectId, projectId),
            eq(projectApplications.freelancerUserId, viewer.id),
          ),
        )
        .limit(1);
      if (appRow) {
        viewerApplication = appRow;
        if (
          appRow.contactUnlocked ||
          appRow.status === 'shortlisted' ||
          appRow.status === 'accepted'
        ) {
          contactUnlocked = true;
        }
      }

      const [savedRow] = await db
        .select()
        .from(savedProjects)
        .where(and(eq(savedProjects.userId, viewer.id), eq(savedProjects.projectId, projectId)))
        .limit(1);
      isSaved = Boolean(savedRow);

      const [fProfile] = await db
        .select()
        .from(freelancerProfiles)
        .where(eq(freelancerProfiles.userId, viewer.id))
        .limit(1);
      if (fProfile) {
        matchInfo = calculateProjectMatch(project, fProfile);
      }

      // Record recently viewed
      await db
        .insert(recentlyViewedProjects)
        .values({
          userId: viewer.id,
          projectId,
          viewedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [recentlyViewedProjects.userId, recentlyViewedProjects.projectId],
          set: { viewedAt: new Date() },
        });
    }

    res.json({
      project,
      requirements: isOwner || isAdmin
        ? requirements ?? null
        : requirements
          ? {
              data: requirements.data,
              completedSections: requirements.completedSections,
              updatedAt: requirements.updatedAt,
            }
          : null,
      attachments,
      pdfs,
      customer: {
        displayName: contactUnlocked
          ? ownerProfile?.fullName || ownerUser?.displayName || 'Project Owner'
          : ownerProfile?.companyName || 'Verified Client',
        companyName: ownerProfile?.companyName || '',
        industry: ownerProfile?.industry || project.businessCategory,
        location: ownerProfile?.location || '',
        contactUnlocked,
        email: contactUnlocked ? ownerUser?.email || '' : null,
        phone: contactUnlocked ? ownerProfile?.phone || '' : null,
        websiteUrl: contactUnlocked ? ownerProfile?.websiteUrl || '' : null,
      },
      viewerApplication,
      isSaved,
      match: matchInfo,
      isOwner,
    });
  } catch (error) {
    console.error('GET /api/projects/:id failed:', error);
    res.status(500).json({ error: 'Unable to load project details.' });
  }
});

// Webora RAG AI model status & knowledge base summary
projectsRouter.get('/webora/status', (_req, res) => {
  res.json(getWeboraRagStatus());
});

// Query Webora RAG knowledge base directly for project suggestions
projectsRouter.post('/projects/:id/webora/query', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      query: z.string().trim().min(1).max(500),
      topK: z.number().int().min(1).max(20).optional().default(8),
      datasets: z.array(z.string().trim().max(60)).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a search query.' });
      return;
    }
    const results = searchWeboraKnowledge(parsed.data.query, {
      topK: parsed.data.topK,
      datasets: parsed.data.datasets,
    });
    res.json({ query: parsed.data.query, results, status: getWeboraRagStatus() });
  } catch (error) {
    console.error('POST /api/projects/:id/webora/query failed:', error);
    res.status(500).json({ error: 'Unable to query Webora RAG knowledge base.' });
  }
});

// Generate and download/preview structured .TXT Project Requirement Document
projectsRouter.get('/projects/:id/txt', requireAuth, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params['id']);
    if (!Number.isInteger(projectId) || projectId <= 0) {
      res.status(400).json({ error: 'Invalid project ID.' });
      return;
    }

    if (!isPostgresConfigured()) {
      const project = getLocalProject(projectId);
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const viewer = req.dbUser!;
      const isOwner = viewer.id === project.customerUserId;
      const isAdmin = viewer.role === 'admin' || isAdminEmail(viewer.email);
      if (!isOwner && !isAdmin && (project.status !== 'published' || project.visibility === 'private')) {
        res.status(403).json({ error: 'You do not have permission to download this document.' });
        return;
      }
      const reqRow = getLocalRequirements(projectId);
      const localAtts = listLocalAttachments(projectId);
      const txtContent = buildProjectRequirementTxt({
        projectId: project.id,
        projectTitle: project.title,
        websiteType: project.websiteType,
        industry: project.businessCategory,
        brief: reqRow?.data ?? {},
        completedSections: reqRow?.completedSections ?? [],
        conversation: reqRow?.aiConversation ?? [],
        attachmentNames: localAtts.map((a) => `${a.fileName} (${a.category})`),
        progressPercent: project.interviewProgress,
      });
      const slug =
        (project.title || 'project')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 48) || 'project';
      const fileName = `${slug}-requirements.txt`;
      const isInline = req.query['inline'] === '1';
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `${isInline ? 'inline' : 'attachment'}; filename="${fileName}"`,
      );
      res.send(txtContent);
      return;
    }

    const [project] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);

    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const viewer = req.dbUser!;
    const isOwner = viewer.id === project.customerUserId;
    const isAdmin = viewer.role === 'admin' || isAdminEmail(viewer.email);
    if (!isOwner && !isAdmin && (project.status !== 'published' || project.visibility === 'private')) {
      res.status(403).json({ error: 'You do not have permission to download this document.' });
      return;
    }

    const [reqRow] = await db
      .select()
      .from(projectRequirements)
      .where(eq(projectRequirements.projectId, projectId))
      .limit(1);

    const attachments = await db
      .select({ fileName: projectAttachments.fileName, category: projectAttachments.category })
      .from(projectAttachments)
      .where(eq(projectAttachments.projectId, projectId));

    const txtContent = buildProjectRequirementTxt({
      projectId: project.id,
      projectTitle: project.title,
      websiteType: project.websiteType,
      industry: project.businessCategory,
      brief: reqRow?.data ?? {},
      completedSections: reqRow?.completedSections ?? [],
      conversation: reqRow?.aiConversation ?? [],
      attachmentNames: attachments.map((a) => `${a.fileName} (${a.category})`),
      progressPercent: project.interviewProgress,
    });

    const slug = (project.title || 'project')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'project';
    const fileName = `${slug}-requirements.txt`;
    const isInline = req.query['inline'] === '1';

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `${isInline ? 'inline' : 'attachment'}; filename="${fileName}"`,
    );
    res.send(txtContent);
  } catch (error) {
    console.error('GET /api/projects/:id/txt failed:', error);
    res.status(500).json({ error: 'Unable to generate TXT requirement document.' });
  }
});

// Start AI Consultant session (generates opening message from Webora RAG AI)
projectsRouter.post('/projects/:id/consultant/start', requireAuth, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params['id']);
    if (!isPostgresConfigured()) {
      const project = getLocalProject(projectId);
      if (!project || project.customerUserId !== req.dbUser!.id) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const reqRow = getLocalRequirements(projectId);
      if (reqRow && reqRow.aiConversation.length > 0) {
        res.json({
          conversation: reqRow.aiConversation,
          data: reqRow.data,
          completedSections: reqRow.completedSections,
          progress: project.interviewProgress,
          weboraStatus: getWeboraRagStatus(),
        });
        return;
      }
      const opening = await generateOpeningConsultantGreeting(project.title, project.websiteType);
      const assistantMsg: ChatMessageEntry = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: opening.reply,
        timestamp: new Date().toISOString(),
        category: opening.activeSection,
        suggestedOptions: opening.suggestedOptions,
        ragReferences: opening.ragReferences,
      };
      const nextData = mergeBriefData(reqRow?.data ?? {}, opening.briefUpdates);
      const conversation = [assistantMsg];
      upsertLocalRequirements(projectId, {
        data: nextData,
        aiConversation: conversation,
        completedSections: opening.completedSections,
      });
      updateLocalProject(projectId, { interviewProgress: opening.progressPercent });
      res.json({
        conversation,
        data: nextData,
        completedSections: opening.completedSections,
        progress: opening.progressPercent,
        activeSection: opening.activeSection,
        readyForConfirmation: false,
        weboraStatus: getWeboraRagStatus(),
      });
      return;
    }
    const [project] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.customerUserId, req.dbUser!.id)))
      .limit(1);

    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const [reqRow] = await db
      .select()
      .from(projectRequirements)
      .where(eq(projectRequirements.projectId, projectId))
      .limit(1);

    if (reqRow && reqRow.aiConversation.length > 0) {
      res.json({
        conversation: reqRow.aiConversation,
        data: reqRow.data,
        completedSections: reqRow.completedSections,
        progress: project.interviewProgress,
      });
      return;
    }

    const opening = await generateOpeningConsultantGreeting(project.title, project.websiteType);
    const assistantMsg: ChatMessageEntry = {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: opening.reply,
      timestamp: new Date().toISOString(),
      category: opening.activeSection,
      suggestedOptions: opening.suggestedOptions,
      ragReferences: opening.ragReferences,
    };

    const nextData = mergeBriefData(reqRow?.data ?? {}, opening.briefUpdates);
    const conversation = [assistantMsg];

    await db
      .insert(projectRequirements)
      .values({
        projectId,
        data: nextData,
        aiConversation: conversation,
        completedSections: opening.completedSections,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: projectRequirements.projectId,
        set: {
          data: nextData,
          aiConversation: conversation,
          completedSections: opening.completedSections,
          updatedAt: new Date(),
        },
      });

    await db
      .update(projects)
      .set({
        interviewProgress: opening.progressPercent,
        updatedAt: new Date(),
      })
      .where(eq(projects.id, projectId));

    res.json({
      conversation,
      data: nextData,
      completedSections: opening.completedSections,
      progress: opening.progressPercent,
      activeSection: opening.activeSection,
      readyForConfirmation: false,
      weboraStatus: getWeboraRagStatus(),
    });
  } catch (error) {
    console.error('POST /api/projects/:id/consultant/start failed:', error);
    const msg =
      error instanceof Error ? error.message : 'Unable to start AI consultant interview.';
    res.status(502).json({ error: msg });
  }
});

// Send message to AI Consultant
projectsRouter.post('/projects/:id/consultant/message', requireAuth, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params['id']);
    const schema = z.object({
      message: z.string().trim().min(1).max(4000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a message.' });
      return;
    }

    if (!isPostgresConfigured()) {
      const project = getLocalProject(projectId);
      if (!project || project.customerUserId !== req.dbUser!.id) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const reqRow = getLocalRequirements(projectId);
      const localAtts = listLocalAttachments(projectId);
      const existingBrief = reqRow?.data ?? {};
      const existingHistory = reqRow?.aiConversation ?? [];
      const turn = await runConsultantTurn({
        userMessage: parsed.data.message,
        currentBrief: existingBrief,
        history: existingHistory,
        attachmentNames: localAtts.map((a) => `${a.fileName} (${a.category})`),
      });
      const userMsg: ChatMessageEntry = {
        id: crypto.randomUUID(),
        role: 'user',
        content: parsed.data.message,
        timestamp: new Date().toISOString(),
      };
      const assistantMsg: ChatMessageEntry = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: turn.reply,
        timestamp: new Date().toISOString(),
        category: turn.activeSection,
        suggestedOptions: turn.suggestedOptions,
        ragReferences: turn.ragReferences,
      };
      const mergedBrief = mergeBriefData(existingBrief, {
        ...turn.briefUpdates,
        openConflicts: turn.conflictsDetected.length > 0 ? turn.conflictsDetected : existingBrief.openConflicts,
        recommendations:
          turn.recommendations.length > 0
            ? Array.from(new Set([...(existingBrief.recommendations ?? []), ...turn.recommendations]))
            : existingBrief.recommendations,
      });
      const nextHistory = [...existingHistory, userMsg, assistantMsg];
      const nextCompletedSections = Array.from(
        new Set([...(reqRow?.completedSections ?? []), ...turn.completedSections]),
      );
      upsertLocalRequirements(projectId, {
        data: mergedBrief,
        aiConversation: nextHistory,
        completedSections: nextCompletedSections,
        previousInteractionId: turn.interactionId,
      });
      const meta = deriveProjectMetaFromBrief(mergedBrief, project.title);
      const nextProgress = Math.max(project.interviewProgress, turn.progressPercent);
      updateLocalProject(projectId, {
        title: meta.title,
        summary: meta.summary || project.summary,
        businessCategory: meta.businessCategory ?? project.businessCategory,
        websiteType: meta.websiteType ?? project.websiteType,
        budgetMin: meta.budgetMin ?? project.budgetMin,
        budgetMax: meta.budgetMax ?? project.budgetMax,
        budgetLabel: meta.budgetLabel ?? project.budgetLabel,
        deliveryTimeline: meta.deliveryTimeline ?? project.deliveryTimeline,
        urgency: meta.urgency ?? project.urgency,
        designAtmosphere: meta.designAtmosphere ?? project.designAtmosphere,
        colorMode: meta.colorMode ?? project.colorMode,
        primaryColor: meta.primaryColor ?? project.primaryColor,
        secondaryColor: meta.secondaryColor ?? project.secondaryColor,
        requiredSkills: meta.requiredSkills ?? project.requiredSkills,
        preferredTechStack: meta.preferredTechStack ?? project.preferredTechStack,
        interviewProgress: nextProgress,
        interviewComplete: turn.readyForConfirmation || Boolean(mergedBrief.confirmedByCustomer),
      });
      res.json({
        conversation: nextHistory,
        data: mergedBrief,
        completedSections: nextCompletedSections,
        progress: nextProgress,
        activeSection: turn.activeSection,
        readyForConfirmation: turn.readyForConfirmation,
        conflictsDetected: turn.conflictsDetected,
        recommendations: turn.recommendations,
        ragReferences: turn.ragReferences,
        llmProvider: turn.llmProvider,
        llmModel: turn.llmModel,
      });
      return;
    }

    const [project] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.customerUserId, req.dbUser!.id)))
      .limit(1);

    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const [reqRow] = await db
      .select()
      .from(projectRequirements)
      .where(eq(projectRequirements.projectId, projectId))
      .limit(1);

    const attachments = await db
      .select({ fileName: projectAttachments.fileName, category: projectAttachments.category })
      .from(projectAttachments)
      .where(eq(projectAttachments.projectId, projectId));

    const existingBrief = reqRow?.data ?? {};
    const existingHistory = reqRow?.aiConversation ?? [];

    const turn = await runConsultantTurn({
      userMessage: parsed.data.message,
      currentBrief: existingBrief,
      history: existingHistory,
      attachmentNames: attachments.map((a) => `${a.fileName} (${a.category})`),
    });

    const userMsg: ChatMessageEntry = {
      id: crypto.randomUUID(),
      role: 'user',
      content: parsed.data.message,
      timestamp: new Date().toISOString(),
    };

    const assistantMsg: ChatMessageEntry = {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: turn.reply,
      timestamp: new Date().toISOString(),
      category: turn.activeSection,
      suggestedOptions: turn.suggestedOptions,
      ragReferences: turn.ragReferences,
    };

    const mergedBrief = mergeBriefData(existingBrief, {
      ...turn.briefUpdates,
      openConflicts: turn.conflictsDetected.length > 0 ? turn.conflictsDetected : existingBrief.openConflicts,
      recommendations:
        turn.recommendations.length > 0
          ? Array.from(new Set([...(existingBrief.recommendations ?? []), ...turn.recommendations]))
          : existingBrief.recommendations,
    });

    const nextHistory = [...existingHistory, userMsg, assistantMsg];
    const nextCompletedSections = Array.from(
      new Set([...(reqRow?.completedSections ?? []), ...turn.completedSections]),
    );

    await db
      .insert(projectRequirements)
      .values({
        projectId,
        data: mergedBrief,
        aiConversation: nextHistory,
        completedSections: nextCompletedSections,
        previousInteractionId: turn.interactionId,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: projectRequirements.projectId,
        set: {
          data: mergedBrief,
          aiConversation: nextHistory,
          completedSections: nextCompletedSections,
          previousInteractionId: turn.interactionId,
          updatedAt: new Date(),
        },
      });

    const meta = deriveProjectMetaFromBrief(mergedBrief, project.title);
    await db
      .update(projects)
      .set({
        title: meta.title,
        summary: meta.summary || project.summary,
        businessCategory: meta.businessCategory ?? project.businessCategory,
        websiteType: meta.websiteType ?? project.websiteType,
        budgetMin: meta.budgetMin ?? project.budgetMin,
        budgetMax: meta.budgetMax ?? project.budgetMax,
        budgetLabel: meta.budgetLabel ?? project.budgetLabel,
        deliveryTimeline: meta.deliveryTimeline ?? project.deliveryTimeline,
        urgency: meta.urgency ?? project.urgency,
        designAtmosphere: meta.designAtmosphere ?? project.designAtmosphere,
        colorMode: meta.colorMode ?? project.colorMode,
        primaryColor: meta.primaryColor ?? project.primaryColor,
        secondaryColor: meta.secondaryColor ?? project.secondaryColor,
        requiredSkills: meta.requiredSkills ?? project.requiredSkills,
        preferredTechStack: meta.preferredTechStack ?? project.preferredTechStack,
        interviewProgress: Math.max(project.interviewProgress, turn.progressPercent),
        interviewComplete: turn.readyForConfirmation || Boolean(mergedBrief.confirmedByCustomer),
        updatedAt: new Date(),
      })
      .where(eq(projects.id, projectId));

    res.json({
      conversation: nextHistory,
      data: mergedBrief,
      completedSections: nextCompletedSections,
      progress: Math.max(project.interviewProgress, turn.progressPercent),
      activeSection: turn.activeSection,
      readyForConfirmation: turn.readyForConfirmation,
      conflictsDetected: turn.conflictsDetected,
      recommendations: turn.recommendations,
      ragReferences: turn.ragReferences,
      llmProvider: turn.llmProvider,
      llmModel: turn.llmModel,
    });
  } catch (error) {
    console.error('POST /api/projects/:id/consultant/message failed:', error);
    const msg =
      error instanceof Error ? error.message : 'Unable to process AI consultant turn.';
    res.status(502).json({ error: msg });
  }
});

// Direct edit of structured brief fields (lets customers edit previous answers anytime)
projectsRouter.put('/projects/:id/requirements', requireAuth, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params['id']);
    if (!isPostgresConfigured()) {
      const project = getLocalProject(projectId);
      if (!project || project.customerUserId !== req.dbUser!.id) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const bodySchema = z.object({
        data: z.record(z.string(), z.unknown()),
        requiredSkills: z.array(z.string().trim().max(80)).max(25).optional(),
        preferredTechStack: z.array(z.string().trim().max(80)).max(25).optional(),
      });
      const parsed = bodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid project requirements payload.' });
        return;
      }
      const reqRow = getLocalRequirements(projectId);
      const updatedData = { ...(reqRow?.data ?? {}), ...(parsed.data.data as ProjectBriefData) };
      upsertLocalRequirements(projectId, { data: updatedData });
      const meta = deriveProjectMetaFromBrief(updatedData, project.title);
      const updatedProject = updateLocalProject(projectId, {
        title: meta.title,
        summary: meta.summary || project.summary,
        businessCategory: meta.businessCategory ?? project.businessCategory,
        websiteType: meta.websiteType ?? project.websiteType,
        budgetMin: meta.budgetMin ?? project.budgetMin,
        budgetMax: meta.budgetMax ?? project.budgetMax,
        budgetLabel: meta.budgetLabel ?? project.budgetLabel,
        deliveryTimeline: meta.deliveryTimeline ?? project.deliveryTimeline,
        urgency: meta.urgency ?? project.urgency,
        designAtmosphere: meta.designAtmosphere ?? project.designAtmosphere,
        colorMode: meta.colorMode ?? project.colorMode,
        primaryColor: meta.primaryColor ?? project.primaryColor,
        secondaryColor: meta.secondaryColor ?? project.secondaryColor,
        requiredSkills: parsed.data.requiredSkills ?? meta.requiredSkills ?? project.requiredSkills,
        preferredTechStack:
          parsed.data.preferredTechStack ?? meta.preferredTechStack ?? project.preferredTechStack,
      });
      res.json({ project: updatedProject, data: updatedData });
      return;
    }
    const [project] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.customerUserId, req.dbUser!.id)))
      .limit(1);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const bodySchema = z.object({
      data: z.record(z.string(), z.unknown()),
      requiredSkills: z.array(z.string().trim().max(80)).max(25).optional(),
      preferredTechStack: z.array(z.string().trim().max(80)).max(25).optional(),
    });
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid project requirements payload.' });
      return;
    }

    const [reqRow] = await db
      .select()
      .from(projectRequirements)
      .where(eq(projectRequirements.projectId, projectId))
      .limit(1);

    const updatedData = { ...(reqRow?.data ?? {}), ...(parsed.data.data as ProjectBriefData) };

    await db
      .insert(projectRequirements)
      .values({
        projectId,
        data: updatedData,
        aiConversation: reqRow?.aiConversation ?? [],
        completedSections: reqRow?.completedSections ?? [],
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: projectRequirements.projectId,
        set: {
          data: updatedData,
          updatedAt: new Date(),
        },
      });

    const meta = deriveProjectMetaFromBrief(updatedData, project.title);
    const [updatedProject] = await db
      .update(projects)
      .set({
        title: meta.title,
        summary: meta.summary || project.summary,
        businessCategory: meta.businessCategory ?? project.businessCategory,
        websiteType: meta.websiteType ?? project.websiteType,
        budgetMin: meta.budgetMin ?? project.budgetMin,
        budgetMax: meta.budgetMax ?? project.budgetMax,
        budgetLabel: meta.budgetLabel ?? project.budgetLabel,
        deliveryTimeline: meta.deliveryTimeline ?? project.deliveryTimeline,
        urgency: meta.urgency ?? project.urgency,
        designAtmosphere: meta.designAtmosphere ?? project.designAtmosphere,
        colorMode: meta.colorMode ?? project.colorMode,
        primaryColor: meta.primaryColor ?? project.primaryColor,
        secondaryColor: meta.secondaryColor ?? project.secondaryColor,
        requiredSkills: parsed.data.requiredSkills ?? meta.requiredSkills ?? project.requiredSkills,
        preferredTechStack:
          parsed.data.preferredTechStack ?? meta.preferredTechStack ?? project.preferredTechStack,
        updatedAt: new Date(),
      })
      .where(eq(projects.id, projectId))
      .returning();

    res.json({ project: updatedProject, data: updatedData });
  } catch (error) {
    console.error('PUT /api/projects/:id/requirements failed:', error);
    res.status(500).json({ error: 'Unable to save project requirements.' });
  }
});

// Upload reference attachment (logo, screenshot, reference, document)
projectsRouter.post('/projects/:id/attachments', requireAuth, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params['id']);
    if (!isPostgresConfigured()) {
      const project = getLocalProject(projectId);
      if (!project || project.customerUserId !== req.dbUser!.id) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const schema = z.object({
        fileName: z.string().trim().min(1).max(200),
        mimeType: z.string().trim(),
        category: z.enum(['logo', 'reference', 'screenshot', 'document']).default('reference'),
        dataUrl: z.string().min(10),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Please select a valid file.' });
        return;
      }
      if (!ALLOWED_MIME_TYPES.has(parsed.data.mimeType)) {
        res.status(400).json({ error: 'Only PNG, JPEG, WebP images and PDF files are supported.' });
        return;
      }
      if (
        parsed.data.dataUrl.length > MAX_ATTACHMENT_DATA_LEN ||
        !parsed.data.dataUrl.startsWith(`data:${parsed.data.mimeType};base64,`)
      ) {
        res.status(400).json({ error: 'File must be under 4.5 MB and match its declared file type.' });
        return;
      }
      const approxBytes = Math.round((parsed.data.dataUrl.split(',')[1]?.length ?? 0) * 0.75);
      const attachment = addLocalAttachment({
        projectId,
        uploadedByUserId: req.dbUser!.id,
        fileName: parsed.data.fileName,
        mimeType: parsed.data.mimeType,
        category: parsed.data.category,
        sizeBytes: approxBytes,
        dataUrl: parsed.data.dataUrl,
      });
      res.status(201).json({ attachment });
      return;
    }
    const [project] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.customerUserId, req.dbUser!.id)))
      .limit(1);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const schema = z.object({
      fileName: z.string().trim().min(1).max(200),
      mimeType: z.string().trim(),
      category: z.enum(['logo', 'reference', 'screenshot', 'document']).default('reference'),
      dataUrl: z.string().min(10),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please select a valid file.' });
      return;
    }
    if (!ALLOWED_MIME_TYPES.has(parsed.data.mimeType)) {
      res.status(400).json({ error: 'Only PNG, JPEG, WebP images and PDF files are supported.' });
      return;
    }
    if (
      parsed.data.dataUrl.length > MAX_ATTACHMENT_DATA_LEN ||
      !parsed.data.dataUrl.startsWith(`data:${parsed.data.mimeType};base64,`)
    ) {
      res.status(400).json({ error: 'File must be under 4.5 MB and match its declared file type.' });
      return;
    }

    const approxBytes = Math.round((parsed.data.dataUrl.split(',')[1]?.length ?? 0) * 0.75);
    const [attachment] = await db
      .insert(projectAttachments)
      .values({
        projectId,
        uploadedByUserId: req.dbUser!.id,
        fileName: parsed.data.fileName,
        mimeType: parsed.data.mimeType,
        category: parsed.data.category,
        sizeBytes: approxBytes,
        dataUrl: parsed.data.dataUrl,
      })
      .returning();

    res.status(201).json({ attachment });
  } catch (error) {
    console.error('POST /api/projects/:id/attachments failed:', error);
    res.status(500).json({ error: 'Unable to upload attachment.' });
  }
});

projectsRouter.get('/projects/:id/attachments/:attachmentId/download', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params['id']);
    const attachmentId = Number(req.params['attachmentId']);
    if (!Number.isInteger(projectId) || projectId <= 0 || !Number.isInteger(attachmentId) || attachmentId <= 0) {
      res.status(400).json({ error: 'Invalid attachment ID.' });
      return;
    }

    if (!isPostgresConfigured()) {
      const project = getLocalProject(projectId);
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const viewer = req.dbUser;
      const isOwner = viewer?.id === project.customerUserId;
      const isAdmin = viewer ? viewer.role === 'admin' || isAdminEmail(viewer.email) : false;
      if (!isOwner && !isAdmin && (project.status !== 'published' || project.visibility === 'private')) {
        res.status(403).json({ error: 'You do not have permission to access this file.' });
        return;
      }
      const att = listLocalAttachments(projectId).find((a) => a.id === attachmentId);
      if (!att) {
        res.status(404).json({ error: 'Attachment not found.' });
        return;
      }
      const base64 = att.dataUrl.split(',')[1] ?? '';
      const buffer = Buffer.from(base64, 'base64');
      const inline = req.query['inline'] === '1';
      res.setHeader('Content-Type', att.mimeType || 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        `${inline ? 'inline' : 'attachment'}; filename="${att.fileName.replace(/["\r\n]/g, '')}"`,
      );
      res.setHeader('Content-Length', buffer.length);
      res.send(buffer);
      return;
    }

    const [project] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const viewer = req.dbUser;
    const isOwner = viewer?.id === project.customerUserId;
    const isAdmin = viewer ? viewer.role === 'admin' || isAdminEmail(viewer.email) : false;
    if (!isOwner && !isAdmin && (project.status !== 'published' || project.visibility === 'private')) {
      res.status(403).json({ error: 'You do not have permission to access this file.' });
      return;
    }
    const [att] = await db
      .select()
      .from(projectAttachments)
      .where(and(eq(projectAttachments.id, attachmentId), eq(projectAttachments.projectId, projectId)))
      .limit(1);
    if (!att) {
      res.status(404).json({ error: 'Attachment not found.' });
      return;
    }
    const base64 = att.dataUrl.split(',')[1] ?? '';
    const buffer = Buffer.from(base64, 'base64');
    const inline = req.query['inline'] === '1';
    res.setHeader('Content-Type', att.mimeType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="${att.fileName.replace(/["\r\n]/g, '')}"`,
    );
    res.setHeader('Content-Length', buffer.length);
    res.send(buffer);
  } catch (error) {
    console.error('GET attachment download failed:', error);
    res.status(500).json({ error: 'Unable to download attachment.' });
  }
});

projectsRouter.delete('/projects/:id/attachments/:attachmentId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params['id']);
    const attachmentId = Number(req.params['attachmentId']);
    if (!isPostgresConfigured()) {
      const ok = deleteLocalAttachment(attachmentId, projectId, req.dbUser!.id);
      if (!ok) {
        res.status(404).json({ error: 'Attachment not found.' });
        return;
      }
      res.json({ success: true });
      return;
    }
    const [deleted] = await db
      .delete(projectAttachments)
      .where(
        and(
          eq(projectAttachments.id, attachmentId),
          eq(projectAttachments.projectId, projectId),
          eq(projectAttachments.uploadedByUserId, req.dbUser!.id),
        ),
      )
      .returning();
    if (!deleted) {
      res.status(404).json({ error: 'Attachment not found.' });
      return;
    }
    res.json({ success: true });
  } catch (error) {
    console.error('DELETE attachment failed:', error);
    res.status(500).json({ error: 'Unable to delete attachment.' });
  }
});

// Generate real Project Requirement Document PDF and persist binary
projectsRouter.post('/projects/:id/pdf/generate', requireAuth, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params['id']);
    if (!isPostgresConfigured()) {
      const project = getLocalProject(projectId);
      if (!project || project.customerUserId !== req.dbUser!.id) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const reqRow = getLocalRequirements(projectId);
      const attachments = listLocalAttachments(projectId).map((a) => ({
        fileName: a.fileName,
        category: a.category,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
      }));
      const custProfile = getLocalCustomerProfile(req.dbUser!.id);
      const existingPdfs = listLocalPdfs(projectId);
      const nextVersion = (existingPdfs[0]?.version ?? 0) + 1;
      const { buffer, fileName } = await generateProjectRequirementPdf({
        projectId,
        version: nextVersion,
        projectTitle: project.title,
        websiteType: project.websiteType,
        businessCategory: project.businessCategory,
        budgetLabel: project.budgetLabel,
        deliveryTimeline: project.deliveryTimeline,
        urgency: project.urgency,
        customerName: custProfile?.fullName || req.dbUser!.displayName || 'Project Owner',
        customerCompany: custProfile?.companyName || '',
        customerEmail: req.dbUser!.email,
        customerPhone: custProfile?.phone || '',
        customerLocation: custProfile?.location || '',
        includeCustomerContact: false,
        brief: reqRow?.data ?? {},
        attachments,
        requiredSkills: project.requiredSkills,
        preferredTechStack: project.preferredTechStack,
      });
      const savedPdf = addLocalPdf({
        projectId,
        version: nextVersion,
        fileName,
        title: `PROJECT REQUIREMENT DOCUMENT — ${project.title}`,
        summaryNote: String(req.body?.summaryNote ?? `Generated version ${nextVersion}`),
        pdfBase64: buffer.toString('base64'),
        sizeBytes: buffer.length,
      });
      updateLocalProject(projectId, {
        interviewComplete: true,
        interviewProgress: Math.max(project.interviewProgress, 100),
      });
      res.status(201).json({ pdf: savedPdf });
      return;
    }
    const [project] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.customerUserId, req.dbUser!.id)))
      .limit(1);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const [reqRow] = await db
      .select()
      .from(projectRequirements)
      .where(eq(projectRequirements.projectId, projectId))
      .limit(1);

    const attachments = await db
      .select({
        fileName: projectAttachments.fileName,
        category: projectAttachments.category,
        mimeType: projectAttachments.mimeType,
        sizeBytes: projectAttachments.sizeBytes,
      })
      .from(projectAttachments)
      .where(eq(projectAttachments.projectId, projectId));

    const [custProfile] = await db
      .select()
      .from(customerProfiles)
      .where(eq(customerProfiles.userId, req.dbUser!.id))
      .limit(1);

    const existingPdfs = await db
      .select({ version: generatedPdfs.version })
      .from(generatedPdfs)
      .where(eq(generatedPdfs.projectId, projectId))
      .orderBy(desc(generatedPdfs.version))
      .limit(1);

    const nextVersion = (existingPdfs[0]?.version ?? 0) + 1;

    const { buffer, fileName } = await generateProjectRequirementPdf({
      projectId,
      version: nextVersion,
      projectTitle: project.title,
      websiteType: project.websiteType,
      businessCategory: project.businessCategory,
      budgetLabel: project.budgetLabel,
      deliveryTimeline: project.deliveryTimeline,
      urgency: project.urgency,
      customerName: custProfile?.fullName || req.dbUser!.displayName || 'Project Owner',
      customerCompany: custProfile?.companyName || '',
      customerEmail: req.dbUser!.email,
      customerPhone: custProfile?.phone || '',
      customerLocation: custProfile?.location || '',
      includeCustomerContact: false, // Protect private contact info in shared PDF
      brief: reqRow?.data ?? {},
      attachments,
      requiredSkills: project.requiredSkills,
      preferredTechStack: project.preferredTechStack,
    });

    const [savedPdf] = await db
      .insert(generatedPdfs)
      .values({
        projectId,
        version: nextVersion,
        fileName,
        title: `PROJECT REQUIREMENT DOCUMENT — ${project.title}`,
        summaryNote: String(req.body?.summaryNote ?? `Generated version ${nextVersion}`),
        pdfBase64: buffer.toString('base64'),
        sizeBytes: buffer.length,
      })
      .returning({
        id: generatedPdfs.id,
        projectId: generatedPdfs.projectId,
        version: generatedPdfs.version,
        fileName: generatedPdfs.fileName,
        title: generatedPdfs.title,
        summaryNote: generatedPdfs.summaryNote,
        sizeBytes: generatedPdfs.sizeBytes,
        createdAt: generatedPdfs.createdAt,
      });

    await db
      .update(projects)
      .set({
        interviewComplete: true,
        interviewProgress: Math.max(project.interviewProgress, 100),
        updatedAt: new Date(),
      })
      .where(eq(projects.id, projectId));

    res.status(201).json({ pdf: savedPdf });
  } catch (error) {
    console.error('POST /api/projects/:id/pdf/generate failed:', error);
    res.status(500).json({ error: 'Unable to generate PDF document.' });
  }
});

// Download or preview generated PDF (authorized strictly!)
projectsRouter.get('/pdfs/:pdfId/download', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const pdfId = Number(req.params['pdfId']);
    if (!Number.isInteger(pdfId) || pdfId <= 0) {
      res.status(400).json({ error: 'Invalid PDF ID.' });
      return;
    }

    if (!isPostgresConfigured()) {
      const pdf = getLocalPdfById(pdfId);
      if (!pdf) {
        res.status(404).json({ error: 'PDF document not found.' });
        return;
      }
      const project = getLocalProject(pdf.projectId);
      if (!project) {
        res.status(404).json({ error: 'Associated project not found.' });
        return;
      }
      const viewer = req.dbUser;
      const isOwner = viewer?.id === project.customerUserId;
      const isAdmin = viewer ? viewer.role === 'admin' || isAdminEmail(viewer.email) : false;
      if (!isOwner && !isAdmin && (project.status !== 'published' || project.visibility === 'private')) {
        res.status(403).json({ error: 'You do not have permission to access this PDF.' });
        return;
      }
      const buffer = Buffer.from(pdf.pdfBase64, 'base64');
      const inline = req.query['inline'] === '1';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `${inline ? 'inline' : 'attachment'}; filename="${pdf.fileName.replace(/["\r\n]/g, '')}"`,
      );
      res.setHeader('Content-Length', buffer.length);
      res.send(buffer);
      return;
    }

    const [pdf] = await db
      .select()
      .from(generatedPdfs)
      .where(eq(generatedPdfs.id, pdfId))
      .limit(1);
    if (!pdf) {
      res.status(404).json({ error: 'PDF document not found.' });
      return;
    }

    const [project] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, pdf.projectId))
      .limit(1);
    if (!project) {
      res.status(404).json({ error: 'Associated project not found.' });
      return;
    }

    const viewer = req.dbUser;
    const isOwner = viewer?.id === project.customerUserId;
    const isAdmin = viewer ? viewer.role === 'admin' || isAdminEmail(viewer.email) : false;

    if (!isOwner && !isAdmin && (project.status !== 'published' || project.visibility === 'private')) {
      res.status(403).json({ error: 'You do not have permission to access this PDF.' });
      return;
    }

    const buffer = Buffer.from(pdf.pdfBase64, 'base64');
    const inline = req.query['inline'] === '1';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="${pdf.fileName.replace(/["\r\n]/g, '')}"`,
    );
    res.setHeader('Content-Length', buffer.length);
    res.send(buffer);
  } catch (error) {
    console.error('GET /api/pdfs/:pdfId/download failed:', error);
    res.status(500).json({ error: 'Unable to download PDF.' });
  }
});

// Helper: generate & store a complete PRD PDF containing all entered details & Q&A
async function generateAndStoreFullProjectPdf(projectId: number): Promise<{
  id: number;
  fileName: string;
  buffer: Buffer;
} | null> {
  if (!isPostgresConfigured()) {
    const project = getLocalProject(projectId);
    if (!project) return null;
    const reqRow = getLocalRequirements(projectId);
    const attachments = listLocalAttachments(projectId).map((a) => ({
      fileName: a.fileName,
      category: a.category,
      mimeType: a.mimeType,
      sizeBytes: a.sizeBytes,
    }));
    const custProfile = getLocalCustomerProfile(project.customerUserId);
    const ownerUser = getLocalUserById(project.customerUserId);
    const existingPdfs = listLocalPdfs(projectId);
    const nextVersion = (existingPdfs[0]?.version ?? 0) + 1;
    const { buffer, fileName } = await generateProjectRequirementPdf({
      projectId,
      version: nextVersion,
      projectTitle: project.title,
      websiteType: project.websiteType,
      businessCategory: project.businessCategory,
      budgetLabel: project.budgetLabel,
      deliveryTimeline: project.deliveryTimeline,
      urgency: project.urgency,
      customerName: custProfile?.fullName || ownerUser?.displayName || 'Customer',
      customerCompany: custProfile?.companyName || '',
      customerEmail: ownerUser?.email || '',
      customerPhone: custProfile?.phone || '',
      customerLocation: custProfile?.location || '',
      includeCustomerContact: true,
      brief: reqRow?.data ?? {},
      attachments,
      requiredSkills: project.requiredSkills,
      preferredTechStack: project.preferredTechStack,
      conversation: reqRow?.aiConversation ?? [],
    });
    const saved = addLocalPdf({
      projectId,
      version: nextVersion,
      fileName,
      title: `PROJECT REQUIREMENT DOCUMENT — ${project.title}`,
      summaryNote: 'Auto-generated upon publish with all entered customer requirements',
      pdfBase64: buffer.toString('base64'),
      sizeBytes: buffer.length,
    });
    return { id: saved.id, fileName: saved.fileName, buffer };
  }

  const [project] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!project) return null;
  const [reqRow] = await db
    .select()
    .from(projectRequirements)
    .where(eq(projectRequirements.projectId, projectId))
    .limit(1);
  const attachments = await db
    .select({
      fileName: projectAttachments.fileName,
      category: projectAttachments.category,
      mimeType: projectAttachments.mimeType,
      sizeBytes: projectAttachments.sizeBytes,
    })
    .from(projectAttachments)
    .where(eq(projectAttachments.projectId, projectId));
  const [custProfile] = await db
    .select()
    .from(customerProfiles)
    .where(eq(customerProfiles.userId, project.customerUserId))
    .limit(1);
  const [ownerUser] = await db
    .select({ email: users.email, displayName: users.displayName })
    .from(users)
    .where(eq(users.id, project.customerUserId))
    .limit(1);
  const existingPdfs = await db
    .select({ version: generatedPdfs.version })
    .from(generatedPdfs)
    .where(eq(generatedPdfs.projectId, projectId))
    .orderBy(desc(generatedPdfs.version))
    .limit(1);
  const nextVersion = (existingPdfs[0]?.version ?? 0) + 1;

  const { buffer, fileName } = await generateProjectRequirementPdf({
    projectId,
    version: nextVersion,
    projectTitle: project.title,
    websiteType: project.websiteType,
    businessCategory: project.businessCategory,
    budgetLabel: project.budgetLabel,
    deliveryTimeline: project.deliveryTimeline,
    urgency: project.urgency,
    customerName: custProfile?.fullName || ownerUser?.displayName || 'Customer',
    customerCompany: custProfile?.companyName || '',
    customerEmail: ownerUser?.email || '',
    customerPhone: custProfile?.phone || '',
    customerLocation: custProfile?.location || '',
    includeCustomerContact: true,
    brief: reqRow?.data ?? {},
    attachments,
    requiredSkills: project.requiredSkills,
    preferredTechStack: project.preferredTechStack,
    conversation: reqRow?.aiConversation ?? [],
  });

  const [saved] = await db
    .insert(generatedPdfs)
    .values({
      projectId,
      version: nextVersion,
      fileName,
      title: `PROJECT REQUIREMENT DOCUMENT — ${project.title}`,
      summaryNote: 'Auto-generated upon publish with all entered customer requirements',
      pdfBase64: buffer.toString('base64'),
      sizeBytes: buffer.length,
    })
    .returning({ id: generatedPdfs.id, fileName: generatedPdfs.fileName });

  return { id: saved.id, fileName: saved.fileName, buffer };
}

// Get or auto-generate the latest PDF for any project (available for all feed projects)
projectsRouter.get('/projects/:id/pdf', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params['id']);
    if (!Number.isInteger(projectId) || projectId <= 0) {
      res.status(400).json({ error: 'Invalid project ID.' });
      return;
    }

    const inline = req.query['inline'] === '1';

    if (!isPostgresConfigured()) {
      const project = getLocalProject(projectId);
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const viewer = req.dbUser;
      const isOwner = viewer?.id === project.customerUserId;
      const isAdmin = viewer ? viewer.role === 'admin' || isAdminEmail(viewer.email) : false;
      if (!isOwner && !isAdmin && (project.status !== 'published' || project.visibility === 'private')) {
        res.status(403).json({ error: 'You do not have permission to access this PDF.' });
        return;
      }
      const existingMeta = listLocalPdfs(projectId)[0];
      const existingFull = existingMeta ? getLocalPdfById(existingMeta.id) : null;
      let buffer: Buffer;
      let fileName: string;
      if (existingFull) {
        buffer = Buffer.from(existingFull.pdfBase64, 'base64');
        fileName = existingFull.fileName;
      } else {
        const generated = await generateAndStoreFullProjectPdf(projectId);
        if (!generated) {
          res.status(404).json({ error: 'Unable to generate PDF.' });
          return;
        }
        buffer = generated.buffer;
        fileName = generated.fileName;
      }
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `${inline ? 'inline' : 'attachment'}; filename="${fileName.replace(/["\r\n]/g, '')}"`,
      );
      res.setHeader('Content-Length', buffer.length);
      res.send(buffer);
      return;
    }

    const [project] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const viewer = req.dbUser;
    const isOwner = viewer?.id === project.customerUserId;
    const isAdmin = viewer ? viewer.role === 'admin' || isAdminEmail(viewer.email) : false;
    if (!isOwner && !isAdmin && (project.status !== 'published' || project.visibility === 'private')) {
      res.status(403).json({ error: 'You do not have permission to access this PDF.' });
      return;
    }
    const [existing] = await db
      .select()
      .from(generatedPdfs)
      .where(eq(generatedPdfs.projectId, projectId))
      .orderBy(desc(generatedPdfs.version))
      .limit(1);
    let buffer: Buffer;
    let fileName: string;
    if (existing) {
      buffer = Buffer.from(existing.pdfBase64, 'base64');
      fileName = existing.fileName;
    } else {
      const generated = await generateAndStoreFullProjectPdf(projectId);
      if (!generated) {
        res.status(404).json({ error: 'Unable to generate PDF.' });
        return;
      }
      buffer = generated.buffer;
      fileName = generated.fileName;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="${fileName.replace(/["\r\n]/g, '')}"`,
    );
    res.setHeader('Content-Length', buffer.length);
    res.send(buffer);
  } catch (error) {
    console.error('GET /api/projects/:id/pdf failed:', error);
    res.status(500).json({ error: 'Unable to generate or load PDF.' });
  }
});

// Publish or update project visibility
projectsRouter.post('/projects/:id/publish', requireAuth, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params['id']);
    const schema = z.object({
      status: z.enum(['published', 'draft', 'in_review', 'assigned', 'completed']),
      visibility: z.enum(['public', 'shortlisted', 'private']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status value.' });
      return;
    }

    if (!isPostgresConfigured()) {
      const existing = getLocalProject(projectId);
      if (!existing || existing.customerUserId !== req.dbUser!.id) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const updated = updateLocalProject(projectId, {
        status: parsed.data.status,
        visibility: parsed.data.visibility ?? existing.visibility,
        publishedAt:
          parsed.data.status === 'published' && !existing.publishedAt
            ? new Date().toISOString()
            : existing.publishedAt,
      });
      let generatedPdf = null;
      if (parsed.data.status === 'published') {
        try {
          generatedPdf = await generateAndStoreFullProjectPdf(projectId);
        } catch (pdfErr) {
          console.error('Auto PDF generation on publish failed:', pdfErr);
        }
      }
      if (updated && parsed.data.status === 'published' && existing.status !== 'published') {
        const notif = addLocalNotification({
          userId: req.dbUser!.id,
          type: 'project_published',
          title: 'Project published to marketplace',
          body: `"${updated.title}" and its PDF requirement document are now live in the freelancer feed.`,
          linkPath: `/customer`,
        });
        emitToUser(req.dbUser!.id, 'notification:created', notif);
      }
      res.json({ project: updated, pdf: generatedPdf ? { id: generatedPdf.id, fileName: generatedPdf.fileName } : null });
      return;
    }

    const [existing] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.customerUserId, req.dbUser!.id)))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const [updated] = await db
      .update(projects)
      .set({
        status: parsed.data.status,
        visibility: parsed.data.visibility ?? existing.visibility,
        publishedAt:
          parsed.data.status === 'published' && !existing.publishedAt
            ? new Date()
            : existing.publishedAt,
        updatedAt: new Date(),
      })
      .where(eq(projects.id, projectId))
      .returning();

    let generatedPdf = null;
    if (parsed.data.status === 'published') {
      try {
        generatedPdf = await generateAndStoreFullProjectPdf(projectId);
      } catch (pdfErr) {
        console.error('Auto PDF generation on publish failed:', pdfErr);
      }
    }

    if (parsed.data.status === 'published' && existing.status !== 'published') {
      const [notif] = await db
        .insert(notifications)
        .values({
          userId: req.dbUser!.id,
          type: 'project_published',
          title: 'Project published to marketplace',
          body: `"${updated.title}" and its PDF requirement document are now live in the freelancer feed.`,
          linkPath: `/customer`,
        })
        .returning();
      emitToUser(req.dbUser!.id, 'notification:created', notif);
    }

    res.json({ project: updated, pdf: generatedPdf ? { id: generatedPdf.id, fileName: generatedPdf.fileName } : null });
  } catch (error) {
    console.error('POST /api/projects/:id/publish failed:', error);
    res.status(500).json({ error: 'Unable to update project status.' });
  }
});

// Delete a draft/own project
projectsRouter.delete('/projects/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params['id']);
    if (!isPostgresConfigured()) {
      const ok = deleteLocalProject(projectId, req.dbUser!.id);
      if (!ok) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      res.json({ ok: true });
      return;
    }
    const [deleted] = await db
      .delete(projects)
      .where(and(eq(projects.id, projectId), eq(projects.customerUserId, req.dbUser!.id)))
      .returning();
    if (!deleted) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({ success: true });
  } catch (error) {
    console.error('DELETE /api/projects/:id failed:', error);
    res.status(500).json({ error: 'Unable to delete project.' });
  }
});

// Freelancer discovery feed with real matching scores, filters, sorting, saved & recent
projectsRouter.get('/feed', requireAuth, requireRole(['freelancer', 'admin']), async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const search = String(req.query['search'] ?? '').trim().toLowerCase();
    const category = String(req.query['category'] ?? '').trim().toLowerCase();
    const techFilter = String(req.query['tech'] ?? '').trim().toLowerCase();
    const skillFilter = String(req.query['skill'] ?? '').trim().toLowerCase();
    const minBudget = req.query['minBudget'] ? Number(req.query['minBudget']) : null;
    const maxBudget = req.query['maxBudget'] ? Number(req.query['maxBudget']) : null;
    const sort = String(req.query['sort'] ?? 'recommended');
    const tab = String(req.query['tab'] ?? 'discover'); // discover | recommended | saved | recent
    const page = Math.max(1, Number(req.query['page'] ?? 1));
    const limit = Math.min(24, Math.max(1, Number(req.query['limit'] ?? 12)));

    if (!isPostgresConfigured()) {
      const fProfile = getLocalFreelancerProfile(user.id);
      const rows = listLocalAllPublishedProjects();
      const savedSet = listLocalSavedProjectIds(user.id);
      const recentIds = listLocalRecentProjectIds(user.id);
      const recentOrder = new Map(recentIds.map((id, idx) => [id, idx]));

      let enriched = rows.map((project) => {
        const match = fProfile
          ? calculateProjectMatch(project, fProfile)
          : {
              score: 0,
              breakdown: {
                skillsScore: 0,
                techScore: 0,
                categoryScore: 0,
                budgetScore: 0,
                experienceScore: 0,
                availabilityScore: 0,
                matchedSkills: [],
                matchedTech: [],
                summary: 'Complete your freelancer profile to unlock match scores',
              },
            };
        const cust = getLocalCustomerProfile(project.customerUserId);
        const ownerUser = getLocalUserById(project.customerUserId);
        const appRow = getLocalApplicationForUser(project.id, user.id);
        const pdfs = listLocalPdfs(project.id);
        const uploadedPdfAtt = listLocalAttachments(project.id).find(
          (a) => a.mimeType === 'application/pdf',
        );
        const reqs = getLocalRequirements(project.id);
        return {
          id: project.id,
          title: project.title,
          summary: project.summary || reqs?.data?.businessPurpose || '',
          businessCategory: project.businessCategory,
          websiteType: project.websiteType,
          status: project.status,
          budgetMin: project.budgetMin,
          budgetMax: project.budgetMax,
          budgetLabel: project.budgetLabel,
          deliveryTimeline: project.deliveryTimeline,
          urgency: project.urgency,
          preferredTechStack: project.preferredTechStack,
          requiredSkills: project.requiredSkills,
          designAtmosphere: project.designAtmosphere,
          colorMode: project.colorMode,
          primaryColor: project.primaryColor,
          secondaryColor: project.secondaryColor,
          publishedAt: project.publishedAt,
          clientLabel: cust?.companyName || cust?.fullName || ownerUser?.displayName || 'Customer',
          customerName: cust?.fullName || ownerUser?.displayName || 'Customer',
          customerCompany: cust?.companyName || '',
          customerEmail: ownerUser?.email || null,
          customerPhone: cust?.phone || null,
          customerLocation: cust?.location || '',
          customerIndustry: cust?.industry || project.businessCategory,
          customerWebsiteUrl: cust?.websiteUrl || null,
          interviewProgress: project.interviewProgress,
          hasTxtRequirements: true,
          matchScore: match.score,
          matchBreakdown: match.breakdown,
          isSaved: savedSet.has(project.id),
          applicationStatus: appRow?.status ?? null,
          latestPdfId: pdfs[0]?.id ?? null,
          uploadedPdf: uploadedPdfAtt
            ? {
                id: uploadedPdfAtt.id,
                fileName: uploadedPdfAtt.fileName,
                sizeBytes: uploadedPdfAtt.sizeBytes,
              }
            : null,
          recentRank: recentOrder.get(project.id) ?? 999999,
        };
      });

      if (tab === 'saved') enriched = enriched.filter((p) => p.isSaved);
      else if (tab === 'recent') enriched = enriched.filter((p) => p.recentRank < 999999).sort((a, b) => a.recentRank - b.recentRank);
      else if (tab === 'recommended') enriched = enriched.filter((p) => p.matchScore >= 40 || !fProfile);

      if (search) {
        enriched = enriched.filter(
          (p) =>
            p.title.toLowerCase().includes(search) ||
            p.summary.toLowerCase().includes(search) ||
            p.businessCategory.toLowerCase().includes(search) ||
            p.websiteType.toLowerCase().includes(search) ||
            p.requiredSkills.some((s) => s.toLowerCase().includes(search)) ||
            p.preferredTechStack.some((t) => t.toLowerCase().includes(search)),
        );
      }
      if (category && category !== 'all') {
        enriched = enriched.filter(
          (p) =>
            p.websiteType.toLowerCase().includes(category) ||
            p.businessCategory.toLowerCase().includes(category),
        );
      }
      if (techFilter && techFilter !== 'all') {
        enriched = enriched.filter((p) => p.preferredTechStack.some((t) => t.toLowerCase().includes(techFilter)));
      }
      if (skillFilter && skillFilter !== 'all') {
        enriched = enriched.filter((p) => p.requiredSkills.some((s) => s.toLowerCase().includes(skillFilter)));
      }
      if (minBudget !== null && Number.isFinite(minBudget)) {
        enriched = enriched.filter((p) => (p.budgetMax ?? p.budgetMin ?? 0) >= minBudget);
      }
      if (maxBudget !== null && Number.isFinite(maxBudget)) {
        enriched = enriched.filter((p) => (p.budgetMin ?? p.budgetMax ?? 0) <= maxBudget);
      }
      if (tab !== 'recent') {
        if (sort === 'recommended') enriched.sort((a, b) => b.matchScore - a.matchScore);
        else if (sort === 'newest') enriched.sort((a, b) => new Date(b.publishedAt ?? 0).getTime() - new Date(a.publishedAt ?? 0).getTime());
        else if (sort === 'budget_high') enriched.sort((a, b) => (b.budgetMax ?? b.budgetMin ?? 0) - (a.budgetMax ?? a.budgetMin ?? 0));
      }
      const total = enriched.length;
      const offset = (page - 1) * limit;
      res.json({
        items: enriched.slice(offset, offset + limit),
        total,
        page,
        hasMore: offset + limit < total,
        hasFreelancerProfile: Boolean(fProfile?.onboardingCompleted),
      });
      return;
    }

    const [fProfile] = await db
      .select()
      .from(freelancerProfiles)
      .where(eq(freelancerProfiles.userId, user.id))
      .limit(1);

    const rows = await db
      .select()
      .from(projects)
      .where(and(eq(projects.status, 'published'), eq(projects.visibility, 'public')))
      .orderBy(desc(projects.publishedAt));

    const savedRows = await db
      .select({ projectId: savedProjects.projectId })
      .from(savedProjects)
      .where(eq(savedProjects.userId, user.id));
    const savedSet = new Set(savedRows.map((s) => s.projectId));

    const recentRows = await db
      .select({ projectId: recentlyViewedProjects.projectId, viewedAt: recentlyViewedProjects.viewedAt })
      .from(recentlyViewedProjects)
      .where(eq(recentlyViewedProjects.userId, user.id))
      .orderBy(desc(recentlyViewedProjects.viewedAt));
    const recentOrder = new Map(recentRows.map((r, i) => [r.projectId, i]));

    const myApps = await db
      .select({ projectId: projectApplications.projectId, status: projectApplications.status })
      .from(projectApplications)
      .where(eq(projectApplications.freelancerUserId, user.id));
    const appMap = new Map(myApps.map((a) => [a.projectId, a.status]));

    const customerIds = Array.from(new Set(rows.map((p) => p.customerUserId)));
    const custProfiles =
      customerIds.length > 0
        ? await db
            .select({
              userId: customerProfiles.userId,
              fullName: customerProfiles.fullName,
              companyName: customerProfiles.companyName,
              industry: customerProfiles.industry,
              phone: customerProfiles.phone,
              location: customerProfiles.location,
              websiteUrl: customerProfiles.websiteUrl,
            })
            .from(customerProfiles)
            .where(inArray(customerProfiles.userId, customerIds))
        : [];
    const custMap = new Map(custProfiles.map((c) => [c.userId, c]));

    const custUsers =
      customerIds.length > 0
        ? await db
            .select({
              id: users.id,
              email: users.email,
              displayName: users.displayName,
            })
            .from(users)
            .where(inArray(users.id, customerIds))
        : [];
    const custUserMap = new Map(custUsers.map((u) => [u.id, u]));

    const pdfCounts =
      rows.length > 0
        ? await db
            .select({
              projectId: generatedPdfs.projectId,
              latestPdfId: sql<number>`max(${generatedPdfs.id})::int`,
            })
            .from(generatedPdfs)
            .where(inArray(generatedPdfs.projectId, rows.map((p) => p.id)))
            .groupBy(generatedPdfs.projectId)
        : [];
    const pdfMap = new Map(pdfCounts.map((c) => [c.projectId, c.latestPdfId]));

    const uploadedPdfRows =
      rows.length > 0
        ? await db
            .select({
              id: projectAttachments.id,
              projectId: projectAttachments.projectId,
              fileName: projectAttachments.fileName,
              sizeBytes: projectAttachments.sizeBytes,
              createdAt: projectAttachments.createdAt,
            })
            .from(projectAttachments)
            .where(
              and(
                inArray(projectAttachments.projectId, rows.map((p) => p.id)),
                eq(projectAttachments.mimeType, 'application/pdf'),
              ),
            )
            .orderBy(desc(projectAttachments.createdAt))
        : [];
    const uploadedPdfMap = new Map<number, { id: number; fileName: string; sizeBytes: number }>();
    for (const u of uploadedPdfRows) {
      if (!uploadedPdfMap.has(u.projectId)) {
        uploadedPdfMap.set(u.projectId, {
          id: u.id,
          fileName: u.fileName,
          sizeBytes: u.sizeBytes,
        });
      }
    }

    let enriched = rows.map((project) => {
      const match = fProfile
        ? calculateProjectMatch(project, fProfile)
        : {
            score: 0,
            breakdown: {
              skillsScore: 0,
              techScore: 0,
              categoryScore: 0,
              budgetScore: 0,
              experienceScore: 0,
              availabilityScore: 0,
              matchedSkills: [],
              matchedTech: [],
              summary: 'Complete your freelancer profile to unlock match scores',
            },
          };
      const cust = custMap.get(project.customerUserId);
      const ownerUser = custUserMap.get(project.customerUserId);
      return {
        id: project.id,
        title: project.title,
        summary: project.summary,
        businessCategory: project.businessCategory,
        websiteType: project.websiteType,
        status: project.status,
        budgetMin: project.budgetMin,
        budgetMax: project.budgetMax,
        budgetLabel: project.budgetLabel,
        deliveryTimeline: project.deliveryTimeline,
        urgency: project.urgency,
        preferredTechStack: project.preferredTechStack,
        requiredSkills: project.requiredSkills,
        designAtmosphere: project.designAtmosphere,
        colorMode: project.colorMode,
        primaryColor: project.primaryColor,
        secondaryColor: project.secondaryColor,
        publishedAt: project.publishedAt,
        clientLabel: cust?.companyName || cust?.fullName || ownerUser?.displayName || 'Customer',
        customerName: cust?.fullName || ownerUser?.displayName || 'Customer',
        customerCompany: cust?.companyName || '',
        customerEmail: ownerUser?.email || null,
        customerPhone: cust?.phone || null,
        customerLocation: cust?.location || '',
        customerIndustry: cust?.industry || project.businessCategory,
        customerWebsiteUrl: cust?.websiteUrl || null,
        interviewProgress: project.interviewProgress,
        hasTxtRequirements: true,
        matchScore: match.score,
        matchBreakdown: match.breakdown,
        isSaved: savedSet.has(project.id),
        applicationStatus: appMap.get(project.id) ?? null,
        latestPdfId: pdfMap.get(project.id) ?? null,
        uploadedPdf: uploadedPdfMap.get(project.id) ?? null,
        recentRank: recentOrder.get(project.id) ?? 999999,
      };
    });

    if (tab === 'saved') {
      enriched = enriched.filter((p) => p.isSaved);
    } else if (tab === 'recent') {
      enriched = enriched.filter((p) => p.recentRank < 999999).sort((a, b) => a.recentRank - b.recentRank);
    } else if (tab === 'recommended') {
      enriched = enriched.filter((p) => p.matchScore >= 40 || !fProfile);
    }

    if (search) {
      enriched = enriched.filter(
        (p) =>
          p.title.toLowerCase().includes(search) ||
          p.summary.toLowerCase().includes(search) ||
          p.businessCategory.toLowerCase().includes(search) ||
          p.websiteType.toLowerCase().includes(search) ||
          p.requiredSkills.some((s) => s.toLowerCase().includes(search)) ||
          p.preferredTechStack.some((t) => t.toLowerCase().includes(search)),
      );
    }
    if (category && category !== 'all') {
      enriched = enriched.filter(
        (p) =>
          p.websiteType.toLowerCase().includes(category) ||
          p.businessCategory.toLowerCase().includes(category),
      );
    }
    if (techFilter && techFilter !== 'all') {
      enriched = enriched.filter((p) =>
        p.preferredTechStack.some((t) => t.toLowerCase().includes(techFilter)),
      );
    }
    if (skillFilter && skillFilter !== 'all') {
      enriched = enriched.filter((p) =>
        p.requiredSkills.some((s) => s.toLowerCase().includes(skillFilter)),
      );
    }
    if (minBudget !== null && Number.isFinite(minBudget)) {
      enriched = enriched.filter((p) => (p.budgetMax ?? p.budgetMin ?? 0) >= minBudget);
    }
    if (maxBudget !== null && Number.isFinite(maxBudget)) {
      enriched = enriched.filter((p) => (p.budgetMin ?? p.budgetMax ?? 0) <= maxBudget);
    }

    if (tab !== 'recent') {
      if (sort === 'recommended') {
        enriched.sort((a, b) => b.matchScore - a.matchScore);
      } else if (sort === 'newest') {
        enriched.sort(
          (a, b) =>
            new Date(b.publishedAt ?? 0).getTime() - new Date(a.publishedAt ?? 0).getTime(),
        );
      } else if (sort === 'budget_high') {
        enriched.sort(
          (a, b) => (b.budgetMax ?? b.budgetMin ?? 0) - (a.budgetMax ?? a.budgetMin ?? 0),
        );
      }
    }

    const total = enriched.length;
    const offset = (page - 1) * limit;
    const items = enriched.slice(offset, offset + limit);

    res.json({
      items,
      total,
      page,
      hasMore: offset + limit < total,
      hasFreelancerProfile: Boolean(fProfile?.onboardingCompleted),
    });
  } catch (error) {
    console.error('GET /api/feed failed:', error);
    res.status(500).json({ error: 'Unable to load project discovery feed.' });
  }
});

// Toggle saved project bookmark
projectsRouter.post('/projects/:id/save', requireAuth, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params['id']);
    const userId = req.dbUser!.id;
    if (!isPostgresConfigured()) {
      const saved = toggleLocalSavedProject(userId, projectId);
      res.json({ saved });
      return;
    }
    const [existing] = await db
      .select()
      .from(savedProjects)
      .where(and(eq(savedProjects.userId, userId), eq(savedProjects.projectId, projectId)))
      .limit(1);

    if (existing) {
      await db
        .delete(savedProjects)
        .where(and(eq(savedProjects.userId, userId), eq(savedProjects.projectId, projectId)));
      res.json({ saved: false });
      return;
    }

    await db.insert(savedProjects).values({ userId, projectId });
    res.json({ saved: true });
  } catch (error) {
    console.error('POST /api/projects/:id/save failed:', error);
    res.status(500).json({ error: 'Unable to update saved project.' });
  }
});
