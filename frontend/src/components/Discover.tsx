import { useEffect, useMemo, useState } from "react";
import { AlertCircle, ArrowUpRight, CheckCircle2, ChevronDown, Plus, SearchX } from "lucide-react";
import type { Application, Company, ResumeProfile } from "../types";
import {
  allCS, degreeLabels, degreeOptions, listingRegions, loadFeed, matchesDegree, matchesRole,
  matchesTerm, normalizeSearch, publicLink, roleOptions, termOptions, termsOf, tiers, unspecified, type Snapshot,
} from "../lib/discovery";
import { discoverRows, rankQueue, readPreferences, savePreferences, type DiscoveryRow, type Preferences, type Ranked } from "../lib/priority";
import { Explanation, inBucket, QueueOptions, QueueTabs, type Bucket } from "./Priority";
import { SearchBox, type OpenCompany } from "./Workspace";
import "../styles/discover.css";

const report = "https://github.com/Samecho/job-board/blob/job-data/coverage.md";
const defaults = {
  query: "", region: "", field: "", degree: "", tier: "", term: "",
  recent: false, saved: false, hideApplied: true, includeUnspecified: false, urgent: false, hasJD: false,
};
const pageSize = 50;

type Props = { applications: Application[]; companies: Company[]; profile: ResumeProfile; open: OpenCompany };

function Coverage({ data }: { data: Snapshot }) {
  const { generatedAt, companies, stats } = data;
  const stale = Date.now() - Date.parse(generatedAt) > 30 * 3600000;
  const gaps = companies.filter(c => c.issues.length).sort((a, b) =>
    Number(b.priority) - Number(a.priority) || a.name.localeCompare(b.name));
  const attention = stale || stats.missing > stats.limit || gaps.some(c => c.priority);
  const Icon = attention ? AlertCircle : CheckCircle2;
  return <details className={"scan-coverage sheet" + (attention ? " scan-warning" : "")}>
    <summary>
      <Icon size={18} aria-hidden />
      <strong>{stats.complete} of {companies.length} companies verified</strong>
      <span className="scan-gaps-count">{gaps.length} unverified</span>
      <time dateTime={generatedAt}>{stale ? "Outdated" : "Last scan"} · {new Date(generatedAt).toLocaleString(undefined,
        { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time>
      <ChevronDown size={16} aria-hidden />
    </summary>
    <div className="scan-breakdown">
      <p>{stats.current.toLocaleString()} listings found in this scan. First seen is the discovery date, not the posting date.</p>
      {stats.descriptions !== undefined && <p>{stats.descriptions.toLocaleString()} supplied descriptions of 250+ characters.
        Short or missing descriptions require review. Source coverage does not guarantee complete job text.</p>}
      <p>{stats.complete - (stats.mirrored ?? 0) - (stats.shared ?? 0)} companies checked directly, {stats.mirrored ?? 0} via public mirrors
        and {stats.shared ?? 0} via parent boards matched by team name. Target: at most {stats.limit} unverified companies.
        These checks measure source coverage, not every opening.{" "}
        <a href={report} target="_blank" rel="noreferrer">Full report <ArrowUpRight size={13}/></a>
      </p>
      <div className="scan-gaps">
        {gaps.map(c => <div key={c.id}>
          <a href={publicLink(c.careerUrl) || undefined} target="_blank" rel="noreferrer">{c.name}</a>
          <span>{c.issues.join(" · ")}</span>
        </div>)}
      </div>
    </div>
  </details>;
}

function Results({ data, applications, companies, profile, open }: Props & { data: Snapshot }) {
  const [filters, setFilters] = useState(defaults);
  const [personal, setPersonal] = useState(false);
  const [bucket, setBucket] = useState<Bucket>("queue");
  const [prefs, setPrefs] = useState(() => readPreferences(profile));
  const [storageError, setStorageError] = useState(false);
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);
  const update = (patch: Partial<Preferences>) => {
    const next = { ...prefs, ...patch };
    setStorageError(!savePreferences(next));
    setPrefs(next);
  };
  const [limit, setLimit] = useState(pageSize);
  const change = (patch: Partial<typeof defaults>) => {
    setFilters(current => ({ ...current, ...patch,
      includeUnspecified: patch.degree !== undefined ? false : patch.includeUnspecified ?? current.includeUnspecified }));
    setLimit(pageSize);
  };
  const day = data.generatedAt.slice(0, 10);
  const rows = useMemo(() => discoverRows(data, applications, companies), [data, applications, companies]);
  const catalog = useMemo(() => new Map(companies.map(c => [String(c.id), c])), [companies]);
  const ranked = useMemo(() => personal ? rankQueue(rows, data, applications, profile, prefs, clock) : [],
    [personal, rows, data, applications, profile, prefs, clock]);

  const { query, region, field, degree, tier, term, recent, saved, hideApplied, includeUnspecified } = filters;
  const words = normalizeSearch(query).trim().split(/\s+/);
  const filter = (r: DiscoveryRow) =>
    (!hideApplied || !r.app || r.app.is_draft) && (!saved || r.saved) &&
    (!recent || (!r.job.retained && r.job.firstSeen === day)) &&
    (!tier || r.ranks.includes(tier)) && (!region || r.regions[region as keyof typeof r.regions]) &&
    matchesDegree(r.job, degree, includeUnspecified) && matchesRole(r.job, field) &&
    matchesTerm(r.job, term) && words.every(w => r.text.includes(w));
  const candidates = ranked.filter(r => filter(r) && (!filters.urgent || (r.due >= 0 && r.due <= 7))
    && (!filters.hasJD || r.job.analysis?.source === "description"));
  const matches = personal ? candidates.filter(r => inBucket(r.status, bucket)) : rows.filter(filter);
  const preset = personal ? { ...defaults, region: "US & Canada", field: allCS } : defaults;
  const baseline = rows.every(r => r.job.firstSeen === day);
  const select = (key: "region" | "field" | "degree" | "term" | "tier", label: string, options: string[]) => (
    <select aria-label={label} value={filters[key]} onChange={e => change({ [key]: e.target.value })}>
      {!options.includes(label) && <option value="">{label}</option>}
      {options.map(value => <option key={value}>{value}</option>)}
    </select>
  );
  return <div className="sheet scan-list">
    <div className="priority-modes" role="group" aria-label="Discover view">
      <button aria-pressed={!personal} onClick={() => { setPersonal(false); change(defaults); }}>All listings</button>
      <button aria-pressed={personal} onClick={() => { setPersonal(true); setBucket("queue"); change({ ...defaults, region: "US & Canada", field: allCS }); }}>For You</button>
      {personal && <span>US &amp; Canada · CS internships · sorted by priority</span>}
    </div>
    {personal && <QueueOptions prefs={prefs} update={update} storageError={storageError}/>}
    <div className="tools">
      <SearchBox value={query} change={query => change({ query })} placeholder="Search jobs, companies, cities or IDs" />
      {select("region", personal ? "All US & Canada" : "All locations", Object.keys(listingRegions("")))}
      {select("field", personal ? allCS : "All roles", roleOptions)}
      {select("degree", "All degrees", degreeOptions)}
      {select("term", "All terms", termOptions)}
      {select("tier", "All tiers", tiers)}
    </div>
    <div className="scan-options">
      <strong role="status">{matches.length.toLocaleString()} {matches.length === 1 ? "match" : "matches"}</strong>
      {personal && <>
        <label><input type="checkbox" checked={filters.urgent} onChange={e => change({ urgent: e.target.checked })}/>Due within 7 days</label>
        <label><input type="checkbox" checked={filters.hasJD} onChange={e => change({ hasJD: e.target.checked })}/>With JD text</label>
      </>}
      {degree && degree !== unspecified && <label><input type="checkbox" checked={includeUnspecified}
        onChange={e => change({ includeUnspecified: e.target.checked })}/>Include unspecified</label>}
      {!baseline && <label><input type="checkbox" checked={recent} onChange={e => change({ recent: e.target.checked })}/>New this scan</label>}
      <label><input type="checkbox" checked={saved} onChange={e => change({ saved: e.target.checked })}/>Saved companies</label>
      {!personal && <label><input type="checkbox" checked={hideApplied} onChange={e => change({ hideApplied: e.target.checked })}/>Hide applied</label>}
      {Object.keys(defaults).some(key => filters[key as keyof typeof filters] !== preset[key as keyof typeof filters]) &&
        <button className="text-link" onClick={() => change(preset)}>Reset filters</button>}
    </div>
    {personal && <QueueTabs items={candidates} bucket={bucket} select={b => { setBucket(b); setLimit(pageSize); }}/>}
    {!term && !personal && <p className="scan-hint">All terms includes {matches.filter(r => !termsOf(r.job).length).length.toLocaleString()} with no confirmed term.
      {" "}{matches.filter(r => matchesTerm(r.job, "Summer 2027")).length.toLocaleString()} match Summer 2027;
      {" "}{matches.filter(r => matchesTerm(r.job, "Fall 2027")).length.toLocaleString()} match Fall 2027. Terms can overlap.</p>}
    {degree && <p className="scan-hint">{degree === unspecified
      ? "No degree level found in the title or available description. Check the posting for requirements."
      : "Degree matches come from titles and available descriptions. A posting can list multiple levels."}</p>}
    <div className="scan-heading">
      <span>Role &amp; company</span><span>Location</span><span>{personal ? "Priority" : "First seen"}</span><span>Tracker</span>
    </div>
    {matches.slice(0, limit).map((row: DiscoveryRow | Ranked) => {
      const { job, employer, app, possible } = row;
      const priority = "status" in row ? row : undefined;
      const record = app ?? possible;
      const company = catalog.get(record ? String(record.company_id) : job.companyId);
      const previous = job.retained || job.lastSeen !== day;
      const date = previous ? job.lastSeen : job.firstSeen;
      const action = app ? app.is_draft ? "Draft" : "Applied" : possible ? "Check" : "Track";
      return <div className="scan-row" key={[job.companyId, job.id, job.url].join(":")}>
        <div className="scan-role">
          <a href={job.url} rel="noreferrer" target="_blank">{job.title} <ArrowUpRight size={14} aria-hidden /></a>
          <div className="scan-meta">
            <span className={"tier tier-" + employer.tier}>{employer.tier}</span>
            {employer.name}{employer.via && " via " + employer.via}
            {termsOf(job).length > 0 && <span title={job.analysis?.termSource === "title" ? "Title" : "Detected term"}>{termsOf(job).join(" / ")}</span>}
            {job.analysis?.deadline && <span>Due {job.analysis.deadline}</span>}
            {possible && <span>Possible duplicate #{possible.id}</span>}
            {!!job.degrees?.length && <span className="scan-degrees"
              title={job.degreeSource === "title" ? "From the job title" : "From the job description"}>
              {job.degrees.map(level => degreeLabels[level]).join(" / ")}
            </span>}
            {includeUnspecified && !job.degrees?.length && <span>Degree not specified</span>}
            {field === allCS && job.csMajor && !matchesRole({ title: job.title }, allCS) &&
              <span title="CS or related major listed in the job description">CS in qualifications</span>}
            {employer.issues.length > 0 && <span>Partial source</span>}
            {Object.keys(employer.mirrors ?? {}).length > 0 &&
              <span title={Object.values(employer.mirrors ?? {}).join(", ")}>Public mirror</span>}
          </div>
          {priority && <Explanation row={priority} mark={value => {
            const marks = { ...prefs.marks };
            if (value) marks[row.key] = value;
            else delete marks[row.key];
            update({ marks });
          }}/>}
        </div>
        <span className="scan-location">{job.location || "Not listed"}</span>
        {priority ? <span className="priority-score">{priority.score}<small> / 100</small></span> :
        <time dateTime={date} title={previous ? "Not confirmed in the latest scan" : "First seen, not posted"}>
          {previous ? "Last seen " : <span>First seen </span>}
          {new Date(date + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" })}
        </time>}
        {company && <button className={"button ghost scan-track" + (app ? " tracked" : "")}
          aria-label={action + ": " + job.title + " at " + employer.name}
          title={record ? "Open local record: " + (row.basis ?? "possible duplicate") : "Prepare a draft without saving"}
          onClick={() => open(company, record ? { initialId: record.id } : { startNew: true, draft: {
            job_title: job.title, job_url: job.url, location: job.location, requisition_id: job.id,
          } })}>
          {!record && <Plus size={14} aria-hidden />}{action}
        </button>}
      </div>;
    })}
    {!matches.length && <div className="scan-empty"><SearchX size={24} /><strong>No matching internships</strong>
      <span>Try fewer filters. Some postings don't specify a degree or term.</span>
      <button className="button ghost" onClick={() => { setPersonal(false); change(defaults); }}>Show all untracked roles</button>
    </div>}
    {limit < matches.length && <div className="scan-more">
      <button className="button ghost" onClick={() => setLimit(limit + pageSize)}>Show {Math.min(pageSize, matches.length - limit)} more</button>
    </div>}
  </div>;
}

export function Discover(props: Props) {
  const [data, setData] = useState<Snapshot>();
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    loadFeed(controller.signal)
      .then(d => { if (!controller.signal.aborted) setData(d); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [reload]);

  if (error) return <div className="sheet scan-empty" role="alert">
    Daily listings are unavailable. Local applications are unchanged.
    <button className="button ghost" onClick={() => setReload(reload + 1)}>Retry</button>
  </div>;
  if (!data) return <p role="status">Loading the latest public listings…</p>;
  return <section className="discovery">
    <Coverage data={data} />
    <Results {...props} data={data} />
  </section>;
}
