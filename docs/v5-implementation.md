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

## Pass 2 contract freeze

Oracle approved the following implementation boundary after design review.
These are agreed contracts, not yet delivery evidence.

### Portable semantics and public API

`packages/sdk/src/companion.ts` owns dependency-free portable semantics, exported
from the SDK root and `./companion`. The private pet-format package consumes
that public boundary; the SDK never depends on pet-format.

SDK protocol 4 retains `manifestVersion: 3` metadata and requires
`minOpenPetsVersion: "5.0.0"`. The npm SDK receives a package-major release for
its breaking API changes; package version and protocol version are independent.
Compatibility is enforced at discovery, installation, update and execution.
Incompatible installed packages and their domain data remain preserved but
unexecuted. Prerelease app builds must explicitly identify their supported
protocol rather than accidentally bypassing the compatibility floor.

The frozen methods are `ctx.pet.capabilities()`,
`ctx.pet.perform(actionId, { expiresAt? })`, `ctx.pet.holdState(state)`,
`ctx.pets.list()` and `ctx.pets.get(companionId)`. All companion handles expose
equivalent presentation operations. SDK4 removes `react`, `setAnimation`,
`setStatusReaction`, `getPinned` and public plugin spawn rather than aliasing them.

States are `idle | listening | processing | speaking | resting | focusing`.
Core finite actions are `greet`, `acknowledge` and `celebrate`; package tricks
use validated `pet:<packageId>:<localId>` identities. Capability snapshots
identify the resolved companion, committed appearance revision, supported state
representations and finite actions. Versioned content adapters preserve existing
Classic and published Motion meanings; optional artwork is never fabricated.

### Runtime ownership and terminal behavior

One shared carrier/presentation owner serves persistent companions. Primary is
selection, not a carrier identity. Internal temporary integrations borrow that
owner without duplicating catalog pets or destroying persistent companions.

Each default invocation resolves a usable assignment, then usable primary,
then no presenter. Hidden pets are not implicitly revealed by ordinary plugin
output. Resolution and carrier/document/appearance generations are captured
once. Assignment changes affect new invocations; existing interactive sessions
remain pinned or are explicitly cancelled, never silently rebound.

State handles are pinned to companion, operation token and plugin generation.
Release is idempotent; updates after invalidation reject. Missing optional state
artwork does not prevent truthful semantic ownership. Without a presenter,
capabilities explicitly report unavailability, finite actions return
`unsupported`, and state acquisition rejects.

Finite terminal results are `completed | cancelled | unsupported | expired |
failed`. Absolute Unix-millisecond deadlines cover queueing and execution.
Host defaults, maximum lifetime, bounded admission and an execution watchdog
prevent indefinite requests. Every admitted request settles once, including
renderer loss, appearance replacement, teardown and suspension. Ending an action
recomputes current winning state rather than restoring a captured old state.
Direct manipulation and user-started play outrank ordinary plugin presentation.

### Lanes and evidence

1. Contracts: SDK types, harness, pet-format capability validation and explicit
   artwork adapters. Verify observable capabilities, unsupported actions,
   token invalidation and absolute deadlines with deterministic unit tests.
2. Runtime: shared carrier ownership, secondary presentation, routing,
   arbitration, bridge and cleanup. Establish one working secondary path before
   broad plugin migration; verify actual Electron output and focused lifecycle
   regressions, not types alone.
3. Plugin/tool migration follows the frozen interfaces: authored behaviors,
   compatible manifests, scaffolds and validators, preserving settings/data.
   Offline packaging extends `scripts/marketplace-publish.mjs`'s existing
   validated `prepare` owner with immutable versioned destinations. It must not
   overwrite old catalog ZIPs or publish automatically.
4. Designer-owned progressive-disclosure assignment UI follows the runtime IPC;
   routing and persistence remain outside renderer ownership.

The parent owns reconciliation, final affected checks, documentation build,
real isolated Electron verification and the Oracle pass gate before commit.

### Carrier migration sequencing

Implementation exposed a tighter dependency than the initial lane split:
default chat geometry, session targeting and window authorization are tied to
the primary singleton. A second UUID registry would not fix those owners.
Oracle reviewed the constraint and approved three sequential extractions:

1. Extract window-bound surface state/geometry into `pet-carrier-surface.ts`,
   inject native operations, and wire the existing chat owner through it.
   Two independent surface instances must not affect each other; collapse must
   preserve the live pet anchor and disposal must suppress later measurements.
2. Give persistent companions one target-explicit document path. Sessions
   capture their carrier/surface once. Conversation subscriptions and chat/voice
   IPC authorization remain selected-companion-only; sharing a document must
   not distribute conversation history to other companions.
3. Replace role-dependent reconciliation with identity-keyed carriers in the
   existing runtime owner, migrate internal borrowing, and remove superseded
   default/pinned persistent ownership. Primary changes must retain carrier
   identity, and releasing a borrow must not destroy the companion.

These are implementation phases inside the same acceptance gate, not permission
to ship parallel ownership or incomplete secondary presentation.

The surface and captured-session extractions passed focused compilation and
behavior checks. Shared persistent-document validation initially missed a real
file collision: both windows wrote `rendered-pets/default.html`, and reloading
the built-in companion displayed the other pet. Per-carrier document storage
replaces that shared path, serializes writes and cleans up on teardown. A rebuilt
isolated Electron instance retained distinct built-in and Witch Hat artwork
after reloading both documents; screenshots were opened.

The identity-keyed carrier pool and its non-owning default/pinned facades now
replace role promotion. A further isolated Electron checkpoint switched primary
B→A→B and hid/showed the secondary while preserving both native carrier targets,
document URLs and renderer markers. Integration callers now borrow the pool
rather than owning duplicate agent windows; real lease verification remains.

Both Classic and Motion finite adapters now run through the existing body
coordinator. The window owns the operation engine, committed capability snapshot
and lifecycle invalidation. Host conversation feedback uses pinned listening,
processing and speaking claims rather than coding reactions; text outcomes do
not invent pet emotions. Focused engine and host tests passed. SDK4 bridge and
shipped-preload conformance also passed focused checks, but those tests do not
replace a combined real sandbox-to-renderer runtime checkpoint.

The canonical plugin registry now projects the carrier pool rather than owning
spawned/pinned windows. Identity management is separate from visible presentation
admission: hidden companions can be inspected and explicitly shown, while ordinary
output cannot reveal them. Movement cancellation is scoped to its admitting
plugin generation, not whichever move happens to be active.

Plugin audio and voice capture the assigned target before preparation.
Renderer audio resources are keyed by request ID; teardown aborts and drains the
owning generation without stopping another plugin or host audio. Speaking claims
begin on actual playback start and are released on terminal paths, including late
acquisition. Automatic announcements remain optional in migrated community sources.

All eighteen plugin sources and six CLI scaffolds target SDK4. Offline package
preparation and release-index validation passed for all eighteen; older artifacts
were not overwritten. The generated portable validator was rebuilt and checked.
No upload, deployment or publication was performed.

### Reconciled automated checks

The desktop typecheck and build passed. The first broad run stopped at a missing
test-mock export; subsequent suffix runs exposed a real Motion priority regression
and outdated executable-plugin fixtures. The renderer regression was repaired
with focused coverage. Fixtures now execute SDK4 while deliberately retaining
legacy-data preservation coverage. Passing prefixes were reused, repaired areas
revalidated, and the remaining behavior tests, four contracts and a fresh dist
rebuild with all five dist checks passed.

SDK, pet-format, CLI, standalone installer, plugin tests/locales, immutable release
validation, marketplace validator, local npm policy checks and documentation build
also passed. Detailed command logs are retained in the approved local temporary
directory as `v5-pass2-final-*.log` and the focused repair logs. This is cumulative
reconciled evidence, not a claim that the initial `desktop check` exited cleanly.

### Real sandbox/renderer checkpoint

The isolated `.capture/v5-pass2` app installed genuine Classic and Motion fixtures
through the existing local installation IPC. The native picker was inaccessible
from the automation GUI session; no direct state edits substituted for import.
A temporary SDK4 probe ran inside the actual sandbox through the shipped preload,
bridge, window engine and renderer:

- Classic finite reading completed as request
  `9d37a7d1-88d5-4095-bb23-69b10328815f`; Motion finite stretch completed as
  `1d4a7818-e7ee-4938-b7ad-d4424b07c7eb`. Active screenshots were opened.
- A held state retained its Motion companion and token after reassignment to
  Classic. The first queued action completed and the second expired.
- With all companions hidden, capabilities were unavailable, an action was
  unsupported and state acquisition rejected. Visibility was restored.
- A real integration lease reused the existing Motion carrier and release left
  that window alive. Disabling the probe cleared its active visual; the stopped
  sandbox's terminal cancellation result was not observable.
- The final full-width presenter disclosure and normal-sized Reload control were
  inspected from an opened screenshot. Assignment persistence, hidden selection
  without revealing the pet, and clearing were verified.

The capture instance quit gracefully. These are renderer/runtime checks, not
native window-manager or Windows/Linux acceptance.

### Pass 2 gate 1 — blocked

Independent Oracle review withheld approval on three material issues:

1. Automatic native activities could bypass semantic claims/actions because
   automatic scheduling and explicit user playback shared admission. Automatic
   work must yield; explicit user interaction must retain priority.
2. Starting plugin speech could cancel another plugin or host conversation
   through the shared media player or system utterance replacement. Scoped
   teardown alone is insufficient; admission must respect the output owner.
3. Walkabout compared UUID drag-event identities with content IDs, so its drag
   pause/resume and cooldown did not match real carrier events.

The repair batch distinguishes automatic/user activity at final admission,
adds shared host-priority speech admission, and uses companion UUIDs for drag
and activity events. Durable activity statistics retain catalog IDs; unresolved
SDK activity events omit the companion ID instead of publishing a role alias.

SDK checks, desktop typechecks/build, 23 focused test files, source and shipped
preload VM checks, all five dist checks, all plugin tests and immutable package
validation passed. The post-repair runtime again completed Classic reading
(`96563045-61ec-43ac-8359-e8263b901d2e`, 4,014 ms) and Motion stretch
(`fec4864b-cc11-4ea7-a09d-2f34d4a5dd05`, 6,376 ms). Pinning, queue expiry,
carrier preservation and lease release were rechecked. Both active screenshots
and the matching runtime log were opened. Automatic scheduling and optional
speech were not directly exercised live; their evidence is focused regression
coverage, not hardware-audio acceptance.

### Pass 2 gate 2 — blocked on speech handoff cancellation

The independent review accepted the activity and UUID repairs and the fresh
runtime checkpoint. Competing-plugin speech admission also passed review, but
introduced one remaining blocker: a host request cancelled while waiting for a
previous speaker's stop acknowledgement could keep playback and teardown pending
until that speaker timed out. The review reproduced this with deferred output
acknowledgement and the fresh media-player build.

The final bounded repair makes queued acquisition cancellable for both speech
formats while retaining the predecessor's drain barrier independently. Tests
exercise deferred plugin stop acknowledgement, aborted/stopped/disposed real host
waiters, plugin busy rejection and successor playback after the original drain.
Cancelled waiters settle without starting output or releasing the original
barrier early.

### Pass 2 gate 3 — approved

Oracle approved the Pass 2 commit after re-running both focused admission/player
tests and a fresh-dist deferred-acknowledgement probe, all with exit status 0.
Abort, stop and disposal settle queued playback promptly; plugin output stays
busy until the original predecessor drains; valid successors retain that
barrier, and cancelled requests cannot start later.

Final validation passed desktop typechecking, a fresh desktop build and test
build, nine focused speech files, source and shipped preload VM tests (six each),
all five dist checks including SDK conformance, documentation build and root and
nested repository diff checks. Earlier unchanged broad and plugin-release
evidence remains applicable. Logs are `v5-pass2-gate3-*.log` in the approved
temporary directory.

This approves Pass 2 only. Native Windows/Linux acceptance, genuine fetch,
the offline Motion starter, roaming/fullscreen policy and performance remain
Pass 3 release gates. Nothing was published, uploaded or deployed.
