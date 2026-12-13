import { Companies } from "./components/Companies";
import { Building2, BriefcaseBusiness, Plus, Database, Settings2, SquareTerminal, CheckCircle2 } from "lucide-react";
import { CompanyPicker, type OpenCompany } from "./components/Workspace";
import { Applications, allRoles } from "./components/Applications";
import { useProfileDraft } from "./lib/useProfileDraft";
import { OPENAI_MODELS, defaultEffort, modelInfo, priceLabel as basePriceLabel, scenarioCost as baseScenarioCost } from "./lib/aiModels";
import type { ReasoningEffort } from "./lib/aiModels";
import { getGenerationTasks, subscribeGeneration, dismissGeneration } from "./lib/resumeGeneration";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  BarChart3, Download, ExternalLink, FileText, Grid2X2, LayoutDashboard,
  List, MapPin, Radar, Search, Star, Upload,
} from "lucide-react";
import { api, estimateResumeInput } from "./api/client";
import { CompanyModal } from "./components/CompanyModal";
import { ApplicationSankey } from "./components/ApplicationSankey";
import { Logo } from "./components/Logo";
import { ProfileEditor } from "./components/ProfileEditor";
import { ResumeModal } from "./components/ResumeModal";
import { JsonConsole } from "./components/JsonConsole";
import { downloadBlob } from "./lib/resumeFiles";
import { getSoftwareHiringLocations, matchesLocationFilter } from "./lib/locationFilter";
import { internHiringStatus } from "./lib/internHiring";
import { APPLICATION_STAGES } from "./lib/applicationStages";
import type {
  AiProvider, AiSettings, Analytics, Application, Company, CompanyStatus, CompanyUpdate,
  FeatureStatus, GeneratedResume, ResumeProfile, ResumeProfileUpdate,
} from "./types";

type Page = "applications" | "overview" | "settings" | "analytics" | "resume" | "console";
const statuses: CompanyStatus[] = ["Not Applied", "Applied"];
const hiringStages = APPLICATION_STAGES;
const tierOrder = ["S+", "S", "A+", "A", "B+", "B", "C", "D"];
const providerOptions: Array<{ value: AiProvider; label: string; models: Array<{ value: string; label: string }> }> = [
  {
    value: "openai",
    label: "OpenAI",
    models: OPENAI_MODELS.map(model => ({ value: model.id, label: basePriceLabel(model) })),
  },
  { value: "gemini", label: "Gemini", models: [{ value: "gemini-3.8-flash", label: "Gemini 3.8 Flash" }] },
  { value: "glm", label: "GLM", models: [{ value: "glm-5.3-flash", label: "GLM-5.3-Flash" }] },
];

function AnalyticsPage({ analytics }: { analytics: Analytics }) {
  const cards = [["Total companies", analytics.total_companies], ["Applied companies", analytics.applied_count], ["Applications", analytics.total_applications], ["Resume versions", analytics.saved_resume_count], ["Companies with resumes", analytics.companies_with_resumes]];
  const appliedByTier = (tier: string) => analytics.applied_tier_counts[tier] || 0;
  return <><div className="summary-grid personal-summary">{cards.map(([label, value]) => <div className="summary-card" key={label}><div><span>{label}</span><strong>{value}</strong></div></div>)}</div><div className="analytics-layout"><section className="panel"><div className="panel-head"><h2>Applied companies by tier</h2></div><div className="tier-stats">{tierOrder.map(tier => <div key={tier}><span className={`tier tier-${tier}`}>{tier}</span><strong>{appliedByTier(tier)}</strong><small>applied companies</small></div>)}</div></section><section className="panel"><div className="panel-head"><h2>Companies by tier</h2></div><div className="tier-stats">{tierOrder.map(tier => <div key={tier}><span className={`tier tier-${tier}`}>{tier}</span><strong>{analytics.tier_counts[tier] || 0}</strong><small>companies</small></div>)}</div></section><ApplicationSankey analytics={analytics} /></div></>;
}

function AiSettingsPanel({ settings, profile, onSave }: { settings: AiSettings; profile: ResumeProfileUpdate; onSave: () => Promise<void> }) {
  const estimatedInput = useMemo(() => estimateResumeInput(profile), [profile]);
  const [usageSamples, setUsageSamples] = useState<GeneratedResume[]>([]);
  useEffect(() => {
    let active = true;
    void api.resumes().then(items => { if (active) setUsageSamples(items); }).catch(() => { /* Use the default estimate if local history cannot be read. */ });
    return () => { active = false; };
  }, [settings.updated_at]);
  const priceLabel: typeof basePriceLabel = (model, effort, inputTokens) => basePriceLabel(model, effort, inputTokens, usageSamples);
  const scenarioCost: typeof baseScenarioCost = (model, effort, inputTokens) => baseScenarioCost(model, effort, inputTokens, usageSamples);
  const [form, setForm] = useState(settings);
  const [message, setMessage] = useState("");
  useEffect(() => setForm(settings), [settings.updated_at]);
  const models = providerOptions.find(option => option.value === form.provider)?.models || providerOptions[0].models;
  const setProvider = (provider: AiProvider) => {
    const model = providerOptions.find(option => option.value === provider)?.models[0].value || "gpt-5.6-sol";
    setForm(current => ({ ...current, provider, model, api_key: "", reasoning_effort: defaultEffort(model) }));
    setMessage("");
  };
  const save = async () => { try { await api.saveAiSettings(form); setMessage("Saved"); await onSave(); } catch (reason) { setMessage(reason instanceof Error ? reason.message : "Save failed"); } };
  const remove = async () => { const next = await api.removeAiKey(); setForm(next); setMessage("Key removed"); await onSave(); };
  const test = async () => { setMessage("Testing..."); try { await api.testAiConnection(form); setMessage("Connection OK"); } catch (reason) { setMessage(reason instanceof Error ? reason.message : "Test failed"); } };
  return <section className="content-panel ai-settings"><div className="toolbar"><div><span className="eyebrow">AI settings</span><h2>Resume generation provider</h2></div><div className="resume-actions"><button className="button ghost" onClick={test}>Test Connection</button><button className="button primary" onClick={save}>Save</button><button className="button ghost" onClick={remove}>Remove Key</button></div></div><div className="profile-grid"><label>Provider<select value={form.provider} onChange={event => setProvider(event.target.value as AiProvider)}>{providerOptions.map(provider => <option key={provider.value} value={provider.value}>{provider.label}</option>)}</select></label><label>Model<select value={form.model} onChange={event => setForm(current => ({ ...current, model: event.target.value, reasoning_effort: defaultEffort(event.target.value) }))}>{!models.some(model => model.value === form.model) && <option value={form.model}>{form.model} (unsupported; choose a listed model)</option>}{models.map(model => <option key={model.value} value={model.value}>{form.provider === "openai" ? priceLabel(modelInfo(model.value)!, modelInfo(model.value)!.efforts.includes(form.reasoning_effort!) ? form.reasoning_effort : defaultEffort(model.value), estimatedInput) : model.label}</option>)}</select></label>{form.provider === "openai" && <label>Reasoning<select value={form.reasoning_effort ?? defaultEffort(form.model)} onChange={event => setForm(current => ({ ...current, reasoning_effort: event.target.value as ReasoningEffort }))}>{modelInfo(form.model)?.efforts.map(effort => <option key={effort} value={effort}>{effort} (est. ${scenarioCost(modelInfo(form.model)!, effort, estimatedInput).toFixed(4)})</option>)}</select></label>}<label className="ai-key-field">API Key<input type="password" value={form.api_key} onChange={event => setForm(current => ({ ...current, api_key: event.target.value }))} autoComplete="off" /></label>{message && <p role="status" className={/^(Saved|Key removed|Connection OK)/.test(message) ? "helper-text" : "inline-error ai-settings-message"}>{message}</p>}</div></section>;
}

function ResumePage({ profile, settings, resumes, onProfileSave, onSettingsChanged, onDelete, onExport, onImport }: {
  profile: ResumeProfile;
  settings: AiSettings;
  resumes: GeneratedResume[];
  onProfileSave: (profile: ResumeProfileUpdate) => Promise<void>;
  onSettingsChanged: () => Promise<void>;
  onDelete: (resume: GeneratedResume) => Promise<void>;
  onExport: () => Promise<void>;
  onImport: (file: File) => Promise<void>;
}) {
  const { form, change, status, requestSave, flush } = useProfileDraft(profile, onProfileSave);
  const importRef = useRef<HTMLInputElement>(null);
  return <div className="resume-page"><AiSettingsPanel settings={settings} profile={form} onSave={onSettingsChanged} />
    <section className="content-panel"><div className="toolbar"><div><span className="eyebrow"><button type="button" role="status" onClick={requestSave}>{status}</button></span><h2>Resume profile</h2><p className="helper-text">Your master profile. Changes save automatically.</p></div><div className="resume-actions"><button className="button ghost" onClick={() => { void flush().then(onExport).catch(() => alert("Could not save and export your profile.")); }}><Download size={14} /> Export Everything</button><button className="button ghost" onClick={() => importRef.current?.click()}><Upload size={14} /> Import Backup</button><input ref={importRef} hidden type="file" accept=".zip" onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void flush().then(() => onImport(file)).catch(() => alert("Could not save profile.")); }} /></div></div>
      <ProfileEditor value={form} onChange={change} />
    </section><section className="content-panel"><div className="toolbar"><div><span className="eyebrow">{resumes.length} versions</span><h2>Saved resumes</h2></div></div>{resumes.length ? <div className="saved-resume-list">{resumes.map(resume => <article key={resume.id}><div><strong>{resume.resume_name}</strong><span>{resume.company_name} · {resume.job_title || "No job title"} · {new Date(resume.created_at).toLocaleString()}</span>{resume.source === "uploaded" ? <span>Uploaded PDF · Open the company Resume dialog to preview or download.</span> : <details><summary>View structured JSON</summary><pre>{JSON.stringify(resume.structured_resume, null, 2)}</pre></details>}</div><div><button className="delete" onClick={() => onDelete(resume)}>Delete</button></div></article>)}</div> : <p className="empty-copy">No resume versions yet. Open Resume from a company to generate one, or attach an existing PDF in Console.</p>}</section></div>;
}

export default function App() {
  const [page, setPage] = useState<Page>(() => {
    const saved = location.hash.slice(1);
    return ["applications","overview","analytics","console","resume","settings"].includes(saved) ? saved as Page : "applications";
  });
  const [roleFilter,setRoleFilter] = useState(allRoles);
  const [picker,setPicker] = useState(false);
  const [options,setOptions] = useState<Parameters<OpenCompany>[1]>({});
  const open: OpenCompany = (company, next={}) => { setOptions(next); setResumeCompany(company); };
  const navigate = (next: Page) => {
    if(page!==next) location.hash=next;
    setPage(next); window.scrollTo({top:0});
  };
  useEffect(()=>{
    const change=()=>{
      const page=location.hash.slice(1);
      setPage(["applications","overview","analytics","console","resume","settings"].includes(page) ? page as Page : "applications");
      window.scrollTo({top:0});
    };
    window.addEventListener("hashchange",change);
    return ()=>window.removeEventListener("hashchange",change);
  },[]);
  const [profileRevision, setProfileRevision] = useState(0);

  const generationTasks = useSyncExternalStore(subscribeGeneration, getGenerationTasks);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [profile, setProfile] = useState<ResumeProfile | null>(null);
  const [resumes, setResumes] = useState<GeneratedResume[]>([]);
  const [features, setFeatures] = useState<FeatureStatus | null>(null);
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [editing, setEditing] = useState<Company | null>(null);
  const [resumeCompany, setResumeCompany] = useState<Company | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      const [data, profileData, settingsData] = await Promise.all([api.workspace(), api.profile(), api.aiSettings()]);
      if (loading && !location.hash && !data.applications.length) setPage("overview");
      setApplications(data.applications);
      setCompanies(data.companies);
      setAnalytics(data.analytics);
      setProfile(profileData);
      setResumes(data.resumes);
      setFeatures({ ai_enabled: true, ai_configured: !!(settingsData.api_key && settingsData.model) });
      setSettings(settingsData);
      setError("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to load InternRadar"); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const updateCompany = async (company: Company, data: CompanyUpdate) => {
    const updated = await api.updateCompany(company.id, data);
    setCompanies(current => current.map(item => item.id === updated.id ? updated : item));

  };
  if (loading) return <div className="app-state"><Radar className="spin" size={34} /><strong>Loading InternRadar...</strong></div>;
  if (error || !analytics || !profile || !settings) return <div className="app-state"><Radar size={34} /><strong>Unable to load local data</strong><p>{error}</p><button className="button primary" onClick={load}>Try again</button></div>;

  const nav = [
    ["applications", BriefcaseBusiness, "Applications"], ["overview", Building2, "Companies"],
    ["analytics", BarChart3, "Analytics"], ["resume", FileText, "Resume"],
    ["console", SquareTerminal, "Console"], ["settings", Settings2, "Settings"],
  ] as const;
  const caption = page === "applications" ? analytics.total_applications + " submitted · " + (applications.length-analytics.total_applications) + " drafts"
    : page === "overview" ? companies.length + " companies" : "";
  return <div className="desk">
    <aside className="rail">
      <div className="wordmark"><span><Radar size={23}/></span>InternRadar</div>
      <nav aria-label="Workspace">
        {nav.map(([id,Icon,label]) => <button key={id} aria-current={page===id?"page":undefined} onClick={()=>navigate(id)}>
          <Icon size={18}/><span>{label}</span>
        </button>)}
      </nav>
      <button className="storage" onClick={()=>navigate("settings")}><Database size={17}/><span>Local storage<small>Manage backups</small></span></button>
    </aside>
    <main>
      <header className="desk-title">
        <div><h1>{nav.find(([id])=>id===page)?.[2]}</h1>{caption && <p>{caption}</p>}</div>
        {(page==="applications"||page==="overview") && <button className="button primary" onClick={()=>setPicker(true)}><Plus size={17}/> Add application</button>}
      </header>
    <div aria-live="polite" className="generation-status-list">{generationTasks.map(task => <div className="compiler-note" key={task.companyId}><button className="button ghost compact-button" onClick={() => { const company = companies.find(item => item.id === task.companyId); if (company) open(company,{showResumes:true}); }}>{task.companyName}: {task.status === "running" ? "Generating resume..." : task.status === "completed" ? "Resume ready" : "Generation failed"}</button>{task.status !== "running" && <button className="button ghost compact-button" aria-label={`Dismiss generation status for ${task.companyName}`} onClick={() => dismissGeneration(task.companyId)}>Dismiss</button>}</div>)}</div>
    {page === "applications" && <Applications apps={applications} companies={companies} resumes={resumes} open={open}
      add={()=>setPicker(true)} refresh={load} filter={roleFilter} setFilter={setRoleFilter} />}
    {page === "settings" && <AiSettingsPanel settings={settings} profile={profile} onSave={load}/>}
    {page === "overview" && <Companies companies={companies} apps={applications} update={updateCompany} edit={setEditing} open={open}/>}
    {page === "analytics" && <AnalyticsPage analytics={analytics} />}
    {page === "console" && <JsonConsole onSaved={load} />}
    {page === "resume" && <ResumePage key={profileRevision} profile={profile} settings={settings} resumes={resumes} onProfileSave={async data => setProfile(await api.updateProfile(data))} onSettingsChanged={load} onDelete={async resume => { if (confirm(`Delete ${resume.resume_name}?`)) { await api.deleteResume(resume.id); await load(); } }} onExport={async () => downloadBlob(await api.exportBackup(), `InternRadar-backup-${new Date().toISOString().slice(0, 10)}.zip`)} onImport={async file => { try {
        const plan = await api.prepareBackup(file);
        if (!confirm(`Replace local data (${applications.length} applications, ${resumes.length} resumes) with ${plan.applications} applications and ${plan.resumes} resumes? A safety copy will download first. Your AI key stays on this device.`)) return;
        downloadBlob(await api.exportBackup(), "InternRadar-before-restore-" + Date.now() + ".zip");
        await plan.restore();
        setProfileRevision(n => n + 1);
        await load();
      } catch (reason) { alert(reason instanceof Error ? reason.message : "Restore failed."); } }} />}</main>
    {picker && <CompanyPicker companies={companies} open={open} close={()=>setPicker(false)}/>}
    {editing && <CompanyModal company={editing} onClose={() => setEditing(null)} onSave={data => updateCompany(editing, data)} />}{resumeCompany && <ResumeModal {...options} company={resumeCompany} features={features} onClose={() => setResumeCompany(null)} onSaved={load} />}</div>;
}
