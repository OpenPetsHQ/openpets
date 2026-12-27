import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { doctorClaudeOpenPetsMemory, installClaudeOpenPetsMemory, openPetsClaudeImportLine, uninstallClaudeOpenPetsMemory } from "../../src/integrations/claude-memory.js";

const dir = mkdtempSync(join(tmpdir(), "openpets-claude-memory-"));
try {
  const claudeDir = join(dir, ".claude");
  const claudeMd = join(claudeDir, "CLAUDE.md");
  const openpetsMd = join(claudeDir, "openpets.md");
  mkdirSync(claudeDir);
  writeFileSync(claudeMd, "# Existing Claude instructions\n\nKeep this.\n", "utf8");
  const originalClaudeMd = readFileSync(claudeMd, "utf8");

  const installed = installClaudeOpenPetsMemory(dir);
  assert.equal(installed.changed, true);
  assert.equal(doctorClaudeOpenPetsMemory(dir).status, "installed");
  assert.equal(existsSync(claudeMd), true);
  assert.equal(existsSync(openpetsMd), true);

  const reinstalled = installClaudeOpenPetsMemory(dir);
  assert.equal(reinstalled.changed, false);

  writeFileSync(openpetsMd, `${readFileSync(openpetsMd, "utf8")}\nUser custom note.\n`, "utf8");
  const uninstalled = uninstallClaudeOpenPetsMemory(dir);
  assert.equal(uninstalled.changed, true);
  assert.equal(doctorClaudeOpenPetsMemory(dir).status, "not_installed");
  assert.equal(readFileSync(claudeMd, "utf8"), originalClaudeMd, "uninstall should preserve the user's Claude instructions.");
  assert.equal(existsSync(openpetsMd), true, "customized openpets.md should be preserved after managed block removal.");
  assert.equal(readFileSync(openpetsMd, "utf8"), "User custom note.\n", "uninstall should preserve user content in openpets.md.");

  const userImportHome = join(dir, "user-import-home");
  const userClaudeDir = join(userImportHome, ".claude");
  mkdirSync(userClaudeDir, { recursive: true });
  const userClaudeMdPath = join(userClaudeDir, "CLAUDE.md");
  const userOpenPetsMdPath = join(userClaudeDir, "openpets.md");
  const userClaudeMd = `# User-owned import\n${openPetsClaudeImportLine}\n`;
  const userOpenPetsMd = "User-owned content.\n";
  writeFileSync(userClaudeMdPath, userClaudeMd, "utf8");
  writeFileSync(userOpenPetsMdPath, userOpenPetsMd, "utf8");
  installClaudeOpenPetsMemory(userImportHome);
  assert.equal(doctorClaudeOpenPetsMemory(userImportHome).status, "installed");
  uninstallClaudeOpenPetsMemory(userImportHome);
  assert.equal(readFileSync(userClaudeMdPath, "utf8"), userClaudeMd, "uninstall should preserve a user-owned import.");
  assert.equal(readFileSync(userOpenPetsMdPath, "utf8"), userOpenPetsMd, "uninstall should preserve user-owned openpets.md content.");

  // Symlinked ~/.claude directory (e.g. Stow/chezmoi/dotfiles) should work cleanly.
  const symlinkHome = join(dir, "symlink-home");
  const symlinkTarget = join(dir, "outside");
  mkdirSync(symlinkHome);
  mkdirSync(symlinkTarget);
  symlinkSync(symlinkTarget, join(symlinkHome, ".claude"));
  const symlinkDirInstalled = installClaudeOpenPetsMemory(symlinkHome);
  assert.equal(symlinkDirInstalled.changed, true);
  assert.equal(doctorClaudeOpenPetsMemory(symlinkHome).status, "installed");
  assert.equal(lstatSync(join(symlinkHome, ".claude")).isSymbolicLink(), true);
  assert.equal(existsSync(join(symlinkTarget, "CLAUDE.md")), true);
  assert.equal(existsSync(join(symlinkTarget, "openpets.md")), true);

  // Symlinked CLAUDE.md and openpets.md should update target dotfiles atomically without replacing symlinks.
  const symlinkFileHome = join(dir, "symlink-file-home");
  mkdirSync(join(symlinkFileHome, ".claude"), { recursive: true });
  const outsideClaudeMd = join(dir, "dotfiles-CLAUDE.md");
  const outsideOpenPetsMd = join(dir, "dotfiles-openpets.md");
  writeFileSync(outsideClaudeMd, "# Dotfiles Claude instructions\n", "utf8");
  writeFileSync(outsideOpenPetsMd, "# Dotfiles notes\n", "utf8");
  const linkedClaudeMd = join(symlinkFileHome, ".claude", "CLAUDE.md");
  const linkedOpenPetsMd = join(symlinkFileHome, ".claude", "openpets.md");
  symlinkSync(outsideClaudeMd, linkedClaudeMd);
  symlinkSync(outsideOpenPetsMd, linkedOpenPetsMd);
  const symlinkFileInstalled = installClaudeOpenPetsMemory(symlinkFileHome);
  assert.equal(symlinkFileInstalled.changed, true);
  assert.equal(doctorClaudeOpenPetsMemory(symlinkFileHome).status, "installed");
  assert.equal(lstatSync(linkedClaudeMd).isSymbolicLink(), true, "CLAUDE.md symlink must be preserved");
  assert.equal(lstatSync(linkedOpenPetsMd).isSymbolicLink(), true, "openpets.md symlink must be preserved");
  assert.ok(readFileSync(outsideClaudeMd, "utf8").includes(openPetsClaudeImportLine));
  assert.ok(readFileSync(outsideOpenPetsMd, "utf8").includes("OpenPets MCP"));

  // Uninstalling when openpets.md is a symlink with only managed content must clear the target and keep the symlink.
  const symlinkOnlyManagedHome = join(dir, "symlink-only-managed-home");
  mkdirSync(join(symlinkOnlyManagedHome, ".claude"), { recursive: true });
  const managedTargetClaudeMd = join(dir, "dotfiles-managed-CLAUDE.md");
  const managedTargetOpenPetsMd = join(dir, "dotfiles-managed-openpets.md");
  writeFileSync(managedTargetClaudeMd, "# Managed dotfiles Claude\n", "utf8");
  writeFileSync(managedTargetOpenPetsMd, "", "utf8");
  const managedLinkedClaudeMd = join(symlinkOnlyManagedHome, ".claude", "CLAUDE.md");
  const managedLinkedOpenPetsMd = join(symlinkOnlyManagedHome, ".claude", "openpets.md");
  symlinkSync(managedTargetClaudeMd, managedLinkedClaudeMd);
  symlinkSync(managedTargetOpenPetsMd, managedLinkedOpenPetsMd);
  installClaudeOpenPetsMemory(symlinkOnlyManagedHome);
  assert.ok(readFileSync(managedTargetOpenPetsMd, "utf8").includes("OpenPets MCP"));
  const managedUninstalled = uninstallClaudeOpenPetsMemory(symlinkOnlyManagedHome);
  assert.equal(managedUninstalled.changed, true);
  assert.equal(lstatSync(managedLinkedOpenPetsMd).isSymbolicLink(), true, "openpets.md symlink must not be deleted on uninstall");
  assert.equal(readFileSync(managedTargetOpenPetsMd, "utf8"), "", "uninstall must remove managed instructions from linked target");
  assert.equal(doctorClaudeOpenPetsMemory(symlinkOnlyManagedHome).status, "not_installed");

  // Dangling symlinks and non-directory .claude targets must still be rejected.
  const danglingHome = join(dir, "dangling-home");
  mkdirSync(join(danglingHome, ".claude"), { recursive: true });
  symlinkSync(join(dir, "does-not-exist.md"), join(danglingHome, ".claude", "CLAUDE.md"));
  assert.throws(() => installClaudeOpenPetsMemory(danglingHome));

  const fileAsDirHome = join(dir, "file-as-dir-home");
  mkdirSync(fileAsDirHome);
  const regularFile = join(dir, "not-a-dir");
  writeFileSync(regularFile, "x", "utf8");
  symlinkSync(regularFile, join(fileAsDirHome, ".claude"));
  assert.throws(() => installClaudeOpenPetsMemory(fileAsDirHome));

  const oversizedHome = join(dir, "oversized-home");
  mkdirSync(join(oversizedHome, ".claude"), { recursive: true });
  writeFileSync(join(oversizedHome, ".claude", "CLAUDE.md"), "x".repeat(1024 * 1024 + 1), "utf8");
  assert.throws(() => installClaudeOpenPetsMemory(oversizedHome));
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log("Claude memory validation passed.");
