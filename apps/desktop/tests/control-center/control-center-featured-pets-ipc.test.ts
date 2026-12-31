import assert from "node:assert/strict";
import test from "node:test";

import { installControlCenterFeedIpcHandlers } from "../../src/control-center/control-center-feed-ipc.js";
import { createTypedControlCenterRegistrar } from "../../src/control-center/control-center-ipc-registrar.js";
import type {
  ControlCenterInvokeChannel,
  ControlCenterIpcSenderEvent,
} from "../../src/ipc/control-center-ipc-contract.js";
import { createStudioClient } from "../../src/studio/studio-client.js";
import { MemoryStudioSessionStore } from "../../src/studio/studio-session.js";

type Handler = (event: ControlCenterIpcSenderEvent, ...args: unknown[]) => unknown;

const event: ControlCenterIpcSenderEvent = { sender: { id: 1 } };

function sharedPet(featured: boolean) {
  return {
    id: "pet_cat",
    name: "Mochi",
    creator: { username: "ann", name: "Ann", avatarPath: null },
    featured,
    publishedAt: 1700000100,
    atlasPath: "/api/community/pet_cat/atlas.webp",
  };
}

/** The handlers in front of a Studio that remembers what the team featured. */
function setUp() {
  const handlers = new Map<ControlCenterInvokeChannel, Handler>();
  const featured = new Set<string>();
  const sessionStore = new MemoryStudioSessionStore();
  const client = createStudioClient({
    origin: () => "https://studio-api.openpets.dev",
    fetchImpl: async (input, init) => {
      const { pathname } = new URL(input instanceof Request ? input.url : String(input));
      if (init?.method === "PATCH" && pathname.startsWith("/api/admin/")) {
        const { featured: on } = JSON.parse(String(init.body)) as { featured: boolean };
        if (on) {
          featured.add(pathname);
        } else {
          featured.delete(pathname);
        }
        return Response.json({});
      }
      if (pathname === "/api/gallery/featured") {
        const prefix = "/api/admin/gallery/";
        const ids = [...featured].filter((path) => path.startsWith(prefix)).map((path) => path.slice(prefix.length));
        return Response.json({ ids });
      }
      if (pathname === "/api/community") {
        return Response.json({ pets: [sharedPet(featured.has("/api/admin/community/pet_cat"))], total: 1 });
      }
      return Response.json({ detail: "unexpected" }, { status: 500 });
    },
  });
  installControlCenterFeedIpcHandlers({
    registerHandle: createTypedControlCenterRegistrar({
      handle: (channel, handler) => {
        handlers.set(channel, handler);
      },
      authorizeSender: () => {},
    }),
    getOwnerForSender: () => undefined,
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
    readCoverTemplate: async () => new Uint8Array(),
    writeClipboardText: () => {},
    openExternal: async () => {},
    sessionStore,
    client,
    installCommunityPetFromZipUrl: async () => ({ petId: "p", displayName: "P" }),
    afterCommunityPetInstalled: () => {},
    logger: { debug: () => {}, warn: () => {} },
  });
  const invoke = async <T>(channel: ControlCenterInvokeChannel, ...args: unknown[]): Promise<T> => (
    await handlers.get(channel)!(event, ...args) as T
  );
  return { invoke, sessionStore };
}

type Result<T> = { readonly ok: boolean; readonly data?: T };

test("a featured pet shows as featured the next time the gallery is read", async () => {
  const { invoke, sessionStore } = setUp();
  sessionStore.save("tok", { id: "u", username: "team", displayName: "Team", avatarUrl: null, admin: true });
  const readShared = async () => {
    const result = await invoke<Result<readonly { readonly featured: boolean }[]>>("openpets:feed-list-community-pets");
    return result.data?.map((pet) => pet.featured);
  };
  assert.deepEqual(await readShared(), [false]);

  await invoke("openpets:feed-set-pet-featured", { source: "community", id: "pet_cat" }, true);
  await invoke("openpets:feed-set-pet-featured", { source: "gallery", id: "motion-fox" }, true);

  assert.deepEqual(await readShared(), [true]);
  const official = await invoke<Result<readonly string[]>>("openpets:feed-list-featured-pets");
  assert.deepEqual(official.data, ["motion-fox"]);
});

test("featuring needs a session and a real pet", async () => {
  const { invoke, sessionStore } = setUp();
  const target = { source: "gallery", id: "mochi" };
  assert.equal((await invoke<Result<unknown>>("openpets:feed-set-pet-featured", target, true)).ok, false);

  sessionStore.save("tok", { id: "u", username: "team", displayName: "Team", avatarUrl: null, admin: true });
  const outside = { source: "gallery", id: "../users/ann" };
  assert.equal((await invoke<Result<unknown>>("openpets:feed-set-pet-featured", outside, true)).ok, false);
  assert.deepEqual((await invoke<Result<readonly string[]>>("openpets:feed-list-featured-pets")).data, []);
});
