import assert from "node:assert/strict";
import { createCompanionCarrierPool } from "../../src/pets/companion-carrier-pool.js";
import type { CompanionRecord, CompanionSnapshot } from "../../src/state/companion-state.js";
import { defaultPetAssistantPersonality } from "../../src/assistant/pet-assistant-personality.js";

const record = (id: string, visible = true): CompanionRecord => ({
  id, petId: `pet-${id}`, displayName: id, visible, roamingEnabled: false,
  position: null, personality: defaultPetAssistantPersonality,
});
const a = record("a");
const b = record("b");
const snapshot = (primaryCompanionId: string, companions: CompanionRecord[]): CompanionSnapshot => ({
  primaryCompanionId, companions, pluginPresenters: {},
});
const initial = snapshot("a", [a, b]);
const created: string[] = [];
const released: string[] = [];
const selections: Array<string | undefined> = [];
const syncs: Array<{ id: string; visible: boolean; away: boolean }> = [];
const unavailable = new Set<string>();
let reenterOnRelease = false;

const pool = createCompanionCarrierPool({
  isEligible: (item) => !unavailable.has(item.id),
  create: (item) => {
    created.push(item.id);
    return { id: item.id };
  },
  sync: (carrier, item, away) => {
    assert.equal(carrier.id, item.id);
    syncs.push({ id: item.id, visible: item.visible, away });
  },
  release: (carrier, id) => {
    assert.equal(carrier.id, id);
    assert.equal(pool.get(id), undefined);
    released.push(id);
    if (reenterOnRelease) pool.reconcile(initial, false);
  },
  select: (carrier) => { selections.push(carrier?.id); },
});

assert.equal(pool.get("a"), undefined);
assert.deepEqual(pool.list(), []);
pool.reconcile(initial, false);
const firstA = pool.get("a");
const firstB = pool.get("b");
assert.ok(firstA && firstB);
pool.reconcile(snapshot("b", [a, b]), false);
pool.reconcile(initial, false);
assert.equal(pool.get("a"), firstA);
assert.equal(pool.get("b"), firstB);
assert.deepEqual(created, ["a", "b"]);
assert.deepEqual(selections, ["a", "b", "a"]);

pool.reconcile(snapshot("a", [a, record("b", false)]), true);
assert.equal(pool.get("b"), firstB);
assert.deepEqual(syncs.at(-1), { id: "b", visible: false, away: true });
pool.reconcile(initial, false);
assert.equal(pool.get("b"), firstB);
assert.equal(created.length, 2);

pool.reconcile(snapshot("a", [a]), false);
assert.equal(pool.get("b"), undefined);
assert.deepEqual(released, ["b"]);
pool.reconcile(snapshot("a", [a]), false);
assert.deepEqual(released, ["b"]);

pool.reconcile(initial, false);
assert.notEqual(pool.get("b"), firstB);
unavailable.add("b");
pool.reconcile(initial, false);
assert.deepEqual(released, ["b", "b"]);
assert.equal(pool.get("b"), undefined);

reenterOnRelease = true;
pool.dispose();
pool.dispose();
pool.reconcile(initial, false);
assert.deepEqual(released, ["b", "b", "a"]);
assert.deepEqual(pool.list(), []);
assert.equal(selections.at(-1), undefined);

// Disposing from create must release the just-created carrier rather than reviving it.
let lateRelease = 0;
const duringCreate = createCompanionCarrierPool({
  isEligible: () => true,
  create: () => {
    duringCreate.dispose();
    return {};
  },
  sync: () => { throw new Error("disposed carrier must not be synced"); },
  release: () => { lateRelease += 1; },
  select: () => { throw new Error("disposed carrier must not be selected"); },
});
duringCreate.reconcile(snapshot("a", [a]), false);
assert.equal(lateRelease, 1);
assert.deepEqual(duringCreate.list(), []);

// A state mutation during synchronization is reconciled from the latest snapshot.
let rescheduled = false;
const reentrantSelections: Array<string | undefined> = [];
const reentrant = createCompanionCarrierPool({
  isEligible: () => true,
  create: (item) => ({ id: item.id }),
  sync: () => {
    if (rescheduled) return;
    rescheduled = true;
    reentrant.reconcile(snapshot("b", [b]), false);
  },
  release: () => {},
  select: (carrier) => { reentrantSelections.push(carrier?.id); },
});
reentrant.reconcile(initial, false);
assert.equal(reentrant.get("a"), undefined);
assert.equal(reentrant.get("b")?.id, "b");
assert.deepEqual(reentrantSelections, ["b"]);
reentrant.dispose();
