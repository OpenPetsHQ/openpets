import assert from "node:assert/strict";
import {
  register,
  summaryLine,
  maxEntry,
  bandFor,
  prettyWindow,
  parseThresholds,
} from "./index.js";

let createTestHarness;
try {
  ({ createTestHarness } = await import("@open-pets/plugin-sdk/testing"));
} catch {
  ({ createTestHarness } = await import("./node_modules/@open-pets/plugin-sdk/dist/testing.js"));
}

const permissions = [
  "pet:speak",
  "commands",
  "status",
  "schedule",
  "network",
  "network:local",
  "storage",
];
const locales = {
  en: JSON.parse(
    await (await import("node:fs/promises")).readFile(
      new URL("./locales/en.json", import.meta.url),
      "utf8",
    ),
  ),
};

const config = {
  pollSeconds: 60,
  port: 45455,
  providerFilter: "both",
  thresholds: "50,75,90,100",
  quietStatus: false,
};

const USAGE_URL = "http://127.0.0.1:45455/usage";

function contract({ claude5h, claude7d, codex7d }) {
  return {
    schema: 1,
    generated_at: "2026-08-25T12:34:56Z",
    providers: {
      claude: {
        display_name: "Claude",
        stale: false,
        error: null,
        windows: {
          five_hour: { utilization: claude5h, resets_at: "2026-08-25T17:00:00Z" },
          seven_day: { utilization: claude7d, resets_at: "2026-09-01T00:00:00Z" },
        },
      },
      codex: {
        display_name: "Codex",
        stale: false,
        error: null,
        windows: {
          seven_day: { utilization: codex7d, resets_at: "2026-09-01T00:00:00Z" },
        },
      },
    },
  };
}

// --- Pure helper unit tests -------------------------------------------------

const snapshot = contract({ claude5h: 12, claude7d: 1, codex7d: 3 });
assert.equal(
  summaryLine(snapshot, "both"),
  "Claude 5h: 12% 7d: 1% Codex 7d: 3%",
  "summaryLine rolls up every window led by display_name",
);
assert.equal(summaryLine(snapshot, "codex"), "Codex 7d: 3%", "summaryLine honors provider filter");
const staleSnapshot = contract({ claude5h: 12, claude7d: 1, codex7d: 3 });
staleSnapshot.providers.codex.stale = true;
assert.equal(
  summaryLine(staleSnapshot, "both"),
  "Claude 5h: 12% 7d: 1%",
  "summaryLine skips stale providers",
);
const hiddenSnapshot = contract({ claude5h: 12, claude7d: 1, codex7d: 3 });
hiddenSnapshot.providers.claude.windows.nimbus_quill = { utilization: 99, resets_at: "2026-08-25T17:00:00Z" };
assert.equal(maxEntry(hiddenSnapshot, "both").pct, 99, "without a hidden list, nimbus_quill would dominate");
assert.equal(
  summaryLine(hiddenSnapshot, "both", ["nimbus_quill"]),
  "Claude 5h: 12% 7d: 1% Codex 7d: 3%",
  "summaryLine suppresses hidden windows",
);
assert.equal(maxEntry(hiddenSnapshot, "both", ["nimbus_quill"]).pct, 12, "maxEntry ignores hidden windows");
assert.equal(prettyWindow("seven_day_sonnet"), "7d Sonnet", "prettyWindow prettifies unknown suffixes");
assert.equal(maxEntry(snapshot, "both").pct, 12, "maxEntry finds the highest utilization");
assert.equal(maxEntry(snapshot, "both").name, "Claude", "maxEntry reports the provider display_name");
assert.deepEqual(parseThresholds("90, 50 ,75,100"), [50, 75, 90, 100], "parseThresholds sorts");
assert.equal(bandFor(12, "50,75,90,100"), 0, "12% is band 0 (chill)");
assert.equal(bandFor(80, "50,75,90,100"), 2, "80% is band 2 (toasty)");
assert.equal(bandFor(100, "50,75,90,100"), 4, "100% is band 4 (empty)");

// --- (a) First tick: informative summary + status, no band personality line -

const h = createTestHarness(register, { permissions, locales, config });
h.net.mock(USAGE_URL, { json: contract({ claude5h: 12, claude7d: 1, codex7d: 3 }) });

await h.start();

assert.ok(h.calls.commands.has("usage-now"), "registers the Usage Now command");
assert.ok(h.calls.commands.has("usage-mood"), "registers the Usage Alert command");
assert.ok(h.calls.schedules.has("poll"), "schedules the poll loop");
assert.equal(h.calls.speak.length, 0, "startup greeting is opt-in");
assert.ok(
  h.calls.status.some((status) => status.text === "Claude 5h: 12% 7d: 1% Codex 7d: 3%" && status.tone === "success"),
  "first run sets the summary status",
);
assert.ok(h.calls.storage.has("band:claude:five_hour"), "first run seeds bands");

// --- (b) Upward crossing pushes a speak (with display name) AND a react ------

h.net.mock(USAGE_URL, { json: contract({ claude5h: 80, claude7d: 1, codex7d: 3 }) });
await h.clock.advance("60s");

assert.equal(h.calls.speak.length, 1, "upward crossing adds one spoken line");
assert.match(h.calls.speak[0], /^Claude/, "band line starts with the provider display name");
assert.match(h.calls.speak[0], /toasty/i, "band line uses the toasty template");
assert.match(h.calls.speak[0], /80% 5h/, "band line includes pct and window tokens");

// --- (c) No upward crossing stays quiet -------------------------------------

const speakCountAfterCrossing = h.calls.speak.length;
h.net.mock(USAGE_URL, { json: contract({ claude5h: 80, claude7d: 1, codex7d: 3 }) });
await h.clock.advance("60s");
assert.equal(h.calls.speak.length, speakCountAfterCrossing, "no new speak without an upward crossing");

h.expectNoErrors();
await h.stop();

// --- (d) Offline / thrown fetch sets warning status and does not speak -------

const offline = createTestHarness(register, { permissions, locales, config });
// No net mock registered -> ctx.net.fetch throws -> treated as offline.
await offline.start();

assert.equal(offline.calls.speak.length, 0, "offline monitor never speaks");
assert.ok(
  offline.calls.status.some((status) => status.text === "Usage monitor offline" && status.tone === "warning"),
  "offline monitor sets a warning status",
);
offline.expectNoErrors();
await offline.stop();

// --- (e) Offline at enable, then greets on the first successful snapshot ------

const late = createTestHarness(register, { permissions, locales, config: { ...config, startupGreeting: true } });
await late.start();
assert.equal(late.calls.speak.length, 0, "no greeting while the monitor is offline");

late.net.mock(USAGE_URL, { json: contract({ claude5h: 12, claude7d: 1, codex7d: 3 }) });
await late.clock.advance("60s");

assert.equal(late.calls.speak.length, 1, "greets once the monitor comes online");
assert.equal(
  late.calls.speak[0],
  "Claude 5h: 12% 7d: 1% Codex 7d: 3%",
  "the late greeting is the informative summary",
);
assert.ok(late.calls.storage.has("band:claude:five_hour"), "the late greeting seeds bands");
late.expectNoErrors();
await late.stop();

// --- (f) Already elevated at enable: greet AND warn immediately --------------

const hot = createTestHarness(register, { permissions, locales, config });
hot.net.mock(USAGE_URL, { json: contract({ claude5h: 91, claude7d: 61, codex7d: 2 }) });
await hot.start();

assert.equal(hot.calls.speak.length, 1, "elevated enable gives an immediate alert without a greeting");
assert.match(hot.calls.speak[0], /^Claude/, "the immediate alert names the provider");
assert.match(hot.calls.speak[0], /91% 5h/, "the immediate alert cites the hot window");
hot.expectNoErrors();
await hot.stop();

// --- (g) Hidden pets never break startup or stop the polling loop ------------

const hidden = createTestHarness(register, {
  permissions,
  locales,
  config: { ...config, startupGreeting: true },
});
hidden.net.mock(USAGE_URL, { json: contract({ claude5h: 91, claude7d: 61, codex7d: 2 }) });
const originalSpeak = hidden.ctx.pet.speak.bind(hidden.ctx.pet);
hidden.ctx.pet.speak = async () => {
  throw new Error("No visible, available companion presenter for plugin regis.usage-buddy.");
};
await hidden.start();
assert.ok(hidden.calls.schedules.has("poll"), "poll loop stays scheduled when no pet is visible");
assert.ok(
  hidden.calls.status.some((status) => status.tone === "warning"),
  "status still updates while all pets are hidden",
);
hidden.ctx.pet.speak = originalSpeak;
hidden.net.mock(USAGE_URL, { json: contract({ claude5h: 100, claude7d: 61, codex7d: 2 }) });
await hidden.clock.advance("60s");
assert.equal(hidden.calls.speak.length, 1, "resumes threshold alerts once a pet becomes visible");
hidden.expectNoErrors();
await hidden.stop();

console.log("Usage Buddy tests passed.");
