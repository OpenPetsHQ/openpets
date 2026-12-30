# OpenPets — Improvements & Observations

A running, standalone log of improvements, risks, and inconsistencies noticed
while working in this repo. Not a task board — a curated backlog of things worth
fixing, with enough context to act on later. Newest sections reflect the most
recent pass.

**Criticality scale:** 🔴 high (correctness / production / breakage risk) ·
🟠 medium (DX friction, drift, or confusion that costs time) ·
🟡 low (polish, nice-to-have, organizational).

---

## Release confirmation & packaging audit — 2026-12-30

- 🟢 **Windows SignPath workflow packaging validator fixed.** `.github/workflows/signpath-windows.yml` still invoked the pre-refactor `dist/check-packaging-contract.js` path and omitted `pnpm --dir apps/desktop build:checks`. Updated to run `build:checks` and `.checks-dist/checks/check-packaging-contract.js`.
- 🟢 **Cross-platform Tier 1 + Tier 2 release confirmation protocol established.** `docs/release-confirmation.md` now defines the two-tier user-trust gate covering fresh installs, lived-in `N-1 → N` upgrades, real HTTPS loopback in-place auto-updates, modal priority/snooze/skip arbitration, offline cold boot, and corrupt-state self-healing.
- 🟠 **Windows NSIS install time is heavily impacted by `asarUnpack: ["node_modules/**"]`.** Real Windows 11 x64 testing observed >15,840 unpacked files under `resources/app.asar.unpacked/node_modules/`, causing Windows Defender (`MsMpEng`) real-time scanning to stretch NSIS installation to ~11–12 minutes on a clean Windows host. Narrowing `asarUnpack` to only the required native binaries (`sharp`, etc.) and explicit CLI/integration entrypoints (or bundling integration scripts) would dramatically improve Windows first-install and update speed.
- 🟠 **Windows "Restart to update" launches an interactive NSIS wizard.** Because `apps/desktop/src/updates/app-updater.ts` calls `updater.quitAndInstall(false, true)` while `electron-builder.yml` sets `nsis.oneClick: false`, clicking "Restart to update" on Windows opens the manual NSIS wizard instead of silently replacing the existing install and relaunching. Real HTTPS loopback testing on Windows 11 confirmed `mode="in-place"`, `latest.yml` fetch, 313 MB download, SHA-512 verification, and `downloaded` state; consider switching to `quitAndInstall(true, true)` if seamless one-click updates are desired on Windows.
- 🟡 **Light-mode modal translucency polish.** Visual E2E inspection of Control Center light-mode modals showed underlying "My pets" page content bleeding visibly through semi-transparent surfaces on the What's New and Announcement dialogs (dark-mode modals and Update Modal had crisp contrast).
- 🟠 **Pre-v5 launch items to confirm before tagging `v5.0.0`:** add a `5.0.0` entry to `apps/desktop/src/updates/whats-new.ts` (currently only `4.1.0` exists), deploy `updates/v1.json` and `announcements/v2.json` on `openpets.dev` (currently returns HTTP 404, falling back cleanly), and run final Windows Tier 1 confirmation against the SignPath-signed `OpenPets-5.0.0-win-x64-setup.exe` + regenerated `latest.yml`.

---

## V5 foundation — 2026-11-13

- 🟢 **Import validation no longer depends on optional resource availability.**
  Saved paths survive missing executables, and pet diagnostics run after install
  journal recovery. The regression exercises an actual interrupted transaction.
- 🟢 **Starter defaults are crash-recoverable.** Plugin state owns completion;
  partially initialized fresh profiles retry without changing saved choices.
- 🟢 **Primary changes share a transaction queue.** Both management entry points
  serialize assistant preparation, canonical commit and recovery.
- 🔴 **V5 is not release-complete.** Semantic SDK/presenter cutover, full fetch,
  the Motion starter and movement/fullscreen policy remain subsequent work.
- 🟠 **Carrier cleanup remains.** Canonical companion state now has one owner,
  but the first-pass reconciler still uses historical primary/secondary carrier
  adapters. Consolidate their genuine shared responsibilities without losing
  platform-specific window behavior.
- 🔴 **Native release evidence is incomplete.** The available Windows VM is
  password-gated and the documented Linux VM driver is missing from this checkout.
  macOS unit/runtime evidence is not a substitute.

---

## Documentation pass — 2026-08-08

Context: moved the public docs source of truth into the root `docs/` tree and
rebuilt it as a Blume documentation site. Findings surfaced while reading the
codemaps, scripts, catalogs, and old website notes.

### Documentation & references

- 🔴 **`AGENTS.md` referenced docs that did not exist.** It pointed at
  `docs/plugins.md` and `docs/official-plugins.md` as required reading before plugin
  work, but `docs/` was empty. Any agent following `AGENTS.md` hit a dead end.
  *Fixed in this pass* — both docs now exist. Keep this from regressing: if a
  doc is referenced as required reading, it must exist.

- 🟢 **Old plugin publishing notes were replaced by the Blume docs path.** The
  public docs now describe the current official/community plugin lineup in
  `docs/official-plugins.md`, the platform/runtime contract in
  `docs/plugins.md`, and the release gates in `docs/testing-and-validation.md`
  plus `docs/release.md`. Keep plugin lineup copy tied to generated catalog
  output so it does not drift again.

### Project structure / organization

- 🟢 **Docs platform split is now explicit.** `docs/` is the public
  documentation source for Blume. The Nuxt site remains the product/marketing
  site and redirects old docs URLs to the dedicated docs domain.

- 🟡 **Top-level `DESIGN.md`** exists alongside `codemap.md` and now `docs/`.
  Confirm it is still current or fold its still-true parts into
  `docs/architecture.md` and retire the rest, so there is one front door.

### Observations to verify later (not yet confirmed bugs)

- 🟡 The desktop `catalog.ts` falls back V3 → V2 → fixture. Worth confirming the
  fixture path is only reachable in tests/offline and never silently ships a
  stale fixture catalog to users.
- 🟠 **Confirmed stale: `apps/desktop/codemap.md` "External Services" lists the
  plugin catalog as `plugins/catalog.v1.json`.** The source
  (`apps/desktop/src/plugin-catalog.ts`) actually fetches
  `plugins/catalog.v2.json` (`pluginCatalogUrl`), keeping the v1 URL only as a
  compat constant. The desktop codemap's external-services line should be updated
  to v2 (it implies the app still reads v1). Low blast radius but it's exactly the
  kind of drift that misleads an agent reading the codemap.

---

*Append new dated sections above this line as work continues.*
