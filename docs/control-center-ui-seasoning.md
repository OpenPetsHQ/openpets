# Control Center v5.0.0 — Evergreen UI Seasoning Plan

This document defines the **evergreen UI seasoning** pass for the OpenPets
Control Center (`apps/desktop/src/renderer/`), building on top of the completed
structural and UX rebuild in [control-center-ui-audit.md](control-center-ui-audit.md).

Where the UI audit established clean information architecture, layout bounds,
native dialogs/popovers, and accessibility, **UI seasoning** elevates the
visual craft: fixing style-clashing artwork, adding restrained cozy pixel-art
spot illustrations to sparse/empty surfaces, and introducing subtle lighting,
depth, and micro-details so every tab feels unmistakably handcrafted and
premium in both Light and Dark mode.

---

## 1. Design Philosophy & Restraint Rules

The benchmark is **macOS / Linear precision warmed by OpenPets' cozy pixel-art
mascot world** — matching the bar already set by `Studio` and `My Pets`.

- **Season, never smother**: Every visual touch must either anchor an
  illustration, clarify hierarchy (active vs. inactive, hero vs. thumbnail,
  healthy vs. needs setup), or turn a dead empty state into a welcoming moment.
- **One focal point per screen**: Header dioramas and empty-state spots never
  compete with primary controls or card grids.
- **Never duplicate header art below itself**: An empty state directly under a
  `PageHeader` must use a distinct, smaller spot illustration (or quiet UI),
  never a second copy of the header diorama.
- **Keep utility chrome monochrome & quiet**: Sidebar icons, coding-agent brand
  marks, Settings rows, and Plugins rows stay crisp and restrained; warmth comes
  from companions, illustrations, and soft ambient light.
- **Respect motion & Dark mode**: All transitions and shimmers honor
  `prefers-reduced-motion: reduce`. Dark mode gets deliberate luminance
  hierarchy (hairline specular highlights and soft halos), not flat dark grey
  slabs.

---

## 2. House Art Style Specification

Eleven of the fourteen existing files in
`apps/desktop/src/renderer/public/illustrations/` share a cohesive house style
(`companions.webp`, `getpets.webp`, `plugins.webp`, `assistant.webp`,
`agents.webp`, `teams.webp`, `settings.webp`, `wardrobe.webp`,
`empty-companions.webp`, `empty-search.webp`, `import.webp`). Every replaced or
new illustration must strictly match this language:

- **Medium**: Crisp pixel art with pixel-stepped dark ink outlines (never smooth
  anti-aliased vector or glossy cel-shaded cartoon stickers).
- **Palette**: Warm wood/cream bases, OpenPets cobalt (`#1F6BFF` / `#1D63ED`)
  brand accents, warm amber/gold highlights (`#F5A623`), soft mint/leaf greens,
  and tiny 4-point pixel sparkles.
- **Cast**: The recurring companion trio — **orange-and-white corgi** (cobalt
  paw collar/headset), **charcoal penguin** (cobalt paw beanie/scarf), and
  **white robo-cat** (cyan LED smile, cobalt ear accents).
- **Framing & Format**:
  - **PageHeader dioramas**: Wide horizontal vignette (`~4:3` to `16:10`),
    clean silhouette, transparent background, WebP, displayed at `108px` height.
  - **Empty-state / dialog spot illustrations**: Compact vignette (`~1:1` to
    `4:3`), 1–2 focal props (not full crowded desk scenes), transparent
    background, WebP, displayed at `88–104px` height (or `56px` inside compact
    dialogs).
- **Generation pipeline**: Generate via `image-generator` with explicit house
  style references, remove background cleanly with Recraft where needed, export
  optimized lossless/high-quality WebP, and visually verify on both Light
  (`#FFFFFF` / `#F6F7FB`) and Dark (`#1B202C` / `#12151D`) surfaces for clean
  edges with zero white halos.

---

## 3. Cross-Cutting Surface & Micro-Craft Levers

Four quiet design-system upgrades live in
`apps/desktop/src/renderer/src/shell/control-center.css` and lift every view
simultaneously:

### Lever 1 — Per-Section Ambient Halo Behind `PageHeader` Dioramas
Currently, pixel-art header illustrations float unanchored — especially in Dark
mode, where dark pixel outlines sink into the navy background.
- Add a borderless, soft radial glow (`~200×130px`, `8–12%` opacity in Light,
  `14–18%` in Dark) behind `.cc-hero-art`, gently hue-keyed via a
  `--cc-hero-halo` custom property per route (warm cobalt/cream on Companions,
  amber-cobalt on Get Pets, cobalt-gold on Community, mint-indigo on Plugins,
  electric-cobalt + amber on Assistant, cyan-cobalt on Agents, sky-peach on
  Teams, slate-cobalt on Settings, lightbulb-amber on Feedback).

### Lever 2 — Machined Dark-Mode Depth & Navigation Tactility
- Add a `1px` top specular hairline (`inset 0 1px 0 rgba(255, 255, 255, 0.06)`)
  on Dark-mode elevated containers (`.cc-list`, `.cc-card`, hero/onboarding
  cards, segmented tracks) for crisp Linear/macOS separation.
- Give the active sidebar nav item (`.cc-nav-item.active`) a `3px` rounded
  cobalt left accent pill and subtle inner top highlight; give unread sidebar
  dots (`.cc-nav-dot`) a quiet translucent halo ring (`0 0 0 3px`).
- Give `ShortcutRecorder` buttons subtle tactile keycap depth
  (`inset 0 -1px 0`) and crisp focus rings.
- Give `Plugins` row icons a faint uniform squircle backplate so icons of
  differing shapes scan with uniform optical rhythm.

### Lever 3 — Companion "Studio Stage" Lighting & Floor Shadow
Anywhere a companion sprite is showcased (`My Pets`, `Pet Detail` hero stage,
`Get Pets`, `Pet Vote`), replace flat neutral boxes with a **studio stage**:
- Subtle top-down zenith radial spotlight (`--cc-stage`) + a soft elliptical
  floor contact shadow (`::after` ground ellipse at `6–10%` opacity) anchored
  under the pet's feet so companions feel present rather than pasted.
- Reserve the richer stage glow for cards and `Pet Detail`'s hero preview; keep
  the 20 lower animation thumbnails in `Pet Detail` flat and quiet so focus
  stays on the live stage.
- Apply a subtle frosted-glass pill treatment (`backdrop-filter: blur(8px)`) to
  floating corner heart and `Motion` pills over pet stages.

### Lever 4 — Content-Shaped Skeletons & Cohesive Empty States
- Upgrade `FeedStreamTab` and `PluginsPage` loading placeholders from flat
  shimmer boxes to **content-shaped skeletons** (avatar + text lines + media
  slot on Community Feed; icon square + title/subtitle + right pill on Plugins),
  matching `AgentsPage`.
- Add a subtle warm radial cushion behind `IllustratedEmpty` artwork so spot
  illustrations sit comfortably on both Light and Dark cards.

---

## 4. Illustration Asset Manifest

### A. Replace Style-Mismatched `PageHeader` Art (2 replacements)

| File | Current Problem | New Pixel-Art Replacement | Used In |
| :--- | :--- | :--- | :--- |
| `public/illustrations/community.webp` *(replaces `whats-new.webp`)* | Smooth glossy cartoon sticker; outdated "gift box + megaphone" metaphor for the 4-tab Community hub. | Cozy pixel-art trio gathered at a wooden community bulletin board with pinned pet Polaroids, a small golden trophy, and a cobalt paw ballot box. | `FeedPage` (`PageHeader`) |
| `public/illustrations/feedback.webp` | Smooth glossy cartoon sticker with noisy floating clutter; clashes with all 11 pixel dioramas. | Cozy pixel-art trio around a wooden suggestion desk with a glowing pixel lightbulb, heart-upvote sticky note, and notebook. | `FeedbackPage` (`PageHeader`) |

*(Retire `whats-new.webp` after migrating `FeedPage` and `FeedStreamTab` — verify no other caller references `"whats-new"` in `page-kit.tsx`.)*

### B. New Reusable Pixel-Art Spot Illustrations (8 compact vignettes)

All 8 are compact, uncluttered `88–104px` transparent WebP spot vignettes in
`apps/desktop/src/renderer/public/illustrations/`:

| File | Subject | Replaces / Upgrades |
| :--- | :--- | :--- |
| `empty-offline.webp` | White robo-cat gently peering at an unplugged cobalt plug & sleepy pixel Wi-Fi cloud. | Replaces duplicated `getpets.webp` / `plugins.webp` and bare text across **4 views**: `GetPetsPage` catalog error, `MarketplaceBrowser` offline, `PluginDetailPage` offline, `FeedbackPage` offline. |
| `empty-favorites.webp` | Cozy cream-and-cobalt cushion with a softly glowing pixel heart bookmark & tiny sparkle. | Replaces duplicated `getpets.webp` in `GetPetsPage` empty Favorites state. |
| `empty-community.webp` | Cozy wooden pinboard with a pixel instant camera & blank paw Polaroid ready for a first moment. | Replaces cartoon `whats-new.webp` in `FeedStreamTab` empty stream and bare `IconGift` in `FeedUpdatesTab` empty state. |
| `empty-challenges.webp` | Small wooden trophy shelf with a waiting velvet cushion, cobalt ribbon, and subtle star sparkle. | Replaces bare `IconTrophy` / `IconSparkles` in `FeedChallengesTab` and `ChallengeDetailView` empty states. |
| `empty-vote.webp` | Cozy wooden ballot box with a paw-stamped ballot card poised at the slot. | Replaces bare `IconTrophy` in `FeedPetVoteTab` when no voting round is active. |
| `empty-feedback.webp` | Cozy wooden suggestion mailbox with a warm glowing pixel lightbulb on top. | Fixes `FeedbackPage` true-empty board (which currently misuses `empty-search.webp`). |
| `empty-plugins.webp` | Open pixel cartridge tray & tiny wooden toolkit ready to slot in a first plugin. | Replaces duplicated `plugins.webp` in `PluginsPage` empty installed, `MarketplaceBrowser` empty catalog, and plain `.cc-empty` in `TeamPluginsSection`. |
| `empty-checkins.webp` | Open pixel journal beside a warm steaming mug with a tiny pixel heart puff. | Upgrades bare `IconHeartHandshake` in `ManagerCheckInHistoryList` empty history. |

### C. Smart Reuse of Existing Pixel Assets (Zero New Files Needed)

| Existing Asset | Where to Wire It |
| :--- | :--- |
| `public/studio/cat-wave.webp` | Quiet `56px` welcoming mascot cameo at the top of `StudioSignInDialog` (shared auth gate across Studio, Community, and Feedback). |
| `public/illustrations/empty-search.webp` | Wire into `FeedbackPage` filtered/search empty state (currently has zero art!) and `ConversationArchiveSection` search no-matches. |
| `public/illustrations/empty-companions.webp` | Reuse for `TeamPetsSection` empty state (currently a bare `.cc-empty` box). |

### D. Dead / Orphaned Asset Cleanup (2 files)

| File | Action |
| :--- | :--- |
| `public/illustrations/ai-setup.webp` | Remove (non-pixel hybrid style + orphaned since `AI Setup` moved into `AgentsPage` under `agents.webp`). Remove `"ai-setup"` from `PageIllustration` once unused. |
| `public/illustrations/import.webp` | Cohesive pixel art currently unused anywhere: either wire subtly into `AddCompanionDialog`'s Import option or prune so no dead asset ships in the bundle. *(Default recommendation: prune unless used cleanly in `AddCompanionDialog`.)* |

---

## 5. View-by-View Seasoning Map

| View | Planned Seasoning Touches | Explicit Restraint (Keep Quiet) |
| :--- | :--- | :--- |
| **Sidebar & Shell** | `3px` cobalt active bar + subtle Dark-mode top highlight; soft halo ring on unread Community/Studio dots; crisp translucent rail border; gentle hover sheen on bottom `Sign in` / Account strip. | Keep nav icons strictly monochrome; no mascot art or ornamental dividers in the rail. |
| **My Pets** | Warm cobalt/cream `PageHeader` halo; companion stage lighting + soft floor shadow under sprites; frosted heart pill; when `pets.length <= 2`, show a quiet dashed `"Add a companion"` ghost card alongside installed pets so a 1-pet desktop feels curated rather than sparse. | Do not add extra stats, descriptions, or action menus to pet cards. |
| **Pet Detail** | Elevate hero `Idle` preview into a lit studio stage with floor shadow; tiny subtle playing-indicator dot beside active clip name; refined active cobalt ring on selected outfit & clip; subtle hairline separation on outfit/schedule footers. | Keep all 20 unselected animation tiles flat and quiet for fast scanning. |
| **Get Pets** | Amber-cobalt `PageHeader` halo; studio stage + floor shadow on pet tiles; frosted glass pill on floating heart & subtle cool-violet rim luster on `Motion` badge; soften secondary filter chips below primary tabs; wire `empty-offline.webp` & `empty-favorites.webp`. | No colored card fills, promo ribbons, or loud badges — pet palettes carry the color. |
| **Studio** | Dark-mode layered cobalt + warm-gold ambient glow behind the hero egg + `1px` luminous top border; unify the `1 credit · +11 credits · 12 total` pills into a tighter formula strip with soft amber coin tint; subtle top sheen on `1 / 2 / 3` step badges & gentle card hover lift. | Keep omitting `PageHeader` art when signed out so the 52/48 hero owns the focal point; no animated confetti. |
| **Community** | Replace `whats-new.webp` with pixel `community.webp` + cobalt-gold halo; give `v5.0.0` release strip a soft cobalt-to-lavender wash; stage spotlight behind `Pet Vote` sprites + `tabular-nums` pill countdown; content-shaped Feed skeletons; wire `empty-community.webp`, `empty-challenges.webp`, `empty-vote.webp`; add `cat-wave.webp` cameo in `StudioSignInDialog`. | Keep feed post cards and vote cards clean without heavy borders or decorative chrome. |
| **Plugins** | Mint-indigo `PageHeader` halo; faint uniform squircle backplate behind row icons; softer `Local` pill contrast so plugin names lead; content-shaped row skeletons; wire `empty-plugins.webp` & `empty-offline.webp`. | Keep the scannable single-column toggle list; no per-row color stripes or card expansion. |
| **Assistant** | Electric-cobalt + warm-amber `PageHeader` halo; warm concierge tint + `1px` soft gold Dark hairline on `Connect a Pet Brain` card; tactile keycap styling on `ShortcutRecorder`; brighter Dark-mode active segmented thumb; wire `empty-search.webp` on empty History search. | Keep `On the pet` toggle rows clean and utilitarian; preserve existing live-pet `ConversationArchiveSection` empty state. |
| **Agents & AI Setup** | Cyan-cobalt `PageHeader` halo; crisp semantic emerald status dot/tint on `Ready` pills (so `Ready` scans instantly vs. slate `Needs setup` & amber `Needs update`); tiny selected-pet avatar inside `Pet that reacts` bar; softly recessed terminal well on AI Setup prompt block + `1px` top hairline on the 4 capability cards + glowing emerald dot on `Ready via bundled OpenPets CLI`. | Keep coding-agent brand logos strictly monochrome; no gimmicky terminal scanlines; keep 64px idle activity bar compact. |
| **Teams** | Sky-peach `PageHeader` halo; gentle top-down cobalt atmospheric wash + Dark-mode top hairline on the Join invitation card; Studio-matched circular cobalt `1 / 2 / 3` step badges with whisper-thin connectors; tinted shield icon in privacy footer; wire `empty-companions.webp`, `empty-plugins.webp`, and `empty-checkins.webp`. | Keep unenrolled view to one serene card; do not pad empty lower space with marketing upsells. |
| **Settings** | Slate-cobalt `PageHeader` halo; `1px` Dark-mode top specular hairline on section cards; refine saved confirmation toast (`Appearance saved.`) into a sleeker inline status pill with emerald check icon; crisp Dark-mode `Appearance` active thumb; subtle disabled button tone in Light mode. | Keep Settings the quietest, most predictable macOS-native view in the app; no decorative art or row color accents. |
| **Feedback** | Replace cartoon `feedback.webp` with pixel `feedback.webp` + warm lightbulb-amber halo; subtle warm radial cushion behind empty-state art; quiet emerald indicator dot on `Shipped` toggle; wire `empty-feedback.webp` (empty board), `empty-search.webp` (filtered empty), and `empty-offline.webp` (offline). | Keep filter toolbar light and calm; never duplicate the primary `+ Share feedback` CTA inside empty states. |

---

## 6. Phased Delivery & Verification Gates

1. **Phase A — Pixel-Art Asset Generation & Visual Review**:
   - Generate the 2 replacement `PageHeader` dioramas (`community.webp`, `feedback.webp`) and 8 spot illustrations (`empty-offline.webp`, `empty-favorites.webp`, `empty-community.webp`, `empty-challenges.webp`, `empty-vote.webp`, `empty-feedback.webp`, `empty-plugins.webp`, `empty-checkins.webp`) matching the exact pixel-art trio house style.
   - Run transparent background cleanup (Recraft where needed) and inspect every asset on Light and Dark backgrounds before wiring.
   - Clean up retired/orphaned assets (`whats-new.webp`, `ai-setup.webp`, and `import.webp` if unused).
2. **Phase B — Cross-Cutting Surface, Stage, Halo & Skeleton Tokens**:
   - Implement Levers 1–4 in `shell/control-center.css` and `shell/page-kit.tsx` (per-section `--cc-hero-halo`, Dark-mode specular hairlines, sidebar active bar & dot halo, studio stage lighting + floor shadow, frosted floating pills, `IllustratedEmpty` radial cushion, and content-shaped skeletons).
3. **Phase C — Per-View Seasoning & Illustration Wiring**:
   - Wire all new/reused illustrations and per-view surface touches across all 12 views + `StudioSignInDialog`, keeping i18n keys clean (`check-architecture.mjs` = 0 dead keys) and updating `apps/desktop/src/renderer/src/codemap.md`.
4. **Phase D — Light/Dark `@2x` Visual Sweep & Greptile Review Loop**:
   - Capture Light & Dark `@2x` Electron screenshots (`1180×800` & `900×720`) covering every updated page and key empty states, run visual QA inspection, run `greptile review --json` to clean, and pass `lint`, `typecheck`, `test`, `pnpm docs:build`, and `git diff --check`.

---

## 7. Delivery Status

All 4 phases delivered and verified:

- **Decisions confirmed**: pruned unused `import.webp`, orphaned `ai-setup.webp`, and retired `whats-new.webp`; included the quiet dashed `"Add a companion"` ghost card on `My Pets` when `pets.length <= 2`.
- **Phase A (Assets)**: Generated and Recraft-cleaned all 10 transparent `560px` WebP pixel-art illustrations (`community`, `feedback`, `empty-offline`, `empty-favorites`, `empty-community`, `empty-challenges`, `empty-vote`, `empty-feedback`, `empty-plugins`, `empty-checkins`), verified on Light (`#FFFFFF`) and Dark (`#1B202C`).
- **Phase B (Surface, Stage & Halo System)**: Added per-section `--cc-hero-halo` ambient glows, machined Dark-mode top specular hairlines, `3px` active sidebar bar + unread dot halo, studio stage lighting + floor contact shadows, frosted corner pills, `IllustratedEmpty` radial cushion, `PageNotice` success check icon, emerald dot on `Ready` status pills, and keycap depth on `ShortcutRecorder`.
- **Phase C (Per-View Wiring)**: Wired all new/reused pixel-art illustrations (`cat-wave.webp` cameo in `StudioSignInDialog`, `empty-search.webp` in Feedback filtered empty & Assistant History search, `empty-companions.webp` in Team Pets), content-shaped skeletons on Community Feed & Plugins, uniform squircle backplates on Plugins icons, warm concierge tint on Assistant readiness banner, recessed terminal well & glowing CLI dot on AI Setup, atmospheric Join card & circular step numbers on Teams, and `Shipped` status dot on Feedback.
- **Phase D (Visual Sweep & Greptile Review)**: Verified via Light/Dark `@2x` Electron screenshot sweep and `greptile review --json`.
