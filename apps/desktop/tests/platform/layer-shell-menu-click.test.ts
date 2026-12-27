import assert from "node:assert/strict";
import { dispatchTrustedLayerShellMenuClick } from "../../src/preload/pet/layer-shell-menu-click.js";

let stopped = 0;
let closed = 0;
const selections: Array<{ readonly menuId: number; readonly index: number }> = [];
const click = (isTrusted?: boolean) => ({
  ...(isTrusted === undefined ? {} : { isTrusted }),
  stopPropagation: () => { stopped += 1; },
});

// Programmatic/synthetic clicks (e.g. keyboard/accessibility activation) dispatch cleanly.
assert.equal(dispatchTrustedLayerShellMenuClick(click(false), 4, 1, () => { closed += 1; }, (value) => { selections.push(value); }), true);
assert.equal(dispatchTrustedLayerShellMenuClick(click(true), 4, 2, () => { closed += 1; }, (value) => { selections.push(value); }), true);
assert.equal(stopped, 2);
assert.equal(closed, 2);
assert.deepEqual(selections, [{ menuId: 4, index: 1 }, { menuId: 4, index: 2 }]);

// Missing events and out-of-bounds/non-integer menuId or index are still rejected.
assert.equal(dispatchTrustedLayerShellMenuClick(null, 4, 0, () => { closed += 1; }, (value) => { selections.push(value); }), false);
assert.equal(dispatchTrustedLayerShellMenuClick(click(true), 4, -1, () => { closed += 1; }, (value) => { selections.push(value); }), false);
assert.equal(dispatchTrustedLayerShellMenuClick(click(true), Number.NaN, 0, () => { closed += 1; }, (value) => { selections.push(value); }), false);
assert.equal(dispatchTrustedLayerShellMenuClick(click(true), 4, 1.5, () => { closed += 1; }, (value) => { selections.push(value); }), false);
assert.equal(closed, 2);
assert.equal(selections.length, 2);

console.log("Layer-shell menu click dispatch passed.");
