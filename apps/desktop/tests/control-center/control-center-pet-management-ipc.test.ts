import assert from "node:assert/strict";

import { createTypedControlCenterRegistrar } from "../../src/control-center/control-center-ipc-registrar.js";
import {
  installControlCenterPetManagementIpcHandlers,
  type ControlCenterPetManagementIpcDependencies,
} from "../../src/control-center/control-center-pet-management-ipc.js";
import type { ControlCenterIpcSenderEvent } from "../../src/ipc/control-center-ipc-contract.js";

const channels = [
  "openpets:get-pets-state",
  "openpets:get-catalog",
  "openpets:get-motion-catalog",
  "openpets:get-motion-unlocks",
  "openpets:claim-motion-unlock",
  "openpets:start-primary-fetch",
  "openpets:get-catalog-page",
  "openpets:get-catalog-search",
  "openpets:get-catalog-insights",
  "openpets:record-catalog-pet-view",
  "openpets:set-pet-favorite",
  "openpets:set-pet-rating",
  "openpets:set-default-pet",
  "openpets:set-pet-pool-order",
  "openpets:get-pet-wardrobe",
  "openpets:get-pet-model-facts",
  "openpets:get-pet-model",
  "openpets:update-pet-accessory",
  "openpets:get-pet-animations",
  "openpets:get-pet-animation-clip",
  "openpets:update-pet-wardrobe",
  "openpets:retry-pet-outfit",
  "openpets:install-pet-wardrobe",
  "openpets:install-pet",
  "openpets:install-local-pet",
  "openpets:open-gallery",
  "openpets:open-marketplace-page",
  "openpets:remove-pet",
  "openpets:reset-default-pet-position",
] as const;

type Handler = (event: ControlCenterIpcSenderEvent, ...args: unknown[]) => unknown | Promise<unknown>;

const event: ControlCenterIpcSenderEvent = { sender: { id: 7 } };

type Call = { readonly method: string; readonly args: readonly unknown[] };

function createHarness() {
  const handlers = new Map<string, Handler>();
  const calls: Call[] = [];
  const logs: Array<{ readonly level: string; readonly message: string; readonly fields?: Record<string, unknown> }> = [];
  const state = {
    preferences: { defaultPetId: "default" },
    pets: {
      installed: [
        { id: "builtin", builtIn: true, displayName: "Built-in" },
        { id: "personal", builtIn: false, displayName: "Personal" },
        { id: "team", builtIn: false, displayName: "Team", source: { kind: "team" } },
        { id: "broken-layout", builtIn: false, displayName: "Broken layout" },
      ],
    },
  };
  const settings = { settings: true };
  let messageResponse = 2;
  let openDialogResult = { canceled: true, filePaths: [] as string[] };
  let selectedIsDirectory = false;
  let mutationError: Error | null = null;
  const delayedCallbacks: Array<() => void> = [];
  const owners: unknown[] = [];
  const layoutPaths: string[] = [];
  let activeLayouts = 0;
  let maxActiveLayouts = 0;
  const dialogOptions: unknown[] = [];
  const owner = { kind: "owner" };

  const record = (method: string, ...args: unknown[]) => calls.push({ method, args });
  const mutate = async (method: string, value: unknown) => {
    record(method, value);
    if (mutationError) throw mutationError;
    return { from: method };
  };

  const dependencies: ControlCenterPetManagementIpcDependencies = {
    registerHandle: createTypedControlCenterRegistrar({
      handle: (channel, handler) => handlers.set(channel, handler),
      authorizeSender: () => record("authorize"),
    }),
    getOwnerForSender: () => { record("getOwnerForSender"); owners.push(owner); return owner; },
    showMessageBox: async (dialogOwner, options) => {
      record("showMessageBox", dialogOwner, options);
      dialogOptions.push(options);
      return { response: messageResponse };
    },
    showOpenDialog: async (dialogOwner, options) => {
      record("showOpenDialog", dialogOwner, options);
      dialogOptions.push(options);
      return openDialogResult;
    },
    stat: async (path) => {
      record("stat", path);
      return { isDirectory: () => selectedIsDirectory };
    },
    openExternal: async (url) => { record("openExternal", url); },
    setTimeout: (callback, delayMs) => {
      record("setTimeout", delayMs);
      delayedCallbacks.push(callback);
      return { unref: () => record("unref") };
    },
    getAppStateSnapshot: () => { record("getAppStateSnapshot"); return state as never; },
    getSettingsStateSnapshot: () => { record("getSettingsStateSnapshot"); return settings as never; },
    readInstalledPetPresentation: async (petId, source) => {
      record("readInstalledPetPresentation", petId, source);
      layoutPaths.push(`${petId}:${source}`);
      activeLayouts += 1;
      maxActiveLayouts = Math.max(maxActiveLayouts, activeLayouts);
      await Promise.resolve();
      activeLayouts -= 1;
      if (petId === "broken-layout") throw new Error("missing layout");
      if (petId === "dressed") return { format: "motion", previewFormat: "image", previewWidth: 16, previewHeight: 16, capabilities: { outfits: true, activities: false, gaze: false }, motionCapabilities: {}, is3d: false, isPixel: false, changedAt: 1 };
      if (petId === "motion") return { format: "motion", previewFormat: "image", previewWidth: 16, previewHeight: 16, capabilities: { outfits: false, activities: false, gaze: false }, motionCapabilities: {}, is3d: false, isPixel: false, changedAt: 1 };
      return { format: "classic", previewFormat: "atlas", spriteLayout: { petId, source } as never, capabilities: { outfits: false, activities: false, gaze: false } };
    },
    getRequestedPetOutfitId: async () => "raincoat",
    getCatalogUiState: async () => { record("getCatalogUiState"); return { catalog: true } as never; },
    getCatalogPageUiState: async (page) => { record("getCatalogPageUiState", page); return { page } as never; },
    getCatalogSearchUiState: async () => { record("getCatalogSearchUiState"); return { search: true } as never; },
    setDefaultInstalledPet: (petId) => mutate("setDefaultInstalledPet", petId),
    refreshDefaultPetContent: () => record("refreshDefaultPetContent"),
    recoverDefaultPetMouseInterop: (reason) => record("recoverDefaultPetMouseInterop", reason),
    broadcastDashboardRefresh: () => record("broadcastDashboardRefresh"),
    normalizePetPoolOrder: (ids) => { record("normalizePetPoolOrder", ids); return undefined; },
    setPetPoolOrder: (ids) => { record("setPetPoolOrder", ids); return state as never; },
    syncPinnedPets: () => record("syncPinnedPets"),
    getPetWardrobeSnapshot: async (petId) => { record("getPetWardrobeSnapshot", petId); return null; },
    getPetModelSnapshot: async (petId) => { record("getPetModelSnapshot", petId); return null; },
    readInstalledPetModel: async (petId) => { record("readInstalledPetModel", petId); return new Uint8Array([1]); },
    updatePetAccessory: async (petId, accessoryId, choice) => { record("updatePetAccessory", petId, accessoryId, choice); return null; },
    getPetAnimations: async (petId, outfitId) => { record("getPetAnimations", petId, outfitId); return null as never; },
    getPetAnimationClip: async () => new Uint8Array(),
    updatePetWardrobe: async (petId, patch) => { record("updatePetWardrobe", petId, patch); return null; },
    retryPetOutfit: async (petId, outfitId) => { record("retryPetOutfit", petId, outfitId); return null; },
    installPetWardrobe: (petId) => mutate("installPetWardrobe", petId) as never,
    refreshPetWindowsForPetId: (petId, reason) => record("refreshPetWindowsForPetId", petId, reason),
    installPet: (petId) => mutate("installPet", petId) as never,
    installPetFromFolder: (path) => mutate("installPetFromFolder", path) as never,
    installPetFromZipFile: (path) => mutate("installPetFromZipFile", path) as never,
    removePet: (petId) => mutate("removePet", petId) as never,
    resetDefaultPetToInitialPosition: () => record("resetDefaultPetToInitialPosition"),
    logger: {
      debug: (message, fields) => logs.push({ level: "debug", message, fields }),
      error: (message, fields) => logs.push({ level: "error", message, fields }),
    },
  };

  installControlCenterPetManagementIpcHandlers(dependencies);
  return {
    handlers,
    calls,
    logs,
    state,
    settings,
    owners,
    layoutPaths,
    getMaxActiveLayouts: () => maxActiveLayouts,
    dialogOptions,
    delayedCallbacks,
    owner,
    setMessageResponse: (value: number) => { messageResponse = value; },
    setOpenDialogResult: (value: typeof openDialogResult) => { openDialogResult = value; },
    setSelectedIsDirectory: (value: boolean) => { selectedIsDirectory = value; },
    setMutationError: (value: Error | null) => { mutationError = value; },
  };
}

function getHandler(harness: ReturnType<typeof createHarness>, channel: (typeof channels)[number]): Handler {
  const handler = harness.handlers.get(channel);
  assert.ok(handler, `missing handler ${channel}`);
  return handler;
}

assert.deepEqual([...createHarness().handlers.keys()], channels);

{
  const harness = createHarness();
  harness.calls.length = 0;
  harness.handlers.clear();
  installControlCenterPetManagementIpcHandlers({
    ...({} as ControlCenterPetManagementIpcDependencies),
    registerHandle: createTypedControlCenterRegistrar({
      handle: (channel, handler) => harness.handlers.set(channel, handler),
      authorizeSender: () => { throw new Error("unauthorized"); },
    }),
  });
  for (const channel of channels) {
    const args = channel === "openpets:set-pet-pool-order"
      ? [[]]
      : channel === "openpets:update-pet-wardrobe"
        ? [{ petId: "pet", patch: { outfit: "auto" } }]
        : channel.includes("pet") && !channel.includes("pets-state") && !channel.includes("pool")
          ? ["pet"]
          : [];
    await assert.rejects(async () => getHandler(harness, channel)(event, ...args), /unauthorized/);
  }
  assert.deepEqual(harness.calls, [], "authorization is first for every channel");
}

{
  const harness = createHarness();
  harness.state.pets.installed.push({ id: "motion", builtIn: false, displayName: "Motion" });
  harness.state.pets.installed.push({ id: "dressed", builtIn: false, displayName: "Dressed" });
  const snapshot = await getHandler(harness, "openpets:get-pets-state")(event) as {
    readonly pets: { readonly installed: readonly { readonly id: string; readonly format?: string; readonly outfitId?: string; readonly spriteLayout?: unknown; readonly capabilities?: unknown }[] };
  };
  // My pets draws each card in the outfit the pet is set to wear.
  assert.equal(snapshot.pets.installed.find((pet) => pet.id === "dressed")?.outfitId, "raincoat");
  const motion = snapshot.pets.installed.find((pet) => pet.id === "motion");
  assert.equal(motion?.outfitId, undefined);
  assert.equal(motion?.format, "motion");
  assert.equal(motion?.spriteLayout, undefined);
  assert.deepEqual(motion?.capabilities, { outfits: false, activities: false, gaze: false });
  await getHandler(harness, "openpets:retry-pet-outfit")(event, { petId: "motion", outfitId: "coat" });
  assert.deepEqual(harness.calls.find(({ method }) => method === "retryPetOutfit")?.args, ["motion", "coat"]);
  await assert.rejects(async () => getHandler(harness, "openpets:retry-pet-outfit")(event, { petId: "motion" }));
}

{
  const harness = createHarness();
  await getHandler(harness, "openpets:update-pet-accessory")(event, { petId: "cocoa", accessoryId: "scarf", choice: "on" });
  assert.deepEqual(harness.calls.find(({ method }) => method === "updatePetAccessory")?.args, ["cocoa", "scarf", "on"]);
  await assert.rejects(async () => getHandler(harness, "openpets:update-pet-accessory")(event, { petId: "cocoa", choice: "on" }));
  await assert.rejects(async () => getHandler(harness, "openpets:get-pet-model")(event, 7), /Invalid pet id\./);
}

{
  const harness = createHarness();
  assert.deepEqual(await getHandler(harness, "openpets:get-catalog")(event), { catalog: true });
  assert.deepEqual(await getHandler(harness, "openpets:get-catalog-page")(event, 3), { page: 3 });
  await assert.rejects(async () => getHandler(harness, "openpets:get-catalog-page")(event, -1), /Invalid catalog page\./);
  await assert.rejects(async () => getHandler(harness, "openpets:get-catalog-page")(event, 1.5), /Invalid catalog page\./);
  assert.deepEqual(await getHandler(harness, "openpets:get-catalog-search")(event), { search: true });
  const badClaim = await getHandler(harness, "openpets:claim-motion-unlock")(event, "   ") as { readonly ok: boolean };
  assert.equal(badClaim.ok, false);
  const snapshot = await getHandler(harness, "openpets:get-pets-state")(event) as { readonly pets: { readonly installed: readonly { readonly id: string; readonly spriteLayout?: unknown }[] } };
  assert.equal(harness.calls.filter(({ method }) => method === "getAppStateSnapshot").length, 1);
  assert.equal(harness.getMaxActiveLayouts() > 1, true, "installed pet layout enrichment runs in parallel");
  assert.deepEqual(harness.layoutPaths, ["builtin:personal", "personal:personal", "team:team", "broken-layout:personal"]);
  assert.equal(snapshot.pets.installed.find((pet) => pet.id === "broken-layout")?.spriteLayout, undefined);
  assert.ok(snapshot.pets.installed.find((pet) => pet.id === "builtin")?.spriteLayout);
}

{
  const harness = createHarness();
  await getHandler(harness, "openpets:set-default-pet")(event, "personal");
  assert.deepEqual(harness.calls.slice(0, 9).map(({ method }) => method), [
    "authorize", "setDefaultInstalledPet", "refreshDefaultPetContent", "recoverDefaultPetMouseInterop", "setTimeout", "unref", "broadcastDashboardRefresh", "syncPinnedPets", "getAppStateSnapshot",
  ]);
  assert.deepEqual(harness.calls.find(({ method }) => method === "setDefaultInstalledPet")?.args, ["personal"]);
  assert.deepEqual(harness.calls.find(({ method }) => method === "setTimeout")?.args, [500]);
  harness.delayedCallbacks[0]?.();
  assert.equal(harness.calls.at(-1)?.method, "recoverDefaultPetMouseInterop");
  harness.setMutationError(new Error("cannot change"));
  await assert.rejects(async () => getHandler(harness, "openpets:set-default-pet")(event, "personal"), /cannot change/);
  assert.equal(harness.calls.filter(({ method }) => method === "refreshDefaultPetContent").length, 1);
}

{
  const harness = createHarness();
  harness.setMessageResponse(2);
  assert.deepEqual(await getHandler(harness, "openpets:install-local-pet")(event), await getHandler(harness, "openpets:get-pets-state")(event));
  assert.deepEqual(harness.owners, [harness.owner]);
  assert.equal(harness.calls.some(({ method }) => method === "showOpenDialog"), false);
  assert.equal(harness.calls.findIndex(({ method }) => method === "getOwnerForSender") < harness.calls.findIndex(({ method }) => method === "showMessageBox"), true);

  harness.setMessageResponse(0);
  harness.setOpenDialogResult({ canceled: true, filePaths: [] });
  const snapshotsBeforeDialogCancel = harness.calls.filter(({ method }) => method === "getAppStateSnapshot").length;
  await getHandler(harness, "openpets:install-local-pet")(event);
  assert.equal(harness.calls.filter(({ method }) => method === "showMessageBox").length, 2);
  assert.equal(harness.calls.some(({ method }) => method === "showOpenDialog"), true);
  assert.equal(harness.calls.findIndex(({ method }) => method === "showMessageBox") < harness.calls.findIndex(({ method }) => method === "showOpenDialog"), true);
  assert.equal(harness.calls.filter(({ method }) => method === "getAppStateSnapshot").length, snapshotsBeforeDialogCancel + 1);

  harness.setMessageResponse(1);
  harness.setOpenDialogResult({ canceled: false, filePaths: ["/tmp/pet-folder"] });
  harness.setSelectedIsDirectory(true);
  const syncsBeforeFolderInstall = harness.calls.filter(({ method }) => method === "syncPinnedPets").length;
  await getHandler(harness, "openpets:install-local-pet")(event);
  assert.equal(harness.calls.some(({ method, args }) => method === "installPetFromFolder" && args[0] === "/tmp/pet-folder"), true);
  assert.equal(harness.calls.some(({ method }) => method === "refreshDefaultPetContent"), true);
  assert.equal(
    harness.calls.filter(({ method }) => method === "syncPinnedPets").length,
    syncsBeforeFolderInstall + 1,
    "a local install reconciles the pinned pet windows",
  );

  harness.setMessageResponse(0);
  harness.setOpenDialogResult({ canceled: false, filePaths: ["/tmp/pet.zip"] });
  harness.setSelectedIsDirectory(false);
  await getHandler(harness, "openpets:install-local-pet")(event);
  assert.equal(harness.calls.some(({ method, args }) => method === "installPetFromZipFile" && args[0] === "/tmp/pet.zip"), true);

  harness.setMutationError(new Error("bad package"));
  const refreshesBeforeFailure = harness.calls.filter(({ method }) => method === "refreshDefaultPetContent").length;
  await assert.rejects(async () => getHandler(harness, "openpets:install-local-pet")(event), /bad package/);
  assert.equal(harness.logs.some(({ level, message }) => level === "error" && message === "local pet import failed"), true);
  assert.equal(harness.calls.filter(({ method }) => method === "refreshDefaultPetContent").length, refreshesBeforeFailure);
}

{
  const harness = createHarness();
  const installed = await getHandler(harness, "openpets:install-pet")(event, "personal") as { readonly pets: { readonly installed: readonly unknown[] } };
  assert.equal(installed.pets.installed.length, harness.state.pets.installed.length);
  assert.equal(
    harness.calls.some(({ method }) => method === "syncPinnedPets"),
    true,
    "installing a pet reconciles the pinned pet windows",
  );
  const removed = await getHandler(harness, "openpets:remove-pet")(event, "personal") as { readonly pets: { readonly installed: readonly unknown[] } };
  assert.equal(removed.pets.installed.length, harness.state.pets.installed.length);
  assert.equal(harness.calls.some(({ method }) => method === "refreshDefaultPetContent"), true);
  assert.equal(
    harness.calls.some(({ method }) => method === "syncPinnedPets"),
    true,
    "removing a pet reconciles the pinned pet windows",
  );
  await assert.rejects(async () => getHandler(harness, "openpets:install-pet")(event, 1), /Invalid pet id\./);
  await assert.rejects(async () => getHandler(harness, "openpets:remove-pet")(event, null), /Invalid pet id\./);
}

{
  const harness = createHarness();
  assert.deepEqual(await getHandler(harness, "openpets:set-pet-pool-order")(event, ["one", "one"]), harness.settings);
  assert.deepEqual(harness.calls.find(({ method }) => method === "setPetPoolOrder")?.args, [[]]);
  await assert.rejects(async () => getHandler(harness, "openpets:set-pet-pool-order")(event, "not-array"), /Invalid pet pool order/);
  await getHandler(harness, "openpets:reset-default-pet-position")(event);
  assert.deepEqual(harness.calls.slice(-2).map(({ method }) => method), ["resetDefaultPetToInitialPosition", "getSettingsStateSnapshot"]);
  await getHandler(harness, "openpets:open-gallery")(event);
  assert.deepEqual(harness.calls.at(-1), { method: "openExternal", args: ["https://openpets.dev/gallery"] });
  assert.deepEqual(await getHandler(harness, "openpets:get-catalog-insights")(event), { available: false, items: {} });
  assert.deepEqual(await getHandler(harness, "openpets:record-catalog-pet-view")(event, "winter-workshop-wick-openpets"), { counted: false });
  assert.deepEqual(await getHandler(harness, "openpets:set-pet-favorite")(event, { petId: "personal", favorited: true }), { favoritePetIds: [] });
  await assert.rejects(async () => getHandler(harness, "openpets:set-pet-favorite")(event, { petId: "personal" }), /Invalid favorite pet request/);
  assert.deepEqual(
    await getHandler(harness, "openpets:set-pet-rating")(event, { petId: "personal", paws: 5 }),
    { petRatings: {} },
  );
  assert.deepEqual(
    await getHandler(harness, "openpets:set-pet-rating")(event, { petId: "personal", paws: null }),
    { petRatings: {} },
  );
  await assert.rejects(
    async () => getHandler(harness, "openpets:set-pet-rating")(event, { petId: "personal", paws: 6 }),
    /Invalid paw rating/,
  );
  await assert.rejects(
    async () => getHandler(harness, "openpets:set-pet-rating")(event, { petId: "personal" }),
    /Invalid pet rating request/,
  );
}

console.log("control-center pet management IPC handlers passed.");
