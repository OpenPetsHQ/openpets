import React, { useEffect, useState } from "react";
import { IconAlertTriangle, IconRefresh, IconShieldCheck } from "@tabler/icons-react";

import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { controlCenterApi } from "../control-center-api.js";
import { useTransientToast } from "../hooks/useTransientToast.js";
import { useI18n } from "../i18n";
import { PageNotice, SettingRow, SettingsGroup, Switch } from "../shell/page-kit.js";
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
 * Network connections for coding agents: the read-only LAN office-pet status
 * and Remote Agent Control (listener, paired clients, token rotation). Both
 * load their own data. A freshly issued token is handed to the root so its
 * one-time handoff dialog survives page changes.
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

  const refreshButton = (
    <button type="button" className="cc-link-button" disabled={loading} onClick={() => void refresh()}>
      <IconRefresh aria-hidden="true" />
      {t("settings.lan.refresh")}
    </button>
  );

  return (
    <section className="cc-group">
      <div className="cc-group-head">
        <h2 className="cc-group-title">{t("settings.lan.title")}</h2>
        <span className="cc-spacer" />
        {refreshButton}
      </div>
      <p className="cc-muted cc-group-description">{t("settings.lan.description")}</p>

      <div className="cc-list">
        <dl className="cc-metric-grid">
          {metrics.map((metric) => (
            <div key={metric.label} className="cc-metric">
              <dt>{metric.label}</dt>
              <dd className={metric.tone ? `tone-${metric.tone}` : ""}>{metric.value}</dd>
            </div>
          ))}
        </dl>
      </div>

      {topologyIssues.length > 0 && (
        <div className="cc-list">
          {topologyIssues.map((issue) => (
            <SettingRow
              key={`${issue.host}-${issue.edge}-${issue.neighbor}-${issue.code}`}
              icon={<IconAlertTriangle />}
              label={`${issue.host} ${issue.edge} ${issue.neighbor}`}
              description={getLanTopologyIssueLabel(issue, t)}
            />
          ))}
        </div>
      )}

      <div className="cc-list">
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
    </section>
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
  const [showWarning, setShowWarning] = useState(false);
  const [warningAck, setWarningAck] = useState(false);
  const [showPair, setShowPair] = useState(false);
  const [pairName, setPairName] = useState("");
  const [pairSayScope, setPairSayScope] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState<RemoteControlClientSummary | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<RemoteControlClientSummary | null>(null);
  const [busy, setBusy] = useState(false);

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

  async function runAction(action: () => Promise<void>, failureKey: string) {
    setBusy(true);
    onError("");
    try {
      await action();
    } catch {
      onError(t(failureKey));
    } finally {
      setBusy(false);
    }
  }

  function saveListener(nextEnabled: boolean) {
    void runAction(async () => {
      const config = nextEnabled
        ? { enabled: true, address: addressDraft.trim(), port: Number(portDraft) }
        : { enabled: false };
      setSnapshot(await api.configureRemote(config));
      onMessage(t("settings.toast.remoteConfigSaved"));
    }, "settings.remote.error.configInvalid");
  }

  function handleToggle(nextEnabled: boolean) {
    if (nextEnabled) {
      setWarningAck(false);
      setShowWarning(true);
      return;
    }
    saveListener(false);
  }

  function confirmEnable() {
    if (!warningAck) return;
    setShowWarning(false);
    saveListener(true);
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
    <section className="cc-group">
      <div className="cc-group-head">
        <h2 className="cc-group-title">{t("settings.remote.title")}</h2>
      </div>
      <p className="cc-muted cc-group-description">{t("settings.remote.description")}</p>

      <div className="cc-list">
        <SettingRow
          label={t("settings.remote.status.label")}
          description={t("settings.remote.enable.description")}
          control={(
            <>
              {renderListenerStatus()}
              <Switch
                label={t("settings.remote.status.label")}
                checked={enabled}
                disabled={busy}
                onChange={handleToggle}
              />
            </>
          )}
        />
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
            <>
              <input
                type="number"
                className="cc-input cc-mono-input cc-port-input"
                aria-label={t("settings.remote.port.label")}
                placeholder={t("settings.remote.port.placeholder")}
                value={portDraft}
                disabled={busy}
                onChange={(event) => setPortDraft(event.target.value)}
              />
              <Button
                variant="secondary"
                size="compact"
                disabled={busy || !enabled || !addressDraft || !portDraft}
                onClick={() => saveListener(true)}
              >
                {t("settings.remote.saveConfig")}
              </Button>
            </>
          )}
        />
        <div className="cc-row cc-connections-notice">
          <IconShieldCheck aria-hidden="true" />
          <small>{t("settings.remote.notice.body")}</small>
        </div>
      </div>

      <div className="cc-group-head cc-subgroup-head">
        <h3 className="cc-group-title">{t("settings.remote.clients.title")}</h3>
        <span className="cc-spacer" />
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
      </div>
      <div className="cc-list">
        {clients.length === 0 ? (
          <SettingRow
            label={t("settings.remote.clients.none")}
            description={t("settings.remote.clients.description")}
          />
        ) : (
          clients.map((client) => (
            <RemoteClientRow
              key={client.id}
              client={client}
              locale={locale}
              busy={busy}
              onRotate={() => setConfirmRotate(client)}
              onRevoke={() => setConfirmRevoke(client)}
            />
          ))
        )}
      </div>

      <AccessibleDialog
        isOpen={showWarning}
        onClose={() => setShowWarning(false)}
        titleId="remote-warning-title"
        descriptionId="remote-warning-body"
        role="alertdialog"
        isBusy={busy}
        className="cc-dialog w-full max-w-lg"
      >
        <div className="cc-dialog-head">
          <IconAlertTriangle className="cc-dialog-warning-icon" aria-hidden="true" />
          <h2 id="remote-warning-title">{t("settings.remote.warning.title")}</h2>
        </div>
        <p id="remote-warning-body" className="cc-body">{t("settings.remote.warning.body")}</p>
        <div className="cc-ack-row">
          <Switch label={t("settings.remote.warning.ack")} checked={warningAck} onChange={setWarningAck} />
          <span>{t("settings.remote.warning.ack")}</span>
        </div>
        <div className="cc-dialog-actions">
          <Button variant="secondary" size="compact" onClick={() => setShowWarning(false)}>
            {t("settings.remote.warning.cancel")}
          </Button>
          <Button variant="primary" size="compact" disabled={!warningAck || busy} onClick={confirmEnable}>
            {t("settings.remote.warning.confirm")}
          </Button>
        </div>
      </AccessibleDialog>

      <AccessibleDialog
        isOpen={showPair}
        onClose={() => setShowPair(false)}
        titleId="remote-pair-title"
        isBusy={busy}
        className="cc-dialog w-full max-w-md"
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
              autoFocus
              required
            />
          </label>
          <div className="cc-list">
            <SettingRow label={t("settings.remote.pairModal.scopeStatus")} control={<Switch label={t("settings.remote.pairModal.scopeStatus")} checked disabled onChange={() => undefined} />} />
            <SettingRow label={t("settings.remote.pairModal.scopeReact")} control={<Switch label={t("settings.remote.pairModal.scopeReact")} checked disabled onChange={() => undefined} />} />
            <SettingRow
              label={t("settings.remote.pairModal.scopeSay")}
              control={<Switch label={t("settings.remote.pairModal.scopeSay")} checked={pairSayScope} onChange={setPairSayScope} />}
            />
          </div>
          <div className="cc-dialog-actions">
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
        id="remote-rotate"
        title={t("settings.remote.clients.confirmRotateTitle")}
        body={confirmRotate ? t("settings.remote.clients.confirmRotateBody", { name: confirmRotate.name }) : ""}
        confirmLabel={t("settings.remote.clients.rotate")}
        cancelLabel={t("settings.remote.warning.cancel")}
        busy={busy}
        onCancel={() => setConfirmRotate(null)}
        onConfirm={rotate}
      />
      <ConfirmDialog
        isOpen={Boolean(confirmRevoke)}
        id="remote-revoke"
        danger
        title={t("settings.remote.clients.confirmRevokeTitle")}
        body={confirmRevoke ? t("settings.remote.clients.confirmRevokeBody", { name: confirmRevoke.name }) : ""}
        confirmLabel={t("settings.remote.clients.revoke")}
        cancelLabel={t("settings.remote.warning.cancel")}
        busy={busy}
        onCancel={() => setConfirmRevoke(null)}
        onConfirm={revoke}
      />
    </section>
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
        <>
          <Button variant="secondary" size="compact" disabled={busy} onClick={onRotate}>
            {t("settings.remote.clients.rotate")}
          </Button>
          <Button variant="danger" size="compact" disabled={busy} onClick={onRevoke}>
            {t("settings.remote.clients.revoke")}
          </Button>
        </>
      )}
    />
  );
}

function ConfirmDialog({ isOpen, id, title, body, confirmLabel, cancelLabel, danger, busy, onCancel, onConfirm }: {
  readonly isOpen: boolean;
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly confirmLabel: string;
  readonly cancelLabel: string;
  readonly danger?: boolean;
  readonly busy: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}) {
  return (
    <AccessibleDialog
      isOpen={isOpen}
      onClose={onCancel}
      titleId={`${id}-title`}
      descriptionId={`${id}-body`}
      role="alertdialog"
      isBusy={busy}
      className="cc-dialog w-full max-w-md"
    >
      <div className="cc-dialog-head">
        <h2 id={`${id}-title`}>{title}</h2>
      </div>
      <p id={`${id}-body`} className="cc-body">{body}</p>
      <div className="cc-dialog-actions">
        <Button variant="secondary" size="compact" onClick={onCancel}>{cancelLabel}</Button>
        <Button variant={danger ? "danger" : "primary"} size="compact" disabled={busy} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </AccessibleDialog>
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
