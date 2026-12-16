import { useMemo, useState } from "react";
import {
  BriefcaseBusiness,
  CalendarDays,
  Check,
  ChevronRight,
  ExternalLink,
  FileText,
  Plus,
  Undo2,
} from "lucide-react";
import { api } from "../api/client";
import type { Company, GeneratedResume, Application } from "../types";
import { APPLICATION_STAGES } from "../lib/applicationStages";
import {
  actionOf,
  companyTasks,
  dateKey,
  due,
  matches,
  queueOf,
  queues,
  stageOf,
  webLink,
  type Queue,
} from "../lib/tracker";
import { CompanyLogo, NoResults, Pager, pageSize, SearchBox, type OpenCompany } from "./Workspace";

export const shortDate = (value: string) => {
  const d = new Date(value.length === 10 ? value + "T12:00:00" : value);
  return Number.isNaN(+d)
    ? "—"
    : d.toLocaleDateString("en-CA", {
        month: "short",
        day: "numeric",
        ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}),
      });
};
const order: Queue[] = ["To do", "Drafts", "Waiting", "Closed"];
export type ApplicationFilter = { queue: Queue; stage: string; query: string; sort: string; page: number };
export const allRoles: ApplicationFilter = { queue: "All", stage: "", query: "", sort: "Priority", page: 0 };

type Props = {
  apps: Application[];
  companies: Company[];
  resumes: GeneratedResume[];
  open: OpenCompany;
  add: () => void;
  refresh: () => Promise<void>;
  filter: ApplicationFilter;
  setFilter: (f: ApplicationFilter) => void;
};
export function Applications({ apps, companies, resumes, open, add, refresh, filter, setFilter }: Props) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [undo, setUndo] = useState<Application | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const byCompany = useMemo(() => new Map(companies.map((c) => [c.id, c])), [companies]);
  const byResume = useMemo(() => new Map(resumes.map((v) => [v.id, v])), [resumes]);
  const { query, stage, queue, sort, page } = filter;
  const update = (values: Partial<ApplicationFilter>) => setFilter({ ...filter, page: 0, ...values });
  const rows = useMemo(
    () => [
      ...companyTasks(companies, query, stage),
      ...apps.flatMap((a) => {
        const c = byCompany.get(a.company_id);
        const v = byResume.get(a.assigned_resume_version_id ?? -1);
        if (
          !c ||
          (stage && stage !== stageOf(a)) ||
          !matches(query, [
            c.name,
            ...(c.aliases ?? []),
            a.job_title,
            a.location,
            a.requisition_id,
            a.notes,
            c.notes,
            a.next_action,
            v?.resume_title,
            v?.file_name,
            stageOf(a),
            a.job_description,
          ])
        )
          return [];
        return [{ a, c, v, bucket: queueOf(a) }];
      }),
    ],
    [apps, companies, query, stage, byCompany, byResume],
  );
  const list = rows
    .filter((r) => queue === "All" || r.bucket === queue)
    .sort((l, r) => {
      const latest = (r.a?.updated_at ?? r.c.unmatched_updated_at ?? "").localeCompare(
        l.a?.updated_at ?? l.c.unmatched_updated_at ?? "",
      );
      if (sort === "Recent activity") return latest;
      if (sort === "Company") return l.c.name.localeCompare(r.c.name) || latest;
      if (sort === "Applied date")
        return (!r.a || r.a.is_draft ? "" : r.a.submitted_at || r.a.created_at).localeCompare(
          !l.a || l.a.is_draft ? "" : l.a.submitted_at || l.a.created_at,
        );
      return (
        order.indexOf(l.bucket) - order.indexOf(r.bucket) ||
        (l.a ? due(l.a) || "z" : "").localeCompare(r.a ? due(r.a) || "z" : "") ||
        latest
      );
    });
  const index = Math.min(page, Math.max(0, Math.ceil(list.length / pageSize) - 1));
  const toggleCompanyOA = async (c: Company) => {
    setBusy(true);
    setUndo(null);
    try {
      await api.setUnmatchedOACompleted(c.id, c.unmatched_updated_at ?? "", !c.unmatched_oa_completed);
      await refresh();
      setNotice(c.name + (c.unmatched_oa_completed ? ": assessment reopened." : ": assessment complete. Reopen it in Waiting."));
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "Could not save this update.");
    } finally {
      setBusy(false);
    }
  };
  const complete = async (a: Application, reverse = false) => {
    setBusy(true);
    try {
      await api.updateApplication(a.id, { assessment_status: reverse ? a.assessment_status : "completed" });
      await refresh();
      setUndo(reverse ? null : a);
      setNotice(reverse ? "Assessment update undone." : "Assessment marked complete.");
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "Could not save this update.");
      setUndo(null);
    } finally {
      setBusy(false);
    }
  };
  const today = dateKey();
  return (
    <section className="sheet">
      <div className="tools">
        <SearchBox
          value={query}
          change={(query) => update({ query })}
          placeholder="Search jobs, companies, IDs, notes…"
        />
        <select
          aria-label="Filter by stage"
          value={stage}
          onChange={(e) => update({ stage: e.target.value, queue: "All" })}
        >
          <option value="">All stages</option>
          {["Draft", ...APPLICATION_STAGES].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select aria-label="Sort roles" value={sort} onChange={(e) => update({ sort: e.target.value })}>
          {["Priority", "Recent activity", "Applied date", "Company"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        {(query || stage || queue !== "All") && (
          <button className="text-link" onClick={() => setFilter(allRoles)}>
            Clear filters
          </button>
        )}
      </div>
      <div className="switcher" aria-label="Application views">
        {queues.map((q) => (
          <button key={q} aria-pressed={queue === q} onClick={() => update({ queue: q })}>
            {q}
            <span>{q === "All" ? rows.length : rows.filter((r) => r.bucket === q).length}</span>
          </button>
        ))}
      </div>
      {notice && (
        <div role="status" className="notice">
          {notice}
          {undo && (
            <button disabled={busy} onClick={() => complete(undo, true)}>
              Undo
            </button>
          )}
          <button
            onClick={() => {
              setNotice("");
              setUndo(null);
            }}
          >
            Dismiss
          </button>
        </div>
      )}
      {!apps.length && !companies.some((c) => c.unmatched_stage) ? (
        <div className="blank">
          <BriefcaseBusiness size={32} />
          <h2>Track your first role</h2>
          <p>Save a draft or record a submitted application.</p>
          <button className="button primary" onClick={add}>
            <Plus size={16} />
            Add application
          </button>
        </div>
      ) : !list.length ? (
        <NoResults clear={() => setFilter(allRoles)} />
      ) : (
        <>
          <div className="job-row columns">
            <span>Position & company</span>
            <span>Stage</span>
            <span>Next step</span>
            <span>Updated</span>
            <span>Files & links</span>
          </div>
          {list.slice(index * pageSize, (index + 1) * pageSize).map((row) => {
            const { c } = row;
            if (!row.a) {
              const toggleLabel = (c.unmatched_oa_completed ? "Reopen OA for " : "Complete OA for ") + c.name;
              return (
                <article key={"company-" + c.id} className="job-row data-row">
                  <button className="identity" aria-expanded={expanded === c.id}
                    onClick={() => setExpanded(expanded === c.id ? null : c.id)}>
                    <CompanyLogo company={c} />
                    <span>
                      <strong>{c.name}</strong>
                      <small>Role unknown · {expanded === c.id ? "Hide details" : "Show details"}</small>
                    </span>
                  </button>
                  <div>
                    <button className="stage" data-stage={c.unmatched_stage} onClick={() => open(c)}>
                      {c.unmatched_stage}
                    </button>
                  </div>
                  <div className="next-step">{row.action}</div>
                  <time dateTime={c.unmatched_updated_at}>{c.unmatched_updated_at ? shortDate(c.unmatched_updated_at) : "—"}</time>
                  <div className="row-actions">
                    {c.unmatched_stage === "OA" && (
                      <button disabled={busy} title={toggleLabel} aria-label={toggleLabel} onClick={() => toggleCompanyOA(c)}>
                        {c.unmatched_oa_completed ? <Undo2 size={16} /> : <Check size={16} />}
                      </button>
                    )}
                    <button aria-label={"Manage update for " + c.name} onClick={() => open(c)}>
                      <ChevronRight size={17} />
                    </button>
                  </div>
                  {expanded === c.id && (
                    <div className="task-notes">
                      <strong>Company notes · Not linked to a specific application</strong>
                      <div>{c.notes?.split(/(https?:\/\/[^\s]+)/gi).map((part, i) =>
                        i % 2 && webLink(part) ? <a key={i} href={webLink(part)} target="_blank" rel="noreferrer">{part}</a> : part
                      ) || "No notes yet."}</div>
                    </div>
                  )}
                </article>
              );
            }
            const { a, v, bucket } = row;
            const deadline = bucket !== "Closed" ? due(a).slice(0, 10) : "";
            const url = webLink(a.job_url);
            const detail = [c.name, a.location, a.requisition_id].filter(Boolean).join("  ·  ");
            return (
              <article key={a.id} className="job-row data-row">
                <button className="identity" onClick={() => open(c, { initialId: a.id })}>
                  <CompanyLogo company={c} />
                  <span>
                    <strong>{a.job_title || "Untitled role"}</strong>
                    <small>{detail}</small>
                  </span>
                </button>
                <div>
                  <button
                    className="stage"
                    data-stage={stageOf(a)}
                    onClick={() => open(c, { initialId: a.id })}
                  >
                    {stageOf(a)}
                  </button>
                </div>
                <div className="next-step">
                  {actionOf(a)}
                  {deadline && (
                    <small className={deadline <= today ? "urgent" : ""}>
                      <CalendarDays size={13} />
                      {deadline === today
                        ? "Due today"
                        : (deadline < today ? "Overdue · " : "Due ") + shortDate(deadline)}
                    </small>
                  )}
                </div>
                <time dateTime={a.updated_at}>{shortDate(a.updated_at)}</time>
                <div className="row-actions">
                  {a.application_stage === "OA" && !a.is_draft && a.assessment_status !== "completed" && (
                    <button
                      disabled={busy}
                      title="Mark OA complete"
                      aria-label={"Complete OA for " + a.job_title}
                      onClick={() => complete(a)}
                    >
                      <Check size={16} />
                    </button>
                  )}
                  {url && (
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={"Open posting for " + a.job_title}
                    >
                      <ExternalLink size={16} />
                    </a>
                  )}
                  <button
                    title={v ? v.resume_title + " · v" + v.version_number : "Manage resumes"}
                    className={v ? "assigned" : ""}
                    onClick={() => open(c, { initialId: a.id, showResumes: true })}
                    aria-label={"Resumes for " + a.job_title}
                  >
                    <FileText size={16} />
                    {v && <small>v{v.version_number}</small>}
                  </button>
                  <button aria-label={"Edit " + a.job_title} onClick={() => open(c, { initialId: a.id })}>
                    <ChevronRight size={17} />
                  </button>
                </div>
              </article>
            );
          })}
          <Pager index={index} total={list.length} change={(page) => update({ page })} />
        </>
      )}
    </section>
  );
}
