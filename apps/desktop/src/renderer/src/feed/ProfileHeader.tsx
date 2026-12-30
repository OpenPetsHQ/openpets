import React, { useState } from "react";
import { IconFlag, IconLink, IconPencil } from "@tabler/icons-react";

import type { StudioCreatorProfile } from "../../../studio/studio-contract.js";
import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { formatCompactCount } from "../pets/pet-browser-helpers.js";
import { Select } from "../shell/page-kit.js";
import { resolveChallengeArt } from "./challenge-art.js";
import { describeCreatorBadge } from "./creator-badges.js";
import { BOARD_LOOKS } from "./leaderboard-boards.js";
import { PetLink, type PetLinkTarget } from "./PetLink.js";
import {
  CompanionArt,
  ProfileAvatar,
  ProfileCover,
  ProfileIdentity,
  ProfileStats,
  type ProfileStat,
} from "./ProfileBanner.js";
import { formatMonth } from "./time-left.js";

export type CreatorReportReason = "offensive" | "copied" | "personal" | "other";

/** The cover has room for this many trophies beside the companion. */
const COVER_TROPHY_COUNT = 3;
/** The header shows the newest badges; the rest are on the trophies tab. */
const HEADER_BADGE_COUNT = 6;

/** What a creator made and how it was received. Numbers that are still zero are left out, except hearts. */
function profileStats(
  profile: StudioCreatorProfile,
  t: (key: string, vars?: Record<string, string | number>) => string,
  onOpenLeaderboard: () => void,
): readonly ProfileStat[] {
  const { pets, weekDownloads, makerRank } = profile;
  const outfits = pets.reduce((total, pet) => total + pet.outfits.length, 0);
  const remixes = pets.reduce((total, pet) => total + pet.remixes, 0);
  const stats: ProfileStat[] = [];

  function addCount(count: number, stat: Omit<ProfileStat, "value">): void {
    if (count > 0 || stat.kind === "hearts") {
      stats.push({ ...stat, value: formatCompactCount(count) });
    }
  }

  addCount(profile.counts.pets, { kind: "pets", label: t("cc.feed.profile.tabPets") });
  addCount(outfits, { kind: "outfits", label: t("cc.pet.outfit.title") });
  addCount(profile.downloads, {
    kind: "downloads",
    label: t("cc.pet.about.statsDownloads"),
    news: weekDownloads > 0
      ? t("cc.feed.profile.statWeek", { count: formatCompactCount(weekDownloads) })
      : undefined,
  });
  addCount(profile.hearts, { kind: "hearts", label: t("cc.feed.profile.statHearts") });
  addCount(remixes, {
    kind: "remixes",
    label: t("cc.feed.profile.statRemixes"),
    hint: t("cc.feed.profile.statRemixesHint"),
  });
  addCount(profile.challengeWins.length, { kind: "wins", label: t("cc.feed.profile.statWins") });
  if (makerRank !== null) {
    stats.push({
      kind: "rank",
      label: t("cc.feed.profile.statRank"),
      value: `#${makerRank}`,
      hint: t("cc.feed.profile.statRankHint"),
      onOpen: onOpenLeaderboard,
    });
  }
  return stats;
}

/** The top of a profile: who someone is, what they made and what they won. */
export function ProfileHeader({
  profile,
  onEdit,
  onShare,
  onReport,
  onOpenPet,
  onOpenChallenge,
  onOpenTrophies,
  onOpenLeaderboard,
}: {
  readonly profile: StudioCreatorProfile;
  readonly onEdit: () => void;
  readonly onShare: () => void;
  readonly onReport: (reason: CreatorReportReason) => Promise<void>;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
  readonly onOpenChallenge: (slug: string) => void;
  readonly onOpenTrophies: () => void;
  readonly onOpenLeaderboard: () => void;
}) {
  const { t, locale } = useI18n();
  const [reportOpen, setReportOpen] = useState(false);

  const displayName = profile.displayName || profile.name || profile.username;
  const joined = formatMonth(profile.joinedAt, locale);
  const newestBadges = [...profile.badges].sort((a, b) => b.earnedAt - a.earnedAt);
  const boardTrophies = profile.leaderboardWins.slice(0, COVER_TROPHY_COUNT);
  const hiddenBadgeCount = newestBadges.length - HEADER_BADGE_COUNT;

  return (
    <section className="cc-profile-hero">
      <ProfileCover imageUrl={safeStudioMediaUrl(profile.coverUrl ?? undefined)}>
        {boardTrophies.map(({ board, best }) => {
          const title = `${t(BOARD_LOOKS[board].nameKey)} · #${best}`;
          return (
            <button
              key={board}
              type="button"
              className="cc-profile-stand-trophy"
              aria-label={title}
              title={title}
              onClick={onOpenTrophies}
            >
              <img src={BOARD_LOOKS[board].trophyUrl} alt="" />
            </button>
          );
        })}
        {profile.challengeWins.slice(0, COVER_TROPHY_COUNT - boardTrophies.length).map((win) => (
          <button
            key={win.slug}
            type="button"
            className="cc-profile-stand-trophy"
            aria-label={win.title}
            title={win.title}
            onClick={() => onOpenChallenge(win.slug)}
          >
            <img src={resolveChallengeArt(win).imageUrl} alt="" />
          </button>
        ))}
        {profile.companion && (
          <PetLink
            pet={profile.companion}
            className="cc-profile-stand-pet cc-profile-pet-picture"
            onOpenPet={onOpenPet}
          >
            <CompanionArt companion={profile.companion} />
          </PetLink>
        )}
      </ProfileCover>

      <div className="cc-profile-hero-body">
        <ProfileIdentity
          avatar={(
            <ProfileAvatar
              imageUrl={safeStudioMediaUrl(profile.avatarUrl ?? undefined)}
              isPhoto={profile.avatarPhoto}
              name={displayName}
            />
          )}
          name={displayName}
          details={(
            <>
              <span>@{profile.username}</span>
              {joined && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{t("cc.feed.profile.joined", { date: joined })}</span>
                </>
              )}
            </>
          )}
          actions={(
            <>
              {!profile.mine && (
                <button
                  type="button"
                  className="cc-feed-link-btn is-subtle"
                  aria-expanded={reportOpen}
                  onClick={() => setReportOpen((open) => !open)}
                >
                  <IconFlag size={13} aria-hidden="true" />
                  {t("cc.feed.report")}
                </button>
              )}
              <Button variant="secondary" size="compact" icon={<IconLink size={14} />} onClick={onShare}>
                {t("cc.feed.profile.shareProfile")}
              </Button>
              {profile.mine && (
                <Button size="compact" icon={<IconPencil size={14} />} onClick={onEdit}>
                  {t("cc.feed.profile.editProfile")}
                </Button>
              )}
            </>
          )}
        />

        {(profile.bio || newestBadges.length > 0) && (
          <div className="cc-profile-about-row">
            {profile.bio && <p className="cc-profile-bio">{profile.bio}</p>}
            {newestBadges.length > 0 && (
              <button
                type="button"
                className="cc-profile-badges"
                aria-label={t("cc.feed.profile.tabTrophies")}
                onClick={onOpenTrophies}
              >
                {newestBadges.slice(0, HEADER_BADGE_COUNT).map((badge) => {
                  const { artUrl, label } = describeCreatorBadge(badge.id, t);
                  return <img key={badge.id} src={artUrl} alt="" title={label} />;
                })}
                {hiddenBadgeCount > 0 && <span>+{hiddenBadgeCount}</span>}
              </button>
            )}
          </div>
        )}

        {reportOpen && !profile.mine && (
          <ReportBar onReport={onReport} onClose={() => setReportOpen(false)} />
        )}

        <ProfileStats stats={profileStats(profile, t, onOpenLeaderboard)} />
      </div>
    </section>
  );
}

function ReportBar({ onReport, onClose }: {
  readonly onReport: (reason: CreatorReportReason) => Promise<void>;
  readonly onClose: () => void;
}) {
  const { t } = useI18n();
  const [reason, setReason] = useState<CreatorReportReason>("offensive");
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);

  async function send(): Promise<void> {
    if (sending) return;
    setSending(true);
    try {
      await onReport(reason);
      onClose();
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="cc-profile-report-bar">
      <Select<CreatorReportReason>
        label={t("cc.feed.profile.reportReasonLabel")}
        value={reason}
        options={[
          { value: "offensive", label: t("cc.feed.profile.reportOffensive") },
          { value: "copied", label: t("cc.feed.profile.reportCopied") },
          { value: "personal", label: t("cc.feed.profile.reportPersonal") },
          { value: "other", label: t("cc.feed.profile.reportOther") },
        ]}
        onChange={setReason}
      />
      <Button
        variant="danger"
        size="compact"
        disabled={sending}
        onClick={() => (reason === "offensive" ? setConfirming(true) : void send())}
      >
        {t("cc.feed.profile.submitReport")}
      </Button>
      <Button variant="secondary" size="compact" onClick={onClose}>
        {t("cc.feed.cancel")}
      </Button>

      <ConfirmDialog
        isOpen={confirming}
        title={t("cc.feed.reportConfirm.title")}
        message={t("cc.feed.reportConfirm.body")}
        confirmLabel={t("cc.feed.profile.submitReport")}
        cancelLabel={t("cc.feed.cancel")}
        closeLabel={t("cc.feed.close")}
        busy={sending}
        onClose={() => setConfirming(false)}
        onConfirm={() => void send()}
      />
    </div>
  );
}
