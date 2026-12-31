export type UserRole = 'unassigned' | 'customer' | 'freelancer' | 'admin';

export interface AppUser {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  photoUrl: string;
  role: UserRole;
  activeWorkspace?: 'customer' | 'freelancer';
  isAdmin: boolean;
  emailVerified: boolean;
  status: string;
}

export interface CustomerProfile {
  id: number;
  userId: number;
  fullName: string;
  companyName: string;
  industry: string;
  phone: string;
  websiteUrl: string;
  location: string;
  bio: string;
  onboardingCompleted: boolean;
}

export interface FreelancerProfile {
  id: number;
  userId: number;
  fullName: string;
  photoUrl: string;
  professionalTitle: string;
  bio: string;
  yearsExperience: number;
  portfolioUrl: string;
  githubUrl: string;
  pricingPreference: 'fixed' | 'hourly' | 'both';
  hourlyRate: number;
  minProjectBudget: number;
  location: string;
  availability: 'available' | 'limited' | 'booked';
  preferredCategories: string[];
  skills: string[];
  languages: string[];
  frameworks: string[];
  designTools: string[];
  onboardingCompleted: boolean;
}

export interface PortfolioItem {
  id: number;
  freelancerUserId: number;
  title: string;
  description: string;
  projectUrl: string;
  category: string;
  technologies: string[];
  imageData: string;
  createdAt: string;
}

export interface ProjectBriefData {
  projectName?: string;
  businessPurpose?: string;
  industry?: string;
  targetAudience?: string;
  problemSolved?: string;
  existingWebsite?: string;
  websiteType?: string;
  customWebsiteDescription?: string;
  colorPalette?: string;
  primaryColor?: string;
  secondaryColor?: string;
  colorMode?: string;
  designStyle?: string[];
  typographyPreference?: string;
  fontStyle?: string;
  animations?: string;
  colorGrading?: string;
  referenceWebsites?: string[];
  preferredLayout?: string;
  imageryPreference?: string;
  hasLogo?: boolean;
  logoDetails?: string;
  hasBrandGuidelines?: boolean;
  brandGuidelinesDetails?: string;
  features?: string[];
  featureDetails?: string;
  websitePages?: string[];
  integrations?: string[];
  preferredFrontend?: string;
  preferredBackend?: string;
  databasePreference?: string;
  hostingPreference?: string;
  hasDomain?: string;
  seoRequirements?: string;
  performanceExpectations?: string;
  securityRequirements?: string;
  scalabilityExpectations?: string;
  mobileResponsiveness?: string;
  contentAvailability?: Record<string, string>;
  needsContentCreation?: string[];
  budgetMin?: number | null;
  budgetMax?: number | null;
  budgetLabel?: string;
  preferredDeliveryDate?: string;
  deliveryTimeline?: string;
  urgency?: string;
  maintenanceNeeded?: string;
  longTermSupport?: string;
  additionalNotes?: string;
  specialConsiderations?: string;
  openConflicts?: string[];
  recommendations?: string[];
  confirmedByCustomer?: boolean;
}

export interface ChatMessageEntry {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  category?: string;
  suggestedOptions?: string[];
  ragReferences?: Array<{
    dataset: string;
    category: string;
    content: string;
    score?: number;
  }>;
}

export interface GeneratedPdfMeta {
  id: number;
  projectId: number;
  version: number;
  fileName: string;
  title?: string;
  summaryNote?: string;
  sizeBytes?: number;
  createdAt: string;
}

export interface ProjectRecord {
  id: number;
  customerUserId: number;
  title: string;
  summary: string;
  businessCategory: string;
  websiteType: string;
  status: string;
  visibility: string;
  budgetMin: number | null;
  budgetMax: number | null;
  budgetLabel: string;
  deliveryTimeline: string;
  urgency: string;
  preferredTechStack: string[];
  requiredSkills: string[];
  designAtmosphere: string;
  colorMode: string;
  primaryColor: string;
  secondaryColor: string;
  interviewProgress: number;
  interviewComplete: boolean;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  applicationCount?: number;
  latestPdf?: GeneratedPdfMeta | null;
}

export interface MatchBreakdown {
  skillsScore: number;
  techScore: number;
  categoryScore: number;
  budgetScore: number;
  experienceScore: number;
  availabilityScore: number;
  matchedSkills: string[];
  matchedTech: string[];
  summary: string;
}

export interface FeedProject {
  id: number;
  title: string;
  summary: string;
  businessCategory: string;
  websiteType: string;
  status: string;
  budgetMin: number | null;
  budgetMax: number | null;
  budgetLabel: string;
  deliveryTimeline: string;
  urgency: string;
  preferredTechStack: string[];
  requiredSkills: string[];
  designAtmosphere: string;
  colorMode: string;
  primaryColor: string;
  secondaryColor: string;
  publishedAt: string | null;
  clientLabel: string;
  customerName?: string;
  customerCompany?: string;
  customerEmail?: string | null;
  customerPhone?: string | null;
  customerLocation?: string;
  customerIndustry?: string;
  customerWebsiteUrl?: string | null;
  interviewProgress?: number;
  hasTxtRequirements?: boolean;
  matchScore: number;
  matchBreakdown: MatchBreakdown;
  isSaved: boolean;
  applicationStatus: string | null;
  latestPdfId: number | null;
  uploadedPdf?: { id: number; fileName: string; sizeBytes: number } | null;
}

export interface ProjectAttachment {
  id: number;
  projectId: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  category: 'logo' | 'reference' | 'screenshot' | 'document';
  dataUrl: string;
  createdAt: string;
}

export interface NotificationItem {
  id: number;
  userId: number;
  type: string;
  title: string;
  body: string;
  linkPath: string;
  isRead: boolean;
  createdAt: string;
}

export interface ConversationSummary {
  id: number;
  projectId: number;
  customerUserId: number;
  freelancerUserId: number;
  lastMessageAt: string;
  project: { id: number; title: string; status: string } | null;
  participant: { id: number; displayName: string; photoUrl: string; role: string } | null;
  lastMessage: { id: number; body: string; senderUserId: number; createdAt: string } | null;
  unreadCount: number;
}

export interface DirectMessage {
  id: number;
  conversationId: number;
  senderUserId: number;
  body: string;
  isRead: boolean;
  createdAt: string;
}

export interface TaxonomyItem {
  id: number;
  kind: 'category' | 'skill';
  name: string;
}
