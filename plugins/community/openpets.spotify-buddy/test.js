// Smoke tests for openpets.spotify-buddy.
import assert from "node:assert/strict";
import { register } from "./index.js";

let createTestHarness;
try {
  ({ createTestHarness } = await import("@open-pets/plugin-sdk/testing"));
} catch {
  ({ createTestHarness } = await import(
    new URL("../../../packages/sdk/dist/testing.js", import.meta.url)
  ));
}

const permissions = [
  "network",
  "network:write",
  "schedule",
  "storage",
  "pet:speak",
  "commands",
  "status",
  "auth",
  "ui:toast",
  "pet:interact",
];

const locales = {
  en: JSON.parse(
    await (await import("node:fs/promises")).readFile(
      new URL("./locales/en.json", import.meta.url),
      "utf8",
    ),
  ),
};

const h = createTestHarness(register, {
  permissions,
  locales,
  config: { pollIntervalSeconds: 2 },
});

await h.start();

const commandIds = [...h.calls.commands.keys()];
assert.ok(commandIds.includes("spotify-login"), "registers Spotify login command");
assert.ok(commandIds.includes("spotify-show-lyrics"), "registers lyrics command");
assert.ok(h.calls.schedules.has("spotify-poll"), "schedules the polling loop");

const login = h.calls.commands.get("spotify-login");
assert.ok(login, "exposes OAuth login through a command");

h.auth.mock({ accessToken: "access-token", expiresAt: Date.now() + 60_000 });
await login.handler();
assert.ok(h.calls.speak.includes("Successfully connected to Spotify!"), "executes Spotify login successfully");

h.net.mock("https://api.spotify.com/v1/me/player", {
  json: {
    is_playing: true,
    progress_ms: 0,
    item: { id: "track", name: "Song", artists: [{ name: "Artist" }], duration_ms: 100000 },
  },
});
h.net.mock("https://lrclib.net/api/get", {
  json: {
    plainLyrics: "A lyric",
    syncedLyrics: "[00:02.00]Next Song - Artist\n[00:10.00]A lyric",
  },
});
const beforePoll = h.calls.speak.length;
const beforeBubbles = h.calls.bubbles.length;
await h.clock.advance("2s");
assert.equal(h.calls.speak.length, beforePoll, "automatic track announcements are quiet by default");
assert.equal(h.calls.bubbles.length, beforeBubbles, "automatic track announcement bubbles are quiet by default");
assert.ok(!h.calls.netCalls.some((call) => call.url.startsWith("https://lrclib.net/")), "automatic lyrics are opt-in");
await h.calls.commands.get("spotify-show-lyrics").handler();
assert.ok(h.calls.bubbles.some(({ spec }) => spec.text === "A lyric"), "user can still request lyrics");
await h.setConfig({ pollIntervalSeconds: 2, announceTrackChanges: true, automaticLyrics: true });
h.net.mock("https://api.spotify.com/v1/me/player", {
  json: {
    is_playing: true,
    progress_ms: 0,
    item: { id: "next-track", name: "Next Song", artists: [{ name: "Artist" }], duration_ms: 100000 },
  },
});
await h.clock.advance("2s");
const announcementBubble = h.calls.bubbles.find(({ spec }) => spec.text.includes("Next Song"));
assert.ok(announcementBubble, "saved announcement opt-in shows interactive track bubble");
assert.deepEqual(
  announcementBubble.spec.actions.map((action) => action.id),
  ["spotify-previous-track", "spotify-pause-play", "spotify-next-track"],
  "track announcement bubble exposes playback controls",
);
assert.ok(h.calls.schedules.has("spotify-lyric-next"), "explicit lyric opt-in schedules synced lyrics");

// Verify sleeping Spotify device wakeup when /me/player returns 204.
h.net.mock("https://api.spotify.com/v1/me/player", { status: 204, text: "" });
h.net.mock("https://api.spotify.com/v1/me/player/devices", {
  json: { devices: [{ id: "dev-1", is_active: true }] },
});
h.net.mock("https://api.spotify.com/v1/me/player/play", { status: 204, text: "" });
await h.calls.commands.get("spotify-pause-play").handler();
assert.ok(
  h.calls.netCalls.some((call) => call.url.includes("/me/player/play?device_id=dev-1")),
  "wakes up available Spotify device when playback session is idle",
);

h.auth.mock(null);
await login.handler();
assert.ok(h.calls.speak.some((message) => message.startsWith("Spotify login failed:")), "executes Spotify login failure handling");

h.expectNoErrors();
await h.stop();
