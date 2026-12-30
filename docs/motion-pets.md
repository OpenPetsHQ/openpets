---
description: Motion pet format implementation direction, ownership boundaries, and acceptance evidence.
---

# Motion pets

## Implementation status

This document records the agreed direction and current implementation boundary.
The desktop slice has passed focused and integrated checks, including genuine
Blue Hoodie / Amber Raincoat ZIP import, playback, switching, finite activity
completion and cancellation, reduced motion and restart persistence on macOS.
Earlier checks also covered replacement and removal. This is not release approval
or a claim of established performance budgets, hitch-free visual gait acceptance,
or Windows/Linux verification. The former WebP
preview is replaced by normal package import, described in [Pets](/pets). For
which host features and plugins currently trigger each Motion binding at
runtime, see [Pet Animations & Runtime Assignments](/pet-animations).

## Current contract owners

`packages/pet-format/src/motion.ts` defines named clips, loop/finite animations,
optional introduction/ending clips, weighted semantic variants and logical
geometry. `package.ts` validates versioned `format: "motion"` metadata before the
Classic atlas parser. Missing contexts resolve to neutral; missing events leave
the current body unchanged without suppressing speech.

### Companion semantic bindings

The shared package contract accepts Motion v2 alongside published v1.
Desktop SDK4 execution and carrier integration passed the Pass 2 gate; new play
features still require their own runtime acceptance.

Version 2 retains required `idle` and directional `movement` bindings. Optional
`states` use `idle`, `listening`, `processing`, `speaking`, `resting` or `focusing`
and reference loop animations. Optional `actions` use `greet`, `acknowledge`,
`celebrate`, `error`, `eat`, `petted` or a validated `pet:<packageId>:<localId>` identity
and reference one-shot animations. `eat` and `petted` are the shared care
actions (used by the Virtual Pet plugin — see [Official plugins](/official-plugins)),
and `error` is a brief finite setback/failure reaction (never a persistent sad
state); shared behaviours use these standard names rather than per-pet tricks
so plugins and the host can find them on any pet.

Version 2 also accepts an optional `held` binding: one loop animation shown
while the user drags the pet. It is host-owned like fetch, not a
plugin-claimable state, and it is direction-agnostic, so swinging the pet left
and right keeps one continuous loop. Without it, dragging shows directional
movement as before. Like every binding, each outfit declares its own. Variants retain existing weighting and clip validation.
Each outfit supplies its own complete bindings. Version 2 rejects the old
`contexts` and `events` fields; it does not accept inactive legacy authoring.

`packages/pet-format/src/companion.ts` resolves representations and capability
snapshots for the committed package/outfit and owner-supplied revision:

- V1 exposes idle/movement, exact-outfit activities, and its authored finite
  waving/success/error/celebrating events as greet/acknowledge/error/celebrate. Coding
  contexts are not reinterpreted as listening, speaking or other new states.
- V2 exposes its explicit states/actions and exact-outfit activities; explicit
  actions take precedence over an activity with the same qualified identity.
- Classic exposes baseline idle/movement and exact-outfit finite activities,
  without inventing optional semantic artwork.

Missing state artwork does not forbid truthful state ownership; it only means
there is no declared representation for that state. Capability discovery is not
a promise that a future invocation still has the same committed appearance.
Movement alone never implies fetch support. Motion v2 now accepts an optional,
complete `bindings.fetch` declaration for the host's user-started game:

- `pickup` and `release` reference one-shot animations.
- `carryLeft` and `carryRight` reference looping animations with actual carrying
  artwork, not ordinary walking used as a substitute.
- `ball.file` references a static package image; `width` and `height` must match
  its decoded dimensions. `ball.pickup` and `ball.release` are `{ x, y }` contact
  points in the package canvas, transformed through the committed layout.

Fetch walks (chase and carry) play their `intro`, a planned number of whole
loops, then their `outro`. The window glides only during the walking part: it
waits through roughly the first 40% of the intro and stops about 40% before the
end of the outro (`pet-walk.ts`). Strolls (`movement.left`/`right`) follow the
same plan. Author the turn at the standing end of
those clips. The pet holds each stage's last frame until the next stage starts,
so matching poses join without a flash of idle.

Every outfit declares its own complete set. The resolver does not inherit fetch
from another outfit, reinterpret v1 events or replace unsupported Classic art.
Ball bytes participate in immutable snapshot identity and authorized delivery
alongside clips. This internal host capability adds no plugin SDK namespace.

For artwork that includes the ball throughout pickup, carrying and release,
the host ball is hidden before pickup's first frame and stays hidden until the
release artwork has finished and been replaced. Authors must align the contact
points with that handoff to avoid duplicated or jumping balls. The game runtime
and its native interaction remain Pass 3 acceptance work.

`node/package-validation.ts` checks exact declared clip inventory, safe regular
files, animated WebP geometry, alpha, native frame durations and full decoding.
Verified timing comes from the image rather than duplicated author metadata.
Byte ceilings are 1 GiB per clip and 1 GiB of clip assets per package. Shared ZIP,
extracted-total and individual-file ceilings are also 1 GiB. A Motion package
can declare up to 128 clips across all outfits and decode up to 40 million
pixels per clip. These ceilings bound package validation. Measure startup and
playback on the intended platforms separately.

The accepted encoded-clip ceiling lives in the browser-safe Motion contract and
is shared by package validation, authorized snapshot byte delivery and renderer
playback. The renderer's 48 MiB encoded LRU cache is a separate retention budget:
larger valid clips play without entering that cache.

The body coordinator explicitly identifies completed loop restarts. The Motion
player retains that loop's decoder only while the committed appearance, clip,
verified metadata and URL still match. Frames are still decoded at authored
timing and closed after drawing; finite actions do not use this restart path.
Replacement, static/reduced-motion presentation and disposal retain their
decoder cleanup boundaries. This avoids per-cycle decoder reconstruction without
adding a decoded-frame cache or changing artwork speed. Resource targets still
require measured runtime evidence.

Frame timing is the verified native duration divided by the clip's authored
`playbackRate` and the user's global Motion speed preference (see
[Motion speed](/pets#motion-speed)). Breathing, sleeping and held poses carry their
own pace instead of that preference. The player owns that multiplication, so
loop scheduling, `remaining()` and the coordinator's outro-fits-deadline check
all use the same effective rate.

Motion presentation fits the complete foot-anchored canvas and nominal hitbox
inside the existing carrier with symmetric hit padding, accounting for HUD lift
and horizontal flipping. The canvas is fitted to the carrier envelope first and
the foot anchor is then positioned within that fitted canvas, so transparent
canvas space below the anchor does not shrink the character. The feet then rise
to the line where a Classic pet's feet stand, so both kinds rest level under
gravity; a pet that fills the carrier rises only as far as there is room. Initial
presentation and later scale overrides share one pure layout calculation; native
input geometry follows the same committed result. Fitting changes logical
display scale, not source pixels or authored clip timing. Requested scales that
would clip are capped without a minimum-scale floor or reference-art exception.

`node/archive.ts` inspects a bounded root or single-wrapper manifest to choose
the format, then applies format-specific extraction paths. Existing Classic
callers keep their format-specific extraction behavior.

The accepted wardrobe slice adds optional complete per-outfit bindings. Shared
validation, integrated desktop checks and live macOS synthetic-fixture checks
cover switching, failure retention, explicit retry, independent windows sharing
assets, scheduled-to-manual promotion, cleanup and preference persistence.
That earlier synthetic evidence establishes contract behavior, not artwork
quality. The genuine two-outfit reference is described under delivery below.
Finite idle activities have passed integrated checks and live macOS
synthetic-contract verification, including interruption, exact-outfit availability,
automatic opportunities, first-frame history and restart/cleanup. This does not
establish genuine activity artwork quality or production readiness. Gaze remains
unsupported. Control Center's pet cards show a static neutral frame; the pet
detail page plays the real clips (see [Pet detail page](/pets#pet-detail-page)). See [Wardrobe](/wardrobe#motion-wardrobes) for appearance commitment,
failure/retry and the shared preference/schedule contract.

Motion activity representations reference finite named animations for an exact
outfit, with duration validated from all verified phases and authored clip rates.
The existing host service remains the only timed quiet-opportunity owner; the
renderer coordinator admits playback and reports first-frame start and terminal
results separately from body/appearance results. See [Idle Activities](/pets#idle-activities)
for the shared behavior and current verification boundary.

## Reduced-motion integration

Reduced-motion support has passed integrated checks and live macOS media-emulation
verification, separately from manual pause and visibility suspension. The pet
renderer observes the OS media preference and
applies it locally, without saving or echoing it through body intent. A focused
epoch-validated report informs the host's window-local activity admission;
unknown or reduced preference blocks optional native activities in both formats.

Motion uses an explicit still-frame mode rather than treating reduction as
pause. It presents the selected body clip's first frame for current context,
direction and outfit feedback, without decorative introduction/ending phases or
a continuing decode timer. Finite events are suppressed and settled, not queued
for replay. Manual pause remains independently effective, and suspended windows
still do no unnecessary decoding.

Desktop body suspension follows logical host visibility and system power state,
not renderer document visibility. Host show/hide operations publish successful
transitions explicitly; native events are reconciled against actual window
state because macOS occlusion notifications are not equivalent to hiding.
The active Wayland layer surface remains animated even though its offscreen
renderer document is hidden. Interrupted events are discarded on suspension;
resume resolves the latest context.

Snapshot ownership ends on destruction of the captured WebContents, independent
of BrowserWindow `closed` listener ordering. Body-bridge teardown also uses that
captured reference rather than accessing a destroyed window's native getters.
Closing one renderer releases both its committed and pending snapshots while
preserving any snapshot still owned by another live renderer.

## Measured reference profile and remaining performance gate

The November 2026 macOS observations used an Apple M4 Mac mini (10 cores,
16 GiB RAM), macOS 26.6.2 and Electron 42.0.0 with eleven enabled plugins.
The measured runtime was commit `731066f`; Control Center remained open.
It used the earlier single-outfit 534×615 reference, not the final two-outfit
600×641 package described below; these measurements do not establish the new
package's resource profile.
Each resource scenario had a three-second warmup and eight samples two seconds
apart. No repeated full-canvas pixel probes or paused debugger measurements ran
during these resource windows. These are short observations, not sustained
performance certification.

| Scenario | Median reported renderer CPU | Median renderer RSS |
| --- | --- | --- |
| One previously exercised Motion renderer | 1.12% | 611 MiB |
| Three fresh visible reference-art renderers | 0.99–1.08% each | 251–275 MiB each |
| The same reference clone after hiding | 0.06%, versus 1.06% visible | Not used as a memory budget |

CPU percentages are Electron's reported process values, not a normalized
whole-machine capacity claim. With three visible reference windows, median
whole-app reported CPU was 6.72%; summed process RSS was about 1.94 GiB,
including plugins, Control Center, GPU and a hidden primary renderer. Summed
RSS is not unique physical RAM. A warmed Classic comparison reported 0.14%
renderer CPU, but that renderer had previously played Motion, so its retained
memory is **not** a cold Classic baseline. The third reference-art window used
a clearly labelled byte-identical performance clone, not a new outfit.

Non-pausing main-process observers also measured normal public lease request
start to the matching renderer first-frame `started` acknowledgement:

| Asset state | Three samples | Median |
| --- | --- | --- |
| No retained Motion snapshot | 3365, 3253, 3205 ms | 3253 ms |
| Existing snapshot retained by a pinned reference window | 100, 85, 98 ms | 98 ms |

Both cases created fresh renderer processes with warmed OS file caches. The
first case includes the path that prepares a new immutable snapshot; the
measurement does not attribute all elapsed time to validation. This is a
renderer acknowledgement proxy, **not native first-visible-frame latency**,
cold-disk timing or input-to-visible drag latency.

These results establish a reproducible comparison profile, not accepted product
budgets. Memory high-water behavior, sustained CPU/battery cost, native visible
and input latency, and non-macOS measurements remain open before production
readiness can be claimed. Any regression threshold should be agreed against this
same workload rather than treating the package safety ceilings as performance
budgets. The later two-outfit artwork is genuine, but it has not been through
this resource-measurement workload.

## Product and format decisions

Motion and Classic describe artwork formats, not separate pet systems. Both
must use existing desktop installation, preferences, wardrobe, activities,
semantic plugin operations and window lifecycles. Classic support remains
necessary for published pet packages.

The Motion format should support a living companion without forcing every
author to supply the same nine animations:

- Named clips and semantic bindings allow several authored representations of
  the same reaction. Missing optional artwork uses an explicit fallback, not
  invented capability claims.
- Neutral behavior can have several variants. The first `bindings.idle`
  entry is the repeating quiet base animation; additional entries are quiet
  variations selected on the host's [idle pacing](/pet-animations#idle-pacing) (without repeating
  the same alternate back-to-back), played once and then returned to the base
  animation rather than looping indefinitely or competing with attention-seeking
  tricks.
- An action can have an introduction, a repeating middle and an ending, so
  entering sleep does not repeat every time the sleeping loop repeats.
- Source frame durations and an authored pace belong to each clip. The preview's
  global 1.5× multiplier is not the production timing contract.
- Logical geometry and stable anchors keep animations and outfits grounded in
  the same place. The format cannot repair mismatched artwork or create smooth
  transitions between incompatible poses.
- Outfits are coherent, initially baked-in artwork sets. Activities retain
  logical identity across outfits, but play only when matching artwork exists
  for the actually rendered outfit.
- Finite playback reports completion and cancellation explicitly. An event
  returns to the current context, not a captured idle state.
- Capability presentation reflects validated available artwork. Motion alone
  does not imply gaze, expressions, activities or multiple outfits.

The host owns selection, priority, cooldowns and interruption policy. Packages
contain data and local artwork, not executable scripts or generation-service
dependencies. Direct manipulation must not wait for decorative transitions.
Existing plugin sprite overrides retain explicit ownership and cleanup.

New SDK operations, personality simulations, needs meters, pet-to-pet behavior,
Studio generation and public distribution are outside this implementation.

## Delivery and acceptance

The first usable pass is a normally installable and selectable Motion pet, not
an environment-variable replacement for the built-in Classic pet. It must use
the existing staged installation transaction and preserve the previous usable
installation and preferences after a failed replacement.

Semantic intent must remain independent of bubble lifetime and Classic atlas
timing. Asset access must also remain coherent across replacement: a renderer
must not combine clips from different package revisions.

The original local Hoodie Cat prototype has one genuine outfit. Its
`pack/motion.json` selects a 21-frame right-facing run; older processing reports
describe an earlier eight-frame version. That prototype directory occupies about
96 MiB; it is not the current package manifest or a shipping-size budget.

The two-outfit reference artwork now includes the original Blue Hoodie and a
genuine Amber Raincoat, with two additional quiet idle choices, three event
alternates and three finite activities per appearance. All 25 planned new videos
were generated without retries for $2.760. Native frames and timing are retained;
the selected raincoat directional gaits each use 19 frames at native pace.
The final assembly uses a shared 600×641 canvas and foot anchor `[320,617]`.
Original clips receive transparent padding, not resizing; their authored 1.5×
pace remains, while new clips use 1×. Container-level remuxing retains the
original compressed artwork without lossless re-encoding inflation; every base
frame's translated alpha and visible RGB are checked after composited decoding.
Each six-second activity is partitioned
into contiguous finite phases to respect the per-clip decoded-pixel ceiling,
without dropping or duplicating frames.

The 50-clip package passed exact inventory and full asset decoding validation.
Its ZIP is 102,347,197 bytes (97.61 MiB), above the former 50 MiB target; the shared
desktop ZIP and extracted-total limits are now 1 GiB, including individual files,
Motion clips and aggregate clip bytes. Decoded-pixel and clip-count guards remain.
Independent extraction of the actual ZIP under the earlier 128 MiB shared limit,
exact package validation and full decoding passed for all 50 clips; all six
activity representations retain 144 frames and 6,000 ms.

The same ZIP was imported once into the isolated macOS capture profile. Both
genuine outfits rendered advancing frames; all six activity representations
completed and cancelled with context restoration. CDP pointer input established
drag/reversal/release behavior, including actual window movement, but is not
native OS input or latency certification. Amber media-emulated reduced motion
cancelled activity, kept a still frame, blocked optional activity admission and
resumed animation afterward. A controlled restart retained the Amber choice and
preferences, with no active activity and advancing frames after readiness.

Two one-off verification races were retained as evidence: initial Control Center
loading and post-restart pet-target loading. An animated-edge pointer sample was
replaced with a measured stable opaque interior point before confirming drag.
These are not claims that a failed gesture proved a product defect. The new quiet
idle clips passed offline decoding, but every quiet variant has not been observed
through the natural runtime cadence. Static contact-sheet review does not establish
hitch-free playback, pixel-identical return poses or production resource budgets.
Duplicate files must not be presented as new content.

Acceptance needs focused behavior tests plus real Electron import, selection,
playback, interruption, replacement, restart and cleanup evidence. Measure
resource use and interaction timing separately from visual quality. macOS
evidence does not establish Windows or Linux behavior.

Motion packages must not enter `catalog.v3.json` because pre-v5 clients reject
them; instead, v5+ desktop clients read the versioned Motion catalog boundary at
`https://openpets.dev/pets/motion/catalog.v1.json` (see [Catalogs](/catalog#motion-pet-catalog-v1-contract) and [Motion Rarity & Unlocks](/motion-rarity)).
After publishing one, run `bun run insights:sync` in `web/`, so that Studio accepts its hearts and ratings.

## Authoring Motion v2 pets

The bundled reference package is `apps/desktop/assets/built-in-pet/pet.json`
(`hoodie-cat-motion`, 82 clips across **Blue Hoodie** and **Amber Raincoat**).
Both outfits populate the full Motion v2 surface below.

### Motion v2 binding names

Each outfit (the default `bindings` and every entry in `wardrobe.outfits[].bindings`)
declares its own complete bindings. Clip and animation IDs are author-chosen
(`^[a-z0-9][a-z0-9_-]{0,63}$`, files under `clips/<name>.webp`); only the
binding keys below are semantic contracts (`packages/pet-format/src/motion.ts`
and `packages/sdk/src/companion.ts`):

| Binding | Playback | Required | Purpose & UI label |
| --- | --- | --- | --- |
| `bindings.idle[]` | `loop` | Yes | First entry is the quiet base loop; extra entries are quiet variants played occasionally. |
| `bindings.movement.left`, `.right` | `loop` | Yes | Directional walking/running (`intro`/`outro` optional). |
| `bindings.states.listening` | `loop` | No | Voice/input listening ("Listening"). |
| `bindings.states.processing` | `loop` | No | Thinking or working ("Thinking"). |
| `bindings.states.focusing` | `loop` | No | Focus session ("Focusing"). |
| `bindings.states.speaking` | `loop` | No | Speaking out loud ("Speaking"). |
| `bindings.states.resting` | `loop` | No | Sleeping/resting; typically `intro` + `loop` + `outro` ("Resting"). |
| `bindings.actions.greet[]` | `once` | No | Clicking the pet or greeting ("Greet"). |
| `bindings.actions.acknowledge[]` | `once` | No | Task completed / positive acknowledgement ("Got it"). |
| `bindings.actions.celebrate[]` | `once` | No | Celebration ("Celebrate"). |
| `bindings.actions.error[]` | `once` | No | Brief setback/failure reaction ("Oops"). |
| `bindings.actions.eat[]` | `once` | No | Care feeding reaction ("Eat"). |
| `bindings.actions.petted[]` | `once` | No | Care petting reaction ("Petted"). |
| `bindings.actions["pet:<id>:<localId>"][]` | `once` | No | Package-specific action identity (takes precedence over a matching activity). |
| `bindings.held` | `loop` | No | Host-owned dangling loop while the user drags the pet ("Held"). |
| `bindings.fetch` | mixed | No | Host-owned fetch set: `pickup` (`once`), `carryLeft`/`carryRight` (`loop`), `release` (`once`), plus static `ball` (`file`, `width`, `height`, `pickup`/`release` coordinates). |
| `activities[]` | `once` | No | Up to 16 idle tricks (1–12 s total across `intro`/`clip`/`outro`), each mapped per outfit via `outfitId` + `outfitVariants[]` (e.g. `stretch`, `groom`, `lookaround`). |

Key package limits enforced by `packages/pet-format/src/package.ts` and
`node/package-validation.ts`:

- Up to **128 clips** and **128 animations** across all outfits (packages with
  more than 64 clips require a desktop build that supports the 128-clip limit).
- Canvas `geometry.width` and `geometry.height` in `1..1280`, with
  `pixelsPerUnit` in `0.01..8` and `footAnchor` inside the canvas.
- Each clip has `2..240` frames, `width × height × frames ≤ 40,000,000` decoded
  pixels, verified duration `≤ 300 s`, and optional `playbackRate` in `0.1..4`.
- Files on disk must match the declared inventory exactly (`pet.json`,
  `clips/*.webp`, optional `thumbnail.webp`, and any declared `fetch.ball.file`).

### Generating clips from video (Hoodie Cat workflow)

1. Use the outfit's registered character reference on a 16:9 green canvas.
   To recreate the framing, place the 600×641 idle frame at `[320, 9]` on a
   1280×720 green canvas. The original Blue Hoodie reference is 1920×1080
   with the same framing. Generate at 720p with APIMart's
   `gemini-omni-1.2-flash-ext`.
   For a one-shot action, use the reference as both the first and last frame
   and describe a return to the same standing pose. For resting, request the
   lie-down, breathing, and wake-up in one six-second take.
   For a quiet idle variant, describe one clear movement second by second,
   ending in the neutral pose. "Gentle breathing" only repeats the base loop,
   while asking for a "bounce" made the cat jump off the ground.
2. Extract the native frames with [sprite-gen's video pipeline](https://github.com/aldegad/sprite-gen/blob/main/docs/video-pipeline.md).
   Use `sprite-gen video-frames --clip <video> --out-dir <frames> --key green
   --spill auto --reference <canvas> --source-manifest <json>`. Crop the keyed
   frames to `[320, 9, 920, 650]` in source coordinates. Check the entire
   silhouette stays in view and preserves the common 600×641 canvas and foot
   anchor `[320, 617]`. Review transitions against idle and across the loop seam.
   Look at every frame for drawn effects, such as motion lines or puffs of breath.
   Four lie-down frames needed a vertical correction of 2–6 pixels to keep
   the paw inside the canvas.
3. Encode with `img2webp -loop 0 -lossy -q 85 -m 4` (WebP retains lossless
   alpha while keeping 24 fps clips around 1–2.5 MiB instead of 5–14 MiB).
   Round the cumulative
   frame timestamps to milliseconds to preserve the 24 fps source rate.
   Split resting at matching poses and bind it as an intro, loop, and outro.
   The sleeping loop's normal return to idle plays the outro; incoming actions
   and direct gestures can preempt it. Bind eating and petting as one-shots,
   and the dangling pose as the host-owned `bindings.held` loop. Validate the
   exact package inventory and decode every clip before installing.

#### Walks

Walks need the most care: the window glides while the clip plays, so a pause, an
extra stride or a jump is easy to see. This applies to `movement` and to the
fetch carries.

Ask for the turn, the walk and the turn back in one take per direction, so all
three share the same gait. Use the standing reference as the first and last
frame. A starting prompt:

> The character starts facing the viewer in the exact pose of the reference.
> It turns to the LEFT side of the image right away, without waiting first, and
> takes its first step while turning. It then walks in place at one steady pace
> in clean side view for at least four full strides, legs clearly alternating
> and feet on the same ground line. It slows down, turns back to the viewer and
> ends in the exact starting pose. The camera and the character's position in
> the frame never move. Plain green background, no shadow, no motion lines.

Use the same wording with RIGHT for the other direction. For a carry, add that
the ball stays in the mouth from the first to the last frame.

Cut the take into three clips:

- **Loop:** exactly one stride, or a whole number of strides. Its last frame is
  one normal step before its first frame, not a copy of it.
- **Turn (`intro`):** at most one or two still frames at the start. End it one
  step before the loop's first frame, the **first** time the walk reaches that
  pose. Playing on for another stride only makes the pet slow to leave.
- **Turn back (`outro`):** start it one step after the loop's last frame, and
  end in the idle pose.
- **Both directions:** give the turns about the same length. The feet should be
  moving by about 40% of the turn, when the window starts to glide.

Then check the package from `apps/desktop`:

```sh
node scripts/motion-walks.mjs check assets/built-in-pet
```

It reports long still starts, turns that overrun into the loop, jumps where clips
meet, broken steps inside a turn, and uneven left and right turns. These are hints based on how much the
picture changes, so look at the frames before deciding.

Most of these need no new video. Keep only the good frames, in any order:

```sh
node scripts/motion-walks.mjs cut assets/built-in-pet running-left-enter 0-1,10-46
```

Ranges can run backwards (`17-0`) and borrow frames from another clip
(`running-right-enter:25-10`). A good turn played backwards is a good turn back,
which is how the right walk's `outro` and the Raincoat's carry `outro`s are made.
To add a clip, copy an existing file, declare it in `pet.json`, then cut it.

The tool moves encoded frames as they are and updates the frame count in
`pet.json`. It writes nothing if any kept frame would look different. Do not
re-encode clips or rebuild them with `webpmux`, which shrinks the canvas.

#### Runtime and outfit notes

Runtime snapshots of already-installed Motion packages hard-link clip and ball
assets into the per-session snapshot directory (falling back to copy when
hard-linking is unavailable) and validate container headers, dimensions, alpha,
frame count, and frame timings without re-decoding every pixel on cold startup;
full pixel decoding remains enforced at install and import time.

Both outfits use this workflow for eating, petting, held, resting, and speaking.
The held loops and the Raincoat breathing loop play a short sequence forward
and backward to avoid a visible jump at the seam. The Raincoat nap adjusts
framing during the lie-down and stretch so the tail stays inside the canvas.

For Raincoat fetch, use registered references with the red ball beside the cat
or in its mouth. Review each handoff against the keyed frames. In the bundled
clips the pickup begins and the release ends with the same 62×62 ball used by
the host. Each outfit declares its measured pickup and release points. The
Raincoat's rightward carry mirrors its leftward gait, with a matching turn-in
clip for each direction.
