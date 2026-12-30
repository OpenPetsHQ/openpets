# apps/desktop/

## Responsibility

OpenPets desktop companion application. Tray-first Electron app providing animated desktop pets that react to coding agent events. Manages pet installations, the React/Tailwind Control Center, plugin automation/runtime, agent integrations (Claude Code, OpenCode, Cursor, Zed, Pi guidance, and OpenClaw management), and local IPC for CLI communication.

## Design

- **Tray-First UX**: No default main window; tray actions open the singleton React/Tailwind Control Center and route directly to Dashboard, Pets, Integrations, Plugins, Settings, and Teams.
- **Single Instance**: Uses `app.requestSingleInstanceLock()` with second-instance focusing
- **Security Model**: 
  - Sandboxed renderers with contextIsolation
  - Preload scripts expose limited APIs via `contextBridge`
  - CSP: `default-src 'none'`, inline styles only
  - Mock keychain to prevent OS credential prompts
  - IPC network security: loopback/private address filtering for TCP mode
- **State Management**: File-based JSON state with atomic writes (temp + rename), including bounded Pet Assistant personality preferences and a separate host-owned local conversation archive
- **Pet Architecture**: 
  - Default pet (always visible when enabled)
  - Agent pets (lease-based, appear on explicit agent requests)
  - Pinned pets (user-owned windows, persistent across launches, independent of leases and plugins)
  - Built-in fallback pet (bundled spritesheet)
  - Speech bubbles with reaction messages and status badges
  - Main-process-owned local app launchers with native pickers, per-click startup, and no renderer path or agent-control capability
  - User-configurable reaction-to-animation mapping
- **Lease Manager**: 15s TTL leases for agent pet routing with heartbeat renewal
- **Logging**: Structured logging with scopes, including `voice` and `provider`, log rotation (2MB max), and sensitive data redaction
- **Plugin Subsystem**: Declarative manifest plugins and JavaScript plugin hosting with permission approval, config schemas, command/status surfaces, catalog/local installs, SDK bridge quotas, storage, schedules, restricted HTTPS fetch, and safe path/ZIP/manifest validation
- **Manager Check-ins**: Bundled weekly organization feature with a private pet-native action circle and in-pet submission card; Control Center is limited to sync, immutable history, and local pause/resume controls

## Flow

**Startup**: `app/bootstrap.ts` → `platform/startup-backend-policy.ts` → `app/main.ts` → `installAppLifecycle()` → `initializeLogger()` → `initializeAppState()` → safely repair eligible legacy Codex V2 import markers → `createAppTray()` → start `PetDisplayCoordinator` → `startLocalIpcServer()` → initialize plugin service with JavaScript host/SDK bridge → start bundled `ManagerCheckInService` and subscribe the default pet → construct Pet Assistant host and local conversation archive → optionally open a validated `OPENPETS_DEV_ROUTE` Control Center route in unpackaged development → optionally `showDefaultPet()`

**Pet Display**: IPC Request → `local-ipc.ts` → `LeaseManager.acquire()` → `agent-pet-controller.ts` → `pet-window.ts` → HTML/CSS spritesheet animation with reaction-to-animation mapping; topology and resume recovery are coordinated by `pet-display-coordinator.ts`

**Installation**: Catalog fetch (V3 with pagination fallback to V2) → ZIP download → `yauzl` extraction → validation → `pet-install-transaction.ts` orchestrates filesystem promotion, state mutation, rollback, recovery, and side effects using the pure `pet-install-transaction-protocol.ts` journal/schema/naming/recovery policy → tray refresh

**Agent Setup**: UI → `agent-setup.ts` → Claude/OpenCode/Cursor/Zed/Devin setup or OpenClaw version/list/inspect discovery → MCP/config/hooks changes or native OpenClaw install/update/enable/remove → post-action status refresh

**Control Center**: Tray route → `openControlCenterWindow(route)` → `control-center-window.ts` loads Vite renderer and sends typed route events → `dist/preloads/control-center-preload.cjs` (built from `src/preload/control-center-preload.ts`) exposes narrow page APIs typed by `src/ipc/control-center-ipc-contract.ts` → React Dashboard/Pets/Integrations/Plugins/Settings/Teams routes render snapshots and invoke actions, including host-owned personality preferences, conversation archive management (list, single-delete, clear), atomic provider configuration saves, local app launcher management, and Manager Check-ins sync/history/pause controls. Launcher targets stay in the main process; the renderer can open the native picker, rename/reorder/remove entries, but cannot select an arbitrary path or request a launch. Manager Check-in submission is owned by the private pet card, not Control Center.

**Plugins**: Control Center plugins route → `plugin-service.ts` → catalog or local manifest/entry loader → permission approval/state update → `plugin-runtime.ts` schedules declarative timers or starts `plugin-js-host.ts` → `plugin-sdk-bridge.ts` applies approved SDK calls to pet/schedule/storage/command/status/network APIs

## Integration Points

- **Workspace Packages**: `@open-pets/agent-events`, `@open-pets/claude`, `@open-pets/cli`, `@open-pets/mcp`, `@open-pets/opencode`, `@open-pets/openclaw`, `@open-pets/zed`, `@open-pets/devin`
- **External Services**: 
  - `https://openpets.dev/pets/catalog.v3.json` (pet catalog V3 with pagination)
  - `https://studio-api.openpets.dev/api/marketplace/catalog.v2.json` (plugin catalog V2)
  - `https://zip.openpets.dev/pets/{id}.zip` (pet downloads)
  - `https://zip.openpets.dev/plugins/{id}.zip` (plugin downloads)
  - GitHub API (release checks)
- **System Integration**:
  - Claude Code: `~/.claude/CLAUDE.md`, `~/.claude/settings.json`, `claude mcp` commands
  - OpenCode: `~/.opencode/config.json`
  - Cursor: `~/.cursor/mcp.json`, `.cursor/rules/openpets.mdc`
  - Zed: `~/.config/zed/settings.json` (platform-specific global settings)
  - Devin Desktop + Devin CLI: `~/.config/devin/mcp_config.json` and `config.json` hooks (`%APPDATA%\devin\` on Windows), plus Devin Desktop hooks in `~/.codeium/windsurf/hooks.json`
  - OpenClaw: `openclaw plugins` registry and Gateway lifecycle
  - Codex: `~/.codex/pets/` (local pet development)
  - IPC: Discovery file at platform-specific path, Unix socket/Windows named pipe/TCP
  - Logs: `userData/logs/openpets.log`
- **Build**: `electron-builder` with ASAR (`dist/app/bootstrap.js` main entry), cross-platform (macOS/Windows/Linux)

## Source Layout

`apps/desktop/src/` is organized into domain subdirectories (names below omit the enclosing domain folder for brevity):
`app/`, `shared/`, `state/`, `platform/`, `providers/`, `pets/`, `plugins/`, `voice/`, `assistant/`, `studio/`, `usage/`, `app-launcher/`, `ipc/`, `control-center/`, `integrations/`, `lan/`, `teams/`, `updates/`, `i18n/`, `preload/`, and `renderer/` (`0` flat feature `.ts` files in `src/`). Cross-domain imports are guarded by `scripts/check-architecture.mjs`.

`usage/` counts days with pets and other everyday use on this computer and awards the usage badges (`usage-badges-core.ts` pure counting, `usage-tracker.ts` minute check, `usage-service.ts` wiring; see `docs/desktop.md`).

## Key Files

- `main.ts`: Entry point, lifecycle coordination
- `tray.ts`: System tray icon and menu
- `windows.ts`: Control Center BrowserWindow management, Dashboard snapshot, route targeting, IPC handlers, and internal protocols
- `control-center-route.ts`: Canonical Control Center route validation plus unpackaged development route selection
- `renderer/`: React/Tailwind Control Center for Dashboard, Pets, Integrations, Plugins, Settings, and Teams; Manager Check-in submission remains in the default pet card
- `local-ipc.ts`: TCP/Unix socket server for CLI communication
- `lease-manager.ts`: Pet routing lease lifecycle
- `pet-window.ts`: Pet-window factory/facade (delegating per-window state to `pet-window-registry.ts`, Linux shape to `pet-window-shape-linux.ts`, body/presentation bridge to `pet-window-body-bridge.ts`, audio/TTS/scale to `pet-window-media.ts`, and HTML loading to `pet-window-loader.ts`)
- `pet-window-interaction.ts`: Pet-window mouse passthrough, manual/native drag bridge, renderer lifecycle recovery/watchdog, IPC event bridge, dragging state, and speech-completion subscriptions
- `pet-alpha-hit-test.ts`: Pixel-accurate pet hit testing for `src/preload/pet/pet-hit-test-and-drag.ts` — samples sprite sheet alpha at the cursor (frame offset, scale, and flip aware), with bounded browser `Image` fallback when `createImageBitmap` rejects SVG; fails open so a broken test never makes the pet ungrabbable
- `pet-sprite-bytes.ts`: Main-process `openpets:pet-sprite-bytes` IPC that serves sprite sheet bytes to tracked pet renderers (path- and size-validated) for alpha hit-test decoding
- `wayland-layer-backend.ts`/`wayland-layer-protocol.ts`: Native layer-shell Electron adapter plus its Electron-free length-prefixed protocol, incremental decoding, cropped BGRA frame handling, and pointer replay mapping
- `default-pet-chat.ts`: Host-side in-pet chat coordinator, handling main-owned compact/attached chat expansion, dynamic panel height synchronization, IPC dispatch, conversation transcript streams, talk status, and prompt suggestions
- `manager-check-in-service.ts`: Bundled weekly Manager Check-ins coordinator; synchronizes settings/history, computes local-week due state, owns immutable/idempotent submission retries, and exposes a history-free pet snapshot
- `manager-check-in-state.ts`: Atomic local Manager Check-ins state for bounded history, in-flight submission retry identity, local-week offer state, and device-private scheduled-offer pause
- `default-pet-chat-geometry.ts`: Bijective coordinate mappings and anchor-preserving window bounds for collapsed (200x200) and expanded (420x640) carrier states, plus bottom-relative panel positioning calculations
- `pet-window-shape.ts`: Shared compact-composer maximum geometry plus Linux X11/Wayland input shape masks for collapsed carrier and bottom-anchored expanded attached chat panel
- `pet-assistant-feedback.ts`: Reducer mapping canonical assistant turns and active voice sessions to pet reactions, suppressing duplicate text when chat is open while keeping sprite activity/reaction animations
- `pet-transient-presentation.ts`: Reusable per-pet owner for transient display/badge state, transition-unique opaque render-composition tokens, independent display/badge timer guards, timer cleanup, and deterministic transition callbacks; default/agent controllers retain window/voice/lease role ownership
- `pet-display-coordinator.ts`: Electron-free display/power event coordinator; owns listener lifecycle, per-reason debounce, cache invalidation, and ordered live-pet reclamping/recovery fanout
- `companion-carriers.ts` / `companion-carrier.ts` / `agent-pet-controller.ts`: Unified persistent companion carrier pool and primary/secondary visibility/state management (split into `companion-carrier.ts`, `companion-movement.ts`, and `companion-presentation-bridge.ts`), plus transient agent pet windows; `lan-pet-controller.ts` uses `createEphemeralPetWindow` + `createPetTransientPresentation`
- `pinned-pets.ts`: Pure pinned-pet normalization — `normalizePinnedPetIds()` (dedup, safe-id check, 8-pet cap), `normalizePinnedPetPositions()` and `prunePinnedPetPositions()` (positions of unpinned pets never survive a write)
- `pet-roaming-controller.ts`: Host-side roaming orchestrator — registers every live pet (default + agent) with the motion engine and applies the active physics configuration (gravity + bounce). Unregisters before window destroy to prevent the shared ticker from touching closed windows.
- `pet-throw-core.ts` / `pet-throw.ts`: Thrown-pet physics. Core is pure (release-velocity tracker, `stepThrow` with edge reflection, optional gravity, floor bounce/skid); the adapter owns the shared throw timer and per-display bounds and makes the motion engine yield while a throw is active. Driven by `petGravityEnabled`, `petBounciness`, `petFloorFriction`.
- `pet-motion-engine.ts`: Shared-ticker motion engine (~60 fps while moving, 10 Hz at rest) — `Map<petHandleId, MotionState>`, single `setInterval` for all pets, sub-pixel fractional accumulators, bottom-center gravity-floor anchor, `registerPet`/`unregisterPet` seams, sole continuous position writer.
- `display.ts`: Screen-geometry helpers — `getDefaultPetInitialPosition`, `clampToVisibleWorkArea` (legacy single-display), `clampToNearestDisplayIfOffscreen` (permissive multi-display), `isOnAnyDisplay`, `setCrossDisplayRoamingEnabled`/`isCrossDisplayRoamingEnabled` flag; display list cache with `invalidateDisplayCache()`
- `app-state.ts`: Persistent state management (JSON file)
- `pet-assistant-host.ts`/`pet-assistant-service.ts`: Host-owned provider-neutral assistant lifecycle, readable provider-safe capability names, friendly action presentation metadata, and terminal-turn coordination
- `pet-assistant-memory.ts`: Electron-/filesystem-free owner of completed-turn active context, archive-plus-active prompt selection, canonical terminal-text archive appends, and archive management delegation
- `pet-assistant-archive.ts`: Atomic local archive with 200-message/30-day/512KiB retention, 64KiB entry cap, quarantine recovery, and bounded prompt-window support
- `agent-setup.ts`: Claude/OpenCode/Cursor/Zed/Devin integration logic plus OpenClaw management/status actions
- `plugin-service.ts`: Plugin orchestration for snapshots, enable/config/reload, command execution, catalog install/update/uninstall, local loading, permission approval, JavaScript host wiring, and runtime reloads
- `plugin-manifest.ts`: `openpets.plugin.json` v1/v2 schema/types/validator for declarative timer plugins and JavaScript SDK plugins, config fields, permissions, commands/status/network, and actions
- `plugin-runtime.ts`: Runtime that compiles enabled declarative timers and starts JavaScript plugin hosts for approved pet/schedule/storage/command/status/network actions
- `plugin-state.ts`: Atomic JSON state store for installed plugins, enabled flag, approved permissions, config, broken state, and update metadata
- `plugin-config.ts`: Plugin default/effective config validation and config reference resolution
- `plugin-catalog.ts`/`plugin-catalog-validation.ts`: Plugin catalog fetch/cache and strict catalog entry validation
- `plugin-package.ts`: Catalog plugin ZIP download, SHA-256 verification, manifest extraction, install, and safe uninstall path resolution
- `plugin-local-loader.ts`: Local developer plugin folder validation and manifest snapshotting into app data
- `plugin-manifest-reader.ts`: Safe installed-manifest reader enforcing allowed roots, size limits, path containment, and expected id/version
- `plugin-pet-api.ts`: Runtime bridge from plugin actions to default pet speech/reaction APIs
- `plugin-js-host.ts`: Hidden sandboxed BrowserWindow host for JavaScript plugin entry modules, SDK IPC tokening, session hardening, startup handshake, and teardown
- `plugin-sdk-bridge.ts`: Permission-checked SDK API for JavaScript plugins with quotas, plugin storage, schedules, config listeners, commands/status, logs, and restricted HTTPS fetch
- `plugin-sdk-network.ts`: Guarded DNS and agent transport, bounded dispatch/response limits, and bounded agent cleanup; the bridge tracks, aborts, and drains requests by API generation
- `voice-assistant-session-contract.ts`: Pure generic/Realtime voice-session contracts shared by host, Realtime, feedback, tray, and implementation modules.
- `plugin-voice.ts` plus `voice-capture*.ts`, `voice-conversation.ts`, `voice-realtime-electron.ts`, `voice-microphone-arbiter.ts`, `voice-listening-service.ts`, `voice-privacy-indicator*.ts`, and `voice-assistant-session.ts`: Host-owned one-shot capture plus the private realtime lifecycle, shared microphone lease, reference-counted privacy indicator, mutable generic session stages, and teardown cleanup
- `pet-installation.ts`: Catalog/local ZIP and folder imports with one manifest-selected canonical WebP or static SVG atlas; SVG validation is shared with standalone `install-pet/spritesheet`
- `pet-install-transaction-protocol.ts`: Stable pet-install journal/schema, naming, and recovery-classification protocol
- `pet-install-transaction.ts`: Filesystem and side-effect orchestration for staged promotion, state mutation, rollback, cleanup, locking, and startup recovery
- `codex-pets.ts`: Local Codex pet import
- `catalog-remote.ts`: Bounded remote catalog HTTP, endpoint validation, schema validation, and module-instance caches for V3 index/pages/search plus V2
- `catalog.ts`: Public catalog façade owning V3→V2→fixture fallback, V3-only curated visibility, virtual pagination/search composition, and all-pet V2/fixture fallback lookup
- `logger.ts`: Structured logging with scopes (app, ipc, lease, pet, state, tray, ui)
- `reaction-animation-mapping.ts`: Reaction-to-animation state mapping with user overrides and the bundled V2 Hoodie Cat atlas metadata
- `reaction-messages.ts`: Message pools for each reaction type
- `control-center-ipc-contract.ts` / `control-center-ipc-registrar.ts`: Pure Node/Electron-free Control Center IPC invoke/event contract (`ControlCenterInvokeMap`, `ControlCenterEventMap`, `ControlCenterApi`) plus centralized sender-authorized typed handler registrar (`createTypedControlCenterRegistrar`)
- `src/preload/` → `dist/preloads/*.cjs` (all 8 preload entries compiled as self-contained single-file CJS bundles by `scripts/build-preloads.mjs` and typechecked via `tsconfig.preload.json`, with `0` flat `src/*.cjs` files or runtime `.cjs` preloads remaining): `control-center-preload.ts`, `pet-preload.ts` (`src/preload/pet/*` + `src/preload/pet-session/*`), `plugin-sdk-preload.ts`, `panel-preload.ts`, `pet-fetch-ball-preload.ts`, `plugin-command-form-preload.ts` (token-derived IPC channels via `plugin-command-form-channels.ts`), `voice-realtime-preload.ts`, and `plugin-delivery-preload.ts` (zero relative `require()` in any bundle; legacy `preload.cjs` removed)
- `electron-builder.yml`: Packaging configuration
- `scripts/release-local.mjs`: macOS-local release automation as resumable checkpointed stages, with target-aware temporary and actual-artifact payload validation, SHA-256 checkpoint output digests, and GitHub draft creation
- `contracts/catalog-fixture.contract.ts`: Catalog V2 validation contract tests against fixture data
- `contracts/local-ipc-protocol.contract.ts`: IPC protocol validation contract tests for request/response parsing
- `contracts/plugin-manifest.contract.ts`: Plugin manifest boundary contract for v1 schema, config references, permissions, deferred features, and action validation

## Test Structure

- **Behavior tests** (`tests/<domain>/*.test.ts` + `.test.cjs`, mirroring `src/` domains): Unit tests for lease manager (incl. PID liveness + pool toggle), state management, version checking, ZIP safety, Codex pets, Claude memory, reaction animation mapping, catalog V2/fixture fallback visibility and lookup (`tests/pets/catalog-fallback.test.ts`), host Pet Assistant/archive retention and prompt boundaries, plugin bridge/gateway guards, bounded voice capture lifecycle (`tests/voice/voice-lifecycle.test.ts`), private realtime conversation lifecycle (`tests/voice/voice-conversation.test.ts`), display geometry helpers (`tests/platform/display.test.ts`), pet motion-engine clamping and shared-ticker (`tests/pets/pet-motion-engine-clamp.test.ts`, `tests/pets/pet-motion-engine-shared-ticker.test.ts`), gravity seam (`tests/pets/pet-motion-engine-gravity-seam.test.ts`), single-writer invariant (`tests/pets/pet-motion-engine-single-writer.test.ts`), roaming controller (`tests/pets/pet-roaming-controller.test.ts`), and pool toggle (`tests/state/pool-toggle.test.ts`). Compiled to `.test-dist/tests/<domain>/`.
- **Contract tests** (`contracts/*.contract.ts`): Public API boundary validation for catalog fixtures, IPC protocol, and plugin manifest schema. Compiled to `.test-dist/contracts/`.
- **Runtime checks** (`checks/check-*.ts` + packaging validators): Packaging, SDK conformance, OpenCode/Zed setup validation checks compiled via `tsconfig.checks.json` to `.checks-dist/` (excluded from `src/`, `dist/`, and `app.asar`).
- `checks/packaging-contract.ts` centralizes the canonical bundled-plugin and unpacked integration-runtime checks used by the packaged-output validator and its artifact fixtures.
- **Test runner** (`scripts/run-tests.mjs`): Orchestrates preload syntax checks → test compilation → parallel behavior & contract tests → desktop checks.
