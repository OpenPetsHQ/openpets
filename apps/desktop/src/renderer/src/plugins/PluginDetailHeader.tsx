import React from "react";
import {
  IconAlertTriangle,
  IconDownload,
  IconRefresh,
  IconRosetteDiscountCheck,
  IconShieldExclamation,
} from "@tabler/icons-react";

import type { MarketplaceDetail } from "../../../plugins/plugin-marketplace-types.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice, Switch } from "../shell/page-kit.js";
import {
  PluginIconTile,
  permissionLabel,
  pluginCanToggle,
  sensitivePermissions,
  type PluginHealth,
} from "./plugin-display.js";
import { MarketplaceHeroIcon, pluginSourceLabel } from "./PluginMarketplaceSections.js";
import type { SafePluginRecord } from "./plugin-types.js";

/**
 * Top identity header, toast/error notices, health warnings, and pending-update
 * permission escalation banner for PluginDetailPage.
 */
export function PluginDetailHeader({
  installedPlugin,
  marketplaceDetail,
  displayName,
  displayDescription,
  health,
  statusReason,
  updateAvailable,
  teamManaged,
  isBusy,
  error,
  message,
  onDismissError,
  onToggleEnabled,
  onInstall,
  onUpdate,
}: {
  readonly installedPlugin: SafePluginRecord | null;
  readonly marketplaceDetail: MarketplaceDetail | null;
  readonly displayName: string;
  readonly displayDescription: string;
  readonly health: PluginHealth | null;
  readonly statusReason: string | undefined;
  readonly updateAvailable: boolean;
  readonly teamManaged: boolean;
  readonly isBusy: boolean;
  readonly error: string;
  readonly message: string;
  readonly onDismissError: () => void;
  readonly onToggleEnabled: (enabled: boolean) => void;
  readonly onInstall: (id: string) => Promise<void>;
  readonly onUpdate: (plugin: SafePluginRecord) => Promise<void>;
}): React.ReactElement {
  const { t } = useI18n();
  return (
    <>
      <header className="cc-plugin-detail-head">
        <div className="cc-plugin-detail-identity">
          {installedPlugin ? (
            <PluginIconTile plugin={installedPlugin} size="large" />
          ) : (
            <MarketplaceHeroIcon url={marketplaceDetail?.iconUrl ?? null} />
          )}
          <div className="cc-plugin-detail-title">
            <h1>{displayName}</h1>
            {displayDescription && <p>{displayDescription}</p>}
            <span className="cc-badges">
              {installedPlugin ? (
                <>
                  <span className="cc-badge">{t("cc.plugins.detail.version", { version: installedPlugin.version })}</span>
                  <span className="cc-badge">{pluginSourceLabel(installedPlugin, t)}</span>
                  {installedPlugin.localOverride && (
                    <span className="cc-badge">{t("cc.plugins.badge.localOverride")}</span>
                  )}
                  {installedPlugin.catalogDeprecated && (
                    <span className="cc-badge cc-badge-danger">{t("plugins.badge.deprecated")}</span>
                  )}
                </>
              ) : marketplaceDetail ? (
                <>
                  <span className="cc-badge">{t("cc.plugins.detail.version", { version: marketplaceDetail.version })}</span>
                  <span className="cc-badge">{t("marketplace.by", { name: marketplaceDetail.publisher.displayName })}</span>
                  {marketplaceDetail.publisher.publisherType === "official" && (
                    <span className="cc-badge cc-badge-accent">
                      <IconRosetteDiscountCheck aria-hidden="true" />
                      {t("marketplace.official")}
                    </span>
                  )}
                </>
              ) : null}
            </span>
          </div>
        </div>

        <div className="cc-plugin-detail-head-actions">
          {installedPlugin ? (
            <>
              {updateAvailable && installedPlugin.source === "catalog" && (
                <Button
                  variant="primary"
                  size="compact"
                  icon={<IconRefresh />}
                  disabled={isBusy}
                  onClick={() => void onUpdate(installedPlugin)}
                >
                  {installedPlugin.update?.pendingApproval
                    ? t("cc.plugins.detail.approveUpdate")
                    : t("marketplace.update")}
                </Button>
              )}
              <div className="cc-plugin-detail-toggle">
                <span className="cc-plugin-detail-toggle-label">
                  {installedPlugin.enabled ? t("plugins.inspector.enabled") : t("plugins.inspector.disabled")}
                </span>
                <Switch
                  checked={installedPlugin.enabled}
                  label={t(installedPlugin.enabled ? "cc.plugins.row.turnOff" : "cc.plugins.row.turnOn", { name: displayName })}
                  disabled={isBusy || !pluginCanToggle(installedPlugin)}
                  onChange={onToggleEnabled}
                />
              </div>
            </>
          ) : marketplaceDetail ? (
            teamManaged ? (
              <span className="cc-market-state">{t("marketplace.teamManaged")}</span>
            ) : (
              <Button
                variant="primary"
                size="compact"
                icon={<IconDownload />}
                disabled={isBusy}
                onClick={() => void onInstall(marketplaceDetail.id)}
              >
                {isBusy ? t("marketplace.installing") : t("marketplace.installCompatible")}
              </Button>
            )
          ) : null}
        </div>
      </header>

      {error && <PageNotice tone="error" onDismiss={onDismissError}>{error}</PageNotice>}
      {message && <PageNotice tone="success">{message}</PageNotice>}

      {installedPlugin?.lastReloadError && (
        <div className="cc-notice is-error">
          <IconAlertTriangle aria-hidden="true" />
          <span>{installedPlugin.lastReloadError}</span>
        </div>
      )}

      {installedPlugin && health !== "on" && health !== "off" && statusReason && (
        <div className={`cc-notice ${health === "broken" ? "is-error" : "is-warning"}`}>
          <IconAlertTriangle aria-hidden="true" />
          <span>{statusReason}</span>
        </div>
      )}

      {installedPlugin?.update?.pendingApproval && (
        <div className="cc-plugin-pending-update">
          <div className="cc-plugin-pending-update-head">
            <IconShieldExclamation aria-hidden="true" />
            <strong>
              {t("cc.plugins.detail.pendingUpdateTitle", { version: installedPlugin.update.pendingApproval.version })}
            </strong>
          </div>
          <p>{t("cc.plugins.detail.pendingUpdateBody")}</p>
          {installedPlugin.update.pendingApproval.addedPermissions.length > 0 && (
            <div className="cc-plugin-pending-update-group">
              <strong>{t("cc.plugins.detail.addedPermissions")}</strong>
              <div className="cc-chip-row">
                {installedPlugin.update.pendingApproval.addedPermissions.map((permission) => {
                  const sensitive = sensitivePermissions.has(permission);
                  return (
                    <span key={permission} className={`cc-chip-static ${sensitive ? "sensitive" : ""}`}>
                      {sensitive && <IconShieldExclamation aria-hidden="true" />}
                      {permissionLabel(permission, t)}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
          {installedPlugin.update.pendingApproval.addedNetworkHosts.length > 0 && (
            <div className="cc-plugin-pending-update-group">
              <strong>{t("cc.plugins.detail.addedHosts")}</strong>
              <div className="cc-chip-row">
                {installedPlugin.update.pendingApproval.addedNetworkHosts.map((host) => (
                  <span key={host} className="cc-chip-static sensitive">{host}</span>
                ))}
              </div>
            </div>
          )}
          {(installedPlugin.update.pendingApproval.addedAuthScopes?.length ?? 0) > 0 && (
            <div className="cc-plugin-pending-update-group">
              <strong>{t("cc.plugins.detail.addedAuthScopes")}</strong>
              <div className="cc-chip-row">
                {installedPlugin.update.pendingApproval.addedAuthScopes!.map((scope) => (
                  <span key={scope} className="cc-chip-static sensitive">{scope}</span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
