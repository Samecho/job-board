import { useEffect, useRef, useState, useMemo } from "react";
import {
  ExternalLink,
  FileText,
  LayoutGrid,
  List,
  NotebookPen,
  Plus,
  SlidersHorizontal,
  Star,
} from "lucide-react";
import { matchesLocationFilter, getSoftwareHiringLocations } from "../lib/locationFilter";
import { internHiringStatus } from "../lib/internHiring";
import { APPLICATION_STAGES } from "../lib/applicationStages";
import { matches, stageOf, webLink } from "../lib/tracker";
import type { Application, Company, CompanyUpdate } from "../types";
import { CompanyLogo, NoResults, Pager, pageSize, SearchBox, type OpenCompany } from "./Workspace";

function InternBadge({ company }: { company: Company }) {
  const hiring = internHiringStatus(company);
  if (hiring === "unverified") return null;
  const title =
    hiring === "regular"
      ? "Recurring internship or co-op program"
      : "Internship hiring documented; frequency unknown";
  return company.internship_evidence ? (
    <a
      className="intern-badge"
      href={company.internship_evidence}
      target="_blank"
      rel="noreferrer"
      title={title}
    >
      {hiring === "regular" ? "Program" : "Past hiring"}
    </a>
  ) : (
    <span className="intern-badge" title={title}>
      {hiring === "regular" ? "Program" : "Past hiring"}
    </span>
  );
}

function MultiFilter({
  label,
  options,
  selected,
  onChange,
}: {
  label: string;
  options: string[];
  selected: string[];
  onChange: (values: string[]) => void;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (menu.current && event.target instanceof Node && !menu.current.contains(event.target))
        menu.current.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);
  return (
    <details
      ref={menu}
      className="multi-filter"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.currentTarget.open = false;
          event.currentTarget.querySelector("summary")?.focus();
        }
      }}
    >
      <summary title={selected.join(", ")}>
        {selected.length ? label + " (" + selected.length + ")" : "All " + label.toLowerCase()}
      </summary>
      <div className="multi-filter-options" role="group" aria-label={label}>
        <button type="button" onClick={() => onChange([])}>
          All {label.toLowerCase()}
        </button>
        {options.map((option) => (
          <label key={option}>
            <input
              type="checkbox"
              checked={selected.includes(option)}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? options.filter((value) => value === option || selected.includes(value))
                    : selected.filter((value) => value !== option),
                )
              }
            />
            <span>{option}</span>
          </label>
        ))}
      </div>
    </details>
  );
}

const defaults = {
  search: "",
  location: "",
  status: "",
  tiers: [] as string[],
  stages: [] as string[],
  categories: [] as string[],
  hiring: "",
  favourites: false,
  cards: false,
  sort: "tier",
  reverse: false,
  page: 0,
  includeUnknown: false,
};
type Filters = typeof defaults;
const tiers = ["S+", "S", "A+", "A", "B+", "B", "C", "D"];
function readFilters(): Filters {
  try {
    return { ...defaults, ...JSON.parse(sessionStorage.getItem("ir.companies") || "{}") };
  } catch {
    return defaults;
  }
}
export function Companies({
  companies,
  apps,
  open,
  edit,
  update,
}: {
  companies: Company[];
  apps: Application[];
  open: OpenCompany;
  edit: (c: Company) => void;
  update: (c: Company, data: CompanyUpdate) => Promise<void>;
}) {
  const [f, set] = useState(readFilters);
  const [more, toggle] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const patch = (v: Partial<Filters>) => set((prev) => ({ ...prev, page: 0, ...v }));
  useEffect(() => {
    try {
      sessionStorage.setItem("ir.companies", JSON.stringify(f));
    } catch {
      /* Browser storage disabled */
    }
  }, [f]);
  const categories = useMemo(() => [...new Set(companies.map((c) => c.category))].sort(), [companies]);
  const roles = useMemo(() => {
    const byId = new Map<number, Application[]>();
    for (const a of apps) {
      if (!byId.has(a.company_id)) byId.set(a.company_id, []);
      byId.get(a.company_id)!.push(a);
    }
    return byId;
  }, [apps]);
  const rows = companies
    .filter((c) => {
      const records = roles.get(c.id) ?? [];
      if (
        (f.favourites && !c.is_favourite) ||
        (f.status && c.status !== f.status) ||
        (f.tiers.length && !f.tiers.includes(c.tier)) ||
        (f.hiring && internHiringStatus(c) !== f.hiring) ||
        (f.categories.length && !f.categories.includes(c.category)) ||
        (f.stages.length &&
          !(c.unmatched_stage && f.stages.includes(c.unmatched_stage)) &&
          !records.some((a) => f.stages.includes(stageOf(a))))
      )
        return false;
      if (
        f.location.trim() &&
        !matchesLocationFilter(c, f.location) &&
        !matches(f.location, [c.main_locations]) &&
        !(f.includeUnknown && !c.main_locations && !getSoftwareHiringLocations(c).length)
      )
        return false;
      return (
        !f.search.trim() ||
        matches(f.search, [
          c.name,
          c.category,
          ...(c.aliases || []),
          c.notes,
          c.main_locations,
          ...records.flatMap((a) => [a.job_title, a.requisition_id, a.notes]),
        ]) ||
        matchesLocationFilter(c, f.search)
      );
    })
    .sort(
      (a, b) =>
        (f.reverse ? -1 : 1) *
        ((f.sort === "tier" ? tiers.indexOf(a.tier) - tiers.indexOf(b.tier) : 0) ||
          a.name.localeCompare(b.name)),
    );
  const index = Math.min(f.page, Math.max(0, Math.ceil(rows.length / pageSize) - 1));
  const extra = [...f.categories, ...f.stages, ...f.tiers, f.hiring].filter(Boolean).length;
  const filtered = !!(extra || f.status || f.favourites || f.location || f.search);
  const reset = () => set({ ...defaults, cards: f.cards });
  const favourite = async (c: Company) => {
    setSaving(true);
    setError("");
    try {
      await update(c, { is_favourite: !c.is_favourite });
    } catch {
      setError("Could not save favourite. Try again.");
    } finally {
      setSaving(false);
    }
  };
  const sort = (key: string) => patch({ sort: key, reverse: key === f.sort && !f.reverse });
  return (
    <section className="sheet directory">
      <div className="tools">
        <SearchBox
          value={f.search}
          change={(search) => patch({ search })}
          placeholder="Search companies, roles, notes…"
        />
        <input
          className="city"
          value={f.location}
          list="ir-cities"
          aria-label="Filter by SWE hiring location"
          placeholder="Location"
          onChange={(e) => patch({ location: e.target.value })}
        />
        <datalist id="ir-cities">
          {["Canada", "Toronto", "Vancouver", "Montreal", "Calgary", "Ottawa", "United States"].map((v) => (
            <option value={v} key={v} />
          ))}
        </datalist>
        <select
          aria-label="Application status"
          value={f.status}
          onChange={(e) => patch({ status: e.target.value })}
        >
          <option value="">All statuses</option>
          <option>Applied</option>
          <option>Not Applied</option>
        </select>
        <button className="button ghost" aria-expanded={more} onClick={() => toggle(!more)}>
          <SlidersHorizontal size={15} />
          Filters {extra > 0 && "(" + extra + ")"}
        </button>
      </div>
      {more && (
        <div className="filter-drawer filters">
          <MultiFilter
            label="Tiers"
            options={tiers}
            selected={f.tiers}
            onChange={(tiers) => patch({ tiers })}
          />
          <MultiFilter
            label="Stages"
            options={["Draft", ...APPLICATION_STAGES]}
            selected={f.stages}
            onChange={(stages) => patch({ stages })}
          />
          <MultiFilter
            label="Categories"
            options={categories}
            selected={f.categories}
            onChange={(categories) => patch({ categories })}
          />
          <select
            aria-label="Internship history"
            value={f.hiring}
            onChange={(e) => patch({ hiring: e.target.value })}
          >
            <option value="">All intern hiring</option>
            <option value="regular">Regular programs</option>
            <option value="documented">Documented hiring</option>
            <option value="unverified">Unverified</option>
          </select>
        </div>
      )}
      {f.location.trim() && (
        <label className="location-choice">
          <input
            type="checkbox"
            checked={f.includeUnknown}
            onChange={(e) => patch({ includeUnknown: e.target.checked })}
          />
          Include companies without a recorded location
        </label>
      )}
      <div className="catalog-options spread">
        <div>
          <button
            className="fav-filter"
            aria-pressed={f.favourites}
            onClick={() => patch({ favourites: !f.favourites })}
          >
            <Star size={16} fill={f.favourites ? "currentColor" : "none"} /> Favourites only
          </button>
          <span aria-live="polite">
            {rows.length} {rows.length === 1 ? "company" : "companies"}
          </span>
          {filtered && (
            <button className="text-link" onClick={reset}>
              Clear filters
            </button>
          )}
        </div>
        <div>
          <button aria-label="Sort by tier" onClick={() => sort("tier")}>
            Tier {f.sort === "tier" && (f.reverse ? "↓" : "↑")}
          </button>
          <button aria-label="Sort by company" onClick={() => sort("name")}>
            Name {f.sort === "name" && (f.reverse ? "↓" : "↑")}
          </button>
          <button
            className="icon-button"
            aria-label="Table"
            aria-pressed={!f.cards}
            onClick={() => patch({ cards: false })}
          >
            <List size={16} />
          </button>
          <button
            className="icon-button"
            aria-label="Cards"
            aria-pressed={f.cards}
            onClick={() => patch({ cards: true })}
          >
            <LayoutGrid size={16} />
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="inline-error">
          {error}
        </p>
      )}
      {!rows.length ? (
        <NoResults clear={reset} />
      ) : (
        <>
          <div className={f.cards ? "catalog-cards" : "catalog-list"}>
            {!f.cards && (
              <div className="catalog-row columns">
                <span>Tier</span>
                <span>Company</span>
                <span>Locations</span>
                <span>Applications</span>
                <span>Actions</span>
              </div>
            )}
            {rows.slice(index * pageSize, (index + 1) * pageSize).map((c) => {
              const records = roles.get(c.id) ?? [];
              const locations = getSoftwareHiringLocations(c);
              const href = webLink(c.link);
              const stages = [...new Set(records.map(stageOf))];
              return (
                <article key={c.id} className="catalog-row data-row">
                  <span className={"tier tier-" + c.tier}>{c.tier}</span>
                  <div className="company-name">
                    <button className="identity" onClick={() => open(c)}>
                      <CompanyLogo company={c} />
                      <span>
                        <strong>{c.name}</strong>
                        <small>{c.category}</small>
                      </span>
                    </button>
                    <button
                      className="star"
                      aria-label={(c.is_favourite ? "Unfavourite " : "Favourite ") + c.name}
                      aria-pressed={!!c.is_favourite}
                      disabled={saving}
                      onClick={() => favourite(c)}
                    >
                      <Star size={16} fill={c.is_favourite ? "currentColor" : "none"} />
                    </button>
                    <InternBadge company={c} />
                  </div>
                  <div className="cities">
                    {locations.map((site) => (
                      <a
                        key={site.city + site.country}
                        target="_blank"
                        rel="noreferrer"
                        href={site.source}
                        title={site.description}
                      >
                        {site.city}
                      </a>
                    ))}
                    {c.main_locations && (
                      <span title="Additional locations from the catalog or your notes">
                        Other · {c.main_locations}
                      </span>
                    )}
                    {!locations.length && !c.main_locations && <span>Unverified</span>}
                  </div>
                  <button className="role-total" onClick={() => open(c, { startNew: !records.length })}>
                    {records.length ? (
                      <>
                        <b>
                          {records.length} {records.length === 1 ? "role" : "roles"}
                        </b>
                        <small>{stages.join(" · ")}</small>
                      </>
                    ) : (
                      <span>
                        <Plus size={14} /> Add role
                      </span>
                    )}
                    {c.unmatched_stage && <small>{c.unmatched_stage} · Role unknown</small>}
                  </button>
                  <div className="row-actions">
                    {href && (
                      <a
                        href={href}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={"Careers at " + c.name}
                        title="Open careers"
                      >
                        <ExternalLink size={16} />
                      </a>
                    )}
                    <button
                      className={c.notes ? "assigned" : ""}
                      aria-label={"Edit " + c.name}
                      title={c.notes || "Edit notes, locations and link"}
                      onClick={() => edit(c)}
                    >
                      <NotebookPen size={16} />
                    </button>
                    <button
                      className={c.resume_count ? "assigned" : ""}
                      aria-label={"Resumes for " + c.name}
                      title="Resumes"
                      onClick={() => open(c, { showResumes: true })}
                    >
                      <FileText size={16} />
                      {c.resume_count > 0 && c.resume_count}
                    </button>
                  </div>
                  {c.notes && (
                    <button className="catalog-note" title={c.notes} onClick={() => edit(c)}>
                      {c.notes}
                    </button>
                  )}
                </article>
              );
            })}
          </div>
          <Pager total={rows.length} index={index} change={(page) => patch({ page })} />
        </>
      )}
    </section>
  );
}
