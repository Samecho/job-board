import { useEffect, useRef, useState } from "react";
import type { ResumeProfile, ResumeProfileUpdate } from "../types";

// Keep an in-flight write alive through navigation. Never rehydrate the editor
// from the result of a previous keystroke.
export function useProfileDraft(profile: ResumeProfile, save: (data: ResumeProfileUpdate) => Promise<void>) {
  const [form, setForm] = useState<ResumeProfileUpdate>(() => {
    const { id, updated_at, ...draft } = profile;
    return draft;
  });
  const [status, setStatus] = useState("Saved on this device");
  const pending = useRef<ResumeProfileUpdate | null>(null);
  const active = useRef<Promise<void> | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const flush = async () => {
    window.clearTimeout(timer.current);
    if (active.current) return active.current;
    if (!pending.current) return;
    active.current = (async () => {
      while (pending.current) {
        const draft = pending.current;
        pending.current = null;
        try {
          await save(draft);
        } catch (error) {
          pending.current ??= draft;
          setStatus("Save failed. Retry");
          throw error;
        }
      }
      setStatus("Saved on this device");
    })().finally(() => {
      active.current = null;
    });
    return active.current;
  };
  const requestSave = () => {
    void flush().catch(() => {});
  };
  useEffect(() => {
    const leave = (event: BeforeUnloadEvent) => {
      if (!pending.current && !active.current) return;
      requestSave();
      event.preventDefault();
    };
    const hide = () => {
      if (document.hidden) requestSave();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("beforeunload", leave);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("beforeunload", leave);
      requestSave();
    };
  }, []);
  const change = (draft: ResumeProfileUpdate) => {
    setForm(draft);
    setStatus("Saving…");
    pending.current = draft;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(requestSave, 350);
  };
  return { form, change, status, flush, requestSave };
}
