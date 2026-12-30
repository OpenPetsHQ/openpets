---
description: User-trust release confirmation standard for OpenPets across Windows, macOS, and Linux — fresh installs, lived-in upgrades, in-place auto-updates, notification modals, and failure-safety checks.
---

# Release confirmation testing

Unit tests, contract tests, and packaging checks catch code and bundle defects,
but they do not exercise real OS installers, code signatures, desktop sessions,
in-place updater handoffs, or upgrading a real user's existing profile.
**Release confirmation testing** is the final gate that ensures users are never
afraid to click **Update**.

## User-trust guarantees

Every desktop release must uphold these non-negotiable promises:

1. **Zero data loss on upgrade:** Installing a new release over an existing
   profile preserves user preferences, companions, window positions, installed
   pets, conversation history, and plugin storage non-destructively.
2. **Graceful plugin degradation:** Incompatible older plugins never crash
   startup and never lose their saved config or storage; they stay visible with
   a clear compatibility reason.
3. **Trustworthy in-place updates:** On supported platforms (Windows NSIS,
   writable Linux AppImage, Developer-ID-signed macOS), in-place updates verify
   checksums against the final shipped artifact and hand off cleanly on restart
   without hanging or stranding users on an older version. Unmanaged or ad-hoc
   installs route cleanly to manual fallback.
4. **Respectful in-app notifications:** What's New, Update prompts, and
   Announcements never steal focus on startup, obey strict modal priority
   (**What's New > Update prompt > Announcement modal**, max one modal per
   Control Center open), persist snooze/skip/dismissal atomically, and render
   cleanly in both light and dark themes with zero raw `$t:` keys.
5. **Offline & failure safety:** Unreachable networks never block startup or
   hang Control Center, and corrupt state files self-heal or quarantine cleanly
   instead of crash-looping.
6. **Every escaped bug becomes a gate:** Any regression caught during release
   confirmation or reported after release is turned into a permanent automated
   assertion in this suite so the same failure mode cannot ship twice.

## Platform matrix

Confirm the actual shipped release artifacts — never a `pnpm dev` checkout — on
native target architectures:

| Platform | Target artifacts | Execution environment |
| --- | --- | --- |
| **Windows x64** | Signed `OpenPets-<version>-win-x64-setup.exe` + `latest.yml` | Native x64 Windows VM with an interactive desktop session and snapshot/rollback support |
| **macOS** | `OpenPets-<version>-mac-arm64.dmg` (and `x64` / `.zip` when changed) + `latest-mac.yml` | Dedicated macOS host or clean macOS VM with a logged-in GUI session |
| **Linux x64** | `OpenPets-<version>-linux-x86_64.AppImage`, `OpenPets-<version>-linux-amd64.deb`, + `latest-linux.yml` | Native x64 Linux VM (Ubuntu 24.04 baseline) with FUSE2/3, D-Bus, X11/WM, and snapshot/rollback support |

Running x64 installers under ARM emulation does not count as native release
confirmation for x64 artifacts.

## Confirmation tiers

To keep releases fast without cutting corners, confirmation is split into two
clear tiers:

| Tier | When required | Required coverage |
| --- | --- | --- |
| **Tier 1 — Every desktop release** | Every patch, minor, or major desktop release | Fresh install + lived-in `N-1 → N` upgrade + clean second restart + bundled CLI/IPC smoke + Control Center visual/log sanity across Windows x64, macOS, and Linux x64 |
| **Tier 2 — Major & high-risk releases** | Major releases (e.g. `v4 → v5`) and any release changing installers, migrations, `UpdateCoordinator`, `lifecycle.ts`, modals, or packaging | All of Tier 1 **plus**: real HTTPS loopback in-place auto-update (`vN → vN+1`), post-signing `latest.yml` SHA-512 check, notification modal priority + snooze/skip + focus-steal E2E, offline cold boot, and corrupt-state self-healing |

## Snapshot lifecycle & ordering

For VM-backed environments (Windows and Linux), keep confirmation runs
reproducible and side-effect free with two explicit snapshots:

1. **`clean-base`** *(persistent)* — Clean OS with test tooling and desktop
   session ready, and **no OpenPets installed** (no binary, no `userData`, no
   IPC discovery files).
2. **`v<prev>-seeded`** *(ephemeral per release cycle, e.g. `v4-seeded`)* —
   Created from `clean-base` by installing the previous stable release normally,
   running it once so it flushes real state, enriching the profile into a
   **lived-in user profile** (custom preferences, conversation history, and an
   incompatible legacy plugin fixture with saved storage), and cleanly shutting
   down before snapshotting.

> **Copy-on-write snapshot ordering note (ZFS / linear rollback):** Storage
> backends such as ZFS only allow rolling back to the *most recent* snapshot.
> Run all `clean-base` tests (**Fresh install** and **In-place auto-update**)
> **first**, then create `v<prev>-seeded` and run **Upgrade confirmation**, and
> finally delete `v<prev>-seeded` before restoring `clean-base` and shutting
> down the VM.

Every VM confirmation run follows the same loop:

1. Restore the target VM to `clean-base` or `v<prev>-seeded`.
2. Start the VM and upload or download the exact release artifact under test.
3. Run the scenario inside a real desktop session (on Windows, launch GUI
   processes inside the interactive console session rather than a headless SSH
   session; on Linux, run under a real window manager and display session).
4. Collect the evidence bundle off the guest before touching VM state.
5. Shut down the VM when finished (and restore `clean-base` after pruning
   ephemeral snapshots).

On bare-metal macOS hosts without VM snapshots, always back up the real default
install and profile paths (`/Applications/OpenPets.app`,
`~/Library/Application Support/@open-pets/desktop`, and
`~/Library/Application Support/OpenPets/runtime`) before mutating, and use a
saved tarball fixture of the lived-in `N-1` profile for repeatable upgrade
runs. Do not rely solely on `--user-data-dir` for upgrade confirmation, because
default profile discovery, migration, and LaunchAgent/installer paths must be
exercised directly.

## Scenarios

### 1. Fresh install (`clean-base`, Tier 1)

- **Artifact integrity:** Verify SHA-256 matches `SHA256SUMS`. On Windows,
  verify the Authenticode signature (`Get-AuthenticodeSignature` reports
  `Valid`) before executing the installer. On macOS, record `codesign -dv
  --verbose=2` authority (`Developer ID Application` vs `adhoc`).
- **Installation:** Execute the real installer (NSIS setup `.exe`, DMG install
  to `/Applications`, executable AppImage, or `dpkg`/`apt` for `.deb`).
- **Cold startup:** Launch from the installed location. Confirm startup reaches
  tray creation, local IPC listening, bundled Motion starter creation
  (`hoodie-cat-motion`), and renderer load completion in `openpets.log`.
- **Zero fatal diagnostics:** Confirm no `FATAL`, unhandled rejection, Linux
  SUID/namespace sandbox error (`setuid_sandbox_host` / `No usable sandbox`),
  or CSP fallback error.
- **Bundled CLI & IPC smoke:** Exercise `status`, `pets`, `say`, and `react`
  against the live desktop instance and confirm `appVersion` matches the
  packaged release.
- **Clean second restart:** Quit cleanly, verify no zombie `openpets` process
  remains, relaunch from the installed location, and re-run IPC/state checks.

### 2. Lived-in upgrade confirmation (`v<prev>-seeded`, Tier 1)

Seed `v<prev>-seeded` with realistic user state before upgrading:
- Install and launch the previous stable release (e.g. `v4.1.0`) at its normal
  default path so it initializes real legacy files.
- Customize non-default preferences (`petScale`, `bubbleTheme`, `bubbleScale`,
  `speechBubblesEnabled`, `onboardingCompleted`), add realistic conversation
  history (`openpets-conversation-history.json`), and place an incompatible
  legacy plugin fixture with user storage under `plugin-storage/`.

Then install the new release over that profile normally:
- **Non-destructive migration:** Confirm `userData/domain-v5/openpets-state.json`
  is created with schema `version: 5`, zero `domain-v5.corrupt-*` quarantine
  directories exist, and legacy `openpets-state.json` remains intact.
- **Preserved user setup:** Assert every seeded preference, companion/position,
  and conversation history entry survived in `domain-v5/`.
- **Plugin compatibility & defaults:** Confirm all bundled official plugins
  seed cleanly, the incompatible legacy plugin does not execute or crash
  startup, and its `plugin-storage/` data is preserved untouched.
- **Auto-update defaults & second restart:** Confirm v5 auto-update preferences
  default cleanly (`autoUpdateApp`, `autoUpdatePlugins`, `autoUpdatePets`,
  `appUpdateChannel: "stable"`), and confirm a clean quit + second restart
  passes all assertions.

### 3. Real in-place auto-update (`clean-base`, Tier 2)

Validates `UpdateCoordinator`, `AppUpdaterService`, `electron-updater`, and
`prepareForAppUpdateRestart()` on eligible packaged installs:

- Package a real higher-version target build (e.g. `5.0.1` via
  `-c.extraMetadata.version=5.0.1`) along with its generated `latest.yml` /
  `latest-linux.yml`.
- Serve the target build and YAML over a local **HTTPS** loopback server
  (`OPENPETS_APP_UPDATE_URL=https://127.0.0.1:<port>`, using a surgical
  ephemeral cert pin `--ignore-certificate-errors-spki-list=<pin>` so the
  packaged HTTPS-only validation stays untouched).
- Confirm `openpets.log` records `resolved app update capability
  mode="in-place"` and `in-place app update downloaded and ready for restart`.
- Invoke the real user restart handoff (`restartToInstallUpdate()`), confirm
  teardown completes cleanly, the installed binary is replaced on disk, and
  relaunching boots the new `appVersion` with user state intact.
- On unmanaged / ad-hoc builds (macOS ad-hoc, Linux `.deb`), verify
  `resolved app update capability mode="manual-fallback"` and confirm no broken
  self-update is attempted.
- On Windows production releases, verify the uploaded `latest.yml` SHA-512 and
  byte size match the **post-SignPath-signed** `.exe`.

### 4. In-app update notifications & modal arbitration (Tier 2)

Validates the user-respect contracts in [Remote announcements & update
notifications](/notifications):

- **Never steals focus:** Launch with eligible What's New, Update prompt, and
  Announcement modal simultaneously; confirm Control Center does not open
  uninvited.
- **Strict priority queue (max one modal per open):**
  1. Open 1 → only **What's New** appears; dismissing persists
     `lastSeenWhatsNewVersion`.
  2. Open 2 → only **Update Modal** appears; clicking **Remind me later**
     persists `snoozedVersion` + `snoozedUntil` in `update-preferences.json`
     while keeping the sidebar update pill available.
  3. Open 3 → only **Announcement Modal** appears; dismissing persists
     `dismissedModalIds` in `announcements.json`.
  4. Open 4 → zero auto-opened modals; clicking the sidebar update pill opens
     the Update Modal on demand, and **Skip this version** persists
     `skippedVersion`.
- **Visual & localization audit:** Capture screenshots in both **Light** and
  **Dark** themes; confirm readable contrast, unclipped controls, working
  artwork, and zero raw `$t:` translation keys.

### 5. Plugin & pet auto-updates and bad-scenario defenses (Tier 2)

Validates Lanes 2 & 3 (`plugin-catalog-updater.ts`, `plugin-install-transaction.ts`,
`pet-auto-updater.ts`) and defense-in-depth behavior under adversarial or
degraded conditions:

- **Safe plugin auto-update:** Confirm a marketplace plugin with unchanged
  permissions auto-updates in the background while preserving user config and
  storage.
- **Bundled official plugin overlay:** Confirm a newer approved official plugin
  overlay updates in place while preserving `bundled: true`, and survives a
  clean app restart without being downgraded by `seedBundledPlugins()`.
- **Permission-escalation block:** Publish a plugin update requesting a new
  permission or network host; confirm it never auto-applies and persists
  `pendingApproval` across restart.
- **Tampered update rejection (all 3 lanes):** Serve a mismatched SHA-512
  manifest on the desktop app lane, tampered ZIP bytes on the plugin lane, and
  a mismatched `zipSha256` on the pet lane; confirm every lane rejects the
  payload without modifying the installed artifact, keeps the current version
  healthy, and records failure backoff.
- **Broken plugin automatic rollback:** Serve a valid, hash-matching plugin
  update whose entry throws during activation; confirm
  `plugin-install-transaction.ts` rolls back automatically to the previous
  working version and records backoff.
- **Catalog/marketplace outage & version gating:** Confirm HTTP 500 responses
  do not crash the app or disrupt running plugins, and catalog pets requiring a
  higher `minOpenPetsVersion` are skipped cleanly without recording failure
  backoff.
- **Offline cold boot & corrupt-state recovery:** Start with network traffic
  blackholed and confirm cold startup + Control Center succeed cleanly; write
  malformed JSON into `domain-v5/openpets-state.json` and confirm the app
  quarantines the corrupt directory (`domain-v5.corrupt-*`), rebuilds valid
  state, and boots a working companion + IPC instead of crash-looping.

## Required evidence bundle

Record each confirmation run as a timestamped evidence directory (stored
outside git) containing:

- Platform, architecture, OS version, artifact filename, and verified SHA-256
  (plus Authenticode status on Windows / codesign authority on macOS).
- Tier, scenario (`fresh`, `upgrade`, `auto-update`, `modals-and-safety`), and
  base snapshot or profile origin.
- Collected `openpets.log` (Pass 1, post-CLI, and Restart Pass 2).
- Machine-readable state/migration verification report (`verify-*.json`).
- Bundled CLI smoke output (`status`, `pets`, `say`, `react`).
- Desktop and/or Control Center screenshots (including light & dark modal
  captures for Tier 2).

Do not claim a release is confirmed on a platform unless the actual packaged
artifact was launched and verified with collected evidence. If a platform,
signature check, or scenario is skipped (for example, an unsigned local Windows
rehearsal prior to SignPath signing), state that boundary explicitly.

## Related docs

- [Testing and validation](/testing-and-validation) — unit, contract, runtime,
  plugin, and catalog quality gates.
- [Release guide](/release) — staged desktop, SignPath, Linux package, and npm
  release procedures.
- [Auto-updates](/auto-updates) — v5 unified auto-update architecture and
  platform capability matrix.
- [Notifications](/notifications) — remote announcements, update prompts, and
  modal arbitration rules.
