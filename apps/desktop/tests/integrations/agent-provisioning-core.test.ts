import assert from "node:assert/strict";
import test from "node:test";

import {
  AgentProvisioningActivityLog,
  buildProvisioningPrompt,
  buildProvisioningSkill,
  formatBundledCliCommand,
  type AiSetupCliInfo,
} from "../../src/integrations/agent-provisioning-core.js";

const sampleCli: AiSetupCliInfo = {
  mode: "bundled",
  command: 'node "/Applications/OpenPets.app/Contents/Resources/app.asar.unpacked/node_modules/@open-pets/cli/dist/index.js"',
  nodeAvailable: true,
  appVersion: "5.0.0",
  platform: "darwin",
};

test("formatBundledCliCommand produces shell-safe commands across platforms", () => {
  assert.equal(
    formatBundledCliCommand({
      nodeCommand: "node",
      cliEntryPath: "C:\\Program Files\\OpenPets\\resources\\cli\\index.js",
      platform: "win32",
    }),
    'node "C:\\Program Files\\OpenPets\\resources\\cli\\index.js"',
  );

  assert.equal(
    formatBundledCliCommand({
      nodeCommand: "C:\\Program Files\\nodejs\\node.exe",
      cliEntryPath: "C:\\Program Files\\OpenPets\\cli\\index.js",
      platform: "win32",
    }),
    '& "C:\\Program Files\\nodejs\\node.exe" "C:\\Program Files\\OpenPets\\cli\\index.js"',
  );

  assert.equal(
    formatBundledCliCommand({
      nodeCommand: "/opt/my node/bin/node",
      cliEntryPath: "/Applications/OpenPets.app/cli/index.js",
      platform: "darwin",
    }),
    '"/opt/my node/bin/node" "/Applications/OpenPets.app/cli/index.js"',
  );
});

test("buildProvisioningPrompt includes resolved command and bootstrap calls", () => {
  const prompt = buildProvisioningPrompt(sampleCli);

  assert.match(prompt, /guide --json/);
  assert.match(prompt, /context --json/);
  assert.ok(prompt.includes(sampleCli.command));
});

test("both the prompt and the skill send agents to the 3D and pixel pet guides", () => {
  for (const text of [buildProvisioningPrompt(sampleCli), buildProvisioningSkill(sampleCli)]) {
    assert.ok(text.includes("https://docs.openpets.dev/customize-3d-pets.md"));
    assert.ok(text.includes("https://docs.openpets.dev/make-pixel-pets.md"));
  }
});

test("buildProvisioningSkill produces valid SKILL.md frontmatter and CLI pointer", () => {
  const skill = buildProvisioningSkill(sampleCli);
  assert.ok(skill.startsWith("---\nname: openpets\n"));
  assert.ok(skill.includes(sampleCli.command));
  assert.match(skill, /guide --json/);
});

test("AgentProvisioningActivityLog keeps newest 20 items and notifies subscribers", () => {
  const log = new AgentProvisioningActivityLog();
  const seen: number[] = [];
  const unsubscribe = log.subscribe((items) => seen.push(items.length));

  for (let index = 1; index <= 25; index += 1) {
    log.record({ method: "settings.set", summary: `Step ${index}`, ok: true });
  }

  const items = log.list();
  assert.equal(items.length, 20);
  assert.equal(items[0]?.summary, "Step 25");
  assert.equal(items[19]?.summary, "Step 6");
  assert.equal(seen.length, 25);

  log.clear();
  assert.equal(log.list().length, 0);
  unsubscribe();
  log.record({ method: "pets.install", summary: "After unsubscribe", ok: true });
  assert.equal(seen.length, 26);
});
