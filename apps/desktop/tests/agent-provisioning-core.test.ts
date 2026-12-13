import assert from "node:assert/strict";
import test from "node:test";

import {
  AgentProvisioningActivityLog,
  buildProvisioningPrompt,
  buildProvisioningSkill,
  formatBundledCliCommand,
  normalizeAiSetupPreset,
  type AiSetupCliInfo,
} from "../src/agent-provisioning-core.js";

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

test("buildProvisioningPrompt includes resolved command, preset intent, and optional custom note", () => {
  const prompt = buildProvisioningPrompt({
    cli: sampleCli,
    preset: "tune",
    customNote: "quiet after 22:00 and slower roaming",
  });

  assert.match(prompt, /guide --json/);
  assert.match(prompt, /context --json/);
  assert.ok(prompt.includes(sampleCli.command));
  assert.ok(prompt.includes("quiet after 22:00 and slower roaming"));
});

test("buildProvisioningSkill produces valid SKILL.md frontmatter and CLI pointer", () => {
  const skill = buildProvisioningSkill(sampleCli);
  assert.ok(skill.startsWith("---\nname: openpets\n"));
  assert.ok(skill.includes(sampleCli.command));
  assert.match(skill, /guide --json/);
});

test("normalizeAiSetupPreset falls back to setup for unknown values", () => {
  assert.equal(normalizeAiSetupPreset("plugins"), "plugins");
  assert.equal(normalizeAiSetupPreset("custom-plugin"), "custom-plugin");
  assert.equal(normalizeAiSetupPreset("not-a-preset"), "setup");
  assert.equal(normalizeAiSetupPreset(null), "setup");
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
