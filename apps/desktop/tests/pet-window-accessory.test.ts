import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { BrowserWindow } from "electron";
import {
  bindPetWindowAccessory, clearCompanionAccessoriesForOwner, setCompanionAccessory,
} from "../src/pet-window-accessory.js";

function carrier(id: number) {
  const messages: unknown[] = [];
  const contents = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    send: (_channel: string, value: unknown) => messages.push(value),
  });
  const window = Object.assign(new EventEmitter(), {
    id,
    isDestroyed: () => false,
    webContents: contents,
  });
  return { window: window as unknown as BrowserWindow, contents, messages };
}

const id = "companion";
const older = { pluginId: "care", generation: 1 };
const newer = { pluginId: "care", generation: 2 };
assert.equal(setCompanionAccessory(id, older, "heart-bandana"), true, "a hidden companion can get its earned accessory");
const first = carrier(1);
bindPetWindowAccessory(id, first.window);
assert.equal(first.messages.at(-1), "heart-bandana");
assert.equal(setCompanionAccessory(id, newer, null), false);

const replacement = carrier(2);
bindPetWindowAccessory(id, replacement.window);
first.window.emit("closed");
replacement.contents.emit("did-finish-load");
assert.equal(replacement.messages.at(-1), "heart-bandana", "the replacement document wears the companion's accessory");
assert.equal(first.contents.listenerCount("did-finish-load"), 0);

clearCompanionAccessoriesForOwner(older);
assert.equal(replacement.messages.at(-1), null, "stopping the plugin removes its accessory");
assert.equal(setCompanionAccessory(id, newer, "heart-bandana"), true);
clearCompanionAccessoriesForOwner(older);
assert.equal(replacement.messages.at(-1), "heart-bandana", "a stale generation cannot clear a newer accessory");
clearCompanionAccessoriesForOwner(newer);
replacement.window.emit("closed");
