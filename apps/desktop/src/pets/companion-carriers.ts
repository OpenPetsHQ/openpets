import type { BrowserWindow } from "electron";

import { getAppStateSnapshot } from "../state/state-store.js";
import { getCompanionSnapshot, setCompanionDesktopPosition, updateCompanion } from "../state/companions-state.js";
import { createCompanionCarrierPool } from "./companion-carrier-pool.js";
import { createPetController } from "./companion-carrier.js";
import type { CompanionRecord, CompanionSnapshot } from "../state/companion-state.js";
import { normalizeDefaultPetPositionState } from "./default-pet-position-state.js";
import { bindDefaultPetChatWindow, collapseDefaultPetChat, openDefaultPetCheckIn, unbindDefaultPetChatWindow } from "./default-pet-chat.js";

type Carrier = ReturnType<typeof createPetController>;
type Pool = ReturnType<typeof createCompanionCarrierPool<Carrier>>;

let pool: Pool | undefined;
let disposing = false;
let selectedChatWindow: BrowserWindow | null = null;
let lastAway = false;
const borrows = new Map<string, Set<symbol>>();
const canonicalVisibility = new Map<string, boolean>();

function findCompanion(id: string): CompanionRecord | undefined {
  return getCompanionSnapshot().companions.find((record) => record.id === id);
}

function selectChatWindow(window: BrowserWindow | null): void {
  if (selectedChatWindow === window) return;
  if (selectedChatWindow) {
    collapseDefaultPetChat();
    unbindDefaultPetChatWindow();
  }
  selectedChatWindow = window;
  if (window) bindDefaultPetChatWindow(window);
}

function createPool(): Pool {
  const previousRecords = new WeakMap<Carrier, CompanionRecord>();
  return createCompanionCarrierPool<Carrier>({
    isEligible: (record) => getAppStateSnapshot().pets.installed.some((pet) => pet.id === record.petId && !pet.broken),
    create: (record) => {
      const companionId = record.id;
      let lastRecord = record;
      const currentRecord = (): CompanionRecord | undefined => {
        const current = findCompanion(companionId);
        if (current) lastRecord = current;
        return current;
      };
      const isSelected = (): boolean => getCompanionSnapshot().primaryCompanionId === companionId;
      return createPetController({
        getPetId: () => (currentRecord() ?? lastRecord).petId,
        motionHandleId: companionId,
        getPositionState: () => normalizeDefaultPetPositionState(currentRecord() ?? lastRecord),
        recordPosition: (position, displayKey) => setCompanionDesktopPosition(companionId, position, displayKey),
        resetPosition: (position) => setCompanionDesktopPosition(companionId, position),
        setVisibleIntent: (visible) => {
          if (!visible) borrows.delete(companionId);
          if (currentRecord()) updateCompanion(companionId, { visible });
        },
        getVisibleIntent: () => currentRecord()?.visible ?? false,
        shouldShowForExternalEvent: (_visible, paused) => !paused && (currentRecord()?.visible ?? false),
        bindChatWindow: (window) => {
          if (isSelected()) selectChatWindow(window);
        },
        collapseChatWindow: (window) => {
          if (selectedChatWindow === window) collapseDefaultPetChat();
        },
        unbindChatWindow: (window) => {
          if (selectedChatWindow === window) selectChatWindow(null);
        },
        openManagerCheckIn: () => {
          if (isSelected()) openDefaultPetCheckIn();
        },
      });
    },
    sync: (carrier, record, away) => {
      const previous = previousRecords.get(carrier) ?? null;
      previousRecords.set(carrier, record);
      const selected = getCompanionSnapshot().primaryCompanionId === record.id;
      carrier.syncDefaultCompanion(record, previous, away && selected);
    },
    release: (carrier) => carrier.destroyDefaultPet(),
    select: (carrier, record) => {
      const selected = record && getCompanionSnapshot().primaryCompanionId === record.id;
      selectChatWindow(selected ? carrier?.getDefaultPetWindowForPlugins() ?? null : null);
    },
  });
}

export function reconcileCompanionCarriers(snapshot: CompanionSnapshot, away: boolean): void {
  if (disposing) return;
  lastAway = away;
  const installed = getAppStateSnapshot().pets.installed;
  const presentIds = new Set(snapshot.companions.map((record) => record.id));
  for (const id of canonicalVisibility.keys()) {
    if (!presentIds.has(id)) canonicalVisibility.delete(id);
  }
  for (const record of snapshot.companions) {
    if (canonicalVisibility.get(record.id) === true && !record.visible) borrows.delete(record.id);
    canonicalVisibility.set(record.id, record.visible);
  }
  for (const id of borrows.keys()) {
    const record = snapshot.companions.find((item) => item.id === id);
    if (!record || !installed.some((pet) => pet.id === record.petId && !pet.broken)) {
      borrows.delete(id);
    }
  }
  const effectiveSnapshot: CompanionSnapshot = {
    ...snapshot,
    companions: snapshot.companions.map((record) =>
      borrows.has(record.id) && !record.visible ? { ...record, visible: true } : record),
  };
  pool ??= createPool();
  pool.reconcile(effectiveSnapshot, away);
}

/** Temporarily show an existing companion without changing its saved visibility. */
export function borrowCompanionForPet(petId: string): {
  readonly companionId: string;
  readonly carrier: Carrier;
  readonly isActive: () => boolean;
  readonly release: () => void;
} | undefined {
  if (disposing) return undefined;
  const snapshot = getCompanionSnapshot();
  if (!pool) reconcileCompanionCarriers(snapshot, lastAway);
  const activePool = pool;
  if (!activePool) return undefined;
  const record = snapshot.companions.find((item) => item.petId === petId);
  if (!record || !getAppStateSnapshot().pets.installed.some((pet) => pet.id === petId && !pet.broken)) {
    return undefined;
  }
  const carrier = activePool.get(record.id);
  if (!carrier) return undefined;

  const holders = borrows.get(record.id) ?? new Set<symbol>();
  const token = Symbol("companion-borrow");
  holders.add(token);
  borrows.set(record.id, holders);
  try {
    reconcileCompanionCarriers(snapshot, lastAway);
  } catch (error) {
    holders.delete(token);
    if (borrows.get(record.id) === holders && holders.size === 0) borrows.delete(record.id);
    throw error;
  }
  if (pool !== activePool || borrows.get(record.id) !== holders || activePool.get(record.id) !== carrier) {
    holders.delete(token);
    if (borrows.get(record.id) === holders && holders.size === 0) borrows.delete(record.id);
    return undefined;
  }

  return {
    companionId: record.id,
    carrier,
    isActive: () => pool === activePool && borrows.get(record.id) === holders && holders.has(token),
    release: () => {
      if (pool !== activePool || borrows.get(record.id) !== holders || !holders.delete(token)) return;
      if (holders.size === 0) borrows.delete(record.id);
      reconcileCompanionCarriers(getCompanionSnapshot(), lastAway);
    },
  };
}

export function getCompanionCarrier(id: string): Carrier | undefined {
  return pool?.get(id);
}

export function listCompanionCarriers(): ReadonlyArray<readonly [string, Carrier]> {
  return pool?.list() ?? [];
}

export function getPrimaryCompanionCarrier(): Carrier | undefined {
  if (!pool) return undefined;
  return pool.get(getCompanionSnapshot().primaryCompanionId);
}

export function getCompanionCarrierWindowForPetId(petId: string): BrowserWindow | null {
  if (!pool) return null;
  const companion = getCompanionSnapshot().companions.find((item) => item.petId === petId);
  if (!companion) return null;
  return pool.get(companion.id)?.getDefaultPetWindowForPlugins() ?? null;
}

export function disposeCompanionCarriers(): void {
  if (!pool || disposing) return;
  disposing = true;
  try {
    borrows.clear();
    canonicalVisibility.clear();
    pool.dispose();
    pool = undefined;
    lastAway = false;
  } finally {
    disposing = false;
  }
}
