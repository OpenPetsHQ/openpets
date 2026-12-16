import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildPluginCommandFormChannels,
  COMMAND_FORM_TOKEN_ARG_PREFIX,
  isValidPluginCommandFormToken,
  resolvePluginCommandFormChannels,
} from "../../src/preload/plugin-command-form-channels.js";

test("derives authenticated submit and resize channels from a valid form token", () => {
  const token = "f47ac10b-58cc-4372-a567-0e02b2c3d479";
  assert.equal(isValidPluginCommandFormToken(token), true);
  assert.deepEqual(buildPluginCommandFormChannels(token), {
    submitChannel: `openpets:plugin-command-form:${token}:submit`,
    resizeChannel: `openpets:plugin-command-form:${token}:resize`,
  });
  assert.deepEqual(
    resolvePluginCommandFormChannels([
      "electron",
      "dist/preloads/plugin-command-form-preload.cjs",
      `${COMMAND_FORM_TOKEN_ARG_PREFIX}${token}`,
    ]),
    {
      submitChannel: `openpets:plugin-command-form:${token}:submit`,
      resizeChannel: `openpets:plugin-command-form:${token}:resize`,
    },
  );
});

test("rejects missing, short, empty, or delimiter-injected form tokens", () => {
  assert.equal(resolvePluginCommandFormChannels(["electron", "preload.cjs"]), null);
  assert.equal(resolvePluginCommandFormChannels([COMMAND_FORM_TOKEN_ARG_PREFIX]), null);
  assert.equal(resolvePluginCommandFormChannels([`${COMMAND_FORM_TOKEN_ARG_PREFIX}short`]), null);
  assert.equal(resolvePluginCommandFormChannels([`${COMMAND_FORM_TOKEN_ARG_PREFIX}bad:channel:token`]), null);
  assert.equal(resolvePluginCommandFormChannels([`${COMMAND_FORM_TOKEN_ARG_PREFIX}../escape-token`]), null);
  assert.throws(() => buildPluginCommandFormChannels(""), /Invalid plugin command form token/);
  assert.throws(() => buildPluginCommandFormChannels("openpets:任意:submit"), /Invalid plugin command form token/);
});
