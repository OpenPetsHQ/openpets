import assert from "node:assert/strict";
import test from "node:test";

import {
  buildProviderConfigurationInput,
  createPresetFormState,
  createProfileFormState,
  initialProviderFormState,
  providerFormReducer,
} from "../../src/renderer/src/settings/providers/provider-form-reducer.js";

test("providerFormReducer initializes preset state and resets system-tts fields cleanly", () => {
  const initial = initialProviderFormState();
  const withPreset = providerFormReducer(initial, {
    type: "applyPreset",
    profileId: "elevenlabs-custom",
    preset: {
      id: "elevenlabs-tts",
      label: "ElevenLabs Speech",
      adapter: "elevenlabs-tts",
      model: "eleven_multilingual_v2",
      baseUrl: "https://api.elevenlabs.io/v1",
      credentialMode: "required",
      suggestedHeaders: [{ name: "X-Region", value: "us" }],
    },
  });

  assert.equal(withPreset.profileId, "elevenlabs-custom");
  assert.equal(withPreset.adapter, "elevenlabs-tts");
  assert.equal(withPreset.headersEdited, true);
  assert.equal(withPreset.headers.length, 1);
  assert.ok(withPreset.voice.length > 0);

  const switchedToSpeech = providerFormReducer(withPreset, {
    type: "setAdapter",
    value: "openai-compatible-speech",
  });
  assert.equal(switchedToSpeech.voice, "alloy");

  const switchedToSystem = providerFormReducer(switchedToSpeech, {
    type: "setAdapter",
    value: "system-tts",
  });
  assert.equal(switchedToSystem.model, "");
  assert.equal(switchedToSystem.baseUrl, "");
  assert.equal(switchedToSystem.voice, "");
  assert.deepEqual(switchedToSystem.headers, []);
});

test("buildProviderConfigurationInput validates required fields and emits headerPatch diffs on edit", () => {
  const missingLabel = buildProviderConfigurationInput(
    initialProviderFormState(),
    false,
    false,
  );
  assert.deepEqual(missingLabel, { ok: false, errorKey: "settings.providers.modal.error.id" });

  const presetState = createPresetFormState(
    {
      id: "openai-text",
      label: "OpenAI",
      adapter: "openai-compatible-text",
      model: "gpt-4o",
      baseUrl: "https://api.openai.com/v1",
      credentialMode: "required",
    },
    "openai-1",
  );
  const saved = buildProviderConfigurationInput(
    { ...presetState, inlineKey: " sk-secret " },
    false,
    true,
  );
  assert.equal(saved.ok, true);
  if (saved.ok) {
    assert.equal(saved.input.credentialValue, "sk-secret");
    assert.deepEqual(saved.input.activatedRoles, ["text"]);
  }

  const editing = createProfileFormState({
    id: "profile-1",
    label: "Existing Profile",
    adapter: "openai-compatible-text",
    model: "gpt-4o",
    baseUrl: "https://api.openai.com/v1",
    hasCredential: true,
    headerNames: ["X-Old", "X-Remove"],
  });
  const edited = providerFormReducer(editing, {
    type: "setHeaders",
    value: [
      { key: "k1", originalName: "X-Old", name: "X-Renamed", value: "v1" },
      { key: "k2", originalName: "X-Remove", name: "X-Remove", value: "", deleted: true },
      { key: "k3", name: "X-New", value: "v2" },
    ],
  });
  const editedResult = buildProviderConfigurationInput(edited, true, false);
  assert.equal(editedResult.ok, true);
  if (editedResult.ok && "headerPatch" in editedResult.input.payload) {
    assert.deepEqual(editedResult.input.payload.headerPatch, [
      { op: "replace", oldName: "X-Old", name: "X-Renamed", value: "v1" },
      { op: "delete", name: "X-Remove" },
      { op: "add", name: "X-New", value: "v2" },
    ]);
  } else {
    assert.fail("Expected headerPatch on edited provider payload");
  }
});
