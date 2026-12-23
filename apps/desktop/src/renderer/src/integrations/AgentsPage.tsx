import React, { useEffect, useState } from "react";
import { IconPlugConnected, IconRefresh, IconSparkles, IconTerminal2, IconWand } from "@tabler/icons-react";

import { AiSetupPage, type AiSetupPageApi } from "../ai-setup/AiSetupPage.js";
import { Button } from "../components/ui/Button.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";
import { useTransientToast } from "../hooks/useTransientToast.js";
import { useI18n } from "../i18n.js";
import { PageHeader, PageNotice, PageTabs, Select, SettingRow, SettingsGroup } from "../shell/page-kit.js";
import { AgentRow, type AgentDetailProps, type AgentRowModel } from "./agents/AgentDetailBlocks.js";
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
          <CodingAgentsPanel api={api} />
        ) : tab === "ai-setup" ? (
          <AiSetupPage api={api} embedded />
        ) : (
          <ConnectionsPanel onTokenHandoff={onTokenHandoff} />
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
  const [confirmingAction, setConfirmingAction] = useState<"remove" | "update" | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const { toast: message, showToast: showMessage, clearToast: clearMessage } = useTransientToast(3000);
  const lifecycle = useLatestRequest();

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
      if (lifecycle.isMounted()) setBusy("");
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
    return (
      <div className="cc-agents-loading">
        {error ? <PageNotice tone="error">{error}</PageNotice> : <p className="cc-muted">{t("integrations.loading")}</p>}
        {error && (
          <Button variant="secondary" size="compact" icon={<IconRefresh />} onClick={() => void load()}>
            {t("common.retry")}
          </Button>
        )}
      </div>
    );
  }

  const isBusy = Boolean(busy) || snapshot.busy;
  const detailProps: AgentDetailProps = {
    snapshot,
    isBusy,
    confirmingAction,
    t,
    run: (label, action) => void run(label, action),
    updatePath: (key, value) => void updatePath(key, value),
    setConfirmingAction,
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
      details: <OpenCodeDetails {...detailProps} />,
    },
    {
      id: "openclaw",
      name: t("integrations.openclaw.name"),
      description: t("integrations.openclaw.description"),
      status: snapshot.openclawStatus.label,
      tone: openclawStatusTone(snapshot.openclawStatus.state),
      primary: openclawPrimary(snapshot, t),
      details: <OpenClawDetails {...detailProps} />,
    },
    {
      id: "zed",
      name: t("integrations.zed.name"),
      description: t("integrations.zed.description"),
      status: snapshot.zedStatus.label,
      tone: zedStatusTone(snapshot.zedStatus.state),
      primary: setupOrUpdate(snapshot.zedStatus, "zed-install", "zed-replace", t),
      details: <ZedDetails {...detailProps} />,
    },
    {
      id: "devin",
      name: t("integrations.devin.name"),
      description: t("integrations.devin.description"),
      status: snapshot.devinStatus.label,
      tone: devinStatusTone(snapshot.devinStatus.state),
      primary: setupOrUpdate(snapshot.devinStatus, "devin-install", "devin-replace", t),
      details: <DevinDetails {...detailProps} />,
    },
    {
      id: "pi",
      name: t("integrations.pi.name"),
      description: t("integrations.pi.description"),
      status: t("integrations.pi.status"),
      tone: "blue",
      primary: null,
      details: <PiDetails t={t} />,
    },
    {
      id: "mcp",
      name: t("integrations.mcp.name"),
      description: t("integrations.mcp.description"),
      status: t("integrations.mcp.status"),
      tone: "blue",
      primary: null,
      details: <GenericMcpDetails snapshot={snapshot} t={t} />,
    },
  ];

  return (
    <div className="cc-stack">
      {error && <PageNotice tone="error" onDismiss={() => setError("")}>{error}</PageNotice>}
      {message && <PageNotice tone="success">{message}</PageNotice>}
      {busy && <p className="cc-muted" role="status">{busy}…</p>}

      <SettingsGroup
        title={t("cc.agents.routing.title")}
        actions={(
          <button
            type="button"
            className="cc-link-button"
            disabled={isBusy}
            onClick={() => void run(t("integrations.busy.testingReaction"), "test-reaction")}
          >
            <IconSparkles aria-hidden="true" />
            {t("cc.agents.action.testReaction")}
          </button>
        )}
      >
        <SettingRow
          label={t("cc.agents.routing.pet")}
          description={t("cc.agents.routing.petHint")}
          control={(
            <Select
              label={t("cc.agents.routing.pet")}
              options={petOptions}
              value={snapshot.selectedPetId ?? ""}
              disabled={isBusy}
              onChange={(petId) => void load(petId)}
            />
          )}
        />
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
      </SettingsGroup>

      <SettingsGroup
        title={t("cc.agents.list.title")}
        actions={(
          <button type="button" className="cc-link-button" disabled={isBusy || refreshing} onClick={() => void load()}>
            <IconRefresh aria-hidden="true" />
            {t("cc.agents.action.refresh")}
          </button>
        )}
      >
        {agents.map((agent) => (
          <AgentRow
            key={agent.id}
            agent={agent}
            expanded={expandedId === agent.id}
            isBusy={isBusy}
            t={t}
            onToggle={() => {
              setConfirmingAction(null);
              setExpandedId((current) => (current === agent.id ? null : agent.id));
            }}
            onRun={(action) => void run(action.busyLabel, action.action)}
          />
        ))}
      </SettingsGroup>
    </div>
  );
}
