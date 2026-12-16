---
description: "Living structural audit, multi-round restructuring plan, dependency DAG, and phase review gates (R0–R6) for the OpenPets desktop core (apps/desktop)."
---

# Desktop Core Restructuring Plan

This document is the living engineering roadmap for cleaning up, modularizing,
and enforcing architectural boundaries across `apps/desktop/src`, its preloads,
the Control Center renderer, i18n catalogs, and the desktop test suite. It
synthesizes a full structural audit across architecture, domain ownership,
legacy debt, IPC, preloads, renderer state, and localization, and organizes the
work into scoped rounds gated by mandatory **Review Gates (`R0`–`R6`)**.

Related reference docs: [Architecture](/architecture), [Desktop app](/desktop),
[IPC and remote control](/ipc), [Plugin platform](/plugins), and
[Testing and validation](/testing-and-validation), plus repository maps
`codemap.md`, `apps/desktop/codemap.md`, `apps/desktop/src/codemap.md`, and
the ongoing backlog in `improvements.md`.

---

## 1. Purpose & Working Rules

### Strengths to preserve

- **Strict TypeScript baseline**: `tsconfig.base.json` runs `strict: true` with
  `0` `@ts-ignore`, `@ts-expect-error`, or `@ts-nocheck` directives across
  `apps/desktop/src`.
- **Pure-core separation convention**: `*-core.ts`, `*-protocol.ts`, and
  `*-geometry.ts` modules already keep pure policy and protocol logic free of
  `electron` and `node:fs`.
- **Complete IPC sender validation**: All Control Center IPC modules and inline
  handlers validate `event.sender` / `senderFrame`, with exact `1:1` runtime
  parity (`185` methods, `0` orphan channels) between main and
  `control-center-preload.cjs`.
- **Behavioral test discipline**: Desktop tests under `apps/desktop/tests/`
  verify behavior and public contracts without brittle source-text regexes, and
  `apps/desktop/scripts/test-discovery.mjs` already supports recursive domain
  discovery.

### Non-negotiable per-round rules

1. **No big-bang rewrites.** Execute one scoped round (or one leaf domain) per PR.
2. **Green gate every round.** `pnpm --filter @open-pets/desktop check` must pass
   before closing any round.
3. **Mandatory Review Gate between phases.** Do not start Phase `N+1` until
   **Review Gate `RN`** is verified and recorded in the Progress Log.
4. **Separate move commits from refactor commits.** Pure file-move PRs preserve
   git rename history and remain easy to review; logic decomposition happens in
   separate PRs.
5. **Break runtime cycles and cross-domain leaks before moving files.** Moving a
   circular dependency knot into domain folders only hides coupling behind deep
   relative imports.
6. **Ratchet guardrails forward.** Never loosen lint, cycle, security, i18n, or
   boundary thresholds once tightened.
7. **Keep maps and docs in sync.** Update the owning `codemap.md` and matching
   `docs/*.md` whenever module paths, boundaries, or contracts change.
8. **Preserve operational invariants.** Keep persisted state schemas, IPC wire
   shapes, ordering, cancellation, cleanup, CSP, and error precedence intact
   unless explicitly migrated.

---

## 2. Executive Priorities, Live Defects & Dependency Graph

### Why the phases are ordered `0 → 1 → 2 → 3 → 4 → 5 → 6`

- **Phase 0 (Speed & Guardrails)** comes first because `pnpm check` currently
  executes `build:deps` `4×`, `tsc` `4×`, `build:preload` `3×`, and
  `build:renderer` `2×`, while running `274` checks sequentially
  (`concurrency = 1`). Parallelizing the runner and adding Oxlint + an AST
  cycle/boundary checker multiplies iteration speed and stops regression drift
  for every round that follows.
- **Phase 1 (Break Cycles & Cross-Domain Leaks)** must precede Phase 3 folder
  moves. Today `26` files form a combined static/dynamic runtime strongly
  connected component (SCC), plus `2` hidden `createRequire` runtime cycles and
  several reverse domain imports (`voice → plugins`, `pets → plugins`,
  `integrations → pets`, `ipc → control-center`). Severing these first allows
  Phase 3 to be pure file moves with strict boundary enforcement at `R3`.
- **Phase 2 (Shared Infrastructure Primitives)** unifies the `26` hand-rolled
  atomic writers, `13` HTTP fetch paths, `15` `BrowserWindow` creation sites,
  `3` shortcut wrappers, and `15` background timers while files are still easy
  to update in one pass—immediately closing real security and teardown bugs
  before moving or splitting domain files.
- **Phase 3 (Pure Domain Folder Moves)** establishes clear module ownership
  (`src/` and `tests/`) without mixing logic edits into git renames, then locks
  domain-boundary rules and verifies packaging (`package:dir`) at `R3`.
- **Phase 4 (Split God Files, Unify Carriers & Prune Legacy Debt)** decomposes
  mega-files (`app-state.ts`, `windows.ts`, `plugin-service.ts`,
  `plugin-sdk-bridge.ts`, `pet-window.ts`, `pet-window-styles.ts`, and domain
  hubs) inside their target domain folders—where new sub-modules land directly
  in their permanent homes. Splitting `windows.ts` here also cleanly unlocks
  Phase 5 typed IPC.
- **Phase 5 (Typed IPC & TypeScript Preloads)** builds the single
  `ControlCenterIpcContract` on top of the clean `control-center-*-ipc.ts`
  modules from Round 4.2, migrates `pet-preload.cjs` (`2,642` LOC) and the
  remaining `.cjs` preloads to bundled TypeScript, and eliminates renderer API
  interface drift before Phase 6 refactors React components.
- **Phase 6 (Renderer Decomposition & i18n Hygiene)** breaks up `main.tsx` and
  the `6` mega React pages using the typed `ControlCenterApi` from Phase 5, adds
  route-level code splitting, prunes `446` dead i18n keys, and enforces locale
  parity.

### High-priority live bugs & security defects uncovered in audit

Every concrete defect discovered during the deep audit is assigned to an early
owning round so none are forgotten:

| Severity | File & Symbol | Concrete Defect | Assigned Round |
| --- | --- | --- | --- |
| High | `apps/desktop/src/team-state.ts` (`ElectronTeamCredentialStore.clear`) | Calls bare `require("node:fs").rmSync(...)` in an ESM package (`"type": "module"`), throwing a `ReferenceError` silently swallowed by `catch {}`—device credential file is never deleted on `leave()`. | Round 0.4 |
| High | `apps/desktop/src/plugin-oauth.ts` (token exchange & refresh) | Zero `AbortController` timeout, zero response byte cap, and missing `credentials: "omit"`—OAuth calls can hang indefinitely or exhaust memory. | Round 2.2 |
| High | `apps/desktop/src/pet-fetch-ball-document.ts` | No CSP `<meta>` tag, unescaped `label` and `imageUrl` interpolated into HTML attributes, and inline `<script>`. | Round 2.3 (CSP/escaping) & Round 4.5 (script move) |
| High | `apps/desktop/plugin-command-form-preload.cjs` | `submit(channel, values)` and `resize(channel, size)` forward arbitrary renderer-supplied `channel` strings to `ipcRenderer.invoke`/`send` without prefix/token validation. | Round 5.3 (or early hardening in Round 2.3) |
| High | `apps/desktop/src/pet-fetch-ball-window.ts`, `voice-device-electron.ts` (×2), `voice-privacy-indicator-electron.ts`, `plugin-toast.ts` | Missing `will-navigate` (`5` sites), `setWindowOpenHandler` (`4` sites), and `render-process-gone` (`8` sites total across `BrowserWindow`s). | Round 2.3 |
| Medium | `apps/desktop/src/lan-controller.ts`, `plugin-events-source.ts`, `chat-shortcut.ts`, `pet-toggle-shortcut.ts`, `main.ts` | Missing shutdown/teardown: `lan-controller.ts` has no `stopLanController()`; `stopPluginEventSources()` leaks `6` `powerMonitor` + `3` `screen` listeners; `chat`/`pet-toggle` shortcuts are never unregistered on quit; `main.ts` leaks `2` anonymous `powerMonitor` `resume` listeners. | Round 2.4 |
| Medium | `apps/desktop/src/app-updater.ts`, `feedback-client.ts`, `announcements-service.ts` | Missing `redirect: "error"` and `credentials: "omit"` on `app-updater.ts` / `feedback-client.ts`; `announcements-service.ts` omits `maxBytes` when calling `notification-feed.ts`. | Round 2.2 |
| Medium | `apps/desktop/src/plugin-service.ts` (`PluginService.#log`) | Casts `this.runtime` to `{ log?: ... }`, but `PluginRuntime` exposes no `log` method—all `#log` calls are silent no-ops. | Round 4.3 |
| Medium | `apps/desktop/src/catalog.ts` (`findCatalogPet`, fallback path) | Silently serves `catalog.v2.fixture.json` to production users when offline, and falls through to V2/fixture even after a V3 lookup. | Round 4.4 |
| Medium | `apps/desktop/src/renderer/src/main.tsx` → `TeamsView.tsx` | Passes a fresh `api={{ ...api, onRouteChange: ... }}` object literal on every `ControlCenter` render, triggering Teams snapshot re-fetches and listener churn on every parent re-render. | Round 6.1 |
| Medium | `apps/desktop/tests/announcements.test.ts` | Passes raw `userData: tmpdir()` instead of `mkdtempSync(...)`, causing temp-file collisions under parallel test execution. | Round 0.1 |

### Phase & round dependency DAG (including `/swarm` parallelization)

```text
Phase 0 (Tooling & Hygiene)
  0.1 Parallel tests & single-build check ──┐
  0.2 Oxlint + AST cycle/boundary checker ──┼──▶ [Gate R0]
  0.3 knip baseline & plugin-delivery.ts ───┤
  0.4 Relocate check-*/packaging + catches ─┘
                       │
                       ▼
Phase 1 (Zero Runtime Cycles & Domain Leaks)
  1.1 Direct mutual loops + createRequire cycles ──┐
  1.2 Upward pet/shell & cross-domain back-edges ──┼──▶ 1.3 Dynamic import() removal & 0-cycle lock ──▶ [Gate R1]
                                                   │
                       ┌───────────────────────────┘
                       ▼
Phase 2 (Shared Infrastructure Primitives)  [2.1, 2.2, 2.3, 2.4 can run in parallel!]
  2.1 atomic-json-store & hot-path sync FS ──┐
  2.2 bounded-http client                    ├──▶ [Gate R2]
  2.3 createHardenedBrowserWindow factory    │
  2.4 Unified shortcuts, timers & teardown  ─┘
                       │
                       ▼
Phase 3 (Pure Domain Folder Moves)
  3.1 Leaf domains (lan, teams, updates, integrations, studio, app-launcher) ──┐
  3.2 platform/ & voice/                                                       ├──▶ 3.4 Core domains + strict boundary lock ──▶ 3.5 tests/ mirror ──▶ [Gate R3]
  3.3 providers/, assistant/, ipc/, plugins/                                   ┘
                       │
                       ▼
Phase 4 (Split God Files, Carriers & Legacy Pruning)  [4.1, 4.2, 4.3, 4.4 can run in parallel after R3!]
  4.1 Split app-state.ts (6 slices) ─────────────────────────────────┐
  4.2 Split windows.ts (34 IPC routes + 3 custom protocols) ─────────┼──▶ [Gate R4]
  4.3 Split plugin-service/sdk-bridge/delivery & prune plugin V1/V2  │       ▲
  4.4 Unify carriers, split pet-window.ts & prune pet V2/V4         ─┤       │
  4.5 Extract pet-window-styles.ts CSS, HTML helper, platform & hubs ┘ (4.5 after 4.4's pet-window.ts split)
                       │
                       ▼
Phase 5 (Typed IPC & TypeScript Preloads)  [5.1 and 5.2 can run in parallel after R4!]
  5.1 ControlCenterIpcContract & control-center-preload.ts ──┐
  5.2 pet-preload.cjs (7 TS modules) & src/*.cjs + pet-session├──▶ 5.3 Remaining 6 preloads + multi-entry bundler ──▶ [Gate R5]
                       │
                       ▼
Phase 6 (Renderer Decomposition & i18n Hygiene)  [6.3 can run in parallel with 6.1/6.2!]
  6.1 Decompose main.tsx + route lazy-loading ──▶ 6.2 Split 6 mega pages & modal/hook primitives ──┐
  6.3 Prune 446 dead i18n keys, backfill locales & add i18n-contract test ─────────────────────────┴──▶ [Gate R6]
```

**Parallel execution guidance (for future `/swarm` sessions):**

- **Phase 0**: `0.1`, `0.2`, `0.3`, and `0.4` touch mostly disjoint files
  (`0.1` owns `scripts/run-tests.mjs` + `package.json` + `tests/announcements.test.ts`;
  `0.2` owns lint/architecture configs; `0.3` owns `plugin-delivery.ts` + `knip`;
  `0.4` owns `check-*.ts` + empty `catch` fixes). Run `0.1` first for instant
  speedup, then fan out `0.2`–`0.4` with explicit file ownership.
- **Phase 1**: `1.1` and `1.2` can overlap if `pet-window.ts` edits are owned
  by one agent; `1.3` lands last to ratchet cycles to `0`.
- **Phase 2**: **Highest parallelism inside main process** — `2.1`, `2.2`, `2.3`,
  and `2.4` introduce separate shared modules (`atomic-json-store.ts`,
  `bounded-http.ts`, `window-factory.ts`, `global-shortcut-service.ts` /
  `lifecycle-registry.ts`); only `lifecycle.ts` / `main.ts` integration lines
  need merge coordination.
- **Phase 3**: Run `3.1` → `3.2` → `3.3` → `3.4` → `3.5` sequentially as clean
  pure-move PRs so import rewrites never conflict across branches.
- **Phase 4**: `4.1` (`state/`), `4.2` (`control-center/`), `4.3` (`plugins/`
  splits + plugin V1/V2 legacy pruning), and `4.4` (`pets/` carriers,
  `pet-window.ts` split + pet V2/V4 legacy pruning) are strictly domain-disjoint
  and ideal for parallel `/swarm` workers once Phase 3 domain folders exist. Run
  `4.5` after `4.4` (so `pet-window-styles.ts` and HTML builders don't collide
  with `pet-window.ts` edits).
- **Phase 5**: `5.1` (Control Center IPC contract + preload) and `5.2` (Pet
  preload + `pet-session`) are fully independent; `5.3` runs after both to
  finalize the unified multi-preload bundler and `electron-builder.yml` /
  `check-packaging-contract.ts`.
- **Phase 6**: `6.3` (i18n dead-key pruning, backfill, and contract test) is
  independent of `6.1`–`6.2` (React decomposition) and can run in parallel (or
  even earlier once Phase 0 tooling is in place).

---

## 3. Verified Baseline Metrics (2026-12-16)

Measured directly against `apps/desktop/` across all three deep-audit passes
before Round 0.1 begins. Re-measure at every Review Gate and log deltas in
Section 7.

| Metric | Verified Baseline (2026-12-16) | Exact Breakdown & Top Hotspots |
| --- | --- | --- |
| Flat main-process files (`apps/desktop/src/*.ts`, `*.cjs`) | **337 files / 85,703 LOC** | `0` domain folders outside `i18n/` and `renderer/`; includes `4` `check-*.ts` scripts and `4` non-runtime packaging validators (`packaging-contract.ts`, `packaging-output-contract.ts`, `appimage-payload.ts`, `artifact-payload.ts`). |
| Renderer source (`apps/desktop/src/renderer/src/`) | **102 files / 27,813 LOC** | Monolithic `dist/renderer/assets/index-*.js` (**678.7 KB**) + CSS (**170.0 KB**); **0** `React.lazy` route splits; **0** `useReducer` usages; `338` `useState`, `120` `useEffect`, `2` `: any`, `13` empty `catch`. |
| Static runtime cycles (excluding `import type`) | **10-file SCC** | `companion-carrier.ts`, `companion-carriers.ts`, `default-pet-chat.ts`, `default-pet-controller.ts`, `pet-fetch-playback.ts`, `pet-fetch.ts`, `pet-window-context-menu.ts`, `pet-window.ts`, `plugin-companion-target.ts`, `voice-assistant-host.ts`. |
| Hidden `createRequire` runtime cycles | **2 cycles** (`9` files use `createRequire`) | `pet-motion-engine.ts` lazily `require`s `./pet-window.js` and `./pet-throw.js` (invisible to ESM static analyzers); `7` other files (`pet-roaming-controller.ts`, `plugin-delivery.ts`, `display.ts`, `i18n/index.ts`, `pet-paths.ts`, `studio-session.ts`, `team-state.ts`) also use `createRequire`. |
| Combined static + dynamic runtime SCC | **26-file SCC** | Adds `agent-pet-controller.ts`, `agent-setup.ts`, `control-center-provider-ipc.ts`, `lan-controller.ts`, `lan-pet-controller.ts`, `lifecycle.ts`, `local-ipc-management.ts`, `local-ipc.ts`, `pet-window-refresh.ts`, `pinned-pet-controller.ts`, `plugin-host-capabilities.ts`, `plugin-pet-registry.ts`, `plugin-system-speech.ts`, `preferences-coordinator.ts`, `tray.ts`, `windows.ts`. |
| Dynamic `import()` calls (`apps/desktop/src/`) | **58 across 30 files** | `pet-window-refresh.ts` (`8`), `pet-window-context-menu.ts` (`7`), `window-tracker.ts` (`5`), `main.ts` (`4` redundant inside shortcuts), `plugin-service.ts` (`4`, incl. `3` `import("electron")`), `preferences-coordinator.ts` (`2`), `agent-setup.ts` (`2`). |
| Main god files (`≥ 1,000` LOC + hubs) | **8 `.ts` ≥ 1,000 LOC** (+ `8` 730–995 LOC hubs) | `pet-window-styles.ts` (2,712), `plugin-service.ts` (2,233), `app-state.ts` (2,224 / 49 exports), `plugin-sdk-bridge.ts` (1,940), `windows.ts` (1,524 / 75 local imports), `pet-window.ts` (1,436 / 26 WeakMaps), `local-ipc-management.ts` (1,025), `team-service.ts` (1,021); plus `plugin-session-descriptor.ts` (1,010), `plugin-delivery.ts` (995), `studio-contract.ts` (993), `team-api-client.ts` (989), `main.ts` (869 / 71 local imports), `companion-carrier.ts` (836), `agent-setup.ts` (780), `pet-assistant-service.ts` (769), `app-updater.ts` (760), `pet-install-transaction.ts` (755), `wayland-layer-backend.ts` (733). |
| Renderer god files (`≥ 800` LOC) | **5 `≥ 1,000` LOC** (+ `2` `> 800` LOC) | `main.tsx` (2,049 / 41 `useState` / 15 `useEffect` / 20 `useCallback` / 11 `useRef`), `PetDetailPage.tsx` (1,920 / 22 `useState` / 13 `useEffect`), `PluginDetailPage.tsx` (1,191 / 16 `useState` / 7 `useEffect`), `FeedPage.tsx` (1,174 / 26 `useState` / 8 `useEffect`), `AgentsPage.tsx` (1,019 / 29 functions), `SettingsPage.tsx` (979 / 14 `useState` / 7 `useEffect`), `ProviderModal.tsx` (831 / 18 `useState` / 4 `useEffect`). |
| Untyped `.cjs` preloads & pet runtime | **8 preloads + 13 helper `.cjs`** | `pet-preload.cjs` (2,642 LOC, already Vite-bundled), `plugin-sdk-preload.cjs` (358), `control-center-preload.cjs` (279), `assets/plugin-delivery-preload.cjs` (46), `voice-realtime-preload.cjs` (27), `panel-preload.cjs` (17), `pet-fetch-ball-preload.cjs` (7), `plugin-command-form-preload.cjs` (7); plus `4` `src/*.cjs` (1,355 LOC), `7` `pet-session/*.cjs` (3,552 LOC), `pet-tts-helper.cjs` (27), `layer-shell-menu-click.cjs` (11). |
| Control Center IPC & renderer API drift | **185 Control Center IPC methods** | `168` `invoke` (`134` across `13` `control-center-*-ipc.ts` + `34` inline in `windows.ts`) + `17` `webContents.send` push channels (`0` orphan runtime channels). Renderer drift: `5` preload methods missing from `ControlCenterApi` (`2` active Teams methods + `3` dead routes), `46` falsely optional (`?`) methods, `17` partial `*Api` interfaces, `4` `window as unknown` casts, drifted `TeamsSnapshot` (missing `9` fields) / `ManagerCheckIn*` / `Route` copies in `main.tsx`. |
| Hand-rolled atomic file writers | **26 files** | `5` stores share `${path}.${process.pid}.tmp` collision risk (no counter/nonce); `plugin-state.ts` and `pet-assistant-archive.ts` omit `0o600`; only `update-state-store.ts` enforces `lstat` + `O_NOFOLLOW` + `fstat` dev/ino match + `maxBytes`; `team-state.ts` has broken ESM `require("node:fs").rmSync`. |
| Synchronous FS calls (non-renderer) | **497 calls across 41 files** | **422 runtime** + `75` in `src/check-*.ts`. Hot-path hazards: `app-state.ts` `commitState()` double-stringifies and sync-writes on every `recordOpenPetsActivity()` and drag-end; `logger.ts` `rotateCurrentLog()` runs sync FS inside async flush; `10` runtime stores do sync writes on IPC/timer triggers. |
| Bounded HTTP fetch sites | **13 fetch modules + 1 SSRF client** | `8` copy-pasted `AbortController` + reader byte-cap loops; `4` gapped host clients (`plugin-oauth.ts` no timeout/byte-cap/omit, `app-updater.ts` & `feedback-client.ts` no `redirect: "error"`/omit, `announcements-service.ts` omits `maxBytes`); `catalog-remote.ts` delegates to `@open-pets/pet-format`; `plugin-sdk-network.ts` uses SSRF-hardened `undici` Agent (keep separate). |
| `BrowserWindow` creation sites | **15 sites across 14 files** | All `15` set `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`. Gaps: `4` miss both `will-navigate` and `setWindowOpenHandler`, `1` (`plugin-toast.ts`) misses `will-navigate`, **8** miss `render-process-gone`, `14` miss `unresponsive`. |
| Scattered `process.platform` branching | **130 refs across 34 files** | Top: `agent-setup.ts` (`20`), `pet-window.ts` (`16`), `window-tracker.ts` (`9`), `windows.ts` (`9`), `capabilities.ts` (`7`), `local-ipc-paths.ts` (`7`), `main.ts` (`7`). `display.ts`, `wayland-*.ts`, and `x11-*.ts` already have `0`. |
| Raw HTML string builders in main | **10 files** | `escapeHtml` copy-pasted `5×`; `pet-fetch-ball-document.ts` has no CSP, unescaped attrs, and inline `<script>`; `pet-session-info-window.ts` injects raw sync-read `<svg>` and quote-breaking class attr; `pet-window-context-menu.ts` uses inline `<script>` forcing `script-src 'unsafe-inline'`. |
| Background timers & shortcuts | **15 `setInterval` (12 files) + 3 shortcuts** | Only `1` of `15` `setInterval`s calls `.unref()`. Missing shutdown/listener cleanup in `lan-controller.ts` (`17` mutable singletons), `plugin-events-source.ts` (`6` `powerMonitor` + `3` `screen` listeners), `chat-shortcut.ts`, `pet-toggle-shortcut.ts`, and `main.ts` (`2` `powerMonitor` listeners). |
| Test suite & build pipeline | **274 runnable checks** (`concurrency = 1`) | `264` `tests/*.test.ts` + `4` `contracts/*.contract.ts` + `4` `src/check-*.ts` + `2` `.test.mjs` (plus `2` `tests/*.test.cjs`). `202/272` are top-level script assertions (need per-file child-process isolation); `12` tests + `check-packaging-contract.ts` spawn subprocesses; `pnpm check` runs `build:deps` `4×`, `tsc` `4×`, `build:preload` `3×`, `build:renderer` `2×`; `electron-builder.yml` packages `dist/check-*.js` into `app.asar`; mojibake glyphs in `run-tests.mjs`. |
| i18n locale parity & dead keys | **2,176 `en.ts` keys: 1,730 LIVE / 446 DEAD (20.5%)** | `1,613` literal + `117` dynamic (across `16` template patterns). `0` extra keys and `0` `{var}` mismatches across all `8` locales. Missing LIVE keys: `es-419`/`ja`/`ko`/`pt-BR`/`zh-Hans`/`zh-Hant` (`1,025` total → **1,009 LIVE missing**, `304` dead present); `fr.ts` (`1,200` → **892 LIVE missing**, `362` dead); `ru.ts` (`1,202` → **892 LIVE missing**, `364` dead). `catalog.ts` uses `Partial<Messages>`, hiding gaps at compile time. |
| Automated static guardrails & smells | **0 linters/checkers**; `22` `any`, `66` empty `catch` | `21` of `22` `: any` live in `plugin-delivery.ts` (plus `_setMockElectron` test hook in production exports) and `1` in `wayland-layer-backend.ts` (`L702`); top empty `catch`: `wayland-layer-backend.ts` (`10`), `studio-contract.ts` (`6`), `default-pet-chat.ts` (`5`); top singletons: `lan-controller.ts` (`17`), `main.ts` (`12`), `logger.ts` (`11`). |

---

## 4. Target Architecture & Folder Map

### One-way dependency layering

Imports must point strictly downward, or communicate upward only through narrow
port/callback interfaces wired at startup in `app/main.ts`:

```text
app/            (main.ts composition root, bootstrap, lifecycle, tray, global-shortcut-service, preferences-coordinator, capture-session)
  │
  ▼
control-center/ & ipc/   (Control Center BrowserWindow shell, internal protocols, control-center-*-ipc, local-ipc, lease-manager, remote-control, typed IPC contracts)
  │
  ▼
feature domains          (pets/, plugins/, voice/, assistant/, integrations/, lan/, teams/, studio/, updates/, app-launcher/)
  │
  ▼
providers/               (provider-contract, provider-service, provider-transport, text-model-client — shared below assistant/, voice/, and plugins/)
  │
  ▼
platform/ & state/       (display, window-tracker, confinement, wayland/, x11/, macos, runtime-paths; app-state slices, plugin-platform-settings, plugin-secrets)
  │
  ▼
shared/                  (atomic-json-store, bounded-http, window-factory, html-document, lifecycle-registry, pure protocols/descriptors, logger, paths)
```

> **Why `providers/` and `state/` sit below feature domains:** Audit confirmed
> that `plugin-platform-settings.ts` and `plugin-secrets.ts` are imported by
> `provider-service.ts`, `voice-assistant-host.ts`, `pet-session-overlay.ts`,
> and `local-ipc-management.ts`. Placing `provider-*` inside `assistant/` while
> leaving platform settings and secrets inside `plugins/` would cause permanent
> `assistant → plugins`, `voice → plugins`, and `pets → plugins` boundary
> violations.

### Target `apps/desktop/` directory layout

```text
apps/desktop/
  src/
    app/              # main.ts composition root, lifecycle, tray, tray-voice-menu, menu-icons, assets, state, global-shortcut-service, preferences-coordinator, primary-companion-selection, capture-session, capture-image-core
    shared/           # atomic-json-store, bounded-http, window-factory, html-document, lifecycle-registry, logger, paths, fs-private-guards, pure protocols & session descriptors
    state/            # state-store, locking, v5-domain migration, app-state slices (companions, preferences, motion-progress, installed-pets, activity-counters), preference-patch, plugin-platform-settings, plugin-secrets
    platform/         # display, window-tracker, window-backend, confinement-*, wayland/, x11/, macos-desktop-windows, startup-backend-policy, capabilities, terminal-focus, window-chain, window-occlusion, window-position, mouse-forwarding, layer-shell-menu-selection, external-url-opener*, system-metrics*, runtime-paths
    providers/        # provider-contract, provider-service, provider-transport, provider-*, text-model-client
    pets/             # window/ (factory, loader, body-bridge, shape-linux, media, interaction, styles/*.css), motion/, activities/, fetch/, wardrobe/, session/ (overlay, info-window, icons, media-cache), installation/, codex/, companion carriers & mutations, pet-bubble-arbiter
    plugins/          # service/, installer/, snapshot/, dialogs/, runtime/, sdk/ (bridge, storage, schedule, validators, default-capabilities, network), js-host/, catalog/, marketplace/, delivery/ (core, window), manifest/, bundled-plugins, agent-activity-payload
    voice/            # voice-shared-resources (moved out of plugin-voice.ts!), capture, conversation, realtime, device-service, arbiter, privacy-indicator, assistant-host
    assistant/        # pet-assistant-host, pet-assistant-service (prompt, tool-validation), memory, archive, pet-assistant-feedback, v5-conversation-store
    studio/           # studio-client, studio-contract, studio-session, studio-auth-link-protocol, feed-timeline, motion-unlocks-service
    app-launcher/     # app-launcher-draft-names, app-launcher-platform, app-launcher-runtime, app-launcher-service, app-launcher-types
    ipc/              # local-ipc*, lease-manager, remote-control*, control-center-ipc-contract (pure types shared with renderer)
    control-center/   # control-center-window, control-center-route, control-center-protocols, control-center-*-ipc handlers
    integrations/     # agent-setup*, agent-command-runner, agent-command-env, agent-provisioning*, claude-memory, opencode-command
    lan/              # lan-* (controller, pet-controller, auth, persistence, protocol)
    teams/            # team-* (service, enrollment, pack-sync, api-client, state), manager-check-in-* (service, state, contract)
    updates/          # app-updater, app-update-capability, update-coordinator*, update-checker, update-state-store, pet-auto-updater, whats-new, announcements-*, notification-feed, feedback-*
    preload/          # TypeScript preload entries (control-center, pet/*, pet-session/*, plugin-sdk, panel, pet-fetch-ball, plugin-command-form, voice-realtime, plugin-delivery) compiled to self-contained dist/preloads/*.cjs
    i18n/             # locales/, reactions/, catalog.ts, index.ts
    renderer/         # Control Center React/Tailwind app (Vite)
  contracts/          # contract tests + relocated packaging/SDK conformance checks (out of src/ and app.asar!)
  tests/              # domain-mirrored subfolders matching src/ (pets/, plugins/, voice/, state/, etc.)
  scripts/            # run-tests.mjs, test-discovery.mjs, check-architecture.mjs, report-restructuring-metrics.mjs, build-preloads.mjs, packaging scripts
```

### Explicit edge-case placement rules (preventing Phase 3 mistakes)

| File(s) | Misleading Prefix / Coupling Risk | Required Placement & Pre-Move Action |
| --- | --- | --- |
| `packaging-contract.ts`, `packaging-output-contract.ts`, `appimage-payload.ts`, `artifact-payload.ts` | Zero Electron runtime callers; only used by `check-packaging-contract.ts`, `apps/desktop/scripts/package-artifact.mjs`, `apps/desktop/scripts/validate-linux-x64-packages.mjs`, `apps/desktop/scripts/release-local.mjs`, and tests. | Move out of `src/` with `check-*.ts` in **Round 0.4** (compiled via `tsconfig.checks.json` → `.checks-dist/`); update those `3` release/packaging scripts and exclude `check-*.js` from `app.asar`. |
| `plugin-platform-settings.ts`, `plugin-secrets.ts` | Prefixed `plugin-*` but imported by `provider-service.ts`, `voice-assistant-host.ts`, `pet-session-overlay.ts`, and `local-ipc-management.ts`. | Move to `state/` in **Round 3.3/3.4** so `providers/`, `voice/`, `pets/`, `ipc/`, and `plugins/` all depend downward on `state/`. |
| Shared voice singletons in `plugin-voice.ts` (`getSharedVoiceCaptureService`, `getSharedVoiceMicrophoneArbiter`, `getSharedVoicePrivacyIndicator`) | `voice-assistant-host.ts` imports them from `plugin-voice.ts` (reverse `voice → plugins` leak). | Extract into `voice-shared-resources.ts` in **Round 1.3** before Phase 3 so `plugins/plugin-voice.ts` depends downward on `voice/`. |
| `plugin-bubble-arbiter.ts`, `plugin-events-source.ts` (`publishPluginPetEvent`), `plugin-user-sound-store.ts` | Imported by `companion-carrier.ts` and `pet-session-overlay.ts` (`pets → plugins` leaks). | Move pure `PetBubbleArbiter` to `pets/` (or `shared/`); inject `onPetEvent` into `companion-carrier.ts` and quiet-hours/sound lookup into `pet-session-overlay.ts` in **Round 1.2/1.3**. |
| `plugin-session-descriptor.ts` (1,010 LOC, pure) + `pet-session-overlay.ts` + `pet-session-info-window.ts` + `session-icons.ts` + `session-media-cache.ts` | Straddles `plugins/` and `pets/`. | Place pure `plugin-session-descriptor.ts` in `shared/` (consumed by both `plugins/` and `pets/`); place overlay, info-window, icons, and media-cache in `pets/session/`. |
| `agent-activity-payload.ts` | Prefixed `agent-*` but consumed exclusively by `plugin-events-source.ts`. | Place in `plugins/`, **not** `integrations/`. |
| `claude-memory.ts`, `opencode-command.ts`, `agent-command-env.ts` | No `agent-setup` prefix, but belong with coding-agent setup. | Place in `integrations/` alongside `agent-setup*.ts` and `agent-provisioning*.ts`. |
| `lease-manager.ts` | Owned by local IPC routing. | Place in `ipc/`. |
| `notification-feed.ts` | Shared by `announcements-service.ts` and `update-checker.ts`. | Place in `updates/`. |
| `studio-*.ts`, `feed-timeline.ts`, `motion-unlocks-service.ts` | Unmapped in earlier draft; bridges Studio API, Feed, and Motion unlocks. | Place in dedicated `studio/` domain folder. |
| `app-launcher-*.ts` (`5` files) | Unmapped in earlier draft. | Place in dedicated `app-launcher/` domain folder. |
| `terminal-focus.ts`, `window-chain.ts`, `window-occlusion.ts`, `window-position.ts`, `mouse-forwarding.ts`, `layer-shell-menu-selection.ts`, `pet-window-x11-map-core.ts`, `capabilities.ts`, `external-url-opener*.ts`, `system-metrics*.ts` | Platform/OS windowing and capability adapters. | Place in `platform/` (keep pure policy modules free of `electron` / `node:fs`). |
| `menu-icons.ts`, `tray-voice-menu.ts`, `assets.ts`, `state.ts`, `preferences-coordinator.ts`, `primary-companion-selection.ts`, `capture-image-core.ts`, `capture-session.ts` | Top-level app orchestration & tray helpers. | Place in `app/` (keep `preference-patch.ts` in `state/`). |

---

## 5. Iterative Execution Phases & Review Gates

### Phase 0 — Fast Feedback Loop, Guardrails & Quick Hygiene

Goal: cut `pnpm --filter @open-pets/desktop check` runtime dramatically, install
automated static guardrails (including `createRequire` cycle detection), clear
high-risk localized smells, and remove non-runtime check scripts from `src/`.

- [x] **Round 0.1 — Parallel Test Runner & Single-Build `pnpm check`**
  - **Targets**: `apps/desktop/scripts/run-tests.mjs`, `apps/desktop/package.json`,
    `apps/desktop/tsconfig.json`, `apps/desktop/tsconfig.tests.json`,
    `apps/desktop/tests/announcements.test.ts`.
  - **Design & approach**:
    - Fix `tests/announcements.test.ts` (`L361, L430, L445, L467`) to use unique
      `mkdtempSync(...)` directories instead of raw `userData: tmpdir()`.
    - Keep per-file child-process isolation (`node <file>`) in `run-tests.mjs`
      and execute behavior tests (`264`) and contract tests (`4`) through a
      bounded worker pool (`concurrency = Math.min(os.availableParallelism(), 6)`,
      overridable via `OPENPETS_TEST_CONCURRENCY`) with buffered per-test output
      printed on failure plus a concise summary.
    - Deduplicate the quadruple build in `package.json` (`"check"` currently
      runs `typecheck`, then `build`, then `test`, while `run-tests.mjs` runs
      `build:preload`, `test:build`, and `rm dist && pnpm build`): run
      `build:deps` once, run `build:preload` once, and eliminate the redundant
      full `pnpm build` (either `check = typecheck && test` or `--reuse-dist`
      with explicit artifact presence assertions for `dist/renderer/index.html`,
      `dist/bootstrap.js`, and `dist/pet-preload.cjs` so `release-local.mjs`
      still gets a complete `dist/`).
    - Enable TypeScript `incremental: true` with dedicated `tsBuildInfoFile`
      paths for `tsconfig.json` and `tsconfig.tests.json`.
    - Replace mojibake glyphs (`L116`, `L120`) in `run-tests.mjs` with clean
      UTF-8 or ASCII status output, and add the `3` missing preloads
      (`pet-fetch-ball-preload.cjs`, `plugin-command-form-preload.cjs`,
      `assets/plugin-delivery-preload.cjs`) to `preloadChecks`.
  - **Audit pitfalls**:
    - `202` of `272` test files are top-level script assertions mutating
      module-level singletons (`app-state`, `logger`, `pet-motion-engine`,
      `plugin-state`) and `6` mutate `process.env` — **never** run them in one
      shared Node process; keep child-process isolation.
    - `12` behavior tests plus `check-packaging-contract.ts` spawn child
      processes themselves; cap default concurrency at `4`–`6` to prevent CPU
      thrashing and timing flakes.
    - All `4` `createServer` tests already bind port `0` (`0` hardcoded ports).
  - **Parallelizability**: Run first in Phase 0 so every subsequent round gets
    the speedup.
  - **Definition of Done**: `pnpm --filter @open-pets/desktop check` executes
    with a single full build, parallel child-process pool, `0` skipped tests,
    clean status glyphs, and a valid `dist/` containing `dist/renderer/index.html`.

- [x] **Round 0.2 — Oxlint & AST Cycle / Boundary Checker Baseline**
  - **Targets**: `apps/desktop/package.json`, `apps/desktop/scripts/check-architecture.mjs`
    (new), `apps/desktop/scripts/report-restructuring-metrics.mjs` (new), Oxlint
    config.
  - **Design & approach**:
    - Add **Oxlint** (aligns with the Vite 8 / Rolldown toolchain already in
      `apps/desktop/package.json`) wired into `pnpm --filter @open-pets/desktop check`
      with ratchet rules: `no-explicit-any` (baseline-exempted only until Round
      0.3), no empty `catch` blocks (ratcheted in Round 0.4), unused imports /
      variables, and a ban on bare `require(` in ESM.
    - Add a ~120-LOC TypeScript AST checker (`scripts/check-architecture.mjs`
      using the already-installed `typescript` package) that parses **static
      imports, dynamic `import()`, AND `createRequire` calls**, locking current
      baselines (`10`-file static SCC, `26`-file combined SCC, `2`
      `createRequire` cycles) so no new cycle can enter, while immediately
      forbidding `electron` and `node:fs` imports inside `*-core.ts`,
      `*-protocol.ts`, and `*-contract.ts`, plus banning `readFileSync`/`readFile`
      on `src/` files inside `tests/`.
    - Add `scripts/report-restructuring-metrics.mjs` to emit the Section 3
      metrics table programmatically at every Review Gate.
  - **Audit pitfalls**:
    - Pure ESM tools (`madge` / static `dependency-cruiser` defaults) **miss**
      the `createRequire(import.meta.url)("./pet-window.js")` runtime cycles in
      `pet-motion-engine.ts` and `7` other files. The AST script must inspect
      both `import()` and `createRequire` calls.
    - Exclude `import type` edges from runtime cycle counts (e.g.
      `plugin-diagnostics.ts → plugin-sdk-bridge.ts` and
      `macos-desktop-windows.ts → window-tracker.ts` are type-only).
  - **Parallelizability**: Can run in parallel with Round 0.3 after Round 0.1.
  - **Definition of Done**: Adding a dummy cycle, `: any`, or `electron` import
    in a `*-core.ts` file fails `pnpm --filter @open-pets/desktop check`; normal
    check passes cleanly.

- [x] **Round 0.3 — `knip` Dead-Code Baseline & Eliminate All `22` `: any` Annotations**
  - **Targets**: `knip` config, `apps/desktop/src/plugin-delivery.ts` (995 LOC,
    `21` `: any`), `apps/desktop/src/wayland-layer-backend.ts` (`L702`, `1` `: any`),
    related `tests/` importing `_setMockElectron`.
  - **Design & approach**:
    - Add `knip` in report-only baseline mode (`pnpm --filter @open-pets/desktop knip`)
      to inventory unused files, exports, and dependencies for Review Gates.
    - Refactor `plugin-delivery.ts` to replace all `21` `: any` annotations and
      untyped `createRequire` lazy shims (`getElectron`, `getLogger`,
      `getAppState`) with explicit typed dependency injection, removing
      `_setMockElectron` from production exports.
    - Replace the `22`nd `: any` in `wayland-layer-backend.ts:L702`
      (`const w = window as any;`) with a narrow internal interface for the
      patched `BrowserWindow` surface hooks.
    - Move the module-import-time `app.on("will-quit", stopDeliverySystem)` side
      effect (`plugin-delivery.ts:L990-995`) into explicit lifecycle registration
      in `lifecycle.ts` / `main.ts`.
  - **Audit pitfalls**:
    - Preserve the `AirmailQueueManager` behavior and update tests that
      currently call `_setMockElectron` to inject typed mocks through the
      factory/options boundary.
    - Keep `assets/plugin-delivery-preload.cjs` path wiring intact until Phase 5.3.
  - **Parallelizability**: Can run in parallel with Round 0.2 and Round 0.4
    (coordinate with `0.4` if touching `wayland-layer-backend.ts`).
  - **Definition of Done**: `0` `: any` annotations remain across all of
    `apps/desktop/src/` (`plugin-delivery.ts` + `wayland-layer-backend.ts`),
    `0` `_setMockElectron` exports, no import-time `app.on` side effect, Oxlint
    `no-explicit-any` is ratcheted to `0` across `src/`, and
    `pnpm --filter @open-pets/desktop check` passes.

- [x] **Round 0.4 — Relocate Non-Runtime `check-*.ts` / Packaging Validators & Fix Empty `catch` Blocks**
  - **Targets**: `apps/desktop/src/check-opencode-desktop-setup.ts`,
    `check-packaging-contract.ts`, `check-plugin-sdk-conformance.ts`,
    `check-zed-desktop.ts`, plus the `4` non-runtime packaging validators
    (`packaging-contract.ts`, `packaging-output-contract.ts`,
    `appimage-payload.ts`, `artifact-payload.ts`); `apps/desktop/package.json`,
    `apps/desktop/tsconfig.checks.json` (new), `apps/desktop/tsconfig.tests.json`,
    `apps/desktop/electron-builder.yml`, `apps/desktop/scripts/run-tests.mjs`,
    `apps/desktop/scripts/test-discovery.mjs`,
    `apps/desktop/scripts/test-discovery.test.mjs`,
    `apps/desktop/scripts/package-artifact.mjs`,
    `apps/desktop/scripts/validate-linux-x64-packages.mjs`,
    `apps/desktop/scripts/release-local.mjs`;
    `apps/desktop/src/team-state.ts` (`L195`) + all `66` empty `catch` blocks
    (including `10` in `wayland-layer-backend.ts`, `6` in `studio-contract.ts`,
    `5` in `default-pet-chat.ts`).
  - **Design & approach**:
    - Relocate all `4` `check-*.ts` files and the `4` packaging validator
      modules out of `src/` into `apps/desktop/contracts/` (or `scripts/checks/`)
      and compile them with a dedicated `apps/desktop/tsconfig.checks.json` →
      `.checks-dist/` (outside `dist/`), built before `run-tests.mjs`,
      `package:dir`, and `release-local.mjs` so `dist/` and `app.asar` never
      ship non-runtime test/packaging scripts (also add an explicit
      `!dist/check-*.js` guard in `electron-builder.yml`).
    - Update `package:dir` (`package.json:L22`),
      `apps/desktop/scripts/release-local.mjs` (`L903, L921`),
      `apps/desktop/scripts/package-artifact.mjs` (`L1`),
      `apps/desktop/scripts/validate-linux-x64-packages.mjs` (`L26, L28`),
      `apps/desktop/scripts/test-discovery.mjs`,
      `apps/desktop/scripts/test-discovery.test.mjs` (`L33–57`),
      `apps/desktop/scripts/run-tests.mjs`, and `tsconfig.tests.json` in
      lockstep to consume `.checks-dist/`.
    - **Fix the live ESM bug in `team-state.ts:L195`**: replace bare
      `require("node:fs").rmSync(...)` in `ElectronTeamCredentialStore.clear()`
      with the already-available `rmSync` import from `node:fs` and add a
      regression test verifying `clear()` deletes the credential file on `leave()`.
    - Audit all `66` empty `catch` blocks in `src/`: log with scoped context
      for real failure paths, or convert intentional best-effort cleanups to an
      explicit documented/named helper so the empty-catch lint rule can be
      enabled with zero blanket disables.
  - **Audit pitfalls**:
    - `tsconfig.json` compiles only `src/` → `dist/`, `test-discovery.mjs:L37`
      throws if `0` `check-*.ts` matches are found in its configured source dir,
      and `test-discovery.test.mjs:L33–57` asserts the `check-*.ts` mapping;
      updating all `5` scripts (`package:dir`, `package-artifact.mjs`,
      `validate-linux-x64-packages.mjs`, `release-local.mjs`, `test-discovery*.mjs`)
      together prevents breaking both tests and desktop packaging pipelines.
    - Also verify `check-plugin-sdk-conformance.ts:L44` relative path to
      `plugin-sdk-preload.cjs` and `src/plugin-sdk-routes.ts` after moving.
  - **Parallelizability**: Split naturally into two independent PRs if desired
    (`0.4a` relocate check/packaging files; `0.4b` `team-state.ts` fix + empty
    `catch` audit).
  - **Definition of Done**: `0` `check-*.ts` or packaging validator files remain
    in `src/`, `.checks-dist/` builds cleanly outside `app.asar`,
    `test-discovery.test.mjs` and `team-state.ts` `clear()` regression test pass,
    Oxlint empty-catch & bare-`require` rules pass, and
    `pnpm --filter @open-pets/desktop check` + `package:dir` pass.

- [x] **Review Gate R0 — Baseline & Tooling Sign-Off**
  - **Exit criteria**: Measure before/after `pnpm --filter @open-pets/desktop check`
    wall time; confirm `0` lint false positives; confirm `0` `: any` in main;
    confirm `0` `check-*.js` files inside packaged `app.asar`; save initial
    `knip` and `report-restructuring-metrics.mjs` baselines in the Progress Log.

---

### Phase 1 — Break the Runtime Circular Dependency Knot & Cross-Domain Leaks

Goal: drive static, dynamic `import()`, and `createRequire` runtime cycles from
`10 static / 26 combined + 2 createRequire` down to **`0`**, and sever reverse
domain imports (`voice → plugins`, `pets → plugins`, `integrations → pets`,
`ipc → control-center`) before moving a single file into domain folders.

- [x] **Round 1.1 — Break Direct Mutual Loops & Hidden `createRequire` Cycles**
  - **Targets**: `pet-motion-engine.ts` (`L37, L46`), `pet-window.ts`,
    `pet-throw.ts`, `default-pet-chat.ts` (`L97`), `voice-assistant-host.ts`,
    `pet-roaming-controller.ts` (`L23, L34`), `display.ts` (`L94`),
    `i18n/index.ts` (`L31`), `pet-paths.ts` (`L4`), `studio-session.ts` (`L53`),
    `team-state.ts` (`L203`).
  - **Design & approach**:
    - **`MotionWindowHooks`**: Add `setMotionWindowHooks({ isDragging, isThrown, screen })`
      in `pet-motion-engine.ts`, registered once at startup from `pet-window.ts`
      / `pet-throw.ts` (or `main.ts`), eliminating `createRequire("./pet-window.js")`
      and `createRequire("./pet-throw.js")`.
    - **`VoiceChatBridgePort`**: Pass `isChatExpanded: () => boolean` (and
      default-pet speech/window callbacks) into `startVoiceAssistantHost(...)`,
      and pass the voice control handle (`start`/`end`/`toggle`/`mute`/`unmute`/
      `interrupt`/`retry`, `getSnapshot`, `onEvent`) into
      `installDefaultPetChatIpcHandlers(...)`, severing `default-pet-chat.ts ↔ voice-assistant-host.ts`.
    - **`PetWindowSurfacePort` & `PetContextMenuPort`**: Inject surface hooks
      (`bindPetCarrierSurface`, `getCarrierChatPanelHeight`, `getCarrierPanelState`)
      and `installPetContextMenu` into `pet-window.ts` (and stop re-exporting
      `buildPetContextMenuTemplate` / `handlePetScaleChange` from `pet-window.ts`),
      placing `pet-window.ts` strictly below `default-pet-chat.ts`,
      `pet-window-context-menu.ts`, `pet-fetch.ts`, and `companion-carrier.ts`.
    - Replace remaining lazy `createRequire("./app-state.js")` etc. in
      `pet-roaming-controller.ts` and sibling modules with normal static imports
      or injected readers where safe.
  - **Audit pitfalls**:
    - Unit tests that call `pet-motion-engine.ts` without booting `main.ts`
      must retain safe default no-op hooks (`isDragging: () => false`,
      `isThrown: () => false`) so pure motion tests stay Electron-free.
    - Check direct callers of `buildPetContextMenuTemplate` and
      `handlePetScaleChange` before dropping re-exports from `pet-window.ts`.
  - **Parallelizability**: Own `pet-window.ts` in one branch; `VoiceChatBridgePort`
    can be drafted concurrently if `pet-window.ts` signature is fixed first.
  - **Definition of Done**: `0` `createRequire` runtime cycles, `0` mutual edges
    between `default-pet-chat.ts ↔ voice-assistant-host.ts` and
    `pet-window.ts ↔ default-pet-chat.ts / pet-window-context-menu.ts`, and
    `pnpm --filter @open-pets/desktop check` passes.

- [x] **Round 1.2 — Break Upward `domain → shell/ui` & Cross-Domain Back-Edges**
  - **Targets**: `companion-carrier.ts` (`L227`), `pinned-pet-controller.ts`
    (`L50`), `pet-window-context-menu.ts` (`L241, L539, L549, L557`),
    `preferences-coordinator.ts` (`L224, L232`), `local-ipc-management.ts`
    (`L45–53`), `windows.ts` (`L257`), `tray.ts` (`L104`), `agent-setup.ts`
    (`L527, L543`), `pet-session-overlay.ts`.
  - **Design & approach**:
    - **`ShellUiPort` (or tiny `shell-events.ts` pub/sub bus)** wired in
      `main.ts`: `{ refreshTrayMenu, broadcastDashboardRefresh, broadcastPetsRefresh, broadcastCompanionsRefresh, broadcastPluginRecordsRefresh, broadcastProvidersRefresh, openControlCenterRoute, openControlCenterPet }`.
      Eliminates upward edges from `companion-carrier.ts → tray.ts`,
      `pinned-pet-controller.ts → windows.ts`, `pet-window-context-menu.ts → windows.ts`,
      `preferences-coordinator.ts → tray.ts / local-ipc.ts`,
      `local-ipc-management.ts → windows.ts`, and `windows.ts → tray.ts`.
    - **`companion-mutations.ts`**: Move `reconcileAfterCompanionMutation` and
      `setPrimaryCompanionWithRuntime` out of `windows.ts` into a companion-domain
      coordinator so `local-ipc-management.ts` never imports `windows.ts`.
    - **Remove `tray.ts:L104` dynamic `import("./voice-assistant-host.js")`**:
      replace it with a static import (`tray.ts` already statically imports
      `getVoiceAssistantSnapshot` at `L97` and sits above `voice/`) or an
      injected `onToggleVoice` callback from `main.ts`.
    - **Sever `integrations → pets` & `pets → plugins` leaks**:
      - Inject `triggerTestReaction` callback into `agent-setup.ts` from
        `main.ts` (removes dynamic imports of `default-pet-controller.ts` and
        `companion-carriers.ts` at `L527, L543`).
      - Inject `onPetEvent` callback into `companion-carrier.ts` (removes
        direct import of `publishPluginPetEvent` from `plugin-events-source.ts`).
      - Inject quiet-hours and user-sound lookup into `pet-session-overlay.ts`
        (removes direct imports of `plugin-platform-settings.ts` and
        `plugin-user-sound-store.ts`).
  - **Audit pitfalls**:
    - Ensure `local-ipc-management.ts` companion mutations still broadcast all
      Control Center refresh events via `ShellUiPort` in the exact same order
      after persistence commits.
  - **Parallelizability**: Independent of `MotionWindowHooks`, can run alongside
    `1.1` once `ShellUiPort` signature is agreed.
  - **Definition of Done**: `0` `pet*`, `agent-setup*`, or `local-ipc*` modules
    import `tray.ts` or `windows.ts`; `0` `pets → plugins` runtime imports
    outside pure descriptors; `pnpm --filter @open-pets/desktop check` passes.

- [x] **Round 1.3 — Eliminate Cycle-Dodging Dynamic `import()`s, Extract Shared Voice Resources & Lock 0 Cycles**
  - **Targets**: `pet-window-refresh.ts` (`8` dynamic imports),
    `pet-window-context-menu.ts` (`L167, L176, L185`), `main.ts` (`L371, L374, L381, L385`),
    `plugin-voice.ts` & `voice-assistant-host.ts`, `plugin-companion-target.ts`,
    `scripts/check-architecture.mjs`.
  - **Design & approach**:
    - **`PetRefreshRegistry`**: Add `registerPetRefresher(role, { refreshAll, refreshForPetId })`
      in `pet-window-refresh.ts`; each controller (`default`, `agent`, `lan`,
      `pinned`) registers itself on startup, deleting all `8` dynamic imports in
      `pet-window-refresh.ts` and the `3` scale-refresh dynamic imports in
      `pet-window-context-menu.ts`.
    - **Fix reverse `voice → plugins` leak**: Extract `getSharedVoiceCaptureService`,
      `getSharedVoiceMicrophoneArbiter`, and `getSharedVoicePrivacyIndicator`
      out of `plugin-voice.ts` into `voice-shared-resources.ts` so both
      `voice-assistant-host.ts` and `plugin-voice.ts` import it cleanly (and
      `plugins` depends downward on `voice`).
    - **Remove redundant dynamic imports in `main.ts`** (`L371, L374, L381, L385`
      inside shortcut callbacks — `main.ts` already statically imports all `4`!).
    - **Deterministic startup registration order in `main.ts`**:
      `(1)` core/state/logger → `(2)` `pet-motion-engine` hooks +
      `pet-window-refresh` registrations → `(3)` `ShellUiPort` subscribers
      (`tray`, `windows`, `local-ipc` pool-toggle listener) → `(4)` domain
      controllers & `pet-window-context-menu` → `(5)` `voice-assistant-host` &
      `default-pet-chat` → `(6)` shortcuts & IPC servers.
    - Ratchet `scripts/check-architecture.mjs` to **strict `0` runtime cycles**
      (static + dynamic `import()` + `createRequire`).
  - **Audit pitfalls**:
    - Keep teardown order in `lifecycle.ts` as the exact reverse of startup
      registration; unregister refreshers/hooks in test helpers to prevent
      cross-test leaks.
  - **Parallelizability**: Sequential closer for Phase 1.
  - **Definition of Done**: `0` static, `0` dynamic `import()`, and `0`
    `createRequire` runtime cycles enforced in CI; `voice-assistant-host.ts` has
    `0` imports from `plugin-*.ts`; `pnpm --filter @open-pets/desktop check` passes.

- [x] **Review Gate R1 — Dependency Graph & Cycle Audit**
  - **Exit criteria**: `scripts/check-architecture.mjs` reports `0` runtime SCCs
    (static, dynamic, and `createRequire`); review all newly added port
    interfaces to ensure each is minimal (no god-service locators); inspect
    remaining `import type` SCCs for hidden coupling; log Phase 1 deltas.

---

### Phase 2 — Shared Core Primitives, Security Hardening & Lifecycle Consolidation

Goal: replace duplicated ad-hoc persistence, HTTP, `BrowserWindow`, shortcut,
and timer patterns with single hardened shared primitives, and close every
security and teardown gap uncovered in the audit.

- [x] **Round 2.1 — Unified `atomic-json-store.ts` & Hot-Path Sync FS Mitigation**
  - **Targets**: New `atomic-json-store.ts` (pure Node `fs`, zero Electron
    imports); all `26` atomic-write files (`app-state.ts`, `plugin-state.ts`,
    `team-state.ts`, `studio-session.ts`, `update-state-store.ts`,
    `manager-check-in-state.ts`, `pet-assistant-archive.ts`,
    `plugin-platform-settings.ts`, `plugin-sdk-bridge.ts`, `plugin-secrets.ts`,
    `announcements-service.ts`, `update-checker.ts`, `lan-auth.ts`,
    `lan-persistence.ts`, `remote-control-state.ts`, `local-ipc-paths.ts`,
    `agent-setup.ts`, `claude-memory.ts`, `codex-pet-migration.ts`,
    `app-launcher-runtime.ts`, `session-media-cache.ts`, `v5-domain.ts`,
    `pet-install-transaction.ts`, `plugin-install-transaction.ts`,
    `plugin-local-loader.ts`, `plugin-service.ts`); `logger.ts` (`L232–244`).
  - **Design & approach**:
    - Build `atomic-json-store.ts` exposing:
      - `writeAtomicBytes(path, bytes, { mode = 0o600, maxBytes? })` using
        unique temp filenames `${path}.${process.pid}.${counter}.${randomHex}.tmp`
        with guaranteed orphan temp cleanup on failure.
      - `writeAtomicJson(path, value, options)` and
        `readBoundedFile(path, { maxBytes, rejectSymlink: true })` enforcing
        `lstat` + `O_NOFOLLOW` + `fstat` dev/ino match (matching
        `update-state-store.ts`'s highest security bar everywhere).
      - `createAtomicJsonStore<T>({ path, defaultValue, normalize, validate?, maxBytes, mode?, quarantineOnCorrupt?, onWarn? })`
        returning `{ read(), write(next), update(fn), flushSync(), reset() }`
        with `structuredClone` snapshots and optional serialized async disk
        flushes (plus synchronous `flushSync()` hook on `before-quit`).
    - Migrate the `26` atomic writers (starting with the JSON stores, closing
      temp-file collision risks in `5` stores and missing `0o600` permissions in
      `plugin-state.ts` and `pet-assistant-archive.ts`).
    - **Eliminate top main-thread sync FS hot-path stalls**:
      - Coalesce/debounce `recordOpenPetsActivity()` writes in `app-state.ts`
        (and stop double-serializing `JSON.stringify` inside `commitState()`).
      - Convert `logger.ts` `rotateCurrentLog()` (`L232–244`) inside async
        `flushPendingLines()` from sync `existsSync`/`statSync`/`renameSync` to
        `node:fs/promises`.
      - Keep genuinely startup-only sync FS (`v5-domain.ts`, startup install
        lock, `local-ipc-paths.ts`, `lan-auth.ts`) explicitly documented as
        startup-only.
  - **Audit pitfalls**:
    - Preserve exact corruption quarantine semantics in `pet-assistant-archive.ts`
      and exact schema validation behavior in `app-state.ts` and
      `update-state-store.ts`.
    - Ensure Windows atomic rename retry/fallback semantics (where `rename` over
      an existing file can briefly hit `EPERM`/`EBUSY`) are handled in one place
      inside `atomic-json-store.ts`.
  - **Parallelizability**: Fully parallelizable with Rounds 2.2, 2.3, and 2.4.
  - **Definition of Done**: All JSON stores share `atomic-json-store.ts` with
    unique temp names, `0o600` default mode, and symlink rejection; hot-path
    activity writes and log rotation no longer block the main thread;
    `pnpm --filter @open-pets/desktop check` passes.

- [x] **Round 2.2 — Unified `bounded-http.ts` Client**
  - **Targets**: New `bounded-http.ts`; `plugin-oauth.ts` (`L135, L224`),
    `app-updater.ts` (`L412`), `feedback-client.ts` (`L148`),
    `notification-feed.ts` (`L18`) & `announcements-service.ts` (`L323`),
    `plugin-catalog.ts`, `plugin-marketplace.ts`, `plugin-package.ts`,
    `pet-catalog-insights.ts`, `pet-installation.ts`, `studio-client.ts`,
    `team-api-client.ts`, `provider-transport.ts`.
  - **Design & approach**:
    - Create `bounded-http.ts` exposing `fetchBoundedBytes`, `fetchBoundedText`,
      and `fetchBoundedJson` with safe-by-default invariants: mandatory
      `timeoutMs` (`AbortController`), `redirect: "error"` default (explicit
      opt-in required when a validated redirect is needed), mandatory `maxBytes`
      streaming cap via `response.body.getReader()`, `credentials: "omit"` by
      default, and redacted error messages (never leaking tokens/headers).
    - Close all `4` concrete host HTTP gaps:
      1. `plugin-oauth.ts`: add timeout, byte cap, and `credentials: "omit"` on
         both token exchange and token refresh.
      2. `app-updater.ts`: enforce validated/error redirect handling and
         `credentials: "omit"` on GitHub fallback fetch.
      3. `feedback-client.ts`: enforce `redirect: "error"` and
         `credentials: "omit"`.
      4. `announcements-service.ts` / `notification-feed.ts`: require explicit
         `maxBytes` (fix missing cap at `announcements-service.ts:L323`) and
         `credentials: "omit"`.
    - Replace the `8` copy-pasted `AbortController` + reader loops across
      catalog, marketplace, package, insights, installation, Studio, Teams, and
      provider clients.
  - **Audit pitfalls**:
    - **Do NOT fold `catalog-remote.ts`** (delegates to `@open-pets/pet-format/catalog-v3`)
      or **`plugin-sdk-network.ts`** (specialized SSRF-hardened `undici` custom
      Agent + DNS pinning for untrusted plugin fetches) into `bounded-http.ts`.
      Keep those two specialized boundaries intact.
    - Preserve custom status-code error mapping in `studio-client.ts`,
      `team-api-client.ts`, and `provider-transport.ts`.
  - **Parallelizability**: Fully parallelizable with Rounds 2.1, 2.3, and 2.4.
  - **Definition of Done**: All `12` host HTTP clients route through
    `bounded-http.ts` with timeout, redirect policy, byte cap, and
    `credentials: "omit"`; unit tests cover timeout, oversized-body abort, and
    redirect rejection; `pnpm --filter @open-pets/desktop check` passes.

- [x] **Round 2.3 — Hardened `createHardenedBrowserWindow` Factory & Fetch-Ball CSP Fix**
  - **Targets**: New `window-factory.ts`; all `15` `new BrowserWindow()` sites
    across `14` files (specifically closing gaps in `pet-fetch-ball-window.ts:L24`,
    `voice-device-electron.ts:L47,L74`, `voice-privacy-indicator-electron.ts:L18`,
    `plugin-toast.ts:L19`, `pet-session-info-window.ts:L40`,
    `pet-window-context-menu.ts:L740`, `voice-capture-electron.ts:L85`,
    `voice-media-player.ts:L215`, plus `windows.ts`, `pet-window.ts`,
    `plugin-js-host.ts`, `plugin-panels.ts`, `plugin-delivery.ts`,
    `voice-realtime-electron.ts`); immediate escaping & CSP fix in
    `pet-fetch-ball-document.ts`.
  - **Design & approach**:
    - Extract `createHardenedBrowserWindow(options, guards)` enforcing
      `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`,
      `webSecurity: true`, default-deny `will-navigate`, default-deny
      `setWindowOpenHandler`, and logged `render-process-gone` + `unresponsive`
      handlers automatically (with explicit typed overrides only where a window
      legitimately opens allowlisted external URLs or custom crash recovery).
    - Add an Oxlint / `check-architecture.mjs` rule banning raw
      `new BrowserWindow(` outside `window-factory.ts`.
    - Immediately fix the high-priority `pet-fetch-ball-document.ts` escaping
      bug (escape `label` and `imageUrl` and add strict CSP `<meta>` header;
      inline `<script>` moves into preload in Round 4.5).
  - **Audit pitfalls**:
    - Keep `windows.ts` dev-server URL navigation allowlist (when unpackaged
      `OPENPETS_RENDERER_URL` is set) and `pet-window.ts` `file://` temp HTML
      navigation rules working via explicit `allowNavigation` predicates.
    - Keep `plugin-js-host.ts`'s existing `unresponsive` + `render-process-gone`
      plugin crash recovery intact.
  - **Parallelizability**: Fully parallelizable with Rounds 2.1, 2.2, and 2.4.
  - **Definition of Done**: `100%` of `15` `BrowserWindow` sites use
    `createHardenedBrowserWindow()`, raw `new BrowserWindow` is banned by
    lint/architecture check, `pet-fetch-ball-document.ts` escapes all inputs and
    sets CSP, and `pnpm --filter @open-pets/desktop check` passes.

- [x] **Round 2.4 — Unified Shortcuts, Timer Lifecycle Registry & Teardown Completeness**
  - **Targets**: `voice-assistant-shortcut.ts` (195 LOC), `chat-shortcut.ts`
    (54 LOC), `pet-toggle-shortcut.ts` (54 LOC) → new `global-shortcut-service.ts`;
    new `lifecycle-registry.ts`; all `12` `setInterval` owner files (`15` timers);
    `lan-controller.ts` (`17` mutable singletons), `plugin-events-source.ts`
    (`L142–148`), `main.ts` (`L495, L524`), `logger.ts` (`11` mutable fields),
    `lifecycle.ts`.
  - **Design & approach**:
    - Consolidate the `3` shortcut modules into one `global-shortcut-service.ts`
      keyed by `"voice" | "chat" | "petToggle"` with unified `initialize`,
      `configure`, `snapshot`, `resolvePreference`, rollback protection on
      re-init, and `shutdownAll()` wired into `lifecycle.ts` (fixing the leak
      where `chat-shortcut` and `pet-toggle-shortcut` were never unregistered).
    - Add a small `LifecycleRegistry` / disposable bag helper for owner-scoped
      `setInterval`s (with `.unref()` applied where appropriate so background
      timers never stall process exit) and OS event listeners.
    - Close concrete teardown bugs:
      - Encapsulate `lan-controller.ts`'s `17` module-level `let`s into an
        explicit state container with `stopLanController()` and wire it into
        `lifecycle.ts`.
      - Fix `stopPluginEventSources()` in `plugin-events-source.ts` to remove
        its `6` `powerMonitor` listeners, `3` `screen` listeners, and clear
        `droppedFileTexts` on stop/restart.
      - Store and remove the `2` anonymous `powerMonitor.on("resume", ...)`
        listeners in `main.ts` (`L495, L524`) during shutdown.
      - Encapsulate `logger.ts` state behind a container with explicit
        `resetLoggerForTesting()`.
  - **Audit pitfalls**:
    - Respect exact shutdown ordering documented in [Desktop app](/desktop):
      stop `PetDisplayCoordinator` → unregister shortcuts & stop voice → stop
      Pet Assistant & Teams → stop LAN & plugins → stop remote-control & local
      IPC → destroy pet windows.
    - Do not `.unref()` timers whose active execution is relied on by standalone
      CLI/test processes without checking test expectations.
  - **Parallelizability**: Fully parallelizable with Rounds 2.1, 2.2, and 2.3.
  - **Definition of Done**: `1` unified shortcut service registered in
    `lifecycle.ts`, `lan-controller.ts` and `plugin-events-source.ts` teardown
    verified by unit tests (including start → stop → restart without duplicate
    OS listeners), all `15` intervals have explicit owner teardown, and
    `pnpm --filter @open-pets/desktop check` passes.

- [x] **Review Gate R2 — Security, Lifecycle & Main-Thread Audit**
  - **Exit criteria**: `100%` `BrowserWindow` hardening coverage (`0` raw
    `new BrowserWindow` outside `window-factory.ts`), `100%` host HTTP
    timeout/redirect/byte-cap coverage, verified teardown tests for shortcuts /
    LAN / plugin event sources / `powerMonitor`, measurable hot-path sync FS
    reduction, fresh `knip` report, and green `pnpm --filter @open-pets/desktop check`.

---

### Phase 3 — Domain Folder Organization (Pure Move PRs)

Goal: replace the flat `337`-file `apps/desktop/src/` layout and flat
`apps/desktop/tests/` layout with the target domain directories from Section 4.
**Rule:** Every Phase 3 round is a pure move + import-path + `codemap.md` PR —
zero logic refactors mixed in.

- [x] **Round 3.1 — Move Leaf Domains (`lan/`, `teams/`, `updates/`, `integrations/`, `studio/`, `app-launcher/`)** (`88fcaa8`)
  - **Targets**:
    - `lan/`: `lan-*.ts`
    - `teams/`: `team-*.ts`, `manager-check-in-*.ts` (`3` files)
    - `updates/`: `app-updater.ts`, `update-*.ts`, `pet-auto-updater.ts`,
      `whats-new.ts`, `announcements-*.ts`, `notification-feed.ts`, `feedback-*.ts`
    - `integrations/`: `agent-setup*.ts`, `agent-provisioning*.ts`,
      `agent-command-env.ts`, `claude-memory.ts`, `opencode-command.ts` (NOT
      `agent-activity-payload.ts`!)
    - `studio/`: `studio-client.ts`, `studio-contract.ts`, `studio-session.ts`,
      `studio-auth-link-protocol.ts`, `feed-timeline.ts`, `motion-unlocks-service.ts`
    - `app-launcher/`: `app-launcher-*.ts` (`5` files)
  - **Audit pitfalls**: Keep `agent-activity-payload.ts` for `plugins/` in Round
    3.3; update any dynamic string paths or test relative imports pointing to
    moved files.
  - **Parallelizability**: Execute sequentially `3.1 → 3.2 → 3.3 → 3.4 → 3.5`
    to avoid import-rewrite merge conflicts.
  - **Definition of Done**: All `6` leaf domains live in folders, matching
    `codemap.md` entries updated, `pnpm --filter @open-pets/desktop check` passes.

- [x] **Round 3.2 — Move `platform/` & `voice/`** (`c4678330`)
  - **Targets**:
    - `platform/`: `display.ts`, `window-tracker.ts`, `confinement-*.ts`,
      `wayland-*.ts`, `x11-*.ts`, `macos-desktop-windows.ts`,
      `startup-backend-policy.ts`, `capabilities.ts`, `terminal-focus.ts`,
      `window-chain.ts`, `window-occlusion.ts`, `window-position.ts`,
      `mouse-forwarding.ts`, `layer-shell-menu-selection.ts`,
      `pet-window-x11-map-core.ts`, `external-url-opener*.ts`,
      `system-metrics*.ts`
    - `voice/`: `voice-*.ts` (including `voice-shared-resources.ts` extracted in
      Round 1.3)
  - **Audit pitfalls**: Check `wayland-layer-backend.ts` helper binary path
    resolution (`__dirname` / `app.getAppPath()`) and `voice-realtime-electron.ts`
    preload path (`voice-realtime-preload.cjs`) so deeper folder depth does not
    break runtime asset lookup!
  - **Definition of Done**: `platform/` and `voice/` live in domain folders,
    helper/preload asset lookups pass tests, and `pnpm --filter @open-pets/desktop check` passes.

- [x] **Round 3.3 — Move `providers/`, `assistant/`, `ipc/`, and `plugins/`** (`786a9cf4`)
  - **Targets**:
    - `providers/`: `provider-*.ts`, `text-model-client.ts`
    - `assistant/`: `pet-assistant-*.ts`, `v5-conversation-store.ts`
    - `ipc/`: `local-ipc*.ts`, `lease-manager.ts`, `remote-control*.ts`
    - `plugins/`: `plugin-*.ts` (EXCEPT `plugin-platform-settings.ts` and
      `plugin-secrets.ts` → `state/`, `plugin-bubble-arbiter.ts` → `pets/` or
      `shared/`, and pure `plugin-session-descriptor.ts` → `shared/`),
      `bundled-plugins.ts`, `agent-activity-payload.ts`
  - **Audit pitfalls**:
    - **`apps/desktop/tsconfig.renderer.json` explicitly includes
      `"src/provider-contract.ts"`** — update its `include` entry to
      `"src/providers/provider-contract.ts"` in the same commit when moving
      `provider-contract.ts`!
    - Verify `plugin-js-host.ts:L125` (`plugin-sdk-preload.cjs`),
      `plugin-panels.ts:L69` (`panel-preload.cjs`), `plugin-delivery.ts:L720`
      (`assets/plugin-delivery-preload.cjs`), and `bundled-plugins.ts` path
      resolutions when moved one directory deeper!
    - Verify `check-plugin-sdk-conformance.ts` (moved in Round 0.4) import
      path to `plugins/plugin-sdk-routes.ts`.
  - **Definition of Done**: All `4` folders populated with zero broken preload
    or bundled-plugin paths, `pnpm --filter @open-pets/desktop check` passes.

- [x] **Round 3.4 — Move `pets/`, `state/`, `control-center/`, `shared/`, `app/` & Lock Domain Boundaries** (`b02013d4`)
  - **Targets**:
    - `shared/`: `atomic-json-store.ts`, `bounded-http.ts`, `window-factory.ts`,
      `lifecycle-registry.ts`, `logger.ts`, `plugin-session-descriptor.ts`,
      shared pure protocols & path helpers
    - `state/`: `app-state.ts`, `v5-domain.ts`, `companion-state.ts`,
      `preference-patch.ts`, `plugin-platform-settings.ts`, `plugin-secrets.ts`
    - `pets/`: remaining `pet-*.ts`, `companion-*.ts`, `default-pet-*.ts`,
      `agent-pet-*.ts`, `pinned-pet-*.ts`, `codex-*.ts`, `catalog*.ts`,
      `plugin-bubble-arbiter.ts`, `session-icons.ts`, `session-media-cache.ts`
      (keep `src/*.cjs` paths aligned with `vite.pet-preload.config.ts` until
      Round 5.2!)
    - `control-center/`: `windows.ts`, `control-center-*.ts`
    - `app/`: `main.ts`, `bootstrap.ts` (verify `package.json` `"main"` entry!),
      `lifecycle.ts`, `tray.ts`, `tray-voice-menu.ts`, `menu-icons.ts`,
      `assets.ts`, `state.ts`, `global-shortcut-service.ts`,
      `preferences-coordinator.ts`, `primary-companion-selection.ts`,
      `capture-session.ts`, `capture-image-core.ts`
    - Update `scripts/check-architecture.mjs` to enforce the Section 4 layer
      matrix (no upward imports, no unapproved cross-domain shortcuts).
  - **Audit pitfalls**:
    - **Entry point & packaging check**: `package.json` `"main"`,
      `dist/bootstrap.js`, `check-packaging-contract.ts`, and
      `vite.pet-preload.config.ts` (which imports `src/pet-chat-markdown.ts`,
      `src/pet-chat-view-state.ts`, `src/pet-alpha-hit-test.ts`, and the `4`
      `src/*.cjs` files) MUST be updated in the same commit!
    - Check `assets.ts` and `pet-paths.ts` relative paths to `apps/desktop/assets/`.
  - **Definition of Done**: `0` flat feature `.ts` files remain directly under
    `apps/desktop/src/`, domain-boundary rules pass with `0` exceptions,
    `pnpm --filter @open-pets/desktop check` and `package:dir` pass.

- [x] **Round 3.5 — Mirror Domain Folders in `apps/desktop/tests/`** (`9205ba45`)
  - **Targets**: `apps/desktop/tests/` (`264` `.test.ts` + `2` `.test.cjs` + `4`
    test helper `.ts` files + `fixtures/`), `apps/desktop/scripts/test-discovery.mjs`,
    `apps/desktop/tsconfig.tests.json`.
  - **Design & approach**: Move tests into domain subfolders mirroring `src/`
    (`tests/pets/`, `tests/plugins/`, `tests/voice/`, `tests/state/`, etc.).
    `test-discovery.mjs` already traverses subdirectories recursively
    (`recursive = true`); update any relative fixture/source imports inside
    moved tests and keep `test-discovery.test.mjs` green.
  - **Audit pitfalls**: Watch the `2` `.test.cjs` files
    (`pet-audio-preload.test.cjs`, `pet-body-activity.test.cjs`) and tests
    resolving `../assets/` or `../pet-preload.cjs` via `__dirname`.
  - **Definition of Done**: Tests mirror `src/` domains cleanly,
    `test-discovery.test.mjs` and `pnpm --filter @open-pets/desktop check` pass.

- [x] **Review Gate R3 — Boundary, Packaging & Codemap Review**
  - **Exit criteria**: Run `pnpm --filter @open-pets/desktop package:dir`
    (`check-packaging-contract`), verify `scripts/check-architecture.mjs` passes
    with strict domain-boundary enforcement and `0` exceptions, verify
    `apps/desktop/codemap.md`, `apps/desktop/src/codemap.md`, and affected
    `docs/*.md` paths match the moved layout, and log Phase 3 deltas.

---

### Phase 4 — Split God Files, Unify Carriers & Prune Legacy Debt

Goal: decompose mega-files cleanly inside their new domain folders, unify
overlapping companion carriers and `pet-window.ts` state, extract static pet CSS
and safe HTML builders, and prune dead V2/V4 runtime code per the Forward-Only
Product Direction in `AGENTS.md`.

- [x] **Round 4.1 — Split `state/app-state.ts` (2,224 LOC, 49 Exports)** (`ae3a951a`)
  - **Targets**: `src/state/app-state.ts` → `state-store.ts`,
    `companions-state.ts`, `preferences-state.ts`, `motion-progress-state.ts`,
    `installed-pets-state.ts`, `activity-counters-state.ts`.
  - **Design & approach**: Split along the `6` verified slices (all backed by
    `shared/atomic-json-store.ts` from Round 2.1):
    1. **Domain lifecycle & startup lock (`state-store.ts`)**: `initializeAppState`,
       V5 domain root/origin, startup install lock, `readStateFile`,
       `commitState` / `serializeState`.
    2. **Companions (`companions-state.ts`)**: `getCompanionSnapshot`,
       `subscribeCompanions`, `ensureCompanion`, `setPrimaryCompanion`,
       `updateCompanion`, `setPluginPresenter`, `setCompanionDesktopPosition`,
       `sanitizeCompanionsSnapshot`.
    3. **Preferences (`preferences-state.ts`)**: `updatePreferences`,
       onboarding, whats-new, flip, wardrobe prefs, enabled activities,
       favorites, pool order, pinned pets, physics getters, insights `deviceId`,
       feedback name, command path validation.
    4. **Motion progress & catalog metadata cache (`motion-progress-state.ts`)**:
       `~250` LOC self-contained unlock-rule normalizers, fetch-round counters,
       unlocked records, and installed pet catalog metadata.
    5. **Installed pets & disk discovery (`installed-pets-state.ts`)**:
       install/upsert/team-pet/remove/broken state mutations, availability
       refresh, disk discovery, file validation, bounded manifest reads.
    6. **Local dashboard activity counters (`activity-counters-state.ts`)**:
       `recordOpenPetsActivity` + coalesced persistence + counter normalizers.
  - **Audit pitfalls**: Preserve the exact persisted JSON schema on disk, the
    `catalogVersion` compatibility check (`L2150`, see Round 4.4), and
    subscriber notification ordering.
  - **Parallelizability**: Can run in parallel with Rounds 4.2, 4.3, and 4.4.
  - **Definition of Done**: Consumers import focused state slices (thin barrel
    optional only if needed temporarily, pruned before `R4`), no state file
    exceeds `~500` LOC, and `pnpm --filter @open-pets/desktop check` passes.

- [x] **Round 4.2 — Split `control-center/windows.ts` (1,524 LOC, 34 Inline IPC Routes, 3 Inline Protocols)** (`007fe5c9`)
  - **Targets**: `src/control-center/windows.ts` → `control-center-window.ts`,
    `control-center-protocols.ts`, plus `6` IPC route extractions (merging
    unified updates into `control-center-updates-ipc.ts` and extracting
    `control-center-settings-ipc.ts`, `control-center-teams-ipc.ts`,
    `control-center-ai-setup-ipc.ts`, `control-center-voice-devices-ipc.ts`,
    `control-center-history-ipc.ts`).
  - **Design & approach**:
    - Move all `34` remaining inline `ipcMain.handle` routes out of
      `installInternalUiHandlers()` into the `6` groups (`Settings & Preferences`
      `7`–`8`, `Teams & Manager Check-ins` `10` + `open-organizations-page`,
      `Unified Updates` `5` merged into `control-center-updates-ipc.ts`,
      `AI Setup` `4`, `Voice Devices` `3`, `Conversation History` `3`).
    - Extract the `3` inline custom protocol registrations (`openpets-codex:`,
      `openpets-installed:` with `activity`/`clip`/`spritesheet` hosts,
      `openpets-pet-preview:`) plus `getDefaultPetPreviewSpriteInfo` /
      `getInstalledPetPreviewInfo` (`L1467–1515`) into
      `control-center-protocols.ts` (keeping delegated
      `registerPluginAssetProtocol` and pet-only `registerSessionMediaProtocol`
      wiring explicit).
    - Delete confirmed dead code in `windows.ts`: unused imports `realpath`,
      `resolve`, `relative`, `sharp`, and unreferenced helpers `pluginUiError`
      (`L1420`) and `pluginUiSoundError` (`L1424`).
  - **Audit pitfalls**:
    - Keep `openpets-session-media:` pet-window-only (intentionally absent from
      Control Center CSP in `vite.config.ts` and `renderer/index.html`).
    - Preserve exact IPC channel names and sender authorization checks so Phase
      5.1 can wrap them cleanly with `ControlCenterIpcContract`.
  - **Parallelizability**: Can run in parallel with Rounds 4.1, 4.3, and 4.4.
  - **Definition of Done**: `control-center-window.ts` owns only Control Center
    `BrowserWindow` lifecycle, routing, and push broadcasts (`0` inline domain
    `ipcMain.handle` routes, `0` inline protocol parsers), and
    `pnpm --filter @open-pets/desktop check` passes.

- [x] **Round 4.3 — Split `plugins/` Core (`plugin-service.ts`, `plugin-sdk-bridge.ts`, `plugin-delivery.ts`) & Prune Plugin V1/V2 Legacy Debt** (`f81b4d2b`)
  - **Targets**: `plugin-service.ts` (2,233 LOC), `plugin-sdk-bridge.ts`
    (1,940 LOC), `plugin-delivery.ts` (995 LOC), `plugin-js-host.ts`,
    `plugin-manifest.ts`, `plugin-catalog.ts`, `plugin-catalog-validation.ts`,
    stale `catalog.v1.json` entries in `apps/desktop/codemap.md` / `src/codemap.md`.
  - **Design & approach**:
    - **4-way split of `plugin-service.ts`**:
      1. `plugin-installer.ts`: catalog/marketplace install, update, uninstall,
         background update loop, bundled seeding/recovery, local dev loader, FS
         swap helpers (`replaceInstallDirectory`, `ensureRealDirectory`).
      2. `plugin-snapshot.ts`: safe UI/menu projections (`getSnapshot`,
         `getCatalogSnapshot`, sprite previews, icon data URLs, README reads,
         localized command/config text, default-pet menu items).
      3. `plugin-dialogs.ts`: native permission/file/sound dialogs (eliminating
         all `3` dynamic `import("electron")` calls at `L2152, L2157, L2228`).
      4. `plugin-service.ts` (`~400` LOC thin facade): lifecycle (`start`/`stop`),
         `#catalogMutations` lock, enable/disable/config/command delegation;
         convert `initializePluginService()`'s `15` positional args to a typed
         `PluginServiceOptions` object; **fix the silent `PluginService.#log`
         no-op bug (`L1814–1817`)** by wiring `runtimeLogger` directly.
    - **4-way split of `plugin-sdk-bridge.ts`**:
      1. `plugin-storage-store.ts`: `JsonPluginStorageStore` (backed by
         `shared/atomic-json-store.ts`) + `MemoryPluginStorageStore`.
      2. `plugin-sdk-schedule.ts`: daily/cron parsers + schedule namespace.
      3. `plugin-sdk-validators.ts`: `~450` LOC pure validators (`validateBubble*`,
         `validateCommand*`, `validateOauthConfig`, `validateAiRequest`,
         `validateMoveBy`/`Wander`, `renderLimitedMarkdown`, `normalizeJson`).
      4. `plugin-sdk-default-capabilities.ts`: `createDefaultPluginHostCapabilities`.
      - Leaves `PluginSdkBridge` (`~500` LOC) owning only `#apiGenerations`,
        permission gates, `trackNetworkRequest` abort lifecycle, assistant
        capability handles, and namespace wiring.
    - **2-way split of `plugin-delivery.ts`**: pure `plugin-delivery-core.ts`
      (`AirmailQueueManager`) + `plugin-delivery-window.ts` (Electron driver).
    - **Prune dead plugin V1/V2 & declarative runtime code** (kept inside
      `plugins/` so Round 4.3 and Round 4.4 stay strictly domain-disjoint):
      1. Remove `~150+` LOC of dead declarative / manifest v1/v2 validators in
         `plugin-manifest.ts` and `plugin-service.ts` (`L1711, L1775`), keeping
         only a minimal early compatibility rejection for older manifests.
      2. Remove dead Plugin Catalog v1 and `"declarative"` branches in
         `plugin-catalog-validation.ts`, drop redundant `pluginCatalogV2Url`
         alias in `plugin-catalog.ts`, and fix stale `apps/desktop/codemap.md` /
         `src/codemap.md` citations of `catalog.v1.json`.
      3. Fix `plugin-js-host.ts:L269` `configDisposers` cleanup on `stop()`, and
         verify/prune legacy `http.fetch` SDK alias (`plugin-js-host.ts:L309`,
         `plugin-sdk-bridge.ts:L1034`) if `0` SDK4 official plugins use it.
  - **Audit pitfalls**:
    - Preserve `#catalogMutations` per-ID serialization and
      `#pendingCatalogDisables` race guard across `plugin-service.ts` and
      `plugin-installer.ts`.
    - **Must-keep persisted compatibility**: Keep `plugin-manifest.ts`
      `legacyDefaultAuthScopeEntries` (`L181, L291–341`) for persisted plugin
      records created before `approvedAuthScopes`.
  - **Parallelizability**: Strictly inside `plugins/`; fully parallelizable with
    Rounds 4.1 (`state/`), 4.2 (`control-center/`), and 4.4 (`pets/`).
  - **Definition of Done**: `plugin-service.ts` and `plugin-sdk-bridge.ts` are
    focused orchestrators under `~550` LOC each, `PluginService.#log` actually
    logs, dead plugin V1/V2/declarative branches are pruned, `0`
    `import("electron")` dynamic imports remain in `plugins/`, and
    `pnpm --filter @open-pets/desktop check` passes.

- [x] **Round 4.4 — Unify Pet Carriers, Split `pet-window.ts` (1,436 LOC) & Prune Pet V2/V4 Legacy Debt** (`5d006819`)
  - **Targets**: `companion-carrier.ts` (836 LOC), `companion-carriers.ts`,
    `default-pet-controller.ts`, `pinned-pet-controller.ts`,
    `agent-pet-controller.ts`, `lan-pet-controller.ts`, `pinned-pets.ts`,
    `pet-window.ts` (1,436 LOC), `catalog.ts`, `catalog-remote.ts`.
  - **Design & approach**:
    - **Carrier consolidation** (resolving the `improvements.md` carrier item):
      1. Collapse redundant thin wrappers `default-pet-controller.ts` (69 LOC)
         and `pinned-pet-controller.ts` (55 LOC) into `companion-carriers.ts`
         (removing duplicate `disposeCompanionCarriers()` calls).
      2. Split `companion-carrier.ts` (836 LOC) into
         `companion-window-carrier.ts` (window/position lifecycle),
         `companion-movement.ts` (wander/roaming/reclamp), and
         `companion-presentation-bridge.ts` (transient/bubble presentation).
      3. Rename `createAgentPetWindow` → `createEphemeralPetWindow` for
         `lan-pet-controller.ts` (its sole caller) and have `lan-pet-controller.ts`
         reuse `createPetTransientPresentation` instead of hand-rolling timers.
    - **`pet-window.ts` decomposition**:
      1. **First**, replace the `26` scattered module-level `WeakMap`/`WeakSet`/`Set`
         maps (`L53–87, L448, L495–496`) with **one** unified
         `WeakMap<BrowserWindow, PetWindowRecord>` registry.
      2. Then split into `pet-window-factory.ts`, `pet-window-loader.ts`,
         `pet-window-body-bridge.ts`, `pet-window-shape-linux.ts` (merging the
         near-duplicate `applyLinuxPetWindowShape` and
         `applyLinuxPetWindowShapeWithExpansion`), and `pet-window-media.ts`.
    - **Safe-to-prune pet V2/V4 legacy runtime code**:
      1. **Fix `catalog.ts` production fixture leak (`L225, L248–260`)**: gate
         `catalog.v2.fixture.json` strictly behind tests/explicit dev flag and
         retire runtime V2 remote fallback (`catalogUrl`, `getV2Catalog`) while
         keeping `validateCatalogV2` in `@open-pets/pet-format` for older app
         versions and contract tests.
      2. Delete dead `planPinnedPets()` (`0` runtime callers) and fold the `3`
         normalizers from `pinned-pets.ts` into the V4 state normalizer.
  - **Audit pitfalls (MUST-KEEP persisted compatibility — do NOT break!)**:
    - **Keep `v5-domain.ts`** (`prepareV5Domain`) and `companion-state.ts`
      (`normalizeCompanions` legacy param) for V4 → V5 user-profile upgrades.
    - **Do NOT blindly change `catalogVersion: 2`** in `pet-installation.ts`
      (`L132, L204, L272`) unless `app-state.ts:L2150` is migrated to accept
      `2 | 3` first (otherwise persisted `source` metadata is silently stripped!).
    - **Keep `codex-pet-migration.ts`** (safe one-time V2 marker repair; may
      record a completion flag to avoid per-startup disk checks).
    - **Keep `whats-new.ts`** untouched (clean, no legacy debt).
    - Unify `pet-window.ts`'s `26` WeakMaps **before** splitting files so state
      is never scattered across `5` files.
  - **Parallelizability**: Strictly inside `pets/` (plus `lan-pet-controller.ts`
    caller update); fully parallelizable with Rounds 4.1, 4.2, and 4.3; run
    before Round 4.5.
  - **Definition of Done**: Single persistent carrier facade, `pet-window.ts`
    uses `1` `WeakMap<BrowserWindow, PetWindowRecord>` split across `5` focused
    modules, dead pet V2/V4 runtime branches pruned without breaking V4 → V5
    migration tests, offline production catalog never serves test fixtures, and
    `pnpm --filter @open-pets/desktop check` passes.

- [x] **Round 4.5 — Extract `pet-window-styles.ts` CSS (2,712 LOC), Unify HTML Builders & Split Remaining Domain Hubs** (`0162cb0`, `9b956a02`, `01cefd2f`)
  - **Targets**: `pet-window-styles.ts` (2,712 LOC), all `10` raw HTML builders
    (`pet-window-document.ts`, `pet-session-info-window.ts`,
    `pet-fetch-ball-document.ts`, `pet-window-context-menu.ts`,
    `plugin-delivery.ts`, `plugin-js-host.ts`, `plugin-oauth.ts`,
    `plugin-toast.ts`, `voice-privacy-indicator-electron.ts`, `plugin-assets.ts`),
    plus remaining domain god files: `local-ipc-management.ts` (1,025 LOC),
    `team-service.ts` (1,021 LOC), `team-api-client.ts` (989 LOC),
    `agent-setup.ts` (780 LOC), `pet-assistant-service.ts` (769 LOC),
    `app-updater.ts` (760 LOC), `wayland-layer-backend.ts` (733 LOC),
    `local-ipc-paths.ts`, `window-tracker.ts`, `capabilities.ts`, and
    `pet-install-transaction.ts` (`L687–718` optional shared `fs-private-guards.ts`).
  - **Design & approach**:
    - **Static CSS extraction**: Move the `95%+` static CSS out of
      `createPetWindowCss` and `createSessionOverlayCss` into real `.css` assets
      (`pet-window.css`, `pet-session-overlay.css`, `pet-bubble-dark.css`)
      loaded as build-time or startup-cached raw strings and inlined into
      `<style>`, paired with a tiny `:root` CSS-variable block (`--pet-opacity`,
      `--play-state`, `--pinned-hud-lift`, `--bubble-scale`, `--pet-drag-region`,
      `--hud-scale`, `--session-*`, `@font-face` emoji URL), a
      `data-bubble-theme="light|dark|system"` attribute, and the tiny generated
      sprite-row/gaze helpers.
    - **Unified `shared/html-document.ts`**: Centralize `escapeHtml` (removing
      `5` copies) and `buildHtmlDocument({ title, csp, styles, body })` with
      mandatory CSP across all `10` HTML builders. Move inline `<script>`s out
      of `pet-fetch-ball-document.ts` (into `pet-fetch-ball-preload`) and
      `pet-window-context-menu.ts:L860` (`buildPluginCommandFormUrl` → into
      `plugin-command-form-preload`) so CSP drops `'unsafe-inline'` scripts.
      Harden `pet-session-info-window.ts` (stop sync `readFileSync` raw `<svg>`
      injection and fix `L506` quote-breaking attribute injection).
    - **Remaining domain splits**:
      - `local-ipc-management.ts`: split `750`-LOC `createLocalIpcManagementHandlers`
        by domain (`local-ipc-pets.ts`, `local-ipc-plugins.ts`,
        `local-ipc-providers.ts`, `local-ipc-settings.ts`).
      - `team-service.ts` → `team-enrollment.ts`, `team-pack-sync.ts`, thin
        `team-service.ts`; `team-api-client.ts` → extract `335`-LOC Manager
        Check-ins validators (`L654–989`) into pure `teams/manager-check-in-contract.ts`.
      - `agent-setup.ts` → extract `agent-command-runner.ts`.
      - `pet-assistant-service.ts` → extract pure `pet-assistant-prompt.ts`,
        `pet-assistant-tool-validation.ts`, and realtime session bridge.
      - `app-updater.ts` → extract OS writability/codesign probes (`L715–751`)
        into `app-update-capability.ts`.
      - `wayland-layer-backend.ts` → split helper process + Unix-socket binary
        protocol (`wayland-layer-client.ts`) from `BrowserWindow` monkey-patching
        (`wayland-layer-window-adapter.ts`).
      - **`platform/` OS adapter seams** (reducing scattered `process.platform`
        checks): extract `platform/runtime-paths.ts` (OS IPC discovery/socket
        paths from `local-ipc-paths.ts`) and `platform/window-backend.ts`
        (adapter interface unifying `window-tracker.ts`, `capabilities.ts`,
        `macos-desktop-windows.ts`, `wayland-layer-backend.ts`, and
        `x11-pet-window-state.ts`), leaving `agent-setup.ts` platform switches
        inside `integrations/`.
  - **Audit pitfalls**:
    - **Do NOT use `<link rel="stylesheet" href="file://...">`** in pet windows:
      `pet-window-document.ts:L23` sets `style-src 'unsafe-inline'` without
      `file:`, AND `pet-content-stage.cjs:L177` (`replaceStage`) parses
      `state.documentHtml` via `DOMParser` to swap `<style>` in place, AND
      `pet-window.ts:L1398` writes standalone temp HTML under
      `userData/rendered-pets/`. Inlining startup-cached `.css` strings into
      `<style>` preserves all `3` invariants cleanly.
    - If `.css` files are read from disk at runtime, add them to
      `electron-builder.yml` and assert their presence in
      `check-packaging-contract.ts`.
  - **Parallelizability**: Sub-splits (`styles/HTML`, `local-ipc`, `teams`,
    `integrations`, `assistant`, `updates`, `platform/wayland`) are
    domain-disjoint and can be parallelized across `/swarm` workers.
  - **Definition of Done**: Static pet CSS lives in `.css` files, `0` inline
    `<script>` tags remain in main-process HTML builders, all `10` builders use
    `shared/html-document.ts`, no top-level function exceeds `~200` LOC without
    justification, and `pnpm --filter @open-pets/desktop check` + `package:dir`
    pass.

- [x] **Review Gate R4 — Architecture, Complexity & Dead-Code Deep Review**
  - **Exit criteria**: Re-run `report-restructuring-metrics.mjs` and `knip`
    (prune dead exports introduced during splits); run a structured code review
    (e.g. `greptile review`) across Phase 4 modules to catch half-migrated paths
    or premature abstractions; verify `docs/pets.md`, `docs/plugins.md`,
    `docs/pet-animations.md`, and `codemap.md` are synced; adjust Phase 5–6
    scopes if needed and log deltas.

---

### Phase 5 — Typed IPC Contract & TypeScript Preloads

Goal: achieve end-to-end compile-time IPC checking (`Main ↔ Preload ↔ Renderer`),
eliminate all `17` duplicated renderer `*Api` interfaces, and convert `pet-preload.cjs`
(`2,642` LOC) plus all other `.cjs` preloads and pet runtime scripts into
modular, self-contained TypeScript bundles.

- [x] **Round 5.1 — Shared `ControlCenterIpcContract` & Typed Control Center Preload** (*completed on `main` at `21decd03`*)
  - **Targets**: New `src/ipc/control-center-ipc-contract.ts` (zero Node/Electron
    imports); `apps/desktop/tsconfig.json`, `apps/desktop/tsconfig.renderer.json`,
    `apps/desktop/tsconfig.preload.json` (new), `apps/desktop/package.json`;
    `src/control-center/control-center-*-ipc.ts`;
    `control-center-preload.cjs` (279 LOC) → `src/preload/control-center-preload.ts`;
    `renderer/src/control-center-api.ts`, `renderer/src/global.d.ts` (new),
    `renderer/src/main.tsx` (`L172–501`), and all `17` partial `*Api` files.
  - **Design & approach**:
    - **TypeScript config split for shared contracts & DOM preloads**:
      - Add `"src/ipc/control-center-ipc-contract.ts"` and
        `"src/control-center/control-center-route.ts"` to
        `tsconfig.renderer.json` `include` (both `tsconfig.json` and
        `tsconfig.renderer.json` share `"rootDir": "src"`).
      - Exclude `"src/preload/**"` from `tsconfig.json` (which targets Node lib
        without DOM) and add a dedicated `apps/desktop/tsconfig.preload.json`
        (`"lib": ["ES2022", "DOM", "DOM.Iterable"]`, `"noEmit": true`) wired
        into `pnpm typecheck` so all preload TS modules typecheck cleanly with
        DOM + Electron types.
    - Define `ControlCenterInvokeMap` (all `168` invoke channels: `{ args, result }`)
      and `ControlCenterEventMap` (all `17` push channels: payload) in
      `src/ipc/control-center-ipc-contract.ts`, deriving `ControlCenterApi`
      mechanically with zero false `?` optionality (fixing `46` falsely optional
      methods).
    - Add a thin typed main registrar `createTypedControlCenterRegistrar(ipcMain, authorizeSender)`
      to replace the `13×` `{ registerHandle, authorizeSender }` boilerplate and
      enforce compile-time channel + argument + return checking on every handler.
    - Migrate `control-center-preload.cjs` → `src/preload/control-center-preload.ts`
      implementing `ControlCenterApi` via typed `invoke<K>()` / `on<K>()`,
      bundled as a single self-contained CJS file (`dist/preloads/control-center-preload.cjs`).
    - Make `renderer/src/control-center-api.ts` the sole typed accessor
      (`Window.openPetsControlCenter: ControlCenterApi` in `global.d.ts`),
      removing all `4` `window as unknown` casts and replacing the `17` hand-written
      `*Api` interfaces with `Pick<ControlCenterApi, ...>` slices.
    - Fix concrete contract drift discovered in audit:
      - Add missing `approveTeamPluginPermissions` & `setTeamPluginEnabled` to
        `ControlCenterApi`.
      - Decide and either wire or remove the `3` unreferenced IPC routes
        (`getPluginCatalogSnapshot`, `getCodexPets`, `importCodexPet`, updating
        their unit tests if removed).
      - Delete duplicated, drifted `TeamsSnapshot` (missing `9` fields),
        `ManagerCheckIn*`, and `Route` / `ControlCenterRouteTarget` copies from
        `renderer/src/main.tsx`, importing directly from `teams-types.ts` and
        shared `control-center-route.ts` (fixing missing `feedbackCategory` /
        `feedbackCompose` / `feedbackPostId` parsing).
  - **Audit pitfalls**:
    - Keep `control-center-ipc-contract.ts` strictly free of Node/Electron
      imports so Vite's renderer build never pulls in main-process modules.
    - Update `windows.ts:L1434` (`getControlCenterPreloadPath`),
      `electron-builder.yml`, `run-tests.mjs` `preloadChecks`, and
      `check-packaging-contract.ts` in lockstep when moving the preload output
      to `dist/preloads/`.
  - **Parallelizability**: Fully parallelizable with Round 5.2!
  - **Definition of Done**: Changing any IPC channel return type in main breaks
    `pnpm typecheck` in renderer; `0` duplicated `*Api` interfaces or `window as unknown`
    casts remain; `pnpm --filter @open-pets/desktop check` passes.

- [x] **Round 5.2 — Migrate `pet-preload.cjs` (2,642 LOC), `src/*.cjs` & `pet-session/*.cjs` to TypeScript** (*completed on `main` at `e8c142dd`: decomposed into `src/preload/pet-preload.ts`, `src/preload/pet/*`, and `src/preload/pet-session/*`, all `< 1,000` LOC; `0` flat `src/*.cjs` files; all 7 coupled tests migrated to TS imports*)
  - **Targets**: `apps/desktop/pet-preload.cjs` (2,642 LOC), `4` `src/*.cjs`
    (`pet-body-coordinator.cjs` 718, `pet-content-stage.cjs` 274,
    `pet-motion-player.cjs` 269, `pet-activity-player.cjs` 94), `7`
    `apps/desktop/pet-session/*.cjs` (3,552 LOC), `pet-tts-helper.cjs` (27),
    `layer-shell-menu-click.cjs` (11), `vite.pet-preload.config.ts`, plus `7`
    tests that directly `require()` `.cjs` sources (`pet-audio-preload.test.cjs`,
    `pet-body-activity.test.cjs`, `pet-activity-player.test.ts`,
    `pet-content-stage.test.ts`, `pet-motion-player.test.ts`,
    `layer-shell-menu-click.test.ts`, `voice-playback.test.ts`).
  - **Design & approach**:
    - Decompose `pet-preload.cjs` into `7` cohesive TypeScript modules under
      `src/preload/pet/`:
      1. `pet-body-bridge.ts` (`~150` LOC)
      2. `pet-hit-test-and-drag.ts` (`~240` LOC)
      3. `pet-senses-and-bubbles.ts` (`~100` LOC)
      4. `pet-chat-overlay.ts` (`1,083` LOC — split into `chat-panel-view.ts` +
         `chat-voice-controls.ts`)
      5. `pet-checkin-overlay.ts` (`~600` LOC)
      6. `pet-media-and-overrides.ts` (`~245` LOC; remove pre-bundling inline
         `pet-tts-helper` try/catch fallback at `L159–182`)
      7. `pet-layer-shell-menu.ts` (`~90` LOC)
    - Convert the `4` `src/*.cjs` modules, `7` `pet-session/*.cjs` modules,
      `pet-tts-helper.cjs`, and `layer-shell-menu-click.cjs` to TypeScript under
      `src/preload/pet/` and `src/preload/pet-session/`.
    - Update the `7` coupled tests to import compiled `.test-dist/` TS modules
      directly (testing modular TS handlers instead of evaluating the
      `2,642`-LOC monolith).
  - **Audit pitfalls**:
    - **Sandboxed preload single-file constraint**: Electron windows with
      `sandbox: true` **cannot** `require("./chunk-xxx.cjs")` at runtime. The
      pet preload bundle MUST emit a single self-contained CJS file with only
      `external: ["electron"]`.
    - **DOM lib typing**: Ensure `tsconfig.preload.json` (introduced in Round
      5.1, or created here if running `5.2` in parallel — coordinate the
      `tsconfig.json` exclude + `tsconfig.preload.json` addition first) covers
      `src/preload/**/*.ts`.
    - Keep `pet-window.ts:L767` (`dist/pet-preload.cjs` or `dist/preloads/pet-preload.cjs`)
      and `check-packaging-contract.ts` synchronized.
  - **Parallelizability**: Fully parallelizable with Round 5.1!
  - **Definition of Done**: `0` untyped `.cjs` runtime sources remain in `src/`,
    `pet-session/`, or root `pet-preload.cjs`; all `7` migrated tests pass;
    `pnpm --filter @open-pets/desktop check` passes.

- [x] **Round 5.3 — Consolidate, Type & Harden Remaining 6 Preloads** (*completed: all 8 preloads in `src/preload/` compile to self-contained `dist/preloads/*.cjs` bundles with zero relative `require()`; `plugin-command-form-preload` hardened with `additionalArguments` token channel derivation; `0` untyped runtime `.cjs` files remain*)
  - **Targets**: `plugin-sdk-preload.cjs` (358 LOC), `panel-preload.cjs` (17),
    `pet-fetch-ball-preload.cjs` (7), `plugin-command-form-preload.cjs` (7),
    `voice-realtime-preload.cjs` (27), `assets/plugin-delivery-preload.cjs` (46);
    multi-entry preload build script (`scripts/build-preloads.mjs` or Vite/esbuild
    sequential single-file bundler); `electron-builder.yml` (`L17–24`);
    `check-packaging-contract.ts` (`L54–71, L122`); `check-plugin-sdk-conformance.ts`
    (`L44`); `run-tests.mjs` `preloadChecks`; all `8` preload call sites.
  - **Design & approach**:
    - Convert all `6` remaining preloads into TypeScript under `src/preload/`
      and compile every preload entry into a single self-contained CJS bundle
      under `dist/preloads/*.cjs` (using esbuild or sequential Vite builds with
      `inlineDynamicImports: true` and `external: ["electron"]` so zero shared
      relative chunks are emitted).
    - **Close the `plugin-command-form-preload` security gap**: validate the
      allowed channel prefix or derive the target channel from a main-supplied
      process arg token instead of forwarding arbitrary renderer-supplied
      `channel` strings to `ipcRenderer.invoke`/`send`.
    - Update `electron-builder.yml` (dropping individual root `.cjs` entries
      now covered by `dist/**`), all `8` `BrowserWindow` preload paths,
      `check-packaging-contract.ts`, `check-plugin-sdk-conformance.ts` (VM
      conformance test against built `dist/preloads/plugin-sdk-preload.cjs`),
      and `run-tests.mjs` (`node --check` on all `8` built preloads).
    - Verify Control Center CSP stays in lockstep across `apps/desktop/vite.config.ts`
      and `apps/desktop/src/renderer/index.html`.
  - **Audit pitfalls**:
    - Never use Vite `lib` mode multi-entry with shared chunk splitting for
      Electron sandboxed preloads — verify every emitted `dist/preloads/*.cjs`
      contains zero relative `require("./...")` calls!
    - `check-plugin-sdk-conformance.ts` executes the shipped `plugin-sdk-preload.cjs`
      inside a Node `vm`; keep its CJS output compatible with `vm` execution.
  - **Parallelizability**: Runs after Rounds 5.1 and 5.2.
  - **Definition of Done**: All `8` preload sources live in `src/preload/` as
    strict TypeScript, emit self-contained `dist/preloads/*.cjs` bundles, pass
    `check-plugin-sdk-conformance`, `check-packaging-contract`, `package:dir`,
    and `pnpm --filter @open-pets/desktop check`.

- [x] **Review Gate R5 — IPC Boundary & Preload Smoke Review** (*verified clean across full desktop `check` [274 behavior + 4 contract + 4 desktop checks including `check-plugin-sdk-conformance` VM execution against `dist/preloads/plugin-sdk-preload.cjs`], `typecheck`, `metrics` [`0` untyped runtime `.cjs` files, `0` flat `src/*.ts/*.cjs`], `docs:build`, and `electron-builder --dir` `app.asar` inspection confirming all 8 `/dist/preloads/*.cjs` bundles with zero root `/*.cjs` files; ad-hoc macOS `--dir` omits `app-update.yml` outside signed release builds*)
  - **Exit criteria**: Verify compile-time IPC breakage detection (`Main → Preload → Renderer`);
    confirm zero relative `require("./...")` calls inside any emitted
    `dist/preloads/*.cjs`; run `pnpm --filter @open-pets/desktop package:dir`;
    smoke-test the Control Center, pet window (drag, chat, check-in, fetch ball),
    command form, and JS plugin host; log Phase 5 deltas.

---

### Phase 6 — Renderer Core Decomposition & i18n Hygiene

Goal: decompose the `2,049`-LOC Control Center root and `6` mega feature pages,
fix verified React subscription/re-fetch/accessibility bugs, split the `678.7 KB`
JS bundle by route, prune `446` dead i18n keys, and enforce locale parity.

- [x] **Round 6.1 — Decompose `renderer/src/main.tsx` (2,049 LOC) & Add Route Chunking**
  - **Targets**: `apps/desktop/src/renderer/src/main.tsx` (`41` `useState`, `15`
    `useEffect`, `20` `useCallback`, `11` `useRef`), `apps/desktop/vite.config.ts`,
    new hooks/components under `renderer/src/shell/`, `renderer/src/pets/`,
    `renderer/src/integrations/`.
  - **Design & approach**:
    - Extract `5` cohesive units out of `main.tsx` (shrinking it to a `~180`-LOC
      shell + route dispatcher):
      1. `useControlCenterRouter()`: URL query parsing, `onRouteChange`
         subscription, and deep-link state using shared `control-center-route.ts`.
      2. `usePromoDialogs()`: `WhatsNewHost` / `UpdateHost` / `AnnouncementsHost`
         arbitration (`What's New > Update prompt > Announcement modal`).
      3. `usePetsCatalogStore()` (or `PetsCatalogContext` + `useReducer`): owns
         the `~950` LOC of Pets/Catalog state (`L723–1682`), page hydration, and
         optimistic favorite queue.
      4. `useMotionUnlocks()`: `motionUnlocks`, `claimingTargetKey`, window-focus
         and `limited_claim` boundary timers (`L805–911`).
      5. `integrations/RemoteTokenHandoffModal.tsx` (`L536–706`), replacing its
         `4` uncleaned copy-reset `setTimeout`s (`L567, L576, L585, L594`) with
         a shared `useCopyFeedback()` hook.
    - Delete confirmed dead code in `main.tsx`: unused imports `PetImage`,
      `SpriteFrame`, `PetPreviewCard` (`L49`) and unused inline SVGs
      `SetDefaultIcon` (`L414`), `ShieldIcon` (`L429`), `SparklesIcon` (`L476`).
    - **Fix `TeamsView` re-fetch & listener thrashing bug (`L1907–1914`)**: pass
      a memoized or stable `api` reference instead of creating a fresh
      `{ ...api, onRouteChange: ... }` object literal on every render.
    - **Fix double settings fetch (`main.tsx:L2023` + `SettingsPage.tsx:L113`)**:
      own settings/i18n refresh in one shared hook/context instead of both `App`
      and `SettingsPage` independently subscribing and refetching.
    - **Route-level bundle splitting**: Wrap the `9` top-level route pages in
      `React.lazy` + `Suspense` and configure `manualChunks` in
      `apps/desktop/vite.config.ts` for `react` and `@tabler/icons-react` to
      shrink the initial `678.7 KB` boot chunk.
  - **Audit pitfalls**: Preserve Control Center CSP (`vite.config.ts` and
    `renderer/index.html`) when adding Vite dynamic chunk imports; verify
    packaged `file://` / `dist/renderer/` lazy chunk resolution in `package:dir`.
  - **Parallelizability**: Can run in parallel with Round 6.3; precedes Round 6.2.
  - **Definition of Done**: `main.tsx` is under `~250` LOC, `TeamsView` no
    longer re-fetches on unrelated parent renders, initial JS chunk drops
    measurably from `678.7 KB`, and `pnpm --filter @open-pets/desktop check` passes.

- [x] **Round 6.2 — Split the 6 Mega Feature Pages & Consolidate UI Primitives**
  - **Targets**:
    1. `pets/PetDetailPage.tsx` (1,920 LOC, `16` top-level components) →
       `PetPreviewPanel.tsx`, `PetOutfitPanel.tsx`, `PetAboutPanel.tsx`,
       `PetAnimationsTab.tsx`, `PetBehaviorTab.tsx`, `use-pet-animations.ts`.
    2. `plugins/PluginDetailPage.tsx` (1,191 LOC) → `use-plugin-detail.ts`
       (adding missing `mountedRef` + request-generation guards to
       `refreshOverview` `L182–196` and `refreshInspector` `L217–225`),
       `PluginMarketplaceSections.tsx`, `PluginCommandForm.tsx`,
       `PluginInspectorSection.tsx`.
    3. `feed/FeedPage.tsx` (1,174 LOC, `26` `useState`) → `use-studio-session.ts`,
       `use-feed-timeline.ts`, `feed-storage.ts`.
    4. `integrations/AgentsPage.tsx` (1,019 LOC, `29` functions) →
       `agents/agent-status.ts`, `agents/AgentDetailBlocks.tsx`, and per-agent
       detail components (`ClaudeDetails`, `OpenCodeDetails`, `OpenClawDetails`,
       `ZedDetails`, `DevinDetails`, `PiDetails`, `GenericMcpDetails`).
    5. `settings/SettingsPage.tsx` (979 LOC) → `use-settings-store.ts` (adding
       missing mounted/cancellation guards at `L107–121`),
       `SettingsGeneralSection.tsx`, `SettingsPetBehaviorSection.tsx`,
       `SettingsUpdatesSection.tsx`; promote `ChoiceControl`/`RangeControl` to
       `shell/page-kit.tsx`.
    6. `settings/providers/ProviderModal.tsx` (831 LOC, `18` `useState`) →
       `providerFormReducer` (`useReducer`), `useProviderTestSession()`, fix
       spurious `onCancelTranscriptionTest` + `onStopPreview` IPC calls on
       initial mount when `isOpen === false` (`L266–272`), and **migrate its
       hand-rolled `<div role="dialog">` onto `components/ui/AccessibleDialog.tsx`**
       (restoring Escape handling, focus trap, and focus restore).
    - **Shared renderer primitives**: Extract shared `useTransientToast()`,
      `useCopyFeedback()`, and `useLatestRequest()` hooks to remove duplicated
      timers/refs across `PluginsPage`, `SettingsPage`, `AgentsPage`,
      `TeamsView`, `FeedPage`, `ConnectionsPanel`, and `WardrobeRequests`, and
      align `FeedModalDialog` behavior with `AccessibleDialog`.
  - **Audit pitfalls**: Keep each page split as an isolated commit/PR (all `6`
    pages are completely disjoint and can be executed by parallel `/swarm`
    workers after the `3` tiny shared hooks land!).
  - **Parallelizability**: High — after landing shared hooks, all `6` page
    splits can proceed in parallel.
  - **Definition of Done**: No renderer page exceeds `~500` LOC, `ProviderModal`
    uses `AccessibleDialog` with zero spurious mount IPC, all async refresh
    hooks guard against unmounted/stale responses, and
    `pnpm --filter @open-pets/desktop check` passes.

- [x] **Round 6.3 — i18n Dead-Key Pruning, Locale Backfill & Contract Gate**
  - **Targets**: `apps/desktop/src/i18n/locales/*.ts` (`en`, `es-419`, `fr`,
    `ja`, `ko`, `pt-BR`, `ru`, `zh-Hans`, `zh-Hant`), `apps/desktop/src/i18n/reactions/*.ts`,
    `apps/desktop/src/i18n/catalog.ts` (`L38`), new `apps/desktop/tests/i18n/i18n-contract.test.ts`.
  - **Design & approach**:
    1. **Prune the `446` dead keys (20.5% of `en.ts`)** from `en.ts` and all `8`
       locale files first (dropping `en.ts` from `2,176` → `1,730` live keys and
       removing `304`–`364` dead entries per locale; update the `3` test-only
       references `nav.plugins`, `route.plugins.title`,
       `settings.general.checkForUpdates` if those keys are retired).
    2. **Backfill the remaining `892`–`1,009` live missing keys** across all `8`
       non-English locales (`es-419`, `fr`, `ja`, `ko`, `pt-BR`, `ru`,
       `zh-Hans`, `zh-Hant`), preserving exact `{var}` interpolation tokens.
    3. **Lock parity at compile time and in CI**: tighten `catalogs` in
       `src/i18n/catalog.ts:L38` from `Record<Locale, Partial<Messages>>` to
       `Record<Locale, Messages>` (once backfilled), and add
       `tests/i18n/i18n-contract.test.ts` validating key parity across both
       UI `locales/` and `reactions/`, `{var}` placeholder parity, non-empty
       values, and dead-key detection against an explicit allowlist of the `16`
       dynamic template-literal prefixes (`plugins.permission.*`,
       `pets.anim.*`, `settings.providers.*`, `cc.feedback.*`,
       `integrations.openclaw.source.*`, etc.).
  - **Audit pitfalls**: Never delete any of the `117` dynamically referenced
    keys (`16` template patterns); validate the dead-key list against `src/`,
    `renderer/src/`, and all preloads (`src/preload/`). Follow [i18n](/i18n)
    when updating locales.
  - **Parallelizability**: Completely independent of Rounds 6.1 and 6.2 (can even
    run earlier if desired).
  - **Definition of Done**: `0` dead keys in `en.ts`, `100%` live key and
    `{var}` placeholder parity across all `9` locales (UI + reactions),
    `catalog.ts` drops `Partial<Messages>`, and `pnpm --filter @open-pets/desktop check`
    passes.

- [x] **Review Gate R6 — Final Architecture & Release-Readiness Sign-Off**
  - **Exit criteria**: Run full workspace `pnpm check`,
    `pnpm --filter @open-pets/desktop package:dir`, and `pnpm docs:build`; run
    cross-platform smoke checks (macOS + Linux VM via `infra/linux-vms/vm` +
    Windows VM where available); publish complete baseline-vs-final metrics
    comparison in Section 7; close or spin off any remaining items in
    `improvements.md`.

---

## 6. Review Gate Playbook & Automated Metrics Spec

### Universal 5-step Review Gate protocol (`R0`–`R6`)

Every Review Gate must complete all `5` steps before Phase `N+1` starts:

1. **Automated metrics delta**: Run `node apps/desktop/scripts/report-restructuring-metrics.mjs`
   and compare every metric against Section 3 and the previous gate.
2. **Guardrail ratchet check**: Run `pnpm --filter @open-pets/desktop check` and
   `pnpm --filter @open-pets/desktop knip`, tightening lint/cycle/boundary
   baselines forward (never backward).
3. **Architectural code review**: Review the combined phase diff (including
   `greptile review` on large phases) specifically checking for speculative
   abstractions, leaked internal helpers, half-migrated parallel paths, or
   violated single-owner invariants.
4. **Packaging & runtime smoke**: Run `pnpm --filter @open-pets/desktop package:dir`
   (`check-packaging-contract`) at `R0`, `R3`, `R5`, and `R6` (or any gate
   touching build, preload, CSS asset, or packaging paths).
5. **Next-phase re-plan & log entry**: Adjust upcoming round scopes if new edge
   cases appeared, update stale `codemap.md` / `docs/*.md`, and append a dated
   row to Section 7.

### Gate-specific exit matrix

| Gate | Mandatory Command / Artifact | Hard Ratchet Threshold |
| --- | --- | --- |
| **R0** | `pnpm --filter @open-pets/desktop check`, `package:dir`, `knip` baseline | `0` `: any` in main; `0` empty `catch` suppressions; `0` `check-*.ts` or packaging validators in `src/`; `1` full build per `check`; parallel worker pool active. |
| **R1** | `scripts/check-architecture.mjs` | `0` static runtime cycles, `0` dynamic `import()` cycles, `0` `createRequire` cycles; `0` `voice → plugins`, `pets → shell`, or `ipc → windows` edges. |
| **R2** | `pnpm --filter @open-pets/desktop check`, `knip` delta | `100%` `BrowserWindow` hardening (`0` raw `new BrowserWindow` outside `window-factory.ts`); `100%` host HTTP clients on `bounded-http.ts`; `0` missing teardown leaks for shortcuts/LAN/event sources. |
| **R3** | `pnpm --filter @open-pets/desktop check`, `package:dir` | `0` flat feature `.ts` files in `src/`; `0` domain-boundary violations in `check-architecture.mjs`; `tests/` mirrors `src/`; `codemap.md` synced. |
| **R4** | `pnpm --filter @open-pets/desktop check`, `package:dir`, `greptile review`, `knip` | `0` main `.ts` files `≥ 800` LOC (except justified pure data tables); `0` inline `<script>`s in main HTML builders; dead V1/V2/V4 branches removed; `knip` dead exports reduced. |
| **R5** | `pnpm --filter @open-pets/desktop check`, `package:dir`, manual/smoke run | `100%` Control Center IPC typed end-to-end; `0` duplicated `*Api` interfaces; `0` untyped `.cjs` runtime files; `0` relative `require("./...")` inside `dist/preloads/*.cjs`. |
| **R6** | Workspace `pnpm check`, `package:dir`, `pnpm docs:build`, cross-platform smoke | `main.tsx ≤ 250` LOC; no renderer page `> 500` LOC; route-split JS bundle; `0` dead i18n keys; `100%` locale parity (`Record<Locale, Messages>`); final metrics table published. |

### Automated metrics & architecture script specification

To keep every gate objective and fast (no manual grepping), Round 0.2 introduces
two lightweight Node scripts using the already-installed `typescript` AST API:

- **`apps/desktop/scripts/check-architecture.mjs`** (runs inside `pnpm check`):
  - Builds a full import graph across `apps/desktop/src/` covering static ESM
    `import`/`export ... from`, dynamic `import(...)`, and `createRequire(...)`
    calls (excluding `import type`).
  - Computes Tarjan SCCs and fails if any SCC exceeds the ratcheted budget
    (`26` combined / `10` static / `2` `createRequire` at `R0` → **`0`** at `R1`).
  - Enforces pure-core rules immediately (`*-core.ts`, `*-protocol.ts`,
    `*-contract.ts` may not import `electron` or `node:fs`), `window-factory.ts`
    exclusivity at `R2`, and full Section 4 domain-layer rules at `R3`.
- **`apps/desktop/scripts/report-restructuring-metrics.mjs`** (run at every gate):
  - Emits JSON + Markdown summary of: flat file count, main/renderer LOC, max
    file LOC, files `≥ 1,000` LOC, static/dynamic/`createRequire` SCC sizes,
    dynamic `import()` count, sync FS count, `: any` count, empty `catch` count,
    raw `new BrowserWindow` count, renderer initial bundle KB, i18n live vs dead
    key counts, and `pnpm check` wall time.

### Per-round execution checklist

1. **Pick one unchecked round** whose upstream dependencies and prior Review
   Gate are checked off (see Section 2 DAG for parallelizable rounds).
2. **Confirm clean baseline**: run `pnpm --filter @open-pets/desktop check`.
3. **Execute only that round's scope** — never mix pure file moves with logic
   refactors.
4. **Update ownership docs**: sync the relevant `codemap.md` and `docs/*.md`
   when paths, boundaries, or contracts change.
5. **Verify**: run `pnpm --filter @open-pets/desktop check`, `pnpm docs:build`
   (if docs changed), `package:dir` (if build/preload/assets changed), and
   `git diff --check`.
6. **Record progress**: check off the round and append a row to Section 7.

---

## 7. Progress Log

| Date | Round / Gate | Summary of Changes | Key Metric Delta |
| --- | --- | --- | --- |
| 2026-12-16 | Baseline (Deep Audit) | Completed 3-track deep audit (architecture/infra, domains/legacy debt, IPC/preloads/renderer/i18n); finalized dependency DAG, `providers/`/`studio/`/`app-launcher/` folder-map edge cases, concrete bug assignments, and `R0`–`R6` review gate rubric. | 337 flat main files (85.7k LOC); 102 renderer files (27.8k LOC, 678.7 KB single JS chunk); 10-file static / 26-file combined SCC + 2 `createRequire` cycles; 58 dynamic `import()`s; 26 atomic writers; 497 sync FS (422 runtime); 13 host fetch modules (4 gapped); 15 `BrowserWindow`s (5 nav/open + 8 crash gaps); 185 Control Center IPC methods (34 inline in `windows.ts`, 17 partial `*Api` types); 8 `.cjs` preloads + 13 helper `.cjs`; 274 sequential checks (4× `build:deps`/2× renderer build); 2,176 `en.ts` keys (1,730 live / 446 dead; 892–1,009 live missing per locale); 0 lint/cycle guardrails. |
| 2026-12-16 | Test Audit | Deleted source-regex test `windows-control-center-closed-handler.test.ts`; trimmed brittle PR-diff CSS/copy/metadata string pins in `pet-check-in-queue-ui.test.ts`, `pet-talk-button-active.test.ts`, and `check-packaging-contract.ts`; added ban on `readFileSync` against `src/` in `tests/` to Round 0.2. | -1 source-regex test file; removed brittle CSS/copy/metadata pins while preserving behavioral assertions. |
| 2026-12-16 | Phase 0 / Gate R0 | Fixed pre-existing test flakes (`local-ipc-transport`, `announcements`, clock-injected `manager-check-ins`, `built-in-pet-installation`), parallelized `run-tests.mjs` (`concurrency = 6`) with `--reuse-dist` & incremental TS, installed Oxlint + AST `check-architecture.mjs` + `report-restructuring-metrics.mjs` + `knip.json`, eliminated all explicit `any`s across `src/` (`_setMockElectron` removed from `plugin-delivery.ts`, `stopDeliverySystem()` wired in `lifecycle.ts`), relocated 8 non-runtime check/packaging files to `checks/` (`tsconfig.checks.json` → `.checks-dist/`), fixed `team-state.ts:L195` bare `require("node:fs").rmSync` + regression test, and resolved all AST empty `catch` blocks across `src/`. Note: `electron-builder --dir --publish never` builds `app.asar` with 0 desktop `dist/check-*.js` entries, while `check-packaging-contract --output` hits a pre-existing failure on missing `app-update.yml` introduced in `1c0b6ad` under `--dir`. | `pnpm check` wall time `~3m32s+` → `39.4s`; `329` flat `src/` files (`84,975` LOC); `0` `: any` in main/renderer TS; `0` AST empty `catch` (`112 → 0`); `0` bare `require()` in ESM; `0` Oxlint overrides; AST SCC ratchet `10` static / `29` combined / `1` `createRequire` cycle (`6` local edges); `230` sync FS calls; `knip` baseline: `1` unused file, `1` unused dep, `300` unused exports, `276` unused types, `3` duplicate exports. |
| 2026-12-16 | Phase 1 / Gate R1 | Broke all runtime static, dynamic `import()`, and `createRequire` cycles across Rounds `1.1`–`1.3` (`629805c`, `b968e15`, `c14f605`): injected `MotionWindowHooks` (`pet-motion-engine.ts`), `RoamingPhysicsPreferencesPort` (`pet-roaming-controller.ts`), `PetWindowSurfacePort` + `PetWindowContextMenuInstaller` (`pet-window.ts`), `VoiceChatBridgePort` (`default-pet-chat.ts`), and `VoiceAssistantHostRuntimeOptions` (`voice-assistant-host.ts`); added `shell-ui-port.ts`, `companion-mutations.ts`, and `voice-shared-resources.ts`; decoupled `companion-carrier.ts`, `pinned-pet-controller.ts`, `pet-window-context-menu.ts`, `preferences-coordinator.ts`, `local-ipc-management.ts`, `local-ipc.ts`, `tray.ts`, `agent-setup.ts`, `pet-session-overlay.ts`, and `provider-configuration-test-session.ts`; converted `pet-window-refresh.ts` to acyclic `PetRefreshRegistry`; removed shortcut dynamic imports in `main.ts` and wired reverse-order `disposeHostPorts()` teardown in `lifecycle.ts`; ratcheted `check-architecture.mjs` to strict `0` runtime cycles and enforced cross-domain boundaries (`voice → plugin`, `agent-setup → pet`, `ipc/domain → windows/tray`). Verified 2 `import type`-only SCCs remain (`i18n/catalog.ts ↔ locales/*.ts` and 31-file pet/plugin interface SCC). | Static runtime SCC `10 → 0` (`0` components); combined runtime SCC `29 → 0` (`0` components); `createRequire` cycle edges `1 → 0` (`6 → 3` local edges); dynamic `import()` in non-renderer `src/` `60 → 32`; `boundaryViolations`: `0`; `332` flat `src/` files (`85,378` LOC); `pnpm check` passed (`40s`, 263/4/4 checks); `knip` delta: `301` unused exports, `276` unused types. |
| 2026-12-16 | Phase 2 / Gate R2 | Consolidated shared infrastructure and closed security/lifecycle/sync-FS gaps across Rounds `2.1`–`2.4` (`0a9c5a1`, `d54636d`, `c697df6`, `88d4a69`): added `atomic-json-store.ts` and migrated all 19 sync JSON/file atomic writers (coalescing `recordOpenPetsActivity()` on 500ms + flushSync in `lifecycle.ts` and converting `logger.ts` active rotation to async); added `bounded-http.ts` and migrated all 12 host HTTP clients with required `timeoutMs`/`maxBytes`, `redirect: "error"`, and `credentials: "omit"` defaults while keeping `catalog-remote.ts` and `plugin-sdk-network.ts` separate; added `window-factory-core.ts` / `window-factory.ts` (`createHardenedBrowserWindow`, `createHardenedWindowWithCtor`), migrated all 15 `BrowserWindow` construction sites across 14 files, enforced AST ban on raw `new BrowserWindow(` in `check-architecture.mjs`, and fixed HTML escaping + CSP `<meta>` in `pet-fetch-ball-document.ts`; added `lifecycle-registry.ts` (`createLifecycleScope`) and consolidated the 3 shortcut modules into `global-shortcut-service.ts` (`shutdownAllGlobalShortcuts()` in `lifecycle.ts`), encapsulated `lan-controller.ts` (`stopLanController()`) and `logger.ts` (`resetLoggerForTesting()`), fixed `plugin-events-source.ts` listener/`droppedFileTexts` leaks, and moved `main.ts` `powerMonitor` handlers under `powerMonitorScope`. | `350` main TS files (`335` flat `src/` files, `86,181` LOC); `0` static SCC / `0` combined SCC / `0` `createRequire` cycles (`3` local edges); `0` empty catches; `0` raw `new BrowserWindow` violations (`100%` hardened); `0` boundary violations; sync FS calls `230 → 172` (down from `497` baseline); `knip`: `1` unused file, `1` unused dep, `305` unused exports; `pnpm check` passed (`37s`, `270` behavior / `4` contract / `4` dist checks, Oxlint `0/0` on `453` files); `pnpm docs:build` passed (`41` pages). |
| 2026-12-16 | Phase 3 / Gate R3 | Executed pure domain-folder reorganization across Rounds `3.1`–`3.5` (`88fcaa8`, `c4678330`, `786a9cf4`, `b02013d4`, `9205ba45`): moved all `331` feature `.ts` files out of flat `src/` into `17` new domain directories (`app`, `app-launcher`, `assistant`, `control-center`, `integrations`, `ipc`, `lan`, `pets`, `platform`, `plugins`, `providers`, `shared`, `state`, `studio`, `teams`, `updates`, `voice` alongside `i18n/` and `renderer/`), moved `pet-assistant-json.ts` → `shared/` to avoid a `providers → assistant` cross-domain edge, left the `4` preload-bundled `src/*.cjs` helpers for Round `5.2`, updated `package.json` (`dist/app/bootstrap.js`), `tsconfig.renderer.json`, `tsconfig.checks.json`, `knip.json`, `pet-preload.cjs`, `src/pet-content-stage.cjs`, and `run-tests.mjs`; locked strict 9-rule domain-layer boundaries + `flatSrcTsViolations = 0` in `scripts/check-architecture.mjs`; mirrored `tests/` into `18` domain subdirectories (`272` `.ts` + `2` `.test.cjs` files, preserving `tests/fixtures/`). Verified packaging build (`electron-builder --dir --publish never`) via `@electron/asar` (`app.asar`: `/dist/app/bootstrap.js`, `/dist/app/main.js`, `/dist/platform/startup-backend-policy.js`, `/dist/pet-preload.cjs`, `/dist/renderer/index.html` present; `0` `/dist/check-*.js` entries) and updated `apps/desktop/codemap.md` and `apps/desktop/src/codemap.md`. | `0` flat `src/*.ts` files (`335 → 0`; `4` `src/*.cjs` intentionally deferred to Round `5.2`); `350` main TS files (`0` static SCC / `0` combined SCC / `0` `createRequire` cycles / `0` empty catches / `0` raw `BrowserWindow` / `0` boundary / `0` flat-TS violations); `0` flat files in `tests/` (`8` `checks/*.ts` / `270` `tests/` / `4` `contracts/`); `11` main god files (`>=1,000` LOC), `7` renderer god files (`>=800` LOC); `0` / `1` `: any`; `knip`: `1` unused file, `1` unused dep, `305` unused exports; `pnpm check` passed (`39s`, `268/4/4` checks, Oxlint `0/0` on `453` files) + `pet-audio-preload.test.cjs` `6/6` passed; `app.asar` `38,040` entries verified. |
| 2026-12-16 | Phase 4 / Gate R4 | Completed god-file splits, carrier consolidation, CSS/HTML unification, and legacy V1/V2/V4 pruning across Rounds `4.1`–`4.5c` (`ae3a951a`, `007fe5c9`, `f81b4d2b`, `5d006819`, `0162cb0`, `9b956a02`, `01cefd2f`): split `state/app-state.ts` into focused state modules, decomposed `control-center/windows.ts` into window/protocols/IPC handlers, split `plugin-service.ts`/`plugin-sdk-bridge.ts`/`plugin-delivery.ts` (fixing `PluginService.#log` and `configDisposers` cleanup), unified `companion-carriers.ts` + single-WeakMap `pet-window.ts`, extracted `assets/pet-window.css`/`pet-session-overlay.css`/`pet-bubble-dark.css` + `shared/html-document.ts` (removing inline `<script>`s from HTML builders), split all remaining `>= 800` LOC non-locale main files, and extracted `platform/runtime-paths.ts`. Synced `docs/desktop.md`, `docs/pets.md`, and `apps/desktop/src/codemap.md`. Verified `electron-builder --dir --publish never` `app.asar` (`38,190` entries, static CSS + preloads present, `0` desktop `/dist/check-*.js`). | `0` main god files `>= 1,000` LOC (down from `11`), `0` non-locale main `.ts` files `>= 800` LOC; `384` non-renderer main TS files (`86,459` LOC); `4` flat `src/*.cjs` (deferred to Round `5.2`); `0` static SCC / `0` combined SCC / `0` `createRequire` cycles (`2` local edges) / `0` AST empty catches / `0` raw `new BrowserWindow` / `0` inline `<script>`s in main HTML builders / `0` boundary violations; `knip`: `1` unused file (`GlassCard.tsx`), `1` unused dep (`@open-pets/agent-events`), `299` unused exports (down from `305`), `252` unused exported types, `3` duplicate exports; `pnpm --filter @open-pets/desktop check` passed (`271/4/4` tests/checks, Oxlint `0/0` on `502` files); `pnpm docs:build` passed. |
| 2026-12-16 | Phase 5 / Gate R5 | Typed the entire Control Center IPC bridge and migrated all 8 preloads + helper `.cjs` modules to modular TypeScript across Rounds `5.1`–`5.3` (`21decd03`, `e8c142dd`, `4dfcd345`): added single-source `src/ipc/control-center-ipc-contract.ts` + TS `control-center-preload.ts` + unified renderer `ControlCenterApi` slices; migrated `pet-preload.cjs` (2,642 LOC), 4 flat `src/*.cjs`, `pet-session/*.cjs`, `pet-tts-helper.cjs`, `layer-shell-menu-click.cjs`, and 7 coupled tests to `src/preload/pet/` and `src/preload/pet-session/`; migrated remaining 6 preloads to TS (`src/preload/*.ts` bundled to `dist/preloads/*.cjs` via `scripts/build-preloads.mjs` enforcing zero relative `require()`), hardened `plugin-command-form` IPC via `additionalArguments`, added `tests/pets/plugin-command-form-preload.test.ts`, and verified all 8 `/dist/preloads/*.cjs` inside packaged `app.asar`. | `0` flat `src/*.cjs` files; `0` untyped runtime `.cjs` files (`21 → 0`); `1` main `>= 1,000` LOC contract file (`control-center-ipc-contract.ts:1938`); `pnpm --filter @open-pets/desktop check` passed (`274` behavior / `4` contract / `4` dist checks), `typecheck` passed across all 4 tsconfigs, `docs:build` (`42` pages). |
| 2026-12-16 | Phase 6 / Gate R6 | Decomposed renderer core, split all 6 mega pages, pruned dead i18n keys with 8-locale parity backfill, and completed Review Gate R6 across Rounds `6.1`–`6.3` (`b0a1d02b`, `88ed0080`, `94d7c1cd`, `d8988d65`, plus `scripts/marketplace-validator.mjs` Phase 3 path fix & bundle rebuild `12/12` passing): decomposed `main.tsx` (`1,697 → 230` LOC) with `AppSettingsContext`, `useControlCenterRouter`, `ControlCenterRoutes` (`React.lazy` + `Suspense`), `usePromoDialogs`, `useMotionUnlocks`, `usePetsCatalogStore`, `RemoteTokenHandoffModal`, and Rolldown vendor chunking (`76K` entry JS vs `678.7 KB` baseline); split `PetDetailPage` (`1,926 → 488`), `PluginDetailPage` (`1,191 → 335`), `FeedPage` (`1,173 → 399`), `AgentsPage` (`1,018 → 356`), `SettingsPage` (`988 → 92`), `ProviderModal` (`830 → 462` on `AccessibleDialog` with `provider-form-reducer` + guarded `useProviderTestSession`), plus `GetPetsPage` (`459`) & `FeedbackPage` (`442`); consolidated `useLatestRequest`, `useTransientToast`, keyed `useCopyFeedback`, `ChoiceControl`/`RangeControl` in `page-kit.tsx`, removed unused `GlassCard.tsx`/`StatusPill.tsx`; switched metrics `: any` check to AST `SyntaxKind.AnyKeyword`; pruned `439` dead keys from `en.ts` (`2,176 → 1,737`), backfilled all `8` locales (`1,737` live keys, `100%` `{var}` parity), tightened `catalog.ts` (`Record<Locale, Messages>`) & `reactions/index.ts`, and added `tests/i18n/i18n-contract.test.ts` + AST `maxDeadI18nKeys: 0` gate in `check-architecture.mjs`. Cold `pnpm check`, `typecheck`, `pnpm docs:build`, and ad-hoc `electron-builder --dir` `app.asar` inspection (`38,231` entries, `8` `/dist/preloads/*.cjs`, `23` JS / `10` CSS chunks, `0` `/dist/check-*.js`) all passed (interactive macOS/Linux/Windows VM UI smoke remains manual QA; ad-hoc `--dir` omits `app-update.yml`). | `0` renderer god files `>= 800` LOC (`7 → 0`, all `*Page.tsx ≤ 488` LOC); `main.tsx` `1,697 → 230` LOC; entry JS `678.7 KB → 76K`; `0 / 0` `: any` (`SyntaxKind.AnyKeyword`); `1,737 / 0` live/dead `en.ts` keys (`100%` 9-locale parity); `0` unused files in `knip` (`1` unused dep `@open-pets/agent-events`, `309` unused exports, `281` unused types, `3` duplicate exports); `0` static/combined/`createRequire` cycles; `0` empty catches; `0` flat `src/*.ts/*.cjs`; `0` untyped `.cjs`; `276` behavior + `4` contract + `4` dist checks pass. |

### Baseline vs. Final (Review Gate R6) Metrics Summary

| Metric | Phase 0 Baseline | Final (Gate R6) |
| --- | --- | --- |
| Flat `src/*.ts` / `*.cjs` files | `337` files (`85.7k` LOC) | `0` files |
| Untyped runtime `.cjs` files | `21` (`8` preloads + `13` helpers) | `0` |
| Static / combined / `createRequire` SCCs | `10` static / `26` combined / `2` `createRequire` | `0` / `0` / `0` |
| Non-renderer `BrowserWindow`s outside `window-factory` | `15` ununified sites (`5` nav + `8` crash gaps) | `0` (AST-enforced `100%` hardened) |
| Inline `<script>` blocks in main HTML builders | Present across HTML builders | `0` |
| Main god files (`>= 1,000` LOC) | `11` (`app-state`, `windows`, `plugin-service`, etc.) | `1` pure type contract (`control-center-ipc-contract.ts:1938`) |
| Renderer god files (`>= 800` LOC) | `7` (`main.tsx` 2,049 + 6 pages) | `0` (all pages `<= 488` LOC, `main.tsx` `230` LOC) |
| Renderer JS bundle splitting | `1` monotonic chunk (`678.7 KB`) | `23` JS chunks (`76K` entry + vendor & lazy routes) |
| Explicit `: any` / AST empty `catch` in `src/` | Multiple `: any` + `112` empty catches | `0` / `0` |
| i18n `en.ts` live / dead keys & parity | `1,730` live / `446` dead (`Partial<Messages>`) | `1,737` live / `0` dead (`Record<Locale, Messages>`, `100%` 9-locale parity) |
| Unused files (`knip`) | `1` (`GlassCard.tsx`) | `0` |
| Desktop check wall time & test suite | `~3m32s+` sequential (`274` files) | `~44s` parallel (`276` behavior + `4` contract + `4` dist checks) |
