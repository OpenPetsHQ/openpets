import React from "react";
import {
  IconChevronRight,
  IconDeviceFloppy,
  IconExternalLink,
  IconFolderOpen,
  IconPlayerPlay,
  IconRefresh,
  IconRotateClockwise,
  IconShieldExclamation,
  IconTrash,
} from "@tabler/icons-react";

import type { MarketplaceDetail } from "../../../plugins/plugin-marketplace-types.js";
import { SafeMarkdown } from "../components/SafeMarkdown.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice } from "../shell/page-kit.js";
import { PluginCommandForm } from "./PluginCommandForm.js";
import {
  ConfigFieldEditor,
  commandFieldToConfigField,
  initialConfigValue,
  materializeCommandDraft,
} from "./PluginConfigFields.js";
import { PluginInspectorSection } from "./PluginInspectorSection.js";
import {
  MarketplaceFactsGrid,
  MarketplaceReleasesSection,
  ScreenshotsSection,
  pluginCategoryLabel,
} from "./PluginMarketplaceSections.js";
import { PluginOverviewBlocks } from "./PluginOverviewBlocks.js";
import { PluginPresenterSetting } from "./PluginPresenterSetting.js";
import type { PluginsPageApi } from "./PluginsPage.js";
import { permissionLabel, sensitivePermissions, type PluginHealth } from "./plugin-display.js";
import type {
  PluginCommand,
  PluginConfig,
  PluginConfigField,
  PluginInspectorState,
  PluginOverview,
  SafePluginRecord,
} from "./plugin-types.js";

export type PluginDetailTab = "overview" | "settings" | "details";

/** Installed-plugin Overview, Settings, and Details/Inspector tab panels. */
export function PluginDetailTabs({
  tab,
  installedPlugin,
  health,
  updateAvailable,
  overview,
  overviewBusy,
  marketplaceDetail,
  effectiveReadme,
  selectedScreenshot,
  commandsOpen,
  activeCommand,
  commandDrafts,
  schemaEntries,
  configDraft,
  hasUnsavedConfig,
  showInspector,
  inspectorOpen,
  inspectorState,
  api,
  isBusy,
  onToggleCommandsOpen,
  onToggleInspectorOpen,
  onSelectScreenshot,
  onOverviewAction,
  onCommandTrigger,
  onRunCommand,
  onChangeCommandDraft,
  onClearActiveCommand,
  onChangeConfig,
  onSaveConfig,
  onDiscardConfig,
  onPickSound,
  onRefreshInspector,
  onResetData,
  onRefreshLocal,
  onReload,
  onUpdate,
  onOpenExternal,
  onStopLocalOverride,
  onUninstall,
  onMessage,
  onError,
}: {
  readonly tab: PluginDetailTab;
  readonly installedPlugin: SafePluginRecord;
  readonly health: PluginHealth | null;
  readonly updateAvailable: boolean;
  readonly overview: PluginOverview | null;
  readonly overviewBusy: boolean;
  readonly marketplaceDetail: MarketplaceDetail | null;
  readonly effectiveReadme: string;
  readonly selectedScreenshot: string | null;
  readonly commandsOpen: boolean;
  readonly activeCommand: PluginCommand | undefined;
  readonly commandDrafts: Readonly<Record<string, Record<string, unknown>>>;
  readonly schemaEntries: ReadonlyArray<readonly [string, PluginConfigField]>;
  readonly configDraft: PluginConfig;
  readonly hasUnsavedConfig: boolean;
  readonly showInspector: boolean;
  readonly inspectorOpen: boolean;
  readonly inspectorState: PluginInspectorState | null;
  readonly api: PluginsPageApi;
  readonly isBusy: boolean;
  readonly onToggleCommandsOpen: () => void;
  readonly onToggleInspectorOpen: () => void;
  readonly onSelectScreenshot: (url: string | null) => void;
  readonly onOverviewAction: (actionId: string) => void;
  readonly onCommandTrigger: (commandId: string) => void;
  readonly onRunCommand: (commandId: string, args?: Record<string, unknown>) => void;
  readonly onChangeCommandDraft: (commandId: string, fieldId: string, value: unknown) => void;
  readonly onClearActiveCommand: () => void;
  readonly onChangeConfig: (key: string, value: unknown) => void;
  readonly onSaveConfig: () => void;
  readonly onDiscardConfig: () => void;
  readonly onPickSound: (key: string) => Promise<void>;
  readonly onRefreshInspector: () => void;
  readonly onResetData: () => void;
  readonly onRefreshLocal: () => void;
  readonly onReload: () => void;
  readonly onUpdate: (plugin: SafePluginRecord) => Promise<void>;
  readonly onOpenExternal: (url: string) => void;
  readonly onStopLocalOverride: () => void;
  readonly onUninstall: () => void;
  readonly onMessage: (message: string) => void;
  readonly onError: (message: string) => void;
}): React.ReactElement | null {
  const { t } = useI18n();

  if (tab === "overview") {
    return (
      <div className="cc-plugin-detail-stack" role="tabpanel" aria-label={t("cc.plugins.detail.tab.overview")}>
        {!installedPlugin.enabled && (
          <div className="cc-ov-notice tone-neutral">
            <div className="cc-ov-notice-main">
              <div className="cc-ov-notice-copy">
                <strong>{t("cc.plugins.detail.disabledTitle")}</strong>
                <p>{t("cc.plugins.detail.disabledBody")}</p>
              </div>
            </div>
          </div>
        )}

        {installedPlugin.enabled && health === "on" && overview && (
          <PluginOverviewBlocks
            overview={overview}
            busy={isBusy || overviewBusy}
            onOverviewAction={onOverviewAction}
            onRunCommand={onCommandTrigger}
          />
        )}

        {activeCommand?.form && (
          <PluginCommandForm
            pluginId={installedPlugin.id}
            title={activeCommand.title}
            submitLabel={activeCommand.form.submitLabel || activeCommand.title}
            fields={activeCommand.form.fields.map((field) => ({ id: field.id, field: commandFieldToConfigField(field) }))}
            draft={materializeCommandDraft(activeCommand.form, commandDrafts[activeCommand.id])}
            busy={isBusy}
            onChange={(fieldId, value) => onChangeCommandDraft(activeCommand.id, fieldId, value)}
            onSubmit={(draft) => onRunCommand(activeCommand.id, draft)}
            onCancel={onClearActiveCommand}
          />
        )}

        {installedPlugin.enabled && health === "on" && !overview && installedPlugin.status?.text && (
          <div className="cc-list">
            <div className="cc-row">
              <div className="cc-row-text">
                <strong>{t("cc.plugins.detail.status")}</strong>
                <small>{installedPlugin.status.text}</small>
              </div>
            </div>
          </div>
        )}

        {installedPlugin.enabled && health === "on" && !!installedPlugin.commands?.length && (
          <CommandsSection
            commands={installedPlugin.commands}
            collapsible={Boolean(overview)}
            commandsOpen={commandsOpen}
            isBusy={isBusy}
            onToggleOpen={onToggleCommandsOpen}
            onTrigger={onCommandTrigger}
          />
        )}

        {marketplaceDetail && marketplaceDetail.screenshots.length > 0 && (
          <ScreenshotsSection
            detail={marketplaceDetail}
            selectedScreenshot={selectedScreenshot}
            onSelect={onSelectScreenshot}
          />
        )}

        {effectiveReadme && (
          <section className="cc-plugin-section cc-plugin-about-card">
            <h3>{t("marketplace.about")}</h3>
            <SafeMarkdown source={effectiveReadme} className="cc-market-text" />
          </section>
        )}
      </div>
    );
  }

  if (tab === "settings") {
    return (
      <div className="cc-plugin-detail-stack" role="tabpanel" aria-label={t("cc.plugins.detail.tab.settings")}>
        {!!installedPlugin.configErrors?.length && (
          <PageNotice tone="error">
            <span>
              <strong>{t("plugins.inspector.needsAttention")}</strong>
              {installedPlugin.configErrors.map((configError, index) => (
                <span key={index} className="cc-plugin-config-error">
                  {configError.message || configError.code || configError.path}
                </span>
              ))}
            </span>
          </PageNotice>
        )}

        {schemaEntries.length > 0 ? (
          <section className="cc-plugin-section cc-ov-card">
            <h3>{t("plugins.inspector.settings")}</h3>
            <div className="cc-plugin-form">
              {schemaEntries.map(([key, field]) => (
                <ConfigFieldEditor
                  key={key}
                  pluginId={installedPlugin.id}
                  fieldKey={key}
                  field={field}
                  value={configDraft[key] ?? initialConfigValue(field)}
                  onChange={(value) => onChangeConfig(key, value)}
                  onPickSound={() => onPickSound(key)}
                  spritePreviews={installedPlugin.spritePreviews}
                />
              ))}
            </div>
            <div className="cc-plugin-save-row">
              <Button
                variant="primary"
                size="compact"
                icon={<IconDeviceFloppy />}
                disabled={isBusy || !hasUnsavedConfig}
                onClick={onSaveConfig}
              >
                {t("cc.plugins.detail.save")}
              </Button>
              {hasUnsavedConfig && (
                <Button
                  variant="secondary"
                  size="compact"
                  disabled={isBusy}
                  onClick={onDiscardConfig}
                >
                  {t("cc.plugins.detail.discard")}
                </Button>
              )}
            </div>
          </section>
        ) : (
          <div className="cc-ov-card cc-ov-empty">
            <span>{t("cc.plugins.detail.noSettings")}</span>
          </div>
        )}

        <section className="cc-plugin-section cc-ov-card">
          <PluginPresenterSetting
            key={installedPlugin.id}
            pluginId={installedPlugin.id}
            api={api}
            disabled={isBusy}
            onStatusMessage={onMessage}
            onErrorMessage={onError}
          />
        </section>
      </div>
    );
  }

  return (
    <div className="cc-plugin-detail-stack" role="tabpanel" aria-label={t("cc.plugins.detail.tab.details")}>
      <section className="cc-plugin-section">
        <h3>{t("cc.plugins.detail.permissions")}</h3>
        {installedPlugin.approvedPermissions.length === 0 ? (
          <p className="cc-muted">{t("plugins.inspector.noPermissions")}</p>
        ) : (
          <div className="cc-chip-row">
            {installedPlugin.approvedPermissions.map((permission) => {
              const sensitive = sensitivePermissions.has(permission);
              return (
                <span key={permission} className={`cc-chip-static ${sensitive ? "sensitive" : ""}`}>
                  {sensitive && <IconShieldExclamation aria-hidden="true" />}
                  {permissionLabel(permission, t)}
                </span>
              );
            })}
          </div>
        )}
        {(installedPlugin.approvedAuthScopes?.length ?? 0) > 0 && (
          <div className="cc-plugin-pending-update-group">
            <strong>{t("cc.plugins.detail.authScopes")}</strong>
            <div className="cc-chip-row">
              {installedPlugin.approvedAuthScopes!.map((scope) => (
                <span key={scope} className="cc-chip-static">{scope}</span>
              ))}
            </div>
          </div>
        )}
      </section>

      {installedPlugin.source === "local" && installedPlugin.sourcePath && (
        <div className="cc-list">
          <div className="cc-row">
            <div className="cc-row-text">
              <strong>{t("plugins.inspector.sourceFolder")}</strong>
              <code className="cc-plugin-path">{installedPlugin.sourcePath}</code>
            </div>
            {api.revealPluginFolder && (
              <Button
                variant="secondary"
                size="compact"
                icon={<IconFolderOpen />}
                disabled={isBusy}
                onClick={() => {
                  void api.revealPluginFolder!(installedPlugin.id).catch((err: unknown) => {
                    onError(err instanceof Error ? err.message : String(err));
                  });
                }}
              >
                {t("cc.plugins.detail.revealFolder")}
              </Button>
            )}
          </div>
        </div>
      )}

      {marketplaceDetail && (
        <>
          <MarketplaceFactsGrid detail={marketplaceDetail} categoryLabel={(id) => pluginCategoryLabel(id, t)} />
          {marketplaceDetail.changelog && (
            <section className="cc-plugin-section">
              <h3>{t("marketplace.changelog")}</h3>
              <SafeMarkdown source={marketplaceDetail.changelog} className="cc-market-text" />
            </section>
          )}
          {marketplaceDetail.releases.length > 0 && (
            <MarketplaceReleasesSection detail={marketplaceDetail} />
          )}
        </>
      )}

      {showInspector && (
        <PluginInspectorSection
          inspectorOpen={inspectorOpen}
          inspectorState={inspectorState}
          isBusy={isBusy}
          onToggleOpen={onToggleInspectorOpen}
          onRefresh={onRefreshInspector}
          onResetData={onResetData}
        />
      )}

      <section className="cc-plugin-detail-foot">
        {installedPlugin.source === "local" && installedPlugin.sourcePath ? (
          <Button
            variant="secondary"
            size="compact"
            icon={<IconRotateClockwise />}
            disabled={isBusy}
            onClick={onRefreshLocal}
          >
            {t("cc.plugins.detail.refreshFolder")}
          </Button>
        ) : (
          <Button
            variant="secondary"
            size="compact"
            icon={<IconRotateClockwise />}
            disabled={isBusy}
            onClick={onReload}
          >
            {t("plugins.inspector.reload")}
          </Button>
        )}

        {installedPlugin.source === "catalog" && !updateAvailable && (
          <Button
            variant="secondary"
            size="compact"
            icon={<IconRefresh />}
            disabled={isBusy}
            onClick={() => void onUpdate(installedPlugin)}
          >
            {t("cc.plugins.detail.checkUpdate")}
          </Button>
        )}

        {marketplaceDetail && (
          <button
            type="button"
            className="cc-link-button"
            onClick={() => onOpenExternal(`https://openpets.dev/plugins/${encodeURIComponent(marketplaceDetail.id)}`)}
          >
            {t("marketplace.projectLinks")}
            <IconExternalLink aria-hidden="true" />
          </button>
        )}

        <span className="cc-spacer" />

        {installedPlugin.source === "local" && installedPlugin.localOverride ? (
          <Button variant="secondary" size="compact" disabled={isBusy} onClick={onStopLocalOverride}>
            {t("cc.plugins.detail.stopLocalOverride")}
          </Button>
        ) : !installedPlugin.bundled ? (
          <Button variant="danger" size="compact" icon={<IconTrash />} disabled={isBusy} onClick={onUninstall}>
            {t("plugins.inspector.uninstall")}
          </Button>
        ) : null}
      </section>
    </div>
  );
}

function CommandsSection({
  commands,
  collapsible,
  commandsOpen,
  isBusy,
  onToggleOpen,
  onTrigger,
}: {
  readonly commands: readonly PluginCommand[];
  readonly collapsible: boolean;
  readonly commandsOpen: boolean;
  readonly isBusy: boolean;
  readonly onToggleOpen: () => void;
  readonly onTrigger: (commandId: string) => void;
}) {
  const { t } = useI18n();
  const list = (
    <div className="cc-list">
      {commands.map((command) => (
        <div key={command.id} className="cc-row">
          <div className="cc-row-text">
            <strong>{command.title}</strong>
            {command.description && <small>{command.description}</small>}
          </div>
          <Button
            variant="secondary"
            size="compact"
            icon={<IconPlayerPlay />}
            disabled={isBusy}
            onClick={() => onTrigger(command.id)}
          >
            {t("cc.plugins.detail.run")}
          </Button>
        </div>
      ))}
    </div>
  );

  if (collapsible) {
    return (
      <section className="cc-plugin-section">
        <button
          type="button"
          className="cc-plugin-inspector-toggle"
          aria-expanded={commandsOpen}
          onClick={onToggleOpen}
        >
          <IconChevronRight className={`cc-plugin-inspector-chevron ${commandsOpen ? "is-open" : ""}`} aria-hidden="true" />
          <h3>{t("cc.plugins.detail.allCommands")}</h3>
        </button>
        {commandsOpen && list}
      </section>
    );
  }

  return (
    <section className="cc-plugin-section">
      <h3>{t("plugins.inspector.commands")}</h3>
      {list}
    </section>
  );
}
