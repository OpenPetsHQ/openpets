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
h.net.mock("https://lrclib.net/api/get", { json: { plainLyrics: "A lyric", syncedLyrics: "[00:10.00]A lyric" } });
const beforePoll = h.calls.speak.length;
await h.clock.advance("2s");
assert.equal(h.calls.speak.length, beforePoll, "automatic track announcements are quiet by default");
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
assert.ok(h.calls.speak.some((message) => message.includes("Next Song")), "saved announcement opt-in is honored");
assert.ok(h.calls.schedules.has("spotify-lyric-next"), "explicit lyric opt-in schedules synced lyrics");

h.auth.mock(null);
await login.handler();
assert.ok(h.calls.speak.some((message) => message.startsWith("Spotify login failed:")), "executes Spotify login failure handling");

h.expectNoErrors();
await h.stop();
