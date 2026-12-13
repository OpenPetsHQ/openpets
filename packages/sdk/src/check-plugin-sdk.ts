/**
 * Contract test for @open-pets/plugin-sdk (SDK v3).
 *
 * This file does double duty: it only compiles if the exported types match the
 * real SDK surface, and at runtime it exercises a sample plugin against a mock
 * context. The full-featured testing harness built on this mock lives in
 * `@open-pets/plugin-sdk/testing` (`createTestHarness`).
 */
import type {
  OpenPetsBubble,
  OpenPetsBubbleHandle,
  OpenPetsConfigFieldType,
  OpenPetsContext,
  OpenPetsOverview,
  OpenPetsPetInfo,
  OpenPetsPickedFile,
  OpenPetsPluginDefinition,
  OpenPetsSessionEvent,
  OpenPetsSoundLayer,
  OpenPetsStatus,
} from "./index.js";
import { createMockContext, createTestHarness } from "./testing.js";

export { createMockContext } from "./testing.js";

// Self-contained assertions so this types-only package needs no runtime deps.
declare const console: { log(...args: unknown[]): void };
const assert = {
  ok(value: unknown, message?: string): void {
    if (!value) throw new Error(message ?? "Assertion failed.");
  },
  equal(actual: unknown, expected: unknown, message?: string): void {
    if (actual !== expected) throw new Error(message ?? `Expected ${String(expected)}, got ${String(actual)}.`);
  },
  deepEqual(actual: unknown, expected: unknown, message?: string): void {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(message ?? `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}.`);
    }
  },
};

// A representative v3 plugin, typed against the public contract.
const plugin: OpenPetsPluginDefinition = {
  async start(ctx: OpenPetsContext) {
    await ctx.status.set({ text: "Ready", tone: "info" });
    await ctx.pet.speak("Hello!");
    const state = await ctx.pet.holdState("processing");
    await state.release();
    await ctx.pet.setAutomaticMovement(true);
    await ctx.pet.setAutomaticMovement(false);
    const companion = ctx.pets.get("fox");
    await companion.cancelMove();
    await companion.moveBy({ x: 1, y: 0 });
    const alert = await ctx.ui.alert({ text: "Heads up", markdown: "**Check complete**", icon: "bell", tone: "info", sound: "alert" });
    alert.onAction(() => undefined);
    await alert.acknowledge();
    const bubble: OpenPetsBubbleHandle = await ctx.ui.bubble({
      text: "Break in 5:00",
      sticky: true,
      actions: [{ id: "snooze", label: "Snooze" }, { id: "done", label: "Done", style: "primary" }],
    } satisfies OpenPetsBubble);
    bubble.onAction(async (actionId) => {
      if (actionId === "done") await bubble.dismiss();
    });
    const hudBubble: OpenPetsBubbleHandle = await ctx.ui.bubble({
      pin: true,
      hud: {
        items: [
          { icon: "food", value: 80, tone: "amber", label: "Food" },
          { icon: "zap", value: 60, tone: "blue", label: "Energy" },
        ],
      },
    } satisfies OpenPetsBubble);
    const delivery = await ctx.ui.delivery({ key: "sample.delivery", courier: ctx.assets.sprite("courier"), title: "Delivery", detail: "Sample", expiresAt: Date.now() + 60_000 });
    delivery.onDismiss(() => undefined);
    await ctx.schedule.every("tick", 60_000, async () => {
      await ctx.storage.set("lastTick", "now");
    });
    await ctx.schedule.cron("daily-summary", "0 9 * * 1-5", async () => {
      await ctx.storage.set("summaryRan", true);
    });
    ctx.events.on("pet:clicked", () => {
      void ctx.pet.perform("celebrate");
    });
    ctx.storage.subscribe("lastTick", () => undefined);
    await ctx.bus.publish("sample/mood", { mood: "happy" });
    const picked: OpenPetsPickedFile = (await ctx.files.pick({ accept: ["audio/*"] }))[0]!;
    const sound = await ctx.audio.importUserSound(picked, { name: "Bell" });
    await ctx.audio.play(sound);
    await ctx.audio.forgetUserSound(sound);
    await ctx.commands.register({ id: "greet", title: "Greet" }, async () => {
      await ctx.pet.speak("Hi again!");
    });
    await ctx.assistant.registerCapability({
      id: "sample.greet",
      description: "Greet someone by name.",
      inputSchema: {
        type: "object",
        properties: { name: { type: "string", minLength: 1, maxLength: 40 } },
        required: ["name"],
        additionalProperties: false,
      },
    }, async (input) => ({ greeting: `Hello, ${String(input.name)}.` }));
    // i18n surface: ctx.locale (active host locale) + ctx.t (runtime translation).
    await ctx.status.set({ text: `${ctx.locale}:${ctx.t("greeting", { name: "Pet" })}` });
    const overview: OpenPetsOverview = {
      summary: "Sample overview",
      blocks: [
        { type: "metrics", items: [{ label: "Today", value: "3 / 8" }] },
        { type: "progress", items: [{ label: "Goal", value: 3, max: 8, tone: "blue" }] },
        { type: "bars", items: [{ label: "Mon", value: 3, highlight: true }] },
        { type: "actions", items: [{ id: "inc", label: "+1", style: "primary" }, { commandId: "greet", label: "Greet" }] },
      ],
    };
    ctx.ui.overview.onAction(async (actionId) => {
      if (actionId === "inc") {
        await ctx.ui.overview.set({
          summary: "Updated overview",
          blocks: [{ type: "metrics", items: [{ label: "Today", value: "4 / 8" }] }],
        });
      }
    });
    await ctx.ui.overview.set(overview);
  },
};

const { ctx, calls, harness } = createMockContext();
harness.files.provide([{ name: "bell.wav", bytes: new Uint8Array([1, 2, 3]) }]);
harness.system.setMetrics({ cpuPercent: 12, memUsedPercent: 34, gpuPercent: 56, diskUsedPercent: 78, battery: { percent: 80, charging: true }, network: { downloadBytesPerSecond: 1024, uploadBytesPerSecond: 512 }, extendedMetricsSampledAt: 1234, extendedMetricsFresh: true });
assert.deepEqual(await ctx.system.metrics(), { cpuPercent: 12, memUsedPercent: 34, gpuPercent: 56, diskUsedPercent: 78, battery: { percent: 80, charging: true }, network: { downloadBytesPerSecond: 1024, uploadBytesPerSecond: 512 }, extendedMetricsSampledAt: 1234, extendedMetricsFresh: true });
await plugin.start(ctx);

assert.deepEqual(calls.speak, ["Hello!", "Heads up", "Break in 5:00"]);
assert.equal(calls.status.length, 2);
assert.ok(calls.schedules.has("tick"));
assert.ok(calls.schedules.has("daily-summary"));
assert.ok(calls.commands.has("greet"));
assert.ok(calls.assistantCapabilities.has("sample.greet"));
assert.deepEqual(await harness.runCapability("sample.greet", { name: "Pet" }), { greeting: "Hello, Pet." });
assert.equal(calls.bubbles.length, 4, "speak + ui.alert + ui.bubble all produce bubbles");
assert.equal(calls.bubbles[3]!.spec.hud?.items.length, 2);
assert.equal(calls.bubbles[3]!.spec.hud?.items[0]?.icon, "food");
assert.equal(calls.bubbles[3]!.spec.hud?.items[0]?.value, 80);
assert.equal(calls.bubbles[3]!.spec.hud?.items[0]?.tone, "amber");
assert.equal(calls.bubbles[3]!.spec.hud?.items[0]?.label, "Food");
assert.equal(calls.alerts.length, 1);
assert.equal(calls.deliveries.length, 1);
assert.ok(calls.deliveries[0]?.id.startsWith("delivery-"), "recorded deliveries expose deterministic ids");
assert.equal(calls.alerts[0]!.acknowledged, true);
assert.equal(calls.sounds[0]!.sound, "alert");
assert.equal(calls.busPublishes.length, 1);
assert.equal(calls.importedUserSounds.length, 1);
assert.equal(calls.forgottenUserSounds.length, 1);

await harness.dismissDelivery(calls.deliveries[0]!.id, "manual");
assert.equal(calls.deliveries[0]!.dismissed, true, "recorded delivery ids address deterministic dismissal");

// Bubble interactions round-trip.
const live = calls.bubbles[2]!;
assert.equal(live.spec.sticky, true);
await harness.fireBubbleAction(live.handle.id, "done");
assert.ok(calls.dismissedBubbles.includes(live.handle.id), "onAction('done') dismissed the bubble");

// Registered callbacks behave as expected.
await calls.schedules.get("tick")?.handler();
assert.equal(calls.storage.get("lastTick"), "now");

// Curated events reach subscribers.
await harness.emit("pet:clicked", { petId: "default" });

await calls.commands.get("greet")?.handler();
assert.deepEqual(calls.speak, ["Hello!", "Heads up", "Break in 5:00", "Hi again!"]);

const status: OpenPetsStatus = calls.status[0]!;
assert.ok(typeof status === "object" && status.text === "Ready");

// ctx.t / ctx.locale drift checks: the runtime bridge must expose both members.
assert.equal(ctx.locale, "en", "ctx.locale defaults to en");
assert.equal(ctx.t("missing.key", { name: "Pet" }), "missing.key", "ctx.t echoes unknown keys");

// Declarative overview round-trip.
assert.equal(calls.overview?.summary, "Sample overview");
assert.equal(calls.overview?.blocks.length, 4);
await harness.fireOverviewAction("inc");
assert.equal(calls.overview?.summary, "Updated overview");
await ctx.ui.overview.clear();
assert.equal(calls.overview, null);
const i18nStatus = calls.status[1]!;
assert.ok(typeof i18nStatus === "object" && i18nStatus.text === "en:greeting", "no-catalog ctx.t echoes key, ctx.locale is en");

// A harness with catalogs resolves active locale -> en -> key, then interpolates.
const i18n = createMockContext({ locales: { en: { greeting: "Hi {name}" }, ja: { greeting: "やあ {name}" } } });
assert.equal(i18n.ctx.t("greeting", { name: "Pet" }), "Hi Pet", "default locale uses en catalog");
i18n.harness.system.set({ locale: "ja" });
assert.equal(i18n.ctx.locale, "ja", "ctx.locale follows system.set({ locale })");
assert.equal(i18n.ctx.t("greeting", { name: "Pet" }), "やあ Pet", "active locale catalog wins");
assert.equal(i18n.ctx.t("absent"), "absent", "unknown key echoes even with catalogs");

const pinnedPetInfo: OpenPetsPetInfo = { companionId: "fox", petId: "fox-art", name: "Fox", visible: true };
const petsMock = createMockContext({
  permissions: ["pets:read"],
  initialPets: [
    { companionId: "default", petId: "builtin", name: "Default pet", visible: true },
    pinnedPetInfo,
  ],
});
assert.deepEqual(await petsMock.ctx.pets.list(), [
  { companionId: "default", petId: "builtin", name: "Default pet", visible: true },
  pinnedPetInfo,
], "the public SDK contract includes all companions");
assert.equal(typeof petsMock.ctx.pets.get("fox").speak, "function");
const petSnapshots: OpenPetsPetInfo[][] = [];
petsMock.ctx.pets.onChange((pets) => petSnapshots.push(pets));
petsMock.harness.setPets([{ companionId: "default", petId: "builtin", name: "Default pet", visible: true }]);
assert.equal(petSnapshots.length, 1, "pet listing changes notify subscribers");
assert.deepEqual(petSnapshots[0], [{ companionId: "default", petId: "builtin", name: "Default pet", visible: true }]);
await petsMock.cleanup();

const assistantHarness = createTestHarness({
  async start(ctx) {
    await ctx.assistant.registerCapability({ id: "sample.echo", description: "Echo input.", inputSchema: { type: "object", additionalProperties: true } }, async (input) => ({ ...input }));
  },
}, { permissions: [] });
await assistantHarness.start();
assert.deepEqual(await assistantHarness.runCapability("sample.echo", { value: 1 }), { value: 1 }, "capability harness invocation is deterministic");
assert.ok(assistantHarness.calls.assistantCapabilities.has("sample.echo"), "capability registrations are recorded");
await assistantHarness.stop();
assert.equal(assistantHarness.calls.assistantCapabilities.size, 0, "harness cleanup removes capability registrations");

// Mock sessions report the same event pattern ids as the host, and reject
// pattern updates on kinds that have no patterns.
const sessionMock = createMockContext({ locales: { en: {} } });
const groundingSession = await sessionMock.ctx.ui.session({
  kind: "grounding",
  title: "Grounding",
  steps: [{ id: "see", label: "5", title: "See", prompt: "Look around.", icon: "eye", items: [{ text: "One thing" }] }],
  practices: [{ id: "grounding", name: "Grounding" }],
  practiceId: "grounding",
});
const groundingEvents: OpenPetsSessionEvent[] = [];
groundingSession.onEvent((event) => groundingEvents.push(event));
assert.deepEqual(groundingEvents, [{ type: "started", patternId: "grounding" }], "grounding events carry the kind as patternId");
const patternUpdateRejected = await groundingSession.update({ patternId: "see" }).then(() => false, () => true);
assert.ok(patternUpdateRejected, "grounding sessions reject pattern updates");
await groundingSession.update({ info: { sections: [{ heading: "About", body: "Notice your senses." }] } });

const breathingSession = await sessionMock.ctx.ui.session({
  kind: "breathing",
  title: "Breathing",
  patterns: [{ id: "box", name: "Box", phases: [{ kind: "in", seconds: 4 }, { kind: "out", seconds: 4 }] }],
  practices: [{ id: "breathing", name: "Breathing" }],
  practiceId: "breathing",
});
const breathingEvents: OpenPetsSessionEvent[] = [];
breathingSession.onEvent((event) => breathingEvents.push(event));
assert.deepEqual(breathingEvents, [{ type: "started", patternId: "box" }], "breathing events carry the pattern id, not the practice id");

// Sound layers are a looping bed or an interval accent, never both or neither,
// matching the host validator.
const loopLayer: OpenPetsSoundLayer = { files: ["https://example.com/bed.mp3"], volume: 0.5, loop: true };
const accentLayer: OpenPetsSoundLayer = { files: ["https://example.com/bird.mp3"], volume: 0.4, interval: { type: "random", min: 5, max: 20 } };
// @ts-expect-error a layer cannot both loop and have an interval
const bothLayer: OpenPetsSoundLayer = { files: ["https://example.com/x.mp3"], volume: 1, loop: true, interval: { type: "random", min: 1, max: 2 } };
// @ts-expect-error a layer must loop or have an interval
const neitherLayer: OpenPetsSoundLayer = { files: ["https://example.com/x.mp3"], volume: 1 };
void [loopLayer, accentLayer, bothLayer, neitherLayer];

// SDK4 harness helpers: tick, menu selection, logs, sdkVersion, and multiSelect field type.
const multiSelectType: OpenPetsConfigFieldType = "multiSelect";
assert.equal(multiSelectType, "multiSelect");
let seenSdkVersion: string | undefined;
const dxHarness = createTestHarness((api) => {
  seenSdkVersion = api.sdkVersion;
  api.register({
    async start(dxCtx) {
      dxCtx.log.info("booted", seenSdkVersion);
      dxCtx.pet.onTick((dtMs) => {
        dxCtx.log.debug("tick", dtMs);
      });
      await dxCtx.ui.menu.setItems([{ id: "ping", title: "Ping" }]);
      dxCtx.ui.menu.onSelect(async (itemId) => {
        await dxCtx.pet.speak(`selected:${itemId}`);
      });
    },
  });
});
await dxHarness.start();
assert.equal(seenSdkVersion, "4.0.0", "OpenPetsPluginApi exposes sdkVersion");
await dxHarness.tick(250);
await dxHarness.selectMenuItem("ping");
assert.equal(dxHarness.calls.logs.length, 2, "ctx.log records debug and info calls");
assert.equal(dxHarness.calls.logs[0]!.level, "info");
assert.deepEqual(dxHarness.calls.logs[0]!.args, ["booted", "4.0.0"]);
assert.equal(dxHarness.calls.logs[1]!.level, "debug");
assert.deepEqual(dxHarness.calls.logs[1]!.args, ["tick", 250]);
assert.deepEqual(dxHarness.calls.speak, ["selected:ping"], "selectMenuItem dispatches to ui.menu.onSelect");
await dxHarness.stop();

console.log("Plugin SDK contract tests passed.");
