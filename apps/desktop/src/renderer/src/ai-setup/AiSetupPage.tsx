import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  IconAlertCircle,
  IconCheck,
  IconChevronDown,
  IconChevronUp,
  IconCopy,
  IconFileText,
  IconPaw,
  IconPuzzle,
  IconRefresh,
  IconSettings,
  IconSparkles,
  IconTerminal2,
  IconTrash,
} from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { AiSetupSnapshot } from "../../../integrations/agent-provisioning-service.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n";
import { IntegrationIcon } from "../integrations/IntegrationIcon.js";
import { PageHeader, PageNotice, SettingsGroup } from "../shell/page-kit.js";
import "./ai-setup-page.css";

export type AiSetupPageApi = Pick<
  ControlCenterApi,
  | "getAiSetupSnapshot"
  | "getAiSetupPrompt"
  | "getAiSetupSkill"
  | "clearAiSetupActivity"
  | "onAiSetupActivity"
>;

type AgentBadge =
  | { readonly id: string; readonly label: string; readonly integrationId: string }
  | { readonly id: string; readonly label: string; readonly logoSrc: string };

const compatibleAgents: readonly AgentBadge[] = [
  { id: "claude", label: "Claude Code", integrationId: "claude" },
  { id: "codex", label: "Codex", logoSrc: "provider-logos/openai.svg" },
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

/**
 * Embedded AI Setup tab content hosted inside AgentsPage (`Agents > AI Setup`).
 */
export function AiSetupPanel({ api }: { readonly api: AiSetupPageApi }) {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<AiSetupSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [promptExpanded, setPromptExpanded] = useState(false);
  const [copyingKind, setCopyingKind] = useState<CopyKind | null>(null);
  const [clipboardFailed, setClipboardFailed] = useState(false);
  const [copyState, setCopyState] = useState<CopyState>({ kind: null, outcome: null, statusMessage: "" });
  const copyTimerRef = useRef<number | null>(null);
  const lastAnnouncementRef = useRef("");

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const next = await api.getAiSetupSnapshot();
      setSnapshot(next);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void loadSnapshot();
    const unsubscribe = api.onAiSetupActivity?.((items) => {
      setSnapshot((current) => (current ? { ...current, activity: items } : current));
    });
    return () => {
      unsubscribe?.();
    };
  }, [api, loadSnapshot]);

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
    setClipboardFailed(!ok);
    setCopyState({
      kind,
      outcome: ok ? "copied" : "failed",
      statusMessage: nextMessage,
    });
    if (ok) {
      copyTimerRef.current = window.setTimeout(() => {
        setCopyState({ kind: null, outcome: null, statusMessage: "" });
        copyTimerRef.current = null;
      }, 2400);
    }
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
    if (loading || copyingKind) return;
    setError("");
    setCopyingKind("prompt");
    try {
      const latest = await api.getAiSetupPrompt();
      setSnapshot((current) => (
        current
          ? { ...current, cli: latest.cli, prompt: latest.prompt }
          : { cli: latest.cli, prompt: latest.prompt, activity: [] }
      ));
      const ok = await writeClipboard(latest.prompt);
      announceCopy("prompt", ok);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      announceCopy("prompt", false);
    } finally {
      setCopyingKind(null);
    }
  }

  async function handleCopySkill(): Promise<void> {
    if (loading || copyingKind) return;
    setError("");
    setCopyingKind("skill");
    try {
      const result = await api.getAiSetupSkill();
      const ok = await writeClipboard(result.skillMarkdown);
      announceCopy("skill", ok);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      announceCopy("skill", false);
    } finally {
      setCopyingKind(null);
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

  const cliBadgeTone = !cli ? "checking" : cli.nodeAvailable ? "ready" : "warn";
  const copyDisabled = loading || !snapshot || Boolean(copyingKind);

  return (
    <div className="cc-stack">
      {error && (
        <PageNotice tone="error" onDismiss={() => setError("")}>
          <span className="cc-banner-inline">
            <span>{error}</span>
            {!snapshot && (
              <Button variant="secondary" size="compact" icon={<IconRefresh size={14} />} onClick={() => void loadSnapshot()}>
                {t("common.retry")}
              </Button>
            )}
          </span>
        </PageNotice>
      )}

      {cli && !cli.nodeAvailable && (
        <PageNotice tone="warning">{t("cc.aiSetup.nodeMissing")}</PageNotice>
      )}

      {clipboardFailed && (
        <PageNotice tone="warning" onDismiss={() => setClipboardFailed(false)}>
          {t("cc.aiSetup.clipboardFallback")}
        </PageNotice>
      )}

      <SettingsGroup
        title={t("cc.aiSetup.promptCard.title")}
        description={t("cc.aiSetup.promptCard.description")}
        actions={(
          <span className={`ai-setup-cli-badge is-${cliBadgeTone}`}>
            <span className="ai-setup-cli-dot" aria-hidden="true" />
            <IconTerminal2 size={13} aria-hidden="true" />
            <span>{cliModeLabel}</span>
          </span>
        )}
      >
        <div className="ai-setup-composer">
          {loading && !snapshot ? (
            <div className="ai-setup-prompt-skeleton" aria-busy="true" aria-label={t("cc.aiSetup.cliChecking")}>
              <span className="cc-skeleton ai-setup-skel-line" />
              <span className="cc-skeleton ai-setup-skel-line short" />
              <span className="cc-skeleton ai-setup-skel-line" />
              <span className="cc-skeleton ai-setup-skel-line medium" />
            </div>
          ) : promptText ? (
            <div className={`ai-setup-prompt-wrap ${promptExpanded ? "is-expanded" : ""}`}>
              <pre className="ai-setup-prompt-code"><code>{promptText}</code></pre>
              <button
                type="button"
                className="cc-link-button ai-setup-expand-btn"
                aria-expanded={promptExpanded}
                onClick={() => setPromptExpanded((expanded) => !expanded)}
              >
                {promptExpanded ? (
                  <>
                    <IconChevronUp size={14} aria-hidden="true" />
                    <span>{t("cc.aiSetup.collapsePrompt")}</span>
                  </>
                ) : (
                  <>
                    <IconChevronDown size={14} aria-hidden="true" />
                    <span>{t("cc.aiSetup.expandPrompt")}</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="ai-setup-prompt-unavailable">
              <span>{t("cc.aiSetup.promptUnavailable")}</span>
              <Button variant="secondary" size="compact" icon={<IconRefresh size={14} />} onClick={() => void loadSnapshot()}>
                {t("common.retry")}
              </Button>
            </div>
          )}

          <div className="ai-setup-actions-bar">
            <div className="ai-setup-actions-buttons">
              <Button
                variant="primary"
                size="compact"
                disabled={copyDisabled}
                icon={copyState.kind === "prompt" && copyState.outcome === "copied" ? <IconCheck size={15} /> : <IconCopy size={15} />}
                onClick={() => void handleCopyPrompt()}
              >
                {copyState.kind === "prompt" && copyState.outcome === "copied"
                  ? t("cc.aiSetup.copied")
                  : t("cc.aiSetup.copyPrompt")}
              </Button>

              <Button
                variant="secondary"
                size="compact"
                disabled={copyDisabled}
                icon={copyState.kind === "skill" && copyState.outcome === "copied" ? <IconCheck size={15} /> : <IconFileText size={15} />}
                onClick={() => void handleCopySkill()}
              >
                {copyState.kind === "skill" && copyState.outcome === "copied"
                  ? t("cc.aiSetup.copied")
                  : t("cc.aiSetup.copySkill")}
              </Button>

              <span
                className={`ai-setup-copy-status ${copyState.statusMessage ? "visible" : ""} ${copyState.outcome === "failed" ? "failed" : ""}`}
                role="status"
                aria-live="polite"
              >
                {copyState.statusMessage || "\u00A0"}
              </span>
            </div>
          </div>

          <div className="ai-setup-agents-strip" aria-label={t("cc.aiSetup.worksWithLabel")}>
            <span className="ai-setup-agents-label">{t("cc.aiSetup.worksWithLabel")}:</span>
            {compatibleAgents.map((agent) => (
              <span key={agent.id} className="ai-setup-agent-item">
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
        </div>
      </SettingsGroup>

      <section className="cc-group">
        <div className="cc-group-head">
          <h2 className="cc-group-title">{t("cc.aiSetup.capabilities.title")}</h2>
        </div>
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
      </section>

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
          <div className="ai-setup-activity-idle">
            <span className="ai-setup-idle-dot" aria-hidden="true" />
            <span>{t("cc.aiSetup.activity.idle")}</span>
          </div>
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
    </div>
  );
}

export function AiSetupPage({ api }: { readonly api: AiSetupPageApi }) {
  const { t } = useI18n();
  return (
    <div className="cc-page">
      <div className="cc-bounded">
        <PageHeader
          title={t("cc.aiSetup.title")}
          description={t("cc.aiSetup.description")}
          art="ai-setup"
        />
        <AiSetupPanel api={api} />
      </div>
    </div>
  );
}
