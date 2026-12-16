import type { Application, Company } from "../types";

export type Queue = "All" | "To do" | "Waiting" | "Drafts" | "Closed";
export const queues: Queue[] = ["All", "To do", "Waiting", "Drafts", "Closed"];
export const stageOf = (app: Application) => (app.is_draft ? "Draft" : app.application_stage);
export const dateKey = (date = new Date()) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
export const due = (a: Application) =>
  a.due_date ||
  (a.application_stage === "OA" && a.assessment_status !== "completed" ? a.assessment_deadline : "") ||
  "";
export function queueOf(a: Application): Queue {
  if (a.is_draft) return "Drafts";
  if (["Rejected", "Declined", "Offer"].includes(a.application_stage)) return "Closed";
  if (
    a.next_action?.trim() ||
    due(a) ||
    a.application_stage === "Interview" ||
    (a.application_stage === "OA" && a.assessment_status !== "completed") ||
    a.reference_status === "required"
  )
    return "To do";
  return "Waiting";
}
export function actionOf(a: Application) {
  if (queueOf(a) === "Closed") return "Closed";
  if (a.next_action?.trim()) return a.next_action;
  if (a.is_draft) return "Prepare application";
  if (a.application_stage === "OA")
    return a.assessment_status === "completed"
      ? "Awaiting result"
      : a.assessment_status === "unknown" || !a.assessment_status
        ? "Check assessment"
        : "Complete assessment";
  if (a.application_stage === "Interview") return "Prepare interview";
  if (a.reference_status === "required") return "Send reference";
  return due(a) ? "Follow up" : "Awaiting reply";
}
export const normalizeSearch = (s: string) =>
  s
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export const matches = (query: string, fields: (string | undefined | null)[]) => {
  if (!query.trim()) return true;
  const haystack = normalizeSearch(fields.join(" "));
  return normalizeSearch(query)
    .split(/\s+/)
    .every((word) => haystack.includes(word));
};

// A company-level invitation is work to do, not another submitted application.
export function companyTasks(companies: Company[], query: string, stage: string) {
  return companies.flatMap((c) => {
    const status = c.unmatched_stage;
    if (status !== "OA" && status !== "Interview" && status !== "Offer") return [];
    const done = status === "OA" && !!c.unmatched_oa_completed;
    const action = status === "OA" ? (done ? "Awaiting result" : "Complete assessment")
      : status === "Interview" ? "Prepare interview" : "Review offer";
    if ((stage && stage !== status) ||
        !matches(query, [c.name, ...(c.aliases ?? []), status, "Role unknown", c.notes, action])) return [];
    return [{ c, a: null, v: undefined, action, bucket: done ? "Waiting" as const : "To do" as const }];
  });
}

export function webLink(url?: string) {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    return ["http:", "https:"].includes(parsed.protocol) ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}
