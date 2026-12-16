import assert from "node:assert/strict";
import test from "node:test";
import type { CompanionCapabilities, CompanionState } from "@open-pets/plugin-sdk/companion";
import type { CompanionRenderPort, PresentationClock } from "../../src/pets/companion-presentation.js";
import { createWindowCompanionPresentation } from "../../src/pets/pet-window-companion-presentation.js";

function fixture() {
  let revision = "one";
  let visible = true;
  let throwDelivery = false;
  let calls = 0;
  let state: CompanionState | null = null;
  const terminals: Parameters<CompanionRenderPort["startFiniteAction"]>[3][] = [];
  const timers = new Map<number, () => void>();
  let nextTimer = 0;
  const clock: PresentationClock = {
    now: () => 1_000,
    setTimeout(callback) { const id = ++nextTimer; timers.set(id, callback); return id; },
    clearTimeout(timer) { timers.delete(timer as number); },
  };
  const body: CompanionRenderPort = {
    capabilities(): CompanionCapabilities {
      return visible ? {
        available: true, companionId: "cat", appearanceRevision: revision,
        states: ["idle"], actions: ["greet"], movement: { left: true, right: true },
      } : { available: false };
    },
    applyWinningState(next) {
      calls++;
      if (throwDelivery) throw new Error("renderer gone");
      state = next;
    },
    startFiniteAction(_id, _action, _revision, terminal) { terminals.push(terminal); },
    cancelFiniteAction() {},
  };
  const errors: string[] = [];
  const adapter = createWindowCompanionPresentation("cat", body, clock, (operation) => errors.push(operation));
  adapter.committed(revision);
  return {
    adapter, terminals, timers, errors,
    owner: { pluginId: "plugin", generation: 1 },
    get state() { return state; },
    get calls() { return calls; },
    setVisible(value: boolean) { visible = value; },
    setRevision(value: string) { revision = value; },
    setThrow(value: boolean) { throwDelivery = value; },
  };
}

test("window adapter presents a held state and settles only on real terminal delivery", async () => {
  const f = fixture();
  const handle = await f.adapter.engine.holdState(f.owner, "speaking");
  assert.equal(f.state, "speaking");
  const action = f.adapter.engine.perform(f.owner, "greet");
  assert.equal(f.timers.size, 2);
  f.terminals[0]("completed");
  assert.equal((await action).status, "completed");
  assert.equal(f.state, "speaking");
  await handle.release();
  assert.equal(f.state, null);
  assert.equal(f.timers.size, 0);
});

test("hide, document loss and committed revision replacement invalidate prior work", async () => {
  const f = fixture();
  const held = await f.adapter.engine.holdState(f.owner, "processing");
  const action = f.adapter.engine.perform(f.owner, "greet");
  f.setVisible(false);
  f.adapter.invalidate();
  assert.equal((await action).status, "cancelled");
  assert.equal(f.state, null);
  await assert.rejects(held.update("idle"));
  f.terminals[0]("completed");
  f.setVisible(true);
  f.adapter.recover(false);
  const later = await f.adapter.engine.holdState(f.owner, "speaking");
  f.adapter.invalidate();
  await assert.rejects(later.update("idle"));
  f.adapter.recover(true);
  const current = await f.adapter.engine.holdState(f.owner, "listening");
  f.setRevision("two");
  f.adapter.committed("two");
  await assert.rejects(current.update("idle"));
  assert.equal(f.state, null);
  assert.equal(f.timers.size, 0);
  f.adapter.dispose();
});

test("delivery failure latches unavailable without recursion or engine replacement", async () => {
  const f = fixture();
  const engine = f.adapter.engine;
  f.setThrow(true);
  const handle = await engine.holdState(f.owner, "speaking");
  await assert.rejects(handle.update("idle"));
  assert.deepEqual(await engine.capabilities(), { available: false });
  assert.equal(f.calls, 2);
  assert.equal(f.errors.length, 2);
  f.setThrow(false);
  f.adapter.recover(false);
  assert.deepEqual(await engine.capabilities(), { available: false });
  f.adapter.recover(true);
  assert.equal(f.adapter.engine, engine);
  assert.equal((await engine.capabilities()).available, true);
  f.adapter.dispose();
  assert.equal(f.timers.size, 0);
});

test("overlapping drag and user activity block queued actions until both end", async () => {
  const f = fixture();
  f.adapter.setDragBlocked(true);
  f.adapter.setActivityBlocked(true);
  const action = f.adapter.engine.perform(f.owner, "greet");
  f.adapter.setDragBlocked(false);
  assert.equal(f.terminals.length, 0);
  f.adapter.setActivityBlocked(false);
  assert.equal(f.terminals.length, 1);
  f.adapter.dispose();
  assert.equal((await action).status, "cancelled");
  assert.equal(f.timers.size, 0);
});
