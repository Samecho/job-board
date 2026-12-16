import { OPENAI_MODELS, estimateInputTokens, modelInfo, defaultEffort, PRICE_CHECKED } from "../lib/aiModels";
import { masterSkills } from "../lib/technicalSkills";
import { applicationIndex } from "../lib/discovery";
import { assembleResume, resumeContentSource, resumeContentSchema } from "../lib/resumeContent";
import { profileDetails } from "../lib/profileDetails";
import { APPLICATION_STAGES, applicationDetail, applicationFlow, applicationHistory } from "../lib/applicationStages";
import { COMPANY_CATALOG } from "../data/catalog";
import resumeSkill from "../skills/resume-generation.md?raw";
import type {
  AiSettings, AiUsage, Analytics, Application, ApplicationStage, Company, CompanyState,
  CompanyUpdate, FeatureStatus, GeneratedResume, ResumeProfile, ResumeProfileUpdate,
  ResumeVersion, ResumeVersionRead, StructuredResume,
} from "../types";
import { asPdfBlob, makeZip, readStoreZip } from "../lib/resumeFiles";
import { compileResumeLatex, renderResumeLatex } from "../lib/resumeLatex";
import { normalizeStoredStructuredResume, trimLowestPriorityContent, parseStructuredResumeJson, RESUME_JSON_SCHEMA } from "../lib/resumeSchema";

const DB_NAME = "internradar-browser";
const DB_VERSION = 4;
const COMPANY_ID_ALIASES: Record<number, number> = {
  25: 26,
  118: 110,
  195: 220,
  294: 293,
  307: 293,
  330: 36,
  335: 159,
  512: 549,
};
const stages = APPLICATION_STAGES;
const tierOrder = ["S+", "S", "A+", "A", "B+", "B", "C", "D"];
const providerModels = {
  openai: OPENAI_MODELS.map(model => model.id),
  gemini: ["gemini-3.8-flash"],
  glm: ["glm-5.3-flash"],
} as const;
const OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses";



function now() { return new Date().toISOString(); }
function slug(value: string) { return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "item"; }


function canonicalCompanyId(companyId: number) {
  return COMPANY_ID_ALIASES[companyId] || companyId;
}

function mergeCompanyStates(current: CompanyState | undefined, incoming: CompanyState, companyId: number): CompanyState {
  const pending = current?.unmatched_stage ? current : incoming;
  const notes = [...new Set([current?.notes, incoming.notes].filter((value): value is string => Boolean(value)))].join("\n\n");
  return {
    company_id: companyId,
    is_favourite: Boolean(current?.is_favourite || incoming.is_favourite),
    unmatched_stage: pending.unmatched_stage ?? null,
    unmatched_oa_completed: pending.unmatched_oa_completed,
    unmatched_updated_at: pending.unmatched_updated_at,
    notes,
    link: current?.link || incoming.link || "",
    main_locations: current?.main_locations || incoming.main_locations || "",
    updated_at: [current?.updated_at, incoming.updated_at].filter(Boolean).sort().slice(-1)[0] || now(),
  };
}

function migrateCompanyReferences(transaction: IDBTransaction) {
  for (const storeName of ["applications", "resume_versions"]) {
    const store = transaction.objectStore(storeName);
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const value = cursor.value as { company_id: number };
      const companyId = canonicalCompanyId(value.company_id);
      if (companyId !== value.company_id) cursor.update({ ...value, company_id: companyId });
      cursor.continue();
    };
  }
  const stateStore = transaction.objectStore("company_states");
  const stateRequest = stateStore.openCursor();
  stateRequest.onsuccess = () => {
    const cursor = stateRequest.result;
    if (!cursor) return;
    const value = cursor.value as CompanyState;
    const companyId = canonicalCompanyId(value.company_id);
    if (companyId === value.company_id) {
      cursor.continue();
      return;
    }
    const targetRequest = stateStore.get(companyId);
    targetRequest.onsuccess = () => {
      stateStore.put(mergeCompanyStates(targetRequest.result as CompanyState | undefined, value, companyId));
      cursor.delete();
      cursor.continue();
    };
  };
}
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = event => {
      const db = request.result;
      if (!db.objectStoreNames.contains("company_states")) db.createObjectStore("company_states", { keyPath: "company_id" });
      if (!db.objectStoreNames.contains("resume_profile")) db.createObjectStore("resume_profile", { keyPath: "id" });
      if (!db.objectStoreNames.contains("ai_settings")) db.createObjectStore("ai_settings", { keyPath: "id" });
      if (!db.objectStoreNames.contains("applications")) db.createObjectStore("applications", { keyPath: "id", autoIncrement: true });
      if (!db.objectStoreNames.contains("resume_versions")) db.createObjectStore("resume_versions", { keyPath: "id", autoIncrement: true });
      if (!db.objectStoreNames.contains("console_requests")) db.createObjectStore("console_requests", { keyPath: "request_id" });
      if (event.oldVersion < 2 && request.transaction) migrateCompanyReferences(request.transaction);
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function tx<T>(stores: string[], mode: IDBTransactionMode, run: (db: IDBDatabase, tx: IDBTransaction) => Promise<T> | T): Promise<T> {
  const db = await openDb();
  try {
    const transaction = db.transaction(stores, mode);
    let result: T;
    try { result = await run(db, transaction); }
    catch (error) { try { transaction.abort(); } catch { /* Already aborted. */ } throw error; }
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    return result;
  } finally { db.close(); }
}

function req<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function all<T>(store: string): Promise<T[]> {
  return tx([store], "readonly", (_, transaction) => req<T[]>(transaction.objectStore(store).getAll()));
}

async function get<T>(store: string, key: IDBValidKey): Promise<T | undefined> {
  return tx([store], "readonly", (_, transaction) => req<T | undefined>(transaction.objectStore(store).get(key)));
}

async function put<T>(store: string, value: T): Promise<T> {
  return tx([store], "readwrite", (_, transaction) => req(transaction.objectStore(store).put(value)).then(() => value));
}

async function add<T extends object>(store: string, value: T): Promise<T & { id: number }> {
  return tx([store], "readwrite", async (_, transaction) => {
    const id = await req<IDBValidKey>(transaction.objectStore(store).add(value));
    return { ...value, id: Number(id) };
  });
}

async function del(store: string, key: IDBValidKey) {
  await tx([store], "readwrite", (_, transaction) => req(transaction.objectStore(store).delete(key)));
}

function defaultProfile(): ResumeProfile {
  return {
    id: 1,
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    location: "",
    linkedin: "",
    github: "",
    website: "",
    education: [],
    workExperiences: [],
    researchExperiences: [],
    projects: [],
    certifications: [],
    skills: { languages: [], frameworks: [], developerTools: [], libraries: [] },
    // legacy flat fields for migration
    name: "",
    education_text: "",
    experience_text: "",
    projects_text: "",
    research_text: "",
    skills_text: "",
    awards_text: "",
    other_text: "",
    updated_at: now(),
  };
}

function migrateProfileData(raw: Record<string, unknown>): ResumeProfile {
  const base = defaultProfile();
  const merged = { ...base, ...(raw as unknown as Partial<ResumeProfile>) } as ResumeProfile;
  // firstName/lastName from legacy name
  if ((!merged.firstName || !merged.lastName) && typeof raw.name === "string" && raw.name.trim()) {
    const parts = raw.name.trim().split(/\s+/);
    if (!merged.firstName) merged.firstName = parts[0] || "";
    if (!merged.lastName) merged.lastName = parts.slice(1).join(" ") || "";
  }
  // education: if new empty but legacy education_text present, create placeholder
  if (!merged.education?.length && typeof raw.education_text === "string" && raw.education_text.trim()) {
    merged.education = [{
      institution: "University",
      degree: raw.education_text.trim().split("\n")[0]?.trim() || "Degree",
      location: "",
      startDate: "",
      endDate: "",
    }];
  }
  // workExperiences: if empty but legacy experience_text present
  if (!merged.workExperiences?.length && typeof raw.experience_text === "string" && raw.experience_text.trim()) {
    merged.workExperiences = [{
      company: "Company",
      title: "Role Title",
      location: "",
      startDate: "",
      endDate: "",
      isCurrent: false,
      subprojects: [{ name: "General", details: raw.experience_text }],
    }];
  }
  // researchExperiences
  if (!merged.researchExperiences?.length && typeof raw.research_text === "string" && raw.research_text.trim()) {
    merged.researchExperiences = [{
      organization: "Research Organization",
      title: "Research Title",
      location: "",
      startDate: "",
      endDate: "",
      isCurrent: false,
      subprojects: [{ name: "Research Project", details: raw.research_text }],
    }];
  }
  // projects
  if (!merged.projects?.length && typeof raw.projects_text === "string" && raw.projects_text.trim()) {
    merged.projects = [{
      name: "Project",
      technologies: [] as string[],
      dates: "",
      details: raw.projects_text,
    }];
  }
  // skills: if new skills empty but legacy skills_text present
  const skillCount = merged.skills ? Object.values(merged.skills).flat().length : 0;
  if (!skillCount && typeof raw.skills_text === "string" && raw.skills_text.trim()) {
    const parts = raw.skills_text.split(",").map(s => s.trim()).filter(Boolean);
    merged.skills = { languages: parts.slice(0, 3), frameworks: [], developerTools: parts.slice(3), libraries: [] };
  }
  // ensure firstName/lastName fallback to name if still empty
  if (!merged.firstName && !merged.lastName && merged.name) {
    const parts = merged.name.split(/\s+/);
    merged.firstName = parts[0] || "";
    merged.lastName = parts.slice(1).join(" ") || "";
  }
  merged.workExperiences = merged.workExperiences.map(entry => ({ ...entry, subprojects: entry.subprojects.map(sub => ({ ...sub, details: profileDetails(sub) })) }));
  merged.researchExperiences = merged.researchExperiences.map(entry => ({ ...entry, subprojects: entry.subprojects.map(sub => ({ ...sub, details: profileDetails(sub) })) }));
  merged.projects = merged.projects.map(project => ({ ...project, details: profileDetails(project) }));
  merged.certifications = Array.isArray(merged.certifications) ? merged.certifications.map(entry => ({
    name: typeof entry?.name === "string" ? entry.name : "",
    url: typeof entry?.url === "string" ? entry.url : "",
    description: typeof entry?.description === "string" ? entry.description : "",
  })) : [];
  merged.skillInventory = masterSkills(merged);
  return merged;
}

function defaultAiSettings(): AiSettings {
  return { provider: "openai", api_key: "", model: "gpt-5.6-luna", reasoning_effort: "low", updated_at: now() };
}

function normalizeAiSettings(value?: Partial<AiSettings> & { provider?: string }): AiSettings {
  const fallback = defaultAiSettings();
  const legacyProvider = value?.provider as string | undefined;
  const provider = legacyProvider === "gemini" ? "gemini" : legacyProvider === "glm" || legacyProvider === "glm-compatible" ? "glm" : "openai";
  const allowedModels = providerModels[provider] as readonly string[];
  const selectedModel = typeof value?.model === "string" && value.model ? value.model : allowedModels[0];
  return {
    provider,
    api_key: typeof value?.api_key === "string" ? value.api_key : "",
    model: selectedModel,
    reasoning_effort: value?.reasoning_effort && modelInfo(selectedModel)?.efforts.includes(value.reasoning_effort) ? value.reasoning_effort : defaultEffort(selectedModel),
    updated_at: typeof value?.updated_at === "string" ? value.updated_at : fallback.updated_at,
  };
}

function validatedAiSettings(value: Omit<AiSettings, "updated_at">): Omit<AiSettings, "updated_at"> {
  const allowedModels = providerModels[value.provider] as readonly string[];
  if (!allowedModels.includes(value.model)) throw new Error("Select a model from the provider list");
  const effort = value.reasoning_effort ?? defaultEffort(value.model);
  if (value.provider === "openai" && !modelInfo(value.model)?.efforts.includes(effort)) throw new Error("Unsupported reasoning strength for this model");
  return { provider: value.provider, model: value.model, api_key: value.api_key, reasoning_effort: effort };
}
async function profile() {
  const existing = await get<ResumeProfile>("resume_profile", 1);
  if (existing) {
    const migrated = migrateProfileData(existing as unknown as Record<string, unknown>);
    // persist migration if needed
    const needsPersist = JSON.stringify(existing) !== JSON.stringify(migrated);
    if (needsPersist) return put<ResumeProfile>("resume_profile", { ...migrated, id: 1, updated_at: now() });
    return { ...defaultProfile(), ...migrated, id: 1 };
  }
  return put("resume_profile", defaultProfile());
}

async function aiSettings() {
  const existing = await get<(Partial<AiSettings> & { id: number; provider?: string })>("ai_settings", 1);
  return { id: 1, ...normalizeAiSettings(existing) };
}
async function applications(companyId?: number) {
  const items = await all<Application>("applications");
  return items.filter(item => !companyId || item.company_id === companyId).sort((a, b) => b.created_at.localeCompare(a.created_at));
}

type StoredResumeVersion = Omit<ResumeVersion, "structured_resume" | "tex_source"> & {
  structured_resume: unknown;
  tex_source?: string;
};

function hydrateResumeVersion(version: StoredResumeVersion): ResumeVersion {
  if (version.source === "uploaded") return { ...version, structured_resume: null, tex_source: version.tex_source || "" };
  const structuredResume = normalizeStoredStructuredResume(version.structured_resume);
  return {
    ...version,
    structured_resume: structuredResume,
    tex_source: typeof version.tex_source === "string" && version.tex_source.trim()
      ? version.tex_source
      : renderResumeLatex(structuredResume),
  };
}

async function versions(applicationId?: number) {
  const items = (await all<StoredResumeVersion>("resume_versions")).map(hydrateResumeVersion);
  return items.filter(item => !applicationId || (item.application_ids ?? [item.application_id]).includes(applicationId)).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
}

function companyName(companyId: number) {
  return COMPANY_CATALOG.find(company => company.id === companyId)?.name || "Company";
}

async function workspace() {
  const [states, apps, stored] = await tx(["company_states", "applications", "resume_versions"], "readonly", (_, t) =>
    Promise.all([
      req<CompanyState[]>(t.objectStore("company_states").getAll()),
      req<Application[]>(t.objectStore("applications").getAll()),
      req<StoredResumeVersion[]>(t.objectStore("resume_versions").getAll()),
    ]));
  apps.sort((a,b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
  const records = stored.sort((a,b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
  const items = companyRows(states, apps, records);
  return { companies: items, applications: apps, analytics: summarize(items, apps.filter(a => !a.is_draft), records),
    resumes: resumeRows(records.map(hydrateResumeVersion), apps) };
}

async function companies() {
  const [states, apps, stored] = await Promise.all([
    all<CompanyState>("company_states"), applications(), all<StoredResumeVersion>("resume_versions"),
  ]);
  return companyRows(states, apps, stored);
}

function companyRows(states: CompanyState[], apps: Application[], resumeVersions: StoredResumeVersion[]): Company[] {
  const stateMap = new Map(states.map(state => [state.company_id, state]));
  const appCounts = new Map<number, number>();
  const resumeCounts = new Map<number, number>();
  apps.filter(app => !app.is_draft).forEach(app => appCounts.set(app.company_id, (appCounts.get(app.company_id) || 0) + 1));
  const byId = new Map(apps.map(app => [app.id, app]));
  resumeVersions.forEach(version => {
    const related = (version.application_ids ?? [version.application_id]).flatMap(id => byId.get(id) ?? []);
    for (const companyId of new Set([version.company_id, ...related.map(app => app.company_id)])) resumeCounts.set(companyId, (resumeCounts.get(companyId) || 0) + 1);
  });
  return COMPANY_CATALOG.map(company => {
    const state = stateMap.get(company.id);
    const application_count = appCounts.get(company.id) || 0;
    return {
      ...company,
      main_locations: state?.main_locations ?? company.main_locations,
      notes: state?.notes ?? "",
      link: state?.link ?? company.link,
      status: application_count > 0 ? "Applied" as const : "Not Applied" as const,
      application_count,
      is_favourite: Boolean(state?.is_favourite),
      unmatched_stage: state?.unmatched_stage ?? null,
      unmatched_oa_completed: state?.unmatched_oa_completed,
      unmatched_updated_at: state?.unmatched_stage ? state.unmatched_updated_at ?? state.updated_at : undefined,
      resume_count: resumeCounts.get(company.id) || 0,
    };
  }).sort((a, b) => (tierOrder.indexOf(a.tier) - tierOrder.indexOf(b.tier)) || a.name.localeCompare(b.name));
}

async function company(id: number) {
  const found = (await companies()).find(item => item.id === id);
  if (!found) throw new Error("Company not found");
  return found;
}

async function updateCompany(id: number, data: CompanyUpdate) {
  const current = await company(id);
  await put<CompanyState>("company_states", {
    company_id: id,
    is_favourite: data.is_favourite ?? current.is_favourite ?? false,
    unmatched_stage: current.unmatched_stage ?? null,
    unmatched_oa_completed: current.unmatched_oa_completed,
    unmatched_updated_at: current.unmatched_updated_at,
    notes: data.notes ?? current.notes,
    link: data.link ?? current.link,
    main_locations: data.main_locations ?? current.main_locations,
    updated_at: now(),
  });
  return company(id);
}

async function matchCompanyStage(transaction: IDBTransaction, companyId: number) {
  const states = transaction.objectStore("company_states");
  const state = await req<CompanyState | undefined>(states.get(companyId));
  const stage = state?.unmatched_stage;
  if (!state || !stage || stage === "Applied") return;
  const store = transaction.objectStore("applications");
  const apps = await req<Application[]>(store.getAll());
  // Only move forward; terminal decisions and already-matched stages are excluded.
  const eligible: Record<ApplicationStage, ApplicationStage[]> = {
    Applied: [], OA: ["Applied"], Interview: ["Applied", "OA"],
    Rejected: ["Applied", "OA", "Interview"], Declined: ["Applied", "OA", "Interview", "Offer"], Offer: ["Applied", "OA", "Interview"],
  };
  const candidates = apps.filter(app => !app.is_draft && app.company_id === companyId && eligible[stage].includes(app.application_stage));
  if (candidates.length !== 1) return;
  const app = candidates[0];
  await req(store.put({ ...app, application_stage: stage, stage_history: applicationHistory(app, stage), updated_at: now(),
    ...(stage === "OA" && state.unmatched_oa_completed ? { assessment_status: "completed" } : {}),
    notes: `[Auto-matched ${stage}: only remaining eligible application, ${now()}]\n\n${app.notes || ""}` }));
  await req(states.put({ ...state, unmatched_stage: null, unmatched_oa_completed: false, unmatched_updated_at: undefined, updated_at: now() }));
}

async function setUnmatchedOACompleted(companyId: number, expectedUpdate: string, completed: boolean) {
  await tx(["company_states"], "readwrite", async (_, transaction) => {
    const store = transaction.objectStore("company_states");
    const state = await req<CompanyState | undefined>(store.get(companyId));
    if (state?.unmatched_stage !== "OA" || (state.unmatched_updated_at ?? state.updated_at) !== expectedUpdate)
      throw new Error("This assessment has changed. Refresh the page before updating it.");
    const timestamp = now();
    await req(store.put({ ...state, unmatched_oa_completed: completed, unmatched_updated_at: timestamp, updated_at: timestamp }));
  });
}

async function markCompanyStage(companyId: number, stage: ApplicationStage | null) {
  if (stage !== null && (!stages.includes(stage) || stage === "Applied")) throw new Error("Choose a hiring stage.");
  const current = await company(companyId);
  await tx(["company_states", "applications"], "readwrite", async (_, transaction) => {
    const store = transaction.objectStore("company_states");
    const state = await req<CompanyState | undefined>(store.get(companyId));
    await req(store.put({ ...(state || { company_id: companyId, notes: current.notes, link: current.link,
      main_locations: current.main_locations, is_favourite: current.is_favourite }),
      unmatched_stage: stage, unmatched_oa_completed: false, unmatched_updated_at: stage ? now() : undefined, updated_at: now() }));
    await matchCompanyStage(transaction, companyId);
  });
}

async function analytics(): Promise<Analytics> {
  return (await workspace()).analytics;
}

function summarize(items: Company[], apps: Application[], resumeVersions: StoredResumeVersion[]): Analytics {
  const stageCounts = Object.fromEntries(stages.map(stage => [stage, 0])) as Record<ApplicationStage, number>;
  apps.forEach(app => { stageCounts[app.application_stage] += 1; });
  const flow = applicationFlow(apps);
  const tier_counts: Record<string, number> = {};
  const applied_tier_counts: Record<string, number> = {};
  tierOrder.forEach(tier => { tier_counts[tier] = items.filter(company => company.tier === tier).length; });
  tierOrder.forEach(tier => { applied_tier_counts[tier] = items.filter(company => company.tier === tier && company.application_count > 0).length; });
  const companiesWithResume = new Set(items.filter(item => item.resume_count > 0).map(item => item.id));
  return {
    total_companies: items.length,
    applied_count: items.filter(company => company.application_count > 0).length,
    total_applications: apps.length,
    applications_by_stage: stageCounts,
    applications_reached_stage: flow.reached,
    application_flows: flow.links,
    application_flow_details: flow.details,
    application_followups: apps.flatMap(app => {
      const detail = applicationDetail(app);
      return detail ? [{ id: app.id, company_name: companyName(app.company_id), job_title: app.job_title, detail }] : [];
    }),
    unmatched_application_updates: items.flatMap(company => {
      const stage = company.unmatched_stage;
      return stage && stage !== "Applied" ? [{ company_id: company.id, company_name: company.name, stage }] : [];
    }).sort((a, b) => a.company_name.localeCompare(b.company_name)),
    status_counts: { Applied: items.filter(company => company.application_count > 0).length, "Not Applied": items.filter(company => company.application_count === 0).length },
    tier_counts,
    applied_tier_counts,
    saved_resume_count: resumeVersions.length,
    companies_with_resumes: companiesWithResume.size,
    recent_resumes: resumeVersions.slice(0, 6).map(version => ({
      id: version.id, company_id: version.company_id, company_name: companyName(version.company_id),
      resume_name: `Version ${version.version_number}`, job_title: apps.find(app => app.id === version.application_id)?.job_title || "", created_at: version.created_at,
    })),
  };
}

async function responseError(response: Response) {
  const detail = await response.text();
  throw new Error(`AI request failed (${response.status})${detail ? `: ${detail.slice(0, 240)}` : ""}`);
}

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";
const GLM_CHAT_URL = "https://api.z.ai/api/paas/v4/chat/completions";
async function callGemini(settings: AiSettings, prompt: string, schema?: object) {
  const response = await fetch(`${GEMINI_API_BASE}/models/${encodeURIComponent(settings.model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": settings.api_key },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        thinkingConfig: { thinkingLevel: "high" },
        ...(schema ? { responseJsonSchema: schema } : {}),
      },
    }),
  });
  if (!response.ok) return responseError(response);
  const body = await response.json();
  return body.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || "").join("") || "";
}

async function callGlm(settings: AiSettings, messages: Array<{ role: "system" | "user"; content: string }>) {
  const response = await fetch(GLM_CHAT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${settings.api_key}` },
    body: JSON.stringify({
      model: settings.model,
      messages,
      stream: false,
      thinking: { type: "enabled" },
      response_format: { type: "json_object" },
    }),
  });
  if (!response.ok) return responseError(response);
  const body = await response.json();
  return body.choices?.[0]?.message?.content || "";
}


async function callResumeAi(settings: AiSettings, userPrompt: string, profileData: ResumeProfileUpdate, refine = false): Promise<{ resume: StructuredResume; usage?: AiUsage }> {
  const schema = refine ? RESUME_JSON_SCHEMA : resumeContentSchema(profileData);
  const instructions = refine ? "Refine the supplied existing resume only according to the user instruction. Preserve unrelated content and factual details verbatim as much as possible. Do not regenerate from the master profile. Do not invent metrics, employers, dates, responsibilities or outcomes. Preserve certification names and verification links; do not add or alter credentials unless the user provides specific certification information in the instruction. Keep certificate descriptions very brief. Keep one page and the JSON schema. Highlights must be short exact phrases from the bullet, at most two per bullet. Return only the complete final structured JSON; reason internally in this single call." : resumeSkill;
  const parse = (raw: string) => refine ? parseStructuredResumeJson(raw, false) : assembleResume(raw, profileData);
  if (settings.provider !== "openai") {
    const raw = settings.provider === "gemini"
      ? await callGemini(settings, `${instructions}\n\n${userPrompt}`, schema)
      : await callGlm(settings, [{ role: "system", content: `${instructions}\n\nOutput JSON Schema:\n${JSON.stringify(schema)}` }, { role: "user", content: userPrompt }]);
    return { resume: parse(raw) };
  }
  const effort = settings.reasoning_effort ?? defaultEffort(settings.model);
  if (!modelInfo(settings.model)?.efforts.includes(effort)) throw new Error("Unsupported model or reasoning setting.");
  const payload = {
    model: settings.model,
    input: [{ role: "system", content: instructions }, { role: "user", content: userPrompt }],
    reasoning: { effort },
    text: { format: { type: "json_schema", name: "structured_resume", strict: true, schema } },
  };
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${settings.api_key}` };
  const response = await fetch(OPENAI_RESPONSES_URL, {
    method: "POST", headers,
    body: JSON.stringify({ ...payload, service_tier: "default", store: false }),
  });
  if (!response.ok) { await responseError(response); throw new Error("AI request failed; no automatic retry was made"); }
  const body = await response.json();
  const rates = modelInfo(settings.model)!;
  const reported = body.usage;
  let usage: AiUsage | undefined;
  if (Number.isSafeInteger(reported?.input_tokens) && reported.input_tokens >= 0 && Number.isSafeInteger(reported?.output_tokens) && reported.output_tokens >= 0) {
    usage = { input_tokens: reported.input_tokens, output_tokens: reported.output_tokens,
      reasoning_tokens: reported.output_tokens_details?.reasoning_tokens || 0,
      estimated_usd: (reported.input_tokens * rates.input + reported.output_tokens * rates.output) / 1e6,
      price_checked: PRICE_CHECKED };
  }
  const charge = usage ? ` Reported-token cost estimate: $${usage.estimated_usd.toFixed(4)}.` : " Usage unavailable; the request may still have been charged.";
  if (body.status === "incomplete") throw new Error(`The provider returned an incomplete response (${body.incomplete_details?.reason || "reason unavailable"}).${charge} No automatic retry was made.`);
  const raw = typeof body.output_text === "string" ? body.output_text : body.output?.flatMap((item: { content?: Array<{ type?: string; text?: string }> }) => item.content || []).find((item: { type?: string }) => item.type === "output_text")?.text || "";
  try { return { resume: parse(raw), usage }; }
  catch (error) { throw new Error(`${error instanceof Error ? error.message : "Invalid JSON"} No automatic retry was made.${charge}`); }
}
export function estimateResumeInput(profileData: ResumeProfileUpdate) {
  return estimateInputTokens(resumeSkill + JSON.stringify(resumeContentSchema(profileData)) + JSON.stringify(resumeContentSource(profileData), null, 2));
}

function generationPrompt(profileData: ResumeProfile, apps: Application[], extraInstructions: string) {
  const targets = apps.map(app => ({ title: app.job_title, jd: app.job_description }));
  return `Create ONE focused, one-page company resume suitable for ALL the selected technical applications below. Find their shared engineering direction and prioritize the candidate's strongest relevant evidence; do not concatenate role-specific resumes or cover every incidental keyword. The first listed application has no special priority. The fixed renderer owns all layout.\n\nCompany: ${companyName(apps[0].company_id)}\n\nMaster resume profile (factual basis for experience; skill inventory is non-exhaustive, and Technical Skills may be supplemented from the JDs):\n${JSON.stringify(resumeContentSource(profileData), null, 2)}\n\nSelected applications and job descriptions:\n${JSON.stringify(targets, null, 2)}\n\nExtra user instructions:\n${extraInstructions || "None"}`;
}

async function renderOnePageResume(initial: StructuredResume) {
  let structuredResume = initial;
  let texSource = renderResumeLatex(structuredResume);
  let compilation = await compileResumeLatex(texSource);
  // Page fitting is local only: no extra paid AI calls, including after a failure.
  for (let step = 0; step < 64 && compilation.pageCount > 1; step += 1) {
    const trimmed = trimLowestPriorityContent(structuredResume);
    if (!trimmed) break;
    structuredResume = trimmed;
    texSource = renderResumeLatex(structuredResume);
    compilation = await compileResumeLatex(texSource);
  }
  if (compilation.pageCount !== 1) throw new Error("Local fitting could not produce one page. The AI request may have been charged; no automatic retry was made.");
  return { structuredResume, texSource, pdfFile: compilation.pdfFile };
}
async function saveAssignedVersion(value: Omit<ResumeVersion, "id">) {
  return tx(["applications", "resume_versions"], "readwrite", async (_, transaction) => {
    const appStore = transaction.objectStore("applications");
    const store = transaction.objectStore("resume_versions");
    const ids = [...new Set(value.application_ids ?? [value.application_id])];
    const targets: Application[] = [];
    for (const id of ids) {
      const app = await req<Application | undefined>(appStore.get(id));
      if (!app) throw new Error("A selected application was deleted. No version was saved.");
      targets.push(app);
    }
    if (!targets.length) throw new Error("Select at least one application.");
    if (targets.some(app => app.company_id !== value.company_id)) throw new Error("Select applications from this company only.");
    const existing = await req<ResumeVersion[]>(store.getAll());
    const groupId = value.resume_group_id ?? `company:${value.company_id}/application:${value.application_id}`;
    const groupVersions = existing.filter(item => item.company_id === value.company_id && (item.resume_group_id ?? `company:${item.company_id}/application:${item.application_id}`) === groupId);
    const title = value.resume_title?.trim() || groupVersions.find(item => item.resume_title)?.resume_title || targets[0].job_title || "Resume";
    const version_number = Math.max(0, ...groupVersions.map(item => item.version_number)) + 1;
    for (const version of groupVersions) await req(store.put({ ...version, resume_group_id: groupId, resume_title: title }));
    const record = { ...value, application_ids: ids, version_number,
      resume_group_id: groupId, resume_title: title };
    const id = Number(await req(store.add(record)));
    for (const app of targets) await req(appStore.put({ ...app, assigned_resume_version_id: id, updated_at: now() }));
    return { ...record, id };
  });
}

async function assignResume(applicationId: number, versionId: number | null) {
  return tx(["applications", "resume_versions"], "readwrite", async (_, transaction) => {
    const apps = transaction.objectStore("applications");
    const store = transaction.objectStore("resume_versions");
    const app = await req<Application | undefined>(apps.get(applicationId));
    if (!app) throw new Error("Application not found");
    if (versionId !== null) {
      const version = await req<ResumeVersion | undefined>(store.get(versionId));
      if (!version) throw new Error("Resume version not found");
      if (version.company_id !== app.company_id) throw new Error("Select a resume from this company only.");
      await req(store.put({ ...version, application_ids: [...new Set([...(version.application_ids ?? [version.application_id]), applicationId])] }));
    }
    await req(apps.put({ ...app, assigned_resume_version_id: versionId, updated_at: now() }));
  });
}

async function deleteResumeVersion(id: number) {
  await tx(["applications", "resume_versions"], "readwrite", async (_, transaction) => {
    const store = transaction.objectStore("applications");
    for (const app of await req<Application[]>(store.getAll())) {
      if (app.assigned_resume_version_id === id) await req(store.put({ ...app, assigned_resume_version_id: null, updated_at: now() }));
    }
    await req(transaction.objectStore("resume_versions").delete(id));
  });
}

async function refineResumeVersion(id: number, applicationId: number, content: string, instruction = "") {
  const stored = await get<StoredResumeVersion>("resume_versions", id);
  if (!stored) throw new Error("Resume version not found");
  const original = hydrateResumeVersion(stored);
  if (original.source === "uploaded") throw new Error("Uploaded PDFs are immutable. Upload a new version instead.");
  const app = await get<Application>("applications", applicationId);
  if (!app) throw new Error("Application not found");
  let resume = parseStructuredResumeJson(content, false);
  if (original.company_id !== app.company_id) throw new Error("Select a resume from this company only.");
  let usage: AiUsage | undefined;
  let settings: AiSettings | undefined;
  if (instruction.trim()) {
    settings = await aiSettings();
    if (!settings.api_key) throw new Error("Save AI settings before refining resumes");
    const result = await callResumeAi(settings, JSON.stringify({ existingResume: resume, instruction, targetJD: app.job_description }), await profile(), true);
    resume = result.resume;
    usage = result.usage;
  }
  // Refinements must not silently prune unrelated content to fit the page.
  const tex = renderResumeLatex(resume);
  const compiled = await compileResumeLatex(tex);
  if (compiled.pageCount !== 1) throw new Error("Refinement does not fit one page. Shorten the edited content and try again; the original version is unchanged." + (usage ? ` Estimated cost: $${usage.estimated_usd.toFixed(4)}.` : ""));
  return saveAssignedVersion({ application_id: applicationId, application_ids: [applicationId], company_id: app.company_id,
    resume_group_id: original.resume_group_id ?? `company:${original.company_id}/application:${original.application_id}`,
    resume_title: original.resume_title || app.job_title || "Resume",
    parent_version_id: original.id, version_number: 0, structured_resume: resume, tex_source: tex, pdf_file: compiled.pdfFile,
    provider: settings?.provider ?? "manual", model: settings?.model ?? "Manual edit", reasoning_effort: settings?.reasoning_effort,
    ai_usage: usage, created_at: now() });
}

async function generateResumeVersion(applicationId: number, extraInstructions: string, applicationIds: number[] = [applicationId], resumeTitle = "") {
  const app = await get<Application>("applications", applicationId);
  if (!app) throw new Error("Application not found");
  const settings = await aiSettings();
  if (!settings.api_key || !settings.model) throw new Error("Save AI settings before generating resumes");
  const profileData = await profile();
  const targets = await Promise.all([...new Set([applicationId, ...applicationIds])].map(id => get<Application>("applications", id)));
  if (targets.some(target => !target || !target.job_description.trim())) throw new Error("Every selected application needs a job description.");
  if (targets.some(target => target!.company_id !== app.company_id)) throw new Error("Select applications from this company only.");
  const generated = await callResumeAi(settings, generationPrompt(profileData, targets.map(target => target!), extraInstructions), profileData);
  let rendered;
  try { rendered = await renderOnePageResume(generated.resume); }
  catch (error) {
    const charge = generated.usage ? ` Estimated cost: US$${generated.usage.estimated_usd.toFixed(4)}.` : " Cost unavailable.";
    throw new Error(`${error instanceof Error ? error.message : "PDF generation failed"}${charge}`);
  }
  return saveAssignedVersion({
    application_ids: targets.map(target => target!.id),
    resume_title: resumeTitle.trim() || `${companyName(app.company_id)} Resume`,
    application_id: applicationId,
    company_id: app.company_id,
    version_number: 0,
    structured_resume: rendered.structuredResume,
    ai_usage: generated.usage,
    reasoning_effort: settings.reasoning_effort ?? defaultEffort(settings.model),
    tex_source: rendered.texSource,
    pdf_file: rendered.pdfFile,
    provider: settings.provider,
    model: settings.model,
    created_at: now(),
  } as ResumeVersion);
}
function versionRead(version: ResumeVersion, app?: Application): ResumeVersionRead {
  return {
    source: version.source,
    file_name: version.file_name,
    sha256: version.sha256,
    resume_group_id: version.resume_group_id ?? `company:${version.company_id}/application:${version.application_id}`,
    resume_title: version.resume_title || app?.job_title || "Resume",
    application_ids: version.application_ids ?? [version.application_id],
    parent_version_id: version.parent_version_id,
    id: version.id,
    application_id: version.application_id,
    company_id: version.company_id,
    company_name: companyName(version.company_id),
    job_title: app?.job_title || "",
    version_number: version.version_number,
    structured_resume: version.structured_resume,
    ai_usage: version.ai_usage,
    reasoning_effort: version.reasoning_effort,
    provider: version.provider,
    model: version.model,
    created_at: version.created_at,
  };
}

async function resumeReads(): Promise<GeneratedResume[]> {
  const [resumeVersions, apps] = await Promise.all([versions(), applications()]);
  return resumeRows(resumeVersions, apps);
}

function resumeRows(resumeVersions: ResumeVersion[], apps: Application[]): GeneratedResume[] {
  const byId = new Map(apps.map(app => [app.id, app]));
  return resumeVersions.map(version => {
    const app = byId.get(version.application_id);
    return {
      ...versionRead(version, app),
      resume_name: version.source === "uploaded" ? version.resume_title || version.file_name || "Uploaded PDF" : `${companyName(version.company_id)} ${app?.job_title || "Resume"} v${version.version_number}`,
      jd_text: app?.job_description || "",
      generated_latex: version.tex_source,
      notes: app?.notes || "",
      updated_at: version.created_at,
    };
  });
}

async function exportBackup() {
  const [states, profileData, settings, apps, resumeVersions, consoleRequests] = await Promise.all([
    all<CompanyState>("company_states"), profile(), aiSettings(), applications(), versions(), all("console_requests"),
  ]);
  const files: Record<string, Blob | string> = {};
  const metadata = resumeVersions.map(version => {
    const app = apps.find(item => item.id === version.application_id);
    const path = `resumes/${slug(companyName(version.company_id))}/${slug(app?.job_title || "application")}/v${version.version_number}-${version.id}`;
    files[`${path}.pdf`] = version.pdf_file;
    files[`${path}.tex`] = version.tex_source;
    const { pdf_file: _pdf, docx_file: _legacyDocx, tex_source: _tex, ...rest } = version;
    return { ...rest, pdf_path: `${path}.pdf`, tex_path: `${path}.tex` };
  });
  files["data.json"] = JSON.stringify({ company_states: states, resume_profile: profileData, ai_settings: { ...settings, api_key: "" }, applications: apps, resume_versions: metadata, console_requests: consoleRequests }, null, 2);
  return makeZip(files);
}

async function prepareBackup(file: File) {
  const files = await readStoreZip(file);
  const dataBlob = files["data.json"];
  if (!dataBlob) throw new Error("Backup is missing data.json");
  const data = JSON.parse(await dataBlob.text()) as {
    company_states?: CompanyState[];
    resume_profile?: ResumeProfile;
    applications?: Application[];
    console_requests?: Array<{ request_id: string }>;
    resume_versions?: Array<Record<string, unknown> & {
      company_id: number;
      structured_resume: unknown;
      pdf_path?: string;
      tex_path?: string;
      docx_path?: string;
      tex_source?: string;
    }>;
  };
  if (!data || !Array.isArray(data.applications) || !Array.isArray(data.resume_versions)
    || !Array.isArray(data.company_states) || data.resume_profile?.id !== 1
    || !Array.isArray(data.console_requests ?? [])) {
    throw new Error("Incomplete backup. Choose an original InternRadar export.");
  }
  // Run the same migration the app will use after restore, before clearing any store.
  try {
    const profile = migrateProfileData(data.resume_profile as unknown as Record<string, unknown>);
    if (![profile.education, profile.workExperiences, profile.researchExperiences, profile.projects,
        profile.certifications ?? []].every(list => Array.isArray(list) && list.every(item => item && typeof item === "object"))) throw new Error();
  } catch {
    throw new Error("Invalid resume profile in backup.");
  }
  const validId = (n: number) => Number.isSafeInteger(n) && n > 0;
  const checkCompany = (n: number) => validId(n) && COMPANY_CATALOG.some(c => c.id === canonicalCompanyId(n));
  if (data.applications.some(a => !a || !validId(a.id) || !checkCompany(a.company_id)
      || !stages.includes(a.application_stage) || typeof a.created_at !== "string" || typeof a.updated_at !== "string"
      || (a.is_draft != null && typeof a.is_draft !== "boolean")
      || (a.stage_history != null && (!Array.isArray(a.stage_history) || a.stage_history.some(stage => !stages.includes(stage))))
      || [a.due_date,a.assessment_deadline,a.submitted_at,a.requisition_id,a.next_action].some(value => value != null && typeof value !== "string")
      || [a.job_title, a.notes, a.job_description].some(value => typeof value !== "string"))
    || data.company_states.some(c => !c || !checkCompany(c.company_id))
    || new Set(data.applications.map(a => a.id)).size !== data.applications.length
    || data.resume_versions.some(v => !v || typeof v.id !== "number" || !validId(v.id) || !checkCompany(v.company_id) || typeof v.created_at !== "string")
    || new Set(data.resume_versions.map(v => v.id)).size !== data.resume_versions.length
    || data.console_requests?.some(r => !r || typeof r.request_id !== "string" || !r.request_id)
    || data.applications.some(a => a.assigned_resume_version_id && !data.resume_versions!.some(v =>
      v.id === a.assigned_resume_version_id && canonicalCompanyId(v.company_id) === canonicalCompanyId(a.company_id)))) {
    throw new Error("Invalid or inconsistent records in backup.");
  }
  const importedVersions = await Promise.all((data.resume_versions || []).map(async meta => {
    const { pdf_path: pdfPath, tex_path: texPath, docx_path: _legacyDocxPath, ...version } = meta;
    const pdfFile = pdfPath ? files[pdfPath] : undefined;
    if (!pdfFile) throw new Error(`Backup is missing resume PDF: ${pdfPath || "unknown path"}`);
    if (await pdfFile.slice(0, 5).text() !== "%PDF-") throw new Error("Invalid resume PDF in backup.");
    const structuredResume = version.source === "uploaded" ? null : normalizeStoredStructuredResume(version.structured_resume);
    const texSource = texPath && files[texPath]
      ? await files[texPath].text()
      : typeof version.tex_source === "string" && version.tex_source.trim()
        ? version.tex_source
        : structuredResume ? renderResumeLatex(structuredResume) : "";
    return {
      ...version,
      company_id: canonicalCompanyId(Number(version.company_id)),
      structured_resume: structuredResume,
      tex_source: texSource,
      pdf_file: asPdfBlob(pdfFile),
    };
  }));

  const restore = async () => tx(["company_states", "resume_profile", "applications", "resume_versions", "console_requests"], "readwrite", async (_, transaction) => {
    for (const store of ["company_states", "resume_profile", "applications", "resume_versions", "console_requests"]) await req(transaction.objectStore(store).clear());
    const importedStates = new Map<number, CompanyState>();
    for (const state of data.company_states || []) {
      const companyId = canonicalCompanyId(state.company_id);
      importedStates.set(companyId, mergeCompanyStates(importedStates.get(companyId), state, companyId));
    }
    for (const state of importedStates.values()) await req(transaction.objectStore("company_states").put(state));
    if (data.resume_profile) await req(transaction.objectStore("resume_profile").put(data.resume_profile));
    for (const app of data.applications || []) {
      await req(transaction.objectStore("applications").put({ ...app, company_id: canonicalCompanyId(app.company_id) }));
    }
    for (const version of importedVersions) await req(transaction.objectStore("resume_versions").put(version));
    for (const request of data.console_requests || []) await req(transaction.objectStore("console_requests").put(request));
  });
  return { applications: data.applications.length, resumes: importedVersions.length, restore };
}

async function importBackup(file: File) {
  await (await prepareBackup(file)).restore();
}
async function checkRequisition(store: IDBObjectStore, entry: Pick<Application, "company_id" | "requisition_id"> & Partial<Pick<Application, "id" | "job_url" | "job_title">>) {
  const key = entry.requisition_id?.trim().toLowerCase();
  if (!key) return;
  const rows = await req<Application[]>(store.getAll());
  const found = applicationIndex(rows.filter(row => row.id !== entry.id))({
    companyId: String(entry.company_id), id: key, url: entry.job_url || "", title: entry.job_title,
  });
  if (found.app) {
    throw new Error("This job ID already exists for this company. Open the existing role to update it.");
  }
}

// Shared browser-local storage boundary; the console never exposes arbitrary DB operations.
export { tx as databaseTransaction, req as databaseRequest };
export const api = {
  workspace,
  companies,
  company,
  updateCompany,
  analytics,
  profile,
  updateProfile: (data: ResumeProfileUpdate) => put("resume_profile", { id: 1, ...data, updated_at: now() }),
  features: async (): Promise<FeatureStatus> => {
    const settings = await aiSettings();
    return { ai_enabled: true, ai_configured: Boolean(settings.api_key && settings.model) };
  },
  aiSettings,
  saveAiSettings: (settings: Omit<AiSettings, "updated_at">) => put("ai_settings", { ...validatedAiSettings(settings), id: 1, updated_at: now() }),
  removeAiKey: async () => {
    const settings = await aiSettings();
    return put("ai_settings", { ...settings, api_key: "", updated_at: now() });
  },
  testAiConnection: async (settings: AiSettings) => {
    if (!settings.api_key || !settings.model) throw new Error("API key and model are required");
    const checked = normalizeAiSettings(settings);
    validatedAiSettings(checked);
    if (checked.provider === "gemini") { await callGemini(checked, 'Return JSON only: {"ok":true}'); return true; }
    if (checked.provider === "glm") { await callGlm(checked, [{ role: "user", content: 'Return JSON only: {"ok":true}' }]); return true; }
    const response = await fetch(`https://api.openai.com/v1/models/${encodeURIComponent(checked.model)}`, { headers: { Authorization: `Bearer ${checked.api_key}` } });
    if (!response.ok) await responseError(response);    return true;
  },
  applications,
  markCompanyStage,
  setUnmatchedOACompleted,
  createApplication: async (data: Pick<Application, "company_id" | "job_title" | "job_description" | "notes">
    & Partial<Omit<Application, "id" | "created_at" | "updated_at">>) => {
    return tx(["applications"], "readwrite", async (_, transaction) => {
      const store = transaction.objectStore("applications");
      await checkRequisition(store, data);
      const stage = data.application_stage ?? "Applied";
      const record = { ...data, application_stage: stage,
        stage_history: data.is_draft ? [] : applicationHistory({application_stage:stage, stage_history:data.stage_history}),
        created_at: now(), updated_at: now() };
      return { ...record, id: Number(await req(store.add(record))) };
    });
  },
  updateApplication: async (id: number, data: Partial<Application>) => {
    return tx(["applications", "company_states"], "readwrite", async (_, transaction) => {
      const store = transaction.objectStore("applications");
      const current = await req<Application | undefined>(store.get(id));
      if (!current) throw new Error("Application not found");
      if (("requisition_id" in data && data.requisition_id !== current.requisition_id)
          || ("job_url" in data && data.job_url !== current.job_url)) await checkRequisition(store, { ...current, ...data, id });
      await req(store.put({ ...current, ...data, id,
        stage_history: (data.is_draft ?? current.is_draft) ? [] : applicationHistory(current, data.application_stage ?? current.application_stage, data.stage_history ?? current.stage_history), updated_at: now() }));
      if (data.application_stage && data.application_stage !== current.application_stage) await matchCompanyStage(transaction, current.company_id);
      return req<Application>(store.get(id));
    });
  },
  deleteApplication: async (id: number) => {
    // Keep immutable versions, including versions shared by other applications.
    await del("applications", id);
  },
  assignResume,
  assignResumeApplications: async (companyId: number, versionId: number, applicationIds: number[]) => {
    const ids = [...new Set(applicationIds)];
    if (!ids.length) throw new Error("Select at least one application.");
    await tx(["applications", "resume_versions"], "readwrite", async (_, transaction) => {
      const appStore = transaction.objectStore("applications");
      const store = transaction.objectStore("resume_versions");
      const version = await req<ResumeVersion | undefined>(store.get(versionId));
      if (!version || version.company_id !== companyId) throw new Error("Select a resume from this company only.");
      for (const id of ids) {
        const app = await req<Application | undefined>(appStore.get(id));
        if (!app || app.company_id !== companyId) throw new Error("Select applications from this company only.");
        await req(appStore.put({ ...app, assigned_resume_version_id: versionId, updated_at: now() }));
      }
      await req(store.put({ ...version, application_ids: [...new Set([...(version.application_ids ?? [version.application_id]), ...ids])] }));
    });
  },
  renameResumeGroup: async (companyId: number, groupId: string, title: string) => {
    if (!title.trim()) throw new Error("Enter a resume name.");
    await tx(["resume_versions"], "readwrite", async (_, transaction) => {
      const store = transaction.objectStore("resume_versions");
      for (const version of await req<ResumeVersion[]>(store.getAll())) {
        if (version.company_id === companyId && (version.resume_group_id ?? `company:${version.company_id}/application:${version.application_id}`) === groupId) {
          await req(store.put({ ...version, resume_title: title.trim() }));
        }
      }
    });
  },
  refineResumeVersion,
  generateResumeVersion,
  resumeVersions: async (applicationId: number) => {
    const [app, items] = await Promise.all([get<Application>("applications", applicationId), versions(applicationId)]);
    return items.map(item => versionRead(item, app));
  },
  getResumeVersion: async (id: number) => { const item = await get<StoredResumeVersion>("resume_versions", id); return item ? hydrateResumeVersion(item) : undefined; },
  deleteResumeVersion,
  resumes: resumeReads,
  companyResumes: async (companyId: number) => (await resumeReads()).filter(item => item.company_id === companyId),
  deleteResume: deleteResumeVersion,
  exportBackup,
  prepareBackup,
  importBackup,
};
