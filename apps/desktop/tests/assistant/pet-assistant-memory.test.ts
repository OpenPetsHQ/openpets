import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalPetAssistantConversationArchive } from "../../src/assistant/pet-assistant-archive.js";
import { PetAssistantMemory } from "../../src/assistant/pet-assistant-memory.js";
import type { PetAssistantMessage } from "../../src/assistant/pet-assistant-types.js";

const root = mkdtempSync(join(tmpdir(), "openpets-memory-"));
try {
  const now = () => 5_000_000;
  const aPath = join(root, "a.json");
  const a = new LocalPetAssistantConversationArchive({ conversationId: "a", archivePath: aPath, now });
  const b = new LocalPetAssistantConversationArchive({ conversationId: "b", archivePath: join(root, "b.json"), now });
  const archives = new Map([["a", a], ["b", b]]);
  const memory = new PetAssistantMemory(10, (id) => archives.get(id));

  a.append([{ turnId: "old-a", role: "user", text: "a history" }]);
  b.append([{ turnId: "old-b", role: "user", text: "b history" }]);
  const content = (message: PetAssistantMessage) => message.role === "tool" ? undefined : message.content;
  assert.deepEqual(memory.getPromptContext("a").map(content), ["a history"]);
  assert.deepEqual(memory.getPromptContext("b").map(content), ["b history"]);

  // A turn captured A before the UI selected B; completion must still append to A.
  let selected = "a";
  const captured = selected;
  selected = "b";
  const messages: PetAssistantMessage[] = [
    { role: "user", content: "late question" },
    { role: "assistant", content: "late answer" },
  ];
  memory.commitCompletedTurn(captured, "late", { conversationId: captured, turnId: "late", status: "completed" }, messages);
  assert.equal(selected, "b");
  assert.deepEqual(memory.getConversationHistory("a").map((message) => message.text), ["a history", "late question", "late answer"]);
  assert.deepEqual(memory.getConversationHistory("b").map((message) => message.text), ["b history"]);
  assert.deepEqual(memory.getPromptContext("b").map(content), ["b history"]);

  const bId = memory.getConversationHistory("b")[0]!.id;
  assert.equal(memory.deleteConversationHistoryMessage("a", bId), false);
  assert.equal(memory.deleteConversationHistoryMessage("b", bId), true);
  b.append([{ turnId: "new-b", role: "assistant", text: "b replacement" }]);
  memory.clearConversationHistory("a");
  assert.deepEqual(memory.getConversationHistory("a"), []);
  assert.deepEqual(memory.getConversationHistory("b").map((message) => message.text), ["b replacement"]);

  // An incorrectly wired accessor cannot read, erase, or append another identity.
  const errors: unknown[] = [];
  const wrong = new PetAssistantMemory(10, () => b, (error) => errors.push(error));
  assert.deepEqual(wrong.getPromptContext("a"), []);
  assert.throws(() => wrong.getConversationHistory("a"), /identity/);
  assert.throws(() => wrong.clearConversationHistory("a"), /identity/);
  wrong.commitCompletedTurn("a", "wrong", { conversationId: "a", turnId: "wrong", status: "completed" }, messages);
  assert.equal(errors.length, 2);
  assert.deepEqual(b.list().map((message) => message.text), ["b replacement"]);

  // An archive belonging to a different identity is quarantined, not reused.
  a.append([{ turnId: "persisted-a", role: "user", text: "private a" }]);
  const original = readFileSync(aPath, "utf8");
  const mismatched = new LocalPetAssistantConversationArchive({ conversationId: "b", archivePath: aPath, now });
  assert.deepEqual(mismatched.list(), []);
  const quarantined = readdirSync(root).find((name) => name.startsWith("a.json.corrupt-"));
  assert.ok(quarantined);
  assert.equal(readFileSync(join(root, quarantined), "utf8"), original);
} finally {
  rmSync(root, { recursive: true, force: true });
}

console.log("pet-assistant-memory tests passed.");
