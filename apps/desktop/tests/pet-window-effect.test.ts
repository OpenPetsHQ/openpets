import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { BrowserWindow } from "electron";
import {
  clearPetWindowEffectsForOwner,
  releasePetWindowEffect,
  showPetWindowEffect,
  validatePetEffect,
} from "../src/pet-window-effect.js";

assert.throws(() => validatePetEffect({ durationMs: 500, overlays: [{ kind: "treat", anchor: { x: NaN, y: 0 } }] }));
assert.throws(() => validatePetEffect({ durationMs: Infinity, transform: "hop" }));
assert.throws(() => validatePetEffect({ durationMs: 500, overlays: [{ kind: "<button>" }] }));

const messages: unknown[] = [];
let destroyed = false;
let deliveryFails = false;
const window = Object.assign(new EventEmitter(), {
  id: 1,
  isDestroyed: () => destroyed,
  isVisible: () => true,
  webContents: {
    isDestroyed: () => destroyed,
    send: (_channel: string, value: unknown) => {
      if (deliveryFails) throw new Error("Renderer unavailable");
      messages.push(value);
    },
  },
}) as unknown as BrowserWindow;
const owner = { pluginId: "care", generation: 1 };
const nextOwner = { ...owner, generation: 2 };
const hop = validatePetEffect({ durationMs: 600, transform: "hop" });
const nap = validatePetEffect({ durationMs: 900_000, transform: "dim", overlays: [{ kind: "sleep" }] });

deliveryFails = true;
assert.equal(showPetWindowEffect(window, nextOwner, hop), null);
deliveryFails = false;
const first = showPetWindowEffect(window, owner, hop);
assert.ok(first);
assert.equal(showPetWindowEffect(window, nextOwner, nap), null, "an occupied effect is not replaced by another owner");
const replacement = showPetWindowEffect(window, owner, nap);
assert.ok(replacement);
releasePetWindowEffect(owner, first);
releasePetWindowEffect(nextOwner, replacement);
assert.equal(messages.at(-1), nap, "stale and foreign cleanup leave the current effect visible");

clearPetWindowEffectsForOwner(owner);
assert.equal(messages.at(-1), null);
const failedClear = showPetWindowEffect(window, owner, hop);
assert.ok(failedClear);
deliveryFails = true;
assert.doesNotThrow(() => releasePetWindowEffect(owner, failedClear));
deliveryFails = false;
assert.ok(showPetWindowEffect(window, nextOwner, hop));
destroyed = true;
window.emit("closed");
const afterClose = messages.length;
clearPetWindowEffectsForOwner(nextOwner);
assert.equal(messages.length, afterClose, "closing the window releases its effect without sending to a dead renderer");
