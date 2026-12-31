/**
 * Pure contract types, runtime parsers, Studio media allowlist, and canonical
 * share-link builders for the v5.0.0 Community Feed (`docs/feed.md`).
 *
 * No Electron, filesystem, or network dependencies.
 */

import type { MotionUnlockReason } from "@open-pets/pet-format/motion-unlocks";

import {
  STUDIO_PLUGIN_ID_PATTERN,
  STUDIO_PROJECT_ID_PATTERN,
  STUDIO_ROUND_ID_PATTERN,
  STUDIO_SAFE_ID_PATTERN,
  type FeedCommentsPreview,
  type FeaturedPetTarget,
  type FeedCommunityPet,
  type StudioCommunityPetsPage,
  type FeedCommunityPetOutfit,
  type FeedEventKind,
  type FeedItem,
  type FeedMoment,
  type FeedMomentImage,
  type FeedMomentPet,
  type FeedPage,
  type FeedPlugin,
  type FeedRemixSource,
  type PetChoiceCandidate,
  type PetChoiceRound,
  type PetChoiceSnapshot,
  type ShareLinkTarget,
  type StudioAccountSummary,
  type StudioAuthProviders,
  type StudioAuthSignInResult,
  type StudioChallengeCategory,
  type StudioChallengeCoverFit,
  type StudioChallengeDetail,
  type StudioChallengeEntry,
  type StudioChallengeEntryKind,
  type StudioChallengePhotoPrize,
  type StudioChallengesSnapshot,
  type StudioChallengeSummary,
  type StudioChallengeTheme,
  type StudioChallengeTopEntry,
  type StudioComment,
  type StudioCommentThread,
  type StudioCreator,
  type StudioCreatorBadge,
  type StudioCreatorChallengeEntry,
  type StudioCreatorChallengeWin,
  type StudioCreatorCompanion,
  type StudioCreatorKeepsakes,
  type StudioCreatorMomentsPage,
  STUDIO_LEADERBOARD_IDS,
  type StudioLeaderboard,
  type StudioLeaderboardId,
  type StudioLeaderboardPet,
  type StudioLeaderboardPlace,
  type StudioLeaderboardWinner,
  type StudioLeaderboardWins,
  type StudioCreatorProfile,
  type StudioEmailStartResult,
  type StudioHeartResult,
  type StudioMotionUnlocksSnapshot,
  type StudioNotification,
  type StudioNotificationsPage,
  type StudioUploadResult,
} from "./studio-contract-types.js";

export * from "./studio-contract-types.js";

const ALLOWED_CATALOG_HOSTS = new Set(["openpets.dev", "zip.openpets.dev"]);
const FEED_EVENT_KINDS = new Set<FeedEventKind>([
  "pet_shared",
  "pet_remixed",
  "moment",
  "milestone",
  "challenge_entry",
  "challenge_won",
]);



/**
 * Resolve a Studio API media path (e.g. `/api/uploads/abc.webp`) or already-absolute
 * Studio API URL against the active Studio API origin, enforcing `/api/` paths on the
 * Studio origin and rejecting traversal, credentials, or off-origin hosts.
 */
export function resolveStudioMediaUrl(origin: string, rawPath: unknown): string | null {
  if (typeof rawPath !== "string") {
    return null;
  }
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.length > 2048 || trimmed.includes("\\") || trimmed.startsWith("//")) {
    return null;
  }
  const pathPart = trimmed.split(/[?#]/, 1)[0] ?? "";
  if (pathPart.includes("..") || /%2e%2e/i.test(pathPart)) {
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
  if (!parsed.pathname.startsWith("/api/")) {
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
      && (parsed.pathname.startsWith("/pets/") || parsed.pathname.startsWith("/studio/challenges/"))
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
    admin: asBool(user.admin, false),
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
      admin: asBool(userObj.admin, false),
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
      continue;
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
      continue;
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
      continue;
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
    poseUrl: resolveStudioMediaUrl(origin, obj.posePath),
    outfits,
    comments: Math.max(0, asInt(obj.comments, 0)),
    remixes: Math.max(0, asInt(obj.remixes, 0)),
  };
}

export function parseStudioCommunityPetsPage(raw: unknown, origin: string): StudioCommunityPetsPage {
  const obj = asRecord(raw, "community pets page");
  const rawPets = Array.isArray(obj.pets) ? obj.pets : [];
  const pets: FeedCommunityPet[] = [];
  for (const item of rawPets) {
    try {
      pets.push(parseFeedCommunityPet(item, origin));
    } catch {
      // One damaged card must not hide the rest of the gallery.
      continue;
    }
  }
  const next = typeof obj.next === "number" && Number.isInteger(obj.next) && obj.next > 0 ? obj.next : null;
  return { pets, next };
}

const studioDownloadPathPattern = /^\/api\/(?:community|projects)\/([^/]+)\/download$/;

/** The Studio project a pet ZIP comes from, or null for a ZIP hosted anywhere else. */
export function studioProjectIdFromDownloadUrl(zipUrl: string, origin: string): string | null {
  let url: URL;
  try {
    url = new URL(zipUrl);
    if (url.origin !== new URL(origin).origin) return null;
  } catch {
    return null;
  }
  const projectId = studioDownloadPathPattern.exec(url.pathname)?.[1];
  return projectId && STUDIO_PROJECT_ID_PATTERN.test(projectId) ? projectId : null;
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
      continue;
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
      continue;
    }
  }
  return {
    enabled: asBool(obj.enabled, false),
    rounds,
  };
}

const CHALLENGE_THEMES = new Set<StudioChallengeTheme>(["launch", "amber", "mint", "violet", "blue", "rose"]);
const CHALLENGE_CATEGORIES = new Set<StudioChallengeCategory>(["featured", "community", "photo", "hackathon"]);
const BUILTIN_COVER_PATTERN = /^builtin:(?:launch|photo-contest|cozy|adventure|workday|dreamy|heroes|hackathon)$/;

function parseChallengeTheme(value: unknown): StudioChallengeTheme {
  return typeof value === "string" && CHALLENGE_THEMES.has(value as StudioChallengeTheme)
    ? (value as StudioChallengeTheme)
    : "amber";
}

function parseChallengeCategory(value: unknown): StudioChallengeCategory {
  return typeof value === "string" && CHALLENGE_CATEGORIES.has(value as StudioChallengeCategory)
    ? (value as StudioChallengeCategory)
    : "community";
}

function parseChallengeCoverRef(raw: unknown, origin: string): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (BUILTIN_COVER_PATTERN.test(trimmed)) return trimmed;
  return resolveStudioMediaUrl(origin, trimmed);
}

export function parseChallengeEntry(raw: unknown, origin: string): StudioChallengeEntry | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const user = parseStudioCreator(obj.user, origin);
  if (!user) return null;
  const kindRaw = obj.kind;
  const kind: StudioChallengeEntryKind =
    kindRaw === "pet" || kindRaw === "plugin" || kindRaw === "moment" ? kindRaw : "moment";
  let pet: FeedCommunityPet | undefined;
  let moment: FeedMoment | undefined;
  let plugin: FeedPlugin | undefined;
  try {
    if (kind === "pet" && obj.pet) pet = parseFeedCommunityPet(obj.pet, origin);
    if (kind === "moment" && obj.moment) moment = parseFeedMoment(obj.moment, origin);
    if (kind === "plugin" && obj.plugin) plugin = parseFeedPlugin(obj.plugin, origin);
  } catch {
    return null;
  }
  return {
    user,
    kind,
    hearts: Math.max(0, asInt(obj.hearts, 0)),
    createdAt: asFiniteNumber(obj.createdAt, 0),
    ...(pet ? { pet } : {}),
    ...(moment ? { moment } : {}),
    ...(plugin ? { plugin } : {}),
  };
}

function parseChallengeSummary(raw: unknown, origin: string): StudioChallengeSummary {
  const obj = asRecord(raw, "challenge");
  const entryKinds = Array.isArray(obj.entryKinds)
    ? obj.entryKinds.filter((value): value is string => typeof value === "string")
    : [];
  const rules = Array.isArray(obj.rules)
    ? obj.rules
        .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
        .map((value) => value.trim().slice(0, 140))
        .slice(0, 6)
    : [];
  const rawTop = Array.isArray(obj.topEntries) ? obj.topEntries : [];
  const topEntries: StudioChallengeTopEntry[] = [];
  for (const item of rawTop) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const user = parseStudioCreator(rec.user, origin);
    if (!user) continue;
    const thumbnailUrl = resolveCatalogOrStudioMediaUrl(origin, rec.thumbnailPath ?? rec.thumbnailUrl);
    topEntries.push({
      user,
      kind: asOptionalString(rec.kind, 24) ?? "moment",
      hearts: Math.max(0, asInt(rec.hearts, 0)),
      thumbnailUrl,
      label: asOptionalString(rec.label, 80) ?? user.name,
    });
    if (topEntries.length >= 3) break;
  }
  let photoPrize: StudioChallengePhotoPrize | null = null;
  if (obj.photoPrize && typeof obj.photoPrize === "object" && !Array.isArray(obj.photoPrize)) {
    const rec = obj.photoPrize as Record<string, unknown>;
    const status = asOptionalString(rec.status, 32);
    if (status) {
      photoPrize = {
        status,
        projectId: asOptionalString(rec.projectId, 128),
      };
    }
  }
  const coverFit: StudioChallengeCoverFit = obj.coverFit === "contain" ? "contain" : "cover";
  const judgingMode: "hearts" | "manual" = obj.judgingMode === "manual" ? "manual" : "hearts";
  const settledAt =
    typeof obj.settledAt === "number" && Number.isFinite(obj.settledAt) ? obj.settledAt : null;

  return {
    id: asString(obj.id, "challenge id", 128),
    slug: asString(obj.slug, "challenge slug", 80),
    title: asString(obj.title, "challenge title", 160),
    description: asOptionalString(obj.description, 1000) ?? "",
    startsAt: asFiniteNumber(obj.startsAt, 0),
    endsAt: asFiniteNumber(obj.endsAt, 0),
    prizeCredits: Math.max(0, asInt(obj.prizeCredits, 0)),
    entryKinds,
    judgingMode,
    status: asOptionalString(obj.status, 32) ?? "active",
    settledAt,
    entries: Array.isArray(obj.entries) ? obj.entries.length : Math.max(0, asInt(obj.entries, 0)),
    myEntry: parseChallengeEntry(obj.myEntry, origin),
    winner: parseChallengeEntry(obj.winner, origin),
    winnerNote: asOptionalString(obj.winnerNote, 600) ?? "",
    photoPrize,
    coverImage: parseChallengeCoverRef(obj.coverImage, origin),
    coverFit,
    theme: parseChallengeTheme(obj.theme),
    category: parseChallengeCategory(obj.category),
    featured: asBool(obj.featured, false),
    tagline: asOptionalString(obj.tagline, 140) ?? "",
    rules,
    prizeLabel: asOptionalString(obj.prizeLabel, 100) ?? "",
    rewardTargetKey: asOptionalString(obj.rewardTargetKey, 120),
    participationBadge: asOptionalString(obj.participationBadge, 64),
    participationLabel: asOptionalString(obj.participationLabel, 100) ?? "",
    topEntries,
  };
}

export function parseChallengesSnapshot(raw: unknown, origin = "https://studio-api.openpets.dev"): StudioChallengesSnapshot {
  const obj = asRecord(raw, "challenges snapshot");
  const parseList = (list: unknown): StudioChallengeSummary[] => {
    if (!Array.isArray(list)) return [];
    const parsed: StudioChallengeSummary[] = [];
    for (const item of list) {
      try {
        parsed.push(parseChallengeSummary(item, origin));
      } catch {
        continue;
      }
    }
    return parsed;
  };
  return {
    active: parseList(obj.active),
    upcoming: parseList(obj.upcoming),
    judging: parseList(obj.judging),
    past: parseList(obj.past),
  };
}

export function parseChallengeDetail(raw: unknown, origin: string): StudioChallengeDetail {
  const obj = asRecord(raw, "challenge detail");
  const summary = parseChallengeSummary(raw, origin);
  const rawEntries = Array.isArray(obj.entries) ? obj.entries : [];
  const items: StudioChallengeEntry[] = [];
  for (const item of rawEntries) {
    const parsed = parseChallengeEntry(item, origin);
    if (parsed) items.push(parsed);
  }
  const entryCount = Math.max(items.length, asInt(obj.entryCount, items.length));
  return {
    ...summary,
    entries: entryCount,
    entryCount,
    items,
  };
}

function parseCreatorCompanion(raw: unknown, origin: string): StudioCreatorCompanion | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = asOptionalString(obj.id, 128);
  const name = asOptionalString(obj.name, 160);
  if (!id || !name) return null;
  const source = obj.source === "catalog" || obj.source === "own" ? obj.source : "community";
  const format = obj.format === "motion" ? "motion" : "classic";
  const rarity =
    obj.rarity === "common" || obj.rarity === "rare" || obj.rarity === "epic" || obj.rarity === "legendary"
      ? obj.rarity
      : null;
  return {
    source,
    id,
    name,
    format,
    atlasUrl: resolveCatalogOrStudioMediaUrl(origin, obj.atlasPath ?? obj.atlasUrl),
    previewClipUrl: resolveCatalogOrStudioMediaUrl(origin, obj.previewClip ?? obj.previewClipUrl),
    ...(rarity ? { rarity } : {}),
    edition: asOptionalString(obj.edition, 40),
    rows: Math.max(1, asInt(obj.rows, 9)),
    outfitId: asOptionalString(obj.outfitId, 64),
  };
}

export function parseCreatorProfile(raw: unknown, origin: string): StudioCreatorProfile {
  const obj = asRecord(raw, "creator profile");
  const username = asString(obj.username, "creator username", 80);
  const name = asOptionalString(obj.name, 120) || username;
  const rawPets = Array.isArray(obj.pets) ? obj.pets : [];
  const pets: FeedCommunityPet[] = [];
  for (const item of rawPets) {
    try {
      pets.push(parseFeedCommunityPet(item, origin));
    } catch {
      continue;
    }
  }
  const rawBadges = Array.isArray(obj.badges) ? obj.badges : [];
  const badges: StudioCreatorBadge[] = [];
  for (const item of rawBadges) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const id = asOptionalString(rec.id, 64);
    if (!id) continue;
    badges.push({ id, earnedAt: asFiniteNumber(rec.earnedAt, 0) });
  }
  const badgeProgress: Record<string, number> = {};
  if (obj.badgeProgress && typeof obj.badgeProgress === "object" && !Array.isArray(obj.badgeProgress)) {
    for (const [familyId, count] of Object.entries(obj.badgeProgress as Record<string, unknown>)) {
      if (typeof count === "number" && Number.isFinite(count)) {
        badgeProgress[familyId] = Math.max(0, Math.trunc(count));
      }
    }
  }
  const rawKeepsakes =
    obj.keepsakes && typeof obj.keepsakes === "object" && !Array.isArray(obj.keepsakes)
      ? (obj.keepsakes as Record<string, unknown>)
      : {};
  const claimedKeys: Record<string, string> = {};
  if (rawKeepsakes.claimedKeys && typeof rawKeepsakes.claimedKeys === "object" && !Array.isArray(rawKeepsakes.claimedKeys)) {
    for (const [key, value] of Object.entries(rawKeepsakes.claimedKeys as Record<string, unknown>)) {
      if (typeof value === "string") claimedKeys[key] = value;
    }
  }
  const votedRoundIds = Array.isArray(rawKeepsakes.votedRoundIds)
    ? rawKeepsakes.votedRoundIds.filter((v): v is string => typeof v === "string")
    : [];
  const challengeWonSlugs = Array.isArray(rawKeepsakes.challengeWonSlugs)
    ? rawKeepsakes.challengeWonSlugs.filter((v): v is string => typeof v === "string")
    : [];
  const keepsakes: StudioCreatorKeepsakes = {
    claimedKeys,
    challengeWonSlugs,
    votedRoundIds,
    voteCount: Math.max(votedRoundIds.length, asInt(rawKeepsakes.voteCount, votedRoundIds.length)),
  };

  const rawChallenges =
    obj.challenges && typeof obj.challenges === "object" && !Array.isArray(obj.challenges)
      ? (obj.challenges as Record<string, unknown>)
      : {};
  const challengeWins: StudioCreatorChallengeWin[] = [];
  if (Array.isArray(rawChallenges.wins)) {
    for (const item of rawChallenges.wins) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      const slug = asOptionalString(rec.slug, 80);
      const title = asOptionalString(rec.title, 160);
      if (!slug || !title) continue;
      challengeWins.push({
        slug,
        title,
        category: parseChallengeCategory(rec.category),
        theme: parseChallengeTheme(rec.theme),
        coverImage: parseChallengeCoverRef(rec.coverImage, origin),
        prizeLabel: asOptionalString(rec.prizeLabel, 100) ?? "",
        prizeCredits: Math.max(0, asInt(rec.prizeCredits, 0)),
        settledAt: typeof rec.settledAt === "number" && Number.isFinite(rec.settledAt) ? rec.settledAt : null,
      });
    }
  }
  const challengeEntries: StudioCreatorChallengeEntry[] = [];
  if (Array.isArray(rawChallenges.entries)) {
    for (const item of rawChallenges.entries) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      const slug = asOptionalString(rec.slug, 80);
      const title = asOptionalString(rec.title, 160);
      const subjectId = asOptionalString(rec.subjectId, 128);
      if (!slug || !title || !subjectId) continue;
      challengeEntries.push({
        slug,
        title,
        status: asOptionalString(rec.status, 32) ?? "active",
        category: parseChallengeCategory(rec.category),
        theme: parseChallengeTheme(rec.theme),
        coverImage: parseChallengeCoverRef(rec.coverImage, origin),
        kind: asOptionalString(rec.kind, 24) ?? "moment",
        subjectId,
        hearts: Math.max(0, asInt(rec.hearts, 0)),
        won: asBool(rec.won, false),
        enteredAt: asFiniteNumber(rec.enteredAt, 0),
        endsAt: asFiniteNumber(rec.endsAt, 0),
      });
    }
  }
  const rawCounts =
    obj.counts && typeof obj.counts === "object" && !Array.isArray(obj.counts)
      ? (obj.counts as Record<string, unknown>)
      : {};
  return {
    username,
    name,
    displayName: asOptionalString(obj.displayName, 120),
    avatarUrl: resolveStudioMediaUrl(origin, obj.avatarPath),
    avatarPet: parseCreatorCompanion(obj.avatarPet, origin),
    avatarPhoto: asBool(obj.avatarPhoto, false),
    mine: asBool(obj.mine, false),
    bio: asOptionalString(obj.bio, 400) ?? "",
    coverUrl: resolveStudioMediaUrl(origin, obj.coverPath),
    coverTemplate: asOptionalString(obj.coverTemplate, 24),
    companion: parseCreatorCompanion(obj.companion, origin),
    hearts: Math.max(0, asInt(obj.hearts, 0)),
    downloads: Math.max(0, asInt(obj.downloads, 0)),
    views: Math.max(0, asInt(obj.views, 0)),
    weekDownloads: Math.max(0, asInt(obj.weekDownloads, 0)),
    makerRank: asInt(obj.makerRank, 0) > 0 ? asInt(obj.makerRank, 0) : null,
    badges,
    badgeProgress,
    keepsakes,
    challengeWins,
    leaderboardWins: asList(obj.leaderboardWins, parseLeaderboardWins),
    challengeEntries,
    joinedAt: asFiniteNumber(obj.joinedAt, 0),
    counts: {
      pets: Math.max(0, asInt(rawCounts.pets, pets.length)),
      moments: Math.max(0, asInt(rawCounts.moments, 0)),
    },
    pets,
  };
}

/** Every item that can be read; the others are left out. */
function asList<Item>(raw: unknown, parse: (item: unknown) => Item | null): readonly Item[] {
  if (!Array.isArray(raw)) return [];
  const items: Item[] = [];
  for (const value of raw) {
    const item = parse(value);
    if (item !== null) items.push(item);
  }
  return items;
}

export function isLeaderboardId(value: unknown): value is StudioLeaderboardId {
  return STUDIO_LEADERBOARD_IDS.some((id) => id === value);
}

function parseLeaderboardWins(raw: unknown): StudioLeaderboardWins | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const best = asInt(obj.best, 0);
  const times = asInt(obj.times, 0);
  if (!isLeaderboardId(obj.board) || best < 1 || times < 1) return null;
  return { board: obj.board, best, times };
}

function parseLeaderboardPet(raw: unknown, origin: string): StudioLeaderboardPet | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = asOptionalString(obj.id, 128);
  if (!id) return null;
  return {
    id,
    name: asOptionalString(obj.name, 160) ?? "",
    atlasUrl: resolveStudioMediaUrl(origin, obj.atlasPath),
    poseUrl: resolveStudioMediaUrl(origin, obj.posePath),
  };
}

function parseLeaderboardWinner(raw: unknown, origin: string): StudioLeaderboardWinner | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const username = asOptionalString(obj.username, 64);
  const rank = asInt(obj.rank, 0);
  if (!username || rank < 1) return null;
  return {
    username,
    name: asOptionalString(obj.name, 120) ?? username,
    avatarUrl: resolveStudioMediaUrl(origin, obj.avatarPath),
    rank,
    score: Math.max(0, asInt(obj.score, 0)),
  };
}

function parseLeaderboardPlace(raw: unknown, origin: string): StudioLeaderboardPlace | null {
  const winner = parseLeaderboardWinner(raw, origin);
  if (!winner) return null;
  const obj = raw as Record<string, unknown>;
  return {
    ...winner,
    climbed: Math.max(0, asInt(obj.climbed, 0)),
    pets: asList(obj.pets, (pet) => parseLeaderboardPet(pet, origin)),
    badgeIds: asList(obj.badges, (badge) => asOptionalString(badge, 64)),
  };
}

export function parseLeaderboard(raw: unknown, origin: string): StudioLeaderboard {
  const obj = asRecord(raw, "leaderboard");
  if (!isLeaderboardId(obj.board)) {
    throw new Error("Unknown leaderboard");
  }
  const me = parseLeaderboardPlace(obj.me, origin);
  const toNext = me ? asInt((obj.me as Record<string, unknown>).toNext, 0) : 0;
  return {
    board: obj.board,
    period: obj.period === "all" ? "all" : "week",
    weekEndsAt: asFiniteNumber(obj.weekEndsAt, 0),
    places: asList(obj.places, (place) => parseLeaderboardPlace(place, origin)),
    me,
    toNext: toNext > 0 ? toNext : null,
    lastWinners: asList(obj.lastWinners, (winner) => parseLeaderboardWinner(winner, origin)),
  };
}

export function parseCreatorMomentsPage(raw: unknown, origin: string): StudioCreatorMomentsPage {
  const obj = asRecord(raw, "creator moments page");
  const rawMoments = Array.isArray(obj.moments) ? obj.moments : [];
  const moments: FeedMoment[] = [];
  for (const item of rawMoments) {
    try {
      moments.push(parseFeedMoment(item, origin));
    } catch {
      continue;
    }
  }
  const next = typeof obj.next === "number" && Number.isFinite(obj.next) ? obj.next : null;
  return { moments, next };
}

export function parseNotificationsPage(raw: unknown, origin: string): StudioNotificationsPage {
  const obj = asRecord(raw, "notifications page");
  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const items: StudioNotification[] = [];
  for (const item of rawItems) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const id = asInt(rec.id, -1);
    const kind = asOptionalString(rec.kind, 48);
    if (id < 0 || !kind) continue;
    const data =
      rec.data && typeof rec.data === "object" && !Array.isArray(rec.data)
        ? (rec.data as Record<string, unknown>)
        : {};
    let pet: StudioNotification["pet"];
    if (rec.pet && typeof rec.pet === "object" && !Array.isArray(rec.pet)) {
      const p = rec.pet as Record<string, unknown>;
      const petId = asOptionalString(p.id, 128);
      const petName = asOptionalString(p.name, 160);
      if (petId && petName) {
        pet = { id: petId, name: petName, atlasUrl: resolveStudioMediaUrl(origin, p.atlasPath) };
      }
    }
    let moment: StudioNotification["moment"];
    if (rec.moment && typeof rec.moment === "object" && !Array.isArray(rec.moment)) {
      const m = rec.moment as Record<string, unknown>;
      const mId = asOptionalString(m.id, 128);
      if (mId) {
        moment = { id: mId, caption: asOptionalString(m.caption, 400) ?? "" };
      }
    }
    let plugin: StudioNotification["plugin"];
    if (rec.plugin && typeof rec.plugin === "object" && !Array.isArray(rec.plugin)) {
      const pl = rec.plugin as Record<string, unknown>;
      const plId = asOptionalString(pl.id, 128);
      const plName = asOptionalString(pl.name, 160);
      if (plId && plName) {
        plugin = { id: plId, name: plName };
      }
    }
    let comment: StudioNotification["comment"];
    if (rec.comment && typeof rec.comment === "object" && !Array.isArray(rec.comment)) {
      const c = rec.comment as Record<string, unknown>;
      const cId = asOptionalString(c.id, 128);
      if (cId) {
        comment = { id: cId, body: asOptionalString(c.body, 500) ?? "" };
      }
    }
    let challenge: StudioNotification["challenge"];
    if (rec.challenge && typeof rec.challenge === "object" && !Array.isArray(rec.challenge)) {
      const ch = rec.challenge as Record<string, unknown>;
      const chSlug = asOptionalString(ch.slug, 80);
      const chTitle = asOptionalString(ch.title, 160);
      if (chSlug && chTitle) {
        challenge = { slug: chSlug, title: chTitle };
      }
    }
    items.push({
      id,
      kind,
      read: asBool(rec.read, false),
      createdAt: asFiniteNumber(rec.createdAt, 0),
      actor: parseStudioCreator(rec.actor, origin),
      data,
      ...(pet ? { pet } : {}),
      ...(moment ? { moment } : {}),
      ...(plugin ? { plugin } : {}),
      ...(comment ? { comment } : {}),
      ...(challenge ? { challenge } : {}),
    });
  }
  const next = typeof obj.next === "number" && Number.isFinite(obj.next) ? Math.floor(obj.next) : null;
  return {
    items,
    unread: Math.max(0, asInt(obj.unread, 0)),
    next,
  };
}

export function parseUnreadNotificationCount(raw: unknown): number {
  const obj = asRecord(raw, "unread notification count");
  return Math.max(0, asInt(obj.unread, 0));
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

const validMotionUnlockReasons: ReadonlySet<string> = new Set<MotionUnlockReason>([
  "fetch_count",
  "pet_choice_vote",
  "challenge_won",
  "limited_claim",
  "credit_unlock",
]);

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
  const claimedReasons: Record<string, MotionUnlockReason> = {};
  if (obj.claimedReasons && typeof obj.claimedReasons === "object" && !Array.isArray(obj.claimedReasons)) {
    let reasonCount = 0;
    for (const [key, value] of Object.entries(obj.claimedReasons as Record<string, unknown>)) {
      if (reasonCount >= 10_000) break;
      if (typeof value === "string" && validMotionUnlockReasons.has(value)) {
        claimedReasons[key] = value as MotionUnlockReason;
        reasonCount += 1;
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
    ...(Object.keys(claimedReasons).length > 0 ? { claimedReasons } : {}),
    ...(serverTime ? { serverTime } : {}),
  };
}

/** Ids of the official pets the team features. */
export function parseFeaturedGalleryPets(raw: unknown): readonly string[] {
  const { ids } = asRecord(raw, "featured pets");
  if (!Array.isArray(ids)) {
    throw new Error("Invalid studio featured pets.");
  }
  return ids.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 64);
}

const GALLERY_PET_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/** What the renderer asks to feature; null when it is not a pet Studio could know. */
export function parseFeaturedPetTarget(raw: unknown): FeaturedPetTarget | null {
  if (typeof raw !== "object" || raw === null || !("source" in raw) || !("id" in raw)) return null;
  const { source, id } = raw;
  if (typeof id !== "string") return null;
  if (source === "gallery" && GALLERY_PET_ID_PATTERN.test(id)) return { source, id };
  if (source === "community" && STUDIO_PROJECT_ID_PATTERN.test(id)) return { source, id };
  return null;
}
