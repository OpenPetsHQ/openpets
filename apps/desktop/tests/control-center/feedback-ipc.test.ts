import assert from "node:assert/strict";

import { installControlCenterFeedbackIpcHandlers } from "../../src/control-center/control-center-feedback-ipc.js";
import { createTypedControlCenterRegistrar } from "../../src/control-center/control-center-ipc-registrar.js";
import type { ControlCenterIpcSenderEvent } from "../../src/ipc/control-center-ipc-contract.js";
import { createFeedbackClient } from "../../src/updates/feedback-client.js";
import type { FeedbackDiagnostics, FeedbackPost, FeedbackProfileSnapshot, FeedbackResult } from "../../src/updates/feedback-contract.js";
import { normalizeControlCenterRouteTarget } from "../../src/control-center/control-center-route.js";

type Handler = (event: ControlCenterIpcSenderEvent, ...args: unknown[]) => unknown | Promise<unknown>;

const event: ControlCenterIpcSenderEvent = { sender: { id: 7 } };
const sampleDiagnostics: FeedbackDiagnostics = {
  appVersion: "5.0.0",
  platform: "darwin",
  arch: "arm64",
  installedPetCount: 3,
  motionPetCount: 1,
  enabledPluginCount: 2,
};

function samplePost(overrides: Partial<FeedbackPost> = {}): FeedbackPost {
  return {
    id: "fb_sample123",
    category: "pet",
    title: "Capybara motion pet",
    body: "A chill capybara with a tiny orange on its head.",
    sourceLocale: "en",
    translated: false,
    translatedLocale: null,
    status: "open",
    shippedVersion: null,
    visibility: "public",
    approved: true,
    authorName: "Alex",
    voteCount: 1,
    commentCount: 0,
    teamReplied: false,
    locked: false,
    mergedIntoId: null,
    pinnedCommentId: null,
    votedByMe: true,
    authoredByMe: true,
    canEdit: true,
    createdAt: 1_700_000_000,
    updatedAt: 1_700_000_000,
    ...overrides,
  };
}

// Client forwards X-OpenPets-Device, parses payloads, and classifies HTTP/network failures.
{
  const seenHeaders: Record<string, string>[] = [];
  const seenBodies: unknown[] = [];

  const client = createFeedbackClient({
    origin: () => "https://studio-api.openpets.dev",
    fetchImpl: async (input, init) => {
      const url = input instanceof URL ? input : new URL(String(input));
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seenHeaders.push(headers);
      if (typeof init?.body === "string") {
        seenBodies.push(JSON.parse(init.body));
      }
      if (url.pathname === "/api/feedback" && init?.method === "POST") {
        return new Response(JSON.stringify({ post: samplePost() }), { status: 201 });
      }
      if (url.pathname === "/api/feedback/fb_rate/vote") {
        return new Response(JSON.stringify({ detail: "slow down" }), { status: 429 });
      }
      if (url.pathname === "/api/feedback/fb_ok/vote") {
        return new Response(JSON.stringify({ votedByMe: true, voteCount: 4 }), { status: 200 });
      }
      if (url.pathname === "/api/feedback/fb_offline") {
        throw new TypeError("fetch failed");
      }
      return new Response(JSON.stringify({ items: [samplePost()], total: 1, hasMore: false }), { status: 200 });
    },
  });

  const created = await client.create("device-token-1234567890", {
    category: "pet",
    title: "Capybara motion pet",
    body: "A chill capybara with a tiny orange on its head.",
    visibility: "public",
    authorName: "Alex",
  });
  assert.equal(created.ok, true);
  assert.equal(seenHeaders[0]?.["X-OpenPets-Device"], "device-token-1234567890");

  const rateLimited = await client.vote("device-token-1234567890", "fb_rate", true);
  assert.deepEqual(rateLimited, { ok: false, kind: "rate_limited", message: "slow down" });

  const voted = await client.vote("device-token-1234567890", "fb_ok", true);
  assert.deepEqual(voted, { ok: true, data: { postId: "fb_ok", votedByMe: true, voteCount: 4 } });

  const offline = await client.detail("device-token-1234567890", "fb_offline");
  assert.equal(offline.ok, false);
  if (!offline.ok) assert.equal(offline.kind, "offline");
}

// IPC handler attaches diagnostics only for opt-in bugs, persists display name, and enforces auth & ID validation.
{
  const handlers = new Map<string, Handler>();
  const createPayloads: unknown[] = [];
  const seenUrls: string[] = [];
  let savedName: string | undefined;

  const client = createFeedbackClient({
    origin: () => "https://studio-api.openpets.dev",
    fetchImpl: async (input, init) => {
      seenUrls.push(input instanceof URL ? input.toString() : String(input));
      if (typeof init?.body === "string") {
        createPayloads.push(JSON.parse(init.body));
      }
      if (!init?.method || init.method === "GET") {
        return new Response(
          JSON.stringify({
            items: [
              samplePost({
                title: "水豚动态宠物",
                body: "一只头顶小橘子的水豚。",
                sourceLocale: "en",
                translated: true,
                translatedLocale: "zh-Hans",
                originalTitle: "Capybara motion pet",
                originalBody: "A chill capybara with a tiny orange on its head.",
              }),
            ],
            total: 1,
            hasMore: false,
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ post: samplePost({ category: "bug", visibility: "private" }) }), { status: 201 });
    },
  });

  installControlCenterFeedbackIpcHandlers({
    registerHandle: createTypedControlCenterRegistrar({
      handle: (channel, handler) => {
        handlers.set(channel, handler);
      },
      authorizeSender: () => undefined,
    }),
    client,
    getDeviceId: () => "device-token-1234567890",
    getDisplayName: () => savedName,
    setDisplayName: (name) => {
      savedName = name;
    },
    getLocale: () => "zh-Hans",
    collectDiagnostics: () => sampleDiagnostics,
    logger: { debug: () => undefined, warn: () => undefined },
  });

  const invoke = async (channel: string, ...args: unknown[]) => {
    const fn = handlers.get(channel);
    assert.ok(fn, `missing ${channel}`);
    return fn(event, ...args);
  };

  // Profile returns saved name and allowlisted diagnostics preview.
  const profile = await invoke("openpets:feedback-profile-get") as FeedbackProfileSnapshot;
  assert.equal(profile.displayName, "");
  assert.deepEqual(profile.diagnosticsPreview, sampleDiagnostics);

  // Non-bug forces visibility=public and strips diagnostics even if caller asks for them.
  const petRes = await invoke("openpets:feedback-create", {
    category: "pet",
    title: "Frog motion pet",
    body: "A cozy frog with a lily pad hat.",
    visibility: "private",
    authorName: "  Alvin  ",
    includeDiagnostics: true,
  }) as FeedbackResult<FeedbackPost>;
  assert.equal(petRes.ok, true);
  assert.equal(savedName, "Alvin");
  const firstSent = createPayloads[0] as Record<string, unknown>;
  assert.equal(firstSent.visibility, "public");
  assert.equal(firstSent.diagnostics, undefined);
  assert.equal(firstSent.locale, "zh-Hans");

  // List defaults to active app locale and preserves translated + original fields; explicit "original" overrides.
  const zhList = await invoke("openpets:feedback-list", {}) as FeedbackResult<{ items: readonly FeedbackPost[] }>;
  assert.equal(zhList.ok, true);
  if (zhList.ok) {
    assert.equal(zhList.data.items[0]?.translated, true);
    assert.equal(zhList.data.items[0]?.originalTitle, "Capybara motion pet");
  }
  assert.match(seenUrls.at(-1) ?? "", /locale=zh-Hans/);
  await invoke("openpets:feedback-list", { locale: "original" });
  assert.match(seenUrls.at(-1) ?? "", /locale=original/);

  // Bug with includeDiagnostics=true attaches main-process diagnostics and honors private visibility.
  await invoke("openpets:feedback-create", {
    category: "bug",
    title: "DPI blur on Windows",
    body: "Blurry pet on 150% monitor scaling.",
    visibility: "private",
    includeDiagnostics: true,
  });
  const secondSent = createPayloads[1] as Record<string, unknown>;
  assert.equal(secondSent.visibility, "private");
  assert.deepEqual(secondSent.diagnostics, sampleDiagnostics);

  // Malformed post IDs are rejected before touching network.
  await assert.rejects(() => invoke("openpets:feedback-detail", "../etc/passwd"), /Invalid feedback postId/);
}

// Route normalization preserves valid feedback deep-link targets and rejects bad IDs.
{
  assert.deepEqual(
    normalizeControlCenterRouteTarget({ route: "feedback", feedbackCategory: "pet", feedbackCompose: true }),
    { route: "feedback", feedbackCategory: "pet", feedbackCompose: true },
  );
  assert.deepEqual(
    normalizeControlCenterRouteTarget({ route: "feedback", feedbackCategory: "invalid", feedbackPostId: "bad/id" }),
    { route: "feedback" },
  );
}

console.error("Control Center feedback client & IPC validation passed.");
