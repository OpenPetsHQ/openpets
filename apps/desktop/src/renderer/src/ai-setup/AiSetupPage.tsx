import React, { useEffect, useId, useRef, useState } from "react";
import {
  IconAlertCircle,
  IconCheck,
  IconCode,
  IconCopy,
  IconFileText,
  IconPaw,
  IconPuzzle,
  IconSettings,
  IconSparkles,
  IconTerminal2,
  IconTool,
  IconTrash,
  IconWand,
} from "@tabler/icons-react";

import type {
  AgentProvisioningActivityItem,
  AiSetupCliInfo,
  AiSetupPreset,
  AiSetupSnapshot,
} from "../../../agent-provisioning-service.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n";
import { PageHeader, PageNotice, SettingsGroup } from "../shell/page-kit.js";
import "./ai-setup-page.css";

export type AiSetupPageApi = {
  getAiSetupSnapshot(): Promise<AiSetupSnapshot>;
  getAiSetupPrompt(options?: { readonly preset?: AiSetupPreset; readonly customNote?: string }): Promise<{
    readonly preset: AiSetupPreset;
    readonly prompt: string;
    readonly cli: AiSetupCliInfo;
  }>;
  getAiSetupSkill(): Promise<{ readonly skillMarkdown: string; readonly cli: AiSetupCliInfo }>;
  clearAiSetupActivity(): Promise<AiSetupSnapshot>;
  onAiSetupActivity?(callback: (items: readonly AgentProvisioningActivityItem[]) => void): () => void;
};

type PresetOption = {
  readonly id: AiSetupPreset;
  readonly labelKey: string;
  readonly descKey: string;
  readonly icon: React.ReactNode;
};

const presetOptions: readonly PresetOption[] = [
  { id: "setup", labelKey: "cc.aiSetup.preset.setup.label", descKey: "cc.aiSetup.preset.setup.desc", icon: <IconWand size={15} /> },
  { id: "tune", labelKey: "cc.aiSetup.preset.tune.label", descKey: "cc.aiSetup.preset.tune.desc", icon: <IconSettings size={15} /> },
  { id: "plugins", labelKey: "cc.aiSetup.preset.plugins.label", descKey: "cc.aiSetup.preset.plugins.desc", icon: <IconPuzzle size={15} /> },
  { id: "custom-plugin", labelKey: "cc.aiSetup.preset.customPlugin.label", descKey: "cc.aiSetup.preset.customPlugin.desc", icon: <IconCode size={15} /> },
  { id: "troubleshoot", labelKey: "cc.aiSetup.preset.troubleshoot.label", descKey: "cc.aiSetup.preset.troubleshoot.desc", icon: <IconTool size={15} /> },
];

type CopyKind = "prompt" | "skill";
type CopyState = {
  readonly kind: CopyKind | null;
  readonly outcome: "copied" | "failed" | null;
  readonly statusMessage: string;
};

function formatTime(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return "";
  }
}

export function AiSetupPage({ api }: { readonly api: AiSetupPageApi }) {
  const { t } = useI18n();
  const noteInputId = useId();
  const [snapshot, setSnapshot] = useState<AiSetupSnapshot | null>(null);
  const [preset, setPreset] = useState<AiSetupPreset>("setup");
  const [customNote, setCustomNote] = useState("");
  const [promptText, setPromptText] = useState("");
  const [error, setError] = useState("");
  const [copyState, setCopyState] = useState<CopyState>({ kind: null, outcome: null, statusMessage: "" });
  const copyTimerRef = useRef<number | null>(null);
  const lastAnnouncementRef = useRef("");

  useEffect(() => {
    let cancelled = false;
    void api.getAiSetupSnapshot()
      .then((next) => {
        if (!cancelled) setSnapshot(next);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    const unsubscribe = api.onAiSetupActivity?.((items) => {
      setSnapshot((current) => (current ? { ...current, activity: items } : current));
    });
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [api]);

  useEffect(() => {
    let cancelled = false;
    const delayMs = customNote.length > 0 ? 120 : 0;
    const timer = window.setTimeout(() => {
      void api.getAiSetupPrompt({ preset, customNote })
        .then((result) => {
          if (!cancelled) {
            setPromptText(result.prompt);
            setSnapshot((current) => (current ? { ...current, cli: result.cli } : { cli: result.cli, activity: [] }));
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) setError(err instanceof Error ? err.message : String(err));
        });
    }, delayMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [api, preset, customNote]);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
  }, []);

  function announceCopy(kind: CopyKind, ok: boolean): void {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    const base = ok
      ? kind === "prompt"
        ? t("cc.aiSetup.copiedPrompt")
        : t("cc.aiSetup.copiedSkill")
      : t("cc.aiSetup.copyFailed");
    // VoiceOver skips identical consecutive status messages; vary invisibly on repeat.
    const nextMessage = base === lastAnnouncementRef.current ? `${base}\u00A0` : base;
    lastAnnouncementRef.current = nextMessage;
    setCopyState({
      kind,
      outcome: ok ? "copied" : "failed",
      statusMessage: nextMessage,
    });
    copyTimerRef.current = window.setTimeout(() => {
      setCopyState({ kind: null, outcome: null, statusMessage: "" });
      copyTimerRef.current = null;
    }, 2400);
  }

  async function writeClipboard(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  async function handleCopyPrompt(): Promise<void> {
    setError("");
    try {
      const latest = await api.getAiSetupPrompt({ preset, customNote });
      setPromptText(latest.prompt);
      const ok = await writeClipboard(latest.prompt);
      announceCopy("prompt", ok);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      announceCopy("prompt", false);
    }
  }

  async function handleCopySkill(): Promise<void> {
    setError("");
    try {
      const result = await api.getAiSetupSkill();
      const ok = await writeClipboard(result.skillMarkdown);
      announceCopy("skill", ok);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      announceCopy("skill", false);
    }
  }

  async function handleClearActivity(): Promise<void> {
    setError("");
    try {
      const next = await api.clearAiSetupActivity();
      setSnapshot(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const cli = snapshot?.cli ?? null;
  const activity = snapshot?.activity ?? [];
  const activePreset = presetOptions.find((option) => option.id === preset) ?? presetOptions[0]!;
  const cliModeLabel = cli
    ? cli.mode === "global"
      ? t("cc.aiSetup.cliReady.global")
      : cli.mode === "bundled"
        ? t("cc.aiSetup.cliReady.bundled")
        : t("cc.aiSetup.cliReady.npx")
    : t("cc.aiSetup.cliChecking");

  return (
    <div className="cc-page">
      <PageHeader
        title={t("cc.aiSetup.title")}
        description={t("cc.aiSetup.description")}
        art="ai-setup"
      />

      {error && <PageNotice tone="error">{error}</PageNotice>}

      {cli && !cli.nodeAvailable && (
        <PageNotice tone="warning">{t("cc.aiSetup.nodeMissing")}</PageNotice>
      )}

      <SettingsGroup
        title={t("cc.aiSetup.promptCard.title")}
        description={t("cc.aiSetup.promptCard.description")}
      >
        <div className="ai-setup-composer">
          <div className="ai-setup-presets" role="group" aria-label={t("cc.aiSetup.presetsLabel")}>
            {presetOptions.map((option) => {
              const selected = option.id === preset;
              return (
                <button
                  key={option.id}
                  type="button"
                  className={`ai-setup-preset-chip ${selected ? "active" : ""}`}
                  aria-pressed={selected}
                  onClick={() => setPreset(option.id)}
                >
                  <span className="ai-setup-preset-icon" aria-hidden="true">{option.icon}</span>
                  <span>{t(option.labelKey)}</span>
                </button>
              );
            })}
          </div>

          <p className="ai-setup-preset-desc">{t(activePreset.descKey)}</p>

          <div className="ai-setup-note-row">
            <label htmlFor={noteInputId} className="ai-setup-note-label">
              {t("cc.aiSetup.noteLabel")}
            </label>
            <input
              id={noteInputId}
              type="text"
              className="ai-setup-note-input"
              value={customNote}
              onChange={(event) => setCustomNote(event.target.value)}
              placeholder={t("cc.aiSetup.notePlaceholder")}
            />
          </div>

          <div className="ai-setup-actions-bar">
            <div className="ai-setup-actions-buttons">
              <Button
                variant="primary"
                icon={copyState.kind === "prompt" && copyState.outcome === "copied" ? <IconCheck size={16} /> : <IconCopy size={16} />}
                onClick={() => void handleCopyPrompt()}
              >
                {copyState.kind === "prompt" && copyState.outcome === "copied"
                  ? t("cc.aiSetup.copied")
                  : t("cc.aiSetup.copyPrompt")}
              </Button>

              <Button
                variant="secondary"
                icon={copyState.kind === "skill" && copyState.outcome === "copied" ? <IconCheck size={16} /> : <IconFileText size={16} />}
                onClick={() => void handleCopySkill()}
              >
                {copyState.kind === "skill" && copyState.outcome === "copied"
                  ? t("cc.aiSetup.copied")
                  : t("cc.aiSetup.copySkill")}
              </Button>

              <span
                className={`ai-setup-copy-status ${copyState.statusMessage ? "visible" : ""} ${copyState.outcome === "failed" ? "failed" : ""}`}
                role="status"
              >
                {copyState.statusMessage}
              </span>
            </div>

            <span className={`ai-setup-cli-badge ${cli && !cli.nodeAvailable ? "warn" : "ready"}`}>
              <IconTerminal2 size={14} aria-hidden="true" />
              <span>{cliModeLabel}</span>
            </span>
          </div>

          <details className="ai-setup-preview">
            <summary className="ai-setup-preview-summary">
              {t("cc.aiSetup.previewPrompt")}
            </summary>
            <div className="ai-setup-preview-body">
              <pre className="ai-setup-preview-code"><code>{promptText}</code></pre>
            </div>
          </details>
        </div>
      </SettingsGroup>

      <SettingsGroup
        title={t("cc.aiSetup.activity.title")}
        description={t("cc.aiSetup.activity.description")}
        actions={activity.length > 0 ? (
          <Button
            variant="secondary"
            size="compact"
            icon={<IconTrash size={14} />}
            onClick={() => void handleClearActivity()}
          >
            {t("cc.aiSetup.activity.clear")}
          </Button>
        ) : undefined}
      >
        {activity.length === 0 ? (
          <ol className="ai-setup-steps">
            <li>
              <span className="ai-setup-step-num">1</span>
              <span>{t("cc.aiSetup.step1")}</span>
            </li>
            <li>
              <span className="ai-setup-step-num">2</span>
              <span>{t("cc.aiSetup.step2")}</span>
            </li>
            <li>
              <span className="ai-setup-step-num">3</span>
              <span>{t("cc.aiSetup.step3")}</span>
            </li>
          </ol>
        ) : (
          <ul className="ai-setup-activity-list">
            {activity.map((item) => (
              <li key={item.id} className={`ai-setup-activity-item ${item.ok ? "ok" : "err"}`}>
                <span className="ai-setup-activity-icon" aria-hidden="true">
                  {item.ok ? <IconCheck size={14} /> : <IconAlertCircle size={14} />}
                </span>
                <div className="ai-setup-activity-copy">
                  <span className="ai-setup-activity-summary">{item.summary}</span>
                  {item.error && <span className="ai-setup-activity-error">{item.error}</span>}
                </div>
                <span className="ai-setup-activity-time">{formatTime(item.timestamp)}</span>
              </li>
            ))}
          </ul>
        )}
      </SettingsGroup>

      <SettingsGroup title={t("cc.aiSetup.capabilities.title")}>
        <div className="ai-setup-capabilities-grid">
          <div className="ai-setup-capability">
            <span className="ai-setup-capability-icon" aria-hidden="true"><IconPaw size={16} /></span>
            <div>
              <strong>{t("cc.aiSetup.cap.pets.title")}</strong>
              <p>{t("cc.aiSetup.cap.pets.desc")}</p>
            </div>
          </div>
          <div className="ai-setup-capability">
            <span className="ai-setup-capability-icon" aria-hidden="true"><IconPuzzle size={16} /></span>
            <div>
              <strong>{t("cc.aiSetup.cap.plugins.title")}</strong>
              <p>{t("cc.aiSetup.cap.plugins.desc")}</p>
            </div>
          </div>
          <div className="ai-setup-capability">
            <span className="ai-setup-capability-icon" aria-hidden="true"><IconSettings size={16} /></span>
            <div>
              <strong>{t("cc.aiSetup.cap.settings.title")}</strong>
              <p>{t("cc.aiSetup.cap.settings.desc")}</p>
            </div>
          </div>
          <div className="ai-setup-capability">
            <span className="ai-setup-capability-icon" aria-hidden="true"><IconSparkles size={16} /></span>
            <div>
              <strong>{t("cc.aiSetup.cap.extend.title")}</strong>
              <p>{t("cc.aiSetup.cap.extend.desc")}</p>
            </div>
          </div>
        </div>
      </SettingsGroup>
    </div>
  );
}
