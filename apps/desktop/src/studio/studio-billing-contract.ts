/**
 * Pure types, limits, and boundary parsers for OpenPets Studio credits, Stripe
 * billing, Motion `credit_unlock` purchases, and the slim Classic pet creator.
 *
 * No Electron, filesystem, or network dependencies.
 */

import {
  parseStudioAccountFromMe,
  parseStudioMotionUnlocksSnapshot,
  STUDIO_PROJECT_ID_PATTERN,
} from "./studio-contract.js";
import {
  parseStudioAddableClips,
  parseStudioClips,
  parseStudioPetKind,
  STUDIO_PET_KINDS,
  type StudioAddableClip,
  type StudioPetKind,
  type StudioProjectClip,
} from "./studio-clips-contract.js";
import type {
  StudioAccountSummary,
  StudioMotionUnlocksSnapshot,
} from "./studio-contract-types.js";

export interface StudioCreditsSummary {
  readonly balance: number;
}

export interface StudioActionCosts {
  readonly look: number;
  readonly maxLooks: number;
  readonly retryLook: number;
  readonly animate: number;
  readonly regenerate: number;
  readonly eyes: number;
  readonly activity: number;
  /** One more clip, for the kinds of pets made of clips; 0 for a Classic pet. */
  readonly clip: number;
}

/** What each kind of pet costs. A kind Studio does not make right now is missing. */
export type StudioKindCosts = Readonly<Partial<Record<StudioPetKind, StudioActionCosts>>> & {
  readonly classic: StudioActionCosts;
};

export interface StudioAccountOverview {
  readonly user: StudioAccountSummary;
  readonly credits: StudioCreditsSummary;
  readonly kindCosts: StudioKindCosts;
}

export interface StudioCreditPack {
  readonly id: string;
  readonly credits: number;
  readonly amount: number;
  readonly currency: string;
}

export interface StudioBillingPacksResult {
  readonly enabled: boolean;
  readonly packs: readonly StudioCreditPack[];
}

export interface StudioCreditPurchase {
  readonly credits: number;
  readonly amount: number;
  readonly currency: string;
  readonly createdAt: number;
  readonly reversedCredits: number;
}

export interface StudioBillingConfirmResult {
  readonly status: "paid" | "pending";
  readonly purchased: number;
  readonly credits: StudioCreditsSummary;
  readonly costs: StudioActionCosts;
}

export interface StudioMotionUnlockPurchaseResult {
  readonly unlocks: StudioMotionUnlocksSnapshot;
  readonly credits: StudioCreditsSummary;
  readonly alreadyOwned: boolean;
}

export interface StudioBillingLinkEvent {
  readonly status: "paid" | "pending" | "cancelled" | "error";
  readonly purchased?: number;
  readonly balance?: number;
  readonly message?: string;
}

export interface StagedStudioPhotoSummary {
  readonly handle: string;
  readonly name: string;
  readonly mimeType: string;
  readonly bytes: number;
  readonly previewDataUrl: string;
}

export type StudioCreditsSnapshot =
  | { readonly signedIn: false }
  | {
      readonly signedIn: true;
      readonly credits: StudioCreditsSummary;
      readonly kindCosts: StudioKindCosts;
    };

export const STUDIO_STYLE_IDS = [
  "auto",
  "pixel",
  "plush",
  "clay",
  "sticker",
  "flat-vector",
  "3d-toy",
  "painterly",
] as const;

/** How a Pixel pet can be drawn. It is always pixel art, so it has none of the styles above. */
export const STUDIO_PIXEL_STYLE_IDS = ["big-pixels", "more-detail"] as const;

export type StudioStyleId = (typeof STUDIO_STYLE_IDS)[number] | (typeof STUDIO_PIXEL_STYLE_IDS)[number];

export type StudioProjectStatus =
  | "creating"
  | "awaiting_approval"
  | "generating"
  | "finishing"
  | "ready"
  | "needs_attention"
  | "failed";

export type StudioProjectJobStatus = "queued" | "submitted" | "done" | "failed";

export interface StudioProjectCandidate {
  readonly id: string;
  readonly index: number;
  readonly status: StudioProjectJobStatus;
  readonly version: number;
  readonly error: string | null;
  readonly previewUrl: string | null;
}

/** One drawing of an animation. Studio keeps every one, and its picture never changes. */
export interface StudioAnimationTake {
  readonly id: number;
  /** What the user asked to change when it was drawn. */
  readonly note: string;
  readonly source: "drawn" | "edited";
  /** Its frames side by side, or null without a signed link. */
  readonly stripUrl: string | null;
}

export type StudioAnimationWarningCode = "small-frame" | "large-frame" | "background" | "other";

/** Something Studio's own check found odd in the drawing it finished last. */
export interface StudioAnimationWarning {
  readonly code: StudioAnimationWarningCode;
  /** Counted from 0; null when it is not about one frame. */
  readonly frame: number | null;
}

/** Which take each frame of one row comes from. */
export interface StudioFramePicks {
  readonly rowId: string;
  readonly picks: readonly number[];
}

export interface StudioTakeRef {
  readonly rowId: string;
  readonly takeId: number;
}

/** A row's frames side by side, as a PNG the user changed. */
export interface StudioEditedFrames {
  readonly rowId: string;
  readonly strip: Uint8Array;
}

export interface StudioProjectRow {
  readonly id: string;
  readonly row: number;
  readonly label: string;
  readonly frames: number;
  readonly status: StudioProjectJobStatus;
  /** On a finished animation, a failed redo: the earlier version was kept. */
  readonly error: string | null;
  /** The left run is a free mirror of the right run until it is drawn on its own. */
  readonly mirrored: boolean;
  /** Oldest first. */
  readonly takes: readonly StudioAnimationTake[];
  /** One take id per frame; empty while the row has none. */
  readonly picks: readonly number[];
  readonly warnings: readonly StudioAnimationWarning[];
}

export interface StudioProjectSharing {
  readonly public: boolean;
  readonly hidden: boolean;
  readonly hearts: number;
}

/** One outfit of a pet. Studio draws it as a project of its own, with looks and animations like a pet's. */
export interface StudioProjectOutfit {
  readonly id: string;
  readonly name: string;
  readonly projectId: string;
  readonly status: StudioProjectStatus;
  readonly atlasVersion: number;
  readonly atlasUrl: string | null;
}

/** The pet an outfit's project belongs to. */
export interface StudioOutfitOwner {
  readonly projectId: string;
  readonly outfitId: string;
  readonly name: string;
  readonly description: string;
}

/** The published pet a remix starts from: one shared from Studio, or an official one. */
export interface StudioRemixSource {
  readonly kind: "community" | "gallery";
  readonly id: string;
}

/** The pet a new outfit is for: one of the user's own, or an official pet to copy into Studio first. */
export interface StudioOutfitTarget {
  readonly kind: "project" | "gallery";
  readonly id: string;
}

export interface StudioNewOutfit {
  /** The user's pet with the new outfit in its list. */
  readonly pet: StudioProjectSummary;
  /** The outfit's own project. */
  readonly outfit: StudioProjectSummary;
}

export interface StudioProjectSummary {
  readonly id: string;
  /** Classic pets have `rows` and an atlas; Motion and Pixel pets have `clips`. */
  readonly kind: StudioPetKind;
  readonly name: string;
  readonly petId: string;
  readonly concept: string;
  readonly description: string;
  readonly style: StudioStyleId;
  readonly photoCount: number;
  readonly createdAt: number;
  readonly updatedAt: number | null;
  readonly status: StudioProjectStatus;
  readonly approvedCandidate: number | null;
  readonly atlasVersion: number;
  readonly atlasUrl: string | null;
  readonly assetQuery: string;
  readonly candidates: readonly StudioProjectCandidate[];
  readonly rows: readonly StudioProjectRow[];
  readonly clips: readonly StudioProjectClip[];
  readonly addableClips: readonly StudioAddableClip[];
  readonly sharing: StudioProjectSharing;
  readonly costs: StudioActionCosts;
  /** The official pet this project is the user's own copy of. */
  readonly galleryPetId: string | null;
  readonly outfits: readonly StudioProjectOutfit[];
  /** Set on an outfit's project; null on a pet. */
  readonly outfitOf: StudioOutfitOwner | null;
}

export const STUDIO_PROJECT_LIMITS = {
  maxName: 40,
  maxConcept: 600,
  maxDescription: 500,
  maxRedoNote: 300,
  maxFrames: 8,
  maxTakes: 60,
  maxPhotos: 3,
  maxLooks: 3,
  maxOutfits: 16,
  maxOutfitName: 40,
  maxOutfitDescription: 300,
} as const;

const validStyleSet: ReadonlySet<string> = new Set([...STUDIO_STYLE_IDS, ...STUDIO_PIXEL_STYLE_IDS]);
const validProjectStatuses: ReadonlySet<string> = new Set<StudioProjectStatus>([
  "creating",
  "awaiting_approval",
  "generating",
  "finishing",
  "ready",
  "needs_attention",
  "failed",
]);
const validJobStatuses: ReadonlySet<string> = new Set<StudioProjectJobStatus>([
  "queued",
  "submitted",
  "done",
  "failed",
]);

export const defaultStudioActionCosts: StudioActionCosts = {
  look: 1,
  maxLooks: 3,
  retryLook: 1,
  animate: 11,
  regenerate: 1,
  eyes: 3,
  activity: 1,
  clip: 0,
};

/** A whole new pet: one look, and all animations it comes with. */
export function studioPetPrice(costs: StudioActionCosts): number {
  return costs.look + costs.animate;
}

/** The costs of a Motion or Pixel pet: every clip it comes with, each at the same price. */
function clipPetCosts(clip: number, includedClips: number): StudioActionCosts {
  return {
    ...defaultStudioActionCosts,
    animate: clip * includedClips,
    regenerate: clip,
    eyes: 0,
    activity: 0,
    clip,
  };
}

/** Shown until Studio has answered. */
export const defaultStudioKindCosts: Readonly<Record<StudioPetKind, StudioActionCosts>> = {
  classic: defaultStudioActionCosts,
  motion: clipPetCosts(5, 8),
  pixel: clipPetCosts(1, 10),
};

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Invalid ${label}.`);
  }
  return value as Record<string, unknown>;
}

function asInt(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : fallback;
}

function asFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function asString(value: unknown, label: string, maxLen: number): string {
  if (typeof value !== "string") {
    throw new Error(`Invalid ${label}.`);
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLen) {
    throw new Error(`Invalid ${label}.`);
  }
  return trimmed;
}

function asOptionalString(value: unknown, maxLen: number): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  return trimmed.slice(0, maxLen);
}

function normalizeOrigin(origin: string): string {
  return origin.replace(/\/+$/, "");
}

function sanitizeAssetQuery(raw: unknown): string {
  if (typeof raw !== "string") {
    return "";
  }
  const trimmed = raw.trim().replace(/^\?/, "");
  if (!trimmed || trimmed.length > 512) {
    return "";
  }
  if (/[#\s\u0000-\u001f\u007f]/.test(trimmed)) {
    return "";
  }
  return trimmed;
}

function parseCandidateIndex(id: string, fallback: number): number {
  const match = /-(\d+)$/.exec(id);
  if (match && match[1]) {
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isInteger(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  return fallback;
}

export function isStudioStyleId(value: unknown): value is StudioStyleId {
  return typeof value === "string" && validStyleSet.has(value);
}

export function parseStudioCreditsSummary(raw: unknown): StudioCreditsSummary {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { balance: 0 };
  }
  const obj = raw as Record<string, unknown>;
  return { balance: asInt(obj.balance, 0) };
}

export function parseStudioActionCosts(raw: unknown, kind: StudioPetKind = "classic"): StudioActionCosts {
  const defaults = defaultStudioKindCosts[kind];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return defaults;
  }
  const obj = raw as Record<string, unknown>;
  return {
    look: Math.max(0, asInt(obj.look, defaults.look)),
    maxLooks: Math.max(1, asInt(obj.maxLooks, defaults.maxLooks)),
    retryLook: Math.max(0, asInt(obj.retryLook, defaults.retryLook)),
    animate: Math.max(0, asInt(obj.animate, defaults.animate)),
    regenerate: Math.max(0, asInt(obj.regenerate, defaults.regenerate)),
    eyes: Math.max(0, asInt(obj.eyes, defaults.eyes)),
    activity: Math.max(0, asInt(obj.activity, defaults.activity)),
    clip: Math.max(0, asInt(obj.clip, defaults.clip)),
  };
}

/** Studio from before there were kinds lists none, and only makes Classic pets. */
function parseStudioKindCosts(raw: unknown, classic: StudioActionCosts): StudioKindCosts {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { classic };
  }
  const offered = raw as Record<string, unknown>;
  const costsOf = (kind: StudioPetKind) => (kind in offered ? { [kind]: parseStudioActionCosts(offered[kind], kind) } : {});
  return { classic, ...costsOf("motion"), ...costsOf("pixel") };
}

export function parseStudioAccountOverviewFromMe(raw: unknown, origin: string): StudioAccountOverview {
  const root = asRecord(raw, "account response");
  return {
    user: parseStudioAccountFromMe(root, origin),
    credits: parseStudioCreditsSummary(root.credits),
    kindCosts: parseStudioKindCosts(root.kinds, parseStudioActionCosts(root.costs)),
  };
}

export function parseStudioBillingPacks(raw: unknown): StudioBillingPacksResult {
  const obj = asRecord(raw, "billing packs response");
  const enabled = asBool(obj.enabled, false);
  const packs: StudioCreditPack[] = [];
  if (Array.isArray(obj.packs)) {
    for (const item of obj.packs) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      const id = asOptionalString(rec.id, 128);
      const credits = asInt(rec.credits, 0);
      const amount = asInt(rec.amount, -1);
      const currency = asOptionalString(rec.currency, 12)?.toLowerCase() ?? "";
      if (!id || credits <= 0 || amount < 0 || !/^[a-z]{3}$/.test(currency)) continue;
      packs.push({ id, credits, amount, currency });
      if (packs.length >= 20) break;
    }
  }
  return { enabled, packs };
}

export function parseStudioBillingConfirm(raw: unknown): StudioBillingConfirmResult {
  const obj = asRecord(raw, "billing confirm response");
  const status = obj.status === "paid" ? "paid" : "pending";
  return {
    status,
    purchased: Math.max(0, asInt(obj.purchased, 0)),
    credits: parseStudioCreditsSummary(obj.credits),
    costs: parseStudioActionCosts(obj.costs),
  };
}

export function parseStudioBillingPurchases(raw: unknown): readonly StudioCreditPurchase[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const purchases: StudioCreditPurchase[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const credits = asInt(rec.credits, 0);
    const amount = asInt(rec.amount, 0);
    const currency = asOptionalString(rec.currency, 12)?.toLowerCase() ?? "usd";
    const createdAt = asFiniteNumber(rec.createdAt, 0);
    const reversedCredits = Math.max(0, asInt(rec.reversedCredits, 0));
    if (credits <= 0) continue;
    purchases.push({ credits, amount, currency, createdAt, reversedCredits });
    if (purchases.length >= 50) break;
  }
  return purchases;
}

export function parseStudioMotionUnlockPurchase(raw: unknown): StudioMotionUnlockPurchaseResult {
  const obj = asRecord(raw, "motion unlock purchase response");
  return {
    unlocks: parseStudioMotionUnlocksSnapshot(obj.unlocks),
    credits: parseStudioCreditsSummary(obj.credits),
    alreadyOwned: asBool(obj.alreadyOwned, false),
  };
}

function parseTakes(raw: unknown, stripUrl: (takeId: number) => string | null): readonly StudioAnimationTake[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(-STUDIO_PROJECT_LIMITS.maxTakes).flatMap((item): StudioAnimationTake[] => {
    if (!item || typeof item !== "object") return [];
    const rec = item as Record<string, unknown>;
    const id = asInt(rec.id, 0);
    if (id < 1) return [];
    return [{
      id,
      note: asOptionalString(rec.note, STUDIO_PROJECT_LIMITS.maxRedoNote) ?? "",
      source: rec.source === "edited" ? "edited" : "drawn",
      stripUrl: stripUrl(id),
    }];
  });
}

function parsePicks(raw: unknown, frames: number, takes: readonly StudioAnimationTake[]): readonly number[] {
  if (!Array.isArray(raw) || raw.length !== frames) return [];
  const known = new Set(takes.map((take) => take.id));
  return raw.every((pick) => known.has(pick)) ? raw : [];
}

function parseWarnings(raw: unknown, frames: number): readonly StudioAnimationWarning[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 32).map((item) => {
    const rec = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const frame = asInt(rec.frame, -1);
    const isAboutFrame = frame >= 0 && frame < frames;
    const isSize = rec.code === "small-frame" || rec.code === "large-frame";
    if (isSize && isAboutFrame) {
      return { code: rec.code as StudioAnimationWarningCode, frame };
    }
    return { code: rec.code === "background" ? "background" : "other", frame: null };
  });
}

function parseProjectStatus(raw: unknown): StudioProjectStatus {
  return typeof raw === "string" && validProjectStatuses.has(raw) ? (raw as StudioProjectStatus) : "creating";
}

function atlasUrlOf(origin: string, projectId: string, atlasVersion: number, assetQuery: string): string | null {
  if (atlasVersion <= 0 || !assetQuery) return null;
  return `${origin}/api/projects/${encodeURIComponent(projectId)}/atlas.webp?v=${atlasVersion}&${assetQuery}`;
}

function parseOutfits(rawWardrobe: unknown, origin: string): readonly StudioProjectOutfit[] {
  if (!rawWardrobe || typeof rawWardrobe !== "object") return [];
  const { outfits } = rawWardrobe as Record<string, unknown>;
  if (!Array.isArray(outfits)) return [];
  return outfits.slice(0, STUDIO_PROJECT_LIMITS.maxOutfits).flatMap((item): StudioProjectOutfit[] => {
    if (!item || typeof item !== "object") return [];
    const rec = item as Record<string, unknown>;
    const id = asOptionalString(rec.id, 32);
    const projectId = asOptionalString(rec.projectId, 80);
    if (!id || !projectId || !STUDIO_PROJECT_ID_PATTERN.test(projectId)) return [];
    const atlasVersion = Math.max(0, asInt(rec.atlasVersion, 0));
    return [{
      id,
      name: asOptionalString(rec.displayName, STUDIO_PROJECT_LIMITS.maxOutfitName) ?? id,
      projectId,
      status: parseProjectStatus(rec.status),
      atlasVersion,
      atlasUrl: atlasUrlOf(origin, projectId, atlasVersion, sanitizeAssetQuery(rec.assetQuery)),
    }];
  });
}

function parseOutfitOwner(raw: unknown): StudioOutfitOwner | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  const projectId = asOptionalString(rec.projectId, 80);
  const outfitId = asOptionalString(rec.outfitId, 32);
  if (!projectId || !outfitId || !STUDIO_PROJECT_ID_PATTERN.test(projectId)) return null;
  return {
    projectId,
    outfitId,
    name: asOptionalString(rec.displayName, STUDIO_PROJECT_LIMITS.maxOutfitName) ?? outfitId,
    description: asOptionalString(rec.description, STUDIO_PROJECT_LIMITS.maxOutfitDescription) ?? "",
  };
}

/** A pet as it is once Studio has started this outfit for it. */
export function withNewOutfit(pet: StudioProjectSummary, outfit: StudioProjectSummary): StudioProjectSummary {
  if (!outfit.outfitOf || pet.outfits.some((item) => item.projectId === outfit.id)) return pet;
  const entry: StudioProjectOutfit = {
    id: outfit.outfitOf.outfitId,
    name: outfit.outfitOf.name,
    projectId: outfit.id,
    status: outfit.status,
    atlasVersion: outfit.atlasVersion,
    atlasUrl: outfit.atlasUrl,
  };
  return { ...pet, outfits: [...pet.outfits, entry] };
}

/** Names one version of an outfit's pictures. */
export function outfitVersion(outfit: StudioProjectOutfit): string {
  return `${outfit.projectId}:${outfit.atlasVersion}`;
}

/** The finished outfits a download of this pet holds, each with the version of its pictures. */
export function listOutfitVersions(pet: StudioProjectSummary): readonly string[] {
  return pet.outfits
    .filter((outfit) => outfit.status === "ready")
    .map(outfitVersion)
    .sort();
}

function parseGalleryPetId(rawOrigin: unknown): string | null {
  if (!rawOrigin || typeof rawOrigin !== "object") return null;
  const { source, id } = rawOrigin as Record<string, unknown>;
  return source === "gallery" ? asOptionalString(id, 80) : null;
}

export function parseStudioProjectSummary(raw: unknown, origin: string): StudioProjectSummary {
  const obj = asRecord(raw, "studio project");
  const id = asString(obj.id, "project id", 80);
  if (!STUDIO_PROJECT_ID_PATTERN.test(id)) {
    throw new Error("Invalid project id.");
  }
  const name = asOptionalString(obj.name, STUDIO_PROJECT_LIMITS.maxName) ?? "Pet";
  const petId = asOptionalString(obj.petId, 80) ?? id;
  const concept = asOptionalString(obj.concept, STUDIO_PROJECT_LIMITS.maxConcept) ?? "";
  const description = asOptionalString(obj.description, 1000) ?? "";
  const style: StudioStyleId = isStudioStyleId(obj.style) ? obj.style : "auto";
  const status = parseProjectStatus(obj.status);
  const atlasVersion = Math.max(0, asInt(obj.atlasVersion, 0));
  const assetQuery = sanitizeAssetQuery(obj.assetQuery);
  const baseOrigin = normalizeOrigin(origin);
  const encodedId = encodeURIComponent(id);

  const candidates: StudioProjectCandidate[] = [];
  if (Array.isArray(obj.candidates)) {
    for (let position = 0; position < obj.candidates.length; position += 1) {
      const item = obj.candidates[position];
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      const candId = asOptionalString(rec.id, 64) ?? `candidate-${position}`;
      const index = parseCandidateIndex(candId, position);
      const candStatus: StudioProjectJobStatus = typeof rec.status === "string" && validJobStatuses.has(rec.status)
        ? (rec.status as StudioProjectJobStatus)
        : "queued";
      const version = Math.max(0, asInt(rec.version, 0));
      const previewUrl = candStatus === "done" && assetQuery
        ? `${baseOrigin}/api/projects/${encodedId}/files/candidates/${index}.png?v=${version}&${assetQuery}`
        : null;
      candidates.push({
        id: candId,
        index,
        status: candStatus,
        version,
        error: asOptionalString(rec.error, 300),
        previewUrl,
      });
      if (candidates.length >= 24) break;
    }
  }

  const rows: StudioProjectRow[] = [];
  if (Array.isArray(obj.rows)) {
    for (const item of obj.rows) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      const rowId = asOptionalString(rec.id, 64);
      if (!rowId) continue;
      const rowStatus: StudioProjectJobStatus = typeof rec.status === "string" && validJobStatuses.has(rec.status)
        ? (rec.status as StudioProjectJobStatus)
        : "queued";
      const frames = Math.min(STUDIO_PROJECT_LIMITS.maxFrames, Math.max(0, asInt(rec.frames, 0)));
      const takes = parseTakes(rec.takes, (takeId) => (assetQuery
        ? `${baseOrigin}/api/projects/${encodedId}/files/cells/${encodeURIComponent(rowId)}/${takeId}.png?${assetQuery}`
        : null));
      rows.push({
        id: rowId,
        row: Math.max(0, asInt(rec.row, 0)),
        label: asOptionalString(rec.label, 80) ?? rowId,
        frames,
        status: rowStatus,
        error: asOptionalString(rec.error, 300),
        mirrored: rec.kind === "mirror",
        takes,
        picks: parsePicks(rec.picks, frames, takes),
        warnings: parseWarnings(rec.warnings, frames),
      });
      if (rows.length >= 32) break;
    }
  }

  const sharingRaw = obj.sharing && typeof obj.sharing === "object" && !Array.isArray(obj.sharing)
    ? (obj.sharing as Record<string, unknown>)
    : {};

  const kind = parseStudioPetKind(obj.kind);
  // The version of a pet made of clips counts up the same way, but there is no atlas behind it.
  const atlasUrl = kind === "classic" ? atlasUrlOf(baseOrigin, id, atlasVersion, assetQuery) : null;

  return {
    id,
    kind,
    name,
    petId,
    concept,
    description,
    style,
    photoCount: Math.max(0, asInt(obj.photoCount, 0)),
    createdAt: asFiniteNumber(obj.createdAt, 0),
    updatedAt: typeof obj.updatedAt === "number" && Number.isFinite(obj.updatedAt) ? obj.updatedAt : null,
    status,
    approvedCandidate: typeof obj.approvedCandidate === "number" && Number.isInteger(obj.approvedCandidate)
      ? obj.approvedCandidate
      : null,
    atlasVersion,
    atlasUrl,
    assetQuery,
    candidates,
    rows,
    clips: parseStudioClips(obj.clips, `${baseOrigin}/api/projects/${encodedId}/files`, assetQuery),
    addableClips: parseStudioAddableClips(obj.addableClips),
    sharing: {
      public: asBool(sharingRaw.public, false),
      hidden: asBool(sharingRaw.hidden, false),
      hearts: Math.max(0, asInt(sharingRaw.hearts, 0)),
    },
    costs: parseStudioActionCosts(obj.costs, kind),
    galleryPetId: parseGalleryPetId(obj.importedFrom),
    outfits: parseOutfits(obj.wardrobe, baseOrigin),
    outfitOf: parseOutfitOwner(obj.outfitOf),
  };
}

export function parseStudioProjectList(raw: unknown, origin: string): readonly StudioProjectSummary[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const projects: StudioProjectSummary[] = [];
  for (const item of raw) {
    try {
      projects.push(parseStudioProjectSummary(item, origin));
    } catch {
      continue;
    }
    if (projects.length >= 200) break;
  }
  return projects;
}

/**
 * Only permit opening official Stripe Checkout URLs from the desktop billing IPC.
 */
export function isValidStripeCheckoutUrl(rawUrl: unknown): boolean {
  if (typeof rawUrl !== "string" || rawUrl.length === 0 || rawUrl.length > 2048) {
    return false;
  }
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === "https:"
      && parsed.hostname === "checkout.stripe.com"
      && !parsed.username
      && !parsed.password
      && !parsed.port
    );
  } catch {
    return false;
  }
}
