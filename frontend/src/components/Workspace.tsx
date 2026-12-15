import { useEffect, useRef, useState } from "react";
import { Search, X, ChevronLeft, ChevronRight, Building2 } from "lucide-react";
import type { Application, Company } from "../types";
import { matches } from "../lib/tracker";
import { Dialog } from "./Dialog";
import { Logo } from "./Logo";

export type DraftSeed = Pick<Application, "job_title" | "location" | "job_url" | "requisition_id">;

export type OpenCompany = (
  company: Company,
  options?: { initialId?: number; startNew?: boolean; showResumes?: boolean; draft?: DraftSeed },
) => void;

export function SearchBox({
  value,
  change,
  placeholder,
  shortcut = true,
}: {
  value: string;
  change: (value: string) => void;
  placeholder: string;
  shortcut?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      if (
        event.key !== "/" ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        document.querySelector("dialog[open]")
      )
        return;
      if (
        event.target instanceof HTMLElement &&
        event.target.matches("input,textarea,select,[contenteditable]")
      )
        return;
      event.preventDefault();
      ref.current?.focus();
    };
    if (shortcut) document.addEventListener("keydown", focus);
    return () => document.removeEventListener("keydown", focus);
  }, [shortcut]);
  return (
    <div className="finder">
      <Search size={17} aria-hidden />
      <input
        ref={ref}
        placeholder={placeholder}
        aria-label={placeholder}
        value={value}
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value) {
            e.preventDefault();
            change("");
          }
        }}
      />
      {value ? (
        <button
          aria-label="Clear search"
          onClick={() => {
            change("");
            ref.current?.focus();
          }}
        >
          <X size={15} />
        </button>
      ) : (
        shortcut && <kbd>/</kbd>
      )}
    </div>
  );
}

export function CompanyLogo({ company }: { company: Company }) {
  return <Logo name={company.name} domain={company.domain} url={company.logo_url} size={34} />;
}

export function CompanyPicker({
  companies,
  open,
  close,
}: {
  companies: Company[];
  open: OpenCompany;
  close: () => void;
}) {
  const [query, setQuery] = useState("");
  const filtered = companies
    .filter((c) => matches(query, [c.name, ...(c.aliases ?? [])]))
    .sort((a, b) => Number(!!b.is_favourite) - Number(!!a.is_favourite));
  return (
    <Dialog close={close} label="Add application">
      <div className="picker">
        <div className="spread">
          <h2>Add application</h2>
          <button className="icon-button" aria-label="Close" onClick={close}>
            <X size={18} />
          </button>
        </div>
        <SearchBox value={query} change={setQuery} placeholder="Find a company" shortcut={false} />
        <div className="picker-list">
          {filtered.slice(0, 40).map((c) => (
            <button
              key={c.id}
              onClick={() => {
                close();
                open(c, { startNew: true });
              }}
            >
              <CompanyLogo company={c} />
              <span>{c.name}</span>
              <ChevronRight size={16} />
            </button>
          ))}
          {!filtered.length && <p>No companies match this name.</p>}
        </div>
      </div>
    </Dialog>
  );
}

export const pageSize = 30;
export function Pager({
  total,
  index,
  change,
}: {
  total: number;
  index: number;
  change: (n: number) => void;
}) {
  const last = Math.max(0, Math.ceil(total / pageSize) - 1);
  const jump = (n: number) => {
    change(n);
    window.scrollTo({ top: 0 });
  };
  return (
    <div className="pager">
      <span aria-live="polite">
        {total ? index * pageSize + 1 : 0}–{Math.min(total, (index + 1) * pageSize)} of {total}
      </span>
      {last > 0 && (
        <div>
          <button
            className="icon-button"
            aria-label="Previous page"
            disabled={!index}
            onClick={() => jump(index - 1)}
          >
            <ChevronLeft size={17} />
          </button>
          <select aria-label="Page" value={index} onChange={(e) => jump(Number(e.target.value))}>
            {Array.from({ length: last + 1 }, (_, n) => (
              <option key={n} value={n}>
                Page {n + 1}
              </option>
            ))}
          </select>
          <button
            className="icon-button"
            aria-label="Next page"
            disabled={index >= last}
            onClick={() => jump(index + 1)}
          >
            <ChevronRight size={17} />
          </button>
        </div>
      )}
    </div>
  );
}
export function NoResults({ clear }: { clear: () => void }) {
  return (
    <div className="blank">
      <Building2 size={26} />
      <h3>No matches</h3>
      <button className="button ghost" onClick={clear}>
        Clear filters
      </button>
    </div>
  );
}
