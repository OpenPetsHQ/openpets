---
description: "OpenPets v5 implementation boundaries, migration invariants, delivery passes, and acceptance evidence."
---

# V5 implementation

## Authority and status

[V5 product decisions](/v5) define the accepted scope. Work is in progress on
`feat/v5-companions`; this document distinguishes implementation contracts from
verified delivery. It is not a release announcement.

## Delivery passes

1. **Working companion foundation.** Introduce a clean domain-data boundary,
   recoverable import, persistent unique companions and primary selection.
   Wire the real desktop and consumer-facing management flow to those owners.
   Preserve existing Classic pets, plugin data, credentials and integrations.
2. **Companion-native behavior.** Replace coding-oriented core semantics with
   declared actions and owned states, integrate plugin targeting and compatible
   SDK releases, and isolate each companion's personality and conversation.
3. **Complete interaction and release checks.** Deliver real artwork-backed
   fetch, opt-in roaming, quiet/fullscreen behavior and the offline Motion
   starter. Verify the reconciled app, packaging and available native platforms.

Each pass must leave a usable app, not disconnected types or a second dormant
runtime. Temporary sequencing inside this branch is not a promise to retain
deprecated APIs in the final v5 runtime.

## Storage and import invariants

- Electron's existing application identity and `userData` location stay stable.
  Moving domain files must not change the encryption backend, browser storage,
  updater identity, discovery endpoints or configured agent paths.
- The v5 domain root is a child of the existing application data directory.
  Normal v5 domain readers use that root after a successful import.
- Import precedes legacy state initialization, installation recovery, plugin
  startup and any source-mutating normalization.
- The importer coordinates with the standalone installer's existing
  `.install-pet.lock`; it does not race an offline pet installation.
- Prepare and validate a staged configuration tree, then commit it atomically on the
  same volume. Source files remain intact. A failed or interrupted preparation
  must never become a partially trusted current domain.
- Record whether the domain came from a fresh installation or an import.
  Starter defaults apply only to fresh installs. Existing enabled/disabled
  choices win, and absent plugins on upgrades are not silently enabled.
- Unchanged domains retain their existing sole owners and locations: installed
  artwork, installation journals, plugin packages/state/storage, sound references,
  provider configuration and Team ownership. They are not copied or rebased.
  The versioned root replaces app-state and companion/conversation ownership,
  not the entire Electron profile. This avoids relocating transactional resources
  merely because an unrelated schema changed.
- Preserve platform-managed secrets independently from domain-file layout.
  Keep unknown or damaged source data recoverable rather than silently resetting
  it. Critical import failure must stop startup with an actionable error.
- The standalone installer must not continue modifying the abandoned legacy
  domain after v5 adopts its new root.

## Ownership

An artwork package is content; an installed revision owns validated bytes.
A companion is a durable user identity with its selected content, appearance,
personality, conversation and desktop preferences. A carrier owns live window,
playback, input and subscription resources.

There is at most one persistent companion for each catalog identity. Primary is
a routing preference, not a privileged carrier class. Hiding a companion does
not delete its conversation, uninstall its artwork or reset plugin data.
Plugins remain global appliances with one settings/data set. Their optional
presenter assignment changes presentation, never domain identity.

Movement, body playback and direct interaction need one arbitration boundary.
Direct drag and user-started play take precedence over ordinary plugin
presentation. Reminder notification delivery remains independent of body
playback and never implies durable acknowledgement.

## Verification ownership

- Storage lane: deterministic import/restart/failure fixtures, source
  preservation, stable resource references, installation-lock races and
  fresh/import defaults.
- Companion lane: uniqueness, primary replacement, hidden/unavailable presenter
  fallback, carrier teardown, and per-companion history isolation.
- Behavior lane: real capability availability, cancellation, stale generation
  rejection, movement ownership, plugin compatibility and saved-data continuity.
- UI lane: opened screenshots from the real Electron app, catalog installation,
  primary switching and optional advanced controls—not a build alone.
- Integration gate: reconciled desktop checks/tests, affected package/plugin
  checks, documentation build and clean diff. Native runtime checks supplement
  unit tests; they are not a new persistent end-to-end suite.

## Release gaps established during reconnaissance

The existing two-outfit Hoodie Cat Motion package has idle, directional movement,
context/event art and three finite activities. It has no authored collect/carry
sequence. A run cycle alone is not fetch capability; complete fetch artwork is
required before that feature can be accepted.

The current checkout lacks the documented `infra/linux-vms/vm` driver. A Linux
guest is available, but the documented validation workflow must be restored or
an explicitly documented replacement used. The discovered Windows 11 ARM VM is
powered off and password-gated. macOS tests or cross-compilation cannot establish
Windows runtime readiness.

No public marketplace release, catalog replacement, artifact upload, application
release or paid external commitment is authorized by implementation alone.

## First-pass validation and review

The reconciled foundation passed the desktop `check` command, including
typechecking, builds, behavioral/contract tests and dist checks. The standalone
installer `check` and documentation build also passed. Native macOS verification
used an isolated Electron profile: catalog installation, name changes, show/hide,
primary switching, built-in secondary presentation and restart identity were
exercised. Installation refresh and mutation-busy handling were verified after
their initial failures were repaired.

**Oracle gate 1: blocked.** Passing those checks did not establish three
important failure paths:

1. Saved configuration validation must not reject unavailable optional
   executables or recompute pet availability before install recovery.
2. Fresh starter initialization needs durable, resumable completion rather than
   a flag that only identifies domain creation in the current process.
3. Primary switching must serialize the entire prepare/commit/rollback
   transaction across all entry points, not only assistant selection.

The repair round separates syntax from availability and moves diagnostics after
real journal recovery, persists resumable starter seeding completion in plugin
state, and shares one whole-transaction primary-selection queue across both UI
entry points. Focused regressions exercise disappearing commands, interrupted
package recovery, partial starter setup/retry and overlapping switches whose
later commit fails.

**Oracle gate 2: passed.** The re-review cleared all three changed risks without
new material blockers. The repaired Electron build also restarted with an
unavailable saved command, retained companion UUIDs, names and primary selection,
preserved the three enabled starter choices, and persisted starter completion.

The post-repair desktop run passed typechecks/builds and its behavioral prefix,
then exposed a Motion-health test still using preference changes as an implicit
filesystem probe. That test now exercises the explicit availability owner.
The repaired test and focused regressions passed; the unchanged passing prefix
was retained and every remaining discovered behavioral test, contract and dist
check passed in a continuation run. Documentation and installer checks passed.

### Ranked obligations after this foundation pass

1. Replace coding-oriented core/plugin semantics and finish presenter routing,
   compatible SDK/plugin artifacts and saved-data continuity.
2. Wire complete artwork-backed fetch and the offline Motion starter, opt-in
   roaming and quiet/fullscreen policy.
3. Finish carrier responsibility cleanup and creator-owned binding migration;
   existing role-specific adapters are still used by the first-pass reconciler.
4. Establish direct Windows/Linux and packaging/performance acceptance evidence.

These are remaining parts of the full v5 build, not claims of release readiness.
