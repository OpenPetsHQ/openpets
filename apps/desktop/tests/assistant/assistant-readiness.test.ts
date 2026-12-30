import assert from "node:assert/strict";

import { assistantReadiness } from "../../src/renderer/src/assistant/assistant-readiness.js";
import type { ControlCenterProviderStatusState } from "../../src/ipc/control-center-ipc-contract.js";

type RoleStates = Readonly<Record<"text" | "stt" | "tts" | "realtime", ControlCenterProviderStatusState>>;

function readinessFor(states: RoleStates) {
  const status = (role: keyof RoleStates) => ({ role, state: states[role], code: "", message: "" });
  return assistantReadiness({
    profiles: [],
    statuses: {
      text: status("text"),
      stt: status("stt"),
      tts: status("tts"),
      realtime: status("realtime"),
    },
  });
}

const liveOpenAi = readinessFor({ text: "ready", stt: "disabled", tts: "disabled", realtime: "ready" });
assert.equal(liveOpenAi.canChat, true);
assert.deepEqual(liveOpenAi.missingForTalk, [], "a live connection needs no separate hearing or speech");

const textOnly = readinessFor({ text: "ready", stt: "missing-secret", tts: "ready", realtime: "unsupported" });
assert.equal(textOnly.canChat, true);
assert.deepEqual(textOnly.missingForTalk, ["stt"], "a selected provider without its key still counts as missing");

const nothing = readinessFor({ text: "disabled", stt: "disabled", tts: "disabled", realtime: "disabled" });
assert.equal(nothing.canChat, false);
assert.deepEqual(nothing.missingForTalk, ["text", "stt", "tts"]);
