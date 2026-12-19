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
import { Button } from "../components/ui/Button.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";
import { useI18n } from "../i18n.js";
import { getCatalogPetSpriteLayout } from "../pet-preview-state.js";
import { formatCompactCount } from "../pets/pet-browser-helpers.js";
import { RarityBadge } from "../pets/motion-rarity.js";
import { PageNotice, PageTabs, type PageTab } from "../shell/page-kit.js";
import { challengeThemeClass } from "./challenge-theme.js";

type ProfileTabId = "moments" | "pets" | "trophies";
type CreatorReportReason = "offensive" | "copied" | "personal" | "other";

const studioAtlasLayout = getCatalogPetSpriteLayout(2);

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
  const [reporting, setReporting] = useState(false);

  const profileRequests = useLatestRequest();
  const momentsRequests = useLatestRequest();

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

  const tabs = useMemo<readonly PageTab<ProfileTabId>[]>(() => {
    if (!profile) return [];
    const items: PageTab<ProfileTabId>[] = [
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

  async function handleSubmitReport(): Promise<void> {
    if (!profile || reporting) return;
    setReporting(true);
    try {
      await onReportCreator(profile.username, reportReason);
      setReportOpen(false);
    } finally {
      setReporting(false);
    }
  }

  if (loading && !profile) {
    return (
      <div className="cc-profile-view">
        <button type="button" className="cc-feed-link-btn" onClick={onBack}>
          <IconArrowLeft size={14} aria-hidden="true" />
          {t("cc.feed.profile.back")}
        </button>
        <div className="cc-feed-loading">{t("cc.feed.loading")}</div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="cc-profile-view">
        <button type="button" className="cc-feed-link-btn" onClick={onBack}>
          <IconArrowLeft size={14} aria-hidden="true" />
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
        <button type="button" className="cc-feed-link-btn" onClick={onBack}>
          <IconArrowLeft size={14} aria-hidden="true" />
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
              <select
                value={reportReason}
                aria-label={t("cc.feed.profile.reportReasonLabel")}
                onChange={(event) => setReportReason(event.target.value as CreatorReportReason)}
              >
                <option value="offensive">{t("cc.feed.profile.reportOffensive")}</option>
                <option value="copied">{t("cc.feed.profile.reportCopied")}</option>
                <option value="personal">{t("cc.feed.profile.reportPersonal")}</option>
                <option value="other">{t("cc.feed.profile.reportOther")}</option>
              </select>
              <Button variant="danger" size="compact" disabled={reporting} onClick={() => void handleSubmitReport()}>
                {t("cc.feed.profile.submitReport")}
              </Button>
              <Button variant="secondary" size="compact" onClick={() => setReportOpen(false)}>
                {t("cc.feed.cancel")}
              </Button>
            </div>
          )}
        </div>
      </section>

      <PageTabs label={t("cc.feed.profile.tabsLabel")} tabs={tabs} value={activeTab} onChange={setActiveTab} />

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
                            onClick={() => onDeleteMoment(moment.id)}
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
                          variant="primary"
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
                    {badge.id.replace(/_/g, " ")}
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
    </div>
  );
}
