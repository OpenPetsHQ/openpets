import { IconShieldExclamation } from "@tabler/icons-react";

import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { SettingRow, SettingsGroup } from "../shell/page-kit.js";
import { formatDate } from "./teams-state.js";
import type { TeamsSnapshot } from "./teams-types.js";

export type TeamOverviewSectionProps = {
  readonly snapshot: TeamsSnapshot;
  readonly pendingApprovalsCount: number;
  readonly onReviewPlugins: () => void;
};

/** What this device receives from its organization, and anything waiting on the user. */
export function TeamOverviewSection({ snapshot, pendingApprovalsCount, onReviewPlugins }: TeamOverviewSectionProps) {
  const { t } = useI18n();
  const hasPendingUpdate = snapshot.pendingRevision > snapshot.appliedRevision;
  const installationIdDisplay = snapshot.installationId ? `${snapshot.installationId.slice(0, 16)}…` : "—";

  return (
    <div className="cc-stack">
      {pendingApprovalsCount > 0 && (
        <div className="cc-team-callout warning">
          <IconShieldExclamation aria-hidden="true" />
          <div>
            <strong>{t("cc.teams.approvals.title")}</strong>
            <p>{t("cc.teams.approvals.body")}</p>
          </div>
          <Button variant="primary" size="compact" onClick={onReviewPlugins}>
            {t("cc.teams.approvals.review")}
          </Button>
        </div>
      )}

      <SettingsGroup title={t("cc.teams.overview.title")}>
        <SettingRow
          label={t("cc.teams.overview.status")}
          control={(
            <span className="cc-badges">
              <span className="cc-status cc-status-green">{t("cc.teams.overview.enrolled")}</span>
              {hasPendingUpdate && (
                <span className="cc-status cc-status-orange">
                  {t("cc.teams.overview.updatePending", { revision: snapshot.pendingRevision })}
                </span>
              )}
            </span>
          )}
        />
        <SettingRow
          label={t("cc.teams.overview.provides")}
          control={(
            <span className="cc-team-value">
              {t("cc.teams.overview.assets", { pets: snapshot.teamPets.length, plugins: snapshot.teamPlugins.length })}
            </span>
          )}
        />
        <SettingRow
          label={t("cc.teams.overview.lastSync")}
          control={<span className="cc-team-value">{formatDate(snapshot.lastSyncAt)}</span>}
        />
        <SettingRow
          label={t("cc.teams.overview.revision")}
          control={<span className="cc-team-value">{snapshot.appliedRevision}</span>}
        />
      </SettingsGroup>

      <SettingsGroup title={t("cc.teams.overview.device")}>
        <SettingRow
          label={t("cc.teams.overview.organizationId")}
          control={<code className="cc-team-code" title={snapshot.organizationId || ""}>{snapshot.organizationId || "—"}</code>}
        />
        <SettingRow
          label={t("cc.teams.overview.installationId")}
          control={<code className="cc-team-code" title={snapshot.installationId || ""}>{installationIdDisplay}</code>}
        />
      </SettingsGroup>

      <p className="cc-muted">{t("cc.teams.overview.privacy")}</p>
    </div>
  );
}
