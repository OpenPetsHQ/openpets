import React, { useCallback, useEffect, useState } from "react";
import { IconArrowLeft, IconCheck, IconDownload, IconFlag, IconLink } from "@tabler/icons-react";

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
import { ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useEscapeBack } from "../hooks/useEscapeBack.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";
import { useI18n } from "../i18n.js";
import { IllustratedEmpty, LoadFailed, Segmented } from "../shell/page-kit.js";
import { useErrorToast } from "../shell/toasts.js";
import { ChallengeFacts } from "./ChallengeFacts.js";
import { ChallengePoster } from "./ChallengePoster.js";
import { EntryTile } from "./EntryTile.js";
import { FeedCardSkeletons } from "./FeedCardSkeletons.js";
import { PetLink, type PetLinkTarget } from "./PetLink.js";
import { PictureLightbox, type LightboxPicture } from "./PictureLightbox.js";

function entryTitle(entry: StudioChallengeEntry): string {
  if (entry.pet?.name) return entry.pet.name;
  if (entry.moment?.caption) return entry.moment.caption;
  if (entry.moment?.pets[0]?.name) return entry.moment.pets[0].name;
  if (entry.plugin?.name) return entry.plugin.name;
  return "";
}

const PODIUM_MIN_ENTRIES = 5;

/** Entries that are a pet or plugin open its page; posts keep plain text. */
function EntryTitle({ entry, onOpenPet, onOpenPlugin }: {
  readonly entry: StudioChallengeEntry;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
  readonly onOpenPlugin: (pluginId: string) => void;
}) {
  const { pet, plugin } = entry;
  const title = entryTitle(entry);
  if (pet) {
    return <PetLink pet={{ source: "community", id: pet.id }} onOpenPet={onOpenPet}>{title}</PetLink>;
  }
  if (plugin) {
    return <button type="button" className="cc-pet-link" onClick={() => onOpenPlugin(plugin.id)}>{title}</button>;
  }
  return <>{title}</>;
}

export function ChallengeDetailView({
  api,
  slug,
  installedPetIds,
  installingId,
  heartBusyKey,
  refreshSignal,
  backLabel,
  onBack,
  onEnterChallenge,
  onOpenCreator,
  onToggleHeart,
  onOpenComments,
  onCopyShareLink,
  onInstallCommunityPet,
  onReport,
  onDetailLoaded,
  active,
  onOpenPet,
  onOpenPlugin,
}: {
  readonly api: ControlCenterApi;
  readonly slug: string;
  readonly installedPetIds: ReadonlySet<string>;
  readonly installingId: string | null;
  readonly heartBusyKey: string | null;
  readonly refreshSignal: number;
  /** Names the page that opened this one, when it was not Community. */
  readonly backLabel?: string;
  readonly onBack: () => void;
  readonly onEnterChallenge: (challenge: StudioChallengeDetail) => void;
  readonly onOpenCreator: (username: string) => void;
  readonly onToggleHeart: (kind: StudioHeartTargetKind, id: string, nextOn: boolean) => void;
  readonly onOpenComments: (kind: StudioCommentTargetKind, id: string, title: string) => void;
  readonly onCopyShareLink: (target: ShareLinkTarget) => void;
  readonly onInstallCommunityPet: (projectId: string, name: string) => void;
  readonly onReport: (kind: StudioReportTargetKind, id: string) => void;
  /** False while another page covers this one. */
  readonly active: boolean;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
  readonly onOpenPlugin: (pluginId: string) => void;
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

  const [lightbox, setLightbox] = useState<LightboxPicture | null>(null);

  const requests = useLatestRequest();
  useEscapeBack(onBack, { disabled: !active });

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

  useErrorToast(active && loadedDetail?.slug === slug ? error : null, {
    action: { label: t("common.retry"), onClick: () => void loadDetail(slug, sort) },
  });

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

  if (loading && !detail) {
    return (
      <div className="cc-challenge-detail">
        <button type="button" className="cc-back" onClick={onBack}>
          <IconArrowLeft size={15} aria-hidden="true" />
          {backLabel ?? t("cc.feed.challenges.backToAll")}
        </button>
        <FeedCardSkeletons count={2} />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="cc-challenge-detail">
        <button type="button" className="cc-back" onClick={onBack}>
          <IconArrowLeft size={15} aria-hidden="true" />
          {backLabel ?? t("cc.feed.challenges.backToAll")}
        </button>
        <LoadFailed title={error ? undefined : t("cc.feed.challenges.notFound")} message={error} onRetry={() => void loadDetail(slug, sort)} />
      </div>
    );
  }

  const isActive = detail.status === "active" && nowSeconds < detail.endsAt;
  const isOpenOrNext = isActive || detail.status === "upcoming";
  const showPodium = sort === "hearts" && detail.entryCount >= PODIUM_MIN_ENTRIES && detail.items.length >= 3;
  const podiumEntries = showPodium ? detail.items.slice(0, 3) : [];
  // Do not repeat the top three at the start of the gallery below them.
  const galleryEntries = showPodium ? detail.items.slice(3) : detail.items;

  const myEntryRank = sort === "hearts" && detail.myEntry
    ? detail.items.findIndex((item) => item.user.username === detail.myEntry!.user.username) + 1
    : 0;

  const renderEntry = (entry: StudioChallengeEntry, rank?: 1 | 2 | 3) => {
    const { pet, moment } = entry;
    const subject = pet ?? moment;
    const kind = pet ? "pet" : "moment";
    const isMine = pet?.mine ?? moment?.mine ?? false;
    return (
      <EntryTile
        key={`${entry.user.username}:${entry.kind}:${subject?.id ?? entry.plugin?.id ?? ""}`}
        pet={pet}
        moment={moment}
        title={entryTitle(entry)}
        titleLink={<EntryTitle entry={entry} onOpenPet={onOpenPet} onOpenPlugin={onOpenPlugin} />}
        author={entry.user}
        rank={rank}
        hearts={entry.hearts}
        heartBusy={subject !== undefined && heartBusyKey === `${kind}:${subject.id}`}
        onToggleHeart={onToggleHeart}
        onOpenComments={onOpenComments}
        onOpenCreator={onOpenCreator}
        onOpenPet={onOpenPet}
        onOpenPicture={setLightbox}
      >
        {pet && !installedPetIds.has(pet.id) && (
          <button
            type="button"
            className="cc-feed-icon-btn"
            aria-label={t("cc.feed.installPet")}
            title={t("cc.feed.installPet")}
            disabled={installingId !== null}
            onClick={() => onInstallCommunityPet(pet.id, pet.name)}
          >
            <IconDownload size={17} />
          </button>
        )}
        {subject && !isMine && (
          <button
            type="button"
            className="cc-feed-icon-btn"
            aria-label={t("cc.feed.report")}
            title={t("cc.feed.report")}
            onClick={() => setReportTarget({ kind, id: subject.id })}
          >
            <IconFlag size={15} />
          </button>
        )}
      </EntryTile>
    );
  };

  return (
    <div className="cc-challenge-detail">
      <div className="cc-challenge-detail-nav">
        <button type="button" className="cc-back" onClick={onBack}>
          <IconArrowLeft size={15} aria-hidden="true" />
          {backLabel ?? t("cc.feed.challenges.backToAll")}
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

      <ChallengePoster challenge={detail} nowSeconds={nowSeconds} onOpenCreator={onOpenCreator}>
        {isActive && !detail.myEntry && (
          <Button variant="primary" onClick={() => onEnterChallenge(detail)}>
            {t("cc.feed.challenges.enter")}
          </Button>
        )}
      </ChallengePoster>

      <div className={`cc-challenge-body ${isOpenOrNext ? "has-facts" : ""}`}>
        {isOpenOrNext && <ChallengeFacts challenge={detail} nowSeconds={nowSeconds} />}
        <div className="cc-challenge-main">
          {detail.myEntry && (
            <div className="cc-challenge-my-entry-bar">
              <div className="cc-challenge-my-entry-copy">
                <strong>
                  <IconCheck size={14} aria-hidden="true" />
                  {isActive ? t("cc.feed.challenges.yourEntryTitle") : t("cc.feed.challenges.yourEntryFinal")}
                </strong>
                <span>
                  {myEntryRank > 0
                    ? t(isActive ? "cc.feed.challenges.yourEntryRank" : "cc.feed.challenges.yourEntryFinalRank", {
                        rank: String(myEntryRank),
                        hearts: String(detail.myEntry.hearts),
                      })
                    : t("cc.feed.challenges.yourEntryHearts", { hearts: String(detail.myEntry.hearts) })}
                </span>
                {isActive && (
                  <small>{t("cc.feed.challenges.replaceHint")}</small>
                )}
              </div>
              {isActive && (
                <div className="cc-challenge-my-entry-actions">
                  <Button
                    variant="primary"
                    size="compact"
                    icon={<IconLink size={14} />}
                    onClick={() => onCopyShareLink({ kind: "challenge", slug: detail.slug })}
                  >
                    {t("cc.feed.challenges.shareForHearts")}
                  </Button>
                  <Button variant="secondary" size="compact" onClick={() => onEnterChallenge(detail)}>
                    {t("cc.feed.challenges.replaceEntry")}
                  </Button>
                </div>
              )}
            </div>
          )}

          {(isActive || detail.items.length > 0) && (
            <div className="cc-challenge-entries-head">
              <h3>{t("cc.feed.challenges.entriesHeading", { count: String(detail.entryCount) })}</h3>
              {detail.items.length > 1 && (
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
              )}
            </div>
          )}

          {isActive && detail.items.length === 0 && (
            <IllustratedEmpty
              art="empty-challenges"
              title={t("cc.feed.challenges.noEntriesTitle")}
              body={t("cc.feed.challenges.noEntriesBody")}
            />
          )}

          {showPodium && (
            <section className="cc-podium" aria-label={t("cc.feed.challenges.podiumTitle")}>
              {podiumEntries.map((entry, index) => renderEntry(entry, (index + 1) as 1 | 2 | 3))}
            </section>
          )}

          {galleryEntries.length > 0 && (
            <div className="cc-tiles">
              {galleryEntries.map((entry) => renderEntry(entry))}
            </div>
          )}
        </div>
      </div>

      <PictureLightbox picture={lightbox} onClose={() => setLightbox(null)} />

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
