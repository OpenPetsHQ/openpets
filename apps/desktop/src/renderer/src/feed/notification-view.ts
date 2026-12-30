import {
  isLeaderboardId,
  type StudioCommentTargetKind,
  type StudioLeaderboardId,
  type StudioNotification,
} from "../../../studio/studio-contract.js";
import { describeCreatorBadge } from "./creator-badges.js";
import { BOARD_LOOKS } from "./leaderboard-boards.js";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** Where a notification leads. Publishing a plugin is the one thing here that only the website can do. */
export type NotificationTarget =
  | { readonly type: "challenge"; readonly slug: string }
  | { readonly type: "comments"; readonly kind: StudioCommentTargetKind; readonly id: string; readonly title: string }
  | { readonly type: "pet"; readonly id: string }
  | { readonly type: "creator"; readonly username: string; readonly tab?: "trophies" }
  | { readonly type: "plugin"; readonly id: string }
  | { readonly type: "pet-vote" }
  | { readonly type: "credits" }
  | { readonly type: "plugin-publishing"; readonly pluginId: string | null };

export interface NotificationView {
  readonly text: string;
  /** Whose name to stress in the text; null when the news is from OpenPets itself. */
  readonly actorLabel: string | null;
  readonly quote: string;
  /** Null when what it was about is gone. */
  readonly target: NotificationTarget | null;
}

function dataText(item: StudioNotification, key: string): string {
  const value = item.data[key];
  return typeof value === "string" ? value : "";
}

function rewardCredits(item: StudioNotification): number | null {
  const credits = item.data.credits ?? item.data.amount;
  return typeof credits === "number" && credits > 0 ? credits : null;
}

/** How many credits came in, and what for. */
function rewardText(item: StudioNotification, petName: string, t: Translate): string {
  const count = rewardCredits(item);
  if (count === null) return t("cc.feed.notifications.creditsEarned");
  switch (dataText(item, "reason")) {
    case "first-share":
      return t("cc.feed.notifications.reward.firstShare", { count, name: petName });
    case "hearts":
      return t("cc.feed.notifications.reward.hearts", { count, name: petName, hearts: Number(item.data.hearts) });
    case "remix":
      return t("cc.feed.notifications.reward.remix", { count });
    case "plugin":
      return t("cc.feed.notifications.reward.plugin", { count, name: dataText(item, "name") });
    case "challenge":
      return t("cc.feed.notifications.reward.challenge", { count });
    case "invite":
      return t("cc.feed.notifications.reward.invite", { count });
    case "invited":
      return t("cc.feed.notifications.reward.invited", { count });
    default:
      return t("cc.feed.notifications.creditsEarnedCount", { count });
  }
}

function petTarget(item: StudioNotification): NotificationTarget | null {
  return item.pet ? { type: "pet", id: item.pet.id } : null;
}

function creatorTarget(username: string | null | undefined): NotificationTarget | null {
  return username ? { type: "creator", username } : null;
}

function commentsTarget(item: StudioNotification, t: Translate): NotificationTarget | null {
  if (item.pet) {
    return { type: "comments", kind: "pet", id: item.pet.id, title: item.pet.name };
  }
  if (item.moment) {
    const title = item.moment.caption || t("cc.feed.notifications.momentTitle");
    return { type: "comments", kind: "moment", id: item.moment.id, title };
  }
  return null;
}

function challengeTarget(item: StudioNotification): NotificationTarget | null {
  return item.challenge ? { type: "challenge", slug: item.challenge.slug } : null;
}

function ownPluginTarget(item: StudioNotification): NotificationTarget {
  return { type: "plugin-publishing", pluginId: item.plugin?.id ?? null };
}

function badgeLabel(item: StudioNotification, t: Translate): string {
  const badgeId = dataText(item, "badge");
  return dataText(item, "label") || (badgeId ? describeCreatorBadge(badgeId, t).label : "");
}

/** The board a finished week was won on. */
export function notificationBoard(item: StudioNotification): StudioLeaderboardId | null {
  const { board } = item.data;
  return item.kind === "leaderboard_place" && isLeaderboardId(board) ? board : null;
}

/** Turns one Studio notification into what it says and where it leads. */
export function describeNotification(
  item: StudioNotification,
  viewerUsername: string | null,
  t: Translate,
): NotificationView {
  const actorLabel = item.actor
    ? item.actor.name || `@${item.actor.username}`
    : t("cc.feed.notifications.someone");
  const petName = item.pet?.name ?? t("cc.feed.notifications.yourPet");
  const ownTrophies: NotificationTarget | null = viewerUsername
    ? { type: "creator", username: viewerUsername, tab: "trophies" }
    : null;
  const pluginName = item.plugin?.name ?? t("cc.feed.notifications.yourPlugin");

  const fromPerson = (
    text: string,
    target: NotificationTarget | null,
    quote = "",
  ): NotificationView => ({ text, actorLabel, quote, target });
  const fromOpenPets = (
    text: string,
    target: NotificationTarget | null,
    quote = "",
  ): NotificationView => ({ text, actorLabel: null, quote, target });

  switch (item.kind) {
    case "heart":
      return fromPerson(
        t("cc.feed.notifications.heartedPet", { actor: actorLabel, name: petName }),
        petTarget(item),
      );
    case "moment_heart":
      return fromPerson(
        t("cc.feed.notifications.heartedMoment", { actor: actorLabel }),
        commentsTarget(item, t),
        item.moment?.caption,
      );
    case "comment":
      return fromPerson(
        t("cc.feed.notifications.commented", { actor: actorLabel }),
        commentsTarget(item, t),
        item.comment?.body,
      );
    case "reply":
      return fromPerson(
        t("cc.feed.notifications.replied", { actor: actorLabel }),
        commentsTarget(item, t),
        item.comment?.body,
      );
    case "mention":
      return fromPerson(
        t("cc.feed.notifications.mentioned", { actor: actorLabel }),
        commentsTarget(item, t),
        item.comment?.body ?? item.moment?.caption,
      );
    case "playdate":
      return fromPerson(
        t("cc.feed.notifications.playdate", { actor: actorLabel }),
        commentsTarget(item, t),
        item.moment?.caption,
      );
    case "follow":
      return fromPerson(
        t("cc.feed.notifications.followed", { actor: actorLabel }),
        creatorTarget(item.actor?.username),
      );
    case "remix":
      return fromPerson(
        t("cc.feed.notifications.remixed", { actor: actorLabel, name: petName }),
        petTarget(item),
      );
    case "badge": {
      const badge = badgeLabel(item, t);
      return fromOpenPets(
        badge
          ? t("cc.feed.notifications.badgeEarnedNamed", { badge })
          : t("cc.feed.notifications.badgeEarned"),
        ownTrophies,
      );
    }
    case "reward":
      return fromOpenPets(rewardText(item, petName, t), { type: "credits" });
    case "issue":
      return fromOpenPets(t("cc.feed.notifications.petReported", { name: petName }), petTarget(item));
    case "challenge_won":
      return fromOpenPets(
        item.challenge
          ? t("cc.feed.notifications.challengeWonNamed", { title: item.challenge.title })
          : t("cc.feed.notifications.challengeWon"),
        challengeTarget(item),
        dataText(item, "winnerNote"),
      );
    case "leaderboard_place": {
      const board = notificationBoard(item);
      const name = board ? t(BOARD_LOOKS[board].nameKey) : t("cc.feed.tab.leaderboard");
      return fromOpenPets(
        t("cc.feed.notifications.leaderboardPlace", { rank: Number(item.data.rank), board: name }),
        ownTrophies,
      );
    }
    case "pet_choice":
      return fromOpenPets(
        t("cc.feed.notifications.prizeReady"),
        petTarget(item) ?? { type: "pet-vote" },
      );
    case "photo_pet_ready":
      return fromOpenPets(t("cc.feed.notifications.photoPetReady", { name: petName }), petTarget(item));
    case "plugin_approved":
      return fromOpenPets(
        t("cc.feed.notifications.pluginApproved", { name: pluginName }),
        item.plugin ? { type: "plugin", id: item.plugin.id } : null,
        dataText(item, "note"),
      );
    case "plugin_rejected":
      return fromOpenPets(
        t("cc.feed.notifications.pluginNeedsChanges", { name: pluginName }),
        ownPluginTarget(item),
        dataText(item, "note"),
      );
    case "plugin_withdrawn":
      return fromOpenPets(
        t("cc.feed.notifications.pluginWithdrawn", { name: pluginName }),
        ownPluginTarget(item),
        dataText(item, "note"),
      );
    case "plugin_review_reply":
      return fromOpenPets(
        t("cc.feed.notifications.pluginReply", { name: pluginName }),
        ownPluginTarget(item),
        dataText(item, "note"),
      );
    default:
      // Studio can add a kind before this version of the app knows it.
      return fromPerson(
        t("cc.feed.notifications.generic", { actor: actorLabel }),
        challengeTarget(item) ?? commentsTarget(item, t) ?? creatorTarget(item.actor?.username),
      );
  }
}
