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
}

export interface StudioAccountOverview {
  readonly user: StudioAccountSummary;
  readonly credits: StudioCreditsSummary;
  readonly costs: StudioActionCosts;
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
      readonly costs: StudioActionCosts;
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

export type StudioStyleId = (typeof STUDIO_STYLE_IDS)[number];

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

export interface StudioProjectRow {
  readonly id: string;
  readonly row: number;
  readonly label: string;
  readonly frames: number;
  readonly status: StudioProjectJobStatus;
  /** On a finished animation, a failed redo: the earlier version was kept. */
  readonly error: string | null;
  /** Studio's own check found something odd, such as one frame much smaller than the rest. */
  readonly flagged: boolean;
}

export interface StudioProjectSharing {
  readonly public: boolean;
  readonly hidden: boolean;
  readonly hearts: number;
}

export interface StudioProjectSummary {
  readonly id: string;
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
  readonly sharing: StudioProjectSharing;
  readonly costs: StudioActionCosts;
}

export const STUDIO_PROJECT_LIMITS = {
  maxName: 40,
  maxConcept: 600,
  maxDescription: 500,
  maxRedoNote: 300,
  maxPhotos: 3,
  maxLooks: 3,
} as const;

const validStyleSet: ReadonlySet<string> = new Set(STUDIO_STYLE_IDS);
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

export function parseStudioActionCosts(raw: unknown): StudioActionCosts {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return defaultStudioActionCosts;
  }
  const obj = raw as Record<string, unknown>;
  return {
    look: Math.max(0, asInt(obj.look, defaultStudioActionCosts.look)),
    maxLooks: Math.max(1, asInt(obj.maxLooks, defaultStudioActionCosts.maxLooks)),
    retryLook: Math.max(0, asInt(obj.retryLook, defaultStudioActionCosts.retryLook)),
    animate: Math.max(0, asInt(obj.animate, defaultStudioActionCosts.animate)),
    regenerate: Math.max(0, asInt(obj.regenerate, defaultStudioActionCosts.regenerate)),
    eyes: Math.max(0, asInt(obj.eyes, defaultStudioActionCosts.eyes)),
    activity: Math.max(0, asInt(obj.activity, defaultStudioActionCosts.activity)),
  };
}

export function parseStudioAccountOverviewFromMe(raw: unknown, origin: string): StudioAccountOverview {
  const root = asRecord(raw, "account response");
  return {
    user: parseStudioAccountFromMe(root, origin),
    credits: parseStudioCreditsSummary(root.credits),
    costs: parseStudioActionCosts(root.costs),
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
  const status: StudioProjectStatus = typeof obj.status === "string" && validProjectStatuses.has(obj.status)
    ? (obj.status as StudioProjectStatus)
    : "creating";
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
      rows.push({
        id: rowId,
        row: Math.max(0, asInt(rec.row, 0)),
        label: asOptionalString(rec.label, 80) ?? rowId,
        frames: Math.max(0, asInt(rec.frames, 0)),
        status: rowStatus,
        error: asOptionalString(rec.error, 300),
        flagged: Array.isArray(rec.warnings) && rec.warnings.length > 0,
      });
      if (rows.length >= 32) break;
    }
  }

  const sharingRaw = obj.sharing && typeof obj.sharing === "object" && !Array.isArray(obj.sharing)
    ? (obj.sharing as Record<string, unknown>)
    : {};

  const atlasUrl = atlasVersion > 0 && assetQuery
    ? `${baseOrigin}/api/projects/${encodedId}/atlas.webp?v=${atlasVersion}&${assetQuery}`
    : null;

  return {
    id,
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
    sharing: {
      public: asBool(sharingRaw.public, false),
      hidden: asBool(sharingRaw.hidden, false),
      hearts: Math.max(0, asInt(sharingRaw.hearts, 0)),
    },
    costs: parseStudioActionCosts(obj.costs),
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
