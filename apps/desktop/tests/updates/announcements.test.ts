import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  listEligibleAnnouncements,
  listFeedAnnouncements,
  parseAnnouncementsFeed,
  resolveAnnouncementForLocale,
} from "../../src/updates/announcements-core.js";
import { AnnouncementsService, resolveAnnouncementsPreviewEnv } from "../../src/updates/announcements-service.js";
import { installControlCenterAnnouncementsIpcHandlers } from "../../src/control-center/control-center-announcements-ipc.js";
import { createTypedControlCenterRegistrar } from "../../src/control-center/control-center-ipc-registrar.js";

const baseAnnouncement = {
  id: "first",
  startsAt: "2026-01-01T00:00:00Z",
  expiresAt: "2027-01-01T00:00:00Z",
  presentation: "modal+banner",
  theme: "feature",
  eyebrow: "News",
  title: "Hello",
  body: "News body",
  highlights: ["Fast motion", "Custom outfits"],
  image: {
    url: "https://openpets.dev/announcements/hero.webp",
    alt: "Hero artwork",
    fit: "contain",
  },
  cta: { type: "external", label: "Visit", url: "https://openpets.dev/" },
  secondaryCta: { type: "navigate", label: "Browse pets", route: "get-pets" },
};

const feed = (items: unknown[]) => ({ schemaVersion: 2, announcements: items });
const now = Date.parse("2026-06-01T00:00:00Z");

test("selects active compatible highest priority, platform-filtered, then newest", () => {
  const items = parseAnnouncementsFeed(feed([
    baseAnnouncement,
    { ...baseAnnouncement, id: "old", priority: 2 },
    {
      ...baseAnnouncement,
      id: "mac-only",
      priority: 5,
      platforms: ["darwin"],
    },
    {
      ...baseAnnouncement,
      id: "new",
      priority: 2,
      startsAt: "2026-02-01T00:00:00Z",
      minVersion: "5.0.0",
      maxVersion: "5.0.0",
    },
    { ...baseAnnouncement, id: "future", priority: 10, startsAt: "2026-12-01T00:00:00Z" },
  ]));

  assert.equal(listEligibleAnnouncements(items, { version: "5.0.0", platform: "darwin", now })[0]?.id, "mac-only");
  assert.equal(listEligibleAnnouncements(items, { version: "5.0.0", platform: "win32", now })[0]?.id, "new");
  assert.equal(listEligibleAnnouncements(items, { version: "5.1.0", platform: "win32", now })[0]?.id, "old");
  assert.deepEqual(
    listEligibleAnnouncements(items, { version: "5.0.0", platform: "darwin", now: Date.parse("2027-01-01T00:00:00Z") }),
    [],
  );
});

test("resolves localized copy including media alts with exact locale, base language fallback, and English default", () => {
  const [item] = parseAnnouncementsFeed(feed([
    {
      ...baseAnnouncement,
      video: {
        url: "https://cdn.example.com/demo.mp4",
        poster: "https://cdn.example.com/demo.webp",
        alt: "Demo clip",
        autoplay: true,
        loop: true,
      },
      gallery: [
        { url: "https://openpets.dev/outfits/1.webp", alt: "Hoodie" },
        { url: "https://openpets.dev/outfits/2.webp", alt: "Raincoat" },
      ],
      locales: {
        zh: {
          title: "你好",
          ctaLabel: "查看",
          imageAlt: "主图",
          videoAlt: "演示视频",
          galleryAlts: ["卫衣", "雨衣"],
        },
        "zh-tw": { title: "哈囉" },
      },
    },
  ]));

  const exact = resolveAnnouncementForLocale(item!, "zh-TW");
  assert.equal(exact.title, "哈囉");
  assert.equal(exact.cta?.label, "Visit");

  const base = resolveAnnouncementForLocale(item!, "zh-CN");
  assert.equal(base.title, "你好");
  assert.equal(base.cta?.label, "查看");
  assert.equal(base.image?.alt, "主图");
  assert.equal(base.video?.alt, "演示视频");
  assert.deepEqual(base.gallery?.map((entry) => entry.alt), ["卫衣", "雨衣"]);

  const fallback = resolveAnnouncementForLocale(item!, "fr-FR");
  assert.equal(fallback.title, "Hello");
  assert.equal(fallback.video?.alt, "Demo clip");
});

test("skips individual malformed or duplicate items without discarding valid feed posts", () => {
  const skipped: Array<{ reason: string; index: number }> = [];
  const items = parseAnnouncementsFeed(
    feed([
      baseAnnouncement,
      baseAnnouncement, // duplicate ID -> skipped
      { ...baseAnnouncement, id: "bad-date", startsAt: "2026-02-30T00:00:00Z" },
      { ...baseAnnouncement, id: "bad-scheme", cta: { type: "external", label: "Bad", url: "javascript:alert(1)" } },
      { ...baseAnnouncement, id: "http-url", cta: { type: "external", label: "Bad", url: "http://openpets.dev/" } },
      { ...baseAnnouncement, id: "bad-route", cta: { type: "navigate", label: "Bad", route: "admin" } },
      { ...baseAnnouncement, id: "bad-video", video: { url: "http://cdn.example.com/demo.mp4" } },
      { ...baseAnnouncement, id: "bad-pres", presentation: "toast" },
      { ...baseAnnouncement, id: "modal-no-cta", presentation: "modal", cta: undefined },
      {
        ...baseAnnouncement,
        id: "valid-feed-post",
        presentation: "feed",
        theme: "future-theme", // falls back cleanly to "feature"
        category: "pet",
        version: "5.1.0-beta.1",
        highlights: ["1", "2", "3", "4", "5", "6"],
        cta: undefined,
      },
    ]),
    (reason, index) => skipped.push({ reason, index }),
  );

  assert.deepEqual(items.map((item) => item.id), ["first", "valid-feed-post"]);
  assert.equal(items[1]?.theme, "feature");
  assert.equal(items[1]?.category, "pet");
  assert.equal(items[1]?.version, "5.1.0-beta.1");
  assert.equal(items[1]?.highlights?.length, 6);
  assert.equal(skipped.length, 8);
});

test("allows any HTTPS external link, deep-link CTAs, update CTAs, and video/gallery posts", () => {
  const items = parseAnnouncementsFeed(feed([
    {
      id: "competition",
      startsAt: "2026-05-01T00:00:00Z",
      publishedAt: "2026-05-02T00:00:00Z",
      pinned: true,
      presentation: "feed",
      theme: "celebration",
      category: "event",
      eyebrow: "Competition",
      title: "Spring Pet Design Contest",
      body: "Submit your design in Studio or join Discord.",
      cta: { type: "external", label: "Enter in Studio", url: "https://openpets.dev/studio/challenges" },
      secondaryCta: { type: "external", label: "Join Discord", url: "https://discord.gg/openpets" },
    },
    {
      id: "new-pet",
      startsAt: "2026-05-01T00:00:00Z",
      publishedAt: "2026-05-05T00:00:00Z",
      presentation: "feed",
      theme: "launch",
      category: "pet",
      eyebrow: "New Pet",
      title: "Meet Capybara",
      body: "Now available in Get Pets.",
      video: { url: "https://cdn.openpets.dev/clips/capybara.mp4", loop: true },
      cta: { type: "navigate", label: "View Capybara", route: "get-pets", petId: "capybara-motion" },
    },
    {
      id: "new-plugin",
      startsAt: "2026-05-01T00:00:00Z",
      publishedAt: "2026-05-04T00:00:00Z",
      presentation: "feed",
      theme: "feature",
      category: "plugin",
      eyebrow: "New Plugin",
      title: "Focus Buddy 2.0",
      body: "Install straight from Marketplace.",
      cta: { type: "navigate", label: "Open Plugin", route: "plugins", pluginId: "openpets.focus-buddy", tab: "browse" },
      secondaryCta: { type: "update", label: "Update OpenPets" },
    },
    {
      id: "hidden-maintenance",
      startsAt: "2026-05-01T00:00:00Z",
      presentation: "banner",
      showInFeed: false,
      theme: "notice",
      eyebrow: "Notice",
      title: "Scheduled maintenance",
      body: "Catalog refresh in progress.",
      cta: { type: "external", label: "Status", url: "https://status.openpets.dev/" },
    },
  ]));

  const sorted = listFeedAnnouncements(items);
  assert.deepEqual(sorted.map((item) => item.id), ["competition", "new-pet", "new-plugin"]);
});

test("feed-only posts never surface as modal/banner and markFeedSeen persists unreadIds across restarts", async () => {
  const userData = mkdtempSync(join(tmpdir(), "openpets-announcements-feed-"));
  try {
    const options = {
      userData,
      version: "5.0.0",
      platform: "darwin" as const,
      preview: false as const,
      now: () => now,
      log: () => {},
      openExternal: async () => {},
      fetch: async () => new Response(JSON.stringify(feed([
        {
          id: "feed-post-1",
          startsAt: "2026-05-01T00:00:00Z",
          presentation: "feed",
          theme: "launch",
          category: "pet",
          eyebrow: "New Pet",
          title: "Capybara arrived",
          body: "Check it out in Get Pets.",
        },
        {
          id: "feed-post-2",
          startsAt: "2026-05-02T00:00:00Z",
          presentation: "feed",
          theme: "celebration",
          category: "outfit",
          eyebrow: "New Outfit",
          title: "Raincoat outfit",
          body: "Fresh look for Hoodie Cat.",
        },
      ]))),
    };

    const first = new AnnouncementsService(options);
    const snap = await first.get();
    assert.equal(snap.modal, null);
    assert.equal(snap.banner, null);
    assert.deepEqual(snap.feed.map((item) => item.id), ["feed-post-2", "feed-post-1"]);
    assert.deepEqual(snap.unreadIds, ["feed-post-2", "feed-post-1"]);

    const afterSeen = await first.markFeedSeen(["feed-post-2", "feed-post-1"]);
    assert.deepEqual(afterSeen.unreadIds, []);

    const restarted = new AnnouncementsService(options);
    const reloaded = await restarted.get();
    assert.deepEqual(reloaded.unreadIds, []);
  } finally {
    rmSync(userData, { recursive: true, force: true });
  }
});

test("modal and banner dismissal survive restart independently and migrate legacy dismissedIds", async () => {
  const userData = mkdtempSync(join(tmpdir(), "openpets-announcements-"));
  const opened: string[] = [];
  const options = {
    userData,
    version: "5.0.0",
    platform: "darwin" as const,
    preview: false as const,
    now: () => now,
    log: () => {},
    openExternal: async (url: string) => {
      opened.push(url);
    },
    fetch: async () => new Response(JSON.stringify(feed([baseAnnouncement]))),
  };
  try {
    writeFileSync(join(userData, "announcements.json"), JSON.stringify({ dismissedIds: ["legacy-id"] }));
    const first = new AnnouncementsService(options);
    const initial = await first.get();
    assert.equal(initial.modal?.id, "first");
    assert.equal(initial.banner?.id, "first");

    const afterModal = await first.dismiss("first", "modal");
    assert.equal(afterModal.modal?.id, undefined);
    assert.equal(afterModal.banner?.id, "first");

    const afterBanner = await first.dismiss("first", "banner");
    assert.equal(afterBanner.modal?.id, undefined);
    assert.equal(afterBanner.banner?.id, undefined);

    const restarted = new AnnouncementsService(options);
    const snap = await restarted.get();
    assert.equal(snap.modal?.id, undefined);
    assert.equal(snap.banner?.id, undefined);

    await restarted.openLink("first", "primary");
    await assert.rejects(restarted.openLink("first", "secondary"));
    await assert.rejects(restarted.openLink("other"));
    assert.deepEqual(opened, ["https://openpets.dev/"]);
  } finally {
    rmSync(userData, { recursive: true, force: true });
  }
});

test("supports local JSON file preview in development", async () => {
  const dir = mkdtempSync(join(tmpdir(), "openpets-announcements-preview-"));
  const previewPath = join(dir, "preview.json");
  writeFileSync(previewPath, JSON.stringify(feed([{ ...baseAnnouncement, id: "local-preview", presentation: "banner" }])));
  try {
    assert.equal(resolveAnnouncementsPreviewEnv(true, previewPath), false);
    assert.deepEqual(resolveAnnouncementsPreviewEnv(false, previewPath), { filePath: previewPath });
    assert.equal(resolveAnnouncementsPreviewEnv(false, "1"), true);

    const service = new AnnouncementsService({
      userData: dir,
      version: "5.0.0",
      preview: { filePath: previewPath },
      now: () => now,
      log: () => {},
      openExternal: async () => {},
    });
    const snap = await service.get();
    assert.equal(snap.modal?.id, undefined);
    assert.equal(snap.banner?.id, "local-preview");
    assert.deepEqual(snap.feed.map((item) => item.id), ["local-preview"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a higher-priority banner and a previously dismissed modal do not hide an unseen modal", async () => {
  const userData = mkdtempSync(join(tmpdir(), "openpets-announcements-priority-"));
  try {
    writeFileSync(join(userData, "announcements.json"), JSON.stringify({ dismissedIds: ["seen"] }));
    const service = new AnnouncementsService({
      userData,
      version: "5.0.0",
      preview: false,
      now: () => now,
      log: () => {},
      openExternal: async () => {},
      fetch: async () => new Response(JSON.stringify(feed([
        { ...baseAnnouncement, id: "banner", priority: 10, presentation: "banner" },
        { ...baseAnnouncement, id: "seen", priority: 5, presentation: "modal" },
        baseAnnouncement,
      ]))),
    });

    const snapshot = await service.get();
    assert.equal(snapshot.modal?.id, "first");
    assert.equal(snapshot.banner?.id, "banner");

    const afterDismiss = await service.dismiss("banner", "banner");
    assert.equal(afterDismiss.banner?.id, "first");
  } finally {
    rmSync(userData, { recursive: true, force: true });
  }
});

test("coalesces refresh, supports manual refreshNow, falls back on failure, and never selects expired cache", async () => {
  const userData = mkdtempSync(join(tmpdir(), "openpets-announcements-coalesce-"));
  try {
    let clock = now;
    let calls = 0;
    const service = new AnnouncementsService({
      userData,
      version: "5.0.0",
      preview: false,
      now: () => clock,
      log: () => {},
      openExternal: async () => {},
      fetch: async () => {
        calls++;
        if (calls === 2) {
          return new Response(JSON.stringify(feed([{ ...baseAnnouncement, title: "Manually refreshed" }])));
        }
        if (calls > 2) {
          throw new Error("offline");
        }
        return new Response(JSON.stringify(feed([baseAnnouncement])));
      },
    });
    await Promise.all([service.get(), service.get()]);
    assert.equal(calls, 1);

    const manual = await service.refreshNow();
    assert.equal(calls, 2);
    assert.equal(manual.modal?.title, "Manually refreshed");

    clock += 16 * 60 * 1000;
    assert.equal((await service.get()).modal?.title, "Manually refreshed");
    clock = Date.parse("2027-01-01T00:00:00Z");
    assert.equal((await service.get()).modal, null);
  } finally {
    rmSync(userData, { recursive: true, force: true });
  }
});

test("an open campaign follows feed edits and withdrawal even after another campaign takes priority", async () => {
  const userData = mkdtempSync(join(tmpdir(), "openpets-announcements-live-"));
  try {
    let clock = now;
    const higherPriority = { ...baseAnnouncement, id: "higher-priority", priority: 10 };
    let items = [baseAnnouncement];
    const service = new AnnouncementsService({
      userData,
      version: "5.0.0",
      preview: false,
      now: () => clock,
      log: () => {},
      openExternal: async () => {},
      fetch: async () => Response.json(feed(items)),
    });

    assert.equal((await service.get()).modal?.id, "first");
    items = [{ ...baseAnnouncement, title: "Updated campaign" }, higherPriority];
    clock += 16 * 60 * 1000;
    const refreshed = await service.get("first");
    assert.equal(refreshed.modal?.id, "higher-priority");
    assert.equal(refreshed.openDialog?.title, "Updated campaign");

    items = [higherPriority];
    clock += 16 * 60 * 1000;
    assert.equal((await service.get("first")).openDialog, undefined);
  } finally {
    rmSync(userData, { recursive: true, force: true });
  }
});

test("large localized feeds (>256 KiB) load cleanly without artificial byte caps", async () => {
  const userData = mkdtempSync(join(tmpdir(), "openpets-announcements-large-"));
  try {
    const largePosts = Array.from({ length: 80 }, (_, index) => ({
      ...baseAnnouncement,
      id: `post-${index}`,
      presentation: "feed",
      body: `Detailed changelog entry ${index}: ${"x".repeat(4_000)}`,
    }));
    const service = new AnnouncementsService({
      userData,
      version: "5.0.0",
      preview: false,
      now: () => now,
      log: () => {},
      openExternal: async () => {},
      fetch: async () => new Response(JSON.stringify(feed(largePosts))),
    });
    const snap = await service.get();
    assert.equal(snap.feed.length, 80);
  } finally {
    rmSync(userData, { recursive: true, force: true });
  }
});

test("timeout fails quietly and cancels a stalled response body", async () => {
  const userData = mkdtempSync(join(tmpdir(), "openpets-announcements-timeout-"));
  try {
    let cancelled = false;
    const service = new AnnouncementsService({
      userData,
      version: "5.0.0",
      preview: false,
      log: () => {},
      openExternal: async () => {},
      timeoutMs: 5,
      fetch: async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            cancel() {
              cancelled = true;
            },
          }),
        ),
    });
    assert.equal((await service.get()).modal, null);
    assert.equal(cancelled, true);
  } finally {
    rmSync(userData, { recursive: true, force: true });
  }
});

test("IPC checks sender and validates IDs, targets, feed-seen lists, and action slots", async () => {
  const userData = mkdtempSync(join(tmpdir(), "openpets-announcements-ipc-"));
  try {
    const handlers = new Map<string, (event: { sender: { id: number } }, ...args: unknown[]) => unknown>();
    const service = new AnnouncementsService({
      userData,
      version: "5.0.0",
      preview: true,
      log: () => {},
      openExternal: async () => {},
    });
    installControlCenterAnnouncementsIpcHandlers({
      registerHandle: createTypedControlCenterRegistrar({
        handle: (channel, handler) => {
          handlers.set(channel, handler);
        },
        authorizeSender: (event) => {
          if (event.sender.id !== 1) {
            throw new Error("unauthorized");
          }
        },
      }),
      getService: () => service,
    });
    const open = handlers.get("openpets:announcements-open-link")!;
    const dismiss = handlers.get("openpets:announcements-dismiss")!;
    const markSeen = handlers.get("openpets:announcements-mark-feed-seen")!;
    const refresh = handlers.get("openpets:announcements-refresh")!;
    assert.throws(() => open({ sender: { id: 2 } }, "preview-v5-launch"));
    assert.throws(() => open({ sender: { id: 1 } }, "https://evil.test/"));
    assert.throws(() => open({ sender: { id: 1 } }, "preview-v5-launch", "tertiary"));
    assert.throws(() => dismiss({ sender: { id: 1 } }, "preview-v5-launch", "toast"));
    assert.throws(() => markSeen({ sender: { id: 1 } }, "not-an-array"));
    assert.throws(() => markSeen({ sender: { id: 1 } }, ["https://evil.test/"]));
    assert.throws(() => refresh({ sender: { id: 2 } }));
    await assert.rejects(Promise.resolve(open({ sender: { id: 1 } }, "other")));
  } finally {
    rmSync(userData, { recursive: true, force: true });
  }
});
