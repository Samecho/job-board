import { Companies } from "./components/Companies";
import {
  Building2,
  BriefcaseBusiness,
  Plus,
  Database,
  Settings2,
  Compass,
  SquareTerminal,
  BarChart3,
  FileText,
  Radar,
} from "lucide-react";
import { CompanyPicker, type OpenCompany } from "./components/Workspace";
import { Applications, allRoles } from "./components/Applications";
import { ResumeStudio } from "./components/ResumeStudio";
import { getGenerationTasks, subscribeGeneration, dismissGeneration } from "./lib/resumeGeneration";
import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "./api/client";
import { CompanyModal } from "./components/CompanyModal";
import { AnalyticsPage } from "./components/AnalyticsPage";
import { ResumeModal } from "./components/ResumeModal";
import { JsonConsole } from "./components/JsonConsole";
import { Settings } from "./components/Settings";
import { Discover } from "./components/Discover";
import type {
  AiSettings,
  Analytics,
  Application,
  Company,
  CompanyUpdate,
  FeatureStatus,
  GeneratedResume,
  ResumeProfile,
} from "./types";

const nav = [
  ["applications", BriefcaseBusiness, "Applications"],
  ["discover", Compass, "Discover"],
  ["overview", Building2, "Companies"],
  ["analytics", BarChart3, "Analytics"],
  ["resume", FileText, "Resume"],
  ["console", SquareTerminal, "Console"],
  ["settings", Settings2, "Settings"],
] as const;
type Page = (typeof nav)[number][0];
const currentPage = (): Page => nav.find(([key]) => key === location.hash.slice(1))?.[0] ?? "applications";

export default function App() {
  const [page, setPage] = useState<Page>(currentPage);
  const [roleFilter, setRoleFilter] = useState(allRoles);
  const [picker, setPicker] = useState(false);
  const [options, setOptions] = useState<Parameters<OpenCompany>[1]>({});
  const open: OpenCompany = (company, next = {}) => {
    setOptions(next);
    setResumeCompany(company);
  };
  const navigate = (next: Page) => {
    if (page !== next) location.hash = next;
    setPage(next);
    window.scrollTo({ top: 0 });
  };
  useEffect(() => {
    const change = () => {
      setPage(currentPage());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);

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
      const [data, profileData, settingsData] = await Promise.all([
        api.workspace(),
        api.profile(),
        api.aiSettings(),
      ]);
      if (loading && !location.hash && !data.applications.length) setPage("overview");
      setApplications(data.applications);
      setCompanies(data.companies);
      setAnalytics(data.analytics);
      setProfile(profileData);
      setResumes(data.resumes);
      setFeatures({ ai_enabled: true, ai_configured: !!(settingsData.api_key && settingsData.model) });
      setSettings(settingsData);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load InternRadar");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, []);

  const updateCompany = async (company: Company, data: CompanyUpdate) => {
    const updated = await api.updateCompany(company.id, data);
    setCompanies((current) => current.map((item) => (item.id === updated.id ? updated : item)));
  };
  if (loading)
    return (
      <div className="app-state">
        <Radar className="spin" size={34} />
        <strong>Loading InternRadar...</strong>
      </div>
    );
  if (error || !analytics || !profile || !settings)
    return (
      <div className="app-state">
        <Radar size={34} />
        <strong>Unable to load local data</strong>
        <p>{error}</p>
        <button className="button primary" onClick={load}>
          Try again
        </button>
      </div>
    );

  const caption =
    page === "applications"
      ? analytics.total_applications +
        " submitted · " +
        (applications.length - analytics.total_applications) +
        (applications.length - analytics.total_applications === 1 ? " draft" : " drafts")
      : page === "overview"
        ? companies.filter((c) => c.is_favourite).length + " saved · " + analytics.applied_count + " applied"
        : page === "discover" ? "Daily internships · B+ and above" : "";
  return (
    <div className="desk">
      <aside className="rail">
        <div className="wordmark">
          <span>
            <Radar size={23} />
          </span>
          InternRadar
        </div>
        <nav aria-label="Workspace">
          {nav.map(([id, Icon, label]) => (
            <button key={id} aria-label={label} title={label} className={id === "console" ? "nav-tools" : undefined}
              aria-current={page === id ? "page" : undefined} onClick={() => navigate(id)}>
              <Icon size={18} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <button className="storage" onClick={() => navigate("settings")}>
          <Database size={17} />
          <span>
            Local storage<small>Manage backups</small>
          </span>
        </button>
      </aside>
      <main>
        <header className="desk-title">
          <div>
            <h1>{nav.find(([id]) => id === page)?.[2]}</h1>
            {caption && <p>{caption}</p>}
          </div>
          {(page === "applications" || page === "overview") && (
            <button className="button primary" onClick={() => setPicker(true)}>
              <Plus size={17} /> Add application
            </button>
          )}
        </header>
        <div aria-live="polite" className="generation-status-list">
          {generationTasks.map((task) => (
            <div className="compiler-note" key={task.companyId}>
              <button
                className="button ghost compact-button"
                onClick={() => {
                  const company = companies.find((item) => item.id === task.companyId);
                  if (company) open(company, { showResumes: true });
                }}
              >
                {task.companyName}:{" "}
                {task.status === "running"
                  ? "Generating resume..."
                  : task.status === "completed"
                    ? "Resume ready"
                    : "Generation failed"}
              </button>
              {task.status !== "running" && (
                <button
                  className="button ghost compact-button"
                  aria-label={`Dismiss generation status for ${task.companyName}`}
                  onClick={() => dismissGeneration(task.companyId)}
                >
                  Dismiss
                </button>
              )}
            </div>
          ))}
        </div>
        {page === "applications" && (
          <Applications
            apps={applications}
            companies={companies}
            resumes={resumes}
            open={open}
            add={() => setPicker(true)}
            refresh={load}
            filter={roleFilter}
            setFilter={setRoleFilter}
          />
        )}
        {page === "settings" && (
          <Settings
            settings={settings}
            profile={profile}
            count={applications.length}
            resumes={resumes}
            refresh={load}
            generating={generationTasks.some((task) => task.status === "running")}
          />
        )}
        {page === "overview" && (
          <Companies
            companies={companies}
            apps={applications}
            update={updateCompany}
            edit={setEditing}
            open={open}
          />
        )}
        {page === "analytics" && (
          <AnalyticsPage
            analytics={analytics}
            apps={applications}
            show={(stage) => {
              setRoleFilter({ ...allRoles, stage });
              navigate("applications");
            }}
          />
        )}
        {page === "discover" && <Discover applications={applications} companies={companies} profile={profile} open={open} />}
        {page === "console" && <JsonConsole onSaved={load} />}
        {page === "resume" && (
          <ResumeStudio
            profile={profile}
            resumes={resumes}
            apps={applications}
            companies={companies}
            open={open}
            refresh={load}
            save={async (data) => setProfile(await api.updateProfile(data))}
          />
        )}
      </main>
      {picker && <CompanyPicker companies={companies} open={open} close={() => setPicker(false)} />}
      {editing && (
        <CompanyModal
          company={editing}
          onClose={() => setEditing(null)}
          onSave={(data) => updateCompany(editing, data)}
        />
      )}
      {resumeCompany && (
        <ResumeModal
          {...options}
          company={resumeCompany}
          features={features}
          onClose={() => setResumeCompany(null)}
          onSaved={load}
        />
      )}
    </div>
  );
}
