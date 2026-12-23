import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  IconArrowLeft,
  IconAward,
  IconCheck,
  IconDownload,
  IconExternalLink,
  IconFlag,
  IconHeart,
  IconHeartFilled,
  IconLink,
  IconLogout,
  IconMessageCircle,
  IconPencil,
  IconPlus,
  IconSparkles,
  IconTrophy,
} from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type {
  ShareLinkTarget,
  StudioCommentTargetKind,
  StudioCreatorCompanion,
  StudioCreatorProfile,
  StudioHeartTargetKind,
  FeedMoment,
} from "../../../studio/studio-contract.js";
import { PetPreviewCard, safePetImage, safeStudioMediaUrl, SpriteFrame } from "../components/PetSprite.js";
import { ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useEscapeBack } from "../hooks/useEscapeBack.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";
import { useI18n } from "../i18n.js";
import { getCatalogPetSpriteLayout } from "../pet-preview-state.js";
import { formatCompactCount } from "../pets/pet-browser-helpers.js";
import { RarityBadge } from "../pets/motion-rarity.js";
import { PageNotice, Select } from "../shell/page-kit.js";
import { challengeThemeClass } from "./challenge-theme.js";

type ProfileTabId = "moments" | "pets" | "trophies";
type CreatorReportReason = "offensive" | "copied" | "personal" | "other";

const studioAtlasLayout = getCatalogPetSpriteLayout(2);

const KNOWN_BADGE_KEYS: Readonly<Record<string, string>> = {
  founder: "cc.feed.badge.founder",
  early_adopter: "cc.feed.badge.earlyAdopter",
  first_moment: "cc.feed.badge.firstMoment",
  first_pet: "cc.feed.badge.firstPet",
  challenge_winner: "cc.feed.badge.challengeWinner",
  challenge_participant: "cc.feed.badge.challengeParticipant",
  community_creator: "cc.feed.badge.communityCreator",
  pet_voter: "cc.feed.badge.petVoter",
};

function formatBadgeLabel(
  badgeId: string,
  t: (key: string) => string,
): string {
  const key = KNOWN_BADGE_KEYS[badgeId];
  if (key) {
    return t(key);
  }
  return badgeId
    .split(/[_-]+/)
    .filter(Boolean)
    .map((word) => word.slice(0, 1).toUpperCase() + word.slice(1))
    .join(" ");
}

function CompanionArt({
  companion,
  size = "detail",
  playing = false,
}: {
  readonly companion: StudioCreatorCompanion;
  readonly size?: "thumb" | "detail" | "mini";
  readonly playing?: boolean;
}) {
  const isMotion = companion.format === "motion" && Boolean(companion.previewClipUrl);
  const src = isMotion ? companion.previewClipUrl ?? undefined : companion.atlasUrl ?? undefined;
  const safeSrc = safePetImage(src);
  if (!safeSrc) {
    return null;
  }
  if (isMotion && playing) {
    return <PetPreviewCard src={safeSrc} label={companion.name} previewFormat="image" size={size} />;
  }
  return (
    <SpriteFrame
      src={safeSrc}
      label={companion.name}
      spriteLayout={getCatalogPetSpriteLayout(companion.rows >= 11 ? 2 : undefined)}
      size={size}
      playing={playing}
    />
  );
}

function formatJoinedDate(unixSeconds: number, locale: string): string {
  if (!unixSeconds || !Number.isFinite(unixSeconds)) return "";
  try {
    return new Intl.DateTimeFormat(locale, { month: "short", year: "numeric" }).format(new Date(unixSeconds * 1000));
  } catch {
    return "";
  }
}

export function CreatorProfileView({
  api,
  username,
  installedPetIds,
  installingId,
  heartBusyKey,
  refreshSignal,
  onBack,
  onEditProfile,
  onPostMoment,
  onSignOut,
  onOpenChallenge,
  onCopyShareLink,
  onToggleHeart,
  onOpenComments,
  onDeleteMoment,
  onInstallCommunityPet,
  onReportCreator,
  onProfileLoaded,
}: {
  readonly api: ControlCenterApi;
  readonly username: string;
  readonly installedPetIds: ReadonlySet<string>;
  readonly installingId: string | null;
  readonly heartBusyKey: string | null;
  readonly refreshSignal: number;
  readonly onBack: () => void;
  readonly onEditProfile: (profile: StudioCreatorProfile) => void;
  readonly onPostMoment: () => void;
  readonly onSignOut: () => void;
  readonly onOpenChallenge: (slug: string) => void;
  readonly onCopyShareLink: (target: ShareLinkTarget) => void;
  readonly onToggleHeart: (kind: StudioHeartTargetKind, id: string, nextOn: boolean) => void;
  readonly onOpenComments: (kind: StudioCommentTargetKind, id: string, title: string) => void;
  readonly onDeleteMoment: (momentId: string) => void;
  readonly onInstallCommunityPet: (projectId: string, name: string) => void;
  readonly onReportCreator: (username: string, reason: CreatorReportReason) => Promise<void>;
  readonly onProfileLoaded?: (profile: StudioCreatorProfile) => void;
}) {
  const { t, locale } = useI18n();
  const [profile, setProfile] = useState<StudioCreatorProfile | null>(null);
  const [moments, setMoments] = useState<readonly FeedMoment[]>([]);
  const [momentsNext, setMomentsNext] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<ProfileTabId>("moments");
  const tabInitializedRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [loadingMoments, setLoadingMoments] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<CreatorReportReason>("offensive");
  const [confirmReportOpen, setConfirmReportOpen] = useState(false);
  const [deleteMomentId, setDeleteMomentId] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);

  const chipRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const profileRequests = useLatestRequest();
  const momentsRequests = useLatestRequest();
  useEscapeBack(onBack);

  const loadProfile = useCallback(async (targetUsername: string) => {
    if (!api.getCreatorProfile) {
      setLoading(false);
      return;
    }
    const gen = profileRequests.begin();
    setLoading(true);
    setError(null);
    const result = await api.getCreatorProfile(targetUsername);
    if (!profileRequests.isCurrent(gen)) return;
    setLoading(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setProfile(result.data);
    onProfileLoaded?.(result.data);
    if (!tabInitializedRef.current) {
      setActiveTab(result.data.pets.length > 0 ? "pets" : "moments");
      tabInitializedRef.current = true;
    }
  }, [api, profileRequests, onProfileLoaded]);

  const loadMoments = useCallback(async (targetUsername: string, before?: number) => {
    if (!api.getCreatorMoments) return;
    const gen = momentsRequests.begin();
    setLoadingMoments(true);
    const result = await api.getCreatorMoments(targetUsername, before ? { before } : {});
    if (!momentsRequests.isCurrent(gen)) return;
    setLoadingMoments(false);
    if (!result.ok) return;
    if (before) {
      setMoments((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        return [...prev, ...result.data.moments.filter((m) => !seen.has(m.id))];
      });
    } else {
      setMoments(result.data.moments);
    }
    setMomentsNext(result.data.next);
  }, [api, momentsRequests]);

  useEffect(() => {
    tabInitializedRef.current = false;
    setProfile(null);
    setMoments([]);
    setMomentsNext(null);
    setReportOpen(false);
  }, [username]);

  useEffect(() => {
    void loadProfile(username);
    void loadMoments(username);
  }, [username, refreshSignal, loadProfile, loadMoments]);

  const tabs = useMemo<ReadonlyArray<{ readonly id: ProfileTabId; readonly label: string; readonly count: number }>>(() => {
    if (!profile) return [];
    const items: Array<{ readonly id: ProfileTabId; readonly label: string; readonly count: number }> = [
      { id: "moments", label: t("cc.feed.profile.tabMoments"), count: profile.counts.moments },
    ];
    if (profile.pets.length > 0 || profile.mine) {
      items.push({ id: "pets", label: t("cc.feed.profile.tabPets"), count: profile.counts.pets });
    }
    const keepsakeCount =
      profile.badges.length
      + Object.keys(profile.keepsakes.claimedKeys).length
      + profile.challengeWins.length;
    items.push({ id: "trophies", label: t("cc.feed.profile.tabTrophies"), count: keepsakeCount });
    return items;
  }, [profile, t]);

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % tabs.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = tabs.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const target = tabs[nextIndex];
    if (target) {
      setActiveTab(target.id);
      chipRefs.current[nextIndex]?.focus();
    }
  };

  async function handleSubmitReport(): Promise<void> {
    if (!profile || reporting) return;
    setReporting(true);
    try {
      await onReportCreator(profile.username, reportReason);
      setConfirmReportOpen(false);
      setReportOpen(false);
    } finally {
      setReporting(false);
    }
  }

  if (loading && !profile) {
    return (
      <div className="cc-profile-view">
        <button type="button" className="cc-back" onClick={onBack}>
          <IconArrowLeft size={15} aria-hidden="true" />
          {t("cc.feed.profile.back")}
        </button>
        <div className="cc-feed-skeleton-list" aria-busy="true" aria-label={t("cc.feed.loading")}>
          <div className="cc-feed-skeleton-card" />
          <div className="cc-feed-skeleton-card is-short" />
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="cc-profile-view">
        <button type="button" className="cc-back" onClick={onBack}>
          <IconArrowLeft size={15} aria-hidden="true" />
          {t("cc.feed.profile.back")}
        </button>
        <PageNotice tone="warning">{error || t("cc.feed.profile.notFound")}</PageNotice>
      </div>
    );
  }

  const coverUrl = safeStudioMediaUrl(profile.coverUrl ?? undefined);
  const avatarUrl = safeStudioMediaUrl(profile.avatarUrl ?? undefined);
  const joinedLabel = formatJoinedDate(profile.joinedAt, locale);
  const claimedEntries = Object.entries(profile.keepsakes.claimedKeys);

  return (
    <div className="cc-profile-view">
      <div className="cc-challenge-detail-nav">
        <button type="button" className="cc-back" onClick={onBack}>
          <IconArrowLeft size={15} aria-hidden="true" />
          {t("cc.feed.profile.back")}
        </button>
      </div>

      {error && <PageNotice tone="warning">{error}</PageNotice>}

      <section className="cc-profile-hero">
        <div className="cc-profile-cover">
          {coverUrl && <img src={coverUrl} alt="" />}
        </div>

        <div className="cc-profile-hero-body">
          <div className="cc-profile-identity">
            <div className="cc-profile-avatar-wrap">
              {profile.avatarPet ? (
                <div className="cc-profile-avatar is-pet">
                  <CompanionArt companion={profile.avatarPet} size="mini" playing={false} />
                </div>
              ) : avatarUrl ? (
                <img src={avatarUrl} alt="" className="cc-profile-avatar" width={68} height={68} />
              ) : (
                <span className="cc-profile-avatar cc-profile-avatar-fallback" aria-hidden="true">
                  {(profile.name || profile.username).slice(0, 1).toUpperCase()}
                </span>
              )}
            </div>

            <div className="cc-profile-names">
              <h2>{profile.displayName || profile.name || profile.username}</h2>
              <p className="cc-profile-handle">
                <span>@{profile.username}</span>
                {joinedLabel && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{t("cc.feed.profile.joined", { date: joinedLabel })}</span>
                  </>
                )}
              </p>
              {profile.bio && <p className="cc-profile-bio">{profile.bio}</p>}
              <div className="cc-profile-stats">
                <span>
                  <IconHeartFilled size={13} aria-hidden="true" />
                  {t("cc.feed.profile.heartsReceived", { count: formatCompactCount(profile.hearts) })}
                </span>
                {profile.challengeWins.length > 0 && (
                  <span>
                    <IconTrophy size={13} aria-hidden="true" />
                    {t("cc.feed.profile.winsCount", { count: String(profile.challengeWins.length) })}
                  </span>
                )}
              </div>
            </div>

            {/* Featured Companion hero: only animated preview on the profile */}
            {profile.companion && (
              <div className="cc-profile-companion-card">
                <div className="cc-profile-companion-art">
                  <CompanionArt companion={profile.companion} size="mini" playing />
                </div>
                <div className="cc-profile-companion-meta">
                  <span className="cc-feed-muted">{t("cc.feed.profile.featuredCompanion")}</span>
                  <strong>{profile.companion.name}</strong>
                  {profile.companion.format === "motion" && (
                    <RarityBadge
                      rarity={profile.companion.rarity}
                      edition={profile.companion.edition}
                      showEdition
                      compact
                    />
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="cc-profile-actions">
            {profile.mine ? (
              <>
                <Button variant="primary" size="compact" icon={<IconPencil size={14} />} onClick={() => onEditProfile(profile)}>
                  {t("cc.feed.profile.editProfile")}
                </Button>
                <Button variant="secondary" size="compact" icon={<IconPlus size={14} />} onClick={onPostMoment}>
                  {t("cc.feed.postMoment")}
                </Button>
                <Button
                  variant="secondary"
                  size="compact"
                  icon={<IconLink size={14} />}
                  onClick={() => onCopyShareLink({ kind: "creator", username: profile.username })}
                >
                  {t("cc.feed.profile.shareProfile")}
                </Button>
                <button
                  type="button"
                  className="cc-feed-link-btn is-subtle"
                  onClick={() => void api.openStudioWebPath?.("/studio/account")}
                >
                  {t("cc.feed.profile.manageAccount")}
                  <IconExternalLink size={13} aria-hidden="true" />
                </button>
                <button type="button" className="cc-feed-link-btn is-subtle" onClick={onSignOut}>
                  <IconLogout size={13} aria-hidden="true" />
                  {t("cc.feed.auth.signOut")}
                </button>
              </>
            ) : (
              <>
                <Button
                  variant="secondary"
                  size="compact"
                  icon={<IconLink size={14} />}
                  onClick={() => onCopyShareLink({ kind: "creator", username: profile.username })}
                >
                  {t("cc.feed.profile.shareProfile")}
                </Button>
                <button
                  type="button"
                  className="cc-feed-link-btn is-subtle"
                  onClick={() => setReportOpen((prev) => !prev)}
                >
                  <IconFlag size={13} aria-hidden="true" />
                  {t("cc.feed.report")}
                </button>
              </>
            )}
          </div>

          {reportOpen && !profile.mine && (
            <div className="cc-profile-report-bar">
              <Select<CreatorReportReason>
                label={t("cc.feed.profile.reportReasonLabel")}
                value={reportReason}
                options={[
                  { value: "offensive", label: t("cc.feed.profile.reportOffensive") },
                  { value: "copied", label: t("cc.feed.profile.reportCopied") },
                  { value: "personal", label: t("cc.feed.profile.reportPersonal") },
                  { value: "other", label: t("cc.feed.profile.reportOther") },
                ]}
                onChange={setReportReason}
              />
              <Button
                variant="danger"
                size="compact"
                disabled={reporting}
                onClick={() => {
                  if (reportReason === "offensive") {
                    setConfirmReportOpen(true);
                  } else {
                    void handleSubmitReport();
                  }
                }}
              >
                {t("cc.feed.profile.submitReport")}
              </Button>
              <Button variant="secondary" size="compact" onClick={() => setReportOpen(false)}>
                {t("cc.feed.cancel")}
              </Button>
            </div>
          )}
        </div>
      </section>

      <div className="cc-chip-row" role="radiogroup" aria-label={t("cc.feed.profile.tabsLabel")}>
        {tabs.map((tabItem, index) => {
          const selected = tabItem.id === activeTab;
          return (
            <button
              key={tabItem.id}
              ref={(node) => {
                chipRefs.current[index] = node;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              className={`cc-chip ${selected ? "active" : ""}`}
              onClick={() => setActiveTab(tabItem.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
            >
              {tabItem.label}
              <span className="cc-chip-count">{tabItem.count}</span>
            </button>
          );
        })}
      </div>

      {activeTab === "moments" && (
        <div className="cc-profile-moments">
          {moments.length === 0 ? (
            <div className="cc-challenges-empty">
              <IconSparkles size={22} aria-hidden="true" />
              <strong>{t("cc.feed.profile.noMomentsTitle")}</strong>
              <p>{profile.mine ? t("cc.feed.profile.noMomentsOwnBody") : t("cc.feed.profile.noMomentsOtherBody")}</p>
            </div>
          ) : (
            <div className="cc-profile-moment-grid">
              {moments.map((moment) => {
                const img = moment.images[0] ? safeStudioMediaUrl(moment.images[0].url) : undefined;
                const isHeartBusy = heartBusyKey === `moment:${moment.id}`;
                return (
                  <article key={moment.id} className="cc-challenge-entry-card">
                    {img && <img src={img} alt="" className="cc-entry-card-art" loading="lazy" />}
                    <div className="cc-entry-card-body">
                      {moment.caption && <p className="cc-entry-card-title">{moment.caption}</p>}
                      <div className="cc-entry-card-actions">
                        <button
                          type="button"
                          className={`cc-feed-action-btn ${moment.hearted ? "is-hearted" : ""}`}
                          aria-pressed={moment.hearted}
                          disabled={isHeartBusy}
                          onClick={() => onToggleHeart("moment", moment.id, !moment.hearted)}
                        >
                          {moment.hearted ? <IconHeartFilled size={14} /> : <IconHeart size={14} />}
                          <span>{formatCompactCount(moment.hearts)}</span>
                        </button>
                        <button
                          type="button"
                          className="cc-feed-action-btn"
                          onClick={() => onOpenComments("moment", moment.id, profile.name || profile.username)}
                        >
                          <IconMessageCircle size={14} />
                          <span>{moment.comments}</span>
                        </button>
                        {moment.mine && (
                          <button
                            type="button"
                            className="cc-feed-link-btn is-subtle"
                            onClick={() => setDeleteMomentId(moment.id)}
                          >
                            {t("cc.feed.confirmDelete")}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {momentsNext !== null && (
            <div className="cc-feed-load-more">
              <Button variant="secondary" disabled={loadingMoments} onClick={() => void loadMoments(username, momentsNext)}>
                {loadingMoments ? t("cc.feed.loadingMore") : t("cc.feed.loadMore")}
              </Button>
            </div>
          )}
        </div>
      )}

      {activeTab === "pets" && (
        <div className="cc-profile-pets-grid">
          {profile.pets.length === 0 ? (
            <div className="cc-challenges-empty">
              <IconSparkles size={22} aria-hidden="true" />
              <strong>{t("cc.feed.profile.noPetsTitle")}</strong>
              <p>{t("cc.feed.profile.noPetsBody")}</p>
            </div>
          ) : (
            profile.pets.map((pet) => {
              const isInstalled = installedPetIds.has(pet.id);
              return (
                <article key={pet.id} className="cc-challenge-entry-card">
                  <div className="cc-entry-card-art is-sprite">
                    <SpriteFrame
                      src={pet.atlasUrl ?? undefined}
                      label={pet.name}
                      spriteLayout={studioAtlasLayout}
                      size="detail"
                      playing={false}
                    />
                  </div>
                  <div className="cc-entry-card-body">
                    <strong className="cc-entry-card-title">{pet.name}</strong>
                    <div className="cc-entry-card-actions">
                      {isInstalled ? (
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
                          onClick={() => onInstallCommunityPet(pet.id, pet.name)}
                        >
                          {t("cc.feed.installPet")}
                        </Button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      )}

      {activeTab === "trophies" && (
        <div className="cc-profile-trophies">
          {profile.badges.length > 0 && (
            <section className="cc-challenges-lane">
              <h3 className="cc-challenges-lane-title">{t("cc.feed.profile.badgesTitle")}</h3>
              <div className="cc-profile-badge-grid">
                {profile.badges.map((badge) => (
                  <span key={badge.id} className="cc-profile-badge-chip">
                    <IconAward size={14} aria-hidden="true" />
                    {formatBadgeLabel(badge.id, t)}
                  </span>
                ))}
              </div>
            </section>
          )}

          {profile.challengeWins.length > 0 && (
            <section className="cc-challenges-lane">
              <h3 className="cc-challenges-lane-title">{t("cc.feed.profile.challengeWinsTitle")}</h3>
              <div className="cc-profile-wins-grid">
                {profile.challengeWins.map((win) => (
                  <button
                    key={win.slug}
                    type="button"
                    className={`cc-challenge-teaser ${challengeThemeClass(win.theme)}`}
                    onClick={() => onOpenChallenge(win.slug)}
                  >
                    <IconTrophy size={18} aria-hidden="true" />
                    <div className="cc-challenge-teaser-copy">
                      <strong>{win.title}</strong>
                      {win.prizeLabel && <span>{win.prizeLabel}</span>}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {claimedEntries.length > 0 && (
            <section className="cc-challenges-lane">
              <h3 className="cc-challenges-lane-title">{t("cc.feed.profile.keepsakesTitle")}</h3>
              <div className="cc-profile-badge-grid">
                {claimedEntries.map(([key]) => (
                  <span key={key} className="cc-profile-badge-chip is-keepsake">
                    <IconSparkles size={13} aria-hidden="true" />
                    {key.replace(/^(?:pet|outfit):/, "").replace(/[:_-]+/g, " ")}
                  </span>
                ))}
              </div>
            </section>
          )}

          {profile.challengeEntries.length > 0 && (
            <section className="cc-challenges-lane">
              <h3 className="cc-challenges-lane-title">{t("cc.feed.profile.entriesTitle")}</h3>
              <div className="cc-profile-wins-grid">
                {profile.challengeEntries.map((entry) => (
                  <button
                    key={`${entry.slug}-${entry.subjectId}`}
                    type="button"
                    className={`cc-challenge-teaser ${challengeThemeClass(entry.theme)}`}
                    onClick={() => onOpenChallenge(entry.slug)}
                  >
                    <div className="cc-challenge-teaser-copy">
                      <strong>{entry.title}</strong>
                      <span>
                        {entry.won ? t("cc.feed.challenges.winnerBadge") : t("cc.feed.challenges.yourEntryHearts", { hearts: String(entry.hearts) })}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {profile.badges.length === 0 && profile.challengeWins.length === 0 && claimedEntries.length === 0 && profile.challengeEntries.length === 0 && (
            <div className="cc-challenges-empty">
              <IconAward size={22} aria-hidden="true" />
              <strong>{t("cc.feed.profile.noTrophiesTitle")}</strong>
              <p>{t("cc.feed.profile.noTrophiesBody")}</p>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        isOpen={deleteMomentId !== null}
        title={t("cc.feed.deleteMomentConfirm.title")}
        message={t("cc.feed.deleteMomentConfirm.body")}
        confirmLabel={t("cc.feed.confirmDelete")}
        cancelLabel={t("cc.feed.cancel")}
        closeLabel={t("cc.feed.close")}
        onClose={() => setDeleteMomentId(null)}
        onConfirm={() => {
          if (deleteMomentId) {
            onDeleteMoment(deleteMomentId);
          }
          setDeleteMomentId(null);
        }}
      />

      <ConfirmDialog
        isOpen={confirmReportOpen}
        title={t("cc.feed.reportConfirm.title")}
        message={t("cc.feed.reportConfirm.body")}
        confirmLabel={t("cc.feed.profile.submitReport")}
        cancelLabel={t("cc.feed.cancel")}
        closeLabel={t("cc.feed.close")}
        busy={reporting}
        onClose={() => setConfirmReportOpen(false)}
        onConfirm={() => void handleSubmitReport()}
      />
    </div>
  );
}
