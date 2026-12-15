import "fake-indexeddb/auto";
import { afterEach, expect, test, vi } from "vitest";
import { applicationIndex, listingRegions, matchesTerm, uniqueListings, type Listing, type Snapshot } from "./discovery";
import { discoverRows, rankQueue, readPreferences, savePreferences } from "./priority";
import { executeConsoleCommand, parseConsoleCommand } from "../api/console";
import { api } from "../api/client";
import type { Application, ResumeProfile } from "../types";

const date = "2026-12-15";
const day = new Date(date + "T17:00:00Z");
const employer = { name: "Example", tier: "A+", issues: [], priority: false, id: "1", careerUrl: "" };
const feed: Snapshot = {
  generatedAt: day.toISOString(), version: 1, companies: [employer], jobs: [],
  stats: { current: 1, complete: 1, missing: 0, limit: 10 },
};
const details: NonNullable<Listing["analysis"]> = { source: "description", skills: ["Java", "Python", "C++"], flags: [], terms: ["Summer 2027"] };
const job: Listing = { id: "JR123456", companyId: "1", title: "Software Developer Intern",
  url: "https://example.org/jobs/JR123456", firstSeen: date, lastSeen: date, location: "Toronto",
  degrees: ["bachelor"], analysis: details };
const profile = { skillInventory: "JavaScript, Python, C++" } as ResumeProfile;
const prefs = { ...readPreferences(), gradFrom: "2028-04", gradTo: "2029-01" };
function queue(jobs: Listing[], apps: Application[] = [], preferences = prefs) {
  return rankQueue(discoverRows({ ...feed, jobs }, apps, []), feed, apps, profile, preferences, day);
}
function status(patch: Partial<Listing["analysis"]>, extra: Partial<Listing> = {}) {
  return queue([{ ...job, analysis: { ...details, ...patch }, ...extra }])[0].status;
}
afterEach(() => vi.unstubAllGlobals());

test("terms and locations avoid misleading substrings and unsupported pairings", () => {
  expect(matchesTerm(job, "Summer + Fall 2027")).toBe(true);
  expect(matchesTerm("Fall 2026 / Winter 2027","Fall 2027")).toBe(false);
  expect(matchesTerm("Graduation: Summer 2027","Not specified")).toBe(true);
  expect(listingRegions("Tunis, Tunis Governorate, TN")["US & Canada"]).toBe(false);
});

test("uses legacy evidence only when corroborated, prefers a submission to a draft", () => {
  const app = { company_id: 1, job_title: job.title };
  expect(applicationIndex([{ ...app, notes: "Also see JR123456", job_title: "Unrelated" }])(job)).toMatchObject({ app: undefined, possible: { company_id: 1 } });
  expect(applicationIndex([{ ...app, notes: "Sent JR123456" }])(job).basis).toBe("Notes ID");
  expect(applicationIndex([{ ...app, job_title: job.title + " [JR123456]" }, { ...app, is_draft: true, requisition_id: job.id }])(job).basis).toBe("Title ID");
  expect(applicationIndex([{ ...app, company_id: 147, requisition_id: "R-123456" }])({
    ...job, companyId: "245", id: "R-123456-1", url: "https://example.wd5.myworkdayjobs.com/job/id",
  }).basis).toBe("Workday revision");
  expect(applicationIndex([{ ...app, requisition_id: "JR123456" }])({ ...job, id: "JR123456-1" }).app).toBeUndefined();
});

test("merges sources without losing locations or mutating feed; drops stale duplicate", () => {
  const copy = { ...job, location: "Vancouver", url: job.url + "?utm_medium=mail" };
  const rows = uniqueListings([{ ...copy, retained: true, location: "London" }, job, copy]);
  expect(rows).toHaveLength(1);
  expect(rows[0].location).toBe("Toronto / Vancouver");
  expect(job.location).toBe("Toronto");
  expect(queue([job], [{ company_id: 1, requisition_id: job.id, is_draft: true } as Application])[0].status).toBe("ready");
  expect(queue([job], [{ company_id: 1, requisition_id: job.id } as Application])[0].status).toBe("applied");
});

test("only explicit conflicts exclude; no evidence, stale, model and ambiguous controls are not approvals", () => {
  expect(status({})).toBe("ready");
  expect(status({}, { degrees: ["phd"] })).toBe("excluded");
  expect(status({ source: "partial" })).toBe("review");
  expect(status({}, { degrees: undefined })).toBe("review");
  expect(status({ terms: [] })).toBe("review");
  expect(status({ terms: ["Winter 2027"] })).toBe("excluded");
  expect(status({ termConflict: true, terms: ["Winter 2027"] })).toBe("review");
  expect(status({ modelReview: ["studentRule"] })).toBe("review");
  expect(status({ graduation: ["2027-05","2027-12"] })).toBe("excluded");
  expect(status({ graduation: ["2028-05","2028-09"] })).toBe("review");
  expect(status({}, { location: "San Francisco" })).toBe("review");
  expect(status({ sponsorship: "no" }, { location: "San Francisco" })).toBe("excluded");
  expect(status({ sponsorship: "no" })).toBe("ready");
  expect(status({ sponsorship: "yes" }, { location: "San Francisco" })).toBe("ready");
  expect(status({ flags: ["usCitizen"] }, { location: "San Francisco" })).toBe("excluded");
  expect(status({ deadline: "2026-12-13" })).toBe("excluded");
  expect(status({}, { retained: true })).toBe("blocked");
  const old = { company_id: 1, requisition_id: "somethingElse", assigned_resume_version_id: 12 } as Application;
  expect(queue([{ ...job, analysis: { ...details, cap: 1 } }], [old])[0]).toMatchObject({ status: "blocked", resume: 12 });
});

test("deadline precedes a new posting, skill tokens are exact, and manual overrides never bypass restrictions", () => {
  const urgent = { ...job, id: "2", url: job.url + "2", analysis: { ...details, deadline: "2026-12-16", skills: [] } };
  const list = queue([job, urgent]);
  expect(list[0].job.id).toBe("2");
  expect(list[1].matched).toEqual(["Python", "C++"]);
  expect(list[1].points.timing).toBe(0);
  expect(queue([job], [], { ...prefs, marks: { "1:JR123456": "hold" } })[0].status).toBe("blocked");
  expect(queue([{ ...job, degrees: ["phd"] }], [], { ...prefs, marks: { "1:JR123456": "pin" } })[0].status).toBe("excluded");
});

test("local preferences persist separately from profile, never through the network", () => {
  const store = new Map();
  vi.stubGlobal("localStorage", { getItem: store.get.bind(store), setItem: store.set.bind(store) });
  expect(readPreferences({ education: [{ endDate: "Expected Sep 2029" }] } as ResumeProfile).gradFrom).toBe("2029-09");
  expect(savePreferences(prefs)).toBe(true);
  expect(readPreferences()).toEqual(prefs);
  expect(store.size).toBe(1);
});

test("console uses fixed anonymous feed, filters applied jobs and never mutates tracking", async () => {
  const applied = { ...job, id: "JOLD", url: job.url + "/old" };
  const check = { ...job, id: "JCHK", url: job.url + "/check", degrees: undefined };
  const existing = await api.createApplication({ company_id: 1, job_title: "Old", job_description: "", notes: "private", requisition_id: applied.id });
  const before = await api.applications();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(day);
  try {
    const mock = vi.fn(async () => Response.json({ ...feed, jobs: [job, applied, check] }));
    vi.stubGlobal("fetch", mock);
    for (const invalid of [{ url: "https://example.org" }, { limit: 101 }, { eligibleOnly: 1 }, { sort: "other" }]) {
      expect(() => parseConsoleCommand(JSON.stringify({ action: "discover.next", ...invalid }))).toThrow();
    }
    const result = await executeConsoleCommand('{"action":"discover.next"}');
    expect(result).toMatchObject({ total: 1, review: 1, items: [{ requisition_id: job.id }] });
    expect(JSON.stringify(result)).not.toContain("private");
    expect(mock).toHaveBeenCalledWith("https://raw.githubusercontent.com/Samecho/job-board/job-data/snapshot.json",
      expect.objectContaining({ credentials: "omit", referrerPolicy: "no-referrer" }));
    expect((await executeConsoleCommand('{"action":"discover.next","eligibleOnly":false}')).total).toBe(2);
    expect((await executeConsoleCommand('{"action":"discover.next","region":"Canada","term":"Summer 2027","offset":1}')).items).toEqual([]);
    expect((await executeConsoleCommand('{"action":"discover.next","dueWithinDays":7}')).total).toBe(0);
    expect((await executeConsoleCommand('{"action":"discover.next","term":"Fall 2027"}')).total).toBe(0);
    expect(await api.applications()).toEqual(before);
  } finally {
    vi.useRealTimers();
    await api.deleteApplication(existing.id);
  }
});

test("a Workday revision cannot create a duplicate via manual entry or Console", async () => {
  const saved = await api.createApplication({ company_id: 1, job_title: job.title, job_description: "Original", notes: "", requisition_id: job.id });
  const revised = { job_title: job.title, job_description: "Revision", requisition_id: job.id + "-1",
    job_url: "https://example.wd5.myworkdayjobs.com/job/id" };
  try {
    await expect(api.createApplication({ company_id: 1, notes: "", ...revised })).rejects.toThrow("already exists");
    await expect(executeConsoleCommand(JSON.stringify({ action: "batch", request_id: "revision",
      operations: [{ action: "create_application", company_id: 1, data: revised }] }))).rejects.toThrow("already exists");
    expect((await api.applications()).map(a => a.id)).toEqual([saved.id]);
  } finally {
    await api.deleteApplication(saved.id);
  }
});
