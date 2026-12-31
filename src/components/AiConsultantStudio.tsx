import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileText,
  Globe,
  History,
  Paperclip,
  PenLine,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  ChatMessageEntry,
  GeneratedPdfMeta,
  ProjectAttachment,
  ProjectBriefData,
  ProjectRecord,
} from '../types.ts';

interface AiConsultantStudioProps {
  projectId: number;
  onBack: () => void;
  onProjectUpdated: () => void;
  onPublished?: () => void;
}

const SECTION_CODES = [
  'A. Basic Project Information',
  'B. Website Type',
  'C. Visual Design & Branding',
  'D. Website Functionality',
  'E. Technical Requirements',
  'F. Content Requirements',
  'G. Budget & Timeline',
  'H. Additional Requirements',
];

export const AiConsultantStudio: React.FC<AiConsultantStudioProps> = ({
  projectId,
  onBack,
  onProjectUpdated,
  onPublished,
}) => {
  const [project, setProject] = useState<ProjectRecord | null>(null);
  const [conversation, setConversation] = useState<ChatMessageEntry[]>([]);
  const [brief, setBrief] = useState<ProjectBriefData>({});
  const [completedSections, setCompletedSections] = useState<string[]>([]);
  const [attachments, setAttachments] = useState<ProjectAttachment[]>([]);
  const [pdfs, setPdfs] = useState<GeneratedPdfMeta[]>([]);
  const [activeTab, setActiveTab] = useState<'chat' | 'brief' | 'files'>('chat');
  const [input, setInput] = useState('');
  const [selectedOptions, setSelectedOptions] = useState<string[]>([]);
  const [reviewIndex, setReviewIndex] = useState<number | null>(null);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [savingBrief, setSavingBrief] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [readyForConfirmation, setReadyForConfirmation] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [previewPdfId, setPreviewPdfId] = useState<number | null>(null);
  const [previewPdfUrl, setPreviewPdfUrl] = useState<string | null>(null);
  const [previewTxtContent, setPreviewTxtContent] = useState<string | null>(null);
  const [copiedTxt, setCopiedTxt] = useState(false);
  const [loadingTxt, setLoadingTxt] = useState(false);
  const [weboraInfo, setWeboraInfo] = useState<{
    totalDocuments: number;
    activeLlmProvider: string;
    activeLlmModel: string;
  } | null>(null);
  const [uploadCategory, setUploadCategory] = useState<'reference' | 'logo' | 'screenshot' | 'document'>('reference');

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadProjectState = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch(`/api/projects/${projectId}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to load project.');
      setProject(json.project);
      setAttachments(json.attachments ?? []);
      setPdfs(json.pdfs ?? []);
      if (json.project?.interviewComplete || (json.project?.interviewProgress ?? 0) >= 100) {
        setReadyForConfirmation(true);
      }
      const req = json.requirements;
      if (req) {
        setBrief(req.data ?? {});
        setCompletedSections(req.completedSections ?? []);
        const msgs = (req.aiConversation ?? []) as ChatMessageEntry[];
        setConversation(msgs);
        if (msgs.length === 0) {
          // Initialize real Gemini opening greeting
          const startRes = await authFetch(`/api/projects/${projectId}/consultant/start`, {
            method: 'POST',
          });
          const startJson = await startRes.json();
          if (startRes.ok) {
            setConversation(startJson.conversation ?? []);
            setBrief(startJson.data ?? req.data ?? {});
            setCompletedSections(startJson.completedSections ?? []);
            setProject((prev) =>
              prev ? { ...prev, interviewProgress: startJson.progress ?? prev.interviewProgress } : prev,
            );
          } else {
            setError(startJson.error ?? 'AI consultant could not start.');
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load project workspace.');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadProjectState();
  }, [loadProjectState]);

  useEffect(() => {
    authFetch('/api/webora/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json && typeof json.totalDocuments === 'number') {
          setWeboraInfo({
            totalDocuments: json.totalDocuments,
            activeLlmProvider: json.activeLlmProvider ?? 'webora-guided',
            activeLlmModel: json.activeLlmModel ?? 'webora-rag',
          });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation.length, sending]);

  useEffect(() => {
    return () => {
      if (previewPdfUrl) URL.revokeObjectURL(previewPdfUrl);
    };
  }, [previewPdfUrl]);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setError(null);
    setNotice(null);
    setInput('');
    setSelectedOptions([]);
    setReviewIndex(null);
    const optimisticUser: ChatMessageEntry = {
      id: `temp-${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString(),
    };
    setConversation((prev) => [...prev, optimisticUser]);

    try {
      const res = await authFetch(`/api/projects/${projectId}/consultant/message`, {
        method: 'POST',
        body: JSON.stringify({ message: trimmed }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'AI consultant request failed.');
      setConversation(json.conversation ?? []);
      setBrief(json.data ?? {});
      setCompletedSections(json.completedSections ?? []);
      setReadyForConfirmation(Boolean(json.readyForConfirmation));
      setProject((prev) =>
        prev
          ? {
              ...prev,
              interviewProgress: json.progress ?? prev.interviewProgress,
              interviewComplete: Boolean(json.readyForConfirmation) || prev.interviewComplete,
              title: json.data?.projectName || prev.title,
            }
          : prev,
      );
      onProjectUpdated();
    } catch (err) {
      setConversation((prev) => prev.filter((m) => m.id !== optimisticUser.id));
      setInput(trimmed);
      setError(err instanceof Error ? err.message : 'Could not reach the AI consultant.');
    } finally {
      setSending(false);
    }
  };

  const handleSaveBriefEdits = async () => {
    setSavingBrief(true);
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch(`/api/projects/${projectId}/requirements`, {
        method: 'PUT',
        body: JSON.stringify({ data: brief }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Unable to save edits.');
      setProject(json.project);
      setBrief(json.data);
      setNotice('Brief edits saved. Regenerate the PDF whenever ready.');
      onProjectUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save changes.');
    } finally {
      setSavingBrief(false);
    }
  };

  const handleUploadAttachment = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'application/pdf'].includes(file.type)) {
      setError('Please upload a PNG, JPEG, WebP image or PDF document.');
      return;
    }
    if (file.size > 4.2 * 1024 * 1024) {
      setError('File must be smaller than 4 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        setError(null);
        const res = await authFetch(`/api/projects/${projectId}/attachments`, {
          method: 'POST',
          body: JSON.stringify({
            fileName: file.name,
            mimeType: file.type,
            category: uploadCategory,
            dataUrl: String(reader.result ?? ''),
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? 'Upload failed.');
        setAttachments((prev) => [json.attachment, ...prev]);
        setNotice(`Attached "${file.name}". The consultant will reference it in your PDF.`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to upload file.');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleDeleteAttachment = async (attachmentId: number) => {
    const res = await authFetch(`/api/projects/${projectId}/attachments/${attachmentId}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      setAttachments((prev) => prev.filter((a) => a.id !== attachmentId));
    }
  };

  const handlePreviewTxt = async () => {
    setLoadingTxt(true);
    setError(null);
    try {
      await authFetch(`/api/projects/${projectId}/requirements`, {
        method: 'PUT',
        body: JSON.stringify({ data: brief }),
      });
      const res = await authFetch(`/api/projects/${projectId}/txt?inline=1`);
      if (!res.ok) throw new Error('Unable to generate TXT preview.');
      const text = await res.text();
      setPreviewTxtContent(text);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to preview TXT document.');
    } finally {
      setLoadingTxt(false);
    }
  };

  const handleDownloadTxt = async () => {
    setLoadingTxt(true);
    setError(null);
    setNotice(null);
    try {
      await authFetch(`/api/projects/${projectId}/requirements`, {
        method: 'PUT',
        body: JSON.stringify({ data: brief }),
      });
      const res = await authFetch(`/api/projects/${projectId}/txt`);
      if (!res.ok) throw new Error('Unable to download TXT document.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const slug =
        (project?.title || 'project')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 48) || 'project';
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slug}-requirements.txt`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice(`Downloaded ${slug}-requirements.txt from your Webora RAG interview data.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'TXT download failed.');
    } finally {
      setLoadingTxt(false);
    }
  };

  const handleGeneratePdf = async () => {
    setGeneratingPdf(true);
    setError(null);
    setNotice(null);
    try {
      // Save any pending edits first
      await authFetch(`/api/projects/${projectId}/requirements`, {
        method: 'PUT',
        body: JSON.stringify({ data: { ...brief, confirmedByCustomer: true } }),
      });

      const res = await authFetch(`/api/projects/${projectId}/pdf/generate`, {
        method: 'POST',
        body: JSON.stringify({ summaryNote: 'Customer-confirmed Project Requirement Document' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not generate PDF.');
      setPdfs((prev) => [json.pdf, ...prev]);
      setProject((prev) =>
        prev ? { ...prev, interviewComplete: true, interviewProgress: 100 } : prev,
      );
      setNotice(`Generated ${json.pdf.fileName} (Version ${json.pdf.version}).`);
      onProjectUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF generation failed.');
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handlePreviewPdf = async (pdf: GeneratedPdfMeta) => {
    try {
      setError(null);
      const res = await authFetch(`/api/pdfs/${pdf.id}/download?inline=1`);
      if (!res.ok) throw new Error('Unable to load PDF preview.');
      const blob = await res.blob();
      if (previewPdfUrl) URL.revokeObjectURL(previewPdfUrl);
      const url = URL.createObjectURL(blob);
      setPreviewPdfId(pdf.id);
      setPreviewPdfUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview unavailable.');
    }
  };

  const handleDownloadPdf = async (pdf: GeneratedPdfMeta) => {
    try {
      const res = await authFetch(`/api/pdfs/${pdf.id}/download`);
      if (!res.ok) throw new Error('Unable to download PDF.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = pdf.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const handlePublish = async () => {
    if (!project) return;
    setPublishing(true);
    setError(null);
    try {
      const nextStatus = project.status === 'published' ? 'draft' : 'published';
      const res = await authFetch(`/api/projects/${projectId}/publish`, {
        method: 'POST',
        body: JSON.stringify({ status: nextStatus, visibility: 'public' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Status update failed.');
      setProject(json.project);
      setNotice(
        nextStatus === 'published'
          ? 'Project published! It is now visible in your Published section and the Freelancer Post Feed with your .TXT file and details.'
          : 'Project moved back to draft.',
      );
      onProjectUpdated();
      if (nextStatus === 'published' && onPublished) {
        onPublished();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update visibility.');
    } finally {
      setPublishing(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-[#E3E9F2] rounded-xl p-10 space-y-4">
        <div className="h-6 w-1/3 bg-[#F5F7FB] rounded animate-pulse" />
        <div className="h-64 w-full bg-[#F5F7FB] rounded animate-pulse" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="bg-white border border-[#E3E9F2] rounded-xl p-10 text-center">
        <p className="text-sm text-[#52627A]">{error || 'Project could not be loaded.'}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 px-4 py-2 text-sm font-semibold text-white bg-[#101D35] rounded-lg cursor-pointer"
        >
          Back to Projects
        </button>
      </div>
    );
  }

  const assistantMessages = conversation.filter((m) => m.role === 'assistant');
  const lastAssistantMsg = assistantMessages[assistantMessages.length - 1];
  const activeStepIndex =
    reviewIndex !== null && reviewIndex >= 0 && reviewIndex < assistantMessages.length
      ? reviewIndex
      : Math.max(0, assistantMessages.length - 1);
  const currentQuestion = assistantMessages[activeStepIndex] ?? null;
  const isViewingPastQuestion =
    assistantMessages.length > 0 && activeStepIndex < assistantMessages.length - 1;

  // Find user's answer immediately following a past question when browsing backwards
  const pastAnswerForCurrent = (() => {
    if (!isViewingPastQuestion || !currentQuestion) return null;
    const msgPos = conversation.findIndex((m) => m.id === currentQuestion.id);
    if (msgPos >= 0 && conversation[msgPos + 1]?.role === 'user') {
      return conversation[msgPos + 1].content;
    }
    return null;
  })();

  const aiOptions = (currentQuestion?.suggestedOptions ?? []).filter(
    (opt) => typeof opt === 'string' && opt.trim().length > 0 && opt.trim() !== '[object Object]',
  );
  const inbuiltFallbackBySection: Record<string, string[]> = {
    A: [
      'Sell products or services online',
      'Generate leads & inquiries',
      'Launch a SaaS or web app',
      'Build brand presence & portfolio',
    ],
    B: [
      'Business / Corporate Website',
      'E-commerce Online Store',
      'SaaS / Web Application',
      'Portfolio / Booking Platform',
    ],
    C: [
      'Minimal & Clean (Light Mode)',
      'Modern & Bold (Dark Mode)',
      'Corporate & Trustworthy',
      'Editorial & Luxury',
    ],
    D: [
      'User Accounts & Dashboards',
      'Payment Gateway & Checkout',
      'Search, Filters & Booking',
      'Admin Panel & Analytics',
    ],
    E: [
      'Recommend the best stack for me',
      'Fast SEO-optimized React / Next.js',
      'Full-stack with Auth & Database',
      'High security & scalable cloud hosting',
    ],
    F: [
      'I already have copy & images',
      'I need copywriting created',
      'I need logo & visual assets',
      'Mix of existing & new content',
    ],
    G: [
      'Under $1,000 · 2–3 weeks',
      '$1,000 – $3,000 · 4 weeks',
      '$3,000 – $7,500 · 6–8 weeks',
      'Flexible — recommend best budget',
    ],
    H: [
      'Everything looks good — finalize',
      'Add mobile app support later',
      'Include ongoing maintenance',
      'Add multi-language support',
    ],
  };
  const currentSecCode = (currentQuestion?.category ?? 'A').trim().charAt(0).toUpperCase();
  const currentOptions =
    aiOptions.length >= 2
      ? aiOptions
      : inbuiltFallbackBySection[currentSecCode] ?? inbuiltFallbackBySection['A'];

  const toggleOption = (opt: string) => {
    setSelectedOptions((prev) =>
      prev.includes(opt) ? prev.filter((item) => item !== opt) : [...prev, opt],
    );
  };

  const composedAnswer = (() => {
    const parts: string[] = [];
    if (selectedOptions.length > 0) parts.push(selectedOptions.join(', '));
    if (input.trim()) parts.push(input.trim());
    return parts.join('\nExtra details: ');
  })();

  const isInterviewComplete = Boolean(
    readyForConfirmation ||
      project.interviewComplete ||
      project.interviewProgress >= 95 ||
      completedSections.length >= 8,
  );
  const isPublished = project.status === 'published';

  const handleSubmitStep = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isViewingPastQuestion) {
      setReviewIndex(null);
      return;
    }
    if (isInterviewComplete && !composedAnswer.trim()) {
      handlePublish();
      return;
    }
    if (!composedAnswer.trim() || sending) return;
    sendMessage(composedAnswer);
  };

  const optionLetters = ['A', 'B', 'C', 'D', 'E', 'F'];

  return (
    <div className="space-y-5">
      {/* Studio Top Bar */}
      <div className="studio-card p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={onBack}
            className="p-2 rounded-lg border border-[#E2E8F0] text-[#101D35] hover:bg-[#F4F6FA] transition-colors cursor-pointer"
            aria-label="Back to projects"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-lg font-bold tracking-tight text-[#101D35]">
                {project.title}
              </h2>
              {weboraInfo && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#EEF3FB] text-[#315EAB] border border-[#315EAB]/20">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  Webora RAG · {weboraInfo.totalDocuments} docs
                  {weboraInfo.activeLlmProvider === 'groq' ? ` · Groq` : ''}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-[#64748B]">
              {project.websiteType} · {project.status} · Discovery progress{' '}
              <span className="font-mono font-semibold text-[#101D35] tabular-nums">
                {project.interviewProgress}%
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handlePreviewTxt}
            disabled={loadingTxt}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#101D35] bg-white border border-[#E3E9F2] hover:border-[#315EAB] rounded-lg disabled:opacity-60 cursor-pointer"
          >
            <Eye className="w-4 h-4 text-[#315EAB]" />
            Preview .TXT
          </button>

          <button
            type="button"
            onClick={handleDownloadTxt}
            disabled={loadingTxt}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#315EAB] hover:bg-[#254B8C] rounded-lg disabled:opacity-60 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            {loadingTxt ? 'Building .TXT...' : 'Download .TXT'}
          </button>

          <button
            type="button"
            onClick={handleGeneratePdf}
            disabled={generatingPdf}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#101D35] bg-[#F5F7FB] border border-[#E3E9F2] hover:border-[#315EAB] rounded-lg disabled:opacity-60 cursor-pointer"
          >
            <FileText className="w-4 h-4 text-[#315EAB]" />
            {generatingPdf
              ? 'Generating PDF...'
              : pdfs.length > 0
                ? 'Regenerate PRD PDF'
                : 'Generate PRD PDF'}
          </button>

          <button
            type="button"
            onClick={handlePublish}
            disabled={publishing}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors disabled:opacity-60 cursor-pointer ${
              project.status === 'published'
                ? 'bg-white text-[#101D35] border border-[#E3E9F2] hover:bg-[#F5F7FB]'
                : 'bg-[#101D35] text-white hover:bg-[#1A2D4F]'
            }`}
          >
            <Globe className="w-4 h-4" />
            {project.status === 'published' ? 'Unpublish' : 'Publish to Freelancers'}
          </button>
        </div>
      </div>

      {/* Progress Track */}
      <div className="studio-card px-5 py-4">
        <div className="flex items-center justify-between text-xs mb-2.5">
          <span className="font-semibold text-[#101D35]">Interview Coverage (Sections A–H)</span>
          <span className="font-mono font-semibold text-[#315EAB] tabular-nums">
            {project.interviewProgress}% complete
          </span>
        </div>
        <div className="h-2 bg-[#E2E8F0] rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-[#315EAB] to-[#5B8DEF] rounded-full transition-all duration-500 ease-out"
            style={{ width: `${project.interviewProgress}%` }}
          />
        </div>
        <div className="mt-3.5 flex flex-wrap gap-1.5 text-[11px]">
          {SECTION_CODES.map((sec) => {
            const done = completedSections.some((c) => c.startsWith(sec.slice(0, 2)));
            const isCurrent = lastAssistantMsg?.category?.startsWith(sec.slice(0, 2));
            return (
              <span
                key={sec}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border transition-colors ${
                  done
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800 font-semibold'
                    : isCurrent
                      ? 'bg-[#EEF3FB] border-[#315EAB]/40 text-[#315EAB] font-semibold'
                      : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B]'
                }`}
              >
                {done && <Check className="w-3 h-3" />}
                {sec}
              </span>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          {notice}
        </div>
      )}

      {readyForConfirmation && pdfs.length === 0 && (
        <div className="p-4 rounded-xl bg-[#EEF3FB] border border-[#315EAB]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-[#315EAB] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-[#101D35]">
                Ready for final confirmation
              </p>
              <p className="text-xs text-[#52627A]">
                Review or edit your structured brief, then export your Webora AI requirements as a .TXT document or agency-grade PDF.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadTxt}
              disabled={loadingTxt}
              className="px-4 py-2 text-xs font-semibold text-[#315EAB] bg-white border border-[#315EAB]/40 hover:bg-[#EEF3FB] rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              Download .TXT
            </button>
            <button
              type="button"
              onClick={handleGeneratePdf}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#315EAB] hover:bg-[#254B8C] rounded-lg whitespace-nowrap cursor-pointer"
            >
              Confirm & Generate PDF
            </button>
          </div>
        </div>
      )}

      {/* Main Mobile-Friendly Segmented Switch */}
      <div className="flex lg:hidden items-center gap-1 p-1 bg-[#E3E9F2]/60 rounded-lg">
        {(['chat', 'brief', 'files'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`flex-1 py-2 text-xs font-semibold rounded-md capitalize cursor-pointer ${
              activeTab === tab ? 'bg-white text-[#101D35] shadow-xs' : 'text-[#52627A]'
            }`}
          >
            {tab === 'chat' ? 'AI Interview' : tab === 'brief' ? 'Edit Brief' : `PDFs & Files (${pdfs.length + attachments.length})`}
          </button>
        ))}
      </div>

      {/* Split-Pane Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Single-Question MCQ AI Consultant Wizard */}
        <section
          className={`lg:col-span-7 studio-card flex flex-col min-h-[600px] overflow-hidden ${
            activeTab !== 'chat' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Wizard Header */}
          <div className="px-6 py-4 border-b border-[#E2E8F0] bg-gradient-to-r from-[#FFFFFF] via-[#FFFFFF] to-[#F4F7FD] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#101D35] to-[#315EAB] text-white flex items-center justify-center shrink-0 shadow-xs">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-display text-sm font-bold text-[#101D35]">
                    Webora RAG AI Consultant
                  </h3>
                  {assistantMessages.length > 0 && (
                    <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#101D35] text-white tabular-nums">
                      Q{activeStepIndex + 1} / {assistantMessages.length}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#64748B]">
                  {weboraInfo
                    ? `One question at a time · ${weboraInfo.totalDocuments} docs · ${weboraInfo.activeLlmProvider === 'groq' ? 'Groq AI' : weboraInfo.activeLlmProvider === 'gemini' ? 'Gemini' : 'Guided RAG'}`
                    : 'Guided discovery · Choose options or write your own answer'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {conversation.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowHistoryModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-medium text-[#101D35] hover:border-[#315EAB] hover:text-[#315EAB] transition-colors cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" />
                  History ({conversation.length})
                </button>
              )}
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-medium text-[#101D35] hover:border-[#315EAB] hover:text-[#315EAB] transition-colors cursor-pointer shrink-0">
                <Paperclip className="w-3.5 h-3.5" />
                Attach
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  className="hidden"
                  onChange={handleUploadAttachment}
                />
              </label>
            </div>
          </div>

          {/* Focused Single-Question Stage */}
          <form onSubmit={handleSubmitStep} className="flex-1 flex flex-col bg-[#FCFDFE]">
            <div className="flex-1 p-6 sm:p-8 flex flex-col justify-center">
              {sending ? (
                <div className="question-enter py-16 text-center space-y-4">
                  <div className="w-12 h-12 mx-auto rounded-2xl bg-[#EEF3FB] text-[#315EAB] border border-[#315EAB]/20 flex items-center justify-center">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div className="space-y-1.5">
                    <p className="font-display text-base font-bold text-[#101D35]">
                      Preparing your next question…
                    </p>
                    <p className="text-xs text-[#64748B]">
                      Searching Webora RAG knowledge base and tailoring options to your project
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white border border-[#E2E8F0]">
                    <span className="w-2 h-2 rounded-full bg-[#315EAB] typing-dot" />
                    <span className="w-2 h-2 rounded-full bg-[#315EAB] typing-dot" />
                    <span className="w-2 h-2 rounded-full bg-[#315EAB] typing-dot" />
                  </div>
                </div>
              ) : !currentQuestion ? (
                <div className="py-16 text-center space-y-2">
                  <p className="font-display text-base font-bold text-[#101D35]">
                    Initializing your AI consultation…
                  </p>
                  <p className="text-xs text-[#64748B]">
                    Your first guided question will appear in a moment.
                  </p>
                </div>
              ) : (
                <div key={currentQuestion.id} className="question-enter space-y-6">
                  {/* Section Badge + Review Banner */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EEF3FB] border border-[#315EAB]/20 text-[11px] font-semibold tracking-wide text-[#315EAB]">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#315EAB]" />
                      {currentQuestion.category || 'Guided Discovery'}
                    </span>
                    {isViewingPastQuestion && (
                      <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-full">
                        Viewing previous question
                      </span>
                    )}
                  </div>

                  {/* Single Focused Question */}
                  <div className="space-y-2">
                    <h4 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#101D35] leading-snug text-balance">
                      {currentQuestion.content}
                    </h4>
                    <p className="text-xs text-[#64748B]">
                      {isViewingPastQuestion
                        ? 'Your recorded answer for this step is shown below.'
                        : currentOptions.length > 0
                          ? 'Select one or more options below, add extra details, or write something completely different.'
                          : 'Write your answer freely in your own words — as brief or detailed as you like.'}
                    </p>
                  </div>

                  {/* Past Answer View vs Conditional MCQ Options + Writing Box */}
                  {isViewingPastQuestion ? (
                    <div className="p-5 rounded-xl bg-white border border-[#E2E8F0] shadow-xs space-y-1.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                        Your Answer
                      </p>
                      <p className="text-sm font-medium text-[#101D35] whitespace-pre-wrap leading-relaxed">
                        {pastAnswerForCurrent || '(No answer recorded)'}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-5">
                      {currentOptions.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {currentOptions.map((opt, idx) => {
                            const selected = selectedOptions.includes(opt);
                            return (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => toggleOption(opt)}
                                className={`mcq-card text-left p-4 rounded-xl border flex items-start gap-3 cursor-pointer ${
                                  selected
                                    ? 'mcq-card-selected'
                                    : 'bg-white border-[#E2E8F0]'
                                }`}
                              >
                                <span
                                  className={`w-7 h-7 rounded-lg font-mono text-xs font-bold flex items-center justify-center shrink-0 transition-colors ${
                                    selected
                                      ? 'bg-[#315EAB] text-white'
                                      : 'bg-[#F1F5F9] text-[#475569] border border-[#E2E8F0]'
                                  }`}
                                >
                                  {selected ? <Check className="w-3.5 h-3.5" /> : optionLetters[idx] || idx + 1}
                                </span>
                                <span
                                  className={`text-sm leading-snug pt-0.5 ${
                                    selected ? 'font-semibold text-[#101D35]' : 'font-medium text-[#334155]'
                                  }`}
                                >
                                  {opt}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label
                            htmlFor="open-answer-input"
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#101D35]"
                          >
                            <PenLine className="w-3.5 h-3.5 text-[#315EAB]" />
                            {currentOptions.length > 0
                              ? selectedOptions.length > 0
                                ? 'Add extra details (optional)'
                                : 'Or write your own answer'
                              : 'Your Answer'}
                          </label>
                          <div className="flex items-center gap-3">
                            {selectedOptions.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setSelectedOptions([])}
                                className="text-[11px] font-medium text-[#64748B] hover:text-[#101D35] cursor-pointer"
                              >
                                Clear selected ({selectedOptions.length})
                              </button>
                            )}
                            {input.trim().length > 0 && (
                              <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                                {input.trim().length} chars
                              </span>
                            )}
                          </div>
                        </div>
                        <textarea
                          id="open-answer-input"
                          rows={currentOptions.length > 0 ? 3 : 5}
                          autoFocus={currentOptions.length === 0}
                          value={input}
                          onChange={(e) => setInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                              e.preventDefault();
                              handleSubmitStep();
                            }
                          }}
                          placeholder={
                            currentOptions.length > 0
                              ? 'Add specific details, examples, or write something completely different…'
                              : 'Describe your answer in detail — goals, features, style, preferences, or anything else on your mind…'
                          }
                          className={`w-full px-4 py-3.5 text-sm leading-relaxed bg-white border border-[#E2E8F0] rounded-xl shadow-xs focus:outline-none focus:border-[#315EAB] focus:ring-2 focus:ring-[#315EAB]/15 resize-y placeholder:text-[#94A3B8] ${
                            currentOptions.length > 0 ? 'min-h-[96px]' : 'min-h-[140px]'
                          }`}
                        />
                        <p className="text-[11px] text-[#94A3B8]">
                          Press <kbd className="px-1.5 py-0.5 rounded bg-[#F1F5F9] border border-[#E2E8F0] font-mono text-[10px] text-[#475569]">Ctrl/⌘ + Enter</kbd> to submit and move to the next question.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Completion & Publish Card when all AI questions are done */}
                  {isInterviewComplete && !isViewingPastQuestion && (
                    <div className="p-4 rounded-xl bg-gradient-to-r from-[#EEF3FB] to-[#F0FDF4] border border-[#315EAB]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="text-sm font-bold text-[#101D35]">
                            {isPublished ? 'Published to Freelancer Feed' : 'All AI Questions Complete'}
                          </p>
                          <p className="text-xs text-[#52627A]">
                            {isPublished
                              ? 'Your project is live in your Published section and the Freelancer Post Feed with your .TXT file and details.'
                              : 'Ready to publish! Clicking Publish Project posts it to your Published section and the Freelancer Post Feed with your .TXT file and details.'}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#101D35] bg-white border border-[#E2E8F0] hover:border-[#315EAB] rounded-lg cursor-pointer">
                          <Upload className="w-3.5 h-3.5 text-[#315EAB]" />
                          {attachments.some((a) => a.mimeType === 'application/pdf')
                            ? 'Upload Another PDF'
                            : 'Upload PDF'}
                          <input
                            type="file"
                            accept="application/pdf"
                            className="hidden"
                            onChange={(e) => {
                              setUploadCategory('document');
                              handleUploadAttachment(e);
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={handlePreviewTxt}
                          disabled={loadingTxt}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#101D35] bg-white border border-[#E2E8F0] hover:border-[#315EAB] rounded-lg cursor-pointer disabled:opacity-60"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#315EAB]" />
                          Preview .TXT
                        </button>
                        <button
                          type="button"
                          onClick={handlePublish}
                          disabled={publishing}
                          className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer disabled:opacity-60"
                        >
                          <Globe className="w-3.5 h-3.5" />
                          {publishing
                            ? 'Updating…'
                            : isPublished
                              ? 'Unpublish'
                              : 'Publish Project'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Compact Webora RAG Reference Pills */}
                  {currentQuestion.ragReferences && currentQuestion.ragReferences.length > 0 && (
                    <div className="pt-2 border-t border-[#F1F5F9] flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8] mr-1">
                        Webora Context:
                      </span>
                      {currentQuestion.ragReferences.slice(0, 3).map((ref, idx) => (
                        <span
                          key={`${currentQuestion.id}-rag-${idx}`}
                          title={`${ref.dataset} (${ref.category})`}
                          className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#EEF3FB] text-[#315EAB] border border-[#315EAB]/15"
                        >
                          {ref.content.slice(0, 28)}
                          {ref.content.length > 28 ? '…' : ''}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Bottom Step Navigation Bar */}
            <div className="px-6 py-4 border-t border-[#E2E8F0] bg-white flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={activeStepIndex <= 0 || sending}
                  onClick={() => setReviewIndex(Math.max(0, activeStepIndex - 1))}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-[#475569] border border-[#E2E8F0] rounded-lg hover:bg-[#F4F6FA] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Previous
                </button>

                {!isViewingPastQuestion && !sending && currentQuestion && (
                  <button
                    type="button"
                    onClick={() =>
                      sendMessage("I'm not sure — please recommend what's best for my website.")
                    }
                    className="px-3 py-2 text-xs font-semibold rounded-lg border border-[#315EAB]/25 bg-[#EEF3FB] text-[#315EAB] hover:bg-[#315EAB] hover:text-white transition-colors cursor-pointer"
                  >
                    Recommend best
                  </button>
                )}
              </div>

              {isViewingPastQuestion ? (
                <button
                  type="button"
                  onClick={() => setReviewIndex(null)}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-semibold text-white bg-[#101D35] hover:bg-[#1A2D4F] rounded-xl cursor-pointer"
                >
                  Back to Current Question
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : isInterviewComplete ? (
                <div className="flex flex-wrap items-center gap-2">
                  {composedAnswer.trim().length > 0 && (
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => sendMessage(composedAnswer)}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-[#315EAB] bg-white border border-[#315EAB]/40 hover:bg-[#EEF3FB] rounded-xl cursor-pointer disabled:opacity-50"
                    >
                      Save Extra Answer
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={publishing}
                    onClick={handlePublish}
                    className={`inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white rounded-xl shadow-xs cursor-pointer transition-colors disabled:opacity-50 ${
                      isPublished
                        ? 'bg-[#101D35] hover:bg-[#1A2D4F]'
                        : 'bg-emerald-600 hover:bg-emerald-700'
                    }`}
                  >
                    <Globe className="w-4 h-4" />
                    {publishing
                      ? 'Publishing…'
                      : isPublished
                        ? 'Published ✓ (Unpublish)'
                        : 'Publish Project'}
                  </button>
                </div>
              ) : (
                <button
                  type="submit"
                  disabled={sending || !composedAnswer.trim()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#315EAB] hover:bg-[#254B8C] rounded-xl shadow-xs disabled:opacity-45 cursor-pointer transition-colors"
                >
                  Next Question
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </form>
        </section>

        {/* Right: Structured Brief Editor + PDF Archive + Reference Files */}
        <aside className="lg:col-span-5 space-y-5">
          {/* Structured Editable Brief */}
          <div
            className={`bg-white border border-[#E3E9F2] rounded-xl p-5 space-y-4 ${
              activeTab === 'chat' ? 'hidden lg:block' : activeTab === 'brief' ? 'block' : 'hidden lg:block'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-[#101D35]">
                Structured Project Brief
              </h3>
              <button
                type="button"
                onClick={handleSaveBriefEdits}
                disabled={savingBrief}
                className="text-xs font-semibold text-[#315EAB] hover:underline disabled:opacity-50 cursor-pointer"
              >
                {savingBrief ? 'Saving...' : 'Save edits'}
              </button>
            </div>

            {brief.openConflicts && brief.openConflicts.length > 0 && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Scope considerations to verify
                </div>
                {brief.openConflicts.map((c, i) => (
                  <p key={i}>· {c}</p>
                ))}
              </div>
            )}

            <div className="space-y-3 text-xs max-h-[360px] overflow-y-auto pr-1">
              <div>
                <label className="block font-semibold text-[#78869B] mb-1">Project Name</label>
                <input
                  value={brief.projectName ?? project.title}
                  onChange={(e) => setBrief((b) => ({ ...b, projectName: e.target.value }))}
                  className="w-full px-3 py-2 text-xs border border-[#E3E9F2] rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-[#78869B] mb-1">Website Type</label>
                  <input
                    value={brief.websiteType ?? project.websiteType}
                    onChange={(e) => setBrief((b) => ({ ...b, websiteType: e.target.value }))}
                    className="w-full px-3 py-2 text-xs border border-[#E3E9F2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#78869B] mb-1">Industry</label>
                  <input
                    value={brief.industry ?? project.businessCategory}
                    onChange={(e) => setBrief((b) => ({ ...b, industry: e.target.value }))}
                    className="w-full px-3 py-2 text-xs border border-[#E3E9F2] rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[#78869B] mb-1">Purpose / Goal</label>
                <textarea
                  rows={2}
                  value={brief.businessPurpose ?? ''}
                  onChange={(e) => setBrief((b) => ({ ...b, businessPurpose: e.target.value }))}
                  className="w-full px-3 py-2 text-xs border border-[#E3E9F2] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#78869B] mb-1">Target Audience</label>
                <input
                  value={brief.targetAudience ?? ''}
                  onChange={(e) => setBrief((b) => ({ ...b, targetAudience: e.target.value }))}
                  className="w-full px-3 py-2 text-xs border border-[#E3E9F2] rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-[#78869B] mb-1">Primary Color</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={brief.primaryColor || '#101D35'}
                      onChange={(e) => setBrief((b) => ({ ...b, primaryColor: e.target.value }))}
                      className="w-8 h-8 border border-[#E3E9F2] rounded cursor-pointer"
                    />
                    <input
                      value={brief.primaryColor || '#101D35'}
                      onChange={(e) => setBrief((b) => ({ ...b, primaryColor: e.target.value }))}
                      className="w-full px-2.5 py-1.5 font-mono text-xs border border-[#E3E9F2] rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-[#78869B] mb-1">Secondary Color</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={brief.secondaryColor || '#315EAB'}
                      onChange={(e) => setBrief((b) => ({ ...b, secondaryColor: e.target.value }))}
                      className="w-8 h-8 border border-[#E3E9F2] rounded cursor-pointer"
                    />
                    <input
                      value={brief.secondaryColor || '#315EAB'}
                      onChange={(e) => setBrief((b) => ({ ...b, secondaryColor: e.target.value }))}
                      className="w-full px-2.5 py-1.5 font-mono text-xs border border-[#E3E9F2] rounded-lg"
                    />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-[#78869B] mb-1">Budget Range</label>
                  <input
                    value={brief.budgetLabel ?? project.budgetLabel}
                    onChange={(e) => setBrief((b) => ({ ...b, budgetLabel: e.target.value }))}
                    placeholder="$5,000 – $10,000"
                    className="w-full px-3 py-2 text-xs border border-[#E3E9F2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#78869B] mb-1">Timeline</label>
                  <input
                    value={brief.deliveryTimeline ?? project.deliveryTimeline}
                    onChange={(e) => setBrief((b) => ({ ...b, deliveryTimeline: e.target.value }))}
                    placeholder="6–8 weeks"
                    className="w-full px-3 py-2 text-xs border border-[#E3E9F2] rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[#78869B] mb-1">
                  Core Features (comma-separated)
                </label>
                <input
                  value={(brief.features ?? []).join(', ')}
                  onChange={(e) =>
                    setBrief((b) => ({
                      ...b,
                      features: e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    }))
                  }
                  className="w-full px-3 py-2 text-xs border border-[#E3E9F2] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#78869B] mb-1">
                  Additional Notes
                </label>
                <textarea
                  rows={2}
                  value={brief.additionalNotes ?? ''}
                  onChange={(e) => setBrief((b) => ({ ...b, additionalNotes: e.target.value }))}
                  className="w-full px-3 py-2 text-xs border border-[#E3E9F2] rounded-lg"
                />
              </div>
            </div>
          </div>

          {/* Generated TXT Requirement Document */}
          <div
            className={`studio-card p-5 space-y-3 bg-gradient-to-br from-[#FFFFFF] to-[#F4F7FD] ${
              activeTab === 'chat' ? 'hidden lg:block' : activeTab === 'files' ? 'block' : 'hidden lg:block'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#EEF3FB] text-[#315EAB] flex items-center justify-center">
                <FileCode2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-[#101D35]">
                  Requirements Text (.TXT)
                </h3>
                <p className="text-[11px] text-[#64748B]">
                  Instant export from Webora RAG data
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={handlePreviewTxt}
                disabled={loadingTxt}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#101D35] bg-white border border-[#E2E8F0] hover:border-[#315EAB] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
              >
                <Eye className="w-3.5 h-3.5 text-[#315EAB]" />
                Preview .TXT
              </button>
              <button
                type="button"
                onClick={handleDownloadTxt}
                disabled={loadingTxt}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#315EAB] hover:bg-[#254B8C] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
              >
                <Download className="w-3.5 h-3.5" />
                Download .TXT
              </button>
            </div>
          </div>

          {/* Generated PDFs */}
          <div
            className={`bg-white border border-[#E3E9F2] rounded-xl p-5 space-y-3 ${
              activeTab === 'chat' ? 'hidden lg:block' : activeTab === 'files' ? 'block' : 'hidden lg:block'
            }`}
          >
            <h3 className="font-display text-sm font-bold text-[#101D35]">
              Project Requirement PDFs
            </h3>
            {pdfs.length === 0 ? (
              <p className="text-xs text-[#78869B]">
                No PDF generated yet. Complete or confirm your brief and click Generate PRD PDF.
              </p>
            ) : (
              <div className="divide-y divide-[#E3E9F2]">
                {pdfs.map((pdf) => (
                  <div key={pdf.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#101D35] truncate">
                        v{pdf.version} · {pdf.fileName}
                      </p>
                      <p className="text-[11px] text-[#78869B] tabular-nums">
                        {new Date(pdf.createdAt).toLocaleDateString()} ·{' '}
                        {Math.max(1, Math.round((pdf.sizeBytes ?? 1024) / 1024))} KB
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handlePreviewPdf(pdf)}
                        className="p-1.5 rounded-md border border-[#E3E9F2] hover:border-[#315EAB] text-[#101D35] cursor-pointer"
                        title="Preview PDF"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadPdf(pdf)}
                        className="p-1.5 rounded-md border border-[#E3E9F2] hover:border-[#315EAB] text-[#101D35] cursor-pointer"
                        title="Download PDF"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Reference Attachments */}
          <div
            className={`bg-white border border-[#E3E9F2] rounded-xl p-5 space-y-3 ${
              activeTab === 'chat' ? 'hidden lg:block' : activeTab === 'files' ? 'block' : 'hidden lg:block'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-[#101D35]">Reference Files</h3>
              <select
                value={uploadCategory}
                onChange={(e) =>
                  setUploadCategory(
                    e.target.value as 'reference' | 'logo' | 'screenshot' | 'document',
                  )
                }
                className="text-xs border border-[#E3E9F2] rounded-md px-2 py-1 bg-white"
              >
                <option value="reference">Reference</option>
                <option value="logo">Logo</option>
                <option value="screenshot">Screenshot</option>
                <option value="document">Document</option>
              </select>
            </div>
            <label className="w-full py-2.5 border border-dashed border-[#CBD5E1] hover:border-[#315EAB] rounded-lg flex items-center justify-center gap-2 text-xs font-medium text-[#52627A] cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Upload logo, screenshot, or PDF
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,application/pdf"
                className="hidden"
                onChange={handleUploadAttachment}
              />
            </label>
            {attachments.length > 0 && (
              <div className="divide-y divide-[#E3E9F2]">
                {attachments.map((att) => (
                  <div key={att.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#101D35] truncate">{att.fileName}</p>
                      <p className="text-[11px] text-[#78869B]">
                        {att.category} · {Math.max(1, Math.round(att.sizeBytes / 1024))} KB
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteAttachment(att.id)}
                      className="p-1 text-[#78869B] hover:text-red-600 cursor-pointer"
                      aria-label={`Remove ${att.fileName}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Interview History Modal */}
      {showHistoryModal && (
        <div
          className="fixed inset-0 z-50 bg-[#101D35]/70 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Consultation Q&A History"
        >
          <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[82vh] flex flex-col overflow-hidden border border-[#E2E8F0] shadow-2xl">
            <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between bg-[#FCFDFE]">
              <div>
                <h3 className="font-display text-sm font-bold text-[#101D35]">
                  Consultation Q&A History
                </h3>
                <p className="text-[11px] text-[#64748B]">
                  {conversation.length} total messages recorded in your project brief
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="p-1.5 rounded-lg text-[#64748B] hover:text-[#101D35] hover:bg-[#F4F6FA] cursor-pointer"
                aria-label="Close history"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-4 bg-[#FCFDFE]">
              {conversation.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`p-4 rounded-xl border ${
                      isUser
                        ? 'bg-[#101D35] text-white border-[#101D35] ml-8'
                        : 'bg-white text-[#17243A] border-[#E2E8F0] mr-8'
                    }`}
                  >
                    <p
                      className={`text-[10px] font-semibold uppercase tracking-wider mb-1 ${
                        isUser ? 'text-[#94A3B8]' : 'text-[#315EAB]'
                      }`}
                    >
                      {isUser ? 'Your Answer' : msg.category || 'Webora AI Consultant'}
                    </p>
                    <p className="text-sm whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Inline TXT Preview Modal */}
      {previewTxtContent !== null && (
        <div
          className="fixed inset-0 z-50 bg-[#101D35]/70 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Project Requirement Document TXT Preview"
        >
          <div className="bg-white rounded-2xl w-full max-w-4xl h-[86vh] flex flex-col overflow-hidden border border-[#E2E8F0] shadow-2xl">
            <div className="px-5 py-4 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3 bg-[#FCFDFE]">
              <div>
                <p className="font-display text-sm font-bold text-[#101D35]">
                  Project Requirement Document (.TXT)
                </p>
                <p className="text-[11px] text-[#64748B] font-mono tabular-nums">
                  {previewTxtContent.split('\n').length} lines · {previewTxtContent.length.toLocaleString()} chars · Webora RAG export
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(previewTxtContent).then(() => {
                      setCopiedTxt(true);
                      setTimeout(() => setCopiedTxt(false), 1800);
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#101D35] bg-white border border-[#E2E8F0] hover:border-[#315EAB] rounded-lg cursor-pointer"
                >
                  {copiedTxt ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedTxt ? 'Copied' : 'Copy Text'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadTxt}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#315EAB] hover:bg-[#254B8C] rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download .TXT
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTxtContent(null)}
                  className="px-3 py-1.5 text-xs font-semibold text-[#101D35] border border-[#E2E8F0] rounded-lg hover:bg-[#F4F6FA] cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
            <pre className="flex-1 overflow-auto p-6 bg-[#0F172A] text-[12px] font-mono text-[#E2E8F0] whitespace-pre-wrap leading-relaxed">
              {previewTxtContent}
            </pre>
          </div>
        </div>
      )}

      {/* Inline PDF Preview Modal */}
      {previewPdfId && previewPdfUrl && (
        <div className="fixed inset-0 z-50 bg-[#101D35]/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl w-full max-w-4xl h-[86vh] flex flex-col overflow-hidden border border-[#E3E9F2]">
            <div className="px-5 py-3.5 border-b border-[#E3E9F2] flex items-center justify-between">
              <p className="font-display text-sm font-bold text-[#101D35]">
                Project Requirement Document Preview
              </p>
              <button
                type="button"
                onClick={() => {
                  setPreviewPdfId(null);
                  if (previewPdfUrl) URL.revokeObjectURL(previewPdfUrl);
                  setPreviewPdfUrl(null);
                }}
                className="px-3 py-1.5 text-xs font-semibold text-[#101D35] border border-[#E3E9F2] rounded-md hover:bg-[#F5F7FB] cursor-pointer"
              >
                Close
              </button>
            </div>
            <iframe
              src={previewPdfUrl}
              title="Project Requirement Document PDF Preview"
              className="flex-1 w-full"
            />
          </div>
        </div>
      )}
    </div>
  );
};
