---
description: Follow the OpenPets quality ladder for desktop tests, package contracts, plugin harnesses, production release gates, and catalog verification.
---

# Testing and validation

OpenPets ships an Electron app, npm packages, third-party-runnable plugin code,
and remotely-hosted catalogs - so "does it pass tests" is necessary but not
sufficient. This doc lays out the full quality ladder: unit/behavior tests,
**contract tests** at public boundaries, runtime checks, the **plugin release
validators**, and **catalog verification** - i.e. what "production-valid" means
before you ship pets, plugins, packages, or the app.

## V5 play acceptance

Pass 3 extends the evidence path beyond schema and game-state tests:

- Decode and validate the bundled Motion package, including each declared ball
  asset, then initialize a fresh isolated profile through the real installation
  transaction. Imported profiles, existing fresh profiles without pending starter
  intent and once-completed user choices must remain unchanged.
- Exercise actual renderer first-frame and completion receipts for pickup,
  carrying and release. The host ball must be hidden before pickup starts and
  reappear only after release artwork is replaced.
- Run a real ball gesture through the ball renderer and native cursor boundary.
  A CDP gesture alone does not prove OS cursor movement. Temporary capture
  harnesses may invoke the same main-process menu entry, but must not replace
  physics, body playback or renderer results.
- Check cancellation during pickup/carry, generation replacement, scaled/flipped
  geometry, repeated rounds and cleanup of ball windows, documents and timers.
  Include overlapping preparation, aborted body measurement, unexpected current
  chase/carry termination, and suspension while ready or in flight.
- Verify fullscreen pause/cancel/resume on supported accessible native backends.
  Denied or unsupported detection must expose `unknown`, suspend automatic
  movement and still allow explicit interaction; it is not evidence of working
  fullscreen detection on that backend.
- Validate packaged ASAR resources and fresh initialization in the actual
  packaged app. Source assets existing on disk do not establish packaging.

For the shipped small starter, initial measurement targets are: a renderer
first-frame acknowledgement within two seconds of its load starting; a usable
fresh companion within five seconds of app startup; at most 700 MiB summed
process RSS with one companion and Control Center closed; and at most 5% average
combined CPU, in one-core percentage units, over a quiet 60-second sample.
After repeated fetch rounds and five seconds of settling, retained RSS should
stay within 32 MiB or 20% of the post-warmup baseline, whichever is larger.
These are initial workload targets, not measured results or guarantees for
arbitrary catalog artwork. Record platform, architecture, process accounting,
sample window and the actual workload. Summed RSS is not unique physical memory;
renderer acknowledgement is not native first-visible latency. GPU, battery,
mixed-DPI and native interaction measurements remain separate release evidence,
especially on Windows.

Report cumulative app-process CPU-time deltas divided by wall time in one-core
units; host-core-normalized sampled percentages are not equivalent. Capture a
quiet pre-fetch baseline and the same post-fetch workload before judging retained
growth. Decoder construction/decode/close counts can establish allocation churn,
but do not by themselves establish a leak or a passing resource budget.

## The quality ladder

From fastest/narrowest to broadest:

1. **Behavior tests** - unit tests of pure logic.
2. **Contract tests** - validate public boundaries (IPC, catalog, manifest)
   against fixtures so producers and consumers can't drift apart.
3. **Runtime checks** (`check-*.ts`) - assertions about packaging, CSP, SDK
   conformance, and integration previews that run as part of `check`/`test`.
4. **Release validators** - the gates that catch _production-breaking_ mistakes
   the test suite alone misses (catalog/package drift, missing ZIPs, SHA
   mismatches, unresolved `$t:`).
5. **Live validation** - post-deploy checks against the real origin.

Run the suite with `pnpm test` (builds first, then each package's tests) and
`pnpm check` (per-package typecheck + build + contract checks). See
[Development](/development) for the command surface.

## Desktop tests

The desktop runner (`apps/desktop/scripts/run-tests.mjs`) orchestrates:
preload syntax checks → test compilation → behavior tests → contract tests →
dist checks. The dist-check step wipes `dist/` and rebuilds the full app
(main and renderer), so a finished `check` leaves a packageable `dist/`. Three buckets:

- **Behavior** (`apps/desktop/tests/*.test.ts`): lease manager, app state,
  version checking, ZIP safety, Codex pets, Claude memory, reaction-animation
  mapping, pet gaze-anchor validation/geometry plus folder, Codex, and catalog ZIP
  metadata preservation, catalog remote transport/cache behavior and V2/fixture
  fallback behavior, plugin bridge/gateway guards, and `voice-lifecycle.test.ts` for live
  microphone-track accounting, capture cancellation/cleanup races, separate timeouts,
  empty transcripts, and shutdown behavior. `remote-control.test.ts` covers
  secure opt-in configuration, verifier-only persistence, authentication,
  scopes, malformed/oversized requests, rate limiting, rotation, revocation,
  canonical IPv4/CGNAT boundaries, peer normalization, socket caps/deadlines,
  away-pet side-effect suppression, and listener shutdown. Compiled to
  `.test-dist/`.
- Provider-foundation behavior is covered by `provider-profiles.test.ts`,
   `provider-presets-and-roles.test.ts`, `provider-migration.test.ts`,
   `provider-credential-deletion.test.ts`, `provider-service.test.ts`, and
   `provider-configuration-test.test.ts`,
  `voice-assistant-host-core.test.ts`,
  `voice-realtime-assistant.test.ts`, `text-model-client.test.ts`, and
  `plugin-ai-gateway.test.ts`: the canonical adapter/preset catalog, typed
  profile validation, independent role selection, adapter credential policies,
  separate text/realtime models, persisted TTS voices and request overrides,
  versioned migration/defaults/quarantine, URL/header boundaries,
   fake-endpoint routing, native ElevenLabs Scribe multipart transcription,
   configured TTS voice previews, temporary draft
   credentials, native versus compatible codecs, operation snapshots,
   redacted status, no-fetch unsupported realtime, and provider transport
   cancellation, bounded-body, malformed-JSON, SSE, and sanitized-error
   behavior. Tests use fake fetches and
   no credentials. The provider settings tests also cover atomic save rollback
   after credential failure, redacted-header add/delete edits, and preservation
    of secrets outside Control Center snapshots.
- Voice Talk behavior tests cover the atomic recording-to-processing transition,
  double/triple primary toggles without cancellation or parallel turns, capture
  stop followed by STT/assistant/synthesis, immediate response bubbles before TTS
  settles, no automatic re-listen after completed speech, explicit activation for
  the next turn, and the non-destructive native Realtime primary toggle plus its
  response-completed shutdown boundary. They assert outcomes rather than
  diagnostic log wording.
- Voice device tests cover preference normalization/persistence, preferred/default/
  unavailable resolution, immutable operation snapshots, selected-input propagation
  through generic capture and Realtime transport, the truthful unsupported-output
  snapshot, and Control Center voice devices UI/preload contracts (`control-center-voice-devices.test.ts` and `control-center-preload.test.ts`). They use injected device lists and do not depend on OS hardware.
- Talk/provider lifecycle diagnostics are validated through the existing focused
  voice and provider behavior tests by preserving their observable cancellation,
  timeout, output, and cleanup outcomes. Logging tests should not assert exact log
  wording or raw content; when diagnostics change, validate the relevant focused
  behavior and the desktop typecheck instead.
- **Contract** (`apps/desktop/contracts/*.contract.ts`): the public boundaries - - `catalog-fixture.contract.ts` - catalog validation against fixture data.
  - `local-ipc-protocol.contract.ts` - IPC request/response parsing
    ([IPC and remote control](/ipc)).
  - `remote-control-protocol.contract.ts` - remote allowlist and secure
    configuration boundary.
  - `plugin-manifest.contract.ts` - manifest v1 schema, config refs, permissions,
    deferred features, action validation ([Plugin platform](/plugins)).
- **Runtime checks** (`apps/desktop/src/check-*.ts`): notably
  - `check-packaging-contract.ts` - asserts the packaged app includes every
    canonical bundled official plugin as extra resources, each plugin's
    manifest, entry, declared assets, and locales exist, every unpacked
    `@open-pets/*` integration runtime entry (including OpenClaw) exists, and
    the pet-window CSP allows the bundled emoji font, etc. The OpenCode smoke
    imports the packaged package root and requires the V2 `setup` export, not a
    private `dist/plugin.js` entry or a V1 `server` hook. This is the guard
    that a _packaged_ build is actually shippable.
  - `check-opencode-desktop-setup.ts` - verifies the bundled OpenCode setup
    preview matches expectations.
  - `check-zed-desktop.ts` - verifies desktop Zed path resolution, preview
    shape, targeted writes, and removal preservation.

## Teams desktop behavior tests

Teams behavior tests cover exact enrollment-link decoding, strict Team Pack
 payload validation, one-organization state, stable installation metadata,
 delayed-preview acceptance gating, authoritative identity/expiry refresh,
 personal/Team ownership isolation, staged reconciliation failure, and Team
removal behavior. Enrollment contract tests cover authoritative preview,
desktop completion without browser confirmation, same-proof idempotency,
incorrect-proof rejection, active device conflicts, and bounded retry. Fake API
tests use bounded responses and never persist or assert on bearer credentials.

## Package tests & contracts

Each package runs its own `check`/`test`. Notable contract/boundary coverage:

- `packages/client/contracts/client-protocol.contract.ts` - the client side of
  the local IPC and explicit remote-client protocols, paired with the desktop's
  server-side contract so both ends validate their separate shapes. Its remote
  fixture asserts that remote mode works without consulting local discovery.
- `packages/sdk/src/check-plugin-sdk.ts` - **SDK conformance**: compiles/runs a
  representative plugin against the test harness to detect drift between the
  published types (`index.ts`), the harness (`testing.ts`), and the desktop
   bridge. Changing the SDK without updating all three fails here. See [Plugin SDK4](/sdk).
- `packages/openclaw/src/check-openclaw.ts` - native OpenClaw package contract:
  exact management command shapes, supported status/conflict classification,
  post-install planning, and payload-free non-blocking lifecycle dispatch.
- `@open-pets/dsh` - package artifact/load smoke: confirm the built or published
  artifact loads as the DSH Cordis bundle and its automatic dispatch wiring is
  available without model tools or MCP setup. See [Agent integrations](/agent-integrations).
- `packages/cursor/src/check-cursor.ts`, `packages/zed/src/check-zed.ts`,
  `packages/devin/src/check-devin.ts`,
  `packages/opencode` checks, etc. - validate the safe config-write behavior
  (status classification, redaction, symlink/oversize rejection, atomic writes,
  interrupted-write recovery, uninstall preserving user entries).
  See [Agent integrations](/agent-integrations).

## VS Code extension validation and release gate

From the repository root, run `pnpm vscode:check` for the extension typecheck
and behavior tests, `pnpm vscode:build` for its bundles, and
`pnpm vscode:package` for the self-contained local VSIX. These commands build
workspace dependencies first. The path-filtered/manual VS Code workflow runs
the same commands after `pnpm install --frozen-lockfile` and uploads the VSIX;
it neither installs the artifact in a real editor nor publishes it.

Before any public Marketplace release, verify the actual packaged VSIX in a
supported VS Code host, including its decoder and relevant user flows, in
addition to the automated checks. The current `openpets-local-development`
publisher is a local placeholder: the owner must choose or create a real
Marketplace publisher and explicitly confirm its ID and name, configure that
identity and the release credentials/approval process, and complete those
checks before publishing. No Marketplace publish job is configured; successful
packaging or CI alone does not establish Marketplace readiness.

## Plugin testing

- **Marketplace:** `pnpm marketplace:validator:check` and
  `pnpm marketplace:validator:test` verify the portable authoritative validator
  and publishing CLI. Studio's `tests/test_marketplace_*.py` protect immutable
  snapshots, review state, account retention, artifact visibility and API
  authorization; desktop's `plugin-marketplace`, `plugin-package`,
  `plugin-service` and plugin IPC tests protect transport and replacement.
  Final runtime verification must use the actual generated Node validator and
  the actual API JSON with the desktop client, not only independently mocked
  producer/consumer fixtures. See [Marketplace](/marketplace).
- Existing-user upgrade coverage uses pre-marketplace state fixtures across
  offline, HTTP 404 and HTTP 500 startup, same-ID updates and declined permission
  escalation. Studio migration tests protect existing accounts, sessions, credits
  and project references. The batch migration tool has local-server plan/import/
  receipt tests; the standalone web release guard checks audited inventory,
  anonymous artifact bytes and target-desktop compatibility. Run the website's
  configured tests with `bun run test` (the Node runner), not Bun's distinct
  native `bun test` command.
- **Unit**: each official plugin has a `test.js` using
  `@open-pets/plugin-sdk/testing` - fake time/events, descriptor-level
  assertions, no Electron. Run via `pnpm plugins:test`, which first runs
  `pnpm plugins:locales` (`scripts/check-plugin-locales.mjs`) to verify every
   `$t:`/`ctx.t()` key resolves. See [Plugin SDK4](/sdk).
- **Manifest validation**: `openpets plugin validate <dir>` checks manifest,
  permissions, SDK compatibility, config field types, network hosts, asset
  formats/size caps, entry files, and panels - run it before packaging.

- **Calendar Airmail**: its deterministic harness coverage should exercise the
  primary-calendar reconciliation, state-appropriate connection commands,
  ten-minute and start deliveries, duplicate suppression, selected/default
  couriers, and reconnect-required cleanup. Run its plugin test alongside
  `pnpm plugins:locales`,
  `pnpm plugins:test`, and `pnpm --filter @open-pets/plugin-sdk check` when
  changing its SDK-facing behavior.
- **Delivery/picker boundary**: desktop bridge tests cover `ui:delivery`
  permission and lifecycle semantics; manifest validation covers declared
  sprite-grid options and asset references. For an Electron end-to-end smoke run,
  verify that the Airmail settings grid loads each bundled courier, keyboard and
  pointer selection persist, reduced motion is static, and a test delivery uses
  the selected courier without requiring any installed pet.

## Plugin release validation (production gate)

`plugins:check` alone is **not** release-readiness. The dedicated validators are
the production gate (`scripts/validate-plugin-release.mjs`):

| Command                         | When                       | Catches                                                                                                                                                                                                                                                                                           |
| ------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm plugins:package` | prepare offline | Immutable ID/version ZIPs and an explicit index under `local/.artifacts/plugins-v5`; never updates older fixed ZIPs |
| `pnpm plugins:validate-release` | before submission | Index/package identity, SHA, resolved locale text, SDK4/minimum app, entry, declared assets and locale integrity |
| `pnpm plugins:validate-release --v5-index <path>` | custom preparation | The same checks against an explicit index |
| `pnpm plugins:validate-release --legacy-catalog --live` | after an authorized older-catalog deployment | Preserved catalog, ZIP and sidecar validation, separate from current-source packaging |

### Plugin sidecar validation

The explicit `--legacy-catalog` validator loads `web/public/plugins/provenance.json`
and `web/public/plugins/submissions.json` and asserts:

1. Every community plugin mapped in the catalog has a matching provenance entry.
2. All provenance entries contain valid URLs, hex SHAs (40 characters), and formatted dates.
3. Update policy is strictly limited to either `safe-auto` or `manual-review`.
4. Pending submissions are well-formed and are not also present in the installable catalog.

The current offline sequence is `pnpm plugins:package` →
`pnpm plugins:validate-release`. Treat a failing validator as a hard stop.
Submission, review and publication are separate authorized steps through the
marketplace. The old root publish/release/deploy shortcuts are removed; a passing
local preparation neither publishes nor grants permission to deploy.

## Catalog verification (production gate for pets)

Pet catalogs have a parallel "doctor" run from `web/` (read-only; safe anytime).
The gate in brief:

| Command                         | Adds                                                                                               |
| ------------------------------- | -------------------------------------------------------------------------------------------------- |
| `bun run verify:catalog`        | manifest integrity, artifact freshness vs manifest, on-disk assets, orphan dirs                    |
| `bun run verify:catalog:remote` | range-validates every ZIP referenced by the local v3 catalog against the desktop install contract  |
| `bun run verify:catalog:prod`   | fetches deployed v3 pages, validates every deployed ZIP, and diffs local vs prod (pending/removed) |
| `bun run verify:catalog:all`    | all local, local-catalog remote, deployed-prod ZIP, and drift checks                               |

The non-negotiable rule: **never ship a catalog entry whose ZIP is missing or
fails the desktop install contract.** Run `verify:catalog:remote` before
deploying and `verify:catalog:prod` after to confirm both the deployed catalog
and its ZIPs are valid. The ZIP checks use bounded HTTP range reads of the
central directory; they do not download spritesheet payloads. See
[Catalogs](/catalog).

## What "production-valid" means

Before shipping, the relevant gate must be green:

- **A package change** → `pnpm check` + `pnpm test` (incl. contract + conformance
  checks) pass; for `@open-pets/dsh`, the package artifact/load smoke also
  passes.
- **An app change** → desktop behavior + contract + runtime checks pass; if it
  touches packaging/CSP/bundled plugins, `check-packaging-contract.ts` passes.
  A delivery, trusted-asset protocol, or sprite-picker change additionally needs
  the desktop bridge/static checks and the targeted Electron smoke above.
- **A plugin release** → validate its immutable index before submission, then
  verify the reviewed API release and downloaded artifact after authorized publication.
- **A pet catalog change** → `verify:catalog:remote` before, `verify:catalog:prod`
  after; both validate the relevant v3 ZIP archive contracts.
- **Linux-specific behavior** → validated on the Ubuntu VM
  ([Development](/development)).

The local desktop release pipeline runs the packaged-output contract against a
fresh unpacked build for every platform/architecture target and against the
extracted payload of the actual distributable before it reaches copy, tag, or
publication stages. Externally staged DEB/RPM payloads are extracted and checked
before copy. Artifact name, size, and checksum checks do not replace this
validation; target selection is explicit so Linux packages require the matching
`sharp-linux-*` native runtime rather than the release host's runtime. The
macOS release host uses `unsquashfs` (install with `brew install squashfs`) and
the ELF section table to extract the actual Linux Type-2 AppImage payload without
executing its Linux binary. RPM payloads are first spooled to a temporary CPIO
file, avoiding a release-host memory limit on full desktop packages. The
focused `packaging-contract.test.ts` fixture regression proves that staged DEB
and RPM payloads missing `openpets.system-resources` or the target Sharp runtime
are hard failures. Release checkpoints also persist SHA-256 digests for every
artifact output; `release-checkpoint.test.mjs` proves that a same-size mutation
stales the stage while an unchanged checkpoint remains reusable.

## Release gates and ordering

Release commands do not replace the quality gates:

- **Package gate** → `pnpm check` and `pnpm test` pass for the workspace and the
  current public package plan.
- **Desktop gate** → `pnpm --filter @open-pets/desktop check` and
  `pnpm --filter @open-pets/desktop test` pass, with the workspace build required
  by the desktop release flow.

For a full shared-version release, publish the complete dynamic package plan
with `pnpm release:npm -- --yes`, verify every planned package/version on the
public npm registry, and only then promote the desktop tag. The npm helper's
printed plan is authoritative; this document must not become a stale package
inventory. A partial npm publish is recoverable by rerunning the same command;
already published versions are skipped.

A desktop-only release uses the Desktop gate and does not publish npm packages,
unless it introduces a new exact npm integration version. In that case, publish
and verify that version before the desktop tag is promoted. Never use
`--skip-checks` on a live npm or desktop release. For historical npm recovery,
use the tagged source explicitly:

```bash
pnpm release:npm -- --yes --ref vX.Y.Z
```

If a gate is skipped, say so explicitly rather than implying coverage. Contract
and validator failures are signal, not noise - they encode the ways this product
has broken in production before.
