/**
 * Pure contract types, runtime parsers, Studio media allowlist, and canonical
 * share-link builders for the v5.0.0 Community Feed (`docs/feed.md`).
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

const ALLOWED_STUDIO_MEDIA_PREFIXES = [
  "/api/community/",
  "/api/creators/",
  "/api/uploads/",
  "/api/moments/",
  "/api/pet-choice/",
  "/api/marketplace/media/",
] as const;

const ALLOWED_CATALOG_HOSTS = new Set(["openpets.dev", "zip.openpets.dev"]);
const FEED_EVENT_KINDS = new Set<FeedEventKind>([
  "pet_shared",
  "pet_remixed",
  "moment",
  "milestone",
  "challenge_entry",
  "challenge_won",
]);

export type ShareLinkTarget =
  | { readonly kind: "moment"; readonly id: string }
  | { readonly kind: "community-pet"; readonly id: string }
  | { readonly kind: "catalog-pet"; readonly id: string }
  | { readonly kind: "plugin"; readonly id: string }
  | { readonly kind: "pet-choice"; readonly roundId: string }
  | { readonly kind: "challenge"; readonly slug: string }
  | { readonly kind: "creator"; readonly username: string };

/**
 * Resolve a Studio API media path (e.g. `/api/uploads/abc.webp`) or already-absolute
 * Studio API URL against the active Studio API origin, enforcing strict path prefixes
 * and rejecting traversal, credentials, or off-origin hosts.
 */
export function resolveStudioMediaUrl(origin: string, rawPath: unknown): string | null {
  if (typeof rawPath !== "string") {
    return null;
  }
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.length > 2048 || trimmed.includes("\\")) {
    return null;
  }

  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    return null;
  }

  let parsed: URL;
  try {
    parsed = trimmed.startsWith("/") ? new URL(trimmed, originUrl.origin) : new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.origin !== originUrl.origin || parsed.username || parsed.password) {
    return null;
  }
  if (parsed.pathname.includes("..") || parsed.pathname.includes("//")) {
    return null;
  }
  const allowed = ALLOWED_STUDIO_MEDIA_PREFIXES.some((prefix) => parsed.pathname.startsWith(prefix));
  if (!allowed) {
    return null;
  }
  return parsed.href;
}

/**
 * Validate an external catalog media URL (`openpets.dev` / `zip.openpets.dev` over HTTPS)
 * or a Studio media URL on the configured Studio origin.
 */
export function resolveCatalogOrStudioMediaUrl(origin: string, rawUrl: unknown): string | null {
  if (typeof rawUrl !== "string") {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return null;
  }
  if (trimmed.startsWith("/")) {
    return resolveStudioMediaUrl(origin, trimmed);
  }

  const studioResolved = resolveStudioMediaUrl(origin, trimmed);
  if (studioResolved) {
    return studioResolved;
  }

  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === "https:"
      && ALLOWED_CATALOG_HOSTS.has(parsed.hostname)
      && !parsed.port
      && !parsed.username
      && !parsed.password
      && parsed.pathname.startsWith("/pets/")
      && (parsed.pathname.endsWith(".webp") || parsed.pathname.endsWith(".svg") || parsed.pathname.endsWith(".png"))
    ) {
      return parsed.href;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Build a canonical public `https://openpets.dev/...` share link for outward growth.
 */
export function buildShareUrl(target: ShareLinkTarget): string {
  switch (target.kind) {
    case "moment":
      if (!STUDIO_PROJECT_ID_PATTERN.test(target.id)) {
        throw new Error("Invalid moment id for share link.");
      }
      return `https://openpets.dev/studio/moments/${encodeURIComponent(target.id)}`;
    case "community-pet":
      if (!STUDIO_PROJECT_ID_PATTERN.test(target.id)) {
        throw new Error("Invalid community pet id for share link.");
      }
      return `https://openpets.dev/studio/community/${encodeURIComponent(target.id)}`;
    case "catalog-pet":
      if (!STUDIO_SAFE_ID_PATTERN.test(target.id)) {
        throw new Error("Invalid catalog pet id for share link.");
      }
      return `https://openpets.dev/pets/${encodeURIComponent(target.id)}`;
    case "plugin":
      if (!STUDIO_PLUGIN_ID_PATTERN.test(target.id)) {
        throw new Error("Invalid plugin id for share link.");
      }
      return `https://openpets.dev/plugins/${encodeURIComponent(target.id)}`;
    case "pet-choice":
      if (!STUDIO_ROUND_ID_PATTERN.test(target.roundId)) {
        throw new Error("Invalid Pet Choice round id for share link.");
      }
      return `https://openpets.dev/studio/pet-choice?round=${encodeURIComponent(target.roundId)}`;
    case "challenge":
      if (!STUDIO_SAFE_ID_PATTERN.test(target.slug)) {
        throw new Error("Invalid challenge slug for share link.");
      }
      return `https://openpets.dev/studio/challenges/${encodeURIComponent(target.slug)}`;
    case "creator":
      if (!STUDIO_SAFE_ID_PATTERN.test(target.username)) {
        throw new Error("Invalid creator username for share link.");
      }
      return `https://openpets.dev/studio/u/${encodeURIComponent(target.username)}`;
  }
}

/**
 * Validate a relative Studio web path (e.g. `/studio`, `/studio/u/alvin`,
 * `/studio/challenges/summer`) and resolve it to `https://openpets.dev/...`.
 */
export function buildSafeStudioWebUrl(rawPath: unknown): string {
  if (typeof rawPath !== "string") {
    throw new Error("Invalid Studio path.");
  }
  const trimmed = rawPath.trim();
  if (
    !trimmed.startsWith("/studio")
    || trimmed.length > 512
    || trimmed.includes("\\")
    || trimmed.includes("..")
    || trimmed.startsWith("//")
  ) {
    throw new Error("Invalid Studio path.");
  }
  const parsed = new URL(trimmed, "https://openpets.dev");
  if (parsed.origin !== "https://openpets.dev" || !parsed.pathname.startsWith("/studio")) {
    throw new Error("Invalid Studio path.");
  }
  return parsed.href;
}

// ---------------------------------------------------------------------------
// Strict runtime parsers
// ---------------------------------------------------------------------------

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Invalid studio ${label}.`);
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown, label: string, maxLength = 4096): string {
  if (typeof value !== "string" || value.length > maxLength) {
    throw new Error(`Invalid studio ${label}.`);
  }
  return value;
}

function asOptionalString(value: unknown, maxLength = 4096): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "string" || value.length > maxLength) {
    return null;
  }
  return value;
}

function asFiniteNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asInt(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : fallback;
}

function asBool(value: unknown, fallback = false): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function asOptionalHttpsUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim() || value.length > 2048) {
    return null;
  }
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol === "https:" && !parsed.username && !parsed.password) {
      return parsed.href;
    }
  } catch {
    return null;
  }
  return null;
}

export function parseStudioCreator(raw: unknown, origin: string): StudioCreator | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const username = asOptionalString(obj.username, 80);
  if (!username) {
    return null;
  }
  const name = asOptionalString(obj.name, 120) || username;
  return {
    username,
    name,
    avatarUrl: resolveStudioMediaUrl(origin, obj.avatarPath),
  };
}

export function parseStudioAccountFromMe(raw: unknown, origin: string): StudioAccountSummary {
  const root = asRecord(raw, "account response");
  const user = asRecord(root.user, "account user");
  const id = asString(user.id, "user id", 128);
  const profile = parseStudioCreator(user.profile, origin);
  const username = profile?.username || asOptionalString(user.username, 80) || id;
  const displayName = asOptionalString(user.displayName, 120) || profile?.name || username;
  return {
    id,
    username,
    displayName,
    avatarUrl: profile?.avatarUrl ?? null,
  };
}

export function parseStudioSignInResult(raw: unknown, origin: string): StudioAuthSignInResult {
  const root = asRecord(raw, "sign-in response");
  const token = asString(root.token, "session token", 512).trim();
  if (!token) {
    throw new Error("Invalid studio session token.");
  }
  const userObj = asRecord(root.user, "sign-in user");
  const id = asString(userObj.id, "user id", 128);
  const username = asOptionalString(userObj.username, 80) || id;
  const displayName = asOptionalString(userObj.displayName, 120) || asOptionalString(userObj.creatorName, 120) || username;
  const profile = parseStudioCreator(userObj.profile, origin);
  return {
    token,
    user: {
      id,
      username: profile?.username ?? username,
      displayName,
      avatarUrl: profile?.avatarUrl ?? null,
    },
    newAccount: asBool(root.newAccount, false),
  };
}

export function parseStudioAuthProviders(raw: unknown): StudioAuthProviders {
  const obj = asRecord(raw, "auth providers");
  return {
    email: asBool(obj.email, true),
    google: asBool(obj.google, false),
  };
}

export function parseStudioEmailStart(raw: unknown): StudioEmailStartResult {
  const obj = asRecord(raw, "email start response");
  const challengeId = asString(obj.challengeId, "challengeId", 128);
  const developmentCode = asOptionalString(obj.developmentCode, 32) ?? undefined;
  return {
    challengeId,
    ...(developmentCode ? { developmentCode } : {}),
  };
}

export function parseStudioComment(raw: unknown, origin: string): StudioComment {
  const obj = asRecord(raw, "comment");
  const rawReplies = Array.isArray(obj.replies) ? obj.replies : [];
  const replies: StudioComment[] = [];
  for (const reply of rawReplies) {
    try {
      replies.push(parseStudioComment(reply, origin));
    } catch {
      // Skip malformed nested reply instead of breaking the whole thread.
    }
  }
  return {
    id: asString(obj.id, "comment id", 128),
    parentId: asOptionalString(obj.parentId, 128),
    author: parseStudioCreator(obj.author, origin),
    body: asOptionalString(obj.body, 4000) ?? "",
    createdAt: asFiniteNumber(obj.createdAt, 0),
    mine: asBool(obj.mine, false),
    canDelete: asBool(obj.canDelete, false),
    deleted: asBool(obj.deleted, false),
    replies,
  };
}

export function parseStudioCommentThread(raw: unknown, origin: string): StudioCommentThread {
  const obj = asRecord(raw, "comment thread");
  const rawComments = Array.isArray(obj.comments) ? obj.comments : [];
  const comments: StudioComment[] = [];
  for (const item of rawComments) {
    try {
      comments.push(parseStudioComment(item, origin));
    } catch {
      // Skip malformed comment entry.
    }
  }
  return {
    comments,
    count: Math.max(0, asInt(obj.count, comments.length)),
  };
}

function parseCommentsPreview(raw: unknown, origin: string): FeedCommentsPreview {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { count: 0, preview: [] };
  }
  const obj = raw as Record<string, unknown>;
  const rawPreview = Array.isArray(obj.preview) ? obj.preview : [];
  const preview: StudioComment[] = [];
  for (const entry of rawPreview) {
    try {
      preview.push(parseStudioComment(entry, origin));
    } catch {
      // Ignore malformed preview entry.
    }
  }
  return {
    count: Math.max(0, asInt(obj.count, preview.length)),
    preview,
  };
}

export function parseFeedCommunityPet(raw: unknown, origin: string): FeedCommunityPet {
  const obj = asRecord(raw, "community pet");
  const rawOutfits = Array.isArray(obj.outfits) ? obj.outfits : [];
  const outfits: FeedCommunityPetOutfit[] = [];
  for (const item of rawOutfits) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const id = asOptionalString(rec.id, 80);
    const name = asOptionalString(rec.name, 120);
    if (!id || !name) continue;
    outfits.push({
      id,
      name,
      atlasUrl: resolveStudioMediaUrl(origin, rec.atlasPath),
    });
  }

  let remixOf: FeedRemixSource | null = null;
  if (obj.remixOf && typeof obj.remixOf === "object" && !Array.isArray(obj.remixOf)) {
    const rec = obj.remixOf as Record<string, unknown>;
    const remixId = asOptionalString(rec.id, 128);
    if (remixId) {
      remixOf = {
        id: remixId,
        name: asOptionalString(rec.name, 120),
        source: rec.source === "catalog" ? "catalog" : "community",
        creator: parseStudioCreator(rec.creator, origin),
      };
    }
  }

  return {
    id: asString(obj.id, "pet id", 128),
    name: asString(obj.name, "pet name", 160),
    description: asOptionalString(obj.description, 1000) ?? "",
    style: asOptionalString(obj.style, 64),
    creator: parseStudioCreator(obj.creator, origin),
    hearts: Math.max(0, asInt(obj.hearts, 0)),
    downloads: Math.max(0, asInt(obj.downloads, 0)),
    views: Math.max(0, asInt(obj.views, 0)),
    hearted: asBool(obj.hearted, false),
    featured: asBool(obj.featured, false),
    publishedAt: asFiniteNumber(obj.publishedAt, 0),
    remixOf,
    mine: asBool(obj.mine, false),
    atlasUrl: resolveStudioMediaUrl(origin, obj.atlasPath),
    outfits,
    comments: Math.max(0, asInt(obj.comments, 0)),
    remixes: Math.max(0, asInt(obj.remixes, 0)),
  };
}

export function parseFeedPlugin(raw: unknown, origin: string): FeedPlugin {
  const obj = asRecord(raw, "feed plugin");
  return {
    id: asString(obj.id, "plugin id", 128),
    name: asString(obj.name, "plugin name", 160),
    description: asOptionalString(obj.description, 1000) ?? "",
    category: asOptionalString(obj.category, 64) ?? "utility",
    version: asOptionalString(obj.version, 64) ?? "",
    iconUrl: resolveStudioMediaUrl(origin, obj.iconUrl),
    sourceUrl: asOptionalHttpsUrl(obj.sourceUrl),
    homepageUrl: asOptionalHttpsUrl(obj.homepageUrl),
    license: asOptionalString(obj.license, 64) ?? "",
    hearts: Math.max(0, asInt(obj.hearts, 0)),
    hearted: asBool(obj.hearted, false),
    downloads: Math.max(0, asInt(obj.downloads, 0)),
  };
}

export function parseFeedMoment(raw: unknown, origin: string): FeedMoment {
  const obj = asRecord(raw, "moment");
  const author = parseStudioCreator(obj.author, origin);
  if (!author) {
    throw new Error("Invalid studio moment author.");
  }

  const rawImages = Array.isArray(obj.images) ? obj.images : [];
  const images: FeedMomentImage[] = [];
  for (const item of rawImages) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const id = asOptionalString(rec.id, 128);
    const url = resolveStudioMediaUrl(origin, rec.path ?? rec.url);
    if (!id || !url) continue;
    images.push({
      id,
      url,
      width: Math.max(1, asInt(rec.width, 1)),
      height: Math.max(1, asInt(rec.height, 1)),
    });
  }

  const rawPets = Array.isArray(obj.pets) ? obj.pets : [];
  const pets: FeedMomentPet[] = [];
  for (const item of rawPets) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const id = asOptionalString(rec.id, 128);
    const name = asOptionalString(rec.name, 160);
    if (!id || !name) continue;
    const source = rec.source === "catalog" || rec.source === "own" ? rec.source : "community";
    const format = rec.format === "motion" ? "motion" : "classic";
    const atlasUrl = resolveCatalogOrStudioMediaUrl(origin, rec.atlasPath ?? rec.atlasUrl);
    const previewClipUrl = resolveCatalogOrStudioMediaUrl(origin, rec.previewClip ?? rec.previewClipUrl);
    const rarity =
      rec.rarity === "common" || rec.rarity === "rare" || rec.rarity === "epic" || rec.rarity === "legendary"
        ? rec.rarity
        : null;
    const edition = asOptionalString(rec.edition, 40);
    pets.push({
      source,
      id,
      name,
      style: asOptionalString(rec.style, 64),
      format,
      atlasUrl,
      previewClipUrl,
      ...(rarity ? { rarity } : {}),
      ...(edition ? { edition } : {}),
      rows: Math.max(1, asInt(rec.rows, 9)),
      creator: parseStudioCreator(rec.creator, origin),
      row: asOptionalString(rec.row, 32) ?? "idle",
      outfitId: asOptionalString(rec.outfitId, 80),
      x: Math.min(1, Math.max(0, asFiniteNumber(rec.x, 0.5))),
      flip: asBool(rec.flip, false),
    });
  }

  let challenge: { readonly slug: string; readonly title: string } | null = null;
  if (obj.challenge && typeof obj.challenge === "object" && !Array.isArray(obj.challenge)) {
    const rec = obj.challenge as Record<string, unknown>;
    const slug = asOptionalString(rec.slug, 80);
    const title = asOptionalString(rec.title, 160);
    if (slug && title) {
      challenge = { slug, title };
    }
  }

  return {
    id: asString(obj.id, "moment id", 128),
    author,
    caption: asOptionalString(obj.caption, 2000) ?? "",
    scene: asOptionalString(obj.scene, 32),
    pets,
    images,
    hearts: Math.max(0, asInt(obj.hearts, 0)),
    hearted: asBool(obj.hearted, false),
    comments: Math.max(0, asInt(obj.comments, 0)),
    createdAt: asFiniteNumber(obj.createdAt, 0),
    mine: asBool(obj.mine, false),
    playdate: asBool(obj.playdate, false),
    challenge,
  };
}

export function parseFeedPage(raw: unknown, origin: string): FeedPage {
  const obj = asRecord(raw, "feed page");
  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const items: FeedItem[] = [];

  for (const entry of rawItems) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const kind = rec.kind as FeedEventKind;
    if (!FEED_EVENT_KINDS.has(kind)) continue;
    const id = asInt(rec.id, -1);
    if (id < 0) continue;
    const actor = parseStudioCreator(rec.actor, origin);
    if (!actor) continue;

    try {
      const pet = rec.pet ? parseFeedCommunityPet(rec.pet, origin) : undefined;
      const moment = rec.moment ? parseFeedMoment(rec.moment, origin) : undefined;
      const plugin = rec.plugin ? parseFeedPlugin(rec.plugin, origin) : undefined;
      if (!pet && !moment && !plugin) continue;

      const data =
        rec.data && typeof rec.data === "object" && !Array.isArray(rec.data)
          ? (rec.data as Record<string, unknown>)
          : {};

      items.push({
        id,
        kind,
        createdAt: asFiniteNumber(rec.createdAt, 0),
        actor,
        data,
        comments: parseCommentsPreview(rec.comments, origin),
        ...(pet ? { pet } : {}),
        ...(moment ? { moment } : {}),
        ...(plugin ? { plugin } : {}),
      });
    } catch {
      // Skip malformed item so one bad server entry never breaks the entire feed.
    }
  }

  const next = typeof obj.next === "number" && Number.isFinite(obj.next) ? Math.floor(obj.next) : null;
  return { items, next };
}

export function parsePetChoiceRound(raw: unknown, origin: string): PetChoiceRound {
  const obj = asRecord(raw, "pet choice round");
  const rawCandidates = Array.isArray(obj.candidates) ? obj.candidates : [];
  const candidates: PetChoiceCandidate[] = [];
  for (const item of rawCandidates) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const id = asInt(rec.id, -1);
    if (id < 0) continue;
    const name = asOptionalString(rec.name, 120) ?? undefined;
    candidates.push({
      id,
      ...(name ? { name } : {}),
      imageUrl: resolveStudioMediaUrl(origin, rec.imagePath),
      votes: Math.max(0, asInt(rec.votes, 0)),
    });
  }

  return {
    id: asString(obj.id, "pet choice round id", 64),
    theme: asOptionalString(obj.theme, 160) ?? "",
    status: asOptionalString(obj.status, 32) ?? "closed",
    opensAt: typeof obj.opensAt === "number" && Number.isFinite(obj.opensAt) ? obj.opensAt : null,
    closesAt: typeof obj.closesAt === "number" && Number.isFinite(obj.closesAt) ? obj.closesAt : null,
    winner: typeof obj.winner === "number" && Number.isFinite(obj.winner) ? Math.floor(obj.winner) : null,
    projectId: asOptionalString(obj.projectId, 128),
    totalVotes: Math.max(0, asInt(obj.totalVotes, 0)),
    myVote: typeof obj.myVote === "number" && Number.isFinite(obj.myVote) ? Math.floor(obj.myVote) : null,
    candidates,
  };
}

export function parsePetChoiceSnapshot(raw: unknown, origin: string): PetChoiceSnapshot {
  const obj = asRecord(raw, "pet choice snapshot");
  const rawRounds = Array.isArray(obj.rounds) ? obj.rounds : [];
  const rounds: PetChoiceRound[] = [];
  for (const item of rawRounds) {
    try {
      rounds.push(parsePetChoiceRound(item, origin));
    } catch {
      // Ignore malformed round.
    }
  }
  return {
    enabled: asBool(obj.enabled, false),
    rounds,
  };
}

function parseChallengeSummary(raw: unknown): StudioChallengeSummary {
  const obj = asRecord(raw, "challenge");
  const entryKinds = Array.isArray(obj.entryKinds)
    ? obj.entryKinds.filter((value): value is string => typeof value === "string")
    : [];
  return {
    id: asString(obj.id, "challenge id", 128),
    slug: asString(obj.slug, "challenge slug", 80),
    title: asString(obj.title, "challenge title", 160),
    description: asOptionalString(obj.description, 1000) ?? "",
    startsAt: asFiniteNumber(obj.startsAt, 0),
    endsAt: asFiniteNumber(obj.endsAt, 0),
    prizeCredits: Math.max(0, asInt(obj.prizeCredits, 0)),
    entryKinds,
    status: asOptionalString(obj.status, 32) ?? "active",
    entries: Math.max(0, asInt(obj.entries, 0)),
  };
}

export function parseChallengesSnapshot(raw: unknown): StudioChallengesSnapshot {
  const obj = asRecord(raw, "challenges snapshot");
  const parseList = (list: unknown): StudioChallengeSummary[] => {
    if (!Array.isArray(list)) return [];
    const parsed: StudioChallengeSummary[] = [];
    for (const item of list) {
      try {
        parsed.push(parseChallengeSummary(item));
      } catch {
        // Skip malformed challenge.
      }
    }
    return parsed;
  };
  return {
    active: parseList(obj.active),
    upcoming: parseList(obj.upcoming),
  };
}

export function parseStudioUploadResult(raw: unknown, origin: string): StudioUploadResult {
  const obj = asRecord(raw, "upload result");
  const id = asString(obj.id, "upload id", 128);
  const url = resolveStudioMediaUrl(origin, obj.path);
  if (!url) {
    throw new Error("Invalid studio upload image path.");
  }
  return {
    id,
    url,
    width: Math.max(1, asInt(obj.width, 1)),
    height: Math.max(1, asInt(obj.height, 1)),
  };
}

export function parseStudioHeartResult(raw: unknown): StudioHeartResult {
  const obj = asRecord(raw, "heart result");
  return {
    hearted: asBool(obj.hearted, false),
    hearts: Math.max(0, asInt(obj.hearts, 0)),
  };
}

export function parseStudioMotionUnlocksSnapshot(raw: unknown): StudioMotionUnlocksSnapshot {
  const obj = asRecord(raw, "motion unlocks snapshot");
  const parseStringArray = (value: unknown, maxLen: number): string[] => {
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of value) {
      if (typeof item !== "string") continue;
      const trimmed = item.trim();
      if (!trimmed || trimmed.length > maxLen || seen.has(trimmed)) continue;
      seen.add(trimmed);
      out.push(trimmed);
      if (out.length >= 500) break;
    }
    return out;
  };
  const votedRoundIds = parseStringArray(obj.votedRoundIds, 64);
  const challengeWonSlugs = parseStringArray(obj.challengeWonSlugs, 80);
  const claimedKeys: Record<string, string> = {};
  if (obj.claimedKeys && typeof obj.claimedKeys === "object" && !Array.isArray(obj.claimedKeys)) {
    let count = 0;
    for (const [key, value] of Object.entries(obj.claimedKeys as Record<string, unknown>)) {
      if (count >= 10_000) break;
      if (typeof value === "string" && !Number.isNaN(Date.parse(value))) {
        claimedKeys[key] = value;
        count += 1;
      }
    }
  }
  const serverTime = typeof obj.serverTime === "string" && !Number.isNaN(Date.parse(obj.serverTime))
    ? obj.serverTime
    : undefined;
  return {
    signedIn: asBool(obj.signedIn, true),
    votedRoundIds,
    voteCount: Math.max(votedRoundIds.length, asInt(obj.voteCount, votedRoundIds.length)),
    challengeWonSlugs,
    claimedKeys,
    ...(serverTime ? { serverTime } : {}),
  };
}
