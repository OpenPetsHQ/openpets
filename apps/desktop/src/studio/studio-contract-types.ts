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
}

export interface StudioSessionSnapshot {
  readonly signedIn: boolean;
  readonly encryptionAvailable: boolean;
  readonly providers: StudioAuthProviders;
  readonly user: StudioAccountSummary | null;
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
  readonly outfits: readonly FeedCommunityPetOutfit[];
  readonly comments: number;
  readonly remixes: number;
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

export interface StudioChallengeSummary {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly startsAt: number;
  readonly endsAt: number;
  readonly prizeCredits: number;
  readonly entryKinds: readonly string[];
  readonly status: string;
  readonly entries: number;
}

export interface StudioChallengesSnapshot {
  readonly active: readonly StudioChallengeSummary[];
  readonly upcoming: readonly StudioChallengeSummary[];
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
export type StudioReportTargetKind = "moment" | "pet" | "comment";

export const STUDIO_FEED_LIMITS = {
  captionMax: 1000,
  commentMin: 1,
  commentMax: 1500,
  maxImagesPerMoment: 4,
  maxUploadBytes: 10 * 1024 * 1024,
  maxReportReasonLength: 120,
} as const;

export const STUDIO_SAFE_ID_PATTERN = /^[a-zA-Z0-9._-]{2,80}$/;
export const STUDIO_PROJECT_ID_PATTERN = /^[a-zA-Z0-9_-]{3,64}$/;
export const STUDIO_ROUND_ID_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
export const STUDIO_PLUGIN_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/;

export type ShareLinkTarget =
  | { readonly kind: "moment"; readonly id: string }
  | { readonly kind: "community-pet"; readonly id: string }
  | { readonly kind: "catalog-pet"; readonly id: string }
  | { readonly kind: "plugin"; readonly id: string }
  | { readonly kind: "pet-choice"; readonly roundId: string }
  | { readonly kind: "challenge"; readonly slug: string }
  | { readonly kind: "creator"; readonly username: string };
