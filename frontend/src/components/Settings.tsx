import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { api, estimateResumeInput } from "../api/client";
import { downloadBlob } from "../lib/resumeFiles";
import type { AiProvider, AiSettings, GeneratedResume, ResumeProfileUpdate } from "../types";
import {
  OPENAI_MODELS,
  defaultEffort,
  modelInfo,
  priceLabel as basePriceLabel,
  scenarioCost as baseScenarioCost,
} from "../lib/aiModels";
import type { ReasoningEffort } from "../lib/aiModels";
import "../styles/settings.css";

const providerOptions: Array<{
  value: AiProvider;
  label: string;
  models: Array<{ value: string; label: string }>;
}> = [
  {
    value: "openai",
    label: "OpenAI",
    models: OPENAI_MODELS.map((model) => ({ value: model.id, label: basePriceLabel(model) })),
  },
  { value: "gemini", label: "Gemini", models: [{ value: "gemini-3.8-flash", label: "Gemini 3.8 Flash" }] },
  { value: "glm", label: "GLM", models: [{ value: "glm-5.3-flash", label: "GLM-5.3-Flash" }] },
];

function AiSettingsPanel({
  settings,
  profile,
  onSave,
  usageSamples,
}: {
  usageSamples: GeneratedResume[];
  settings: AiSettings;
  profile: ResumeProfileUpdate;
  onSave: () => Promise<void>;
}) {
  const estimatedInput = useMemo(() => estimateResumeInput(profile), [profile]);
  const priceLabel: typeof basePriceLabel = (model, effort, inputTokens) =>
    basePriceLabel(model, effort, inputTokens, usageSamples);
  const scenarioCost: typeof baseScenarioCost = (model, effort, inputTokens) =>
    baseScenarioCost(model, effort, inputTokens, usageSamples);
  const [form, setForm] = useState(settings);
  const [message, setMessage] = useState("");
  useEffect(() => setForm(settings), [settings.updated_at]);
  const models =
    providerOptions.find((option) => option.value === form.provider)?.models || providerOptions[0].models;
  const setProvider = (provider: AiProvider) => {
    const model =
      providerOptions.find((option) => option.value === provider)?.models[0].value || "gpt-5.6-sol";
    setForm((current) => ({
      ...current,
      provider,
      model,
      api_key: "",
      reasoning_effort: defaultEffort(model),
    }));
    setMessage("");
  };
  const save = async () => {
    try {
      await api.saveAiSettings(form);
      setMessage("Saved");
      await onSave();
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "Save failed");
    }
  };
  const remove = async () => {
    if (!confirm("Remove the stored key for " + settings.provider + " from this browser?")) return;
    try {
      setForm(await api.removeAiKey());
      setMessage("Key removed");
      await onSave();
    } catch {
      setMessage("Could not remove the key.");
    }
  };
  const [testing, setTesting] = useState(false);
  const test = async () => {
    setTesting(true);
    setMessage("Testing...");
    try {
      await api.testAiConnection(form);
      setMessage("Connection OK");
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "Test failed");
    } finally {
      setTesting(false);
    }
  };
  return (
    <section className="content-panel ai-settings">
      <div className="toolbar">
        <div>
          <span className="eyebrow">AI settings</span>
          <h2>Resume generation</h2>
          <p>
            Optional. Your key stays in this browser and is sent to the selected provider when used.
            Generation shares profile and job details with that provider.
          </p>
        </div>
      </div>
      <div className="profile-grid">
        <label>
          Provider
          <select value={form.provider} onChange={(event) => setProvider(event.target.value as AiProvider)}>
            {providerOptions.map((provider) => (
              <option key={provider.value} value={provider.value}>
                {provider.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Model
          <select
            value={form.model}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                model: event.target.value,
                reasoning_effort: defaultEffort(event.target.value),
              }))
            }
          >
            {!models.some((model) => model.value === form.model) && (
              <option value={form.model}>{form.model} (unsupported; choose a listed model)</option>
            )}
            {models.map((model) => (
              <option key={model.value} value={model.value}>
                {form.provider === "openai"
                  ? priceLabel(
                      modelInfo(model.value)!,
                      modelInfo(model.value)!.efforts.includes(form.reasoning_effort!)
                        ? form.reasoning_effort
                        : defaultEffort(model.value),
                      estimatedInput,
                    )
                  : model.label}
              </option>
            ))}
          </select>
        </label>
        {form.provider === "openai" && (
          <label>
            Reasoning
            <select
              value={form.reasoning_effort ?? defaultEffort(form.model)}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  reasoning_effort: event.target.value as ReasoningEffort,
                }))
              }
            >
              {modelInfo(form.model)?.efforts.map((effort) => (
                <option key={effort} value={effort}>
                  {effort} (est. ${scenarioCost(modelInfo(form.model)!, effort, estimatedInput).toFixed(4)})
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="ai-key-field">
          API Key
          <input
            type="password"
            value={form.api_key}
            onChange={(event) => setForm((current) => ({ ...current, api_key: event.target.value }))}
            autoComplete="off"
          />
        </label>
        <div className="resume-actions">
          <button className="button ghost" disabled={testing} onClick={test}>
            {testing ? "Testing…" : "Test Connection"}
          </button>
          <button className="button primary" disabled={testing} onClick={save}>
            Save
          </button>
          <button className="button ghost" disabled={testing || !settings.api_key} onClick={remove}>
            Remove Key
          </button>
        </div>
        {message && (
          <p
            role="status"
            className={
              /^(Saved|Key removed|Connection OK)/.test(message)
                ? "helper-text"
                : "inline-error ai-settings-message"
            }
          >
            {message}
          </p>
        )}
      </div>
    </section>
  );
}

export function Settings({
  settings,
  profile,
  resumes,
  count,
  refresh,
  generating,
}: {
  settings: AiSettings;
  profile: ResumeProfileUpdate;
  resumes: GeneratedResume[];
  count: number;
  refresh: () => Promise<void>;
  generating: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const backup = async (file?: File) => {
    setBusy(true);
    setError("");
    setMessage(file ? "Checking backup…" : "Preparing download…");
    try {
      if (!file) {
        downloadBlob(
          await api.exportBackup(),
          "InternRadar-backup-" + new Date().toISOString().slice(0, 10) + ".zip",
        );
        setMessage("Download started. Keep the ZIP in a safe place.");
        return;
      }
      const plan = await api.prepareBackup(file);
      if (
        !confirm(
          `Replace local data (${count} roles, ${resumes.length} resumes) with ${plan.applications} roles and ${plan.resumes} resumes? A safety copy will download first. Your AI key stays on this device.`,
        )
      ) {
        setMessage("Restore cancelled. Your data is unchanged.");
        return;
      }
      downloadBlob(await api.exportBackup(), "InternRadar-before-restore-" + Date.now() + ".zip");
      await plan.restore();
      await refresh();
      setMessage(`Restored ${plan.applications} roles and ${plan.resumes} resumes.`);
    } catch (reason) {
      setMessage("");
      setError(reason instanceof Error ? reason.message : "Backup failed.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="preferences">
      <section className="content-panel backup-panel">
        <span className="eyebrow">On this device</span>
        <h2>Backups</h2>
        <strong>
          {count} {count === 1 ? "role" : "roles"} · {resumes.length} resume{" "}
          {resumes.length === 1 ? "version" : "versions"}
        </strong>
        <p>
          Your data lives in this browser. Download a copy before clearing site data or switching devices. The
          ZIP includes your profile, company notes, applications, resumes and command history. API keys are
          excluded.
        </p>
        <div className="resume-actions">
          <button className="button primary" disabled={busy} onClick={() => backup()}>
            <Download size={16} /> Download backup
          </button>
          <button
            className="button ghost"
            disabled={busy || generating}
            onClick={() => input.current?.click()}
          >
            <Upload size={16} /> Restore from ZIP
          </button>
          <input
            ref={input}
            hidden
            type="file"
            accept=".zip"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void backup(file);
            }}
          />
        </div>
        {generating && <p>Wait for generation to finish before restoring.</p>}
        {message && <p role="status">{message}</p>}
        {error && <p role="alert">{error}</p>}
      </section>
      <AiSettingsPanel settings={settings} profile={profile} onSave={refresh} usageSamples={resumes} />
    </div>
  );
}
