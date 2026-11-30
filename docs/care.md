---
description: Care plan for OpenPets v5 — the rebuilt Virtual Pet plugin, its bond model, host primitives, Motion animation vocabulary, and phased delivery.
---

# Care

> **Status: plan, not implemented.** This is the working design for rebuilding
> the Virtual Pet plugin (`plugins/official/openpets.virtual-pet`) into the
> care system. Nothing here is shipped until the matching phase lands and the
> owning docs (`pets.md`, `motion-pets.md`, `plugins.md`, `sdk.md`,
> `official-plugins.md`) are updated. Treat it as a draft to iterate on.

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
2. Sometimes it looks hungry or sleepy. Right-click → **Feed**, pick a treat;
   it drops beside the pet, the pet turns to it and eats. Or tuck it in for a
   nap.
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
- You **read needs through behaviour**: a hungry pet glances at you and idles
  more; a tired pet yawns and sits. Slower walking applies only while the user
  has roaming on.
- Needs are stored as **timestamps**, not ticking counters. Current values are
  computed when read, so the plugin does no work while you are away.

## The reunion

The most important emotional beat in the system. On wake from sleep or screen
unlock, care measures the absence and picks a tier:

| Away | Reunion |
| --- | --- |
| a few hours | a happy greet and a line |
| about a day | `celebrate`, a hop, a heart burst, a "missed you" line |
| a week or more | a bigger scene with special lines; later, the pet runs across the screen to you |

Reunions are always positive. A long absence earns a warmer welcome, never a
sadder pet.

## Interactions

| Interaction | How it feels |
| --- | --- |
| **Feed** | Open the pantry, click a treat. It drops beside the pet, the pet turns to it, the treat shrinks in bites with crumbs, the pet plays `eat` (or `acknowledge`) and wiggles. When full it politely declines. A favourite food gets a bigger reaction. |
| **Pet** | Stroke the pet by moving the cursor back and forth over it. Hearts float up and it plays `petted` (or squashes contentedly). Each pet has a hidden sweet spot. Some personalities get overstimulated and hop away. |
| **Play** | The host's built-in fetch game. Care counts a finished game as play and reacts afterwards; it does not run its own ball. |
| **Nap** | Tuck the pet in: `resting` with its lie-down intro, a "z z" overlay, a slight dim, and the wake-up stretch ending. Builds on the existing nap that owns `resting`. |

Dragging a treat from the pantry onto the pet is a later upgrade: it crosses
windows and is fragile. Click-to-feed delivers the feel.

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

Gaze is unsupported for Motion pets today, so "watching the treat" is limited to
the facing flip.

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
(wakes and stretches)**; Motion clips already support intro and ending, so the
wake-up stretch comes for free.

### Three standard names (implemented)

These are entries in the shared Motion v2 vocabulary, landed ahead of v5 pet
generation: `eat` and `petted` are core companion actions, and `held` is a
host-owned binding (`bindings.held`) the body coordinator plays while dragging.
Control Center's pet page lists them only when a pet declares them.

| Name | Kind | Why |
| --- | --- | --- |
| `held` | looping state | Dangling while dragged. The classic desktop-pet moment; every user drags their pet. Today dragging only interrupts. |
| `eat` | one-shot action | Happy chewing. Care feeding, agent snacks. Otherwise eating is faked with `acknowledge`. |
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

## Personality and memory

- **One personality owner.** Companions already have a personality (used for
  chat). Care derives gameplay traits from it (playful/lazy,
  cuddly/independent, foodie) instead of inventing a second personality system.
  If a companion has none, care picks traits once and stores them.
- **Hidden preferences**: favourite food, favourite treat time, petting sweet
  spot. Discovered by playing and recorded in the journal.
- **Memories**: the day you met, days together, first feeding, milestones. The
  pet brings them up at the right time ("We've been together 100 days").
- **A voice that grows with bond**: shy and polite, then playful, then
  references to what you actually do together. Lines come from authored pools
  per bond stage; no AI provider required.
- **The journal** (Control Center page): auto-captured polaroids of milestone
  moments, discovered preferences, and a heart timeline per companion.

## Content budget

Lines multiply by bond stage × trait × locale, and every line needs translation
(`docs/i18n.md`). Start small:

- about 40 lines per bond stage for v1, shared across traits, with a handful of
  trait variants per action;
- priority: first-time lines (one per action), reunion lines per tier,
  milestone scenes;
- small time-of-day touches: groggy at 3 am, a stretch and greeting in the
  morning;
- later: per-trait voices, references to shared history.

## Work and self-care link

Our differentiator, and the last phase:

- **The pet is cared for when you care for yourself.** Logging water means the
  pet drinks too. Finishing a focus session makes it proud and earns a treat for
  the pantry.
- **Coding agents**: when a long agent task finishes, the pet earns a snack for
  you to hand over.

This needs **cross-plugin events** (water logged, focus finished, agent task
done). That is a new platform contract with permission and privacy questions.
Decide it as a platform feature in `plugins.md` / `sdk.md`, not inside care.

## Zero-guilt and quiet rules

- Reminders stay opt-in. Never interrupt during focus, calls, or full-screen
  apps.
- Unprompted moments (greeting on return, gifts, memories) happen only with care
  enabled, at most a few times a day, and follow the host's quiet rules.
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
  marker.
- **Per-companion record**: hearts and progress toward the next heart; today's
  scoring window (actions seen, progress earned); days together and first-met
  date; discovered preferences; traits; memory log (bounded).

Storage is quota-bound, so the memory log is capped and oldest entries are
summarized or dropped.

What happens to a companion's care data when its pet is uninstalled is tied to
the **pet trash** idea (`docs/ideas.md`): deletion should be restorable once
hearts mean something.

### Migration from v2.0.0

One-time and forward-only: existing global bond seeds starting hearts for the
primary companion, existing food/energy carry over, then the old fields
(bond %, level, play, counters) are dropped. No old code path keeps running.

## Host work needed

In order of need:

1. **Whole-sprite transforms** (hop, squash, wiggle, lean, dim) requested by
   plugins.
2. **Overlays anchored to the pet**: props, particles, accessories. The
   `ui:session` surface from the breathing work may be a starting point. Quest
   hats (`docs/ideas.md`) would use the same primitive.
3. **Cursor-stroke events** over the pet. Relies on forwarded mouse events on
   macOS and Windows (a watchdog already exists); Linux pet windows are
   interactive.
4. **A movement claim** for plugins, through the same arbitration as roaming.
5. **A "play finished" event** from the host fetch game.
6. **Motion v2 vocabulary** (done): `held`, `eat`, `petted` in the shared
   contract, validation, companion resolver, and `held` wired to host dragging.
   `yawn` is still open.
7. Later: cross-window item drag, cross-plugin events.


## Phases

0. **Vocabulary (done)**: `held`, `eat`, `petted` in Motion v2; generate
   first-party pets with the full set above.
1. **Foundation (plugin-only, today's SDK)**: per-companion hearts with the
   scoring rules, shared food/energy with the soft floor, reunion tiers using
   speech + `greet`/`celebrate`, heart feedback via speech and actions,
   removing the level, and the v2.0.0 migration. Use `eat`/`petted` when a pet
   declares them.
2. **Host primitives**: whole-sprite transforms, pet-anchored overlays,
   cursor-stroke events, movement claim, fetch "play finished" event.
3. **Feel**: click-to-feed pantry, petting with sweet spots, nap overlay, heart
   bursts, the full reunion run, and the 2–6 heart unlocks.
4. **Soul**: traits from personality, hidden preferences, memories, evolving
   voice, the journal page, accessories at 10 hearts.
5. **Differentiator**: self-care and agent links, after the cross-plugin event
   decision.

## Testing

Per `AGENTS.md`, tests protect behaviour:

- **Scoring and pacing**: simulated casual, spammer, and weekly-visitor
  patterns reach (or don't reach) hearts within the pacing target; spam earns
  nothing extra.
- **Hearts never decrease** across any sequence, including long absences and
  restarts.
- **Needs never go below the soft floor**, however long the absence.
- **Reunion tier** chosen from absence duration.
- **Migration**: a v2.0.0 profile produces the expected starting hearts and no
  legacy fields remain.
- **Fallbacks**: a pet without `eat`/`petted`/`resting` still completes each
  interaction without error.

## How we'll know it works

- People who turn care on still have it on after a week and after a month.
- Players reach 4 hearts within the first two weeks, and a meaningful share
  reach 10.
- Nobody reports feeling nagged. Feedback that care "wants attention" is a bug
  against the zero-guilt rules.

## Open questions

- Exact scoring numbers (daily cap, bonuses) to hit the pacing target.
- Whether the journal lives in the plugin's panel or as a host Control Center
  page fed by plugin data.
- Which accessories ship first, and whether accessories are a host catalog or
  plugin assets.
- Whether `yawn` earns its place in the vocabulary.
- How companion deletion and pet trash interact with care data.
