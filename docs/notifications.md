---
description: "v5.0.0 plan and contracts for remote announcements and update notifications in OpenPets Desktop."
---

# Remote Announcements & Update Notifications

OpenPets v5 supports remote announcements and update notifications in Control
Center. The website repository publishes the public `announcements/v2.json`
and `updates/v1.json` feeds to `openpets.dev`.

## Why this belongs in v5.0.0

OpenPets is about to ship a steady stream of new features, companions, plugins,
and releases on top of the v5.0.0 foundation. Whatever remote-communication
contract ships inside the v5.0.0 desktop client defines what you can show to
v5.0.0 users later **without requiring another desktop release first**.

Getting this foundation right in v5.0.0 gives you:

- **Rich, flexible remote announcements** (new feature spotlights, seasonal
  events, pet/plugin drops, maintenance or migration notices) using native
  Control Center UI and remote artwork hosted on `openpets.dev`.
- **First-class remote update notifications** with structured release
  highlights, custom artwork, urgency levels, per-OS download links, and
  respectful snooze/skip controls — instead of burying updates in Settings and
  the tray menu.
- **Strict user-respect invariants** so notifications feel polished and helpful,
  never spammy or focus-stealing.

## Changes in v5.0.0

| Capability | Before v5 | v5.0.0 |
| --- | --- | --- |
| Remote announcements | `announcements/v1.json`; 3 themes (`halloween`, `celebration`, `update`); plain text; modal + permanent banner; external `openpets.dev` CTA only | Flexible presentation modes (`modal`, `banner`, `modal+banner`), highlights, `image.fit` (`cover`/`contain`), broader themes, light/dark Control Center styling, in-app route + external CTAs, OS & locale targeting |
| Update detection | `update-checker.ts` queries GitHub `releases/latest` once at startup; shown only in tray menu & Settings | Primary `updates/v1.json` manifest on `openpets.dev` (with GitHub Releases fallback), periodic re-checks, structured highlights & hero image, urgency control, Control Center sidebar pill + banner/modal, snooze & skip |
| Dialog coordination | `WhatsNewDialog` gates `AnnouncementsHost` via `whatsNewSettled` | Single Control Center priority queue: **What's New > Update prompt > Announcement modal** (max one modal per open) |

## Three distinct lanes

Keep these three concerns separate so their lifecycles and dismissal rules never
collide:

1. **What's New (bundled, post-update)** — lives in `src/whats-new.ts` and
   `renderer/src/whats-new/WhatsNewDialog.tsx`. Runs once *after* a user
   installs a new version. Keyed by app version.
2. **Update Notifications (remote, pre-update)** — informs users that a newer
   OpenPets version is available and why it is worth updating. Keyed by target
   version + snooze/skip state.
3. **Remote Announcements (remote, version-independent)** — campaigns, feature
   spotlights, seasonal events, pet/plugin drops, or notices. Keyed by campaign
   `id`.

## Cross-cutting invariants

- **Never steal focus.** Neither announcements nor update notifications may open
  or focus Control Center uninvited, or pop a window over the user's work.
- **At most one auto-opened modal per Control Center session.** Precedence on
  Control Center open:
  1. What's New (if unseen for the running version)
  2. Update prompt (if a `prompt`-level update is available and not snoozed or
     skipped)
  3. Announcement modal (highest-priority unseen eligible announcement whose
     presentation includes `modal`)
- The modal decision waits for the opening update refresh if one is needed.
  The existing status stays visible while the refresh runs. Update results
  received after the opening decision are shown through the sidebar and banners.
- **Native UI only.** Feeds supply structured data and `openpets.dev` image
  URLs — never remote HTML, CSS, or JavaScript.
- **Main process is the sole authority.** The main process owns HTTP fetches,
  size/timeout bounds, schema validation, targeting evaluation, dismissal/snooze
  persistence, and link/navigation execution. The Control Center renderer only
  consumes validated snapshots over narrow preload IPC.
- **Non-blocking & offline-safe.** Network failures, timeouts, or invalid remote
  payloads never block desktop startup or Control Center rendering.
- **Atomic, bounded local state.** Dismissal and snooze state uses temp-write +
  rename with capped ID/version history.
- **CSP alignment.** Both `apps/desktop/vite.config.ts` and
  `apps/desktop/src/renderer/index.html` permit `https:` in both `img-src` and
  `media-src` so remote images, animated WebPs, and self-hosted HTTPS MP4/WebM
  demo videos render cleanly while `default-src 'none'`, `script-src 'self'`,
  and `frame-src 'none'` stay strict.

---

## Pillar 1: Remote Announcements (`announcements/v2.json`)

### Feed endpoint & compatibility
- **v5.0.0 client endpoint:** `https://openpets.dev/announcements/v2.json`
- Older released apps continue reading `https://openpets.dev/announcements/v1.json`
  unaffected. v5.0.0 does not need to carry legacy v1 parsing in its runtime
  path.

### Feed contract

Top-level object:
- `schemaVersion`: `2`
- `announcements`: array of `Announcement` items (unique `id`s; individual malformed or duplicate items are skipped instead of rejecting the entire feed, and there is no artificial post-count or byte cap)

Per-announcement fields:

| Field | Type | Purpose |
| --- | --- | --- |
| `id` | `string` (non-empty, no spaces/slashes) | Dismissal & feed-read identity. Editing copy under the same `id` does not re-trigger a dismissed modal. |
| `startsAt` | ISO-8601 UTC timestamp | Earliest time the entry is eligible. |
| `publishedAt` | ISO-8601 UTC timestamp (optional) | Display date and chronological sort key in **What's New** (defaults to `startsAt`). |
| `expiresAt` | ISO-8601 UTC timestamp (optional) | Automatic stop time; evaluated live on cached data too. For `category: "event"`, renders a localized *"Ends …"* badge while active. |
| `minVersion` / `maxVersion` | semver string (optional) | Inclusive app-version targeting. |
| `platforms` | `("darwin" \| "win32" \| "linux")[]` (optional) | Restrict to specific OSes (omitted = all platforms). |
| `priority` | finite number (optional, default `0`) | Tie-breaking when multiple announcements are active. |
| `pinned` | `boolean` (optional, default `false`) | Pins an active competition, vote, or milestone at the top of **What's New** until expired or unpinned. |
| `presentation` | `"feed" \| "modal" \| "banner" \| "modal+banner"` | `"feed"` appears quietly in **What's New** (with a calm sidebar unread dot) and never pops a modal or banner. |
| `showInFeed` | `boolean` (optional, default `true`) | Set `false` to exclude transient maintenance banners from **What's New**. |
| `bannerDismissible` | `boolean` (optional, default `true`) | Lets users close the Control Center banner so it is not stuck until `expiresAt`. |
| `theme` | `"feature" \| "launch" \| "update" \| "celebration" \| "halloween" \| "holiday" \| "notice"` | Selects bundled light/dark visual accents; unknown future themes fall back to `"feature"`. |
| `category` | `"release" \| "pet" \| "outfit" \| "plugin" \| "feature" \| "event"` (optional) | Powers category filter pills in **What's New** (inferred from `theme` when omitted). |
| `version` | `string` (optional) | Version pill shown on release posts (e.g. `"5.1.0"`, `"5.1.0-beta.1"`). Also deduplicates the bundled offline `5.0.0` fallback card. |
| `eyebrow` | `string` | Free-form badge/label (e.g. `"New Pet"`, `"New Outfits"`, `"Studio Competition"`). |
| `title` | `string` | Headline. |
| `body` | `string` | Main copy. |
| `highlights` | `string[]` (optional) | Bullet highlights rendered under the body (no artificial count/length cap). |
| `image` | `{ url, alt?, fit?: "cover" \| "contain" }` (optional) | Any `https:` image (PNG, WebP, animated WebP, JPG). `cover` fills a 16:9 hero stage; `contain` preserves transparent cutouts & animated pets without cropping. |
| `video` | `{ url, poster?, alt?, autoplay?, loop? }` (optional) | Any self-hosted `https:` MP4/WebM video rendered via native `<video controls playsInline preload="metadata">` (muted `autoplay` respects `prefers-reduced-motion`). |
| `gallery` | `AnnouncementImage[]` (optional) | Responsive multi-tile image showcase for outfit packs, pet drops, or competition nominees. |
| `cta` | `AnnouncementAction` (optional on `"feed"`, required on `"modal"`/`"banner"`/`"modal+banner"`) | Primary button action. |
| `secondaryCta` | `AnnouncementAction` (optional) | Optional secondary button action. |
| `locales` | `Record<string, Partial<LocalizedCopy>>` (optional) | Optional per-locale overrides (`eyebrow`, `title`, `body`, `highlights`, `ctaLabel`, `secondaryCtaLabel`, `imageAlt`, `videoAlt`, `galleryAlts`) resolved by the host (`exact → base language → English`). |

### Action types (`AnnouncementAction`)

- **External URL:** `{ type: "external", label: string, url: string }` — any `https:` URL (Studio, competitions, Discord, YouTube, X, GitHub, creator pages) opened via `external-url-opener.ts`.
- **In-app navigation (with deep-linking):** `{ type: "navigate", label: string, route: AnnouncementRoute, petId?, pluginId?, tab?, challengeSlug?, creatorUsername? }`:
  - `route: "feed"` + optional `tab: "feed" | "challenges" | "pet-vote" | "updates"`, `challengeSlug`, and `creatorUsername` → opens the matching **Community** tab, in-app Challenge detail view, or Creator Profile directly (legacy `"whats-new"` and `feedFilter: "all"` remain accepted aliases).
  - `route: "get-pets"` + `petId` → opens `PetDetailPage` directly (resolving paginated Classic pages or refreshing the Motion catalog on demand if needed).
  - `route: "pets"` + `petId` → opens that pet's detail & Outfit panel directly (falling back to catalog preview if not installed yet).
  - `route: "plugins"` + `pluginId` (and optional `tab: "installed" | "browse"`) → opens the installed plugin dialog, or switches to Marketplace **Browse** and opens that plugin's detail modal directly.
  - `route: "assistant"` + `tab: "providers"` → opens Assistant → Providers.
  - Any top-level Control Center route (`pets`, `get-pets`, `plugins`, `assistant`, `ai-setup`, `integrations`, `teams`, `feed`, `whats-new`, `feedback`, `settings`).
- **Native Update:** `{ type: "update", label: string }` — opens the native `UpdateModal` right from a Release card.

### Control Center **What's New** page & read tracking
- Dedicated sidebar destination **`What's New`** (`route: "whats-new"`) in secondary nav above **Settings**, with a subtle unread dot whenever unseen feed items exist.
- Local state file: `userData/announcements.json` (atomic write, no artificial byte cap or 200-item history truncation).
- Tracks `dismissedModalIds`, `dismissedBannerIds`, and `seenFeedIds` independently:
  - Opening **What's New** highlights newly arrived items with a `"New"` pill for that visit and calls `markFeedSeen` so the sidebar dot clears immediately and persists across restarts.
  - When offline (or before a remote `5.0.0` release post is published), **What's New** renders a bundled `v5.0.0` fallback release card (never counted toward unread badges).
  - Switching Control Center language re-fetches and re-localizes feed cards, dates, modals, and banners immediately.

### Example `announcements/v2.json` entries

```json
{
  "schemaVersion": 2,
  "announcements": [
    {
      "id": "drop-capybara-motion",
      "startsAt": "2026-06-01T00:00:00Z",
      "publishedAt": "2026-06-01T12:00:00Z",
      "presentation": "feed",
      "theme": "launch",
      "category": "pet",
      "eyebrow": "New Pet",
      "title": "Meet Capybara (Motion)",
      "body": "A chill desktop companion with 4 cozy outfits and water-splash tricks.",
      "video": {
        "url": "https://cdn.openpets.dev/drops/capybara-demo.mp4",
        "poster": "https://cdn.openpets.dev/drops/capybara-poster.webp",
        "autoplay": true,
        "loop": true
      },
      "cta": {
        "type": "navigate",
        "label": "View Capybara",
        "route": "get-pets",
        "petId": "capybara-motion"
      },
      "locales": {
        "es": {
          "eyebrow": "Nueva Mascota",
          "title": "Conoce a Capybara (Motion)",
          "ctaLabel": "Ver Capybara"
        }
      }
    },
    {
      "id": "studio-summer-contest-2026",
      "startsAt": "2026-06-01T00:00:00Z",
      "expiresAt": "2026-06-30T23:59:59Z",
      "pinned": true,
      "presentation": "feed",
      "theme": "celebration",
      "category": "event",
      "eyebrow": "Studio Competition",
      "title": "Summer Companion Design Contest",
      "body": "Create your own desktop pet in Studio — community favorites get featured in Get Pets.",
      "cta": {
        "type": "external",
        "label": "Enter in Studio",
        "url": "https://openpets.dev/studio"
      }
    }
  ]
}
```

---

## Pillar 2: Remote Update Notifications (`updates/v1.json`)

### Feed endpoint & fallback
- The Stable channel uses `https://openpets.dev/updates/v1.json` for manual
  update offers (128 KiB and a 6-second deadline). If the manifest is
  unavailable, it checks GitHub Releases. The Beta channel selects its
  release through GitHub Releases.
- On installations that update in place, the native updater selects the
  release. The manifest supplies presentation details when its version matches
  that release. See [Auto-updates](/auto-updates).
- A newer final release is available to users running a prerelease with the
  same version number.

### Feed contract

Top-level object:
- `schemaVersion`: `1`
- `latest`: `ReleaseManifest`

`ReleaseManifest` fields:

| Field | Type | Purpose |
| --- | --- | --- |
| `version` | Stable `major.minor.patch` version | Target release. A final release is available to users running a prerelease with the same version number. |
| `publishedAt` | ISO-8601 UTC timestamp | Release date. |
| `urgency` | `"quiet" \| "banner" \| "prompt"` | Controls visibility: `quiet` = sidebar pill + tray + Settings; `banner` = adds a Control Center top/bottom strip; `prompt` = eligible to auto-open the update modal when Control Center opens. |
| `minPromptVersion` / `maxPromptVersion` | semver string (optional) | Optional targeting so you can prompt older versions more strongly while keeping recent versions quiet. |
| `eyebrow` | `string` (optional, max 80 chars) | E.g. `"OpenPets 5.1 is here"`. |
| `title` | `string` (max 160 chars) | Update headline. |
| `summary` | `string` (max 1000 chars) | Short description of why this update matters. |
| `highlights` | `string[]` (optional, up to 5 items, max 140 chars each) | Bullet highlights shown in the update modal. |
| `image` | `{ url, alt, fit?: "cover" \| "contain" }` (optional) | Optional release hero banner or illustration from `openpets.dev` / `*.openpets.dev`. |
| `releaseNotesUrl` | `string` | Allowlisted `openpets.dev` or `github.com/OpenPetsHQ/openpets/releases/...` URL. |
| `downloads` | `{ darwin?, win32?, linux?, default }` (optional) | Optional per-OS direct download / release URLs (allowlisted hosts only). |

### Check cadence & caching
- The unified coordinator runs the startup check after a short delay and
  schedules periodic checks at a jittered four-hour interval.
- **Control Center open:** if the last check is older than 1 hour, trigger a
  background refresh without blocking initial render.
- **Manual check:** Settings → General → "Check for updates" checks the app,
  plugin, and pet lanes immediately.

### User controls & local state
- Local state file: `userData/update-preferences.json` (atomic write):
  - `skippedVersion?: string` — user clicked "Skip v5.1"; suppresses the modal
    and banner for `5.1`, automatically resets when `5.2` arrives. The quiet
    Settings row and tray menu still show that `5.1` is available if they change
    their mind.
  - `snoozedVersion?: string` and `snoozedUntil?: number` — user clicked
    "Remind me later"; suppresses the modal/banner for 3 days.
- Download, snooze, and skip actions target the version shown in the UI. A
  refresh keeps the current offer actionable until its result arrives. If the
  offer changes before an action starts, the host rejects the stale action.

### UI surfaces for updates
1. **Control Center sidebar footer pill (`AppShell.tsx`):** whenever
   `state === "available"` (even if snoozed or quiet), show a compact, calm
   `"Update v5.x"` button pinned at the bottom of the sidebar. Clicking it opens
   the rich Update Modal on demand.
2. **Update Modal (`UpdateModal.tsx`):** matches the Control Center visual
   system (light & dark themes), displays optional hero artwork, headline,
   summary, highlights list, and three clean actions:
   - **Download update** starts an in-place download on supported installs.
     **Get update** opens the platform download or release page on other installs.
   - **Remind me later** (snooze 3 days)
   - **Skip this version** (quiet text button)
3. **Control Center update banner:** shown for `banner` urgency (or after a
   `prompt` modal is closed without skipping/snoozing) unless dismissed/snoozed.
   Both promotional banners wait while a notification dialog is open.
4. **Tray menu & Settings → General:** retain their existing entries, now backed
   by the richer `UpdateStatus` snapshot.

---

## Authoring & preview workflow

To make designing and shipping announcements and update notices fast and safe:

- **Local preview override (dev only):**
  - `OPENPETS_ANNOUNCEMENTS_PREVIEW=1` (built-in sample) or
    `OPENPETS_ANNOUNCEMENTS_PREVIEW=/path/to/local.json` to preview any exact
    announcement payload inside the running Control Center.
  - `OPENPETS_UPDATE_PREVIEW=1` or `OPENPETS_UPDATE_PREVIEW=/path/to/update.json`
    to preview the sidebar pill, banner, and Update Modal without cutting a
    GitHub release. Invalid preview files show an update error in Settings.
- **Validation script:** a small schema-check script run before publishing
  `announcements/v2.json` or `updates/v1.json` to `openpets.dev` so invalid
  timestamps, bad URLs, oversized text, or duplicate IDs are caught locally.

---

## Planned module ownership & delivery passes

### Module ownership (desktop)
- **Announcements:**
  - `apps/desktop/src/announcements-contract.ts` — v2 feed & snapshot types
  - `apps/desktop/src/announcements-core.ts` — pure validation, locale
    resolution, platform/version/time targeting, and priority selection
  - `apps/desktop/src/announcements-service.ts` — bounded fetch, cache, local
    preview override, atomic modal/banner dismissal persistence, and action
    execution
  - `apps/desktop/src/control-center-announcements-ipc.ts` — narrow Control
    Center IPC bridge
  - `apps/desktop/src/renderer/src/announcements/` — `AnnouncementsHost.tsx`,
    `AnnouncementsModal.tsx`, and dismissible `AnnouncementBanner.tsx`
- **Updates:**
  - `apps/desktop/src/update-contract.ts` — `ReleaseManifest`, enriched
    `UpdateStatus`, and snooze/skip snapshot types
  - `apps/desktop/src/update-checker.ts` — manifest retrieval, preview, and
    snooze/skip persistence. The unified coordinator schedules the app updater,
    which selects releases through the native updater or remote release data.
  - `apps/desktop/src/control-center-updates-ipc.ts` (or existing `windows.ts`
    update handlers) — snapshot, check, open download, snooze, skip
  - `apps/desktop/src/renderer/src/updates/` — `UpdateHost.tsx`,
    `UpdateModal.tsx`, and sidebar pill in `shell/AppShell.tsx`

### Delivery passes

1. **Pass 1 — Contracts & Main-Process Services**
   - Upgrade `announcements-contract.ts`, `announcements-core.ts`, and
     `announcements-service.ts` to v2 (presentation modes, `highlights`,
     `image.fit`, `platforms`, `locales`, `external`/`navigate` CTAs, separate
     modal/banner dismissal, local JSON preview).
   - Add `updates/v1.json` support and atomic snooze/skip state. The unified
     coordinator runs periodic checks for all update lanes.
   - Unit tests for pure validation, targeting, precedence, snooze/skip expiry,
     and fallback behavior.
2. **Pass 2 — Control Center UI & Arbitration**
   - Unify modal arbitration in `renderer/src/main.tsx` (`What's New > Update
     prompt > Announcement modal`).
   - Redesign `AnnouncementsModal` + `AnnouncementBanner` for light/dark Control
     Center themes, `highlights`, `image.fit`, secondary CTA, and in-app route
     navigation.
   - Add sidebar footer update pill in `AppShell.tsx` and `UpdateModal.tsx`.
3. **Pass 3 — Web Feeds, Docs & Preview Verification**
   - Publish initial empty/baseline `announcements/v2.json` and `updates/v1.json`
     in `web/public/` with schema validation.
   - Verify visually in Control Center (light & dark themes) using local preview
     JSONs with both `cover` banners and `contain` illustrations.
   - Update `docs/desktop.md` and `apps/desktop/src/codemap.md` once shipped.

## Locked v5.0.0 decisions

- **Surfaces:** Control Center + Tray only (no pet speech bubbles; never steals
  focus).
- **Update feed:** Stable manual offers use `updates/v1.json` with GitHub
  Releases fallback. In-place offers use native release selection.
- **Snooze duration:** 3 days for "Remind me later"; "Skip version" resets
  automatically on the next release.
- **In-app CTAs:** Supported in v5.0.0 alongside allowlisted external links.
- **Localization:** Optional `locales` map supported in v5.0.0 with English
  fallback; UI chrome uses `cc.updates.*` / `cc.announcements.*` keys.
