import React, { useEffect, useId, useState } from "react";
import {
  IconChevronDown,
  IconChevronRight,
  IconPlugConnected,
  IconRefresh,
  IconSparkles,
  IconTerminal2,
  IconWand,
} from "@tabler/icons-react";

import { AiSetupPanel, type AiSetupPageApi } from "../ai-setup/AiSetupPage.js";
import { ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";
import { useTransientToast } from "../hooks/useTransientToast.js";
import { useI18n } from "../i18n.js";
import { PageHeader, PageNotice, PageTabs, Select, SettingRow, SettingsGroup } from "../shell/page-kit.js";
import {
  AgentRow,
  type AgentDetailProps,
  type AgentRowModel,
  type PendingRemoveConfirm,
} from "./agents/AgentDetailBlocks.js";
import {
  ClaudeDetails,
  DevinDetails,
  GenericMcpDetails,
  OpenClawDetails,
  OpenCodeDetails,
  PiDetails,
  ZedDetails,
} from "./agents/AgentDetailPanels.js";
import {
  claudeStatusTone,
  commandModeLabelKeys,
  devinStatusTone,
  openclawPrimary,
  openclawStatusTone,
  opencodeStatusTone,
  setupOrUpdate,
  zedStatusTone,
} from "./agents/agent-status.js";
import { ConnectionsPanel } from "./ConnectionsPanel.js";
import type { AgentSetupAction, AgentSetupCommandPaths, AgentSetupSnapshot, IntegrationsApi } from "./types.js";
import "./agents-page.css";

export type AgentsTab = "agents" | "ai-setup" | "connections";

/**
 * Agents: coding agents that make the pet react while they work, AI-driven
 * CLI setup, and the network connections (LAN, remote control) other machines
 * and tools use.
 */
export function AgentsPage({ api, initialTab = "agents", tabSeq = 0, onTokenHandoff }: {
  readonly api: IntegrationsApi & AiSetupPageApi;
  readonly initialTab?: AgentsTab;
  readonly tabSeq?: number;
  readonly onTokenHandoff: React.ComponentProps<typeof ConnectionsPanel>["onTokenHandoff"];
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<AgentsTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, tabSeq]);

  return (
    <div className="cc-page">
      <div className="cc-bounded">
        <PageHeader title={t("cc.agents.title")} description={t("cc.agents.description")} art="agents" />
        <PageTabs
          label={t("cc.agents.title")}
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "agents", label: t("cc.agents.tab.agents"), icon: <IconTerminal2 /> },
            { id: "ai-setup", label: t("cc.nav.aiSetup"), icon: <IconWand /> },
            { id: "connections", label: t("cc.agents.tab.connections"), icon: <IconPlugConnected /> },
          ]}
        />
        {tab === "agents" ? (
          <div role="tabpanel" aria-label={t("cc.agents.tab.agents")}>
            <CodingAgentsPanel api={api} />
          </div>
        ) : tab === "ai-setup" ? (
          <div role="tabpanel" aria-label={t("cc.nav.aiSetup")}>
            <AiSetupPanel api={api} />
          </div>
        ) : (
          <div role="tabpanel" aria-label={t("cc.agents.tab.connections")}>
            <ConnectionsPanel onTokenHandoff={onTokenHandoff} />
          </div>
        )}
      </div>
    </div>
  );
}

/** Last fetched snapshot kept across tab switches so revisiting Agents renders immediately. */
let cachedAgentSetupSnapshot: AgentSetupSnapshot | null = null;
let agentSetupRequestSeq = 0;
const agentSetupSnapshotListeners = new Set<(snapshot: AgentSetupSnapshot) => void>();

function publishAgentSetupSnapshot(next: AgentSetupSnapshot): void {
  cachedAgentSetupSnapshot = next;
  for (const listener of agentSetupSnapshotListeners) {
    listener(next);
  }
}

function CodingAgentsPanel({ api }: { readonly api: IntegrationsApi }) {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<AgentSetupSnapshot | null>(cachedAgentSetupSnapshot);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [devSourceOpen, setDevSourceOpen] = useState(false);
  const [pendingRemove, setPendingRemove] = useState<PendingRemoveConfirm | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState("");
  const [busyAction, setBusyAction] = useState<AgentSetupAction | null>(null);
  const [error, setError] = useState("");
  const { toast: message, showToast: showMessage, clearToast: clearMessage } = useTransientToast(3000);
  const lifecycle = useLatestRequest();
  const devPanelId = useId();

  useEffect(() => {
    const onSnapshot = (next: AgentSetupSnapshot) => {
      setSnapshot(next);
    };
    agentSetupSnapshotListeners.add(onSnapshot);
    return () => {
      agentSetupSnapshotListeners.delete(onSnapshot);
    };
  }, []);

  async function load(selectedPetId?: string, commandMode?: AgentSetupSnapshot["commandMode"]) {
    const seq = ++agentSetupRequestSeq;
    setRefreshing(true);
    const petId = selectedPetId === undefined ? snapshot?.selectedPetId : selectedPetId;
    const mode = commandMode === undefined ? snapshot?.commandMode : commandMode;
    try {
      let next: AgentSetupSnapshot;
      try {
        next = await api.getIntegrationsState(petId, mode);
      } catch (err) {
        // If a previously cached pet was deleted while away from Agents, fall back to the default pet.
        if (selectedPetId === undefined && petId) {
          cachedAgentSetupSnapshot = null;
          next = await api.getIntegrationsState("", mode);
        } else {
          throw err;
        }
      }
      if (seq !== agentSetupRequestSeq) return;
      publishAgentSetupSnapshot(next);
      if (lifecycle.isMounted()) setError("");
    } catch (err) {
      if (seq !== agentSetupRequestSeq || !lifecycle.isMounted()) return;
      setError(String((err as Error)?.message ?? err));
    } finally {
      if (seq === agentSetupRequestSeq && lifecycle.isMounted()) {
        setRefreshing(false);
      }
    }
  }

  useEffect(() => {
    void load();
  }, []);

  // If the main process reports an in-flight setup action (e.g. after a tab switch),
  // keep polling lightly until it finishes so controls cannot remain stuck disabled.
  useEffect(() => {
    if (!snapshot?.busy || busy) return;
    const timer = window.setTimeout(() => {
      void load(snapshot.selectedPetId, snapshot.commandMode);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [snapshot?.busy, snapshot?.selectedPetId, snapshot?.commandMode, busy]);

  async function run(label: string, action: AgentSetupAction) {
    const seq = ++agentSetupRequestSeq;
    setRefreshing(false);
    try {
      setBusy(label);
      setBusyAction(action);
      setError("");
      clearMessage();
      const next = await api.runIntegrationAction(action, snapshot?.selectedPetId, snapshot?.commandMode);
      if (seq === agentSetupRequestSeq || !cachedAgentSetupSnapshot || cachedAgentSetupSnapshot.busy) {
        publishAgentSetupSnapshot(next);
      }
      if (!lifecycle.isMounted() || seq !== agentSetupRequestSeq) return;
      if (next.lastAction) {
        if (next.lastAction.ok) showMessage(next.lastAction.message);
        else setError(next.lastAction.message);
      }
    } catch (err) {
      if (!lifecycle.isMounted() || seq !== agentSetupRequestSeq) return;
      setError(String((err as Error)?.message ?? err));
    } finally {
      if (lifecycle.isMounted()) {
        setBusy("");
        setBusyAction(null);
      }
    }
  }

  async function updatePath(key: keyof AgentSetupCommandPaths, value: string) {
    try {
      setBusy(t("integrations.busy.savingPath"));
      await api.updateIntegrationCommandPaths({ [key]: value });
      await load();
      if (lifecycle.isMounted()) showMessage(t("integrations.toast.pathSaved"));
    } catch (err) {
      if (lifecycle.isMounted()) setError(String((err as Error)?.message ?? err));
    } finally {
      if (lifecycle.isMounted()) setBusy("");
    }
  }

  if (!snapshot) {
    if (error) {
      return (
        <PageNotice tone="error">
          <span className="cc-banner-inline">
            <span>{error}</span>
            <Button variant="secondary" size="compact" icon={<IconRefresh size={14} />} onClick={() => void load()}>
              {t("common.retry")}
            </Button>
          </span>
        </PageNotice>
      );
    }
    return (
      <div className="cc-stack" aria-busy="true" aria-label={t("integrations.loading")}>
        <div className="cc-agents-toolbar cc-agents-toolbar-skeleton" aria-hidden="true">
          <span className="cc-skeleton cc-agent-skel-select" />
          <span className="cc-spacer" />
          <span className="cc-skeleton cc-agent-skel-btn" />
          <span className="cc-skeleton cc-agent-skel-btn" />
        </div>
        <SettingsGroup title={t("cc.agents.list.title")}>
          {[0, 1, 2, 3, 4].map((index) => (
            <div key={index} className="cc-row cc-agent-row" aria-hidden="true">
              <span className="cc-skeleton cc-agent-skel-icon" />
              <div className="cc-row-text">
                <span className="cc-skeleton cc-agent-skel-title" />
                <span className="cc-skeleton cc-agent-skel-desc" />
              </div>
              <span className="cc-skeleton cc-agent-skel-pill" />
              <span className="cc-skeleton cc-agent-skel-btn" />
            </div>
          ))}
        </SettingsGroup>
      </div>
    );
  }

  const isBusy = Boolean(busy) || snapshot.busy;
  const detailProps: AgentDetailProps = {
    snapshot,
    isBusy,
    t,
    run: (label, action) => void run(label, action),
    requestRemoveConfirm: setPendingRemove,
    updatePath: (key, value) => void updatePath(key, value),
  };

  const petOptions = [
    { value: "", label: t("integrations.defaultPet") },
    ...snapshot.petOptions.map((pet) => ({ value: pet.id, label: pet.displayName })),
  ];
  const commandModes: AgentSetupSnapshot["commandMode"][] = [
    "published",
    ...(snapshot.bundledAvailable ? (["bundled"] as const) : []),
    ...(snapshot.localDevAvailable ? (["local"] as const) : []),
  ];

  const openclawNeedsRetry =
    !openclawPrimary(snapshot, t)
    && (snapshot.openclawStatus.state === "indeterminate" || snapshot.openclawStatus.state === "invalid");

  const agents: readonly AgentRowModel[] = [
    {
      id: "claude",
      name: t("integrations.claude.name"),
      description: t("integrations.claude.description"),
      status: snapshot.status.label,
      tone: claudeStatusTone(snapshot.status.state),
      primary: snapshot.status.canConfigure
        ? { label: t("cc.agents.action.setUp"), busyLabel: t("integrations.busy.installing"), action: "configure" }
        : null,
      retryLoad: !snapshot.status.canConfigure && snapshot.status.state === "error",
      details: <ClaudeDetails {...detailProps} />,
    },
    {
      id: "opencode",
      name: t("integrations.opencode.name"),
      description: t("integrations.opencode.description"),
      status: snapshot.opencodeStatus.label,
      tone: opencodeStatusTone(snapshot.opencodeStatus.state),
      primary: snapshot.opencodeStatus.canInstall
        ? { label: t("cc.agents.action.setUp"), busyLabel: t("integrations.busy.installing"), action: "opencode-install" }
        : null,
      retryLoad: !snapshot.opencodeStatus.canInstall && snapshot.opencodeStatus.state === "error",
      details: <OpenCodeDetails {...detailProps} />,
    },
    {
      id: "openclaw",
      name: t("integrations.openclaw.name"),
      description: t("integrations.openclaw.description"),
      status: snapshot.openclawStatus.label,
      tone: openclawStatusTone(snapshot.openclawStatus.state),
      primary: openclawPrimary(snapshot, t),
      retryLoad: openclawNeedsRetry,
      details: <OpenClawDetails {...detailProps} />,
    },
    {
      id: "zed",
      name: t("integrations.zed.name"),
      description: t("integrations.zed.description"),
      status: snapshot.zedStatus.label,
      tone: zedStatusTone(snapshot.zedStatus.state),
      primary: setupOrUpdate(snapshot.zedStatus, "zed-install", "zed-replace", t),
      retryLoad: snapshot.zedStatus.state === "error",
      details: <ZedDetails {...detailProps} />,
    },
    {
      id: "devin",
      name: t("integrations.devin.name"),
      description: t("integrations.devin.description"),
      status: snapshot.devinStatus.label,
      tone: devinStatusTone(snapshot.devinStatus.state),
      primary: setupOrUpdate(snapshot.devinStatus, "devin-install", "devin-replace", t),
      retryLoad: snapshot.devinStatus.state === "error",
      details: <DevinDetails {...detailProps} />,
    },
    {
      id: "pi",
      name: t("integrations.pi.name"),
      description: t("integrations.pi.description"),
      status: t("integrations.pi.status"),
      tone: "slate",
      primary: null,
      details: <PiDetails t={t} />,
    },
    {
      id: "mcp",
      name: t("integrations.mcp.name"),
      description: t("integrations.mcp.description"),
      status: t("integrations.mcp.status"),
      tone: "slate",
      primary: null,
      details: <GenericMcpDetails snapshot={snapshot} t={t} />,
    },
  ];

  return (
    <div className="cc-stack">
      {error && <PageNotice tone="error" onDismiss={() => setError("")}>{error}</PageNotice>}
      {message && <PageNotice tone="success">{message}</PageNotice>}

      <div className="cc-agents-toolbar">
        <div className="cc-agents-toolbar-pet">
          <span className="cc-agents-toolbar-label">{t("cc.agents.routing.pet")}</span>
          <Select
            label={t("cc.agents.routing.pet")}
            options={petOptions}
            value={snapshot.selectedPetId ?? ""}
            disabled={isBusy}
            onChange={(petId) => void load(petId)}
          />
        </div>
        <span className="cc-spacer" />
        <div className="cc-agents-toolbar-actions">
          <Button
            variant="secondary"
            size="compact"
            icon={<IconSparkles size={14} />}
            disabled={isBusy}
            onClick={() => void run(t("integrations.busy.testingReaction"), "test-reaction")}
          >
            {busyAction === "test-reaction"
              ? t("integrations.busy.testingReaction")
              : t("cc.agents.action.testReaction")}
          </Button>
          <Button
            variant="secondary"
            size="compact"
            icon={<IconRefresh size={14} />}
            disabled={isBusy || refreshing}
            onClick={() => void load()}
          >
            {t("cc.agents.action.refresh")}
          </Button>
        </div>
      </div>

      <SettingsGroup title={t("cc.agents.list.title")}>
        {agents.map((agent) => (
          <AgentRow
            key={agent.id}
            agent={agent}
            expanded={expandedId === agent.id}
            isBusy={isBusy}
            busyAction={busyAction}
            t={t}
            onToggle={() => {
              setExpandedId((current) => (current === agent.id ? null : agent.id));
            }}
            onRun={(action) => void run(action.busyLabel, action.action)}
            onRetry={() => void load()}
          />
        ))}
      </SettingsGroup>

      {commandModes.length > 1 && (
        <section className="cc-agents-dev-section">
          <button
            type="button"
            className="cc-agents-dev-toggle"
            aria-expanded={devSourceOpen}
            aria-controls={devPanelId}
            onClick={() => setDevSourceOpen((open) => !open)}
          >
            {devSourceOpen ? <IconChevronDown size={15} aria-hidden="true" /> : <IconChevronRight size={15} aria-hidden="true" />}
            <span>{t("cc.agents.developerSource.title")}</span>
            <span className="cc-badge">{t(commandModeLabelKeys[snapshot.commandMode])}</span>
          </button>
          {devSourceOpen && (
            <div id={devPanelId} className="cc-list cc-agents-dev-card">
              <SettingRow
                label={t("cc.agents.routing.commandSource")}
                description={t("integrations.commandModeHelp")}
                control={(
                  <Select
                    label={t("cc.agents.routing.commandSource")}
                    options={commandModes.map((mode) => ({ value: mode, label: t(commandModeLabelKeys[mode]) }))}
                    value={snapshot.commandMode}
                    disabled={isBusy}
                    onChange={(mode) => void load(snapshot.selectedPetId, mode)}
                  />
                )}
              />
            </div>
          )}
        </section>
      )}

      <ConfirmDialog
        isOpen={pendingRemove !== null}
        title={pendingRemove?.title ?? ""}
        message={pendingRemove?.body ?? ""}
        confirmLabel={pendingRemove?.confirmLabel ?? ""}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        danger
        busy={isBusy}
        onClose={() => setPendingRemove(null)}
        onConfirm={() => {
          if (!pendingRemove) return;
          const target = pendingRemove;
          setPendingRemove(null);
          void run(target.busyLabel, target.action);
        }}
      />
    </div>
  );
}
