import React, { useState } from "react";
import {
  IconArrowsShuffle,
  IconAt,
  IconAward,
  IconBell,
  IconCheck,
  IconCoins,
  IconFlag,
  IconHeartFilled,
  IconMessageCircleFilled,
  IconPawFilled,
  IconPuzzle,
  IconSpeakerphone,
  IconTrophy,
  IconUserPlus,
  type Icon,
} from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { PetChoiceRound, StudioChallengeSummary, StudioNotification } from "../../../studio/studio-contract.js";
import type { SupportMessage } from "../../../support/support-contract.js";
import openPetsAvatarUrl from "../../../../assets/openpets-avatar.webp";
import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { PawTrail } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";
import { IllustratedEmpty, LoadFailed, PageHeader, type PageTab, PageTabs } from "../shell/page-kit.js";
import { useErrorToast } from "../shell/toasts.js";
import { resolveChallengeArt } from "./challenge-art.js";
import { creatorBadgeArt } from "./creator-badges.js";
import { BOARD_LOOKS } from "./leaderboard-boards.js";
import { FeedCommentsDialog } from "./FeedCommentsDialog.js";
import { NextPage } from "./NextPage.js";
import { describeNotification, notificationBoard, type NotificationTarget, type NotificationView } from "./notification-view.js";
import { formatTimeAgo, formatTimeLeft, useMinuteClock } from "./time-left.js";
import type { CommunityAttention, CommunityEvents } from "./use-community-attention.js";
import { useNotifications } from "./use-notifications.js";
import { type OfficialNews, WhatsNewTab } from "./WhatsNewTab.js";
import "./feed-page.css";
import "./challenges.css";
import "./notifications-page.css";

const VOTE_PET_COUNT = 3;

export type NotificationsTabId = "for-you" | "whats-new";

type CommentsTarget = Extract<NotificationTarget, { type: "comments" }>;

interface KindLook {
  readonly icon: Icon;
  readonly tone: "love" | "talk" | "people" | "prize" | "good" | "alert";
}

const KIND_LOOKS: Readonly<Record<string, KindLook>> = {
  heart: { icon: IconHeartFilled, tone: "love" },
  moment_heart: { icon: IconHeartFilled, tone: "love" },
  comment: { icon: IconMessageCircleFilled, tone: "talk" },
  reply: { icon: IconMessageCircleFilled, tone: "talk" },
  mention: { icon: IconAt, tone: "talk" },
  follow: { icon: IconUserPlus, tone: "people" },
  remix: { icon: IconArrowsShuffle, tone: "people" },
  playdate: { icon: IconPawFilled, tone: "people" },
  challenge_won: { icon: IconTrophy, tone: "prize" },
  leaderboard_place: { icon: IconTrophy, tone: "prize" },
  badge: { icon: IconAward, tone: "prize" },
  pet_choice: { icon: IconPawFilled, tone: "prize" },
  photo_pet_ready: { icon: IconPawFilled, tone: "prize" },
  reward: { icon: IconCoins, tone: "good" },
  plugin_approved: { icon: IconCheck, tone: "good" },
  plugin_rejected: { icon: IconPuzzle, tone: "alert" },
  plugin_withdrawn: { icon: IconPuzzle, tone: "alert" },
  plugin_review_reply: { icon: IconPuzzle, tone: "talk" },
  issue: { icon: IconFlag, tone: "alert" },
};

const DEFAULT_LOOK: KindLook = { icon: IconBell, tone: "talk" };

/** For you: open votes and challenges, and personal activity once signed in. What's new: news from OpenPets. */
export function NotificationsPage({
  api,
  active,
  tab,
  onSelectTab,
  news,
  signedIn,
  viewerUsername,
  attention,
  supportReply,
  onOpenSupport,
  onOpenPetVote,
  onOpenTarget,
  onSignIn,
}: {
  readonly api: ControlCenterApi;
  /** False while a page opened from here covers this one. */
  readonly active: boolean;
  readonly tab: NotificationsTabId;
  readonly onSelectTab: (tab: NotificationsTabId) => void;
  readonly news: OfficialNews;
  readonly signedIn: boolean;
  readonly viewerUsername: string | null;
  readonly attention: CommunityAttention;
  /** The newest unread reply from the OpenPets team. */
  readonly supportReply: SupportMessage | null;
  readonly onOpenSupport: () => void;
  readonly onOpenPetVote: () => void;
  readonly onOpenTarget: (target: Exclude<NotificationTarget, CommentsTarget>) => void;
  readonly onSignIn: () => void;
}) {
  const { t } = useI18n();
  const showsActivity = active && tab === "for-you";
  const notifications = useNotifications({ api, enabled: showsActivity && signedIn, attention });
  const [commentsTarget, setCommentsTarget] = useState<CommentsTarget | null>(null);
  const { items, newIds, loaded, error, nextCursor } = notifications;
  useErrorToast(showsActivity && items.length > 0 ? error : null, {
    action: { label: t("common.retry"), onClick: notifications.reload },
  });
  const newItems = items.filter((item) => newIds.has(item.id));
  const earlierItems = items.filter((item) => !newIds.has(item.id));

  function openTarget(target: NotificationTarget): void {
    if (target.type === "comments") {
      setCommentsTarget(target);
    } else {
      onOpenTarget(target);
    }
  }

  function renderActivity(): React.ReactNode {
    if (!signedIn) {
      return (
        <IllustratedEmpty
          art="empty-notifications"
          title={t("cc.feed.notifications.signInTitle")}
          body={t("cc.feed.notifications.signInBody")}
          actions={<Button variant="primary" onClick={onSignIn}>{t("cc.account.signIn")}</Button>}
        />
      );
    }
    if (items.length === 0 && error !== null) {
      return <LoadFailed message={error} onRetry={notifications.reload} />;
    }
    if (items.length === 0) {
      return loaded ? (
        <IllustratedEmpty
          art="empty-notifications"
          title={t("cc.feed.notifications.emptyTitle")}
          body={t("cc.feed.notifications.emptyBody")}
        />
      ) : (
        <div className="cc-page-loading"><PawTrail /></div>
      );
    }
    return (
      <>
        <NotificationGroup
          title={t("cc.feed.notifications.new")}
          items={newItems}
          viewerUsername={viewerUsername}
          onOpen={openTarget}
        />
        <NotificationGroup
          title={t("cc.feed.notifications.earlier")}
          items={earlierItems}
          viewerUsername={viewerUsername}
          onOpen={openTarget}
        />
        {nextCursor !== null && (
          <NextPage
            cursor={nextCursor}
            loading={notifications.loadingMore}
            failed={notifications.loadMoreFailed}
            onLoadMore={notifications.loadMore}
          />
        )}
      </>
    );
  }

  const waitingForYou = attention.unreadNotifications + attention.unseenEventCount;
  const tabs: readonly PageTab<NotificationsTabId>[] = [
    {
      id: "for-you",
      label: t("cc.feed.notifications.tab.forYou"),
      icon: <IconBell />,
      dot: tab !== "for-you" && (waitingForYou > 0 || supportReply !== null),
    },
    {
      id: "whats-new",
      label: t("cc.feed.notifications.tab.whatsNew"),
      icon: <IconSpeakerphone />,
      dot: tab !== "whats-new" && news.unreadIds.length > 0,
    },
  ];

  return (
    <div className="cc-page cc-notifications-page">
      <PageHeader
        title={t("cc.nav.notifications")}
        description={t("cc.feed.notifications.subtitle")}
        art="notifications"
      />

      <PageTabs label={t("cc.nav.notifications")} tabs={tabs} value={tab} onChange={onSelectTab} />

      {tab === "whats-new" ? (
        <WhatsNewTab news={news} active={active} />
      ) : (
        <>
          <OpenEvents
            events={attention.events}
            onOpenPetVote={onOpenPetVote}
            onOpenChallenge={(slug) => onOpenTarget({ type: "challenge", slug })}
          />

          {supportReply && <SupportReply reply={supportReply} onOpen={onOpenSupport} />}

          {renderActivity()}
        </>
      )}

      <FeedCommentsDialog
        target={commentsTarget}
        signedIn={signedIn}
        onClose={() => setCommentsTarget(null)}
        onLoadThread={(kind, id) => api.listFeedComments({ kind, id })}
        onAddComment={(kind, id, body) => api.addFeedComment({ kind, id, body })}
        onDeleteComment={(commentId) => api.deleteFeedComment(commentId)}
        onRequireSignIn={onSignIn}
        onOpenCreator={(username) => {
          setCommentsTarget(null);
          onOpenTarget({ type: "creator", username });
        }}
      />
    </div>
  );
}

function OpenEvents({ events, onOpenPetVote, onOpenChallenge }: {
  readonly events: CommunityEvents;
  readonly onOpenPetVote: () => void;
  readonly onOpenChallenge: (slug: string) => void;
}) {
  const { t } = useI18n();
  const nowSeconds = useMinuteClock();
  const { vote, challenge } = events;
  if (vote === null && challenge === null) {
    return null;
  }
  return (
    <section className="cc-notif-events" aria-label={t("cc.feed.now.label")}>
      {vote && <VoteEvent round={vote} nowSeconds={nowSeconds} onOpen={onOpenPetVote} />}
      {challenge && (
        <ChallengeEvent
          challenge={challenge}
          nowSeconds={nowSeconds}
          onOpen={() => onOpenChallenge(challenge.slug)}
        />
      )}
    </section>
  );
}

/** It stays here until the conversation is opened, unlike activity, which counts as read once shown. */
function SupportReply({ reply, onOpen }: { readonly reply: SupportMessage; readonly onOpen: () => void }) {
  const { t, locale } = useI18n();
  return (
    <div className="cc-notif-list">
      <button type="button" className="cc-notif-row" onClick={onOpen}>
        <span className="cc-notif-picture" aria-hidden="true">
          <img src={openPetsAvatarUrl} alt="" />
          <span className="cc-notif-sign is-talk"><IconMessageCircleFilled size={11} /></span>
        </span>
        <span className="cc-notif-copy">
          <span className="cc-notif-text">{t("cc.support.replied")}</span>
          <span className="cc-notif-quote">{reply.body}</span>
        </span>
        <time className="cc-notif-time">{formatTimeAgo(reply.createdAt, locale)}</time>
      </button>
    </div>
  );
}

function VoteEvent({ round, nowSeconds, onOpen }: {
  readonly round: PetChoiceRound;
  readonly nowSeconds: number;
  readonly onOpen: () => void;
}) {
  const { t } = useI18n();
  const pictures = round.candidates
    .map((candidate) => safeStudioMediaUrl(candidate.imageUrl ?? undefined))
    .filter((url) => url !== undefined)
    .slice(0, VOTE_PET_COUNT);
  return (
    <button type="button" className="cc-notif-event is-vote" onClick={onOpen}>
      <span className="cc-notif-event-copy">
        <span className="cc-notif-event-kicker">{t("cc.feed.notifications.voteOpen")}</span>
        <strong>{round.theme}</strong>
        {round.closesAt !== null && <span>{formatTimeLeft(round.closesAt - nowSeconds, t)}</span>}
      </span>
      <span className="cc-notif-event-pets" aria-hidden="true">
        {pictures.map((url) => <img key={url} src={url} alt="" />)}
      </span>
    </button>
  );
}

function ChallengeEvent({ challenge, nowSeconds, onOpen }: {
  readonly challenge: StudioChallengeSummary;
  readonly nowSeconds: number;
  readonly onOpen: () => void;
}) {
  const { t } = useI18n();
  const art = resolveChallengeArt(challenge);
  return (
    <button type="button" className={`cc-notif-event is-challenge ${art.toneClass}`} onClick={onOpen}>
      <span className="cc-notif-event-copy">
        <span className="cc-notif-event-kicker">{t("cc.feed.notifications.challengeOpen")}</span>
        <strong>{challenge.title}</strong>
        <span>{formatTimeLeft(challenge.endsAt - nowSeconds, t)}</span>
      </span>
      <img src={art.imageUrl} alt="" className={`cc-notif-event-art is-${art.kind}`} />
    </button>
  );
}

function NotificationGroup({ title, items, viewerUsername, onOpen }: {
  readonly title: string;
  readonly items: readonly StudioNotification[];
  readonly viewerUsername: string | null;
  readonly onOpen: (target: NotificationTarget) => void;
}) {
  const { t } = useI18n();
  if (items.length === 0) {
    return null;
  }
  return (
    <section className="cc-group">
      <h2 className="cc-group-title">{title}</h2>
      <ul className="cc-notif-list">
        {items.map((item) => {
          const view = describeNotification(item, viewerUsername, t);
          return (
            <li key={item.id}>
              <NotificationRow item={item} view={view} onOpen={onOpen} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function NotificationRow({ item, view, onOpen }: {
  readonly item: StudioNotification;
  readonly view: NotificationView;
  readonly onOpen: (target: NotificationTarget) => void;
}) {
  const { locale } = useI18n();
  const { target } = view;
  const content = (
    <>
      <NotificationPicture item={item} fromPerson={view.actorLabel !== null} />
      <span className="cc-notif-copy">
        <span className="cc-notif-text">
          <StressedText text={view.text} stress={view.actorLabel} />
        </span>
        {view.quote && <span className="cc-notif-quote">{view.quote}</span>}
      </span>
      <time className="cc-notif-time">{formatTimeAgo(item.createdAt, locale)}</time>
    </>
  );
  if (target === null) {
    return <div className="cc-notif-row">{content}</div>;
  }
  return (
    <button type="button" className="cc-notif-row" onClick={() => onOpen(target)}>
      {content}
    </button>
  );
}

/** Who did it with a small sign of what they did, or just the sign when it is news from OpenPets. */
function NotificationPicture({ item, fromPerson }: {
  readonly item: StudioNotification;
  readonly fromPerson: boolean;
}) {
  const { icon: KindIcon, tone } = KIND_LOOKS[item.kind] ?? DEFAULT_LOOK;
  if (item.kind === "challenge_won" && item.challenge) {
    const art = resolveChallengeArt(item.challenge);
    return (
      <span className={`cc-notif-picture is-trophy ${art.toneClass}`} aria-hidden="true">
        <img src={art.imageUrl} alt="" />
      </span>
    );
  }
  const board = notificationBoard(item);
  const prizeUrl = board
    ? BOARD_LOOKS[board].trophyUrl
    : item.kind === "badge" && typeof item.data.badge === "string"
      ? creatorBadgeArt(item.data.badge)
      : null;
  if (prizeUrl) {
    return (
      <span className="cc-notif-picture is-badge" aria-hidden="true">
        <img src={prizeUrl} alt="" />
      </span>
    );
  }
  if (!fromPerson || !item.actor) {
    return (
      <span className={`cc-notif-picture is-${tone}`} aria-hidden="true">
        <KindIcon size={19} />
      </span>
    );
  }
  const avatarUrl = safeStudioMediaUrl(item.actor.avatarUrl ?? undefined);
  const initial = (item.actor.name || item.actor.username).slice(0, 1).toUpperCase();
  return (
    <span className="cc-notif-picture" aria-hidden="true">
      {avatarUrl ? <img src={avatarUrl} alt="" loading="lazy" /> : initial}
      <span className={`cc-notif-sign is-${tone}`}><KindIcon size={11} /></span>
    </span>
  );
}

function StressedText({ text, stress }: { readonly text: string; readonly stress: string | null }) {
  const start = stress ? text.indexOf(stress) : -1;
  if (!stress || start < 0) {
    return <>{text}</>;
  }
  return (
    <>
      {text.slice(0, start)}
      <strong>{stress}</strong>
      {text.slice(start + stress.length)}
    </>
  );
}
