# Community Hub & Feed

The v5.0.0 Control Center **Community** hub (internal route `feed`, legacy alias `whats-new`) unifies live community Moments, art-directed **Challenges**, weekly **Pet Vote**, official **Updates**, an idle-friendly **Notification Bell**, and expressive **User Profiles** into a single primary sidebar destination — keeping `Companions` as the default landing route and `Feedback` separate. See [Community Hub & Challenges (`docs/challenges.md`)](./challenges.md) for the full product vision, structured challenge contract, and Studio Admin authoring specification.

## Product direction

- **Single primary destination (`Community`)** positioned in the primary sidebar right after `Companions`, with a quiet dot indicator driven by `use-community-attention.ts` (personal unread notifications, unseen official announcements, or newly opened Pet Vote / Featured Challenge cleared on visit).
- **Four focused tabs** in a full-width tab bar row cleanly separated from the header controls (`+ Post Moment`, `Refresh`, `NotificationBellPopover`, and Your Profile `@username` chip / `Sign in`):
  - **`Feed`** — enforces a strict three-tier visual budget:
    - *Slot 0 (Smart Yielding Hero, max 1 card)*: pinned unseen official announcement → open unvoted Pet Choice ballot → unentered featured active consumer challenge → collapsed when done.
    - *Slot 1 (Compact "Happening Now" rail)*: clickable event pills for live events NOT currently occupying Slot 0.
    - *Chronological stream*: official `showInFeed` announcements, Moments, Shared Pets, Payoff Celebrations (completed Pet Choice & ready Photo Contest companions), and selective `MotionDropsCard` only for active unclaimed `limited_claim` drops.
  - **`Challenges`** — four auto-hiding consumer lanes (`?surface=community`, excluding Plugin Hackathons which stay in `Plugins` / `/plugins/hackathon`): Flagship Hero Event, More Live Now, Judging & Coming Soon, and Hall of Fame. Clicking any card opens the in-app `ChallengeDetailView` (threshold-gated Top 3 Podium at `>= 5` entries with full actions retained on leading cards, `Most Hearted` / `Newest` sorting, `"Your Entry"` status bar, and native `ChallengeEnterDialog` / `"Post & Enter"` with `409` partial-success recovery).
  - **`Pet Vote`** — dedicated weekly Pet Choice home (`FeedPetVoteTab`) with deterministic candidate ordering, Payoff Celebration spotlight, Past Winners 1-click install, and a footer link into `Feedback (Pets)`.
  - **`Updates`** — official releases, changelogs, and announcements (`announcements/v2.json` + app update banner). Legacy `"whats-new"` routes and `"all"` feed filters alias cleanly to `Community -> Updates` / `Community -> Feed`.
- **In-app User Profiles & Pet-Only Avatars** — `CreatorProfileView` (cover, pet-only avatar, animated Featured Companion hero, static grid thumbnails, smart `Pets` vs `Moments` default tab, `Trophies & Badges` shelf with keepsakes, and `Report` action) plus `EditProfileDialog` (display name, `@username` with mid-session rebind, bio, cover upload/remove, Featured Companion + 1-click active Desktop pet sync, pet-only avatar picker).
- **Desktop Pet ↔ Community bridge** — right-clicking any desktop companion exposes `"Share a Moment…"`, preserving `preTaggedPetId` across cold Control Center launch and lazy Google/Email sign-in detours.
- **Zero-login browsing & pure user surface** — anonymous users browse all tabs, profiles, galleries, and comments, copy canonical `https://openpets.dev/...` share links, and 1-click install community pets. Desktop Control Center and public Studio views carry zero admin UI or Karma/XP points.

## Ownership & architecture

| Layer | Owner | Responsibility |
| :--- | :--- | :--- |
| Pure contract & parsers | `apps/desktop/src/studio-contract.ts` | Feed/Auth/Ballot/Comment types, strict runtime parsers, Studio media URL allowlist, canonical `openpets.dev` share-link builder. |
| PKCE link parser | `apps/desktop/src/studio-auth-link-protocol.ts` | Electron-free parser for `openpets://studio-auth?code=...&nonce=...` deep links. |
| Encrypted session store | `apps/desktop/src/studio-session.ts` | OS-keychain (`safeStorage`) bearer token persistence (`studio-session.enc`), cached public account summary, pending PKCE verifier/nonce state, `401` auto-invalidation, and session-change notifications. |
| Bounded HTTP client | `apps/desktop/src/studio-client.ts` | Main-process HTTPS client targeting `studio-api.openpets.dev` with timeouts, response byte caps, `redirect: "error"`, optional Bearer auth, and multipart image uploads. |
| Control Center IPC | `apps/desktop/src/control-center/control-center-feed-ipc.ts` | Sender-authorized IPC handlers (`openpets:studio-*`, `openpets:feed-*`), staged image-upload handles (no raw filesystem paths over IPC), origin-locked community pet ZIP installs, challenge entry/photo endpoints, creator profile/cover/preferences IPC, Notification Bell endpoints, and Studio web deep-link validation. |
| Renderer timeline & UI | `apps/desktop/src/renderer/src/feed/*` | 4-tab `FeedPage` (`Community`), pure timeline composer (`feed-timeline.ts`), `use-community-attention.ts`, `NotificationBellPopover`, `FeedChallengesTab`, `ChallengeDetailView`, `ChallengeEnterDialog`, `FeedPetVoteTab`, `CreatorProfileView`, `EditProfileDialog`, `challenge-theme.ts` (8 bundled WebP covers + Light/Dark theme classes), `FeedBallotCard`, `MotionDropsCard`, `FeedItemCard`, `FeedCommentsDialog`, `MomentComposerDialog`, `StudioSignInDialog`. |
| Studio API & web handoff | `web/studio/studio/api/auth.py`, `web/studio/studio/accounts/google.py`, `web/app/pages/studio/sign-in.vue`, `web/studio/studio/catalog.py`, `web/studio/studio/api/social_views.py`, `web/studio/studio/api/motion_unlocks.py` | PKCE single-use desktop Google OAuth exchange (`POST /api/auth/desktop/exchange`), Motion catalog ref + verified rarity/edition resolution in Moments/Feed, and signed-in Motion unlock/claim endpoints (`GET /api/motion-unlocks`, `POST /api/motion-unlocks/claim`). |

## Security & operational invariants

- **No raw bearer tokens in the renderer or OS URLs.** The bearer token never leaves the main process; `openpets:studio-session-get` returns only public profile summary and provider availability. Google desktop OAuth passes a short-lived (60 s), single-use PKCE exchange code through `openpets://studio-auth` and verifies `SHA-256(codeVerifier)` server-side.
- **Control Center CSP stays locked (`connect-src 'self'`).** All Studio API calls and uploads go through main-process IPC. Studio images (`atlas.webp`, `avatar.webp`, uploaded Moment images, Pet Choice portraits, Marketplace media) are allowlisted explicitly in `PetSprite.tsx` and `studio-contract.ts` by exact Studio API host and path prefix.
- **Community pet installs stay origin-locked.** `openpets:feed-install-community-pet` validates the project ID and downloads strictly from `${marketplaceOrigin()}/api/community/${projectId}/download` through the shared `installPetFromZipUrlWithResult()` pipeline (25 MB cap, ZIP validation, atomic install transaction, pinned-pet sync, dashboard refresh). The installed pet records its Studio project, so Community, Studio and Get pets agree on what is already added.
- **Offline resilience.** If `studio-api.openpets.dev` is unreachable, the Feed still renders official announcements (cached or bundled v5 fallback) and Motion Drops with a non-blocking retry notice for community items.

## Delivery & verification

All four phases are implemented and verified:

1. **Phase 1 (desktop foundation)**: `studio-contract.ts`, `studio-auth-link-protocol.ts`, `studio-session.ts`, `studio-client.ts`, plus behavior tests (`studio-contract.test.ts`, `studio-auth-link.test.ts`, `studio-session.test.ts`, `studio-client.test.ts`).
2. **Phase 2 (IPC, routing, deep links, preload)**: `control-center-feed-ipc.ts`, `"whats-new"` → `Feed -> Updates` route aliasing in `control-center-route.ts`, `openpets://studio-auth` routing in `lifecycle.ts`/`main.ts`/`windows.ts`, preload bridge in `control-center-preload.cjs`, Studio media allowlist in `PetSprite.tsx`, plus `control-center-feed-ipc.test.ts` and `control-center-route.test.ts`.
3. **Phase 3 (unified Feed UI & shell consolidation)**: `feed-timeline.ts`, `renderer/src/feed/*`, reusable `AnnouncementFeedCard` exported from `WhatsNewPage.tsx`, `AppShell.tsx` consolidation (`Feed` in `primaryNav`, removing standalone `What's New` sidebar item), `en.ts` i18n, plus `feed-timeline.test.ts`.
4. **Phase 4 (`web/studio` + `web/app`)**: PKCE single-use desktop Google OAuth handoff (`POST /api/auth/desktop/exchange` + `web/app/pages/studio/sign-in.vue`) and Motion catalog ref resolution (`catalog.py` + `social_views.py`) with `pytest` coverage (`web/studio/tests/test_desktop_feed_support.py`).
