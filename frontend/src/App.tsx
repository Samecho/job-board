import { Companies } from "./components/Companies";
import { Building2, BriefcaseBusiness, Plus, Database, Settings2, SquareTerminal, CheckCircle2 } from "lucide-react";
import { CompanyPicker, type OpenCompany } from "./components/Workspace";
import { Applications, allRoles } from "./components/Applications";
import { useProfileDraft } from "./lib/useProfileDraft";
import { getGenerationTasks, subscribeGeneration, dismissGeneration } from "./lib/resumeGeneration";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  BarChart3, Download, ExternalLink, FileText, Grid2X2, LayoutDashboard,
  List, MapPin, Radar, Search, Star, Upload,
} from "lucide-react";
import { api } from "./api/client";
import { CompanyModal } from "./components/CompanyModal";
import { ApplicationSankey } from "./components/ApplicationSankey";
import { Logo } from "./components/Logo";
import { ProfileEditor } from "./components/ProfileEditor";
import { ResumeModal } from "./components/ResumeModal";
import { JsonConsole } from "./components/JsonConsole";
import { Settings } from "./components/Settings";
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
function AnalyticsPage({ analytics }: { analytics: Analytics }) {
  const cards = [["Total companies", analytics.total_companies], ["Applied companies", analytics.applied_count], ["Applications", analytics.total_applications], ["Resume versions", analytics.saved_resume_count], ["Companies with resumes", analytics.companies_with_resumes]];
  const appliedByTier = (tier: string) => analytics.applied_tier_counts[tier] || 0;
  return <><div className="summary-grid personal-summary">{cards.map(([label, value]) => <div className="summary-card" key={label}><div><span>{label}</span><strong>{value}</strong></div></div>)}</div><div className="analytics-layout"><section className="panel"><div className="panel-head"><h2>Applied companies by tier</h2></div><div className="tier-stats">{tierOrder.map(tier => <div key={tier}><span className={`tier tier-${tier}`}>{tier}</span><strong>{appliedByTier(tier)}</strong><small>applied companies</small></div>)}</div></section><section className="panel"><div className="panel-head"><h2>Companies by tier</h2></div><div className="tier-stats">{tierOrder.map(tier => <div key={tier}><span className={`tier tier-${tier}`}>{tier}</span><strong>{analytics.tier_counts[tier] || 0}</strong><small>companies</small></div>)}</div></section><ApplicationSankey analytics={analytics} /></div></>;
}

function ResumePage({ profile, resumes, onProfileSave, onDelete }: {
  profile: ResumeProfile;
  resumes: GeneratedResume[];
  onProfileSave: (profile: ResumeProfileUpdate) => Promise<void>;
  onDelete: (resume: GeneratedResume) => Promise<void>;
}) {
  const { form, change, status, requestSave, flush } = useProfileDraft(profile, onProfileSave);
  return <div className="resume-page">
    <section className="content-panel"><div className="toolbar"><h2>Resume profile</h2><button type="button" onClick={requestSave}>{status}</button></div>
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
    {page === "settings" && <Settings settings={settings} profile={profile} count={applications.length} resumes={resumes} refresh={load} generating={generationTasks.some(task=>task.status==="running")}/>}
    {page === "overview" && <Companies companies={companies} apps={applications} update={updateCompany} edit={setEditing} open={open}/>}
    {page === "analytics" && <AnalyticsPage analytics={analytics} />}
    {page === "console" && <JsonConsole onSaved={load} />}
    {page === "resume" && <ResumePage profile={profile} resumes={resumes} onProfileSave={async data => setProfile(await api.updateProfile(data))} onDelete={async resume => { if (confirm(`Delete ${resume.resume_name}?`)) { await api.deleteResume(resume.id); await load(); } }} />}</main>
    {picker && <CompanyPicker companies={companies} open={open} close={()=>setPicker(false)}/>}
    {editing && <CompanyModal company={editing} onClose={() => setEditing(null)} onSave={data => updateCompany(editing, data)} />}{resumeCompany && <ResumeModal {...options} company={resumeCompany} features={features} onClose={() => setResumeCompany(null)} onSaved={load} />}</div>;
}
