import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { Applications, allRoles, type ApplicationFilter } from "./Applications";
import type { Company } from "../types";

const company = {
  id: 1, name: "Example", aliases: ["EX"], notes: "Engineer invitation", unmatched_stage: "OA",
  unmatched_updated_at: "2026-01-01", application_count: 2, domain: "example.org",
} as Company;

function view(filter: Partial<ApplicationFilter>, companies = [company]) {
  return renderToStaticMarkup(
    <Applications apps={[]} resumes={[]} companies={companies} filter={{ ...allRoles, ...filter }}
      setFilter={vi.fn()} add={vi.fn()} open={vi.fn()} refresh={vi.fn()} />,
  );
}

it("shows a searchable unmatched invitation in All and To do even without visible roles", () => {
  expect(view({})).toContain("Role unknown");
  const todo = view({ queue: "To do", stage: "OA", query: "EX engineer" });
  expect(todo).toContain("Complete OA for Example");
  expect(todo).toContain("To do<span>1</span>");
  expect(todo).not.toContain("Manage resumes");
  expect(view({ stage: "Interview" })).not.toContain("Role unknown");
  expect(view({ queue: "Waiting" })).not.toContain("Role unknown");
  expect(view({ queue: "Waiting" }, [{ ...company, unmatched_oa_completed: true }])).toContain("Reopen OA for Example");
});

it("includes pending interviews and offers but not rejections, declines or cleared updates", () => {
  const stages: Company["unmatched_stage"][] = ["Interview", "Offer", "Rejected", "Declined", null];
  const html = view({ queue: "To do" }, stages.map((unmatched_stage, id) => ({ ...company, unmatched_stage, id })));
  expect(html).toContain("Prepare interview");
  expect(html).toContain("Review offer");
  expect(html).toContain("To do<span>2</span>");
});
