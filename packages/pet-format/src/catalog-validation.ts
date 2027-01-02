import {
  automaticOutfitChoice,
  defaultOutfitId,
  isSafeOutfitId,
  maxPetOutfits,
} from "./wardrobe.js";

export interface CatalogV2 {
  readonly version: 2;
  readonly generatedAt: string;
  readonly pets: readonly CatalogPetV2[];
}

export interface CatalogMotionCapabilities {
  readonly outfitsCount?: number;
  readonly fetch?: boolean;
  readonly tricksCount?: number;
  readonly care?: boolean;
}

export interface CatalogMotionPreviewClip {
  readonly id: string;
  readonly label: string;
  readonly group?: "idle" | "movement" | "actions" | "tricks";
  readonly url: string;
}

export type CatalogPetRarity = "common" | "rare" | "epic" | "legendary";

export type CatalogUnlockRule =
  | { readonly kind: "fetch_count"; readonly target: number }
  | { readonly kind: "pet_choice_vote"; readonly roundId?: string }
  | { readonly kind: "challenge_won"; readonly challengeSlug?: string }
  | { readonly kind: "limited_claim"; readonly startsAt?: string; readonly endsAt: string }
  | { readonly kind: "credit_unlock"; readonly credits: number };

export interface CatalogMotionOutfitMeta {
  readonly id: string;
  readonly rarity?: CatalogPetRarity;
  readonly edition?: string;
  readonly unlock?: CatalogUnlockRule;
}

export interface CatalogPetV2 {
  readonly id: string;
  readonly displayName: string;
  readonly description: string;
  readonly preview: string;
  readonly zip: string;
  readonly spritesheet?: string;
  readonly previewClip?: string;
  readonly previewClips?: readonly CatalogMotionPreviewClip[];
  readonly format?: "classic" | "motion";
  readonly previewFormat?: "image" | "atlas";
  readonly is3d?: boolean;
  readonly isPixel?: boolean;
  readonly previewWidth?: number;
  readonly previewHeight?: number;
  readonly motionCapabilities?: CatalogMotionCapabilities;
  readonly rarity?: CatalogPetRarity;
  readonly edition?: string;
  readonly unlock?: CatalogUnlockRule;
  readonly outfits?: readonly CatalogMotionOutfitMeta[];
  readonly category?: "western" | "asian";
  readonly subcategory?: string;
  readonly original?: boolean;
  readonly featured?: boolean;
  readonly author?: string;
  readonly spriteVersionNumber?: 2;
  readonly wardrobeZip?: string;
  readonly minOpenPetsVersion?: string;
  readonly revision?: number;
  readonly zipSha256?: string;
  readonly wardrobeZipSha256?: string;
  readonly zipBytes?: number;
  readonly wardrobeZipBytes?: number;
  readonly createdAt?: string;
}

/**
 * Optional package fields shared by v2/v3/motion pet entries. Old apps drop
 * unknown fields, so all are safe to add to any entry.
 * - `wardrobeZip`: the full package including `outfits/`; `zip` stays the
 *   outfit-free base package that every app version can install.
 * - `minOpenPetsVersion`: the oldest app that can install this pet at all.
 * - `revision`: optional monotonic positive integer incremented on package updates.
 * - `zipSha256` / `wardrobeZipSha256`: optional lowercase 64-hex SHA-256 digests.
 * - `zipBytes` / `wardrobeZipBytes`: optional compressed archive sizes in bytes.
 * - `createdAt`: optional ISO-8601 publication timestamp.
 */
export interface CatalogPetPackageMeta {
  readonly wardrobeZip?: string;
  readonly minOpenPetsVersion?: string;
  readonly revision?: number;
  readonly zipSha256?: string;
  readonly wardrobeZipSha256?: string;
  readonly zipBytes?: number;
  readonly wardrobeZipBytes?: number;
  readonly createdAt?: string;
}

/**
 * Versioned Motion pet catalog served separately from `catalog.v3.json` so
 * pre-v5 desktop releases never attempt to download or install Motion packages.
 */
export interface CatalogMotionV1 {
  readonly version: 1;
  readonly generatedAt: string;
  readonly pets: readonly CatalogMotionPetV1[];
}

export interface CatalogMotionPetV1 {
  readonly id: string;
  readonly displayName: string;
  readonly description: string;
  readonly thumbnail: string;
  readonly previewClip?: string;
  readonly previewClips?: readonly CatalogMotionPreviewClip[];
  /** Drawn live from a 3D model. Apps from before 3D pets ignore this and go by `minOpenPetsVersion`. */
  readonly is3d?: boolean;
  /** Drawn as pixel art. Older apps ignore this and list the pet under Motion. */
  readonly isPixel?: boolean;
  readonly previewWidth?: number;
  readonly previewHeight?: number;
  readonly zip: string;
  readonly zipBytes: number;
  readonly minOpenPetsVersion?: string;
  readonly revision?: number;
  readonly zipSha256?: string;
  readonly original?: boolean;
  readonly featured?: boolean;
  readonly author?: string;
  readonly createdAt?: string;
  readonly capabilities?: CatalogMotionCapabilities;
  readonly rarity?: CatalogPetRarity;
  readonly edition?: string;
  readonly unlock?: CatalogUnlockRule;
  readonly outfits?: readonly CatalogMotionOutfitMeta[];
}

export interface CatalogV3Index {
  readonly version: 3;
  readonly generatedAt: string;
  readonly total: number;
  readonly pageSize: number;
  readonly search: string;
  readonly filters: {
    readonly categories: readonly CatalogV3Category[];
    readonly originalsCount?: number;
    readonly featuredCount?: number;
  };
  readonly pages: readonly string[];
}

export interface CatalogV3Category {
  readonly id: "western" | "asian";
  readonly label: string;
  readonly count: number;
}

export interface CatalogV3Page {
  readonly version: 3;
  readonly page: number;
  readonly pageSize: number;
  readonly pets: readonly CatalogPetV3[];
}

export interface CatalogV3SearchIndex {
  readonly version: 3;
  readonly generatedAt: string;
  readonly total: number;
  readonly pageSize: number;
  readonly pages: readonly string[];
}

export interface CatalogV3SearchPage {
  readonly version: 3;
  readonly page: number;
  readonly pageSize: number;
  readonly pets: readonly CatalogV3SearchPet[];
}

export interface CatalogV3SearchPet {
  readonly id: string;
  readonly displayName: string;
  readonly searchText: string;
  readonly category: "western" | "asian";
  readonly catalogPage: number;
  readonly original?: boolean;
  readonly featured?: boolean;
  readonly author?: string;
  readonly spriteVersionNumber?: 2;
}

export interface CatalogPetV3 extends CatalogPetPackageMeta {
  readonly id: string;
  readonly displayName: string;
  readonly description: string;
  readonly thumbnail: string;
  readonly spritesheet: string;
  readonly zip: string;
  readonly category: "western" | "asian";
  readonly subcategory?: string;
  readonly original?: boolean;
  readonly featured?: boolean;
  readonly author?: string;
  readonly spriteVersionNumber?: 2;
}

export function validateCatalogV2(value: unknown): CatalogV2 {
  if (!isRecord(value)) throw new Error("Catalog must be an object.");
  if (value.version !== 2) throw new Error("Catalog version must be 2.");
  if (typeof value.generatedAt !== "string" || Number.isNaN(Date.parse(value.generatedAt))) throw new Error("Catalog generatedAt must be a valid date string.");
  if (!Array.isArray(value.pets)) throw new Error("Catalog pets must be an array.");
  if (value.pets.length > 1000) throw new Error("Catalog has too many pets.");

  const ids = new Set<string>();
  const pets = value.pets.map((pet) => validateCatalogPet(pet, ids));

  return {
    version: 2,
    generatedAt: value.generatedAt,
    pets,
  };
}

/**
 * Normalize the publisher's explicit V1 marker at the remote catalog boundary.
 * Local catalog validation remains strict: the V1 behavior is represented by
 * omitting spriteVersionNumber internally.
 */
export function normalizeRemoteCatalogSpriteVersionOne(value: unknown): unknown {
  if (!isRecord(value) || !Array.isArray(value.pets)) return value;

  return {
    ...value,
    pets: value.pets.map((pet) => {
      if (!isRecord(pet) || pet.spriteVersionNumber !== 1) return pet;
      const { spriteVersionNumber: _spriteVersionNumber, ...normalizedPet } = pet;
      return normalizedPet;
    }),
  };
}

export function validateCatalogV3Index(value: unknown): CatalogV3Index {
  if (!isRecord(value)) throw new Error("Catalog v3 index must be an object.");
  if (value.version !== 3) throw new Error("Catalog v3 index version must be 3.");
  if (typeof value.generatedAt !== "string" || Number.isNaN(Date.parse(value.generatedAt))) throw new Error("Catalog v3 generatedAt must be a valid date string.");
  const total = validateInteger(value.total, "Catalog v3 total", 0, 10_000);
  const pageSize = validateInteger(value.pageSize, "Catalog v3 pageSize", 1, 500);
  const search = validateCatalogUrl(value.search, "catalog");
  if (!isRecord(value.filters) || !Array.isArray(value.filters.categories)) throw new Error("Catalog v3 filters are invalid.");
  const categories = value.filters.categories.map(validateCatalogV3Category);
  if (!Array.isArray(value.pages)) throw new Error("Catalog v3 pages must be an array.");
  const expectedPages = Math.ceil(total / pageSize);
  if (value.pages.length !== expectedPages) throw new Error("Catalog v3 page count does not match total.");
  const pages = value.pages.map((page) => validateCatalogUrl(page, "catalog"));

  return {
    version: 3,
    generatedAt: value.generatedAt,
    total,
    pageSize,
    search,
    filters: {
      categories,
      ...(value.filters.originalsCount === undefined ? {} : { originalsCount: validateCount(value.filters.originalsCount) }),
      ...(value.filters.featuredCount === undefined ? {} : { featuredCount: validateCount(value.filters.featuredCount) }),
    },
    pages,
  };
}

export function validateCatalogV3Page(value: unknown, expectedPage: number): CatalogV3Page {
  if (!isRecord(value)) throw new Error("Catalog v3 page must be an object.");
  if (value.version !== 3) throw new Error("Catalog v3 page version must be 3.");
  if (value.page !== expectedPage) throw new Error("Catalog v3 page index mismatch.");
  const pageSize = validateInteger(value.pageSize, "Catalog v3 pageSize", 1, 500);
  if (!Array.isArray(value.pets)) throw new Error("Catalog v3 pets must be an array.");
  if (value.pets.length > pageSize) throw new Error("Catalog v3 page has too many pets.");
  const ids = new Set<string>();
  const pets = value.pets.map((pet) => validateCatalogV3Pet(pet, ids));

  return {
    version: 3,
    page: expectedPage,
    pageSize,
    pets,
  };
}

export function validateCatalogV3SearchIndex(value: unknown): CatalogV3SearchIndex {
  if (!isRecord(value)) throw new Error("Catalog v3 search index must be an object.");
  if (value.version !== 3) throw new Error("Catalog v3 search index version must be 3.");
  if (typeof value.generatedAt !== "string" || Number.isNaN(Date.parse(value.generatedAt))) throw new Error("Catalog v3 search generatedAt must be a valid date string.");
  const total = validateInteger(value.total, "Catalog v3 search total", 0, 10_000);
  const pageSize = validateInteger(value.pageSize, "Catalog v3 search pageSize", 1, 1000);
  if (!Array.isArray(value.pages)) throw new Error("Catalog v3 search pages must be an array.");
  const expectedPages = Math.ceil(total / pageSize);
  if (value.pages.length !== expectedPages) throw new Error("Catalog v3 search page count does not match total.");
  return {
    version: 3,
    generatedAt: value.generatedAt,
    total,
    pageSize,
    pages: value.pages.map((page) => validateCatalogUrl(page, "catalog")),
  };
}

export function validateCatalogV3SearchPage(value: unknown, expectedPage: number, catalogPageCount: number): CatalogV3SearchPage {
  if (!isRecord(value)) throw new Error("Catalog v3 search page must be an object.");
  if (value.version !== 3) throw new Error("Catalog v3 search page version must be 3.");
  if (value.page !== expectedPage) throw new Error("Catalog v3 search page index mismatch.");
  const pageSize = validateInteger(value.pageSize, "Catalog v3 search pageSize", 1, 1000);
  if (!Array.isArray(value.pets)) throw new Error("Catalog v3 search pets must be an array.");
  if (value.pets.length > pageSize) throw new Error("Catalog v3 search page has too many pets.");
  return {
    version: 3,
    page: expectedPage,
    pageSize,
    pets: value.pets.map((pet) => validateCatalogV3SearchPet(pet, catalogPageCount)),
  };
}

function validateCatalogPet(value: unknown, ids: Set<string>): CatalogPetV2 {
  if (!isRecord(value)) throw new Error("Catalog pet must be an object.");
  const id = validateId(value.id);

  if (ids.has(id)) throw new Error(`Duplicate catalog pet id: ${id}`);
  ids.add(id);

  return {
    id,
    displayName: validateString(value.displayName, "displayName", 120),
    description: validateString(value.description, "description", 500),
    preview: validateCatalogUrl(value.preview, "preview"),
    zip: validateCatalogUrl(value.zip, "zip"),
    ...(value.spriteVersionNumber === undefined ? {} : { spriteVersionNumber: validateSpriteVersionNumber(value.spriteVersionNumber) }),
    ...validatePetPackageMeta(value),
  };
}

function validateCatalogV3Pet(value: unknown, ids: Set<string>): CatalogPetV3 {
  if (!isRecord(value)) throw new Error("Catalog v3 pet must be an object.");
  const id = validateId(value.id);
  if (ids.has(id)) throw new Error(`Duplicate catalog v3 pet id on page: ${id}`);
  ids.add(id);
  const category = validateCategory(value.category);
  const entry: CatalogPetV3 = {
    id,
    displayName: validateString(value.displayName, "displayName", 120),
    description: validateString(value.description, "description", 500),
    thumbnail: validateCatalogUrl(value.thumbnail, "preview"),
    spritesheet: validateCatalogUrl(value.spritesheet, "preview"),
    zip: validateCatalogUrl(value.zip, "zip"),
    category,
    ...(value.spriteVersionNumber === undefined ? {} : { spriteVersionNumber: validateSpriteVersionNumber(value.spriteVersionNumber) }),
    ...validatePetPackageMeta(value),
  };
  const withSubcategory = value.subcategory === undefined ? entry : { ...entry, subcategory: validateString(value.subcategory, "subcategory", 80) };
  return withCatalogMeta(withSubcategory, value);
}

function validateCatalogV3Category(value: unknown): CatalogV3Category {
  if (!isRecord(value)) throw new Error("Catalog v3 category must be an object.");
  return {
    id: validateCategory(value.id),
    label: validateString(value.label, "category label", 40),
    count: validateCount(value.count),
  };
}

function validateCatalogV3SearchPet(value: unknown, catalogPageCount: number): CatalogV3SearchPet {
  if (!isRecord(value)) throw new Error("Catalog v3 search pet must be an object.");
  const catalogPage = validateInteger(value.catalogPage, "Catalog v3 search catalogPage", 0, Math.max(0, catalogPageCount - 1));
  return withCatalogMeta({
    id: validateId(value.id),
    displayName: validateString(value.displayName, "displayName", 120),
    searchText: validateString(value.searchText, "searchText", 400),
    category: validateCategory(value.category),
    catalogPage,
    ...(value.spriteVersionNumber === undefined ? {} : { spriteVersionNumber: validateSpriteVersionNumber(value.spriteVersionNumber) }),
  }, value);
}

export function validateCatalogMotionV1(value: unknown): CatalogMotionV1 {
  if (!isRecord(value)) throw new Error("Motion catalog must be an object.");
  if (value.version !== 1) throw new Error("Motion catalog version must be 1.");
  if (typeof value.generatedAt !== "string" || Number.isNaN(Date.parse(value.generatedAt))) {
    throw new Error("Motion catalog generatedAt must be a valid date string.");
  }
  if (!Array.isArray(value.pets)) throw new Error("Motion catalog pets must be an array.");
  if (value.pets.length > 500) throw new Error("Motion catalog has too many pets.");

  const ids = new Set<string>();
  const pets = value.pets.map((pet) => validateCatalogMotionPet(pet, ids));
  return {
    version: 1,
    generatedAt: value.generatedAt,
    pets,
  };
}

function validateCatalogMotionPet(value: unknown, ids: Set<string>): CatalogMotionPetV1 {
  if (!isRecord(value)) throw new Error("Motion catalog pet must be an object.");
  const id = validateId(value.id);
  if (ids.has(id)) throw new Error(`Duplicate motion catalog pet id: ${id}`);
  ids.add(id);

  const previewWidth = value.previewWidth === undefined
    ? undefined
    : validateInteger(value.previewWidth, "Motion catalog previewWidth", 16, 4096);
  const previewHeight = value.previewHeight === undefined
    ? undefined
    : validateInteger(value.previewHeight, "Motion catalog previewHeight", 16, 4096);

  return withCatalogMeta(
    {
      id,
      displayName: validateString(value.displayName, "displayName", 120),
      description: validateString(value.description, "description", 500),
      thumbnail: validateCatalogUrl(value.thumbnail, "preview"),
      ...(value.previewClip === undefined ? {} : { previewClip: validateCatalogUrl(value.previewClip, "preview") }),
      ...(value.previewClips === undefined ? {} : { previewClips: validateMotionPreviewClips(value.previewClips) }),
      ...(value.is3d === undefined ? {} : { is3d: validateBoolean(value.is3d, "is3d") }),
      ...(value.isPixel === undefined ? {} : { isPixel: validateBoolean(value.isPixel, "isPixel") }),
      ...(previewWidth === undefined ? {} : { previewWidth }),
      ...(previewHeight === undefined ? {} : { previewHeight }),
      zip: validateCatalogUrl(value.zip, "zip"),
      zipBytes: validateZipBytes(value.zipBytes, "zipBytes"),
      ...(value.minOpenPetsVersion === undefined ? {} : { minOpenPetsVersion: validateMinOpenPetsVersion(value.minOpenPetsVersion) }),
      ...(value.revision === undefined ? {} : { revision: validateRevision(value.revision) }),
      ...(value.zipSha256 === undefined ? {} : { zipSha256: validateSha256(value.zipSha256, "zipSha256") }),
      ...(value.createdAt === undefined ? {} : { createdAt: validateIsoDate(value.createdAt, "createdAt") }),
      ...(value.capabilities === undefined ? {} : { capabilities: validateMotionCapabilities(value.capabilities) }),
      ...(value.rarity === undefined ? {} : { rarity: validateCatalogPetRarity(value.rarity) }),
      ...(value.edition === undefined ? {} : { edition: validateEdition(value.edition) }),
      ...(value.unlock === undefined ? {} : { unlock: validateCatalogUnlockRule(value.unlock, "unlock") }),
      ...(value.outfits === undefined ? {} : { outfits: validateMotionOutfitMetaList(value.outfits) }),
    },
    value,
  );
}

const validCatalogPetRarities: ReadonlySet<string> = new Set<CatalogPetRarity>([
  "common",
  "rare",
  "epic",
  "legendary",
]);

function validateCatalogPetRarity(value: unknown): CatalogPetRarity {
  if (typeof value === "string" && validCatalogPetRarities.has(value)) {
    return value as CatalogPetRarity;
  }
  throw new Error(`Invalid catalog pet rarity: ${String(value)}`);
}

function validateEdition(value: unknown): string {
  const raw = validateString(value, "edition", 40).trim();
  if (raw.length === 0) {
    throw new Error("Catalog pet edition must be a non-empty string.");
  }
  if (/[\u0000-\u001f\u007f]/.test(raw)) {
    throw new Error("Catalog pet edition contains invalid control characters.");
  }
  return raw;
}

function validateUnlockSlug(value: unknown, field: string): string {
  if (typeof value !== "string" || !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(value)) {
    throw new Error(`Catalog pet ${field} is invalid.`);
  }
  return value;
}

function validateCatalogUnlockRule(value: unknown, field: string): CatalogUnlockRule {
  if (!isRecord(value)) {
    throw new Error(`Catalog pet ${field} must be an object.`);
  }
  const kind = value.kind;
  if (kind === "fetch_count") {
    const target = validateInteger(value.target, `Catalog pet ${field}.target`, 1, 1000);
    return { kind: "fetch_count", target };
  }
  if (kind === "pet_choice_vote") {
    const roundId = value.roundId === undefined ? undefined : validateUnlockSlug(value.roundId, `${field}.roundId`);
    return {
      kind: "pet_choice_vote",
      ...(roundId === undefined ? {} : { roundId }),
    };
  }
  if (kind === "challenge_won") {
    const challengeSlug = value.challengeSlug === undefined
      ? undefined
      : validateUnlockSlug(value.challengeSlug, `${field}.challengeSlug`);
    return {
      kind: "challenge_won",
      ...(challengeSlug === undefined ? {} : { challengeSlug }),
    };
  }
  if (kind === "limited_claim") {
    const startsAt = value.startsAt === undefined
      ? undefined
      : validateTimezoneQualifiedIsoDate(value.startsAt, `${field}.startsAt`);
    const endsAt = validateTimezoneQualifiedIsoDate(value.endsAt, `${field}.endsAt`);
    if (startsAt !== undefined && Date.parse(startsAt) > Date.parse(endsAt)) {
      throw new Error(`Catalog pet ${field}.startsAt must be on or before endsAt.`);
    }
    return {
      kind: "limited_claim",
      ...(startsAt === undefined ? {} : { startsAt }),
      endsAt,
    };
  }
  if (kind === "credit_unlock") {
    const extraKeys = Object.keys(value).filter((key) => key !== "kind" && key !== "credits");
    if (extraKeys.length > 0) {
      throw new Error(`Catalog pet ${field} contains unexpected fields: ${extraKeys.join(", ")}.`);
    }
    const credits = validateInteger(value.credits, `Catalog pet ${field}.credits`, 1, 10000);
    return { kind: "credit_unlock", credits };
  }
  throw new Error(`Invalid catalog pet ${field} kind: ${String(kind)}`);
}

const isoTimestampWithTimezone = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

function validateTimezoneQualifiedIsoDate(value: unknown, field: string): string {
  if (
    typeof value !== "string"
    || value.length > 64
    || !isoTimestampWithTimezone.test(value)
    || Number.isNaN(Date.parse(value))
  ) {
    throw new Error(`Catalog pet ${field} must be an ISO-8601 timestamp with an explicit timezone.`);
  }
  return value;
}

function validateMotionOutfitId(value: unknown): string {
  if (!isSafeOutfitId(value)) {
    throw new Error(`Invalid motion catalog outfit id: ${String(value)}`);
  }
  if (value === automaticOutfitChoice) {
    throw new Error(`Motion catalog outfit id '${automaticOutfitChoice}' is reserved.`);
  }
  return value;
}

function validateMotionOutfitMetaList(value: unknown): readonly CatalogMotionOutfitMeta[] {
  if (!Array.isArray(value) || value.length > maxPetOutfits + 1) {
    throw new Error(`Motion catalog outfits must be an array of at most ${maxPetOutfits} named outfits plus default.`);
  }
  const seen = new Set<string>();
  let namedCount = 0;
  return value.map((item) => {
    if (!isRecord(item)) {
      throw new Error("Motion catalog outfit metadata must be an object.");
    }
    const id = validateMotionOutfitId(item.id);
    if (seen.has(id)) {
      throw new Error(`Duplicate motion catalog outfit id: ${id}`);
    }
    seen.add(id);
    if (id === defaultOutfitId) {
      if (item.unlock !== undefined) {
        throw new Error("The default outfit cannot declare an unlock rule.");
      }
    } else {
      namedCount += 1;
      if (namedCount > maxPetOutfits) {
        throw new Error(`Motion catalog outfits can declare at most ${maxPetOutfits} named outfits.`);
      }
    }
    return {
      id,
      ...(item.rarity === undefined ? {} : { rarity: validateCatalogPetRarity(item.rarity) }),
      ...(item.edition === undefined ? {} : { edition: validateEdition(item.edition) }),
      ...(item.unlock === undefined ? {} : { unlock: validateCatalogUnlockRule(item.unlock, `outfits[${id}].unlock`) }),
    };
  });
}

function validateMotionCapabilities(value: unknown): CatalogMotionCapabilities {
  if (!isRecord(value)) throw new Error("Motion catalog capabilities must be an object.");
  return {
    ...(value.outfitsCount === undefined ? {} : { outfitsCount: validateInteger(value.outfitsCount, "outfitsCount", 0, 100) }),
    ...(value.fetch === undefined ? {} : { fetch: validateBoolean(value.fetch, "capabilities.fetch") }),
    ...(value.tricksCount === undefined ? {} : { tricksCount: validateInteger(value.tricksCount, "tricksCount", 0, 100) }),
    ...(value.care === undefined ? {} : { care: validateBoolean(value.care, "capabilities.care") }),
  };
}

function validateMotionPreviewClips(value: unknown): readonly CatalogMotionPreviewClip[] {
  if (!Array.isArray(value) || value.length > 24) {
    throw new Error("Motion catalog previewClips must be an array of at most 24 items.");
  }
  const seen = new Set<string>();
  return value.map((item) => {
    if (!isRecord(item)) throw new Error("Motion catalog previewClip entry must be an object.");
    const id = validateId(item.id);
    if (seen.has(id)) throw new Error(`Duplicate motion catalog previewClip id: ${id}`);
    seen.add(id);
    const label = validateString(item.label, "previewClip label", 80);
    const url = validateCatalogUrl(item.url, "preview");
    const group = item.group === undefined ? undefined : validateMotionPreviewGroup(item.group);
    return {
      id,
      label,
      url,
      ...(group === undefined ? {} : { group }),
    };
  });
}

function validateMotionPreviewGroup(value: unknown): "idle" | "movement" | "actions" | "tricks" {
  if (value === "idle" || value === "movement" || value === "actions" || value === "tricks") {
    return value;
  }
  throw new Error(`Invalid motion preview clip group: ${String(value)}`);
}

export function toMotionCatalogPetCompat(pet: CatalogMotionPetV1): CatalogPetV2 {
  return {
    id: pet.id,
    displayName: pet.displayName,
    description: pet.description,
    preview: pet.thumbnail,
    ...(pet.previewClip === undefined ? {} : { previewClip: pet.previewClip }),
    ...(pet.previewClips === undefined ? {} : { previewClips: pet.previewClips }),
    format: "motion",
    previewFormat: "image",
    ...(pet.is3d === undefined ? {} : { is3d: pet.is3d }),
    ...(pet.isPixel === undefined ? {} : { isPixel: pet.isPixel }),
    ...(pet.previewWidth === undefined ? {} : { previewWidth: pet.previewWidth }),
    ...(pet.previewHeight === undefined ? {} : { previewHeight: pet.previewHeight }),
    ...(pet.capabilities === undefined ? {} : { motionCapabilities: pet.capabilities }),
    ...(pet.rarity === undefined ? {} : { rarity: pet.rarity }),
    ...(pet.edition === undefined ? {} : { edition: pet.edition }),
    ...(pet.unlock === undefined ? {} : { unlock: pet.unlock }),
    ...(pet.outfits === undefined ? {} : { outfits: pet.outfits }),
    zip: pet.zip,
    zipBytes: pet.zipBytes,
    ...(pet.original === undefined ? {} : { original: pet.original }),
    ...(pet.featured === undefined ? {} : { featured: pet.featured }),
    ...(pet.author === undefined ? {} : { author: pet.author }),
    ...(pet.minOpenPetsVersion === undefined ? {} : { minOpenPetsVersion: pet.minOpenPetsVersion }),
    ...(pet.revision === undefined ? {} : { revision: pet.revision }),
    ...(pet.zipSha256 === undefined ? {} : { zipSha256: pet.zipSha256 }),
    ...(pet.createdAt === undefined ? {} : { createdAt: pet.createdAt }),
  };
}

export function toCatalogPetV2Compat(pet: CatalogPetV3): CatalogPetV2 {
  const entry: CatalogPetV2 = {
    id: pet.id,
    displayName: pet.displayName,
    description: pet.description,
    preview: pet.thumbnail,
    spritesheet: pet.spritesheet,
    zip: pet.zip,
    category: pet.category,
  };
  return {
    ...entry,
    ...(pet.subcategory ? { subcategory: pet.subcategory } : {}),
    ...(pet.original === undefined ? {} : { original: pet.original }),
    ...(pet.featured === undefined ? {} : { featured: pet.featured }),
    ...(pet.author === undefined ? {} : { author: pet.author }),
    ...(pet.spriteVersionNumber === undefined ? {} : { spriteVersionNumber: pet.spriteVersionNumber }),
    ...(pet.wardrobeZip === undefined ? {} : { wardrobeZip: pet.wardrobeZip }),
    ...(pet.minOpenPetsVersion === undefined ? {} : { minOpenPetsVersion: pet.minOpenPetsVersion }),
    ...(pet.revision === undefined ? {} : { revision: pet.revision }),
    ...(pet.zipSha256 === undefined ? {} : { zipSha256: pet.zipSha256 }),
    ...(pet.wardrobeZipSha256 === undefined ? {} : { wardrobeZipSha256: pet.wardrobeZipSha256 }),
    ...(pet.zipBytes === undefined ? {} : { zipBytes: pet.zipBytes }),
    ...(pet.wardrobeZipBytes === undefined ? {} : { wardrobeZipBytes: pet.wardrobeZipBytes }),
    ...(pet.createdAt === undefined ? {} : { createdAt: pet.createdAt }),
  };
}

function validatePetPackageMeta(value: Record<string, unknown>): CatalogPetPackageMeta {
  return {
    ...(value.wardrobeZip === undefined ? {} : { wardrobeZip: validateCatalogUrl(value.wardrobeZip, "zip") }),
    ...(value.minOpenPetsVersion === undefined ? {} : { minOpenPetsVersion: validateMinOpenPetsVersion(value.minOpenPetsVersion) }),
    ...(value.revision === undefined ? {} : { revision: validateRevision(value.revision) }),
    ...(value.zipSha256 === undefined ? {} : { zipSha256: validateSha256(value.zipSha256, "zipSha256") }),
    ...(value.wardrobeZipSha256 === undefined ? {} : { wardrobeZipSha256: validateSha256(value.wardrobeZipSha256, "wardrobeZipSha256") }),
    ...(value.zipBytes === undefined ? {} : { zipBytes: validateZipBytes(value.zipBytes, "zipBytes") }),
    ...(value.wardrobeZipBytes === undefined ? {} : { wardrobeZipBytes: validateZipBytes(value.wardrobeZipBytes, "wardrobeZipBytes") }),
    ...(value.createdAt === undefined ? {} : { createdAt: validateIsoDate(value.createdAt, "createdAt") }),
  };
}

const maxCatalogZipBytes = 1024 * 1024 * 1024;

function validateZipBytes(value: unknown, field: "zipBytes" | "wardrobeZipBytes"): number {
  return validateInteger(value, `Catalog pet ${field}`, 1, maxCatalogZipBytes);
}

function validateIsoDate(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length > 64 || Number.isNaN(Date.parse(value))) {
    throw new Error(`Catalog pet ${field} must be a valid date string.`);
  }
  return value;
}

function validateMinOpenPetsVersion(value: unknown): string {
  if (typeof value !== "string" || !/^\d+\.\d+\.\d+$/.test(value)) throw new Error("Catalog pet minOpenPetsVersion must be MAJOR.MINOR.PATCH.");
  return value;
}

function validateRevision(value: unknown): number {
  return validateInteger(value, "Catalog pet revision", 1, 1_000_000_000);
}

function validateSha256(value: unknown, field: "zipSha256" | "wardrobeZipSha256"): string {
  if (typeof value !== "string" || !/^[0-9a-f]{64}$/.test(value)) {
    throw new Error(`Catalog pet ${field} must be a lowercase 64-character hex SHA-256 digest.`);
  }
  return value;
}

function withCatalogMeta<T extends object>(entry: T, value: Record<string, unknown>): T & { readonly original?: boolean; readonly featured?: boolean; readonly author?: string } {
  return {
    ...entry,
    ...(value.original === undefined ? {} : { original: validateBoolean(value.original, "original") }),
    ...(value.featured === undefined ? {} : { featured: validateBoolean(value.featured, "featured") }),
    ...(value.author === undefined ? {} : { author: validateString(value.author, "author", 80) }),
  };
}

function validateBoolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") throw new Error(`Catalog pet ${field} must be a boolean.`);
  return value;
}

function validateSpriteVersionNumber(value: unknown): 2 {
  if (value !== 2) throw new Error("Catalog pet spriteVersionNumber must be 2 when provided.");
  return 2;
}

function validateCategory(value: unknown): "western" | "asian" {
  if (value === "western" || value === "asian") return value;
  throw new Error(`Invalid catalog category: ${String(value)}`);
}

function validateCount(value: unknown): number {
  return validateInteger(value, "Catalog category count", 0, 10_000);
}

function validateInteger(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) throw new Error(`${field} is invalid.`);
  return value;
}

function validateId(value: unknown): string {
  if (typeof value !== "string") throw new Error("Catalog pet id must be a string.");
  if (value === "builtin") throw new Error("Catalog pet id 'builtin' is reserved.");
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(value)) throw new Error(`Invalid catalog pet id: ${value}`);
  return value;
}

function validateString(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== "string") throw new Error(`Catalog pet ${field} must be a string.`);
  if (value.length > maxLength) throw new Error(`Catalog pet ${field} is too long.`);
  return value;
}

function validateCatalogUrl(value: unknown, field: "preview" | "zip" | "catalog"): string {
  const raw = validateString(value, field, 2048);
  const url = new URL(raw);

  if (url.protocol !== "https:") throw new Error(`${field} URL must use https.`);
  if (url.username || url.password) throw new Error(`${field} URL cannot include credentials.`);
  if (url.port) throw new Error(`${field} URL cannot include a custom port.`);

  if (field === "preview") {
    if (url.hostname !== "openpets.dev" || !url.pathname.startsWith("/pets/")) throw new Error("Preview URL host/path is not allowed.");
  } else if (field === "catalog") {
    if (url.hostname !== "openpets.dev" || !url.pathname.startsWith("/pets/catalog.v3/")) throw new Error("Catalog URL host/path is not allowed.");
  } else if (url.hostname !== "zip.openpets.dev" || !url.pathname.startsWith("/pets/")) {
    throw new Error("Zip URL host/path is not allowed.");
  }

  return url.toString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
