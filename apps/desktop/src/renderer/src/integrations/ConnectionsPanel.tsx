import React, { useEffect, useId, useState } from "react";
import { IconAlertTriangle, IconChevronDown, IconRefresh, IconShieldCheck } from "@tabler/icons-react";

import { AccessibleDialog, ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { controlCenterApi } from "../control-center-api.js";
import { useTransientToast } from "../hooks/useTransientToast.js";
import { useI18n } from "../i18n";
import { PageNotice, SettingRow, SettingsGroup, Switch } from "../shell/page-kit.js";
import {
  DEFAULT_REMOTE_BIND_ADDRESS,
  DEFAULT_REMOTE_PORT,
  needsRemoteNetworkWarning,
} from "./connections-state.js";
import type {
  LanStatusSnapshot,
  LanTopologyIssue,
  RemoteControlClientSummary,
  RemoteControlScope,
  RemoteControlSnapshot,
  RemotePairingResult,
} from "./connections-types.js";
import "./connections.css";

export type { RemotePairingResult } from "./connections-types.js";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/**
 * Network connections for coding agents: Remote Agent Control (listener, paired
 * clients, token rotation) and read-only LAN office-pet status.
 */
export function ConnectionsPanel({ onTokenHandoff }: {
  readonly onTokenHandoff: (result: RemotePairingResult, endpoint: string | null) => void;
}) {
  const { toast: message, showToast: showMessage, clearToast: clearMessage } = useTransientToast(2200);
  const [error, setError] = useState("");

  const handleMessage = (next: string) => {
    if (next) showMessage(next);
    else clearMessage();
  };

  return (
    <div className="cc-stack">
      {error && <PageNotice tone="error" onDismiss={() => setError("")}>{error}</PageNotice>}
      {message && <PageNotice tone="success">{message}</PageNotice>}
      <RemoteControlPanel onMessage={handleMessage} onError={setError} onTokenHandoff={onTokenHandoff} />
      <LanPanel onError={setError} />
    </div>
  );
}

function LanPanel({ onError }: { readonly onError: (error: string) => void }) {
  const { t } = useI18n();
  const api = controlCenterApi();
  const [status, setStatus] = useState<LanStatusSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();

  async function refresh() {
    setLoading(true);
    try {
      setStatus(await api.getLanStatus());
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  const isOff = !status || status.mode === "off";
  const showTelemetry = !isOff || expanded;
  const clients = status?.clients ?? [];
  const topologyIssues = status?.topologyIssues ?? [];
  const none = t("settings.lan.none");
  const topologyValue = status?.topologyHosts
    ? t("settings.lan.topologyConfigured", { hosts: status.topologyHosts, links: status.topologyLinks })
    : t("settings.lan.topologyFallback");

  const metrics: ReadonlyArray<{ readonly label: string; readonly value: string; readonly tone?: "ok" | "warn" }> = [
    { label: t("settings.lan.mode"), value: status?.mode ?? "off" },
    { label: t("settings.lan.host"), value: status?.localHost || "–" },
    { label: t("settings.lan.server"), value: status?.serverUrl || "–" },
    {
      label: t("settings.lan.auth"),
      value: getLanAuthLabel(status, t),
      tone: status?.auth === "token" ? "ok" : "warn",
    },
    {
      label: t("settings.lan.tokenHint"),
      value: status?.tokenHint ? t("settings.lan.tokenHintValue", { hint: status.tokenHint }) : none,
    },
    { label: t("settings.lan.currentOwner"), value: status?.currentHost ?? none },
    { label: t("settings.lan.persistedOwner"), value: status?.persistedCurrentHost ?? none },
    { label: t("settings.lan.topology"), value: topologyValue },
  ];

  return (
    <SettingsGroup
      title={(
        <span className="cc-inline">
          <span>{t("settings.lan.title")}</span>
          <span className={`cc-badge ${isOff ? "" : "cc-badge-ok"}`}>
            {status?.mode ?? "off"}
          </span>
          <span className="cc-badge">{t("cc.connections.lan.experimental")}</span>
        </span>
      )}
      description={t("settings.lan.description")}
      actions={(
        <div className="cc-connections-lan-actions">
          <Button
            variant="secondary"
            size="compact"
            icon={<IconRefresh size={14} />}
            disabled={loading}
            onClick={() => void refresh()}
          >
            {t("settings.lan.refresh")}
          </Button>
          {isOff && (
            <button
              type="button"
              className="cc-agent-toggle"
              aria-expanded={expanded}
              aria-controls={detailsId}
              onClick={() => setExpanded((open) => !open)}
            >
              {t("cc.agents.details")}
              <IconChevronDown aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    >
      {!showTelemetry ? (
        <SettingRow
          label={t("cc.connections.lan.offSummary")}
          description={t("cc.connections.lan.offHint")}
        />
      ) : (
        <div id={detailsId}>
          <dl className="cc-metric-grid">
            {metrics.map((metric) => (
              <div key={metric.label} className="cc-metric">
                <dt>{metric.label}</dt>
                <dd className={metric.tone ? `tone-${metric.tone}` : ""} title={metric.value}>
                  {metric.value}
                </dd>
              </div>
            ))}
          </dl>

          {topologyIssues.map((issue) => (
            <SettingRow
              key={`${issue.host}-${issue.edge}-${issue.neighbor}-${issue.code}`}
              icon={<IconAlertTriangle />}
              label={`${issue.host} ${issue.edge} ${issue.neighbor}`}
              description={getLanTopologyIssueLabel(issue, t)}
            />
          ))}

          <SettingRow
            label={t("settings.lan.connectedHosts")}
            description={clients.length ? t("settings.lan.connectedHostsDescription") : t("settings.lan.noClientsDescription")}
            control={<span className="cc-count">{clients.length}</span>}
          />
          {clients.map((client) => {
            const owner = client.host === status?.currentHost;
            const position = client.position
              ? `${client.position.x}, ${client.position.y}`
              : t("settings.lan.noPosition");
            return (
              <SettingRow
                key={client.host}
                label={client.host}
                description={position}
                control={(
                  <span className={`cc-badge ${owner ? "cc-badge-accent" : ""}`}>
                    {owner ? t("settings.lan.owner") : t("settings.lan.connected")}
                  </span>
                )}
              />
            );
          })}
        </div>
      )}
    </SettingsGroup>
  );
}

function RemoteControlPanel({ onMessage, onError, onTokenHandoff }: {
  readonly onMessage: (message: string) => void;
  readonly onError: (error: string) => void;
  readonly onTokenHandoff: (result: RemotePairingResult, endpoint: string | null) => void;
}) {
  const { t, locale } = useI18n();
  const api = controlCenterApi();
  const [snapshot, setSnapshot] = useState<RemoteControlSnapshot | null>(null);
  const [addressDraft, setAddressDraft] = useState("");
  const [portDraft, setPortDraft] = useState("");
  const [pendingWarningAction, setPendingWarningAction] = useState<"enable" | "save" | null>(null);
  const [warningAck, setWarningAck] = useState(false);
  const [showPair, setShowPair] = useState(false);
  const [pairName, setPairName] = useState("");
  const [pairSayScope, setPairSayScope] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState<RemoteControlClientSummary | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<RemoteControlClientSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const warningAckId = useId();

  async function loadSnapshot() {
    try {
      const next = await api.getRemoteSnapshot();
      setSnapshot(next);
      setAddressDraft(next.config.address || "");
      setPortDraft(next.config.port ? String(next.config.port) : "");
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  }

  useEffect(() => {
    void loadSnapshot();
  }, []);

  const enabled = snapshot?.config.enabled ?? false;
  const listening = snapshot?.config.listening === true;
  const clients = snapshot?.clients ?? [];
  // Pairing and setup guidance require a live listener.
  const activeEndpoint = listening && snapshot?.config.address && snapshot.config.port
    ? `tcp://${snapshot.config.address}:${snapshot.config.port}`
    : null;
  const savedAddress = snapshot?.config.address ?? "";
  const savedPort = snapshot?.config.port ? String(snapshot.config.port) : "";
  const configDirty = addressDraft.trim() !== savedAddress || portDraft.trim() !== savedPort;

  async function runAction(action: () => Promise<void>, fallbackKey: string) {
    setBusy(true);
    onError("");
    try {
      await action();
    } catch (err: unknown) {
      const detail = err instanceof Error && err.message.trim() ? err.message.trim() : "";
      onError(detail || t(fallbackKey));
    } finally {
      setBusy(false);
    }
  }

  function saveListener(nextEnabled: boolean, useDefaultsWhenEmpty = false) {
    void runAction(async () => {
      const trimmedAddress = addressDraft.trim();
      const trimmedPort = portDraft.trim();
      const resolvedAddress = trimmedAddress || (useDefaultsWhenEmpty ? DEFAULT_REMOTE_BIND_ADDRESS : "");
      const resolvedPort = trimmedPort ? Number(trimmedPort) : (useDefaultsWhenEmpty ? DEFAULT_REMOTE_PORT : 0);
      const config = nextEnabled
        ? { enabled: true, address: resolvedAddress, port: resolvedPort }
        : { enabled: false };
      const next = await api.configureRemote(config);
      setSnapshot(next);
      setAddressDraft(next.config.address || "");
      setPortDraft(next.config.port ? String(next.config.port) : "");
      onMessage(t("settings.toast.remoteConfigSaved"));
    }, "settings.remote.error.configInvalid");
  }

  function handleSaveEndpoint(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !enabled || !addressDraft.trim() || !portDraft.trim()) return;
    if (needsRemoteNetworkWarning("save", addressDraft)) {
      setWarningAck(false);
      setPendingWarningAction("save");
      return;
    }
    saveListener(true);
  }

  function handleToggle(nextEnabled: boolean) {
    if (nextEnabled) {
      if (needsRemoteNetworkWarning("enable", addressDraft)) {
        setWarningAck(false);
        setPendingWarningAction("enable");
        return;
      }
      saveListener(true, true);
      return;
    }
    saveListener(false);
  }

  function confirmNetworkWarning() {
    if (!warningAck || !pendingWarningAction) return;
    const useDefaults = pendingWarningAction === "enable";
    setPendingWarningAction(null);
    saveListener(true, useDefaults);
  }

  function submitPair(event: React.FormEvent) {
    event.preventDefault();
    const name = pairName.trim();
    if (!name) return;
    const scopes: RemoteControlScope[] = pairSayScope ? ["status", "react", "say"] : ["status", "react"];
    void runAction(async () => {
      const result = await api.pairRemoteClient({ name, scopes });
      setShowPair(false);
      setPairName("");
      setPairSayScope(false);
      onTokenHandoff(result, activeEndpoint);
      await loadSnapshot();
      onMessage(t("settings.toast.remoteClientPaired"));
    }, "settings.remote.error.pairFailed");
  }

  function rotate() {
    if (!confirmRotate) return;
    const clientId = confirmRotate.id;
    setConfirmRotate(null);
    void runAction(async () => {
      const result = await api.rotateRemoteClient(clientId);
      onTokenHandoff(result, activeEndpoint);
      await loadSnapshot();
      onMessage(t("settings.toast.remoteClientRotated"));
    }, "settings.remote.error.rotateFailed");
  }

  function revoke() {
    if (!confirmRevoke) return;
    const clientId = confirmRevoke.id;
    setConfirmRevoke(null);
    void runAction(async () => {
      await api.revokeRemoteClient(clientId);
      await loadSnapshot();
      onMessage(t("settings.toast.remoteClientRevoked"));
    }, "settings.remote.error.revokeFailed");
  }

  function renderListenerStatus(): React.ReactNode {
    if (listening) {
      const label = t("settings.remote.status.listening", {
        address: snapshot?.config.address ?? "127.0.0.1",
        port: snapshot?.config.port ?? 18420,
      });
      return <span className="cc-badge cc-badge-ok">{label}</span>;
    }
    if (enabled) {
      return <span className="cc-badge cc-badge-danger">{t("settings.remote.status.error")}</span>;
    }
    return <span className="cc-badge">{t("settings.remote.status.disabled")}</span>;
  }

  return (
    <div className="cc-stack">
      <SettingsGroup
        title={t("settings.remote.title")}
        description={t("settings.remote.description")}
      >
        <SettingRow
          label={t("settings.remote.status.label")}
          description={t("settings.remote.enable.description")}
          control={(
            <div className="cc-connections-inline">
              {renderListenerStatus()}
              <Switch
                label={t("settings.remote.status.label")}
                checked={enabled}
                disabled={busy}
                onChange={handleToggle}
              />
            </div>
          )}
        />

        {enabled ? (
          <form onSubmit={handleSaveEndpoint}>
            <SettingRow
              label={t("settings.remote.bindAddress.label")}
              description={t("settings.remote.bindAddress.description")}
              control={(
                <input
                  type="text"
                  className="cc-input cc-mono-input"
                  aria-label={t("settings.remote.bindAddress.label")}
                  placeholder={t("settings.remote.bindAddress.placeholder")}
                  value={addressDraft}
                  disabled={busy}
                  onChange={(event) => setAddressDraft(event.target.value)}
                />
              )}
            />
            <SettingRow
              label={t("settings.remote.port.label")}
              description={t("settings.remote.port.description")}
              control={(
                <input
                  type="number"
                  className="cc-input cc-mono-input cc-port-input"
                  aria-label={t("settings.remote.port.label")}
                  placeholder={t("settings.remote.port.placeholder")}
                  value={portDraft}
                  disabled={busy}
                  onChange={(event) => setPortDraft(event.target.value)}
                />
              )}
            />
            <div className="cc-connections-footer">
              <span className="cc-connections-notice-copy">
                <IconShieldCheck size={16} aria-hidden="true" />
                <small>{t("settings.remote.notice.body")}</small>
              </span>
              <Button
                variant="primary"
                size="compact"
                type="submit"
                disabled={busy || !configDirty || !addressDraft.trim() || !portDraft.trim()}
              >
                {t("settings.remote.saveConfig")}
              </Button>
            </div>
          </form>
        ) : (
          <div className="cc-row cc-connections-notice">
            <IconShieldCheck aria-hidden="true" />
            <small>{t("settings.remote.notice.body")}</small>
          </div>
        )}
      </SettingsGroup>

      <SettingsGroup
        title={t("settings.remote.clients.title")}
        actions={(
          <Button
            variant="secondary"
            size="compact"
            disabled={busy || !activeEndpoint}
            onClick={() => {
              setPairName("");
              setPairSayScope(false);
              setShowPair(true);
            }}
          >
            {t("settings.remote.clients.pairNew")}
          </Button>
        )}
      >
        {clients.length === 0 ? (
          <SettingRow
            label={t("settings.remote.clients.none")}
            description={
              activeEndpoint
                ? t("settings.remote.clients.description")
                : t("cc.connections.clients.enableToPair")
            }
          />
        ) : (
          <>
            {!activeEndpoint && (
              <div className="cc-row cc-connections-notice">
                <IconAlertTriangle size={15} aria-hidden="true" />
                <small>{t("cc.connections.clients.enableToPair")}</small>
              </div>
            )}
            {clients.map((client) => (
              <RemoteClientRow
                key={client.id}
                client={client}
                locale={locale}
                busy={busy}
                onRotate={() => setConfirmRotate(client)}
                onRevoke={() => setConfirmRevoke(client)}
              />
            ))}
          </>
        )}
      </SettingsGroup>

      <AccessibleDialog
        isOpen={pendingWarningAction !== null}
        onClose={() => setPendingWarningAction(null)}
        titleId="remote-warning-title"
        descriptionId="remote-warning-body"
        role="alertdialog"
        isBusy={busy}
        className="cc-dialog cc-remote-dialog"
      >
        <div className="cc-dialog-head">
          <IconAlertTriangle className="cc-dialog-warning-icon" aria-hidden="true" />
          <h2 id="remote-warning-title">{t("settings.remote.warning.title")}</h2>
        </div>
        <p id="remote-warning-body" className="cc-body">{t("settings.remote.warning.body")}</p>
        <label htmlFor={warningAckId} className="cc-ack-row">
          <input
            id={warningAckId}
            type="checkbox"
            className="cc-ack-checkbox"
            checked={warningAck}
            onChange={(event) => setWarningAck(event.target.checked)}
          />
          <span>{t("settings.remote.warning.ack")}</span>
        </label>
        <div className="cc-dialog-footer">
          <Button variant="secondary" size="compact" onClick={() => setPendingWarningAction(null)}>
            {t("settings.remote.warning.cancel")}
          </Button>
          <Button variant="primary" size="compact" disabled={!warningAck || busy} onClick={confirmNetworkWarning}>
            {t("settings.remote.warning.confirm")}
          </Button>
        </div>
      </AccessibleDialog>

      <AccessibleDialog
        isOpen={showPair}
        onClose={() => setShowPair(false)}
        titleId="remote-pair-title"
        isBusy={busy}
        className="cc-dialog cc-remote-dialog"
      >
        <form className="cc-stack" onSubmit={submitPair}>
          <div className="cc-dialog-head">
            <h2 id="remote-pair-title">{t("settings.remote.pairModal.title")}</h2>
          </div>
          <label className="cc-field">
            <span>{t("settings.remote.pairModal.nameLabel")}</span>
            <input
              type="text"
              className="cc-input"
              placeholder={t("settings.remote.pairModal.namePlaceholder")}
              value={pairName}
              onChange={(event) => setPairName(event.target.value)}
              data-initial-focus
              required
            />
          </label>
          <div className="cc-list">
            <SettingRow
              label={t("settings.remote.pairModal.scopeStatus")}
              control={<span className="cc-badge cc-badge-ok">{t("cc.connections.scope.included")}</span>}
            />
            <SettingRow
              label={t("settings.remote.pairModal.scopeReact")}
              control={<span className="cc-badge cc-badge-ok">{t("cc.connections.scope.included")}</span>}
            />
            <SettingRow
              label={t("settings.remote.pairModal.scopeSay")}
              control={<Switch label={t("settings.remote.pairModal.scopeSay")} checked={pairSayScope} onChange={setPairSayScope} />}
            />
          </div>
          <div className="cc-dialog-footer">
            <Button variant="secondary" size="compact" type="button" onClick={() => setShowPair(false)}>
              {t("settings.remote.warning.cancel")}
            </Button>
            <Button variant="primary" size="compact" type="submit" disabled={!pairName.trim() || busy}>
              {t("settings.remote.pairModal.submit")}
            </Button>
          </div>
        </form>
      </AccessibleDialog>

      <ConfirmDialog
        isOpen={Boolean(confirmRotate)}
        title={t("settings.remote.clients.confirmRotateTitle")}
        message={confirmRotate ? t("settings.remote.clients.confirmRotateBody", { name: confirmRotate.name }) : ""}
        confirmLabel={t("settings.remote.clients.rotate")}
        cancelLabel={t("settings.remote.warning.cancel")}
        closeLabel={t("common.close")}
        danger={false}
        busy={busy}
        onClose={() => setConfirmRotate(null)}
        onConfirm={rotate}
      />
      <ConfirmDialog
        isOpen={Boolean(confirmRevoke)}
        title={t("settings.remote.clients.confirmRevokeTitle")}
        message={confirmRevoke ? t("settings.remote.clients.confirmRevokeBody", { name: confirmRevoke.name }) : ""}
        confirmLabel={t("settings.remote.clients.revoke")}
        cancelLabel={t("settings.remote.warning.cancel")}
        closeLabel={t("common.close")}
        danger
        busy={busy}
        onClose={() => setConfirmRevoke(null)}
        onConfirm={revoke}
      />
    </div>
  );
}

function RemoteClientRow({ client, locale, busy, onRotate, onRevoke }: {
  readonly client: RemoteControlClientSummary;
  readonly locale: string;
  readonly busy: boolean;
  readonly onRotate: () => void;
  readonly onRevoke: () => void;
}) {
  const { t } = useI18n();
  const lastActive = client.lastActivityAt
    ? formatRemoteDate(client.lastActivityAt, locale)
    : t("settings.remote.clients.neverActive");
  const description = [
    t("settings.remote.clients.idLabel", { id: `${client.id.slice(0, 8)}…` }),
    t("settings.remote.clients.lastActive", { time: lastActive }),
    client.scopes.join(", "),
  ].join(" · ");

  return (
    <SettingRow
      label={(
        <span className="cc-inline">
          {client.name}
          <span className={`cc-badge ${client.revoked ? "cc-badge-danger" : "cc-badge-ok"}`}>
            {client.revoked ? t("settings.remote.clients.revoked") : t("settings.remote.clients.active")}
          </span>
        </span>
      )}
      description={description}
      control={client.revoked ? undefined : (
        <div className="cc-connections-inline">
          <Button variant="secondary" size="compact" disabled={busy} onClick={onRotate}>
            {t("settings.remote.clients.rotate")}
          </Button>
          <Button variant="danger" size="compact" disabled={busy} onClick={onRevoke}>
            {t("settings.remote.clients.revoke")}
          </Button>
        </div>
      )}
    />
  );
}

function getLanAuthLabel(status: LanStatusSnapshot | null, t: Translate): string {
  if (!status) return t("settings.lan.authNone");
  if (status.authInsecure) return t("settings.lan.authInsecure");
  if (status.authSource === "env") return t("settings.lan.authEnv");
  if (status.authSource === "stored") return t("settings.lan.authStored");
  if (status.authSource === "generated") return t("settings.lan.authGenerated");
  return t("settings.lan.authNone");
}

function getLanTopologyIssueLabel(issue: LanTopologyIssue, t: Translate): string {
  if (issue.code === "self_reference") return t("settings.lan.topologySelfReference");
  return t("settings.lan.topologyMissingReverse", {
    reverse: oppositeLanEdge(issue.edge),
    neighbor: issue.neighbor,
    host: issue.host,
  });
}

function oppositeLanEdge(edge: LanTopologyIssue["edge"]): LanTopologyIssue["edge"] {
  if (edge === "left") return "right";
  if (edge === "right") return "left";
  if (edge === "up") return "down";
  return "up";
}

function formatRemoteDate(timestampMs: number, locale: string): string {
  try {
    return new Date(timestampMs).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });
  } catch {
    return new Date(timestampMs).toLocaleString();
  }
}
