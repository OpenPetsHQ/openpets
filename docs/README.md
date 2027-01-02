# OpenPets Documentation

This folder is the maintained, conceptual documentation for the OpenPets
workspace. It explains *concepts, contracts, and where things live* - it
deliberately avoids pasting code, which rots. When a doc points you at a file,
that file is the source of truth; the doc explains why it matters and how the
pieces fit.

For per-folder structural detail (every symbol, edge, and responsibility), see
the `codemap.md` files throughout the tree, starting at the root `codemap.md`.
Docs here are the *narrative* layer on top of those maps.

## Start here

- **[architecture.md](architecture.md)** - the one-page mental model: runtime
  topology, the package spine, end-to-end flows, cross-cutting invariants, and a
  glossary. Read this first.

## Desktop app

- **[desktop.md](desktop.md)** - the Electron app: process model, tray-first UX,
  Control Center, windows, app state, lifecycle, security model, logging, CSP.
- **[desktop-core-restructuring.md](desktop-core-restructuring.md)** - living
  structural audit, dependency DAG, multi-round restructuring plan, and
  `R0`–`R6` review gates for `apps/desktop/src`, preloads, the renderer, i18n,
  and tests.
- **[control-center-ui-audit.md](control-center-ui-audit.md)** - living v5.0.0
  UX/UI craft audit, tab-by-tab redesign plan, inline legacy cleanup scope, and
  visual verification gates for the Control Center.
- **[control-center-ui-seasoning.md](control-center-ui-seasoning.md)** - Control
  Center illustrations: pixel-art house style, restraint rules, and which spot
  illustration is used where.
- **[auto-updates.md](auto-updates.md)** - v5 unified auto-updates architecture:
  in-place desktop app updates, plugin auto-updates (including bundled official
  overlays), and hash-verified pet updates.
- **[ipc.md](ipc.md)** - the local IPC protocol and `@open-pets/client`:
  discovery, transports, the lease model, request methods, security.
- **[pets.md](pets.md)** - the pet model end to end: spritesheets, reactions,
  reaction→animation mapping, installation, Codex pets, motion.
- **[3d-pets.md](3d-pets.md)** - 3D pets: package, live player, spring, accessories
  and how to try one.
- **[customize-3d-pets.md](customize-3d-pets.md)** - how a user's AI agent adds
  accessories and animations to a 3D pet and plays them from plugins.
- **[pixel-pets.md](pixel-pets.md)** - Pixel pets: what makes a pet one, sharp
  drawing, which way they look, and our own characters.
- **[make-pixel-pets.md](make-pixel-pets.md)** - how a user's AI agent draws a new
  tiny pixel character.
- **[motion-pets.md](motion-pets.md)** - Motion package direction, current
  contract boundary, ownership and acceptance evidence.
- **[motion-rarity.md](motion-rarity.md)** - Motion pet and outfit rarity tiers,
  unlock rules, provenance, Studio unlock endpoints, and desktop enforcement.
- **[pet-animations.md](pet-animations.md)** - living registry of pet animation
  bindings, runtime triggers across host and official plugins, arbitration
  priority, and alignment backlog.
- **[wardrobe.md](wardrobe.md)** - pet outfits and schedules: vocabulary,
  `pet.json` contract, resolution order, packaging, two-ZIP catalog
  distribution, old-app compatibility, and future work.
- **[lan-mode.md](lan-mode.md)** - experimental LAN office-pet mode: one
  shared default pet moves between PCs on the same network.
- **[notifications.md](notifications.md)** - v5.0.0 plan and contracts for
  remote announcements and update notifications.
- **[feed.md](feed.md)** - v5.0.0 unified Community Feed architecture: global
  feed + official updates consolidation, Pet Choice ballot, Motion drops,
  reusable Studio auth, and Quick Post.
- **[challenges.md](challenges.md)** - v5.0.0 cohesive Community Hub IA (`Feed`,
  `Challenges`, `Pet Vote`, `Updates`), Notification Bell, art-directed
  Challenges contract, native User Profiles, and Studio Admin authoring.
- **[feedback.md](feedback.md)** - v5.0.0 plan and contracts for the in-app
  Feedback & Requests board (Pets, Plugins, Features, Bugs), anonymous device
  identity, moderation, and Studio Admin workflow.
- **[studio.md](studio.md)** - v5.0.0 plan and contracts for Credits Wallet,
  Stripe Checkout desktop flow, Motion `credit_unlock`, and the slim in-app
  Classic Pet Creator (`Studio`).

## Product direction

- **[v5.md](v5.md)** - agreed programmable desktop companion direction.
- **[v5-implementation.md](v5-implementation.md)** - implementation boundaries,
  safe import invariants, delivery passes and acceptance evidence.
- **[openpets_v4.md](openpets_v4.md)** - v4 delivery direction: a conversational
  Pet Assistant that uses enabled companion-plugin capabilities through voice
  and chat.

## Content & catalogs (app-facing web data)

- **[catalog.md](catalog.md)** - the pet and plugin catalogs the app consumes:
  v3/v2 contracts, pagination, search, install/manifest artifacts, R2 ZIP
  hosting, and how the desktop reads them.

## Agent integrations

- **[agent-integrations.md](agent-integrations.md)** - how Claude Code, MCP,
  OpenCode, Cursor, Zed, Devin, Pi, and OpenClaw are configured and how each turns
  agent activity into pet reactions, plus the CLI that ties them together.
- **[agent-provisioning.md](agent-provisioning.md)** - finalized `v5.0.0` plan
  for first-class agent-driven OpenPets provisioning and management (the reverse
  direction: letting your agent configure, tune, and extend OpenPets).

## Plugins & SDK

- **[v5-plugins.md](v5-plugins.md)** - v5.0.0 plan for the plugin platform:
  versioning, v4/v5 marketplace coexistence, reliable updates, unified icons,
  user self-development DX, reloading, and publishing.
- **[marketplace.md](marketplace.md)** - API-owned publishing, shared Studio
  accounts, immutable reviewed releases, publisher/admin workflows and rollout.
- **[plugins.md](plugins.md)** - the plugin platform: manifest schema,
  permission model, runtime, sandboxed JS host, catalog vs local install,
  packaging and publishing, troubleshooting.
- **[official-plugins.md](official-plugins.md)** - the reviewed official and
  community plugin lineup, bundling/enabled defaults, and the companion-first
  behavior rules.
- **[sdk.md](sdk.md)** - the public SDK4 contract for plugin authors: the
  capability namespaces, the permission surface, and the deterministic test
  harness.

## Internationalization

- **[i18n.md](i18n.md)** - translations across the desktop host, pet reaction
  speech, and plugins; locale fallback; `$t:` and `ctx.t()`; adding a locale.

## Developer experience, testing & release

- **[development.md](development.md)** - DX: monorepo layout, the command
  surface, dev modes, build conventions, and the npm/desktop release flows.
- **[windows-vm.md](windows-vm.md)** - existing Windows ARM64 Fusion VM:
  CLI access prerequisites, verified control status and isolated test state.
- **[testing-and-validation.md](testing-and-validation.md)** - the full quality
  gate: behavior tests, contract tests, runtime checks, plugin release
  validators (`validate-release` / `validate-live`), catalog verification, and
  what "production-valid" means before shipping.
- **[release-confirmation.md](release-confirmation.md)** - end-to-end release
  confirmation smoke testing across Windows, macOS, and Linux for fresh
  installs, N-1 → N upgrades (e.g. v4 → v5), and in-place auto-updates.
- **[screenshots.md](screenshots.md)** - the dev capture session: transparent,
  trimmed screenshots of the pet in any plugin state (`pnpm capture`).

## How to keep these docs healthy

- When you change behavior, update the matching doc in the same change. Stale
  docs are worse than missing ones.
- Keep code out of docs. Reference the file that owns the behavior instead.
- Plugin/catalog/i18n changes have an explicit "update these docs" rule in
  `AGENTS.md` - honor it.
- Ongoing improvement ideas and known issues are tracked in the root
  `improvements.md`, not here.
