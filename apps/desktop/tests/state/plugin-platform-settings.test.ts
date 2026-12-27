import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  createProviderProfile,
  getPluginPlatformSettings,
  initializePluginPlatformSettings,
  saveProviderConfiguration,
  updateProviderProfile,
  validateProviderBaseUrl,
  validateProviderHeaders,
  validateProviderProfile,
  validateProviderProfilePatch,
} from "../../src/state/plugin-platform-settings.js";

const dir = mkdtempSync(join(tmpdir(), "openpets-platform-settings-"));
try {
  // Persisted profiles with additive unknown keys load cleanly instead of being quarantined.
  writeFileSync(join(dir, "openpets-plugin-platform.json"), JSON.stringify({
    version: 1,
    profiles: {
      "future-text": {
        id: "future-text",
        label: "Future Text",
        adapter: "openai-compatible-text",
        model: "llama3.2",
        baseUrl: "http://100.64.0.10:11434/v1",
        futureField: "ignored-cleanly",
      },
      "broken-entry": {
        id: "broken-entry",
        label: "Broken",
        adapter: "elevenlabs-tts",
        model: "",
      },
    },
    selections: { text: "future-text", stt: null, tts: null },
  }), "utf8");

  const loaded = initializePluginPlatformSettings(dir);
  assert.equal(loaded.profiles["future-text"]?.model, "llama3.2");
  assert.equal(Object.hasOwn(loaded.profiles["future-text"] ?? {}, "futureField"), false);
  assert.equal(loaded.quarantinedProfiles["future-text"], undefined);
  assert.ok(loaded.quarantinedProfiles["broken-entry"], "genuinely invalid profiles stay quarantined until replaced");

  // Quarantined profile IDs are no longer permanently locked out; replacing them clears quarantine.
  createProviderProfile({
    id: "broken-entry",
    label: "Recovered Voice",
    adapter: "system-tts",
    model: "",
  });
  assert.equal(getPluginPlatformSettings().profiles["broken-entry"]?.adapter, "system-tts");
  assert.equal(getPluginPlatformSettings().quarantinedProfiles["broken-entry"], undefined);

  // Additive unknown keys in patches and switching adapters drop obsolete fields cleanly.
  const sanitizedPatch = validateProviderProfilePatch({ label: "Updated", futureOption: 123 });
  assert.deepEqual(sanitizedPatch, { label: "Updated" });

  createProviderProfile({
    id: "switchable-realtime",
    label: "Realtime",
    adapter: "openai-realtime",
    model: "gpt-4o-mini",
    realtimeModel: "gpt-realtime-2.1",
    baseUrl: "https://api.openai.com/v1",
    secretRef: "openai-key",
  });
  updateProviderProfile("switchable-realtime", {
    adapter: "openai-compatible-text",
    model: "gpt-4o-mini",
  });
  const switchedRealtime = getPluginPlatformSettings().profiles["switchable-realtime"];
  assert.equal(switchedRealtime?.adapter, "openai-compatible-text");
  assert.equal(Object.hasOwn(switchedRealtime ?? {}, "realtimeModel"), false);

  createProviderProfile({
    id: "switchable-tts",
    label: "Speech",
    adapter: "openai-compatible-speech",
    model: "tts-1",
    voice: "alloy",
    baseUrl: "http://gpu-box:8000/v1",
  });
  updateProviderProfile("switchable-tts", {
    adapter: "openai-compatible-text",
    model: "llama3.2",
  });
  const switchedTts = getPluginPlatformSettings().profiles["switchable-tts"];
  assert.equal(switchedTts?.adapter, "openai-compatible-text");
  assert.equal(Object.hasOwn(switchedTts ?? {}, "voice"), false);

  // Local, Tailscale, Docker, IPv6 ULA, and single-label LAN HTTP base URLs are accepted even with credentials.
  for (const url of [
    "http://127.0.0.2:11434/v1",
    "http://100.64.0.1:8000/v1",
    "http://100.127.255.254:8000/v1",
    "http://[fc00::1]:8000/v1",
    "http://[fd12:3456:789a::1]:8000/v1",
    "http://gpu-box:11434/v1",
    "http://host.docker.internal:11434/v1",
    "http://ollama.lan:11434/v1",
    "http://llm.home.arpa:11434/v1",
    "http://gateway.internal:8000/v1",
    "http://box.tailnet.ts.net:11434/v1",
  ]) {
    assert.equal(validateProviderBaseUrl(url), url, `expected local HTTP endpoint to be allowed: ${url}`);
  }

  // Public HTTP endpoints remain rejected when credentials are configured, but allowed for keyless profiles.
  for (const publicHttp of [
    "http://cloud.example/v1",
    "http://100.128.0.1:8000/v1",
    "http://[2001:db8::1]:8000/v1",
  ]) {
    assert.throws(() => validateProviderBaseUrl(publicHttp), /HTTPS/);
    assert.throws(
      () => validateProviderProfile({
        id: "keyed-http",
        label: "Keyed",
        adapter: "openai-compatible-text",
        model: "llama",
        baseUrl: publicHttp,
        secretRef: "profile:keyed-http",
      }),
      /HTTPS/,
    );
  }

  const keylessHttp = validateProviderProfile({
    id: "keyless-http",
    label: "Keyless self-hosted",
    adapter: "openai-compatible-text",
    model: "llama3.2",
    baseUrl: "http://llm.selfhosted.example/v1",
  });
  assert.equal(keylessHttp.baseUrl, "http://llm.selfhosted.example/v1");

  // Save configuration over a previously quarantined ID succeeds cleanly.
  writeFileSync(join(dir, "openpets-plugin-platform.json"), JSON.stringify({
    version: 1,
    profiles: {},
    quarantinedProfiles: { "recovered-via-save": { reason: "old", value: {} } },
    selections: { text: null, stt: null, tts: null },
  }), "utf8");
  initializePluginPlatformSettings(dir);
  const secrets = new Map<string, string>();
  await saveProviderConfiguration({
    isEditing: false,
    profileId: "recovered-via-save",
    payload: {
      id: "recovered-via-save",
      label: "Recovered",
      adapter: "openai-compatible-text",
      model: "llama3.2",
      baseUrl: "http://gpu-box:11434/v1",
    },
    activatedRoles: ["text"],
    deactivatedRoles: [],
  }, {
    get: async (ref) => secrets.get(ref),
    set: async (ref, value) => { secrets.set(ref, value); },
    delete: async (ref) => { secrets.delete(ref); },
  });
  assert.equal(getPluginPlatformSettings().profiles["recovered-via-save"]?.baseUrl, "http://gpu-box:11434/v1");
  assert.equal(getPluginPlatformSettings().quarantinedProfiles["recovered-via-save"], undefined);

  // User-Agent is allowed as a custom header while transport/auth headers remain reserved.
  const headers = validateProviderHeaders([{ name: "User-Agent", value: "OpenPets-Custom/1.0" }]);
  assert.deepEqual(headers, [{ name: "User-Agent", value: "OpenPets-Custom/1.0" }]);
  assert.throws(() => validateProviderHeaders([{ name: "Host", value: "evil.example" }]), /reserved/);
  assert.throws(() => validateProviderHeaders([{ name: "Authorization", value: "Bearer x" }]), /reserved/);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log("Plugin platform settings regression tests passed.");
