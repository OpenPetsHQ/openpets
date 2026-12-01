---
description: OpenPets SDK4 companion contracts, host-provided namespaces, deterministic testing, and migration status.
---

# Plugin SDK4

`@open-pets/plugin-sdk` (`packages/sdk/`) is the **public, author-facing
contract** for OpenPets plugins. It is a *types-first* package: it ships
TypeScript declarations describing the `OpenPetsContext` a plugin receives, plus
a deterministic, no-Electron **test harness**. The real behavior is injected at
runtime by the desktop host - the SDK is the shape both sides agree on.

For the platform that *implements* this contract (sandbox, permissions, install),
see [Plugin platform](/plugins). Source map: `packages/sdk/src/codemap.md`.

The v5 implementation targets protocol SDK `4.x`, retaining plugin
`manifestVersion: 3` and requiring an explicit minimum app version of at least
`5.0.0`. The breaking npm package line is `5.x`; package and protocol versions
are different dimensions. `packages/sdk/package.json` owns the package version.
This branch implements the types, deterministic harness, desktop transport and
six CLI scaffolds. Runtime acceptance and remaining migrations are still being
reconciled. This is not a
publication or end-to-end readiness claim. See [V5 implementation](/v5-implementation).

## How the contract is enforced

There are three copies of "the SDK" and they must stay in lockstep:

1. **The published types** - `packages/sdk/src/index.ts`. What authors program
   against.
2. **The host implementation** - `apps/desktop/src/plugin-sdk-bridge.ts` and its
   `plugin-sdk-*` namespace modules. What actually runs.
3. **The test harness** - `packages/sdk/src/testing.ts`. A mock `ctx` for unit
   tests.

A conformance check (`packages/sdk/src/check-plugin-sdk.ts`) compiles/runs a
representative plugin against the harness to detect drift. **Rule: a change to
the SDK touches `index.ts`, `testing.ts`, the desktop bridge, and the
conformance check together.** Updating one without the others is how the
contract silently breaks.

## The context object

A plugin exports a registration hook; at runtime the host calls it with a
host-backed `ctx` (`OpenPetsContext`). Capabilities are grouped into namespaces,
each gated by a permission ([Plugin platform](/plugins)):

| Namespace | What it does | Rough permission |
|-----------|--------------|------------------|
| `ctx.pet` | Present through the assigned companion or primary fallback | `pet:*` |
| `ctx.pets` | List companions and target one by companion identity | `pets:*` |
| `ctx.ui` | Host-rendered bubbles, alerts, menu items, panels | `ui:*` |
| `ctx.schedule` | Recurring / one-shot timers | `schedule` |
| `ctx.storage` | Quota-bound persistent plugin data + subscriptions | `storage` |
| `ctx.config` | Read config + listen for changes | (config schema) |
| `ctx.events` | Curated host events: clicks, drag/drop, display, power, idle | `events` |
| `ctx.bus` | Inter-plugin publish/subscribe | `bus` |
| `ctx.audio` | Play plugin/user sounds | `audio` |
| `ctx.voice` | TTS + one-shot listen | `voice:*` |
| `ctx.notify` | OS-style notifications/toasts | `notify` |
| `ctx.ai` | Host-mediated AI gateway | `ai` |
| `ctx.secrets` | Encrypted plugin-scoped secrets | `secrets` |
| `ctx.auth` | Host-mediated OAuth/PKCE | `auth` |
| `ctx.net` | Declared∩approved hosts; public HTTPS + optional local HTTP via `network:local`; non-GET via `network:write` | `network`, `network:write`, `network:local` |
| `ctx.files` | Scoped file access | `files` |
| `ctx.system` | System info, aggregate CPU/memory plus optional GPU, system-volume, battery, and network metrics, clipboard | `system:*`, `clipboard` |
| `ctx.assets` | Resolve declared asset refs (icons/images/sprites/sounds) | (declared assets) |
| `ctx.commands` | Register right-click commands | `commands` |
| `ctx.status` | Publish status text | (status surface) |
| `ctx.assistant` | Explicitly register structured capabilities for host assistant routing | No new permission |
| `ctx.t` | Localized strings via plugin locales | - |
| `ctx.log` | Plugin logging | - |

The exact signatures live in `packages/sdk/src/index.ts` - that file is the
contract, so program against it rather than any list copied into a doc.

Sandboxed panel pages send clone-safe data through
`window.openPetsPanel.postMessage()`. The plugin receives it through the panel
handle's `onMessage()` callback. Early messages wait in a bounded FIFO until
the callback is registered. Closing the panel or stopping the plugin discards
undelivered messages. Messages beyond the buffer capacity may be dropped.

`ctx.pets.list()` and `ctx.pets.onChange()` expose `companionId`, content `petId`,
name and visibility, without default/pinned role classes.
`ctx.pets.get(companionId)` returns the same full presentation interface for
primary and secondary companions. Public plugin spawn, `getPinned`, `react`,
`setAnimation` and `setStatusReaction` are removed rather than aliased.

### Companion presentation

The dependency-free `./companion` subpath owns semantic types. The pet-format
package consumes them; the public SDK does not depend on that private package.

- `capabilities()` reports explicit unavailability or a resolved companion,
  committed appearance revision, represented states, finite actions and movement.
- `perform(actionId, { expiresAt? })` requests a finite declared action. Core
  IDs are `greet`, `acknowledge`, `celebrate`, `eat` and `petted` (the last two
  serve care and are optional artwork, so many pets report them unsupported);
  tricks are qualified as
  `pet:<packageId>:<localId>`. Results identify the request and target and end as
  completed, cancelled, unsupported, expired or failed.
- `holdState(state)` acquires an operation-owned state handle. States are idle,
  listening, processing, speaking, resting and focusing. Updates stay pinned to
  the original companion; release is idempotent and invalidated updates reject.

Each default operation resolves its presenter once. Changing assignment or
primary selection does not retarget an existing token or replay finite output.
The root `getState()`, `hide()`, and `show()` methods use the assigned companion
when it is installed and available, falling back to the primary. A companion
remains manageable while hidden.
Missing optional state artwork does not prohibit truthful state ownership.
No presenter means unavailable capabilities, an unsupported action result, and
rejected state acquisition. Deadlines are absolute Unix milliseconds covering
queueing and execution; execution watchdog failure is distinct from expiry.

Movement handles retain `cancelMove()` to stop an interpolation owned by that
plugin generation while preserving continuous physics and work-area bounds.
An old cleanup cannot cancel a newer user or other plugin movement.
Plugins that run ongoing movement across gaps between individual moves can use
`pet.setAutomaticMovement(true)` while that behavior is active, then clear it
when paused or stopped. During that ownership, dragging repositions the pet
without starting throw physics; the host also clears ownership when the plugin
stops.

`pet.claimMovement()` requires `pet:move` and returns a handle pinned to the
companion it reserved, or `null` when the host is busy. The claim expires after
15 seconds. Its `moveTo(point, options)` resolves to true on arrival at the
host-clamped destination. A superseded or interrupted move resolves to false.
Roaming, following, and gravity yield during the claim. Drag, fetch, an
explicit user move, fullscreen, or loss of the carrier ends the claim.
Native minimize and system sleep also end it.
The host can update roaming settings for later use during a claim.
`release()` is idempotent. `moveToCursor()` requests a short horizontal move
toward the pointer on the same display. The host reads the pointer position
internally and respects reduced motion and confinement. A change in bounds
that would redirect the move interrupts it. The move resolves to false when
unavailable or interrupted.

`pet.startFetch()` requires `pet:interact`. It returns true when the built-in
game is ready for the captured companion, including when that companion is
already playing. It returns false if the artwork or play surface is
unavailable or another request is still preparing that game. Care progress
should be tied to `pet:fetchCompleted`.

`pet.showEffect({ durationMs, transform, overlays })` requires `pet:animate` and
uses one visual slot per visible companion. Durations are 250 ms to 30 minutes.
Transforms are `hop`, `squash`, `wiggle`, `lean`, or `dim`. A request may also
show up to three overlays chosen from `treat`, `berry`, `gift`, `water`, `crumbs`,
`hearts`, `sleep`, and `bandana`. Fetch permits overlays while it owns the body.
Each can supply an `anchor: { x, y }` in 0–1 display-relative coordinates on
the body. The host renders preset artwork and respects reduced motion. An
unavailable slot returns `null`. The same plugin can replace its effect, and
the returned handle releases only its own effect.

`pet.setAccessory("heart-bandana")` requires `pet:animate`. It uses a separate
slot that follows the companion across carrier replacement and works when the
companion is hidden. Pass `null` to clear it. It returns false if the companion
is unavailable or another plugin generation owns the slot. The host clears
the slot when the owner stops. Persist any user preference in plugin storage.

With `pets:read`, companion snapshots can include an optional `careTrait`
projected from the companion’s host-owned Personality settings. The values are
`playful`, `laid-back`, `cuddly`, `independent`, and `foodie`. The host
keeps the underlying profile text private.

The `events` permission covers `pet:stroke`, `pet:fetchCompleted`, and
`power:resumed`. A stroke reports a companion ID and a normalized point on the
body after two opposing horizontal passes. A fetch completion reports the
companion ID once per successful round. Resume reports the time asleep in
`suspendedMs`. `idle:exit` reports the estimated duration of the idle period.

`ctx.system.info()` includes `ambientPresentationAllowed` on hosts that
report whether unsolicited pet presentation is welcome. Quiet hours, confirmed
fullscreen, observed lock, idle, or sleep, and an active OpenPets microphone
lease suppress it. Plugins can read the flag immediately before an automatic
greeting or nudge. It carries no foreground application or microphone identity.

`ctx.system.metrics()` always returns aggregate CPU and memory usage; GPU,
system-volume, battery, and network fields are optional because host support
varies by OS and hardware. Network throughput is derived from successive
per-interface counter samples matched by host-stable identities, so newly seen
or reset interfaces are baselined and contribute no delta until a consecutive
sample exists. It is omitted until at least one valid interface delta exists
and is reset after a command failure or a long sleep/wake gap. The optional
`extendedMetricsSampledAt` and `extendedMetricsFresh` fields identify whether
extended values come from a new host probe or an expired cache awaiting refresh.
They never expose process, application, file, interface, or device identity data.
`OpenPetsPermission` in the SDK mirrors manifest validation so authors get
autocomplete for exactly the capabilities they can request.

### Self-care topics

Hosts that support these topics expose `ctx.system.info().selfCareLinksAvailable`
to participating plugins with the approved `bus` permission.

| Topic | Publisher | Payload | Recipient |
| --- | --- | --- | --- |
| `openpets/self-care.water-logged` | Water Reminder | `null` | Virtual Pet |
| `openpets/self-care.focus-completed` | Focus Buddy | Opaque completion ID of up to 80 lowercase letters, digits, or hyphens | Virtual Pet |
| `openpets/self-care.focus-until` | Focus Buddy | Focus deadline in epoch milliseconds up to 120 minutes ahead, or `0` to clear | Host |

The host uses the deadline to suppress unsolicited Virtual Pet feedback
through `ambientPresentationAllowed`. An expired deadline stays expired
when the system clock moves backward. Focus Buddy teardown clears its quiet
deadline. The host can hold the latest authorized completion for up to
30 seconds during Virtual Pet startup, including when Focus Buddy stops
after publishing it. Water signals are delivered only to a current subscriber.

### `ctx.assistant`

`ctx.assistant.registerCapability(...)` is the explicit opt-in for making a
plugin operation callable by the host Pet Assistant. There is deliberately no
`assistant` manifest permission: registration grants no authority and does not
change the plugin's existing permission approvals. Every SDK effect performed
by a handler still goes through the normal bridge permission and quota checks.

A capability has a stable `id`, a plain-language `description`, and an
object-rooted `inputSchema`. The v1 schema subset supports `type`, `properties`,
`required`, boolean `additionalProperties`, `description`, `enum`, `const`,
string `minLength`/`maxLength`, numeric `minimum`/`maximum`, and array `items`,
`minItems`, and `maxItems`. The host rejects unsupported schema keywords and
malformed descriptors. Inputs are validated and cloned before the handler runs;
handlers return object-shaped JSON-safe results subject to host size and depth
limits. `unregisterCapability(id)` removes a registration owned by the current
plugin generation. Current v1 limits are 32 registrations per plugin, 16 KiB
per schema, depth six for schemas, 32 properties per object, 128 total schema
properties, 32 array items, 4,096 characters per string, 64 KiB per input or
result, and a five-second host execution wait.

If validated input is missing a required field, the host may return the
structured failure discriminator `missingInformation: true`. This tells the
assistant surface to request that value from the user; it is distinct from
generic rejected, unavailable, or indeterminate capability outcomes and does
not add provider-specific behavior.

The host owns capability discovery and execution routing. Plugin disable,
reload, and stop revoke registrations, and an in-flight result from an old
plugin generation is rejected rather than returned as current state. Capability
registration does not persist transcripts or conversations. Sensitive-action
confirmation UX and the Pet Assistant model loop are outside this contract;
issue #137 only adds the plugin capability boundary and does not implement
realtime tool calling.

`ctx.net` is the canonical network surface. Executable permissions are
manifest∩approved. Hosts match the intersection of `network.hosts` and approved
hosts; a bare hostname covers only the scheme default port. `network:local` adds
declared loopback/private HTTP endpoints alongside public HTTPS (public hosts
still use public-host checks). `network:write` unlocks non-GET on `ctx.net` only.
Legacy `ctx.http.fetch` stays GET-only public HTTPS and never inherits local or
write access.

### `ctx.voice.listen`

`ctx.voice.listen()` is a single, host-owned push-to-talk capture. Its live
microphone ownership is tracked only after acquisition succeeds, and it never listens ambiently,
and rejects concurrent requests. The host bounds acquisition at 15 seconds and
transcription at 30 seconds, trims the returned text, and rejects empty output
with `Voice transcription returned no text.` The host cancellation path is used
when a plugin is stopped or OpenPets shuts down; plugin code does not receive raw
audio, credentials, or any microphone UI handle.

Commands are rebuilt into the pet menu on every right-click, so a plugin can
register and unregister them as its state changes and offer only what applies.
`placement: "top"` puts a command at the menu root, grouped with the same
plugin's other root commands and ordered by `priority`. Keep the root for live
controls of something running right now; see the
[pet menu rules](/plugins#pet-menu-rules).

Commands time out after five seconds by default. A command that deliberately
waits for user interaction, such as host-mediated OAuth, may declare a bounded
`timeoutMs` between one second and five minutes.

### OAuth installed-app credentials

`ctx.auth.oauth` accepts an optional `clientSecret` alongside the provider,
client ID, and approved scopes. An installed-app credential may require that
secret at its token endpoint even when the host uses PKCE and a loopback
redirect. The host keeps OAuth session data, including a supplied client secret,
in encrypted plugin-scoped secret storage; plugins should not log it.

### `ctx.ui.delivery`

`ctx.ui.delivery` requests a generic, host-owned, display-level delivery and
requires the dedicated `ui:delivery` permission. Authors provide a stable
plugin-scoped key, a courier returned by `ctx.assets.sprite()` for a
manifest-declared sprite, plain-text title/detail, and a near-term expiry. The
host - not plugin code - selects the cursor display, renders the delivery, queues it
with other work, and controls its visual behavior. Coordinates, HTML, URLs,
arbitrary asset paths, and animation controls are intentionally outside this
contract.

The call returns an opaque handle. A plugin may dismiss its delivery or register
one dismissal handler; the reason is `click`, `manual`, `expired`, or
`plugin-stopped`. Re-registering the same key supersedes the prior handle.
Handlers are not invoked after the plugin host has stopped. Use the stable key
to make repeated sync or reminder work idempotent, and treat dismissal as a
host lifecycle signal rather than a durable acknowledgement.

## Design principles authors should know

- **Describe, don't render.** You hand the host descriptors (a bubble, an alert,
  a HUD, a command); the host validates, lays out, and owns lifecycle. You can't
  draw into a pet window directly. This is what keeps plugins safe and
  consistent.
- **Everything is permission-gated and quota-bound.** A namespace call without
  the declared+approved permission is denied; storage and other namespaces have
  quotas (`plugin-sdk-quotas`). Design for graceful denial.
- **Assistant registration is not permission escalation.** Only explicitly
  registered capabilities are discoverable, while their handlers retain the
  plugin's ordinary manifest and user-approved authority.
- **State survives restarts.** `ctx.storage` persists; schedules reconcile after
  restart/sleep. Stateful companions (reminders, virtual pet) rely on this.
- **Localize by reference.** Use `$t:` in the manifest and `ctx.t(key, vars)` in
  code; ship `locales/en.json`. See [Internationalization](/i18n).
- **Declare visual assets explicitly.** A delivery courier must be a declared
  sprite asset, never an installed-pet ID or filesystem path. Sprite-grid config
  is a host-rendered select presentation whose previews must refer to declared
  sprites; the host honors reduced-motion preferences in that picker.

## The test harness - `@open-pets/plugin-sdk/testing`

Plugin tests import `createTestHarness(register, options)`. It builds a
deterministic mock `ctx` with **fake time** and runs the plugin's startup
without Electron, then exposes controls and assertions:

- **Drive**: `clock.advance(...)`, `emit(event)`, `runCommand(...)`,
  `runCapability(...)`, `fireBubbleAction(...)`.
- **Assert on recorded effects** (descriptors, not pixels): helpers like
  `expectSpoke`, `expectBubble`, `expectScheduled`, plus recorded
  storage/config/network/AI/sound/panel/pet actions, recorded deliveries, and
  capability registrations.

`companions.setTarget`, `setCapabilities`, `setBlocked`, `complete` and `state`
control the deterministic presentation model. Tests explicitly complete rendered
actions instead of assuming successful playback. Fake-clock advancement drives
absolute deadlines and execution watchdogs, including when a scheduled callback
awaits an action. Carrier/appearance replacement, hiding and plugin stop
invalidate owned operations; these modeled results do not replace real desktop
renderer verification.

`runCapability()` directly invokes a recorded plugin handler so plugin behavior
tests stay deterministic. It assumes the descriptor and input are valid for the
host contract; it intentionally does not reproduce the desktop bridge's
security, schema, input, or result validation. The authoritative production
boundary remains `plugin-sdk-preload.cjs` -> `PluginSdkBridge` ->
`plugin-sdk-assistant.ts`, covered by desktop bridge/runtime tests.

This is why official plugins can have fast, deterministic `test.js` suites:
they assert that a scheduled job *would* fire and the pet *would* speak, by
advancing fake time - no rendering, no flake. See `plugins/official/*/test.js`
for real examples and [Testing and validation](/testing-and-validation) for
how these run in CI.

## Starting a plugin

`openpets plugin new <name> --template <blank|reminder|ambient|ai-chat|tamagotchi|calendar>`
now generates SDK4 templates on this branch. Generated manifests and all six
template tests passed against the local SDK package; the new npm line is not
published by this implementation. The templates exercise alerts, dynamic speech,
events, schedules, storage, commands, AI, assets and a Tamagotchi-style state loop,
so authors have a real starting point rather than an
empty file. See [Plugin platform](/plugins) for the full authoring workflow.
