import type { Analytics } from "../types";
import { layoutApplicationSankey, SANKEY_COLORS, SANKEY_NODE_WIDTH } from "../lib/applicationSankey";

export function ApplicationSankey({ analytics, unknown = 0 }: { analytics: Analytics; unknown?: number }) {
  const total = analytics.total_applications;
  const unmatched = analytics.unmatched_application_updates ?? [];
  const { nodes, flows, width, height } = layoutApplicationSankey(analytics);
  return (
    <section className="panel application-sankey">
      <div className="panel-head">
        <h2>Application flow</h2>
      </div>
      {unknown > 0 && (
        <p>
          “Not completed” includes {unknown} online assessment{unknown === 1 ? "" : "s"} with unknown
          completion status.
        </p>
      )}
      {total ? (
        <div className="sankey-scroll" role="region" aria-label="Application flow chart" tabIndex={0}>
          <svg
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label={`Application journeys. ${nodes.map((node) => `${node.label} ${node.count}`).join(", ")}`}
          >
            <desc>
              OA and Interview include applications that later ended. Completed OAs awaiting a result merge
              into Pending; completion does not mean passed. Not completed includes active OAs without
              recorded completion, including unknown completion status. Missing references and incomplete
              assessments are not employer rejections. Rejected and Declined merge incoming paths into
              separate outcomes. Unrecorded earlier stages are not assumed.
            </desc>
            {flows.map((flow) => (
              <path
                key={`${flow.source}:${flow.target}`}
                d={flow.path}
                fill={SANKEY_COLORS[flow.target]}
                opacity={flow.target === "Pending" ? "0.42" : "0.48"}
              >
                <title>{`${flow.source} to ${flow.target}: ${flow.count} applications`}</title>
              </path>
            ))}
            {nodes.map((node) => (
              <g key={node.stage} data-stage={node.stage} data-count={node.count}>
                <rect
                  x={node.x}
                  y={node.y}
                  width={SANKEY_NODE_WIDTH}
                  height={Math.max(node.height, 2)}
                  fill={SANKEY_COLORS[node.stage]}
                >
                  <title>{`${node.label}: ${node.count}`}</title>
                </rect>
                <text x={node.labelX} y={node.labelY} textAnchor={node.anchor as "start" | "middle" | "end"}>
                  <tspan className="sankey-stage" x={node.labelX}>
                    {node.label}
                  </tspan>
                  <tspan className="sankey-count" x={node.labelX} dy="17">
                    {node.count}
                  </tspan>
                </text>
              </g>
            ))}
          </svg>
        </div>
      ) : (
        <p>No applications yet.</p>
      )}
      {total > 0 && (
        <details>
          <summary>View flow as a list</summary>
          <ul>
            {analytics.application_flows.map((flow) => (
              <li key={flow.source + flow.target}>
                {flow.source} → {flow.target} · <strong>{flow.count}</strong>
              </li>
            ))}
          </ul>
        </details>
      )}
      {unmatched.length > 0 && (
        <section
          className="unmatched-application-updates"
          aria-labelledby="unmatched-application-updates-title"
        >
          <h3 id="unmatched-application-updates-title">
            Recruitment updates with unknown roles ({unmatched.length})
          </h3>
          <p>These company-level updates are not counted in the application flow until matched to a role.</p>
          <ul>
            {unmatched.map((item) => (
              <li key={item.company_id}>
                <strong>{item.company_name}</strong>
                <span>{item.stage}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!!analytics.application_followups?.length && (
        <details>
          <summary>Assessment and reference details</summary>
          <ul>
            {analytics.application_followups.map((item) => (
              <li key={item.id}>
                <strong>{item.company_name}</strong> · {item.detail} · {item.job_title}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
