import { randomUUID } from "node:crypto";

import type { MotionLocalProgress } from "@open-pets/pet-format/motion-unlocks";

import { assertSafePetId } from "../pets/pet-paths.js";
import type {
  CachedMotionCatalogMeta,
  PersistedMotionProgress,
  PersistedMotionUnlockedRecord,
} from "./app-state-types.js";
import {
  applyCatalogMetaToPreferences,
  computeNextUnlockedMotionRecords,
  filterMotionLocalProgress,
} from "./motion-progress-core.js";
import { updatePreferences } from "./preferences-state.js";
import { normalizeFeedbackDisplayNamePreference } from "./state-normalization.js";
import { getInitializedState } from "./state-store.js";

/** Return the raw persisted Motion unlock progress (including account-scoped records). */
export function getPersistedMotionProgress(): PersistedMotionProgress {
  return getInitializedState().preferences.motionProgress ?? { fetchRounds: 0 };
}

/**
 * Return local Motion unlock progress scoped to the optional signed-in Studio
 * account ID so Studio-earned records never leak across accounts on a shared machine.
 */
export function getMotionLocalProgress(activeAccountId?: string | null): MotionLocalProgress {
  return filterMotionLocalProgress(getPersistedMotionProgress(), activeAccountId);
}

/** Increment the persisted local Fetch round counter and return the updated progress. */
export function incrementMotionFetchRounds(): PersistedMotionProgress {
  const current = getPersistedMotionProgress();
  const nextRounds = Math.min(1_000_000, Math.max(0, current.fetchRounds) + 1);
  updatePreferences({
    motionProgress: {
      fetchRounds: nextRounds,
      ...(current.unlockedRecords ? { unlockedRecords: current.unlockedRecords } : {}),
      ...(current.accountUnlockedRecords ? { accountUnlockedRecords: current.accountUnlockedRecords } : {}),
    },
  });
  return getPersistedMotionProgress();
}

/** Persist newly unlocked target provenance records (preserving earliest unlock timestamp per scope). */
export function recordUnlockedMotionRecords(
  records: readonly PersistedMotionUnlockedRecord[],
): PersistedMotionProgress {
  const current = getPersistedMotionProgress();
  const nextProgress = computeNextUnlockedMotionRecords(current, records);
  if (!nextProgress) {
    return current;
  }
  updatePreferences({ motionProgress: nextProgress });
  return getPersistedMotionProgress();
}

export function getInstalledPetCatalogMeta(petId: string): CachedMotionCatalogMeta | undefined {
  return getInitializedState().preferences.installedPetCatalogMeta?.[petId];
}

export function setInstalledPetCatalogMeta(
  petId: string,
  meta: CachedMotionCatalogMeta | undefined,
): void {
  assertSafePetId(petId);
  const next = applyCatalogMetaToPreferences(
    getInitializedState().preferences.installedPetCatalogMeta,
    petId,
    meta,
  );
  updatePreferences({ installedPetCatalogMeta: next });
}

/** Return the stable anonymous per-install device token used for desktop heart sync. */
export function getOrCreateInsightsDeviceId(): string {
  const existing = getInitializedState().preferences.insightsDeviceId;
  if (existing) {
    return existing;
  }
  const generated = randomUUID();
  updatePreferences({ insightsDeviceId: generated });
  return getInitializedState().preferences.insightsDeviceId ?? generated;
}

/** Return the locally remembered optional display name used when submitting feedback. */
export function getFeedbackDisplayName(): string | undefined {
  return getInitializedState().preferences.feedbackDisplayName;
}

/** Persist or clear the locally remembered display name for Control Center Feedback. */
export function setFeedbackDisplayName(displayName: string | undefined): string | undefined {
  const normalized = normalizeFeedbackDisplayNamePreference(displayName);
  updatePreferences({ feedbackDisplayName: normalized });
  return getInitializedState().preferences.feedbackDisplayName;
}
