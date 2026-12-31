import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Bookmark,
  Briefcase,
  Building2,
  Check,
  Compass,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileText,
  Flag,
  LogOut,
  Mail,
  MapPin,
  Menu,
  MessageSquare,
  Phone,
  Plus,
  Search,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { MessagingCenter } from './MessagingCenter.tsx';
import { SmartImage } from './ui/SmartImage.tsx';
import type {
  FeedProject,
  GeneratedPdfMeta,
  ProjectAttachment,
  ProjectBriefData,
} from '../types.ts';

type FreelancerSection = 'feed' | 'applications' | 'portfolio' | 'messages' | 'notifications' | 'profile';
type FeedTab = 'discover' | 'recommended' | 'saved' | 'recent';

interface ProjectDetailPayload {
  project: FeedProject & { interviewComplete: boolean };
  requirements: { data: ProjectBriefData } | null;
  attachments?: ProjectAttachment[];
  pdfs: GeneratedPdfMeta[];
  customer: {
    displayName: string;
    companyName: string;
    industry: string;
    location: string;
    contactUnlocked: boolean;
    email: string | null;
    phone: string | null;
  };
  viewerApplication: {
    id: number;
    status: string;
    coverLetter: string;
    proposedPrice: number | null;
    estimatedTimeline: string;
  } | null;
  match: { score: number; breakdown: { summary: string; skillsScore: number; techScore: number; budgetScore: number } } | null;
}

interface MyApplicationItem {
  application: {
    id: number;
    projectId: number;
    status: string;
    proposedPrice: number | null;
    estimatedTimeline: string;
    matchScore: number;
    contactUnlocked: boolean;
    updatedAt: string;
  };
  project: {
    id: number;
    title: string;
    websiteType: string;
    businessCategory: string;
    budgetLabel: string;
    deliveryTimeline: string;
  };
}

export const FreelancerDashboard: React.FC = () => {
  const {
    user,
    freelancerProfile,
    portfolios,
    notifications,
    unreadNotifications,
    markAllNotificationsRead,
    refreshAccount,
    signOutUser,
    navigate,
  } = useAuth();

  const [section, setSection] = useState<FreelancerSection>('feed');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Feed filters
  const [tab, setTab] = useState<FeedTab>('discover');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [techFilter, setTechFilter] = useState('all');
  const [maxBudgetFilter, setMaxBudgetFilter] = useState('');
  const [sort, setSort] = useState<'recommended' | 'newest' | 'budget_high'>('recommended');
  const [feedItems, setFeedItems] = useState<FeedProject[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingFeed, setLoadingFeed] = useState(true);

  // Project Detail Drawer / Proposal Modal
  const [detail, setDetail] = useState<ProjectDetailPayload | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [coverLetter, setCoverLetter] = useState('');
  const [proposedPrice, setProposedPrice] = useState('');
  const [estimatedTimeline, setEstimatedTimeline] = useState('');
  const [portfolioHighlightUrl, setPortfolioHighlightUrl] = useState(
    freelancerProfile?.portfolioUrl ?? '',
  );
  const [submittingProposal, setSubmittingProposal] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [showReportBox, setShowReportBox] = useState(false);

  // Applications
  const [myApps, setMyApps] = useState<MyApplicationItem[]>([]);

  // Portfolio add form
  const [pTitle, setPTitle] = useState('');
  const [pCategory, setPCategory] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pUrl, setPUrl] = useState('');
  const [pTech, setPTech] = useState('');
  const [pImage, setPImage] = useState('');
  const [addingPortfolio, setAddingPortfolio] = useState(false);

  // Profile editor state
  const [fName, setFName] = useState(freelancerProfile?.fullName ?? '');
  const [fTitle, setFTitle] = useState(freelancerProfile?.professionalTitle ?? '');
  const [fBio, setFBio] = useState(freelancerProfile?.bio ?? '');
  const [fSkills, setFSkills] = useState((freelancerProfile?.skills ?? []).join(', '));
  const [fLangs, setFLangs] = useState((freelancerProfile?.languages ?? []).join(', '));
  const [fFrameworks, setFFrameworks] = useState((freelancerProfile?.frameworks ?? []).join(', '));
  const [fTools, setFTools] = useState((freelancerProfile?.designTools ?? []).join(', '));
  const [fCats, setFCats] = useState((freelancerProfile?.preferredCategories ?? []).join(', '));
  const [fYears, setFYears] = useState(String(freelancerProfile?.yearsExperience ?? 0));
  const [fRate, setFRate] = useState(String(freelancerProfile?.hourlyRate ?? 0));
  const [fMinBudget, setFMinBudget] = useState(String(freelancerProfile?.minProjectBudget ?? 0));
  const [fPortfolioUrl, setFPortfolioUrl] = useState(freelancerProfile?.portfolioUrl ?? '');
  const [fGithubUrl, setFGithubUrl] = useState(freelancerProfile?.githubUrl ?? '');
  const [fLocation, setFLocation] = useState(freelancerProfile?.location ?? '');
  const [fAvailability, setFAvailability] = useState<'available' | 'limited' | 'booked'>(
    freelancerProfile?.availability ?? 'available',
  );
  const [savingProfile, setSavingProfile] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewTxt, setPreviewTxt] = useState<{
    projectId: number;
    title: string;
    content: string;
  } | null>(null);
  const [copiedTxt, setCopiedTxt] = useState(false);
  const [previewPdf, setPreviewPdf] = useState<{ url: string; fileName: string } | null>(null);

  useEffect(() => {
    if (!freelancerProfile) return;
    setFName(freelancerProfile.fullName);
    setFTitle(freelancerProfile.professionalTitle);
    setFBio(freelancerProfile.bio);
    setFSkills(freelancerProfile.skills.join(', '));
    setFLangs(freelancerProfile.languages.join(', '));
    setFFrameworks(freelancerProfile.frameworks.join(', '));
    setFTools(freelancerProfile.designTools.join(', '));
    setFCats(freelancerProfile.preferredCategories.join(', '));
    setFYears(String(freelancerProfile.yearsExperience));
    setFRate(String(freelancerProfile.hourlyRate));
    setFMinBudget(String(freelancerProfile.minProjectBudget));
    setFPortfolioUrl(freelancerProfile.portfolioUrl);
    setFGithubUrl(freelancerProfile.githubUrl);
    setFLocation(freelancerProfile.location);
    setFAvailability(freelancerProfile.availability);
    setPortfolioHighlightUrl((prev) => prev || freelancerProfile.portfolioUrl);
  }, [freelancerProfile]);

  const loadFeed = useCallback(
    async (pageNum = 1, append = false) => {
      setLoadingFeed(true);
      try {
        const params = new URLSearchParams({
          tab,
          sort,
          page: String(pageNum),
          limit: '9',
        });
        if (search.trim()) params.set('search', search.trim());
        if (categoryFilter !== 'all') params.set('category', categoryFilter);
        if (techFilter !== 'all') params.set('tech', techFilter);
        if (maxBudgetFilter.trim()) params.set('minBudget', maxBudgetFilter.trim());

        const res = await authFetch(`/api/feed?${params.toString()}`);
        if (res.ok) {
          const json = await res.json();
          setFeedItems((prev) => (append ? [...prev, ...(json.items ?? [])] : json.items ?? []));
          setHasMore(Boolean(json.hasMore));
          setPage(pageNum);
        }
      } catch {
        setError('Unable to load project feed.');
      } finally {
        setLoadingFeed(false);
      }
    },
    [tab, sort, search, categoryFilter, techFilter, maxBudgetFilter],
  );

  useEffect(() => {
    if (section === 'feed') loadFeed(1, false);
  }, [section, loadFeed]);

  const loadMyApplications = useCallback(async () => {
    const res = await authFetch('/api/applications/mine');
    if (res.ok) {
      const json = await res.json();
      setMyApps(json.applications ?? []);
    }
  }, []);

  useEffect(() => {
    if (section === 'applications') loadMyApplications();
  }, [section, loadMyApplications]);

  const openProjectDetail = async (projectId: number) => {
    setLoadingDetail(true);
    setError(null);
    setShowReportBox(false);
    try {
      const res = await authFetch(`/api/projects/${projectId}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not load project.');
      setDetail(json);
      setCoverLetter(json.viewerApplication?.coverLetter ?? '');
      setProposedPrice(
        json.viewerApplication?.proposedPrice ? String(json.viewerApplication.proposedPrice) : '',
      );
      setEstimatedTimeline(json.viewerApplication?.estimatedTimeline ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open project.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const toggleSave = async (projectId: number) => {
    const res = await authFetch(`/api/projects/${projectId}/save`, { method: 'POST' });
    if (res.ok) {
      const json = await res.json();
      setFeedItems((prev) =>
        prev.map((item) => (item.id === projectId ? { ...item, isSaved: json.saved } : item)),
      );
    }
  };

  const handleQuickInterest = async (projectId: number) => {
    const res = await authFetch(`/api/projects/${projectId}/apply`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'interest' }),
    });
    if (res.ok) {
      setFeedItems((prev) =>
        prev.map((item) =>
          item.id === projectId ? { ...item, applicationStatus: 'interested' } : item,
        ),
      );
      setNotice('Interest sent! The client has been notified.');
    }
  };

  const handleSubmitProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSubmittingProposal(true);
    setError(null);
    try {
      const res = await authFetch(`/api/projects/${detail.project.id}/apply`, {
        method: 'POST',
        body: JSON.stringify({
          mode: 'proposal',
          coverLetter: coverLetter.trim(),
          proposedPrice: proposedPrice ? Number(proposedPrice) : null,
          estimatedTimeline: estimatedTimeline.trim(),
          portfolioHighlightUrl: portfolioHighlightUrl.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not submit proposal.');
      setNotice('Proposal submitted and client notified.');
      setDetail(null);
      loadFeed(1, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Proposal submission failed.');
    } finally {
      setSubmittingProposal(false);
    }
  };

  const handleDownloadPdf = async (pdfId: number, fileName: string) => {
    const res = await authFetch(`/api/pdfs/${pdfId}/download`);
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handlePreviewProjectPdf = async (project: FeedProject) => {
    setError(null);
    try {
      const endpoint = project.uploadedPdf
        ? `/api/projects/${project.id}/attachments/${project.uploadedPdf.id}/download?inline=1`
        : project.latestPdfId
          ? `/api/pdfs/${project.latestPdfId}/download?inline=1`
          : `/api/projects/${project.id}/pdf?inline=1`;
      const fileName =
        project.uploadedPdf?.fileName || `${project.title || 'project'}-requirements.pdf`;
      const res = await authFetch(endpoint);
      if (!res.ok) throw new Error('Unable to preview PDF.');
      const blob = await res.blob();
      if (previewPdf?.url) URL.revokeObjectURL(previewPdf.url);
      setPreviewPdf({ url: URL.createObjectURL(blob), fileName });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to preview PDF.');
    }
  };

  const handleDownloadProjectPdf = async (project: FeedProject) => {
    setError(null);
    try {
      const endpoint = project.uploadedPdf
        ? `/api/projects/${project.id}/attachments/${project.uploadedPdf.id}/download`
        : project.latestPdfId
          ? `/api/pdfs/${project.latestPdfId}/download`
          : `/api/projects/${project.id}/pdf`;
      const fileName =
        project.uploadedPdf?.fileName || `${project.title || 'project'}-requirements.pdf`;
      const res = await authFetch(endpoint);
      if (!res.ok) throw new Error('Unable to download PDF.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download PDF.');
    }
  };

  const handlePreviewGeneratedPdf = async (pdfId: number, fileName: string) => {
    setError(null);
    try {
      const res = await authFetch(`/api/pdfs/${pdfId}/download?inline=1`);
      if (!res.ok) throw new Error('Unable to preview PDF.');
      const blob = await res.blob();
      if (previewPdf?.url) URL.revokeObjectURL(previewPdf.url);
      setPreviewPdf({ url: URL.createObjectURL(blob), fileName });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to preview PDF.');
    }
  };

  const handlePreviewUploadedPdf = async (
    projectId: number,
    attachmentId: number,
    fileName: string,
  ) => {
    setError(null);
    try {
      const res = await authFetch(
        `/api/projects/${projectId}/attachments/${attachmentId}/download?inline=1`,
      );
      if (!res.ok) throw new Error('Unable to preview uploaded PDF.');
      const blob = await res.blob();
      if (previewPdf?.url) URL.revokeObjectURL(previewPdf.url);
      setPreviewPdf({ url: URL.createObjectURL(blob), fileName });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to preview uploaded PDF.');
    }
  };

  const handleDownloadUploadedPdf = async (
    projectId: number,
    attachmentId: number,
    fileName: string,
  ) => {
    setError(null);
    try {
      const res = await authFetch(
        `/api/projects/${projectId}/attachments/${attachmentId}/download`,
      );
      if (!res.ok) throw new Error('Unable to download uploaded PDF.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download uploaded PDF.');
    }
  };

  const handlePreviewTxt = async (projectId: number, title: string) => {
    setError(null);
    try {
      const res = await authFetch(`/api/projects/${projectId}/txt?inline=1`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({ error: 'Unable to load TXT file.' }));
        throw new Error(j.error ?? 'Unable to load TXT file.');
      }
      const content = await res.text();
      setPreviewTxt({ projectId, title, content });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to preview TXT document.');
    }
  };

  const handleDownloadTxt = async (projectId: number, title: string) => {
    setError(null);
    try {
      const res = await authFetch(`/api/projects/${projectId}/txt`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({ error: 'Unable to download TXT file.' }));
        throw new Error(j.error ?? 'Unable to download TXT file.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const slug =
        (title || 'project')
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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download TXT document.');
    }
  };

  const handleReportProject = async () => {
    if (!detail || !reportReason.trim()) return;
    const res = await authFetch('/api/reports', {
      method: 'POST',
      body: JSON.stringify({
        targetType: 'project',
        targetId: detail.project.id,
        reason: reportReason.trim(),
      }),
    });
    if (res.ok) {
      setNotice('Report submitted to administrators for review.');
      setShowReportBox(false);
      setReportReason('');
    }
  };

  const handlePortfolioFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPImage(String(reader.result ?? ''));
    reader.readAsDataURL(file);
  };

  const handleAddPortfolio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pTitle.trim()) return;
    setAddingPortfolio(true);
    try {
      const res = await authFetch('/api/portfolios', {
        method: 'POST',
        body: JSON.stringify({
          title: pTitle.trim(),
          category: pCategory.trim(),
          description: pDesc.trim(),
          projectUrl: pUrl.trim(),
          technologies: pTech
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          imageData: pImage,
        }),
      });
      if (!res.ok) {
        const j = await res.json();
        throw new Error(j.error ?? 'Failed to add portfolio item.');
      }
      setPTitle('');
      setPCategory('');
      setPDesc('');
      setPUrl('');
      setPTech('');
      setPImage('');
      await refreshAccount();
      setNotice('Portfolio item added.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save portfolio item.');
    } finally {
      setAddingPortfolio(false);
    }
  };

  const handleDeletePortfolio = async (id: number) => {
    const res = await authFetch(`/api/portfolios/${id}`, { method: 'DELETE' });
    if (res.ok) await refreshAccount();
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const toArr = (s: string) =>
        Array.from(new Set(s.split(',').map((x) => x.trim()).filter(Boolean)));
      const res = await authFetch('/api/profile/freelancer', {
        method: 'PUT',
        body: JSON.stringify({
          fullName: fName.trim(),
          photoUrl: freelancerProfile?.photoUrl ?? user?.photoUrl ?? '',
          professionalTitle: fTitle.trim(),
          bio: fBio.trim(),
          yearsExperience: Number(fYears) || 0,
          hourlyRate: Number(fRate) || 0,
          minProjectBudget: Number(fMinBudget) || 0,
          portfolioUrl: fPortfolioUrl.trim(),
          githubUrl: fGithubUrl.trim(),
          location: fLocation.trim(),
          availability: fAvailability,
          skills: toArr(fSkills),
          languages: toArr(fLangs),
          frameworks: toArr(fFrameworks),
          designTools: toArr(fTools),
          preferredCategories: toArr(fCats),
          onboardingCompleted: true,
        }),
      });
      if (!res.ok) {
        const j = await res.json();
        throw new Error(j.error ?? 'Unable to update profile.');
      }
      await refreshAccount();
      setNotice('Freelancer profile updated — match scores refreshed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const navItems: Array<{ id: FreelancerSection; label: string; icon: React.ElementType; badge?: number }> = [
    { id: 'feed', label: 'Project Feed', icon: Compass },
    { id: 'applications', label: 'My Applications', icon: Briefcase },
    { id: 'portfolio', label: 'Portfolio', icon: Upload },
    { id: 'messages', label: 'Messages', icon: MessageSquare },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadNotifications },
    { id: 'profile', label: 'Profile & Skills', icon: User },
  ];

  return (
    <div className="min-h-screen bg-[#F5F7FB] flex">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-[#101D35] text-white flex flex-col transition-transform lg:translate-x-0 lg:static ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-6 flex items-center justify-between border-b border-white/10">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="font-display text-lg font-bold tracking-tight text-white cursor-pointer"
          >
            BriefReady
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden text-[#94A3B8] hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active ? 'bg-[#315EAB] text-white' : 'text-[#CBD5E1] hover:bg-white/10'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4" />
                  {item.label}
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="font-mono text-xs tabular-nums bg-white/20 px-1.5 py-0.5 rounded">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-2">
          {user?.isAdmin && (
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="w-full text-left px-3.5 py-2 text-xs font-medium text-[#5B8DEF] hover:text-white cursor-pointer"
            >
              Open Admin Console
            </button>
          )}
          <div className="px-3.5 py-2">
            <p className="text-xs font-semibold text-white truncate">
              {freelancerProfile?.fullName || user?.displayName || 'Freelancer'}
            </p>
            <p className="text-[11px] text-[#94A3B8] truncate">
              {freelancerProfile?.professionalTitle || user?.email}
            </p>
          </div>
          <button
            type="button"
            onClick={signOutUser}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-[#CBD5E1] hover:text-white hover:bg-white/10 rounded-lg cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-[#E3E9F2] px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-1.5 text-[#101D35] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-display text-base font-bold text-[#101D35] truncate">
              Freelancer Workspace / {navItems.find((i) => i.id === section)?.label}
            </h1>
          </div>
          <span className="hidden sm:inline text-xs text-[#78869B] whitespace-nowrap">
            {freelancerProfile?.availability === 'available'
              ? 'Available for new briefs'
              : freelancerProfile?.availability || 'Set availability in profile'}
          </span>
        </header>

        <main className="flex-1 p-5 sm:p-6 max-w-[1160px] w-full mx-auto space-y-6">
          {error && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex justify-between">
              <span>{error}</span>
              <button type="button" onClick={() => setError(null)} className="font-semibold cursor-pointer">
                Dismiss
              </button>
            </div>
          )}
          {notice && (
            <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex justify-between">
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice(null)} className="font-semibold cursor-pointer">
                Dismiss
              </button>
            </div>
          )}

          {section === 'feed' && (
            <div className="space-y-5">
              {/* Feed Filter & Discovery Controls */}
              <div className="bg-white border border-[#E3E9F2] rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1 p-1 bg-[#F5F7FB] rounded-lg border border-[#E3E9F2]">
                    {(
                      [
                        ['discover', 'All Briefs'],
                        ['recommended', 'Recommended'],
                        ['saved', 'Saved'],
                        ['recent', 'Recently Viewed'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setTab(id)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          tab === id
                            ? 'bg-white text-[#101D35] shadow-xs'
                            : 'text-[#78869B] hover:text-[#101D35]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <select
                    value={sort}
                    onChange={(e) =>
                      setSort(e.target.value as 'recommended' | 'newest' | 'budget_high')
                    }
                    className="px-3 py-2 text-xs font-medium border border-[#E3E9F2] rounded-lg bg-white"
                  >
                    <option value="recommended">Sort: Highest Match</option>
                    <option value="newest">Sort: Newest First</option>
                    <option value="budget_high">Sort: Highest Budget</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="relative">
                    <Search className="w-4 h-4 text-[#78869B] absolute left-3 top-2.5" />
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search titles, skills, stack..."
                      className="w-full pl-9 pr-3 py-2 text-xs border border-[#E3E9F2] rounded-lg focus:outline-none focus:border-[#315EAB]"
                    />
                  </div>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="px-3 py-2 text-xs border border-[#E3E9F2] rounded-lg bg-white"
                  >
                    <option value="all">All Categories</option>
                    <option value="business">Business Website</option>
                    <option value="commerce">E-Commerce</option>
                    <option value="saas">SaaS Platform</option>
                    <option value="portfolio">Portfolio</option>
                    <option value="booking">Booking Platform</option>
                    <option value="educational">Educational</option>
                    <option value="custom">Custom Web App</option>
                  </select>
                  <select
                    value={techFilter}
                    onChange={(e) => setTechFilter(e.target.value)}
                    className="px-3 py-2 text-xs border border-[#E3E9F2] rounded-lg bg-white"
                  >
                    <option value="all">All Technologies</option>
                    <option value="react">React</option>
                    <option value="next">Next.js</option>
                    <option value="node">Node.js</option>
                    <option value="postgres">PostgreSQL</option>
                    <option value="tailwind">Tailwind CSS</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    value={maxBudgetFilter}
                    onChange={(e) => setMaxBudgetFilter(e.target.value)}
                    placeholder="Min budget ($)"
                    className="px-3 py-2 text-xs border border-[#E3E9F2] rounded-lg font-mono tabular-nums"
                  />
                </div>
              </div>

              {/* Instagram-style Vertical Card Feed */}
              {loadingFeed && feedItems.length === 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="h-72 bg-white border border-[#E3E9F2] rounded-xl animate-pulse"
                    />
                  ))}
                </div>
              ) : feedItems.length === 0 ? (
                <div className="bg-white border border-[#E3E9F2] rounded-xl p-12 text-center">
                  <Compass className="w-8 h-8 text-[#78869B] mx-auto mb-3" />
                  <h2 className="font-display text-lg font-bold text-[#101D35]">
                    No matching projects found
                  </h2>
                  <p className="mt-2 text-sm text-[#52627A] max-w-md mx-auto">
                    {tab === 'saved'
                      ? 'Bookmark projects from the Discover feed to track them here.'
                      : 'As customers publish structured website briefs, they will appear in this feed ranked by your compatibility score.'}
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {feedItems.map((project) => (
                      <article
                        key={project.id}
                        className="bg-white border border-[#E3E9F2] rounded-xl overflow-hidden flex flex-col justify-between"
                      >
                        {/* Swatch Band reflecting project visual direction */}
                        <div
                          className="h-24 p-4 flex items-end justify-between text-white relative"
                          style={{
                            background: `linear-gradient(135deg, ${project.primaryColor || '#101D35'} 0%, ${
                              project.secondaryColor || '#315EAB'
                            } 100%)`,
                          }}
                        >
                          <span className="text-[11px] font-medium text-white/90">
                            {project.websiteType}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleSave(project.id)}
                            className="p-1.5 rounded-lg bg-black/25 hover:bg-black/40 text-white cursor-pointer"
                            aria-label="Save project"
                          >
                            <Bookmark
                              className={`w-4 h-4 ${project.isSaved ? 'fill-white' : ''}`}
                            />
                          </button>
                        </div>

                        <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                          <div>
                            <div className="flex items-center justify-between text-xs mb-1.5">
                              <span className="text-[#78869B] truncate">
                                {project.businessCategory}
                              </span>
                              <span className="font-mono font-semibold text-[#315EAB] tabular-nums shrink-0">
                                {project.matchScore}% match
                              </span>
                            </div>
                            <h3 className="font-display text-lg font-bold text-[#101D35] line-clamp-2">
                              {project.title}
                            </h3>
                            <p className="mt-2 text-xs leading-relaxed text-[#52627A] line-clamp-3">
                              {project.summary || 'Structured brief ready for developer review.'}
                            </p>

                            <p className="mt-3 text-[11px] text-[#78869B] line-clamp-1">
                              {project.requiredSkills.length > 0
                                ? project.requiredSkills.slice(0, 3).join(' · ')
                                : project.designAtmosphere}
                            </p>
                            {project.preferredTechStack.length > 0 && (
                              <p className="mt-1 text-[11px] text-[#17243A] font-medium line-clamp-1">
                                Stack: {project.preferredTechStack.slice(0, 3).join(' · ')}
                              </p>
                            )}

                            {/* Customer Details Card */}
                            <div className="mt-3 p-3 rounded-lg bg-[#F5F7FB] border border-[#E3E9F2] space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#101D35] truncate">
                                  <User className="w-3.5 h-3.5 text-[#315EAB] shrink-0" />
                                  {project.customerName || project.clientLabel}
                                </span>
                                {project.customerCompany && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#64748B] truncate max-w-[110px]">
                                    <Building2 className="w-3 h-3 shrink-0" />
                                    {project.customerCompany}
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-[#52627A]">
                                {project.customerEmail && (
                                  <span className="inline-flex items-center gap-1 truncate max-w-full">
                                    <Mail className="w-3 h-3 text-[#78869B] shrink-0" />
                                    {project.customerEmail}
                                  </span>
                                )}
                                {project.customerPhone && (
                                  <span className="inline-flex items-center gap-1">
                                    <Phone className="w-3 h-3 text-[#78869B] shrink-0" />
                                    {project.customerPhone}
                                  </span>
                                )}
                                {project.customerLocation && (
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin className="w-3 h-3 text-[#78869B] shrink-0" />
                                    {project.customerLocation}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="space-y-3 pt-4 border-t border-[#E3E9F2]">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-mono font-semibold text-[#101D35] tabular-nums">
                                {project.budgetLabel}
                              </span>
                              <span className="text-[#78869B]">{project.deliveryTimeline}</span>
                            </div>

                            {/* Direct TXT File Actions */}
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => handlePreviewTxt(project.id, project.title)}
                                className="inline-flex items-center justify-center gap-1.5 py-1.5 text-[11px] font-semibold text-[#315EAB] bg-[#EEF3FB] hover:bg-[#315EAB] hover:text-white border border-[#315EAB]/20 rounded-lg transition-colors cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                View .TXT
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadTxt(project.id, project.title)}
                                className="inline-flex items-center justify-center gap-1.5 py-1.5 text-[11px] font-semibold text-[#101D35] bg-white hover:border-[#315EAB] border border-[#E3E9F2] rounded-lg transition-colors cursor-pointer"
                              >
                                <FileCode2 className="w-3.5 h-3.5 text-[#315EAB]" />
                                Download .TXT
                              </button>
                            </div>

                            {/* Requirements PDF Actions (available for every project on feed) */}
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => handlePreviewProjectPdf(project)}
                                className="inline-flex items-center justify-center gap-1.5 py-1.5 text-[11px] font-semibold text-[#101D35] bg-[#F5F7FB] hover:border-[#315EAB] border border-[#E3E9F2] rounded-lg transition-colors cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5 text-[#315EAB]" />
                                View PDF
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadProjectPdf(project)}
                                className="inline-flex items-center justify-center gap-1.5 py-1.5 text-[11px] font-semibold text-white bg-[#315EAB] hover:bg-[#254B8C] rounded-lg transition-colors cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                                Download PDF
                              </button>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => openProjectDetail(project.id)}
                                className="py-2 text-xs font-semibold text-white bg-[#101D35] hover:bg-[#1A2D4F] rounded-lg cursor-pointer"
                              >
                                View Full Project
                              </button>
                              <button
                                type="button"
                                onClick={() => handleQuickInterest(project.id)}
                                disabled={Boolean(project.applicationStatus)}
                                className="py-2 text-xs font-semibold text-[#315EAB] border border-[#E3E9F2] hover:border-[#315EAB] rounded-lg disabled:opacity-60 cursor-pointer"
                              >
                                {project.applicationStatus
                                  ? project.applicationStatus
                                  : 'Express Interest'}
                              </button>
                            </div>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>

                  {hasMore && (
                    <div className="text-center pt-2">
                      <button
                        type="button"
                        onClick={() => loadFeed(page + 1, true)}
                        className="px-6 py-2.5 text-sm font-semibold text-[#101D35] bg-white border border-[#E3E9F2] hover:border-[#315EAB] rounded-lg cursor-pointer"
                      >
                        Load More Projects
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {section === 'applications' && (
            <div className="bg-white border border-[#E3E9F2] rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-[#E3E9F2]">
                <h2 className="font-display text-base font-bold text-[#101D35]">
                  My Applications & Proposals
                </h2>
              </div>
              {myApps.length === 0 ? (
                <div className="p-10 text-center text-sm text-[#78869B]">
                  You have not applied to any projects yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-[#F5F7FB] text-xs text-[#78869B] border-b border-[#E3E9F2]">
                      <tr>
                        <th className="px-6 py-3 font-semibold">Project</th>
                        <th className="px-6 py-3 font-semibold">Status</th>
                        <th className="px-6 py-3 font-semibold text-right">Match</th>
                        <th className="px-6 py-3 font-semibold text-right">Your Quote</th>
                        <th className="px-6 py-3 font-semibold">Timeline</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E3E9F2]">
                      {myApps.map(({ application, project }) => (
                        <tr key={application.id} className="hover:bg-[#F5F7FB]/50">
                          <td className="px-6 py-4">
                            <p className="font-semibold text-[#101D35]">{project.title}</p>
                            <p className="text-xs text-[#78869B]">{project.websiteType}</p>
                          </td>
                          <td className="px-6 py-4 text-xs capitalize text-[#17243A]">
                            {application.status}
                            {application.contactUnlocked && ' · Contact unlocked'}
                          </td>
                          <td className="px-6 py-4 text-right font-mono text-xs text-[#315EAB] tabular-nums">
                            {application.matchScore}%
                          </td>
                          <td className="px-6 py-4 text-right font-mono text-xs tabular-nums">
                            {application.proposedPrice
                              ? `$${application.proposedPrice.toLocaleString()}`
                              : '—'}
                          </td>
                          <td className="px-6 py-4 text-xs text-[#52627A]">
                            {application.estimatedTimeline || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {section === 'portfolio' && (
            <div className="space-y-6">
              <form
                onSubmit={handleAddPortfolio}
                className="bg-white border border-[#E3E9F2] rounded-xl p-6 space-y-4"
              >
                <h2 className="font-display text-base font-bold text-[#101D35]">
                  Add Portfolio Project
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <input
                    required
                    value={pTitle}
                    onChange={(e) => setPTitle(e.target.value)}
                    placeholder="Project title"
                    className="px-3.5 py-2.5 text-sm border border-[#E3E9F2] rounded-lg"
                  />
                  <input
                    value={pCategory}
                    onChange={(e) => setPCategory(e.target.value)}
                    placeholder="Category (e.g., SaaS, E-Commerce)"
                    className="px-3.5 py-2.5 text-sm border border-[#E3E9F2] rounded-lg"
                  />
                  <input
                    value={pUrl}
                    onChange={(e) => setPUrl(e.target.value)}
                    placeholder="Live URL (https://...)"
                    className="px-3.5 py-2.5 text-sm border border-[#E3E9F2] rounded-lg"
                  />
                  <input
                    value={pTech}
                    onChange={(e) => setPTech(e.target.value)}
                    placeholder="Technologies (comma-separated)"
                    className="px-3.5 py-2.5 text-sm border border-[#E3E9F2] rounded-lg"
                  />
                </div>
                <textarea
                  rows={2}
                  value={pDesc}
                  onChange={(e) => setPDesc(e.target.value)}
                  placeholder="Brief summary of outcomes and architecture..."
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E3E9F2] rounded-lg"
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold border border-[#E3E9F2] rounded-lg hover:bg-[#F5F7FB] cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {pImage ? 'Image selected' : 'Upload Screenshot'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={handlePortfolioFile}
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={addingPortfolio}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#101D35] rounded-lg cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    {addingPortfolio ? 'Saving...' : 'Add to Portfolio'}
                  </button>
                </div>
              </form>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {portfolios.map((item) => (
                  <article
                    key={item.id}
                    className="bg-white border border-[#E3E9F2] rounded-xl overflow-hidden flex flex-col"
                  >
                    <div className="h-40 bg-[#F5F7FB]">
                      <SmartImage
                        src={item.imageData}
                        alt={item.title}
                        className="w-full h-full object-cover"
                        fallbackLabel={item.title}
                      />
                    </div>
                    <div className="p-4 flex-1 flex flex-col justify-between">
                      <div>
                        <p className="text-[11px] text-[#78869B]">{item.category}</p>
                        <h3 className="mt-1 font-display text-sm font-bold text-[#101D35]">
                          {item.title}
                        </h3>
                        <p className="mt-1 text-xs text-[#52627A] line-clamp-2">
                          {item.description}
                        </p>
                      </div>
                      <div className="mt-3 pt-3 border-t border-[#E3E9F2] flex items-center justify-between text-xs">
                        <span className="text-[#78869B] truncate">
                          {item.technologies.slice(0, 2).join(' · ')}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeletePortfolio(item.id)}
                          className="text-[#78869B] hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          {section === 'messages' && <MessagingCenter />}

          {section === 'notifications' && (
            <div className="bg-white border border-[#E3E9F2] rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-[#E3E9F2] flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-[#101D35]">Notifications</h2>
                {unreadNotifications > 0 && (
                  <button
                    type="button"
                    onClick={markAllNotificationsRead}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#315EAB] hover:underline cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Mark all read
                  </button>
                )}
              </div>
              {notifications.length === 0 ? (
                <div className="p-10 text-center text-sm text-[#78869B]">No notifications yet.</div>
              ) : (
                <div className="divide-y divide-[#E3E9F2]">
                  {notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`px-6 py-4 ${n.isRead ? 'bg-white' : 'bg-[#EEF3FB]/50'}`}
                    >
                      <p className="text-sm font-semibold text-[#101D35]">{n.title}</p>
                      <p className="mt-1 text-xs text-[#52627A]">{n.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {section === 'profile' && (
            <form
              onSubmit={handleSaveProfile}
              className="bg-white border border-[#E3E9F2] rounded-xl p-8 max-w-3xl space-y-4"
            >
              <h2 className="font-display text-lg font-bold text-[#101D35]">
                Professional Profile & Matching Preferences
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#17243A] mb-1">Full Name</label>
                  <input
                    required
                    value={fName}
                    onChange={(e) => setFName(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-[#E3E9F2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#17243A] mb-1">Title</label>
                  <input
                    required
                    value={fTitle}
                    onChange={(e) => setFTitle(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-[#E3E9F2] rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#17243A] mb-1">Bio</label>
                <textarea
                  rows={3}
                  value={fBio}
                  onChange={(e) => setFBio(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E3E9F2] rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#17243A] mb-1">Skills</label>
                  <input
                    value={fSkills}
                    onChange={(e) => setFSkills(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-[#E3E9F2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#17243A] mb-1">Languages</label>
                  <input
                    value={fLangs}
                    onChange={(e) => setFLangs(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-[#E3E9F2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#17243A] mb-1">Frameworks</label>
                  <input
                    value={fFrameworks}
                    onChange={(e) => setFFrameworks(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-[#E3E9F2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#17243A] mb-1">Design Tools</label>
                  <input
                    value={fTools}
                    onChange={(e) => setFTools(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-[#E3E9F2] rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#17243A] mb-1">
                  Preferred Categories
                </label>
                <input
                  value={fCats}
                  onChange={(e) => setFCats(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E3E9F2] rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#17243A] mb-1">Years Exp.</label>
                  <input
                    type="number"
                    value={fYears}
                    onChange={(e) => setFYears(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E3E9F2] rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#17243A] mb-1">Hourly ($)</label>
                  <input
                    type="number"
                    value={fRate}
                    onChange={(e) => setFRate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E3E9F2] rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#17243A] mb-1">Min Budget</label>
                  <input
                    type="number"
                    value={fMinBudget}
                    onChange={(e) => setFMinBudget(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E3E9F2] rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#17243A] mb-1">Availability</label>
                  <select
                    value={fAvailability}
                    onChange={(e) =>
                      setFAvailability(e.target.value as 'available' | 'limited' | 'booked')
                    }
                    className="w-full px-2.5 py-2 text-sm border border-[#E3E9F2] rounded-lg bg-white"
                  >
                    <option value="available">Available</option>
                    <option value="limited">Limited</option>
                    <option value="booked">Booked</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <input
                  value={fPortfolioUrl}
                  onChange={(e) => setFPortfolioUrl(e.target.value)}
                  placeholder="Portfolio URL"
                  className="px-3.5 py-2.5 text-sm border border-[#E3E9F2] rounded-lg"
                />
                <input
                  value={fGithubUrl}
                  onChange={(e) => setFGithubUrl(e.target.value)}
                  placeholder="GitHub URL"
                  className="px-3.5 py-2.5 text-sm border border-[#E3E9F2] rounded-lg"
                />
                <input
                  value={fLocation}
                  onChange={(e) => setFLocation(e.target.value)}
                  placeholder="Location"
                  className="px-3.5 py-2.5 text-sm border border-[#E3E9F2] rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={savingProfile}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-[#101D35] rounded-lg hover:bg-[#1A2D4F] cursor-pointer"
              >
                {savingProfile ? 'Saving...' : 'Save Profile'}
              </button>
            </form>
          )}
        </main>
      </div>

      {/* Full Project Detail + Proposal Modal */}
      {(detail || loadingDetail) && (
        <div className="fixed inset-0 z-50 bg-[#101D35]/65 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto border border-[#E3E9F2] p-6 sm:p-8 space-y-6">
            {loadingDetail || !detail ? (
              <div className="h-52 bg-[#F5F7FB] rounded-xl animate-pulse" />
            ) : (
              <>
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs text-[#78869B]">
                      {detail.project.businessCategory} · {detail.project.websiteType} ·{' '}
                      {detail.customer.displayName}
                    </p>
                    <h2 className="mt-1 font-display text-2xl font-bold text-[#101D35]">
                      {detail.project.title}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetail(null)}
                    className="p-2 text-[#78869B] hover:text-[#101D35] cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {detail.match && (
                  <div className="p-4 rounded-xl bg-[#F5F7FB] border border-[#E3E9F2] flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-mono font-bold text-[#315EAB] text-sm tabular-nums">
                        {detail.match.score}% Compatibility
                      </span>
                      <p className="text-[#52627A] mt-0.5">{detail.match.breakdown.summary}</p>
                    </div>
                    <div className="flex gap-4 text-[#78869B] font-mono tabular-nums">
                      <span>Skills {detail.match.breakdown.skillsScore}%</span>
                      <span>Stack {detail.match.breakdown.techScore}%</span>
                      <span>Budget {detail.match.breakdown.budgetScore}%</span>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs border-y border-[#E3E9F2] py-4">
                  <div>
                    <p className="text-[#78869B]">Budget</p>
                    <p className="font-mono font-semibold text-[#101D35] mt-1 tabular-nums">
                      {detail.project.budgetLabel}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#78869B]">Timeline</p>
                    <p className="font-semibold text-[#101D35] mt-1">
                      {detail.project.deliveryTimeline}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#78869B]">Design Direction</p>
                    <p className="font-semibold text-[#101D35] mt-1">
                      {detail.project.designAtmosphere}
                    </p>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#F5F7FB] border border-[#E3E9F2] space-y-2 text-xs">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#315EAB]">
                    Customer Details
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[#17243A]">
                    <p className="inline-flex items-center gap-1.5 font-semibold">
                      <User className="w-3.5 h-3.5 text-[#315EAB]" />
                      {detail.customer.displayName}
                    </p>
                    {detail.customer.companyName && (
                      <p className="inline-flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-[#78869B]" />
                        {detail.customer.companyName}
                      </p>
                    )}
                    {detail.customer.email && (
                      <p className="inline-flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5 text-[#78869B]" />
                        {detail.customer.email}
                      </p>
                    )}
                    {detail.customer.phone && (
                      <p className="inline-flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-[#78869B]" />
                        {detail.customer.phone}
                      </p>
                    )}
                    {detail.customer.location && (
                      <p className="inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-[#78869B]" />
                        {detail.customer.location}
                      </p>
                    )}
                  </div>
                </div>

                <p className="text-sm text-[#17243A] leading-relaxed">
                  {detail.requirements?.data.businessPurpose || detail.project.summary}
                </p>

                {/* TXT Requirement Document Box */}
                <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl border border-[#315EAB]/20 bg-[#EEF3FB]/60">
                  <div className="flex items-center gap-2.5">
                    <FileCode2 className="w-5 h-5 text-[#315EAB]" />
                    <div>
                      <p className="text-xs font-bold text-[#101D35]">
                        Requirements Text File (.TXT)
                      </p>
                      <p className="text-[11px] text-[#52627A]">
                        Full structured brief & Webora RAG discovery answers
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handlePreviewTxt(detail.project.id, detail.project.title)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#101D35] bg-white border border-[#E3E9F2] hover:border-[#315EAB] rounded-lg cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#315EAB]" />
                      Preview .TXT
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadTxt(detail.project.id, detail.project.title)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#315EAB] hover:bg-[#254B8C] rounded-lg cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download .TXT
                    </button>
                  </div>
                </div>

                {(detail.attachments ?? [])
                  .filter((att) => att.mimeType === 'application/pdf')
                  .map((att) => (
                    <div
                      key={att.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl border border-[#E3E9F2] bg-[#F5F7FB]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileText className="w-5 h-5 text-[#315EAB] shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#101D35] truncate">
                            Customer Uploaded PDF · {att.fileName}
                          </p>
                          <p className="text-[11px] text-[#78869B]">
                            {Math.max(1, Math.round(att.sizeBytes / 1024))} KB
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            handlePreviewUploadedPdf(detail.project.id, att.id, att.fileName)
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#101D35] bg-white border border-[#E3E9F2] hover:border-[#315EAB] rounded-lg cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#315EAB]" />
                          View PDF
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleDownloadUploadedPdf(detail.project.id, att.id, att.fileName)
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#315EAB] hover:bg-[#254B8C] rounded-lg cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Download PDF
                        </button>
                      </div>
                    </div>
                  ))}

                {detail.pdfs.length > 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl border border-[#E3E9F2] bg-[#F5F7FB]">
                    <div>
                      <p className="text-xs font-bold text-[#101D35]">
                        Project Requirement Document (v{detail.pdfs[0].version})
                      </p>
                      <p className="text-[11px] text-[#78869B]">{detail.pdfs[0].fileName}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handlePreviewGeneratedPdf(detail.pdfs[0].id, detail.pdfs[0].fileName)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#101D35] bg-white border border-[#E3E9F2] hover:border-[#315EAB] rounded-lg cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 text-[#315EAB]" />
                        View PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadPdf(detail.pdfs[0].id, detail.pdfs[0].fileName)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#315EAB] hover:bg-[#254B8C] rounded-lg cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download PDF
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl border border-[#E3E9F2] bg-[#F5F7FB]">
                    <div>
                      <p className="text-xs font-bold text-[#101D35]">
                        Project Requirement Document (PDF)
                      </p>
                      <p className="text-[11px] text-[#78869B]">
                        Auto-compiled from all entered customer details & requirements
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handlePreviewProjectPdf(detail.project)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#101D35] bg-white border border-[#E3E9F2] hover:border-[#315EAB] rounded-lg cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 text-[#315EAB]" />
                        View PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadProjectPdf(detail.project)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#315EAB] hover:bg-[#254B8C] rounded-lg cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download PDF
                      </button>
                    </div>
                  </div>
                )}

                <form onSubmit={handleSubmitProposal} className="space-y-4 pt-2 border-t border-[#E3E9F2]">
                  <h3 className="font-display text-base font-bold text-[#101D35]">
                    {detail.viewerApplication?.status === 'submitted'
                      ? 'Update Your Proposal'
                      : 'Submit a Proposal'}
                  </h3>
                  <div>
                    <label className="block text-xs font-semibold text-[#17243A] mb-1">
                      Why are you a great fit?
                    </label>
                    <textarea
                      required
                      rows={4}
                      value={coverLetter}
                      onChange={(e) => setCoverLetter(e.target.value)}
                      placeholder="Outline your relevant experience, proposed approach, and key milestones..."
                      className="w-full px-3.5 py-2.5 text-sm border border-[#E3E9F2] rounded-lg"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="number"
                      min={0}
                      value={proposedPrice}
                      onChange={(e) => setProposedPrice(e.target.value)}
                      placeholder="Estimated price ($)"
                      className="px-3.5 py-2.5 text-sm border border-[#E3E9F2] rounded-lg font-mono tabular-nums"
                    />
                    <input
                      value={estimatedTimeline}
                      onChange={(e) => setEstimatedTimeline(e.target.value)}
                      placeholder="Delivery (e.g., 5 weeks)"
                      className="px-3.5 py-2.5 text-sm border border-[#E3E9F2] rounded-lg"
                    />
                    <input
                      value={portfolioHighlightUrl}
                      onChange={(e) => setPortfolioHighlightUrl(e.target.value)}
                      placeholder="Portfolio link"
                      className="px-3.5 py-2.5 text-sm border border-[#E3E9F2] rounded-lg"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setShowReportBox((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs text-[#78869B] hover:text-red-600 cursor-pointer"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      Report project
                    </button>
                    <button
                      type="submit"
                      disabled={submittingProposal}
                      className="px-5 py-2.5 text-sm font-semibold text-white bg-[#101D35] hover:bg-[#1A2D4F] rounded-lg cursor-pointer disabled:opacity-60"
                    >
                      {submittingProposal ? 'Submitting...' : 'Send Proposal'}
                    </button>
                  </div>
                </form>

                {showReportBox && (
                  <div className="p-4 rounded-lg bg-[#F5F7FB] border border-[#E3E9F2] flex gap-2">
                    <input
                      value={reportReason}
                      onChange={(e) => setReportReason(e.target.value)}
                      placeholder="Describe the issue with this project..."
                      className="flex-1 px-3 py-2 text-xs border border-[#E3E9F2] rounded-lg bg-white"
                    />
                    <button
                      type="button"
                      onClick={handleReportProject}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-red-600 rounded-lg cursor-pointer"
                    >
                      Submit
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
      {/* Inline PDF Preview Modal */}
      {previewPdf && (
        <div
          className="fixed inset-0 z-[60] bg-[#101D35]/70 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Project PDF Preview"
        >
          <div className="bg-white rounded-2xl w-full max-w-4xl h-[86vh] flex flex-col overflow-hidden border border-[#E2E8F0] shadow-2xl">
            <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between gap-3 bg-[#FCFDFE]">
              <p className="font-display text-sm font-bold text-[#101D35] truncate">
                {previewPdf.fileName}
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewPdf.url}
                  download={previewPdf.fileName}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#315EAB] hover:bg-[#254B8C] rounded-lg"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download PDF
                </a>
                <button
                  type="button"
                  onClick={() => {
                    URL.revokeObjectURL(previewPdf.url);
                    setPreviewPdf(null);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-[#101D35] border border-[#E2E8F0] rounded-lg hover:bg-[#F4F6FA] cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
            <iframe
              src={previewPdf.url}
              title="Customer Requirements PDF Preview"
              className="flex-1 w-full"
            />
          </div>
        </div>
      )}

      {/* Inline TXT Preview Modal */}
      {previewTxt && (
        <div
          className="fixed inset-0 z-[60] bg-[#101D35]/70 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Project Requirement Document TXT Preview"
        >
          <div className="bg-white rounded-2xl w-full max-w-4xl h-[86vh] flex flex-col overflow-hidden border border-[#E2E8F0] shadow-2xl">
            <div className="px-5 py-4 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3 bg-[#FCFDFE]">
              <div>
                <p className="font-display text-sm font-bold text-[#101D35]">
                  {previewTxt.title} — Requirements (.TXT)
                </p>
                <p className="text-[11px] text-[#64748B] font-mono tabular-nums">
                  {previewTxt.content.split('\n').length} lines ·{' '}
                  {previewTxt.content.length.toLocaleString()} chars
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(previewTxt.content).then(() => {
                      setCopiedTxt(true);
                      setTimeout(() => setCopiedTxt(false), 1800);
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#101D35] bg-white border border-[#E2E8F0] hover:border-[#315EAB] rounded-lg cursor-pointer"
                >
                  {copiedTxt ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedTxt ? 'Copied' : 'Copy Text'}
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadTxt(previewTxt.projectId, previewTxt.title)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#315EAB] hover:bg-[#254B8C] rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download .TXT
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTxt(null)}
                  className="px-3 py-1.5 text-xs font-semibold text-[#101D35] border border-[#E2E8F0] rounded-lg hover:bg-[#F4F6FA] cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
            <pre className="flex-1 overflow-auto p-6 bg-[#0F172A] text-[12px] font-mono text-[#E2E8F0] whitespace-pre-wrap leading-relaxed">
              {previewTxt.content}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
