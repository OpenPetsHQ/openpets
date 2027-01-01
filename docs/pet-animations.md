---
description: Living registry of pet animation bindings, runtime triggers across host and plugins, playback arbitration, and alignment gaps.
---

# Pet Animations & Runtime Assignments

This document is the maintained source of truth for **which pet animations exist**, **what actually triggers each one at runtime** (desktop host, ambient schedulers, Pet Assistant/Voice, coding agents, and official plugins), **how playback arbitration works**, and **which bindings remain underused or planned**.

For adjacent contracts, see:

- [Motion pets](/motion-pets) — Motion v1/v2 package format, bindings, and validation ceilings.
- [3D pets](/3d-pets) — the live model, its spring and accessories.
- [Pets](/pets) — pet windows, Classic spritesheets, installation, wardrobe, and physics/motion engine.
- [Official plugins](/official-plugins) — companion plugin lineup and bundling/enabled defaults.
- [Plugin SDK4](/sdk) — public `pet.capabilities`, `pet.holdState`, and `pet.perform` contract.
- `docs/v5-later.md` — post-`v5.0.0` roadmap for semantic visual effects (`Zzz`, floating hearts) and offstage walk-in/walk-out presence.

> **Maintenance rule:** Whenever you add or change a Motion binding, wire a `holdState`/`perform` call in the host or an official plugin, adjust idle/activity/roaming pacing, or close an item in the backlog below, update this file in the same change.

---

## Reference Artwork Baseline

The bundled flagship pet is `hoodie-cat-motion` (`apps/desktop/assets/built-in-pet/pet.json`, Motion v2, 82 clips across **Blue Hoodie** and **Amber Raincoat**). Both outfits populate the complete Motion v2 binding surface with zero unbound clips:

- `idle` (1 base loop + 3 quiet alternates: a small lean, a sleepy yawn, and an ear twitch with a glance at the tail)
- `movement` (`left`, `right`; Blue Hoodie includes `intro`/`outro`, Amber Raincoat uses loop clips)
- `states`: `listening`, `processing`, `focusing`, `speaking`, `resting` (`intro` + `loop` + `outro`)
- `actions`: `greet` (2 variants), `acknowledge`, `celebrate`, `error` (2 variants), `eat`, `petted`
- `held` (direction-agnostic dangling loop)
- `fetch` (`pickup`, `carryLeft`, `carryRight`, `release`, plus static `ball.webp`)
- `activities`: `stretch`, `groom`, `lookaround` (each partitioned into `intro` + `clip` + `outro`)

All binding definitions live in `packages/pet-format/src/motion.ts` and `packages/sdk/src/companion.ts`; capability resolution lives in `packages/pet-format/src/companion.ts`.

---

## Semantic Binding & Runtime Usage Matrix

### Ambient & Movement Bindings

| Binding | Playback | Required | Status | Current Runtime Triggers & Owners | Target / Notes |
| --- | --- | --- | --- | --- | --- |
| `bindings.idle[0]` | `loop` | Yes | Active | Default resting body when no higher-priority intent applies (`apps/desktop/src/pet-body-coordinator.cjs`). | Quiet breathing base loop. |
| `bindings.idle[1..]` | `loop` (played once per offer) | No | Active | Host scheduler offers a quiet variation every `15–30 s` of quiet time (see *Idle pacing*) without repeating the previous alternate back-to-back (`apps/desktop/src/pet-activity-policy.ts`, `pet-activity-service.ts` → `offerVariation()`). | Mixes naturally with default-on idle tricks (`activities[]`). |
| `bindings.movement.left`, `.right` | `loop` (`intro`/`outro` optional) | Yes | Active | Built-in **Wander around** (`apps/desktop/src/pet-motion-engine.ts`: `180–320 px` at about `10 ms` per pixel every `8–18 s`, away from a screen edge that leaves no room, automatically paused during `resting` and while a trick plays), **Fetch** chase (`pet-fetch.ts`), and community **Walkabout** plugin (`pet.moveTo` / `wander`). | Strolls play turn → whole strides → turn back, and the window moves only while the feet do (`pet-stroll.ts`, `pet-walk.ts`). Future: also drives screen-edge walk-in / walk-out presence. |
| `activities[]` (Tricks: e.g. `stretch`, `groom`, `lookaround`) | `once` (`intro`/`clip`/`outro`, 1–12 s) | No | Active (default-on) | Manual play from Control Center / pet context menu (`Tricks ▸`); automatic cadence of `60–120 s` of quiet time with a `180 s` per-trick cooldown (see *Idle pacing*) in `pet-activity-service.ts`. | Pets without saved activity overrides (`preferences.enabledPetActivityIds?.[petId]` === `undefined`) auto-enable all declared tricks via `resolveEnabledPetActivityIds`; explicit toggles (including turning all off `[]`) persist cleanly. |

### Companion States (`bindings.states.*`)

Claimed via `holdHostState` (host priority) or `holdState` (plugin priority) through `apps/desktop/src/companion-presentation.ts`.

| State | Playback | Status | Current Runtime Triggers & Owners | Target / Notes |
| --- | --- | --- | --- | --- |
| `idle` | `loop` | Active | Explicit neutral claim or fallback when no claim is held. | Baseline state. |
| `listening` | `loop` | Active (assistant/agents) | Voice Assistant listening (`apps/desktop/src/pet-assistant-feedback.ts`); coding agent `waiting` reaction mapped via `motionReactionContextVariants` (`packages/pet-format/src/motion.ts`). | Appropriate for active mic/input wait. |
| `processing` | `loop` | Active (assistant/agents) | Pet Assistant `thinking` / `acting` / `responding` (`pet-assistant-feedback.ts`); coding agent `thinking`/`working`/`editing`/`running`/`testing` reactions. | Appropriate for AI/tool work in progress. |
| `speaking` | `loop` | Partially wired | Voice Assistant speech output (`pet-assistant-feedback.ts`); plugin TTS synthesis playback (`apps/desktop/src/plugin-media-provider.ts`). | **Gap:** Regular text bubbles (`ctx.pet.speak` without TTS) do not trigger `speaking`, leaving the pet static while talking. Consider a brief `speaking` pulse when a bubble opens on an idle pet. |
| `focusing` | `loop` | Active | `openpets.focus-buddy` holds `focusing` during active (unpaused) focus blocks (`plugins/official/openpets.focus-buddy/index.js`). | Released cleanly on pause, break transition, end, or plugin stop. |
| `resting` | `loop` (`intro`/`outro` supported) | Active (host + plugins) | Host auto-sleep after 10 minutes without mouse or keyboard (`pet-auto-sleep.ts`, plugin-tier claim, see *Feelings & Signs*); `openpets.virtual-pet` during a 15-minute Nap (`plugins/official/openpets.virtual-pet/index.js`); `openpets.focus-buddy` during active (unpaused) breaks. Returning from `resting` to `idle` plays the authored wake-up `outro` (`pet-body-coordinator.cjs`), and `pet-window-body-bridge.ts` calls `motionHoldWindowRoaming` so Wander around pauses while asleep. | Every `resting` claim shows drifting Zs, whoever holds it. **Future polish:** quiet hours, optional `resting` during Anxiety Aid relaxation sessions. |

### Companion Actions (`bindings.actions.*`)

Finite one-shot animations triggered via `perform` through `apps/desktop/src/companion-presentation.ts` (queued FIFO, bounded lifetime, cancelled by drag/host state/appearance change).

| Action | Playback | Status | Current Runtime Triggers & Owners | Target / Notes |
| --- | --- | --- | --- | --- |
| `greet` | `once` | Active | Left-click on companion (`apps/desktop/src/pets/pet-click-greeting.ts`, 4 s cooldown, up to 8 s to finish the wave, marked `preemptible: true` so a plugin click response such as Virtual Pet's `petted` replaces it instead of stacking); a pet the user just added, once its artwork is on screen (`greetOnArrival` in `companion-presentation-bridge.ts`, same owner and rules as a click); `openpets.launch-buddy` (disabled by default); coding agent `waving` reaction. | Clean fallback click behavior without double-queuing when Virtual Pet handles `pet:clicked`. |
| `acknowledge` | `once` | Active | `openpets.reminders` (adding a reminder or marking one done); `openpets.water-reminder` (logging a drink); `openpets.virtual-pet` `pet()` fallback when `petted` is unsupported; `openpets.launch-buddy` (optional config); coding agent `success` reaction. | Light positive confirmation across appliances and agents. |
| `celebrate` | `once` | Active | `openpets.focus-buddy` (focus block complete); `openpets.simple-timer` (timer expiry); `openpets.water-reminder` (multi-day streak); `openpets.virtual-pet` (`play()`, plus `feed()` fallback when `eat` is unsupported); `pet-fetch.ts` (ending a fetch game after ≥1 completed round); `openpets.launch-buddy` (optional config); coding agent `celebrating` reaction. | Milestones and completions. |
| `error` | `once` | Active | Pet Assistant terminal failures (`apps/desktop/src/pet-assistant-feedback.ts` → `voice-assistant-host.ts`); coding agent `error` reaction mapped in `packages/pet-format/src/motion.ts` (and Motion v1 `events.error` in `companion.ts`). Bound to all 4 failure clips on `hoodie-cat-motion`. | Finite one-shot setback/oops reaction — never a persistent sad state. Ready for future game misses and Virtual Pet v2 neglect nudges. |
| `eat` | `once` | Active | `openpets.virtual-pet` `feed()` (`plugins/official/openpets.virtual-pet/index.js`), with automatic fallback to `celebrate` when a pet lacks `eat`. | Standard care feeding action. The request also shows a burst of hearts, even on pets without `eat`. |
| `petted` | `once` | Active | Rubbing the cursor over any companion (`pet-petting-response.ts`, `preemptible: true`, one at a time while the rubbing lasts); `openpets.virtual-pet` `pet()` and `pet:clicked` (`plugins/official/openpets.virtual-pet/index.js`), with automatic fallback to `acknowledge` when a pet lacks `petted`. | Paired with floating hearts. Pets without `petted` artwork still get the hearts. |
| `pet:<id>:<localId>` | `once` | Supported by contract | Validated and resolvable in `packages/pet-format/src/companion.ts`; takes precedence over an activity with the same qualified ID. | Reserved for pet-specific custom actions invoked by plugins/assistant. |

### Host-Owned Interactions

| Binding | Playback | Status | Current Runtime Triggers & Owners | Target / Notes |
| --- | --- | --- | --- | --- |
| `bindings.held` | `loop` | Active | Dragging a Motion v2 pet once pointer movement exceeds the 4 px drag threshold (`apps/desktop/pet-preload.cjs` → `setDragDirection` → `pet-body-coordinator.cjs`). Direction-agnostic so swinging left/right keeps one continuous loop; plain clicks never flash `held`. | Clean click-vs-drag separation. |
| `bindings.fetch` (`pickup`, `carryLeft`, `carryRight`, `release`, `ball`) | mixed | Active | Right-click → **Play fetch...** (`apps/desktop/src/pet-fetch.ts`, `pet-fetch-session.ts`, `pet-walk.ts`, `pet-fetch-playback.ts`). Chase and carry play turn → whole strides → turn back, and the window moves only while the feet do. Ending a session cleanly after ≥1 completed round triggers an advisory `celebrate`. | Host-owned exclusive play session. |

### 3D pets

A 3D pet plays every binding above from its model. These triggers exist only for
3D pets; [3D pets](/3d-pets) explains the player itself.

| Trigger | Status | What happens and who owns it |
| --- | --- | --- |
| `model.accessories[].during` (`focusing`, `resting`) | Active | An accessory on automatic is worn while the winning companion state is in its list. The pet window decides, and the saved choice lives in `apps/desktop/src/pets/pet-accessories.ts`. |
| Left-click on a pet that is running down or has stopped | Active | His wind-up animation plays and the spring is full again (`apps/desktop/src/preload/pet/pet-clockwork.ts`). |
| Pet menu → **Wind up** / **Wind down** | Active | Fills the spring, or lets it run out (`apps/desktop/src/pets/pet-clockwork.ts`). |
| Spring ran out | Active | He holds his `wound-down` pose, and roaming stays on the `"wound-down"` hold until he is wound (`pet-clockwork.ts` → `pet-motion-engine.ts`). |

---

### Feelings & Signs

Cartoon signs above a pet's head are drawn by the pet window, never baked into
artwork, so they work on every pet and outfit. A pet shows one kind of sign at a
time, and nothing at all when it is calm.

| Sign | When | Behavior |
| --- | --- | --- |
| Zs | The winning companion state is `resting` | One Z about every 1.8 s once the pet has lain down. Hidden behind an open speech bubble; gone the moment the pet wakes. |
| Hearts | The user rubs the pet, a plugin performs `eat` or `petted`, or an auto-sleeping pet wakes because the user is back | Rubbing adds hearts with distance, up to 7 at once. Rubbing a resting pet gives a small sleepy heart now and then and does not wake it. Next to an open bubble, hearts rise beside the pet. |
| "!" | An agent reported `waiting` | A hop, then a mark that stays with a small wiggle about every 5 s. Steps aside while the pet is petted. Ends when the agent moves on, the pet is clicked, a Claude permission prompt is answered on the pet, or the user has been at the computer for 2 minutes. |

- **Ownership:** the main process decides *that* a pet needs the user or gets
  hearts (`agent-attention-core.ts`, `pet-care-hearts.ts`) and sends it as
  `feelings` in the body snapshot. The preload decides what is on screen
  (`pet-sign-selection.ts`), where (`pet-head-anchor.ts` reads the head position
  from the current frame), and how it moves (`pet-sign-motion.ts`).
- **Look:** Motion pets get glossy signs that swell and tilt. Classic pets get
  pixel signs that step along their own pixel grid.
- **Classic pets** have no sleeping or petted artwork. They hold their blink
  frame with slow breathing instead. The frame is recognised from the sheet
  (`classic-sleep-face.ts`); a pet without a clear blink stands still.
- **Auto-sleep** waits while an agent is working (until it has been silent for 10
  minutes) or needs the user, and while a pet is paused, hidden, dragged, or in
  another companion state.
- **Rubbing** needs a stroke there and a stroke back, so a cursor that only
  crosses the pet never counts. Moving the mouse wakes an auto-sleeping pet, so
  sleepy hearts are only seen during plugin naps.
- **Off switch:** Settings → Pets on desktop → **Cartoon effects**
  (`petFeelingsEnabled`, on by default) covers signs, auto-sleep, and hearts.
  Nothing is shown under `prefers-reduced-motion`.
- **Linux:** the X11 window shape grows to cover the signs while they show, and
  that space takes clicks until they are gone. With native Wayland dragging the pet
  receives no cursor movement, so rubbing is not detected there.

---

### Idle Pacing

An idle pet mixes its base loop, quiet variations, and tricks. The user picks how
often under Settings → Pets on desktop → **Liveliness** (`petLiveliness`, global);
the numbers live in `idlePacing` in `apps/desktop/src/pets/pet-activity-policy.ts`.

| Liveliness | Variation every | Trick every | Same trick again after |
| --- | --- | --- | --- |
| Calm | 45–110 s | 120–240 s | 300 s |
| Normal (default) | 15–30 s | 60–120 s | 180 s |
| Lively | 8–16 s | 30–60 s | 90 s |

- **Only quiet time counts, and interruptions pause it.** Dragging, clicking,
  speech, agent reactions, and walking stop the clock but never restart it, so a
  pet that is disturbed often still gets to its tricks.
- **A disturbed pet settles first:** 10 seconds before a trick, 4 seconds before a
  variation.
- **A trick is not walked away from.** Wander around holds still until it ends.
- **Breathing has its own pace.** The base loop, variations, and the sleeping loop
  ignore the user's Motion speed and run at a slightly different 0.85–1.1× of their
  authored speed on every pass (`ambientPace` in `pet-body-coordinator.ts`).
- Every trick is logged as `pet.activities play` with its origin (`automatic` or
  `user`).

### Held Poses

A state can last for minutes: a 25-minute focus block, or an agent at work. Its
pose must never repeat nonstop, so the renderer coordinator
(`pet-body-coordinator.ts`) paces every held pose the same way, whoever holds it:

1. The pose plays as soon as the state starts, for at least 3 seconds.
2. The pet settles into its base breathing loop.
3. The pose returns after a random rest: 20–45 s for `focusing`, 8–16 s for
   `processing`, `listening`, and version 1 reaction contexts.

- **Held poses play at 0.8× of their authored speed** and ignore the user's Motion
  speed.
- **`speaking` and `resting` are continuous.** They loop for as long as they last.
- **Interruptions keep the rest.** After a stroll, drag, or finite action the pet
  goes back to breathing; it does not replay the pose.
- **Agent work is one state.** On version 2 pets, going from thinking to editing to
  running keeps the current pose or rest, because all of them are `processing`.
- Classic pets are not affected: their agent reactions loop the sprite row.

---

## Official Plugin Animation Assignments

How each of the 13 official SDK4 plugins (`plugins/official/`) uses companion body presentation:

| Plugin | Bundled / Default | Current `holdState` / `perform` | Notes / Future Polish |
| --- | --- | --- | --- |
| `openpets.virtual-pet` | Bundled (off) | `holdState("resting")` on Nap; `perform("eat")` (fallback `celebrate`) on Feed; `perform("petted")` (fallback `acknowledge`) on Pet/Click; `perform("celebrate")` on Play | Aligned. Preempts host click `greet` cleanly on `pet:clicked`. |
| `openpets.focus-buddy` | Bundled (off) | `holdState("focusing")` during focus, `holdState("resting")` during break (released when paused/ended), `perform("celebrate")` on focus completion | Aligned. |
| `openpets.simple-timer` | Bundled (**on**) | `perform("celebrate")` on timer expiry | Aligned. |
| `openpets.reminders` | Bundled (**on**) | `perform("acknowledge")` when creating a reminder or clicking Done on a reminder alert | Aligned. |
| `openpets.water-reminder` | Catalog | `perform("acknowledge")` on logged drink; `perform("celebrate")` on multi-day streak extension | Aligned. |
| `openpets.launch-buddy` | Bundled (off) | `perform(config.action)` (`greet` / `acknowledge` / `celebrate` / `none`) | Aligned. |
| `openpets.anxiety-aid-tools` | Bundled (**on**) | None (`ui:session` orb overlay only) | Future option: `holdState("resting")` during active relaxation/soundscape/breathing sessions. |
| `openpets.day-routine` | Catalog | None (`pet.speak` only) | Future option: `perform("greet")` on morning check-in; `perform("acknowledge")` on evening wind-down. |
| `openpets.mood-check-in` | Catalog | None (`pet.speak` only) | Future option: `perform("acknowledge")` after logging a check-in. |
| `openpets.fortune-cookie` | Bundled (off) | None (`pet.speak` only) | Future option: `perform("acknowledge")` or `celebrate` when opening a fortune. |
| `openpets.magic-8-ball` | Catalog | None (`pet.speak` only) | Future option: `perform("acknowledge")` when revealing an answer. |
| `openpets.calendar-airmail` | Catalog | None (courier delivery overlay) | Courier owns its own animation; companion stays calm. |
| `openpets.system-resources` | Bundled (off) | None (pinned HUD + alert speech) | Intentionally neutral per [Official plugins](/official-plugins) (high CPU is not the pet's emotional state). |

---

## Playback Arbitration, Priority & Timing

Body presentation is coordinated across three clear owners:

1. **Semantic arbitration (`apps/desktop/src/companion-presentation.ts`)** — per-carrier state claims and finite action queue:
   - Host state claims (`holdHostState`, e.g. Pet Assistant / Voice) always beat plugin state claims (`holdState`) and cancel any active finite action.
   - Among claims of the same tier, the most recent claim wins; releasing it restores the previous surviving claim.
   - Finite actions (`perform`) run one at a time in FIFO order, respect `expiresAt` (default 30 s, max 120 s) and a 20 s execution watchdog, and are rejected as `unsupported` if the committed appearance lacks the action.
   - A `preemptible: true` host fallback action (such as default click `greet`) yields immediately when a higher-intent action arrives, preventing stacked animations on a single click.
   - Dragging or a user-triggered activity sets the engine `blocked`, cancelling active actions and holding queued ones until unblocked.
2. **Ambient scheduler (`apps/desktop/src/pet-activity-service.ts`, `pet-activity-policy.ts`)** — one shared timer (`250 ms` tick) per desktop process:
   - Automatic tricks (`activities`): paced by Liveliness over accumulated quiet time (see *Idle pacing*), with a per-activity cooldown, non-repeating back-to-back, default-on for newly installed pets (respecting explicit toggles including `[]`), cancelled immediately by any semantic state/action, drag, movement, speech, or interaction.
   - Quiet idle variations (`bindings.idle[1..]`): independent offers on their own Liveliness pace, admitted only while purely idle.
3. **Renderer body coordinator (`apps/desktop/src/pet-body-coordinator.cjs`)** — executes clips and enforces visual precedence:
   1. `suspended` / `paused` / `prefers-reduced-motion` (still-frame mode; suppresses decorative intros/outros and finite events/activities).
   2. Direct manipulation (`drag` → `bindings.held`, or directional movement if `held` is absent) — interrupts immediately once drag exceeds 4 px.
   3. Plugin legacy sprite override / Classic activity overlay.
   4. Active finite playback (`fetch`, `semanticAction`, legacy `event`, or Motion `activity`).
   5. Continuous `movement` (`run-left` / `run-right`).
   6. Active one-pass `idle` variation (returns to base `idle` after one pass).
   7. Winning semantic context (`semanticState` → `bindings.states[state]`, or legacy coding reaction context → `idle` fallback), alternating with breathing as described in *Held Poses*.
   - **End of a turn:** agents announce how a turn ended (`success`, `error`, `celebrating`) and never `idle`, so `companion-presentation-bridge.ts` returns the reaction context to `idle` before that closing reaction plays.
   - **Usage badges:** when a pet earns one, `src/usage/usage-service.ts` shows a speech bubble with the `celebrating` reaction on that pet, or on the main pet when no single pet earned it. A "Together" badge adds a burst of hearts.
   - **Wake-up rule:** Leaving `semantic:resting` for `idle` plays the resting animation's `outro` once when available; direct gestures and incoming actions preempt it immediately.

---

## Remaining Alignment & Future Polish Backlog

Tracked here so future polish stays coordinated across desktop host, official plugins, and pet packages:

1. **Quiet hours** — let pets rest late at night, not only after 10 idle minutes.
2. **More signs (`v5-later.md`)** — hearts after Fetch, and signs for moods beyond sleep, love, and "needs you".
3. **Brief `speaking` pulse on non-TTS text bubbles** — play a short `speaking` motion when a speech bubble opens on an idle pet without TTS audio.
4. **Optional `resting` in `openpets.anxiety-aid-tools`** and light `acknowledge`/`greet` in remaining catalog plugins (`day-routine`, `mood-check-in`, `fortune-cookie`, `magic-8-ball`).
5. **Offstage walk-in / walk-out presence (`v5-later.md`)** — `entering` / `onstage` / `leaving` / `offstage` carrier presence primitive using `movement.left`/`right` to power both summon/dismiss shortcuts and scheduled automations.
6. **Raincoat walk turns** — `amber-left`/`amber-right` have no `intro` or `outro`, so strolls and fetch chases still snap between facing you and walking. Needs new walk turn clips.

---

## Maintainer Checklist

Update this document in the same change whenever you:

- Add, rename, or remove a semantic state, action, or host interaction binding in `packages/pet-format` or `packages/sdk`.
- Add or change `holdState`, `holdHostState`, or `perform` usage in the desktop host or any official plugin.
- Change idle variation timing, activity default-enabled behavior, roaming cadence, or drag/click gesture thresholds.
- Add host-rendered semantic visual effects (`Zzz`, hearts, etc.) or offstage walk-in/walk-out presence transitions.
- Update `hoodie-cat-motion` clip inventory or unbound clips.
