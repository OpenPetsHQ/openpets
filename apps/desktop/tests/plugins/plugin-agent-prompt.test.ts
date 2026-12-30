import assert from "node:assert/strict";
import { test } from "node:test";

import { buildPluginAgentPrompt } from "../../src/plugins/plugin-agent-prompt.js";

test("every command in the prompt runs the CLI this app resolved", () => {
  const cli = "node \"/Applications/OpenPets.app/cli.js\"";
  const commands = [...buildPluginAgentPrompt(cli).matchAll(/`([^`]*\bplugin (?:list|search|new|copy|unload|inspect|logs|test|load|validate|login|publish)\b[^`]*)`/g)];
  assert.ok(commands.length > 0);
  for (const [, command] of commands) {
    // The bare `openpets` command does not exist on computers that use the bundled CLI.
    assert.ok(command?.startsWith(`${cli} plugin `), command);
  }
});
