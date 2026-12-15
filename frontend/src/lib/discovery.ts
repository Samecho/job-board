import type { Application } from "../types";

type Employer = {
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
};

export const tiers = ["S+", "S", "A+", "A", "B+"];

export type Snapshot = {
  version: number;
  generatedAt: string;
  companies: Employer[];
  jobs: Listing[];
  stats: { complete: number; missing: number; current: number; limit: number; shared?: number; mirrored?: number };
};

export function publicLink(value?: string) {
  try {
    const u = new URL(value || "");
    return u.protocol === "https:" && !u.username && !u.password ? u.href : "";
  } catch {
    return "";
  }
}

function roleUrl(value?: string) {
  const href = publicLink(value);
  if (!href) return "";
  const u = new URL(href);
  for (const key of [...u.searchParams.keys()]) {
    if (/^(utm_|source$|ref$|gh_src$)/i.test(key)) u.searchParams.delete(key);
  }
  // Some career sites route to different jobs via the fragment of a single board URL.
  return u.host + u.pathname.replace(/\/$/, "") + u.search + (u.hash.startsWith("#/") ? u.hash : "");
}

type Role = Pick<Application, "is_draft" | "company_id" | "requisition_id" | "job_url">;

// Keep the actual match for reopening drafts; a submission takes precedence over a duplicate draft.
export function findApplication<T extends Role>(apps: T[]) {
  const ids = new Map<string, T>();
  const urls = new Map<string, T>();
  for (const a of apps) {
    const key = a.company_id + ":" + a.requisition_id?.trim().toLowerCase();
    if (a.requisition_id?.trim() && (!ids.has(key) || ids.get(key)?.is_draft)) ids.set(key, a);
    const url = roleUrl(a.job_url);
    if (url && (!urls.has(url) || urls.get(url)?.is_draft)) urls.set(url, a);
  }
  return (job: Pick<Listing, "companyId" | "id" | "url" | "alsoFor">) => {
    const matches = [job.companyId, ...(job.alsoFor ?? [])].map(id => ids.get(id + ":" + job.id.toLowerCase()));
    matches.push(urls.get(roleUrl(job.url)));
    return matches.find(a => a && !a.is_draft) ?? matches.find(Boolean);
  };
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
  const american = bayArea || us.test(place) || (!canadian && us.test(location));
  return { "US & Canada": canadian || american, Canada: canadian, "United States": american,
    "Bay Area": bayArea, Remote: /\bremote\b/.test(place) };
}

export const fields = {
  "Software engineering": /\b(software|swe|sde|developer|full[ -]?stack|front[ -]?end|back[ -]?end|firmware|embedded|compiler|platform|infrastructure|cloud|devops|site reliability|sre|systems? engineer\w*|ios|android)\b/i,
  "AI & machine learning": /\b(ml|ai|machine learning|artificial intelligence|deep learning|llms?|computer vision|nlp|robotics|mle|applied scientist)\b/i,
  "Data & analytics": /\b(data|analytics|business intelligence|quantitative|statistics)\b/i,
};

export function matchesTerm(title: string, term: string) {
  if (!term) return true;
  const season = term.startsWith("Fall") ? /\b(fall|autumn|automne)\b/i : /\b(summer|ete)\b/i;
  return season.test(normalizeSearch(title)) && /\b2027\b/.test(title);
}

export function validSnapshot(d: Snapshot) {
  return d?.version === 1 && typeof d.generatedAt === "string" && Number.isFinite(Date.parse(d.generatedAt)) &&
    !!d.stats && Number.isInteger(d.stats.current) && Number.isInteger(d.stats.limit) &&
    Array.isArray(d.companies) && d.companies.length > 0 && d.companies.length === d.stats.complete + d.stats.missing &&
    d.companies.every(c => typeof c?.name === "string" && Array.isArray(c.issues) && tiers.includes(c.tier)) &&
    Array.isArray(d.jobs) && d.jobs.every(j => j && [j.companyId, j.id, j.title, j.location, j.url,
      j.firstSeen, j.lastSeen].every(v => typeof v === "string") && (!j.alsoFor || Array.isArray(j.alsoFor)));
}
