import React, { useCallback, useEffect, useRef, useState } from "react";
import { IconArrowLeft, IconCheck, IconDownload, IconHeart, IconSparkles } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { MarketplacePlugin } from "../../../plugins/plugin-marketplace-types.js";
import type {
  FeedCommunityPet,
  FeedMoment,
  ShareLinkTarget,
  StudioChallengeSummary,
  StudioCommentTargetKind,
  StudioCreatorProfile,
  StudioHeartTargetKind,
  StudioReportTargetKind,
} from "../../../studio/studio-contract.js";
import { MarketplacePluginCard } from "../components/MarketplacePluginCard.js";
import { Button } from "../components/ui/Button.js";
import { useEscapeBack } from "../hooks/useEscapeBack.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";
import { useUsageProgress } from "../hooks/useUsageProgress.js";
import { useI18n } from "../i18n.js";
import { formatCompactCount } from "../pets/pet-browser-helpers.js";
import { LoadFailed, PageTabs, type PageTab } from "../shell/page-kit.js";
import { useErrorToast } from "../shell/toasts.js";
import { CreatePetCard } from "../studio/CreatePetCard.js";
import { FeaturedBadge } from "../pets/FeaturedBadge.js";
import { SharedPetPicture } from "./EntryPicture.js";
import { FeedCardSkeletons } from "./FeedCardSkeletons.js";
import { FeedItemCard, type PostContent } from "./FeedItemCard.js";
import { PetLink, type PetLinkTarget } from "./PetLink.js";
import { PostPrompt } from "./PostPrompt.js";
import type { BadgeAction } from "./badge-families.js";
import { ProfileHeader, type CreatorReportReason } from "./ProfileHeader.js";
import { ProfileTrophiesTab, trophyCountOf } from "./ProfileTrophiesTab.js";
import "./profile.css";

type ProfileTabId = "pets" | "moments" | "plugins" | "trophies";

const MAX_PLUGINS = 100;
/** Round numbers of shared pets to aim for next. */
const PET_GOALS = [3, 5, 10, 25, 50, 100] as const;

function firstTabFor(profile: StudioCreatorProfile): ProfileTabId {
  const hasPets = profile.pets.length > 0;
  const isEmptyOwnProfile = profile.mine && profile.counts.moments === 0;
  return hasPets || isEmptyOwnProfile ? "pets" : "moments";
}

/** A profile's posts look as they do in the feed; replies open with the comments. */
function postFromMoment(moment: FeedMoment): PostContent {
  return {
    kind: "moment",
    createdAt: moment.createdAt,
    actor: moment.author,
    data: {},
    comments: { count: moment.comments, preview: [] },
    moment,
  };
}

export function CreatorProfileView({
  api,
  username,
  initialTab,
  activeChallenges,
  installedPetIds,
  installedPluginIds,
  installingId,
  heartBusyKey,
  refreshSignal,
  backLabel,
  onBack,
  onEditProfile,
  onPostMoment,
  onCreatePet,
  onRemixPet,
  onOpenChallenge,
  onBadgeAction,
  onOpenLeaderboard,
  onCopyShareLink,
  onToggleHeart,
  onOpenComments,
  onDeleteMoment,
  onInstallCommunityPet,
  onInstallPlugin,
  onReport,
  onReportCreator,
  onOpenCreator,
  active,
  onOpenPet,
  onOpenPlugin,
}: {
  readonly api: ControlCenterApi;
  readonly username: string;
  /** The tab to start on; null picks the fullest one. */
  readonly initialTab: ProfileTabId | null;
  readonly activeChallenges: readonly StudioChallengeSummary[];
  readonly installedPetIds: ReadonlySet<string>;
  readonly installedPluginIds: ReadonlySet<string>;
  readonly installingId: string | null;
  readonly heartBusyKey: string | null;
  readonly refreshSignal: number;
  /** Names the page that opened this one, when it was not Community. */
  readonly backLabel?: string;
  readonly onBack: () => void;
  readonly onEditProfile: (profile: StudioCreatorProfile) => void;
  readonly onPostMoment: () => void;
  readonly onCreatePet: () => void;
  readonly onRemixPet: () => void;
  readonly onOpenChallenge: (slug: string) => void;
  readonly onBadgeAction: (action: BadgeAction) => void;
  readonly onOpenLeaderboard: () => void;
  readonly onCopyShareLink: (target: ShareLinkTarget) => void;
  readonly onToggleHeart: (kind: StudioHeartTargetKind, id: string, nextOn: boolean) => void;
  readonly onOpenComments: (kind: StudioCommentTargetKind, id: string, title: string) => void;
  readonly onDeleteMoment: (momentId: string) => void;
  readonly onInstallCommunityPet: (projectId: string, name: string) => void;
  readonly onInstallPlugin: (pluginId: string) => void;
  readonly onReport: (kind: StudioReportTargetKind, id: string) => void;
  readonly onOpenCreator: (username: string) => void;
  readonly onReportCreator: (username: string, reason: CreatorReportReason) => Promise<void>;
  /** False while another page covers this one. */
  readonly active: boolean;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
  readonly onOpenPlugin: (pluginId: string) => void;
}) {
  const { t } = useI18n();
  const [profile, setProfile] = useState<StudioCreatorProfile | null>(null);
  const [moments, setMoments] = useState<readonly FeedMoment[]>([]);
  const [momentsNext, setMomentsNext] = useState<number | null>(null);
  const [plugins, setPlugins] = useState<readonly MarketplacePlugin[]>([]);
  const [activeTab, setActiveTab] = useState<ProfileTabId>("moments");
  const tabInitializedRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [loadingMoments, setLoadingMoments] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const usage = useUsageProgress(api, profile?.mine === true);
  const [busyBadgeId, setBusyBadgeId] = useState<string | null>(null);
  const [badgeError, setBadgeError] = useState<string | null>(null);
  useErrorToast(active ? badgeError : null);

  const profileRequests = useLatestRequest();
  const momentsRequests = useLatestRequest();
  const pluginsRequests = useLatestRequest();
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
    if (!tabInitializedRef.current) {
      setActiveTab(initialTab ?? firstTabFor(result.data));
      tabInitializedRef.current = true;
    }
  }, [api, profileRequests, initialTab]);

  useErrorToast(active && profile ? error : null, {
    action: { label: t("common.retry"), onClick: () => void loadProfile(username) },
  });

  async function handleShowBadge(badgeId: string, shown: boolean): Promise<void> {
    setBusyBadgeId(badgeId);
    setBadgeError(null);
    try {
      const result = await api.showUsageBadge(badgeId, shown);
      if (result.ok) {
        await loadProfile(username);
      } else {
        setBadgeError(result.message);
      }
    } catch (cause) {
      setBadgeError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusyBadgeId(null);
    }
  }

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

  const loadPlugins = useCallback(async (targetUsername: string) => {
    const gen = pluginsRequests.begin();
    try {
      const page = await api.getMarketplacePlugins({ publisher: targetUsername, limit: MAX_PLUGINS });
      if (pluginsRequests.isCurrent(gen)) setPlugins(page.plugins);
    } catch (cause) {
      // Most creators have no plugins, so the profile stays whole without this tab.
      const reason = cause instanceof Error ? cause.message : String(cause);
      console.warn(`[ControlCenterProfile] ${JSON.stringify({ event: "plugins-failed", reason })}`);
    }
  }, [api, pluginsRequests]);

  useEffect(() => {
    tabInitializedRef.current = false;
    setProfile(null);
    setMoments([]);
    setMomentsNext(null);
    setPlugins([]);
  }, [username]);

  useEffect(() => {
    void loadProfile(username);
    void loadMoments(username);
    void loadPlugins(username);
  }, [username, refreshSignal, loadProfile, loadMoments, loadPlugins]);

  const backButton = (
    <button type="button" className="cc-back" onClick={onBack}>
      <IconArrowLeft size={15} aria-hidden="true" />
      {backLabel ?? t("cc.feed.profile.back")}
    </button>
  );

  if (!profile) {
    return (
      <div className="cc-profile-view">
        {backButton}
        {loading ? (
          <FeedCardSkeletons count={2} />
        ) : (
          <LoadFailed
            title={error ? undefined : t("cc.feed.profile.notFound")}
            message={error}
            onRetry={() => void loadProfile(username)}
          />
        )}
      </div>
    );
  }

  const tabs: PageTab<ProfileTabId>[] = [];
  if (profile.pets.length > 0 || profile.mine) {
    tabs.push({ id: "pets", label: t("cc.feed.profile.tabPets"), count: profile.counts.pets });
  }
  tabs.push({ id: "moments", label: t("cc.feed.profile.tabMoments"), count: profile.counts.moments });
  if (plugins.length > 0) {
    tabs.push({ id: "plugins", label: t("cc.nav.plugins"), count: plugins.length });
  }
  tabs.push({ id: "trophies", label: t("cc.feed.profile.tabTrophies"), count: trophyCountOf(profile, usage) });

  const petGoal = PET_GOALS.find((goal) => goal > profile.counts.pets);

  return (
    <div className="cc-profile-view">
      {backButton}

      <ProfileHeader
        key={profile.username}
        profile={profile}
        onEdit={() => onEditProfile(profile)}
        onShare={() => onCopyShareLink({ kind: "creator", username: profile.username })}
        onReport={(reason) => onReportCreator(profile.username, reason)}
        onOpenPet={onOpenPet}
        onOpenChallenge={onOpenChallenge}
        onOpenTrophies={() => setActiveTab("trophies")}
        onOpenLeaderboard={onOpenLeaderboard}
      />

      <PageTabs label={t("cc.feed.profile.tabsLabel")} tabs={tabs} value={activeTab} onChange={setActiveTab} />

      {activeTab === "pets" && (
        <div className="cc-tiles">
          {profile.pets.map((pet) => (
            <PetTile
              key={pet.id}
              pet={pet}
              installed={installedPetIds.has(pet.id)}
              busy={installingId !== null}
              onInstall={() => onInstallCommunityPet(pet.id, pet.name)}
              onOpenPet={onOpenPet}
            />
          ))}
          {profile.mine && (
            <CreatePetCard
              goal={petGoal && {
                label: t("cc.feed.profile.petGoal", { goal: petGoal }),
                value: profile.counts.pets,
                max: petGoal,
              }}
              onCreate={onCreatePet}
              onRemix={onRemixPet}
            />
          )}
        </div>
      )}

      {activeTab === "moments" && (
        <div className="cc-feed-stream cc-profile-moments">
          {profile.mine && <PostPrompt avatarUrl={profile.avatarUrl} onPost={onPostMoment} />}
          {moments.map((moment) => (
            <FeedItemCard
              key={moment.id}
              item={postFromMoment(moment)}
              activeChallenges={activeChallenges}
              installedPetIds={installedPetIds}
              installedPluginIds={installedPluginIds}
              installingId={installingId}
              heartBusyKey={heartBusyKey}
              onToggleHeart={onToggleHeart}
              onOpenComments={onOpenComments}
              onInstallCommunityPet={onInstallCommunityPet}
              onInstallPlugin={onInstallPlugin}
              onCopyShareLink={onCopyShareLink}
              onOpenCreator={onOpenCreator}
              onOpenChallenge={onOpenChallenge}
              onOpenPet={onOpenPet}
              onOpenPlugin={onOpenPlugin}
              onDeleteMoment={onDeleteMoment}
              onReport={onReport}
            />
          ))}
          {moments.length === 0 && !profile.mine && !loadingMoments && (
            <div className="cc-challenges-empty">
              <IconSparkles size={22} aria-hidden="true" />
              <strong>{t("cc.feed.profile.noMomentsTitle")}</strong>
              <p>{t("cc.feed.profile.noMomentsOtherBody")}</p>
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

      {activeTab === "plugins" && (
        <div className="cc-market-grid">
          {plugins.map((plugin) => (
            <MarketplacePluginCard
              key={plugin.id}
              plugin={plugin}
              action={(
                <InstallAction
                  installed={installedPluginIds.has(plugin.id)}
                  busy={installingId !== null}
                  onInstall={() => onInstallPlugin(plugin.id)}
                />
              )}
              onOpen={() => onOpenPlugin(plugin.id)}
            />
          ))}
        </div>
      )}

      {activeTab === "trophies" && (
        <ProfileTrophiesTab profile={profile} usage={usage} busyBadgeId={busyBadgeId} onShowBadge={(badgeId, shown) => void handleShowBadge(badgeId, shown)} onOpenChallenge={onOpenChallenge} onBadgeAction={onBadgeAction} />
      )}
    </div>
  );
}

function InstallAction({ installed, busy, onInstall }: {
  readonly installed: boolean;
  readonly busy: boolean;
  readonly onInstall: () => void;
}) {
  const { t } = useI18n();
  if (installed) {
    return (
      <span className="cc-feed-installed-chip">
        <IconCheck size={13} aria-hidden="true" />
        {t("cc.feed.installed")}
      </span>
    );
  }
  return (
    <Button variant="secondary" size="compact" icon={<IconDownload size={13} />} disabled={busy} onClick={onInstall}>
      {t("marketplace.install")}
    </Button>
  );
}

/** A pet the creator shared, with how it was received. */
function PetTile({ pet, installed, busy, onInstall, onOpenPet }: {
  readonly pet: FeedCommunityPet;
  readonly installed: boolean;
  readonly busy: boolean;
  readonly onInstall: () => void;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
}) {
  const { t } = useI18n();
  const petLink: PetLinkTarget = { source: "community", id: pet.id };
  return (
    <article className="cc-tile">
      <PetLink pet={petLink} className="cc-tile-art is-pet" onOpenPet={onOpenPet}>
        <SharedPetPicture pet={pet} />
      </PetLink>
      <div className="cc-tile-copy">
        <p className="cc-tile-title">
          <PetLink pet={petLink} onOpenPet={onOpenPet}>{pet.name}</PetLink>
          {pet.featured && <FeaturedBadge />}
        </p>
        <p className="cc-tile-counts">
          <span title={t("cc.pet.about.statsDownloads")}>
            <IconDownload size={13} aria-hidden="true" />
            {formatCompactCount(pet.downloads)}
          </span>
          <span title={t("cc.pet.about.statsHearts")}>
            <IconHeart size={13} aria-hidden="true" />
            {formatCompactCount(pet.hearts)}
          </span>
        </p>
      </div>
      <div className="cc-tile-actions is-buttons">
        <InstallAction installed={installed} busy={busy} onInstall={onInstall} />
      </div>
    </article>
  );
}
