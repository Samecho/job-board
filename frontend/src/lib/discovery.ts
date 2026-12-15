import type { Application } from "../types";

export type Employer = {
  id: string;
  name: string;
  tier: string;
  careerUrl: string;
  issues: string[];
  priority: boolean;
  mirrors?: Record<string, string>;
  via?: string;
  fallback?: string;
};

export type Listing = {
  id: string;
  companyId: string;
  title: string;
  url: string;
  location: string;
  firstSeen: string;
  lastSeen: string;
  retained?: boolean;
  alsoFor?: string[];
  degrees?: (keyof typeof degreeLabels)[];
  degreeSource?: "title" | "description";
  csMajor?: boolean;
  analysis?: {
    source: "title" | "partial" | "description";
    via?: "official" | "mirror";
    skills: string[];
    flags: string[];
    modelReview?: string[];
    terms?: string[];
    starts?: string[];
    termSource?: "title" | "start" | "description";
    termConflict?: boolean;
    graduation?: [string, string];
    posted?: string;
    deadline?: string;
    cap?: number;
    sponsorship?: "yes" | "no" | "check";
  };
};

export const tiers = ["S+", "S", "A+", "A", "B+"];

export type Snapshot = {
  version: number;
  generatedAt: string;
  companies: Employer[];
  jobs: Listing[];
  stats: { complete: number; missing: number; current: number; limit: number; shared?: number; mirrored?: number; descriptions?: number };
};

export function publicLink(value?: string) {
  try {
    const u = new URL(value || "");
    return u.protocol === "https:" && !u.username && !u.password ? u.href : "";
  } catch {
    return "";
  }
}

export function roleUrl(value?: string) {
  const href = publicLink(value);
  if (!href) return "";
  const u = new URL(href);
  for (const key of [...u.searchParams.keys()]) {
    if (/^(utm_|source$|ref$|gh_src$|trkid$|lever-source$)/i.test(key)) u.searchParams.delete(key);
  }
  u.searchParams.sort();
  // Some career sites route to different jobs via the fragment of a single board URL.
  const hash = u.hash.startsWith("#/") || /\d{5}|job|position/i.test(u.hash) ? u.hash : "";
  if (!u.search && !hash && /^\/(?:jobs|careers|apply)?\/?$/i.test(u.pathname)) return "";
  return u.host + u.pathname.replace(/\/$/, "") + u.search + hash;
}

type Role = Pick<Application, "is_draft" | "company_id" | "requisition_id" | "job_url">
  & Partial<Pick<Application, "job_title" | "notes">>;
type Opening = Pick<Listing, "companyId" | "id" | "url" | "alsoFor"> & { title?: string };

// RBC Borealis requisitions also appear on RBC's general board.
export const employerKey = (id: string) => id === "245" ? "147" : id;
const scoped = (id: string, req: string) => employerKey(id) + ":" + req.trim().toLowerCase();
const rev = /^((?:jr|r-?)\d{5,})-\d+$/i;
function baseId(id: string, url = "") {
  return /^https:\/\/[^/]+\.myworkdayjobs\.com\//i.test(url) ? id.replace(rev, "$1") : id;
}
function titleKey(title = "") {
  return normalizeSearch(title).replace(/\binternships?\b/g, "intern").replace(/[^a-z0-9+#]+/g, " ").trim();
}
function related(a: string, b: string) {
  return !!a && !!b && ((a + " ").startsWith(b + " ") || (b + " ").startsWith(a + " "));
}

type Hit<T> = { app: T; basis: string };
export function applicationIndex<T extends Role>(apps: T[]) {
  const ids = new Map<string, Hit<T>[]>();
  const urls = new Map<string, Hit<T>[]>();
  const titles = new Map<string, T>();
  function add(map: Map<string, Hit<T>[]>, key: string, app: T, basis: string) {
    if (key) map.set(key, [...map.get(key) ?? [], { app, basis }]);
  }
  for (const a of apps) {
    const cid = String(a.company_id);
    add(urls, roleUrl(a.job_url), a, "Posting URL");
    const req = a.requisition_id?.trim();
    if (req) {
      add(ids, scoped(cid, req), a, "Requisition");
      const base = baseId(req, a.job_url);
      if (base !== req) add(ids, scoped(cid, base), a, "Workday revision");
      continue;
    }
    if (a.job_title) titles.set(scoped(cid, titleKey(a.job_title)), a);
    for (const [basis, value] of [["Title ID", a.job_title], ["Notes ID", a.notes], ["URL ID", a.job_url]] as const) {
      for (const token of new Set(value?.match(/\b[a-z\d]+(?:-[a-z\d]+)*\b/gi))) {
        if (token.length >= 5 && /\d/.test(token)) add(ids, scoped(cid, token), a, basis);
      }
    }
  }
  return (job: Opening) => {
    const base = baseId(job.id, job.url);
    const title = titleKey(job.title);
    const certain = [...urls.get(roleUrl(job.url)) ?? []];
    let possible: T | undefined;
    for (const cid of [job.companyId, ...job.alsoFor ?? []]) {
      for (const id of new Set([job.id, base])) {
        for (const hit of ids.get(scoped(cid, id)) ?? []) {
          const basis = id !== job.id ? "Workday revision" : hit.basis;
          if (basis === "Requisition" || basis === "Title ID" || related(title, titleKey(hit.app.job_title))) {
            certain.push({ app: hit.app, basis });
          } else possible ??= hit.app;
        }
      }
      if (title) possible ??= titles.get(scoped(cid, title));
    }
    const best = certain.find(hit => !hit.app.is_draft) ?? certain[0];
    return { app: best?.app, basis: best?.basis, possible: best ? undefined : possible };
  };
}

export function uniqueListings(jobs: Listing[]) {
  const byURL = new Map<string, Listing>();
  const byId = new Map<string, Listing>();
  const results: Listing[] = [];
  // A stale link must never replace the current posting.
  for (const job of [...jobs].sort((a,b) => Number(!!a.retained) - Number(!!b.retained))) {
    if (!publicLink(job.url)) continue;
    const url = roleUrl(job.url);
    const key = scoped(job.companyId, baseId(job.id, job.url));
    const same = byId.get(key);
    const previous = byURL.get(url) ?? (same && (same.id === job.id ||
      related(titleKey(same.title), titleKey(job.title))) ? same : undefined);
    if (!previous) {
      const entry = { ...job };
      if (url) byURL.set(url, entry);
      byId.set(key, entry);
      results.push(entry);
    } else {
      if (!job.retained) {
        previous.location = [...new Set([previous.location, job.location].filter(Boolean))].join(" / ");
        if (previous.analysis?.source !== "description" && job.analysis?.source === "description") {
          previous.analysis = job.analysis;
          previous.degrees ??= job.degrees;
          previous.csMajor ||= job.csMajor;
        }
      }
      previous.alsoFor = [...new Set([...(previous.alsoFor ?? []), job.companyId, ...(job.alsoFor ?? [])])]
        .filter(id => id !== previous.companyId);
      byId.set(key, previous);
      if (url) byURL.set(url, previous);
    }
  }
  return results;
}

// Keep the actual match for reopening drafts; a submission takes precedence over a duplicate draft.
export function findApplication<T extends Role>(apps: T[]) {
  const lookup = applicationIndex(apps);
  return (job: Opening) => lookup(job).app;
}

export function normalizeSearch(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

// Location filters are hints from the listing, never inferred from the company's headquarters.
const bay = /\b(bay area|san francisco|sf|san mateo|palo alto|menlo park|sunnyvale|mountain view|santa clara|milpitas|san jose|cupertino|san bruno|foster city|san carlos|redwood city|fremont|hayward|oakland|berkeley|burlingame|pleasanton|los altos|los gatos|san ramon|south bay|san leandro|san rafael)\b/;
const canada = /\b(canada|canadian|ontario|british columbia|alberta|quebec|toronto|montreal|vancouver|calgary|ottawa|waterloo|kitchener|markham|burnaby|mississauga|edmonton|victoria, bc|halifax|winnipeg|gatineau|kanata|laval|richmond, bc)\b/;
const us = /\b(united states|u\.?s\.?a?|california|new york|nyc|seattle|redmond|austin|boston|chicago|texas|washington|massachusetts|virginia|colorado|atlanta|los angeles|san diego|portland|bellevue|raleigh|pittsburgh)\b|,\s*(AL|AK|AZ|AR|CA|CO|CT|DC|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)\b/;

export function listingRegions(location: string) {
  const place = normalizeSearch(location);
  const canadian = canada.test(place) && !/\bvancouver,?\s+(wa|washington)\b/.test(place);
  const bayArea = bay.test(place) && !/\b(costa rica|philippines|brazil)\b/.test(place);
  const nonUS = /\b(tunis|tunisia|tamil nadu|india|mexico|australia|united kingdom|costa rica)\b/.test(place);
  const american = bayArea || us.test(place) || (!nonUS && !canadian && us.test(location));
  return { "US & Canada": canadian || american, Canada: canadian, "United States": american,
    "Bay Area": bayArea, Remote: /\bremote\b/.test(place) };
}

const fields = {
  "Software engineering": /\b(software|swe|sde|developer|full[ -]?stack|front[ -]?end|back[ -]?end|firmware|embedded|compiler|platform|infrastructure|cloud|devops|site reliability|sre|systems? engineer\w*|ios|android)\b/i,
  "AI & machine learning": /\b(ml|ai|machine[ -]learning|artificial intelligence|deep[ -]learning|llms?|computer vision|nlp|robotics|mle|applied scientist|genai|foundation models?|language models?|multi-agent|reinforcement learning|model inference|inference intern)\b/i,
  "Data & analytics": /\b(data|analytics|business intelligence|quantitative|statistics)\b/i,
};

export const allCS = "All CS roles";
export const roleOptions = [allCS, ...Object.keys(fields)];
const otherCS = [
  /\b(computer (?:science|engineering|architecture|graphics|networks?)|computing science|human[ -]computer interaction|algorithms?|programmer|databases?|distributed systems|operating systems|hpc|high[ -]performance computing|cuda|rendering|game engine|game development)\b/i,
  /\b(cyber[ -]?security|infosec|cryptography|(?:application|enterprise|information|network|product) security|security (?:engineer\w*|research\w*|analyst|verification)|network (?:development )?engineer\w*|information technology|it (?:engineer\w*|operations|intern\w*|support))\b/i,
  /\b(test automation|automated testing|sdet|qa automation|solutions? architect\w*|forward deployed engineer\w*|devsecops|web development|quant research\w*|(?:game|systems|parallel|network) programming)\b/i,
  /\b(informatique|genie logiciel|developpement logiciel|cybersecurite|science des donnees|intelligence artificielle)\b|软件开发|软件工程|机器学习|算法|数据科学|人工智能/i,
];

export function matchesRole(job: Pick<Listing, "title" | "csMajor">, field: string) {
  if (!field) return true;
  if (field === allCS && job.csMajor) return true;
  const title = normalizeSearch(job.title);
  // A company's name or a hardware team's focus can look like a role (e.g. "Robotics Mechanical Engineer").
  if (/\b(?:mechanical|thermal|civil|construction|manufacturing|electrical) (?:design |project )?(?:engineer\w*|management)\b|\b(?:sales specialist|marketing intern|data entry|data cent(?:er|re) technician|physical security)\b/.test(title)
      && !/\b(?:software|developer|machine learning|firmware|data analyst)\b/.test(title)) return false;
  if (field === allCS) {
    return Object.values(fields).some(pattern => pattern.test(title)) || otherCS.some(pattern => pattern.test(title));
  }
  return fields[field as keyof typeof fields]?.test(title) ?? false;
}

export const degreeLabels = { bachelor: "Bachelor's", master: "Master's", phd: "PhD" };
export const unspecified = "Not specified";
export const degreeOptions = [...Object.values(degreeLabels), unspecified];
export const termOptions = ["Summer 2027", "Fall 2027", "Summer + Fall 2027", "Winter 2027", "Spring 2027", unspecified];

export function matchesDegree(job: Pick<Listing, "degrees">, degree: string, includeUnspecified = false) {
  if (!degree) return true;
  if (!job.degrees?.length) return degree === unspecified || includeUnspecified;
  return job.degrees.some(level => degreeLabels[level] === degree);
}

export function termsOf(job: Pick<Listing, "title" | "analysis">) {
  if (job.analysis) return job.analysis.terms ?? [];
  const title = normalizeSearch(job.title);
  if (/\b(?:graduat\w*|grad year|class of)\b/.test(title)) return [];
  const result = [];
  for (const m of title.matchAll(/\b(?:(fall|autumn|automne|summer|ete|spring|winter)[ ,/-]+(20\d\d)|(20\d\d)[ ,/-]+(fall|autumn|automne|summer|ete|spring|winter))\b/g)) {
    const season = m[1] || m[4];
    result.push((/fall|autumn|automne/.test(season) ? "Fall" : /summer|ete/.test(season) ? "Summer"
      : season === "spring" ? "Spring" : "Winter") + " " + (m[2] || m[3]));
  }
  return result;
}

export function matchesTerm(job: string | Pick<Listing, "title" | "analysis">, term: string) {
  if (!term) return true;
  const terms = termsOf(typeof job === "string" ? { title: job } : job);
  if (term === unspecified) return !terms.length;
  if (term === "Summer + Fall 2027") return terms.some(t => t === "Summer 2027" || t === "Fall 2027");
  return terms.includes(term);
}

function validSignals(a: NonNullable<Listing["analysis"]>) {
  return !!a && ["title", "partial", "description"].includes(a.source) &&
    [a.flags, a.skills, a.modelReview ?? [], a.starts ?? [], a.terms ?? [], a.graduation ?? []]
      .every(list => Array.isArray(list) && list.every(item => typeof item === "string")) &&
    [a.posted, a.deadline].every(d => d === undefined || (typeof d === "string" && /^\d{4}-\d\d-\d\d$/.test(d))) &&
    (!a.graduation || a.graduation.length === 2) && (a.cap === undefined || (Number.isInteger(a.cap) && a.cap > 0));
}

export async function loadFeed(signal?: AbortSignal): Promise<Snapshot> {
  const response = await fetch("https://raw.githubusercontent.com/Samecho/job-board/job-data/snapshot.json",
    { signal, credentials: "omit", referrerPolicy: "no-referrer", cache: "no-cache" });
  if (!response.ok) throw new Error("Public listings are unavailable.");
  const data = await response.json();
  if (!validSnapshot(data)) throw new Error("Invalid public listings.");
  return data;
}

export function validSnapshot(d: Snapshot) {
  return d?.version === 1 && typeof d.generatedAt === "string" && Number.isFinite(Date.parse(d.generatedAt)) &&
    !!d.stats && Number.isInteger(d.stats.current) && Number.isInteger(d.stats.limit) &&
    Array.isArray(d.companies) && d.companies.length > 0 && d.companies.length === d.stats.complete + d.stats.missing &&
    d.companies.every(c => typeof c?.name === "string" && Array.isArray(c.issues) && tiers.includes(c.tier)) &&
    Array.isArray(d.jobs) && d.jobs.every(j => j && [j.companyId, j.id, j.title, j.location, j.url,
      j.firstSeen, j.lastSeen].every(v => typeof v === "string") && (!j.alsoFor || (Array.isArray(j.alsoFor) && j.alsoFor.every(id => typeof id === "string"))) &&
      (j.analysis === undefined || validSignals(j.analysis)) &&
      (j.degrees === undefined || (Array.isArray(j.degrees) && j.degrees.every(level => Object.hasOwn(degreeLabels, level)))) &&
      (j.csMajor === undefined || typeof j.csMajor === "boolean"));
}
