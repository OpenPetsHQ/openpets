import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  IconArrowLeft,
  IconAward,
  IconCheck,
  IconDownload,
  IconExternalLink,
  IconFlag,
  IconHeartFilled,
  IconLink,
  IconLogout,
  IconPencil,
  IconPaw,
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
import { resolveChallengeArt } from "./challenge-art.js";
import { prizeText } from "./ChallengePoster.js";
import { describeCreatorBadge } from "./creator-badges.js";
import { EntryTile, SharedPetPicture } from "./EntryTile.js";
import { FeedCardSkeletons } from "./FeedCardSkeletons.js";
import { PetLink, type PetLinkTarget } from "./PetLink.js";
import { PictureLightbox, type LightboxPicture } from "./PictureLightbox.js";
import { TrophyTile } from "./TrophyTile.js";

type ProfileTabId = "moments" | "pets" | "trophies";
type CreatorReportReason = "offensive" | "copied" | "personal" | "other";

/** The cover has room for this many trophies beside the companion. */
const COVER_TROPHY_COUNT = 3;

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
  backLabel,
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
  active,
  onOpenPet,
}: {
  readonly api: ControlCenterApi;
  readonly username: string;
  readonly installedPetIds: ReadonlySet<string>;
  readonly installingId: string | null;
  readonly heartBusyKey: string | null;
  readonly refreshSignal: number;
  /** Names the page that opened this one, when it was not Community. */
  readonly backLabel?: string;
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
  /** False while another page covers this one. */
  readonly active: boolean;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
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
  const [lightbox, setLightbox] = useState<LightboxPicture | null>(null);

  const chipRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const profileRequests = useLatestRequest();
  const momentsRequests = useLatestRequest();
  useEscapeBack(onBack, { disabled: !active });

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
          {backLabel ?? t("cc.feed.profile.back")}
        </button>
        <FeedCardSkeletons count={2} />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="cc-profile-view">
        <button type="button" className="cc-back" onClick={onBack}>
          <IconArrowLeft size={15} aria-hidden="true" />
          {backLabel ?? t("cc.feed.profile.back")}
        </button>
        <PageNotice tone="warning">{error || t("cc.feed.profile.notFound")}</PageNotice>
      </div>
    );
  }

  const coverUrl = safeStudioMediaUrl(profile.coverUrl ?? undefined);
  const avatarUrl = safeStudioMediaUrl(profile.avatarUrl ?? undefined);
  const joinedLabel = formatJoinedDate(profile.joinedAt, locale);
  const [latestWin] = profile.challengeWins;
  const coverToneClass = latestWin ? resolveChallengeArt(latestWin).toneClass : "is-tone-launch";
  const claimedEntries = Object.entries(profile.keepsakes.claimedKeys);

  return (
    <div className="cc-profile-view">
      <div className="cc-challenge-detail-nav">
        <button type="button" className="cc-back" onClick={onBack}>
          <IconArrowLeft size={15} aria-hidden="true" />
          {backLabel ?? t("cc.feed.profile.back")}
        </button>
      </div>

      {error && <PageNotice tone="warning">{error}</PageNotice>}

      <section className="cc-profile-hero">
        <div className={`cc-profile-cover ${coverToneClass}`}>
          {coverUrl && <img src={coverUrl} alt="" className="cc-profile-cover-picture" />}
          <div className="cc-profile-stand">
            {profile.challengeWins.slice(0, COVER_TROPHY_COUNT).map((win) => (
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
              <PetLink pet={profile.companion} className="cc-profile-stand-pet" onOpenPet={onOpenPet}>
                <CompanionArt companion={profile.companion} playing />
              </PetLink>
            )}
          </div>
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
                    {profile.challengeWins.length === 1
                      ? t("cc.feed.profile.winsCountOne")
                      : t("cc.feed.profile.winsCount", { count: String(profile.challengeWins.length) })}
                  </span>
                )}
                {profile.companion && (
                  <span>
                    <IconPaw size={14} aria-hidden="true" />
                    {t("cc.feed.profile.featuredCompanion")}:
                    <PetLink pet={profile.companion} onOpenPet={onOpenPet}>{profile.companion.name}</PetLink>
                    {profile.companion.format === "motion" && (
                      <RarityBadge
                        rarity={profile.companion.rarity}
                        edition={profile.companion.edition}
                        showEdition
                        compact
                      />
                    )}
                  </span>
                )}
              </div>
            </div>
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
            <div className="cc-tiles">
              {moments.map((moment) => (
                <EntryTile
                  key={moment.id}
                  moment={moment}
                  title={moment.caption.trim()}
                  hearts={moment.hearts}
                  heartBusy={heartBusyKey === `moment:${moment.id}`}
                  onToggleHeart={onToggleHeart}
                  onOpenComments={(kind, id) => onOpenComments(kind, id, profile.name || profile.username)}
                  onOpenPet={onOpenPet}
                  onOpenPicture={setLightbox}
                >
                  {moment.mine && (
                    <button
                      type="button"
                      className="cc-feed-link-btn is-subtle"
                      onClick={() => setDeleteMomentId(moment.id)}
                    >
                      {t("cc.feed.confirmDelete")}
                    </button>
                  )}
                </EntryTile>
              ))}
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
        <div className="cc-tiles">
          {profile.pets.length === 0 ? (
            <div className="cc-challenges-empty">
              <IconSparkles size={22} aria-hidden="true" />
              <strong>{t("cc.feed.profile.noPetsTitle")}</strong>
              <p>{t("cc.feed.profile.noPetsBody")}</p>
            </div>
          ) : (
            profile.pets.map((pet) => {
              const petLink: PetLinkTarget = { source: "community", id: pet.id };
              return (
                <article key={pet.id} className="cc-tile">
                  <PetLink pet={petLink} className="cc-tile-art is-pet" onOpenPet={onOpenPet}>
                    <SharedPetPicture pet={pet} />
                  </PetLink>
                  <div className="cc-tile-copy">
                    <p className="cc-tile-title">
                      <PetLink pet={petLink} onOpenPet={onOpenPet}>{pet.name}</PetLink>
                    </p>
                  </div>
                  <div className="cc-tile-actions is-buttons">
                    {installedPetIds.has(pet.id) ? (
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
                </article>
              );
            })
          )}
        </div>
      )}

      {activeTab === "trophies" && (
        <div className="cc-profile-trophies">
          {profile.challengeWins.length > 0 && (
            <section className="cc-challenges-lane">
              <h3 className="cc-challenges-lane-title">{t("cc.feed.profile.challengeWinsTitle")}</h3>
              <div className="cc-trophy-tiles">
                {profile.challengeWins.map((win) => (
                  <TrophyTile
                    key={win.slug}
                    art={resolveChallengeArt(win)}
                    title={win.title}
                    onOpen={() => onOpenChallenge(win.slug)}
                  >
                    <span>{prizeText(win, t)}</span>
                  </TrophyTile>
                ))}
              </div>
            </section>
          )}

          {profile.badges.length > 0 && (
            <section className="cc-challenges-lane">
              <h3 className="cc-challenges-lane-title">{t("cc.feed.profile.badgesTitle")}</h3>
              <div className="cc-earned-badges">
                {profile.badges.map((badge) => {
                  const { icon: BadgeIcon, label } = describeCreatorBadge(badge.id, t);
                  return (
                    <div key={badge.id} className={`cc-earned-badge ${badge.id === "challenge_winner" ? "is-gold" : ""}`}>
                      <span aria-hidden="true"><BadgeIcon size={24} /></span>
                      <strong>{label}</strong>
                      <small>{formatJoinedDate(badge.earnedAt, locale)}</small>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {claimedEntries.length > 0 && (
            <section className="cc-challenges-lane">
              <h3 className="cc-challenges-lane-title">{t("cc.feed.profile.keepsakesTitle")}</h3>
              <div className="cc-keepsakes">
                {claimedEntries.map(([key]) => (
                  <span key={key} className="cc-keepsake">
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
              <div className="cc-next-challenges">
                {profile.challengeEntries.map((entry) => {
                  const art = resolveChallengeArt(entry);
                  return (
                    <button
                      key={`${entry.slug}-${entry.subjectId}`}
                      type="button"
                      className={`cc-next-challenge ${art.toneClass}`}
                      onClick={() => onOpenChallenge(entry.slug)}
                    >
                      <span className="cc-next-challenge-art">
                        <img src={art.imageUrl} alt="" className={`is-${art.kind}`} />
                      </span>
                      <span className="cc-next-challenge-copy">
                        <strong>{entry.title}</strong>
                        <span>{t("cc.feed.challenges.yourEntryHearts", { hearts: String(entry.hearts) })}</span>
                      </span>
                      {entry.won && (
                        <span className="cc-next-challenge-status">{t("cc.feed.badge.challengeWinner")}</span>
                      )}
                    </button>
                  );
                })}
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

      <PictureLightbox picture={lightbox} onClose={() => setLightbox(null)} />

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
