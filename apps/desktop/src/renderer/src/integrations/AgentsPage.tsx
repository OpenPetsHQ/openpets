import React, { useEffect, useRef, useState } from "react";
import { IconCheck, IconChevronDown, IconCopy, IconDownload, IconRefresh, IconSparkles, IconTool, IconTrash } from "@tabler/icons-react";

import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageHeader, PageNotice, PageTabs, Select, SettingRow, SettingsGroup } from "../shell/page-kit.js";
import { ConnectionsPanel } from "./ConnectionsPanel.js";
import { IntegrationIcon } from "./IntegrationIcon.js";
import { PathField } from "./PathField.js";
import type {
  AgentSetupAction,
  AgentSetupCommandPaths,
  AgentSetupSnapshot,
  ClaudeCodeStatus,
  CursorSetupStatus,
  DevinSetupStatus,
  IntegrationsApi,
  IntegrationStatusTone,
  OpenClawSetupState,
  OpenCodeSetupStatus,
  ZedSetupStatus,
} from "./types.js";
import "./agents-page.css";

type AgentsTab = "agents" | "connections";
type Translate = (key: string, vars?: Record<string, string | number>) => string;

const commandModeLabelKeys: Record<AgentSetupSnapshot["commandMode"], string> = {
  published: "integrations.commandMode.published",
  bundled: "integrations.commandMode.bundled",
  local: "integrations.commandMode.local",
};

function claudeStatusTone(state: ClaudeCodeStatus["state"]): IntegrationStatusTone {
  if (state === "configured") return "green";
  if (state === "error") return "red";
  if (state === "needs_setup" || state === "detected") return "blue";
  return "slate";
}

function opencodeStatusTone(state: OpenCodeSetupStatus["state"]): IntegrationStatusTone {
  if (state === "configured") return "green";
  if (state === "error") return "red";
  if (state === "needs_setup") return "blue";
  return "slate";
}

function cursorStatusTone(state: CursorSetupStatus["state"]): IntegrationStatusTone {
  if (state === "configured") return "green";
  if (state === "error" || state === "conflict") return "red";
  if (state === "needs_update") return "orange";
  if (state === "needs_setup") return "blue";
  return "slate";
}

function openclawStatusTone(state: OpenClawSetupState): IntegrationStatusTone {
  if (state === "installed-enabled") return "green";
  if (state === "installed-disabled") return "yellow";
  if (state === "not-installed") return "blue";
  if (state === "invalid" || state === "conflict") return "red";
  if (state === "indeterminate") return "orange";
  return "slate";
}

function zedStatusTone(state: ZedSetupStatus["state"]): IntegrationStatusTone {
  if (state === "configured") return "green";
  if (state === "error" || state === "conflict") return "red";
  if (state === "disabled" || state === "needs_update") return "orange";
  if (state === "needs_setup") return "blue";
  return "slate";
}

function devinStatusTone(state: DevinSetupStatus["state"]): IntegrationStatusTone {
  if (state === "configured") return "green";
  if (state === "error" || state === "conflict") return "red";
  if (state === "disabled" || state === "needs_update") return "orange";
  if (state === "needs_setup") return "blue";
  return "slate";
}

function devinHookStatusTone(state: DevinSetupStatus["hooks"]["cli"]["state"]): IntegrationStatusTone {
  if (state === "configured") return "green";
  if (state === "error") return "red";
  if (state === "needs_update") return "orange";
  return "blue";
}

/** One action button on an agent: what it says, what it runs and what the busy state says. */
type AgentAction = {
  readonly label: string;
  readonly busyLabel: string;
  readonly action: AgentSetupAction;
};

/**
 * Agents: coding agents that make the pet react while they work, and the
 * network connections (LAN, remote control) other machines and tools use.
 */
export function AgentsPage({ api, onTokenHandoff }: {
  readonly api: IntegrationsApi;
  readonly onTokenHandoff: React.ComponentProps<typeof ConnectionsPanel>["onTokenHandoff"];
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<AgentsTab>("agents");

  return (
    <div className="cc-page">
      <PageHeader title={t("cc.agents.title")} description={t("cc.agents.description")} art="agents" />
      <PageTabs
        label={t("cc.agents.title")}
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "agents", label: t("cc.agents.tab.agents") },
          { id: "connections", label: t("cc.agents.tab.connections") },
        ]}
      />
      {tab === "agents" ? <CodingAgentsPanel api={api} /> : <ConnectionsPanel onTokenHandoff={onTokenHandoff} />}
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
  const [message, setMessage] = useState("");
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const onSnapshot = (next: AgentSetupSnapshot) => {
      setSnapshot(next);
    };
    agentSetupSnapshotListeners.add(onSnapshot);
    return () => {
      mountedRef.current = false;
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
      if (mountedRef.current) setError("");
    } catch (err) {
      if (seq !== agentSetupRequestSeq || !mountedRef.current) return;
      setError(String((err as Error)?.message ?? err));
    } finally {
      if (seq === agentSetupRequestSeq && mountedRef.current) {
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

  useEffect(() => {
    if (!message) return;
    const timeout = window.setTimeout(() => setMessage(""), 3000);
    return () => window.clearTimeout(timeout);
  }, [message]);

  async function run(label: string, action: AgentSetupAction) {
    const seq = ++agentSetupRequestSeq;
    setRefreshing(false);
    try {
      setBusy(label);
      setError("");
      setMessage("");
      const next = await api.runIntegrationAction(action, snapshot?.selectedPetId, snapshot?.commandMode);
      if (seq === agentSetupRequestSeq || !cachedAgentSetupSnapshot || cachedAgentSetupSnapshot.busy) {
        publishAgentSetupSnapshot(next);
      }
      if (!mountedRef.current || seq !== agentSetupRequestSeq) return;
      if (next.lastAction) {
        if (next.lastAction.ok) setMessage(next.lastAction.message);
        else setError(next.lastAction.message);
      }
    } catch (err) {
      if (!mountedRef.current || seq !== agentSetupRequestSeq) return;
      setError(String((err as Error)?.message ?? err));
    } finally {
      if (mountedRef.current) setBusy("");
    }
  }

  async function updatePath(key: keyof AgentSetupCommandPaths, value: string) {
    try {
      setBusy(t("integrations.busy.savingPath"));
      await api.updateIntegrationCommandPaths({ [key]: value });
      await load();
      setMessage(t("integrations.toast.pathSaved"));
    } catch (err) {
      setError(String((err as Error)?.message ?? err));
    } finally {
      setBusy("");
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
      id: "cursor",
      name: t("integrations.cursor.name"),
      description: t("integrations.cursor.description"),
      status: snapshot.cursorStatus.label,
      tone: cursorStatusTone(snapshot.cursorStatus.state),
      primary: setupOrUpdate(snapshot.cursorStatus, "cursor-install", "cursor-replace", t),
      details: <CursorDetails {...detailProps} />,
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

type AgentRowModel = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly status: string;
  readonly tone: IntegrationStatusTone;
  readonly primary: AgentAction | null;
  readonly details: React.ReactNode;
};

function AgentRow({ agent, expanded, isBusy, t, onToggle, onRun }: {
  readonly agent: AgentRowModel;
  readonly expanded: boolean;
  readonly isBusy: boolean;
  readonly t: Translate;
  readonly onToggle: () => void;
  readonly onRun: (action: AgentAction) => void;
}) {
  const detailsId = `agent-details-${agent.id}`;

  return (
    <div className={`cc-agent ${expanded ? "is-open" : ""}`}>
      <div className="cc-row cc-agent-row">
        <span className="cc-agent-logo" aria-hidden="true">
          <IntegrationIcon id={agent.id} />
        </span>
        <div className="cc-row-text">
          <strong>{agent.name}</strong>
          <small>{agent.description}</small>
        </div>
        <span className={`cc-status cc-status-${agent.tone}`}>{agent.status}</span>
        <div className="cc-agent-actions">
          {agent.primary && (
            <Button
              variant="primary"
              size="compact"
              icon={<IconDownload />}
              disabled={isBusy}
              onClick={() => {
                if (agent.primary) onRun(agent.primary);
              }}
            >
              {agent.primary.label}
            </Button>
          )}
          <button
            type="button"
            className="cc-agent-toggle"
            aria-expanded={expanded}
            aria-controls={detailsId}
            onClick={onToggle}
          >
            {t("cc.agents.details")}
            <IconChevronDown aria-hidden="true" />
          </button>
        </div>
      </div>
      {expanded && (
        <div className="cc-agent-details" id={detailsId}>
          {agent.details}
        </div>
      )}
    </div>
  );
}

function setupOrUpdate(
  status: { readonly state: string; readonly canInstall: boolean; readonly canReplace: boolean },
  installAction: AgentSetupAction,
  replaceAction: AgentSetupAction,
  t: Translate,
): AgentAction | null {
  if (status.canInstall) {
    return { label: t("cc.agents.action.setUp"), busyLabel: t("integrations.busy.installing"), action: installAction };
  }
  if (status.state === "needs_update" && status.canReplace) {
    return { label: t("cc.agents.action.update"), busyLabel: t("integrations.busy.replacing"), action: replaceAction };
  }
  return null;
}

function openclawPrimary(snapshot: AgentSetupSnapshot, t: Translate): AgentAction | null {
  const status = snapshot.openclawStatus;
  if (status.canInstall) {
    return { label: t("integrations.openclaw.install"), busyLabel: t("integrations.openclaw.busy.installing"), action: "openclaw-install" };
  }
  if (status.canEnable) {
    return { label: t("integrations.openclaw.enable"), busyLabel: t("integrations.openclaw.busy.enabling"), action: "openclaw-install" };
  }
  return null;
}

/* Details panels: status text, paths, secondary actions and previews. */

type AgentDetailProps = {
  readonly snapshot: AgentSetupSnapshot;
  readonly isBusy: boolean;
  readonly confirmingAction: "remove" | "update" | null;
  readonly t: Translate;
  readonly run: (label: string, action: AgentSetupAction) => void;
  readonly updatePath: (key: keyof AgentSetupCommandPaths, value: string) => void;
  readonly setConfirmingAction: (value: "remove" | "update" | null) => void;
};

function StatusText({ details }: { readonly details: string }) {
  if (!details) return null;
  return <p className="cc-agent-status-text">{details}</p>;
}

function Facts({ items }: { readonly items: ReadonlyArray<readonly [string, React.ReactNode]> }) {
  return (
    <dl className="cc-agent-facts">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function DetailSection({ title, description, children }: {
  readonly title: string;
  readonly description?: string;
  readonly children: React.ReactNode;
}) {
  return (
    <section className="cc-agent-section">
      <h3>{title}</h3>
      {description && <p className="cc-muted">{description}</p>}
      {children}
    </section>
  );
}

function CodePreview({ title, children }: { readonly title: string; readonly children: React.ReactNode }) {
  return (
    <details className="cc-agent-preview">
      <summary>
        <IconChevronDown aria-hidden="true" />
        {title}
      </summary>
      <pre>{children}</pre>
    </details>
  );
}

function ReplaceButton({ isBusy, t, onClick }: { readonly isBusy: boolean; readonly t: Translate; readonly onClick: () => void }) {
  return (
    <Button variant="secondary" size="compact" icon={<IconTool />} disabled={isBusy} onClick={onClick}>
      {t("integrations.replaceMcp")}
    </Button>
  );
}

function RemoveButton({ label, isBusy, onClick }: { readonly label: string; readonly isBusy: boolean; readonly onClick: () => void }) {
  return (
    <Button variant="danger" size="compact" icon={<IconTrash />} disabled={isBusy} onClick={onClick}>
      {label}
    </Button>
  );
}

function ClaudeDetails({ snapshot, isBusy, t, run, updatePath }: AgentDetailProps) {
  const status = snapshot.status;
  return (
    <>
      <StatusText details={status.details} />
      <DetailSection title={t("cc.agents.section.extras")}>
        <div className="cc-agent-extras">
          <div className="cc-agent-extra">
            <div>
              <strong>{t("integrations.claudeHooks")}</strong>
              <span className={`cc-status cc-status-${snapshot.hookStatus.status === "installed" ? "green" : "blue"}`}>
                {snapshot.hookStatus.status === "installed" ? t("cc.agents.state.installed") : t("cc.agents.state.notInstalled")}
              </span>
            </div>
            <div className="cc-actions">
              <Button variant="secondary" size="compact" disabled={isBusy} onClick={() => run(t("integrations.busy.installingHooks"), "install-hooks")}>
                {t("integrations.installHooks")}
              </Button>
              <Button
                variant="secondary"
                size="compact"
                disabled={isBusy || snapshot.hookStatus.status === "needs_setup"}
                onClick={() => run(t("integrations.busy.removingHooks"), "uninstall-hooks")}
              >
                {t("integrations.removeHooks")}
              </Button>
            </div>
          </div>
          <div className="cc-agent-extra">
            <div>
              <strong>{t("integrations.instructions")}</strong>
              <span className={`cc-status cc-status-${snapshot.memoryStatus.state === "installed" ? "green" : "blue"}`}>
                {snapshot.memoryStatus.label}
              </span>
            </div>
            <div className="cc-actions">
              <Button variant="secondary" size="compact" disabled={isBusy} onClick={() => run(t("integrations.busy.updatingInstructions"), "install-memory")}>
                {t("integrations.updateInstructions")}
              </Button>
            </div>
          </div>
        </div>
      </DetailSection>
      <DetailSection title={t("integrations.commandPaths")}>
        <PathField label={t("integrations.claudeCommand")} value={snapshot.commandPaths.claude} placeholder="claude" onSave={(value) => updatePath("claude", value)} disabled={isBusy} />
        <PathField label={t("integrations.nodeCommand")} value={snapshot.commandPaths.node} placeholder="node" onSave={(value) => updatePath("node", value)} disabled={isBusy} />
      </DetailSection>
      {(status.canReplace || status.canRemove) && (
        <div className="cc-actions">
          {status.canReplace && <ReplaceButton isBusy={isBusy} t={t} onClick={() => run(t("integrations.busy.replacing"), "replace")} />}
          {status.canRemove && (
            <RemoveButton label={t("integrations.removeMcp")} isBusy={isBusy} onClick={() => run(t("integrations.busy.removing"), "remove")} />
          )}
        </div>
      )}
      <CodePreview title={t("integrations.mcpJsonPreview")}>{JSON.stringify(snapshot.preview.mcpJson, null, 2)}</CodePreview>
    </>
  );
}

function OpenCodeDetails({ snapshot, isBusy, t, run, updatePath }: AgentDetailProps) {
  const status = snapshot.opencodeStatus;
  return (
    <>
      <StatusText details={status.details} />
      <DetailSection title={t("integrations.commandPaths")}>
        <PathField label={t("integrations.opencodeCommand")} value={snapshot.commandPaths.opencode} placeholder="opencode" onSave={(value) => updatePath("opencode", value)} disabled={isBusy} />
        <PathField label={t("integrations.nodeCommand")} value={snapshot.commandPaths.node} placeholder="node" onSave={(value) => updatePath("node", value)} disabled={isBusy} />
      </DetailSection>
      {status.canRemove && (
        <div className="cc-actions">
          <RemoveButton label={t("integrations.removeGlobal")} isBusy={isBusy} onClick={() => run(t("integrations.busy.removing"), "opencode-remove")} />
        </div>
      )}
      <CodePreview title={t("integrations.configPreview")}>{JSON.stringify(snapshot.opencodePreview.configPreview, null, 2)}</CodePreview>
    </>
  );
}

function CursorDetails({ snapshot, isBusy, t, run, updatePath }: AgentDetailProps) {
  const status = snapshot.cursorStatus;
  return (
    <>
      <StatusText details={status.details} />
      <Facts items={[[t("cc.agents.fact.configFile"), <code key="path">{status.configPath}</code>]]} />
      {snapshot.commandMode !== "published" && (
        <DetailSection title={t("integrations.commandPaths")}>
          <PathField label={t("integrations.nodeCommand")} value={snapshot.commandPaths.node} placeholder="node" onSave={(value) => updatePath("node", value)} disabled={isBusy} />
        </DetailSection>
      )}
      {(status.canReplace || status.canRemove) && (
        <div className="cc-actions">
          {status.canReplace && status.state !== "needs_update" && (
            <ReplaceButton isBusy={isBusy} t={t} onClick={() => run(t("integrations.busy.replacing"), "cursor-replace")} />
          )}
          {status.canRemove && (
            <RemoveButton label={t("integrations.removeMcp")} isBusy={isBusy} onClick={() => run(t("integrations.busy.removing"), "cursor-remove")} />
          )}
        </div>
      )}
      <CodePreview title={t("integrations.mcpEntryPreview")}>{JSON.stringify({ mcpServers: snapshot.cursorPreview.mcpEntry }, null, 2)}</CodePreview>
      <CodePreview title={t("integrations.rulesPreview")}>
        {`${snapshot.cursorPreview.rulesPath}\n\n${snapshot.cursorPreview.rulesContent}`}
      </CodePreview>
    </>
  );
}

function OpenClawDetails({ snapshot, isBusy, confirmingAction, t, run, updatePath, setConfirmingAction }: AgentDetailProps) {
  const status = snapshot.openclawStatus;
  const preview = snapshot.openclawPreview;
  const sourceLabel = status.trackedSource
    ? t(`integrations.openclaw.source.${status.trackedSource}`)
    : t("integrations.openclaw.source.none");

  return (
    <>
      <p className="cc-agent-status-text">{t("integrations.openclaw.localDescription")}</p>
      <StatusText details={status.details} />
      {status.state === "management-disabled" && (
        <p className="cc-agent-callout warning">
          <strong>{t("integrations.openclaw.nixTitle")}</strong> {t("integrations.openclaw.nixDescription")}
        </p>
      )}
      {status.state === "conflict" && (
        <p className="cc-agent-callout error">
          <strong>{t("integrations.openclaw.conflictTitle")}</strong> {t("integrations.openclaw.conflictDescription")}
        </p>
      )}
      {(status.state === "indeterminate" || status.state === "invalid") && (
        <p className="cc-agent-callout warning">
          <strong>{t("integrations.openclaw.unverifiedTitle")}</strong> {t("integrations.openclaw.unverifiedDescription")}
        </p>
      )}
      <Facts
        items={[
          [t("integrations.openclaw.hostVersion"), status.version || t("integrations.openclaw.notDetected")],
          [t("integrations.openclaw.installedPlugin"), status.installedVersion || t("integrations.openclaw.notInstalled")],
          [t("integrations.openclaw.installationSource"), sourceLabel],
          [t("integrations.openclaw.targetVersion"), `v${preview.targetVersion}`],
        ]}
      />
      <DetailSection title={t("integrations.commandPaths")}>
        <PathField label={t("integrations.openclaw.command")} value={snapshot.commandPaths.openclaw} placeholder="openclaw" onSave={(value) => updatePath("openclaw", value)} disabled={isBusy} />
      </DetailSection>
      {((status.canUpdate && !status.canInstall) || status.canRemove) && (
        <div className="cc-actions">
          {status.canUpdate && !status.canInstall && (
            <Button
              variant={confirmingAction === "update" ? "warning" : "secondary"}
              size="compact"
              icon={<IconTool />}
              disabled={isBusy}
              onClick={() => {
                if (confirmingAction !== "update") {
                  setConfirmingAction("update");
                  return;
                }
                setConfirmingAction(null);
                run(t("integrations.openclaw.busy.updating"), "openclaw-update");
              }}
            >
              {confirmingAction === "update" ? t("integrations.openclaw.confirmUpdate") : t("integrations.openclaw.update")}
            </Button>
          )}
          {status.canRemove && (
            <RemoveButton
              label={confirmingAction === "remove" ? t("integrations.openclaw.confirmRemove") : t("integrations.openclaw.remove")}
              isBusy={isBusy}
              onClick={() => {
                if (confirmingAction !== "remove") {
                  setConfirmingAction("remove");
                  return;
                }
                setConfirmingAction(null);
                run(t("integrations.openclaw.busy.removing"), "openclaw-remove");
              }}
            />
          )}
          {confirmingAction && (
            <Button variant="secondary" size="compact" disabled={isBusy} onClick={() => setConfirmingAction(null)}>
              {t("common.cancel")}
            </Button>
          )}
        </div>
      )}
      <CodePreview title={t("integrations.openclaw.commandPreviews")}>
        {[
          `${preview.command} ${preview.install.join(" ")}`,
          `${preview.command} ${preview.enable.join(" ")}`,
          `${preview.command} ${preview.update.join(" ")}`,
          `${preview.command} ${preview.remove.join(" ")}`,
        ].join("\n")}
      </CodePreview>
    </>
  );
}

function ZedDetails({ snapshot, isBusy, t, run }: AgentDetailProps) {
  const status = snapshot.zedStatus;
  return (
    <>
      <StatusText details={status.details} />
      <Facts items={[[t("integrations.zed.settingsPath"), <code key="path">{status.settingsPath}</code>]]} />
      {(status.canReplace || status.canRemove) && (
        <div className="cc-actions">
          {status.canReplace && status.state !== "needs_update" && (
            <ReplaceButton isBusy={isBusy} t={t} onClick={() => run(t("integrations.busy.replacing"), "zed-replace")} />
          )}
          {status.canRemove && (
            <RemoveButton label={t("integrations.removeMcp")} isBusy={isBusy} onClick={() => run(t("integrations.busy.removing"), "zed-remove")} />
          )}
        </div>
      )}
      <CodePreview title={t("integrations.zed.mcpEntryPreview")}>
        {JSON.stringify({ context_servers: { openpets: snapshot.zedPreview.mcpEntry } }, null, 2)}
      </CodePreview>
    </>
  );
}

function DevinDetails({ snapshot, isBusy, t, run, updatePath }: AgentDetailProps) {
  const status = snapshot.devinStatus;
  const hookTargets = [
    ["integrations.devin.cliHooks", status.hooks.cli],
    ["integrations.devin.desktopHooks", status.hooks.desktop],
  ] as const;

  return (
    <>
      <p className="cc-agent-status-text">{t("integrations.devin.sharedConfig")}</p>
      <StatusText details={status.details} />
      <Facts items={[[t("integrations.devin.configPath"), <code key="path">{status.configPath}</code>]]} />
      {snapshot.commandMode !== "published" && (
        <DetailSection title={t("integrations.commandPaths")}>
          <PathField label={t("integrations.nodeCommand")} value={snapshot.commandPaths.node} placeholder="node" onSave={(value) => updatePath("node", value)} disabled={isBusy} />
        </DetailSection>
      )}
      <DetailSection title={t("integrations.devin.hooks")} description={t("integrations.devin.hooksHelp")}>
        <div className="cc-agent-extras">
          {hookTargets.map(([labelKey, hook]) => (
            <div key={labelKey} className="cc-agent-extra">
              <div>
                <strong>{t(labelKey)}</strong>
                <span className={`cc-status cc-status-${devinHookStatusTone(hook.state)}`}>{hook.label}</span>
              </div>
              <code>{hook.path}</code>
              {hook.state === "error" && <small className="cc-muted">{hook.details}</small>}
            </div>
          ))}
        </div>
        {(status.hooks.canInstall || status.hooks.canRemove) && (
          <div className="cc-actions">
            {status.hooks.canInstall && (
              <Button variant="secondary" size="compact" disabled={isBusy} onClick={() => run(t("integrations.busy.installingHooks"), "devin-install-hooks")}>
                {t("integrations.installHooks")}
              </Button>
            )}
            {status.hooks.canRemove && (
              <Button variant="secondary" size="compact" disabled={isBusy} onClick={() => run(t("integrations.busy.removingHooks"), "devin-remove-hooks")}>
                {t("integrations.removeHooks")}
              </Button>
            )}
          </div>
        )}
      </DetailSection>
      {(status.canReplace || status.canRemove) && (
        <div className="cc-actions">
          {status.canReplace && status.state !== "needs_update" && (
            <ReplaceButton isBusy={isBusy} t={t} onClick={() => run(t("integrations.busy.replacing"), "devin-replace")} />
          )}
          {status.canRemove && (
            <RemoveButton label={t("integrations.removeMcp")} isBusy={isBusy} onClick={() => run(t("integrations.busy.removing"), "devin-remove")} />
          )}
        </div>
      )}
      <CodePreview title={t("integrations.mcpEntryPreview")}>
        {JSON.stringify({ mcpServers: { openpets: snapshot.devinPreview.mcpEntry } }, null, 2)}
      </CodePreview>
      <CodePreview title={t("integrations.devin.hookCommandPreview")}>{snapshot.devinPreview.hookCommand}</CodePreview>
    </>
  );
}

function PiDetails({ t }: { readonly t: Translate }) {
  return (
    <>
      <p className="cc-agent-status-text">{t("integrations.pi.intro")}</p>
      <Facts
        items={[
          [t("integrations.pi.globalInstall"), <code key="global">pi install npm:@open-pets/pi</code>],
          [t("integrations.pi.projectInstall"), <code key="project">pi install -l npm:@open-pets/pi</code>],
          [t("integrations.pi.remove"), <code key="remove">pi remove npm:@open-pets/pi</code>],
        ]}
      />
      <DetailSection title={t("integrations.pi.slashCommands")} description={t("integrations.pi.outro")}>
        <pre className="cc-agent-code">
          {["/openpets status", "/openpets test", "/openpets react <reaction>", "/openpets say <message>"].join("\n")}
        </pre>
      </DetailSection>
    </>
  );
}

function readStdioMcpServer(
  mcpJson: Record<string, unknown>,
  selectedPetId?: string,
): { readonly command: string; readonly args: readonly string[] } {
  const servers = mcpJson.mcpServers;
  if (typeof servers === "object" && servers !== null && "openpets" in servers) {
    const entry = (servers as Record<string, unknown>).openpets;
    if (typeof entry === "object" && entry !== null) {
      const command = (entry as Record<string, unknown>).command;
      const args = (entry as Record<string, unknown>).args;
      if (
        typeof command === "string"
        && command.length > 0
        && Array.isArray(args)
        && args.length > 0
        && args.every((item) => typeof item === "string" && item.length > 0)
      ) {
        return { command, args };
      }
    }
  }
  return {
    command: "npx",
    args: selectedPetId ? ["-y", "@open-pets/mcp", "--pet", selectedPetId] : ["-y", "@open-pets/mcp"],
  };
}

function formatCodexTomlSnippet(server: { readonly command: string; readonly args: readonly string[] }): string {
  const argsList = server.args.map((arg) => JSON.stringify(arg)).join(", ");
  return [
    "[mcp_servers.openpets]",
    `command = ${JSON.stringify(server.command)}`,
    `args = [${argsList}]`,
  ].join("\n");
}

function CopyableSnippet({
  id,
  title,
  description,
  content,
  copiedId,
  onCopy,
  t,
}: {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly content: string;
  readonly copiedId: string | null;
  readonly onCopy: (id: string, text: string) => void;
  readonly t: Translate;
}) {
  const copied = copiedId === id;
  return (
    <section className="cc-agent-section">
      <div className="cc-agent-snippet-head">
        <h3>{title}</h3>
        <Button
          variant="secondary"
          size="compact"
          icon={copied ? <IconCheck /> : <IconCopy />}
          onClick={() => onCopy(id, content)}
        >
          {copied ? t("integrations.mcp.copied") : t("integrations.mcp.copy")}
        </Button>
      </div>
      {description && <p className="cc-muted">{description}</p>}
      <pre className="cc-agent-code">{content}</pre>
    </section>
  );
}

function isWindowsPath(token: string): boolean {
  return /^[A-Za-z]:\\/.test(token) || token.includes("\\");
}

function formatShellToken(token: string): string {
  if (/^[A-Za-z0-9_./:@=-]+$/.test(token)) {
    return token;
  }
  if (isWindowsPath(token)) {
    return `"${token.replace(/"/g, '\\"')}"`;
  }
  return `'${token.replace(/'/g, "'\\''")}'`;
}

function formatHttpMcpCommand(server: { readonly command: string; readonly args: readonly string[] }): string {
  const baseArgs: string[] = [];
  for (let index = 0; index < server.args.length; index += 1) {
    const arg = server.args[index];
    if (arg === "--pet") {
      index += 1;
      continue;
    }
    if (arg.startsWith("--pet=")) {
      continue;
    }
    baseArgs.push(arg);
  }
  const commandToken = formatShellToken(server.command);
  const invocation = isWindowsPath(server.command) && commandToken.startsWith("\"")
    ? `& ${commandToken}`
    : commandToken;
  const formattedArgs = [...baseArgs, "--transport", "http", "--port", "7901"]
    .map(formatShellToken)
    .join(" ");
  return `${invocation} ${formattedArgs}`;
}

function GenericMcpDetails({ snapshot, t }: { readonly snapshot: AgentSetupSnapshot; readonly t: Translate }) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const server = readStdioMcpServer(snapshot.preview.mcpJson, snapshot.selectedPetId);
  const jsonSnippet = JSON.stringify({ mcpServers: { openpets: { command: server.command, args: server.args } } }, null, 2);
  const codexSnippet = formatCodexTomlSnippet(server);
  const httpCommand = formatHttpMcpCommand(server);

  useEffect(() => {
    if (!copiedId) return;
    const timeout = window.setTimeout(() => setCopiedId(null), 2000);
    return () => window.clearTimeout(timeout);
  }, [copiedId]);

  async function handleCopy(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
    } catch {
      setCopiedId(null);
    }
  }

  return (
    <>
      <p className="cc-agent-status-text">{t("integrations.mcp.intro")}</p>
      <CopyableSnippet
        id="json"
        title={t("integrations.mcp.jsonConfig")}
        content={jsonSnippet}
        copiedId={copiedId}
        onCopy={(id, text) => void handleCopy(id, text)}
        t={t}
      />
      <CopyableSnippet
        id="codex"
        title={t("integrations.mcp.codexConfig")}
        content={codexSnippet}
        copiedId={copiedId}
        onCopy={(id, text) => void handleCopy(id, text)}
        t={t}
      />
      <CopyableSnippet
        id="http"
        title={t("integrations.mcp.httpServer")}
        description={t("integrations.mcp.httpHint")}
        content={httpCommand}
        copiedId={copiedId}
        onCopy={(id, text) => void handleCopy(id, text)}
        t={t}
      />
    </>
  );
}
