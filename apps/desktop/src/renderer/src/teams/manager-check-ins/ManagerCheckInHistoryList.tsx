import {
  IconCheck,
  IconHeartHandshake,
  IconHelpCircle,
  IconMessage,
  IconMoodConfuzed,
  IconMoodEmpty,
  IconMoodSad,
  IconMoodSmile,
  IconRefresh,
} from "@tabler/icons-react";

import { Button } from "../../components/ui/Button.js";
import { useI18n } from "../../i18n.js";
import type {
  ManagerCheckInFeelingCode,
  ManagerCheckInSubmission,
} from "../teams-types.js";
import {
  FEELING_CONFIGS,
  formatRelativeDate,
  formatSubmissionDate,
  getFeelingLabel,
} from "./manager-check-ins-state.js";

export type ManagerCheckInHistoryListProps = {
  readonly submissions: readonly ManagerCheckInSubmission[];
  readonly hasMore: boolean;
  readonly isLoadingMore: boolean;
  readonly onLoadMore: () => void;
};

function renderFeelingIcon(code: ManagerCheckInFeelingCode) {
  switch (code) {
    case "good":
      return <IconMoodSmile size={14} aria-hidden="true" />;
    case "steady":
      return <IconMoodEmpty size={14} aria-hidden="true" />;
    case "stretched":
      return <IconMoodConfuzed size={14} aria-hidden="true" />;
    case "struggling":
      return <IconMoodSad size={14} aria-hidden="true" />;
    case "need_support":
      return <IconHelpCircle size={14} aria-hidden="true" />;
  }
}

function HistorySubmissionCard({
  submission,
}: {
  readonly submission: ManagerCheckInSubmission;
}) {
  const { t, locale } = useI18n();
  const config = FEELING_CONFIGS[submission.feelingCode];
  const label = getFeelingLabel(submission.feelingCode, submission.scheduleSnapshot);
  const relativeTime = formatRelativeDate(submission.submittedAt, t, locale);
  const formattedDate = formatSubmissionDate(submission.submittedAt, locale);
  const isNeedSupport = submission.feelingCode === "need_support";

  return (
    <article className={`cc-checkin-card ${isNeedSupport ? "is-support" : ""}`}>
      <div className="cc-checkin-card-head">
        <div className="cc-checkin-card-lead">
          <span className={`cc-checkin-badge tone-${config.tone}`}>
            {renderFeelingIcon(submission.feelingCode)}
            <span>{label}</span>
          </span>
          {submission.scheduleSnapshot.title && (
            <strong className="cc-checkin-title">{submission.scheduleSnapshot.title}</strong>
          )}
        </div>
        <div className="cc-checkin-time" title={formattedDate}>
          <span>{relativeTime}</span>
          <span aria-hidden="true">·</span>
          <time dateTime={submission.submittedAt}>{formattedDate}</time>
        </div>
      </div>

      {submission.note ? (
        <div className="cc-checkin-note">
          <IconMessage size={14} aria-hidden="true" />
          <p>{submission.note}</p>
        </div>
      ) : (
        <p className="cc-checkin-no-note">{t("teams.checkIn.history.noNote")}</p>
      )}

      {submission.scheduleSnapshot.acknowledgement && (
        <div className="cc-checkin-card-foot">
          <span className="cc-checkin-ack">
            <IconCheck size={12} aria-hidden="true" />
            <span>{submission.scheduleSnapshot.acknowledgement}</span>
          </span>
          <span className="cc-checkin-rev">
            {t("teams.checkIn.history.revBadge", {
              revision: submission.scheduleRevision,
            })}
          </span>
        </div>
      )}
    </article>
  );
}

export function ManagerCheckInHistoryList({
  submissions,
  hasMore,
  isLoadingMore,
  onLoadMore,
}: ManagerCheckInHistoryListProps) {
  const { t } = useI18n();

  if (submissions.length === 0) {
    return (
      <div className="cc-checkin-empty">
        <span className="cc-panel-icon" aria-hidden="true">
          <IconHeartHandshake size={20} />
        </span>
        <strong>{t("teams.checkIn.history.emptyTitle")}</strong>
        <p>{t("teams.checkIn.history.emptyDescription")}</p>
      </div>
    );
  }

  return (
    <div className="cc-stack">
      <div className="cc-checkin-list">
        {submissions.map((submission) => (
          <HistorySubmissionCard
            key={submission.id || submission.clientGeneratedId}
            submission={submission}
          />
        ))}
      </div>

      {hasMore && (
        <div className="cc-checkin-more">
          <Button
            variant="secondary"
            size="compact"
            icon={isLoadingMore ? <IconRefresh size={14} /> : undefined}
            disabled={isLoadingMore}
            onClick={onLoadMore}
          >
            {isLoadingMore
              ? t("teams.checkIn.history.loadingOlder")
              : t("teams.checkIn.history.loadOlder")}
          </Button>
        </div>
      )}
    </div>
  );
}
