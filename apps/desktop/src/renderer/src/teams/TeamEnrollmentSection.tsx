import type React from "react";
import { IconMailOpened, IconRefresh } from "@tabler/icons-react";

import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice } from "../shell/page-kit.js";
import { formatDate, isEnrollmentActionable, isEnrollmentExpired } from "./teams-state.js";
import type { TeamsSnapshot } from "./teams-types.js";

export type TeamEnrollmentSectionProps = {
  readonly snapshot: TeamsSnapshot;
  readonly enrolling: boolean;
  readonly busy: boolean;
  readonly loading: boolean;
  readonly displayNameInput: string;
  readonly onDisplayNameChange: (value: string) => void;
  readonly onEnrollSubmit: (event?: React.FormEvent) => void;
  readonly onRefreshStatus: () => void;
  readonly onDiscardEnrollment: () => void;
};

/** An invitation is waiting: name this computer and join, or discard it. */
export function TeamEnrollmentSection({
  snapshot,
  enrolling,
  busy,
  loading,
  displayNameInput,
  onDisplayNameChange,
  onEnrollSubmit,
  onRefreshStatus,
  onDiscardEnrollment,
}: TeamEnrollmentSectionProps) {
  const { t, locale } = useI18n();
  const expired = isEnrollmentExpired(snapshot);
  const isSubmitDisabled = busy || !isEnrollmentActionable(snapshot, displayNameInput);
  const organization = snapshot.pendingOrganizationName || snapshot.pendingOrganizationId;

  return (
    <section className="cc-team-invite">
      <div className="cc-team-invite-head">
        <span className="cc-panel-icon" aria-hidden="true"><IconMailOpened size={18} /></span>
        <div className="cc-team-invite-copy">
          <h2>{organization ? t("cc.teams.invite.titleWithOrg", { name: organization }) : t("cc.teams.invite.title")}</h2>
          <p className="cc-muted">{t("cc.teams.invite.body")}</p>
          {snapshot.pendingEnrollmentExpiresAt && !expired && (
            <p className="cc-muted">
              {t("cc.teams.invite.expires", { date: formatDate(snapshot.pendingEnrollmentExpiresAt, t, locale) })}
            </p>
          )}
        </div>
      </div>

      {expired && (
        <PageNotice tone="warning">{t("cc.teams.invite.expiredBody")}</PageNotice>
      )}

      <form className="cc-team-invite-form" onSubmit={onEnrollSubmit}>
        <label htmlFor="team-device-name">
          <span>{t("cc.teams.invite.deviceName")}</span>
          <span className="cc-count">{displayNameInput.length}/80</span>
        </label>
        <input
          id="team-device-name"
          className="cc-input"
          type="text"
          maxLength={80}
          value={displayNameInput}
          onChange={(event) => onDisplayNameChange(event.target.value)}
          placeholder={t("cc.teams.invite.devicePlaceholder")}
          disabled={busy || expired}
          autoFocus={!expired}
        />
        <p className="cc-muted">{t("cc.teams.invite.separate")}</p>
        <div className="cc-actions">
          <Button variant="primary" size="compact" type="submit" disabled={isSubmitDisabled}>
            {enrolling ? t("cc.teams.invite.joining") : t("cc.teams.invite.join")}
          </Button>
          <Button variant="secondary" size="compact" disabled={busy} onClick={onDiscardEnrollment}>
            {t("cc.teams.invite.discard")}
          </Button>
          <span className="cc-spacer" />
          <button type="button" className="cc-link-button" disabled={busy || loading} onClick={onRefreshStatus}>
            <IconRefresh aria-hidden="true" />
            {t("cc.teams.invite.refresh")}
          </button>
        </div>
      </form>
    </section>
  );
}
