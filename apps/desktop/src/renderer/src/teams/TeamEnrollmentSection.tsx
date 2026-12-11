import type React from "react";
import { IconArrowUpRight, IconLink, IconMailOpened, IconRefresh, IconShieldCheck } from "@tabler/icons-react";

import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { formatDate, isEnrollmentActionable } from "./teams-state.js";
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
  readonly onOpenOrganizationsPage?: () => void;
};

/**
 * Before this device belongs to a team: either an invitation is waiting for a
 * device name, or nothing is pending and the page explains invitation links.
 */
export function TeamEnrollmentSection(props: TeamEnrollmentSectionProps) {
  if (props.snapshot.pendingEnrollment && !props.snapshot.enrolled) {
    return <PendingInvitation {...props} />;
  }
  return <NoInvitation {...props} />;
}

function PendingInvitation({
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
  const { t } = useI18n();
  const isSubmitDisabled = busy || !isEnrollmentActionable(snapshot, displayNameInput);
  const organization = snapshot.pendingOrganizationName || snapshot.pendingOrganizationId;

  return (
    <section className="cc-team-invite">
      <div className="cc-team-invite-head">
        <span className="cc-panel-icon" aria-hidden="true"><IconMailOpened /></span>
        <div>
          <h2>{organization ? t("cc.teams.invite.titleWithOrg", { name: organization }) : t("cc.teams.invite.title")}</h2>
          <p className="cc-muted">{t("cc.teams.invite.body")}</p>
          {snapshot.pendingEnrollmentExpiresAt && (
            <p className="cc-muted">{t("cc.teams.invite.expires", { date: formatDate(snapshot.pendingEnrollmentExpiresAt) })}</p>
          )}
        </div>
      </div>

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
          disabled={busy}
          autoFocus
        />
        <p className="cc-muted">{t("cc.teams.invite.separate")}</p>
        <div className="cc-actions">
          <Button variant="primary" type="submit" disabled={isSubmitDisabled}>
            {enrolling ? t("cc.teams.invite.joining") : t("cc.teams.invite.join")}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={onDiscardEnrollment}>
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

function NoInvitation({ loading, onRefreshStatus, onOpenOrganizationsPage }: TeamEnrollmentSectionProps) {
  const { t } = useI18n();
  const steps = [
    { icon: <IconMailOpened />, title: t("cc.teams.join.step1.title"), body: t("cc.teams.join.step1.body") },
    { icon: <IconLink />, title: t("cc.teams.join.step2.title"), body: t("cc.teams.join.step2.body") },
    { icon: <IconRefresh />, title: t("cc.teams.join.step3.title"), body: t("cc.teams.join.step3.body") },
  ];

  return (
    <div className="cc-stack">
      <section className="cc-team-join">
        <h2>{t("cc.teams.join.title")}</h2>
        <p className="cc-muted">{t("cc.teams.join.body")}</p>
        <ol className="cc-team-steps">
          {steps.map((step, index) => (
            <li key={step.title}>
              <span className="cc-team-step-icon" aria-hidden="true">{step.icon}</span>
              <div>
                <strong>{index + 1}. {step.title}</strong>
                <small>{step.body}</small>
              </div>
            </li>
          ))}
        </ol>
        <div className="cc-actions">
          <Button variant="secondary" size="compact" icon={<IconRefresh />} disabled={loading} onClick={onRefreshStatus}>
            {t("cc.teams.join.check")}
          </Button>
        </div>
      </section>

      <div className="cc-team-footnotes">
        <p className="cc-foot-note">
          <IconShieldCheck />
          <span>{t("cc.teams.join.privacy")}</span>
        </p>
        {onOpenOrganizationsPage && (
          <button type="button" className="cc-link-button" onClick={onOpenOrganizationsPage}>
            {t("cc.teams.join.organizations")}
            <IconArrowUpRight aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
