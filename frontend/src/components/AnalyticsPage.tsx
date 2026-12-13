import { ChevronRight } from "lucide-react";
import type { Analytics, Application, ApplicationStage } from "../types";
import { APPLICATION_STAGES } from "../lib/applicationStages";
import { ApplicationSankey } from "./ApplicationSankey";
import "../styles/analytics.css";

const percent = (value: number, total: number) => (total ? ((100 * value) / total).toFixed(1) + "%" : "—");

export function AnalyticsPage({
  analytics: a,
  apps,
  show,
}: {
  analytics: Analytics;
  apps: Application[];
  show: (stage: ApplicationStage) => void;
}) {
  const total = a.total_applications;
  const reached = a.applications_reached_stage;
  const unknown = apps.filter(
    (app) =>
      !app.is_draft &&
      app.application_stage === "OA" &&
      (!app.assessment_status || app.assessment_status === "unknown"),
  ).length;
  const milestones = [
    ["Submitted", total, a.applied_count + " companies"],
    ["Reached OA", reached.OA, percent(reached.OA, total)],
    ["Interviewed", reached.Interview, percent(reached.Interview, total)],
    ["Offers", reached.Offer, percent(reached.Offer, total)],
  ] as const;
  return (
    <div className="insights">
      <div className="sheet milestones">
        {milestones.map(([label, value, detail]) => (
          <div key={label}>
            <span>{label}</span>
            <div>
              <strong>{value}</strong>
              <small>{detail}</small>
            </div>
          </div>
        ))}
      </div>
      <p className="insight-note">
        Percentages use all submitted roles. Recorded milestones count even after a later rejection. Drafts
        are excluded.
      </p>
      <div className="breakdown">
        <section className="sheet">
          <h2>Current stage</h2>
          <p>Choose a stage to see those applications.</p>
          <div className="stage-links">
            {APPLICATION_STAGES.map((stage) => (
              <button key={stage} onClick={() => show(stage)}>
                <span className="stage" data-stage={stage}>
                  {stage}
                </span>
                <strong>{a.applications_by_stage[stage]}</strong>
                <span>{percent(a.applications_by_stage[stage], total)}</span>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
        </section>
        <section className="sheet">
          <h2>Company coverage</h2>
          <p>
            Applied to {a.applied_count} of {a.total_companies} companies
          </p>
          <div className="coverage">
            {Object.entries(a.tier_counts).map(([tier, count]) => {
              const applied = a.applied_tier_counts[tier] || 0;
              return (
                <div key={tier}>
                  <span className={"tier tier-" + tier}>{tier}</span>
                  <div>
                    <i style={{ width: count ? percent(applied, count) : "0%" }} />
                  </div>
                  <span>
                    <strong>{applied}</strong> / {count}
                  </span>
                </div>
              );
            })}
          </div>
          <p>
            {a.saved_resume_count} resume versions across {a.companies_with_resumes} companies
          </p>
        </section>
      </div>
      <ApplicationSankey analytics={a} unknown={unknown} />
    </div>
  );
}
