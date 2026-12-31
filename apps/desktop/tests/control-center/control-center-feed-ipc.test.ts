import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  detectImageFormat,
  installControlCenterFeedIpcHandlers,
} from "../../src/control-center/control-center-feed-ipc.js";
import { readBoundedUserPickedFile } from "../../src/control-center/control-center-feed-helpers.js";
import { createTypedControlCenterRegistrar } from "../../src/control-center/control-center-ipc-registrar.js";
import type {
  ControlCenterInvokeChannel,
  ControlCenterIpcSenderEvent,
} from "../../src/ipc/control-center-ipc-contract.js";
import { createStudioClient } from "../../src/studio/studio-client.js";
import type { StudioSessionSnapshot } from "../../src/studio/studio-contract.js";
import { MemoryStudioSessionStore } from "../../src/studio/studio-session.js";

type Handler = (event: ControlCenterIpcSenderEvent, ...args: unknown[]) => unknown | Promise<unknown>;

const allowedEvent: ControlCenterIpcSenderEvent = { sender: { id: 1 } };
const unauthorizedEvent: ControlCenterIpcSenderEvent = { sender: { id: 99 } };

const validPngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function main(): Promise<void> {
  // 1. Magic byte detection
  assert.deepEqual(detectImageFormat(validPngBytes), { mimeType: "image/png", ext: "png" });
  assert.equal(detectImageFormat(new TextEncoder().encode("<html>not an image</html>")), null);

  const handlers = new Map<ControlCenterInvokeChannel, Handler>();
  const sessionStore = new MemoryStudioSessionStore();
  let clipboardText = "";
  let openedUrl = "";
  let installedZipUrl = "";
  let afterInstallCount = 0;
  const coverTemplatesRead: string[] = [];
  const momentRequests: Array<{ readonly scene: string | null; readonly pets: ReadonlyArray<{ readonly row: string }> }> = [];
  const profileImageRequests: Array<{ readonly path: string; readonly size: number; readonly template: string | null }> = [];

  let lastGoogleChallenge = "";
  let lastGoogleNonce = "";

  const client = createStudioClient({
    origin: () => "https://studio-api.openpets.dev",
    fetchImpl: async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/api/auth/providers")) {
        return jsonResponse({ email: true, google: true });
      }
      if (url.endsWith("/api/auth/google/start")) {
        const payload = JSON.parse(String(init?.body ?? "{}")) as Record<string, string>;
        lastGoogleChallenge = payload.desktopChallenge ?? "";
        lastGoogleNonce = payload.desktopNonce ?? "";
        return jsonResponse({ url: "https://accounts.google.com/o/oauth2/v2/auth?client_id=test" });
      }
      if (url.endsWith("/api/auth/desktop/exchange")) {
        return jsonResponse({
          token: "tok_secret_never_leak",
          user: { id: "usr_42", username: "alvin", displayName: "Alvin" },
          newAccount: true,
        });
      }
      if (url.endsWith("/api/auth/me")) {
        return jsonResponse({
          user: {
            id: "usr_42",
            username: "alvin",
            displayName: "Alvin",
            profile: { username: "alvin", name: "Alvin", avatarPath: "/api/creators/alvin/avatar.webp" },
          },
        });
      }
      if (url.endsWith("/api/uploads")) {
        return jsonResponse({ id: "up_1", path: "/api/uploads/up_1.webp", width: 640, height: 480 });
      }
      if (url.endsWith("/api/moments")) {
        momentRequests.push(JSON.parse(String(init?.body)));
        return jsonResponse({
          id: "mom_77",
          author: { username: "alvin", name: "Alvin", avatarPath: null },
          caption: "My desk buddy",
          scene: null,
          pets: [],
          images: [{ id: "up_1", path: "/api/uploads/up_1.webp", width: 640, height: 480 }],
          hearts: 0,
          hearted: false,
          comments: 0,
          createdAt: 1700000000,
          mine: true,
          playdate: false,
          challenge: null,
        });
      }
      if (url.endsWith("/api/auth/preferences") && init?.method === "PUT") {
        return jsonResponse({
          user: {
            id: "usr_42",
            username: "alvin_v2",
            displayName: "Alvin V2",
            profile: { username: "alvin_v2", name: "Alvin V2", avatarPath: "/api/creators/alvin_v2/avatar.webp" },
          },
        });
      }
      if ((url.endsWith("/api/auth/avatar") || url.endsWith("/api/auth/cover")) && init?.method === "PUT") {
        const form = init.body as FormData;
        profileImageRequests.push({
          path: new URL(url).pathname,
          size: (form.get("file") as Blob).size,
          template: form.get("template") as string | null,
        });
        return jsonResponse({
          user: {
            id: "usr_42",
            username: "alvin_v2",
            displayName: "Alvin V2",
            profile: { username: "alvin_v2", name: "Alvin V2", avatarPath: "/api/creators/alvin_v2/photo.webp?v=new" },
          },
        });
      }
      if (url.endsWith("/api/challenges/cozy-desk/enter") && init?.method === "POST") {
        return jsonResponse({
          user: { username: "alvin_v2", name: "Alvin V2", avatarPath: null },
          kind: "moment",
          hearts: 0,
          createdAt: 1700000000,
          moment: {
            id: "mom_77",
            author: { username: "alvin_v2", name: "Alvin V2", avatarPath: null },
            caption: "My desk buddy",
            scene: null,
            pets: [],
            images: [],
            hearts: 0,
            hearted: false,
            comments: 0,
            createdAt: 1700000000,
            mine: true,
            playdate: false,
            challenge: null,
          },
        });
      }
      if (url.endsWith("/api/creators/bad_actor/report") && init?.method === "POST") {
        return jsonResponse({ ok: true });
      }
      return jsonResponse({ detail: "unexpected" }, 500);
    },
  });

  const controller = installControlCenterFeedIpcHandlers({
    registerHandle: createTypedControlCenterRegistrar({
      handle: (channel, handler) => {
        handlers.set(channel, handler);
      },
      authorizeSender: (event) => {
        if (event.sender.id !== 1) throw new Error("Unauthorized sender");
      },
    }),
    getOwnerForSender: () => undefined,
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
    readCoverTemplate: async (id) => {
      coverTemplatesRead.push(id);
      return validPngBytes;
    },
    writeClipboardText: (text) => {
      clipboardText = text;
    },
    openExternal: async (url) => {
      openedUrl = url;
    },
    origin: () => "https://studio-api.openpets.dev",
    sessionStore,
    client,
    installCommunityPetFromZipUrl: async (zipUrl, validateUrl) => {
      validateUrl(zipUrl);
      assert.throws(() => validateUrl("https://evil.example/pet.zip"));
      installedZipUrl = zipUrl;
      return { petId: "mochi-cat", displayName: "Mochi Cat" };
    },
    afterCommunityPetInstalled: () => {
      afterInstallCount += 1;
    },
    logger: { debug: () => {}, warn: () => {} },
  });

  const invoke = (channel: ControlCenterInvokeChannel, event: ControlCenterIpcSenderEvent, ...args: unknown[]) => {
    const handler = handlers.get(channel);
    assert.ok(handler, `Missing handler for ${channel}`);
    return handler(event, ...args);
  };

  // 2. Unauthorized sender rejected
  await assert.rejects(async () => invoke("openpets:studio-session-get", unauthorizedEvent), /Unauthorized/);

  // 3. Google PKCE start + deep-link completion never exposes raw bearer token
  const googleStart = (await invoke("openpets:studio-auth-google-start", allowedEvent)) as { ok: boolean };
  assert.equal(googleStart.ok, true);
  assert.ok(lastGoogleChallenge.length > 20);
  assert.ok(openedUrl.startsWith("https://accounts.google.com/"));

  const wrongNonce = await controller.completeDesktopOAuthLink({
    ok: true,
    link: { code: "code1234567890123456", nonce: "wrong_nonce_12345678" },
  });
  assert.equal(wrongNonce.ok, false);

  const completed = await controller.completeDesktopOAuthLink({
    ok: true,
    link: { code: "code1234567890123456", nonce: lastGoogleNonce },
  });
  assert.equal(completed.ok, true);
  assert.equal(JSON.stringify(completed).includes("tok_secret_never_leak"), false);

  const session = (await invoke("openpets:studio-session-get", allowedEvent)) as StudioSessionSnapshot;
  assert.equal(session.signedIn, true);
  assert.equal(session.user?.username, "alvin");
  assert.equal(session.newAccount, true);
  assert.equal(JSON.stringify(session).includes("tok_secret_never_leak"), false);

  const sessionSecondRead = (await invoke("openpets:studio-session-get", allowedEvent)) as StudioSessionSnapshot;
  assert.equal(sessionSecondRead.newAccount, undefined);

  // 4. Staged image bytes reject non-images and upload valid PNG cleanly on Moment create
  const badStage = (await invoke("openpets:feed-stage-image-bytes", allowedEvent, {
    bytes: new TextEncoder().encode("not an image"),
    name: "bad.png",
  })) as { ok: boolean; kind?: string };
  assert.equal(badStage.ok, false);
  assert.equal(badStage.kind, "validation");

  const goodStage = (await invoke("openpets:feed-stage-image-bytes", allowedEvent, {
    bytes: validPngBytes,
    name: "shot.png",
  })) as { ok: true; data: { handle: string } };
  assert.equal(goodStage.ok, true);

  const created = (await invoke("openpets:feed-moment-create", allowedEvent, {
    caption: "My desk buddy",
    attachmentHandles: [goodStage.data.handle],
  })) as { ok: true; data: { moment: { id: string }; shareUrl: string } };
  assert.equal(created.ok, true);
  assert.equal(created.data.moment.id, "mom_77");
  assert.equal(created.data.shareUrl, "https://openpets.dev/studio/moments/mom_77");

  // A pet posted without a photo keeps the background and pose its author picked
  const petPost = { caption: "", attachmentHandles: [], petRef: { source: "catalog", id: "mochi" } };
  const pictured = (await invoke("openpets:feed-moment-create", allowedEvent, {
    ...petPost,
    backdrop: "dusk",
    pose: "waving",
  })) as { ok: boolean };
  assert.equal(pictured.ok, true);
  const sent = momentRequests.at(-1);
  assert.equal(sent?.scene, "dusk");
  assert.equal(sent?.pets[0]?.row, "waving");

  const unknownBackdrop = (await invoke("openpets:feed-moment-create", allowedEvent, {
    ...petPost,
    backdrop: "../escape",
  })) as { ok: boolean };
  assert.equal(unknownBackdrop.ok, false);

  // 5. Community pet install pins URL strictly to Studio API origin + path
  const badInstall = (await invoke("openpets:feed-install-community-pet", allowedEvent, "../escape")) as { ok: boolean };
  assert.equal(badInstall.ok, false);

  const goodInstall = (await invoke("openpets:feed-install-community-pet", allowedEvent, "pet_abc123")) as {
    ok: true;
    data: { petId: string };
  };
  assert.equal(goodInstall.ok, true);
  assert.equal(installedZipUrl, "https://studio-api.openpets.dev/api/community/pet_abc123/download");
  assert.equal(afterInstallCount, 1);

  // 6. Copy share link writes canonical openpets.dev URL to clipboard
  const copied = (await invoke("openpets:feed-copy-share-link", allowedEvent, {
    kind: "pet-choice",
    roundId: "2026-12-14",
  })) as { ok: true; data: { url: string } };
  assert.equal(copied.ok, true);
  assert.equal(clipboardText, "https://openpets.dev/studio/pet-choice?round=2026-12-14");

  // 7. Stale 401 / delayed getMe from an older token must never erase or overwrite a newer login
  const raceStore = new MemoryStudioSessionStore();
  raceStore.save("tok_old", { id: "usr_old", username: "old", displayName: "Old", avatarUrl: null, admin: false });
  let releaseOldGetMe!: (response: Response) => void;
  const oldGetMeStarted = new Promise<void>((resolve) => {
    const raceClient = createStudioClient({
      origin: () => "https://studio-api.openpets.dev",
      onUnauthorized: (failedToken) => {
        raceStore.clearIfTokenMatches(failedToken);
      },
      fetchImpl: async (input) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith("/api/auth/providers")) {
          return jsonResponse({ email: true, google: true });
        }
        if (url.endsWith("/api/auth/me")) {
          resolve();
          return await new Promise<Response>((res) => {
            releaseOldGetMe = res;
          });
        }
        return jsonResponse({ detail: "unexpected" }, 500);
      },
    });
    const raceHandlers = new Map<ControlCenterInvokeChannel, Handler>();
    installControlCenterFeedIpcHandlers({
      registerHandle: createTypedControlCenterRegistrar({
        handle: (channel, handler) => {
          raceHandlers.set(channel, handler);
        },
        authorizeSender: () => {},
      }),
      getOwnerForSender: () => undefined,
      showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
      readCoverTemplate: async () => validPngBytes,
      writeClipboardText: () => {},
      openExternal: async () => {},
      origin: () => "https://studio-api.openpets.dev",
      sessionStore: raceStore,
      client: raceClient,
      installCommunityPetFromZipUrl: async () => ({ petId: "p", displayName: "P" }),
      afterCommunityPetInstalled: () => {},
      logger: { debug: () => {}, warn: () => {} },
    });
    void Promise.resolve(raceHandlers.get("openpets:studio-session-get")!(allowedEvent, true));
  });

  await oldGetMeStarted;
  // User signs in with a newer session while old getMe is still in flight
  raceStore.save("tok_new", { id: "usr_new", username: "newuser", displayName: "New User", avatarUrl: null, admin: false });
  // Delayed 401 arrives for tok_old
  releaseOldGetMe(jsonResponse({ detail: "expired" }, 401));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(raceStore.getToken(), "tok_new");
  assert.equal(raceStore.getCachedUser()?.username, "newuser");

  // 8. Late OAuth exchange finishing after logout must NOT restore the session
  const logoutStore = new MemoryStudioSessionStore();
  let releaseExchange!: (response: Response) => void;
  let logoutCalls = 0;
  let capturedGoogleNonce = "";
  const logoutClient = createStudioClient({
    origin: () => "https://studio-api.openpets.dev",
    fetchImpl: async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/api/auth/providers")) return jsonResponse({ email: true, google: true });
      if (url.endsWith("/api/auth/google/start")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, string>;
        capturedGoogleNonce = body.desktopNonce ?? "";
        return jsonResponse({ url: "https://accounts.google.com/o/oauth2/v2/auth?client_id=test" });
      }
      if (url.endsWith("/api/auth/email/start")) {
        return jsonResponse({ challengeId: "ch_email_1" });
      }
      if (url.endsWith("/api/auth/logout")) {
        logoutCalls += 1;
        return jsonResponse({ ok: true });
      }
      if (url.endsWith("/api/auth/desktop/exchange")) {
        return await new Promise<Response>((res) => {
          releaseExchange = res;
        });
      }
      return jsonResponse({ detail: "unexpected" }, 500);
    },
  });
  const logoutHandlers = new Map<ControlCenterInvokeChannel, Handler>();
  const logoutController = installControlCenterFeedIpcHandlers({
    registerHandle: createTypedControlCenterRegistrar({
      handle: (channel, handler) => {
        logoutHandlers.set(channel, handler);
      },
      authorizeSender: () => {},
    }),
    getOwnerForSender: () => undefined,
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
    readCoverTemplate: async () => validPngBytes,
    writeClipboardText: () => {},
    openExternal: async () => {},
    origin: () => "https://studio-api.openpets.dev",
    sessionStore: logoutStore,
    client: logoutClient,
    installCommunityPetFromZipUrl: async () => ({ petId: "p", displayName: "P" }),
    afterCommunityPetInstalled: () => {},
    logger: { debug: () => {}, warn: () => {} },
  });
  await logoutHandlers.get("openpets:studio-auth-google-start")!(allowedEvent);
  const inFlightExchange = logoutController.completeDesktopOAuthLink({
    ok: true,
    link: { code: "code1234567890123456", nonce: capturedGoogleNonce },
  });
  await new Promise((r) => setTimeout(r, 10));
  // User logs out while exchange is still in flight
  await logoutHandlers.get("openpets:studio-auth-logout")!(allowedEvent);
  releaseExchange(
    jsonResponse({
      token: "tok_late_stale",
      user: { id: "usr_late", username: "late", displayName: "Late" },
      newAccount: false,
    }),
  );
  const lateResult = await inFlightExchange;
  assert.equal(lateResult.ok, false);
  if (!lateResult.ok) assert.equal(lateResult.kind, "conflict");
  assert.equal(logoutStore.getToken(), null);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(logoutCalls, 1);

  // 9. Starting an email sign-in supersedes an earlier pending Google OAuth attempt
  await logoutHandlers.get("openpets:studio-auth-google-start")!(allowedEvent);
  const supersededNonce = capturedGoogleNonce;
  await logoutHandlers.get("openpets:studio-auth-email-start")!(allowedEvent, "user@example.com");
  const overtaken = await logoutController.completeDesktopOAuthLink({
    ok: true,
    link: { code: "code1234567890123456", nonce: supersededNonce },
  });
  assert.equal(overtaken.ok, false);
  assert.equal(logoutStore.getToken(), null);

  // 10. Profile update refreshes cached @username; challenge enter & creator report validate inputs
  const badHandle = (await invoke("openpets:studio-profile-update", allowedEvent, { username: "bad handle!" })) as {
    ok: boolean;
    kind?: string;
  };
  assert.equal(badHandle.ok, false);
  assert.equal(badHandle.kind, "validation");

  const updatedProfile = (await invoke("openpets:studio-profile-update", allowedEvent, {
    username: "alvin_v2",
    displayName: "Alvin V2",
  })) as { ok: true; data: StudioSessionSnapshot };
  assert.equal(updatedProfile.ok, true);
  assert.equal(updatedProfile.data.user?.username, "alvin_v2");
  assert.equal(sessionStore.getCachedUser()?.username, "alvin_v2");

  // A staged photo becomes the avatar once, and the signed-in account shows it right away.
  const stagedPhoto = (await invoke("openpets:feed-stage-image-bytes", allowedEvent, {
    bytes: validPngBytes,
    name: "avatar.png",
  })) as { ok: true; data: { handle: string } };
  const withPhoto = (await invoke("openpets:studio-avatar-upload", allowedEvent, stagedPhoto.data.handle)) as {
    ok: true;
    data: StudioSessionSnapshot;
  };
  assert.equal(withPhoto.data.user?.avatarUrl, "https://studio-api.openpets.dev/api/creators/alvin_v2/photo.webp?v=new");
  const usedTwice = (await invoke("openpets:studio-avatar-upload", allowedEvent, stagedPhoto.data.handle)) as { ok: boolean };
  assert.equal(usedTwice.ok, false);

  // The app's own covers are read by id, so no other name may reach the file system.
  const escaped = (await invoke("openpets:studio-cover-template", allowedEvent, "../badges/special")) as { ok: boolean };
  assert.equal(escaped.ok, false);
  assert.deepEqual(coverTemplatesRead, []);
  const withCover = (await invoke("openpets:studio-cover-template", allowedEvent, "beach")) as { ok: boolean };
  assert.equal(withCover.ok, true);
  assert.deepEqual(profileImageRequests, [
    { path: "/api/auth/avatar", size: validPngBytes.byteLength, template: null },
    { path: "/api/auth/cover", size: validPngBytes.byteLength, template: "beach" },
  ]);

  const enteredChallenge = (await invoke("openpets:feed-challenge-enter", allowedEvent, "cozy-desk", "moment", "mom_77")) as {
    ok: true;
    data: { kind: string; moment?: { id: string } };
  };
  assert.equal(enteredChallenge.ok, true);
  assert.equal(enteredChallenge.data.kind, "moment");
  assert.equal(enteredChallenge.data.moment?.id, "mom_77");

  const badCreatorReport = (await invoke("openpets:feed-report", allowedEvent, {
    kind: "creator",
    id: "../escape",
    reason: "offensive",
  })) as { ok: boolean; kind?: string };
  assert.equal(badCreatorReport.ok, false);
  assert.equal(badCreatorReport.kind, "validation");

  const goodCreatorReport = (await invoke("openpets:feed-report", allowedEvent, {
    kind: "creator",
    id: "bad_actor",
    reason: "offensive",
  })) as { ok: boolean };
  assert.equal(goodCreatorReport.ok, true);

  // 11. OS file-picker uploads follow symlinks while enforcing regular-file, byte-cap, and magic-byte checks
  const tempDir = await mkdtemp(join(tmpdir(), "openpets-feed-symlink-"));
  try {
    const realPng = join(tempDir, "shot.png");
    const linkPng = join(tempDir, "linked-shot.png");
    const subDir = join(tempDir, "dir");
    const linkDir = join(tempDir, "linked-dir");
    await writeFile(realPng, validPngBytes);
    await symlink(realPng, linkPng);
    await mkdir(subDir);
    await symlink(subDir, linkDir);

    const readBytes = await readBoundedUserPickedFile(linkPng, 1024, "moment image");
    assert.deepEqual(readBytes, validPngBytes);
    await assert.rejects(() => readBoundedUserPickedFile(linkPng, 4, "moment image"), /exceeds/);
    await assert.rejects(() => readBoundedUserPickedFile(linkDir, 1024, "moment image"), /must be a file/);

    const pickHandlers = new Map<ControlCenterInvokeChannel, Handler>();
    installControlCenterFeedIpcHandlers({
      registerHandle: createTypedControlCenterRegistrar({
        handle: (channel, handler) => {
          pickHandlers.set(channel, handler);
        },
        authorizeSender: () => {},
      }),
      getOwnerForSender: () => undefined,
      showOpenDialog: async () => ({ canceled: false, filePaths: [linkPng] }),
      readCoverTemplate: async () => validPngBytes,
      writeClipboardText: () => {},
      openExternal: async () => {},
      origin: () => "https://studio-api.openpets.dev",
      sessionStore,
      client,
      installCommunityPetFromZipUrl: async () => ({ petId: "p", displayName: "P" }),
      afterCommunityPetInstalled: () => {},
      logger: { debug: () => {}, warn: () => {} },
    });
    const picked = (await pickHandlers.get("openpets:feed-pick-images")!(allowedEvent, 1)) as {
      ok: true;
      data: readonly { mimeType: string; bytes: number }[];
    };
    assert.equal(picked.ok, true);
    assert.equal(picked.data.length, 1);
    assert.equal(picked.data[0]?.mimeType, "image/png");
    assert.equal(picked.data[0]?.bytes, validPngBytes.byteLength);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }

  console.log("control-center-feed-ipc tests passed");
}

await main();
