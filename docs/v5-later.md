---
description: "Post-v5.0.0 roadmap: HUD system evolution, Studio in Control Center, desktop games, semantic visual effects, and future companion capabilities."
---

# OpenPets v5.1+ — Future Roadmap (`v5-later`)

`v5.0.0` focuses on shipping a rock-solid foundation: Motion pets, unified auto-updates (app, plugins, catalog pets), remote announcements/update notifications, and the v5 Pet Browser with public stats & favorites.

This document tracks the planned **post-`v5.0.0`** initiatives so architectural work in `v5.0.0` stays compatible with them without blocking the `v5.0.0` release.

## 1. Pet HUD system evolution

In `v5.0.0`, pinned plugin HUDs are host-rendered descriptors (`OpenPetsBubble` + `OpenPetsBubbleHud`) that lift the pet dynamically above the HUD via `ResizeObserver`-measured `--pinned-hud-lift` and follow `bubbleTheme` (light/dark/system).

Planned upgrades for `v5.1+`:

1. **Richer additive SDK4 HUD primitives**
   - Keep the existing `bar` item (`icon`, `label`, `0–100` progress bar, `tone`) as the default for full backwards compatibility.
   - Add declarative item kinds so plugins don't have to shoehorn everything into progress bars or raw monospace text:
     - `metric`: icon + label + formatted `valueText` (e.g. `CPU 18%`, `RAM 62%`, no bar required).
     - `countdown`: host-ticked timer from a target timestamp (`endsAtMs` / `remainingMs` + `paused`) so countdown displays tick smoothly at 1s without repeated plugin-to-host IPC traffic.
     - `pips` / `hearts`: discrete icon pips (e.g. lives, hearts, energy charges, game levels) for Virtual Pet v2 and desktop mini-games.
     - `compactRow`: inline horizontal stat chips in a single slim strip.
2. **Compact / hover-expanded action bars**
   - Allow pinned HUDs to declare `actionsCollapsible: true` (or a user preference) so the resting state stays a sleek 1-line pill directly under the pet's feet (e.g. `⏱ 24:59 ████░░`), expanding action buttons (`Pause`, `+5 min`, `Cancel`) smoothly on hover or focus.
3. **Multi-HUD dock / switcher (multiple pinned plugins per pet)**
   - Lift the 1-pinned-slot-per-pet constraint without stacking giant walls of cards under the pet.
   - When 2+ plugins pin HUDs onto the same pet (e.g. *Simple Timer* + *Virtual Pet* + *System Resources*), render one active card with compact plugin-icon switcher pills along its edge (`⏱ · 🐾 · 💻`) — click or scroll to switch, or allow up to 2 slim single-row pills.
4. **Configurable HUD dock placement**
   - Add optional placement (`below` | `above` | `side`) so users whose pets sit directly on the OS dock/taskbar can dock pinned HUDs cleanly without lifting the pet unnecessarily.
5. **Native font/spacing scale tokens (replacing `transform: scale`)**
   - Replace CSS `transform: scale(hudScale)` on `.bubble.is-pinned` with `--hud-scale`-driven typography, padding, and border tokens so text and 1px hairline borders stay razor-sharp at every scale on non-Retina Windows/Linux displays.

## 2. Studio & community inside Control Center

The backend endpoints in `web/studio` (`community.py`, `pet_choice.py`, `challenges.py`, `moments.py`) already exist.

- **Single unlock:** Add Studio account OAuth/session login inside Control Center (persisted with Electron `safeStorage`).
- **Features unlocked once auth lands:**
  - Upgrade desktop favorites/hearts from anonymous device-hashed hearts to account-synced hearts & favorites across desktop and `openpets.dev`.
  - In-app Pet Studio generation, remixing, and outfit authoring.
  - Community feed, creator profiles, weekly challenges/competitions, and in-app voting for upcoming official pets.

## 3. Host-rendered semantic visual effects & desktop presence

- **Ambient companion overlays:** Host-rendered `Zzz` particles during `resting` / sleeping states and floating hearts on `petted` / `greet` / `eat` reactions — rendered by the host layer (and optionally triggerable via SDK4) so every Motion and Classic pet gets them automatically without baking particles into artwork.
- **Pet entry & exit rules:** Walk-in from / walk-out off the screen edge (with a global shortcut to summon/dismiss) instead of popping in and out abruptly.
- **Home screen agent-tuning prompt:** Keep `v5.0.0` catalog-first (no mandatory AI setup), then add an optional "Connect an agent / tune your pet's brain" onboarding card on the home screen.

## 4. Desktop games & next-gen companion plugins

- **WASD desktop mini-games & levels:** Keep SDK4 free of global keyboard capture (no keylogging). Build the first WASD mini-game either host-side (like Fetch) or via an explicit user-started **Play Session** capability that only forwards WASD/arrow keys while the focused game session is active.
- **Virtual Pet v2 & game plugins:** Build on top of Motion v2 `eat` / `petted` / `resting` actions, SDK4 HUD `pips`/`hearts`, and marketplace auto-updates.
