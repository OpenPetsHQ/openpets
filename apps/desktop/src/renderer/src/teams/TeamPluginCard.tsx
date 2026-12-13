import { IconChevronDown, IconPuzzle, IconShieldCheck, IconWorld } from "@tabler/icons-react";

import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { isPluginIconDataUrl } from "../plugin-icon.js";
import { Switch } from "../shell/page-kit.js";
import {
  getPermissionDescription,
  getPermissionLabel,
  getPermissionTone,
  isSensitivePermission,
} from "./teams-state.js";
import type { TeamPluginEntry, TeamPluginPresentation } from "./teams-types.js";

export type TeamPluginCardProps = {
  readonly plugin: TeamPluginEntry;
  readonly presentation?: TeamPluginPresentation;
  readonly isApproving: boolean;
  readonly isToggling?: boolean;
  readonly isBusy: boolean;
  readonly isExpanded: boolean;
  readonly onApprove: (pluginId: string, approvalToken?: string) => void;
  readonly onSetEnabled?: (pluginId: string, enabled: boolean) => void;
  readonly onToggleDetails: (pluginId: string) => void;
};

/**
 * One team plugin as a list row. A plugin waiting for permission approval
 * shows what it asks for and the approve action in place; others show their
 * state, an on/off switch when the team made them optional, and their
 * permissions behind a toggle.
 */
export function TeamPluginCard({
  plugin,
  presentation,
  isApproving,
  isToggling,
  isBusy,
  isExpanded,
  onApprove,
  onSetEnabled,
  onToggleDetails,
}: TeamPluginCardProps) {
  const { t } = useI18n();
  const isBlocked = Boolean(plugin.permissionBlocked);
  const displayName = presentation?.name?.trim() || plugin.id;
  const iconDataUrl = isPluginIconDataUrl(presentation?.iconDataUrl) ? presentation.iconDataUrl : undefined;
  const requestedPermissions = plugin.requestedPermissions ?? [];
  const requestedNetworkHosts = plugin.requestedNetworkHosts ?? [];
  const requestedAuthScopes = plugin.requestedAuthScopes ?? [];
  const hasPermissions =
    requestedPermissions.length > 0
    || requestedNetworkHosts.length > 0
    || requestedAuthScopes.length > 0;
  const canToggle = !isBlocked && plugin.policy === "optional" && Boolean(onSetEnabled);
  const showPermissions = isBlocked || isExpanded;

  let statusLabel = t("cc.teams.plugin.off");
  let statusTone = "slate";
  if (isBlocked) {
    statusLabel = t("cc.teams.plugin.needsApproval");
    statusTone = "orange";
  } else if (plugin.enabled) {
    statusLabel = t("cc.teams.plugin.on");
    statusTone = "green";
  }

  return (
    <div className={`cc-team-plugin ${isBlocked ? "is-blocked" : ""}`}>
      <div className="cc-row">
        <span className="cc-team-plugin-icon" aria-hidden="true">
          {iconDataUrl ? <img src={iconDataUrl} alt="" draggable="false" /> : <IconPuzzle />}
        </span>
        <div className="cc-row-text">
          <strong>
            {displayName}
            <span className="cc-team-plugin-version">v{plugin.version}</span>
          </strong>
          <small>
            {plugin.policy === "required" ? t("cc.teams.plugin.required") : t("cc.teams.plugin.optional")}
            {displayName !== plugin.id ? ` · ${plugin.id}` : ""}
          </small>
        </div>
        <div className="cc-team-plugin-actions">
          <span className={`cc-status cc-status-${statusTone}`}>{statusLabel}</span>
          {!isBlocked && hasPermissions ? (
            <button
              type="button"
              className="cc-agent-toggle"
              aria-expanded={isExpanded}
              onClick={() => onToggleDetails(plugin.id)}
            >
              {t("cc.teams.plugin.permissions", { count: requestedPermissions.length })}
              <IconChevronDown aria-hidden="true" />
            </button>
          ) : (
            <span />
          )}
          {canToggle ? (
            <Switch
              checked={plugin.enabled}
              label={plugin.enabled ? t("cc.teams.plugin.disable", { name: displayName }) : t("cc.teams.plugin.enable", { name: displayName })}
              disabled={isBusy || Boolean(isToggling)}
              onChange={(enabled) => onSetEnabled?.(plugin.id, enabled)}
            />
          ) : (
            <span />
          )}
        </div>
      </div>

      {showPermissions && (
        <div className="cc-team-plugin-details">
          {isBlocked && (
            <p className="cc-muted">
              {plugin.policy === "required" ? t("cc.teams.plugin.approveRequired") : t("cc.teams.plugin.approveOptional")}
            </p>
          )}
          {requestedPermissions.length === 0 ? (
            <p className="cc-muted">{t("cc.teams.plugin.noPermissions")}</p>
          ) : (
            <ul className="cc-team-permissions">
              {requestedPermissions.map((permission) => (
                <li key={permission}>
                  <span className={`cc-status cc-status-${getPermissionTone(permission)}`}>
                    {getPermissionLabel(permission, t)}
                  </span>
                  <span className="cc-team-permission-text">{getPermissionDescription(permission)}</span>
                  {isSensitivePermission(permission) && (
                    <span className="cc-status cc-status-red">{t("cc.teams.plugin.sensitive")}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {requestedNetworkHosts.length > 0 && (
            <div className="cc-team-hosts">
              <span className="cc-muted">
                <IconWorld aria-hidden="true" />
                {t("cc.teams.plugin.networkHosts")}
              </span>
              {requestedNetworkHosts.map((host) => <code key={host}>{host}</code>)}
            </div>
          )}
          {requestedAuthScopes.length > 0 && (
            <div className="cc-team-hosts">
              <span className="cc-muted">
                <IconShieldCheck aria-hidden="true" />
                {t("cc.teams.plugin.authScopes")}
              </span>
              {requestedAuthScopes.map((scope) => <code key={scope}>{scope}</code>)}
            </div>
          )}
          {isBlocked ? (
            <div className="cc-actions">
              <Button
                variant="primary"
                size="compact"
                icon={<IconShieldCheck />}
                disabled={isBusy}
                onClick={() => onApprove(plugin.id, plugin.approvalToken)}
              >
                {isApproving
                  ? t("cc.teams.plugin.approving")
                  : plugin.policy === "required"
                    ? t("cc.teams.plugin.approveActivate")
                    : t("cc.teams.plugin.approve")}
              </Button>
              <span className="cc-muted">{t("cc.teams.plugin.thisDevice")}</span>
            </div>
          ) : (
            <p className="cc-team-approved">
              <IconShieldCheck aria-hidden="true" />
              {t("cc.teams.plugin.approved")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
