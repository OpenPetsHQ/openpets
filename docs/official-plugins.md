---
title: Official plugins
description: Reviewed OpenPets companion plugins, catalog lineup, bundling defaults, and companion-first behavior rules.
sidebar:
  label: Official plugins
---

OpenPets plugins are reviewed companion features that run through the desktop
plugin host. Users install and enable them from the Control Center. Maintainers
ship reviewed versions through the marketplace, and plugin authors can study them as SDK4
examples.

This page is intentionally practical. It answers:

- which plugins are in the current catalog
- which official plugins are bundled with the app
- which bundled plugins are enabled by default
- how OpenPets plugins should behave
- where to update code when the lineup changes

For the plugin architecture, permissions, runtime, sandbox, and packaging flow,
see [Plugin platform](/plugins). For the author-facing API, see
[Plugin SDK4](/sdk).

## Current catalog lineup

The public plugin catalog is `web/public/plugins/catalog.v2.json`. The current
catalog contains thirteen official plugins and five community plugins.

That repository snapshot is also the reserved-ID/import inventory for the new
[marketplace](/marketplace). Marketplace publication is API-owned and requires
review for every release; official/community classification does not follow
the ID prefix alone (some historical `openpets.*` IDs are community plugins).
Bundled defaults below remain application-managed and work offline.

| Plugin | Type | What it does |
| --- | --- | --- |
| Anxiety Aid Tools | Official | Guided breathing, muscle relaxation, grounding, guided meditation, peaceful visualization, and relaxing sounds, rendered around the pet. Content from Anxiety Aid Tools. |
| Calendar Airmail | Official | Delivers Google Calendar event reminders through a selected bundled courier sprite. |
| Morning & Evening Routine | Official | Runs morning and evening check-ins. |
| Focus Buddy | Official | Starts focus sessions and refreshes timer progress through the pet each minute. |
| Daily Fortune Cookie | Official | Shows scheduled or command-triggered fortune messages. |
| Launch Buddy | Official | Helps with launch/checklist moments. |
| Magic 8-Ball | Official | Answers command-driven yes/no style questions. |
| Mood Check-in | Official | Prompts lightweight mood logging and check-ins. |
| Simple Timer | Official | Runs a one-shot countdown timer with a pet HUD, pause controls, and an expiry alert. |
| Quick Reminders | Official | Creates reminders with due/missed alerts, snooze, done, status, optional notifications, and sound. |
| Virtual Pet | Official | Care for your pet: per-pet hearts that never decrease, shared food and energy shown through behaviour, welcome-back reunions, and an opt-in stats HUD. See [Care](/care). |
| Water Reminder | Official | Runs hydration reminders on a configurable cadence. |
| System Resources | Official | Reports host CPU, RAM, optional GPU and system-volume Disk metrics in an integrated pinned HUD, with optional battery/network reporting and configurable alerts. |
| Vocabulary Drag & Drop | Community | Drag words to see definitions and translations in a natively scrollable HUD card. |
| Higgsfield Watch | Community | Catalog-listed community plugin. |
| Spotify Buddy | Community | Catalog-listed community plugin. |
| Walkabout | Community | Lets the pet roam, follow the cursor, or patrol. |
| Usage Buddy | Community | Reflects live Claude and Codex usage from a local usage monitor endpoint. |

Official plugin source lives under `plugins/official/`. Community catalog
plugins are labeled `publisherType: "community"` and are never bundled or
enabled by default.

## Bundled defaults

The desktop app can ship selected official plugins inside the application bundle.
Those defaults are defined in `apps/desktop/src/bundled-plugins.ts` and consumed by `apps/desktop/src/plugin-service.ts`.

| Default | Plugins |
| --- | --- |
| Bundled with the app | Quick Reminders, Simple Timer, Anxiety Aid Tools, Focus Buddy, Launch Buddy, Daily Fortune Cookie, Virtual Pet, System Resources |
| Enabled by default on fresh v5 profiles | Quick Reminders, Simple Timer, Anxiety Aid Tools |
| Bundled but disabled by default | Focus Buddy, Launch Buddy, Daily Fortune Cookie, Virtual Pet, System Resources |

A bundled plugin's saved enabled state wins. Imported profiles retain their
choices; missing bundled records are seeded disabled on upgrades. Newly enabled
starter defaults apply once during fresh-profile initialization. The plugin
state records completion only after all required starter packages are seeded;
interrupted initialization retries on later starts without overriding saved
choices. Completed profiles do not enable newly missing records on restart.
Starters stay quiet until used and expose useful actions through the pet menu.

### V5 source migration status

All thirteen official sources now target SDK protocol 4 and app v5. They have
not been published by this implementation. Virtual Pet `3.0.0` is the care
rebuild (Phase 1 of [Care](/care)): bond is per-companion hearts (stored under
`bond:<companionId>`), food and energy are shared timestamped needs with a soft
floor (`care`), and the v2 `state` record is migrated once and removed (existing
bond seeds up to three hearts on the first companion cared for). Feeding and
petting use a pet's declared `eat`/`petted` art with an `acknowledge` fallback.
A real nap owns `resting`, including restart and expiry cleanup. The stats HUD
is now opt-in, welcome-back greetings can be switched off, and nudges still
require an explicit opt-in. Its copy is English-only for now.
On refresh the HUD follows the current presenter and shows that companion's
hearts. Changing the HUD setting applies immediately.
Care serializes updates from commands, events, and timers. Reunions can follow
system wake or unlock and share a cooldown. Food and energy pause during
absences. A saved nap keeps its companion through restart and reclaims resting
if the carrier returns before expiry.
Automatic greetings and nudges respect the host's quiet policy, including
observed desktop absence and microphone use managed by OpenPets. They share a
daily limit of three. Requested care feedback stays available.
Launch Buddy `2.0.0` uses advisory finite greetings and defaults startup speech
and sound off. Its one-time saved-config migration maps waving to greet, success
to acknowledge, celebrating to celebrate, and thinking/none to none, preserving
other saved choices. System Resources `3.x` retains measurement alerts and
HUDs without treating high resource usage as the pet's emotional state.
The five community sources also target SDK4. Walkabout uses canonical companion
IDs and opt-in per-companion movement. Spotify automatic announcements and lyrics
are opt-in; Usage Buddy's startup greeting is opt-in. Higgsfield and vocabulary
features retain their domain outcomes without coding-reaction aliases.
The System Resources and Usage Buddy submodules pin SDK4 revisions
from their OpenPetsHQ forks. Usage Buddy continues to credit its upstream
project and author.

Bundled plugins are approved with their manifest permissions. Anxiety Aid Tools
is the one bundled plugin with `network` access, limited to its media host
(`r2.anxietyaidtools.com`); it downloads narration and soundscape audio only
when the user opens one of those practices, then serves it from the local cache.

Everything else is installable from the catalog, not preloaded into a fresh app
install.

The bundled plugins below expose their useful operations as typed Pet
Assistant capabilities when enabled. Their assistant operations use the same
durable domain state as their pet-menu controls, while the host conversation
owns the spoken or chat response. Simple Timer, Anxiety Aid Tools and Daily
Fortune Cookie do not register assistant capabilities yet; they are driven from
the pet menu.

| Plugin | Assistant capabilities |
| --- | --- |
| Quick Reminders | Create, list, complete, snooze, and remove reminders. |
| Focus Buddy | Start, inspect, pause, resume, end, or skip to a break in a focus session. |
| Launch Buddy | Deliver the configured greeting on demand. |
| Virtual Pet | Read mood and hearts, give a cookie, launch built-in fetch, pet the companion, or tuck it in for a nap. |
| System Resources | Read metrics and show or hide its pinned HUD. |

Older installed plugins are retained with their saved choices and domain data.
Compatibility gates prevent execution of unsupported packages; startup does not
delete historical plugin IDs as a substitute for a data-preserving migration.

Virtual Pet’s **Open pantry** menu action lets you choose a treat for the
plugin’s assigned companion. Strokes and completed rounds of native fetch
earn progress for the companion that took part. Needs and the pantry are
shared across companions. Heart unlocks introduce the companion’s Control
Center Journal, short reunions, the favourite treat reveal, daily gift treats,
shared memories, and a wearable heart bandana. [Care guide](/care)

Virtual Pet can also follow Water Reminder and Focus Buddy when the relevant
plugins are enabled and have their `bus` permissions approved. Logging water
shows a drink effect and manual logging closes an open reminder. A completed
focus timer adds a gift to the shared pantry if it has room, including at low
heart levels. The gift still arrives during quiet hours and appears in any
open pantry. A running Focus Buddy timer suppresses unsolicited Virtual Pet
feedback.

## Companion behavior rules

OpenPets plugins should feel like companion behaviors, not mini control panels.

- **Host-rendered UI.** Plugins describe bubbles, alerts, HUDs, commands,
  deliveries, sounds, schedules, and stored state. The desktop host validates
  and renders those effects.
- **No JSON editing for users.** Settings come from typed `configSchema` fields
  rendered by the Control Center.
- **Localized by default.** Manifests use `$t:` keys and code uses `ctx.t()`.
  Ship at least `locales/en.json`; add other locales when a plugin is part of
  the official lineup.
- **Small appliances beat giant knobs.** A plugin should do one clear thing and
  explain itself by name.
- **Commands belong on the pet.** Enabled plugins expose clear, verb-first
  commands through every pet's right-click menu. Bubble buttons and pinned
  HUDs handle in-the-moment actions such as snooze, done, feed, or dismiss.
- **The menu reflects the current state.** Commands appear only while they
  apply, and live controls sit at the menu root. See the
  [pet menu rules](/plugins#pet-menu-rules).
- **State survives sleep and restart.** Reminders, routines, focus sessions, and
  virtual-pet care and per-companion bond persist through `ctx.storage`; needs are computed from timestamps, so nothing decays while the app is closed.
- **One icon style.** Official plugins declare a colour SVG under
  `assets.icons`, shown in the Control Center and the catalog. Use Google Noto
  Emoji (Apache 2.0), fetched from `https://api.iconify.design/noto/<name>.svg`,
  so the lineup reads as one set. A partner plugin may use its own brand mark
  instead (Anxiety Aid Tools uses the lotus from its logo). Icons render as
  images, so they cannot follow the app theme: avoid `currentColor` and dark
  strokes that disappear on the dark theme.

## Pet menu by state

How the bundled plugins apply the [pet menu rules](/plugins#pet-menu-rules):

| Plugin | Menu root (live controls) | Plugin submenu |
| --- | --- | --- |
| Simple Timer | Running/paused: Pause *or* Resume timer, Add 5 minutes, Cancel timer. Finished: Snooze 5 minutes, Dismiss timer. | Idle or finished: Start timer… and presets. Running/paused: Start a new timer…, Show timer. |
| Focus Buddy | Focus: Pause *or* Resume focus session, Skip to break, End focus session. Break: Pause *or* Resume break, End break. | Idle: Start focus session. Session: Show status (plus Start focus session during a break). |
| Quick Reminders | — | Set reminder…, presets, Test reminder; View/Clear reminders only while one is pending. |
| System Resources | — | Hide resource HUD while it is on screen, otherwise Show resource HUD; Read resources. |
| Anxiety Aid Tools, Virtual Pet, Daily Fortune Cookie, Launch Buddy | — | Unchanged: every command applies at any time. Practice sessions have their own on-screen pause/stop controls. |

## Maintainer checklist

When plugin lineup, bundling, or catalog behavior changes:

1. Update `plugins/official/*/openpets.plugin.json` or the community plugin
   source.
2. Update `apps/desktop/src/plugin-service.ts` if bundled or default-enabled
   plugins changed.
3. Prepare immutable v5 artifacts and validate their explicit release index.
   Do not overwrite the preserved older-app catalog or fixed ZIP paths.
4. Update this page and [Plugin platform](/plugins) when behavior, permissions,
   commands, or packaging rules changed.
5. Run the plugin release validators listed in
   [Testing and validation](/testing-and-validation).

Do not leave an older plugin lineup in docs after changing catalog output. The
source of truth is the plugin source and the reviewed immutable marketplace
release that the desktop actually consumes.
