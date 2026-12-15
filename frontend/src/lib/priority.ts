import type { Application, Company, ResumeProfile } from "../types";
import {
  allCS, applicationIndex, degreeLabels, employerKey, listingRegions, matchesDegree, matchesRole,
  normalizeSearch, termsOf, tiers, uniqueListings, type Listing, type Snapshot,
} from "./discovery";

export const accessLabels = {
  canada: "Canada / US support needed", us: "US / Canada support needed",
  both: "Canada & US authorized", neither: "Support in both", unknown: "Check both",
};
export const statusLabels = {
  ready: "Ready", review: "Review", blocked: "On hold", excluded: "Not a fit", applied: "Applied",
};
export type Status = keyof typeof statusLabels;
export type Mark = "pin" | "hold" | "skip";
export type Preferences = {
  access: keyof typeof accessLabels;
  level: keyof typeof degreeLabels;
  available: string;
  gradFrom: string;
  gradTo: string;
  marks: Record<string, Mark>;
};
const storageKey = "internradar.discover.v1";
const month = /^\d{4}-(?:0[1-9]|1[012])$/;

export function readPreferences(profile?: ResumeProfile): Preferences {
  // A visible, editable search preset. Never used to answer an employer form.
  const end = profile?.education?.[0]?.endDate ?? "";
  const named = end.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[ ,]+(20\d\d)\b/i);
  const number = named && "jan feb mar apr may jun jul aug sep oct nov dec".split(" ").indexOf(named[1].toLowerCase()) + 1;
  const grad = month.test(end.slice(0, 7)) ? end.slice(0, 7)
    : named && number ? named[2] + "-" + String(number).padStart(2,"0") : "";
  const initial: Preferences = { level: "bachelor", access: "canada", available: "2027-05", gradFrom: grad, gradTo: grad, marks: {} };
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (value && Object.hasOwn(accessLabels, value.access) && Object.hasOwn(degreeLabels, value.level)
        && month.test(value.available) && [value.gradFrom, value.gradTo].every(v => v === "" || month.test(v))
        && value.marks && typeof value.marks === "object") return value;
  } catch { /* Storage can be disabled; preferences still work for this session. */ }
  return initial;
}

export function savePreferences(value: Preferences) {
  try { localStorage.setItem(storageKey, JSON.stringify(value)); return true; }
  catch { return false; }
}

export function discoverRows(data: Snapshot, applications: Application[], companies: Pick<Company, "id" | "is_favourite">[]) {
  const byId = new Map(data.companies.map(c => [c.id, c]));
  const catalog = new Set(companies.filter(c => c.is_favourite).map(c => String(c.id)));
  const lookup = applicationIndex(applications);
  return uniqueListings(data.jobs).flatMap(job => {
    const employer = byId.get(job.companyId);
    if (!employer) return [];
    const ids = [job.companyId, ...(job.alsoFor ?? [])];
    const text = normalizeSearch([job.title, job.location, job.id, employer.via, ...ids.map(id => byId.get(id)?.name)].join(" "));
    return [{ job, employer, ...lookup(job), text, saved: ids.some(id => catalog.has(id)),
      key: job.companyId + ":" + job.id, regions: listingRegions(job.location), ranks: ids.map(id => byId.get(id)?.tier) }];
  }).sort((a,b) => Number(!!a.job.retained) - Number(!!b.job.retained) ||
    b.job.lastSeen.localeCompare(a.job.lastSeen) || b.job.firstSeen.localeCompare(a.job.firstSeen)
    || tiers.indexOf(a.employer.tier) - tiers.indexOf(b.employer.tier) || a.employer.name.localeCompare(b.employer.name)
    || a.job.title.localeCompare(b.job.title));
}
export type DiscoveryRow = ReturnType<typeof discoverRows>[number];

function profileMatches(profile?: ResumeProfile) {
  const content = normalizeSearch(JSON.stringify([profile?.skills, profile?.skillInventory, profile?.projects,
    profile?.workExperiences, profile?.researchExperiences, profile?.certifications, profile?.skills_text]));
  const cache = new Map<string, boolean>();
  const aliases: Record<string, string[]> = {
    ml: ["machine learning"], llms: ["llm", "large language model"], aws: ["amazon web services"],
    spark: ["pyspark"], kubernetes: ["k8s"], react: ["reactjs"], go: ["golang"], rest: ["restful"],
  };
  return (skill: string) => {
    const term = skill.toLowerCase();
    if (!cache.has(term)) {
      cache.set(term, [term, ...(Object.hasOwn(aliases, term) ? aliases[term] : [])].some(name =>
        new RegExp("(?:^|[^a-z0-9+#])" + name.replace(/[.*+?^$()|[\]\\]/g, "\\$&") + "(?![a-z0-9+#])").test(content)));
    }
    return cache.get(term);
  };
}

function windowCheck(job: Listing, prefs: Preferences, conflicts: string[], checks: string[]) {
  const jd = job.analysis;
  const terms = termsOf(job);
  if (!terms.length) checks.push("Start term unknown");
  else if (jd?.termConflict) checks.push("Title and start date conflict");
  else {
    const ranges: Record<string, string[]> = { Winter: ["01","02"], Spring: ["03","04"], Summer: ["05","08"], Fall: ["09","12"] };
    const windows = jd?.starts?.length ? jd.starts.map(m => [m,m]) : terms.map(t => {
      const [season, year] = t.split(" ");
      return (ranges[season] ?? ["01","12"]).map(m => year + "-" + m);
    });
    if (windows.every(([,end]) => end < prefs.available)) conflicts.push("Starts before availability");
    else if (windows.every(([start]) => start < prefs.available)) checks.push("Verify exact start date");
    if (prefs.gradTo && windows.every(([start]) => start >= prefs.gradTo)) checks.push("Starts near or after graduation");
  }
  if (prefs.gradFrom > prefs.gradTo && prefs.gradTo) checks.push("Check graduation settings");
  else if (jd?.graduation) {
    const [lo, hi] = jd.graduation;
    if (!prefs.gradFrom || !prefs.gradTo) checks.push("Confirm graduation date");
    else if (prefs.gradTo < lo || prefs.gradFrom > hi) conflicts.push("Outside graduation window");
    else if (prefs.gradFrom < lo || prefs.gradTo > hi) checks.push("Partial graduation overlap");
  }
}

const dayMs = 86400000;
export function rankQueue(rows: DiscoveryRow[], data: Snapshot, applications: Application[],
                          profile: ResumeProfile | undefined, prefs: Preferences, now = new Date()) {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const stale = now.valueOf() - Date.parse(data.generatedAt) > 30 * 3600000;
  const knows = profileMatches(profile);
  const previous = new Map<string, Application[]>();
  for (const app of [...applications].sort((a,b) => (b.updated_at || "").localeCompare(a.updated_at || ""))) {
    const k = employerKey(String(app.company_id));
    if (!app.is_draft) previous.set(k, [...previous.get(k) ?? [], app]);
  }
  const priority: Status[] = ["ready", "review", "blocked", "excluded", "applied"];
  const results = rows.filter(r => r.regions["US & Canada"] && matchesRole(r.job, allCS)).map(r => {
    const { job, employer, regions, app, possible } = r;
    const jd = job.analysis;
    const mark = prefs.marks[r.key];
    const conflicts: string[] = [], checks: string[] = [], holds: string[] = [];
    const history = previous.get(employerKey(job.companyId)) ?? [];
    const resume = app?.assigned_resume_version_id ?? history.find(a => String(a.company_id) === job.companyId
      && a.assigned_resume_version_id)?.assigned_resume_version_id;
    if (stale || job.retained || job.lastSeen !== data.generatedAt.slice(0,10)) holds.push("Listing needs a fresh scan");
    if (employer.issues.length) checks.push("Partial company source");
    if (possible) holds.push("Possible duplicate: tracker #" + possible.id);
    if (mark === "hold" || mark === "skip") holds.push(mark === "skip" ? "Skipped locally" : "Paused locally");
    if (!jd || jd.source !== "description") checks.push(jd?.source === "partial" ? "Only a short description" : "Title only");
    if (!job.degrees?.length) checks.push("Degree not specified");
    else if (!matchesDegree(job, degreeLabels[prefs.level])) conflicts.push("Different degree level");
    if (!/\b(intern\w*|co[ -]?op|stagiaire|stage|work term)\b/i.test(job.title)) checks.push("Verify internship type");
    if (jd?.flags.includes("conversion")) conflicts.push("Restricted hiring track");
    if (jd?.flags.includes("coOp")) checks.push("Co-op registration required");
    if (jd?.flags.includes("clearance")) checks.push("Export or clearance conditions");
    if (jd?.flags.includes("localSchool")) checks.push("Local school rule");
    if (jd?.flags.includes("returnStudent")) checks.push("Confirm return to school");
    if (jd?.modelReview?.includes("studentRule")) checks.push("Model: check enrollment restriction");
    if (jd?.modelReview?.includes("workPermit")) checks.push("Model: check permit wording");
    if (jd?.cap && history.length >= jd.cap) holds.push("Check application limit and period (" + jd.cap + ")");
    else if (jd?.cap) checks.push("Application cap: " + jd.cap);
    windowCheck(job, prefs, conflicts, checks);

    const ca = regions.Canada, us = regions["United States"];
    const authorized = prefs.access === "both" || (ca && prefs.access === "canada") || (us && prefs.access === "us");
    if (prefs.access === "unknown") checks.push("Set work authorization");
    else if (!authorized && jd?.sponsorship === "no") conflicts.push("No sponsorship offered");
    else if (!authorized && jd?.sponsorship !== "yes") checks.push("Sponsorship not confirmed");
    if (jd?.flags.includes("usCitizen")) {
      if (us && !ca && !authorized && prefs.access !== "unknown") conflicts.push("US citizenship required");
      else checks.push("US citizenship requirement");
    }
    if (ca && us) checks.push("Verify country options");
    const due = jd?.deadline ? (Date.parse(jd.deadline) - today) / dayMs : Infinity;
    if (due < 0) conflicts.push("Deadline passed");
    const age = jd?.posted ? (today - Date.parse(jd.posted)) / dayMs : Infinity;
    const matched = jd?.skills.filter(knows) ?? [];
    const unconfirmed = jd?.skills.filter(skill => !knows(skill)) ?? [];
    const fit = Math.round(30 * matched.length / Math.max(4, jd?.skills.length ?? 0));
    const reputation = [20, 18, 16, 13, 10][tiers.indexOf(employer.tier)] ?? 0;
    const timing = Math.max(due >= 0 && due <= 2 ? 20 : due >= 0 && due <= 7 ? 14 : 0,
      age >= 0 && age <= 2 ? 10 : age >= 0 && age <= 7 ? 5 : 0);
    const access = authorized ? 15 : jd?.sponsorship === "yes" ? 12 : 0;
    const place = ca || regions["Bay Area"] ? 10 : 5;
    const term = termsOf(job).some(t => /^(Summer|Fall) /.test(t)) ? 5 : 0;
    const score = fit + reputation + timing + access + place + term;
    const status: Status = app && !app.is_draft ? "applied" : conflicts.length ? "excluded" : holds.length ? "blocked"
      : checks.length ? "review" : "ready";
    const reasons = [...conflicts, ...holds, ...checks];
    if (due >= 0 && due <= 7) reasons.unshift("Due " + (due === 0 ? "today" : "in " + due + "d"));
    if (termsOf(job).length) reasons.push(termsOf(job).join(" / "));
    if (matched.length) reasons.push(matched.slice(0, 4).join(", "));
    if (authorized) reasons.push("Authorized location");
    else if (jd?.sponsorship === "yes") reasons.push("Sponsorship listed");
    return { ...r, mark, status, score, reasons, matched, unconfirmed, resume, due,
      points: { fit, reputation, timing, access, place, term } };
  });
  return results.sort((a,b) => priority.indexOf(a.status) - priority.indexOf(b.status)
    || Number(b.mark === "pin") - Number(a.mark === "pin")
    || Number(b.due <= 2 && b.due >= 0) - Number(a.due <= 2 && a.due >= 0)
    || b.score - a.score || a.due - b.due || a.key.localeCompare(b.key));
}
export type Ranked = ReturnType<typeof rankQueue>[number];
