import { compileResumeLatex } from "../lib/resumeLatex";
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { completeResume } from "../test/resumeFixtures";
import { readStoreZip, makeZip } from "../lib/resumeFiles";

vi.mock("../lib/resumeLatex", async importOriginal => {
  const actual = await importOriginal<typeof import("../lib/resumeLatex")>();
  return {
    ...actual,
    compileResumeLatex: vi.fn(async () => {
      const pdfBytes = new TextEncoder().encode("%PDF-1.4 /Type /Page /MediaBox [0 0 612 792]");
      return { pdfFile: new Blob([pdfBytes], { type: "application/pdf" }), pdfBytes, pageCount: 1, log: "ok" };
    }),
  };
});

import { api } from "./client";
import { companyTasks, queueOf } from "../lib/tracker";

function deleteDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase("internradar-browser");
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("IndexedDB deletion was blocked"));
  });
}

const generatedContent = {
  experience: completeResume.experience.map((role, index) => ({
    sourceId: index === 0 ? "work:0" : "research:0",
    subprojects: role.subprojects!.slice(0, 1).map(sub => ({ ...sub, sourceId: index === 0 ? "work:0/sub:0" : "research:0/sub:0" })),
  })),
  projects: completeResume.projects.map(project => ({ sourceId: "project:0", technologies: project.technologies, bullets: project.bullets })),
  certifications: [],
  technicalSkills: completeResume.technicalSkills,
};
const profile = {
  firstName: "Ada",
  lastName: "Lovelace",
  email: "ada@example.com",
  phone: "+1 416 555 0100",
  location: "Toronto, ON",
  linkedin: "https://linkedin.com/in/ada",
  github: "https://github.com/ada",
  website: "https://ada.example.com",
  education: [{ institution: "University of Toronto", degree: "BASc Computer Engineering", location: "Toronto, ON", startDate: "Sep. 2024", endDate: "Expected May 2028" }],
  workExperiences: [{ company: "Example Cloud", title: "Software Engineer Intern", location: "Toronto, ON", startDate: "May 2026", endDate: "Aug. 2026", isCurrent: false, subprojects: [{ name: "Go Services", bullets: [{ text: "Built Go services", highlights: ["Go"] }] }] }],
  researchExperiences: [{ organization: "Systems Research Lab", title: "Undergraduate Researcher", location: "Toronto, ON", startDate: "Sep. 2025", endDate: "Present", isCurrent: true, subprojects: [{ name: "Distributed Systems", bullets: [{ text: "Designed experiments", highlights: [] }] }] }],
  projects: [{ name: "Vector Search", technologies: ["Rust"], dates: "2026", bullets: [{ text: "Built", highlights: [] }] }],
  skills: { languages: ["Go", "Rust", "Python"], frameworks: ["React"], developerTools: ["Docker", "Kubernetes"], libraries: ["PyTorch"] },
  name: "Ada Lovelace",
  education_text: "",
  experience_text: "",
  projects_text: "",
  research_text: "",
  skills_text: "",
  awards_text: "",
  other_text: "",
};

describe("resume version persistence", () => {
  it("previews a complete archive and refuses incomplete restores without touching existing applications", async () => {
    const app = await api.createApplication({ company_id: 1, job_title: "Keep", job_description: "", notes: "" });
    const archive = new File([await api.exportBackup()], "ok.zip");
    const plan = await api.prepareBackup(archive);
    expect(plan).toMatchObject({ applications: 1, resumes: 0 });
    await expect(api.importBackup(new File([await makeZip({ "data.json": "{}" })], "bad.zip"))).rejects.toThrow(/Incomplete/);
    expect(await api.applications()).toEqual([app]);
  });
  it("refuses damaged downloads and unreadable profiles before replacing any data", async () => {
    const app = await api.createApplication({ company_id: 1, job_title: "Original", job_description: "", notes: "" });
    const archive = await api.exportBackup();
    const restore = (blob:Blob) => api.importBackup(new File([blob],"restore.zip"));
    await expect(restore(archive.slice(0,-1))).rejects.toThrow(/Incomplete ZIP/);
    const corrupt = new Uint8Array(await archive.arrayBuffer());
    corrupt[42] ^= 1;
    await expect(restore(new Blob([corrupt]))).rejects.toThrow(/checksum/);
    const data = JSON.parse(await (await readStoreZip(archive))["data.json"].text());
    data.applications = [];
    data.resume_profile.workExperiences = [{}];
    await expect(restore(await makeZip({"data.json":JSON.stringify(data)}))).rejects.toThrow(/profile/);
    expect(await api.applications()).toEqual([app]);
  });
  it("keeps drafts out of company and stage totals until submission and rejects duplicate requisitions", async () => {
    const data = { company_id: 1, job_title: "Developer", job_description: "", notes: "", is_draft: true, requisition_id: "ENG-3" };
    const app = await api.createApplication(data);
    expect((await api.workspace()).analytics.total_applications).toBe(0);
    expect((await api.company(1)).application_count).toBe(0);
    await expect(api.createApplication({ ...data, requisition_id: "eng-3" })).rejects.toThrow(/already exists/);
    await api.updateApplication(app.id, {is_draft:false, application_stage:"Applied"});
    expect((await api.analytics()).applications_by_stage.Applied).toBe(1);
  });
  it("adds catalog companies without changing an existing application or company notes", async () => {
    const original = await api.createApplication({ company_id: 52, job_title: "Existing role", job_description: "Original JD", notes: "Original evidence" });
    await api.updateCompany(52, { notes: "Existing company note", is_favourite: true });
    const companies = await api.companies();
    expect(companies.find(company => company.id === 10001)).toMatchObject({ name: "Altera", status: "Not Applied", application_count: 0 });
    expect(companies.find(company => company.id === 52)).toMatchObject({ name: "Amazon", notes: "Existing company note", is_favourite: true, status: "Applied" });
    expect((await api.applications(52)).find(application => application.id === original.id)).toMatchObject({ job_description: "Original JD", notes: "Original evidence" });
  });
  it("persists OA completion and unavailable references through backup without changing outcomes", async () => {
    const oa = await api.createApplication({ company_id: 1, job_title: "Engineering", job_description: "JD", notes: "Proof" });
    const reference = await api.createApplication({ company_id: 2, job_title: "Research", job_description: "JD", notes: "Reference needed" });
    await api.updateApplication(oa.id, { application_stage: "OA", assessment_status: "completed" });
    await api.updateApplication(reference.id, { reference_status: "unavailable" });
    const stats = await api.analytics();
    expect(stats.application_flow_details).toEqual({ "Reference unavailable": 1 });
    expect(stats.application_flows).toContainEqual({ source: "OA", target: "Pending", count: 1 });
    expect(stats.application_followups).toHaveLength(2);
    expect(stats.applications_by_stage).toMatchObject({ Applied: 1, OA: 1, Rejected: 0 });
    await api.importBackup(new File([await api.exportBackup()], "backup.zip"));
    expect((await api.applications(1))[0]).toMatchObject({ assessment_status: "completed", notes: "Proof", stage_history: ["Applied", "OA"] });
    expect((await api.applications(2))[0]).toMatchObject({ reference_status: "unavailable", application_stage: "Applied" });
    expect((await api.analytics()).application_flow_details).toEqual(stats.application_flow_details);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("retains interview history independently of rejected and declined outcomes", async () => {
    const first = await api.createApplication({ company_id: 1, job_title: "Validation", job_description: "Original JD", notes: "Original proof" });
    const second = await api.createApplication({ company_id: 1, job_title: "Systems", job_description: "Other JD", notes: "Other proof" });
    await api.updateApplication(first.id, { application_stage: "Interview" });
    await api.updateApplication(first.id, { application_stage: "Rejected" });
    await api.updateApplication(second.id, { application_stage: "Interview" });
    await api.updateApplication(second.id, { application_stage: "Declined" });
    const stats = await api.analytics();
    expect(stats.applications_by_stage).toMatchObject({ Interview: 0, Rejected: 1, Declined: 1 });
    expect(stats.applications_reached_stage).toMatchObject({ Applied: 2, Interview: 2, OA: 0 });
    expect(stats.application_flows).toContainEqual({ source: "Interview", target: "Rejected", count: 1 });
    expect(stats.application_flows).toContainEqual({ source: "Interview", target: "Declined", count: 1 });
    expect((await api.applications(1)).find(app => app.id === first.id)).toMatchObject({ job_description: "Original JD", notes: "Original proof" });
    const backup = await api.exportBackup();
    await api.importBackup(new File([backup], "backup.zip"));
    expect((await api.analytics()).application_flows).toEqual(stats.application_flows);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("backfills only explicit historical milestones and preserves them on note edits", async () => {
    const app = await api.createApplication({ company_id: 1, job_title: "Backend", job_description: "JD", notes: "" });
    await api.updateApplication(app.id, { application_stage: "Rejected" });
    expect((await api.analytics()).applications_reached_stage.Interview).toBe(0);
    await api.updateApplication(app.id, { stage_history: ["Applied", "Interview", "Interview", "Rejected"] });
    await api.updateApplication(app.id, { notes: "Confirmed interview before rejection" });
    expect((await api.analytics()).applications_reached_stage).toMatchObject({ Interview: 1, OA: 0 });
    await api.updateApplication(app.id, { stage_history: ["Applied", "Rejected"] });
    expect((await api.analytics()).applications_reached_stage.Interview).toBe(0);
  });

  it("records automatic matching without touching an already declined application", async () => {
    const first = await api.createApplication({ company_id: 1, job_title: "Closed", job_description: "JD", notes: "" });
    const second = await api.createApplication({ company_id: 1, job_title: "Active", job_description: "JD", notes: "" });
    await api.updateApplication(first.id, { application_stage: "Declined" });
    await api.markCompanyStage(1, "Interview");
    const apps = await api.applications(1);
    expect(apps.find(app => app.id === first.id)?.application_stage).toBe("Declined");
    expect(apps.find(app => app.id === second.id)?.stage_history).toEqual(["Applied", "Interview"]);
    await api.markCompanyStage(1, "Rejected");
    expect((await api.analytics()).application_flows).toContainEqual({ source: "Interview", target: "Rejected", count: 1 });
  });

  it("tracks one company OA without modifying prior assessments, including after backup and matching", async () => {
    const create = (job_title: string) => api.createApplication({ company_id: 1, job_title, job_description: "JD", notes: "" });
    const old = await create("Old");
    await api.updateApplication(old.id, { application_stage: "Rejected", assessment_status: "completed" });
    const first = await create("Backend");
    const last = await create("Systems");
    const previous = await api.applications(1);
    await api.markCompanyStage(1, "OA");
    const tasks = async () => companyTasks(await api.companies(), "", "");
    const initial = await tasks();
    expect(initial).toHaveLength(1);
    expect(initial[0].bucket).toBe("To do");
    await api.setUnmatchedOACompleted(1, initial[0].c.unmatched_updated_at!, true);
    await api.updateCompany(1, { notes: "Invitation" });
    const backup = await api.exportBackup();
    await api.importBackup(new File([backup], "backup.zip"));
    expect((await tasks())[0].bucket).toBe("Waiting");
    expect(await api.applications(1)).toEqual(previous);
    await api.updateApplication(first.id, { application_stage: "Rejected" });
    expect(await tasks()).toEqual([]);
    const matched = (await api.applications(1)).find(a => a.id === last.id)!;
    expect(matched).toMatchObject({ application_stage: "OA", assessment_status: "completed" });
    expect(queueOf(matched)).toBe("Waiting");
    await expect(api.setUnmatchedOACompleted(1, initial[0].c.unmatched_updated_at!, false)).rejects.toThrow(/changed/);
  });

  it("reports unmatched stages separately without changing application counts or flow", async () => {
    const first = await api.createApplication({ company_id: 52, job_title: "Backend", job_description: "JD", notes: "" });
    await api.createApplication({ company_id: 52, job_title: "Systems", job_description: "JD", notes: "" });
    const before = await api.analytics();
    await api.markCompanyStage(52, "Rejected");
    const stats = await api.analytics();
    expect(stats.unmatched_application_updates).toEqual([{ company_id: 52, company_name: "Amazon", stage: "Rejected" }]);
    expect(stats.total_applications).toBe(before.total_applications);
    expect(stats.applications_by_stage).toEqual(before.applications_by_stage);
    expect(stats.application_flows).toEqual(before.application_flows);

    await api.updateApplication(first.id, { application_stage: "Declined" });
    const resolved = await api.analytics();
    expect(resolved.unmatched_application_updates).toEqual([]);
    expect(resolved.applications_by_stage).toMatchObject({ Declined: 1, Rejected: 1 });
  });

  it("shares one PDF across applications, refines immutably, and restores assignments from backup", async () => {
    await api.updateProfile(profile);
    await api.saveAiSettings({ provider: "openai", model: "gpt-5.6-luna", api_key: "test-local" });
    const a = await api.createApplication({ company_id: 1, job_title: "Backend", job_description: "Go services", notes: "first" });
    const b = await api.createApplication({ company_id: 1, job_title: "Infra", job_description: "Kubernetes systems", notes: "second" });
    await api.updateApplication(b.id, { application_stage: "Interview" });
    const v1 = await api.generateResumeVersion(a.id, "", [a.id, b.id, b.id]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String(vi.mocked(fetch).mock.calls[0][1]?.body)).toContain("Kubernetes systems");
    expect(await api.resumes()).toHaveLength(1);
    expect((await api.resumeVersions(b.id))[0].id).toBe(v1.id);
    expect((await api.applications()).every(app => app.assigned_resume_version_id === v1.id)).toBe(true);
    expect((await api.companies()).find(item => item.id === 1)?.resume_count).toBe(1);
    const edited = structuredClone(v1.structured_resume!);
    edited.header.location = "Vancouver";
    const v2 = await api.refineResumeVersion(v1.id, a.id, JSON.stringify(edited));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(v2.parent_version_id).toBe(v1.id);
    expect((await api.getResumeVersion(v1.id))?.structured_resume?.header.location).not.toBe("Vancouver");
    expect((await api.applications(1)).find(app => app.id === b.id)?.assigned_resume_version_id).toBe(v1.id);
    await api.assignResume(b.id, v2.id);
    const originalPdf = new Uint8Array(await (await api.getResumeVersion(v2.id))!.pdf_file.arrayBuffer());
    const backup = await api.exportBackup();
    await api.importBackup(new File([backup], "backup.zip"));
    const restoredPdf = (await api.getResumeVersion(v2.id))!.pdf_file;
    expect(restoredPdf.type).toBe("application/pdf");
    expect(new Uint8Array(await restoredPdf.arrayBuffer())).toEqual(originalPdf);
    expect((await api.applications(1)).find(app => app.id === b.id)).toMatchObject({ assigned_resume_version_id: v2.id, notes: "second", application_stage: "Interview" });
    expect((await api.analytics()).total_applications).toBe(2);
    await api.deleteApplication(a.id);
    expect(await api.getResumeVersion(v2.id)).toBeDefined();
    await api.deleteResumeVersion(v2.id);
    expect((await api.applications(1)).find(app => app.id === b.id)?.assigned_resume_version_id).toBeNull();
    expect(await api.getResumeVersion(v1.id)).toBeDefined();
  });

  it("AI refinement calls once and preserves the supplied original; invalid edits cannot save", async () => {
    await api.updateProfile(profile);
    await api.saveAiSettings({ provider: "openai", model: "gpt-5.6-luna", api_key: "test-local" });
    const app = await api.createApplication({ company_id: 1, job_title: "Backend", job_description: "Go", notes: "" });
    const original = await api.generateResumeVersion(app.id, "");
    const changed = structuredClone(original.structured_resume!);
    changed.header.location = "Remote";
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ output_text: JSON.stringify(changed), status: "completed" })));
    const refined = await api.refineResumeVersion(original.id, app.id, JSON.stringify(original.structured_resume), "Change location to Remote only");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(refined.structured_resume?.experience).toEqual(original.structured_resume?.experience);
    expect(refined.structured_resume?.header.location).toBe("Remote");
    await expect(api.refineResumeVersion(original.id, app.id, "{}" )).rejects.toThrow();
    expect(await api.resumes()).toHaveLength(2);
    vi.mocked(compileResumeLatex).mockResolvedValueOnce({ pdfFile: new Blob(), pdfBytes: new Uint8Array(), pageCount: 2, log: "" });
    await expect(api.refineResumeVersion(original.id, app.id, JSON.stringify(changed))).rejects.toThrow("one page");
    expect(await api.resumes()).toHaveLength(2);
  });
  beforeEach(async () => {
    await deleteDatabase();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify( { status: "completed", output_text: JSON.stringify(generatedContent), usage: { input_tokens: 3000, output_tokens: 2300, output_tokens_details: { reasoning_tokens: 200 } } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })));
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await deleteDatabase();
  });

  it("creates immutable v1/v2 records, exports PDF plus TeX, and deletes only one version", async () => {
    await api.saveAiSettings({ provider: "openai", model: "gpt-5.6-luna", api_key: "browser-local-test-key" });
    await api.updateProfile(profile);
    const application = await api.createApplication({
      company_id: 1,
      job_title: "Software Engineer Intern",
      job_description: "Build reliable backend services, distributed systems, and Kubernetes infrastructure in Go.",
      notes: "Fall application",
    });

    await api.generateResumeVersion(application.id, "Emphasize infrastructure impact.");
    await api.generateResumeVersion(application.id, "Emphasize distributed systems research.");

    const versions = await api.resumeVersions(application.id);
    expect(versions.map(version => version.version_number)).toEqual([2, 1]);
    const newest = await api.getResumeVersion(versions[0].id);
    expect(newest?.tex_source).toContain("\\documentclass[letterpaper,11pt]{article}");
    expect(newest?.structured_resume?.header.phone).toBe(profile.phone);
    expect(newest?.structured_resume?.education[0].institution).toBe(profile.education[0].institution);
    expect(newest?.structured_resume?.experience[0].organization).toBe(profile.workExperiences[0].company);
    expect(newest?.pdf_file.type).toBe("application/pdf");
    expect(newest && "docx_file" in newest).toBe(false);

    const companies = await api.companies();
    const company = companies.find(item => item.id === 1);
    expect(company?.application_count).toBe(1);
    expect(company?.resume_count).toBe(2);

    const backupFiles = await readStoreZip(await api.exportBackup());
    expect(Object.keys(backupFiles).filter(name => name.endsWith(".pdf"))).toHaveLength(2);
    expect(Object.keys(backupFiles).filter(name => name.endsWith(".tex"))).toHaveLength(2);
    expect(Object.keys(backupFiles).some(name => name.endsWith(".docx"))).toBe(false);

    await api.deleteResumeVersion(versions[0].id);
    expect(await api.applications(1)).toHaveLength(1);
    expect(await api.resumeVersions(application.id)).toHaveLength(1);
  });
  it("migrates all legacy notes, preserves archived bullets, and sends only current details to AI", async () => {
    await api.updateProfile(profile);
    const migrated = await api.profile();
    expect(migrated.workExperiences[0].subprojects[0].details).toBe("Built Go services");
    expect(migrated.workExperiences[0].subprojects[0].bullets).toEqual(profile.workExperiences[0].subprojects[0].bullets);
    const notes = "Messy raw notes: built a queue with Go; measured p99 latency.\n".repeat(100);
    migrated.workExperiences[0].subprojects[0].details = notes;
    await api.updateProfile(migrated);
    expect((await api.profile()).workExperiences[0].subprojects[0].details).toBe(notes);
    await api.saveAiSettings({ provider: "openai", model: "gpt-5.6-luna", api_key: "test-local" });
    const app = await api.createApplication({ company_id: 1, job_title: "Backend Intern", job_description: "Go queues", notes: "" });
    await api.generateResumeVersion(app.id, "Prioritize reliability");
    const requestBodies = vi.mocked(fetch).mock.calls.map(call => String(call[1]?.body));
    expect(requestBodies[0]).toContain("Messy raw notes");
    expect(requestBodies[0]).not.toContain("Built Go services");
    expect(requestBodies.join("\n")).not.toContain("2-4 bullets");
    expect(requestBodies.every(body => body.includes("Prioritize reliability"))).toBe(true);
  });

  it("retains complete multiline flat profile notes during migration", async () => {
    const legacy = { ...profile, workExperiences: [], researchExperiences: [], projects: [],
      experience_text: "first line\n" + "work source ".repeat(100),
      research_text: "research\nsecond line", projects_text: "project\narchitecture" };
    await api.updateProfile(legacy);
    const migrated = await api.profile();
    expect(migrated.workExperiences[0].subprojects[0].details).toBe(legacy.experience_text);
    expect(migrated.researchExperiences[0].subprojects[0].details).toBe(legacy.research_text);
    expect(migrated.projects[0].details).toBe(legacy.projects_text);
    expect(await api.profile()).toEqual(migrated);
  });
  it("fits overflow locally with only one generation request", async () => {
    await api.updateProfile(profile);
    await api.saveAiSettings({ provider: "openai", model: "gpt-5.6-luna", reasoning_effort: "low", api_key: "test-local" });
    const app = await api.createApplication({ company_id: 1, job_title: "Backend", job_description: "Go", notes: "" });
    const onePage = { pdfFile: new Blob(["pdf"], { type: "application/pdf" }), pdfBytes: new Uint8Array(), pageCount: 1, log: "ok" };
    vi.mocked(compileResumeLatex).mockResolvedValueOnce({ ...onePage, pageCount: 2 }).mockResolvedValueOnce(onePage);
    await api.generateResumeVersion(app.id, "");
    expect(vi.mocked(fetch).mock.calls).toHaveLength(1);
    const paid = vi.mocked(fetch).mock.calls.filter(call => String(call[0]).endsWith("/responses"));
    expect(paid).toHaveLength(1);
    const body = JSON.parse(String(paid[0][1]?.body));
    expect(body.model).toBe("gpt-5.6-luna");
    expect(body.reasoning.effort).toBe("low");
    expect(body).not.toHaveProperty("max_output_tokens");
    expect(body.service_tier).toBe("default");
    const roleSchemas = body.text.format.schema.properties.experience.items.anyOf;
    expect(roleSchemas.map((role: { properties: { sourceId: { enum: string[] } } }) => role.properties.sourceId.enum)).toEqual([["work:0"], ["research:0"]]);
    expect(roleSchemas[0].properties.subprojects.items.properties.sourceId.enum).toEqual(["work:0/sub:0"]);
    const versions = await api.resumeVersions(app.id);
    expect(versions[0].ai_usage?.output_tokens).toBe(2300);
    expect(versions[0].reasoning_effort).toBe("low");
  });

  it("generates with the selected expensive model and no budget or output cap", async () => {
    await api.updateProfile(profile);
    await api.saveAiSettings({ provider: "openai", model: "gpt-6-astra", reasoning_effort: "max", api_key: "test-local" });
    const app = await api.createApplication({ company_id: 1, job_title: "Backend", job_description: "Go", notes: "" });
    await api.generateResumeVersion(app.id, "");
    expect(fetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(body.model).toBe("gpt-6-astra");
    expect(body.reasoning.effort).toBe("max");
    expect(body).not.toHaveProperty("max_output_tokens");
    expect((await api.resumeVersions(app.id))[0].ai_usage?.estimated_usd).toBeGreaterThan(0.05);
  });

  it("reports the provider's incomplete reason and cost without retrying", async () => {
    await api.saveAiSettings({ provider: "openai", model: "gpt-5.6-luna", api_key: "test-local" });
    const app = await api.createApplication({ company_id: 1, job_title: "Backend", job_description: "Go", notes: "" });
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ status: "incomplete", incomplete_details: { reason: "content_filter" }, usage: { input_tokens: 1000, output_tokens: 4500 } })));
    await expect(api.generateResumeVersion(app.id, "")).rejects.toThrow("content_filter");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await api.resumeVersions(app.id)).toHaveLength(0);
  });
});
