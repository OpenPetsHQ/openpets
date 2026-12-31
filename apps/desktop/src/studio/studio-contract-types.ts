/**
 * Pure contract types, feed limits, ID patterns, and share-link unions
 * for the v5.0.0 Community Feed (`docs/feed.md`).
 *
 * No Electron, filesystem, or network dependencies.
 */

import type { CatalogPetRarity } from "@open-pets/pet-format/catalog-validation";
import type { MotionStudioProgress } from "@open-pets/pet-format/motion-unlocks";

export type StudioErrorKind =
  | "offline"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "insufficient_credits"
  | "rate_limited"
  | "validation"
  | "server";

export type StudioResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly kind: StudioErrorKind; readonly message: string };

export interface StudioAuthProviders {
  readonly email: boolean;
  readonly google: boolean;
}

export interface StudioCreator {
  readonly username: string;
  readonly name: string;
  readonly avatarUrl: string | null;
}

export interface StudioAccountSummary {
  readonly id: string;
  readonly username: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
  /** On the OpenPets team. Only decides what the app offers; Studio checks every request itself. */
  readonly admin: boolean;
}

/** A pet the team can feature: an official one by its catalog id, a shared one by its Studio project. */
export interface FeaturedPetTarget {
  readonly source: "gallery" | "community";
  readonly id: string;
}

export interface StudioSessionSnapshot {
  readonly signedIn: boolean;
  readonly encryptionAvailable: boolean;
  readonly providers: StudioAuthProviders;
  readonly user: StudioAccountSummary | null;
  readonly newAccount?: boolean;
}

export interface StudioEmailStartResult {
  readonly challengeId: string;
  readonly developmentCode?: string;
}

export interface StudioAuthSignInResult {
  readonly token: string;
  readonly user: StudioAccountSummary;
  readonly newAccount: boolean;
}

export interface FeedCommunityPetOutfit {
  readonly id: string;
  readonly name: string;
  readonly atlasUrl: string | null;
}

export interface FeedRemixSource {
  readonly id: string;
  readonly name: string | null;
  readonly source: "community" | "catalog";
  readonly creator: StudioCreator | null;
}

export interface FeedCommunityPet {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly style: string | null;
  readonly creator: StudioCreator | null;
  readonly hearts: number;
  readonly downloads: number;
  readonly views: number;
  readonly hearted: boolean;
  readonly featured: boolean;
  readonly publishedAt: number;
  readonly remixOf: FeedRemixSource | null;
  readonly mine: boolean;
  readonly atlasUrl: string | null;
  /** A small picture of the pet standing; the atlas weighs several megabytes. */
  readonly poseUrl: string | null;
  readonly outfits: readonly FeedCommunityPetOutfit[];
  readonly comments: number;
  readonly remixes: number;
}

/** One page of the pets shared in the Studio Community; `next` is the following page's offset. */
export interface StudioCommunityPetsPage {
  readonly pets: readonly FeedCommunityPet[];
  readonly next: number | null;
}

export interface FeedPlugin {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category: string;
  readonly version: string;
  readonly iconUrl: string | null;
  readonly sourceUrl: string | null;
  readonly homepageUrl: string | null;
  readonly license: string;
  readonly hearts: number;
  readonly hearted: boolean;
  readonly downloads: number;
}

export interface FeedMomentImage {
  readonly id: string;
  readonly url: string;
  readonly width: number;
  readonly height: number;
}

export interface FeedMomentPet {
  readonly source: "community" | "catalog" | "own";
  readonly id: string;
  readonly name: string;
  readonly style: string | null;
  readonly format: "classic" | "motion";
  readonly atlasUrl: string | null;
  readonly previewClipUrl: string | null;
  readonly rarity?: CatalogPetRarity | null;
  readonly edition?: string | null;
  readonly rows: number;
  readonly creator: StudioCreator | null;
  readonly row: string;
  readonly outfitId: string | null;
  readonly x: number;
  readonly flip: boolean;
}

export interface FeedMoment {
  readonly id: string;
  readonly author: StudioCreator;
  readonly caption: string;
  readonly scene: string | null;
  readonly pets: readonly FeedMomentPet[];
  readonly images: readonly FeedMomentImage[];
  readonly hearts: number;
  readonly hearted: boolean;
  readonly comments: number;
  readonly createdAt: number;
  readonly mine: boolean;
  readonly playdate: boolean;
  readonly challenge: { readonly slug: string; readonly title: string } | null;
}

export interface StudioComment {
  readonly id: string;
  readonly parentId: string | null;
  readonly author: StudioCreator | null;
  readonly body: string;
  readonly createdAt: number;
  readonly mine: boolean;
  readonly canDelete: boolean;
  readonly deleted: boolean;
  readonly replies: readonly StudioComment[];
}

export interface StudioCommentThread {
  readonly comments: readonly StudioComment[];
  readonly count: number;
}

export interface FeedCommentsPreview {
  readonly count: number;
  readonly preview: readonly StudioComment[];
}

export type FeedEventKind =
  | "pet_shared"
  | "pet_remixed"
  | "moment"
  | "milestone"
  | "challenge_entry"
  | "challenge_won";

export interface FeedItem {
  readonly id: number;
  readonly kind: FeedEventKind;
  readonly createdAt: number;
  readonly actor: StudioCreator;
  readonly data: Readonly<Record<string, unknown>>;
  readonly comments: FeedCommentsPreview;
  readonly pet?: FeedCommunityPet;
  readonly moment?: FeedMoment;
  readonly plugin?: FeedPlugin;
}

export interface FeedPage {
  readonly items: readonly FeedItem[];
  readonly next: number | null;
}

export interface PetChoiceCandidate {
  readonly id: number;
  readonly name?: string;
  readonly imageUrl: string | null;
  readonly votes: number;
}

export interface PetChoiceRound {
  readonly id: string;
  readonly theme: string;
  readonly status: string;
  readonly opensAt: number | null;
  readonly closesAt: number | null;
  readonly winner: number | null;
  readonly projectId: string | null;
  readonly totalVotes: number;
  readonly myVote: number | null;
  readonly candidates: readonly PetChoiceCandidate[];
}

export interface PetChoiceSnapshot {
  readonly enabled: boolean;
  readonly rounds: readonly PetChoiceRound[];
}

export type StudioChallengeTheme = "launch" | "amber" | "mint" | "violet" | "blue" | "rose";
export type StudioChallengeCategory = "featured" | "community" | "photo" | "hackathon";
export type StudioChallengeCoverFit = "cover" | "contain";
export type StudioChallengeSort = "hearts" | "newest";
export type StudioChallengeEntryKind = "pet" | "moment" | "plugin";

export interface StudioChallengeTopEntry {
  readonly user: StudioCreator;
  readonly kind: string;
  readonly hearts: number;
  readonly thumbnailUrl: string | null;
  readonly label: string;
}

export interface StudioChallengePhotoPrize {
  readonly status: string;
  readonly projectId: string | null;
}

export interface StudioChallengeEntry {
  readonly user: StudioCreator;
  readonly kind: StudioChallengeEntryKind;
  readonly hearts: number;
  readonly createdAt: number;
  readonly pet?: FeedCommunityPet;
  readonly moment?: FeedMoment;
  readonly plugin?: FeedPlugin;
}

export interface StudioChallengeSummary {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly startsAt: number;
  readonly endsAt: number;
  readonly prizeCredits: number;
  readonly entryKinds: readonly string[];
  readonly judgingMode: "hearts" | "manual";
  readonly status: string;
  readonly settledAt: number | null;
  readonly entries: number;
  readonly myEntry: StudioChallengeEntry | null;
  readonly winner: StudioChallengeEntry | null;
  readonly winnerNote: string;
  readonly photoPrize: StudioChallengePhotoPrize | null;
  readonly coverImage: string | null;
  readonly coverFit: StudioChallengeCoverFit;
  readonly theme: StudioChallengeTheme;
  readonly category: StudioChallengeCategory;
  readonly featured: boolean;
  readonly tagline: string;
  readonly rules: readonly string[];
  readonly prizeLabel: string;
  readonly rewardTargetKey: string | null;
  readonly participationBadge: string | null;
  readonly participationLabel: string;
  readonly topEntries: readonly StudioChallengeTopEntry[];
}

export interface StudioChallengeDetail extends StudioChallengeSummary {
  readonly entryCount: number;
  readonly items: readonly StudioChallengeEntry[];
}

export interface StudioChallengesSnapshot {
  readonly active: readonly StudioChallengeSummary[];
  readonly upcoming: readonly StudioChallengeSummary[];
  readonly judging: readonly StudioChallengeSummary[];
  readonly past: readonly StudioChallengeSummary[];
}

export interface StudioPetRef {
  readonly source: "catalog" | "community" | "own";
  readonly id: string;
  readonly outfitId?: string | null;
}

export interface StudioCreatorBadge {
  readonly id: string;
  readonly earnedAt: number;
}

export interface StudioCreatorKeepsakes {
  readonly claimedKeys: Readonly<Record<string, string>>;
  readonly challengeWonSlugs: readonly string[];
  readonly votedRoundIds: readonly string[];
  readonly voteCount: number;
}

export interface StudioCreatorChallengeWin {
  readonly slug: string;
  readonly title: string;
  readonly category: StudioChallengeCategory;
  readonly theme: StudioChallengeTheme;
  readonly coverImage: string | null;
  readonly prizeLabel: string;
  readonly prizeCredits: number;
  readonly settledAt: number | null;
}

export interface StudioCreatorChallengeEntry {
  readonly slug: string;
  readonly title: string;
  readonly status: string;
  readonly category: StudioChallengeCategory;
  readonly theme: StudioChallengeTheme;
  readonly coverImage: string | null;
  readonly kind: string;
  readonly subjectId: string;
  readonly hearts: number;
  readonly won: boolean;
  readonly enteredAt: number;
  readonly endsAt: number;
}

export interface StudioCreatorCompanion {
  readonly source: "catalog" | "community" | "own";
  readonly id: string;
  readonly name: string;
  readonly format: "classic" | "motion";
  readonly atlasUrl: string | null;
  readonly previewClipUrl: string | null;
  readonly rarity?: CatalogPetRarity | null;
  readonly edition?: string | null;
  readonly rows: number;
  readonly outfitId: string | null;
}

export interface StudioCreatorProfile {
  readonly username: string;
  readonly name: string;
  readonly displayName: string | null;
  readonly avatarUrl: string | null;
  readonly avatarPet: StudioCreatorCompanion | null;
  /** `avatarUrl` is a photo they uploaded, not a picture of their avatar pet. */
  readonly avatarPhoto: boolean;
  readonly mine: boolean;
  readonly bio: string;
  readonly coverUrl: string | null;
  /** The app's own cover this one was made from; null for their own image. */
  readonly coverTemplate: string | null;
  readonly companion: StudioCreatorCompanion | null;
  readonly hearts: number;
  readonly downloads: number;
  readonly views: number;
  /** How many of the downloads came in the last seven days. */
  readonly weekDownloads: number;
  /** Their place on the all-time leaderboard, from 1; null until someone downloaded a pet of theirs. */
  readonly makerRank: number | null;
  readonly badges: readonly StudioCreatorBadge[];
  /** How far each badge family is, by its id. Studio sends it on the viewer's own profile only. */
  readonly badgeProgress: Readonly<Record<string, number>>;
  readonly keepsakes: StudioCreatorKeepsakes;
  readonly challengeWins: readonly StudioCreatorChallengeWin[];
  readonly leaderboardWins: readonly StudioLeaderboardWins[];
  readonly challengeEntries: readonly StudioCreatorChallengeEntry[];
  readonly joinedAt: number;
  readonly counts: {
    readonly pets: number;
    readonly moments: number;
  };
  readonly pets: readonly FeedCommunityPet[];
}

export const STUDIO_LEADERBOARD_IDS = ["makers", "loved", "collectors"] as const;

/** Downloads of someone's pets, people who gave them a heart, and badges earned. */
export type StudioLeaderboardId = (typeof STUDIO_LEADERBOARD_IDS)[number];
export type StudioLeaderboardPeriod = "week" | "all";

export interface StudioLeaderboardPet {
  readonly id: string;
  readonly name: string;
  readonly atlasUrl: string | null;
  readonly poseUrl: string | null;
}

/** One of the first three of last week. */
export interface StudioLeaderboardWinner {
  readonly username: string;
  readonly name: string;
  readonly avatarUrl: string | null;
  readonly rank: number;
  /** What the board counts, in the chosen period. It decides the rank. */
  readonly score: number;
}

export interface StudioLeaderboardPlace extends StudioLeaderboardWinner {
  /** Places won since the week before; 0 when there are none. */
  readonly climbed: number;
  /** Their shared pets, first those that brought them here. */
  readonly pets: readonly StudioLeaderboardPet[];
  /** Their newest badges, on the collectors' board only. */
  readonly badgeIds: readonly string[];
}

export interface StudioLeaderboard {
  readonly board: StudioLeaderboardId;
  readonly period: StudioLeaderboardPeriod;
  /** When this week's first three win. */
  readonly weekEndsAt: number;
  readonly places: readonly StudioLeaderboardPlace[];
  /** The viewer's own place, also when it is further down than `places` goes. */
  readonly me: StudioLeaderboardPlace | null;
  /** What is missing to the place above; null without a place, or in the first. */
  readonly toNext: number | null;
  readonly lastWinners: readonly StudioLeaderboardWinner[];
}

/** The weeks someone finished among the first three of a board. */
export interface StudioLeaderboardWins {
  readonly board: StudioLeaderboardId;
  readonly best: number;
  readonly times: number;
}

export interface StudioCreatorMomentsPage {
  readonly moments: readonly FeedMoment[];
  readonly next: number | null;
}

export interface StudioProfilePreferencesInput {
  readonly displayName?: string;
  readonly username?: string;
  readonly bio?: string;
  readonly avatarPet?: StudioPetRef | null;
  readonly companion?: StudioPetRef | null;
  readonly cover?: "";
}

export interface StudioNotification {
  readonly id: number;
  readonly kind: string;
  readonly read: boolean;
  readonly createdAt: number;
  readonly actor: StudioCreator | null;
  readonly data: Readonly<Record<string, unknown>>;
  readonly pet?: { readonly id: string; readonly name: string; readonly atlasUrl: string | null };
  readonly moment?: { readonly id: string; readonly caption: string };
  readonly plugin?: { readonly id: string; readonly name: string };
  readonly comment?: { readonly id: string; readonly body: string };
  readonly challenge?: { readonly slug: string; readonly title: string };
}

export interface StudioNotificationsPage {
  readonly items: readonly StudioNotification[];
  readonly unread: number;
  readonly next: number | null;
}

export interface StudioUploadResult {
  readonly id: string;
  readonly url: string;
  readonly width: number;
  readonly height: number;
}

export interface StudioHeartResult {
  readonly hearted: boolean;
  readonly hearts: number;
}

export interface StudioMotionUnlocksSnapshot extends MotionStudioProgress {
  readonly serverTime?: string;
}

export type StudioHeartTargetKind = "moment" | "pet" | "plugin";
export type StudioCommentTargetKind = "moment" | "pet";
export type StudioReportTargetKind = "moment" | "pet" | "comment" | "creator";

export const STUDIO_FEED_LIMITS = {
  captionMax: 1000,
  commentMin: 1,
  commentMax: 1500,
  bioMax: 160,
  displayNameMax: 30,
  maxImagesPerMoment: 4,
  maxUploadBytes: 10 * 1024 * 1024,
  maxReportReasonLength: 120,
} as const;

export const STUDIO_SAFE_ID_PATTERN = /^[a-zA-Z0-9._-]{2,80}$/;
export const STUDIO_PROJECT_ID_PATTERN = /^[a-zA-Z0-9_-]{3,64}$/;
export const STUDIO_ROUND_ID_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
export const STUDIO_PLUGIN_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/;
export const STUDIO_CHALLENGE_SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/;
export const STUDIO_USERNAME_PATTERN = /^[a-z0-9](?:[a-z0-9_-]{1,22}[a-z0-9])$/;

export type ShareLinkTarget =
  | { readonly kind: "moment"; readonly id: string }
  | { readonly kind: "community-pet"; readonly id: string }
  | { readonly kind: "catalog-pet"; readonly id: string }
  | { readonly kind: "plugin"; readonly id: string }
  | { readonly kind: "pet-choice"; readonly roundId: string }
  | { readonly kind: "challenge"; readonly slug: string }
  | { readonly kind: "creator"; readonly username: string };
