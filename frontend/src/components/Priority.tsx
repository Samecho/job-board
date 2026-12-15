import { useState } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { degreeLabels, termsOf } from "../lib/discovery";
import { accessLabels, statusLabels, type Preferences, type Ranked, type Status } from "../lib/priority";

export type Bucket = "queue" | Exclude<Status, "applied">;
const buckets: Record<Bucket, string> = {
  queue: "Queue", ready: "Ready", review: "Review", blocked: "On hold", excluded: "Not a fit",
};
export function inBucket(status: Status, bucket: Bucket) {
  return bucket === "queue" ? status === "ready" || status === "review" : status === bucket;
}

export function QueueOptions({ prefs, update, storageError }: {
  prefs: Preferences; update: (value: Partial<Preferences>) => void; storageError: boolean;
}) {
  return <details className="priority-settings">
    <summary><SlidersHorizontal size={15} /> Search preset
      <span>{degreeLabels[prefs.level]} · {accessLabels[prefs.access]} · From {prefs.available}
        {prefs.gradFrom && " · Grad " + prefs.gradFrom + (prefs.gradTo && prefs.gradFrom !== prefs.gradTo ? " to " + prefs.gradTo : "")}</span>
      <ChevronDown size={15} />
    </summary>
    <div className="priority-form">
      <label>Degree<select value={prefs.level} onChange={e => update({ level: e.target.value as Preferences["level"] })}>
        {Object.entries(degreeLabels).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>Work authorization<select value={prefs.access} onChange={e => update({ access: e.target.value as Preferences["access"] })}>
        {Object.entries(accessLabels).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      {(["available", "gradFrom", "gradTo"] as const).map((id, i) =>
        <label key={id}>{["Earliest start", "Graduation from", "Graduation to"][i]}
          <input type="month" value={prefs[id]} onChange={e => {
            if (id !== "available" || e.target.value) update({ [id]: e.target.value });
          }}/>
        </label>)}
    </div>
    {prefs.gradTo && prefs.gradFrom > prefs.gradTo && <p role="alert">Graduation range is reversed.</p>}
    <p>Saved only in this browser. These filters never answer application questions. Ready means no detected conflict, not verified eligibility.</p>
    <p>Priority within each group: pins, deadlines within two days, then score. Profile skills 30, tier 20, timing 20, work access 15, location 10, term 5. A model flag only asks for review.</p>
    {storageError && <p role="alert">Settings could not be saved. Changes last for this session.</p>}
  </details>;
}

export function QueueTabs({ items, bucket, select }: {
  items: Ranked[]; bucket: Bucket; select: (b: Bucket) => void;
}) {
  return <div className="priority-tabs" role="group" aria-label="Priority status">
    {(Object.keys(buckets) as Bucket[]).map(b => <button key={b} aria-pressed={bucket === b} onClick={() => select(b)}>
      {buckets[b]} <span>{items.filter(r => inBucket(r.status,b)).length.toLocaleString()}</span>
    </button>)}
  </div>;
}

export function Explanation({ row, mark }: {
  row: Ranked; mark: (value?: Ranked["mark"]) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const a = row.job.analysis;
  return <div className="priority-info">
    <button className="priority-why" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <span className={"priority-label is-" + row.status}>{statusLabels[row.status]}</span>
      <span>{row.mark === "pin" && "Pinned · "}{row.reasons.slice(0, 2).join(" · ") || "View details"}</span>
      <ChevronDown size={14}/>
    </button>
    {expanded && <div className="priority-detail">
      <p>{row.reasons.join(" · ")}</p>
      <p><b>Evidence:</b> {a?.source === "description" ? "Job description" : a?.source === "partial" ? "Short description" : "Title only"}
        {a?.via === "mirror" ? " (verified mirror)" : a?.via === "official" ? " (official page)" : ""}
        {" · "}{termsOf(row.job).join(" / ") || "No term"}
        {a?.termSource === "start" ? " (start)" : a?.termSource === "description" ? " (JD)" : a?.termSource === "title" ? " (title)" : ""}
        {a?.starts?.length ? " · " + a.starts.join(", ") : ""}
        {a?.graduation && " · Graduation: " + a.graduation.join(" to ")}
        {a?.posted && " · Posted " + a.posted}{a?.deadline && " · Due " + a.deadline}</p>
      <p><b>Sponsorship:</b> {a?.sponsorship === "no" ? "Restriction found" : a?.sponsorship === "yes" ? "Support mentioned"
        : a?.sponsorship === "check" ? "Check wording" : "Not specified"}</p>
      <p><b>In profile:</b> {row.matched.join(", ") || "No matching skills detected"}</p>
      {row.unconfirmed.length > 0 && <p><b>Other JD mentions:</b> {row.unconfirmed.join(", ")} (not necessarily required)</p>}
      <p><b>Score:</b> {Object.entries(row.points).map(([k,v]) => k + " " + v).join(" · ")}</p>
      {row.basis && <p>Tracker match: {row.basis}</p>}
      {row.resume && <p>{row.app?.assigned_resume_version_id ? "Attached" : "Last used here"}: resume #{row.resume} · check fit before reuse</p>}
      <div className="priority-controls">
        {(["pin","hold","skip"] as const).map((name,i) => <button key={name} aria-pressed={row.mark === name}
          onClick={() => mark(row.mark === name ? undefined : name)}>
          {row.mark === name ? "Undo " + name : ["Pin","Hold","Skip"][i]}
        </button>)}
      </div>
    </div>}
  </div>;
}
