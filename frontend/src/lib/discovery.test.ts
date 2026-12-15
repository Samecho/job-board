import { expect, test } from "vitest";
import {
  findApplication, listingRegions, matchesDegree, matchesRole, matchesTerm, normalizeSearch, publicLink,
  validSnapshot, type Snapshot,
} from "./discovery";

test("All CS roles includes the existing directions and related computing roles", () => {
  for (const title of ["SWE Intern", "ML Engineer Intern", "Summer Data Analyst", "Co-op, Network Security Engineer",
    "Test Automation Intern", "Stagiaire en génie logiciel", "Algorithms Intern", "Security Research Intern",
    "Internships: Computer Architecture", "Network Development Engineer Intern", "IT Engineer Intern"]) {
    expect(matchesRole({ title }, "All CS roles")).toBe(true);
  }
  expect(matchesRole({ title: "Data Analyst Intern" }, "Software engineering")).toBe(false);
  expect(matchesRole({ title: "AI Software Engineer Intern" }, "AI & machine learning")).toBe(true);
  expect(matchesRole({ title: "Product Management Intern", csMajor: true }, "All CS roles")).toBe(true);
  expect(matchesRole({ title: "Product Management Intern", csMajor: true }, "Software engineering")).toBe(false);
});

test("All roles still includes non-technical posts; CS excludes misleading title matches", () => {
  for (const title of ["Accounting Intern", "Physical Security Intern", "Robotics Mechanical Design Engineer Intern",
    "Marketing Intern - Fauna Robotics", "Data Center Technician, Intern", "Data Entry Intern"]) {
    expect(matchesRole({ title }, "")).toBe(true);
    expect(matchesRole({ title }, "All CS roles")).toBe(false);
  }
});

test("degree levels overlap, while an absent or unclear level is never inferred", () => {
  expect(matchesDegree({ degrees: ["bachelor", "master"] }, "Bachelor's")).toBe(true);
  expect(matchesDegree({ degrees: ["bachelor", "master"] }, "Master's")).toBe(true);
  expect(matchesDegree({ degrees: ["bachelor", "master"] }, "PhD")).toBe(false);
  expect(matchesDegree({ degrees: ["phd"] }, "PhD")).toBe(true);
  expect(matchesDegree({ degrees: ["phd"] }, "Not specified")).toBe(false);
  expect(matchesDegree({}, "Bachelor's")).toBe(false);
  expect(matchesDegree({}, "Bachelor's", true)).toBe(true);
  expect(matchesDegree({ degrees: ["master", "phd"] }, "Bachelor's", true)).toBe(false);
  expect(matchesDegree({}, "Not specified")).toBe(true);
  expect(matchesDegree({}, "")).toBe(true);
});

test("uses a scoped requisition match or a posting URL; never hides a draft or another job", () => {
  const url = "https://example.org/jobs?gh_jid=1";
  const tracked = findApplication([
    { company_id: 1, requisition_id: "JR123", job_url: url + "&utm_source=ref" },
    { company_id: 2, requisition_id: "JR123", is_draft: true },
  ]);
  expect(tracked({ companyId: "1", id: "jr123", url: "" })?.company_id).toBe(1);
  expect(tracked({ companyId: "2", id: "JR123", url: "" })?.is_draft).toBe(true);
  expect(tracked({ companyId: "1", id: "other", url })?.company_id).toBe(1);
  expect(tracked({ companyId: "1", id: "other", url: url + "2" })).toBeUndefined();
  expect(publicLink("javascript:alert(1)")).toBe("");
});

test("keeps fragment-routed jobs distinct and recognizes an application under a shared board", () => {
  const job = { companyId: "70", id: "ABC", url: "https://example.org/#/job/b" };
  const tracked = findApplication([{ company_id: 83, requisition_id: "ABC", job_url: "https://example.org/#/job/a" }]);
  expect(tracked(job)).toBeUndefined();
  expect(tracked({ ...job, alsoFor: ["83"] })?.company_id).toBe(83);
});

test("submission takes precedence over draft even across links", () => {
  const url = "https://example.org/jobs/123";
  const tracked = findApplication([
    { company_id: 1, job_url: url, is_draft: false },
    { company_id: 1, job_url: url, requisition_id: "123", is_draft: true },
  ]);
  expect(tracked({ companyId: "1", id: "123", url })?.is_draft).toBe(false);
});

test("filters use actual job locations, not country codes confused with states", () => {
  expect(listingRegions("Toronto, ON, CA")).toMatchObject({ Canada: true, "United States": false });
  expect(listingRegions("Montréal (remote)")).toMatchObject({ Canada: true, Remote: true });
  expect(listingRegions("Vancouver, WA")).toMatchObject({ Canada: false, "United States": true });
  expect(listingRegions("San Jose, Costa Rica")["Bay Area"]).toBe(false);
  expect(listingRegions("Palo Alto, CA")).toMatchObject({ "Bay Area": true, "United States": true, Canada: false });
  expect(listingRegions("Multiple locations")["US & Canada"]).toBe(false);
  expect(normalizeSearch("Montréal")).toBe("montreal");
});

test("does not imply a term or a year when absent", () => {
  expect(matchesTerm("Software Intern - Summer 2026", "Summer 2027")).toBe(false);
  expect(matchesTerm("Summer Internship", "Summer 2027")).toBe(false);
  expect(matchesTerm("2027 Software Intern", "Fall 2027")).toBe(false);
  expect(matchesTerm("Stage, automne 2027", "Fall 2027")).toBe(true);
});

test("rejects invalid snapshots so an outage cannot appear as a successful check", () => {
  const data = { version: 1, generatedAt: "2026-12-15", stats: { complete: 439, missing: 0 },
    jobs: [], companies: [] } as unknown as Snapshot;
  expect(validSnapshot(data)).toBe(false);
  expect(validSnapshot({ ...data, stats: { ...data.stats, complete: 0 }, jobs: [{}] } as Snapshot)).toBe(false);
});
