import React, { useCallback, useEffect, useState } from "react";
import {
  IconArrowLeft,
  IconCamera,
  IconCheck,
  IconClock,
  IconDownload,
  IconFlag,
  IconGift,
  IconHeart,
  IconHeartFilled,
  IconLink,
  IconMessageCircle,
  IconSparkles,
  IconTrophy,
} from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type {
  ShareLinkTarget,
  StudioChallengeDetail,
  StudioChallengeEntry,
  StudioChallengeSort,
  StudioCommentTargetKind,
  StudioHeartTargetKind,
  StudioReportTargetKind,
} from "../../../studio/studio-contract.js";
import { safeStudioMediaUrl, SpriteFrame } from "../components/PetSprite.js";
import { ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useEscapeBack } from "../hooks/useEscapeBack.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";
import { useI18n } from "../i18n.js";
import { getCatalogPetSpriteLayout } from "../pet-preview-state.js";
import { formatCompactCount } from "../pets/pet-browser-helpers.js";
import { PageNotice, Segmented } from "../shell/page-kit.js";
import {
  challengeThemeClass,
  formatChallengeCountdown,
  resolveDesktopChallengeCover,
} from "./challenge-theme.js";

const studioAtlasLayout = getCatalogPetSpriteLayout(2);

function entryImage(entry: StudioChallengeEntry): string | null {
  if (entry.moment?.images[0]?.url) {
    return safeStudioMediaUrl(entry.moment.images[0].url) ?? null;
  }
  if (entry.pet?.atlasUrl) {
    return safeStudioMediaUrl(entry.pet.atlasUrl) ?? null;
  }
  if (entry.moment?.pets[0]?.previewClipUrl) {
    return safeStudioMediaUrl(entry.moment.pets[0].previewClipUrl) ?? null;
  }
  return null;
}

function entryTitle(entry: StudioChallengeEntry): string {
  if (entry.pet?.name) return entry.pet.name;
  if (entry.moment?.caption) return entry.moment.caption.slice(0, 72);
  if (entry.moment?.pets[0]?.name) return entry.moment.pets[0].name;
  if (entry.plugin?.name) return entry.plugin.name;
  return `@${entry.user.username}`;
}

export function ChallengeDetailView({
  api,
  slug,
  installedPetIds,
  installingId,
  heartBusyKey,
  refreshSignal,
  onBack,
  onEnterChallenge,
  onOpenCreator,
  onToggleHeart,
  onOpenComments,
  onCopyShareLink,
  onInstallCommunityPet,
  onReport,
  onDetailLoaded,
}: {
  readonly api: ControlCenterApi;
  readonly slug: string;
  readonly installedPetIds: ReadonlySet<string>;
  readonly installingId: string | null;
  readonly heartBusyKey: string | null;
  readonly refreshSignal: number;
  readonly onBack: () => void;
  readonly onEnterChallenge: (challenge: StudioChallengeDetail) => void;
  readonly onOpenCreator: (username: string) => void;
  readonly onToggleHeart: (kind: StudioHeartTargetKind, id: string, nextOn: boolean) => void;
  readonly onOpenComments: (kind: StudioCommentTargetKind, id: string, title: string) => void;
  readonly onCopyShareLink: (target: ShareLinkTarget) => void;
  readonly onInstallCommunityPet: (projectId: string, name: string) => void;
  readonly onReport: (kind: StudioReportTargetKind, id: string) => void;
  readonly onDetailLoaded?: (detail: StudioChallengeDetail) => void;
}) {
  const { t } = useI18n();
  const [loadedDetail, setDetail] = useState<StudioChallengeDetail | null>(null);
  const [sort, setSort] = useState<StudioChallengeSort>("hearts");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nowSeconds, setNowSeconds] = useState(() => Date.now() / 1000);
  const [expiredRefreshed, setExpiredRefreshed] = useState(false);
  const [reportTarget, setReportTarget] = useState<{
    readonly kind: StudioReportTargetKind;
    readonly id: string;
  } | null>(null);

  const requests = useLatestRequest();
  useEscapeBack(onBack);

  const loadDetail = useCallback(async (targetSlug: string, targetSort: StudioChallengeSort) => {
    if (!api.getFeedChallenge) {
      setLoading(false);
      return;
    }
    const gen = requests.begin();
    setLoading(true);
    setError(null);
    const result = await api.getFeedChallenge(targetSlug, { sort: targetSort });
    if (!requests.isCurrent(gen)) return;
    setLoading(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setDetail(result.data);
    onDetailLoaded?.(result.data);
  }, [api, requests, onDetailLoaded]);

  useEffect(() => {
    setDetail(null);
    setExpiredRefreshed(false);
  }, [slug]);

  useEffect(() => {
    void loadDetail(slug, sort);
  }, [slug, sort, refreshSignal, loadDetail]);

  const detail = loadedDetail && loadedDetail.slug === slug ? loadedDetail : null;

  useEffect(() => {
    if (!detail || detail.status !== "active") return;
    const timer = window.setInterval(() => {
      const nextNow = Date.now() / 1000;
      setNowSeconds(nextNow);
      if (nextNow >= detail.endsAt && !expiredRefreshed) {
        setExpiredRefreshed(true);
        void loadDetail(slug, sort);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [detail, expiredRefreshed, loadDetail, slug, sort]);

  const handleToggleEntryHeart = (entry: StudioChallengeEntry) => {
    if (entry.moment) {
      onToggleHeart("moment", entry.moment.id, !entry.moment.hearted);
      return;
    }
    if (entry.pet) {
      onToggleHeart("pet", entry.pet.id, !entry.pet.hearted);
    }
  };

  if (loading && !detail) {
    return (
      <div className="cc-challenge-detail">
        <button type="button" className="cc-back" onClick={onBack}>
          <IconArrowLeft size={15} aria-hidden="true" />
          {t("cc.feed.challenges.backToAll")}
        </button>
        <div className="cc-feed-skeleton-list" aria-busy="true" aria-label={t("cc.feed.loading")}>
          <div className="cc-feed-skeleton-card" />
          <div className="cc-feed-skeleton-card is-short" />
        </div>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="cc-challenge-detail">
        <button type="button" className="cc-back" onClick={onBack}>
          <IconArrowLeft size={15} aria-hidden="true" />
          {t("cc.feed.challenges.backToAll")}
        </button>
        <PageNotice tone="warning">{error || t("cc.feed.challenges.notFound")}</PageNotice>
      </div>
    );
  }

  const cover = resolveDesktopChallengeCover(detail.coverImage, detail.category);
  const isActive = detail.status === "active" && nowSeconds < detail.endsAt;
  const isPhoto = detail.category === "photo";
  const showPodium = detail.entryCount >= 5 && detail.items.length >= 3 && sort === "hearts";
  const podiumEntries = showPodium ? detail.items.slice(0, 3) : [];
  // Do not repeat the top-3 podium entries at the top of the grid below.
  const gridEntries = showPodium ? detail.items.slice(3) : detail.items;

  const myEntryRank = sort === "hearts" && detail.myEntry
    ? detail.items.findIndex((item) => item.user.username === detail.myEntry!.user.username) + 1
    : 0;

  return (
    <div className="cc-challenge-detail">
      <div className="cc-challenge-detail-nav">
        <button type="button" className="cc-back" onClick={onBack}>
          <IconArrowLeft size={15} aria-hidden="true" />
          {t("cc.feed.challenges.backToAll")}
        </button>
        <Button
          variant="secondary"
          size="compact"
          icon={<IconLink size={14} />}
          onClick={() => onCopyShareLink({ kind: "challenge", slug: detail.slug })}
        >
          {t("cc.feed.share")}
        </Button>
      </div>

      {error && <PageNotice tone="warning">{error}</PageNotice>}

      <section className={`cc-challenge-hero ${challengeThemeClass(detail.theme)}`}>
        <div className="cc-challenge-hero-art">
          <img
            src={cover}
            alt=""
            className={detail.coverFit === "contain" ? "is-contain" : undefined}
          />
        </div>
        <div className="cc-challenge-hero-body">
          <div className="cc-challenge-meta-row">
            <span className="cc-feed-eyebrow is-challenge">
              {isPhoto ? <IconCamera size={12} aria-hidden="true" /> : <IconTrophy size={12} aria-hidden="true" />}
              {detail.status === "active"
                ? (isPhoto ? t("cc.feed.challenges.photoBadge") : t("cc.feed.challenges.liveBadge"))
                : detail.status === "judging"
                  ? t("cc.feed.challenges.judgingBadge")
                  : detail.status === "upcoming"
                    ? t("cc.feed.challenges.upcomingBadge")
                    : t("cc.feed.challenges.winnerBadge")}
            </span>
            {isActive && (
              <span className="cc-feed-ballot-timer">
                <IconClock size={12} aria-hidden="true" />
                <span>{formatChallengeCountdown(detail.endsAt - nowSeconds)}</span>
              </span>
            )}
          </div>
          <h2 className="cc-challenge-hero-title">{detail.title}</h2>
          <p className="cc-challenge-hero-tagline">{detail.tagline || detail.description}</p>
          {detail.description && detail.tagline && (
            <p className="cc-challenge-detail-desc">{detail.description}</p>
          )}
          {detail.rules.length > 0 && (
            <ul className="cc-challenge-rules-pills">
              {detail.rules.map((rule, idx) => (
                <li key={idx}>{rule}</li>
              ))}
            </ul>
          )}

          <div className="cc-challenge-prize-strip">
            {detail.prizeLabel && (
              <span className="cc-challenge-prize-chip is-primary">
                <IconTrophy size={13} aria-hidden="true" />
                {detail.prizeLabel}
              </span>
            )}
            {detail.participationLabel && (
              <span className="cc-challenge-prize-chip is-keepsake">
                <IconGift size={13} aria-hidden="true" />
                {detail.participationLabel}
              </span>
            )}
            {detail.prizeCredits > 0 && (
              <span className="cc-challenge-prize-chip">
                <IconSparkles size={13} aria-hidden="true" />
                {t("cc.feed.challenges.bonusCredits", { count: String(detail.prizeCredits) })}
              </span>
            )}
          </div>

          {isActive && (
            <div className="cc-challenge-hero-actions">
              <Button
                variant="primary"
                size="compact"
                icon={isPhoto ? <IconCamera size={14} /> : <IconTrophy size={14} />}
                onClick={() => onEnterChallenge(detail)}
              >
                {detail.myEntry ? t("cc.feed.challenges.replaceEntry") : t("cc.feed.challenges.enter")}
              </Button>
            </div>
          )}
        </div>
      </section>

      {detail.myEntry && (
        <div className="cc-challenge-my-entry-bar">
          <div className="cc-challenge-my-entry-copy">
            <strong>
              <IconCheck size={14} aria-hidden="true" />
              {t("cc.feed.challenges.yourEntryTitle")}
            </strong>
            <span>
              {myEntryRank > 0
                ? t("cc.feed.challenges.yourEntryRank", {
                    rank: String(myEntryRank),
                    hearts: String(detail.myEntry.hearts),
                  })
                : t("cc.feed.challenges.yourEntryHearts", { hearts: String(detail.myEntry.hearts) })}
            </span>
            {isActive && (
              <small>{t("cc.feed.challenges.replaceHint")}</small>
            )}
          </div>
          <div className="cc-challenge-my-entry-actions">
            <Button
              variant="primary"
              size="compact"
              icon={<IconLink size={14} />}
              onClick={() => onCopyShareLink({ kind: "challenge", slug: detail.slug })}
            >
              {t("cc.feed.challenges.shareForHearts")}
            </Button>
            {isActive && (
              <Button variant="secondary" size="compact" onClick={() => onEnterChallenge(detail)}>
                {t("cc.feed.challenges.replaceEntry")}
              </Button>
            )}
          </div>
        </div>
      )}

      {showPodium && (
        <section className="cc-challenge-podium" aria-label={t("cc.feed.challenges.podiumTitle")}>
          {podiumEntries.map((entry, idx) => {
            const rank = idx + 1;
            const img = entryImage(entry);
            const heartKind = entry.moment ? "moment" : entry.pet ? "pet" : null;
            const heartId = entry.moment?.id ?? entry.pet?.id ?? "";
            const isHearted = entry.moment?.hearted ?? entry.pet?.hearted ?? false;
            const isHeartBusy = heartKind !== null && heartBusyKey === `${heartKind}:${heartId}`;
            const petInstalled = entry.pet ? installedPetIds.has(entry.pet.id) : false;
            const commentCount = entry.moment?.comments ?? entry.pet?.comments ?? 0;
            const reportKind = entry.moment ? "moment" : entry.pet ? "pet" : null;
            const reportId = entry.moment?.id ?? entry.pet?.id ?? "";
            return (
              <article key={`${entry.user.username}-${rank}`} className={`cc-podium-card is-rank-${rank}`}>
                <span className="cc-podium-rank">#{rank}</span>
                {img ? (
                  entry.pet?.atlasUrl ? (
                    <div className="cc-podium-art is-sprite">
                      <SpriteFrame
                        src={entry.pet.atlasUrl}
                        label={entry.pet.name}
                        spriteLayout={studioAtlasLayout}
                        size="thumb"
                        playing={false}
                      />
                    </div>
                  ) : (
                    <img src={img} alt="" className="cc-podium-art" loading="lazy" />
                  )
                ) : (
                  <div className="cc-podium-art is-empty" aria-hidden="true">
                    <IconTrophy size={22} />
                  </div>
                )}
                <strong className="cc-podium-title">{entryTitle(entry)}</strong>
                <button
                  type="button"
                  className="cc-feed-inline-user"
                  onClick={() => onOpenCreator(entry.user.username)}
                >
                  @{entry.user.username}
                </button>
                <div className="cc-entry-card-actions">
                  {heartKind ? (
                    <button
                      type="button"
                      className={`cc-feed-action-btn ${isHearted ? "is-hearted" : ""}`}
                      aria-pressed={isHearted}
                      disabled={isHeartBusy}
                      onClick={() => handleToggleEntryHeart(entry)}
                    >
                      {isHearted ? <IconHeartFilled size={14} /> : <IconHeart size={14} />}
                      <span>{formatCompactCount(entry.hearts)}</span>
                    </button>
                  ) : (
                    <span className="cc-podium-hearts">
                      <IconHeartFilled size={12} aria-hidden="true" />
                      {formatCompactCount(entry.hearts)}
                    </span>
                  )}
                  {heartKind && (
                    <button
                      type="button"
                      className="cc-feed-action-btn"
                      onClick={() => onOpenComments(heartKind, heartId, entryTitle(entry))}
                    >
                      <IconMessageCircle size={14} />
                      <span>{commentCount}</span>
                    </button>
                  )}
                  {entry.pet && !petInstalled && (
                    <button
                      type="button"
                      className="cc-feed-action-btn"
                      aria-label={t("cc.feed.installPet")}
                      title={t("cc.feed.installPet")}
                      disabled={installingId !== null}
                      onClick={() => onInstallCommunityPet(entry.pet!.id, entry.pet!.name)}
                    >
                      <IconDownload size={14} />
                    </button>
                  )}
                  {reportKind && !entry.moment?.mine && (
                    <button
                      type="button"
                      className="cc-feed-icon-btn"
                      aria-label={t("cc.feed.report")}
                      title={t("cc.feed.report")}
                      onClick={() => setReportTarget({ kind: reportKind, id: reportId })}
                    >
                      <IconFlag size={13} />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      )}

      <div className="cc-challenge-entries-head">
        <h3>
          {t("cc.feed.challenges.entriesHeading", { count: String(detail.entryCount) })}
        </h3>
        <Segmented
          label={t("cc.feed.challenges.sortLabel")}
          small
          value={sort}
          onChange={setSort}
          options={[
            { value: "hearts", label: t("cc.feed.challenges.sortMostHearted") },
            { value: "newest", label: t("cc.feed.challenges.sortNewest") },
          ]}
        />
      </div>

      {detail.items.length === 0 ? (
        <div className="cc-challenges-empty">
          <IconSparkles size={24} aria-hidden="true" />
          <strong>{t("cc.feed.challenges.noEntriesTitle")}</strong>
          <p>{t("cc.feed.challenges.noEntriesBody")}</p>
        </div>
      ) : (
        <div className="cc-challenge-entry-grid">
          {gridEntries.map((entry) => {
            const img = entryImage(entry);
            const heartKind = entry.moment ? "moment" : entry.pet ? "pet" : null;
            const heartId = entry.moment?.id ?? entry.pet?.id ?? "";
            const isHearted = entry.moment?.hearted ?? entry.pet?.hearted ?? false;
            const isHeartBusy = heartKind !== null && heartBusyKey === `${heartKind}:${heartId}`;
            const petInstalled = entry.pet ? installedPetIds.has(entry.pet.id) : false;
            const reportKind = entry.moment ? "moment" : entry.pet ? "pet" : null;
            const reportId = entry.moment?.id ?? entry.pet?.id ?? "";
            const commentCount = entry.moment?.comments ?? entry.pet?.comments ?? 0;

            return (
              <article key={`${entry.user.username}-${entry.kind}-${heartId}`} className="cc-challenge-entry-card">
                {img && (
                  entry.pet?.atlasUrl ? (
                    <div className="cc-entry-card-art is-sprite">
                      <SpriteFrame
                        src={entry.pet.atlasUrl}
                        label={entry.pet.name}
                        spriteLayout={studioAtlasLayout}
                        size="detail"
                        playing={false}
                      />
                    </div>
                  ) : (
                    <img src={img} alt="" className="cc-entry-card-art" loading="lazy" />
                  )
                )}
                <div className="cc-entry-card-body">
                  <button
                    type="button"
                    className="cc-feed-inline-user"
                    onClick={() => onOpenCreator(entry.user.username)}
                  >
                    @{entry.user.username}
                  </button>
                  <p className="cc-entry-card-title">{entryTitle(entry)}</p>
                  <div className="cc-entry-card-actions">
                    {heartKind && (
                      <button
                        type="button"
                        className={`cc-feed-action-btn ${isHearted ? "is-hearted" : ""}`}
                        aria-pressed={isHearted}
                        disabled={isHeartBusy}
                        onClick={() => handleToggleEntryHeart(entry)}
                      >
                        {isHearted ? <IconHeartFilled size={15} /> : <IconHeart size={15} />}
                        <span>{formatCompactCount(entry.hearts)}</span>
                      </button>
                    )}
                    {heartKind && (
                      <button
                        type="button"
                        className="cc-feed-action-btn"
                        onClick={() => onOpenComments(heartKind, heartId, entryTitle(entry))}
                      >
                        <IconMessageCircle size={15} />
                        <span>{commentCount}</span>
                      </button>
                    )}
                    {entry.pet && !petInstalled && (
                      <button
                        type="button"
                        className="cc-feed-action-btn"
                        disabled={installingId !== null}
                        onClick={() => onInstallCommunityPet(entry.pet!.id, entry.pet!.name)}
                      >
                        <IconDownload size={14} />
                      </button>
                    )}
                    {reportKind && !entry.moment?.mine && (
                      <button
                        type="button"
                        className="cc-feed-icon-btn"
                        aria-label={t("cc.feed.report")}
                        title={t("cc.feed.report")}
                        onClick={() => setReportTarget({ kind: reportKind, id: reportId })}
                      >
                        <IconFlag size={13} />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        isOpen={reportTarget !== null}
        title={t("cc.feed.reportConfirm.title")}
        message={t("cc.feed.reportConfirm.body")}
        confirmLabel={t("cc.feed.report")}
        cancelLabel={t("cc.feed.cancel")}
        closeLabel={t("cc.feed.close")}
        onClose={() => setReportTarget(null)}
        onConfirm={() => {
          if (reportTarget) {
            onReport(reportTarget.kind, reportTarget.id);
          }
          setReportTarget(null);
        }}
      />
    </div>
  );
}
