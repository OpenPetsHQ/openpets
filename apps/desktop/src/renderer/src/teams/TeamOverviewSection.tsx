import { useState } from "react";
import { IconCheck, IconCopy, IconEye, IconEyeOff, IconShieldExclamation } from "@tabler/icons-react";

import { Button } from "../components/ui/Button.js";
import { useCopyFeedback } from "../hooks/useCopyFeedback.js";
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
  const { t, locale } = useI18n();
  const { copiedKey, copy } = useCopyFeedback(2000);
  const [revealInstallId, setRevealInstallId] = useState(false);

  const hasPendingUpdate = snapshot.pendingRevision > snapshot.appliedRevision;
  const orgId = snapshot.organizationId || "";
  const installId = snapshot.installationId || "";
  const installationIdDisplay = installId
    ? revealInstallId || installId.length <= 16
      ? installId
      : `${installId.slice(0, 16)}…`
    : "—";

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
          control={<span className="cc-team-value">{formatDate(snapshot.lastSyncAt, t, locale)}</span>}
        />
        <SettingRow
          label={t("cc.teams.overview.revision")}
          control={<span className="cc-team-value">{snapshot.appliedRevision}</span>}
        />
      </SettingsGroup>

      <SettingsGroup title={t("cc.teams.overview.device")}>
        <SettingRow
          label={t("cc.teams.overview.organizationId")}
          control={(
            <span className="cc-team-id-control">
              <code className="cc-team-code" title={orgId}>{orgId || "—"}</code>
              {orgId && (
                <button
                  type="button"
                  className="cc-icon-button"
                  aria-label={copiedKey === "org" ? t("integrations.mcp.copied") : t("cc.teams.overview.copyId")}
                  title={copiedKey === "org" ? t("integrations.mcp.copied") : t("cc.teams.overview.copyId")}
                  onClick={() => void copy(orgId, "org")}
                >
                  {copiedKey === "org" ? <IconCheck size={14} /> : <IconCopy size={14} />}
                </button>
              )}
            </span>
          )}
        />
        <SettingRow
          label={t("cc.teams.overview.installationId")}
          control={(
            <span className="cc-team-id-control">
              <code className={`cc-team-code ${revealInstallId ? "is-expanded" : ""}`} title={installId}>
                {installationIdDisplay}
              </code>
              {installId.length > 16 && (
                <button
                  type="button"
                  className="cc-icon-button"
                  aria-label={revealInstallId ? t("cc.teams.overview.hideId") : t("cc.teams.overview.revealId")}
                  title={revealInstallId ? t("cc.teams.overview.hideId") : t("cc.teams.overview.revealId")}
                  onClick={() => setRevealInstallId((revealed) => !revealed)}
                >
                  {revealInstallId ? <IconEyeOff size={14} /> : <IconEye size={14} />}
                </button>
              )}
              {installId && (
                <button
                  type="button"
                  className="cc-icon-button"
                  aria-label={copiedKey === "install" ? t("integrations.mcp.copied") : t("cc.teams.overview.copyId")}
                  title={copiedKey === "install" ? t("integrations.mcp.copied") : t("cc.teams.overview.copyId")}
                  onClick={() => void copy(installId, "install")}
                >
                  {copiedKey === "install" ? <IconCheck size={14} /> : <IconCopy size={14} />}
                </button>
              )}
            </span>
          )}
        />
      </SettingsGroup>

      <p className="cc-muted">{t("cc.teams.overview.privacy")}</p>
    </div>
  );
}
