import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  IconArrowLeft,
  IconAward,
  IconCheck,
  IconDownload,
  IconFlag,
  IconLink,
  IconPencil,
  IconPlus,
  IconSparkles,
} from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type {
  ShareLinkTarget,
  StudioCommentTargetKind,
  StudioCreatorProfile,
  StudioHeartTargetKind,
  FeedMoment,
} from "../../../studio/studio-contract.js";
import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useEscapeBack } from "../hooks/useEscapeBack.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";
import { useI18n } from "../i18n.js";
import { formatCompactCount } from "../pets/pet-browser-helpers.js";
import { RarityBadge } from "../pets/motion-rarity.js";
import { LoadFailed, Select } from "../shell/page-kit.js";
import { useErrorToast } from "../shell/toasts.js";
import { resolveChallengeArt } from "./challenge-art.js";
import { prizeText } from "./ChallengePoster.js";
import { badgesStillToEarn, describeCreatorBadge, describeKeepsake, type EarnedArt } from "./creator-badges.js";
import { EntryTile, SharedPetPicture } from "./EntryTile.js";
import { FeedCardSkeletons } from "./FeedCardSkeletons.js";
import { PetLink, type PetLinkTarget } from "./PetLink.js";
import { PictureLightbox, type LightboxPicture } from "./PictureLightbox.js";
import { CompanionArt, ProfileAvatar, ProfileCover } from "./ProfileBanner.js";
import { TrophyTile } from "./TrophyTile.js";
import "./profile.css";

type ProfileTabId = "moments" | "pets" | "trophies";
type CreatorReportReason = "offensive" | "copied" | "personal" | "other";

/** The cover has room for this many trophies beside the companion. */
const COVER_TROPHY_COUNT = 3;
/** The header shows the newest badges; the rest are on the trophies tab. */
const HEADER_BADGE_COUNT = 6;

function EarnedTile({ art, note, notYet = false }: {
  readonly art: EarnedArt;
  readonly note?: string;
  /** Still to be earned. */
  readonly notYet?: boolean;
}) {
  return (
    <div className={`cc-earned-tile ${notYet ? "is-not-yet" : ""}`}>
      <img src={art.artUrl} alt="" draggable={false} />
      <strong>{art.label}</strong>
      {note && <small>{note}</small>}
    </div>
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

  useErrorToast(active && profile ? error : null, {
    action: { label: t("common.retry"), onClick: () => void loadProfile(username) },
  });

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

  const trophyCount = profile
    ? profile.badges.length + profile.challengeWins.length + Object.keys(profile.keepsakes.claimedKeys).length
    : 0;
  const tabs = useMemo<ReadonlyArray<{ readonly id: ProfileTabId; readonly label: string; readonly count: number }>>(() => {
    if (!profile) return [];
    const items: Array<{ readonly id: ProfileTabId; readonly label: string; readonly count: number }> = [
      { id: "moments", label: t("cc.feed.profile.tabMoments"), count: profile.counts.moments },
    ];
    if (profile.pets.length > 0 || profile.mine) {
      items.push({ id: "pets", label: t("cc.feed.profile.tabPets"), count: profile.counts.pets });
    }
    items.push({ id: "trophies", label: t("cc.feed.profile.tabTrophies"), count: trophyCount });
    return items;
  }, [profile, trophyCount, t]);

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
        <LoadFailed title={error ? undefined : t("cc.feed.profile.notFound")} message={error} onRetry={() => void loadProfile(username)} />
      </div>
    );
  }

  const coverUrl = safeStudioMediaUrl(profile.coverUrl ?? undefined);
  const avatarUrl = safeStudioMediaUrl(profile.avatarUrl ?? undefined);
  const joinedLabel = formatJoinedDate(profile.joinedAt, locale);
  const keepsakeKeys = Object.keys(profile.keepsakes.claimedKeys);
  const newestBadges = [...profile.badges].sort((a, b) => b.earnedAt - a.earnedAt);
  const badgesToEarn = profile.mine ? badgesStillToEarn(profile.badges.map((badge) => badge.id)) : [];
  const displayName = profile.displayName || profile.name || profile.username;

  return (
    <div className="cc-profile-view">
      <div className="cc-challenge-detail-nav">
        <button type="button" className="cc-back" onClick={onBack}>
          <IconArrowLeft size={15} aria-hidden="true" />
          {backLabel ?? t("cc.feed.profile.back")}
        </button>
      </div>

      <section className="cc-profile-hero">
        <ProfileCover imageUrl={coverUrl}>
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
          <div className="cc-profile-bar">
            <ProfileAvatar imageUrl={avatarUrl} isPhoto={profile.avatarPhoto} name={displayName} />
            <div className="cc-profile-actions">
              {!profile.mine && (
                <button
                  type="button"
                  className="cc-feed-link-btn is-subtle"
                  aria-expanded={reportOpen}
                  onClick={() => setReportOpen((prev) => !prev)}
                >
                  <IconFlag size={13} aria-hidden="true" />
                  {t("cc.feed.report")}
                </button>
              )}
              <Button
                variant="secondary"
                size="compact"
                icon={<IconLink size={14} />}
                onClick={() => onCopyShareLink({ kind: "creator", username: profile.username })}
              >
                {t("cc.feed.profile.shareProfile")}
              </Button>
              {profile.mine && (
                <>
                  <Button variant="secondary" size="compact" icon={<IconPlus size={14} />} onClick={onPostMoment}>
                    {t("cc.feed.postMoment")}
                  </Button>
                  <Button size="compact" icon={<IconPencil size={14} />} onClick={() => onEditProfile(profile)}>
                    {t("cc.feed.profile.editProfile")}
                  </Button>
                </>
              )}
            </div>
          </div>

          <div className="cc-profile-names">
            <h2>{displayName}</h2>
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
          </div>

          <div className="cc-profile-facts">
            <dl className="cc-profile-stats">
              <div>
                <dt>{t("cc.feed.profile.statHearts")}</dt>
                <dd>{formatCompactCount(profile.hearts)}</dd>
              </div>
              {profile.challengeWins.length > 0 && (
                <div>
                  <dt>{t("cc.feed.profile.statWins")}</dt>
                  <dd>{profile.challengeWins.length}</dd>
                </div>
              )}
            </dl>

            {profile.companion && (
              <PetLink pet={profile.companion} className="cc-profile-companion" onOpenPet={onOpenPet}>
                <span className="cc-profile-companion-art cc-profile-pet-picture">
                  <CompanionArt companion={profile.companion} />
                </span>
                <span className="cc-profile-companion-copy">
                  <small>{t("cc.feed.profile.featuredCompanion")}</small>
                  <strong>{profile.companion.name}</strong>
                </span>
                {profile.companion.format === "motion" && (
                  <RarityBadge
                    rarity={profile.companion.rarity}
                    edition={profile.companion.edition}
                    showEdition
                    compact
                  />
                )}
              </PetLink>
            )}

            {newestBadges.length > 0 && (
              <button
                type="button"
                className="cc-profile-badges"
                aria-label={t("cc.feed.profile.tabTrophies")}
                onClick={() => setActiveTab("trophies")}
              >
                {newestBadges.slice(0, HEADER_BADGE_COUNT).map((badge) => {
                  const { artUrl, label } = describeCreatorBadge(badge.id, t);
                  return <img key={badge.id} src={artUrl} alt="" title={label} />;
                })}
                {newestBadges.length > HEADER_BADGE_COUNT && (
                  <span>+{newestBadges.length - HEADER_BADGE_COUNT}</span>
                )}
              </button>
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

          {newestBadges.length > 0 && (
            <section className="cc-challenges-lane">
              <h3 className="cc-challenges-lane-title">{t("cc.feed.profile.badgesTitle")}</h3>
              <div className="cc-earned-tiles">
                {newestBadges.map((badge) => (
                  <EarnedTile
                    key={badge.id}
                    art={describeCreatorBadge(badge.id, t)}
                    note={formatJoinedDate(badge.earnedAt, locale)}
                  />
                ))}
              </div>
            </section>
          )}

          {keepsakeKeys.length > 0 && (
            <section className="cc-challenges-lane">
              <h3 className="cc-challenges-lane-title">{t("cc.feed.profile.keepsakesTitle")}</h3>
              <div className="cc-earned-tiles">
                {keepsakeKeys.map((key) => <EarnedTile key={key} art={describeKeepsake(key)} />)}
              </div>
            </section>
          )}

          {badgesToEarn.length > 0 && (
            <section className="cc-challenges-lane">
              <h3 className="cc-challenges-lane-title">{t("cc.feed.profile.badgesToEarnTitle")}</h3>
              <div className="cc-earned-tiles">
                {badgesToEarn.map((id) => <EarnedTile key={id} art={describeCreatorBadge(id, t)} notYet />)}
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

          {trophyCount === 0 && profile.challengeEntries.length === 0 && badgesToEarn.length === 0 && (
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
