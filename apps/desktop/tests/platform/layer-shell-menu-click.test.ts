import assert from "node:assert/strict";
import { dispatchTrustedLayerShellMenuClick } from "../../src/preload/pet/layer-shell-menu-click.js";

let stopped = false;
let closed = false;
let selection: { readonly menuId: number; readonly index: number } | undefined;
const click = (isTrusted: boolean) => ({
  isTrusted,
  stopPropagation: () => { stopped = true; },
});

assert.equal(dispatchTrustedLayerShellMenuClick(click(false), 4, 1, () => { closed = true; }, (value) => { selection = value; }), false);
assert.equal(closed, false, "synthetic input must not close the menu or dispatch a selection");
assert.equal(selection, undefined);

assert.equal(dispatchTrustedLayerShellMenuClick(click(true), 4, 1, () => { closed = true; }, (value) => { selection = value; }), true);
assert.equal(stopped, true);
assert.equal(closed, true);
assert.deepEqual(selection, { menuId: 4, index: 1 });

console.log("Trusted layer-shell menu click dispatch passed.");
