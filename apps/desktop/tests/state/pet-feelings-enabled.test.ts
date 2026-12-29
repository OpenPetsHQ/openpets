import assert from "node:assert/strict";

import { normalizePreferences } from "../../src/state/state-normalization.js";

// People updating from a version without cartoon effects get them; a choice to turn them off survives.
assert.equal(normalizePreferences({}).petFeelingsEnabled, true);
assert.equal(normalizePreferences({ petFeelingsEnabled: false }).petFeelingsEnabled, false);
