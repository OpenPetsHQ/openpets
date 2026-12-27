import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

import { Agent } from "undici";

import { PluginSdkBridge, type PluginDeliveryHostHandle, type PluginHostCapabilities } from "../../src/plugins/plugin-sdk-bridge.js";
import { pluginSdkQuotas } from "../../src/plugins/plugin-sdk-quotas.js";
import { PluginStateStore, type PluginStateRecord } from "../../src/plugins/plugin-state.js";
import type { OpenPetsJavascriptPluginManifest, PluginJavascriptPermission } from "../../src/plugins/plugin-manifest.js";
import { sanitizePluginDiagnosticsFields } from "../../src/plugins/plugin-diagnostics.js";
import { PetAssistantService } from "../../src/assistant/pet-assistant-service.js";
import { feedbackForAssistantEvent } from "../../src/assistant/pet-assistant-feedback.js";
import { PET_ASSISTANT_CONVERSATION_ID } from "../../src/assistant/pet-assistant-archive.js";
import { petAssistantToolName } from "../../src/assistant/pet-assistant-tools.js";
import { assistantCapabilityFailure } from "../../src/plugins/plugin-sdk-assistant.js";
import type { PetAssistantCapabilityRuntime } from "../../src/assistant/pet-assistant-types.js";
import { setPluginSdkNetworkTestHooks } from "../../src/plugins/plugin-sdk-network.js";
import { createCompanionPresentation } from "../../src/pets/companion-presentation.js";

await scenario("storage.subscribe receives set value and delete as undefined", async ({ api }) => {
  const values: unknown[] = [];
  api.storage.subscribe("counter", (value: unknown) => values.push(value));

  api.storage.set("counter", 3);
  api.storage.delete("counter");
  await Promise.resolve();

  assert.equal(values.length, 2);
  assert.equal(values[0], 3);
  assert.equal(values[1], undefined);
});

await scenario("storage subscription quota is enforced", async ({ api }) => {
  for (let i = 0; i < pluginSdkQuotas.storageSubscriptions; i += 1) {
    api.storage.subscribe(`key-${i}`, () => undefined);
  }

  assert.throws(
    () => api.storage.subscribe("one-too-many", () => undefined),
    /Plugin storage subscription quota exceeded\./,
  );
});

await scenario("config.onChange disposer removes listener", async ({ api, bridge, store }) => {
  const seen: unknown[] = [];
  const dispose = api.config.onChange((config: Record<string, unknown>) => seen.push(config.value));

  store.replaceConfig("plug", { value: "first" });
  bridge.notifyConfigChanged("plug");
  await Promise.resolve();
  dispose();
  store.replaceConfig("plug", { value: "second" });
  bridge.notifyConfigChanged("plug");
  await Promise.resolve();

  assert.deepEqual(seen, ["first"]);
});

await scenario("diagnostics sanitizer collapses home dir, redacts tokens and URL queries, and preserves slash values", () => {
  const home = homedir();
  const homeSample = home && home !== "/" && home !== "\\" ? `${home}/secrets/token.txt` : "~/secrets/token.txt";
  const safe = sanitizePluginDiagnosticsFields({
    reason: `failed ${homeSample} 30/min CPU/Mem/Disk https://example.com/path?token=abc123 sk-1234567890123456`,
    host: "example.com",
    ignored: "secret",
  });
  assert.equal(safe.host, "example.com");
  assert.equal("ignored" in safe, false);
  const reason = String(safe.reason);
  if (home && home !== "/" && home !== "\\") {
    assert.equal(reason.includes(home), false);
    assert.equal(reason.includes("~/secrets/token.txt"), true);
  }
  assert.equal(reason.includes("30/min"), true);
  assert.equal(reason.includes("CPU/Mem/Disk"), true);
  assert.equal(reason.includes("https://example.com/…"), true);
  assert.equal(reason.includes("abc123"), false);
  assert.equal(reason.includes("sk-1234567890123456"), false);
});

await scenario("plugin text surfaces allow normal words and slashes while enforcing structure and dynamic secret redaction", async ({ store }) => {
  const permissions: PluginJavascriptPermission[] = ["pet:speak", "pet:speak:dynamic", "pet:pin", "ui:toast", "notify"];
  const record = { ...store.getRecord("plug")!, approvedPermissions: permissions };
  store.upsertRecord(record);
  const seenBubbles: Array<{ text?: string; markdownHtml?: string; indicatorLabel?: string; hudLabel?: string }> = [];
  const seenToasts: string[] = [];
  const seenNotifications: Array<{ title: string; body?: string }> = [];
  const capabilities = createTestCapabilities();
  capabilities.bubbles.show = async ({ bubble }) => {
    seenBubbles.push({
      text: bubble.text,
      markdownHtml: bubble.markdownHtml,
      indicatorLabel: bubble.indicator?.label,
      hudLabel: bubble.hud?.items[0]?.label,
    });
    return { id: "b", update: async () => undefined, dismiss: async () => undefined, pin: async () => undefined, unpin: async () => undefined };
  };
  capabilities.toast = async (spec) => { seenToasts.push(spec.text); };
  capabilities.notify = async (spec) => { seenNotifications.push({ title: spec.title, body: spec.body }); };
  capabilities.settings.dynamicSpeechAllowed = () => true;
  const bridge = new PluginSdkBridge({
    stateStore: store,
    petApi: { speak() {}, moveBy() {}, wander() {}, moveToHome() {} },
    scheduler: { setTimeout: () => ({ cancel() {} }) },
    capabilities,
  });
  const api = bridge.createApi(record, manifest({ permissions }));

  await api.ui.bubble({ text: "  let class token 3/10/2026 CPU/Mem/Disk  ", indicator: { label: "CPU/Mem/Disk 1/3", icon: "info" } });
  await api.ui.bubble({ markdown: "**let** `class` token https://example.com 3/10/2026" });
  await api.ui.bubble({ dynamic: true, markdown: "key sk-abcdefghijklmnopqrstuvwx" });
  await api.ui.bubble({ pin: true, hud: { items: [{ icon: "zap", value: 42, label: "CPU/Mem/Disk" }] } });
  await api.ui.toast({ text: "let class token 3/10/2026" });
  await api.notify.notify({ title: "Token class 3/10/2026", body: "CPU/Mem/Disk ready\nLine 2" });

  assert.equal(seenBubbles[0]?.text, "let class token 3/10/2026 CPU/Mem/Disk");
  assert.equal(seenBubbles[0]?.indicatorLabel, "CPU/Mem/Disk 1/3");
  assert.match(seenBubbles[1]?.markdownHtml ?? "", /<strong>let<\/strong>.*<code>class<\/code>.*https:\/\/example\.com/);
  assert.equal(seenBubbles[2]?.markdownHtml?.includes("sk-abcdefghijklmnopqrstuvwx"), false, "dynamic markdown redacts secrets before rendering");
  assert.match(seenBubbles[2]?.markdownHtml ?? "", /\[redacted\]/);
  assert.equal(seenBubbles[3]?.hudLabel, "CPU/Mem/Disk");
  assert.deepEqual(seenToasts, ["let class token 3/10/2026"]);
  assert.deepEqual(seenNotifications, [{ title: "Token class 3/10/2026", body: "CPU/Mem/Disk ready\nLine 2" }]);

  await assert.rejects(() => api.ui.bubble({ text: "line 1\nline 2" }), /single-line/);
  await assert.rejects(() => api.ui.bubble({ text: "bad\x00char" }), /control characters/);
  await assert.rejects(() => api.ui.toast({ text: "   " }), /cannot be empty/);
  await assert.rejects(() => api.notify.notify({ title: "line 1\nline 2" }), /single-line/);
});

await scenario("schedule.every accepts 1s intervals and rejects sub-second intervals", ({ store }) => {
  const delays: number[] = [];
  const bridge = new PluginSdkBridge({
    stateStore: store,
    petApi: { speak() {}, moveBy() {}, wander() {}, moveToHome() {} },
    scheduler: {
      setTimeout: (_fn, delayMs) => {
        delays.push(delayMs);
        return { cancel() {} };
      },
    },
    capabilities: createTestCapabilities(),
  });
  const record: PluginStateRecord = { ...store.getRecord("plug")!, approvedPermissions: ["schedule"] };
  store.upsertRecord(record);
  const api = bridge.createApi(record, manifest({ permissions: ["schedule"] }));

  api.schedule.every("fast", 1_000, () => undefined);
  assert.deepEqual(delays, [1_000]);
  assert.throws(() => api.schedule.every("too-fast", 999, () => undefined), /Invalid plugin schedule delay\./);
});

await scenario("OAuth only accepts provider-approved scopes and host-owned parameters", async ({ api }) => {
  await assert.rejects(
    () => api.auth.oauth({ provider: "google", clientId: "client", scopes: ["https://www.googleapis.com/auth/calendar.readonly"] }),
    /OAuth scopes are not allowed/,
  );
  await assert.rejects(
    () => api.auth.oauth({ provider: "spotify", clientId: "client", scopes: ["user-read-playback-state"], redirectUri: "http://127.0.0.1" }),
    /host-controlled/,
  );
  await api.auth.oauth({ provider: "google", clientId: "client", scopes: ["https://www.googleapis.com/auth/calendar.events.readonly"] });
});

await scenario("OAuth accepts a valid client secret and rejects invalid values", async ({ api, capabilities }) => {
  let received: unknown;
  capabilities.auth.oauth = async (_pluginId, config) => { received = config; return { accessToken: "" }; };
  await api.auth.oauth({ provider: "google", clientId: "client", clientSecret: "secret-value", scopes: ["https://www.googleapis.com/auth/calendar.events.readonly"] });
  assert.deepEqual(received, { provider: "google", clientId: "client", clientSecret: "secret-value", scopes: ["https://www.googleapis.com/auth/calendar.events.readonly"] });
  await assert.rejects(() => api.auth.oauth({ provider: "google", clientId: "client", clientSecret: "", scopes: ["https://www.googleapis.com/auth/calendar.events.readonly"] }), /Invalid OAuth clientSecret\./);
  await assert.rejects(() => api.auth.oauth({ provider: "google", clientId: "client", clientSecret: 1, scopes: ["https://www.googleapis.com/auth/calendar.events.readonly"] }), /Invalid OAuth clientSecret\./);
  await assert.rejects(() => api.auth.oauth({ provider: "google", clientId: "client", clientSecret: "line\nbreak", scopes: ["https://www.googleapis.com/auth/calendar.events.readonly"] }), /Invalid OAuth clientSecret\./);
});

await scenario("OAuth enforces manifest-declared and user-approved scopes", async ({ bridge, store, capabilities }) => {
  let received: unknown;
  capabilities.auth.oauth = async (_pluginId, config) => {
    received = config;
    return { accessToken: "tok" };
  };
  const gmailScope = "https://www.googleapis.com/auth/gmail.readonly";
  const calendarScope = "https://www.googleapis.com/auth/calendar.events.readonly";
  const baseRecord = store.getRecord("plug")!;

  const declaredManifest = manifest({
    auth: {
      google: { scopes: [gmailScope, "email"] },
    },
  });

  // Declared in manifest + approved in state -> allowed.
  const approvedRecord: PluginStateRecord = {
    ...baseRecord,
    approvedAuthScopes: [`google:${gmailScope}`, "google:email"],
  };
  store.upsertRecord(approvedRecord);
  const approvedApi = bridge.createApi(approvedRecord, declaredManifest);
  await approvedApi.auth.oauth({ provider: "google", clientId: "client", scopes: [gmailScope, "email"] });
  assert.deepEqual(received, { provider: "google", clientId: "client", clientSecret: undefined, scopes: [gmailScope, "email"] });

  // Manifest declaring auth does NOT inherit undeclared legacy defaults or other providers.
  await assert.rejects(
    () => approvedApi.auth.oauth({ provider: "google", clientId: "client", scopes: [calendarScope] }),
    /OAuth scopes are not allowed/,
  );
  await assert.rejects(
    () => approvedApi.auth.oauth({ provider: "spotify", clientId: "client", scopes: ["user-read-playback-state"] }),
    /OAuth scopes are not allowed/,
  );

  // Manifest declaring a scope that was NOT approved in state (e.g. post-install tampering) -> rejected.
  const partialRecord: PluginStateRecord = {
    ...baseRecord,
    approvedAuthScopes: ["google:email"],
  };
  store.upsertRecord(partialRecord);
  const partialApi = bridge.createApi(partialRecord, declaredManifest);
  await assert.rejects(
    () => partialApi.auth.oauth({ provider: "google", clientId: "client", scopes: [gmailScope] }),
    /OAuth scopes are not allowed/,
  );
  await partialApi.auth.oauth({ provider: "google", clientId: "client", scopes: ["email"] });

  // Dropping the manifest `auth` block cannot silently restore broader legacy defaults.
  const narrowedRecord: PluginStateRecord = {
    ...baseRecord,
    approvedAuthScopes: ["spotify:user-read-playback-state"],
  };
  store.upsertRecord(narrowedRecord);
  const droppedAuthApi = bridge.createApi(narrowedRecord, manifest());
  await droppedAuthApi.auth.oauth({ provider: "spotify", clientId: "client", scopes: ["user-read-playback-state"] });
  await assert.rejects(
    () => droppedAuthApi.auth.oauth({ provider: "spotify", clientId: "client", scopes: ["user-modify-playback-state"] }),
    /OAuth scopes are not allowed/,
  );
  await assert.rejects(
    () => droppedAuthApi.auth.oauth({ provider: "google", clientId: "client", scopes: [calendarScope] }),
    /OAuth scopes are not allowed/,
  );

  // `auth.refresh` passes the current allowed scopes so over-privileged sessions cannot be refreshed.
  let refreshAllowed: ReadonlySet<string> | undefined;
  capabilities.auth.refresh = async (_pluginId, _provider, allowedScopes) => {
    refreshAllowed = allowedScopes;
    return { accessToken: "refreshed" };
  };
  await partialApi.auth.refresh("google");
  assert.deepEqual([...(refreshAllowed ?? [])], ["email"]);
});

await scenario("events.on config:changed uses config listener path", async ({ api, bridge, store, capabilities }) => {
  const seen: unknown[] = [];
  const sub = api.events.on("config:changed", (config: Record<string, unknown>) => seen.push(config.value));

  store.replaceConfig("plug", { value: "first" });
  bridge.notifyConfigChanged("plug");
  await Promise.resolve();
  api.events.off(sub.subscriptionId);
  store.replaceConfig("plug", { value: "second" });
  bridge.notifyConfigChanged("plug");
  await Promise.resolve();

  assert.deepEqual(seen, ["first"]);
  assert.deepEqual(capabilities.events.subscribed, []);
});

await scenario("commands accept declared icon asset refs and reject raw svg strings", ({ api, bridge }) => {
  api.commands.register({ id: "focus", title: "Focus", icon: { kind: "icon", name: "focus" } }, () => undefined);
  assert.deepEqual(bridge.getPublicState("plug").commands[0]?.icon, { kind: "icon", name: "focus" });

  assert.throws(
    () => api.commands.register({ id: "raw-svg", title: "Raw SVG", icon: "<svg></svg>" }, () => undefined),
    /Invalid plugin command icon\./,
  );
});

await scenario("commands retain validated timeout overrides and honor them", async ({ api, bridge }) => {
  api.commands.register({ id: "oauth-connect", title: "Connect", timeoutMs: 1_000 }, () => new Promise<void>(() => undefined));
  assert.equal(bridge.getPublicState("plug").commands[0]?.timeoutMs, 1_000);
  const started = Date.now();
  await assert.rejects(() => bridge.executeCommand("plug", "oauth-connect"), /Plugin command timed out\./);
  assert.ok(Date.now() - started < 3_000, "command-specific timeout wins over the five-second default");
  assert.throws(() => api.commands.register({ id: "fraction", title: "Fraction", timeoutMs: 1_000.5 }, () => undefined), /Invalid plugin command timeoutMs\./);
  assert.throws(() => api.commands.register({ id: "too-long", title: "Too long", timeoutMs: 300_001 }, () => undefined), /Invalid plugin command timeoutMs\./);
});

await scenario("unregistered command diagnostics identify safe command and plugin IDs", async ({ api, bridge }) => {
  await assert.rejects(
    () => bridge.executeCommand("plug", "missing"),
    (error: unknown) => error instanceof Error && error.message === 'Plugin command "missing" is not registered for plugin "plug".',
  );

  api.commands.register({ id: "available", title: "Sensitive command title" }, () => undefined);
  await assert.rejects(
    () => bridge.executeCommand("plug", "missing"),
    (error: unknown) => error instanceof Error && error.message === 'Plugin command "missing" is not registered for plugin "plug". Registered command IDs: available.',
  );
});

await scenario("status validation reports safe actionable errors", ({ bridge, store }) => {
  const record = store.getRecord("plug")!;
  const api = bridge.createApi({ ...record, approvedPermissions: [...record.approvedPermissions, "status"] }, manifest({ permissions: [...record.approvedPermissions, "status"] as OpenPetsJavascriptPluginManifest["permissions"] }));

  assert.throws(() => api.status.set({ text: 42 } as never), /Plugin status text must be a string; received number\./);
  assert.throws(() => api.status.set(" \t "), /Plugin status text must not be empty\./);
  assert.throws(() => api.status.set("private-status".repeat(10)), /Plugin status text exceeds the 120-character maximum \(received 140\)\./);
  assert.throws(() => api.status.set({ text: "Ready", tone: "private-tone" } as never), /Plugin status tone must be one of: info, success, warning, error\./);
});

await scenario("pet action quotas are independent for each live handle", async ({ bridge, store, capabilities }) => {
  const record = store.getRecord("plug")!;
  const permissions: PluginJavascriptPermission[] = [
    "commands", "events", "storage", "pet:reaction", "pet:speak", "auth", "pet:move", "pets:read",
  ];
  const movementRecord = { ...record, approvedPermissions: permissions };
  store.upsertRecord(movementRecord);
  capabilities.presentations!.list = () => [
    { companionId: "default-id", petId: "cat", name: "Default pet", visible: true },
    { companionId: "fox", petId: "fox", name: "Fox", visible: true },
    { companionId: "owl", petId: "owl", name: "Owl", visible: true },
  ];
  const movementOwners: Array<[string, string, boolean]> = [];
  const clearedOwners: Array<{ pluginId: string; generation: number }> = [];
  capabilities.pets.clearMovementOwner = (owner) => { clearedOwners.push(owner); };
  const canceledMoves: string[] = [];
  capabilities.pets.setAutomaticMovement = async (petHandleId, owner, active) => {
    movementOwners.push([petHandleId, owner.pluginId, active]);
  };
  capabilities.pets.cancelMove = async (petHandleId) => { canceledMoves.push(petHandleId); };
  const movementApi = bridge.createApi(movementRecord, manifest({ permissions }));

  assert.deepEqual(await movementApi.pets.list(), capabilities.presentations!.list());
  assert.deepEqual(await movementApi.pet.getState(), {
    position: { x: 0, y: 0 },
    bounds: { x: 0, y: 0, width: 0, height: 0 },
    visible: true,
    dragging: false,
  });
  await movementApi.pet.setAutomaticMovement(true);
  await movementApi.pets.forPet("fox").setAutomaticMovement(false);
  await movementApi.pet.cancelMove();
  await movementApi.pets.forPet("fox").cancelMove();
  assert.deepEqual(canceledMoves, ["default-id", "fox"]);
  assert.deepEqual(movementOwners, [["default-id", "plug", true], ["fox", "plug", false]]);
  await assert.rejects(() => movementApi.pet.setAutomaticMovement("yes" as never), /Automatic movement state must be a boolean\./);
  for (let index = 0; index < pluginSdkQuotas.petActionsPerMinute; index += 1) {
    await movementApi.pet.moveBy({ x: 1, y: 0 });
    await movementApi.pets.forPet("fox").wander({ distance: 1 });
  }

  await movementApi.pet.speak("The pet action totals do not consume the UI action quota.");

  await assert.rejects(
    () => movementApi.pet.moveBy({ x: 1, y: 0 }),
    /Plugin pet action quota exceeded\./,
    "the default handle retains its own action cap",
  );
  await assert.rejects(
    () => movementApi.pets.forPet("fox").wander({ distance: 1 }),
    /Plugin pet action quota exceeded\./,
    "the pinned handle retains the same independent action cap",
  );
  await movementApi.pets.forPet("owl").wander({ distance: 1 });
  await bridge.clearPlugin("plug");
  assert.deepEqual(clearedOwners, [{ pluginId: "plug", generation: 0 }]);
});

await scenario("companion handles retain their admitted engine across presenter changes and stop", async ({ store, bridge, capabilities }) => {
  const output: Record<string, string | null> = {};
  const clock = {
    now: () => Date.now(),
    setTimeout: (callback: () => void, delay: number) => setTimeout(callback, delay),
    clearTimeout: (timer: unknown) => clearTimeout(timer as NodeJS.Timeout),
  };
  const engine = (id: string) => createCompanionPresentation(id, {
    capabilities: () => ({ available: true, companionId: id, appearanceRevision: "rev", states: ["idle", "resting", "speaking"], actions: ["greet"], movement: { left: true, right: true } }),
    applyWinningState: (state) => { output[id] = state; },
    startFiniteAction: () => undefined,
    cancelFiniteAction: () => undefined,
  }, clock);
  const a = engine("a");
  const b = engine("b");
  let selected = "a";
  capabilities.presentations!.resolve = (_pluginId, id) => {
    const companionId = id ?? selected;
    return companionId === "a" ? { companionId, engine: a } : companionId === "b" ? { companionId, engine: b } : null;
  };
  capabilities.presentations!.invalidateOwner = (owner) => { a.invalidateOwner(owner); b.invalidateOwner(owner); };
  const record = store.getRecord("plug")!;
  const api = bridge.createApi(record, manifest());
  const state = await api.pet.holdState("resting");
  selected = "b";
  await api.pets.stateUpdate(state.token, "speaking");
  assert.equal(output.a, "speaking");
  assert.equal((await api.pet.capabilities()).available, true);
  assert.equal((await api.pet.perform("greet", { expiresAt: Date.now() - 1 })).status, "expired");
  const pending = api.pet.perform("greet", {});
  await bridge.clearPlugin("plug");
  assert.equal((await pending).status, "cancelled");
  await assert.rejects(() => api.pets.stateUpdate(state.token, "idle"), /no longer active/);
  await api.pets.stateRelease(state.token);
  await api.pets.stateRelease(state.token);
  const next = bridge.createApi(record, manifest());
  assert.equal((await next.pet.holdState("idle")).companionId, "b");
  await bridge.clearPlugin("plug");
});

await scenario("unavailable presenters and late state acquisition are truthful", async ({ store, bridge, capabilities }) => {
  const record = store.getRecord("plug")!;
  const api = bridge.createApi(record, manifest());
  capabilities.presentations!.resolve = () => null;
  assert.deepEqual(await api.pet.capabilities(), { available: false });
  assert.equal((await api.pet.perform("greet", {})).status, "unsupported");
  await assert.rejects(() => api.pet.holdState("resting"), /No available companion/);
  let resolveHandle!: (handle: { token: string; companionId: string; update: () => Promise<void>; release: () => Promise<void> }) => void;
  let released = false;
  const pending = new Promise<{ token: string; companionId: string; update: () => Promise<void>; release: () => Promise<void> }>((resolve) => { resolveHandle = resolve; });
  capabilities.presentations!.resolve = () => ({
    companionId: "a",
    engine: {
      capabilities: async () => ({ available: false }),
      perform: async (_owner, action) => ({ requestId: "none", companionId: null, actionId: action, status: "unsupported" }),
      holdState: async () => pending,
    },
  });
  const acquisition = api.pet.holdState("resting");
  await bridge.clearPlugin("plug");
  resolveHandle({ token: "late", companionId: "a", update: async () => undefined, release: async () => { released = true; } });
  await assert.rejects(acquisition, /no longer active/);
  assert.equal(released, true);
});

await scenario("hidden explicit companions remain manageable and movement release stays admitted", async ({ store, bridge, capabilities }) => {
  const permissions: PluginJavascriptPermission[] = ["pet:move", "pets:read", "pets:manage"];
  const record = { ...store.getRecord("plug")!, approvedPermissions: permissions };
  let selected = "b";
  let hidden = false;
  const provider = capabilities.presentations!;
  const originalResolve = provider.resolve;
  provider.resolve = (pluginId, id) => hidden && (id ?? selected) === "b" ? null : originalResolve(pluginId, id ?? selected);
  provider.resolveIdentity = (_pluginId, id) => id === "b" || id === "a" ? id : null;
  const shown: string[] = [];
  const cancelled: string[] = [];
  capabilities.pets.show = async (id) => { shown.push(id); };
  capabilities.pets.getState = async () => ({ position: { x: 0, y: 0 }, bounds: { x: 0, y: 0, width: 1, height: 1 }, visible: !hidden, dragging: false });
  capabilities.pets.cancelMove = async (id) => { cancelled.push(id); };
  const api = bridge.createApi(record, manifest({ permissions }));
  await api.pet.moveBy({ x: 1, y: 0 });
  hidden = true;
  selected = "a";
  assert.equal((await api.pets.forPet("b").getState()).visible, false);
  await api.pets.forPet("b").show();
  await api.pet.cancelMove();
  await api.pets.forPet("b").cancelMove();
  assert.deepEqual(shown, ["b"]);
  assert.deepEqual(cancelled, ["b", "b"]);
  assert.deepEqual(await api.pets.forPet("b").capabilities(), { available: false });
});

await scenario("the default handle can restore a hidden companion", async ({ store, bridge, capabilities }) => {
  const permissions: PluginJavascriptPermission[] = ["pets:read", "pets:manage"];
  const record = { ...store.getRecord("plug")!, approvedPermissions: permissions };
  let visible = true;
  capabilities.presentations!.resolve = () => null;
  capabilities.presentations!.resolveIdentity = (_pluginId, id) => id ?? "companion";
  capabilities.pets.getState = async (id) => {
    assert.equal(id, "companion");
    return { position: { x: 0, y: 0 }, bounds: { x: 0, y: 0, width: 1, height: 1 }, visible, dragging: false };
  };
  capabilities.pets.hide = async () => { visible = false; };
  capabilities.pets.show = async () => { visible = true; };
  const api = bridge.createApi(record, manifest({ permissions }));

  await api.pet.hide();
  assert.equal((await api.pet.getState()).visible, false);
  await api.pet.show();
  assert.equal((await api.pet.getState()).visible, true);
});

await scenario("audio and voice carry the owning generation into stop cleanup", async ({ store, bridge, capabilities }) => {
  const permissions: PluginJavascriptPermission[] = ["audio", "voice:speak"];
  const record = { ...store.getRecord("plug")!, approvedPermissions: permissions };
  const calls: string[] = [];
  capabilities.audio.play = async (owner) => { calls.push(`sound:${owner.generation}`); };
  capabilities.audio.stop = (owner) => { calls.push(`stop:${owner.generation}`); };
  capabilities.audio.stopOwner = (owner) => { calls.push(`cleanup:${owner.generation}`); };
  capabilities.voice.speak = async (owner) => { calls.push(`voice:${owner.generation}`); };
  const api = bridge.createApi(record, manifest({ permissions }));
  await api.audio.play("chime");
  await api.voice.speak("hello");
  await api.audio.stop();
  await bridge.clearPlugin("plug");
  assert.deepEqual(calls, ["sound:0", "voice:0", "stop:0", "cleanup:0"]);
});

await scenario("hud bubble spec validation is enforced", async ({ store, bridge }) => {
  const record = store.getRecord("plug")!;
  const updatedRecord = {
    ...record,
    approvedPermissions: [...record.approvedPermissions, "pet:pin" as const, "pet:speak" as const],
  };
  store.upsertRecord(updatedRecord);
  
  const approvedApi = bridge.createApi(updatedRecord, manifest({ permissions: updatedRecord.approvedPermissions as OpenPetsJavascriptPluginManifest["permissions"] }));

  // Should succeed with valid HUD
  await approvedApi.ui.bubble({
    pin: true,
    hud: {
      items: [
        { icon: "food", value: 80, tone: "amber", label: "Food" },
      ],
    },
  });

  // Should reject if pin: true is missing
  await assert.rejects(
    () => approvedApi.ui.bubble({
      hud: {
        items: [
          { icon: "food", value: 80, tone: "amber", label: "Food" },
        ],
      },
    }),
    /Bubble HUD descriptor is only allowed for pinned bubbles\./,
  );

  // Should reject if combined with text
  await assert.rejects(
    () => approvedApi.ui.bubble({
      pin: true,
      text: "hello",
      hud: {
        items: [
          { icon: "food", value: 80, tone: "amber", label: "Food" },
        ],
      },
    }),
    /Plugin bubble HUD cannot be combined with text or markdown\./,
  );

  // Should reject if items contains more than 4 items
  await assert.rejects(
    () => approvedApi.ui.bubble({
      pin: true,
      hud: {
        items: [
          { icon: "food", value: 80 },
          { icon: "zap", value: 80 },
          { icon: "play", value: 80 },
          { icon: "heart", value: 80 },
          { icon: "star", value: 80 },
        ],
      },
    }),
    /Bubble HUD items must contain between 1 and 4 items\./,
  );
  
  // Should reject if item lacks icon
  await assert.rejects(
    () => approvedApi.ui.bubble({
      pin: true,
      hud: {
        items: [
          { value: 80 },
        ],
      },
    }),
    /Bubble HUD item must have an icon\./,
  );

  // Should reject if item value is outside 0..100
  await assert.rejects(
    () => approvedApi.ui.bubble({
      pin: true,
      hud: {
        items: [
          { icon: "food", value: 150 },
        ],
      },
    }),
    /Bubble HUD item value must be a number between 0 and 100\./,
  );
});

await scenario("delivery requires permission and tears down without callbacks", async ({ api, bridge, store, capabilities }) => {
  await assert.rejects(() => api.ui.delivery({ key: "calendar.1", courier: { kind: "sprite", name: "courier" }, title: "Event", detail: "Soon", expiresAt: Date.now() + 60_000 }), /ui:delivery/);
  const record = { ...store.getRecord("plug")!, approvedPermissions: [...store.getRecord("plug")!.approvedPermissions, "ui:delivery" as const] };
  store.upsertRecord(record);
  const approved = bridge.createApi(record, manifest({ permissions: record.approvedPermissions as OpenPetsJavascriptPluginManifest["permissions"] }));
  await assert.rejects(() => approved.ui.delivery({ key: "calendar.1", courier: { kind: "sprite", name: "courier" }, title: "Event", detail: "Soon", expiresAt: Date.now() + 60_000, x: 1 }), /Invalid delivery descriptor field/);
  const handle = await approved.ui.delivery({ key: "calendar.1", courier: { kind: "sprite", name: "courier" }, title: "Event", detail: "Soon", expiresAt: Date.now() + 60_000 });
  let dismissed = false;
  approved.ui.deliverySubscribe(handle.deliveryId, () => { dismissed = true; });
  bridge.clearPlugin("plug");
  assert.equal(capabilities.delivery.teardowns, 1);
  capabilities.delivery.dismiss?.("plugin-stopped");
  assert.equal(dismissed, false);
});

await scenario("delivery re-registration retires obsolete handles and callbacks", async ({ bridge, store, capabilities }) => {
  const record = { ...store.getRecord("plug")!, approvedPermissions: [...store.getRecord("plug")!.approvedPermissions, "ui:delivery" as const] };
  store.upsertRecord(record);
  const api = bridge.createApi(record, manifest({ permissions: record.approvedPermissions as OpenPetsJavascriptPluginManifest["permissions"] }));
  const first = await api.ui.delivery({ key: "calendar.1", courier: { kind: "sprite", name: "courier" }, title: "First", detail: "Soon", expiresAt: Date.now() + 60_000 });
  let firstDismissals = 0;
  assert.deepEqual(api.ui.deliverySubscribe(first.deliveryId, () => { firstDismissals += 1; }), { ok: true });
  const second = await api.ui.delivery({ key: "calendar.1", courier: { kind: "sprite", name: "courier" }, title: "Updated", detail: "Later", expiresAt: Date.now() + 60_000 });
  assert.deepEqual(api.ui.deliverySubscribe(first.deliveryId, () => { firstDismissals += 1; }), { ok: false });
  await api.ui.deliveryDismiss(first.deliveryId);
  assert.equal(firstDismissals, 0);
  let secondReason: string | undefined;
  assert.deepEqual(api.ui.deliverySubscribe(second.deliveryId, (reason) => { secondReason = reason; }), { ok: true });
  capabilities.delivery.dismiss?.("click");
  assert.equal(firstDismissals, 0);
  assert.equal(secondReason, "click");
  assert.deepEqual(api.ui.deliverySubscribe(second.deliveryId, () => undefined), { ok: false });
});

await scenario("late delivery registration is dismissed after generation clear", async ({ bridge, store, capabilities }) => {
  const record = { ...store.getRecord("plug")!, approvedPermissions: [...store.getRecord("plug")!.approvedPermissions, "ui:delivery" as const] };
  store.upsertRecord(record);
  const api = bridge.createApi(record, manifest({ permissions: record.approvedPermissions as OpenPetsJavascriptPluginManifest["permissions"] }));
  let release!: (handle: PluginDeliveryHostHandle) => void;
  let dismissals = 0;
  capabilities.delivery.register = async () => new Promise<PluginDeliveryHostHandle>((resolve) => { release = resolve; });
  const pending = api.ui.delivery({ key: "calendar.1", courier: { kind: "sprite", name: "courier" }, title: "Pending", detail: "Soon", expiresAt: Date.now() + 60_000 });
  await Promise.resolve();
  bridge.clearPlugin("plug");
  release({ dismiss: () => { dismissals += 1; }, onDismiss: () => undefined });
  await pending;
  assert.equal(dismissals, 1);
});

await scenario("stale network:local approval is denied after manifest removal", async ({ bridge, store }) => {
  const localHost = "127.0.0.1:18765";
  const record = {
    ...store.getRecord("plug")!,
    approvedPermissions: ["network" as const, "network:local" as const],
    approvedNetworkHosts: [localHost],
  };
  store.upsertRecord(record);
  // Manifest no longer declares network:local — intersection must drop the stale approval.
  const api = bridge.createApi(record, manifest({ permissions: ["network"], network: { hosts: [localHost] } }));
  await assert.rejects(() => api.net.fetch(`http://${localHost}/status`), /HTTPS|network:local|not public|restricted/);
});

await scenario("bare host approval does not authorize a non-default URL port", async ({ bridge, store }) => {
  const record = {
    ...store.getRecord("plug")!,
    approvedPermissions: ["network" as const],
    approvedNetworkHosts: ["1.1.1.1"],
  };
  store.upsertRecord(record);
  const api = bridge.createApi(record, manifest({ permissions: ["network"], network: { hosts: ["1.1.1.1"] } }));
  await assert.rejects(() => api.net.fetch("https://1.1.1.1:8443/"), /host is not approved/);
});

await scenario("legacy http.fetch stays GET-only even when network:write is approved", async ({ bridge, store }) => {
  const record = {
    ...store.getRecord("plug")!,
    approvedPermissions: ["network" as const, "network:write" as const],
    approvedNetworkHosts: ["1.1.1.1"],
  };
  store.upsertRecord(record);
  const api = bridge.createApi(record, manifest({ permissions: ["network", "network:write"], network: { hosts: ["1.1.1.1"] } }));
  await assert.rejects(() => api.http.fetch("https://1.1.1.1/", { method: "POST" }), /only supports GET/);
});

await scenario("network rejects URL credentials before attempting a fetch", async ({ bridge, store }) => {
  const restore = setPluginSdkNetworkTestHooks({ fetch: async () => { throw new Error("fetch should not be called"); } });
  try {
    const record = { ...store.getRecord("plug")!, approvedPermissions: ["network" as const], approvedNetworkHosts: ["example.com"] };
    store.upsertRecord(record);
    const api = bridge.createApi(record, manifest({ permissions: ["network"], network: { hosts: ["example.com"] } }));
    await assert.rejects(() => api.net.fetch("https://user:password@example.com/"), /credentials are not allowed/);
  } finally {
    restore();
  }
});

await scenario("net.stream reports and propagates a throwing bridge callback", async ({ bridge, store }) => {
  let canceled = false;
  const body = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new Uint8Array([1])); },
    cancel() { canceled = true; },
  });
  const restore = setPluginSdkNetworkTestHooks({ fetch: async () => ({ status: 200, ok: true, headers: new Headers(), body }) as never });
  try {
    const record = { ...store.getRecord("plug")!, approvedPermissions: ["network" as const], approvedNetworkHosts: ["1.1.1.1"] };
    store.upsertRecord(record);
    const api = bridge.createApi(record, manifest({ permissions: ["network"], network: { hosts: ["1.1.1.1"] } }));
    await assert.rejects(
      () => api.net.stream("https://1.1.1.1/", { method: "GET" }, () => { throw new Error("bridge callback failed"); }),
      /bridge callback failed/,
    );
    assert.equal(canceled, true);
    assert.equal(bridge.getInspectorState("plug").lastError, "bridge callback failed");
  } finally {
    restore();
  }
});

await scenario("net.stream awaits async callback rejection, cancels, and reports it once", async ({ bridge, store, errors }) => {
  let canceled = false;
  const body = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new Uint8Array([1])); },
    cancel() { canceled = true; },
  });
  const restore = setPluginSdkNetworkTestHooks({ fetch: async () => ({ status: 200, ok: true, headers: new Headers(), body }) as never });
  try {
    const record = { ...store.getRecord("plug")!, approvedPermissions: ["network" as const], approvedNetworkHosts: ["1.1.1.1"] };
    store.upsertRecord(record);
    const api = bridge.createApi(record, manifest({ permissions: ["network"], network: { hosts: ["1.1.1.1"] } }));
    await assert.rejects(
      () => api.net.stream("https://1.1.1.1/", { method: "GET" }, async () => {
        await Promise.resolve();
        throw new Error("async bridge callback failed");
      }),
      /async bridge callback failed/,
    );
    assert.equal(canceled, true);
    assert.deepEqual(errors, ["async bridge callback failed"]);
    assert.equal(bridge.getInspectorState("plug").lastError, "async bridge callback failed");
  } finally {
    restore();
  }
});

await scenario("clear aborts every network route and a new generation succeeds", async ({ bridge, store }) => {
  const host = "1.1.1.1";
  const record = {
    ...store.getRecord("plug")!,
    approvedPermissions: ["network"] as const,
    approvedNetworkHosts: [host],
  };
  store.upsertRecord(record);
  let fresh = false;
  let aborted = 0;
  const restore = setPluginSdkNetworkTestHooks({
    fetch: async (_input, init) => {
      if (fresh) return new Response("fresh", { status: 200 }) as never;
      const signal = (init as { signal?: AbortSignal } | undefined)?.signal;
      return new Promise<never>((_resolve, reject) => {
        signal?.addEventListener("abort", () => { aborted += 1; reject(new Error("underlying request aborted")); }, { once: true });
      });
    },
  });
  try {
    const api = bridge.createApi(record, manifest({ permissions: ["network"], network: { hosts: [host] } }));
    const pending = [
      api.net.fetch(`https://${host}/fetch`),
      api.net.stream(`https://${host}/stream`, { method: "GET" }, () => undefined),
      api.http.fetch(`https://${host}/legacy`),
    ];
    await new Promise<void>((resolve) => setImmediate(resolve));
    const cleanup = bridge.clearPlugin("plug");
    await Promise.all(pending.map((request) => assert.rejects(request, /Plugin is no longer active\./)));
    await cleanup;
    assert.equal(aborted, 3);

    fresh = true;
    const current = store.getRecord("plug")!;
    const freshApi = bridge.createApi(current, manifest({ permissions: ["network"], network: { hosts: [host] } }));
    assert.equal((await freshApi.net.fetch(`https://${host}/fresh`)).text, "fresh");
  } finally {
    restore();
  }
});

await scenario("a successful network response racing clear is rejected as inactive", async ({ bridge, store }) => {
  const host = "1.1.1.1";
  const record = { ...store.getRecord("plug")!, approvedPermissions: ["network"] as const, approvedNetworkHosts: [host] };
  store.upsertRecord(record);
  let closeStarted!: () => void;
  let releaseClose!: () => void;
  const closeStartedPromise = new Promise<void>((resolve) => { closeStarted = resolve; });
  const closePromise = new Promise<void>((resolve) => { releaseClose = resolve; });
  const agent = new Agent();
  Object.defineProperty(agent, "close", { configurable: true, value: () => { closeStarted(); return closePromise; } });
  Object.defineProperty(agent, "destroy", { configurable: true, value: () => { releaseClose(); } });
  const restore = setPluginSdkNetworkTestHooks({ createAgent: () => agent, fetch: async () => new Response("ok", { status: 200 }) as never });
  try {
    const api = bridge.createApi(record, manifest({ permissions: ["network"], network: { hosts: [host] } }));
    const response = api.net.fetch(`https://${host}/race`);
    await closeStartedPromise;
    const cleanup = bridge.clearPlugin("plug");
    await assert.rejects(response, /Plugin is no longer active\./);
    await cleanup;
  } finally {
    releaseClose();
    restore();
  }
});

await scenario("old-generation cleanup cannot remove replacement network tracking", async ({ bridge, store }) => {
  const host = "1.1.1.1";
  const record = { ...store.getRecord("plug")!, approvedPermissions: ["network"] as const, approvedNetworkHosts: [host] };
  store.upsertRecord(record);
  let oldDestroyStarted!: () => void;
  let releaseOldDestroy!: () => void;
  let oldFetchStarted!: () => void;
  let freshFetchStarted!: () => void;
  const oldDestroyStartedPromise = new Promise<void>((resolve) => { oldDestroyStarted = resolve; });
  const oldDestroyPromise = new Promise<void>((resolve) => { releaseOldDestroy = resolve; });
  const oldFetchStartedPromise = new Promise<void>((resolve) => { oldFetchStarted = resolve; });
  const freshFetchStartedPromise = new Promise<void>((resolve) => { freshFetchStarted = resolve; });
  const oldAgent = new Agent();
  Object.defineProperty(oldAgent, "destroy", { configurable: true, value: () => { oldDestroyStarted(); return oldDestroyPromise; } });
  const freshAgent = new Agent();
  Object.defineProperty(freshAgent, "destroy", { configurable: true, value: () => undefined });
  let agentCount = 0;
  const restore = setPluginSdkNetworkTestHooks({
    createAgent: () => ++agentCount === 1 ? oldAgent : freshAgent,
    fetch: async (_input, init) => {
      if (agentCount === 1) oldFetchStarted();
      else freshFetchStarted();
      return new Promise<never>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("underlying request aborted")), { once: true });
      });
    },
  });
  try {
    const oldApi = bridge.createApi(record, manifest({ permissions: ["network"], network: { hosts: [host] } }));
    const oldRequest = oldApi.net.fetch(`https://${host}/old`);
    await oldFetchStartedPromise;
    const oldCleanup = bridge.clearPlugin("plug");
    await oldDestroyStartedPromise;

    const current = store.getRecord("plug")!;
    const freshApi = bridge.createApi(current, manifest({ permissions: ["network"], network: { hosts: [host] } }));
    const freshRequest = freshApi.net.fetch(`https://${host}/fresh`);
    await freshFetchStartedPromise;

    const oldRequestFailure = assert.rejects(oldRequest, /Plugin is no longer active\./);
    releaseOldDestroy();
    await oldCleanup;
    await oldRequestFailure;

    const freshCleanup = bridge.clearPlugin("plug");
    await assert.rejects(freshRequest, /Plugin is no longer active\./);
    await freshCleanup;
  } finally {
    releaseOldDestroy();
    restore();
  }
});

await scenario("approved bare hostname does not approve a newly declared host:port entry", async ({ bridge, store }) => {
  const record = {
    ...store.getRecord("plug")!,
    approvedPermissions: ["network" as const, "network:local" as const],
    approvedNetworkHosts: ["127.0.0.1"],
  };
  store.upsertRecord(record);
  const api = bridge.createApi(record, manifest({
    permissions: ["network", "network:local"],
    network: { hosts: ["127.0.0.1:9876"] },
  }));
  await assert.rejects(() => api.net.fetch("http://127.0.0.1:9876/"), /host is not approved/);
});

await scenario("assistant registration is explicit and does not require a permission", async ({ api, bridge }) => {
  let calls = 0;
  api.assistant.registerCapability({
    id: "focus.start",
    label: "Start focus",
    description: "Start a focus session.",
    inputSchema: {
      type: "object",
      properties: { minutes: { type: "integer", minimum: 1, maximum: 120 } },
      required: ["minutes"],
      additionalProperties: false,
    },
  }, async (input: Record<string, unknown>) => { calls += 1; return { started: true, minutes: input.minutes }; });

  const discovered = bridge.getAssistantCapabilities("plug");
  assert.equal(discovered.length, 1);
  assert.deepEqual(bridge.getInspectorState("plug").assistantCapabilities, [
    { id: "focus.start", label: "Start focus", description: "Start a focus session." },
  ]);
  assert.deepEqual(discovered[0]?.capability, {
    id: "focus.start",
    label: "Start focus",
    description: "Start a focus session.",
    inputSchema: {
      type: "object",
      properties: { minutes: { type: "integer", minimum: 1, maximum: 120 } },
      required: ["minutes"],
      additionalProperties: false,
    },
  });
  assert.deepEqual(await bridge.executeAssistantCapability(discovered[0]!.handle, { minutes: 25 }), { started: true, minutes: 25 });
  assert.equal(calls, 1);
});

await scenario("assistant schema rejects unsupported and oversized descriptors", ({ api }) => {
  assert.throws(() => api.assistant.registerCapability({ id: "bad", description: "Bad", inputSchema: { type: "object", anyOf: [] } as never }, () => ({})), /Unsupported assistant capability schema keyword/);
  assert.throws(() => api.assistant.registerCapability({ id: "bad", description: "Bad", inputSchema: { type: "array", items: { type: "string" } } as never }, () => ({})), /inputSchema must have type object/);
  assert.throws(() => api.assistant.registerCapability({ id: "bad id", description: "Bad", inputSchema: { type: "object" } }, () => ({})), /Invalid assistant capability id/);
  assert.throws(() => api.assistant.registerCapability({ id: "bad", label: " ", description: "Bad", inputSchema: { type: "object" } }, () => ({})), /Invalid assistant capability label/);
  assert.throws(() => api.assistant.registerCapability({ id: "bad", label: "x".repeat(pluginSdkQuotas.assistantCapabilityLabelChars + 1), description: "Bad", inputSchema: { type: "object" } }, () => ({})), /Invalid assistant capability label/);
  assert.throws(() => api.assistant.registerCapability({ id: "bad", description: " ", inputSchema: { type: "object" } }, () => ({})), /Invalid assistant capability description/);
  assert.throws(() => api.assistant.registerCapability({ id: "bad", description: "Bad", inputSchema: { type: "object", properties: { value: { type: "string", maxLength: pluginSdkQuotas.assistantStringChars + 1 } } } }, () => ({})), /Invalid assistant capability schema maxLength/);
  assert.throws(() => api.assistant.registerCapability({ id: "bad", description: "Bad", inputSchema: { type: "object", properties: { value: { type: "string", unsupported: true } as never } } }, () => ({})), /Unsupported assistant capability schema keyword/);
  assert.throws(() => api.assistant.registerCapability({ id: "bad", description: "Bad", inputSchema: { type: "object", properties: { value: { type: "integer", enum: ["wrong"] } as never } } }, () => ({})), /enum values must match type integer/);
  assert.throws(() => api.assistant.registerCapability({ id: "bad", description: "Bad", inputSchema: { type: "object", properties: { value: { type: "boolean", const: "yes" } as never } } }, () => ({})), /const must match type boolean/);
  assert.throws(() => api.assistant.registerCapability({ id: "bad", description: "Bad", inputSchema: { type: "object", properties: Object.fromEntries(Array.from({ length: pluginSdkQuotas.assistantObjectProperties + 1 }, (_, index) => [`p${index}`, { type: "string" }])) } }, () => ({})), /too many properties/);
  assert.throws(() => api.assistant.registerCapability({ id: "bad", description: "Bad", inputSchema: { type: "object", properties: { value: { type: "string", enum: Array.from({ length: pluginSdkQuotas.assistantEnumValues }, () => "x".repeat(pluginSdkQuotas.assistantStringChars)) } } } }, () => ({})), /inputSchema is too large/);
  let deepSchema: Record<string, unknown> = { type: "string" };
  for (let depth = 0; depth <= pluginSdkQuotas.assistantSchemaDepth; depth += 1) deepSchema = { type: "object", properties: { child: deepSchema } };
  assert.throws(() => api.assistant.registerCapability({ id: "bad", description: "Bad", inputSchema: deepSchema as never }, () => ({})), /too deeply nested|Invalid assistant capability schema/);
});

await scenario("assistant schema validates input before invoking the handler", async ({ api, bridge }) => {
  let calls = 0;
  api.assistant.registerCapability({
    id: "reminder.create",
    description: "Create a reminder.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", minLength: 1, maxLength: 20 },
        minutes: { type: "number", minimum: 1, maximum: 120 },
        tags: { type: "array", items: { type: "string", maxLength: 10 }, minItems: 1, maxItems: 2 },
        mode: { type: "string", enum: ["normal", "urgent"] },
        fixed: { type: "boolean", const: true },
      },
      required: ["title", "minutes"],
      additionalProperties: false,
    },
  }, async () => { calls += 1; return { ok: true }; });

  await assert.rejects(() => bridge.executeAssistantCapability(assistantHandle(bridge, "reminder.create"), { minutes: 20 }), /title is required/);
  let missingError: unknown;
  try {
    await bridge.executeAssistantCapability(assistantHandle(bridge, "reminder.create"), { minutes: 20 });
  } catch (error) {
    missingError = error;
  }
  assert.equal((missingError as { missingInformation?: boolean }).missingInformation, true, "required input errors are explicitly classified");
  await assert.rejects(() => bridge.executeAssistantCapability(assistantHandle(bridge, "reminder.create"), { title: "x", minutes: 0 }), /below minimum/);
  await assert.rejects(() => bridge.executeAssistantCapability(assistantHandle(bridge, "reminder.create"), { title: "x", minutes: "20" }), /must be a number/);
  await assert.rejects(() => bridge.executeAssistantCapability(assistantHandle(bridge, "reminder.create"), { title: "x", minutes: 20, extra: true }), /unsupported property/);
  await assert.rejects(() => bridge.executeAssistantCapability(assistantHandle(bridge, "reminder.create"), { title: "x", minutes: 20, tags: [] }), /invalid item count/);
  const sparseTags: string[] = [];
  sparseTags.length = 1;
  await assert.rejects(() => bridge.executeAssistantCapability(assistantHandle(bridge, "reminder.create"), { title: "x", minutes: 20, tags: sparseTags }), /sparse arrays/);
  await assert.rejects(() => bridge.executeAssistantCapability(assistantHandle(bridge, "reminder.create"), { title: "x", minutes: 20, mode: "unknown" }), /enum value/);
  await assert.rejects(() => bridge.executeAssistantCapability(assistantHandle(bridge, "reminder.create"), { title: "x", minutes: 20, fixed: false }), /const/);
  await assert.rejects(() => bridge.executeAssistantCapability(assistantHandle(bridge, "reminder.create"), { title: "x", minutes: 20, toString: "inherited" }), /unsupported property/);
  assert.equal(calls, 0);
  assert.deepEqual(await bridge.executeAssistantCapability(assistantHandle(bridge, "reminder.create"), { title: "x", minutes: 20, tags: ["work"] }), { ok: true });
  assert.equal(calls, 1);

  const runtime: PetAssistantCapabilityRuntime = {
    snapshot: () => ({ capabilities: bridge.getAssistantCapabilities("plug") as never }),
    execute: async (handle, input) => {
      try {
        return { ok: true, result: await bridge.executeAssistantCapability(handle as never, input) };
      } catch (error) {
        return assistantCapabilityFailure(error);
      }
    },
  };
  const discovered = bridge.getAssistantCapabilities("plug");
  const service = new PetAssistantService({
    generate: (request) => request.messages.some((message) => message.role === "tool")
      ? { type: "text" as const, text: "I need the title." }
      : { type: "tool-calls" as const, toolCalls: [{ id: "missing-title", name: petAssistantToolName("plug", "reminder.create"), arguments: { minutes: 20 } }] },
  }, runtime);
  const result = await service.startTurn(PET_ASSISTANT_CONVERSATION_ID, "Create a reminder.");
  assert.equal(result.toolOutcomes?.[0]?.result.status, "rejected");
  const toolResult = result.toolOutcomes?.[0]?.result;
  assert.equal(toolResult?.status === "rejected" && toolResult.missingInformation, true, "bridge error metadata reaches the canonical service outcome");
  assert.equal(feedbackForAssistantEvent({ type: "terminal", sequence: 1, result })?.state, "missing-information", "canonical feedback uses the preserved discriminator");
  assert.equal(discovered.length, 1);
});

await scenario("assistant capability quota and unregister/re-register semantics are enforced", async ({ api, bridge }) => {
  for (let index = 0; index < pluginSdkQuotas.assistantCapabilities; index += 1) {
    api.assistant.registerCapability({ id: `cap-${index}`, description: "Capability", inputSchema: { type: "object" } }, async () => ({ version: 1 }));
  }
  assert.throws(() => api.assistant.registerCapability({ id: "one-too-many", description: "Capability", inputSchema: { type: "object" } }, () => ({})), /assistant capability quota exceeded/);
  await api.assistant.unregisterCapability("cap-0");
  api.assistant.registerCapability({ id: "one-too-many", description: "Capability", inputSchema: { type: "object" } }, async () => ({ version: 2 }));
  assert.deepEqual(await bridge.executeAssistantCapability(assistantHandle(bridge, "one-too-many"), {}), { version: 2 });
});

await scenario("assistant results are structured, JSON-safe, bounded, and timeout-limited", async ({ api, bridge }) => {
  api.assistant.registerCapability({ id: "invalid-array", description: "Capability", inputSchema: { type: "object" } }, () => [] as never);
  await assert.rejects(() => bridge.executeAssistantCapability(assistantHandle(bridge, "invalid-array"), {}), /result must be an object/);

  api.assistant.registerCapability({ id: "invalid-circular", description: "Capability", inputSchema: { type: "object" } }, () => {
    const result: Record<string, unknown> = {};
    result.self = result;
    return result;
  });
  await assert.rejects(() => bridge.executeAssistantCapability(assistantHandle(bridge, "invalid-circular"), {}), /circular/);

  api.assistant.registerCapability({ id: "invalid-date", description: "Capability", inputSchema: { type: "object" } }, () => ({ date: new Date() } as never));
  await assert.rejects(() => bridge.executeAssistantCapability(assistantHandle(bridge, "invalid-date"), {}), /JSON-compatible/);

  api.assistant.registerCapability({ id: "invalid-size", description: "Capability", inputSchema: { type: "object" } }, () => ({ text: "x".repeat(pluginSdkQuotas.assistantResultBytes) }));
  await assert.rejects(() => bridge.executeAssistantCapability(assistantHandle(bridge, "invalid-size"), {}), /result.*too large|result.*too long/);

  api.assistant.registerCapability({ id: "handler-error", description: "Capability", inputSchema: { type: "object" } }, () => { throw new Error("handler failed"); });
  await assert.rejects(() => bridge.executeAssistantCapability(assistantHandle(bridge, "handler-error"), {}), /handler failed/);

  api.assistant.registerCapability({ id: "timeout", description: "Capability", inputSchema: { type: "object" } }, () => new Promise<Record<string, unknown>>(() => undefined));
  await assert.rejects(() => bridge.executeAssistantCapability(assistantHandle(bridge, "timeout"), {}), /assistant capability timed out/);
});

await scenario("assistant handlers retain normal plugin permission checks", async ({ bridge, store }) => {
  const restrictedRecord = { ...store.getRecord("plug")!, approvedPermissions: ["events", "pet:reaction", "auth"] as const };
  store.upsertRecord(restrictedRecord);
  const restrictedApi = bridge.createApi(restrictedRecord, manifest({ permissions: restrictedRecord.approvedPermissions as unknown as OpenPetsJavascriptPluginManifest["permissions"] }));
  restrictedApi.assistant.registerCapability({ id: "needs-storage", description: "Capability", inputSchema: { type: "object" } }, async () => {
    restrictedApi.storage.set("key", "value");
    return { ok: true };
  });
  await assert.rejects(() => bridge.executeAssistantCapability(assistantHandle(bridge, "needs-storage"), {}), /storage/);
  restrictedApi.assistant.registerCapability({ id: "needs-status", description: "Capability", inputSchema: { type: "object" } }, async () => {
    restrictedApi.status.clear();
    return { ok: true };
  });
  await assert.rejects(() => bridge.executeAssistantCapability(assistantHandle(bridge, "needs-status"), {}), /status/);
  restrictedApi.assistant.registerCapability({ id: "needs-commands", description: "Capability", inputSchema: { type: "object" } }, async () => {
    restrictedApi.commands.unregister("missing");
    return { ok: true };
  });
  await assert.rejects(() => bridge.executeAssistantCapability(assistantHandle(bridge, "needs-commands"), {}), /commands/);

  const approvedRecord = { ...store.getRecord("plug")!, approvedPermissions: ["storage"] as const };
  store.upsertRecord(approvedRecord);
  const approvedApi = bridge.createApi(approvedRecord, manifest({ permissions: ["storage"] }));
  approvedApi.assistant.registerCapability({ id: "needs-storage", description: "Capability", inputSchema: { type: "object" } }, async () => {
    approvedApi.storage.set("key", "value");
    return { ok: true };
  });
  assert.deepEqual(await bridge.executeAssistantCapability(assistantHandle(bridge, "needs-storage"), {}), { ok: true });
});

await scenario("assistant clear and generation replacement revoke stale APIs and results", async ({ api, bridge, store }) => {
  let release!: (result: Record<string, unknown>) => void;
  api.assistant.registerCapability({ id: "slow", description: "Capability", inputSchema: { type: "object" } }, () => new Promise<Record<string, unknown>>((resolve) => { release = resolve; }));
  const pending = bridge.executeAssistantCapability(assistantHandle(bridge, "slow"), {});
  await Promise.resolve();
  bridge.clearPlugin("plug");
  assert.deepEqual(bridge.getAssistantCapabilities("plug"), []);
  assert.throws(() => api.assistant.registerCapability({ id: "stale", description: "Capability", inputSchema: { type: "object" } }, () => ({})), /no longer active/);

  const current = store.getRecord("plug")!;
  const freshApi = bridge.createApi(current, manifest());
  freshApi.assistant.registerCapability({ id: "slow", description: "Capability", inputSchema: { type: "object" } }, async () => ({ fresh: true }));
  await assert.rejects(async () => { release({ stale: true }); await pending; }, /no longer active/);
  assert.deepEqual(await bridge.executeAssistantCapability(assistantHandle(bridge, "slow"), {}), { fresh: true });
  assert.throws(() => api.assistant.unregisterCapability("slow"), /no longer active/);
});

await scenario("assistant handler is not started after generation clear", async ({ api, bridge }) => {
  let calls = 0;
  api.assistant.registerCapability({ id: "not-started", description: "Capability", inputSchema: { type: "object" } }, async () => { calls += 1; return { ok: true }; });
  const pending = bridge.executeAssistantCapability(assistantHandle(bridge, "not-started"), {});
  bridge.clearPlugin("plug");
  await assert.rejects(() => pending, /no longer active/);
  assert.equal(calls, 0);
});

await scenario("scheduled callbacks that fail only because no companion is visible do not mark the plugin broken", async ({ store }) => {
  const scheduled: Array<() => void> = [];
  const errors: string[] = [];
  const capabilities = createTestCapabilities();
  capabilities.bubbles.show = async () => {
    throw new Error("No visible, available companion presenter for plugin plug.");
  };
  const bridge = new PluginSdkBridge({
    stateStore: store,
    petApi: { speak() {}, moveBy() {}, wander() {}, moveToHome() {} },
    scheduler: {
      setTimeout: (fn) => {
        scheduled.push(fn);
        return { cancel() {} };
      },
    },
    capabilities,
    onError: (_id, reason) => errors.push(reason),
  });
  const record: PluginStateRecord = {
    ...store.getRecord("plug")!,
    approvedPermissions: ["schedule", "pet:speak"],
  };
  store.upsertRecord(record);
  const api = bridge.createApi(record, manifest({ permissions: ["schedule", "pet:speak"] }));

  api.schedule.once("no-presenter-tick", 10, async () => {
    await api.pet.speak("hello");
  });
  assert.equal(scheduled.length, 1);
  scheduled[0]!();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(errors, [], "missing companion presenter must not mark plugin broken");

  api.schedule.once("real-bug-tick", 10, async () => {
    throw new Error("unexpected plugin failure");
  });
  assert.equal(scheduled.length, 2);
  scheduled[1]!();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(errors, ["unexpected plugin failure"]);
});

type ScenarioContext = {
  api: ReturnType<PluginSdkBridge["createApi"]>;
  bridge: PluginSdkBridge;
  store: PluginStateStore;
  capabilities: TestCapabilities;
  errors: string[];
};

function assistantHandle(bridge: PluginSdkBridge, capabilityId: string) {
  const capability = bridge.getAssistantCapabilities("plug").find((entry) => entry.capability.id === capabilityId);
  assert.ok(capability, `Expected assistant capability ${capabilityId}.`);
  return capability.handle;
}

async function scenario(name: string, run: (context: ScenarioContext) => Promise<void> | void): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "openpets-plugin-sdk-"));
  try {
    const store = new PluginStateStore({ statePath: join(root, "state.json") });
    store.initialize();
    const record: PluginStateRecord = {
      id: "plug",
      version: "1.0.0",
      manifestPath: join(root, "openpets.plugin.json"),
      installPath: root,
      source: "local",
      manifestVersion: 3,
      runtime: "javascript",
      sdkVersion: "3.0.0",
      enabled: true,
      approvedPermissions: ["commands", "events", "storage", "pet:reaction", "auth"],
      config: {},
    };
    store.upsertRecord(record);
    const capabilities = createTestCapabilities();
    const errors: string[] = [];
    const bridge = new PluginSdkBridge({
      stateStore: store,
      petApi: { speak() {}, moveBy() {}, wander() {}, moveToHome() {} },
      scheduler: { setTimeout: () => ({ cancel() {} }) },
      capabilities,
      onError: (_id, reason) => errors.push(reason),
    });
    const api = bridge.createApi(record, manifest());
    await run({ api, bridge, store, capabilities, errors });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

type TestCapabilities = PluginHostCapabilities & { events: PluginHostCapabilities["events"] & { subscribed: string[] }; delivery: PluginHostCapabilities["delivery"] & { teardowns: number; dismiss?: (reason: "click" | "manual" | "expired" | "plugin-stopped") => void } };

function createTestCapabilities(): TestCapabilities {
  return {
    presentations: {
      list: () => [],
      onChange: () => () => undefined,
      resolveIdentity: (_pluginId, id) => id ?? "default-id",
      resolve: (_pluginId, id) => ({ companionId: id ?? "default-id", engine: {
        capabilities: async () => ({ available: false }),
        perform: async (_owner, action) => ({ requestId: "unsupported", companionId: null, actionId: action, status: "unsupported" }),
        holdState: async () => { throw new Error("Unavailable"); },
      } }),
      invalidateOwner: () => undefined,
    },
    bubbles: { show: async () => ({ id: "bubble", update: async () => undefined, dismiss: async () => undefined, pin: async () => undefined, unpin: async () => undefined }) },
    audio: { play: async () => undefined, importUserSound: async (_pluginId, _fileId, opts) => ({ kind: "user-sound", id: "0".repeat(32), name: opts?.name }), forgetUserSound: async () => undefined, stop: async () => undefined, stopOwner: () => undefined },
    events: { subscribed: [], subscribe(event) { this.subscribed.push(event); return () => undefined; } },
    pets: {
      show: async () => undefined,
      hide: async () => undefined,
      setScale: async () => undefined,
      cancelMove: async () => undefined,
      clearMovementOwner: () => undefined,
      moveBy: async () => undefined,
      wander: async () => undefined,
      moveToHome: async () => undefined,
      moveTo: async () => undefined,
      setAutomaticMovement: async () => undefined,
      followCursor: async () => undefined,
      physics: async () => undefined,
      getState: async () => ({ position: { x: 0, y: 0 }, bounds: { x: 0, y: 0, width: 0, height: 0 }, visible: true, dragging: false }),
      onTick: () => () => undefined,
    },
    toast: async () => undefined,
    notify: async () => undefined,
    panels: { open: async () => ({ id: "panel", show: async () => undefined, hide: async () => undefined, postMessage: async () => undefined, close: async () => undefined }) },
    session: { open: async () => ({ update: async () => undefined, pause: async () => undefined, resume: async () => undefined, stop: async () => undefined, close: async () => undefined }) },
    delivery: { teardowns: 0, async register(_pluginId, _descriptor) { let handler: ((reason: "click" | "manual" | "expired" | "plugin-stopped") => void) | undefined; this.dismiss = (reason) => handler?.(reason); return { dismiss: () => this.dismiss?.("manual"), onDismiss: (next) => { handler = next; } }; }, teardown() { this.teardowns += 1; } },
    secrets: { get: async () => undefined, set: async () => undefined, delete: async () => undefined, has: async () => false },
    ai: { available: async () => false, complete: async () => ({ text: "" }), stream: async () => ({ text: "" }) },
    voice: { speak: async () => undefined, listen: async () => ({ text: "" }) },
    auth: { oauth: async () => ({ accessToken: "" }), refresh: async () => ({ accessToken: "" }), signOut: async () => undefined },
    files: { pick: async () => [], read: async () => "", save: async () => undefined },
    system: { info: async () => ({ platform: "mac", locale: "en-US", timezone: "UTC", theme: "light", appVersion: "0.0.0", online: true }), metrics: async () => ({ cpuPercent: 0, memUsedPercent: 0 }), openExternal: async () => undefined, readClipboardText: async () => "", writeClipboardText: async () => undefined },
    settings: { audioAllowed: () => true, dynamicSpeechAllowed: () => false, voiceAllowed: () => true, listenAllowed: () => false, inQuietHours: () => false },
  };
}

function manifest(patch: Partial<OpenPetsJavascriptPluginManifest> = {}): OpenPetsJavascriptPluginManifest {
  return {
    manifestVersion: 3,
    id: "plug",
    name: "Plug",
    version: "1.0.0",
    runtime: "javascript",
    sdkVersion: "3.0.0",
    entry: "index.js",
    permissions: patch.permissions ?? ["commands", "events", "storage", "pet:reaction", "auth"],
    assets: { icons: { focus: "assets/focus.svg" } },
    ...(patch.network === undefined ? {} : { network: patch.network }),
    ...(patch.auth === undefined ? {} : { auth: patch.auth }),
  };
}
