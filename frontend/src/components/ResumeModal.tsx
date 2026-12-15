import { executeConsoleCommand } from "../api/console";
import { Dialog } from "./Dialog";
import type { DraftSeed } from "./Workspace";
import { dateKey, stageOf, webLink } from "../lib/tracker";
import { getGenerationTasks, subscribeGeneration, runResumeGeneration } from "../lib/resumeGeneration";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Download, Upload, Eye, FileCode2, Sparkles, Trash2, X } from "lucide-react";
import { api } from "../api/client";
import { asPdfBlob, downloadBlob } from "../lib/resumeFiles";
import { APPLICATION_STAGES, APPLICATION_MILESTONES, applicationHistory } from "../lib/applicationStages";
import type { Application, ApplicationStage, Company, FeatureStatus, ResumeVersionRead } from "../types";

const stages = APPLICATION_STAGES;
const filename = (value: string, ext: string) =>
  (value.replace(/[^a-z0-9_-]+/gi, "-").replace(/^-|-$/g, "") || "resume") + "." + ext;
const applicationForm = (app?: Application) => ({
  job_title: app?.job_title ?? "",
  job_description: app?.job_description ?? "",
  notes: app?.notes ?? "",
  is_draft: app ? !!app.is_draft : true,
  application_stage: app?.application_stage ?? ("Applied" as ApplicationStage),
  stage_history: app && !app.is_draft ? applicationHistory(app) : [],
  assessment_status: app?.assessment_status ?? "unknown",
  reference_status: app?.reference_status ?? "unknown",
  requisition_id: app?.requisition_id ?? "",
  location: app?.location ?? "",
  job_url: app?.job_url ?? "",
  submitted_at: app?.submitted_at ?? "",
  next_action: app?.next_action ?? "",
  due_date: app?.due_date ?? "",
  assessment_url: app?.assessment_url ?? "",
  assessment_deadline: app?.assessment_deadline ?? "",
});

export function ResumeModal(props: Parameters<typeof CompanyResumeModal>[0]) {
  return <CompanyResumeModal key={props.company.id} {...props} />;
}

function CompanyResumeModal({
  company,
  features,
  onClose,
  onSaved,
  initialId,
  startNew,
  draft,
  showResumes,
}: {
  initialId?: number;
  startNew?: boolean;
  draft?: DraftSeed;
  showResumes?: boolean;
  company: Company;
  features: FeatureStatus | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [records, setRecords] = useState<Application[]>([]);
  const [savedVersions, setSavedVersions] = useState<ResumeVersionRead[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(initialId ?? null);
  const [targetIds, setTargetIds] = useState<number[]>([]);
  const [form, setForm] = useState(() => applicationForm());
  const [section, setSection] = useState(showResumes ? "resumes" : "application");
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    tabs.current?.closest("dialog")?.scrollTo({ top: 0 });
  }, [section, selectedId]);
  const [feedback, setFeedback] = useState("");
  const pdfInput = useRef<HTMLInputElement>(null);
  const firstLoad = useRef(true);
  const [resumeName, setResumeName] = useState("");
  const [extraInstructions, setExtraInstructions] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [unknownStage, setUnknownStage] = useState<ApplicationStage>("OA");
  const [pendingStage, setPendingStage] = useState(company.unmatched_stage ?? null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewName, setPreviewName] = useState("");
  const [editing, setEditing] = useState<ResumeVersionRead | null>(null);
  const [editedContent, setEditedContent] = useState("");
  const [refineInstruction, setRefineInstruction] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const companyRef = useRef(company.id);
  const loadRevision = useRef(0);
  companyRef.current = company.id;

  // Scope even during company switches, before the next load completes.
  const apps = records.filter((app) => app.company_id === company.id);
  const versions = savedVersions.filter((version) => version.company_id === company.id);
  const visibleApps = apps;
  const targets = targetIds.filter((id) => visibleApps.some((app) => app.id === id));
  const selected = apps.find((app) => app.id === selectedId) || null;
  const recipients = targets.length ? targets : selected ? [selected.id] : [];
  const tasks = useSyncExternalStore(subscribeGeneration, getGenerationTasks);
  const task = tasks.find((item) => item.companyId === company.id);
  const generating = task?.status === "running";
  const locked = loading || generating || !!busy;
  const aiAvailable = features?.ai_enabled && features.ai_configured;
  const groups = useMemo(() => {
    const grouped = new Map<string, { id: string; name: string; versions: ResumeVersionRead[] }>();
    for (const version of savedVersions.filter((item) => item.company_id === company.id)) {
      const id =
        version.resume_group_id || "company:" + company.id + "/application:" + version.application_id;
      if (!grouped.has(id))
        grouped.set(id, { id, name: version.resume_title || version.job_title || "Resume", versions: [] });
      grouped.get(id)!.versions.push(version);
    }
    return [...grouped.values()];
  }, [savedVersions, company.id]);

  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );
  const load = async (nextId = selectedId) => {
    const revision = ++loadRevision.current;
    const data = await api.workspace();
    const nextApps = data.applications.filter((a) => a.company_id === company.id);
    const nextVersions = data.resumes.filter((v) => v.company_id === company.id);
    const nextCompany = data.companies.find((c) => c.id === company.id)!;
    if (companyRef.current !== company.id || revision !== loadRevision.current) return;
    setRecords(nextApps);
    setSavedVersions(nextVersions);
    setLoading(false);
    setPendingStage(nextCompany.unmatched_stage ?? null);
    const id =
      firstLoad.current && startNew
        ? null
        : nextApps.some((app) => app.id === nextId)
          ? nextId
          : (nextApps[0]?.id ?? null);
    firstLoad.current = false;
    setSelectedId(id);
    setTargetIds((current) => {
      const kept = current.filter((target) => nextApps.some((app) => app.id === target));
      return kept;
    });
  };
  useEffect(() => {
    if (firstLoad.current || task?.status === "completed") {
      load(selectedId ?? task?.applicationId ?? null).catch((reason) => {
        setLoading(false);
        setError(String(reason));
      });
    }
  }, [company.id, task]);
  useEffect(() => {
    setEditing(null);
    // Discover only seeds the initial unsaved form. Never apply it to an existing role.
    const seed = firstLoad.current && startNew && !selected ? draft : undefined;
    setForm({ ...applicationForm(selected ?? undefined), ...seed });
  }, [selected, company.id]);
  useEffect(() => {
    setTargetIds([]);
    setResumeName("");
    setEditing(null);
    setRenaming(null);
    setPreviewUrl("");
    setError("");
  }, [company.id]);

  const dirty = JSON.stringify(form) !== JSON.stringify(applicationForm(selected ?? undefined));
  const dirtyEdit =
    editing &&
    (editedContent !== JSON.stringify(editing.structured_resume, null, 2) || refineInstruction.trim());
  const canLeave = () => !(dirty || dirtyEdit) || confirm("Discard unsaved changes to this role or resume?");
  const close = () => {
    if (previewUrl) setPreviewUrl("");
    else if (canLeave()) onClose();
  };
  useEffect(() => {
    if (!dirty && !dirtyEdit) return;
    const guard = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty, dirtyEdit]);
  const validate = () => {
    if (!form.job_title.trim()) return "Enter the job title first.";
    if (form.job_url && !webLink(form.job_url)) return "Enter a complete job URL, including https://.";
    if (form.assessment_url && !webLink(form.assessment_url)) return "Enter a complete assessment URL.";
    return "";
  };
  const mutate = async (action: () => Promise<unknown>, nextId = selectedId) => {
    if (!canLeave()) return;
    setBusy("save");
    setError("");
    setFeedback("");
    try {
      await action();
      await load(nextId);
      await onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Update failed");
    } finally {
      setBusy("");
    }
  };
  const saveRole = () => {
    const values = { ...form, job_title: form.job_title.trim(), requisition_id: form.requisition_id.trim() };
    return selected
      ? api.updateApplication(selected.id, values)
      : api.createApplication({ company_id: company.id, ...values });
  };
  const saveApplication = async () => {
    if (dirtyEdit && !confirm("Discard the unsaved resume edit and save this role?")) return;
    if (
      form.is_draft &&
      selected &&
      !selected.is_draft &&
      !confirm(
        "Move this submitted role back to drafts? Its applied date and recorded milestones will be cleared.",
      )
    )
      return;
    const message = validate();
    if (message) {
      setError(message);
      return;
    }
    setBusy("save");
    setError("");
    setFeedback("");
    try {
      const saved = await saveRole();
      await load(saved.id);
      await onSaved();
      setFeedback(saved.is_draft ? "Draft saved" : "Application saved");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Save failed");
    } finally {
      setBusy("");
    }
  };
  const newApplication = () => {
    if (!canLeave()) return;
    setSelectedId(null);
    setTargetIds([]);
    setEditing(null);
    setForm(applicationForm());
    setSection("application");
    setFeedback("");
    setError("");
  };
  const attachPdf = (file: File) => {
    if (!recipients.length) return;
    const replaced = apps.filter((a) => recipients.includes(a.id) && a.assigned_resume_version_id);
    if (
      replaced.length &&
      !confirm(
        "Change the assigned PDF for " + replaced.length + " role(s)? Previous files stay in Saved resumes.",
      )
    )
      return;
    const operation = {
      action: "import_resume",
      company_id: company.id,
      file: file.name,
      application_ids: recipients,
    };
    void mutate(async () => {
      await executeConsoleCommand(
        JSON.stringify({ action: "batch", request_id: crypto.randomUUID(), operations: [operation] }),
        [file],
      );
      setFeedback("PDF assigned to " + recipients.length + (recipients.length === 1 ? " role" : " roles"));
    });
  };
  const generate = async () => {
    setError("");
    setFeedback("");
    if (dirtyEdit) {
      setError("Save or cancel your resume edit first.");
      return;
    }
    if (
      dirty &&
      (form.is_draft !== !!selected?.is_draft ||
        !selected ||
        (targets.length && !targets.includes(selected.id)))
    ) {
      setError("Save your role on the Application tab before generating.");
      return;
    }
    if (dirty && validate()) {
      setError(validate());
      return;
    }
    const ids = recipients;
    await runResumeGeneration(
      company,
      async () => {
        if (dirty) {
          const saved = await saveRole();
          await load(saved.id);
        }
        return ids[0];
      },
      (id) => api.generateResumeVersion(id, extraInstructions, ids, resumeName),
    );
    await onSaved();
  };
  const versionLabel = (version: ResumeVersionRead) =>
    (version.resume_title || version.job_title || "Resume") + " / v" + version.version_number;
  const preview = async (version: ResumeVersionRead) => {
    const record = await api.getResumeVersion(version.id);
    if (!record?.pdf_file || record.company_id !== company.id) return;
    setPreviewName(versionLabel(version));
    setPreviewUrl(URL.createObjectURL(asPdfBlob(record.pdf_file)));
  };
  const download = async (version: ResumeVersionRead, ext: "pdf" | "tex") => {
    const record = await api.getResumeVersion(version.id);
    if (!record || record.company_id !== company.id) return;
    const baseName = company.name + "-" + (version.resume_title || "resume") + "-v" + version.version_number;
    if (ext === "pdf" && record.pdf_file)
      downloadBlob(asPdfBlob(record.pdf_file), record.file_name || filename(baseName, "pdf"));
    if (ext === "tex" && record.tex_source)
      downloadBlob(
        new Blob([record.tex_source], { type: "application/x-tex;charset=utf-8" }),
        filename(baseName, "tex"),
      );
  };
  const deleteVersion = (version: ResumeVersionRead) => {
    if (
      confirm(
        "Delete " +
          versionLabel(version) +
          "? All assignments to this version will be cleared; applications are kept.",
      )
    )
      void mutate(() => api.deleteResumeVersion(version.id));
  };
  const deleteApplication = () => {
    if (
      selected &&
      confirm("Delete application " + (selected.job_title || "Untitled") + "? Saved resumes will be kept.")
    )
      void mutate(() => api.deleteApplication(selected.id), null);
  };
  const editVersion = (version: ResumeVersionRead) => {
    if (dirty) {
      setError("Save changes on the Application tab before editing this resume.");
      return;
    }
    if (dirtyEdit && !canLeave()) return;
    setEditing(version);
    setEditedContent(JSON.stringify(version.structured_resume, null, 2));
    setRefineInstruction("");
    setError("");
  };
  const saveRefinement = async (ai: boolean) => {
    if (!editing || !selected) return;
    if (dirty) {
      setError("Save your role before refining its resume.");
      return;
    }
    const applicationId = selected.id;
    setError("");
    if (ai) {
      await runResumeGeneration(
        company,
        async () => applicationId,
        (id) => api.refineResumeVersion(editing.id, id, editedContent, refineInstruction),
      );
      if (getGenerationTasks().find((item) => item.companyId === company.id)?.status !== "completed") return;
      setEditing(null);
    } else {
      setBusy("refine");
      try {
        await api.refineResumeVersion(editing.id, applicationId, editedContent);
        setEditing(null);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Refinement failed");
        return;
      } finally {
        setBusy("");
      }
    }
    await load(applicationId);
    await onSaved();
  };

  return (
    <>
      <Dialog label={company.name + " applications and resumes"} close={close} className="workspace-dialog">
        <section
          className="modal resume-modal company-resume-modal"
          onMouseDown={(event) => event.stopPropagation()}
          aria-label={company.name + " applications and resumes"}
        >
          <div className="modal-head">
            <div>
              <span className="eyebrow">Applications & resumes</span>
              <h2>{company.name}</h2>
            </div>
          </div>
          <div className="editor-tabs" ref={tabs}>
            <button
              aria-pressed={section === "application"}
              onClick={() => {
                if (!dirtyEdit || canLeave()) {
                  setEditing(null);
                  setSection("application");
                }
              }}
            >
              Application
            </button>
            <button aria-pressed={section === "resumes"} onClick={() => setSection("resumes")}>
              Resumes ({versions.length})
            </button>
            {feedback && !dirty && <span role="status">{feedback}</span>}
            <button className="tab-close" aria-label="Close" onClick={close}>
              <X size={18} />
            </button>
          </div>
          {error && (
            <p className="inline-error" role="alert">
              {error}
            </p>
          )}
          <div className="resume-workspace" data-section={section}>
            <div className="resume-inputs">
              <section className="company-application-list">
                <div className="resume-section-heading">
                  <h3>Applications</h3>
                  <button className="button ghost compact-button" disabled={locked} onClick={newApplication}>
                    + New
                  </button>
                </div>
                {!!apps.length && (
                  <details className="unknown-role" open={!!pendingStage}>
                    <summary>
                      {pendingStage ? pendingStage + " · Role unknown" : "Update without a job ID"}
                    </summary>
                    <div className="unknown-stage-control">
                      {pendingStage ? (
                        <>
                          <small>{pendingStage} · Role unknown</small>
                          <button
                            className="button ghost compact-button"
                            disabled={locked}
                            onClick={() => mutate(() => api.markCompanyStage(company.id, null))}
                          >
                            Clear
                          </button>
                        </>
                      ) : (
                        <>
                          <label>
                            Role unknown
                            <select
                              aria-label="Unknown role stage"
                              value={unknownStage}
                              disabled={locked}
                              onChange={(event) => setUnknownStage(event.target.value as ApplicationStage)}
                            >
                              {stages
                                .filter((stage) => stage !== "Applied")
                                .map((stage) => (
                                  <option key={stage}>{stage}</option>
                                ))}
                            </select>
                          </label>
                          <button
                            className="button ghost compact-button"
                            disabled={locked || !apps.some((a) => !a.is_draft)}
                            onClick={() => {
                              if (
                                confirm(
                                  `Is this a separate ${unknownStage} update for an application not already marked ${unknownStage}, rather than a duplicate or shared assessment? If only one eligible role remains, it will be matched automatically.`,
                                )
                              )
                                void mutate(() => api.markCompanyStage(company.id, unknownStage));
                            }}
                          >
                            Mark
                          </button>
                        </>
                      )}
                    </div>
                  </details>
                )}
                <div className="company-application-rows">
                  {visibleApps.map((app) => {
                    const assigned = versions.find(
                      (version) => version.id === app.assigned_resume_version_id,
                    );
                    return (
                      <article
                        className={"company-application-row" + (selectedId === app.id ? " active" : "")}
                        key={app.id}
                      >
                        {section === "resumes" && (
                          <input
                            type="checkbox"
                            aria-label={"Select " + (app.job_title || "Untitled role")}
                            checked={targets.includes(app.id)}
                            disabled={locked}
                            onChange={(event) =>
                              setTargetIds((current) =>
                                event.target.checked
                                  ? [...current, app.id]
                                  : current.filter((id) => id !== app.id),
                              )
                            }
                          />
                        )}
                        <button
                          className="application-detail-button"
                          disabled={locked}
                          onClick={() => {
                            if (selectedId !== app.id && canLeave()) {
                              setSelectedId(app.id);
                              setFeedback("");
                              setError("");
                            }
                          }}
                        >
                          <strong>{app.job_title || "Untitled role"}</strong>
                          <small>{stageOf(app)}</small>
                          <span>
                            {assigned
                              ? versionLabel(assigned)
                              : app.assigned_resume_version_id
                                ? "Previously assigned resume"
                                : "No resume assigned"}
                          </span>
                        </button>
                      </article>
                    );
                  })}
                  {!visibleApps.length && <p className="empty-copy">No applications yet.</p>}
                </div>
                {section === "resumes" && (
                  <small>
                    {targets.length
                      ? targets.length + " selected for generation or assignment"
                      : "Check roles to share a resume"}
                  </small>
                )}
              </section>
              {section === "application" && (
                <details className="application-editor" open>
                  <summary>{selected ? "Edit application" : "New application"}</summary>
                  <div className="application-editor-fields">
                    <label>
                      Job title
                      <input
                        value={form.job_title}
                        disabled={locked}
                        onChange={(event) =>
                          setForm((current) => ({ ...current, job_title: event.target.value }))
                        }
                        placeholder="Software Engineering Intern"
                      />
                    </label>
                    <div className="role-grid">
                      <label>
                        Stage
                        <select
                          value={form.is_draft ? "Draft" : form.application_stage}
                          disabled={locked}
                          onChange={(event) => {
                            const draft = event.target.value === "Draft";
                            const stage = draft ? "Applied" : (event.target.value as ApplicationStage);
                            setForm((current) => ({
                              ...current,
                              is_draft: draft,
                              application_stage: stage,
                              submitted_at: draft
                                ? ""
                                : current.submitted_at || (current.is_draft ? dateKey() : ""),
                              stage_history: draft ? [] : current.stage_history,
                            }));
                          }}
                        >
                          <option>Draft</option>
                          {stages.map((stage) => (
                            <option key={stage}>{stage}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Job ID
                        <input
                          disabled={locked}
                          value={form.requisition_id}
                          placeholder="Requisition number"
                          onChange={(e) => setForm({ ...form, requisition_id: e.target.value })}
                        />
                      </label>
                      <label>
                        Location
                        <input
                          disabled={locked}
                          value={form.location}
                          placeholder="City or remote"
                          onChange={(e) => setForm({ ...form, location: e.target.value })}
                        />
                      </label>
                      {!form.is_draft && (
                        <label>
                          Applied on
                          <input
                            type="date"
                            disabled={locked}
                            value={form.submitted_at.slice(0, 10)}
                            onChange={(e) => setForm({ ...form, submitted_at: e.target.value })}
                          />
                        </label>
                      )}
                      <label>
                        Next action
                        <input
                          value={form.next_action}
                          disabled={locked}
                          placeholder="e.g. Follow up"
                          onChange={(e) => setForm({ ...form, next_action: e.target.value })}
                        />
                      </label>
                      <label>
                        Due date
                        <input
                          type="date"
                          value={form.due_date}
                          disabled={locked}
                          onChange={(e) => setForm({ ...form, due_date: e.target.value })}
                        />
                      </label>
                    </div>
                    <label>
                      Job URL
                      <input
                        type="url"
                        disabled={locked}
                        value={form.job_url}
                        placeholder="https://"
                        onChange={(e) => setForm({ ...form, job_url: e.target.value })}
                      />
                    </label>
                    {!form.is_draft && (
                      <details className="role-meta" open={form.application_stage === "OA"}>
                        <summary>Assessment, milestones & references</summary>
                        <fieldset className="application-milestones">
                          <legend>Previously reached</legend>
                          {APPLICATION_MILESTONES.map((stage) => (
                            <label key={stage}>
                              <input
                                type="checkbox"
                                checked={
                                  form.application_stage === stage || form.stage_history.includes(stage)
                                }
                                disabled={locked || form.application_stage === stage}
                                onChange={(event) =>
                                  setForm((current) => ({
                                    ...current,
                                    stage_history: event.target.checked
                                      ? [...current.stage_history, stage]
                                      : current.stage_history.filter((value) => value !== stage),
                                  }))
                                }
                              />
                              {stage}
                            </label>
                          ))}
                        </fieldset>
                        <label>
                          OA completion
                          <select
                            value={form.assessment_status}
                            disabled={locked}
                            onChange={(event) =>
                              setForm((current) => ({
                                ...current,
                                assessment_status: event.target.value as NonNullable<
                                  Application["assessment_status"]
                                >,
                              }))
                            }
                          >
                            <option value="unknown">Not recorded</option>
                            <option value="not_completed">Not completed</option>
                            <option value="completed">Completed</option>
                          </select>
                        </label>
                        <label>
                          Reference letter
                          <select
                            value={form.reference_status}
                            disabled={locked}
                            onChange={(event) =>
                              setForm((current) => ({
                                ...current,
                                reference_status: event.target.value as NonNullable<
                                  Application["reference_status"]
                                >,
                              }))
                            }
                          >
                            <option value="unknown">Not recorded</option>
                            <option value="required">Required</option>
                            <option value="unavailable">Unavailable</option>
                            <option value="provided">Provided</option>
                          </select>
                        </label>
                        <label>
                          Assessment URL
                          <input
                            type="url"
                            disabled={locked}
                            value={form.assessment_url}
                            onChange={(e) => setForm({ ...form, assessment_url: e.target.value })}
                          />
                        </label>
                        <label>
                          Assessment deadline
                          <input
                            type="date"
                            disabled={locked}
                            value={form.assessment_deadline.slice(0, 10)}
                            onChange={(e) => setForm({ ...form, assessment_deadline: e.target.value })}
                          />
                        </label>
                      </details>
                    )}
                    <label>
                      Job description
                      <textarea
                        rows={6}
                        value={form.job_description}
                        disabled={locked}
                        onChange={(event) =>
                          setForm((current) => ({ ...current, job_description: event.target.value }))
                        }
                        placeholder="Paste the JD..."
                      />
                    </label>
                    <label>
                      Notes
                      <textarea
                        rows={2}
                        value={form.notes}
                        disabled={locked}
                        onChange={(event) =>
                          setForm((current) => ({ ...current, notes: event.target.value }))
                        }
                      />
                    </label>
                    <div className="resume-actions">
                      <button className="button primary" disabled={locked} onClick={saveApplication}>
                        {form.is_draft ? "Save draft" : "Save application"}
                      </button>
                      {selected && (
                        <button className="button ghost delete" disabled={locked} onClick={deleteApplication}>
                          Delete
                        </button>
                      )}
                      {!!selected?.assigned_resume_version_id && (
                        <button
                          className="button ghost"
                          disabled={locked}
                          onClick={() => mutate(() => api.assignResume(selected!.id, null))}
                        >
                          Unassign resume
                        </button>
                      )}
                    </div>
                  </div>
                </details>
              )}
            </div>
            {section === "resumes" && (
              <div className="resume-output">
                <section className="attach-pdf">
                  <div>
                    <h3>Use an existing PDF</h3>
                    <p>
                      {recipients.length
                        ? "Assign to " + (targets.length ? targets.length + " selected" : selected?.job_title)
                        : "Save or select a role first"}{" "}
                      · Up to 10 MB
                    </p>
                  </div>
                  <button
                    className="button ghost"
                    disabled={locked || !recipients.length}
                    onClick={() => pdfInput.current?.click()}
                  >
                    <Upload size={16} /> Attach PDF
                  </button>
                  <input
                    ref={pdfInput}
                    hidden
                    type="file"
                    accept=".pdf,application/pdf"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) attachPdf(file);
                    }}
                  />
                </section>
                <section className="resume-generation-panel">
                  <h3>Generate a resume</h3>
                  <label>
                    Resume name
                    <input
                      value={resumeName}
                      disabled={locked}
                      onChange={(event) => setResumeName(event.target.value)}
                      placeholder={company.name + " Resume"}
                    />
                  </label>
                  <label>
                    Extra instructions
                    <textarea
                      rows={2}
                      value={extraInstructions}
                      disabled={locked}
                      onChange={(event) => setExtraInstructions(event.target.value)}
                      placeholder="Optional tailoring preferences"
                    />
                  </label>
                  {!aiAvailable && (
                    <p className="helper-text">Set up your provider in Settings to generate resumes.</p>
                  )}
                  {!targets.length && (
                    <p className="helper-text">
                      {selected
                        ? "Using " + selected.job_title + ". Select multiple roles to share a version."
                        : "Save a role or select existing roles first."}
                    </p>
                  )}
                  <button
                    className="button primary"
                    disabled={!aiAvailable || locked || (!targets.length && !selected)}
                    onClick={generate}
                  >
                    <Sparkles size={15} />
                    {generating
                      ? "Tailoring and compiling..."
                      : targets.length
                        ? "Generate for " + targets.length + " selected"
                        : "Generate resume"}
                  </button>
                </section>
                {task && !generating && (
                  <p role="status" className={task.status === "failed" ? "inline-error" : "compiler-note"}>
                    {task.status === "completed"
                      ? "Resume saved." +
                        (task.estimatedCostUsd !== undefined
                          ? " Estimated cost: US$" + task.estimatedCostUsd.toFixed(4)
                          : " Cost unavailable.")
                      : "Generation failed: " + task.error}
                  </p>
                )}

                <section className="company-resume-groups">
                  <h3>Saved resumes</h3>
                  {!groups.length && <p className="empty-copy">No saved resumes for this company yet.</p>}
                  {groups.map((group) => {
                    const users = apps.filter((app) =>
                      group.versions.some((version) => version.id === app.assigned_resume_version_id),
                    );
                    return (
                      <section className="named-resume" key={group.id}>
                        <div className="resume-section-heading">
                          {renaming === group.id ? (
                            <form
                              className="resume-rename"
                              onSubmit={(event) => {
                                event.preventDefault();
                                void mutate(async () => {
                                  await api.renameResumeGroup(company.id, group.id, renameText);
                                  setRenaming(null);
                                });
                              }}
                            >
                              <input
                                aria-label="Resume group name"
                                value={renameText}
                                onChange={(event) => setRenameText(event.target.value)}
                                autoFocus
                              />
                              <button
                                className="button ghost compact-button"
                                disabled={locked || !renameText.trim()}
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                className="button ghost compact-button"
                                onClick={() => setRenaming(null)}
                              >
                                Cancel
                              </button>
                            </form>
                          ) : (
                            <>
                              <h4>{group.name}</h4>
                              <button
                                className="button ghost compact-button"
                                disabled={locked}
                                onClick={() => {
                                  setRenaming(group.id);
                                  setRenameText(group.name);
                                }}
                              >
                                Rename
                              </button>
                            </>
                          )}
                        </div>
                        <p className="resume-usage">
                          {users.length
                            ? "Used by: " + users.map((app) => app.job_title || "Untitled role").join(", ")
                            : "Not currently assigned"}
                        </p>
                        {group.versions.map((version) => {
                          const assignedApps = apps.filter(
                            (app) => app.assigned_resume_version_id === version.id,
                          );
                          return (
                            <article className="company-resume-version" key={version.id}>
                              <div>
                                <strong>Version {version.version_number}</strong>
                                <small>
                                  {new Date(version.created_at).toLocaleString()} / {version.provider} /{" "}
                                  {version.model}
                                  {version.reasoning_effort ? " / " + version.reasoning_effort : ""}
                                  {version.ai_usage
                                    ? " / est. $" + version.ai_usage.estimated_usd.toFixed(4)
                                    : ""}
                                </small>
                              </div>
                              <p className="resume-usage">
                                {assignedApps.length
                                  ? assignedApps.map((app) => app.job_title || "Untitled role").join(", ")
                                  : "Not assigned"}
                              </p>
                              <div className="resume-version-actions">
                                <button
                                  disabled={locked || !recipients.length}
                                  onClick={() =>
                                    mutate(() =>
                                      api.assignResumeApplications(company.id, version.id, recipients),
                                    )
                                  }
                                >
                                  {targets.length
                                    ? "Use for selected (" + targets.length + ")"
                                    : "Use for this role"}
                                </button>
                                <button
                                  disabled={locked || !selected || version.source === "uploaded"}
                                  title={
                                    version.source === "uploaded"
                                      ? "Uploaded PDF: upload a new version to make changes"
                                      : !selected
                                        ? "Open an application to refine this version"
                                        : ""
                                  }
                                  onClick={() => editVersion(version)}
                                >
                                  Edit / AI refine
                                </button>
                                <button onClick={() => preview(version)}>
                                  <Eye size={13} /> Preview
                                </button>
                                <button onClick={() => download(version, "pdf")}>
                                  <Download size={13} /> PDF
                                </button>
                                {version.source !== "uploaded" && (
                                  <button onClick={() => download(version, "tex")}>
                                    <FileCode2 size={13} /> .tex
                                  </button>
                                )}
                                <button
                                  className="delete"
                                  disabled={locked}
                                  onClick={() => deleteVersion(version)}
                                >
                                  <Trash2 size={13} /> Delete
                                </button>
                              </div>
                            </article>
                          );
                        })}
                      </section>
                    );
                  })}
                </section>
                {editing && selected && (
                  <section className="resume-refinement">
                    <h3>Refine {versionLabel(editing)}</h3>
                    <p>
                      Saves a new version for {selected.job_title || "this application"}. Other assignments
                      stay unchanged.
                    </p>
                    <label>
                      Structured resume content (JSON)
                      <textarea
                        rows={18}
                        spellCheck={false}
                        value={editedContent}
                        disabled={locked}
                        onChange={(event) => setEditedContent(event.target.value)}
                      />
                    </label>
                    <label>
                      AI refinement instruction
                      <textarea
                        rows={3}
                        value={refineInstruction}
                        disabled={locked}
                        onChange={(event) => setRefineInstruction(event.target.value)}
                      />
                    </label>
                    <div className="resume-actions">
                      <button
                        className="button primary"
                        disabled={locked}
                        onClick={() => saveRefinement(false)}
                      >
                        {busy === "refine" ? "Compiling..." : "Save manual edit as new version"}
                      </button>
                      <button
                        className="button ghost"
                        disabled={!aiAvailable || !refineInstruction.trim() || locked}
                        onClick={() => saveRefinement(true)}
                      >
                        AI refine as new version
                      </button>
                      <button
                        className="button ghost"
                        disabled={locked}
                        onClick={() => {
                          if (!dirtyEdit || canLeave()) setEditing(null);
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>
        </section>
      </Dialog>
      {previewUrl && (
        <Dialog label={previewName} className="preview-dialog" close={() => setPreviewUrl("")}>
          <section className="pdf-preview" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <h2>{previewName}</h2>
              <button className="icon-button" aria-label="Close PDF" onClick={() => setPreviewUrl("")}>
                <X size={20} />
              </button>
            </div>
            <iframe title={previewName} src={previewUrl} />
          </section>
        </Dialog>
      )}
    </>
  );
}
