---
description: Architecture and design specification for OpenPets v5 unified auto-updates across the desktop app (in-place), plugins (including bundled official overlays), and pets.
---

# Auto-Updates (v5 Architecture)

> **Status:** Implemented (Phases 0–5). This document describes the v5 unified
> auto-update architecture, safety invariants, data contracts, and module
> boundaries across the OpenPets desktop app, plugins, and pets.

OpenPets v5 is designed as a long-lived companion platform where official
plugins, community plugins, pets, and the desktop host itself evolve rapidly.
Relying on manual browser downloads for the app, manual clicks for every plugin
release, and URL-only checks for pet extras does not scale.

This specification replaces ad-hoc update checks with **one unified
`UpdateCoordinator`** governing **three independent update lanes**:

1. **Desktop App** — in-place updates via `electron-updater` with graceful
   manual fallback on unmanaged or store-managed installs.
2. **Plugins** — background updates for marketplace plugins and **bundled
   official plugin overlays**, strictly gated on zero permission expansion.
3. **Pets** — hash-verified background updates for catalog pets using atomic
   transactions and non-disruptive window refresh.

---

## Core Principles & Safety Invariants

Every lane obeys the same operational rules:

- **Safe-by-default automation:** Users stay current automatically without
  modal nags. Every lane defaults to automatic safe updates, with independent
  per-lane toggles in Control Center → Settings.
- **Never interrupt active work:** The app never force-restarts; plugins never
  drop active sessions mid-write; pet windows defer visual reloads while the
  user is dragging, chatting, or in an active practice session.
- **Never silently expand trust:** A plugin update that adds any new manifest
  permission or new `network.hosts` entry (including a new `host:port`) is
  **never** auto-applied. It is held in a pending-approval state until the user
  explicitly approves it.
- **Atomic swap + automatic rollback:** Plugin and pet updates reuse the
  existing crash-safe transaction owners (`plugin-install-transaction.ts` and
  `pet-install-transaction.ts`). Failed verification or activation restores the
  prior working version automatically.
- **Strict source-lane isolation:** Auto-updates never touch `local` dev
  plugins, `codex` local pets, `local` ZIP/folder pet imports, or `team`-owned
  pets/plugins (Teams manages its own organization revision lane).
- **Per-item failure backoff:** If a specific target version or revision fails
  download, checksum verification, or activation, the coordinator records that
  failed target and backs off exponentially rather than retry-looping on a
  broken release.
- **Observable diagnostics:** All check, download, skip, deferral, approval,
  and rollback decisions emit concise structured logs under a dedicated
  `update` log scope visible in `openpets.log`.

---

## Unified Architecture

```
                     ┌──────────────────────────────┐
                     │      UpdateCoordinator       │
                     │  scheduler · backoff · prefs │
                     └──────────────┬───────────────┘
                                    │
          ┌─────────────────────────┼─────────────────────────┐
          ▼                         ▼                         ▼
┌───────────────────┐     ┌───────────────────┐     ┌───────────────────┐
│   App Update Lane │     │ Plugin Update Lane│     │  Pet Update Lane  │
│  electron-updater │     │  marketplace +    │     │  catalog.v3 +     │
│  + manual fallback│     │  bundled overlays │     │  SHA-256 verify   │
└─────────┬─────────┘     └─────────┬─────────┘     └─────────┬─────────┘
          │                         │                         │
          ▼                         ▼                         ▼
   Install on quit          plugin-install-            pet-install-
   or Restart CTA           transaction.ts             transaction.ts
```

### Shared Scheduler & Lifecycle

- **Startup check:** Runs once after a short settle delay (e.g., 45 seconds
  after `app.whenReady()`) so cold startup remains fast and never contends with
  initial window creation or plugin startup.
- **Periodic check:** Runs on a bounded interval (default every 4 hours) with
  small random jitter, paused while offline or suspended, and resumed cleanly
  after power wake.
- **Manual check:** Control Center → Settings exposes a single **Check for
  updates** action that triggers all three lanes in parallel (coalescing with
  any already in-flight check).
- **Single-flight serialization:** Each lane serializes its own check/apply
  mutations. Concurrent pet apply requests share one transaction pass after any
  active pet check. Concurrent app restart requests give the installer one handoff.

### Persisted State Ownership (Two Clean Boundaries)

Following OpenPets's single-owner state rules, durable user preferences stay
separate from transient scheduler/backoff state:

1. **User preferences in `app-state.ts` (`openpets-state.json`):**

| Preference | Type | Default | Meaning |
| --- | --- | --- | --- |
| `autoUpdateApp` | `boolean` | `true` | Auto-download eligible app updates in the background and install on quit. |
| `autoUpdatePlugins` | `boolean` | `true` | Auto-apply safe (non-expanding) plugin updates in the background. |
| `autoUpdatePets` | `boolean` | `true` | Auto-apply verified catalog pet updates in the background. |
| `appUpdateChannel` | `"stable" \| "beta"` | `"stable"` | Release channel for desktop app updates. |

2. **Transient update cache in `domain-v5/openpets-update-state.json` (owned by
   `update-coordinator.ts` via `getV5DomainRootPath()`):**
   - Stores per-item failure backoff records, last successful check timestamps,
     cached GitHub Release `ETag` + payload (for conditional `304` fallback
     checks), and the last seen pet catalog `generatedAt`.
   - Scoped inside `domain-v5/` so background polls never churn
     `openpets-state.json` and never write files into the legacy v4
     `userData/` root; if missing or damaged, it resets cleanly without
     affecting user data.
3. **Plugin update metadata in `plugin-state.ts` (`PluginUpdateMetadata`):**
   - Extends the existing `record.update` object with `pendingApproval` details
     instead of creating a parallel plugin update store.

Even when a lane's auto-update toggle is turned off, manual **Check for
updates** still works and surfaces available updates for explicit user action.

### Failure Backoff & Circuit Breaker

Tracked per `(lane, itemId, targetVersionOrHash)`:

- First failure schedules a retry after 15 minutes, then 1 hour, then 6 hours,
  capped at 24 hours for the same failing target.
- A **new** target version/hash resets the item's backoff immediately.
- Explicit app downloads and pet applies bypass the saved retry delay.
  Settings reports an app download failure and displays each pet that failed
  during a manual apply, with its error. Automatic app downloads check backoff
  against the native updater's selected version, and a verified download clears
  that version’s saved failure. An explicit download waits for any active native
  check and verifies that the version on the button is still offered.

---

## Lane 1: In-Place Desktop App Updates

### Delivery Mechanism

Use **`electron-updater`** backed by **GitHub Releases** as the initial feed
provider, with a clean feed-URL override seam (`OPENPETS_APP_UPDATE_URL`) so
OpenPets can later switch to an R2-hosted generic feed (e.g.,
`releases.openpets.dev`) with minimal config changes and zero client
architecture churn. Any feed-URL override must enforce HTTPS-only (allowing
loopback `http://` only for local dev/tests) with no embedded credentials.

`electron-builder.yml` must publish release metadata (`latest.yml`,
`latest-mac.yml`, `latest-linux.yml`) and `.blockmap` delta files alongside
packaged installers.

> **Critical CI / SignPath invariant (`.github/workflows/signpath-windows.yml`):**
> The Windows release workflow builds the unsigned NSIS installer first and
> then submits it to SignPath for Authenticode signing, which changes the
> installer's bytes, size, and SHA-512. Uploading the pre-signing `latest.yml`
> alongside the signed installer will fail SHA-512 verification on every
> Windows update. The release workflow must regenerate `latest.yml` (and
> blockmap, if shipped) against the **final SignPath-signed installer** before
> publishing.

> **Packaging contract (`apps/desktop/checks/check-packaging-contract.ts`):**
> `check-packaging-contract.ts` currently asserts `publish: null` in
> `electron-builder.yml`. Switching to a real `publish` config requires
> updating that contract assertion and adding a `--output` check that
> `app-update.yml` exists in packaged resources.

### Platform & Install Capability Matrix

A pure, unit-tested capability classifier (`app-update-capability.ts`) paired
with a thin lazy runtime probe inspects the environment and selects
**in-place** vs **manual fallback** before any download begins:

- **Shared gate:** `app.isPackaged === true` and `app-update.yml` exists in
  `process.resourcesPath`.
- **macOS signing probe:** Electron does not expose a Developer-ID signing
  boolean. On `darwin`, the adapter runs a bounded, cached async
  `/usr/bin/codesign -dv --verbose=2 <appBundle>` check (2 s timeout) and feeds
  the parsed authority output into `app-update-capability.ts`: `Signature=adhoc`
  or probe failure routes to manual fallback; `Authority=Developer ID
  Application:` enables in-place Squirrel.Mac updates.
- **Windows:** `!process.windowsStore` + NSIS install layout enables in-place;
  `process.windowsStore` routes to Store-managed.
- **Linux:** `process.env.APPIMAGE` set and writable enables in-place; `.deb`,
  `.rpm`, and `tar.gz` installs route to manual fallback.

| Platform / Distribution | Mode | Behavior |
| --- | --- | --- |
| **Windows NSIS** | In-place | Downloads delta/installer in background; installs on quit or **Restart to update**. |
| **Linux AppImage** (`APPIMAGE` env set & writable) | In-place | Downloads and atomically replaces the AppImage in-place. |
| **macOS (Developer ID–signed & notarized `.app`)** | In-place | Downloads `.zip` via Squirrel.Mac (`latest-mac.yml`); installs on quit or **Restart to update**. |
| **macOS (ad-hoc / unsigned build)** | Manual fallback | Checks GitHub Releases API; notifies and opens release page. Squirrel.Mac rejects unsigned bundles. |
| **Windows Store (MSIX / APPX)** | Store-managed | Does not self-update; defers to Microsoft Store. |
| **Linux `.deb` / `.rpm` / `tar.gz`** | Manual fallback | Checks GitHub Releases API; notifies and opens release page (package manager owns installation). |
| **Unpackaged / Dev builds** | Disabled (check-only) | Never downloads or replaces files; optional release check only. |

### Release notifications

The app lane loads the [remote release manifest](/notifications) during its
coordinated check. Stable manual installs use the manifest as their primary
release source, with GitHub Releases as the fallback. The Beta channel and
native updater select releases through their own sources. A matching manifest
adds highlights, artwork, and prompt urgency to the selected release.

Control Center can request an early app check when its offer is stale. An
existing offer stays actionable while the check finishes. Snooze and skip
suppress prompts for that release. Automatic download and restart behavior
follows the app update preference and installer capability.

### App Update State Machine

```
idle → checking → current
               → available (autoUpdateApp=false or manual fallback)
               → downloading (progress 0..100%)
               → downloaded (ready: install on quit or Restart CTA)
               → installing (quitting cleanly and applying)
               → error (bounded error message + retryable)
```

### Fallback Rate-Limit & Prerelease Handling

Manual-fallback installs (`.deb`, `.rpm`, ad-hoc macOS, dev builds) query the
GitHub Releases API directly and must handle two real-world pitfalls:

- **Shared-IP rate limits (60 req/hr unauthenticated):** Persist the response
  `ETag` and parsed release in `domain-v5/openpets-update-state.json` and send
  `If-None-Match` on subsequent checks (`304 Not Modified` does not consume
  rate-limit quota). On `403`/`429`, honor `Retry-After` / `X-RateLimit-Reset`
  before retrying.
- **`beta` channel prereleases:** GitHub's `/releases/latest` endpoint omits
  prereleases, and `update-version.ts` currently strips prerelease suffixes in
  `normalizeVersion()`. On `appUpdateChannel: "beta"`, manual fallback must
  query `/releases?per_page=10` (excluding drafts) and compare full semver
  including prerelease precedence (`5.1.0 > 5.1.0-beta.2 > 5.1.0-beta.1`), while
  `stable` continues ignoring prereleases.

### Shutdown & Restart Contract

- When `state === "downloaded"`, the user sees **Restart to update to v5.x.y**
  in the Tray menu and Control Center → Settings.
- **Critical `lifecycle.ts` coordination:** `lifecycle.ts` intercepts
  `before-quit` with `event.preventDefault()`, schedules a 250 ms
  `app.exit(0)` fallback, and runs async teardown before calling `app.quit()`.
  If `autoUpdater.quitAndInstall()` runs while that handler is still armed,
  either `event.preventDefault()` or the 250 ms `app.exit(0)` can abort the
  installer handoff.
- Therefore, `lifecycle.ts` must expose an explicit
  `prepareForAppUpdateRestart()` seam that runs full async teardown first
  (stopping plugins, IPC, voice, and snapshots with a bounded deadline,
  *without* calling `app.exit(0)`), marks cleanup complete, and only then
  invokes `autoUpdater.quitAndInstall()`.
- Likewise, `electron-builder.yml` must replace `publish: null` with a
  configured provider (e.g., GitHub `OpenPetsHQ/openpets`) so packaged builds
  embed `app-update.yml` (keeping `--publish never` for local/PR builds).
- If the user ignores the prompt and simply quits OpenPets later,
  `autoInstallOnAppQuit` applies the downloaded update cleanly on exit.

---

## Lane 2: Plugin Auto-Updates

OpenPets already owns immutable marketplace releases (`plugin-marketplace.ts`),
SHA-256 + manifest verification (`plugin-package.ts`), and transactional
install/rollback (`plugin-install-transaction.ts`). v5 builds directly on those
owners.

### Safe Auto-Apply vs. Pending Approval

For background checks across all installed eligible plugins, the lane first
fetches the single `/api/marketplace/catalog.v2.json` projection (1 HTTP
request) to identify plugins with a newer compatible approved version, and only
fetches release detail / ZIP archives for plugins that actually have an update.
Because `catalog.v2.json` exposes only the latest overall version per plugin,
if that entry is newer than the installed version **but incompatible** with
`currentAppVersion` (`minOpenPetsVersion` / `maxOpenPetsVersion`), the lane
falls back to `getMarketplacePlugin(id)` for that plugin so intermediate
compatible releases are never missed. Even when catalog metadata shows
unchanged permissions, the final permission gate always re-validates against
the **extracted ZIP's `openpets.plugin.json`** before committing.

For every eligible installed plugin, the lane selects the highest approved
marketplace release compatible with the current `appVersion` and `sdkVersion`:

1. Compare the candidate release's canonicalized `permissions` and
   `network.hosts` against the plugin's currently user-approved set (using the
   exact `host:port` rules in [Plugin platform](/plugins)).
2. **Tighten stored approvals on update (security fix):** Today,
   `plugin-service.ts` unions old and new `approvedPermissions` /
   `approvedNetworkHosts` on update, which means a permission dropped in v1.1
   would stay silently pre-approved if re-added in v1.2. On every update,
   replace stored approvals with the newly installed manifest's declared set so
   dropped capabilities are truly revoked.
3. **Unchanged or narrower permissions:**
   - If `autoUpdatePlugins` is enabled, check whether the plugin currently owns
     an **active interactive session** (`ui:session` practice, active voice
     capture, or open command form). If busy, defer the background swap until
     the session closes rather than tearing down the user's session mid-flight
     (explicit manual **Update now** still applies immediately).
   - Serialize through the existing per-plugin `#queueCatalogMutation(id, ...)`
     queue so background updates never race with user enable/disable/config/
     uninstall actions.
   - A catalog disable received during staging or activation cancels the
     background swap. Catalog status changes and package commits share the same
     per-plugin mutation queue. An open Control Center plugin detail dialog
     defers background activation while the user is editing settings or using
     a command form.
   - Run the existing transactional update flow (`download → SHA-256 verify →
     stage → atomic swap → activate`).
   - Preserve `bundled: existing.bundled` (so bundled official plugins never
     lose their bundled protection on update), user config, plugin storage,
     companion presenter assignment, and enabled/disabled state. Disabled
     plugins may update files on disk after manifest/asset validation without
     starting their runtime.
   - If activation fails, `plugin-install-transaction.ts` rolls back to the
     previous working package automatically and records backoff for the failed
     version.
4. **Expanded permissions or new network hosts:**
   - **Never auto-apply.**
   - Persist/surface `pendingApproval` metadata inside `record.update`
     (`version`, added permissions, added hosts) so Control Center shows an
     **Approve & update** badge and opens the standard permission-diff
     confirmation dialog.

### Bundled Official Plugin Overlays

To allow rapid iteration on official plugins (e.g., Focus Buddy, Quick
Reminders, Anxiety Aid Tools, and future v5 official plugins) without cutting a
full Electron release:

- **Immutable bundled base:** Packaged official plugins remain untouched inside
  `resources/plugins/official/{id}`.
- **Marketplace overlay:** When a newer approved marketplace release exists for
  a bundled official plugin, OpenPets installs it into `userData/plugins/{id}`
  as an overlay (using the same SHA-256 + transactional pipeline and permission
  gate) while retaining `bundled: true` (so uninstall stays disallowed, or
  reverts to the bundled copy).
- **Startup seeding guard (`seedBundledPlugins()`):** Today,
  `#seedBundledPluginFromSource()` unconditionally overwrites
  `userData/plugins/{id}` on every startup. With overlays enabled, startup must
  compare `existing.version` vs `bundledManifest.version`:
  - If `existing.bundled` is true, `existing.version > bundledVersion`, and the
    installed overlay validates cleanly on disk → **keep the overlay** (do not
    downgrade on restart).
  - If `bundledVersion >= existing.version` or the overlay is missing/damaged →
    re-seed from the immutable bundled source and clear any stale overlay state.
- **Automatic fallback safety net:** If an overlay fails validation or
  activation, the host falls back to the immutable bundled copy instead of
  leaving an official plugin broken.

### Excluded Plugin Lanes

- **`local` (Developer Mode) plugins:** Never checked or replaced by the
  marketplace.
- **`team` plugins:** Managed exclusively by `TeamService` organization pack
  revisions.

---

## Lane 3: Pet Auto-Updates

### Catalog v3 Additive Metadata

Today, catalog pets only detect updates when `catalogPet.wardrobeZip` differs
from `installed.source.zip`. That cannot detect artwork fixes, Motion v2 clip
additions, new outfits, or activity updates published under the same URL.

Extend `catalog.v3` entries (in `@open-pets/pet-format`) and
`InstalledPetSource` (in `app-state.ts`) with **optional, backwards-compatible**
fields:

| Field | Location | Purpose |
| --- | --- | --- |
| `revision` | Catalog v3 entry + `InstalledPetSource` | Optional positive integer (or semver) incremented whenever the pet package changes. |
| `zipSha256` | Catalog v3 entry + `InstalledPetSource` | Optional lowercase 64-hex SHA-256 of the base `zip` archive. |
| `wardrobeZipSha256` | Catalog v3 entry + `InstalledPetSource` | Optional lowercase 64-hex SHA-256 of the full `wardrobeZip` archive. |

Because these fields are optional on `catalog.v3`:
- Existing catalogs and v4 clients continue working with zero breakage.
- When `zipSha256` / `wardrobeZipSha256` is present, `pet-installation.ts`
  verifies the downloaded ZIP's SHA-256 before extraction (closing an integrity
  gap as well as enabling deterministic updates).

### Update Detection Rules

To avoid fetching multiple paginated catalog files on every background poll,
the pet lane first checks `catalog.v3.json`'s `generatedAt` timestamp: if it is
unchanged since the last successful check (and no new catalog pet was installed
in the meantime), background checks short-circuit after that single index fetch.
When `generatedAt` advances (or on an explicit manual check), the lane resolves
only the specific pages containing installed catalog pets.

A catalog-installed pet has an update available when **all** compatibility
checks pass (`minOpenPetsVersion`, when present, is `<= currentAppVersion`) and
any of the following holds for its effective package (`wardrobeZip ?? zip`):

1. Effective catalog ZIP URL differs from `installed.source.zip`, **or**
2. Catalog SHA-256 is present and differs from `installed.source.zipSha256`,
   **or**
3. Catalog `revision` is present and greater than `installed.source.revision`
   (or `installed.source.revision` is absent).

Incompatible pet updates (`minOpenPetsVersion > currentAppVersion`) are skipped
cleanly without downloading or recording a failure backoff.

`catalog-remote.ts` must propagate `revision`, `zipSha256`, and
`wardrobeZipSha256` from V3 pages into the desktop `CatalogPet` model, and
`app-state.ts` (`normalizeInstalledPet` / `validatePersistedState`) must accept
and preserve those optional fields without triggering state-recovery fallbacks.

### Non-Disruptive Hot-Reload

1. Introduce a general `updateCatalogPet(petId)` entry point in
   `pet-installation.ts` that supports **both Classic and Motion packages**
   (unlike `installPetWardrobe()`, which is restricted to Classic extras) and
   runs under `withPetInstallLock(petId, ...)`.
2. Download, verify SHA-256 (when provided), extract, validate, and commit via
   the existing `runPetInstallTransaction()` (atomic swap + rollback).
3. Preserve companion identity, custom name, desktop visibility, saved position,
   roaming preference, horizontal flip, and wardrobe schedule/outfit choice.
4. Refresh active companion, pinned, and agent pet windows through the existing
   `notifyPetInstallationChanged(petId, reason)` handler in `main.ts`
   (extending the handler with an explicit `"install" | "remove" |
   "background-update"` reason):
   - On `"background-update"`, check carrier busy predicates (active drag, open
     attached chat composer/panel, or active `ui:session` practice on that
     carrier).
   - If idle → reload immediately (`refreshPetWindowsForPetId`).
   - If busy → add `petId` to a `pendingRefreshPetIds` set and flush as soon as
     the interaction closes. Existing Motion windows remain safe in the
     meantime because `pet-motion-snapshot.ts` pins immutable asset snapshots
     across disk replacement.

### Excluded Pet Lanes

- **Built-in pet (`hoodie-cat-motion`):** Already synchronized from the app
  bundle on startup by `built-in-pet-installation.ts`.
- **`codex` local pets and `local` ZIP/folder imports:** Never overwritten by
  the remote catalog.
- **`team` pets:** Managed exclusively by `TeamService`.

---

## Versioning Alignment (v5.0.0)

- **Workspace npm packages:** Align all publishable/workspace packages to
  `5.0.0` (bump `@open-pets/pet-format` from `3.5.0` → `5.0.0`; all other
  packages are already `5.0.0`).
- **Protocol & schema versions stay independent:** Keep `manifestVersion: 3`,
  `sdkVersion: 4.x`, and `catalog.v3` separate from the `5.0.0` product version
  so schema compatibility remains explicit and additive rather than coupled to
  marketing releases.

---

## Control Center & Tray UX

- **Control Center → Settings → Updates:**
  - Single top-level **Check for updates** button + last-checked timestamp.
  - **Desktop App card:** current version (`v5.x.y`), status badge, download
    progress bar when downloading, **Restart to update** button when ready (or
    **View release** on manual-fallback installs), auto-update toggle, and
    channel selector (`Stable` / `Beta`).
  - **Plugins card:** summary (`All up to date`, `N updated`, or `N require
    permission approval` with direct link to Plugins), plus auto-update toggle.
  - **Pets card:** summary (`All up to date`, `N updated`, or `N updates
    available`), plus auto-update toggle.
- **Tray menu:**
  - Quiet when up to date.
  - Shows **Restart to update to v5.x.y** once an app update is downloaded, or
    **Update available (v5.x.y)** on manual-fallback installs.
  - Never pops up unsolicited modal dialogs.
- **Control Center IPC & live updates (`control-center-preload.cjs` / `windows.ts`):**
  - Keep existing `getUpdateStatus`, `checkForUpdates`, and
    `openUpdateReleasePage` preload methods working while adding unified
    snapshot/action handlers (`getUnifiedUpdateSnapshot`, `checkAllUpdates`,
    `downloadAppUpdate`, `restartToInstallUpdate`, `onUpdateSnapshotChanged`).
  - Broadcast throttled (≤ 4 Hz during downloads) update-state push events only
    to open Control Center windows so idle tray operation emits zero renderer
    IPC traffic.
- **Localization (`docs/i18n.md`):**
  - All new Settings → Updates labels, status badges, and Tray menu entries
    must be keyed through `apps/desktop/src/i18n/locales/en.json` with normal
    locale fallback.

---

## Module Ownership & Boundaries

Following the architecture rules in `AGENTS.md` (pure policy/protocol cores
separated from Electron/IO adapters):

| Module | Layer | Responsibility |
| --- | --- | --- |
| `apps/desktop/src/update-coordinator-core.ts` | Pure core | Schedule timing, exponential backoff/circuit breaker, unified snapshot composition, and lane state transitions. |
| `apps/desktop/src/app-update-capability.ts` | Pure core | Platform/distribution detection (`in-place` vs `store-managed` vs `manual-fallback` vs `dev`). |
| `apps/desktop/src/plugin-update-policy.ts` | Pure core | Permission/host expansion diffing and `max(bundled, overlay)` version resolution. |
| `apps/desktop/src/pet-update-policy.ts` | Pure core | Catalog v3 revision/SHA/URL update detection rules. |
| `apps/desktop/src/update-coordinator.ts` | Orchestrator | Owns timers, single-flight locks, power/online hooks, IPC snapshot broadcasts, and delegates to the 3 lane adapters. |
| `apps/desktop/src/app-updater.ts` | Electron adapter | Wraps `electron-updater` + existing GitHub release fallback, emits progress/downloaded events, integrates with `lifecycle.ts`. |
| `apps/desktop/src/plugin-service.ts` | Existing owner | Exposes safe background update execution, bundled overlay resolution, and pending-approval state. |
| `apps/desktop/src/pet-installation.ts` | Existing owner | Adds SHA-256 verification and background catalog update entry point with deferred window refresh. |
| `packages/pet-format/src/catalog-validation.ts` | Shared contract | Validates optional `revision`, `zipSha256`, and `wardrobeZipSha256` on catalog v3 entries. |

---

## Phased Delivery Plan

Each phase is a self-contained, reviewable unit with one clear responsibility,
no half-broken intermediate state, and its own targeted verification tests.

### Phase 0 — Package & State Contracts *(zero runtime behavior change)*

**Goal:** Align versions and land all additive data shapes so later phases
build on stable contracts.

- **Scope:**
  - Bump `@open-pets/pet-format` from `3.5.0` → `5.0.0` (matching all other
    workspace npm packages).
  - Add optional `revision`, `zipSha256`, and `wardrobeZipSha256` to
    `packages/pet-format/src/catalog-validation.ts` and propagate them through
    `apps/desktop/src/catalog-remote.ts`.
  - Add the 4 update preferences (`autoUpdateApp`, `autoUpdatePlugins`,
    `autoUpdatePets`, `appUpdateChannel`) and optional catalog pet source
    fields (`revision`, `zipSha256`) to `apps/desktop/src/app-state.ts`
    (`normalizePreferences`, `normalizeInstalledPet`, `validatePersistedState`).
  - Extend `PluginUpdateMetadata` in `apps/desktop/src/plugin-state.ts` with
    the `pendingApproval` structure.
- **Verify:** Unit tests for `pet-format` catalog validation, `app-state.ts`
  normalization/round-trip, and `plugin-state.ts` persistence.

### Phase 1 — Unified Update Coordinator & Scheduler

**Goal:** Establish the single scheduler, backoff engine, and transient cache
inside `domain-v5/`.

- **Scope:**
  - `apps/desktop/src/update-coordinator-core.ts` (pure): exponential backoff
    per `(lane, itemId, target)`, target-change reset, schedule jitter, unified
    snapshot composition.
  - `apps/desktop/src/update-state-store.ts`: atomic persistence for
    `domain-v5/openpets-update-state.json` (resets cleanly if corrupt/missing).
  - `apps/desktop/src/update-coordinator.ts`: single-flight per-lane locks,
    45 s startup settle delay, 4 h periodic timer, `powerMonitor` suspend/resume
    hooks, and throttled listener notifications.
  - Wire lifecycle start/stop into `main.ts` and `lifecycle.ts` (wrapping the
    existing GitHub release check as the initial app lane).
- **Verify:** Deterministic unit tests (fake clock) for backoff escalation,
  target-change reset, single-flight coalescing, and corrupt cache recovery.

### Phase 2 — In-Place Desktop App Updates (`electron-updater` + Fallback + CI)

**Goal:** Ship real in-place app updates on eligible platforms with zero risk
to unsigned/store/package-manager installs or quit cleanup.

- **Scope:**
  - Add `electron-updater` to `apps/desktop/package.json`.
  - `apps/desktop/src/app-update-capability.ts` (pure): platform/install mode
    classifier, macOS `codesign` output parser, and HTTPS-only
    `OPENPETS_APP_UPDATE_URL` validator.
  - Upgrade `apps/desktop/src/update-version.ts` to support full prerelease
    semver ordering for `beta` channel while keeping `stable` prerelease-free.
  - `apps/desktop/src/app-updater.ts`: lazy cached macOS `codesign` probe,
    `electron-updater` wrapper (progress + downloaded + install-on-quit), and
    `ETag`/`304`/`Retry-After`/beta-aware GitHub Releases fallback.
  - Add `prepareForAppUpdateRestart()` to `apps/desktop/src/lifecycle.ts` so
    async teardown finishes cleanly before `autoUpdater.quitAndInstall()`
    without racing the 250 ms hard-exit timer.
  - Configure `publish` in `apps/desktop/electron-builder.yml`, update
    `apps/desktop/checks/check-packaging-contract.ts` (assert `publish` config and
    bundled `app-update.yml`), and update
    `.github/workflows/signpath-windows.yml` to regenerate `latest.yml` against
    the final SignPath-signed NSIS installer.
- **Verify:** Unit tests for capability detection (signed/ad-hoc macOS,
  NSIS/Store Windows, AppImage/deb/rpm Linux), prerelease semver, ETag/304 &
  rate-limit fallback, and restart cleanup ordering; `package:dir` contract
  check confirms `app-update.yml` is bundled.

### Phase 3 — Plugin Auto-Updates & Bundled Official Overlays

**Goal:** Enable safe background updates for marketplace plugins and
out-of-band marketplace overlays for bundled official plugins.

- **Scope:**
  - `apps/desktop/src/plugin-update-policy.ts` (pure): canonical permission and
    exact `host:port` subset diffing plus `max(bundled, overlay)` resolution.
  - Tighten `apps/desktop/src/plugin-service.ts`:
    - Replace (instead of unioning) `approvedPermissions` and
      `approvedNetworkHosts` on update so dropped capabilities are revoked.
    - Preserve `bundled: existing.bundled` when updating bundled overlays.
    - Guard `#seedBundledPluginFromSource()` so valid newer overlays survive
      restart while `bundledVersion >= overlayVersion` or damaged overlays
      re-seed from `resources/plugins/official/`.
    - Add `checkAndApplyPluginUpdates()`: batch-check `catalog.v2.json` with
      targeted `getMarketplacePlugin(id)` fallback when latest is newer-but-
      incompatible; exclude `local`/`team`; defer while plugin owns an active
      `ui:session`, voice capture, or open command form; auto-apply safe
      updates via `#queueCatalogMutation(id, ...)`; record `pendingApproval` on
      permission/host expansion.
  - Wire the plugin lane into `update-coordinator.ts`.
- **Verify:** Behavior tests for unchanged auto-apply, dropped-permission
  revocation, expanded permission/`host:port` block, active-session deferral,
  overlay survival across restart, bundled upgrade superseding stale overlay,
  disabled-plugin file-only update, and rollback on activation failure.

### Phase 4 — Hash-Verified Pet Auto-Updates & Deferred Hot-Reload

**Goal:** Enable deterministic, hash-verified background updates for Classic
and Motion catalog pets without interrupting user interactions.

- **Scope:**
  - `apps/desktop/src/pet-update-policy.ts` (pure): `minOpenPetsVersion` gate
    and URL / SHA-256 / `revision` comparison.
  - Add `updateCatalogPet(petId, { reason })` to
    `apps/desktop/src/pet-installation.ts`: supports both Classic and Motion
    packages, verifies SHA-256 when provided before extraction, runs under
    `withPetInstallLock(petId, ...)` + `runPetInstallTransaction()`, and
    preserves companion/wardrobe/flip state.
  - Extend `notifyPetInstallationChanged(petId, reason)` in
    `pet-installation.ts` and `main.ts`: on `"background-update"`, check
    carrier busy predicates (drag, attached chat, active `ui:session`) and
    queue `pendingRefreshPetIds` until idle.
  - Short-circuit background pet checks on `catalog.v3.json`'s `generatedAt`
    and wire the pet lane into `update-coordinator.ts`.
- **Verify:** Behavior tests for `generatedAt` short-circuit, SHA-256 mismatch
  rejection, `minOpenPetsVersion` skip, Classic + Motion updates, deferred
  reload while busy, and `codex`/`local`/`team`/built-in exclusion.

### Phase 5 — Unified Control Center UI, Tray Actions & Docs Cutover

**Goal:** Expose clean user controls across Settings and Tray with live
progress and finalize all maintained documentation.

- **Scope:**
  - Extend `apps/desktop/control-center-preload.cjs` and
    `apps/desktop/src/windows.ts` IPC (preserving existing update methods while
    adding unified snapshot, check-all, download, restart-to-update, and
    throttled `≤ 4 Hz` push broadcasts to open Control Center windows only).
  - Build the unified **Settings → Updates** section (App card with download
    progress, Restart CTA, and channel selector; Plugins & Pets status cards
    with direct links to pending approvals; single **Check for updates** button
    and 3 per-lane auto-update toggles).
  - Update `apps/desktop/src/tray.ts` (**Restart to update to v5.x.y** when
    downloaded; **Update available** on manual fallback) and add all strings to
    `apps/desktop/src/i18n/locales/en.json`.
  - Update `docs/desktop.md`, `docs/plugins.md`, `docs/pets.md`,
    `docs/catalog.md`, `docs/auto-updates.md` (status → implemented), and
    `apps/desktop/src/codemap.md`.
- **Verify:** IPC/preload/tray tests, `pnpm --filter @open-pets/desktop typecheck`,
  `pnpm docs:build`, and `git diff --check`.

---

## Related Docs

- [Desktop app](/desktop) — process model, tray, Control Center, lifecycle, and logging.
- [Catalogs](/catalog) — pet catalog v3 and plugin marketplace contracts.
- [Plugin platform](/plugins) — manifest, permissions, and transactional plugin install/rollback.
- [Pets](/pets) — pet installation transactions and built-in pet sync.
- [Release](/release) — desktop packaging, signing, and release pipelines.
