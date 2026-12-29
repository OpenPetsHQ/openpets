import type {
  CatalogMotionOutfitMeta,
  CatalogPetRarity,
  CatalogPetV2,
} from "@open-pets/pet-format/catalog-validation";
import {
  emptyMotionLocalProgress,
  emptyMotionStudioProgress,
  evaluateMotionUnlock,
  motionOutfitUnlockKey,
  motionPetUnlockKey,
  parseMotionUnlockTargetKey,
  type MotionLocalProgress,
  type MotionStudioProgress,
  type MotionUnlockState,
} from "@open-pets/pet-format/motion-unlocks";
import { defaultOutfitId } from "@open-pets/pet-format/wardrobe";

import type { CachedMotionCatalogMeta, InstalledPetState, PersistedMotionUnlockedRecord } from "../state/app-state-types.js";
import { debug, warn } from "../shared/logger.js";
import type { StudioCreditsSummary } from "./studio-billing-contract.js";
import type { StudioClient } from "./studio-client.js";
import type { StudioMotionUnlocksSnapshot, StudioResult } from "./studio-contract.js";
import type { StudioSessionStore } from "./studio-session.js";

const studioUnlocksCacheTtlMs = 5 * 60 * 1000;

export interface MotionUnlockNotification {
  readonly targetKey: string;
  readonly kind: "pet" | "outfit";
  readonly petId: string;
  readonly outfitId?: string;
  readonly displayName: string;
  readonly rarity?: CatalogPetRarity;
  readonly edition?: string;
}

export interface MotionUnlocksUiSnapshot {
  readonly localProgress: MotionLocalProgress;
  readonly studioProgress: MotionStudioProgress;
  readonly targets: Readonly<Record<string, MotionUnlockState>>;
  readonly newlyUnlocked: readonly MotionUnlockNotification[];
}

export interface MotionOutfitDisplayMeta {
  readonly rarity?: CatalogPetRarity;
  readonly edition?: string;
  readonly unlockState?: MotionUnlockState;
}

export interface MotionUnlocksServiceDependencies {
  readonly getMotionCatalog: () => Promise<readonly CatalogPetV2[]>;
  readonly getInstalledPets: () => readonly InstalledPetState[];
  readonly getMotionLocalProgress: (activeAccountId?: string | null) => MotionLocalProgress;
  readonly incrementMotionFetchRounds: () => void;
  readonly recordUnlockedMotionRecords: (records: readonly PersistedMotionUnlockedRecord[]) => void;
  readonly getInstalledPetCatalogMeta: (petId: string) => CachedMotionCatalogMeta | undefined;
  readonly setInstalledPetCatalogMeta: (petId: string, meta: CachedMotionCatalogMeta | undefined) => void;
  readonly getStudioSession: () => StudioSessionStore | null;
  readonly getStudioClient: () => StudioClient | null;
  readonly celebrateActiveCompanion?: () => void;
  readonly now?: () => number;
}

export interface MotionUnlockPurchaseOutcome {
  readonly snapshot: MotionUnlocksUiSnapshot;
  readonly credits: StudioCreditsSummary;
  readonly alreadyOwned: boolean;
}

export interface MotionUnlocksService {
  warmUp(): Promise<void>;
  getSnapshot(options?: { readonly refreshStudio?: boolean }): Promise<MotionUnlocksUiSnapshot>;
  claimUnlock(targetKey: string): Promise<StudioResult<MotionUnlocksUiSnapshot>>;
  purchaseUnlock(targetKey: string): Promise<StudioResult<MotionUnlockPurchaseOutcome>>;
  assertMotionPetUnlocked(catalogPet: CatalogPetV2): Promise<void>;
  syncCatalogPet(catalogPet: CatalogPetV2): void;
  recordFetchRoundCompleted(): Promise<MotionUnlocksUiSnapshot>;
  onStudioSessionChanged(): void;
  refreshAfterStudioActivity(): Promise<void>;
  isOutfitUnlocked(petId: string, outfitId: string): boolean;
  getOutfitDisplayMeta(petId: string, outfitId: string): MotionOutfitDisplayMeta;
  subscribe(listener: (event: MotionUnlocksChangeEvent) => void): () => void;
}

export interface MotionUnlocksChangeEvent {
  readonly affectedInstalledPetIds: readonly string[];
  readonly newlyUnlocked: readonly MotionUnlockNotification[];
}

export function toCachedMotionCatalogMeta(pet: CatalogPetV2): CachedMotionCatalogMeta | undefined {
  if (pet.format !== "motion") return undefined;
  if (pet.rarity === undefined && pet.edition === undefined && (!pet.outfits || pet.outfits.length === 0)) {
    return undefined;
  }
  return {
    ...(pet.rarity ? { rarity: pet.rarity } : {}),
    ...(pet.edition ? { edition: pet.edition } : {}),
    ...(pet.outfits && pet.outfits.length > 0 ? { outfits: pet.outfits } : {}),
  };
}

function isCatalogBackedInstalledPet(pet: InstalledPetState | undefined): boolean {
  if (!pet) return false;
  if (pet.builtIn) return true;
  if (!pet.source) return false;
  return pet.source.kind === undefined || pet.source.kind === "catalog";
}

export function createMotionUnlocksService(
  deps: MotionUnlocksServiceDependencies,
): MotionUnlocksService {
  const now = deps.now ?? Date.now;
  let cachedCatalogPets: readonly CatalogPetV2[] = [];
  let cachedCatalogById = new Map<string, CatalogPetV2>();
  const syncedCatalogOverrides = new Map<string, CatalogPetV2>();
  let cachedStudio: StudioMotionUnlocksSnapshot | null = null;
  let cachedStudioAccountId: string | null = null;
  let cachedStudioFetchedAt = 0;
  let sessionGeneration = 0;
  let fetchGeneration = 0;
  let inFlightStudio: Promise<StudioMotionUnlocksSnapshot | null> | null = null;
  const listeners = new Set<(event: MotionUnlocksChangeEvent) => void>();

  function getActiveAccountId(): string | null {
    const session = deps.getStudioSession();
    if (!session) return null;
    const token = session.getToken();
    if (!token) return null;
    return session.getCachedUser()?.id ?? null;
  }

  function getCurrentStudioProgress(): MotionStudioProgress {
    const session = deps.getStudioSession();
    const token = session?.getToken() ?? null;
    if (!token) {
      return emptyMotionStudioProgress;
    }
    const accountId = session?.getCachedUser()?.id ?? null;
    if (cachedStudio && cachedStudioAccountId === accountId) {
      return cachedStudio;
    }
    return {
      ...emptyMotionStudioProgress,
      signedIn: true,
    };
  }

  function notifyListeners(event: MotionUnlocksChangeEvent): void {
    for (const listener of listeners) {
      try {
        listener(event);
      } catch (error) {
        warn("pet.install", "motion unlock listener failed", { error: String(error) });
      }
    }
  }

  async function loadCatalogBestEffort(): Promise<readonly CatalogPetV2[]> {
    try {
      const pets = await deps.getMotionCatalog();
      const mergedById = new Map<string, CatalogPetV2>();
      for (const pet of pets) {
        const override = syncedCatalogOverrides.get(pet.id);
        if (override) {
          const loadedRevision = pet.revision ?? 0;
          const overrideRevision = override.revision ?? 0;
          if (loadedRevision >= overrideRevision) {
            syncedCatalogOverrides.delete(pet.id);
            mergedById.set(pet.id, pet);
          } else {
            mergedById.set(pet.id, override);
          }
        } else {
          mergedById.set(pet.id, pet);
        }
      }
      for (const [petId, override] of syncedCatalogOverrides) {
        if (!mergedById.has(petId)) {
          mergedById.set(petId, override);
        }
      }
      cachedCatalogById = mergedById;
      cachedCatalogPets = [...mergedById.values()];
      syncInstalledCatalogMetaFromLiveCatalog();
    } catch (error) {
      debug("pet.install", "motion catalog unavailable during unlock check", { error: String(error) });
    }
    return cachedCatalogPets;
  }

  function syncInstalledCatalogMetaFromLiveCatalog(): void {
    const installedPets = deps.getInstalledPets();
    for (const installed of installedPets) {
      if (!isCatalogBackedInstalledPet(installed)) continue;
      const catalogPet = cachedCatalogById.get(installed.id);
      if (!catalogPet) continue;
      const nextMeta = toCachedMotionCatalogMeta(catalogPet);
      const existing = deps.getInstalledPetCatalogMeta(installed.id);
      if (JSON.stringify(existing ?? null) !== JSON.stringify(nextMeta ?? null)) {
        deps.setInstalledPetCatalogMeta(installed.id, nextMeta);
      }
    }
  }

  async function refreshStudioSnapshot(force: boolean): Promise<StudioMotionUnlocksSnapshot | null> {
    const session = deps.getStudioSession();
    const client = deps.getStudioClient();
    const token = session?.getToken() ?? null;
    const accountId = session?.getCachedUser()?.id ?? null;
    if (!token || !client) {
      cachedStudio = null;
      cachedStudioAccountId = null;
      cachedStudioFetchedAt = 0;
      return null;
    }

    const fresh =
      !force
      && cachedStudio !== null
      && cachedStudioAccountId === accountId
      && now() - cachedStudioFetchedAt < studioUnlocksCacheTtlMs;
    if (fresh) {
      return cachedStudio;
    }

    if (!force && inFlightStudio) {
      return await inFlightStudio;
    }

    const capturedFetchGen = fetchGeneration;
    const capturedSessionGen = sessionGeneration;
    const request = client.getMotionUnlocks(token).then((result) => {
      if (
        capturedFetchGen !== fetchGeneration
        || capturedSessionGen !== sessionGeneration
        || deps.getStudioSession()?.getToken() !== token
      ) {
        return cachedStudio;
      }
      if (result.ok) {
        cachedStudio = result.data;
        cachedStudioAccountId = accountId;
        cachedStudioFetchedAt = now();
        return result.data;
      }
      debug("pet.install", "studio motion unlocks fetch failed", {
        kind: result.kind,
        message: result.message,
      });
      return cachedStudio;
    }).finally(() => {
      if (inFlightStudio === request) {
        inFlightStudio = null;
      }
    });

    inFlightStudio = request;
    return await request;
  }

  function buildEvaluationContext(): {
    readonly localProgress: MotionLocalProgress;
    readonly studioProgress: MotionStudioProgress;
    readonly nowMs: number;
    readonly accountId: string | null;
  } {
    const accountId = getActiveAccountId();
    return {
      localProgress: deps.getMotionLocalProgress(accountId),
      studioProgress: getCurrentStudioProgress(),
      nowMs: now(),
      accountId,
    };
  }

  function evaluateAllAndPersistNewUnlocks(): MotionUnlocksUiSnapshot {
    const context = buildEvaluationContext();
    const targets: Record<string, MotionUnlockState> = {};
    const newlyPersisted: PersistedMotionUnlockedRecord[] = [];
    const newlyUnlocked: MotionUnlockNotification[] = [];
    const affectedInstalledPetIds = new Set<string>();
    const installedIds = new Set(deps.getInstalledPets().map((pet) => pet.id));
    const nowIso = new Date(context.nowMs).toISOString();

    const inspectRule = (
      targetKey: string,
      rule: CatalogPetV2["unlock"],
      info: Omit<MotionUnlockNotification, "targetKey">,
    ): void => {
      const state = evaluateMotionUnlock(targetKey, rule, {
        localProgress: context.localProgress,
        studioProgress: context.studioProgress,
        nowMs: context.nowMs,
      });
      targets[targetKey] = state;

      if (rule && state.unlocked && !context.localProgress.unlockedRecords[targetKey]) {
        const unlockedAt = state.provenance?.unlockedAt ?? nowIso;
        const record: PersistedMotionUnlockedRecord = {
          targetKey,
          unlockedAt,
          reason: rule.kind,
          ...(rule.kind !== "fetch_count" && context.accountId ? { accountId: context.accountId } : {}),
        };
        newlyPersisted.push(record);
        newlyUnlocked.push({ targetKey, ...info });
        if (installedIds.has(info.petId)) {
          affectedInstalledPetIds.add(info.petId);
        }
        targets[targetKey] = {
          ...state,
          provenance: {
            targetKey,
            unlockedAt,
            reason: rule.kind,
          },
        };
      }
    };

    for (const pet of cachedCatalogPets) {
      if (pet.format !== "motion") continue;
      inspectRule(motionPetUnlockKey(pet.id), pet.unlock, {
        kind: "pet",
        petId: pet.id,
        displayName: pet.displayName,
        ...(pet.rarity ? { rarity: pet.rarity } : {}),
        ...(pet.edition ? { edition: pet.edition } : {}),
      });
      for (const outfit of pet.outfits ?? []) {
        if (outfit.id === defaultOutfitId) continue;
        inspectRule(motionOutfitUnlockKey(pet.id, outfit.id), outfit.unlock, {
          kind: "outfit",
          petId: pet.id,
          outfitId: outfit.id,
          displayName: pet.displayName,
          ...(outfit.rarity ? { rarity: outfit.rarity } : {}),
          ...(outfit.edition ? { edition: outfit.edition } : {}),
        });
      }
    }

    // Also evaluate cached outfit rules for installed catalog Motion pets when offline.
    for (const installed of deps.getInstalledPets()) {
      if (!isCatalogBackedInstalledPet(installed)) continue;
      const meta = deps.getInstalledPetCatalogMeta(installed.id);
      for (const outfit of meta?.outfits ?? []) {
        if (outfit.id === defaultOutfitId) continue;
        const key = motionOutfitUnlockKey(installed.id, outfit.id);
        if (key in targets) continue;
        inspectRule(key, outfit.unlock, {
          kind: "outfit",
          petId: installed.id,
          outfitId: outfit.id,
          displayName: installed.displayName,
          ...(outfit.rarity ? { rarity: outfit.rarity } : {}),
          ...(outfit.edition ? { edition: outfit.edition } : {}),
        });
      }
    }

    if (newlyPersisted.length > 0) {
      deps.recordUnlockedMotionRecords(newlyPersisted);
      try {
        deps.celebrateActiveCompanion?.();
      } catch (error) {
        debug("pet.install", "unlock celebration skipped", { error: String(error) });
      }
      notifyListeners({
        affectedInstalledPetIds: [...affectedInstalledPetIds],
        newlyUnlocked,
      });
    }

    const updatedLocal = deps.getMotionLocalProgress(context.accountId);
    return {
      localProgress: updatedLocal,
      studioProgress: context.studioProgress,
      targets,
      newlyUnlocked,
    };
  }

  function resolveOutfitCatalogMeta(petId: string, outfitId: string): CatalogMotionOutfitMeta | undefined {
    const installed = deps.getInstalledPets().find((pet) => pet.id === petId);
    if (!isCatalogBackedInstalledPet(installed)) {
      return undefined;
    }
    const livePet = cachedCatalogById.get(petId);
    const liveOutfit = livePet?.outfits?.find((outfit) => outfit.id === outfitId);
    if (liveOutfit) return liveOutfit;
    const cachedMeta = deps.getInstalledPetCatalogMeta(petId);
    return cachedMeta?.outfits?.find((outfit) => outfit.id === outfitId);
  }

  return {
    async warmUp() {
      await Promise.all([
        loadCatalogBestEffort(),
        refreshStudioSnapshot(false),
      ]);
      const snapshot = evaluateAllAndPersistNewUnlocks();
      const installedMotionPetIds = deps.getInstalledPets()
        .filter((pet) => isCatalogBackedInstalledPet(pet))
        .map((pet) => pet.id);
      if (snapshot.newlyUnlocked.length === 0 && installedMotionPetIds.length > 0) {
        notifyListeners({ affectedInstalledPetIds: installedMotionPetIds, newlyUnlocked: [] });
      }
    },

    async getSnapshot(options = {}) {
      await Promise.all([
        loadCatalogBestEffort(),
        refreshStudioSnapshot(Boolean(options.refreshStudio)),
      ]);
      return evaluateAllAndPersistNewUnlocks();
    },

    async claimUnlock(targetKey) {
      const parsed = parseMotionUnlockTargetKey(targetKey);
      if (!parsed) {
        return { ok: false, kind: "validation", message: "Invalid unlock target." };
      }
      const session = deps.getStudioSession();
      const client = deps.getStudioClient();
      const token = session?.getToken() ?? null;
      if (!token || !client) {
        return { ok: false, kind: "unauthorized", message: "Sign in to OpenPets Studio to claim this drop." };
      }
      const accountId = session?.getCachedUser()?.id ?? null;
      const capturedSessionGen = sessionGeneration;
      const claimResult = await client.claimMotionUnlock(token, targetKey);
      if (!claimResult.ok) {
        return claimResult;
      }
      if (capturedSessionGen !== sessionGeneration || deps.getStudioSession()?.getToken() !== token) {
        return { ok: false, kind: "unauthorized", message: "Studio session changed while claiming." };
      }
      // Advance fetchGeneration and drop any older in-flight GET so stale pre-claim
      // responses cannot overwrite this confirmed claim without invalidating
      // overlapping claims on the same session.
      fetchGeneration += 1;
      inFlightStudio = null;
      const existingClaims = cachedStudio && cachedStudioAccountId === accountId ? cachedStudio.claimedKeys : {};
      const existingReasons = cachedStudio && cachedStudioAccountId === accountId
        ? (cachedStudio.claimedReasons ?? {})
        : {};
      cachedStudio = {
        ...claimResult.data,
        claimedKeys: {
          ...existingClaims,
          ...claimResult.data.claimedKeys,
        },
        claimedReasons: {
          ...existingReasons,
          ...(claimResult.data.claimedReasons ?? {}),
        },
      };
      cachedStudioAccountId = accountId;
      cachedStudioFetchedAt = now();
      const claimedAt = claimResult.data.claimedKeys[targetKey] ?? new Date(now()).toISOString();
      const alreadyRecorded = Boolean(deps.getMotionLocalProgress(accountId).unlockedRecords[targetKey]);
      if (accountId && !alreadyRecorded) {
        deps.recordUnlockedMotionRecords([{
          targetKey,
          unlockedAt: claimedAt,
          reason: "limited_claim",
          accountId,
        }]);
      }
      await loadCatalogBestEffort();
      const snapshot = evaluateAllAndPersistNewUnlocks();
      if (!alreadyRecorded && snapshot.newlyUnlocked.length === 0) {
        const catalogPet = cachedCatalogById.get(parsed.petId);
        const outfitMeta = parsed.kind === "outfit"
          ? catalogPet?.outfits?.find((item) => item.id === parsed.outfitId)
          : undefined;
        const notification: MotionUnlockNotification = parsed.kind === "outfit"
          ? {
              targetKey,
              kind: "outfit",
              petId: parsed.petId,
              outfitId: parsed.outfitId,
              displayName: catalogPet?.displayName ?? parsed.petId,
              ...(outfitMeta?.rarity ? { rarity: outfitMeta.rarity } : {}),
              ...(outfitMeta?.edition ? { edition: outfitMeta.edition } : {}),
            }
          : {
              targetKey,
              kind: "pet",
              petId: parsed.petId,
              displayName: catalogPet?.displayName ?? parsed.petId,
              ...(catalogPet?.rarity ? { rarity: catalogPet.rarity } : {}),
              ...(catalogPet?.edition ? { edition: catalogPet.edition } : {}),
            };
        try {
          deps.celebrateActiveCompanion?.();
        } catch (error) {
          debug("pet.install", "claim celebration skipped", { error: String(error) });
        }
        const affected = deps.getInstalledPets().some((pet) => pet.id === parsed.petId) ? [parsed.petId] : [];
        notifyListeners({ affectedInstalledPetIds: affected, newlyUnlocked: [notification] });
        return {
          ok: true,
          data: {
            ...snapshot,
            newlyUnlocked: [notification],
          },
        };
      }
      if (snapshot.newlyUnlocked.length === 0) {
        const affected = deps.getInstalledPets().some((pet) => pet.id === parsed.petId) ? [parsed.petId] : [];
        notifyListeners({ affectedInstalledPetIds: affected, newlyUnlocked: [] });
      }
      return { ok: true, data: snapshot };
    },

    async purchaseUnlock(targetKey) {
      const parsed = parseMotionUnlockTargetKey(targetKey);
      if (!parsed) {
        return { ok: false, kind: "validation", message: "Invalid unlock target." };
      }
      const session = deps.getStudioSession();
      const client = deps.getStudioClient();
      const token = session?.getToken() ?? null;
      if (!token || !client) {
        return { ok: false, kind: "unauthorized", message: "Sign in to OpenPets Studio to unlock this item." };
      }
      const accountId = session?.getCachedUser()?.id ?? null;
      const capturedSessionGen = sessionGeneration;

      // Desktop-side parent-pet prerequisite guard (covers local fetch_count parent pets too).
      if (parsed.kind === "outfit") {
        await loadCatalogBestEffort();
        if (capturedSessionGen !== sessionGeneration || deps.getStudioSession()?.getToken() !== token) {
          return { ok: false, kind: "unauthorized", message: "Studio session changed before unlocking." };
        }
        const catalogPet = cachedCatalogById.get(parsed.petId);
        if (catalogPet?.unlock) {
          const parentKey = motionPetUnlockKey(parsed.petId);
          const parentState = evaluateMotionUnlock(parentKey, catalogPet.unlock, {
            localProgress: deps.getMotionLocalProgress(accountId),
            studioProgress: getCurrentStudioProgress(),
            nowMs: now(),
          });
          if (!parentState.unlocked) {
            return {
              ok: false,
              kind: "conflict",
              message: "Unlock this pet before unlocking its outfits.",
            };
          }
        }
      }

      const purchaseResult = await client.purchaseMotionUnlock(token, targetKey);
      if (!purchaseResult.ok) {
        return purchaseResult;
      }
      if (capturedSessionGen !== sessionGeneration || deps.getStudioSession()?.getToken() !== token) {
        return { ok: false, kind: "unauthorized", message: "Studio session changed while unlocking." };
      }

      fetchGeneration += 1;
      inFlightStudio = null;
      const existingClaims = cachedStudio && cachedStudioAccountId === accountId ? cachedStudio.claimedKeys : {};
      const existingReasons = cachedStudio && cachedStudioAccountId === accountId
        ? (cachedStudio.claimedReasons ?? {})
        : {};
      cachedStudio = {
        ...purchaseResult.data.unlocks,
        claimedKeys: {
          ...existingClaims,
          ...purchaseResult.data.unlocks.claimedKeys,
        },
        claimedReasons: {
          ...existingReasons,
          ...(purchaseResult.data.unlocks.claimedReasons ?? {}),
        },
      };
      cachedStudioAccountId = accountId;
      cachedStudioFetchedAt = now();

      const unlockedAt = purchaseResult.data.unlocks.claimedKeys[targetKey] ?? new Date(now()).toISOString();
      const alreadyRecorded = Boolean(deps.getMotionLocalProgress(accountId).unlockedRecords[targetKey]);
      if (accountId && !alreadyRecorded) {
        deps.recordUnlockedMotionRecords([{
          targetKey,
          unlockedAt,
          reason: "credit_unlock",
          accountId,
        }]);
      }

      await loadCatalogBestEffort();
      if (capturedSessionGen !== sessionGeneration || deps.getStudioSession()?.getToken() !== token) {
        return { ok: false, kind: "unauthorized", message: "Studio session changed while finalizing unlock." };
      }
      const snapshot = evaluateAllAndPersistNewUnlocks();
      if (!purchaseResult.data.alreadyOwned && !alreadyRecorded && snapshot.newlyUnlocked.length === 0) {
        const catalogPet = cachedCatalogById.get(parsed.petId);
        const outfitMeta = parsed.kind === "outfit"
          ? catalogPet?.outfits?.find((item) => item.id === parsed.outfitId)
          : undefined;
        const notification: MotionUnlockNotification = parsed.kind === "outfit"
          ? {
              targetKey,
              kind: "outfit",
              petId: parsed.petId,
              outfitId: parsed.outfitId,
              displayName: catalogPet?.displayName ?? parsed.petId,
              ...(outfitMeta?.rarity ? { rarity: outfitMeta.rarity } : {}),
              ...(outfitMeta?.edition ? { edition: outfitMeta.edition } : {}),
            }
          : {
              targetKey,
              kind: "pet",
              petId: parsed.petId,
              displayName: catalogPet?.displayName ?? parsed.petId,
              ...(catalogPet?.rarity ? { rarity: catalogPet.rarity } : {}),
              ...(catalogPet?.edition ? { edition: catalogPet.edition } : {}),
            };
        try {
          deps.celebrateActiveCompanion?.();
        } catch (error) {
          debug("pet.install", "purchase celebration skipped", { error: String(error) });
        }
        const affected = deps.getInstalledPets().some((pet) => pet.id === parsed.petId) ? [parsed.petId] : [];
        notifyListeners({ affectedInstalledPetIds: affected, newlyUnlocked: [notification] });
        return {
          ok: true,
          data: {
            snapshot: { ...snapshot, newlyUnlocked: [notification] },
            credits: purchaseResult.data.credits,
            alreadyOwned: false,
          },
        };
      }
      return {
        ok: true,
        data: {
          snapshot,
          credits: purchaseResult.data.credits,
          alreadyOwned: purchaseResult.data.alreadyOwned,
        },
      };
    },

    async assertMotionPetUnlocked(catalogPet) {
      if (catalogPet.format !== "motion" || !catalogPet.unlock) {
        return;
      }
      const targetKey = motionPetUnlockKey(catalogPet.id);
      let context = buildEvaluationContext();
      let state = evaluateMotionUnlock(targetKey, catalogPet.unlock, context);
      if (!state.unlocked && catalogPet.unlock.kind !== "fetch_count") {
        await refreshStudioSnapshot(true);
        context = buildEvaluationContext();
        state = evaluateMotionUnlock(targetKey, catalogPet.unlock, context);
      }
      if (state.unlocked) {
        if (!context.localProgress.unlockedRecords[targetKey]) {
          deps.recordUnlockedMotionRecords([{
            targetKey,
            unlockedAt: state.provenance?.unlockedAt ?? new Date(context.nowMs).toISOString(),
            reason: catalogPet.unlock.kind,
            ...(catalogPet.unlock.kind !== "fetch_count" && context.accountId
              ? { accountId: context.accountId }
              : {}),
          }]);
        }
        return;
      }
      if (state.status === "expired") {
        throw new Error(`${catalogPet.displayName} was a limited-time drop that has ended.`);
      }
      if (state.status === "upcoming") {
        throw new Error(`${catalogPet.displayName} is not open to claim yet.`);
      }
      if (state.status === "claimable") {
        throw new Error(`Claim ${catalogPet.displayName} before installing it.`);
      }
      if (state.status === "sign_in_required") {
        throw new Error(`Sign in to OpenPets Studio to unlock ${catalogPet.displayName}.`);
      }
      throw new Error(`Complete the unlock requirement to install ${catalogPet.displayName}.`);
    },

    syncCatalogPet(catalogPet) {
      if (catalogPet.format !== "motion") return;
      syncedCatalogOverrides.set(catalogPet.id, catalogPet);
      cachedCatalogById.set(catalogPet.id, catalogPet);
      const existingIndex = cachedCatalogPets.findIndex((pet) => pet.id === catalogPet.id);
      if (existingIndex >= 0) {
        cachedCatalogPets = cachedCatalogPets.map((pet, index) => (index === existingIndex ? catalogPet : pet));
      } else {
        cachedCatalogPets = [...cachedCatalogPets, catalogPet];
      }
      const snapshot = evaluateAllAndPersistNewUnlocks();
      if (snapshot.newlyUnlocked.length === 0) {
        const installed = deps.getInstalledPets().some((pet) => pet.id === catalogPet.id);
        notifyListeners({
          affectedInstalledPetIds: installed ? [catalogPet.id] : [],
          newlyUnlocked: [],
        });
      }
    },

    async recordFetchRoundCompleted() {
      deps.incrementMotionFetchRounds();
      await loadCatalogBestEffort();
      const snapshot = evaluateAllAndPersistNewUnlocks();
      if (snapshot.newlyUnlocked.length === 0) {
        notifyListeners({ affectedInstalledPetIds: [], newlyUnlocked: [] });
      }
      return snapshot;
    },

    onStudioSessionChanged() {
      sessionGeneration += 1;
      fetchGeneration += 1;
      cachedStudio = null;
      cachedStudioAccountId = null;
      cachedStudioFetchedAt = 0;
      inFlightStudio = null;
      const installedMotionPetIds = deps.getInstalledPets()
        .filter((pet) => isCatalogBackedInstalledPet(pet))
        .map((pet) => pet.id);
      notifyListeners({ affectedInstalledPetIds: installedMotionPetIds, newlyUnlocked: [] });
      if (deps.getStudioSession()?.getToken()) {
        void refreshStudioSnapshot(true).then(() => {
          const snapshot = evaluateAllAndPersistNewUnlocks();
          if (snapshot.newlyUnlocked.length === 0) {
            notifyListeners({ affectedInstalledPetIds: installedMotionPetIds, newlyUnlocked: [] });
          }
        });
      }
    },

    async refreshAfterStudioActivity() {
      await loadCatalogBestEffort();
      await refreshStudioSnapshot(true);
      const snapshot = evaluateAllAndPersistNewUnlocks();
      if (snapshot.newlyUnlocked.length === 0) {
        const installedMotionPetIds = deps.getInstalledPets()
          .filter((pet) => isCatalogBackedInstalledPet(pet))
          .map((pet) => pet.id);
        notifyListeners({ affectedInstalledPetIds: installedMotionPetIds, newlyUnlocked: [] });
      }
    },

    isOutfitUnlocked(petId, outfitId) {
      if (outfitId === defaultOutfitId) return true;
      const outfitMeta = resolveOutfitCatalogMeta(petId, outfitId);
      if (!outfitMeta?.unlock) return true;
      const context = buildEvaluationContext();
      return evaluateMotionUnlock(motionOutfitUnlockKey(petId, outfitId), outfitMeta.unlock, context).unlocked;
    },

    getOutfitDisplayMeta(petId, outfitId) {
      const outfitMeta = resolveOutfitCatalogMeta(petId, outfitId);
      if (!outfitMeta) return {};
      const unlockState = outfitId === defaultOutfitId || !outfitMeta.unlock
        ? undefined
        : evaluateMotionUnlock(motionOutfitUnlockKey(petId, outfitId), outfitMeta.unlock, buildEvaluationContext());
      return {
        ...(outfitMeta.rarity ? { rarity: outfitMeta.rarity } : {}),
        ...(outfitMeta.edition ? { edition: outfitMeta.edition } : {}),
        ...(unlockState ? { unlockState } : {}),
      };
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

let sharedService: MotionUnlocksService | null = null;

export function configureMotionUnlocksService(service: MotionUnlocksService | null): void {
  sharedService = service;
}

export function getSharedMotionUnlocksService(): MotionUnlocksService | null {
  return sharedService;
}

export async function assertMotionPetUnlocked(catalogPet: CatalogPetV2): Promise<void> {
  if (!sharedService) return;
  await sharedService.assertMotionPetUnlocked(catalogPet);
}

export function syncInstalledMotionPetCatalog(catalogPet: CatalogPetV2): void {
  if (!sharedService) return;
  try {
    sharedService.syncCatalogPet(catalogPet);
  } catch (error) {
    warn("pet.install", "motion unlock catalog sync failed", { petId: catalogPet.id, error: String(error) });
  }
}

export async function recordMotionFetchRoundCompleted(): Promise<void> {
  if (!sharedService) return;
  await sharedService.recordFetchRoundCompleted();
}

export function isMotionOutfitUnlocked(petId: string, outfitId: string): boolean {
  if (outfitId === defaultOutfitId) return true;
  return sharedService ? sharedService.isOutfitUnlocked(petId, outfitId) : true;
}

export function getMotionOutfitDisplayMeta(petId: string, outfitId: string): MotionOutfitDisplayMeta {
  return sharedService ? sharedService.getOutfitDisplayMeta(petId, outfitId) : {};
}
