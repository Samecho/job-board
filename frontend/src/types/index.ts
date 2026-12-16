import type { ReasoningEffort } from "../lib/aiModels";
export type CompanyStatus = "Not Applied" | "Applied";
export type ApplicationStage = "Applied" | "OA" | "Interview" | "Rejected" | "Declined" | "Offer";
export type AiProvider = "openai" | "gemini" | "glm";

export interface CompanyCatalogItem {
  id: number;
  name: string;
  display_name: string | null;
  domain: string;
  logo_url: string | null;
  career_url: string;
  tier: string;
  category: string;
  main_locations: string;
  intern_friendly: boolean;
  internship_evidence?: string;
  aliases?: string[];
  link: string;
}

export interface Company extends CompanyCatalogItem {
  unmatched_stage?: ApplicationStage | null;
  unmatched_oa_completed?: boolean;
  unmatched_updated_at?: string;
  is_favourite?: boolean;
  status: CompanyStatus;
  notes: string;
  resume_count: number;
  application_count: number;
}

export interface CompanyUpdate {
  is_favourite?: boolean;
  notes?: string;
  link?: string;
  main_locations?: string;
}

export interface CompanyState {
  unmatched_stage?: ApplicationStage | null;
  unmatched_oa_completed?: boolean;
  unmatched_updated_at?: string;
  is_favourite?: boolean;
  company_id: number;
  notes: string;
  link: string;
  main_locations: string;
  updated_at: string;
}

export interface ResumeCertification {
  name: string;
  url: string;
  description: string;
}

export interface ResumeProfile {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  location: string;
  linkedin: string;
  github: string;
  website: string;
  education: Array<{
    institution: string;
    degree: string;
    location: string;
    startDate: string;
    endDate: string;
  }>;
  workExperiences: Array<{
    aiGuidance?: { onlyIfStronglyRelevant?: boolean; instruction?: string };
    company: string;
    title: string;
    location: string;
    startDate: string;
    endDate: string;
    isCurrent: boolean;
    subprojects: Array<{
      name: string;
      omitTitle?: boolean;
      details?: string;
    bullets?: Array<{ text: string; highlights: string[] }>;
    }>;
  }>;
  researchExperiences: Array<{
    aiGuidance?: { onlyIfStronglyRelevant?: boolean; instruction?: string };
    organization: string;
    title: string;
    location: string;
    startDate: string;
    endDate: string;
    isCurrent: boolean;
    subprojects: Array<{
      name: string;
      omitTitle?: boolean;
      details?: string;
    bullets?: Array<{ text: string; highlights: string[] }>;
    }>;
  }>;
  projects: Array<{
    name: string;
    technologies: string[];
    dates: string;
    details?: string;
    bullets?: Array<{ text: string; highlights: string[] }>;
  }>;
  certifications?: ResumeCertification[];
  skillInventory?: string;
  skills: {
    languages: string[];
    frameworks: string[];
    developerTools: string[];
    libraries: string[];
  };
  // legacy flat fields for migration
  name?: string;
  education_text?: string;
  experience_text?: string;
  projects_text?: string;
  research_text?: string;
  skills_text?: string;
  awards_text?: string;
  other_text?: string;
  updated_at: string;
}

export type ResumeProfileUpdate = Omit<ResumeProfile, "id" | "updated_at">;

export type ResumeBullet = { text: string; highlights: string[] };
export type ResumeSubproject = { name: string; bullets: ResumeBullet[] };

export interface AiSettings {
  provider: AiProvider;
  api_key: string;
  model: string;
  reasoning_effort?: ReasoningEffort;
  updated_at: string;
}

export interface Application {
  is_draft?: boolean;
  next_action?: string;
  due_date?: string;
  requisition_id?: string;
  job_url?: string;
  location?: string;
  application_email?: string;
  submitted_at?: string;
  assessment_url?: string;
  assessment_deadline?: string;
  submission_evidence?: string;
  is_starred?: boolean;
  assigned_resume_version_id?: number | null;
  id: number;
  company_id: number;
  job_title: string;
  job_description: string;
  application_stage: ApplicationStage;
  stage_history?: ApplicationStage[];
  assessment_status?: "unknown" | "not_completed" | "completed";
  reference_status?: "unknown" | "required" | "unavailable" | "provided";
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface StructuredResume {
  header: {
    name: string;
    email: string;
    phone: string;
    location: string;
    linkedin: string;
    github: string;
    website: string;
  };
  education: Array<{
    institution: string;
    location: string;
    degree: string;
    dates: string;
    details: string[];
  }>;
  experience: Array<{
    organization: string;
    title: string;
    location: string;
    dates: string;
    type: "work" | "research";
    bullets?: string[];
    subprojects?: Array<{
      name: string;
      bullets: Array<{ text: string; highlights: string[] }>;
    }>;
  }>;
  projects: Array<{
    name: string;
    technologies: string[];
    dates: string;
    bullets: Array<string | { text: string; highlights: string[] }>;
  }>;
  certifications?: ResumeCertification[];
  technicalSkills: { categories: Array<{ name: string; skills: string[] }> } | {
    languages: string[];
    frameworks: string[];
    developerTools: string[];
    libraries: string[];
  };
}

export interface AiUsage {
  input_tokens: number;
  output_tokens: number;
  reasoning_tokens: number;
  estimated_usd: number;
  price_checked: string;
}
export interface ResumeVersion {
  source?: "generated" | "uploaded";
  file_name?: string;
  sha256?: string;
  resume_group_id?: string;
  resume_title?: string;
  application_ids?: number[];
  parent_version_id?: number;
  id: number;
  application_id: number;
  company_id: number;
  version_number: number;
  structured_resume: StructuredResume | null;
  ai_usage?: AiUsage;
  tex_source: string;
  pdf_file: Blob;
  docx_file?: Blob;
  provider: string;
  model: string;
  reasoning_effort?: ReasoningEffort;
  created_at: string;
}

export interface ResumeVersionRead {
  source?: "generated" | "uploaded";
  file_name?: string;
  sha256?: string;
  resume_group_id?: string;
  resume_title?: string;
  application_ids?: number[];
  parent_version_id?: number;
  id: number;
  application_id: number;
  company_id: number;
  company_name: string;
  job_title: string;
  version_number: number;
  structured_resume: StructuredResume | null;
  ai_usage?: AiUsage;
  provider: string;
  model: string;
  reasoning_effort?: ReasoningEffort;
  created_at: string;
}

export interface GeneratedResume extends ResumeVersionRead {
  resume_name: string;
  jd_text: string;
  generated_latex: string;
  notes: string;
  updated_at: string;
}

export interface Analytics {
  total_companies: number;
  applied_count: number;
  total_applications: number;
  applications_by_stage: Record<ApplicationStage, number>;
  applications_reached_stage: Record<ApplicationStage, number>;
  application_flow_details?: Partial<Record<"OA completed" | "OA not completed" | "Reference unavailable", number>>;
  application_flows: Array<{ source: ApplicationStage; target: ApplicationStage | "Pending" | "OA completed" | "OA not completed" | "Reference unavailable"; count: number }>;
  application_followups?: Array<{ id: number; company_name: string; job_title: string; detail: "OA completed" | "OA not completed" | "Reference unavailable" }>;
  unmatched_application_updates?: Array<{ company_id: number; company_name: string; stage: Exclude<ApplicationStage, "Applied"> }>;
  status_counts: Record<string, number>;
  tier_counts: Record<string, number>;
  applied_tier_counts: Record<string, number>;
  saved_resume_count: number;
  companies_with_resumes: number;
  recent_resumes: Array<{
    id: number;
    company_id: number;
    company_name: string;
    resume_name: string;
    job_title: string;
    created_at: string;
  }>;
}

export interface FeatureStatus {
  ai_enabled: boolean;
  ai_configured: boolean;
}
