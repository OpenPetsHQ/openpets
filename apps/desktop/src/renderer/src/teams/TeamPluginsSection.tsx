import { useI18n } from "../i18n.js";
import { IllustratedEmpty } from "../shell/page-kit.js";
import { TeamPluginCard } from "./TeamPluginCard.js";
import type { TeamPluginEntry, TeamPluginPresentation } from "./teams-types.js";

export type TeamPluginsSectionProps = {
  readonly plugins: readonly TeamPluginEntry[];
  readonly presentations: ReadonlyMap<string, TeamPluginPresentation>;
  readonly busy: boolean;
  readonly approvingPluginId: string | null;
  readonly togglingPluginId?: string | null;
  readonly expandedPluginDetails: Record<string, boolean>;
  readonly onApprovePluginPermissions: (pluginId: string, approvalToken?: string) => void;
  readonly onSetPluginEnabled?: (pluginId: string, enabled: boolean) => void;
  readonly onTogglePluginDetails: (pluginId: string) => void;
};

/** Plugins the organization provisions. Plugins waiting for approval come first. */
export function TeamPluginsSection({
  plugins,
  presentations,
  busy,
  approvingPluginId,
  togglingPluginId,
  expandedPluginDetails,
  onApprovePluginPermissions,
  onSetPluginEnabled,
  onTogglePluginDetails,
}: TeamPluginsSectionProps) {
  const { t } = useI18n();

  if (plugins.length === 0) {
    return (
      <IllustratedEmpty
        art="empty-plugins"
        title={t("cc.teams.plugins.emptyTitle")}
        body={t("cc.teams.plugins.emptyBody")}
      />
    );
  }

  const ordered = [...plugins].sort((left, right) => Number(Boolean(right.permissionBlocked)) - Number(Boolean(left.permissionBlocked)));

  return (
    <section className="cc-group">
      <p className="cc-muted">{t("cc.teams.plugins.description")}</p>
      <div className="cc-list">
        {ordered.map((plugin) => (
          <TeamPluginCard
            key={plugin.id}
            plugin={plugin}
            presentation={presentations.get(plugin.id)}
            isApproving={approvingPluginId === plugin.id}
            isToggling={togglingPluginId === plugin.id}
            isBusy={busy}
            isExpanded={Boolean(expandedPluginDetails[plugin.id])}
            onApprove={onApprovePluginPermissions}
            onSetEnabled={onSetPluginEnabled}
            onToggleDetails={onTogglePluginDetails}
          />
        ))}
      </div>
    </section>
  );
}
