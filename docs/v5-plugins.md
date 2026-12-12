---
description: "v5.0.0 plan and contracts for the OpenPets plugin platform: versioning, v4/v5 marketplace coexistence, reliable updates, unified icons, user self-development DX, reloading, and publishing."
---

# OpenPets v5 Plugin Platform Plan

> **Status:** Implemented for `v5.0.0` (Phases 0–5 complete and verified).
> This document defines the v5.0.0 contracts for plugin versioning, marketplace
> v4/v5 coexistence, update safety, unified icons, local self-development,
> reloading, live inspection, and publishing.

OpenPets already has strong plugin building blocks: a sandboxed JavaScript host
(`plugin-js-host.ts`), permission- and quota-checked SDK4 bridge
(`plugin-sdk-bridge.ts`), crash-safe install/rollback transactions
(`plugin-install-transaction.ts`), a Studio-backed marketplace (`web/studio`),
and a unified `UpdateCoordinator`.

What makes the plugin experience feel broken today is the **glue between those
pieces**: four competing version conventions, four diverging validators, five
conflicting icon pipelines, unqueued update/seeding edge cases, half-wired
local reloading and diagnostics, and a publishing workflow split between
monorepo-only scripts and high-friction web forms.

## Why this belongs in `v5.0.0`

`v5.0.0` is the long-lived foundation for Virtual Pet v2, desktop games,
community companions, and rapid out-of-band official plugin updates. Whatever
plugin manifest contract, icon rule, marketplace query protocol, update safety,
and local dev loop ship in `v5.0.0` set the floor for every plugin author and
every installed v5 desktop client afterward.

Getting this right in `v5.0.0` closes four classes of launch blockers:

1. **v4 and v5 clients stop breaking each other** on the shared Studio
   Marketplace, and the desktop release gate actually validates SDK4 releases.
2. **Auto-updates, bundled overlays, and startup recovery become safe** — no
   every-boot rewrites, no startup bricks on stale rollback markers, no silent
   `pendingApproval` traps, and working remote withdrawal/disablement.
3. **Icons work identically everywhere** — local dev, Installed, Browse, pet
   context menu, and bubble HUDs — without format contradictions or binary
   injection bugs.
4. **Any user can build, reload, inspect, pack, and publish a plugin** from a
   regular installed OpenPets app without cloning the monorepo.

## Current state vs. `v5.0.0` target

| Area | Current state (gaps) | `v5.0.0` target |
| --- | --- | --- |
| **Versioning & v4/v5 coexistence** | Studio returns one global `current` release per plugin ID; `catalog.v2.json` flips to SDK4 and hides plugins from v4; Browse fires up to 24× N+1 requests and breaks pagination; `marketplace-release-check.mjs` hardcodes `sdkVersion` `3.x`; prerelease floor hardcodes `5.0.0`. | Studio filters by optional `sdkMajor` and `appVersion` and returns exact compatible release + accurate `total`; unparameterized `catalog.v2.json` stays v4-safe; release gate derives SDK major from `--desktop-version`; prerelease check works for any `5.x.y-beta.z`. |
| **Validators & IDE schema** | 4 diverging validators (`plugin-validate.ts`, `plugin-manifest.ts`, `openpets.plugin.schema.json`, `marketplace-validator.mjs`); JSON Schema still enforces `sdkVersion: ^3.`; `marketplace-validator.mjs` crashes when `description` is omitted. | One pure shared validation core consumed by Desktop, `@open-pets/cli`, and Studio; JSON Schema updated and published for SDK4 / `minOpenPetsVersion` / `ui:session` / `network:local`; validator bundle freshness checked in CI. |
| **Updates & bundled overlays** | `checkAndApplyPluginUpdates` writes state outside `#queueCatalogMutation`; startup rewrites all 8 bundled plugins and wipes `pendingApproval`; stale rollback marker can brick `PluginService.start()`; `withdraw` never disables/reverts installed plugins; `UpdateCoordinator` not synced after manual updates; `electron-builder.yml` ships all 13 official plugins + `test.js`. | All state mutations serialized; startup skips unchanged valid bundled installs and preserves `update` metadata; per-marker recovery isolation + backoff on overlay auto-revert; `withdraw` / disable status enforced; manual updates sync `UpdateCoordinator`; installer bundles only the 8 bundled plugins without tests. |
| **Control Center UX** | Action toasts/errors render behind modal backdrops; `pendingApproval` has zero row visibility or diff view; `"already up to date"` renders as a red error; `team` plugins leak in mislabeled as Marketplace; `ui:session` renders as a raw i18n key; broken CSS merge in `plugins-page.css`. | Notices render inside open modals; Installed rows and detail dialog show update/approval badges and exact permission/host diffs; bulk Check/Update plugins; `team` plugins isolated; all permission labels & sensitive flags aligned; CSS fixed. |
| **Icons & assets** | 5 conflicting pipelines (`manifest.icon`, `assets.icons`, SVG-only `iconDataUrl` ≤64 KB, raster-only Marketplace upload, WebP-only `openpets-plugin-asset:`); uploaded PNG vanishes after install; HUD injects raw PNG/WebP bytes as SVG HTML; disabled plugin sprite previews 404; Studio `/media/{digest}` runs an uncached O(plugins × releases) scan. | One unified icon contract supporting `.svg`, `.png`, and `.webp` with explicit card-icon selection and consistent size limits; Marketplace defaults to the package icon and carries forward optional overrides; HUD safely separates SVG vs raster; disabled plugin previews load; Studio media endpoint indexed + immutable-cached. |
| **Self-development & reloading DX** | `openpets plugin new` assumes a monorepo clone, accepts invalid IDs, omits `locales/en.json` in 5/6 templates, and has a broken `reminder` menu; first-time UI local loads never start the watcher; watcher is non-recursive and doesn't refresh UI; `getPluginInspector` IPC has zero UI; no CLI `dev`/`reload`/`logs`/`pack`/`publish`. | Zero-to-running in <2 minutes with no repo clone; lazy recursive watcher + live UI refresh + manifest error display; single **"Reload from folder"** flow + built-in Developer Inspector & log viewer; local override over bundled/catalog plugins; `openpets plugin dev`, `pack`, `publish`, `logs`, and `test`. |
| **Publishing (external & official)** | External authors must zip manually and re-upload icon + all screenshots on every patch; duplicate Publisher Hub routes; manifest vs form metadata drift; official maintainers face a 5-step manual gauntlet across 6 scripts. | One consolidated Publisher Hub; media carries forward automatically on new versions; manifest metadata prefills listings; `openpets plugin pack` + `publish` for external authors; single batch workflow (`pnpm plugins:publish-official`) for official releases; legacy `web/scripts/sync-plugins.js` retired. |

---

## Pillar 1: Versioning & v4/v5 Compatibility

### Clear, consistent version semantics

Keep the four version axes explicit and eliminate every stale `"SDK v3"` / `^3.`
reference across packages, schemas, CLI help, and scripts:

| Dimension | `v5.0.0` contract | Owner |
| --- | --- | --- |
| Manifest format | `manifestVersion: 3` | `apps/desktop/src/plugin-manifest.ts` |
| Runtime SDK protocol | `sdkVersion: "4.x"` (`OpenPetsPlugin.sdkVersion = "4.0.0"`) | `apps/desktop/src/plugin-js-host.ts`, `packages/sdk/src/index.ts` |
| Minimum desktop version | `minOpenPetsVersion: ">= 5.0.0"` (optional `maxOpenPetsVersion`) | `apps/desktop/src/plugin-manifest.ts` |
| npm SDK package line | `@open-pets/plugin-sdk@^5.0.0` (package major, not protocol version) | `packages/sdk/package.json` |

Cleanup targets:
- Update stale `"SDK v3"` descriptions in `packages/sdk/package.json`,
  `packages/sdk/src/index.ts`, `packages/cli/src/index.ts`, `blume.config.ts`,
  and `packages/cli/schemas/openpets.plugin.schema.json`.
- Generalize the prerelease floor in `apps/desktop/src/plugin-manifest.ts` so
  any prerelease of `X.Y.Z` (e.g. `5.1.0-beta.1`, `5.1.0-rc.1`) satisfies
  `minOpenPetsVersion: "X.Y.Z"` — not only hardcoded `"5.0.0"`.
- Enforce canonical strict SemVer (no leading zeros like `01.0.0`) across
  `plugin-manifest.ts`, `plugin-catalog-validation.ts`, `plugin-marketplace.ts`,
  and `plugin-state.ts`, and guard `comparePluginVersions` against damaged
  persisted version strings.

### Multi-version coexistence in Studio Marketplace

A single plugin ID (such as `openpets.reminders`) can have approved SDK 3
releases for OpenPets v4 and approved SDK 4 releases for OpenPets v5 in the same
Studio database. Studio must resolve compatibility **server-side** instead of
forcing desktop clients to scrape every plugin detail:

1. **Parameterized browse & catalog projection:**
   - Extend `GET /api/marketplace/plugins` and
     `GET /api/marketplace/catalog.v2.json` with optional `sdkMajor` (e.g. `4`)
     and `appVersion` (e.g. `5.0.0`) query parameters.
   - For each plugin, select the highest approved release satisfying the
     requested `sdkMajor` and `minOpenPetsVersion` / `maxOpenPetsVersion`
     bounds, project listing fields (`name`, `description`, `iconUrl`,
     `version`, `permissions`, `downloadUrl`, `sha256`, `readme`, `changelog`)
     from **that selected release's snapshot** (never mixing v5 listing metadata
     with a v4 ZIP), and compute `total` and pagination over compatible plugins
     only.
   - Keep unparameterized `GET /api/marketplace/catalog.v2.json` projecting
     SDK 3 releases (or the legacy boundary) so already-shipped v4 desktop
     clients never lose plugins when v5 SDK4 releases are approved.
   - Desktop v5 passes `sdkMajor=4&appVersion=<appVersion>` on both browse and
     catalog update checks, eliminating the 24× N+1 detail-fetch storm and
     broken pagination in `apps/desktop/src/plugin-service.ts`.
2. **Release history clarity:**
   - `GET /api/marketplace/plugins/{id}` accepts optional `sdkMajor` /
     `appVersion` to select the compatible top-level summary while still
     returning release compatibility metadata (`sdkVersion`,
     `minOpenPetsVersion`, `maxOpenPetsVersion`) on each release entry.
   - Desktop `MarketplaceBrowser.tsx` labels or filters incompatible releases
     instead of showing green `"Approved"` badges for non-installable versions.
   - Website `web/app/components/marketplace/Detail.vue` displays each release's
     SDK / minimum OpenPets version in Release History.
3. **Fix release gates and bootstrap import:**
   - Update `web/scripts/marketplace-release-check.mjs` so `compatible()`
     selects required SDK major from `--desktop-version` (`>= 5.0.0` requires
     SDK `4.x`; `< 5.0.0` requires SDK `3.x`) instead of hardcoding `3.`.
   - Allow `POST /api/marketplace/admin/import/{pluginId}` (frozen historical
     inventory bootstrap) to validate against its explicit historical SDK3
     profile while ordinary submissions enforce SDK4 / `>= 5.0.0`, and add a
     real subprocess test in `web/studio/tests/test_marketplace_api.py` (do not
     only mock `validate_package`).

---

## Pillar 2: Reliable Installing, Updating & Bundled Overlays

### Main-process correctness & startup invariants

1. **Serialize all plugin state mutations:**
   - Run `#clearStaleUpdateMetadata`, `#recordPendingApproval`, and
     `#recordAvailableVersion` inside `#queueCatalogMutation(record.id, ...)`
     in `apps/desktop/src/plugin-service.ts`, re-reading the latest record
     inside the lock so a background check can never overwrite a completed
     manual update with stale `pendingApproval`.
   - Distinguish transient network/API errors from "no update available" in
     `#resolveCompatibleUpdateCandidate` so temporary offline blips never wipe
     valid `pendingApproval` or `availableVersion` metadata.
2. **Fast, non-destructive bundled seeding & overlay lifecycle:**
   - Update `resolveBundledSeedAction` (`apps/desktop/src/plugin-update-policy.ts`)
     so `existingVersion === bundledVersion` skips re-copying and re-validating
     when the installed directory and manifest pass a fast integrity check
     (eliminating 8× synchronous `sharp` validation + 8× state writes on every
     boot).
   - Preserve `existing.update` (`pendingApproval` / `availableVersion`) when
     seeding or refreshing bundled records in `plugin-service.ts`.
   - Handle bundled lineup changes cleanly:
     - Adding a previously non-bundled plugin to `bundledOfficialPluginIds` must
       never downgrade a newer installed marketplace version.
     - Removing a plugin from `bundledOfficialPluginIds` clears `bundled: false`
       on startup so users can uninstall it normally.
     - Guard `source === "team"` from bundled seeding collisions.
   - Record exponential failure backoff in `UpdateStateStore` whenever a broken
     marketplace overlay auto-reverts to its bundled copy so `UpdateCoordinator`
     does not ping-pong reinstall the same broken version 45 seconds later.
   - Use transactional directory replacement for runtime bundled-overlay
     reverts so `.bak-bundled-*` directories are never leaked.
3. **Crash-proof transaction recovery & repair:**
   - Wrap per-marker processing in `recoverPluginInstallTransactions`
     (`apps/desktop/src/plugin-install-transaction.ts`) so a single corrupt or
     stale journal marks only that plugin broken instead of aborting
     `PluginService.start()`, `TeamService`, Pet Assistant, and Voice Assistant.
   - Call `settlePluginInstallTransactionsForId` before bundled upgrades so a
     deferred rollback marker cannot conflict with a newer bundled version.
   - Ensure `commitPluginInstall` cleans up `stagePath` on every pre-journal
     error and allows updating/repairing an installed catalog plugin whose
     folder was removed on disk.
4. **Remote withdrawal / kill-switch enforcement:**
   - Expose explicit plugin/release withdrawal state in Studio's catalog
     projection (e.g. `withdrawnReleases` or `disabled: true` + `statusReason`)
     and preserve it through `plugin-marketplace.ts` / `plugin-catalog.ts`.
   - When an installed release is withdrawn:
     - For a bundled overlay, revert cleanly to the immutable bundled base.
     - For a non-bundled plugin, mark `catalogDisabled: true` and stop the
       runtime (and recover cleanly if a new approved release later replaces it,
       fixing the `catalogDisabled` re-enable deadlock in
       `#updateCatalogMetadata`).
5. **Sync `UpdateCoordinator`, honor `disableCatalog`, and trim installer bloat:**
   - Call `UpdateCoordinator.updatePluginLane()` after manual `installCatalog`,
     `updateCatalog`, and `uninstall`, and clear backoff for manually updated
     versions.
   - Retry deferred busy plugin updates automatically when the blocking
     `ui:session` / voice / command-form interaction closes instead of waiting
     up to 4 hours.
   - Enforce `this.#disableCatalog` across `getMarketplacePlugins`,
     `getMarketplacePlugin`, `installCatalog`, and `updateCatalog`.
   - Update `apps/desktop/electron-builder.yml` so `extraResources/plugins/official`
     ships only the 8 bundled plugins declared in `bundled-plugins.ts` and
     excludes `test.js` files.
   - Ensure Studio respects reverse-proxy forwarded scheme (`https`) when
     building `downloadUrl` and media URLs so `plugin-package.ts` origin checks
     never fail behind TLS termination.

### Control Center install & update UX

- **Modal-local notices:** Render success and error banners **inside**
  `PluginDetailDialog` and `MarketplaceBrowser`'s detail dialog instead of on
  the parent page behind `AccessibleDialog`'s backdrop.
- **Visible update & approval states:**
  - Show a clear pill/badge on `PluginRow` when `plugin.update?.pendingApproval`
    or `plugin.update?.availableVersion` is present.
  - Inside `PluginDetailDialog`, render an explicit **Pending update** card
    listing target version plus exact **added permissions** and **added network
    hosts** before the user clicks **Approve & update**.
  - Clicking **Check for update** on an already-current plugin shows a neutral
    `"Up to date"` confirmation instead of a red error banner.
  - Add a top-level **Check for updates / Update all** action on Installed and
    Settings → Updates (mirroring Pets), and relabel Browse's known-update
    button from `"Check updates"` to `"Update"`.
  - Show a `"Marketplace overlay"` indicator and `"Revert to bundled"` action
    for overlaid bundled plugins.
- **Clean boundaries & copy fixes:**
  - Exclude `source === "team"` from `PluginsPage` mutating controls (or show
    read-only rows with a **"Manage in Teams"** link).
  - Add `"ui:session"` to `renderer/src/plugins/plugin-types.ts` and
    `apps/desktop/src/i18n/locales/en.ts`; add `"network:write"` to
    `sensitivePermissions` in `plugin-display.tsx`.
  - Fix the broken CSS merge in `apps/desktop/src/renderer/src/plugins/plugins-page.css`.

---

## Pillar 3: Unified Icon & Asset Contract

Replace the five disconnected icon paths with **one simple, predictable model**
that works identically across Local Dev, Installed, Marketplace Browse, Pet
Context Menu, and Pet HUDs.

### Manifest & format rules

1. **Explicit card icon selection (no alphabetical guessing):**
   - Add an optional top-level **`cardIcon`** field naming a declared key in
     `assets.icons` (e.g. `"cardIcon": "main"`).
   - Keep `manifest.icon` strictly as the built-in fallback glyph enum
     (`plugin | bell | timer | github | heart | sparkles | coffee | focus | droplet`)
     when no custom icon asset is declared.
   - Resolution order for a plugin's card icon:
     1. Explicit `manifest.cardIcon` (must reference a key in `assets.icons`;
        validated at manifest time).
     2. If omitted and `assets.icons` has entries: match `id` tail → match
        `manifest.icon` → first valid icon key (filtering by supported format
        *before* selecting, so a sibling `.png` never masks an `.svg`).
     3. Built-in glyph fallback from `manifest.icon` (default `"plugin"`).
2. **Consistent format & size policy everywhere:**
   - Support **`.svg`, `.png`, and `.webp`** for card icons across Desktop
     Installed, Local Dev, Pet Context Menu, and Marketplace Browse.
   - Enforce one consistent size ceiling at manifest/package validation time
     (64 KB for `.svg`, 256 KB for `.png`/`.webp`) so icons are never silently
     dropped at render time after passing validation.
   - Cache resolved installed icon bytes/URLs per `(pluginId, version, revision)`
     instead of re-reading SVG files from disk on every `getSnapshot()`.
3. **Marketplace icon unification & media performance:**
   - During submission/packaging, Studio automatically extracts and stores the
     validated package's card icon (sanitized `.svg` or normalized WebP for
     raster) as the listing's default icon.
   - Multipart `icon` upload becomes an **optional store override** (supporting
     `.png`, `.webp`, `.jpg`, and sanitized `.svg`).
   - Patch/minor releases **automatically carry forward** existing listing icon
     and screenshots unless the author explicitly replaces or removes them.
   - Serve `GET /api/marketplace/media/{digest}` via a direct SQLite index on
     referenced approved media digests (replacing the O(plugins × releases) full
     JSON scan) with `Cache-Control: public, max-age=31536000, immutable`.
   - Add an `onError` glyph fallback to `MarketplaceIcon` in
     `MarketplaceBrowser.tsx`.

### Asset security, protocol & CSP fixes

- **Fix HUD binary injection (`plugin-sdk-bridge.ts` + `pet-window-render.ts`):**
  Branch HUD item icons by file extension just like indicator assets — inline
  sanitized `.svg` markup only for `.svg` files, and render `.png`/`.webp` via
  `<img src="...">` (never `readFileSync(..., "utf8")` on raster bytes).
- **Allow disabled plugin previews on `openpets-plugin-asset:`:**
  Permit Control Center settings (`SpriteGridField` and installed card icons) to
  load declared static assets for installed-but-disabled plugins, while keeping
  the plugin's JS runtime stopped.
- **Dev cache busting:** Include a local snapshot revision/mtime query parameter
  (`?rev=<ts>`) for `source === "local"` plugins on `openpets-plugin-asset:` and
  bypass immutable caching for local dev plugins so edited sprites/icons update
  immediately on reload.
- **Dev CSP alignment:** Allow the configured local `OPENPETS_MARKETPLACE_API_URL`
  loopback origin in dev CSP (`apps/desktop/vite.config.ts`) so local Studio
  testing on `:8787` or `:8797` never silently blocks icons/screenshots.
- **Clean up dead `command.icon`:** Either wire declared `command.icon` into pet
  context menu items (using `menu-icons.ts`) or remove the misleading field from
  the SDK/bridge contract.

---

## Pillar 4: Single Source of Truth for Validation & Schema

Eliminate all validator drift by making **one pure validation core** the sole
authority for Desktop, `@open-pets/cli`, and Studio Marketplace:

1. **Shared pure manifest & package validator:**
   - Extract the pure manifest/config/asset/compatibility validation logic
     (currently duplicated across `apps/desktop/src/plugin-manifest.ts`,
     `packages/cli/src/plugin-validate.ts`, and
     `scripts/marketplace-validator.mjs`) into one dependency-light shared core
     (e.g. a subpath in `@open-pets/plugin-sdk` or an internal workspace package
     bundled into `@open-pets/cli`, `@open-pets/desktop`, and
     `web/studio/tools/plugin-validator.cjs`).
   - Support two explicit, documented validation profiles on that single engine:
     - **`local` (default for dev/load):** validates manifest schema, strict
       SemVer, SDK4 + `minOpenPetsVersion >= 5.0.0`, unknown fields, `cardIcon`
       / `icon`, `configSchema` defaults & `sprite-grid` refs, asset types/sizes,
       entry file existence, and `$t:` resolution when `$t:` is used.
     - **`marketplace` (for `pack` / `publish` / Studio):** adds archive limits,
       `description` presence, resolved localized display text, and official
       plugin locale rules.
2. **Simplify `locales/en.json` for external authors:**
   - Make `locales/en.json` **optional** for external/community plugins that use
     plain English strings in `openpets.plugin.json` and never reference `$t:`.
   - Require `locales/en.json` whenever any `$t:` key is present in the manifest
     (and for all official plugins under `plugins/official/`).
   - Support both flat and nested locale JSON consistently across Desktop,
     `check-plugin-locales.mjs`, and `marketplace-validator.mjs`.
   - Guard optional `manifest.description` cleanly (never crash on `startsWith`).
3. **Fix remaining contract mismatches:**
   - Align `network` permission coupling across manifest and catalog validators:
     any of `network`, `network:write`, or `network:local` counts as a network
     permission paired with `network.hosts`; normalize hosts case-insensitively
     everywhere.
   - Align asset count limits and ZIP entry budgets across manifest, schema, and
     `plugin-package.ts`.
   - Update `packages/cli/schemas/openpets.plugin.schema.json` to SDK4
     (`sdkVersion: ^4.`, `minOpenPetsVersion`, `maxOpenPetsVersion`, `cardIcon`,
     `ui:session`, `network:local`, `additionalProperties: false`) and publish
     it at `https://openpets.dev/schemas/openpets.plugin.schema.json`.
   - Wire `pnpm marketplace:validator:check` into root `pnpm check` / CI, and
     ensure Studio's local Python runner resolves `sharp` cleanly outside Docker.

---

## Pillar 5: User Self-Development Simplicity, Reloading & Live DX

A user who installed OpenPets from `openpets.dev` should be able to go from
zero to a live, hot-reloading custom plugin in **under two minutes** without
cloning the OpenPets repository.

### 1. Frictionless authoring & SDK correctness

- **Fix `openpets plugin new` (`packages/cli/src/index.ts` & `plugin-templates.ts`):**
  - Use the exact same plugin ID regex as desktop/marketplace (lowercase, 3–64
    chars, valid start/end).
  - Either wire `--author` into `README.md` / listing metadata or remove the
    dead flag.
  - Ensure all 6 templates (`blank`, `reminder`, `ambient`, `ai-chat`,
    `tamagotchi`, `calendar`) pass both `local` and `marketplace` validation out
    of the box.
  - Fix the `reminder` template's broken `ctx.ui.menu.setItems` `onSelect`
    pattern to use `ctx.ui.menu.onSelect(...)`.
  - Update CLI stdout and generated `README.md` to guide users through
    `openpets plugin dev` and Control Center's **Load a plugin folder** — never
    telling external users to clone the monorepo and run `pnpm dev:desktop`.
  - Document and support one clean primary export style
    (`export function register(OpenPetsPlugin)` or `export default { ... }`),
    and fail loudly in `plugin-js-host.ts` if a module exports `register` but
    never registers handlers (instead of silently succeeding as a no-op).
- **Fix SDK & test harness bugs (`packages/sdk/`):**
  - Fix `OpenPetsConfigFieldType` `"multiselect"` → `"multiSelect"` to match
    desktop manifest validation.
  - Declare `readonly sdkVersion: string` on `OpenPetsPluginApi`.
  - Fix `harness.tick(dtMs)` to invoke `ctx.pet.onTick` handlers, align
    `FakeClock` with `Date.now()`, record `ctx.log.*` in `harness.calls`, and
    add `selectMenuItem` so menu handlers are actually testable.
- **Multi-file JS & TypeScript support without complicating the sandbox:**
  - Keep the desktop sandbox single-file and locked down (so plain `index.js`
    plugins need zero build step, and warn clearly if raw `entry` contains
    unbundled relative `import`/`require`).
  - Give `openpets plugin dev` and `openpets plugin pack` optional transparent
    `esbuild` single-file bundling when a plugin uses TypeScript (`src/index.ts`)
    or relative imports, writing to `dist/index.js`.
  - Avoid Chromium's `data:` URI size ceiling in `plugin-js-host.ts` by serving
    the validated entry module via a dedicated per-host custom protocol or Blob
    URL instead of URL-encoding up to 1 MB into a `data:` URI.

### 2. Trustworthy hot-reloading & live debugging

- **Always-on lazy watcher:** Lazily initialize `devPluginWatcher` in
  `apps/desktop/src/main.ts` whenever the first local plugin is loaded via UI or
  IPC (never require an app restart to get hot reload).
- **Recursive watching with smart ignores:** Watch the plugin source folder
  recursively (`locales/`, `assets/`, `panels/`, `dist/`) while ignoring
  `.git`, `node_modules`, `test.js`, `README.md`, and `.DS_Store`.
- **Live Control Center updates & visible errors:**
  - Call `broadcastPluginRecordsRefresh()` after every hot reload (success or
    failure) and every `PluginRuntime.#markBroken`.
  - Persist a transient `lastReloadError` on local dev records when a manifest
    JSON syntax error or validation error occurs on save, displaying it inline
    in Control Center instead of silently keeping the stale version running.
  - Clear cached `locales/*.json` on local refresh even when the plugin is
    disabled, and resolve `$t:` display names before showing the local
    permission dialog.
- **Unify local dev UI actions:**
  - Replace the confusing pair of **"Reload"** (stale snapshot) and **"Refresh
    folder"** with one clear **"Reload from folder"** action for local plugins
    (and place a quick reload icon button right on the row plus **"Reveal
    folder"** next to `sourcePath`).
  - Fix false toasts: canceling a permission dialog returns `{ ok: false,
    cancelled: true }` (no green `"refreshed"` toast), and re-selecting an
    existing local folder via **Load a plugin folder** confirms reload instead
    of showing `"No local plugin loaded."`.
- **Build the Developer Inspector UI (backend already exists):**
  - Wire the existing `openpets:plugins-inspector` (`getPluginInspector(id)`)
    into a collapsible **Inspector & Logs** panel inside `PluginDetailDialog`
    (shown for local dev plugins and broken plugins):
    - `lastError` + full untruncated stack/message for local dev plugins
    - Live ring buffer (e.g. last 200 entries) of `ctx.log.*` and `console.*`
      for that plugin (fixing the `id` vs `pluginId` log key mismatch)
    - Active schedules, registered commands, menu items, bubbles, panels, event
      subscriptions, and quota counters
    - **"Reset plugin storage & config"** button for fast local iteration.
- **Safe local dev override of installed/bundled plugins:**
  - Allow loading a local dev folder with the same ID as an installed catalog or
    bundled plugin as an explicit **local dev override** (retaining storage and
    offering a one-click **"Stop local override"** to restore the installed or
    bundled copy).
  - Scope `#pruneStaleDevLocalPlugins` strictly to plugins originally loaded by
    `OPENPETS_DEV_PLUGIN_ROOTS` (never delete UI-loaded local plugins or their
    storage), and fix `isUnderPath` to use `path.relative` so Windows works.

### 3. Complete `@open-pets/cli` developer surface

Add narrow, owner-scoped plugin methods to the local IPC server
(`apps/desktop/src/local-ipc-protocol.ts`) — `plugins.list`,
`plugins.load-local`, `plugins.reload`, `plugins.unload`, `plugins.logs` — so
`@open-pets/cli` provides a full, cohesive developer CLI:

| Command | Purpose |
| --- | --- |
| `openpets plugin new <name> [--template ...] [--id ...]` | Scaffold a valid SDK4 plugin ready for immediate local dev and testing. |
| `openpets plugin validate [dir] [--marketplace]` | Run the exact shared validator (`local` or `marketplace` profile). |
| `openpets plugin test [dir]` | Run the plugin's SDK4 harness tests + manifest/locale/asset check. |
| `openpets plugin dev [dir]` | Optional `esbuild` watch bundle → load into running OpenPets via local IPC → auto-reload on save → stream plugin logs to terminal. |
| `openpets plugin reload <id>` / `logs <id>` | Manually trigger reload or tail recent plugin logs from the terminal. |
| `openpets plugin pack [dir] [--out <zip>]` | Build a clean, allowlist-only ZIP (manifest, entry, declared assets/panels, locales, LICENSE — never `test.js`, `.DS_Store`, `node_modules`) and validate against the `marketplace` profile. |
| `openpets plugin publish [dir]` | Authenticate with Studio, reserve ID if needed, pack, and submit a release from the terminal without cloning the OpenPets monorepo. |

---

## Pillar 6: Clean Publishing (External Authors & Official Maintainers)

### External author publishing

- **Consolidate Publisher Hub UI:** Keep one canonical publisher workflow in
  `web/` (retire duplicate state/components between `/plugins/publish` and
  `/studio/plugins/{my,publish}`, and guard public-page links until an approved
  release exists).
- **Zero redundant re-uploads on updates:** Allow `POST /api/marketplace/publisher/plugins/{id}/releases`
  to accept `keepIcon: true` / `keepScreenshots: true` (or explicit existing
  digest lists) so patch releases carry forward prior media automatically
  without re-uploading files from disk.
- **Stop metadata drift:** Default listing `name` and `description` from the
  validated manifest's resolved strings (editable only as an explicit store
  summary override, never silently diverging), and relax unnecessary HTML
  `required` attributes where the API accepts empty defaults (e.g. initial
  `changelog`).
- **Align categories end to end:** Standardize one canonical category set across
  Studio DB, migration/seed data, website Publisher Hub, website Browse, and
  Desktop `MarketplaceBrowser` (retiring legacy `Wellness | Focus | Developer |
  Other` mismatches).
- **Allow CLI token minting or device/browser login** in Studio account settings
  so `openpets plugin publish` does not require copying raw session cookies or
  headers.

### Official maintainer publishing

Replace the 5-step manual gauntlet with a single auditable maintainer flow:

1. **Checked-in listing metadata:** Add a lightweight optional `marketplace.json`
   (excluded from runtime ZIPs) alongside `plugins/official/*` carrying
   `category`, `tags`, `sourceUrl`, `homepageUrl`, and `license`, with `README.md`
   and package icon picked up automatically.
2. **Batch official release command (`pnpm plugins:publish-official`):**
   - Validates and packs changed official plugins into immutable artifacts using
     the shared validator.
   - Submits only versions not already published on Studio, carrying forward
     screenshots/media automatically.
   - Keeps explicit review/approval audit records in Studio (with an admin
     batch-review view in `/plugins/admin` rather than 13 manual one-by-one
     ownership assignments and form uploads).
3. **Admin UX & legacy cleanup:**
   - Allow admins to reserve `openpets.*` IDs directly in the web UI (remove the
     hardcoded `${username}.${slug}` restriction for admins in
     `useMarketplace.js`).
   - Link `/plugins/admin` from `/studio/admin` and attach `author` metadata on
     admin report rows in `repository.py`.
   - Remove or hard-lock the hazardous legacy `web/scripts/sync-plugins.js`
     script so it can never overwrite the frozen v4 static catalog, and align
     `AGENTS.md` / `package.json` release-validation script names.

---

## Module Ownership & Boundaries

| Layer | Owner | Responsibility |
| --- | --- | --- |
| **Shared pure core** | Shared manifest/package validator (`packages/sdk` subpath or internal workspace package) | Pure schema, SemVer, compatibility, permission, network host, config, icon/asset, and locale validation shared across Desktop, CLI, and Studio. |
| **Desktop main process** | `apps/desktop/src/plugin-service.ts`, `plugin-install-transaction.ts`, `plugin-update-policy.ts`, `plugin-dev-watcher.ts`, `plugin-asset-protocol.ts`, `plugin-js-host.ts` | Serialized state transitions, bundled overlay seeding/reverts, per-marker recovery, recursive dev watching, local overrides, log ring buffer, and asset serving. |
| **Desktop local IPC** | `apps/desktop/src/local-ipc-protocol.ts`, `local-ipc-server.ts` | Bounded local dev plugin commands (`load-local`, `reload`, `list`, `logs`) consumed by `@open-pets/cli`. |
| **Desktop Control Center** | `apps/desktop/src/renderer/src/plugins/*`, `MarketplaceBrowser.tsx`, `SettingsPage.tsx` | Modal-local notices, `pendingApproval` badges + permission diffs, Developer Inspector & logs drawer, unified icons, and clean Teams separation. |
| **CLI & SDK** | `packages/cli/src/*`, `packages/sdk/src/*` | Templates, `validate`, `test`, `dev` (watch + `esbuild` bundle + IPC reload/logs), allowlist `pack`, `publish`, and deterministic harness parity. |
| **Marketplace API & Web** | `web/studio/studio/marketplace/*`, `web/studio/studio/api/marketplace.py`, `web/scripts/marketplace-release-check.mjs`, `web/app/*` | `sdkMajor`/`appVersion`-aware browse & catalog projection, indexed immutable media serving, media carry-forward on updates, withdrawal status, consolidated Publisher Hub, and SDK-aware release gate. |

---

## Phased Delivery Plan for `v5.0.0`

Each phase is a coherent, independently testable unit. **Phases 0–4 ship in
`v5.0.0`**; Phase 5 completes the full CLI publishing & maintainer batch
automation (either right before `v5.0.0` tag or as `v5.0.1` without holding up
the desktop binary).

### Phase 0 — Multi-Version Marketplace Coexistence & Release Gate *(Launch Blocker)*

- **Scope:**
  - Add optional `sdkMajor` and `appVersion` query filtering to Studio
    `GET /api/marketplace/plugins`, `GET /api/marketplace/plugins/{id}`, and
    `GET /api/marketplace/catalog.v2.json` (keeping unparameterized
    `catalog.v2.json` safe for v4 clients).
  - Pass `sdkMajor=4&appVersion=<appVersion>` from desktop `plugin-marketplace.ts`
    and `plugin-catalog.ts`; remove the N+1 client fallback loop and fix
    accurate `total`/pagination.
  - Fix `web/scripts/marketplace-release-check.mjs` to derive required SDK major
    from `--desktop-version`.
  - Restore historical SDK3 validation support for `POST /api/marketplace/admin/import/{id}`
    and add a real `plugin-validator.cjs` subprocess test in Studio tests.
  - Fix Studio `GET /api/marketplace/media/{digest}` with an indexed digest
    lookup + `Cache-Control: public, max-age=31536000, immutable`, and fix
    reverse-proxy `https` URL generation.
- **Verify:** Studio pytest suite with real `plugin-validator.cjs` execution
  covering dual v4 (SDK3) + v5 (SDK4) releases for the same plugin ID; desktop
  Browse pagination test; `marketplace-release-check.mjs --desktop-version 5.0.0`
  passes against SDK4 releases and fails if none exist.

### Phase 1 — Update Safety, Bundled Overlays & Startup Recovery *(Launch Blocker)*

- **Scope:**
  - Queue all `checkAndApplyPluginUpdates` state writes through
    `#queueCatalogMutation` and preserve metadata on transient network errors.
  - Stop every-boot bundled rewrites (`existingVersion === bundledVersion`),
    preserve `existing.update`, handle bundled additions/removals and `team`
    isolation, settle transactions before bundled upgrades, and wrap
    `recoverPluginInstallTransactions` per-marker.
  - Record backoff on broken overlay auto-revert, make runtime reverts
    transactional, and fix `commitPluginInstall` missing-target repair +
    staging cleanup.
  - Wire Studio withdrawal status into desktop disable/revert, sync
    `UpdateCoordinator.updatePluginLane()` after manual actions, retry deferred
    busy updates on session close, generalize prerelease `minOpenPetsVersion`,
    enforce `disableCatalog` consistently, and trim `electron-builder.yml` to
    the 8 bundled official plugins (excluding `test.js`).
- **Verify:** Deterministic behavior tests for race conditions, restart metadata
  preservation, corrupt marker startup survival, overlay revert backoff,
  withdrawal disable/revert, prerelease `5.1.0-beta.1` compatibility, and
  `package:dir` packaging contract check.

### Phase 2 — Unified Icon & Asset Contract + Critical Control Center Fixes

- **Scope:**
  - Add optional `cardIcon`, support `.svg`/`.png`/`.webp` consistently with
    one validated size cap (64 KB SVG / 256 KB raster), filter supported formats
    before fallback selection, and cache installed icon resolutions.
  - Fix the HUD binary injection bug (`plugin-sdk-bridge.ts` +
    `pet-window-render.ts`).
  - Allow disabled plugin previews on `openpets-plugin-asset:`, add dev cache
    busting (`?rev=`), align dev CSP loopback origins, and add `onError`
    fallback on `MarketplaceIcon`.
  - Default Marketplace listing icons from the validated package icon and allow
    optional media carry-forward on new releases.
  - Fix Control Center UX: modal-local notices, `pendingApproval` / update row
    badges + permission diff card, neutral `"Up to date"` status, bulk
    Check/Update plugins, `"Revert to bundled"` for overlays, Teams isolation,
    `ui:session` i18n + `network:write` sensitive styling, and `plugins-page.css`
    cleanup.
- **Verify:** HUD raster/SVG rendering tests, disabled plugin protocol test,
  Control Center component/IPC tests for modal notices and `pendingApproval`
  diffs, plus manual visual check across Installed, Browse, Detail, and pet
  right-click menu.

### Phase 3 — Single Validator Core, Schema & SDK/Template Fixes

- **Scope:**
  - Unify Desktop, `@open-pets/cli`, and Studio onto one shared pure validation
    core with `local` and `marketplace` profiles.
  - Make `locales/en.json` optional for external plugins unless `$t:` is used,
    support flat and nested locales uniformly, guard optional `description`,
    align `network:*` coupling and asset/ZIP limits, and wire
    `marketplace:validator:check` into root checks.
  - Update and publish `packages/cli/schemas/openpets.plugin.schema.json` for
    SDK4 / v5; remove stale `"SDK v3"` strings across packages/CLI.
  - Fix `openpets plugin new` (ID regex, templates, `reminder` `ui.menu.onSelect`,
    non-monorepo README), `OpenPetsConfigFieldType` (`"multiSelect"`),
    `harness.tick()`, `FakeClock` / `Date.now()`, `ctx.log` capture, and fail
    loudly on silent no-op `register()` exports.
- **Verify:** Shared validator conformance tests across all 6 templates + all
  18 repo plugins; `pnpm plugins:test`; `pnpm marketplace:validator:check`;
  schema validation of every generated template manifest.

### Phase 4 — Instant Reloading, Developer Inspector & Local Dev DX

- **Scope:**
  - Lazily initialize `devPluginWatcher` on first UI/IPC local plugin load;
    watch recursively with smart ignores; broadcast `broadcastPluginRecordsRefresh()`
    on every hot reload and crash; surface manifest parse errors in UI; clear
    stale locale caches for disabled plugins; resolve `$t:` in local permission
    dialogs.
  - Merge local `"Reload"` / `"Refresh folder"` into **"Reload from folder"**
    with inline row reload + **"Reveal folder"**, fix false toasts, and build
    the **Inspector & Logs** panel in `PluginDetailDialog` backed by
    `getPluginInspector(id)` + a per-plugin untruncated dev log ring buffer +
    **"Reset storage/config"**.
  - Support safe local dev overrides over installed/bundled plugins, scope
    `#pruneStaleDevLocalPlugins` to root-loaded plugins only (fixing Windows
    `isUnderPath`), and avoid Chromium `data:` URI size caps in
    `plugin-js-host.ts`.
  - Add local IPC plugin dev methods + `openpets plugin dev`, `reload`, `logs`,
    and `test` (with optional transparent `esbuild` bundling for TS/multi-file
    plugins).
- **Verify:** End-to-end local dev test (scaffold → `openpets plugin dev` → edit
  nested locale/asset/entry → verify live reload & UI refresh → introduce syntax
  error → verify surfaced error → fix → verify recovery → inspect logs &
  schedules); local override & restore test.

### Phase 5 — Publishing Polish (External CLI + Official Maintainer Batch Flow)

- **Scope:**
  - Add allowlist-only `openpets plugin pack` and `openpets plugin publish` in
    `@open-pets/cli` (with clean Studio token/login support).
  - Consolidate duplicate web Publisher Hub routes, align categories across
    web/desktop/DB, prefill listing text from validated manifest, and carry
    forward existing media by default in web + API.
  - Add `pnpm plugins:publish-official` batch flow + admin `openpets.*` web
    reservation + `/studio/admin` → `/plugins/admin` navigation link + report
    `author` hydration; retire legacy `web/scripts/sync-plugins.js`.
- **Verify:** Dry-run end-to-end external publish (`new → dev → test → pack →
  publish → admin approve → desktop install → patch update with carried-forward
  media → desktop auto-update`) and official batch release dry-run against local
  Studio.

---

## Explicitly out of scope for `v5.0.0` (`v5.1+`)

Keep `v5.0.0` focused and shippable by deferring these cleanly (see also
[v5-later](/v5-later)):

- In-app Studio OAuth login inside Control Center (anonymous desktop Browse &
  installs remain the `v5.0.0` model; in-app hearts/ratings/comments land with
  Studio auth in `v5.1`).
- New SDK4 runtime capabilities such as WASD Play Sessions or HUD `pips` /
  `countdown` / multi-HUD docks.
- Automated community plugin CI publishing bypassing Studio administrator review.

---

## Related docs

- [Plugin platform](/plugins) — current runtime architecture, manifest,
  permissions, sandbox, and install mechanics.
- [Plugin SDK4](/sdk) — author-facing API namespaces and deterministic harness.
- [Plugin marketplace](/marketplace) — Studio API contract, review workflow, and
  durable invariants.
- [Auto-Updates](/auto-updates) — unified three-lane update coordinator.
- [Official plugins](/official-plugins) — official lineup, bundling defaults,
  and companion behavior rules.
- [v5-later](/v5-later) — post-`v5.0.0` companion roadmap.
