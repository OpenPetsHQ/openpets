import React, { useEffect, useState } from "react";
import {
  IconCamera,
  IconCheck,
  IconClock,
  IconDownload,
  IconGift,
  IconLink,
  IconSparkles,
  IconTrophy,
  IconUsers,
} from "@tabler/icons-react";

import type {
  ShareLinkTarget,
  StudioChallengesSnapshot,
  StudioChallengeSummary,
} from "../../../studio/studio-contract.js";
import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice } from "../shell/page-kit.js";
import {
  challengeThemeClass,
  formatChallengeCountdown,
  resolveDesktopChallengeCover,
} from "./challenge-theme.js";

function ChallengePrizeStrip({
  challenge,
}: {
  readonly challenge: StudioChallengeSummary;
}) {
  const { t } = useI18n();
  const hasAny =
    Boolean(challenge.prizeLabel)
    || challenge.prizeCredits > 0
    || Boolean(challenge.participationLabel)
    || Boolean(challenge.rewardTargetKey);
  if (!hasAny) {
    return null;
  }
  return (
    <div className="cc-challenge-prize-strip">
      {challenge.prizeLabel && (
        <span className="cc-challenge-prize-chip is-primary">
          <IconTrophy size={13} aria-hidden="true" />
          {challenge.prizeLabel}
        </span>
      )}
      {challenge.participationLabel && (
        <span className="cc-challenge-prize-chip is-keepsake">
          <IconGift size={13} aria-hidden="true" />
          {challenge.participationLabel}
        </span>
      )}
      {challenge.prizeCredits > 0 && (
        <span className="cc-challenge-prize-chip">
          <IconSparkles size={13} aria-hidden="true" />
          {t("cc.feed.challenges.bonusCredits", { count: String(challenge.prizeCredits) })}
        </span>
      )}
    </div>
  );
}

function TopEntriesAvatars({ challenge }: { readonly challenge: StudioChallengeSummary }) {
  const { t } = useI18n();
  if (challenge.topEntries.length === 0 && challenge.entries === 0) {
    return null;
  }
  return (
    <div className="cc-challenge-social-proof">
      {challenge.topEntries.length > 0 && (
        <div className="cc-challenge-avatar-stack" aria-hidden="true">
          {challenge.topEntries.slice(0, 3).map((entry, idx) => {
            const thumb = safeStudioMediaUrl(entry.thumbnailUrl ?? entry.user.avatarUrl ?? undefined);
            return thumb ? (
              <img key={`${entry.user.username}-${idx}`} src={thumb} alt="" width={24} height={24} loading="lazy" />
            ) : (
              <span key={`${entry.user.username}-${idx}`}>
                {(entry.user.name || entry.user.username).slice(0, 1).toUpperCase()}
              </span>
            );
          })}
        </div>
      )}
      <span>
        <IconUsers size={13} aria-hidden="true" />
        {challenge.entries === 1
          ? t("cc.feed.challenges.entryCountOne")
          : t("cc.feed.challenges.entryCount", { count: String(challenge.entries) })}
      </span>
    </div>
  );
}

export function FeedChallengesTab({
  snapshot,
  loading,
  error,
  installedPetIds,
  installingId,
  onRetry,
  onOpenChallenge,
  onEnterChallenge,
  onOpenCreator,
  onCopyShareLink,
  onInstallCommunityPet,
}: {
  readonly snapshot: StudioChallengesSnapshot | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly installedPetIds: ReadonlySet<string>;
  readonly installingId: string | null;
  readonly onRetry: () => void;
  readonly onOpenChallenge: (slug: string) => void;
  readonly onEnterChallenge: (challenge: StudioChallengeSummary) => void;
  readonly onOpenCreator: (username: string) => void;
  readonly onCopyShareLink: (target: ShareLinkTarget) => void;
  readonly onInstallCommunityPet: (projectId: string, name: string) => void;
}) {
  const { t } = useI18n();
  const [nowSeconds, setNowSeconds] = useState(() => Date.now() / 1000);

  const active = snapshot?.active ?? [];
  const upcoming = snapshot?.upcoming ?? [];
  const judging = snapshot?.judging ?? [];
  const past = snapshot?.past ?? [];

  useEffect(() => {
    if (active.length === 0) return;
    const timer = window.setInterval(() => {
      setNowSeconds(Date.now() / 1000);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [active.length]);

  // Grant primary cobalt CTA to at most ONE active un-entered challenge (featured, else first).
  const primaryCandidate = active.find((item) => item.featured && !item.myEntry)
    ?? active.find((item) => !item.myEntry)
    ?? null;
  const primarySlug = primaryCandidate?.slug ?? null;
  const soonAndJudging = [...judging, ...upcoming];

  if (loading && !snapshot) {
    return (
      <div className="cc-challenges-grid" aria-busy="true" aria-label={t("cc.feed.loading")}>
        <div className="cc-feed-skeleton-card" />
        <div className="cc-feed-skeleton-card" />
      </div>
    );
  }

  return (
    <div className="cc-challenges-tab">
      {error && (
        <PageNotice tone="warning">
          <div className="cc-feed-offline-notice">
            <span>{error}</span>
            <Button variant="secondary" size="compact" onClick={onRetry}>
              {t("cc.feed.retry")}
            </Button>
          </div>
        </PageNotice>
      )}

      {active.length === 0 && soonAndJudging.length === 0 && past.length === 0 && (
        <div className="cc-challenges-empty">
          <IconTrophy size={26} aria-hidden="true" />
          <strong>{t("cc.feed.challenges.emptyTitle")}</strong>
          <p>{t("cc.feed.challenges.emptyBody")}</p>
        </div>
      )}

      {/* Active Challenges: full-width horizontal card when 1 is live, unified 2-column fluid grid when 2+ */}
      {active.length === 1 && (() => {
        const challenge = active[0];
        const cover = resolveDesktopChallengeCover(challenge.coverImage, challenge.category);
        const remaining = challenge.endsAt - nowSeconds;
        const isPhoto = challenge.category === "photo";
        const isPrimaryCta = challenge.slug === primarySlug;
        return (
          <section className={`cc-challenge-hero ${challengeThemeClass(challenge.theme)}`}>
            <button
              type="button"
              className="cc-challenge-hero-art"
              onClick={() => onOpenChallenge(challenge.slug)}
              aria-label={challenge.title}
            >
              <img
                src={cover}
                alt=""
                className={challenge.coverFit === "contain" ? "is-contain" : undefined}
              />
            </button>
            <div className="cc-challenge-hero-body">
              <div className="cc-challenge-meta-row">
                <span className="cc-feed-eyebrow is-challenge">
                  {isPhoto ? <IconCamera size={12} aria-hidden="true" /> : <IconTrophy size={12} aria-hidden="true" />}
                  {isPhoto ? t("cc.feed.challenges.photoBadge") : t("cc.feed.challenges.featuredBadge")}
                </span>
                <span className="cc-feed-ballot-timer">
                  <IconClock size={12} aria-hidden="true" />
                  <span>{formatChallengeCountdown(remaining)}</span>
                </span>
              </div>

              <h2 className="cc-challenge-hero-title">
                <button type="button" onClick={() => onOpenChallenge(challenge.slug)}>
                  {challenge.title}
                </button>
              </h2>

              <p className="cc-challenge-hero-tagline">
                {challenge.tagline || challenge.description}
              </p>

              <ChallengePrizeStrip challenge={challenge} />

              <div className="cc-challenge-hero-footer">
                <div className="cc-challenge-hero-actions">
                  {challenge.myEntry ? (
                    <Button
                      variant="secondary"
                      size="compact"
                      icon={<IconCheck size={14} />}
                      onClick={() => onOpenChallenge(challenge.slug)}
                    >
                      {t("cc.feed.challenges.viewYourEntry")}
                    </Button>
                  ) : (
                    <Button
                      variant={isPrimaryCta ? "primary" : "secondary"}
                      size="compact"
                      icon={isPhoto ? <IconCamera size={14} /> : <IconTrophy size={14} />}
                      onClick={() => onEnterChallenge(challenge)}
                    >
                      {t("cc.feed.challenges.enter")}
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    size="compact"
                    onClick={() => onOpenChallenge(challenge.slug)}
                  >
                    {t("cc.feed.challenges.explore")}
                  </Button>
                  <button
                    type="button"
                    className="cc-feed-icon-btn"
                    aria-label={t("cc.feed.share")}
                    title={t("cc.feed.share")}
                    onClick={() => onCopyShareLink({ kind: "challenge", slug: challenge.slug })}
                  >
                    <IconLink size={15} />
                  </button>
                </div>
                <TopEntriesAvatars challenge={challenge} />
              </div>
            </div>
          </section>
        );
      })()}

      {active.length >= 2 && (
        <section className="cc-challenges-lane">
          <div className="cc-challenges-grid">
            {active.map((challenge) => {
              const cover = resolveDesktopChallengeCover(challenge.coverImage, challenge.category);
              const isPhoto = challenge.category === "photo";
              const isPrimaryCta = challenge.slug === primarySlug;
              return (
                <article key={challenge.slug} className={`cc-challenge-poster ${challengeThemeClass(challenge.theme)}`}>
                  <button
                    type="button"
                    className="cc-challenge-poster-art"
                    onClick={() => onOpenChallenge(challenge.slug)}
                    aria-label={challenge.title}
                  >
                    <img
                      src={cover}
                      alt=""
                      className={challenge.coverFit === "contain" ? "is-contain" : undefined}
                      loading="lazy"
                    />
                  </button>
                  <div className="cc-challenge-poster-body">
                    <div className="cc-challenge-meta-row">
                      <span className="cc-feed-eyebrow is-challenge">
                        {isPhoto ? <IconCamera size={11} aria-hidden="true" /> : <IconTrophy size={11} aria-hidden="true" />}
                        {isPhoto ? t("cc.feed.challenges.photoBadge") : (challenge.featured ? t("cc.feed.challenges.featuredBadge") : t("cc.feed.challenges.liveBadge"))}
                      </span>
                      <span className="cc-feed-ballot-timer is-compact">
                        <IconClock size={11} aria-hidden="true" />
                        <span>{formatChallengeCountdown(challenge.endsAt - nowSeconds)}</span>
                      </span>
                    </div>
                    <h4>
                      <button type="button" onClick={() => onOpenChallenge(challenge.slug)}>
                        {challenge.title}
                      </button>
                    </h4>
                    <p className="cc-challenge-poster-pitch">{challenge.tagline || challenge.description}</p>
                    <ChallengePrizeStrip challenge={challenge} />
                    <div className="cc-challenge-poster-footer">
                      <div className="cc-challenge-poster-actions">
                        <Button
                          variant={isPrimaryCta ? "primary" : "secondary"}
                          size="compact"
                          icon={challenge.myEntry ? <IconCheck size={14} /> : (isPhoto ? <IconCamera size={14} /> : <IconTrophy size={14} />)}
                          onClick={() => (challenge.myEntry ? onOpenChallenge(challenge.slug) : onEnterChallenge(challenge))}
                        >
                          {challenge.myEntry ? t("cc.feed.challenges.viewYourEntry") : t("cc.feed.challenges.enter")}
                        </Button>
                        <button
                          type="button"
                          className="cc-feed-link-btn"
                          onClick={() => onOpenChallenge(challenge.slug)}
                        >
                          {t("cc.feed.challenges.explore")}
                        </button>
                        <button
                          type="button"
                          className="cc-feed-icon-btn"
                          aria-label={t("cc.feed.share")}
                          title={t("cc.feed.share")}
                          onClick={() => onCopyShareLink({ kind: "challenge", slug: challenge.slug })}
                        >
                          <IconLink size={14} />
                        </button>
                      </div>
                      <TopEntriesAvatars challenge={challenge} />
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Lane 3: Judging & Coming Soon (auto-hides when empty) */}
      {soonAndJudging.length > 0 && (
        <section className="cc-challenges-lane">
          <h3 className="cc-challenges-lane-title">{t("cc.feed.challenges.upcomingAndJudging")}</h3>
          <div className="cc-challenges-teaser-strip">
            {soonAndJudging.map((challenge) => {
              const cover = resolveDesktopChallengeCover(challenge.coverImage, challenge.category);
              const isJudging = challenge.status === "judging";
              return (
                <button
                  key={challenge.slug}
                  type="button"
                  className={`cc-challenge-teaser ${challengeThemeClass(challenge.theme)}`}
                  onClick={() => onOpenChallenge(challenge.slug)}
                >
                  <img src={cover} alt="" width={72} height={42} loading="lazy" />
                  <div className="cc-challenge-teaser-copy">
                    <span className="cc-feed-eyebrow">
                      {isJudging ? t("cc.feed.challenges.judgingBadge") : t("cc.feed.challenges.upcomingBadge")}
                    </span>
                    <strong>{challenge.title}</strong>
                    {challenge.tagline && <span>{challenge.tagline}</span>}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Lane 4: Hall of Fame (auto-hides when empty) */}
      {past.length > 0 && (
        <section className="cc-challenges-lane">
          <h3 className="cc-challenges-lane-title">{t("cc.feed.challenges.hallOfFame")}</h3>
          <div className="cc-challenges-grid">
            {past.slice(0, 8).map((challenge) => {
              const cover = resolveDesktopChallengeCover(challenge.coverImage, challenge.category);
              const winnerPet = challenge.winner?.pet;
              const prizePetId = challenge.photoPrize?.projectId ?? winnerPet?.id ?? null;
              const prizePetName = winnerPet?.name ?? challenge.winner?.user.name ?? challenge.title;
              const prizeInstalled = prizePetId ? installedPetIds.has(prizePetId) : false;
              return (
                <article key={challenge.slug} className={`cc-challenge-poster is-past ${challengeThemeClass(challenge.theme)}`}>
                  <button
                    type="button"
                    className="cc-challenge-poster-art"
                    onClick={() => onOpenChallenge(challenge.slug)}
                    aria-label={challenge.title}
                  >
                    <img
                      src={cover}
                      alt=""
                      className={challenge.coverFit === "contain" ? "is-contain" : undefined}
                      loading="lazy"
                    />
                  </button>
                  <div className="cc-challenge-poster-body">
                    <div className="cc-challenge-meta-row">
                      <span className="cc-feed-eyebrow is-challenge">
                        <IconTrophy size={11} aria-hidden="true" />
                        {t("cc.feed.challenges.winnerBadge")}
                      </span>
                    </div>
                    <h4>
                      <button type="button" onClick={() => onOpenChallenge(challenge.slug)}>
                        {challenge.title}
                      </button>
                    </h4>
                    {challenge.winner && (
                      <p className="cc-challenge-winner-line">
                        {t("cc.feed.challenges.wonBy")}{" "}
                        <button
                          type="button"
                          className="cc-feed-inline-user"
                          onClick={() => onOpenCreator(challenge.winner!.user.username)}
                        >
                          @{challenge.winner.user.username}
                        </button>
                      </p>
                    )}
                    {challenge.winnerNote && (
                      <p className="cc-challenge-winner-note">“{challenge.winnerNote}”</p>
                    )}
                    <div className="cc-challenge-poster-footer">
                      <Button variant="secondary" size="compact" onClick={() => onOpenChallenge(challenge.slug)}>
                        {t("cc.feed.challenges.viewResults")}
                      </Button>
                      {prizePetId && (
                        prizeInstalled ? (
                          <span className="cc-feed-installed-chip">
                            <IconCheck size={13} aria-hidden="true" />
                            {t("cc.feed.installed")}
                          </span>
                        ) : (
                          <Button
                            variant="secondary"
                            size="compact"
                            icon={<IconDownload size={13} />}
                            disabled={installingId !== null}
                            onClick={() => onInstallCommunityPet(prizePetId, prizePetName)}
                          >
                            {t("cc.feed.installPet")}
                          </Button>
                        )
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
