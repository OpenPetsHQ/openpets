import React from "react";
import { IconTool } from "@tabler/icons-react";

import { Button } from "../../components/ui/Button.js";
import { useCopyFeedback } from "../../hooks/useCopyFeedback.js";
import { PathField } from "../PathField.js";
import type { AgentSetupSnapshot } from "../types.js";
import {
  CodePreview,
  CopyableSnippet,
  DetailSection,
  Facts,
  RemoveButton,
  ReplaceButton,
  StatusText,
  type AgentDetailProps,
} from "./AgentDetailBlocks.js";
import {
  devinHookStatusTone,
  formatCodexTomlSnippet,
  formatHttpMcpCommand,
  readStdioMcpServer,
  type AgentsTranslate,
} from "./agent-status.js";

export function ClaudeDetails({ snapshot, isBusy, t, run, updatePath }: AgentDetailProps) {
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
                disabled={isBusy || snapshot.hookStatus.status === "not_installed"}
                onClick={() => run(t("integrations.busy.removingHooks"), "uninstall-hooks")}
              >
                {t("integrations.removeHooks")}
              </Button>
            </div>
          </div>
          <div className="cc-agent-extra">
            <div>
              <strong>{t("integrations.claudePermissionRequests")}</strong>
              <span className={`cc-status cc-status-${snapshot.hookStatus.interactivePermissionRequestsEnabled ? "green" : "blue"}`}>
                {t(snapshot.hookStatus.interactivePermissionRequestsEnabled
                  ? "integrations.claudePermissionRequestsEnabled"
                  : "integrations.claudePermissionRequestsDisabled")}
              </span>
            </div>
            <p className="cc-agent-extra-description">{t("integrations.claudePermissionRequestsDescription")}</p>
            <div className="cc-actions">
              <Button
                variant="secondary"
                size="compact"
                disabled={isBusy || !snapshot.hookStatus.valid || snapshot.hookStatus.status !== "installed" || !snapshot.hookStatus.asyncSupported}
                onClick={() => run(
                  t(snapshot.hookStatus.interactivePermissionRequestsEnabled
                    ? "integrations.busy.removingHooks"
                    : "integrations.busy.installingHooks"),
                  snapshot.hookStatus.interactivePermissionRequestsEnabled
                    ? "disable-interactive-permissions"
                    : "enable-interactive-permissions",
                )}
              >
                {t(snapshot.hookStatus.interactivePermissionRequestsEnabled
                  ? "integrations.disableClaudePermissionRequests"
                  : "integrations.enableClaudePermissionRequests")}
              </Button>
            </div>
          </div>
          <div className="cc-agent-extra">
            <div>
              <strong>{t("integrations.instructions")}</strong>
              <span className={`cc-status cc-status-${snapshot.memoryStatus.status === "installed" ? "green" : "blue"}`}>
                {snapshot.memoryStatus.status === "installed" ? t("cc.agents.state.installed") : t("cc.agents.state.notInstalled")}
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

export function OpenCodeDetails({ snapshot, isBusy, t, run, updatePath }: AgentDetailProps) {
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

export function OpenClawDetails({ snapshot, isBusy, confirmingAction, t, run, updatePath, setConfirmingAction }: AgentDetailProps) {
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

export function ZedDetails({ snapshot, isBusy, t, run }: AgentDetailProps) {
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

export function DevinDetails({ snapshot, isBusy, t, run, updatePath }: AgentDetailProps) {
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

export function PiDetails({ t }: { readonly t: AgentsTranslate }) {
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

export function GenericMcpDetails({ snapshot, t }: { readonly snapshot: AgentSetupSnapshot; readonly t: AgentsTranslate }) {
  const { copiedKey, copy } = useCopyFeedback(2000);
  const server = readStdioMcpServer(snapshot.preview.mcpJson, snapshot.selectedPetId);
  const jsonSnippet = JSON.stringify({ mcpServers: { openpets: { command: server.command, args: server.args } } }, null, 2);
  const codexSnippet = formatCodexTomlSnippet(server);
  const httpCommand = formatHttpMcpCommand(server);

  const handleCopy = (id: string, text: string) => {
    void copy(text, id);
  };

  return (
    <>
      <p className="cc-agent-status-text">{t("integrations.mcp.intro")}</p>
      <CopyableSnippet
        id="json"
        title={t("integrations.mcp.jsonConfig")}
        content={jsonSnippet}
        copiedId={copiedKey}
        onCopy={handleCopy}
        t={t}
      />
      <CopyableSnippet
        id="codex"
        title={t("integrations.mcp.codexConfig")}
        content={codexSnippet}
        copiedId={copiedKey}
        onCopy={handleCopy}
        t={t}
      />
      <CopyableSnippet
        id="http"
        title={t("integrations.mcp.httpServer")}
        description={t("integrations.mcp.httpHint")}
        content={httpCommand}
        copiedId={copiedKey}
        onCopy={handleCopy}
        t={t}
      />
    </>
  );
}
