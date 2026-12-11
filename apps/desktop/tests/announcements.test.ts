import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  parseAnnouncementsFeed,
  resolveAnnouncementForLocale,
  listEligibleAnnouncements,
} from "../src/announcements-core.js";
import { AnnouncementsService, resolveAnnouncementsPreviewEnv } from "../src/announcements-service.js";
import { installControlCenterAnnouncementsIpcHandlers } from "../src/control-center-announcements-ipc.js";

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

test("resolves localized copy with exact locale, base language fallback, and English default", () => {
  const [item] = parseAnnouncementsFeed(feed([
    {
      ...baseAnnouncement,
      locales: {
        zh: { title: "你好", ctaLabel: "查看" },
        "zh-tw": { title: "哈囉" },
      },
    },
  ]));

  const exact = resolveAnnouncementForLocale(item, "zh-TW");
  assert.equal(exact.title, "哈囉");
  assert.equal(exact.cta.label, "Visit");

  const base = resolveAnnouncementForLocale(item, "zh-CN");
  assert.equal(base.title, "你好");
  assert.equal(base.cta.label, "查看");

  const fallback = resolveAnnouncementForLocale(item, "fr-FR");
  assert.equal(fallback.title, "Hello");
});

test("rejects invalid dates, duplicates, invalid routes, and untrusted URLs", () => {
  for (const items of [
    [baseAnnouncement, baseAnnouncement],
    [{ ...baseAnnouncement, startsAt: "2026-02-30T00:00:00Z" }],
    [{ ...baseAnnouncement, startsAt: "2026-02-01T24:00:00Z" }],
    [{ ...baseAnnouncement, cta: { type: "external", label: "Visit", url: "https://openpets.dev.evil.test/" } }],
    [{ ...baseAnnouncement, cta: { type: "external", label: "Repo", url: "https://github.com/other/repo" } }],
    [{ ...baseAnnouncement, cta: { type: "navigate", label: "Bad", route: "admin" } }],
    [{ ...baseAnnouncement, image: { url: "http://openpets.dev/image", alt: "art" } }],
    [{ ...baseAnnouncement, image: { url: "https://openpets.dev/image", alt: "art", fit: "stretch" } }],
    [{ ...baseAnnouncement, presentation: "toast" }],
    [{ ...baseAnnouncement, theme: "neon" }],
    [{ ...baseAnnouncement, platforms: ["freebsd"] }],
    [{ ...baseAnnouncement, highlights: ["a", "b", "c", "d", "e"] }],
    [{ ...baseAnnouncement, minVersion: "broken" }],
    [{ ...baseAnnouncement, minVersion: "v5.0.0" }],
    [{ ...baseAnnouncement, maxVersion: "5.0.0-beta" }],
    [{ ...baseAnnouncement, minVersion: "05.0.0" }],
  ]) {
    assert.throws(() => parseAnnouncementsFeed(feed(items)));
  }
});

test("allows GitHub OpenPetsHQ release URLs for external CTA", () => {
  const items = parseAnnouncementsFeed(feed([
    {
      ...baseAnnouncement,
      cta: {
        type: "external",
        label: "Release",
        url: "https://github.com/OpenPetsHQ/openpets/releases/tag/v5.0.0",
      },
    },
  ]));
  assert.equal(items.length, 1);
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
    // Seed legacy v1 state file to verify seamless migration.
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

test("coalesces refresh, falls back on failure and never selects expired cache", async () => {
  let clock = now;
  let calls = 0;
  const service = new AnnouncementsService({
    userData: tmpdir(),
    version: "5.0.0",
    preview: false,
    now: () => clock,
    log: () => {},
    openExternal: async () => {},
    fetch: async () => {
      calls++;
      if (calls > 1) {
        throw new Error("offline");
      }
      return new Response(JSON.stringify(feed([baseAnnouncement])));
    },
  });
  await Promise.all([service.get(), service.get()]);
  assert.equal(calls, 1);
  clock += 16 * 60 * 1000;
  assert.equal((await service.get()).modal?.id, "first");
  clock = Date.parse("2027-01-01T00:00:00Z");
  assert.equal((await service.get()).modal, null);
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

test("timeout fails quietly and cancels a stalled response body", async () => {
  let cancelled = false;
  const service = new AnnouncementsService({
    userData: tmpdir(),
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
});

test("oversized response is cancelled without replacing the cached announcement", async () => {
  let clock = now;
  let calls = 0;
  let cancelled = false;
  const service = new AnnouncementsService({
    userData: tmpdir(),
    version: "5.0.0",
    preview: false,
    now: () => clock,
    log: () => {},
    openExternal: async () => {},
    fetch: async () => {
      calls++;
      if (calls === 1) {
        return new Response(JSON.stringify(feed([baseAnnouncement])));
      }
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(256 * 1024 + 1));
        },
        cancel() {
          cancelled = true;
        },
      });
      return new Response(body);
    },
  });
  assert.equal((await service.get()).modal?.id, "first");
  clock += 16 * 60 * 1000;
  assert.equal((await service.get()).modal?.id, "first");
  assert.equal(cancelled, true);
});

test("IPC checks sender and validates IDs, targets, and action slots", async () => {
  const handlers = new Map<string, (event: { sender: { id: number } }, ...args: unknown[]) => unknown>();
  const service = new AnnouncementsService({
    userData: tmpdir(),
    version: "5.0.0",
    preview: true,
    log: () => {},
    openExternal: async () => {},
  });
  installControlCenterAnnouncementsIpcHandlers({
    registerHandle: (channel, handler) => {
      handlers.set(channel, handler);
    },
    authorizeSender: (event) => {
      if (event.sender.id !== 1) {
        throw new Error("unauthorized");
      }
    },
    getService: () => service,
  });
  const open = handlers.get("openpets:announcements-open-link")!;
  const dismiss = handlers.get("openpets:announcements-dismiss")!;
  assert.throws(() => open({ sender: { id: 2 } }, "preview-v5-launch"));
  assert.throws(() => open({ sender: { id: 1 } }, "https://evil.test/"));
  assert.throws(() => open({ sender: { id: 1 } }, "preview-v5-launch", "tertiary"));
  assert.throws(() => dismiss({ sender: { id: 1 } }, "preview-v5-launch", "toast"));
  await assert.rejects(Promise.resolve(open({ sender: { id: 1 } }, "other")));
});
