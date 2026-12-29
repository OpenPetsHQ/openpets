# Control Center illustrations

This document defines the pixel-art illustrations in the OpenPets Control Center
(`apps/desktop/src/renderer/`): the house style every new one must match, and
which file is used where. The look of the interface around them (cards, fields,
buttons, menus) is described in [desktop.md](desktop.md).

---

## 1. Restraint Rules

- **Earn the space**: An illustration must turn a dead empty state into a
  welcoming moment or anchor a page header.
- **One focal point per screen**: Header dioramas and empty-state spots never
  compete with primary controls or card grids.
- **Never duplicate header art below itself**: An empty state directly under a
  `PageHeader` must use a distinct, smaller spot illustration (or quiet UI),
  never a second copy of the header diorama.
- **Keep utility chrome monochrome & quiet**: Sidebar icons, coding-agent brand
  marks, Settings rows, and Plugins rows stay crisp and restrained; warmth comes
  from companions and illustrations.
- **No light effects behind art**: Illustrations sit directly on the page or
  card, without a glow, halo, or shadow.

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

## 3. Illustration Asset Manifest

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
