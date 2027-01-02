import assert from "node:assert/strict";
import test from "node:test";

import { installStudioClipsIpcHandlers } from "../../src/control-center/control-center-studio-clips-ipc.js";
import type { ControlCenterIpcSenderEvent } from "../../src/ipc/control-center-ipc-contract.js";
import { canAddOutfit } from "../../src/renderer/src/studio/pet-makeover.js";
import {
  canShareStudioPet,
  clipInUse,
  clipState,
  isStudioProjectWorking,
  keepLoadedPictures,
  studioAnimationProgress,
  studioPetClip,
} from "../../src/renderer/src/studio/studio-project-state.js";
import {
  parseStudioAccountOverviewFromMe,
  parseStudioProjectSummary,
  STUDIO_PIXEL_STYLE_IDS,
  studioPetPrice,
} from "../../src/studio/studio-billing-contract.js";
import { createStudioClient } from "../../src/studio/studio-client.js";

const origin = "https://studio-api.openpets.dev";
const nowMs = 1_800_000_000_000;
const link = `exp=${nowMs / 1000 + 6 * 3600}&sig=a`;

const idle = { id: "clip-idle", label: "Idle", status: "done", take: 2, takes: [{ id: 1 }, { id: 2, note: "calmer" }] };
const walk = { id: "clip-walk", label: "Walk", status: "submitted", take: null, takes: [] };

function project(overrides: Record<string, unknown> = {}) {
  return parseStudioProjectSummary({
    id: "proj_1",
    name: "Pip",
    kind: "pixel",
    status: "ready",
    approvedCandidate: 0,
    atlasVersion: 3,
    assetQuery: link,
    candidates: [],
    rows: [],
    clips: [idle],
    ...overrides,
  }, origin);
}

function firstClip(pet: ReturnType<typeof project>) {
  const clip = pet.clips[0];
  assert.ok(clip);
  return clip;
}

test("a pet from before there were kinds is a Classic one", () => {
  assert.equal(project({ kind: undefined }).kind, "classic");
  assert.equal(project({ kind: "hologram" }).kind, "classic");
});

test("a clip points to the pictures of the version in use", () => {
  const pet = project();
  assert.equal(pet.atlasUrl, null);
  const take = clipInUse(firstClip(pet));
  assert.equal(take?.note, "calmer");
  assert.equal(take?.previewUrl, `${origin}/api/projects/proj_1/files/clips/clip-idle/2/preview.webp?${link}`);
  assert.equal(studioPetClip(pet), take);
  assert.equal(clipInUse(firstClip(project({ assetQuery: undefined })))?.previewUrl, null);
});

test("malformed clips, versions and animations to add are left out", () => {
  const pet = project({
    clips: [{ ...idle, id: "../secrets" }, null, { ...idle, take: 9, takes: [{ id: "1" }, { id: 0 }, { id: 3 }] }],
    addableClips: [{ id: "eat", label: "Eat" }, { id: "no/such" }, "oops"],
  });
  assert.equal(pet.clips.length, 1);
  assert.deepEqual(firstClip(pet).takes.map((take) => take.id), [3]);
  assert.equal(firstClip(pet).takeId, null);
  assert.deepEqual(pet.addableClips, [{ id: "eat", label: "Eat" }]);
});

test("a failed redo leaves the earlier version in the pet", () => {
  assert.equal(clipState(firstClip(project({ clips: [{ ...idle, status: "failed", error: "no" }] }))), "done");
  assert.equal(clipState(firstClip(project({ clips: [{ ...walk, status: "failed" }] }))), "failed");
  const busy = project({ clips: [idle, walk] });
  assert.equal(isStudioProjectWorking(busy), true);
  assert.deepEqual(studioAnimationProgress(busy), { done: 1, failed: 0, total: 2 });
});

test("a warning stays with the version it is about", () => {
  const takes = [{ id: 1, warnings: [] }, { id: 2, warnings: ["the pet leaves the picture"] }];
  const isFlagged = (take: number) => clipInUse(firstClip(project({ clips: [{ ...idle, take, takes }] })))?.isFlagged;
  assert.equal(isFlagged(2), true);
  assert.equal(isFlagged(1), false);
});

test("a loaded clip keeps its pictures, a new version gets its own", () => {
  const before = project();
  const redone = { ...idle, take: 3, takes: [...idle.takes, { id: 3 }] };
  const after = keepLoadedPictures(before, project({ assetQuery: link.replace("sig=a", "sig=b"), clips: [redone] }), nowMs);
  const urls = firstClip(after).takes.map((take) => take.previewUrl?.slice(-5));
  assert.deepEqual(urls, ["sig=a", "sig=a", "sig=b"]);
});

test("only Classic pets are dressed and shared", () => {
  assert.equal(canAddOutfit(project()), false);
  assert.equal(canShareStudioPet(project()), false);
  assert.equal(canAddOutfit(project({ kind: "classic" })), true);
  assert.equal(canShareStudioPet(project({ kind: "classic" })), true);
});

test("the account says what each kind costs, and only offers the kinds Studio names", () => {
  const classic = { look: 1, maxLooks: 3, retryLook: 1, animate: 11, regenerate: 1, eyes: 3, activity: 1 };
  const account = { user: { id: "user_1", username: "pip" }, credits: { balance: 5 }, costs: classic };
  assert.deepEqual(Object.keys(parseStudioAccountOverviewFromMe(account, origin).kindCosts), ["classic"]);

  const pixel = { look: 1, maxLooks: 3, retryLook: 1, animate: 10, regenerate: 1, clip: 1 };
  const { kindCosts } = parseStudioAccountOverviewFromMe({ ...account, kinds: { classic, pixel } }, origin);
  assert.equal(studioPetPrice(kindCosts.classic), 12);
  assert.ok(kindCosts.pixel);
  assert.equal(studioPetPrice(kindCosts.pixel), 11);
  assert.equal(kindCosts.motion, undefined);
});

test("a Pixel pet keeps the style it was drawn in", () => {
  for (const style of STUDIO_PIXEL_STYLE_IDS) assert.equal(project({ style }).style, style);
  assert.equal(project({ style: "hologram" }).style, "auto");
});

test("the app asks for clips well formed, and never sends a malformed request", async () => {
  const sent: string[] = [];
  let creditsChanged = 0;
  const client = createStudioClient({
    origin: () => origin,
    fetchImpl: async (input, init) => {
      const path = String(input).slice(`${origin}/api/projects/`.length);
      sent.push([init?.method, path, init?.body].filter(Boolean).join(" "));
      return Response.json({ id: "proj_1", name: "Pip", kind: "pixel", status: "ready", clips: [idle] });
    },
  });
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  installStudioClipsIpcHandlers({
    registerHandle: ((channel: string, handler: (...args: unknown[]) => unknown) => {
      handlers.set(channel, handler);
    }) as never,
    client,
    requireToken: () => ({ ok: true, data: "token" }),
    notifyCreditsChanged: () => {
      creditsChanged += 1;
    },
  });
  const call = (channel: string, ...args: unknown[]) => (
    handlers.get(`openpets:studio-clip-${channel}`)?.({} as ControlCenterIpcSenderEvent, ...args) as Promise<{ ok: boolean }>
  );

  assert.equal((await call("add", "proj_1", { clipId: "eat" })).ok, true);
  assert.equal((await call("add", "proj_1", { name: " Backflip ", description: "flips once" })).ok, true);
  assert.equal((await call("redo", "proj_1", "clip-walk", "slower")).ok, true);
  assert.equal((await call("use-take", "proj_1", "clip-walk", 2)).ok, true);
  assert.equal((await call("remove", "proj_1", "clip-eat")).ok, true);
  assert.deepEqual(sent, [
    'POST proj_1/clips {"clip":"eat"}',
    'POST proj_1/clips {"name":"Backflip","description":"flips once"}',
    'POST proj_1/clips/clip-walk/redo {"note":"slower"}',
    'PUT proj_1/clips/clip-walk/take {"take":2}',
    "DELETE proj_1/clips/clip-eat",
  ]);
  assert.equal(creditsChanged, 5);

  const malformed = [
    call("add", "proj_1", { name: "Backflip", description: " " }),
    call("add", "proj_1", { clipId: "../eat" }),
    call("add", "../proj", { clipId: "eat" }),
    call("redo", "proj_1", "idle", ""),
    call("use-take", "proj_1", "clip-walk", 0.5),
    call("remove", "proj_1", "clip-walk/../.."),
  ];
  assert.ok((await Promise.all(malformed)).every((result) => !result.ok));
  assert.equal(sent.length, 5);
});
