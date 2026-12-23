# packages/claude/src/

## Files

- **index.ts**: Barrel export (6 lines). Re-exports all public modules.
- **cli.ts**: CLI entry. Command routing for `hook`, `doctor-hooks`, `install-hooks`, `uninstall-hooks`, plus the opt-in interactive permission flag.
- **hooks.ts**: Hook execution engine. `runClaudeHookFromStdin()`, `handleClaudeHookPayload()`, `dispatchHookDecision()` (shared lease/speech/throttle dispatch, also used by the CLI Devin hook), explicit permission decisions, exact-command approval eligibility and safe summaries, bounded single-select question parsing/answers, `mapClaudeHookEvent()`, `classifyToolReaction()`, throttling, concurrent-session success gating, project-local detection.
- **hook-settings.ts**: Settings management. `installClaudeHooks()`, `uninstallClaudeHooks()`, `doctorClaudeHooks()`, `addOpenPetsHooks()`, `removeOpenPetsHooks()`, path safety, backup logic, and opt-in synchronous PermissionRequest configuration.
- **hook-messages.ts**: Speech re-exports (1 line). Re-exports from `@open-pets/agent-events`.
- **claude-code.ts**: MCP configuration (265 lines). `buildClaudeMcpPreview()`, `buildOpenPetsMcpServerCommand()`, `parseClaudeMcpGetOutput()`, `classifyClaudeMcpStatus()`, path validation, asar handling.
- **check-claude-code.ts**: MCP contract validation (excluded from detailed documentation).
- **check-claude-hooks.ts**: Hooks contract validation (excluded from detailed documentation).
