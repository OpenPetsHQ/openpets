---
description: "Finalized v5.0.0 plan and contracts for first-class agent-driven OpenPets provisioning and management."
---

# Agent-Driven OpenPets Provisioning & Management

> **Status:** Implemented in `v5.0.0` (verified through Greptile review rounds).
> Philosophy: **effortless, direct, full control, zero useless caps or
> banking-app ceremony.**

## 1. Product Goal

OpenPets already has **coding-agent integrations**
([Agent integrations](agent-integrations.md)), where Claude Code, OpenCode,
Cursor, Zed, Devin, Pi, OpenClaw, and DSH send reactions to your pet while you
code.

This feature delivers the **reverse direction** in **`v5.0.0`**: **let your AI
agent set up, tune, and fully manage OpenPets for you.**

The end-to-end flow takes 5 seconds:

1. Open **AI Setup** in the Control Center sidebar.
2. Optionally pick a preset (or type a quick goal like *"cozy cat, Pomodoro +
   reminders, quiet after 10pm, slower movement"*) and click **Copy Prompt**.
3. Paste into **any** agent (Claude Code, Codex, OpenCode, Cursor, Devin,
   OpenClaw, Antigravity, etc.).
4. Your agent immediately talks to the running OpenPets app through the
   `openpets` CLI, inspects your live setup, and configures anything you ask —
   while your desktop pets and Control Center update live in front of you:
   - Browse, install, remove, show/hide, rename, and switch **pets &
     companions** (Motion & Classic).
   - Tune **personality**, **roaming**, **outfits / outfit schedules**, and
     **native idle activities** (and play tricks on demand).
   - Browse the marketplace, **install, update, enable, disable, remove, and
     configure plugins**, assign **presenter pets**, and run **plugin
     commands**.
   - Tune **all desktop settings, shortcuts, quiet hours, and global plugin
     gates** in one unified `settings` surface.
   - Configure and **test** **AI Assistant providers & roles** (Text / STT /
     TTS) and connect **coding-agent integrations** (`claude`, `opencode`,
     `cursor`, `zed`, `devin`, `openclaw`).
   - Inspect **diagnostics & plugin logs** and fix broken state.
   - **Build, validate, test, and live-load custom local SDK4 plugins** (e.g.,
     custom reminders, status monitors, or scheduled walk-in automations).

### Design Principles

- **Zero ceremony, zero useless limits:** Local desktop app, user-private
  `0o600` local IPC, mostly offline. No session timers, no extra management
  tokens, no "enable management mode" switches, no popup approval walls
  stalling the agent, and **no artificial byte caps on `local-ipc`**.
- **One unified, minimal-noun CLI for humans and agents:** Extend the real
  `openpets` CLI with 5 intuitive resource nouns (`pet`, `plugin`, `settings`,
  `provider`, plus `guide` / `context` / `diagnostics` and existing
  `configure` / `doctor` / `react` / `say`) instead of fragmenting commands
  along internal file boundaries.
- **One main-process owner, live UI sync:** Agents never edit `userData` JSON
  files directly. Every read and write flows through `local-ipc` into the same
  main-process services that Control Center uses, broadcasting live UI
  refreshes.
- **Catalog-first stays intact:** Ordinary desktop users never need an AI agent
  or CLI to enjoy OpenPets ([docs/v5.md](v5.md)).

---

## 2. Locked Product Decisions

| ID | Decision | Final Choice for `v5.0.0` |
| --- | --- | --- |
| **Target** | Release milestone | Included, complete, and ready in **`v5.0.0`**. |
| **Trust & Limits** | Access, approvals & local IPC bounds | Reuse existing `0o600` `local-ipc` discovery + token (`ipc.json`). **Remove** artificial `maxIpcMessageBytes` / `maxIpcResponseBytes` byte caps on local IPC (Remote Control TCP stays completely separate with its own limits). Non-interactive `{ autoApprove: true }` for agent-triggered catalog plugin installs/updates (matching existing `loadLocalPath`). Keep only invisible invariants: strictly local-only, Team-managed & built-in pet protections intact, stored provider secrets redacted on read. |
| **D1** | Control Center sidebar placement | **Dedicated sidebar item `AI Setup`** (route `"ai-setup"`, `IconWand`) at the top of the secondary nav (`AI Setup`, `Agents`, `Teams`, `Settings`), keeping primary nav strictly consumer-first (`Companions`, `Get pets`, `Plugins`, `Assistant`). Includes matching `ai-setup.webp` hero illustration. |
| **D2** | Agent Skill (`SKILL.md`) | **Copy Prompt** (primary) + **Copy Skill (`SKILL.md`)** (secondary) on the AI Setup page. No automatic writing into third-party agent skill directories in `v5.0.0`. |
| **D3** | Management MCP | **CLI-first only in `v5.0.0`**. Existing coding MCP server (`packages/mcp/`) remains lean (`openpets_status`, `openpets_react`, `openpets_say`). |

---

## 3. Codebase Integration & Shared Owners

Verified against actual owners in `apps/desktop/`, `packages/client/`, and
`packages/cli/`:

| Subsystem | Owner Module(s) | Exact Change for `v5.0.0` |
| --- | --- | --- |
| Remove useless local IPC caps & align timeouts | `apps/desktop/src/local-ipc-protocol.ts`, `local-ipc-transport.ts`, `packages/client/src/protocol.ts`, `packages/client/src/index.ts`, `packages/client/src/discovery.ts` | **Remove** `maxIpcMessageBytes` and `maxIpcResponseBytes` enforcement on local IPC sockets and remove artificial `plugins.logs` limit/500-char truncation caps (keep `remote-protocol.ts` unchanged since it is network-facing). Keep fast `3s` response timeout for coding-hook methods (`react`, `say`, `lease.*`) so hooks never stall an agent, while giving management/networked client calls generous timeouts (`60s` browse/inspect, `120s` install/update; server processing deadline is `150s`). |
| Preferences coordinator | New `apps/desktop/src/preferences-coordinator.ts` extracted from `apps/desktop/src/windows.ts` | Move `openpets:update-preferences` side effects (shortcut registration, pet window refreshes, gaze refresh, tray locale rebuild, confinement/cross-display/roaming propagation, pet-pool toggle) into one shared `applyPreferencesPatch(patch)` called by both Control Center IPC and `local-ipc`. |
| Unified settings routing | `preferences-coordinator.ts` + `plugin-platform-settings.ts` | `settings.get` / `settings.set` expose desktop preferences **and** global plugin gates (`quietHours`, `allowPluginAudio`, `allowPluginVoice`, `allowMicrophone`) together as one surface — routing gate keys cleanly to `updatePluginPlatformSettings` internally so agents never guess which command owns `quietHours`. |
| Live Control Center sync | `apps/desktop/src/windows.ts`, `control-center-preload.cjs`, `renderer/src/main.tsx`, and self-loading panels (`SettingsPage`, `PluginPermissionsPanel`, `ProvidersSection`) | Broadcast lightweight refresh events (`openpets:settings-refresh`, `openpets:companions-refresh`, `openpets:pets-refresh`, `openpets:providers-refresh`, `openpets:ai-setup-activity`, alongside existing `openpets:plugins-refresh` and `openpets:dashboard-refresh`). Both `main.tsx` and mounted self-loading panels subscribe so whichever tab is open refreshes live. |
| Pet catalog & install sync | `apps/desktop/src/catalog.ts`, `pet-catalog-insights.ts`, `pet-installation.ts`, `local-ipc.ts` | `pets.catalog` merges **both** `getMotionCatalogUiState()` and `getCatalogSearchUiState()` (falling back to `getCatalogUiState()` if search index fails) + `getCatalogInsightsSummary()`, annotated with `installed` state. `pets.install` / `pets.install-local` reconcile companions/windows, broadcast refreshes, return `{ petId, companionId, displayName, visible, primary, installed: true }`, and accept optional `show` / `primary` flags so an agent can install + show + activate in one call. |
| Activities & wardrobe reuse | `apps/desktop/src/pet-wardrobe.ts`, `apps/desktop/src/pet-activities.ts` | Directly reuse existing standalone `getPetWardrobeSnapshot`, `updatePetWardrobe`, `getPetActivities`, `setPetActivityEnabled`, and `playPetActivity`. |
| Plugin catalog installs & config merge | `apps/desktop/src/plugin-service.ts` | Add optional `{ autoApprove?: boolean }` to `installCatalog(id, options)` and `updateCatalog(id, options)` (matching existing `loadLocalPath`). In `plugins.config.set`, default to **merge** mode (shallow-merge incoming patch onto current `effectiveConfig` before `saveConfig`) with optional `replace: true` so agents don't wipe untouched config keys. |
| Provider CRUD & live test | `apps/desktop/src/plugin-platform-settings.ts`, `provider-service.ts`, `provider-configuration-test.ts` | Expose redacted `providers.list`, `providers.save`, `providers.select`, `providers.delete`, and `providers.test` (verifying Ollama / OpenAI / Anthropic / TTS actually works before declaring setup done). |
| Companion target resolution | Shared helper in `apps/desktop/src/companion-state.ts` or IPC handler | Accept **either** canonical companion UUID **or** `petId` (e.g., `hoodie-cat-motion`) everywhere a companion is targeted (plus `"primary"` for plugin presenter reset). |
| Provisioning service | New `apps/desktop/src/agent-provisioning-service.ts` | Owns: (1) resolving the cleanest CLI invocation for this OS/machine, (2) generating the dynamic `app.guide` live metadata, (3) rendering the short copied prompt & `SKILL.md`, and (4) holding a small ~20-entry in-memory live activity list pushed to the **AI Setup** page. |

---

## 4. Unified CLI & Local IPC Contract

All commands reuse existing `local-ipc` discovery, keep every existing CLI
command backwards compatible, and support `--json` (including **structured JSON
errors** `{ ok: false, code, message }` whenever `--json` is passed so agents
never have to parse prose). Complex write commands accept both convenient flags
and `--json <payload>` / `--json -` (stdin) to avoid nested shell-escaping pain.

### A. Bootstrap & Diagnostics

| CLI Command | Local IPC Method | Purpose |
| --- | --- | --- |
| `openpets guide [--json]` | `app.guide` (with offline fallback) | Self-documenting live cheat-sheet: CLI command map, valid option enums (scales, speeds, themes, locales, bubble options, personality tones/lengths, reactions, provider adapters), app version, OS, and concise operating notes. Works even if OpenPets isn't running yet (reports `appRunning: false` with launch instructions). |
| `openpets context [--json]` | `app.context` | Full current OpenPets snapshot in one call: installed pets & companions (primary, visible, roaming, personality, wardrobe & activities summary), unified desktop settings + quiet hours + plugin gates, installed plugins (id, name, version, enabled, presenter, status/errors — omitting large base64 icon/sprite blobs to keep LLM context clean), redacted provider readiness, and app status. |
| `openpets diagnostics [--json]` | `app.diagnostics` | Broken pets, plugin errors/broken reasons/reload errors, recent plugin log errors, shortcut conflicts, update status, and coding-agent `doctor` summary. |

### B. Pets & Companions (`openpets pet ...`, alias `openpets pets ...`)

*(One companion per pet in v5 — unified under `pet` so agents never have to
guess between `pets` and `companion`. Every `<id>` accepts either `petId` or
companion UUID. Existing `openpets pets` and `openpets install <pet-id>` remain
aliases.)*

| CLI Command | Local IPC Method | Purpose |
| --- | --- | --- |
| `openpets pet list [--json]` | `pets.list` | List installed pets/companions (petId, companionId, displayName, format, primary, visible, roaming, personality summary, outfits count, broken state). Preserves existing plain text format for `openpets pets`. |
| `openpets pet search [query] [--format all\|motion\|classic] [--sort recommended\|downloads\|hearts\|newest] [--limit N] [--json]` | `pets.catalog` | Search & browse merged Motion + Classic catalog with live stats, size, capabilities, outfits count, and `installed` flag. |
| `openpets pet install <pet-id> [--show] [--primary] [--json]` / `--from-zip` / `--from-folder` | `pets.install` / `pets.install-local` | Transactional install of catalog or local pet, optionally showing on desktop and setting primary in one step; reconciles windows & broadcasts Control Center refresh. |
| `openpets pet remove <pet-id> [--json]` | `pets.remove` | Uninstall a non-built-in, non-team pet and reconcile windows/companions. |
| `openpets pet set <id> [--name ...] [--visible true\|false] [--roaming true\|false] [--bubble-style <style>] [--bubble-accent <color>] [--bubble-font style\|plain] [--bubble-default] [--primary] [--json]` | `companions.update` / `companions.set-primary` | Rename, show/hide on desktop, toggle roaming, give the pet its own speech bubble look (`--bubble-default` returns it to the global look), or make primary. |
| `openpets pet personality <id> [--tone ...] [--style ...] [--owner-address ...] [--length ...] [--json]` | `companions.update` | Update per-companion personality (`tone`, `style`, `ownerAddress`, `responseLength`). |
| `openpets pet wardrobe <id> [get \| set --outfit <id\|auto> \| --schedule-json <json>] [--json]` | `companions.wardrobe.get` / `.set` | Inspect available outfits & schedule; set always-wear outfit or schedule rules. |
| `openpets pet activities <id> [get \| enable <actId> \| disable <actId> \| set <actIds...>] [--json]` | `companions.activities.get` / `.set` | Inspect and toggle declared native idle activities. |
| `openpets pet play <id> <activity-id> [--json]` | `companions.activities.play` | Trigger a pet's authored trick/activity on screen via `playPetActivity`. |
| `openpets pet reset-position [--json]` | `companions.reset-position` | Reset default pet to its initial screen position. |

### C. Plugins & Marketplace (Extends Existing `openpets plugin ...`)

| CLI Command | Local IPC Method | Purpose |
| --- | --- | --- |
| `openpets plugin list [--json]` | `plugins.list` | List installed plugins (id, name, version, source, enabled, presenter, broken/error summary). |
| `openpets plugin search [query] [--category ...] [--limit N] [--json]` | `plugins.marketplace` | Search/browse compatible v5/SDK4 marketplace plugins. |
| `openpets plugin inspect <id> [--json]` | `plugins.inspect` | Full details for one installed or marketplace plugin: manifest info, permissions, `configSchema`, `effectiveConfig`, `configErrors`, declared `commands`, assigned presenter, runtime status, readme, and recent errors. |
| `openpets plugin install <id> [--json]` | `plugins.install` | Install a compatible marketplace plugin (`autoApprove: true`, broadcasts Control Center refresh). |
| `openpets plugin update <id> [--json]` | `plugins.update` | Update an installed catalog plugin to its latest compatible release (`autoApprove: true`). |
| `openpets plugin uninstall <id> [--json]` | `plugins.uninstall` | Uninstall a non-team plugin. |
| `openpets plugin enable\|disable <id> [--json]` | `plugins.set-enabled` | Enable or disable an installed plugin. |
| `openpets plugin config <id> (--set key=val ... \| --json <obj> \| --replace-json <obj>) [--json]` | `plugins.config.set` | Merge (default) or replace (`--replace-json`) validated plugin config without dropping untouched fields. |
| `openpets plugin presenter <id> <petId\|companionId\|primary> [--json]` | `plugins.presenter.set` | Assign which companion presents a plugin without resetting its domain data. |
| `openpets plugin run <id> <command-id> [--args-json <obj>] [--json]` | `plugins.command` | Execute a declared plugin command. |
| `openpets plugin reset-data <id> [--json]` | `plugins.reset-data` | Reset a plugin's persisted storage data. |
| Existing `plugin new / validate / test / dev / reload / unload / logs / pack / publish` | Existing `plugins.load-local` / `reload` / `unload` / `logs` | Already implemented — documented in `openpets guide` for agent-authored custom plugins & automations. |

### D. Unified Settings (Desktop Preferences + Quiet Hours + Plugin Gates)

| CLI Command | Local IPC Method | Purpose |
| --- | --- | --- |
| `openpets settings get [--json]` | `settings.get` | Read all desktop preferences + `quietHours` + global plugin gates (`allowPluginAudio`, `allowPluginVoice`, `allowMicrophone`) in one flat, clean object. |
| `openpets settings set (--key value ... \| --json <patch>) [--json]` | `settings.set` | Patch any desktop preference (scale, HUD scale, bubble look, size, duration and theme, motion speed, liveliness, gaze, gravity/bounciness/friction, confinement, cross-display, pet pool, chat/talk buttons, shortcuts, theme, locale, launch behavior, auto-updates) and/or quiet hours / plugin gates in a single call. |

### E. AI Assistant Providers & Coding Agents (`openpets provider ...`, alias `providers`)

| CLI Command | Local IPC Method | Purpose |
| --- | --- | --- |
| `openpets provider list [--json]` | `providers.list` | Redacted provider profiles, active role assignments (`text`, `stt`, `tts`, `realtime`), statuses, and available presets. |
| `openpets provider save --id ... --adapter ... --model ... [--label ...] [--base-url ...] [--voice ...] [--realtime-model ...] [--api-key-env ENV_VAR] [--roles text,tts] [--json]` | `providers.save` | Create/update a provider profile and activate roles (`--api-key-env` reads from an env var on the CLI side so secrets stay out of shell history; `provider list` stays redacted). |
| `openpets provider select --role text\|stt\|tts <profile-id\|none> [--json]` | `providers.select` | Assign or clear an active provider role. |
| `openpets provider test <profile-id> [--json]` | `providers.test` | Run `provider-configuration-test.ts` against a saved profile so the agent can confirm Ollama / OpenAI / TTS actually connects. |
| `openpets provider delete <profile-id> [--json]` | `providers.delete` | Delete a saved provider profile. |
| Existing `openpets configure` / `openpets doctor` / `openpets react` / `openpets say` | Existing IPC & CLI | Connect coding agents and send a test reaction/greeting when finished. |

---

## 5. Prompt & `SKILL.md` Design

### Cross-Platform CLI Resolution

`agent-provisioning-service.ts` resolves the cleanest runnable command for the
current machine:

1. `openpets` if already on `PATH` and v5-compatible.
2. Bundled CLI from the running desktop app (`getDesktopCliEntryPath` +
   resolved Node):
   - When `node` is on `PATH`, emit `node "<unpacked-cli-entry>"` — works
     identically on **POSIX shells, Windows PowerShell, `cmd.exe`, and Git
     Bash** even when the app path contains spaces (`C:\Program Files\...`).
   - Only when a custom absolute Node path contains spaces on Windows, emit
     PowerShell-safe `& "<node>" "<cli>"` (and note the raw paths cleanly).
3. Fallback: `npx -y @open-pets/cli@<appVersion>`.

### Short, Self-Bootstrapping Single Prompt (~10 lines)

- One universal prompt — no preset tabs or extra input fields.
- Gives the resolved `<cmd>`.
- Instructs the agent:
  1. Start with `<cmd> guide --json` and `<cmd> context --json` to inspect live
     commands, valid values, and the current setup, then ask what the user
     wants to set up, tune, install, fix, or build (or carry out whatever they
     ask next).
  2. Manage OpenPets exclusively via `<cmd>` — never edit OpenPets app data
     files directly.
  3. Use `--json` (and `--json -` via stdin for nested JSON payloads),
     double-check before removing pets / uninstalling plugins / resetting
     plugin data, verify the updated state, and optionally send a short
     greeting with `say`.

### Copyable Agent Skill (`SKILL.md`)

Compact, self-contained `SKILL.md` with YAML frontmatter (`name: openpets`,
`description: ...`) pointing at `<cmd> guide --json` and `<cmd> context --json`
plus the core setup, tuning, plugin-configuration, and custom-SDK4-plugin
workflows.

---

## 6. Control Center **AI Setup** Page (`apps/desktop/src/renderer/src/ai-setup/`)

Dedicated sidebar item **`AI Setup`** (route `"ai-setup"`, `IconWand`, top of
secondary nav) built with the Control Center page kit (`PageHeader` with
`ai-setup.webp` art, `SettingsGroup`, `PageNotice`):

1. **Header (`PageHeader`)**
   - Title: **AI Setup**
   - Description: *"Copy one prompt into your favorite AI agent to set up,
     tune, and manage OpenPets for you."*
2. **Single Prompt Card**
   - **Agent brand strip:** icons for Claude Code, Codex, Cursor, OpenCode,
     Devin, Zed, Pi, plus *"+ any agent"*.
   - **Visible prompt box:** the single universal prompt shown immediately
     (no tabs, no extra note input).
   - **Actions:** Primary **Copy prompt** button (`Copied`), secondary **Copy
     Skill (`SKILL.md`)**, and accessible copy status announcement.
   - **Subtle readiness badge:** e.g. *"Ready via bundled OpenPets CLI"* or
     *"Ready via global `openpets` CLI"* (shows a warning notice only if
     Node.js isn't detected).
3. **Live Activity Card**
   - Empty state: clean 3-step guide (*1. Copy prompt → 2. Paste into your AI
     agent → 3. Watch your pets, plugins, and settings update live here*).
   - Active state: real-time list of recent agent actions pushed from main
     process (~20 entries, timestamp + concise summary + status) with a simple
     **Clear** button.
4. **"What your agent can manage" compact grid**
   - 4 crisp tiles: Companions & Outfits · Plugins & Marketplace · Settings &
     Quiet Hours · Custom Plugins & Coding Agents.

---

## 7. Implementation Sequence & Verification Checklist

### Step 1 — Remove Useless IPC Limits + Shared Main-Process Coordinators
- Remove `maxIpcMessageBytes` / `maxIpcResponseBytes` caps on `local-ipc`
  (leaving `remote-protocol.ts` intact) and remove artificial `plugins.logs`
  truncation/count caps; update `local-ipc-protocol.contract.ts`.
- Extract `apps/desktop/src/preferences-coordinator.ts` from `windows.ts` and
  unify preference + plugin-gate updates.
- Add Control Center live refresh broadcasts (`settings`, `companions`, `pets`,
  `providers`, `ai-setup-activity`) and wire subscriptions in `main.tsx` and
  mounted self-loading panels.
- Add `{ autoApprove?: boolean }` to `PluginService.installCatalog` /
  `updateCatalog`.
- Create `apps/desktop/src/agent-provisioning-service.ts`.

### Step 2 — Local IPC Handlers + `@open-pets/client`
- Register all Section 4 methods in `local-ipc-protocol.ts`,
  `local-ipc-request-handler.ts`, and `local-ipc.ts` (including merged Motion +
  Classic `pets.catalog`, `pets.install` with `show`/`primary` + window sync,
  `plugins.config.set` merge mode, `companions.activities.play`, and
  `providers.test`).
- Add typed methods and generous management timeouts to `packages/client/`
  while preserving fast `3s` hook timeouts for `react`/`say`/`lease.*`.
- Push concise mutation entries to `agent-provisioning-service.ts`.

### Step 3 — Unified `openpets` CLI (`packages/cli/`)
- Implement `guide` (works offline + live enriched), `context`, `diagnostics`,
  `pet ...` (alias `pets`), `plugin ...`, `settings ...`, and `provider ...`
  (alias `providers`) with `--json`, `--json -` (stdin), and structured JSON
  error output when `--json` is passed.

### Step 4 — Control Center **AI Setup** Page, Illustration & i18n
- Add `"ai-setup"` route (`control-center-route.ts`, `AppShell.tsx`,
  `main.tsx`), preload bridge, `ai-setup/AiSetupPage.tsx` + CSS, `ai-setup.webp`
  header illustration, and localized strings in `apps/desktop/src/i18n/locales/`.

### Step 5 — Verification & Real-Agent Dogfooding
- Run narrow behavior & contract tests across `packages/client`, `packages/cli`,
  and `apps/desktop`, then `pnpm --filter @open-pets/desktop check` and
  `pnpm check`.
- Dogfood end-to-end by copying the real prompt from Control Center into an
  actual agent on macOS and Windows VM (`docs/windows-vm.md`):
  - Fresh machine without global `openpets` installed (verify `node "<cli>"`
    quoting on POSIX and Windows PowerShell).
  - Full provisioning flow: search Motion+Classic pets → install `--show
    --primary` → rename → personality → wardrobe → play trick → search &
    install plugin → partial config merge → assign presenter → tune settings &
    quiet hours → verify live Control Center updates & activity feed.
  - Custom SDK4 plugin creation loop (`plugin new` → `validate` → `dev` →
    `logs`).
- Update conceptual docs (`docs/ipc.md`, `docs/agent-integrations.md`,
  `docs/desktop.md`, `docs/cli.mdx`) and affected `codemap.md` files, then run
  `pnpm docs:build` and `git diff --check`.

---

## 8. Review & Adjustment Log

| Round | Focus | Outcome / Adjustments |
| --- | --- | --- |
| Round 1 (Draft v1) | Initial codebase audit, capability matrix, UX, and security design. | Mapped existing IPC, `pluginDev` loop, `windows.ts` inline side effects, and bundled CLI resolution. |
| Round 2 (Draft v2) | Target `v5.0.0`, remove permission theater & approval popups. | Locked `v5.0.0` target; cut timed sessions, separate management tokens, and Tier 2 popups; added `autoApprove` for catalog plugin installs. |
| Round 3 (Draft v3) | Drop banking-app caps, allowlists, and heavy rollback machinery. | Unified into real `openpets` CLI; opened full provider/settings/plugin management; replaced multi-store Undo engine with lightweight ~20-entry live activity feed. |
| Round 4 (Locked D1–D3) | Lock dedicated **AI Setup** sidebar route, Copy Prompt + Copy Skill, and CLI-first approach. | Finalized navigation, skill export, and main-process module boundaries. |
| Round 5 (Self-Review) | Remove useless limits completely + deep codebase edge-case review. | **Removed** `maxIpcMessageBytes`/`maxIpcResponseBytes` & `plugins.logs` caps on local IPC (leaving network-facing Remote TCP untouched); merged `pets`+`companion` into unified `pet` and `settings`+`gates` into unified `settings`; specified merged Motion+Classic `pets.catalog`; added `pet install --show --primary`, `pet play`, `provider test`, offline-capable `guide --json`, structured JSON CLI errors, PowerShell-safe `node "<cli>"` quoting, self-loading Control Center panel refresh subscriptions, and `ai-setup.webp` illustration. |
