import { useEffect, useRef, useState } from "react";
import { Check, Download, Eye, FileText, Trash2, X } from "lucide-react";
import { api } from "../api/client";
import { useProfileDraft } from "../lib/useProfileDraft";
import { asPdfBlob, downloadBlob } from "../lib/resumeFiles";
import { matches } from "../lib/tracker";
import type { Application, Company, GeneratedResume, ResumeProfile, ResumeProfileUpdate } from "../types";
import { ProfileEditor } from "./ProfileEditor";
import { Dialog } from "./Dialog";
import { NoResults, Pager, pageSize, SearchBox, type OpenCompany } from "./Workspace";
import "../styles/studio.css";

type Props = {
  profile: ResumeProfile;
  resumes: GeneratedResume[];
  companies: Company[];
  apps: Application[];
  open: OpenCompany;
  save: (draft: ResumeProfileUpdate) => Promise<void>;
  refresh: () => Promise<void>;
};
function PdfViewer({ blob, name, close }: { blob: Blob; name: string; close: () => void }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const src = URL.createObjectURL(blob);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [blob]);
  return (
    <Dialog label={name} className="preview-dialog" close={close}>
      <section className="pdf-preview">
        <div className="modal-head">
          <h2>{name}</h2>
          <button className="icon-button" aria-label="Close PDF" onClick={close}>
            <X size={20} />
          </button>
        </div>
        {url && <iframe title={name} src={url} />}
      </section>
    </Dialog>
  );
}

export function ResumeStudio({ profile, resumes, companies, apps, open, save, refresh }: Props) {
  const { form, change, status, requestSave, flush } = useProfileDraft(profile, save);
  const [library, setLibrary] = useState(false);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [page, setPage] = useState(0);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ blob: Blob; name: string } | null>(null);
  const editor = useRef<HTMLDivElement>(null);
  const assigned = new Map<number, Application[]>();
  for (const a of apps) {
    const id = a.assigned_resume_version_id;
    if (id) assigned.set(id, [...(assigned.get(id) || []), a]);
  }
  const filtered = resumes.filter((r) => {
    if (kind === "unused" ? assigned.has(r.id) : kind && (r.source || "generated") !== kind) return false;
    return matches(query, [
      r.resume_name,
      r.company_name,
      r.resume_title,
      r.file_name,
      r.job_title,
      ...(assigned.get(r.id) || []).flatMap((a) => [a.job_title, a.requisition_id]),
    ]);
  });
  const index = Math.min(page, Math.max(0, Math.ceil(filtered.length / pageSize) - 1));
  const fileAction = async (r: GeneratedResume, action: "view" | "save" | "delete") => {
    setError("");
    try {
      if (action === "delete") {
        const count = assigned.get(r.id)?.length || 0;
        if (!confirm(`Delete ${r.resume_name}? This clears ${count} assignments. The roles will be kept.`))
          return;
        await api.deleteResume(r.id);
        await refresh();
        return;
      }
      const record = await api.getResumeVersion(r.id);
      if (!record?.pdf_file) throw new Error("PDF unavailable. Try restoring a backup.");
      const blob = asPdfBlob(record.pdf_file);
      if (action === "view") setPreview({ blob, name: r.resume_name });
      else downloadBlob(blob, record.file_name || r.resume_name + ".pdf");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to open this resume.");
    }
  };
  return (
    <section className="sheet studio">
      <div className="switcher">
        <button aria-pressed={!library} onClick={() => setLibrary(false)}>
          My profile
        </button>
        <button
          aria-pressed={library}
          onClick={() => {
            requestSave();
            setLibrary(true);
          }}
        >
          Saved resumes <span>{resumes.length}</span>
        </button>
      </div>
      {!library ? (
        <div ref={editor}>
          <div className="profile-jump spread">
            <select
              aria-label="Jump to section"
              value=""
              onChange={(e) => {
                const idx = Number(e.target.value);
                editor.current?.querySelectorAll<HTMLElement>(".profile-editor-section")[idx]?.focus();
              }}
            >
              <option value="" disabled>
                Jump to section
              </option>
              {[
                "Personal information",
                "Education",
                "Work experience",
                "Research experience",
                "Projects",
                "Certifications",
                "Technical skills",
              ].map((s, i) => (
                <option key={s} value={i}>
                  {s}
                </option>
              ))}
            </select>
            <div role="status">
              {status.startsWith("Save failed") ? (
                <button className="text-link" onClick={requestSave}>
                  {status}
                </button>
              ) : (
                <>
                  {status.startsWith("Saved") && <Check size={15} />}
                  {status}
                </>
              )}
            </div>
          </div>
          <ProfileEditor value={form} onChange={change} />
        </div>
      ) : !resumes.length ? (
        <div className="blank">
          <FileText size={25} />
          <h3>No resumes saved yet</h3>
          <span>Open a role in Applications and choose Resumes to attach a PDF or generate a version.</span>
        </div>
      ) : (
        <>
          <div className="tools">
            <SearchBox
              placeholder="Search by company, role or file"
              value={query}
              change={(value) => {
                setQuery(value);
                setPage(0);
              }}
            />
            <select
              aria-label="Resume type"
              value={kind}
              onChange={(e) => {
                setKind(e.target.value);
                setPage(0);
              }}
            >
              <option value="">All versions</option>
              <option value="uploaded">Uploaded</option>
              <option value="generated">Generated</option>
              <option value="unused">Unassigned</option>
            </select>
          </div>
          {error && (
            <p role="alert" className="inline-error">
              {error}
            </p>
          )}
          {!filtered.length && (
            <NoResults
              clear={() => {
                setQuery("");
                setKind("");
              }}
            />
          )}
          {filtered.slice(index * pageSize, (index + 1) * pageSize).map((r) => {
            const related = assigned.get(r.id) || [];
            const company = companies.find((c) => c.id === r.company_id);
            return (
              <article key={r.id} className="library-item spread">
                <div>
                  <strong>
                    {r.resume_title || r.resume_name}
                    {r.source !== "uploaded" && r.resume_title ? " · v" + r.version_number : ""}
                  </strong>
                  <p>
                    {r.company_name} · {new Date(r.created_at).toLocaleDateString()} ·{" "}
                    {r.source === "uploaded" ? "Uploaded" : "Generated"}
                  </p>
                  <p>{related.length ? related.map((a) => a.job_title).join(" · ") : "Unassigned"}</p>
                  {r.structured_resume && (
                    <details>
                      <summary>View structured JSON</summary>
                      <pre>{JSON.stringify(r.structured_resume, null, 2)}</pre>
                    </details>
                  )}
                </div>
                <div className="resume-actions">
                  <button className="button ghost" onClick={() => fileAction(r, "view")}>
                    <Eye size={15} /> Preview
                  </button>
                  <button className="button ghost" onClick={() => fileAction(r, "save")}>
                    <Download size={15} /> PDF
                  </button>
                  {r.generated_latex && (
                    <button
                      className="button ghost"
                      onClick={() =>
                        downloadBlob(
                          new Blob([r.generated_latex], { type: "application/x-tex" }),
                          r.resume_name + ".tex",
                        )
                      }
                    >
                      TeX
                    </button>
                  )}
                  {company && (
                    <button
                      className="button ghost"
                      onClick={async () => {
                        try {
                          await flush();
                          open(company, { initialId: related[0]?.id ?? r.application_id, showResumes: true });
                        } catch {
                          setError("Could not save profile. Retry on My profile.");
                        }
                      }}
                    >
                      Manage
                    </button>
                  )}
                  <button
                    className="icon-button delete"
                    aria-label={"Delete " + r.resume_name}
                    onClick={() => fileAction(r, "delete")}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </article>
            );
          })}
          <Pager total={filtered.length} index={index} change={setPage} />
        </>
      )}
      {preview && <PdfViewer {...preview} close={() => setPreview(null)} />}
    </section>
  );
}
