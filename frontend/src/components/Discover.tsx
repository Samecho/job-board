import { useEffect, useMemo, useState } from "react";
import { AlertCircle, ArrowUpRight, CheckCircle2, ChevronDown, Plus, SearchX } from "lucide-react";
import type { Application, Company } from "../types";
import {
  allCS, degreeLabels, degreeOptions, findApplication, listingRegions, matchesDegree, matchesRole,
  matchesTerm, normalizeSearch, publicLink, roleOptions, tiers, unspecified, validSnapshot, type Snapshot,
} from "../lib/discovery";
import { SearchBox, type OpenCompany } from "./Workspace";
import "../styles/discover.css";

const feed = "https://raw.githubusercontent.com/Samecho/job-board/job-data/snapshot.json";
const report = "https://github.com/Samecho/job-board/blob/job-data/coverage.md";
const defaults = {
  query: "", region: "", field: "", degree: "", tier: "", term: "",
  recent: false, saved: false, hideApplied: true, includeUnspecified: false,
};
const pageSize = 50;

type Props = { applications: Application[]; companies: Company[]; open: OpenCompany };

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

function Results({ data, applications, companies, open }: Props & { data: Snapshot }) {
  const [filters, setFilters] = useState(defaults);
  const [limit, setLimit] = useState(pageSize);
  const change = (patch: Partial<typeof defaults>) => {
    setFilters(current => ({ ...current, ...patch,
      includeUnspecified: patch.degree !== undefined ? false : patch.includeUnspecified ?? current.includeUnspecified }));
    setLimit(pageSize);
  };
  const day = data.generatedAt.slice(0, 10);
  const rows = useMemo(() => {
    const byId = new Map(data.companies.map(c => [c.id, c]));
    const catalog = new Map(companies.map(c => [String(c.id), c]));
    const lookup = findApplication(applications);
    return data.jobs.flatMap(job => {
      const employer = byId.get(job.companyId);
      if (!employer || !publicLink(job.url)) return [];
      const ids = [job.companyId, ...(job.alsoFor ?? [])];
      const app = lookup(job);
      const company = catalog.get(app ? String(app.company_id) : job.companyId);
      const saved = ids.some(id => catalog.get(id)?.is_favourite);
      const text = normalizeSearch([job.title, job.location, job.id, employer.via, ...ids.map(id => byId.get(id)?.name)].join(" "));
      return [{ job, employer, company, saved, text, app, regions: listingRegions(job.location),
        ranks: ids.map(id => byId.get(id)?.tier) }];
    }).sort((a, b) => Number(!!a.job.retained) - Number(!!b.job.retained) ||
      b.job.lastSeen.localeCompare(a.job.lastSeen) || b.job.firstSeen.localeCompare(a.job.firstSeen)
      || tiers.indexOf(a.employer.tier) - tiers.indexOf(b.employer.tier) || a.employer.name.localeCompare(b.employer.name)
      || a.job.title.localeCompare(b.job.title));
  }, [data, applications, companies]);

  const { query, region, field, degree, tier, term, recent, saved, hideApplied, includeUnspecified } = filters;
  const words = normalizeSearch(query).trim().split(/\s+/);
  const matches = rows.filter(r =>
    (!hideApplied || !r.app || r.app.is_draft) && (!saved || r.saved) &&
    (!recent || (!r.job.retained && r.job.firstSeen === day)) &&
    (!tier || r.ranks.includes(tier)) && (!region || r.regions[region as keyof typeof r.regions]) &&
    matchesDegree(r.job, degree, includeUnspecified) && matchesRole(r.job, field) &&
    matchesTerm(r.job.title, term) && words.every(w => r.text.includes(w)));
  const baseline = rows.every(r => r.job.firstSeen === day);
  const select = (key: "region" | "field" | "degree" | "term" | "tier", label: string, options: string[]) => (
    <select aria-label={label} value={filters[key]} onChange={e => change({ [key]: e.target.value })}>
      <option value="">{label}</option>
      {options.map(value => <option key={value}>{value}</option>)}
    </select>
  );
  return <div className="sheet scan-list">
    <div className="tools">
      <SearchBox value={query} change={query => change({ query })} placeholder="Search jobs, companies, cities or IDs" />
      {select("region", "All locations", Object.keys(listingRegions("")))}
      {select("field", "All roles", roleOptions)}
      {select("degree", "All degrees", degreeOptions)}
      {select("term", "All terms", ["Summer 2027", "Fall 2027"])}
      {select("tier", "All tiers", tiers)}
    </div>
    <div className="scan-options">
      <strong role="status">{matches.length.toLocaleString()} {matches.length === 1 ? "match" : "matches"}</strong>
      {degree && degree !== unspecified && <label><input type="checkbox" checked={includeUnspecified}
        onChange={e => change({ includeUnspecified: e.target.checked })}/>Include unspecified</label>}
      {!baseline && <label><input type="checkbox" checked={recent} onChange={e => change({ recent: e.target.checked })}/>New this scan</label>}
      <label><input type="checkbox" checked={saved} onChange={e => change({ saved: e.target.checked })}/>Saved companies</label>
      <label><input type="checkbox" checked={hideApplied} onChange={e => change({ hideApplied: e.target.checked })}/>Hide applied</label>
      {Object.keys(defaults).some(key => filters[key as keyof typeof filters] !== defaults[key as keyof typeof filters]) &&
        <button className="text-link" onClick={() => change(defaults)}>Reset filters</button>}
    </div>
    {degree && <p className="scan-hint">{degree === unspecified
      ? "No degree level found in the title or available description. Check the posting for requirements."
      : "Degree matches come from titles and available descriptions. A posting can list multiple levels."}</p>}
    <div className="scan-heading">
      <span>Role &amp; company</span><span>Location</span><span title="Date found by the scanner, not the posting date">First seen</span><span>Tracker</span>
    </div>
    {matches.slice(0, limit).map(({ job, employer, company, app }) => {
      const previous = job.retained || job.lastSeen !== day;
      const date = previous ? job.lastSeen : job.firstSeen;
      const action = app ? app.is_draft ? "Draft" : "Applied" : "Track";
      return <div className="scan-row" key={[job.companyId, job.id, job.url].join(":")}>
        <div className="scan-role">
          <a href={job.url} rel="noreferrer" target="_blank">{job.title} <ArrowUpRight size={14} aria-hidden /></a>
          <div className="scan-meta">
            <span className={"tier tier-" + employer.tier}>{employer.tier}</span>
            {employer.name}{employer.via && " via " + employer.via}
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
        </div>
        <span className="scan-location">{job.location || "Not listed"}</span>
        <time dateTime={date} title={previous ? "Not confirmed in the latest scan" : "First seen, not posted"}>
          {previous ? "Last seen " : <span>First seen </span>}
          {new Date(date + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" })}
        </time>
        {company && <button className={"button ghost scan-track" + (app ? " tracked" : "")}
          aria-label={action + ": " + job.title + " at " + employer.name}
          title={app ? "Open local record" : "Prepare a draft without saving"}
          onClick={() => open(company, app ? { initialId: app.id } : { startNew: true, draft: {
            job_title: job.title, job_url: job.url, location: job.location, requisition_id: job.id,
          } })}>
          {!app && <Plus size={14} aria-hidden />}{action}
        </button>}
      </div>;
    })}
    {!matches.length && <div className="scan-empty"><SearchX size={24} /><strong>No matching internships</strong>
      <span>Try fewer filters. Some postings don't specify a degree or term.</span>
      <button className="button ghost" onClick={() => change(defaults)}>Show all untracked roles</button>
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
    fetch(feed, { signal: controller.signal, credentials: "omit", referrerPolicy: "no-referrer", cache: "no-cache" })
      .then(async r => {
        if (!r.ok) throw new Error("Unavailable");
        const d: Snapshot = await r.json();
        if (!validSnapshot(d)) throw new Error("Invalid feed");
        if (!controller.signal.aborted) setData(d);
      })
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
