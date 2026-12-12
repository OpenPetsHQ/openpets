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

### Scope adjustment (2026-11-13)

The spec is iterated during development rather than followed as frozen.
Current focus is the companion system, Control Center and Motion quality:
Pass 3 closes when the pet experience is development-complete. Plugin v5
polish (permission naming, Focus Buddy `focusing`, per-companion Virtual Pet
care) and coding-agent migration (agent reactions → companion operations,
agent settings out of General) move to a later stage. Release acceptance
(resource budgets, Windows/Linux native proof, packaging) becomes a separate
release pass and no longer blocks development commits.

Development-complete items delivered in this round:

- Every persistent companion gets the consumer right-click menu: global plugin
  actions, Play fetch (only when the committed appearance supports it), a
  per-companion **Wander around** toggle, appearance, Plugins…, Open Control
  Center and **Hide {name}**. Previously only the never-created legacy
  default window received plugin actions.
- Clicking a pet performs the core `greet` action through its presentation
  engine, with a 4-second cooldown. Packages without greet artwork return
  `unsupported` and nothing plays.
- The fullscreen policy below distinguishes `unsupported` from `unknown`.

Control Center round (same date):

- The coding-themed Dashboard is removed; **Pets** is the home route.
- One companion model in the UI: **Make primary pet** and **Show on desktop /
  Hide from desktop** replace Set Default, Add to desktop and the Settings
  pinned-pet list (and its IPC). Cards show Motion/Classic badges.
- A companion's name is its chat name. Secondary pets previously spoke as the
  generic default name. Personality is edited per companion in Assistant →
  Personality; the Assistant pages name the primary pet you chat with, and
  History states whose conversation it shows.
- Fetch steps a pet near a screen edge into the play area instead of failing,
  ends a game left idle for 90 seconds, and says on the pet when a game can't
  start.
- Old reaction overrides are dropped (see the creator-owned bindings decision);
  their preference, IPC, strings and pet-format helpers are removed.
- The never-created legacy default pet window path is deleted.

Still open for development-complete: Classic `greet`/`celebrate` playback
(Classic wave/jump rows need a finite sprite path), and coding-agent windows
still using reaction sprites (deferred with the agent migration).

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
- The import retires saved v4 reaction overrides. Existing localized catalog
  names become companion names in both Control Center and chat, including names
  that take more bytes in UTF-8 than their character count.
- An unreadable or invalid v4 conversation archive is left in the original
  profile for recovery. The app logs the archive import failure and opens the
  v5 profile with empty history. Core app-state validation still gates startup.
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
now running and signed in. Its saved Fusion encryption credential permits VM
status discovery, but guest operations still require separate guest credentials.
SSH did not connect. After a desktop screenshot, a user-launched PowerShell
diagnostic successfully returned Windows 11 Pro ARM64 build 26200 information to
the host. Portable tools were extracted, but their build bootstrap stopped on its
own process-status collection before dependency installation. The requested
ongoing control path is CLI-only. The existing Windows VM is not Vagrant-managed;
guest credentials are unavailable and SSH/WinRM are not reachable. A separate
reproducible ARM64 VM is being assessed, not yet authorized or created. See
[Windows test VM](/windows-vm). macOS tests or cross-compilation cannot establish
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

Each default invocation resolves the invoked companion (from a pet's context
menu), then usable explicit assignment, then usable primary, then any other
visible companion, then no presenter. Hidden pets are not implicitly revealed
by ordinary plugin output, and background schedule/event callbacks that fail
solely because all companions are hidden are skipped without marking the plugin
broken. Resolution and carrier/document/appearance generations are captured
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

## Pass 3 design boundary

Pass 2 is committed as `44270cf`. Pass 3 adds complete host-owned play rather
than treating a walking clip or a thrown pet window as a fetch implementation.
The design review settled these boundaries before implementation:

- **Artwork contract:** Motion v2 may declare a complete, outfit-specific
  `bindings.fetch`: finite `pickup` and `release`, looping `carryLeft` and
  `carryRight`, and a static ball asset with verified dimensions and pickup/
  release contact points in canvas coordinates. Only the committed appearance
  supplies eligibility; missing declarations do not inherit from another outfit
  or imply a Classic replacement. This is host play, not a new SDK namespace.
- **Ball handoff:** the starter's pickup and release frames already contain
  the ball. Hide the host ball when the first pickup frame is presented; keep
  it hidden through carrying and release, and reveal it only after the last
  release frame is gone. Contact points come from decoded artwork, not guesses.
- **Built-in pet:** the Motion Hoodie Cat replaces the Classic built-in as the
  protected, bundled pet (`hoodie-cat-motion`). It is installed from the app
  bundle whenever missing or outdated and is the primary pet on new profiles;
  imported v4 state maps the Classic `builtin` to it, keeping the companion's
  name and settings. The Classic Hoodie Cat remains in the catalog. (Revised
  after review: a one-time starter beside a Classic built-in left upgraders on
  Classic art and kept two Hoodie Cats.)
- **Movement ownership:** builtin wandering is per-companion opt-in, separate
  from a plugin's permission to move a pet. Autonomous pet movement uses the
  existing motion owner. Direct user dragging and the existing pet fling remain
  higher-priority direct-manipulation drivers; autonomous movement yields to
  them. Fetch owns a bounded play reservation, not another pet-position loop.
- **Play lifecycle:** one session captures a companion and committed appearance,
  owns its ball and input resources, and returns to a bounded throw origin.
  Hiding/removing the pet, replacing its appearance, direct manipulation,
  confirmed fullscreen, renderer loss and shutdown cancel the session.
  User play uses the existing body playback arbiter rather than a second player.

### Fullscreen policy

The window-tracking owner reuses its existing polling cadence and exposes
`clear | fullscreen | unknown | unsupported`. Stale, denied or failed
observations are `unknown`. A desktop that cannot observe foreground windows at
all (Wayland, layer-shell) is `unsupported`. OpenPets itself in front (the user
just clicked a pet or is in Control Center) is `clear`. macOS probes must not
request permission automatically.

| Detection | Automatic movement | Explicit fetch, click and drag |
| --- | --- | --- |
| Clear | Allowed by current preferences and ownership | Allowed |
| Fullscreen | Suspended | Fetch blocked/cancelled; direct manipulation retained |
| Unknown | Suspended | Allowed |
| Unsupported | Allowed by the user's roaming opt-in | Allowed |

Resumption uses current preferences and owners, never stale finite movement.
The policy does not hide pets, change saved visibility or foreground windows.
Treating an undetectable desktop as permanently unknown made opted-in roaming
never run on Wayland. Control Center instead states that this desktop cannot
pause pets for fullscreen apps. Supported native backends still require actual
pause/cancel/resume evidence.

The initial implementation lanes cover format/offline initialization and
movement/fullscreen policy. The fetch session and designer-owned interaction
surface follow those interfaces. Focused unit and real-renderer evidence precede
the reconciled broad check and independent pass gate; platform limitations do
not become claims of release readiness.

### Pass 3 implementation checkpoint — not yet approved

The format, fresh-only initializer, shared movement policy and fetch session are
wired into startup, shutdown and the existing UI. Focused checks cover the real
installation transaction, snapshot ball inventory, measured/flipped playback,
motion ownership and retained carrier size, bounded native observations, game
rounds, cancellation and menu admission. The standalone ball preload is included
in the desktop package contract.

The reconciled broad check passed typechecking and builds, then exposed test
doubles that no longer represented the current motion imports and validated
Motion metadata. Test-only repairs and retained passing prefixes now cover all
231 discovered behavior files, four contracts and five fresh-dist checks.
Independent format, CLI, installer, plugin, release-index, documentation and
diff checks passed. The original broad command still exited 1; this is cumulative
revalidated evidence, not a successful full-command rerun.

The isolated fresh profile installed and selected the distinct Motion starter,
retained the Classic builtin, enabled the three quiet starters and required no
provider configuration. Real renderer-backed stationary CDP drops completed
chase/pickup/carry/release rounds, including a scaled round. Stage screenshots
and native window snapshots were opened: the host ball was hidden while the
artwork contained it and visible after completion. Ending during pickup removed
the old ball and a later session completed. The roaming checkbox persisted
across restart and displayed actual unknown detection status.

This does not establish native throwing, menu-pointer, flip or confirmed
fullscreen behavior: the automation GUI session could not see Electron, so no
native drag was attempted. A temporary launch wrapper called the real bootstrap
and menu exports; it is not packaged-app evidence.

The initial 60.165-second quiet sample after warm fetch exceeded the provisional
resource targets: summed working-set RSS rose from 860.91 to 1023.16 MiB, and
cumulative CPU time implies 8.334% of one core. The sampled percentage reported
0.833%; its normalization is being checked rather than used to claim a pass.
The dominant growth was the pet renderer. Source inspection found decoder
reconstruction at every idle loop, with explicit frame/decoder closure—not a
demonstrated leak. A subsequent 12.003-second renderer count observed 14 decoder
constructions, 116 decodes, 14 closes and one canvas, confirming allocation churn.
No target is being raised to hide the failure.

At this initial checkpoint packaged ASAR initialization and direct native
platform acceptance were still open. Subsequent packaged evidence is recorded
below. No Pass 3 commit or release approval is claimed.

### Pass 3 gate 1 — blocked and repaired, re-review pending

Oracle reproduced four material failure paths:

1. Late retirement of old playback preparation could clear the block held by a
   successor. Preparation now requires an abort signal and acquires a unique
   window-owned blocking lease before measurement; disposal releases only that
   acquisition's lease and cancels its pending measurement.
2. A chase/carry loop could fail after its first frame while movement continued
   into later stages. Unexpected termination of the current loop now ends the
   game. Intentional stage replacement advances the generation before cancelling
   its predecessor.
3. Existing fresh-origin profiles without the new marker could have user choices
   overwritten. Only new-domain creation writes pending starter intent; existing
   pre-marker fresh profiles complete without installation or selection changes.
   Pending starter selection and completion remain atomic and retryable.
4. Games in ready or ball-flight phases could survive system suspend. The suspend
   hook now shuts fetch down explicitly before suspending pet activities.

The bounded performance repair retains the active decoder only for an explicit,
completed restart of the same loop and appearance. It does not cache decoded
frames, alter timing or change finite-action semantics.

Fresh desktop production/renderer typechecking, build and test compilation
passed. All 26 selected behavior files passed, including 29 Motion-player cases,
followed by source/shipped preload VM tests and all five fresh-dist checks.
Evidence is retained in the approved temporary directory as
`v5-pass3-gate2-*.log`. Earlier unchanged broad and package evidence remains
applicable. These passing focused checks do not imply release readiness.

### Post-repair runtime checkpoint

The new isolated `.capture/v5-pass3-gate2` profile completed pending starter
initialization and retained the separate Classic builtin, quiet starter plugins
and empty provider configuration. In a 12.003-second observation of its active
idle renderer, there were zero new decoder constructions, 118 decodes, zero closes
and one canvas. The decoder already existed when counting began. This verifies
removal of per-loop reconstruction, not a passing resource budget.

The uncontaminated 60.124-second pre-fetch sample still failed the initial
targets: summed RSS was 708.39 MiB at the start, 721.23 MiB at the end and
726.63 MiB peak; cumulative CPU was 9.51% of one core. No process started or exited
during that sample. Renderer/GPU work, not idle plugin CPU, dominated. Further
diagnosis must precede another performance change; the budgets are unchanged.

Real stationary drops completed a round, cancellation during pickup destroyed
the old ball, and a successor round completed. The phase snapshots show the host
ball hidden for pickup/carry/release and visible afterward. However, the new
pickup screenshot shows a neutral pet without the ball at the sampled instant;
receipts and visibility alone do not establish a visually seamless first-frame
handoff. Its cause remains unestablished, including possible capture/compositor
timing. Carry and release artwork visibly contain the ball.

The post-fetch resource sample is invalid: an unattributed additional fetch
started during sampling and created another renderer. It cannot establish quiet
CPU or retained-memory acceptance. The instance quit through the normal capture
quit path. Startup completion took 1.817 seconds and document load took 94 ms;
neither is a renderer first-frame acknowledgement or native first-visible timing.
Native throwing, flip, confirmed fullscreen and first-frame latency remain open.

### Pass 3 gate 2 — repair batch approved, whole pass blocked

Oracle independently reran the fetch playback/session/host, offline starter,
Motion player and body activity checks, plus the diff check; all exited 0.
The review cleared all four prior findings and accepted the bounded loop decoder
reuse. It found no new demonstrated source blocker within that changed scope.

This is **not** whole-pass or commit approval. Resource targets remain failed,
post-fetch retention remains unmeasured, pickup visual evidence is inconclusive,
and native platform/interaction acceptance remains open. The next performance
diagnostic is a controlled animated-versus-held-frame comparison followed by
profiling decode versus canvas painting/compositing. Canvas readback and full
redraw/upload are hypotheses, not established causes or permission to reduce FPS.
Pickup verification needs session-correlated canvas pixels and a subsequent
compositor capture within the stage lifetime.

### Actual packaged macOS initialization

The fresh desktop dist was packaged without rebuilding into
`.capture/v5-pass3-package/mac-arm64/openpets.app`. The package validator passed;
the arm64 binary/native Sharp module, fetch preload, starter metadata, thumbnail,
ball and all eight clips were inspected in the actual package. ASAR SHA-256:
`314ddf10ce62d67eb56ab7f2c324227d72790b02535bd520ab733e144d7afc6f`.

Electron's native `--user-data-dir` handling was verified in its source before
launching the unmodified packaged executable. The first test's manually created
0755 profile failed the installer's private-parent guard and self-terminated.
A separate new 0700 profile then started successfully, logged `packaged=true`,
completed starter installation and rendered the Motion companion. Its screenshot
was opened. Installed artwork hashes matched the ASAR, and parsed installed
metadata matched despite serialization differences.

The successful run's state, logs and screenshot are under
`.capture/v5-pass3-package-run-private`. A PID-scoped native termination request
returned true, cleanup was logged, all package processes exited, and the ASAR
hash was unchanged. No real owner profile was used.

Startup still emitted the previously observed 11-`closed`-listener warning; this
does not establish a leak. Remote thumbnails failed under the test's DNS
restriction. Normal startup also changed the OS `openpets:` default from the
workspace Electron identity to the installed `/Applications/openpets.app`
identity, not to the ignored test bundle; that global setting was left untouched.
Profile isolation is not isolation of OS protocol registration.
