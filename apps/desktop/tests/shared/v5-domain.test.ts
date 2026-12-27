import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { prepareV5Domain, type V5DomainOrigin, type V5DomainRecoveryEvent } from "../../src/state/v5-domain.js";
import { companionConversationId, companionConversationPath, createV5ConversationStore } from "../../src/assistant/v5-conversation-store.js";

const primaryId = "47e009f0-f064-41e1-b9c2-e7a00f5b9ec4";
const secondId = "8c871ce5-d613-48fb-a3a3-f7a8b72fef67";

function fixture(run: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "openpets-v5-test-"));
  mkdirSync(join(root, ".install-pet.lock"));
  writeFileSync(join(root, ".install-pet.lock", "owner.json"), JSON.stringify({ pid: process.pid }));
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function normalizeState(source: unknown, origin: V5DomainOrigin): unknown {
  return {
    version: 5,
    companions: {
      primaryCompanionId: primaryId,
      companions: [{
        id: primaryId, petId: "builtin", displayName: "Cat", visible: true,
        roamingEnabled: false, position: null,
        personality: {
          petName: "OpenPets", tone: "Warm and clear", style: "Friendly, grounded, and helpful.",
          ownerAddress: "there", responseLength: "balanced",
        },
      }],
      pluginPresenters: {},
    },
    preferences: {},
    pets: { installed: [{ id: "builtin", displayName: "Cat", builtIn: true, protected: true, installed: true }] },
    defaultPet: {}, activity: {},
    importedSource: source, importOrigin: origin,
  };
}

function validateState(value: unknown): void {
  assert.ok(value && typeof value === "object");
  const state = value as Record<string, unknown>;
  assert.equal(state.version, 5);
  assert.ok(state.companions && typeof state.companions === "object");
  const companions = state.companions as Record<string, unknown>;
  assert.ok(companions.primaryCompanionId === primaryId || companions.primaryCompanionId === secondId);
  assert.ok(Array.isArray(companions.companions) && companions.companions.length >= 1);
  assert.ok(companions.pluginPresenters && typeof companions.pluginPresenters === "object");
}

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}

test("imports once, preserves source and history, and validates on restart", () => fixture((root) => {
  const source = '{"version":1,"pets":{"installed":[]}}\n';
  const message = {
    id: "original-message", conversationId: "openpets-control-center-current", turnId: "turn-1",
    role: "user", text: "My history", createdAt: Date.now(),
  };
  const history = `${JSON.stringify({ version: 1, messages: [message] })}\n`;
  writeFileSync(join(root, "openpets-state.json"), source);
  writeFileSync(join(root, "openpets-conversation-history.json"), history);
  const first = prepareV5Domain({ userDataPath: root, normalizeState, validateState });
  assert.equal(first.origin, "imported");
  assert.equal(first.created, true);
  assert.equal(readFileSync(join(root, "openpets-state.json"), "utf8"), source);
  assert.equal(readFileSync(join(root, "openpets-conversation-history.json"), "utf8"), history);
  writeFileSync(join(root, "openpets-state.json"), '{"changed":true}');
  const second = prepareV5Domain({
    userDataPath: root, validateState,
    normalizeState: () => { throw new Error("must not reimport"); },
  });
  assert.equal(second.rootPath, first.rootPath);
  assert.equal(second.statePath, first.statePath);
  assert.equal(second.origin, "imported");
  assert.equal(second.created, false);
  assert.deepEqual(readJson(second.statePath).importedSource, JSON.parse(source));
  const path = companionConversationPath(first.rootPath, primaryId);
  assert.deepEqual(readJson(path).messages, [{ ...message, conversationId: companionConversationId(primaryId) }]);
  const state = readJson(first.statePath);
  const companions = state.companions as Record<string, unknown>;
  const records = companions.companions as Record<string, unknown>[];
  records.push({ ...records[0], id: secondId, petId: "dog" });
  companions.primaryCompanionId = secondId;
  writeFileSync(first.statePath, JSON.stringify(state));
  prepareV5Domain({ userDataPath: root, normalizeState, validateState });
  assert.equal(existsSync(companionConversationPath(first.rootPath, secondId)), false);
  const store = createV5ConversationStore({ rootPath: first.rootPath });
  const archive = store.getArchive(store.getConversationId(primaryId));
  assert.equal(archive?.list()[0]?.text, "My history");
  assert.equal(store.getArchive(store.getConversationId(primaryId)), archive);
  assert.deepEqual(store.getArchive(store.getConversationId(secondId))?.list(), []);
  assert.throws(() => store.getConversationId("../invalid"));
}));

test("fresh origin is durable", () => fixture((root) => {
  const domain = prepareV5Domain({ userDataPath: root, normalizeState, validateState });
  assert.equal(domain.origin, "fresh");
  assert.equal(domain.created, true);
  assert.equal(existsSync(join(domain.rootPath, "conversations")), false);
  const restarted = prepareV5Domain({ userDataPath: root, normalizeState, validateState });
  assert.equal(restarted.origin, "fresh");
  assert.equal(restarted.created, false);
}));

test("failed normalization cannot commit or change the source", () => fixture((root) => {
  const source = '{"version":1}';
  writeFileSync(join(root, "openpets-state.json"), source);
  assert.throws(() => prepareV5Domain({
    userDataPath: root, validateState,
    normalizeState: () => { throw new Error("bad state"); },
  }), /bad state/);
  assert.equal(readFileSync(join(root, "openpets-state.json"), "utf8"), source);
  assert.deepEqual(readdirSync(root).sort(), [".install-pet.lock", "openpets-state.json"]);
}));

test("malformed or symlinked legacy state and missing state with prior data recover without locking out", () => fixture((root) => {
  const source = join(root, "openpets-state.json");
  const events: V5DomainRecoveryEvent[] = [];

  // Corrupt legacy JSON: original file stays untouched, domain-v5 is created cleanly.
  writeFileSync(source, "{");
  const fromCorrupt = prepareV5Domain({
    userDataPath: root, normalizeState, validateState,
    onRecovery: (event) => events.push(event),
  });
  assert.equal(fromCorrupt.origin, "imported");
  assert.equal(fromCorrupt.recovered, true);
  assert.equal(readFileSync(source, "utf8"), "{");
  assert.equal(events.at(-1)?.kind, "legacy-corrupt-state");
  rmSync(fromCorrupt.rootPath, { recursive: true });

  // Symlinked legacy state: not followed, recovers cleanly.
  rmSync(source);
  symlinkSync(join(root, "missing"), source);
  const fromSymlink = prepareV5Domain({
    userDataPath: root, normalizeState, validateState,
    onRecovery: (event) => events.push(event),
  });
  assert.equal(fromSymlink.origin, "imported");
  assert.equal(fromSymlink.recovered, true);
  assert.equal(events.at(-1)?.kind, "legacy-corrupt-state");
  rmSync(fromSymlink.rootPath, { recursive: true });

  // Missing legacy state with existing pets/ folder: recovers instead of failing.
  rmSync(source);
  mkdirSync(join(root, "pets"));
  const fromMissing = prepareV5Domain({
    userDataPath: root, normalizeState, validateState,
    onRecovery: (event) => events.push(event),
  });
  assert.equal(fromMissing.origin, "imported");
  assert.equal(fromMissing.recovered, true);
  assert.equal(events.at(-1)?.kind, "legacy-missing-state");
}));

test("requires lock; salvages compatible v5 state in place and quarantines corrupt domain-v5", () => fixture((root) => {
  writeFileSync(join(root, ".install-pet.lock", "owner.json"), JSON.stringify({ pid: -1 }));
  assert.throws(() => prepareV5Domain({ userDataPath: root, normalizeState, validateState }), /lock/);
  writeFileSync(join(root, ".install-pet.lock", "owner.json"), JSON.stringify({ pid: process.pid }));

  const domain = prepareV5Domain({ userDataPath: root, normalizeState, validateState });
  assert.equal(domain.recovered, false);

  // Semantically invalid JSON object in domain-v5: salvaged in place with backup.
  const salvageEvents: V5DomainRecoveryEvent[] = [];
  writeFileSync(domain.statePath, '{"version":1,"extra":true}');
  const salvaged = prepareV5Domain({
    userDataPath: root, normalizeState, validateState,
    onRecovery: (event) => salvageEvents.push(event),
  });
  assert.equal(salvaged.recovered, true);
  assert.equal(salvaged.created, false);
  assert.equal(salvageEvents[0]?.kind, "v5-salvaged");
  assert.equal(readJson(domain.statePath).version, 5);
  assert.ok(readdirSync(domain.rootPath).some((name) => name.startsWith("openpets-state.json.backup-")));

  // Unparseable JSON in domain-v5: quarantined and rebuilt cleanly.
  const quarantineEvents: V5DomainRecoveryEvent[] = [];
  writeFileSync(domain.statePath, "{corrupt");
  const rebuilt = prepareV5Domain({
    userDataPath: root, normalizeState, validateState,
    onRecovery: (event) => quarantineEvents.push(event),
  });
  assert.equal(rebuilt.recovered, true);
  assert.equal(rebuilt.created, true);
  assert.equal(quarantineEvents[0]?.kind, "v5-quarantined");
  assert.ok(readdirSync(root).some((name) => name.startsWith("domain-v5.corrupt-")));
  assert.equal(readJson(rebuilt.statePath).version, 5);
}));

test("quarantine recovery of an existing v5 domain does not resurrect legacy chats or state", () => fixture((root) => {
  const legacyState = '{"version":1,"pets":{"installed":[]}}\n';
  const legacyHistory = `${JSON.stringify({
    version: 1,
    messages: [{
      id: "deleted-later", conversationId: "openpets-control-center-current", turnId: "t1",
      role: "user", text: "Deleted after upgrade", createdAt: Date.now(),
    }],
  })}\n`;
  writeFileSync(join(root, "openpets-state.json"), legacyState);
  writeFileSync(join(root, "openpets-conversation-history.json"), legacyHistory);

  const first = prepareV5Domain({ userDataPath: root, normalizeState, validateState });
  assert.equal(existsSync(companionConversationPath(first.rootPath, primaryId)), true);

  // Corrupt the already-upgraded v5 state and simulate an interrupted recovery (promotion fails).
  writeFileSync(first.statePath, "{corrupt");
  assert.throws(() => prepareV5Domain({
    userDataPath: root, normalizeState, validateState,
    renameStage: () => { throw new Error("simulated crash before promotion"); },
  }), /simulated crash/);
  assert.equal(existsSync(first.rootPath), false);
  assert.ok(readdirSync(root).some((name) => name.startsWith("domain-v5.corrupt-")));

  // Next launch after the interrupted quarantine still must NOT resurrect legacy chats or state.
  const rebuilt = prepareV5Domain({ userDataPath: root, normalizeState, validateState });
  assert.equal(rebuilt.recovered, true);
  assert.equal(rebuilt.created, true);
  assert.equal(readJson(rebuilt.statePath).importedSource, undefined);
  assert.equal(existsSync(companionConversationPath(rebuilt.rootPath, primaryId)), false);
  // Original legacy files remain untouched on disk.
  assert.equal(readFileSync(join(root, "openpets-state.json"), "utf8"), legacyState);
  assert.equal(readFileSync(join(root, "openpets-conversation-history.json"), "utf8"), legacyHistory);
}));

test("failed salvage write leaves active domain-v5 in place instead of quarantining it", () => fixture((root) => {
  if (process.platform === "win32" || process.getuid?.() === 0) return;
  const domain = prepareV5Domain({ userDataPath: root, normalizeState, validateState });
  const repairable = '{"version":1,"extra":true}';
  writeFileSync(domain.statePath, repairable);
  chmodSync(domain.rootPath, 0o500);
  try {
    const events: V5DomainRecoveryEvent[] = [];
    assert.throws(() => prepareV5Domain({
      userDataPath: root, normalizeState, validateState,
      onRecovery: (event) => events.push(event),
    }));
    assert.deepEqual(events, []);
    assert.equal(existsSync(domain.rootPath), true);
    assert.equal(readdirSync(root).some((name) => name.startsWith("domain-v5.corrupt-")), false);
    assert.equal(readFileSync(domain.statePath, "utf8"), repairable);
  } finally {
    chmodSync(domain.rootPath, 0o700);
  }
}));

test("unreadable intact domain-v5 state file stops startup instead of quarantining it", () => fixture((root) => {
  if (process.platform === "win32" || process.getuid?.() === 0) return;
  const domain = prepareV5Domain({ userDataPath: root, normalizeState, validateState });
  chmodSync(domain.statePath, 0o000);
  try {
    const events: V5DomainRecoveryEvent[] = [];
    assert.throws(() => prepareV5Domain({
      userDataPath: root, normalizeState, validateState,
      onRecovery: (event) => events.push(event),
    }));
    assert.deepEqual(events, []);
    assert.equal(existsSync(domain.rootPath), true);
    assert.equal(readdirSync(root).some((name) => name.startsWith("domain-v5.corrupt-")), false);
  } finally {
    chmodSync(domain.statePath, 0o600);
  }
}));

test("failed promotion cleans its stage, preserves source and permits retry", () => fixture((root) => {
  const source = '{"version":1}';
  const history = '{"version":1,"messages":[]}\n';
  writeFileSync(join(root, "openpets-state.json"), source);
  writeFileSync(join(root, "openpets-conversation-history.json"), history);
  assert.throws(() => prepareV5Domain({
    userDataPath: root, normalizeState, validateState,
    renameStage: (stage, destination) => {
      assert.ok(existsSync(join(stage.toString(), "openpets-state.json")));
      mkdirSync(destination);
      writeFileSync(join(destination.toString(), "keep"), "conflict");
      renameSync(stage, destination);
    },
  }));
  assert.equal(readFileSync(join(root, "openpets-state.json"), "utf8"), source);
  assert.equal(readFileSync(join(root, "openpets-conversation-history.json"), "utf8"), history);
  assert.equal(readFileSync(join(root, "domain-v5", "keep"), "utf8"), "conflict");
  assert.equal(readdirSync(root).some((name) => name.startsWith(".domain-v5-stage-")), false);
  rmSync(join(root, "domain-v5"), { recursive: true });
  assert.equal(prepareV5Domain({ userDataPath: root, normalizeState, validateState }).origin, "imported");
  assert.equal(readFileSync(join(root, "openpets-conversation-history.json"), "utf8"), history);
}));

test("invalid legacy history is left recoverable while the main profile opens", () => fixture((root) => {
  writeFileSync(join(root, "openpets-state.json"), '{"version":1}');
  const historyPath = join(root, "openpets-conversation-history.json");
  let skipped = 0;
  for (const history of [
    'invalid JSON',
    '{"version":2,"messages":[]}',
    '{"version":1,"messages":[{"id":"1","conversationId":"other","turnId":"t","role":"user","text":"hello","createdAt":1}]}',
    '{"version":1,"messages":[{"id":"1"}]}',
  ]) {
    writeFileSync(historyPath, history);
    const domain = prepareV5Domain({
      userDataPath: root, normalizeState, validateState,
      onLegacyArchiveUnavailable: () => { skipped += 1; },
    });
    assert.equal(domain.origin, "imported");
    assert.equal(existsSync(companionConversationPath(domain.rootPath, primaryId)), false);
    assert.equal(readFileSync(historyPath, "utf8"), history);
    rmSync(domain.rootPath, { recursive: true });
  }
  assert.equal(skipped, 4);
}));

test("retry removes marked interrupted stages without following symlinks or removing unowned entries", () => fixture((root) => {
  const outside = join(root, "outside");
  mkdirSync(outside);
  writeFileSync(join(outside, "keep"), "safe");
  const stale = join(root, ".domain-v5-stage-abcdef");
  mkdirSync(stale);
  writeFileSync(join(stale, ".openpets-v5-import"), "openpets-v5-import-stage-1\n");
  symlinkSync(outside, join(stale, "link"), "dir");
  const unowned = join(root, ".domain-v5-stage-ghijkl");
  mkdirSync(unowned);
  symlinkSync(outside, join(root, ".domain-v5-stage-mnopqr"), "dir");
  prepareV5Domain({ userDataPath: root, normalizeState, validateState });
  assert.equal(existsSync(stale), false);
  assert.equal(existsSync(unowned), true);
  assert.equal(readFileSync(join(outside, "keep"), "utf8"), "safe");
  assert.equal(existsSync(join(root, ".domain-v5-stage-mnopqr")), true);
}));

test("symlinked domain-v5 directory opens cleanly and salvages in place", () => fixture((root) => {
  const externalRoot = mkdtempSync(join(tmpdir(), "openpets-v5-external-"));
  try {
    const initial = prepareV5Domain({ userDataPath: root, normalizeState, validateState });
    const targetDir = join(externalRoot, "synced-domain-v5");
    renameSync(initial.rootPath, targetDir);
    symlinkSync(targetDir, initial.rootPath, "dir");

    const reopened = prepareV5Domain({ userDataPath: root, normalizeState, validateState });
    assert.equal(reopened.created, false);
    assert.equal(reopened.recovered, false);
    assert.equal(reopened.origin, "fresh");
    assert.equal(readdirSync(root).some((name) => name.startsWith("domain-v5.corrupt-")), false);

    // Semantically outdated JSON inside the symlinked domain-v5 is salvaged in place without quarantining the symlink.
    const salvageEvents: V5DomainRecoveryEvent[] = [];
    writeFileSync(join(targetDir, "openpets-state.json"), '{"version":1,"extra":true}');
    const salvaged = prepareV5Domain({
      userDataPath: root, normalizeState, validateState,
      onRecovery: (event) => salvageEvents.push(event),
    });
    assert.equal(salvaged.created, false);
    assert.equal(salvaged.recovered, true);
    assert.equal(salvageEvents[0]?.kind, "v5-salvaged");
    assert.equal(readJson(join(targetDir, "openpets-state.json")).version, 5);
    assert.equal(readdirSync(root).some((name) => name.startsWith("domain-v5.corrupt-")), false);
  } finally {
    rmSync(externalRoot, { recursive: true, force: true });
  }
}));
