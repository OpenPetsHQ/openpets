# apps/desktop/src/

## Responsibility

Core TypeScript source for the OpenPets desktop application. Organized into domain directories (`app/`, `shared/`, `state/`, `platform/`, `providers/`, `pets/`, `plugins/`, `voice/`, `assistant/`, `studio/`, `app-launcher/`, `ipc/`, `control-center/`, `integrations/`, `lan/`, `teams/`, `updates/`, `i18n/`, `preload/`, and `renderer/`, with layer boundaries enforced by `scripts/check-architecture.mjs`): lifecycle management, state persistence, Control Center and pet windows, IPC server, agent integrations, pet installation/management, and declarative plus JavaScript plugin runtimes. Module names below omit their enclosing domain subdirectory unless disambiguation is helpful.

## Design/Patterns

- **Modular Controllers**: Separate controllers for default pet vs agent pets (lease-based)
- **Protocol-First IPC**: Versioned JSON protocol over TCP/Unix sockets with token auth
- **Defensive I/O**: All file operations use temp+rename for atomicity, path traversal validation, symlink checks
- **Validation at Boundaries**: Catalog, ZIP entries, pet metadata, and IPC params all strictly validated
- **Lease Pattern**: Agent pets use expiring leases (15s TTL) with heartbeats; default pet is persistent
- **Sandboxed Renderers**: Control Center loads the Vite React/Tailwind bundle through a hardened BrowserWindow and narrow preload bridge; transparent pet windows and plugin SDK host windows stay separate
- **Structured Logging**: Scoped logging (app, ipc, lease, pet.*, state, tray, ui, voice, provider) with log rotation and redaction
- **Reaction Animation Mapping**: User-configurable mapping from reaction types to sprite animation states
- **Plugin Runtimes**: Plugins use validated manifests, approved permissions, persisted config, safe path checks, declarative timer-triggered actions, or sandboxed JavaScript entry modules through the SDK bridge.
- **Capability-Oriented SDK Surface**: The plugin bridge is split into focused SDK modules for audio, bus, config, events, quotas, routes, state, storage, types, and UI so permission checks and host effects stay localized.
- **Host-Rendered Plugin UI**: Plugins describe bubbles, alerts, commands, panels, assets, and pet behavior; the host validates descriptors and renders them through pet windows, Control Center IPC, or sandboxed panel windows.
- **Localized Runtime Content**: `i18n/` and plugin locale catalogs resolve host UI text, pet reaction messages, and plugin `$t:` strings through fallback-aware message catalogs.
- **3D Pets**: `pet-model/` draws a pet with a body (Three.js, browser only) for the pet window, the Control Center and the packaging tool; `preload/pet/pet-player-router.ts` chooses between it and the picture player; `preload/pet/pet-clockwork.ts` owns the spring of a wind-up pet and `pets/pet-clockwork.ts` keeps a stopped one in place. See `docs/3d-pets.md`.
- **Motion Engine Abstraction**: Advanced pet movement uses a small physics/interpolation engine rather than embedding movement math in window or SDK routing code.

## Data & Control Flow

**Main Process Flow**:
```
app/bootstrap.ts (Electron package entry → dist/app/bootstrap.js)
├── platform/startup-backend-policy.ts (pre-main platform/argv/environment plan; selects launch or replacement-process argv)
└── app/main.ts (application bootstrap after backend selection)
    ├── lifecycle.ts (app events, cleanup)
    ├── logger.ts (structured logging init)
    ├── app-state.ts (state init)
    ├── pet-install-transaction.ts (startup recovery of interrupted pet commits)
    ├── codex-pet-migration.ts (safe legacy V2 marker repair)
    ├── plugin-service.ts (plugin state/runtime init, JS host wiring)
    ├── manager-check-in-service.ts (bundled weekly sync, local-week offer state, and pet snapshot)
    ├── tray.ts (tray creation)
    ├── local-ipc.ts (IPC server start)
    ├── control-center-route.ts (canonical route/target validation and dev-only startup routing)
    └── windows.ts (UI handlers)
```

**IPC Request Flow**:
```
local-ipc.ts → local-ipc-request-handler.ts → parseIpcRequest() → handleRequest()
├── hello/status/pets.list/pets.install
├── claude.permissionRequest → ipc/claude-permission-prompt.ts → targeted pet bubble
└── lease.acquire/heartbeat/release
    └── lease-manager.ts
        ├── resolveTarget() (default vs explicit pet)
        ├── onFirstExplicitLease → agent-pet-controller.showAgentPet()
        └── onLastExplicitLease → agent-pet-controller.closeAgentPetIfOpen()
    └── local-ipc-confinement.ts → confinement-poller.ts → window-tracker.ts
└── Logging via logger.ts (ipc, lease scopes)
```

Remote Control dispatches authorized, locally owned `pet.react` and `pet.say`
commands through `ipc/remote-control-service.ts` and reports them to
`state/activity-counters-state.ts` for counters and plugin events.

**Pet Display Flow**:
```

**LAN visiting-pet flow**: with `OPENPETS_LAN_PETS=multi`, each client
registers its selected default pet through `lan-http-controller.ts`.
`lan-controller.ts` reports positions for every pet currently hosted locally
and reconciles coordinator snapshots through `lan-pet-controller.ts`.
Visiting windows are keyed by owner host, use `lan-pet-presence.ts` for pure
show/close and asset-availability decisions, and stay isolated from agent
leases. The bundled pet can render explicitly for fresh-profile LAN testing;
missing or broken catalog assets are skipped without stopping LAN polling.
`lan-pet-activity.ts` gates coarse work signals to active meetings and plans
single-use visitor departures. `lan-pet-controller.ts` renders the built-in
return line plus `running` animation before `lan-controller.ts` requests the
coordinator return the visitor to its owner.
Registration also issues a random per-host session credential:
`lan-controller.ts` presents it for later position, claim, activity, and return
mutations, while `lan-http-controller.ts` rejects shared-token peers that claim
another active host identity.
pet-window.ts
├── createPersistentPetWindow() / createEphemeralPetWindow()
├── loadPersistentPetContent() / loadExplicitPetContent()
│   ├── HTML generation with CSS sprite animation
│   ├── @open-pets/pet-format/animation (resolveReactionSpriteState)
│   ├── reaction-messages.ts (pickReactionMessage for bubbles)
│   ├── i18n/reactions (localized reaction speech pools)
│   └── Speech bubbles, alert indicators, pinned HUDs, status reactions, and Linux compact/expanded input shapes
├── ../preload/pet-preload.ts (source renderer IPC entry; bundled with ../preload/pet/*.ts, pet-chat-markdown.ts, pet-chat-view-state.ts, and ../preload/pet-session/*.ts into dist/preloads/pet-preload.cjs)
├── ../preload/pet-session/session-overlay-view.ts / session-overlay-chrome.ts / session-types.ts (ui:session renderer shell: card on top with the orb around the resting pet below it, card chrome, header practice picker, run states + lead-in countdown, frame loop, cue audio, geometry, descriptor intake; practices may override primary/secondary buttons and opt out of pausing)
├── ../preload/pet-session/breathing-practice.ts / pmr-practice.ts / grounding-practice.ts (per-kind practice views: clock, own card rows, shared-row content, orb target; guided breathing's pattern chips live in the breathing view; grounding is self-paced with a sense checklist and a finished summary)
├── ../preload/pet-session/player-practice.ts (compact media player for narrated tracks: cover, captions, progress, controls, host-cached audio)
├── ../preload/pet-session/soundscape-practice.ts (Web Audio soundscape mixer: crossfaded loops, randomized accents, volume, sleep timer)
├── ../preload/pet-session/orb-renderer.ts (WebGL night-sky orb)
├── pet-chat-markdown.ts (Electron-free chat escaping and supported markdown subset)
└── pet-chat-view-state.ts (Electron-free Talk, snapshot ordering, naming, draft derivation, and empty-conversation-only prompt suggestions)
pet-window-interaction.ts
└── mouse passthrough, drag, renderer lifecycle recovery/watchdog, IPC bridge, and speech completion subscriptions

Plugin motion APIs:
plugin-sdk-bridge.ts → plugin-sdk-routes.ts → plugin-pet-registry.ts
└── pet-motion-engine.ts tick() calculates interpolated target vectors for spawned/default pets
```

X11/XWayland pet windows remain focusable for chat and plugin inputs. The
pre-show lifecycle subscribes to structure events and prepares `_NET_WM_STATE`;
after MapNotify it sends EWMH add-state requests and watches the property until
the standard taskbar/pager atoms, and the KDE switcher atom when advertised by
root `_NET_SUPPORTED`, are present. This is pet-window-only (not Control Center)
and does not cover experimental native Wayland. Property verification is not
proof of compositor UI behavior or no visible flash.

**Manager Check-in Flow**:
```
team-api-client.ts → manager-check-in-service.ts → manager-check-in-state.ts
├── syncs organization settings, employee history, visibility disclosure, and device-private pause state
├── computes the enrolled desktop's local-week due/pending state
├── due weekly offer → companion-carriers.ts → private pet bubble and local action circle beside Chat/Talk
└── default-pet-chat.ts / ../preload/pet/chat-panel-view.ts / ../preload/pet/pet-checkin-overlay.ts → in-pet card
    ├── five fixed feelings, optional 500-character note, visible organization disclosure
    ├── explicit submission only; close/cancel has no submission or telemetry
    └── client-generated ID makes ambiguous retries idempotent; success clears the local action for the week
```

The Teams Control Center route consumes Manager Check-in sync, immutable history,
and pause/resume controls. It does not collect or submit a check-in. Manager
Check-ins remains a bundled weekly feature rather than a Team Pack, plugin,
generic task, notification, or cadence platform.

`pet-display-coordinator.ts` owns display-topology and power-resume events and
fans out to the default, agent, LAN visitor, and plugin reclamp leaves.

**Agent Setup Flow**:
```
windows.ts (IPC handler adaptation)
└── control-center-agent-setup-ipc.ts
    └── agent-setup.ts
        ├── agent-setup-cursor.ts (Cursor global MCP lifecycle adapter)
        ├── agent-setup-claude.ts (Claude Code MCP, hooks, and memory lifecycle adapter; receives façade command, formatting, preflight, runner, and journal dependencies)
        ├── agent-setup-opencode.ts (OpenCode global config lifecycle adapter; receives façade-computed paths, versions, detection, and formatting inputs)
        ├── agent-setup-openclaw.ts (OpenClaw global management status/preview/mutation adapter; receives command and runner inputs)
        ├── agent-setup-zed.ts (Zed global MCP settings lifecycle adapter; receives façade paths, command inputs, preflight, and journal completion callbacks)
        ├── agent-setup-devin.ts (Devin Desktop + Devin CLI shared global MCP config and lifecycle-hook adapter; receives façade path, command inputs, Node preflight, and journal completion callbacks)
        ├── runAgentSetupAction() (global action lock, validation, and adapter dispatch)
        │   └── Claude lifecycle actions delegate to agent-setup-claude.ts
        ├── OpenCode global config façade orchestration (detection, bundled Node preflight, and action locking)
        ├── OpenClaw façade orchestration (command lookup, runner policy, and action locking)
        ├── Zed global MCP façade orchestration (settings lookup, Node preflight, action locking, and journal completion)
        └── Devin global MCP façade orchestration (config path lookup, Node preflight, action locking, and journal completion)
```

**Pet Installation Flow**:
```
catalog/local ZIP/local folder/codex-pets.ts
├── fully validate and stage a private candidate as a direct child of pets/
└── pet-install-transaction.ts + pet-install-transaction-protocol.ts
    ├── protocol owns the durable journal/schema, managed names, topology classifiers, and recovery policy
    ├── transaction owns filesystem promotion, state mutation, rollback/recovery execution, and side effects
    ├── per-metadata.id lock (local parsing/staging stays parallel)
    ├── journal explicit prepared → backup-created → promoted → state-mutating → committed phases
    ├── preserve old final as a backup, atomically promote the candidate
    ├── mutate app-state.ts only after promotion; rollback ordinary rejection
    └── cleanup backup/marker only after successful mutation; startup recovery is conservative

pet-installation.ts
├── installPet() → getCatalogPet() → downloadPetZip() → extractPetZip()
├── installPetFromZipFile()/installPetFromFolder() → local validation/staging
├── installPetFromZipUrlWithResult() → bounded caller-validated download → same ZIP buffer path as a local ZIP import;
│   a Studio download records source { kind: "studio", projectId, atlasVersion?, outfitVersions? } and never replaces another source's pet with the same id,
│   except the official pet when it is the user's own copy of it
└── all paths → runPetInstallTransaction()

openpets://install?url=…&name=… (lifecycle.ts open-url / second-instance, main.ts cold-start argv)
├── pet-install-link-protocol.ts (pure: https or loopback-http ZIP URL, no credentials, display-only capped name)
└── pet-install-link-handler.ts (one link at a time: native Install/Cancel confirm naming pet + host
    → installPetFromZipUrlWithResult() (25 MB cap) → refresh pets + open Control Center Pets, or error dialog)
codex-pets.ts → validated Codex metadata/assets → runPetInstallTransaction()
```

**Catalog Flow**:
```
catalog.ts
├── catalog-remote.ts → shared pet-format V3 client and V2 fallback cache
├── shared V3 validation, transport, and curated hydration → V3-to-V2 conversion
├── V3-only curated visibility and virtual page/search composition
└── V3 → V2 → fixture fallback, with all validated V2/fixture pets browseable and lookupable
```

**Control Center Flow**:
```
tray.ts → openControlCenterWindow(route) → control-center-window.ts
├── hardened BrowserWindow loads Vite renderer or packaged dist/renderer/index.html
├── dist/preloads/control-center-preload.cjs (from src/preload/control-center-preload.ts) exposes typed ControlCenterApi
├── Teams Manager Check-ins: sync, immutable history, and device-private pause/resume controls (no submission form)
└── renderer/src/main.tsx routes Pets/Assistant/Integrations/Plugins/Settings/Teams via shared ControlCenterRouteTarget
```

Control Center pet-management IPC:
```
control-center-ipc.ts → createTypedControlCenterRegistrar() → control-center-*-ipc.ts
└── centralized sender authorization + typed ControlCenterInvokeMap channels across all 18 domain IPC registrars
```

**Plugin Flow**:
```
main.ts → initializePluginService(options).start()
├── plugin-state.ts reads/writes userData/openpets-plugin-state.json
├── plugin-install-transaction.ts recovers interrupted catalog package/state replacements before plugin discovery or runtime startup
├── provider-contract.ts provides the pure canonical adapter and preset catalogs, typed profile union, role support, and credential policy
├── plugin-platform-settings.ts gates audio/voice/microphone/quiet hours and persists versioned, validated provider profiles/selections with migration quarantine
├── provider-service.ts resolves redacted role operation snapshots, credentials, adapter URLs/headers/codecs, and provider diagnostics
├── provider-transport.ts owns provider-neutral fetch lifetime, timeout/cancellation composition, bounded response reads, JSON/SSE decoding, and sanitized HTTP errors
├── provider-configuration-test.ts validates and probes unsaved provider drafts without changing durable settings or credentials; network probes honor caller cancellation; STT uses the host session controller
├── provider-test-lifecycle.ts cancels all provider-test requests for a sender and serializes replacements across modal, renderer, and shutdown teardown
├── plugin-assets.ts validates/resolves declared plugin assets for SDK refs and rendered UI
├── plugin-sdk-overview.ts validates/normalizes bounded declarative `ctx.ui.overview` blocks (pure, zero-permission) pushed via coalesced `openpets:plugin-overview-changed` broadcasts and handled by `control-center-plugin-ipc.ts` (`openpets:plugins-overview`, `openpets:plugins-overview-action`)
├── plugin-user-sound-store.ts stores imported user sounds as plugin-scoped opaque refs
├── plugin-diagnostics.ts records plugin errors/quota/settings blocks for inspector/health UI
├── plugin-runtime.ts reloads enabled manifests
│   ├── declarative runtime schedules timer triggers
│   ├── plugin-js-host.ts starts hidden sandboxed BrowserWindow hosts for JavaScript plugins, kept off the network by plugin-window-network.ts
│   └── plugin-sdk-bridge.ts dispatches namespaced SDK routes
│       ├── plugin-sdk-audio.ts/plugin-voice.ts → renderer/OS playback, MiniMax speech synthesis, and one-shot voice surfaces
│       │   ├── voice-capture.ts/voice-capture-electron.ts → bounded microphone ownership, cleanup, and lifecycle diagnostics
│       │   ├── voice-capture-cancellation.ts → idempotent renderer-cancel/window-destroy ordering
│       │   ├── voice-listening-service.ts → transcription timeout, cancellation, empty-text guard, and boundary diagnostics
│       │   ├── voice-operation-state.ts → internal tray cancellation state and phase tracking
│       │   └── voice-privacy-indicator*.ts → shared live-track accounting and the transient Electron privacy surface
│       ├── plugin-sdk-bus.ts/plugin-sdk-events.ts → curated pub/sub and host event streams
│       ├── plugin-sdk-config.ts/plugin-sdk-storage.ts/plugin-sdk-state.ts → config, persistent plugin data, and subscriptions
│       ├── plugin-sdk-ui.ts/plugin-panels.ts/plugin-toast.ts → bubbles, alerts, commands, panels, and toasts
│       ├── plugin-oauth.ts/plugin-secrets.ts/plugin-ai-gateway.ts → host-mediated auth, encrypted secrets, and AI gateway
│       └── plugin-pet-api.ts/plugin-pet-registry.ts/companion-carriers.ts → default, pinned, and plugin-spawned pet handles/actions
├── plugin-service.ts orchestrates UI actions, permission confirmation, config validation, install/update/uninstall/load-local, and runtime reloads
└── lifecycle.ts → stopPluginService() on quit

Control Center plugins route:
tray.ts → openControlCenterWindow("plugins") → windows.ts → renderer React app
└── control-center-plugin-ipc.ts (installed once by windows.ts) → injected sender authorization and PluginService access
    └── fixed openpets:plugins-* IPC handlers call PluginService methods

Catalog install/update:
plugin-marketplace.ts → Studio marketplace browse/details and approved compatible release selection
├── plugin-marketplace-types.ts owns host-neutral renderer/main data contracts
├── plugin-catalog.ts → plugin-catalog-validation.ts validates the API catalog v2 projection
└── plugin-package.ts downloads bounded ZIPs, validates SHA-256 plus manifest ID/version, and stages declared package files
    └── plugin-install-transaction.ts owns package/state commit, rollback and restart recovery, restoring broken prior packages for independent discovery validation; plugin-service.ts verifies activation before commit

Control Center marketplace links:
control-center-pet-management-ipc.ts → validated plugin/publisher target → fixed openpets.dev marketplace URL

Local development load:
plugin-local-loader.ts validates selected folder manifest and snapshots only openpets.plugin.json to userData/plugins-dev/{id}
```

**Localization Flow**:
```
main.ts/settings → i18n.setLocaleFromPreference(system/user locale)
├── i18n/catalog.ts resolves host message dictionaries with English fallback
├── reaction-messages.ts reads localized reaction pools for pet speech
├── windows.ts exposes active messages to the Control Center renderer
└── plugin-i18n.ts resolves plugin locales, manifest $t: fields, and ctx.t(...) runtime strings
```

## Integration Points

- **Within src/**:
  - `main.ts` → all modules (orchestrator), including `ElectronPluginJsHost` for JavaScript plugins and startup wiring of host/domain ports (`pet-motion-engine`, `pet-roaming-controller`, `pet-window`, `pet-window-refresh`, `shell-ui-port`, `companion-carrier`, `preferences-coordinator`, `agent-setup`, `pet-session-overlay`, `default-pet-chat`) plus reverse-order port teardown in `lifecycle.ts`
  - `local-ipc.ts` ↔ `lease-manager.ts` ↔ `agent-pet-controller.ts` (with UI notifications routed through `shell-ui-port.ts` and `companion-mutations.ts`, never `windows.ts`)
  - `windows.ts` ↔ `app-state.ts`, `agent-setup.ts`, `catalog.ts`, `codex-pets.ts`, `update-checker.ts`, `companion-mutations.ts` for Control Center route snapshots/actions
   - `windows.ts` ↔ `plugin-service.ts` for Control Center plugin UI IPC, plugin commands,
   - `manager-check-in-service.ts` ↔ `team-api-client.ts`, `manager-check-in-state.ts`, `companion-carriers.ts`, and `default-pet-chat.ts` for weekly sync, local offer state, private pet-card submission, and bounded retry
  - `pet-window.ts` ↔ `pet-window-interaction.ts`, `companion-carriers.ts`, `agent-pet-controller.ts`
  - `pet-window.ts` → injected `PetWindowSurfacePort` (`default-pet-chat.ts`) and `PetWindowContextMenuInstaller` (`pet-window-context-menu.ts`); `default-pet-chat.ts` depends downward on `pet-window.ts` for carrier focus and Linux input-shape transitions
  - `pet-window.ts` ↔ `plugin-bubble-arbiter.ts`, `plugin-pet-registry.ts`, `pet-motion-engine.ts` for plugin-driven bubbles, spawned pets, and movement updates
  - `pet-installation.ts` ↔ `app-state.ts`, `catalog.ts`, shared archive and atlas validation
  - `pet-install-transaction-protocol.ts` ↔ `pet-install-transaction.ts`; owns the stable durable journal/schema, managed naming, topology classifiers, and recovery policy
  - `pet-install-transaction.ts` ↔ `pet-installation.ts`, `codex-pets.ts`, `main.ts`; owns filesystem/side-effect orchestration, private staged promotion, per-ID serialization, journal cleanup, and conservative startup recovery
  - `plugin-service.ts` ↔ `plugin-state.ts`, `plugin-runtime.ts`, `plugin-catalog.ts`, `plugin-package.ts`, `plugin-local-loader.ts`, `plugin-js-host.ts`, `plugin-sdk-bridge.ts`, plugin SDK namespace modules, diagnostics, assets, settings, panels, voice, OAuth, secrets, and user sounds
  - `i18n/` ↔ `tray.ts`, `windows.ts`, `pet-window.ts`, `reaction-messages.ts`, `plugin-i18n.ts`

- **To packages/**:
  - `@open-pets/claude`: `buildClaudeMcpPreview`, `installClaudeHooks`, `doctorClaudeHooks`, etc.
  - `@open-pets/opencode`: `prepareOpenCodeGlobalSetup`, `doctorOpenCodeGlobalSetup`
  - `@open-pets/openclaw`: `buildOpenClawCommand`, `classifyOpenClawStatus`, and `planOpenClawMutation` for native plugin management
  - `@open-pets/zed`: `getZedSetup`, `planZedMcpInstall`, `planZedMcpReplace`, `planZedMcpRemove`, etc.
  - `@open-pets/devin`: MCP (`classifyDevinMcpStatus`, `planDevinMcp*`), hooks (`classifyDevinHooks`, `planDevinHooksInstall`, `planDevinHooksRemove`), and `executeDevinConfigWrite`
  - `@open-pets/cli`: Version lookup for bundled mode
  - `@open-pets/plugin-sdk`: Published SDK contract mirrored by the desktop bridge and conformance checks

- **To System**:
  - File system: `app.getPath("userData")`, `userData/plugins/`, `userData/plugins-dev/`, plugin storage JSON, `~/.codex/pets/`, `~/.claude/`, `~/.opencode/`, platform-specific Zed settings, platform-specific Devin `mcp_config.json` and `config.json`, `~/.codeium/windsurf/hooks.json`
  - Network: `fetch()` to openpets.dev, GitHub API, plugin catalog at `https://studio-api.openpets.dev/api/marketplace/catalog.v2.json`, plugin ZIPs restricted to `https://zip.openpets.dev/plugins/`
  - Processes: `spawn()` for `claude`, `opencode`, `openclaw`, `node`

## Key Modules

**Core**:
- `v5-domain.ts`: Locked, staged, self-healing one-time app-state/history import into `userData/domain-v5`. Salvages compatible state with backups or quarantines corrupt `domain-v5` directories (`domain-v5.corrupt-*`) so startup never locks out the user; legacy files remain untouched.
- `bubble-look-core.ts`: Pure speech bubble look (style, accent, font): options, normalizers, patch validation, and the default look read from preferences.
- `companion-state.ts`: Pure durable companion records (including each pet's optional own bubble look), identity uniqueness, import mapping for saved monitor positions, and bounded patches.
- `companion-runtime.ts`: Canonical snapshot subscription, reentrant reconciliation and teardown of the shared carrier owner; no role-promotion sequence.
- `companion-mutations.ts`: Companion-domain mutation coordinator owning `primaryCompanionSelection`, `applyCompanionPatch` (saves a patch and re-renders the pet when its bubble look changed), `reconcileAfterCompanionMutation`, `setPrimaryCompanionWithRuntime`, and `setDefaultPetWithRuntime`; notifies tray and Control Center via `shell-ui-port.ts`.
- `shell-ui-port.ts`: Dependency-light shell UI notification and route-request port (`ShellUiPort`) wired by `main.ts` so pet, companion, preference, and local-IPC domain coordinators never import `windows.ts` or `tray.ts`.
- `primary-companion-selection.ts`: One shared transaction queue for companion and catalog selection, covering assistant preparation, canonical commit and current-primary failure recovery.
- `pet-carrier-surface.ts`: Window-bound panel/session state, geometry transitions and disposal through injected native operations; assistant subscriptions and IPC remain outside this owner.
- `companion-carrier.ts`: Instance-owned native window, bubble/transient presentation, voice feedback, movement and terminal cleanup through explicit identity/lifecycle ports.
- `companion-carrier-pool.ts`: Pure UUID-keyed carrier identity, eligibility, selection and reentrant reconciliation.
- `companion-carriers.ts`: App-state adapter for the sole persistent pool, pinned position/visibility writes and selected-only chat binding. Default/pinned modules are non-owning facades.
- `companion-presentation.ts`: Per-carrier semantic operation tokens, fixed host/plugin priority, finite queues, absolute deadlines, watchdogs and invalidation.
- `pet-window-companion-presentation.ts`: Window-owned adapter for semantic delivery, committed appearance changes, interaction blocking and fail-closed renderer loss.
- `plugin-sdk-companion.ts`: Generation-owned SDK state handles and semantic invocation routing through the injected presentation provider.
- `plugin-companion-target.ts`: Captures eligible invoked/assigned/primary/visible presentation targets without creating or revealing windows; tracks per-plugin context-menu invocations (`setPluginInvokedCompanion` / `clearPluginInvokedCompanion`), automatically yielding on settings assignment changes; identity management remains distinct from presentation admission.
- `plugin-media-provider.ts`: Request/generation-owned sound and speech preparation, captured targets and speaking-claim lifecycle.
- `voice-output-owner.ts`: Shared host-priority admission for synthesized and system speech; cancelled waiters retain the predecessor drain barrier and competing plugin speech rejects without interrupting another owner.
- `v5-conversation-store.ts`: UUID-safe per-companion archive paths and cached identity-bound archive access.
- `bootstrap.ts`: Package-entry pre-main backend bootstrap; uses `startup-backend-policy.ts` and starts a normalized replacement with Node `child_process.spawn` when needed, waits up to 15 seconds for a bounded ready/failure IPC handoff, supervises unpackaged replacements with signal/exit propagation, and detaches packaged replacements
- `startup-backend-policy.ts`: Pure platform/argv/environment policy for normal X11, Wayland opt-out, and native layer-shell startup selection
- `main.ts` / `main-host-ports.ts` / `main-update-wiring.ts`: Application bootstrap after backend selection, single-instance lock, host-port / voice bridge registration (`main-host-ports.ts`), app/plugin/pet update wiring (`main-update-wiring.ts`), JavaScript plugin host construction, and dev-only Control Center route opening
- `lifecycle.ts`: App event handlers (quit, window-all-closed, second-instance, open-url routing of Teams enrollment and pet install links) with logging; stops plugin service, IPC, and pet windows on quit
- `state.ts`: Simple shell pause state
- `app-state.ts`: Canonical V5 JSON state, atomic writes, companion mutations/subscriptions, derived internal default/pinned projections, salvage-first V4/V5 normalization, and on-disk pet rediscovery during recovery.
- `default-pet-position-state.ts`: Electron-free default-pet position shape, coordinate/display-key normalization, and bounded per-monitor LRU updates
- `app-state-core.ts`: Pet scale options, waiting-duration options/normalization, idle cursor-gaze default/normalization, onboarding normalization
- `pet-assistant-json.ts`: Pure JSON object guards, deep cloning/freezing, and UTF-8 byte-length helpers shared by assistant capabilities, tools, service, and provider codecs
- `pet-assistant-host.ts` / `pet-assistant-service.ts`: Host-owned provider-neutral assistant lifecycle, per-turn prompt composition, authoritative structured tool-outcome recording (preserving natural model prose), and generation-pinned capability routing
- `pet-assistant-memory.ts`: Electron-/filesystem-free completed-turn memory owner with bounded active context, archive deduplication/context selection, canonical terminal-text appends, and archive list/delete/clear delegation
- `pet-assistant-archive.ts`: Host-owned local terminal-text archive with atomic writes, retention/quarantine, and bounded prompt-window support
- `pet-assistant-history-ipc.ts`: Pure narrow history list/delete/clear handler helpers, including startup and identifier validation
- `pet-assistant-conversation.ts`: Host-owned current-session presentation projection, stable typed-chat controller, cancellation seam, and normalized voice-transcript seam
- `pet-assistant-personality.ts`: Pure personality defaults, bounds, patch validation, and safe deterministic serialization
- `pet-assistant-feedback.ts`: Reducer mapping assistant activity and terminal events to pet reactions, suppressing duplicate text during expanded chat while preserving sprite activity/reaction animations
- `team-service.ts` / `team-pack-applier.ts`: Teams enrollment preview lifecycle, authoritative identity/expiry snapshots, serialized enrollment/sync/leave operations, and preview-change subscriptions; `team-pack-applier.ts` owns artifact staging, activation rollback, and local team cleanup
- `manager-check-in-service.ts`: Bundled weekly Manager Check-ins lifecycle; synchronizes organization settings/history, computes local-week due state, presents a history-free pet snapshot, owns explicit submission and idempotent retry behavior, and keeps pause state device-private
- `manager-check-in-state.ts`: Atomic local Manager Check-ins state with bounded history, pending client-generated submission identity, local-week offer/submission markers, and scheduled-offer pause
- `creators/creator-request.ts` / `creators/creator-request-contract.ts`: an idea from a creator, artist or brand, checked and posted to the openpets.dev creator form endpoint for review
- `support/support-contract.ts`: the conversation with the OpenPets team as main and renderer share it: parsing, message limits, and the details line that goes with a message
- `team-access-request.ts` / `team-access-request-contract.ts`: a company's request for OpenPets Teams, checked and posted to the openpets.dev form endpoint; the pure contract also gives the Control Center form its choices and limits
- `team-api-client.ts` / `manager-check-in-contract.ts`: Teams enrollment, Team Pack, and Manager Check-ins API adapter; `manager-check-in-contract.ts` owns pure Manager Check-ins types, recurrence/feeling validators, and submission/sync response contracts
- `atomic-json-store.ts`: Shared atomic filesystem primitive (`writeAtomicBytes`, `writeAtomicJson`, `readBoundedFile`, `readBoundedJson`, `createAtomicJsonStore`) with unique temp filenames, `0o600` default mode, symlink/`O_NOFOLLOW` + `fstat` dev/ino verification, bounded reads, orphan temp cleanup, and Windows `EPERM`/`EBUSY` rename retries.
- `site-request.ts`: Posts a form to openpets.dev, marked as sent from the app, and says whether trying again can help. Used by Teams access and creator requests.
- `bounded-http.ts`: Shared host HTTP client (`fetchBoundedResponse`, `fetchBoundedBytes`, `fetchBoundedText`, `fetchBoundedJson`, `redactHttpErrorText`) enforcing wall-clock `timeoutMs`, optional sliding `stallTimeoutMs`, streaming `maxBytes` caps, `redirect: "error"` and `credentials: "omit"` defaults, and redacted error messages.
- `lifecycle-registry.ts`: Owner-scoped `LifecycleScope` registry tracking intervals (`.unref()` by default), timeouts, OS listeners, and custom disposers with reverse LIFO fault-isolated teardown.
- `global-shortcut-service.ts`: Unified Electron global shortcut manager (`GlobalShortcutService`, `GlobalShortcutManager`) owning `voiceAssistant`, `chat`, and `petToggle` accelerators, canonical validation, conflict rollback, and `shutdownAllGlobalShortcuts()` on quit.
- `window-factory-core.ts` / `window-factory.ts`: Hardened `BrowserWindow` factory (`createHardenedBrowserWindow`, `createHardenedWindowWithCtor`) enforcing `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`, default-deny navigation/redirect/popup handlers, and crash/unresponsive logging across all host windows.
- `html-document.ts`: Pure Electron-/Node-free HTML document and SVG hygiene helpers (`escapeHtml`, `sanitizeSvgText`, `serializeJsonForHtmlScript`, `buildHtmlDocument`, `buildHtmlDataUrl`) enforcing non-empty CSP metadata across internal host pages.
- `logger.ts`: Structured logging with scopes (app, ipc, lease, pet.default, pet.agent, pet.window, state, tray, ui, voice, provider), redaction, ordered writes with a bounded queue, async runtime log rotation, shutdown drain, encapsulated `LoggerState`, and `resetLoggerForTesting()`
- `bundled-plugins.ts`: Canonical official plugin IDs shared by plugin seeding and packaged-output validation (used by `checks/packaging-contract.ts`)

**UI & IPC Contracts**:
- `control-center-ipc-contract.ts`: Pure zero-Electron/zero-Node contract mapping every active Control Center `ipcMain.handle` invoke channel (`ControlCenterInvokeMap`) and push event (`ControlCenterEventMap`), deriving `ControlCenterApi` shared across main, preload, and renderer
- `control-center-ipc-registrar.ts`: Centralized `createTypedControlCenterRegistrar` enforcing sender authorization before dispatching typed handlers
- `src/preload/control-center-preload.ts`: Typed Electron preload script exposing `window.openPetsControlCenter` backed by `ControlCenterApi` (built to `dist/preloads/control-center-preload.cjs`); companion preload entries in `src/preload/` (`plugin-sdk-preload.ts`, `panel-preload.ts`, `pet-fetch-ball-preload.ts`, `plugin-command-form-preload.ts`, `voice-realtime-preload.ts`, `plugin-delivery-preload.ts`) compile to self-contained `dist/preloads/*.cjs` bundles
- `control-center-companions-ipc.ts`: Authorized companion snapshots/mutations with async pre-primary-switch cancellation and canonical boundary validation.
- `pets/custom-scenes.ts` / `pets/custom-scene-contract.ts` / `control-center-custom-scenes-ipc.ts`: The user's own background images: bounded WebP files in the V5 domain's `scenes/` folder, their shared id/limit/URL contract, and narrow list/add/remove IPC.
- `tray.ts`: Tray icon (nativeImage), context menu builder, update status integration, route-targeted Control Center entries, logs folder
- `external-url-opener.ts`: Shared ordinary external-browser opener; uses Linux `xdg-open` with `GDK_BACKEND` removed from a copied environment, force-terminates only the owned launcher after a 10-second timeout, and preserves caller URL policy
- `external-url-opener-core.ts`: Electron-free platform/environment policy for external-browser opening; bounds launcher wait, avoids ambiguous-success fallback on timeout, and retains shell fallback for ordinary launcher errors
  - `windows.ts`: Control Center BrowserWindow factory, IPC handler registration, route targeting, companion/plugin/integration/pet/settings/app-launcher UI endpoints, atomic provider configuration saves, and scoped internal protocols
  - `control-center-route.ts`: Canonical `ControlCenterRoute` and typed startup-target validation shared by window routing and the unpackaged development startup route
- `control-center-plugin-ipc.ts`: Injected fixed Control Center plugin IPC registrations, sender authorization, boundary validation, PluginService delegation, catalog refresh normalization, inspector access, and picker diagnostics
- `control-center-agent-setup-ipc.ts`: Injected fixed Control Center agent-setup IPC registrations, sender authorization, action validation, and agent-setup delegation
- `control-center-remote-ipc.ts`: Injected fixed Control Center remote-control IPC registrations, sender authorization, request validation, snapshot composition, and RemoteControlService delegation
- `control-center-whats-new-ipc.ts`: Injected Electron-free Control Center What's new IPC registrations: pending entries for the running version, mark seen, and opening only changelog-declared links by id
- `control-center-feedback-ipc.ts`: Injected Control Center Feedback IPC registrations (`openpets:feedback-*`) owning anonymous `deviceId` lookup, locally saved `feedbackDisplayName`, and main-assembled allowlisted bug diagnostics
- `control-center-support-ipc.ts`: Help & support IPC (`openpets:support-*`) for the signed-in account through `studio/studio-client.ts`; adds the app and system version and never logs message text
- `feedback-contract.ts`: Pure Feedback & Requests domain types, bounds, diagnostics allowlist, and strict response parsers
- `feedback-client.ts`: Bounded main-process HTTPS client for `studio-api.openpets.dev` (`/api/feedback/*`) with `X-OpenPets-Device` forwarding, timeouts, byte caps, and error classification
- `control-center-feed-ipc.ts` / `control-center-feed-helpers.ts`: Authorized Control Center Community Hub & Studio Auth IPC (`openpets:studio-*`, `openpets:feed-*`) owning staged image upload handles (bounded regular-file reads + magic-byte checks; `control-center-feed-helpers.ts`), challenge entry/photo endpoints, creator profile/preferences/cover endpoints, notification endpoints, origin-locked community pet ZIP installs, canonical share links, and PKCE desktop OAuth handoff completion
- `control-center-studio-clips-ipc.ts`: Adding, redoing, choosing a version of and removing the clips of Motion and Pixel Studio pets (`openpets:studio-clip-*`); the kinds and clips are read by `studio/studio-clips-contract.ts`
- `control-center-studio-ipc.ts`: Authorized Control Center Credits, Stripe Checkout (`https://checkout.stripe.com/` host guard + `sessionGeneration`-guarded confirmation), Motion `credit_unlock` purchase, bounded 3-photo staging (with failed-pick rollback), Studio project CRUD, look and animation redos, versions and edited frames of an animation, name and description edits, and trusted-origin 1-click desktop install
- `studio-billing-link-protocol.ts`: Pure parser for `openpets://studio-billing?status=success&session_id=cs_...` and `?status=cancelled` deep links
- `studio-billing-contract.ts`: Pure billing, credit balance/costs, Motion `credit_unlock` purchase, slim Studio Project types/parsers, and `isValidStripeCheckoutUrl()` guard
- `earn-contract.ts`: free credits as main and renderer share them: what the account earned, what each way pays, and reading an invite link or code
- `studio-contract.ts` / `studio-contract-types.ts`: Pure Studio Community Hub, Challenges, Entries, Creator Profiles, Keepsakes, Notifications, Pet Choice, Comments, `claimedReasons`, `insufficient_credits` (`402`), and Auth contract types (`studio-contract-types.ts`), strict runtime parsers, Studio origin-pinned `/api/` media URL validation, and canonical `openpets.dev` share-link builders
- `studio-auth-link-protocol.ts`: Pure parser for `openpets://studio-auth?code=...&nonce=...` deep links
- `studio-session.ts`: Encrypted OS-keychain (`safeStorage`) Studio bearer token store (`openpets-studio-session.bin`), token-matched invalidation/updates (incl. mid-session `@username` rebind), and 10-minute PKCE verifier/nonce state
- `profile-cover-templates.ts`: Ids of the profile covers bundled in `assets/profile-covers/`, shared by the picker and the IPC handler that uploads them
- `studio-client.ts`: Bounded main-process HTTPS client for `studio-api.openpets.dev` social/challenge/profile/notification/auth/upload/motion-unlock endpoints with aborted stalled-stream cancellation, response byte caps, and structured error classification
- `community-gallery.ts`: Every pet shared in the Studio Community, newest first, for Get pets (`openpets:feed-list-community-pets`): reads all `/api/community` pages, caches for 5 minutes and keeps the last good list while Studio is unreachable
- `motion-unlocks-service.ts`: Single desktop coordinator for Motion pet and outfit rarity/unlock state — startup warmup, local Fetch progress tracking, account-isolated offline provenance records (`app-state.ts`), generation-guarded Studio unlock refresh and concurrent drop claims, install gating, wardrobe outfit unlock lookups, companion celebration triggers, and change notifications
- `feed-timeline.ts`: Pure Community stream composer: community items, the newest Pet Vote result and photo-prize pet, and `limited_claim` Motion drops, newest first. Also picks the open vote round and featured challenge, and orders ballot candidates.
- `whats-new.ts`: Pure release changelog (`whatsNewEntries`) and selection rules: pending entries between the last seen and running version, fresh-install seen default, non-regressing mark seen, `OPENPETS_WHATS_NEW_PREVIEW` override
- `announcements-contract.ts`: Versioned v2 remote feed, category, media (`image`, `video`, `gallery`), deep-link action, locale, and Control Center snapshot types (`modal`, `banner`, `feed`, `unreadIds`).
- `announcements-core.ts`: Dependency-light v2 feed validation (per-item resilient, HTTPS-only URLs, no artificial text/count caps), locale resolution (including media alts), active/version/platform-compatible priority selection, and pinned-first chronological feed sorting.
- `announcements-service.ts`: Main-process `announcements/v2.json` cache (with manual `refreshNow`), independent modal/banner/feed selection, persistent dismissals + `seenFeedIds` unread tracking, and development-only built-in or local-file preview.
- `control-center-announcements-ipc.ts`: Authorized Control Center feed/campaign snapshots, manual refresh, targeted modal/banner dismissal, `markFeedSeen`, and host-owned primary/secondary external CTA opening.
- `update-contract.ts`: Pure remote `updates/v1.json` release manifest validation, platform download selection, effective urgency targeting, and snooze/skip state application.
- `update-checker.ts`: Release-manifest retrieval, dev preview, and Control Center/tray projection of the coordinated app lane with version-scoped actions and atomic notification preferences.
- `notification-feed.ts`: Shared JSON transport for announcement and update feeds, including GitHub fallback, with required `maxBytes` cap, redirect policy (`"error"` default or explicit validated opt-in), `credentials: "omit"`, wall-clock deadline, and response cancellation via `bounded-http.ts`.
- `control-center-updates-ipc.ts`: Authorized Control Center update status, manual check, release/notes opening, snooze, and skip IPC handlers.
- `control-center-plugin-ipc.ts`: Validated plugin actions and inspected plugin ID; `windows.ts` clears the inspector on document replacement, renderer loss, or window close.
- `control-center-pet-management-ipc.ts`: Injected Electron-free Control Center pet/catalog management IPC registrations, state/layout snapshots, installation/import mutations, pool ordering, and position reset
- `control-center-app-launcher-ipc.ts`: Authorized launcher management IPC and native picker delegation without exposing target paths.
- `app-launcher-service.ts` / `app-launcher-platform.ts`: Main-process-owned local launcher records, availability, platform target validation, and shell-free startup.
- `app-launcher-runtime.ts`: Local launcher persistence, native file picker, OS icon lookup, and detached process startup.
- `preference-patch.ts`: Pure validation of Control Center preference patches (`validatePreferencePatch`/`PreferencePatch`) for the `update-preferences` IPC path, including waiting animation duration, idle cursor gaze, cartoon effects, `petCrossDisplayEnabled`, and Pet Assistant personality fields; consumed by `windows.ts`
- `assets.ts`: Tray icon loading with generated fallback
- `display.ts`: Screen geometry helpers, pet window positioning, a free spot for a new pet
- `pet-window-shape.ts`: Shared pet hit-padding, pinned-HUD lift, speech-bubble size limits and capped scale geometry plus pure Linux pet hit-shape calculation, including input masks for the compact carrier and the bottom-anchored expanded attached chat panel
- `default-pet-chat.ts`: Window-bound persistent carrier surfaces and selected-carrier chat coordinator, handling independent session geometry, selected-only conversation/Talk IPC and subscriptions, check-in state, and panel height synchronization.
- `default-pet-chat-geometry.ts`: Bijective coordinate mappings and anchor-preserving window bounds for collapsed, expanded-chat (420x640), and pet-scale-derived session carrier states, plus bottom-relative panel positioning and session orb/window sizing calculations
- `pet-session-overlay.ts`: Practice session overlay coordinator for the `ui:session` plugin surface — captures the admitted window and carrier surface for the single active session, renderer authorization and lifecycle, without activating the window.
- `session-media-cache.ts`: Host-owned cache for player-session media — downloads each approved-host https segment once via `safeHttpFetchBytes`, keeps it under userData (LRU cap), and serves it on the privileged `openpets-session-media:` scheme
- `session-icons.ts`: Stroke-only SVG paths for the allowlisted session icon names, shared by the Info window and (via the coordinator's renderer payload) the pet overlay's practice picker and grounding senses
- `pet-session-info-window.ts`: Host-rendered, script-free session Info window (async SVG-sanitized logo header, mechanism/science cards with allowlisted study links, checklists, citations, disclaimer, site attribution) built via `buildHtmlDocument` from the validated descriptor
- `plugin-session-descriptor.ts` / `plugin-session-descriptor-types.ts`: Pure validation (`plugin-session-descriptor.ts`) and dependency-free type/icon contracts (`plugin-session-descriptor-types.ts`) for the practice session overlay descriptor union (breathing patterns/phases vs PMR 10s tense/release steps and cues vs self-paced grounding senses with items, practice-switching options, Info content with sections/items/cards, https-only links, manifest logo ref)
- `window-tracker-latch.ts`: Re-entrancy latch helper (`createLatchedTick`) that prevents overlapping async ticks from stacking; used by the window-tracking poller
- `renderer/`: Vite React/Tailwind Control Center shell for Pets (home), Assistant, Integrations, Plugins, and Settings.

**Pets**:
- `local-ipc-transport.ts`: Single-request socket framing with separate bounded read-idle and in-flight processing deadlines and close-time timer cleanup.
- `pet-window.ts`: Pet-window factory and public re-export facade: primary and secondary persistent companions share an explicit-content document path and window-local surface geometry; temporary ephemeral windows retain their separate presentation. Delegates state/media/body/loader/Linux shape to:
  - `pet-window-registry.ts`: Single `WeakMap<BrowserWindow, PetWindowRecord>` window state store, surface/menu ports, and Wayland/layer-shell predicates.
  - `pet-window-shape-linux.ts`: Pinned HUD layout, sign area, and bubble/chat position listeners and shared Linux `setShape` DIP-to-physical scaling.
  - `pet-window-media.ts`: Reaction/sprite overrides, per-window scale overrides, WebAudio playback, and TTS speech.
  - `pet-window-body-bridge.ts`: Body state/visibility bridge, companion presentation engine adapter, finite/fetch actions, and wardrobe snapshot coordination.
  - `pet-window-loader.ts`: Document sequence allocation, per-window HTML storage, focus policy, and persistent/explicit content loading.
- `pet-activities.ts`: Native activity runtime adapter: exact rendered-outfit carrier registration, raw busy/interruption signals, outfit-specific validated assets and previews, saved logical opt-ins, Control Center snapshots, and dedicated generation-guarded playback IPC.
- `pet-activity-service.ts` / `pet-activity-policy.ts`: Artwork-neutral logical activity reservations, the single owner of trick and idle-variation waits, which count quiet time only and pause (never restart) on interruption, paced by the `petLiveliness` table `idlePacing`; first-frame history, per-pet cooldowns, cancellation/watchdog policy and injectable time/random.
- `pet-activity-contract.ts`: Format-discriminated play/cancel/variation commands and activity-only results; Motion targets include epoch, immutable snapshot, presentation and outfit identities.
- `pet-animation-catalog.ts` / `pet-animation-catalog-types.ts`: Pure description of everything an installed pet can show in one outfit (idle variants, movement, core actions, companion states, tricks, fetch), including subjects without artwork, for the Control Center pet page; served by `openpets:get-pet-animations`, with clip bytes for speed-aware previews served by `openpets:get-pet-animation-clip`.
- `pet-motion-activity-assets.ts`: Exact committed-outfit activity options, verified finite duration and static first-phase previews from retained immutable Motion snapshots.
- `pet-activity-asset-cache.ts`: Snapshot-only outfit-specific asset validation cache, keyed by activity and outfit with filesystem freshness checks and bounded installed-pet ownership.
- `../preload/pet/pet-activity-player.ts`: Dedicated finite rectangular-strip preload player, with image-load/completion generations, cleanup, baseline/scale preservation, and isolation from plugin overrides.
- `pet-body-contract.ts` / `pet-body-state.ts`: Clone-safe semantic body snapshots and results, window-local raw context/event identity independent of bubble expiration, and validated playback commitment.
- `pet-window-body-cleanup.ts`: Captured-WebContents teardown for the per-window body bridge, listener/state removal and unconditional snapshot release without destroyed-window getters.
- `pet-wardrobe-types.ts` / `pet-wardrobe-render-state.ts`: Canonical clone-safe wardrobe snapshots and pure per-window requested/committed outfit projections with narrow change notifications.
- `pet-window-document.ts` / `pet-motion-render.ts`: Shared pet document/CSP envelope and focused Motion appearance markup adapter; window-local presentation generations remain outside rendering composition.
- `pet-window-document-storage.ts`: Per-carrier document file ownership, stable for reloads and disposed after window teardown; serialized writes and generation checks remain in `pet-window.ts`.
- `pet-motion-layout.ts`: Pure foot-anchored containment and CSS variables shared by initial Motion presentation, remembered scale overrides and committed native input geometry; fits logical display bounds without resizing source artwork.
- `pet-motion-snapshot.ts`: Installed-revision header/timing validation and immutable hard-linked (copy-fallback) clip/ball snapshots under the existing install lock, per-window pending/current ownership, byte authorization, and cleanup.
- `../preload/pet/pet-body-coordinator.ts` / `pet-body-coordinator-types.ts`: Arbitrates renderer body playback for direct manipulation, plugin overrides, events, activities and context. Owns phase completion, event settlement, non-repeating one-pass idle variations returning to base idle, the natural pace of breathing and sleeping loops, the quiet rests between passes of a held pose, and the authored wake-up when resting returns to idle.
- `../preload/pet/pet-facing.ts`: Turns pixel pets, which are drawn looking left, towards the middle of the screen; clips with a left and a right version are left alone.
- `../preload/pet/pet-motion-player.ts`: Named animated WebP clip decoding and canvas playback with native durations, authored clip pace and the user Motion speed multiplier (`setSpeed`, read from the document's `data-motion-speed`, which a playback's own `pace` replaces; `clipDurationMs` for coordinator deadline checks), first-frame commitment, current-frame alpha testing, pause, the shared accepted clip-byte ceiling, a separate bounded encoded cache and decoder/frame cleanup.
- `pet-activities-types.ts` / `control-center-pet-activities-ipc.ts`: Clone-safe activity UI snapshot and authorized narrow get/enable/play IPC contracts.
- `pet-window-styles.ts`: Pet-window CSS variable injection and sprite/gaze rule generation, loading static stylesheets from `assets/pet-window.css`, `assets/pet-session-overlay.css`, `assets/pet-bubble.css`, and `assets/pet-bubble-fonts.css` with absolute font URLs (inlined in `<style>`); V2 idle keeps its animated row-zero loop outside an active glance, and paused V2 idle holds the static neutral cell.
- `../preload/pet/pet-content-stage.ts`: Pet-preload DOM stage replacement (bubbles already on screen, matched by token, skip their entrance animation), live pinned-HUD height measurement (`ResizeObserver` → `--pinned-hud-lift` and Motion `hitboxBottomInset`), and renderer-side retention/application of the host-owned scale override; Motion stages use their own serialized layout input and shared fitted CSS variables rather than a raw sprite transform.
- `x11-pet-window-state.ts`: X11 client adapter that subscribes to StructureNotify before show, waits for matching MapNotify, sends post-map EWMH state additions, and observes `_NET_WM_STATE` until standard exclusion atoms and the KDE switcher atom when advertised by root `_NET_SUPPORTED` are present
- `x11-pet-window-state-core.ts`: Electron-free EWMH atom/property helpers for merging existing state and checking required atoms
- `pet-window-x11-map-core.ts`: Electron-free matching/cancellation state for the target window's MapNotify transition
- `pet-window-show-coordinator.ts`: Generation-based readiness gate that prevents stale asynchronous completion from showing a pet after a later hide
- `pet-window-interaction.ts`: Per-window interaction controller owning mouse passthrough, drag and renderer lifecycle IPC, recovery/watchdog timers, dragging state, and process-wide speech-completion subscriptions
- `wayland-layer-backend.ts`: Electron adapter that owns the native helper process/socket, reconnect generations, timers, frame scheduling, `NativeImage` conversion, renderer pointer replay, drag/menu behavior, and patched pet-window methods
- `wayland-layer-protocol.ts`: Electron-free layer-shell wire encoders, incremental helper-message decoder, transparent BGRA cropping, and pointer button/coordinate mapping
- `pet-arrival.ts`: Wraps the installs a user asks for in the app; a pet they did not have yet is shown beside the others and waves, one they had keeps its visibility
- `pet-click-greeting.ts`: Built-in click response — one cooldown-limited `greet` through the companion presentation engine.
- `pet-petting-response.ts`: Built-in rub response — one preemptible `petted` at a time while the rubbing lasts.
- `pet-auto-sleep.ts`: Injected-clock controller that holds `resting` on every free companion after 10 idle minutes and releases it when the user is back; carriers supply their own `sleeper` port.
- `agent-attention-core.ts`: Pure per-carrier record of whether agents are working or need the user, including staleness and "the user has seen it" rules.
- `pet-care-hearts.ts`: Adds hearts to the `eat` / `petted` actions plugins perform.
- `../preload/pet/pet-overlay-placement.ts`: Rests the speech bubble, compact composer, chat panel, and check-in card right above the pet's head while one shows, and reports the position for the Linux input shape. Pure collaborators: `pet-head-anchor.ts` (head position from the current frame) and `pet-head-line.ts` (when a moving head moves what sits on it).
- `../preload/pet/pet-feelings.ts`: Owns the sign layer above the pet: standing sign, hearts, Classic closed eyes, timers, and the area signs draw in. Pure collaborators: `pet-sign-selection.ts` (which sign), `pet-sign-motion.ts` (keyframes), `pet-rub-gesture.ts` (rubbing versus crossing), `pet-head-anchor.ts` (head position from the current frame), `classic-sleep-face.ts` (blink frame of a Classic sheet).
- `menu-icons.ts`: Cached 16×16 @2x monochrome Tabler stroke and SVG data-URL color-emoji `NativeImage` renderer (using `sharp`, with macOS template-image tinting for monochrome icons) for native Electron context menus.
- `pet-window-context-menu.ts` / `pet-command-form-window.ts`: Native/layer-shell pet context-menu lifecycle (`pet-window-context-menu.ts`) and hardened command-form window (`pet-command-form-window.ts`, deriving authenticated IPC channels from `src/preload/plugin-command-form-channels.ts` and `dist/preloads/plugin-command-form-preload.cjs`) serving persistent companions with companion-first grouping (`Play fetch` + `Tricks ▸`, look & behavior, enabled plugins with per-plugin color emoji icons + `App launcher ▸`, and customize/Control Center/hide actions) while keeping temporary agent windows minimal
- `pet-window-gaze.ts`: Shared preference-gated, movement-driven V2 idle cursor-glance controller; active glances select static gaze cells while expiration, dead-zone, and disable reset the sprite to animated idle, including custom manifest gaze-anchor geometry and flipped gaze IPC updates
- `default-pet-chat.ts`: Host-side in-pet chat and Manager Check-in coordinator managing expanded/collapsed carrier states, IPC authorization, conversation transcript streams, Talk subscriptions, and the private check-in card lifecycle
- `pet-transient-duration.ts`: Pure display duration for transient bubbles/reactions: reading time from message length, scaled by the speech bubble duration preference; explicit caller and media durations unchanged
- `pet-transient-presentation.ts`: Reusable per-pet owner for transient display/badge state, transition-unique opaque render-composition tokens, independent display/badge timer guards, timer cleanup, and deterministic transition callbacks; default/agent controllers retain window/voice/lease role ownership
- `pet-display-coordinator.ts`: Electron-free display/power listener lifecycle, independent topology debounce lanes, cache invalidation, ordered reclamp fanout, and resume recovery
- `companion-carriers.ts` / `companion-carrier.ts` / `companion-movement.ts` / `companion-presentation-bridge.ts`: Unified persistent companion carrier pool and primary/secondary visibility, position persistence, reclamping, bubble/transient display, and private Manager Check-in offer presentation (replacing the former separate `default-pet-controller.ts` and `pinned-pet-controller.ts` facades).
- `catalog.ts` / `catalog-remote.ts`: V3-only remote pet catalog and optional Motion catalog loader (`catalog.v2.fixture.json` fallback strictly gated behind `OPENPETS_ALLOW_CATALOG_FIXTURE=1`).
- `agent-pet-controller.ts`: Lease-triggered pet windows, dismissal tracking, transient displays, status badges, logging
- `pet-fullscreen-hiding.ts`: Makes every pet window transparent and click-through while `window-tracker.ts` reports another app fullscreen (macOS only); unknown observations keep the current state for up to 3 s, pointer handling is restored on return, and visibility owners are untouched.
- `macos-desktop-windows.ts`: Reads on-screen Finder desktop windows from the CoreGraphics window list via `osascript` (no permission prompt); `window-tracker.ts` uses their absence on a display as evidence of a fullscreen Space.
- `pet-motion-engine.ts`: Single autonomous position writer for finite movement, follow, physics and per-companion roaming, which named holds (sleeping, a trick) keep in place. Companion registrations keep the motion handle separate from the package ID used for terminal confinement. Native play reservations outrank ordinary movement, fullscreen status gates automatic work, and intended window dimensions come from the geometry owner.
- `built-in-pet-installation.ts`: Checks the installed Motion Hoodie Cat manifest, thumbnail, balls, and clips against `assets/built-in-pet/`. Both bundled outfits bind eating, petting, dangling, resting, speaking, and fetch. The installer repairs missing or changed files through the existing install transaction before carriers start.
- `plugin-companion-target.ts`: Resolves eligible companion identities for plugin management and committed, visible surfaces for presentation. Presentation prefers the pet whose menu invoked the plugin, then any explicit assignment, then the primary companion, then any other visible companion — never revealing hidden pets.
- `pet-fetch-playback.ts`: Snapshot-pinned user-play stage adapter over the existing body arbiter, actual first-frame/completion receipts and measured/flipped contact geometry.
- `pet-walk.ts`: Pure plan that fits a fetch run or a stroll to the steps of its walking animation (turn, whole strides, turn back).
- `pet-stroll.ts`: Starts the walking animation of a Wander around stroll and tells the motion engine when the window may glide.
- `pet-fetch-session.ts`: Ball gesture/flight and repeatable fetch-round orchestration through injected movement, body playback and ball resources.
- `pet-fetch.ts`: One captured companion game, admission, replacement, fullscreen cancellation and shutdown.
- `pet-fetch-ball-window.ts`: Inactive ball window, sender-bound input (`dist/preloads/pet-fetch-ball-preload.cjs`) and temporary document lifecycle; `pet-fetch-ball-document.ts` owns its visual document.
- `pet-throw-core.ts` / `pet-throw.ts`: Ball-like throw after a drag release — pure velocity tracking and bounce/gravity stepping, plus the shared-timer adapter
- `built-in-pet.ts`: The protected built-in pet identity (`hoodie-cat-motion`), its bundled asset folder and the reserved v4 id `builtin` that app-state migrates.
- `reaction-messages.ts`: Message pools for each reaction type
- `@open-pets/pet-format/animation`: Shared reaction-to-animation mapping, configurable overrides, sprite state definitions, and waiting-duration tables.
- `i18n/`: Host message catalogs and localized reaction pools; see [i18n/codemap.md](i18n/codemap.md)

**IPC**:
- `local-ipc.ts`: net.Server implementation, socket transport facade, discovery file management, network security (loopback/private address filtering), logging, and request-handler/confinement composition
- `local-ipc-request-handler.ts`: Electron-free injected local IPC parsing, validation, request routing, side-effect ordering, and protocol response handling
- `local-ipc-management.ts` / `local-ipc-management-shared.ts` / `local-ipc-pets.ts` / `local-ipc-plugins.ts` / `local-ipc-providers.ts`: Local-only management IPC facade (`guide`, `context`, `diagnostics`, `settings.*`) composing focused handlers for pets/companions (`local-ipc-pets.ts`), plugins (`local-ipc-plugins.ts`), providers (`local-ipc-providers.ts`), shared target/mutation helpers (`local-ipc-management-shared.ts`), and what agents need to copy a 3D pet (`local-ipc-pet-3d-facts.ts`)
- `local-ipc-confinement.ts`: Electron-free module-lifetime coordination between explicit leases, terminal tracking, confinement state updates, and tracker cancellation
- `local-ipc-protocol.ts`: Protocol constants, request/response types, validation functions
- `local-ipc-paths.ts` / `platform/runtime-paths.ts`: Platform-specific socket paths and discovery file locations, backed by shared XDG/private runtime directory helpers in `platform/runtime-paths.ts`
- `preferences-coordinator.ts`: Single owner of desktop preference and unified settings mutations (shared by Control Center IPC and local management IPC) with refresh broadcasts

**Capture (dev only)**:
- `capture-session.ts`: Dev-only screenshot session driven by `scripts/capture.mjs` via `OPENPETS_CAPTURE_SESSION_DIR` (ignored when packaged): isolated userData + sRGB color profile before app ready, a private Unix control socket separate from local IPC, plugin-command/say/react/quit handlers, chat panel/send/clear and Chat/Talk button handlers, provider listing and first-profile auto-selection, Teams enroll/approve/sync against a local Teams API, default-pet selection, check-in card opening, Control Center opening/sizing, selector-based UI click/type for staged states, and pet- or Control Center-window `capturePage()` shots written as trimmed PNGs (see `docs/screenshots.md`)
- `capture-image-core.ts`: Pure alpha-bounds detection and even-padding re-framing for capture bitmaps
- `lease-manager.ts`: Lease lifecycle (acquire, heartbeat, release, cleanup), target resolution

**Installation**:
- `pet-installation.ts`: ZIP download (inactivity stall timeout + overall ceiling and throttled progress broadcasting via `setPetInstallProgressHandler`), yauzl extraction with safety limits, pet validation; catalog installs prefer an entry's `wardrobeZip`, and `installPetWardrobe` swaps an installed catalog pet to its wardrobe package ("Get/Update outfits")
- `pet-install-link-protocol.ts`: Electron-free parser/validator for `openpets://install` website links
- `pet-install-link-handler.ts`: Confirm → download → shared ZIP install → feedback flow for install links; Electron dialogs/windows injected by `main.ts`
- `pet-install-transaction-protocol.ts`: Electron-free stable pet-install journal/schema, managed naming, topology classifiers, and recovery decision policy
- `pet-install-transaction.ts`: Electron-free staged pet commit filesystem/side-effect orchestrator, canonical root/journal validation, per-ID lock, rollback execution, bounded cleanup warnings, and idempotent startup recovery
- `pet-paths.ts`: Safe path resolution for pet directories
- `pet-atlas-validation.ts`: Sharp decoder adapter for shared package atlas and activity validation.
- `@open-pets/pet-format/activities` and `/wardrobe`: Pure activity metadata and wardrobe/schedule contracts shared with other hosts.
- `pet-wardrobe.ts`: Wardrobe owner — render-time outfit resolution for every pet window role (with locked-outfit fallback to `default`), minute-aligned schedule timer that re-renders pets whose scheduled outfit changed, Control Center wardrobe snapshot enriched with Motion outfit rarity/unlock metadata, the requested outfit id for My pets cards, and validated preference updates (rejecting manual equip or newly scheduled locked outfits)
- `pet-window-refresh.ts`: Acyclic `PetRefreshRegistry` (`registerPetRefresher` / `refreshPetWindowsForPetId` / `refreshAllPetWindows`) invoked for per-pet presentation changes (flip, outfit, bubble look) or global changes (speech bubble style, motion speed, scale); controllers register at startup in `main.ts`.
- `codex-pets.ts`: Import from `~/.codex/pets/` with validation
- `codex-pets-core.ts`: Desktop gaze geometry and Codex enumeration limits; metadata, layout, and atlas policy belong to `@open-pets/pet-format`.
- `codex-pet-migration.ts`: Idempotent startup repair for legacy Codex V2 imports gated by canonical source, exact local atlas validation, and byte hash equality
- `installed-pet-layout.ts`: Bounded installed-manifest reader shared by pet windows and Control Center sprite previews, preserving metadata such as gaze anchors; resolves and validates manifest-selected atlas bytes/MIME (base or one declared outfit) and manifest-declared Motion clips (animated WebP or first-frame PNG poster) for image protocols
- `catalog-remote.ts`: Shared V3 client adapter, Motion catalog v1 fetch/compat adapter, V3-to-V2 conversion, and V2 fallback cache
- `catalog.ts`: Public catalog façade with V3 pagination/search composition, optional Motion catalog v1 loading (also included in `openFreshCatalogV3LookupSession()` for auto-updates), V3-only curated visibility, all-pet V2/fixture fallback, lookup (rejecting pets whose `minOpenPetsVersion` is newer than the app; Classic ones are marked `requiresOpenPetsVersion` for the UI, Motion ones are left out of the list), and V1/V2 sprite metadata conversion
- `pet-rating-contract.ts`: Pure shared contract for 1–5 paw ratings, card visibility threshold, and Bayesian rating score
- `pet-insights-snapshot.ts`: Types of the public pet numbers, the catalog-or-Studio rating target, and applying a new rating to a snapshot; shared with the renderer
- `pet-catalog-insights.ts`: Cached public stats client (`/api/insights/summary?period=all`), deduplicated best-effort view recording (`/api/insights/views`), device-keyed hearts (`/device-heart`) and paw ratings for catalog and Studio pets (`/device-rating`), and catalog slug extraction
- `@open-pets/pet-format/catalog-validation`: Shared catalog validation (v2, v3, and Motion v1) and compat adapters, imported directly by desktop catalog consumers
- `@open-pets/pet-format/node/archive` and `/node/paths`: ZIP extraction and entry path validation for root or single-wrapper pet packages.

**Plugins**:
- `plugin-manifest.ts` / `plugin-manifest-types.ts`: Manifest V1/V2/V3 schema/types (`plugin-manifest-types.ts`) and validation for declarative and JavaScript runtimes, permissions (`timer`/`schedule`, `pet:*`, `pets:*`, `audio`, `events`, `ui:*`, `notify`, `bus`, `ai`, `secrets`, `voice:*`, `auth`, `files`, `system:*`, `clipboard`, `network:*`), config schema, timer triggers, assets, panels, entry files, and pet actions.
- `plugin-manifest-reader.ts`: Safe manifest reader with realpath/allowed-root checks, root filename enforcement, size limit, and expected id/version matching.
- `plugin-config.ts`: Config defaulting, replacement validation, and runtime resolution for string/number config references.
- `plugin-state.ts`: Persistent plugin state store (`openpets-plugin-state.json`) with atomic temp+rename writes, normalized records, approved permissions, config, source, and broken reason.
- `plugin-runtime.ts`: Runtime that compiles enabled declarative timer triggers, starts/stops JavaScript plugin hosts, verifies approved permissions, exposes public command/status state, validates actions, schedules cancellable timers, and marks broken plugins on validation/action failure.
- `plugin-pet-api.ts`: Narrow adapter from plugin actions to default pet external `say`/`react` controller calls.
- `plugin-service.ts`: Application-facing plugin orchestrator for safe snapshots, enable/disable, config save, command execution, reload, catalog install/update, local load, uninstall, permission prompts, compatibility checks, JavaScript host/SDK bridge integration, and runtime reloads; delegates to `plugin-service-helpers.ts`, `plugin-bundled-seeder.ts`, `plugin-catalog-updater.ts`, `plugin-local-installer.ts`, with Electron dialogs injected from `plugin-dialogs.ts`.
- `plugin-service-helpers.ts`: Electron-free snapshot builder, error sanitizers, locale/text/icon/sprite resolution, and filesystem install-directory helpers shared across plugin service coordinators.
- `plugin-dialogs.ts`: Electron native file/folder picker and permission confirmation dialog adapters injected into `PluginService` by `main.ts`.
- `plugin-bundled-seeder.ts`: Official bundled plugin seeding, overlay verification, and startup/disable recovery coordinator.
- `plugin-catalog-updater.ts`: Marketplace catalog install, manual/background update coordinator, metadata disable/withdrawal reconciliation, permission-expansion tracking, and staged rollback-safe swaps.
- `plugin-local-installer.ts`: Local development plugin loader, dev-root watcher reconciliation, stale dev pruning, and catalog-override restoration coordinator.
- `plugin-delivery-core.ts` / `plugin-delivery.ts`: Electron-free courier airmail queue manager (`AirmailQueueManager`) and pure display bounds math (`plugin-delivery-core.ts`) paired with hardened transparent Electron delivery window animation (`plugin-delivery.ts`).
- `plugin-catalog.ts`: Remote plugin catalog fetch with timeout, redirect rejection, response size cap, cache, and refresh support.
- `plugin-catalog-validation.ts`: Catalog V2/V1 schema validation, duplicate id checks, semver/SHA fields, permissions canonicalization, and optional minimum OpenPets version.
- `plugin-package.ts`: Catalog plugin package download/install with HTTPS host/path allowlist, SHA-256 verification, ZIP size/entry restrictions, manifest/catalog consistency checks, and safe uninstall path resolution.
- `plugin-source-copy.ts`: Writes an installed plugin's files to a new user folder for editing, optionally under a separate `local.*` identity.
- `plugin-agent-prompt.ts`: Pure text of the one prompt that hands all plugin work to the user's own coding agent.
- `plugin-local-loader.ts`: Developer loader that validates a selected local folder and snapshots only the manifest into `plugins-dev` with symlink/path/size protections.
- `plugin-js-host.ts`: Sandboxed hidden BrowserWindow host for JavaScript plugin entry modules with per-plugin session partitioning, navigation/window-open hardening, SDK IPC tokening, registration handshake, config listener cleanup, and teardown.
- `plugin-sdk-bridge.ts` / `plugin-sdk-lifecycle.ts`: Permission-checked JavaScript plugin SDK bridge that validates routes, creates plugin contexts, enforces approved permissions/quotas, and delegates lifecycle/namespace behavior to focused SDK modules (`plugin-sdk-lifecycle.ts`, `plugin-storage-store.ts`, `plugin-sdk-schedule-core.ts`, `plugin-sdk-validators-core.ts`, `plugin-sdk-bubble-validators-core.ts`, `plugin-sdk-default-capabilities.ts`).
- `plugin-storage-store.ts`: `PluginStorageStore` interface plus quota-enforced JSON-on-disk and in-memory storage stores.
- `plugin-sdk-schedule-core.ts`: Pure schedule delay and 5-field cron parser/next-run calculator (`parseCronExpression`, `nextCronRunMs`, `nextScheduleDelayMs`).
- `plugin-sdk-validators-core.ts`: Pure SDK payload, form, command, status, OAuth, and movement validators plus quota constants.
- `plugin-sdk-bubble-validators-core.ts`: Pure bubble descriptor, indicator, and HUD validator factory.
- `plugin-sdk-default-capabilities.ts`: Headless/contract-test fallback implementation of `PluginHostCapabilities`.
- `plugin-sdk-network.ts`: Guarded DNS and agent transport, bounded dispatch/response limits, and bounded agent cleanup; the bridge tracks, aborts, and drains requests by API generation.
- `plugin-sdk-audio.ts`: Audio SDK facade that checks global audio settings, resolves plugin/user sound refs, and reports blocked playback through diagnostics.
- `plugin-sdk-bus.ts`: Inter-plugin publish/subscribe namespace with clone-safe payload routing and plugin-scoped topic handling.
- `plugin-sdk-config.ts`: Runtime config read/change namespace backed by validated plugin config state.
- `plugin-sdk-events.ts`: Curated host event subscription namespace for pet clicks, drag/drop, display, power, idle, and config change signals.
- `plugin-sdk-quotas.ts`: Shared quota counters and limits for SDK namespaces.
- `plugin-sdk-routes.ts`: Route table and dispatch contract between preload IPC calls and host SDK handlers.
- `plugin-sdk-state.ts`: Shared plugin context state, listener cleanup, and lifecycle bookkeeping used by route handlers.
- `plugin-sdk-storage.ts`: Quota-bound plugin storage namespace with key enumeration and subscriptions.
- `plugin-sdk-types.ts`: Internal host-side SDK interfaces mirroring the published `@open-pets/plugin-sdk` contract.
- `plugin-sdk-ui.ts`: Host-rendered UI namespace for bubbles, alerts, menu items, panels, practice session overlays, and dynamic interaction callbacks.
- `plugin-assets.ts`: Declared asset resolution and validation for icon/image/svg/sprite/sound references used by plugin SDK calls and catalog cards.
- `plugin-bubble-arbiter.ts`: Priority/coalescing arbiter for transient and pinned plugin bubble slots.
- `system-metrics-core.ts`: Electron-independent metric/counter types, pure parsers/calculations, network throughput sampler, and stale-while-revalidate cache.
- `system-metrics.ts`: Best-effort OS command/filesystem adapters for GPU, disk, battery, and aggregate network throughput; optional fields carry extended-sample freshness metadata.
- `plugin-failure-throttle-core.ts`: Pure log wrapper collapsing repeated identical plugin network failures
- `plugin-diagnostics.ts`: Per-plugin error/quota/settings-block collector surfaced to inspector and plugin health views.
- `plugin-events-source.ts`: Host event source adapter for pet/window/system events consumed by `plugin-sdk-events.ts`.
- `plugin-host-capabilities.ts`: Main-process capability bundle injected into the bridge for Electron side effects.
- `plugin-i18n.ts`: Plugin locale catalog loader and `$t:`/`ctx.t()` resolver with English fallback.
- `plugin-oauth.ts`: Host-mediated OAuth/PKCE flow and token session lifecycle for plugins, validating requested scopes against the shared provider scope rules enforced with manifest-declared approvals in `plugin-sdk-bridge.ts`.
- `plugin-panels.ts`: Sandboxed plugin panel BrowserWindow coordinator and message bridge.
- `plugin-window-network.ts`: Keeps plugin host and panel windows off the network (including WebRTC) so `ctx.net` is the only way out.
- `plugin-pet-registry.ts`: Registry for default and plugin-spawned pets, including lifecycle and SDK targeting.
- `plugin-platform-settings.ts`: Global plugin-platform settings for audio, voice, speech, microphone, quiet hours, and independent provider profiles/selections; versioned migration/quarantine; host-owned atomic profile/credential/role saves and redacted-header add/replace/delete patches; no legacy `ai` object is read.
- `provider-contract.ts`: Pure canonical provider adapter definitions, typed adapter-specific profiles (including native ElevenLabs Scribe STT), role support, credential policies (`profileCredentialPolicy` also knows bundled cloud services that always need a key), default auth, and preset catalog owned by the host and exposed through the renderer contract.
- `provider-service.ts`: Host-owned provider operation boundary; resolves snapshots and credentials, constructs adapter URLs/headers/payloads, validates adapter responses, and emits bounded outbound/terminal diagnostics. Transcription preserves the generic OpenAI-compatible multipart route and uses the typed ElevenLabs `/speech-to-text` `model_id` route for Scribe.
- `provider-transport.ts`: Provider-neutral fetch lease with redirect rejection, timeout/caller-abort composition, bounded body consumption, JSON/SSE decoding, sanitized HTTP error detail, and idempotent response cleanup.
- `plugin-secrets.ts`: Plugin-scoped encrypted secret storage backed by Electron safe storage primitives.
- `plugin-toast.ts`: Host toast/notification routing for plugin UI events.
- `plugin-user-sound-store.ts`: Plugin-scoped imported user sound registry that stores opaque sound refs instead of raw filesystem paths.
- `plugin-voice.ts`: Voice/TTS and one-shot listen facade gated by settings and permissions; delegates shared microphone arbiter, capture, privacy indicator, and operation reservation ownership to `voice-shared-resources.ts`.
- `voice-shared-resources.ts`: Host-owned singleton lifecycle for shared microphone capture (`VoiceResourceOwner`), `VoiceMicrophoneArbiter`, `VoicePrivacyIndicator`, and `VoiceOperationState` shared downward by `plugin-voice.ts`, `voice-assistant-host.ts`, and `provider-configuration-test-session.ts`.
- `provider-configuration-test-session.ts` / `voice-media-player.ts`: Bounded provider transcription session with ownership reserved before initialization, and a serialized trusted persistent-partition player for generated audio, with explicit sink-routing fallback and trusted output capability probing.
- `provider-test-lifecycle.ts`: Shared per-sender cancellation and replacement-lane helpers ensuring rapid provider tests serialize teardown, renderer loss reaches queued/initializing work, and only the latest replacement starts capture.
- `voice-assistant-session-contract.ts`: Pure exported generic/Realtime voice-session contracts shared by the host, Realtime adapter, feedback reducer, tray, and session implementation.
- `voice-assistant-host-core.ts` / `voice-assistant-session.ts`: Host-owned one-shot Talk toggle and generic recording state machine; the implementation retains mutable stage/lifecycle ownership while consuming the pure session contracts. Submission clears its capability before capture stop settles, terminal output ends the session without automatic re-listen, and primary toggles are non-destructive during processing and native Realtime activity.
- `voice-device-service.ts` / `voice-device-resolver.ts` / `voice-device-electron.ts` / `voice-device-permissions.ts`: Host-owned durable voice input/output preferences, capability-safe snapshots, immutable per-operation input resolution, trusted `setSinkId` probing, shared trusted media partition, and restricted audio permission boundary.
- `voice-capture.ts` / `voice-capture-electron.ts`: One-active-at-a-time microphone capture with separate acquisition timeout, media-track cleanup, temporary-session teardown, and bounded lifecycle diagnostics.
- `voice-microphone-arbiter.ts`: Shared lease boundary preventing one-shot and realtime microphone ownership from overlapping.
- `voice-conversation.ts` / `voice-realtime-electron.ts`: Generation-safe host conversation lifecycle and thin hidden renderer/WebRTC adapter; intentionally not exposed through the plugin SDK.
- `voice-capture-cancellation.ts`: Idempotent renderer-cancel/window-destroy ordering for Electron capture teardown.
- `voice-listening-service.ts`: Transcription timeout, abort handling, whitespace-only rejection, late-event suppression, capture stop/submit forwarding, and capture/transcription boundary diagnostics.
- `voice-operation-state.ts`: Internal acquisition/recording/transcription state surfaced to host tray controls, including reservations held during asynchronous listen initialization.
- `voice-privacy-indicator.ts`: Host-owned live microphone-track accounting shared by one-shot capture and realtime conversation; it creates no detached UI surface.

**Agent Integration & Updates**:
- `agent-setup.ts`: Claude/OpenCode/Cursor detection, OpenClaw native plugin discovery/mutation, MCP configuration, hooks management, action journaling
- `agent-provisioning-core.ts` / `agent-provisioning-service.ts`: Electron-free prompt/skill builders + 20-item recent activity log, and host-owned bundled CLI path detection, AI Setup snapshots, and `app.guide` metadata for agent-driven setup
- `claude-memory.ts`: Claude instructions file management (`~/.claude/openpets.md`)
- `update-coordinator-core.ts`: Pure scheduler jitter, per-item exponential backoff, persisted update-cache normalization, and unified snapshot types for App/Plugins/Pets lanes
- `update-state-store.ts`: Atomic bounded cache store at `domain-v5/openpets-update-state.json`
- `update-coordinator.ts`: Single-flight update orchestrator owning startup/periodic timers, power-resume catch-up, and throttled UI snapshot broadcasts
- `app-update-capability.ts`: Pure platform/install capability classifier (NSIS, AppImage, Developer-ID macOS vs manual fallback/Store/dev), macOS `codesign` parser, and HTTPS-only feed override validator
- `app-updater.ts`: Native installer lifecycle with serialized release checks and version-scoped downloads, retry backoff, Stable manifest offers, conditional GitHub fallback, and restart handoff.
- `plugin-update-policy.ts`: Pure canonical permission/host expansion diffing and bundled-vs-overlay startup seed decision policy
- `pet-update-policy.ts` / `pet-auto-updater.ts`: Pure catalog pet compatibility/revision/SHA-256 update policy, deferred busy-carrier refresh queue, and `generatedAt`-cached pet updates with per-pet failures for manual applies
- `update-version.ts`: SemVer 2.0.0 version parsing, prerelease precedence, and GitHub release selection

**Tests** (excluded from detailed codemap coverage per repository conventions):
- Behavior tests live under domain subdirectories `tests/<domain>/*.test.ts` (and `tests/pets/*.test.cjs`, compiled to `.test-dist/tests/<domain>/`); provider foundation persistence, migration, credential ownership, preset/role behavior, routing, TTS voice precedence, and realtime boundaries are covered in `tests/providers/`, `tests/voice/`, `tests/assistant/`, and `tests/plugins/`; Codex/gaze/install-transaction tests live in `tests/pets/`
- Contract tests live in `contracts/*.contract.ts` (compiled to `.test-dist/contracts/`)
- Packaging & conformance checks (`checks/check-*.ts` and packaging validators) live outside `src/` under `checks/` (compiled via `tsconfig.checks.json` to `.checks-dist/`)

## Data Flow Summary

| Source | Destination | Data |
|--------|-------------|------|
| Catalog API | `catalog.ts` | `CatalogV2/V3` JSON with pagination |
| ZIP/local/Codex staging | `pet-installation.ts` / `codex-pets.ts` | Fully validated private candidate under `userData/pets/` |
| Pet promotion/recovery | `pet-install-transaction-protocol.ts` + `pet-install-transaction.ts` | Stable journal/schema/naming/recovery policy plus filesystem/side-effect orchestration for journaled atomic promotion to `userData/pets/{id}/`, rollback, and startup recovery |
| `app-state.ts` | `userData/openpets-state.json` | Atomic JSON writes with reaction animation overrides |
| `pet-assistant-service.ts` | `pet-assistant-memory.ts` | Completed-turn outcome and message handoff; lifecycle remains responsible for model/capability work and terminal events |
| `pet-assistant-memory.ts` | `pet-assistant-archive.ts` | Canonical terminal user/assistant text; bounded recent archive prompt window; owner query/delete-one/delete-all seam |
| CLI via IPC | `local-ipc.ts` | `pet.react`, `pet.say`, `lease.*` |
| `lease-manager.ts` | `agent-pet-controller.ts` | Show/close agent pets |
| `windows.ts` | Renderer | State snapshots via IPC invoke |
| `team-api-client.ts` / `manager-check-in-service.ts` | `companion-carriers.ts` / `default-pet-chat.ts` / `../preload/pet/pet-checkin-overlay.ts` | Local-week due state, private pet action circle, five-feeling card, explicit submission, and success state |
| `manager-check-in-service.ts` | `windows.ts` / Teams renderer | Sync, immutable history, and device-private scheduled-offer pause controls; no Control Center submission surface |
| `manager-check-in-state.ts` | `userData/openpets-manager-check-in-state.json` | Atomic bounded local history, pending idempotent submission payload, local-week markers, and private pause preference |
| `agent-setup.ts` | Claude/OpenCode/Cursor CLI | MCP add/remove, config writes |
| All modules | `logger.ts` | Structured logs to `userData/logs/openpets.log` |
| Plugin catalog | `plugin-catalog.ts`/`plugin-service.ts` | Discoverable plugin metadata filtered by app version and install state |
| Plugin ZIP/local folder | `plugin-package.ts`/`plugin-local-loader.ts` | Validated manifest snapshot installed under `userData/plugins*` |
| `plugin-state.ts` | `userData/openpets-plugin-state.json` | Installed plugins, enabled flag, approved permissions, config, broken status |
| Control Center renderer | `dist/preloads/control-center-preload.cjs` / `windows.ts` | Narrow Dashboard/Pets/Integrations/Plugins/Settings snapshots and route-targeted actions |
| `plugin-runtime.ts` | `plugin-pet-api.ts`/`plugin-js-host.ts`/`plugin-sdk-bridge.ts` | Declarative timers and JavaScript SDK actions on default/spawned pets, schedules, storage, commands, status, logs, network, UI, audio, events, bus, AI, OAuth, secrets, voice, and panels |
| Plugins renderer | `windows.ts`/`plugin-service.ts` | Snapshot, enable, config, command, reload, install/update/uninstall, local-load operations |
| Locale preference | `i18n/`/`plugin-i18n.ts` | Host UI dictionaries, localized reaction pools, manifest `$t:` values, and runtime `ctx.t()` strings |
| Plugin SDK asset refs | `plugin-assets.ts`/`plugin-package.ts`/`plugin-sdk-ui.ts` | Validated icons, images, SVGs, sprites, panels, and sounds rendered by host surfaces |
