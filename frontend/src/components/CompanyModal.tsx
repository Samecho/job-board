import { Dialog } from "./Dialog";
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { Company, CompanyUpdate } from "../types";

export function CompanyModal({
  company,
  onClose,
  onSave,
}: {
  company: Company;
  onClose: () => void;
  onSave: (data: CompanyUpdate) => Promise<void>;
}) {
  const [form, setForm] = useState<CompanyUpdate>({});
  const [saving, setSaving] = useState(false);
  useEffect(
    () =>
      setForm({
        notes: company.notes,
        link: company.link,
        main_locations: company.main_locations,
      }),
    [company],
  );

  const [error, setError] = useState("");
  const close = () => {
    if (saving) return;
    const dirty = (Object.keys(form) as (keyof CompanyUpdate)[]).some((key) => company[key] !== form[key]);
    if (!dirty || confirm("Discard unsaved company edits?")) onClose();
  };
  return (
    <Dialog label={"Edit " + company.name} close={close}>
      <form
        className="modal"
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={async (event) => {
          event.preventDefault();
          setSaving(true);
          try {
            await onSave(form);
            onClose();
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Could not save changes.");
          } finally {
            setSaving(false);
          }
        }}
      >
        <div className="modal-head">
          <div>
            <span className="eyebrow">Company tracker</span>
            <h2>Edit {company.name}</h2>
          </div>
          <button type="button" aria-label="Close" className="icon-button" onClick={close}>
            <X size={20} />
          </button>
        </div>
        <div className="form-grid">
          <label className="full">
            My locations
            <input
              value={form.main_locations || ""}
              onChange={(event) => setForm((current) => ({ ...current, main_locations: event.target.value }))}
              placeholder="Toronto, Vancouver, Remote"
            />
          </label>
          <label className="full">
            Useful link
            <input
              type="url"
              value={form.link || ""}
              onChange={(event) => setForm((current) => ({ ...current, link: event.target.value }))}
              placeholder="https://..."
            />
          </label>
          <label className="full">
            Notes
            <textarea
              rows={6}
              value={form.notes || ""}
              onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))}
            />
          </label>
        </div>
        {error && (
          <p role="alert" className="inline-error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="button ghost" onClick={close}>
            Cancel
          </button>
          <button className="button primary" disabled={saving}>
            {saving ? "Saving..." : "Save changes"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
