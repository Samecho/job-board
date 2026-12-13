import { describe, expect, it } from "vitest";
import { actionOf, due, matches, queueOf, webLink } from "./tracker";
import type { Application } from "../types";

const role: Application = {
  id: 1,
  company_id: 3,
  job_title: "Intern",
  job_description: "",
  notes: "",
  created_at: "2026-08-07",
  updated_at: "2026-08-07",
  application_stage: "OA",
  assessment_deadline: "2026-10-12",
};
describe("application inbox", () => {
  it("separates drafts, pending assessments and recorded outcomes", () => {
    expect(queueOf({ ...role, is_draft: true })).toBe("Drafts");
    expect(queueOf(role)).toBe("To do");
    expect(actionOf(role)).toBe("Check assessment");
    expect(queueOf({ ...role, assessment_status: "completed" })).toBe("Waiting");
    expect(due({ ...role, assessment_status: "completed" })).toBe("");
    expect(queueOf({ ...role, application_stage: "Rejected" })).toBe("Closed");
  });
  it("combines keywords across fields and normalizes accented cities", () => {
    expect(matches("intern montreal", ["Montréal", "Backend Intern"])).toBe(true);
    expect(matches("Vancouver", ["Montréal", "Backend Intern"])).toBe(false);
    expect(webLink("not a URL")).toBeUndefined();
  });
});
