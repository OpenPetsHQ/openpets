import assert from "node:assert/strict";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ControlCenterIpcSenderEvent } from "../../src/ipc/control-center-ipc-contract.js";
import { installControlCenterStudioIpcHandlers } from "../../src/control-center/control-center-studio-ipc.js";
import {
  isValidStripeCheckoutUrl,
  parseStudioProjectSummary,
} from "../../src/studio/studio-billing-contract.js";
import { createStudioClient } from "../../src/studio/studio-client.js";
import type { StudioBillingLinkEvent } from "../../src/studio/studio-billing-contract.js";
import type { MotionUnlocksService } from "../../src/studio/motion-unlocks-service.js";
import type { StudioSessionStore } from "../../src/studio/studio-session.js";

const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

function createFakeSession(initialToken: string | null, initialUserId: string | null) {
  let token = initialToken;
  let userId = initialUserId;
  const listeners = new Set<() => void>();
  const store: StudioSessionStore = {
    isEncryptionAvailable: () => true,
    getToken: () => token,
    getCachedUser: () => (userId ? { id: userId, username: userId, displayName: userId, avatarUrl: null, admin: false } : null),
    save: (nextToken, nextUser) => {
      token = nextToken;
      userId = nextUser.id;
      for (const listener of listeners) listener();
    },
    updateUser: () => {},
    updateUserIfTokenMatches: () => false,
    clear: () => {
      token = null;
      userId = null;
      for (const listener of listeners) listener();
    },
    clearIfTokenMatches: () => false,
    beginDesktopOAuth: () => ({
      codeVerifier: "v",
      codeChallenge: "c",
      nonce: "n",
      expiresAt: Date.now() + 60_000,
    }),
    consumeDesktopOAuth: () => null,
    clearDesktopOAuth: () => {},
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
  return store;
}

function makeProjectPayload(overrides: Record<string, unknown> = {}) {
  return {
    id: "proj_123",
    name: "Mochi",
    petId: "mochi-1234",
    concept: "tiny calico cat",
    description: "Calico",
    style: "pixel",
    photoCount: 0,
    createdAt: 1700000000,
    updatedAt: null,
    status: "ready",
    approvedCandidate: 0,
    atlasVersion: 1,
    assetQuery: "exp=999999&sig=abc123",
    candidates: [],
    rows: [],
    sharing: { public: false, hidden: false, hearts: 0 },
    costs: { look: 1, maxLooks: 3, retryLook: 1, animate: 11, regenerate: 1, eyes: 3, activity: 1 },
    ...overrides,
  };
}

async function main(): Promise<void> {
  // Stripe URL validation rejects non-checkout hosts, HTTP, credentials, and custom ports.
  assert.equal(isValidStripeCheckoutUrl("https://checkout.stripe.com/c/pay/cs_test_123"), true);
  assert.equal(isValidStripeCheckoutUrl("http://checkout.stripe.com/c/pay/cs_test_123"), false);
  assert.equal(isValidStripeCheckoutUrl("https://evil.example/c/pay/cs_test_123"), false);
  assert.equal(isValidStripeCheckoutUrl("https://user:pass@checkout.stripe.com/c/pay/cs_test_123"), false);
  assert.equal(isValidStripeCheckoutUrl("https://checkout.stripe.com:8443/c/pay/cs_test_123"), false);

  // assetQuery allows +, :, / in signed Studio queries while rejecting #, whitespace, and control chars.
  const signedProject = parseStudioProjectSummary(
    makeProjectPayload({ assetQuery: "?exp=2026-12-31T00:00:00Z&sig=abc+def/ghi=" }),
    "https://studio-api.openpets.dev",
  );
  assert.equal(signedProject.assetQuery, "exp=2026-12-31T00:00:00Z&sig=abc+def/ghi=");
  assert.equal(
    signedProject.atlasUrl,
    "https://studio-api.openpets.dev/api/projects/proj_123/atlas.webp?v=1&exp=2026-12-31T00:00:00Z&sig=abc+def/ghi=",
  );
  for (const invalidQuery of ["exp=1#frag", "exp=1 sig=2", "exp=1\r\nX-Test: 1"]) {
    const rejected = parseStudioProjectSummary(
      makeProjectPayload({ assetQuery: invalidQuery }),
      "https://studio-api.openpets.dev",
    );
    assert.equal(rejected.assetQuery, "", `expected invalid assetQuery to be cleared: ${invalidQuery}`);
    assert.equal(rejected.atlasUrl, null);
  }

  const handlers = new Map<string, (event: ControlCenterIpcSenderEvent, ...args: unknown[]) => unknown>();
  const openedUrls: string[] = [];
  const installedUrls: string[] = [];
  const installs: { readonly outfitVersions?: readonly string[]; readonly replacesOfficialPet: boolean }[] = [];
  const studioRequests: { readonly route: string; readonly body: unknown }[] = [];
  let copiedFox: Record<string, unknown> | null = null;
  const changedRows: string[] = [];
  const billingEvents: StudioBillingLinkEvent[] = [];
  let deliverBillingLive = true;
  let creditsChangedCount = 0;
  let afterInstallCount = 0;
  let checkoutUrlToReturn = "https://evil.example/phish";
  let projectStatusToReturn = "awaiting_approval";
  const confirmGate: { onStarted: (() => void) | null; release: (() => void) | null } = {
    onStarted: null,
    release: null,
  };
  let pickDialogFiles: string[] = [];
  let readFileImpl: (filePath: string) => Promise<Uint8Array> = async () => pngHeader;
  const session = createFakeSession("tok-a", "user-a");

  const client = createStudioClient({
    origin: () => "https://studio-api.openpets.dev",
    fetchImpl: async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/api/billing/checkout") && init?.method === "POST") {
        return new Response(JSON.stringify({ url: checkoutUrlToReturn }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/projects/import")) {
        studioRequests.push({ route: "import", body: init?.body });
        copiedFox = makeProjectPayload({
          id: "proj_fox",
          petId: "nightly-fox",
          importedFrom: { source: "gallery", id: "nightly-fox" },
        });
        return Response.json(copiedFox);
      }
      if (url.endsWith("/api/projects/proj_fox/outfits")) {
        studioRequests.push({ route: "outfits", body: init?.body });
        return Response.json(makeProjectPayload({
          id: "proj_outfit",
          status: "creating",
          atlasVersion: 0,
          outfitOf: { projectId: "proj_fox", outfitId: "pajamas", displayName: "Pajamas", description: "blue pajamas" },
        }));
      }
      if (url.endsWith("/api/projects/proj_fox")) {
        const finished = { id: "pajamas", displayName: "Pajamas", projectId: "proj_outfit", status: "ready", atlasVersion: 2 };
        return Response.json({ ...copiedFox, wardrobe: { outfits: [finished] } });
      }
      if (url.endsWith("/api/projects?kinds=classic,motion,pixel") && (init?.method ?? "GET") === "GET") {
        return Response.json(copiedFox ? [copiedFox] : []);
      }
      if (url.includes("/api/billing/checkout/") && url.endsWith("/confirm")) {
        if (confirmGate.onStarted) {
          confirmGate.onStarted();
          await new Promise<void>((resolve) => {
            confirmGate.release = resolve;
          });
        }
        return new Response(JSON.stringify({
          status: "paid",
          purchased: 30,
          credits: { balance: 42 },
          costs: { look: 1, maxLooks: 3, retryLook: 1, animate: 11, regenerate: 1, eyes: 3, activity: 1 },
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url.endsWith("/api/projects") && init?.method === "POST") {
        return new Response(JSON.stringify(makeProjectPayload({ status: "creating" })), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/projects/proj_123/approve") && init?.method === "POST") {
        return new Response(JSON.stringify(makeProjectPayload({ status: "generating" })), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      const isRedo = url.endsWith("/api/projects/proj_123/rows/eyes/redo") && init?.method === "POST";
      const isDetailsUpdate = url.endsWith("/api/projects/proj_123") && init?.method === "PATCH";
      if (isRedo || isDetailsUpdate) {
        return new Response(JSON.stringify(makeProjectPayload({ status: "ready" })), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/projects/proj_123") && (init?.method ?? "GET") === "GET") {
        return new Response(JSON.stringify(makeProjectPayload({ status: projectStatusToReturn })), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/files/cells/waving/2.png")) {
        return new Response(pngHeader, { status: 200, headers: { "Content-Type": "image/png" } });
      }
      const rowChange = /\/api\/projects\/proj_123\/rows\/([a-z0-9-]+\/(?:picks|takes))$/.exec(url)?.[1];
      if (rowChange) {
        changedRows.push(rowChange);
        if (rowChange === "idle/picks") {
          return new Response(JSON.stringify({ detail: "still generating" }), { status: 409 });
        }
        return new Response(JSON.stringify(makeProjectPayload()), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ detail: "not found" }), { status: 404 });
    },
  });

  const controller = installControlCenterStudioIpcHandlers({
    registerHandle: ((channel: string, handler: (...args: unknown[]) => unknown) => {
      handlers.set(channel, handler as (event: ControlCenterIpcSenderEvent, ...args: unknown[]) => unknown);
    }) as never,
    getOwnerForSender: () => undefined,
    showOpenDialog: async () => (
      pickDialogFiles.length > 0
        ? { canceled: false, filePaths: pickDialogFiles }
        : { canceled: true, filePaths: [] }
    ),
    readImageFile: (filePath) => readFileImpl(filePath),
    openExternal: async (url) => {
      openedUrls.push(url);
    },
    origin: () => "https://studio-api.openpets.dev",
    sessionStore: session,
    client,
    motionUnlocksService: {} as MotionUnlocksService,
    installCommunityPetFromZipUrl: async (zipUrl, validateUrl, options) => {
      validateUrl(zipUrl);
      installs.push({
        outfitVersions: options.studioVersion.outfitVersions,
        replacesOfficialPet: options.replacesOfficialPet,
      });
      assert.throws(() => validateUrl("https://evil.example/api/projects/proj_123/download?exp=1&sig=x"));
      installedUrls.push(zipUrl);
      return { petId: "mochi-1234", displayName: "Mochi" };
    },
    afterCommunityPetInstalled: () => {
      afterInstallCount += 1;
    },
    notifyCreditsChanged: () => {
      creditsChangedCount += 1;
    },
    notifyBillingResult: (event) => {
      if (!deliverBillingLive) {
        return false;
      }
      billingEvents.push(event);
      return true;
    },
    logger: { debug: () => {}, warn: () => {} },
  });

  const fakeEvent = {} as ControlCenterIpcSenderEvent;
  const invoke = (channel: string, ...args: unknown[]) =>
    Promise.resolve(handlers.get(channel)!(fakeEvent, ...args));

  // Checkout rejects non-Stripe URLs.
  const badCheckout = await invoke("openpets:studio-billing-checkout", "price_1") as { ok: boolean };
  assert.equal(badCheckout.ok, false);
  assert.equal(openedUrls.length, 0);

  // Valid Stripe URL opens externally.
  checkoutUrlToReturn = "https://checkout.stripe.com/c/pay/cs_test_123456789";
  const goodCheckout = await invoke("openpets:studio-billing-checkout", "price_1") as { ok: boolean };
  assert.equal(goodCheckout.ok, true);
  assert.deepEqual(openedUrls, [checkoutUrlToReturn]);

  // Billing deep link confirms for same account and notifies credits changed.
  await controller.completeDesktopBillingLink({
    ok: true,
    link: { status: "success", sessionId: "cs_test_123456789" },
  });
  assert.equal(creditsChangedCount, 1);
  assert.deepEqual(billingEvents.at(-1), { status: "paid", purchased: 30, balance: 42 });

  // Account switch clears pending checkout so stale callback does not fire into new account.
  await invoke("openpets:studio-billing-checkout", "price_1");
  session.save("tok-b", { id: "user-b", username: "user-b", displayName: "User B", avatarUrl: null, admin: false });
  const beforeSwitchCount = creditsChangedCount;
  await controller.completeDesktopBillingLink({ ok: true, link: { status: "cancelled" } });
  assert.equal(billingEvents.at(-1)?.status, "cancelled");
  assert.equal(creditsChangedCount, beforeSwitchCount);

  // Photo staging is bounded to 3 photos.
  const h1 = await invoke("openpets:studio-project-stage-photo", pngHeader, "a.png") as { ok: boolean; data: { handle: string } };
  const h2 = await invoke("openpets:studio-project-stage-photo", pngHeader, "b.png") as { ok: boolean };
  const h3 = await invoke("openpets:studio-project-stage-photo", pngHeader, "c.png") as { ok: boolean };
  const h4 = await invoke("openpets:studio-project-stage-photo", pngHeader, "d.png") as { ok: boolean };
  assert.equal(h1.ok, true);
  assert.equal(h2.ok, true);
  assert.equal(h3.ok, true);
  assert.equal(h4.ok, false);

  // Creating and approving a project emit credits-changed notifications.
  const beforeCreate = creditsChangedCount;
  const created = await invoke("openpets:studio-project-create", {
    name: "Mochi",
    concept: "tiny calico cat",
    style: "pixel",
    looks: 1,
    photoHandles: [h1.data.handle],
  }) as { ok: boolean };
  assert.equal(created.ok, true);
  assert.equal(creditsChangedCount, beforeCreate + 1);

  const approved = await invoke("openpets:studio-project-approve", "proj_123", 0) as { ok: boolean };
  assert.equal(approved.ok, true);
  assert.equal(creditsChangedCount, beforeCreate + 2);

  // Installing an unready project is rejected; ready project installs from trusted Studio origin.
  const unreadyInstall = await invoke("openpets:studio-project-install", "proj_123") as { ok: boolean };
  assert.equal(unreadyInstall.ok, false);
  projectStatusToReturn = "ready";
  const readyInstall = await invoke("openpets:studio-project-install", "proj_123") as { ok: boolean };
  assert.equal(readyInstall.ok, true);
  assert.equal(afterInstallCount, 1);
  assert.equal(installedUrls[0], "https://studio-api.openpets.dev/api/projects/proj_123/download?exp=999999&sig=abc123");
  assert.deepEqual(installs, [{ outfitVersions: [], replacesOfficialPet: false }]);

  // An official pet is dressed through the user's own copy, which is made once and then reused.
  const fox = { kind: "gallery", id: "nightly-fox" };
  const pajamas = { name: "Pajamas", description: "blue pajamas", looks: 1 };
  type NewOutfitResult = { ok: boolean; data?: { pet: { outfits: readonly { name: string }[] }; outfit: { id: string } } };
  const beforeOutfits = creditsChangedCount;
  const firstOutfit = await invoke("openpets:studio-outfit-create", fox, pajamas) as NewOutfitResult;
  assert.equal(firstOutfit.ok, true);
  assert.equal(firstOutfit.data?.outfit.id, "proj_outfit");
  assert.deepEqual(firstOutfit.data?.pet.outfits.map((outfit) => outfit.name), ["Pajamas"]);
  await invoke("openpets:studio-outfit-create", fox, pajamas);
  assert.deepEqual(studioRequests.map((request) => request.route), ["import", "outfits", "outfits"]);
  assert.equal(creditsChangedCount, beforeOutfits + 2);

  // A malformed request never reaches Studio.
  for (const [target, input] of [
    [{ kind: "gallery", id: "../me" }, pajamas],
    [{ kind: "elsewhere", id: "nightly-fox" }, pajamas],
    [fox, { ...pajamas, description: " " }],
  ]) {
    const refused = await invoke("openpets:studio-outfit-create", target, input) as NewOutfitResult;
    assert.equal(refused.ok, false);
  }
  assert.equal(studioRequests.length, 3);

  // The copy may take the official pet's place, and the outfits that come with it are remembered.
  const copyInstall = await invoke("openpets:studio-project-install", "proj_fox") as { ok: boolean };
  assert.equal(copyInstall.ok, true);
  assert.deepEqual(installs.at(-1), { outfitVersions: ["proj_outfit:2"], replacesOfficialPet: true });

  // Redoing an animation is paid, so the balance is refreshed; a malformed animation never reaches Studio.
  const beforeRedo = creditsChangedCount;
  const redone = await invoke("openpets:studio-project-redo", "proj_123", "eyes", "blink less") as { ok: boolean };
  assert.equal(redone.ok, true);
  assert.equal(creditsChangedCount, beforeRedo + 1);
  const badRedo = await invoke("openpets:studio-project-redo", "proj_123", "../approve", "") as { ok: boolean };
  assert.equal(badRedo.ok, false);
  assert.equal(creditsChangedCount, beforeRedo + 1);

  // Versions: both rows of looking around are changed, the second only if the first went through.
  const strips = await invoke("openpets:studio-animation-frames", "proj_123", [{ rowId: "waving", takeId: 2 }]) as {
    ok: boolean;
    data: readonly Uint8Array[];
  };
  assert.deepEqual([...strips.data[0]!], [...pngHeader]);
  const eyes = [{ rowId: "look-row-9", picks: [1, 1] }, { rowId: "look-row-10", picks: [2, 2] }];
  const picked = await invoke("openpets:studio-animation-pick", "proj_123", eyes) as { ok: boolean };
  assert.equal(picked.ok, true);
  const refused = await invoke("openpets:studio-animation-pick", "proj_123", [
    { rowId: "idle", picks: [1] },
    { rowId: "waving", picks: [1] },
  ]) as { ok: boolean };
  assert.equal(refused.ok, false);
  const saved = await invoke("openpets:studio-animation-save-frames", "proj_123", [
    { rowId: "waving", strip: pngHeader },
  ]) as { ok: boolean };
  assert.equal(saved.ok, true);
  const reachedStudio = ["look-row-9/picks", "look-row-10/picks", "idle/picks", "waving/takes"];
  assert.deepEqual(changedRows, reachedStudio);

  // Nothing but well-formed rows and PNG frames is passed on.
  for (const [channel, rows] of [
    ["openpets:studio-animation-pick", [{ rowId: "../approve", picks: [1] }]],
    ["openpets:studio-animation-pick", [{ rowId: "waving", picks: ["1"] }]],
    ["openpets:studio-animation-pick", []],
    ["openpets:studio-animation-save-frames", [{ rowId: "waving", strip: new Uint8Array(20) }]],
  ] as const) {
    const answer = await invoke(channel, "proj_123", rows) as { ok: boolean };
    assert.equal(answer.ok, false);
  }
  assert.deepEqual(changedRows, reachedStudio);
  assert.equal(creditsChangedCount, beforeRedo + 1);

  // A pet can be renamed for free, but not to nothing.
  const renamed = await invoke("openpets:studio-project-update-details", "proj_123", { name: "Nori" }) as { ok: boolean };
  assert.equal(renamed.ok, true);
  const unnamed = await invoke("openpets:studio-project-update-details", "proj_123", { name: "  " }) as { ok: boolean };
  assert.equal(unnamed.ok, false);
  assert.equal(creditsChangedCount, beforeRedo + 1);

  // Account switch while billing confirmation is in-flight drops stale purchase events.
  await invoke("openpets:studio-billing-checkout", "price_1");
  const eventsBeforeRace = billingEvents.length;
  const creditsBeforeRace = creditsChangedCount;
  const confirmStartedPromise = new Promise<void>((resolve) => {
    confirmGate.onStarted = resolve;
  });
  const inFlightConfirm = controller.completeDesktopBillingLink({
    ok: true,
    link: { status: "success", sessionId: "cs_test_race_123456" },
  });
  await confirmStartedPromise;
  session.save("tok-c", { id: "user-c", username: "user-c", displayName: "User C", avatarUrl: null, admin: false });
  confirmGate.release?.();
  await inFlightConfirm;
  confirmGate.onStarted = null;
  confirmGate.release = null;
  assert.equal(billingEvents.length, eventsBeforeRace);
  assert.equal(creditsChangedCount, creditsBeforeRace);

  // Failed multi-file pick rolls back earlier photos so hidden slots do not consume the 3-photo limit.
  await invoke("openpets:studio-project-clear-photos");
  pickDialogFiles = ["/tmp/good1.png", "/tmp/bad2.txt"];
  readFileImpl = async (filePath) => (
    filePath.endsWith(".png") ? pngHeader : new Uint8Array([1, 2, 3, 4])
  );
  const failedPick = await invoke("openpets:studio-project-pick-photos") as { ok: boolean };
  assert.equal(failedPick.ok, false);
  const afterRollback1 = await invoke("openpets:studio-project-stage-photo", pngHeader, "r1.png") as { ok: boolean };
  const afterRollback2 = await invoke("openpets:studio-project-stage-photo", pngHeader, "r2.png") as { ok: boolean };
  const afterRollback3 = await invoke("openpets:studio-project-stage-photo", pngHeader, "r3.png") as { ok: boolean };
  assert.equal(afterRollback1.ok, true);
  assert.equal(afterRollback2.ok, true);
  assert.equal(afterRollback3.ok, true);

  // Undelivered billing result is buffered until consumed once and cleared on session change.
  deliverBillingLive = false;
  await controller.completeDesktopBillingLink({
    ok: true,
    link: { status: "success", sessionId: "cs_test_buffered_1234" },
  });
  const consumed = await invoke("openpets:studio-billing-result-consume") as StudioBillingLinkEvent | null;
  assert.deepEqual(consumed, { status: "paid", purchased: 30, balance: 42 });
  assert.equal(await invoke("openpets:studio-billing-result-consume"), null);

  await controller.completeDesktopBillingLink({ ok: true, link: { status: "cancelled" } });
  session.save("tok-d", { id: "user-d", username: "user-d", displayName: "User D", avatarUrl: null, admin: false });
  assert.equal(await invoke("openpets:studio-billing-result-consume"), null);
  deliverBillingLive = true;

  // User-picked reference photos follow symlinks while keeping byte and magic-byte validation.
  const tempDir = await mkdtemp(join(tmpdir(), "openpets-studio-symlink-"));
  try {
    const realPng = join(tempDir, "real.png");
    const linkPng = join(tempDir, "linked.png");
    const realTxt = join(tempDir, "not-image.txt");
    const linkTxt = join(tempDir, "linked.txt");
    await writeFile(realPng, pngHeader);
    await symlink(realPng, linkPng);
    await writeFile(realTxt, "plain text");
    await symlink(realTxt, linkTxt);

    let dialogPaths: string[] = [linkPng];
    const symlinkHandlers = new Map<string, (event: ControlCenterIpcSenderEvent, ...args: unknown[]) => unknown>();
    installControlCenterStudioIpcHandlers({
      registerHandle: ((channel: string, handler: (...args: unknown[]) => unknown) => {
        symlinkHandlers.set(channel, handler as (event: ControlCenterIpcSenderEvent, ...args: unknown[]) => unknown);
      }) as never,
      getOwnerForSender: () => undefined,
      showOpenDialog: async () => ({ canceled: false, filePaths: dialogPaths }),
      openExternal: async () => {},
      origin: () => "https://studio-api.openpets.dev",
      sessionStore: session,
      client,
      motionUnlocksService: {} as MotionUnlocksService,
      installCommunityPetFromZipUrl: async () => ({ petId: "p", displayName: "P" }),
      afterCommunityPetInstalled: () => {},
      notifyCreditsChanged: () => {},
      notifyBillingResult: () => true,
      logger: { debug: () => {}, warn: () => {} },
    });

    const pickedLink = await Promise.resolve(
      symlinkHandlers.get("openpets:studio-project-pick-photos")!(fakeEvent),
    ) as { ok: true; data: readonly { name: string; mimeType: string }[] };
    assert.equal(pickedLink.ok, true);
    assert.equal(pickedLink.data.length, 1);
    assert.equal(pickedLink.data[0]?.mimeType, "image/png");

    dialogPaths = [linkTxt];
    const rejectedLink = await Promise.resolve(
      symlinkHandlers.get("openpets:studio-project-pick-photos")!(fakeEvent),
    ) as { ok: boolean; kind?: string };
    assert.equal(rejectedLink.ok, false);
    assert.equal(rejectedLink.kind, "validation");
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }

  console.log("control-center-studio-ipc tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
