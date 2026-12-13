import React, { useEffect, useRef, useState } from "react";
import {
  IconAlertCircle,
  IconCheck,
  IconCopy,
  IconFileText,
  IconPaw,
  IconPuzzle,
  IconSettings,
  IconSparkles,
  IconTerminal2,
  IconTrash,
} from "@tabler/icons-react";

import type {
  AgentProvisioningActivityItem,
  AiSetupCliInfo,
  AiSetupSnapshot,
} from "../../../agent-provisioning-service.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n";
import { IntegrationIcon } from "../integrations/IntegrationIcon.js";
import { PageHeader, PageNotice, SettingsGroup } from "../shell/page-kit.js";
import "./ai-setup-page.css";

export type AiSetupPageApi = {
  getAiSetupSnapshot(): Promise<AiSetupSnapshot>;
  getAiSetupPrompt(): Promise<{
    readonly prompt: string;
    readonly cli: AiSetupCliInfo;
  }>;
  getAiSetupSkill(): Promise<{ readonly skillMarkdown: string; readonly cli: AiSetupCliInfo }>;
  clearAiSetupActivity(): Promise<AiSetupSnapshot>;
  onAiSetupActivity?(callback: (items: readonly AgentProvisioningActivityItem[]) => void): () => void;
};

type AgentBadge =
  | { readonly id: string; readonly label: string; readonly integrationId: string }
  | { readonly id: string; readonly label: string; readonly logoSrc: string };

const compatibleAgents: readonly AgentBadge[] = [
  { id: "claude", label: "Claude Code", integrationId: "claude" },
  { id: "codex", label: "Codex", logoSrc: "provider-logos/openai.svg" },
  { id: "cursor", label: "Cursor", integrationId: "cursor" },
  { id: "opencode", label: "OpenCode", integrationId: "opencode" },
  { id: "devin", label: "Devin", integrationId: "devin" },
  { id: "zed", label: "Zed", integrationId: "zed" },
  { id: "pi", label: "Pi", integrationId: "pi" },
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
  const [snapshot, setSnapshot] = useState<AiSetupSnapshot | null>(null);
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
      const latest = await api.getAiSetupPrompt();
      setSnapshot((current) => (current ? { ...current, cli: latest.cli, prompt: latest.prompt } : { cli: latest.cli, prompt: latest.prompt, activity: [] }));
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
  const promptText = snapshot?.prompt ?? "";
  const activity = snapshot?.activity ?? [];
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
          <div className="ai-setup-agents" aria-label={t("cc.aiSetup.worksWithLabel")}>
            {compatibleAgents.map((agent) => (
              <span key={agent.id} className="ai-setup-agent-pill">
                <span className="ai-setup-agent-icon" aria-hidden="true">
                  {"integrationId" in agent ? (
                    <IntegrationIcon id={agent.integrationId} />
                  ) : (
                    <img src={agent.logoSrc} alt="" draggable="false" />
                  )}
                </span>
                <span>{agent.label}</span>
              </span>
            ))}
            <span className="ai-setup-agent-more">{t("cc.aiSetup.worksWithMore")}</span>
          </div>

          <pre className="ai-setup-prompt-code"><code>{promptText || t("cc.aiSetup.cliChecking")}</code></pre>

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
