import assert from "node:assert/strict";
import test from "node:test";
import type { CompanionCapabilities, CompanionState } from "@open-pets/plugin-sdk/companion";
import { createCompanionPresentation, type CompanionRenderPort, type PresentationClock } from "../../src/pets/companion-presentation.js";

class FakeClock implements PresentationClock {
  time = 1_000;
  next = 0;
  timers = new Map<number, { at: number; callback: () => void }>();
  now() { return this.time; }
  setTimeout(callback: () => void, delay: number) {
    const id = ++this.next;
    this.timers.set(id, { at: this.time + delay, callback });
    return id;
  }
  clearTimeout(timer: unknown) { this.timers.delete(timer as number); }
  advance(delay: number) {
    const end = this.time + delay;
    while (true) {
      const next = [...this.timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) break;
      this.time = next[1].at;
      this.timers.delete(next[0]);
      next[1].callback();
    }
    this.time = end;
  }
}

function fixture() {
  const clock = new FakeClock();
  let revision = "one";
  const states: (CompanionState | null)[] = [];
  const cancellations: string[] = [];
  const starts: { id: string; terminal: Parameters<CompanionRenderPort["startFiniteAction"]>[3] }[] = [];
  let start: () => void | Promise<void> = () => {};
  const port: CompanionRenderPort = {
    capabilities(): CompanionCapabilities {
      return { available: true, companionId: "cat", appearanceRevision: revision, states: ["idle"], actions: ["greet"], movement: { left: true, right: true } };
    },
    applyWinningState(state) { states.push(state); },
    startFiniteAction(id, _action, _revision, terminal) {
      starts.push({ id, terminal });
      return start();
    },
    cancelFiniteAction(id) { cancellations.push(id); },
  };
  return {
    clock, states, cancellations, starts,
    owner: { pluginId: "plugin", generation: 1 },
    other: { pluginId: "other", generation: 1 },
    presentation: createCompanionPresentation("cat", port, clock),
    setRevision(value: string) { revision = value; },
    setStart(value: () => void | Promise<void>) { start = value; },
  };
}

test("same-owner state handles remain independent and latest acquisition wins", async () => {
  const f = fixture();
  const first = await f.presentation.holdState(f.owner, "processing");
  const second = await f.presentation.holdState(f.owner, "listening");
  assert.notEqual(first.token, second.token);
  assert.equal(second.companionId, "cat");
  await first.update("speaking");
  assert.equal(f.states.at(-1), "listening");
  await second.release();
  assert.equal(f.states.at(-1), "speaking");
  const third = await f.presentation.holdState(f.owner, "resting");
  await first.release();
  await first.release();
  await assert.rejects(first.update("idle"));
  assert.equal(f.states.at(-1), "resting");
  await third.release();
  assert.equal(f.states.at(-1), null);
});

test("stopped generations cannot reacquire, but newer generations and carrier recovery work", async () => {
  const f = fixture();
  const state = await f.presentation.holdState(f.owner, "processing");
  f.presentation.invalidateOwner(f.owner);
  await assert.rejects(state.update("speaking"));
  await assert.rejects(f.presentation.holdState(f.owner, "idle"));
  assert.equal((await f.presentation.perform(f.owner, "greet")).status, "cancelled");
  const newer = { ...f.owner, generation: 2 };
  const current = await f.presentation.holdState(newer, "speaking");
  f.presentation.invalidateCarrier();
  await assert.rejects(current.update("idle"));
  await f.presentation.holdState(newer, "listening");
  const action = f.presentation.perform(newer, "greet");
  f.starts[0].terminal("completed");
  assert.equal((await action).status, "completed");
});

test("queued and running actions share absolute deadlines and ignore old completion", async () => {
  const f = fixture();
  const first = f.presentation.perform(f.owner, "greet", { expiresAt: f.clock.now() + 100 });
  const second = f.presentation.perform(f.other, "greet", { expiresAt: f.clock.now() + 50 });
  f.clock.advance(50);
  assert.equal((await second).status, "expired");
  f.clock.advance(50);
  assert.equal((await first).status, "expired");
  const third = f.presentation.perform(f.owner, "greet");
  f.starts[0].terminal("completed");
  assert.equal(f.starts.length, 2);
  f.starts[1].terminal("completed");
  assert.equal((await third).status, "completed");
});

test("watchdog fails stalled execution independently of the deadline", async () => {
  const f = fixture();
  const result = f.presentation.perform(f.owner, "greet", { expiresAt: f.clock.now() + 60_000 });
  f.clock.advance(20_000);
  assert.equal((await result).status, "failed");
  assert.equal(f.cancellations.length, 1);
});

test("renderer unsupported is preserved as the action outcome", async () => {
  const f = fixture();
  const result = f.presentation.perform(f.owner, "greet");
  f.starts[0].terminal("unsupported");
  assert.equal((await result).status, "unsupported");
});

test("watchdog reports expiry when the wall clock has passed both timers", async () => {
  const f = fixture();
  const result = f.presentation.perform(f.owner, "greet", { expiresAt: f.clock.now() + 25_000 });
  f.clock.time += 30_000;
  const watchdog = [...f.clock.timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
  f.clock.timers.delete(watchdog[0]);
  watchdog[1].callback();
  assert.equal((await result).status, "expired");
});

test("action deadlines must be safe integer epoch milliseconds", async () => {
  const f = fixture();
  await assert.rejects(f.presentation.perform(f.owner, "greet", { expiresAt: 1000.5 }));
  await assert.rejects(f.presentation.perform(f.owner, "greet", { expiresAt: Number.MAX_SAFE_INTEGER + 1 }));
});

test("stop before asynchronous start acknowledgement cancels late renderer start", async () => {
  const f = fixture();
  let acknowledge!: () => void;
  f.setStart(() => new Promise<void>((resolve) => { acknowledge = resolve; }));
  const result = f.presentation.perform(f.owner, "greet");
  f.presentation.invalidateOwner(f.owner);
  assert.equal((await result).status, "cancelled");
  acknowledge();
  await Promise.resolve();
  assert.deepEqual(f.cancellations, [f.starts[0].id, f.starts[0].id]);
  f.starts[0].terminal("completed");
});

test("state changes during an action are applied after completion", async () => {
  const f = fixture();
  const state = await f.presentation.holdState(f.owner, "processing");
  const action = f.presentation.perform(f.owner, "greet");
  await state.update("speaking");
  assert.equal(f.states.at(-1), "processing");
  f.starts[0].terminal("completed");
  assert.equal((await action).status, "completed");
  assert.equal(f.states.at(-1), "speaking");
});

test("host state preempts ordinary actions and restores the latest plugin claim", async () => {
  const f = fixture();
  const plugin = await f.presentation.holdState(f.owner, "resting");
  const first = f.presentation.perform(f.owner, "greet");
  const queued = f.presentation.perform(f.other, "greet");
  const host = await f.presentation.holdHostState({ pluginId: "host", generation: 1 }, "processing");
  assert.equal((await first).status, "cancelled");
  assert.equal(f.states.at(-1), "processing");
  await plugin.update("focusing");
  assert.equal(f.states.at(-1), "processing");
  assert.equal(f.starts.length, 1);
  await host.release();
  assert.equal(f.starts.length, 2);
  f.starts[1].terminal("completed");
  assert.equal((await queued).status, "completed");
  assert.equal(f.states.at(-1), "focusing");
});

test("releasing an older host claim cannot clear a newer host operation", async () => {
  const f = fixture();
  const owner = { pluginId: "host", generation: 1 };
  const older = await f.presentation.holdHostState(owner, "processing");
  const newer = await f.presentation.holdHostState(owner, "speaking");
  await older.release();
  assert.equal(f.states.at(-1), "speaking");
  await newer.release();
  assert.equal(f.states.at(-1), null);
});

test("revision invalidation cancels active and queued work once and invalidates state", async () => {
  const f = fixture();
  const state = await f.presentation.holdState(f.owner, "processing");
  const first = f.presentation.perform(f.owner, "greet");
  const second = f.presentation.perform(f.other, "greet");
  f.setRevision("two");
  f.presentation.invalidateRevision();
  assert.equal((await first).status, "cancelled");
  assert.equal((await second).status, "cancelled");
  await assert.rejects(state.update("idle"));
  f.starts[0].terminal("completed");
  f.clock.advance(120_000);
  assert.equal(f.starts.length, 1);
});

test("direct interaction cancels active action and queued deadlines continue", async () => {
  const f = fixture();
  const first = f.presentation.perform(f.owner, "greet");
  const second = f.presentation.perform(f.other, "greet", { expiresAt: f.clock.now() + 20 });
  f.presentation.setBlocked(true);
  assert.equal((await first).status, "cancelled");
  f.clock.advance(20);
  assert.equal((await second).status, "expired");
  f.presentation.setBlocked(false);
  assert.equal(f.starts.length, 1);
});

test("higher-intent action preempts a preemptible click greeting instead of stacking", async () => {
  const f = fixture();
  const clickOwner = { pluginId: "openpets.host.interaction", generation: 1 };
  const clickGreet = f.presentation.perform(clickOwner, "greet", { expiresAt: f.clock.now() + 1_500, preemptible: true });
  const pluginAction = f.presentation.perform(f.owner, "greet", { expiresAt: f.clock.now() + 5_000 });
  assert.equal((await clickGreet).status, "cancelled");
  assert.equal(f.starts.length, 2);
  f.starts[1].terminal("completed");
  assert.equal((await pluginAction).status, "completed");
});
