---
description: Care plan for OpenPets v5 — the rebuilt Virtual Pet plugin, its bond model, host primitives, Motion animation vocabulary, and phased delivery.
---

# Care

> **Status: Phases 0–5 runtime implemented.** The Virtual Pet plugin includes the
> pantry, strokes, fetch rewards, naps, reunions, personality-driven feedback,
> companion journals, the ten-heart bandana, and water and focus-session links.
> Both Hoodie Cat outfits include eating, petting, dangling while dragged,
> a three-part nap, a speaking loop, and fetch. New copy is English-only.

## Vision

**Your pet slowly gets to know you. It is never a chore.**

People bond with a character that knows them, not with bars going up and down.
Care should be easy to start, deep to master, and never guilt-inducing. Turn it
on and the pet starts remembering things: what you feed it, where it likes to be
petted, how long you have been together. Turn it off and the pet is exactly as
lively as before.

It stays inside v5's rules (`docs/v5.md`):

- Care is an **optional plugin**, bundled but off by default. A pet without care
  is still lively.
- Pets are **quiet by default**. Turning care on never makes the pet demanding.
- Animation bindings are **creator-owned**. Care uses what a pet declares and
  never fakes missing artwork.

### Where we start from

The Virtual Pet plugin v2.0.0 today:

- four global bars (food, energy, play, bond) that decay linearly;
- four +25 actions that all play `celebrate` or `acknowledge`;
- four random lines per action;
- a level that unlocks nothing;
- clicking the pet raises bond without limit;
- a nap already owns the `resting` state, and nudges are opt-in.

It is a stat toy. The rebuild turns it into a relationship.

## Design principles

- **Easy to learn, deep to master.** Anyone can feed the pet. Enthusiasts find
  hidden preferences, sweet spots, and tricks.
- **Every input gets felt feedback**: anticipation, action, reaction,
  afterglow. Never just "a number went up".
- **Respect the player's time.** Coming back after a long absence is a joyful
  reunion, never a punishment.
- **Surprise and discovery**: hidden reactions, rare moments, screenshot-worthy
  beats.
- **Progression with meaning.** Every milestone unlocks something visible.
- **Works for every pet.** Feel comes from things the host can do with any pet.
  Richer artwork is used when a pet declares it, never faked.

## The experience

### The daily loop (about 30 seconds, never required)

1. You come back to your desk and the pet greets you. The longer you were away,
   the bigger the greeting.
2. Sometimes it looks hungry or sleepy. Choose **Open pantry** from the
   right-click Virtual Pet menu and pick a treat, or tuck it in for a nap.
3. You stroke it with the cursor. Over time you find its sweet spot.
4. You earn a little bond a day. A heart fills with a burst, a sound sting, and
   a glow, and something new unlocks.

### Over weeks

It learns its favourite food, its voice gets warmer, it leaves small gifts, it
brings up memories ("our first nap was 23 days ago"), and a journal in Control
Center fills with polaroids of these moments. At 10 hearts it earns its first
accessory. That is the collector's endgame, and nothing in it can be lost.

## Bond: hearts per companion

- Bond is **hearts per companion**, 10 max. It replaces bond % and the level.
- **Hearts never decrease.** Bond is earned for good.
- **Pacing target:** about 6–8 weeks of casual daily care (a few interactions a
  day) to reach 10 hearts. The first heart comes on day one; later ones are
  slower. Tune against this target with the scoring tests, not by feel.

### Quality, not quantity

Bond progress comes from a small, pure scoring function:

- a **daily cap** on bond progress per companion;
- a **variety bonus** for different actions in one day;
- a **new-day bonus** for showing up on a different calendar day (not
  consecutive days: there is no streak to break);
- **repeats earn nothing**: the same action spammed, or repeated clicking, counts
  once per window.
- Clock and timezone changes keep the most recent scoring window intact.

Because it is deterministic, tests can simulate "casual user", "spammer", and
"weekly visitor" patterns and assert the pacing target.

### The heart ladder

Each milestone plays a short scene (speech, a declared action if the pet has
one, a heart burst) and unlocks something lasting.

| Hearts | Unlock |
| --- | --- |
| 1 | First "thank you" line; the journal opens. |
| 2 | Greets you with a hop and a heart when you return to the computer. |
| 4 | Favourite food revealed if not yet discovered; new voice stage (playful). |
| 6 | Brings small **gifts**: a pantry treat or a journal sticker, at most once a day. |
| 8 | **Shares memories** from the journal ("Remember our first nap?"). |
| 10 | Special scene and a universal **accessory** (for example a bandana). |

Wardrobe outfits are creator-owned per pet, so a heart reward cannot be an
outfit for every pet. Accessories are drawn by the host as overlays and work on
every pet. A pet that ships a matching outfit may use it instead.

Following the cursor is an **opt-in behaviour toggle**, not a heart unlock: it
takes over movement, which the user should choose explicitly.

## Needs: behaviour, not punishment

- **Two needs: food and energy.** "Fun" is gone; play feeds bond directly, so a
  third bar only duplicated it.
- **Needs are shared across all companions.** Hearts stay per companion. Three
  pets on screen must not mean three times the chores.
- **Needs never fail.** They are a reason to interact and a source of behaviour
  variety, not stakes. They bottom out at a soft floor ("a bit peckish"), never
  "starving". No death, no sickness, no loss while away.
- **Raw numbers are hidden by default.** The existing stats HUD stays as an
  opt-in for people who like numbers.
- The status action describes the pet’s mood and opt-in reminders use the same
  need levels. Ambient glances, yawns, and slower roaming are design ideas.
- Needs are stored as **timestamps**, with decay computed on read during
  active use. Care carries the last active levels through lock, idle, system
  sleep, and app restart.

## The reunion

The most important emotional beat in the system. On wake from sleep or screen
unlock, care measures the absence and picks a tier:

| Away | Reunion |
| --- | --- |
| a few hours | At two hearts, a greet, hop, heart burst, and welcome line. |
| about a day | `celebrate`, a hop, a heart burst, a "missed you" line |
| a week or more | The pet runs toward the cursor on its current display, then celebrates. If movement is unavailable, it greets from where it is. |

Reunions are always positive. A long absence earns a warmer welcome, never a
sadder pet.

## Interactions

| Interaction | How it feels |
| --- | --- |
| **Feed** | Choose **Open pantry** from the Virtual Pet menu and select a cookie, berry, or earned gift treat. The pet leans toward the falling treat, which shrinks in bites. It shakes off the crumbs and plays `eat` or `acknowledge` if available. A favourite adds hearts. A full pet declines and leaves the treat in stock. |
| **Pet** | Stroke the pet by moving the cursor back and forth over its body. Hearts float from the stroke and it plays `petted` or squashes. Each companion has a hidden sweet spot that adds a second burst. The Virtual Pet menu also offers **Pet**. |
| **Play** | The host's built-in fetch game. Care counts a finished game as play and reacts afterwards; it does not run its own ball. |
| **Nap** | Tuck the pet in: `resting` with its lie-down intro, a "z z" overlay, a slight dim, and the wake-up stretch ending. Builds on the existing nap that owns `resting`. |

The pantry marks a favourite when the pet first eats it or reaches four
hearts. At six hearts, the first care action that earns bond points can stock
one gift treat per local day. The shared pantry holds up to seven gifts.
Cuddly companions give a stronger heart reaction. An independent companion may
hop in place after repeated strokes away from its sweet spot.

## How care animates any pet

Care never adds frames to a pet. Its whole toolbox is:

1. **The pet's own animations**: idle, movement, and the states and actions it
   declares (see the vocabulary below).
2. **Whole-sprite transforms** the host applies to any pet: hop, squash,
   wiggle, lean, dim, facing flip. Motion, not new art.
3. **Overlays around the pet**: treat, crumbs, hearts, "z z", accessories.
4. **Speech, sound, and timing.**

Every interaction has a declared-animation path and a fallback path:

| Moment | Pet declares it | Fallback for any pet |
| --- | --- | --- |
| Eating | `eat` | treat overlay shrinking + crumbs + `acknowledge` or idle + wiggle |
| Petting | `petted` | hearts overlay + squash |
| Sleeping | `resting` (intro / loop / ending) | idle + dim + "z z" |
| Being dragged | `held` | current behaviour (drag interrupts) |
| Tired | `yawn` | idle + slower pace + "yawn" line |
| Reunion, milestones | `greet`, `celebrate` | hop + heart burst |

The feeding scene places the treat on the companion’s facing side. Reduced
motion keeps the food and heart cues visible and skips the spatial animation
and reunion run.

## Motion animation vocabulary for v5 pets

v5's first-party pets are newly generated Motion v2 packages; older pets stay
as legacy (Classic / Codex / Motion v1). This is the moment to define what the
new pets ship, because adding animations later means regenerating every pet and
every outfit.

### Keep the required baseline small

Motion v2 requires only `idle` and directional movement. Keep it that way:
v5's principle is a small baseline with declared optional capabilities, and
community creators should not have to draw a large set.

### First-party pets fill every existing slot

Already supported by Motion v2 (`docs/motion-pets.md`), all optional:

- **States:** `listening`, `processing`, `speaking`, `resting`, `focusing`.
- **Actions:** `greet`, `acknowledge`, `celebrate`.
- **Fetch:** pickup, carry left/right, release, ball.

`resting` is the most valuable: it serves naps, screen lock, quiet mode, late
night, and care. Author it as **intro (lies down) → loop (sleeping) → ending
(wakes up)**. A normal return to idle from the sleeping loop plays the ending.
Direct gestures and new actions can interrupt it.

### Three standard names (implemented)

These are entries in the shared Motion v2 vocabulary, landed ahead of v5 pet
generation: `eat` and `petted` are core companion actions, and `held` is a
host-owned binding (`bindings.held`) the body coordinator plays while dragging.
Control Center's pet page lists them only when a pet declares them.

| Name | Kind | Why |
| --- | --- | --- |
| `held` | looping state | Dangling while dragged. A pet with this binding plays it for the duration of the drag. |
| `eat` | one-shot action | Happy chewing when fed. Pets without this action can use `acknowledge`. |
| `petted` | one-shot action | Eyes closed, leaning in, content. Petting, clicks, bond moments. |

Optional fourth: a `yawn` action, so tiredness shows before a nap. Nice to have;
`resting` covers most of it.

### What not to add

- **No sad, hungry, sick, or angry animations.** They contradict zero-guilt and
  invite plugins to guilt-trip the user.
- **No care animations as per-pet custom actions.** `pet:<id>:eat` is invisible
  to care across pets. Shared behaviours need standard names.
- **Mind the outfit multiplier.** Every outfit supplies complete bindings, so
  each new name multiplies across every outfit. That is why the list stops at
  three.

### The v5 first-party set

`idle`, movement, `resting` (intro / loop / ending), `greet`, `acknowledge`,
`celebrate`, `focusing`, `listening`, `processing`, `speaking`, fetch, `held`,
`eat`, `petted`.

See [Motion pets](/motion-pets#authoring-hoodie-cat-care-clips) for the
generation and packaging workflow for both outfits.

## Personality and memory

- **One personality owner.** Care uses a trait projected from the companion’s
  existing Personality tab. Words such as playful, laid-back, cuddly,
  independent, and foodie in Tone or Style provide a trait. If neither field
  supplies a recognized trait, care picks and retains a fallback for that bond.
- **Hidden preferences.** A favourite snack time is revealed by feeding during
  the preferred part of the local day. The petting sweet spot is revealed by
  stroking the right part of the body. The journal records those discoveries
  and the favourite treat.
- **Memories.** The first meeting, first actions, heart milestones, discoveries,
  a first pantry gift, and the first reunion of each tier after a bond exists
  appear in the journal.
  At eight hearts, longer reunions can recall a dated first action. Existing
  bonds retain their progress and discoveries. Timeline entries need real dates.
- **An evolving voice.** Bond stages keep their authored lines, with trait
  variants for play, naps, petting, and feeding. No AI provider is required.
- **The journal.** Open a companion’s **Journal** tab in Control Center. The
  first heart unlocks it. Cards pair saved moment dates with representative poses
  from the companion’s current artwork when available. The journal stays
  available when care is disabled.
- **A heart bandana.** The tenth heart unlocks and equips a universal bandana.
  The assigned companion’s Virtual Pet menu can take it off or put it back on.
  It persists alongside outfits and temporary effects while care is enabled.

## Content budget

Lines multiply by bond stage × trait × locale, and every line needs translation
(`docs/i18n.md`). Start small:

- about 40 lines per bond stage for v1, shared across traits, with a handful of
  trait variants per action;
- priority: first-time lines (one per action), reunion lines per tier,
  milestone scenes;
- small time-of-day touches: groggy at 3 am, a stretch and greeting in the
  morning;
- one line per voice stage for each trait’s matching action and dated memories
  during close reunions.

## Self-care links

- **Water:** With Virtual Pet and Water Reminder enabled, choose **Drink now**
  or **Done** on a water reminder. The assigned companion drinks along with
  you when pet feedback is welcome. A drink leaves hearts and needs as they
  were. If a reminder is open, **Drink now** closes it.
- **Focus:** With Virtual Pet and Focus Buddy enabled, let a focus timer run
  to completion. The companion celebrates when pet feedback is welcome,
  and the shared pantry gains one gift treat if it has room, even while quiet.
  Focus gifts are available at any heart level and use the seven-gift pantry
  limit. An open pantry updates as stock changes. Breaks, ending early, and
  **Skip to break** do not award a gift.

The plugins use the approved `bus` permission. Water logs carry no history or
amounts. Focus completions carry only an opaque ID, and Virtual Pet keeps a
short history of those IDs to avoid duplicate rewards. [Plugin SDK4](/sdk)

## Zero-guilt and quiet rules

- Reminders stay opt-in. Never interrupt during focus, calls, or full-screen
  apps.
- Unprompted moments (greeting on return, gifts, memories) happen only with care
  enabled and follow the host's quiet rules. Reunions and nudges share a limit
  of three per local calendar day.
  The foundation checks the host's quiet policy for reunions and nudges.
  This includes quiet hours, confirmed fullscreen, observed absence, and
  microphone use managed by OpenPets. A running Focus Buddy timer also
  suppresses Virtual Pet’s unsolicited feedback until it pauses or ends.
  Detecting calls outside OpenPets needs a separate host signal.
- No streaks that can be lost. "Days together" only goes up.
- No negative states, no decay while away, no death.
- No monetized care and no dark patterns.

## Not doing (for now)

- **Pet-to-pet friendships**: needs a full multi-pet design in the host (v5
  forbids ad-hoc multi-pet play). Revisit after care lands.
- **Drag-to-feed across windows**: click-to-feed delivers the feel.
- **Holiday and birthday reactions**: high writing and translation cost per line.
- **Repeating your last activity unprompted**: unprompted motion with little
  meaning.
- **Sound palette per species**: needs a species field in pet packages first.
- **Late-night "go to bed" nudges**: too close to nagging, even as an opt-in.
- **Running to the screen centre on unlock**: folded into the reunion.

## Ownership: host vs care plugin

The host owns shared primitives; care only requests and reacts to them. Care
must not run a second movement loop, its own ball, or its own renderer.

| Concern | Owner |
| --- | --- |
| Movement (follow, run to greet, walk slower) | Host movement arbitration; care requests a claim through the same boundary as roaming |
| Ball play | Host built-in fetch game; care listens for "play finished" |
| Whole-sprite transforms (hop, squash, wiggle, lean, dim) | Host presentation, arbitrated like other presentation |
| Overlays anchored to the pet (props, particles, accessories) | Host overlay primitive |
| Cursor-stroke input over the pet | Host input events delivered to the plugin |
| Pet-to-pet behaviour | Host multi-pet design (not planned) |
| Hearts, needs, preferences, memories, journal data | Care plugin storage |
| Lines, scenes, unlock ladder, scoring | Care plugin |
| Journal page | Control Center, fed by care data |

## Data model (v1 sketch)

Plugin storage is global (`docs/plugins.md`); per-companion data needs no new
host storage. Care keys records by `companionId` from `ctx.pets`.

- **Shared record**: food and energy as last-fed / last-rested timestamps and
  levels at that time; the last-seen time for reunions; settings migration
  marker, plus the gift count, last daily gift, and up to 32 focus reward IDs.
- **Per-companion record**: hearts and progress toward the next heart; today's
  scoring window (actions seen, progress earned); days together and first-met
  date; discovered preferences; fallback trait; bandana preference; and dated
  memories from a fixed set of milestones.

Storage is quota-bound. Care records each supported moment once per
companion, which keeps the journal bounded as the bond grows.

What happens to a companion's care data when its pet is uninstalled is tied to
the **pet trash** idea (`docs/ideas.md`): deletion should be restorable once
hearts mean something.

### Migration from v2.0.0

One-time and forward-only: existing global bond seeds starting hearts for the
first companion cared for, existing food/energy carry over, then the old fields
(bond %, level, play, counters) are dropped. No old code path keeps running.

## Host work needed

In order of need:

1. **Whole-sprite transforms (done)**. Plugins can request hop, squash,
   wiggle, lean, and dim.
2. **Overlays anchored to the pet (done)**. Host presets include treats,
   water, crumbs, hearts, sleep marks, and a bandana.
3. **Cursor-stroke events (done)** over the pet. Relies on forwarded mouse events on
   macOS and Windows (a watchdog already exists); Linux pet windows are
   interactive.
4. **A movement claim (done)** for plugins, through the same arbitration as roaming.
5. **A "play finished" event (done)** from the host fetch game.
6. **Motion v2 vocabulary** (done): `held`, `eat`, `petted` in the shared
   contract, validation, companion resolver, and `held` wired to host dragging.
   `yawn` is still open.
7. **Self-care events (done)**. The existing plugin bus admits reserved water
   and focus signals from their owning plugins. The focus deadline stays in
   the host and only affects Virtual Pet’s quiet policy.
8. Later: cross-window item drag.


## Phases

0. **Vocabulary (runtime done)**: `held`, `eat`, `petted` in Motion v2.
   First-party art covering the full set is pending.
1. **Foundation (done, plugin-only, today's SDK)**: per-companion hearts with the
   scoring rules, shared food/energy with the soft floor, reunion tiers using
   speech + `greet`/`celebrate`, heart feedback via speech and actions,
   removing the level, and the v2.0.0 migration. Use `eat`/`petted` when a pet
   declares them.
2. **Host primitives (done)**. `pet.showEffect()` combines a whole-sprite
   transform with host-rendered overlays. The host senses bus publishes
   `pet:stroke` with a body-relative anchor and `pet:fetchCompleted` after a
   successful fetch round. `pet.claimMovement()` reserves a short move through
   the host movement engine. [Plugin SDK4](/sdk#companion-presentation) defines
   the permissions, limits, and release behavior.
3. **Feel (done)**. Pantry buttons capture one companion for each feeding.
   Strokes, completed fetch rounds, and naps drive care feedback. Week
   reunions ask the host to move toward the pointer within its safety bounds,
   and hearts unlock short reunions, the favourite reveal, and gift treats.
4. **Soul (done)**. Personality shapes care feedback, discoveries and
   milestones fill the companion journal, longer reunions recall memories at
   eight hearts, and the heart bandana unlocks at ten.
5. **Self-care links (done)**. Water logging shows a drink effect and completed
   focus sessions can stock a gift in the shared pantry.

## Testing

Per `AGENTS.md`, tests protect behaviour:

- **Scoring and pacing**: simulated casual, spammer, and weekly-visitor
  patterns reach (or don't reach) hearts within the pacing target; spam earns
  nothing extra.
- **Hearts never decrease** across any sequence, including long absences and
  restarts.
- **Needs never go below the soft floor**, however long the absence.
- **Needs pause during absences** and resume decaying during active use.
  Ticks during a lock preserve the absence checkpoint across a restart.
- **Reunion tier** chosen from absence duration.
- **Migration**: a v2.0.0 profile produces the expected starting hearts and no
  legacy fields remain.
- **Fallbacks**: a pet without `eat`/`petted`/`resting` still completes each
  interaction without error.
- **Nap recovery** reclaims the same companion's resting state if its window
  returns before the nap expires.
- **Overlapping interactions** preserve both actions' progress. Sleep and
  unlock notifications for the same absence trigger one reunion.
- **Failed refreshes** retry transient storage failures and resume normal
  scheduling.
- **Host primitives**: old effect handles cannot clear replacement effects,
  drag and fullscreen cancel movement claims, and a stroke requires two
  opposing passes over the pet.
- **Journal and accessory**: old records keep earned hearts without invented
  dates, authored personality overrides the fallback, discoveries and milestone
  dates survive repeat actions, and the bandana follows replacement windows.
- **Sandbox startup**: care tests load the standalone entry as a data URL,
  matching the installed runtime’s module loading.
- **Care interactions**: choices expire with the pantry bubble, fetch only scores
  on a completed round, gift treats survive a feeding decline, and reduced
  motion or changed display bounds can interrupt a cursor reunion run.
  Petting feedback is rate-limited per companion.
- **Self-care**: Water reminders only signal an actual log. A finished focus
  timer can stock one gift while quiet, and pauses, breaks, early stops, and
  replayed completions do not yield extra rewards.

## How we'll know it works

- People who turn care on still have it on after a week and after a month.
- Players reach 4 hearts within the first two weeks, and a meaningful share
  reach 10.
- Nobody reports feeling nagged. Feedback that care "wants attention" is a bug
  against the zero-guilt rules.

## Open questions

- Exact scoring numbers (daily cap, bonuses) to hit the pacing target.
- Which accessories ship first, and whether accessories are a host catalog or
  plugin assets.
- Whether `yawn` earns its place in the vocabulary.
- How companion deletion and pet trash interact with care data.
