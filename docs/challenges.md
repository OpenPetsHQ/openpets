---
description: "v5.0.0 cohesive Community Hub IA (Feed, Challenges, Pet Vote, Updates), art-directed Challenges contract, Notification Bell, native User Profiles, and Studio Admin authoring."
---

# Community Hub: Challenges, Pet Vote, Profiles & Activity (`v5.0.0`)

> **Status: Shipped in `v5.0.0`.** All five implementation phases are complete across `web/studio`, `web/app`, `apps/desktop`, and `docs/`. Note: `/studio/**` routes run with `ssr: false` in `web/nuxt.config.js`, so non-JS link crawlers require an edge/worker OpenGraph HTML handler as a follow-up if full social unfurling is desired for dynamic routes.

OpenPets `v5.0.0` turns Control Center's social home into a cozy, inclusive **Community** hub (**`Feed`** · **`Challenges`** · **`Pet Vote`** · **`Updates`**) paired with a lightweight **Notification Bell** and expressive **User Profiles** — backed by a unified contract shared across `web/studio`, `web/app`, and `apps/desktop`, while keeping all administration cleanly inside Web Studio Admin (`/studio/admin`).

---

## 1. Product Vision, Community Tone & Why This Ships in `v5.0.0`

Challenges, Pet Voting, Activity Notifications, and User Profiles are not post-launch extras — together they form the core belonging and organic growth loop for `v5.0.0`:

> *Feel welcome and at home → browse live events and creators → share a Moment or enter a challenge in 30 seconds straight from your desktop pet → get notified when people heart, comment, or cheer you on → showcase your companion, badges, and trophies on your profile → share rich preview links externally so friends meet your pet and download OpenPets v5.*

### Product & community principles

- **A cozy pet neighborhood, not a social clout race:** Every screen passes one simple gut test: *does this make people love their desktop companion more, or feel like managing another social media account?* Keep the tone warm, playful, and low-pressure — like a cozy pet park and scrapbook, never a popularity contest.
- **Warm, helpful, caring, and inclusive:** Empty states, comment prompts (*"Leave a kind note or ask about their setup…"*), onboarding steps, and challenge cards use encouraging, human language. New desktop users feel invited to belong right away.
- **Lead with tangible pet rewards & community pride:** Everyday desktop users care about winning an exclusive outfit or rare companion, seeing a real-life pet turned into a pixel companion for everyone, and being celebrated in the Hall of Fame. Treat Studio Credits as a quiet bonus rather than the main headline.
- **Zero paywall for belonging:** Free desktop users with **0 Studio credits** can browse everything signed out, sign in effortlessly, customize a full profile (handle, bio, cover, featured companion, pet avatar), vote in Pet Choice, post desktop Moments, enter Photo & Showcase challenges, receive activity notifications, and earn badges or Motion trophies.
- **Pet-first focus (no developer noise):** Keep `Community -> Challenges` **100% about pets, owners, and creativity**. **Plugin Hackathons** (`plugin` challenges) live naturally inside **`Plugins`** (and `/plugins/hackathon` on web) so everyday Windows/macOS users aren't greeted by SDK4/GitHub builder prompts in their cozy pet hub.
- **Fairness & anti-empty-room discipline:** Focus on **1–2 active consumer challenges at a time** at launch so entries concentrate in lively rooms; hide empty sections rather than showing blank shelves; surface **`Newest`** alongside **`Most Hearted`** so late entrants still get discovered; and recognize participation keepsakes on flagship events.
- **Quiet-by-default desktop presence:** Companions never interrupt work with unsolicited popups. Discovery relies on calm sidebar/tab indicators, major remote announcements, and intentional user actions like right-clicking a pet to share a Moment.
- **Pure user surface & safe community care:** Desktop Control Center and public user-facing Studio pages carry **zero admin UI or admin buttons** (all administration stays inside `/studio/admin`), while consistent **Report** actions cover Moments, Pets, Comments, Challenge entries, and Profiles.
- **High-converting outward shares:** Shared Challenge entries, Moments, and Profiles on `openpets.dev` carry rich preview cards (`og:image` featuring the user's entry or companion artwork) and a warm contextual *"Meet [Pet Name] on your desktop — Free for Windows & Mac"* download bridge for friends who do not have the app yet.

### Current gaps this design closes

1. **Desktop Challenges are a browser-bounce stub:** `apps/desktop/src/studio/studio-client.ts` only calls `GET /api/challenges`, `apps/desktop/src/studio/studio-contract.ts` discards `judging`, `past`, `myEntry`, `winner`, `winnerNote`, `judgingMode`, and `photoPrize`, `apps/desktop/src/renderer/src/feed/use-feed-timeline.ts` only reads `active[0]`, and `apps/desktop/src/renderer/src/feed/FeedStreamTab.tsx` renders an external-link card that bounces users to the browser.
2. **Flat visual presentation on non-photo challenges:** Unlike the illustrated Weekly Pet Photo Contest (`web/app/components/studio/challenge/PhotoContest.vue`), standard challenges in `web/app/pages/studio/challenges/index.vue` render as plain cards with a generic square icon and an unstructured `description` wall of text (`web/studio/scripts/weekly_challenges.py`), while `web/app/components/studio/PetChallengeFlyer.vue` hardcodes `/studio/cat-coin.webp`.
3. **Crowded front-page timeline under a passive label:** Naming the sidebar item `Feed` obscures Challenges, Pet Vote, and Profiles, while `apps/desktop/src/studio/feed-timeline.ts` mixes Pet Choice, official announcements, evergreen Motion Drops, a single challenge card, and community posts in one stream.
4. **No comeback notification loop in Desktop:** Users can post Moments, enter challenges, and comment, yet `apps/desktop` does not surface the existing `web/studio` notifications (`web/studio/studio/api/social.py`) to tell them when someone hearted their pet, replied, or awarded a badge/win.
5. **No in-app User Profiles or Desktop Pet ↔ Community bridge:** Web Studio already has rich creator profiles (`web/app/pages/studio/u/[username].vue`, `web/app/components/studio/social/EditProfile.vue`) and covers (`web/studio/studio/api/covers.py`), yet desktop users only see a static `@username` chip, `avatarProject` in `web/studio/studio/api/auth.py` restricts avatars to finished Studio-generated pets, and desktop pets have no right-click **"Share a Moment…"** shortcut.
6. **Disconnected trophy deep links:** `challenge_won` unlock callouts in `apps/desktop/src/renderer/src/pets/motion-rarity.tsx` and remote announcements (`apps/desktop/src/updates/announcements-contract.ts`) cannot yet route directly to a specific challenge slug.

---

## 2. Cohesive Control Center IA (`Community` Hub & Cross-App Boundaries)

Top-level Control Center navigation stays focused at six primary items (`Companions`, **`Community`**, `Get Pets`, **`Studio`**, `Plugins`, `Assistant`) in `apps/desktop/src/renderer/src/shell/AppShell.tsx` (preserving existing internal route IDs and the legacy `"whats-new"` route alias cleanly; see [studio.md](studio.md) for the `v5.0.0` `Studio` addition). Rather than adding sidebar bloat, **Community** becomes the living hub with four clear tabs plus a **Notification Bell** and **Your Profile** chip in the header:

| Community Tab | User Intent | Calm Indicator Rule |
| :--- | :--- | :--- |
| **`Feed`** | *"Give me the live pulse of OpenPets."* | No badge. |
| **`Challenges`** | *"What pet contests can I enter and what can I win?"* | Active consumer challenge count badge when `> 0`. |
| **`Pet Vote`** | *"Vote on the next official pet and see past winners."* | Subtle dot only while a ballot is open and unvoted. |
| **`Updates`** | *"What changed in OpenPets? Releases and official news."* | Unread count/dot for unseen official announcements. |

The outer `Community` sidebar item shows a single quiet dot when there is an unread personal activity notification, an unseen official announcement, or a newly opened Pet Vote / Featured Challenge that the user has not visited yet. Opening `Community` clears the unseen-event indicator for the current Pet Vote or Featured Challenge so users are never nagged for 7 days if they choose not to enter or vote; persistent dots are reserved strictly for personal unread Activity Notifications and unseen official announcements.

### Placement matrix

| Content | Primary Home | Appearance in `Community -> Feed` |
| :--- | :--- | :--- |
| Community Moments & Shared Pets | `Community -> Feed` | Core chronological stream. |
| **Pet & Showcase Challenges** (Launch, Photo, Creative Theme, Trophy) | **`Community -> Challenges`** | Featured hero (while unentered) OR compact `"Live Now"` rail + `challenge_entry` / `challenge_won` cards in stream. |
| **Plugin Hackathons** (SDK4 / GitHub builder contests) | **`Plugins`** (`/plugins/hackathon` on web) | Kept out of `Community -> Challenges` so everyday pet owners stay focused on companions. |
| **Pet Voting** (`Pet Choice`) | **`Community -> Pet Vote`** | Smart hero while open & unvoted → yields to compact rail once voted. |
| **Official Releases & News** | **`Community -> Updates`** | Pinned major launches in hero + `showInFeed` posts interleaved by timestamp. |
| **Activity Notifications** | **Notification Bell popover (`Community` header)** | Unread badge on bell; clears on open and jumps directly to the referenced Moment, Comment, Challenge, or Profile. |
| **User & Creator Profiles** | **In-app Profile view (`Community` header chip or any `@username`/avatar)** | Accessible anywhere a creator appears across `Feed`, `Challenges`, `Pet Vote`, and comments. |
| **Motion Pets & Limited Drops** | **`Get Pets`** | Appears in `Community -> Feed` only when a newly released or time-boxed `limited_claim` drop is live and unowned. |

### Front page (`Community -> Feed`) visual budget

To prevent promo cards from burying the community stream, `Community -> Feed` enforces a strict three-tier layout:

1. **Slot 0 — Smart Yielding Hero (max one card above the fold):**
   - **Priority 1:** Pinned major official announcement (e.g., launch or seasonal event, until seen/dismissed or unpinned).
   - **Priority 2:** Open **Pet Vote** ballot — shown at the top *only while the user has not voted yet*, maximizing ballot participation and collapsing once a vote is cast.
   - **Priority 3:** **Featured Active Challenge** — shown as an illustrated poster card *while the user has not entered yet*.
   - When the user has already acted (or no hero item applies), Slot 0 is omitted so the live rail and community stream start immediately.
2. **Slot 1 — Compact "Happening Now" Rail (~64–80 px):**
   - One sleek horizontal strip of clickable event pills for live items **not** currently occupying Slot 0 (e.g., active challenges count, open Pet Vote countdown, active unclaimed `limited_claim` Motion Drop).
3. **Community & Official Stream:**
   - Moments, Shared Pets, Challenge Entries, Challenge Winner celebrations, **Payoff Celebration** launches (when a Pet Vote or Photo Contest winner finishes and ships), and `showInFeed` official announcements sorted descending.
   - **Motion Drops hygiene:** Evergreen catalog Motion pets belong in **Get Pets**. `MotionDropsCard` (`apps/desktop/src/renderer/src/feed/MotionDropsCard.tsx`) is injected into `Community -> Feed` only when a fresh or time-limited `limited_claim` drop is active and not yet owned/installed.

---

## 3. Tab-by-Tab UX Specifications & Desktop Pet Bridge

### `Community -> Challenges` (Pet & Creative Event Hub)

Structured into clean lanes focused on pet-and-owner contests (`photo`, `moment`, `pet`), **auto-hiding any lane that is empty** so users never see barren shelves:

1. **Flagship Hero Event:** Full illustrated cover artwork, curated theme palette, punchy 1-line tagline, scannable rule pills, live ticking countdown, tangible **Prize Showcase** (headline Motion outfit/pet trophy or companion prize, plus optional credit bonus), overlapping top-entry preview thumbnails/avatars, single bold primary CTA (`Enter Challenge` / `View Your Entry`), and a 1-click Share button.
2. **More Live Now:** Shown only when 2+ consumer challenges are active — clean 2-column visual poster cards (for example, the Weekly Pet Photo Contest alongside a Monthly/Launch Flagship event).
3. **Judging & Coming Soon:** Shown only when rounds exist in `judging` or `upcoming` — compact teaser strip building anticipation for scheduled drops or active team review.
4. **Hall of Fame (Past Winners):** Visual 2-column trophy cards showing the winning artwork/pet, `@winner` with crown, optional judge's `winnerNote`, and **1-click Install** for winning community pets.

#### In-app Challenge Detail view (no browser bounce)

Clicking any challenge card or challenge chip opens an in-app detail view inside Control Center:

- **Event Header:** Cover illustration, theme framing, tagline, rules checklist, ticking countdown, and **Prize Showcase** (linked `challenge_won` Motion pet/outfit rarity preview, Photo Contest custom pixel companion prize, any flagship participation keepsake/badge, and optional bonus credits).
- **Top 3 Podium (Threshold-Gated):** Gold (`#1`), Silver (`#2`), and Bronze (`#3`) showcase cards appear above the grid **only once a round has `>= 5` entries**; smaller early rounds display an equal-footing gallery so the room feels welcoming rather than sparse.
- **Fair Discovery Sorting:** Entry grids offer **`Most Hearted`** and **`Newest`** sorting so late entries still get discovered and cheered on instead of being buried under day-one posts.
- **"Your Entry" Status Bar:** When the viewer has entered, displays their live standing, a transparent replace-entry option while open (*clarifying that switching entries uses the new post's hearts while your previous Moment stays safely on your profile*), and a prominent **"Share link to get hearts"** 1-click copy CTA driving external traffic back to `openpets.dev`.
- **Interactive Entry Grid:** Hearts, encouraging comment threads (`FeedCommentsDialog` with warm placeholder copy), clickable creator profiles, **Report**, canonical share links, and 1-click pet installs directly inline.

#### Native 1-step Desktop entry & Pet ↔ Community bridge

- **Desktop Pet right-click `"Share a Moment…"` (`apps/desktop/src/pets/pet-window-context-menu.ts`):** Clicking `"Share a Moment…"` on any desktop companion opens Control Center straight to `MomentComposerDialog` with that pet pre-tagged — and when a compatible Moment challenge is active, surfaces a 1-click *"Enter this week's challenge"* toggle right inside the composer.
- **Moment / Showcase (`moment`) with screenshot privacy reassurance:** `"Post & Enter"` mode inside `apps/desktop/src/renderer/src/feed/MomentComposerDialog.tsx` lets desktop users with **0 Studio credits** paste or drop a screenshot (or share a pet-only moment with no desktop screenshot required), preview thumbnails clearly, see a warm reminder (*"Crop to your pet's corner — keep private tabs out of view"*), and create + enter a Moment in one action (`POST /api/moments` → `POST /api/challenges/{slug}/enter`), alongside picking an existing Moment.
- **Weekly Pet Photo Contest (`photo`):** Honest, warm framing (*"Turn your real-life pet into a custom pixel companion for everyone's desktop"*, showing the polaroid → pixel pet transformation) with native photo drop/pick + caption directly inside the contest card using existing staged upload IPC → `POST /api/challenges/{slug}/photo`.
- **Shared Pet (`pet`):** In-app picker listing the user's eligible public shared Studio pets, surfacing a Studio web link only when the user has no shared pet yet.

### `Community -> Pet Vote` (Weekly Pet Choice Hub)

Gives Pet Choice a dedicated home rather than relying solely on a feed banner and external web links:

1. **Active Ballot Hero:** Larger candidate portrait cards (deterministically ordered per round + viewer via `orderPetChoiceCandidates`), live vote totals and percentage bars revealed after voting, ticking countdown, 1-click Vote, 1-click Share, and a callout when voting unlocks a `pet_choice_vote` Motion reward.
2. **Closed / Generating & Payoff Celebration:** Clear progress state while a winning ballot is being turned into a companion, followed by a celebratory **"It's here! Meet [Pet Name] — voted by the community [Install Free]"** spotlight when the winning Pet Vote or Photo Contest companion ships (paired with voter/entrant notifications) so participation visibly pays off.
3. **Past Winners Archive:** Visual grid of previous Pet Choice winners with **1-click Install** straight to the desktop.
4. **`Pet Vote` ↔ `Feedback (Pets)` Pipeline Bridge:** A quiet footer link (*"Want to suggest a pet for a future ballot? Share your idea in Feedback →"*) connecting `Feedback -> Pets` (`docs/feedback.md`) directly into the Pet Choice finalist funnel.

### `Community -> Updates` (Official Releases & News)

Retains the focused structure of `apps/desktop/src/renderer/src/feed/FeedUpdatesTab.tsx` (app update card, category filters `All` / `Releases` / `Pets` / `Plugins` / `Events`, illustrated announcement cards) and extends announcement navigation actions (`apps/desktop/src/updates/announcements-contract.ts`) with deep-link support for `challengeSlug` and `community` tab targets (`feed`, `challenges`, `pet-vote`, `updates`), alongside `petId` and `pluginId`.

### Notification Bell (The Comeback Loop)

Positioned quietly next to the signed-in `@username` chip in the `Community` header, backed by existing `web/studio/studio/api/social.py` endpoints (`GET /api/notifications/unread`, `GET /api/notifications`, `POST /api/notifications/read`):

- **High-signal moments only:** Hearts on your pet/Moment, comments and replies, `@mentions`, playdate tags, earned badges, and challenge wins / Payoff Celebration launches.
- **Warm action routing:** Clicking a notification opens the exact Moment, comment thread, Challenge detail, or Profile inside Control Center and marks notifications read cleanly.

---

## 4. User Profiles & Profile Management (`v5.0.0`)

Feeling at home in a community requires having your own space — and seeing the real people behind every pet, Moment, and challenge entry — without bloating the primary sidebar, showing cold zero-stats screens, or adding avatar moderation risks.

### Navigation & entry points (zero sidebar bloat)

- **Your Profile:** Clicking your own avatar/`@username` chip in the `Community` header bar opens **Your Profile** natively inside Control Center. Signed-out users see a friendly Sign-In button; once signed in, one click takes them home.
- **Any Creator's Profile:** Clicking any `@username`, avatar, or creator name in `Community -> Feed`, `Challenges` (entries, podiums, Hall of Fame), `Pet Vote`, `FeedCommentsDialog`, Notification Bell, or Pet Detail opens that **Creator's Profile** natively in-app with clean back navigation and 1-click canonical `https://openpets.dev/studio/u/<username>` sharing.

### Profile page anatomy (warm, expressive, zero dead chrome)

Mirrors and enriches `web/app/pages/studio/u/[username].vue` natively inside Desktop while avoiding empty-state noise:

- **Expressive Header:** Custom Cover banner (or soft themed gradient fallback), **Pet Avatar**, Display Name + `@username`, Bio (`<= 160` chars), Join Date, and warm **Hearts received** counter (omit `0 Followers / Following` counters and defer `Follow` buttons + follower lists in Desktop until `5.0.1` adds a `Following` feed tab so following does something meaningful).
- **Featured Companion Showcase:** Displays the user's chosen **Companion** pet (including Motion catalog pets and their active outfit!) alongside them so every member has a living desktop identity even if they have never generated a Studio pet.
- **Community Badges, Keepsakes & Trophy Shelf:** Earned badges (`early_member`, `challenge_winner`, `challenge_entry`, `first_moment`, `first_share`, `playdate`, `hearts_100`, etc.) plus server-verified **Earned Keepsakes & Motion Trophies** (`claimedKeys`, `challengeWonSlugs`, `votedRoundIds` from `web/studio/studio/accounts/motion_unlocks.py`) surfaced cleanly with human tooltips explaining how each was earned.
- **Context-Aware Action Bar:**
  - *Viewing your own profile:* **`Edit Profile`**, **`Post Moment`**, **`Share Profile`**, plus quiet secondary links (`Manage Credits & Account on Studio` opening `/studio/account`, and `Sign Out`).
  - *Viewing another creator:* **`Share Profile`** and quiet **`Report`**.
- **Smart Default & Focused Profile Tabs (`v5.0.0`):**
  - Default to **`Moments`** for desktop-first users (or **`Pets`** when a creator has shared Studio pets), so profiles never land on an empty tab.
  - **`Moments`** — visual posts with inline hearts, comments, and owner delete.
  - **`Pets`** *(shown when the creator has shared pets or on own profile)* — shared Studio pets with **1-click Install** straight onto the desktop.
  - **`Trophies & Badges`** — earned badges, Motion trophy/keepsake shelf, challenge wins, and active/past challenge entries so collector and competitive accomplishments shine on every desktop user's profile.
  - *(`Collections` tab and Desktop `Follow` / `Followers` modals are intentionally deferred to `5.0.1` alongside the `Following` feed tab.)*

### In-app Profile Management (`Edit Profile` dialog)

Users manage their full identity directly inside Control Center without leaving for a browser:

1. **Identity & Story:** Edit Display Name, `@username` (with live preview and friendly conflict/format validation), and Bio (`<= 160` chars) via `PUT /api/auth/preferences`.
2. **Custom Cover Banner:** Upload, replace, or remove a custom cover image via staged desktop image IPC → `PUT /api/auth/cover` and `DELETE /api/auth/cover` (`web/studio/studio/api/covers.py`).
3. **Featured Profile Companion:** Pick your featured companion from installed catalog pets (Motion or Classic), Community pets, or own Studio pets (`companion` ref on `PUT /api/auth/preferences`).
4. **Pet-Only Inclusive Avatars (charm + zero moderation risk):** Today `avatarProject` in `web/studio/studio/api/auth.py` only accepts a user's own finished Studio project, leaving desktop-first users with a plain initial letter. Extend backend + `Edit Profile` so every user can pick **any OpenPets pet** (Motion catalog pet, Classic catalog pet, their Featured Companion, or their Studio pets) as their avatar — 100% inclusive for 0-credit desktop users, unmistakably charming, and zero arbitrary photo/NSFW moderation overhead.
5. **Zero-Effort Desktop Primary Pet Sync & Non-Blocking Welcome:**
   - When `newAccount: true` returns from first lazy sign-in (`StudioAuthSignInResult`), **always finish and confirm the user's triggered action first** (vote saved, heart added, Moment/entry posted) for instant gratification.
   - Pre-select or 1-click offer their active **Desktop Primary Pet** as their Profile Featured Companion & default Avatar when unset, and surface *"Make your profile yours — pick your @handle & pet"* as a gentle, non-blocking follow-up toast/banner or on first Profile visit.

### Reused & extended `web/studio` endpoints

- **Existing endpoints reused directly:** `GET /api/creators/{username}` (`web/studio/studio/api/community.py`), `GET /api/creators/{username}/moments`, `PUT /api/auth/preferences` (`web/studio/studio/api/auth.py`), `PUT` / `DELETE /api/auth/cover` (`web/studio/studio/api/covers.py`), and `GET /api/notifications`, `GET /api/notifications/unread`, `POST /api/notifications/read` (`web/studio/studio/api/social.py`).
- **Additive extensions:** Pet-only inclusive avatar support on `Preferences` / `creator_view` (supporting catalog/companion pet refs alongside `avatarProject`), Motion catalog companion+outfit support on `companion`, and public **Earned Keepsakes & Motion Trophies** (`claimedKeys`, `challengeWonSlugs`, `votedRoundIds` from `web/studio/studio/accounts/motion_unlocks.py`) + challenge-wins summary on creator profiles.

---

## 5. Structured Challenge Contract & Visual Model

`web/studio` extends the `challenges` model (`web/studio/studio/accounts/social_schema.py`, `web/studio/studio/accounts/challenges.py`, `web/studio/studio/api/social_views.py`) with **optional, backwards-compatible** art-direction and reward fields so legacy rows continue to render cleanly:

| Field | Purpose | Notes |
| :--- | :--- | :--- |
| `coverImage` | Hero/poster artwork | Uploaded Studio media path or curated built-in artwork key (`coverFit?: "cover" \| "contain"`). |
| `theme` | Curated visual palette | Token (`launch` \| `amber` \| `mint` \| `violet` \| `blue` \| `rose`) controlling backdrop tint, border accent, and badge tone. |
| `category` | Lane & styling classification | `featured` \| `community` \| `photo` \| `hackathon`. |
| `featured` | Spotlight priority | Boolean flag choosing which active challenge leads `Community -> Challenges` and Slot 0 in `Community -> Feed`. |
| `tagline` | Punchy 1-line hook | Short headline (`<= 100` chars) displayed prominently on cards, separate from full `description`. |
| `rules` | Scannable constraints | Ordered array of 2–4 short rule bullets rendered as pills/checklist instead of prose. |
| `prizeLabel` | Headline non-credit reward | Optional label (e.g., *"Exclusive Launch Outfit"* or *"Custom Pixel Desktop Companion"*). |
| `rewardTargetKey` | Linked Motion trophy | Optional `pet:<id>` or `outfit:<petId>:<outfitId>` key for `challenge_won` previews; auto-matched against Motion catalog unlock rules when omitted. |
| `participationBadge` / `participationLabel` | Inclusive flagship keepsake | Optional badge or keepsake label awarded to everyone who enters a flagship/launch round. |
| `topEntries` | List-view social proof | Server-computed summary (up to 3 entry preview thumbnails + entrant avatars) returned on `GET /api/challenges`. |

### Desktop contract & client expansion

- **`apps/desktop/src/studio/studio-contract-types.ts` & `studio-contract.ts`:**
  - Expand `StudioChallengeSummary` and `StudioChallengesSnapshot` to parse `active`, `upcoming`, `judging`, `past`, `judgingMode`, `myEntry`, `winner`, `winnerNote`, `photoPrize`, and all structured visual/reward fields above, plus add `StudioChallengeDetail` and `StudioChallengeEntry` parsers.
  - Add pure profile & notification contracts & parsers: `StudioCreatorProfile` (bio, cover, Motion/Classic companion + outfit, hearts, badges, keepsakes/trophies summary, `joinedAt`, counts, pets, challenge summary), `StudioNotification`, `StudioNotificationsPage`, and profile preference update payloads.
  - Keep `StudioAccountSummary` strictly user-facing (do not expose or branch on admin flags in Desktop).
- **`apps/desktop/src/studio/studio-client.ts`:**
  - Challenges: `getChallenge(slug, options?)` (supporting `Most Hearted` / `Newest` sorting), `enterChallenge(slug, kind, id)`, `postChallengePhoto(slug, imageId, caption)`.
  - Profiles & Notifications: `getCreatorProfile(username, token?)`, `getCreatorMoments(username, options?)`, `updateProfilePreferences(token, input)`, `uploadCover(token, bytes, filename, mimeType)`, `deleteCover(token)`, `getNotifications(token, options?)`, `getUnreadNotificationCount(token)`, `markNotificationsRead(token, upTo?)`.

---

## 6. Studio Admin Authoring, Sustainable Cadence & Day-0 Launch Checklist

All challenge authoring, cover uploads, manual judging, and lifecycle operations stay **exclusively in Web Studio Admin (`/studio/admin`, `web/app/components/studio/AdminChallenges.vue`)** backed by `/api/admin/challenges*` in `web/studio/studio/api/challenges.py`. Desktop Control Center and public Studio pages include no admin UI or admin buttons.

### Admin authoring upgrades (`web/app/components/studio/AdminChallenges.vue`)

1. **Live Visual Card Preview:** Side-by-side preview inside the admin editor showing the exact hero/poster card (`coverImage`, `theme`, `tagline`, `rules`, `prizeLabel` / `rewardTargetKey`, `prizeCredits`) as fields are edited.
2. **Cover Image Upload + Curated Illustration Picker:** Drag-and-drop custom artwork upload (reusing Studio media storage) alongside a starter pack of cohesive OpenPets challenge illustrations used both in Admin presets and as automatic defaults for `web/studio/scripts/weekly_challenges.py`.
3. **1-Click Event Presets:**
   - **Desktop Showcase / Flagship Event:** `entryKinds: ["moment"]`, `0` credits required, 14-day or monthly window — every desktop user can enter effortlessly.
   - **Motion Trophy Event:** `judgingMode: "manual"`, attached `rewardTargetKey` (`challenge_won` pet/outfit) + `prizeLabel`.
   - **Creative Theme:** `entryKinds: ["pet", "moment"]`, `judgingMode: "hearts"`.
   - **Monthly Plugin Hackathon (`Plugins` surface):** `entryKinds: ["plugin"]`, `judgingMode: "manual"` — routed to the `Plugins` / `/plugins/hackathon` audience.
4. **Lifecycle Tools:** **Clone ("Run Next Round")** action to roll dates forward from an existing event, and guarded **`DELETE /api/admin/challenges/{id}`** permitted only while a challenge is `upcoming` or unsettled with `0` entries.

### Sustainable operating cadence & anti-gaming policy

- **Fewer, higher-craft events beat weekly filler:** Pair **one reliable automated heartbeat** (Weekly Pet Vote or Weekly Pet Photo Contest) with **one lovingly art-directed 2-week or Monthly Flagship Event** (custom artwork + exclusive `challenge_won` Motion trophy + optional participation keepsake + `announcements/v2.json` deep-link blast) so entries stay concentrated and maintainers never burn out chasing weekly custom themes.
- **Judging mode rule of thumb:** Use `hearts` for casual community celebration (paired with `Newest` + `Most Hearted` sorting); default to `manual` judging for flagship `epic`/`legendary` Motion trophies, Plugin Hackathons, and high-value prizes to prevent vote-rigging.

### Day-0 launch readiness checklist

Before opening `v5.0.0` to the public, ensure Launch Day feels warm and alive immediately:

1. **One live flagship v5 Launch Challenge** (14-day window, custom hero illustration, `v5 Launch` participation keepsake for every entrant + `legendary` Motion trophy for winners), pre-seeded with 3–4 warm team/early-tester examples so nobody posts first into an empty grid.
2. **One open Launch Pet Vote** (*"Vote for the next official companion"*).
3. **One pinned `v5.0.0` Launch Announcement** in `Updates` deep-linking straight into the Launch Challenge.

---

## 7. Cross-App Loops, Ownership & Invariants

| Concern | Owner |
| :--- | :--- |
| Challenge persistence, settlement, `topEntries`, `DELETE`, automation; Profile/Cover/Pet-Avatar/Keepsakes/Notifications APIs | `web/studio/studio/accounts/challenges.py`, `social_schema.py`, `motion_unlocks.py`, `api/challenges.py`, `api/social_views.py`, `api/community.py`, `api/social.py`, `api/covers.py`, `api/auth.py`, `scripts/weekly_challenges.py` |
| Web Challenge showcase, detail leaderboard, entry sheet, User Profile pages, OG share previews & Studio Admin visual builder | `web/app/pages/studio/challenges/*`, `web/app/components/studio/challenge/*`, `web/app/components/studio/PetChallengeFlyer.vue`, `web/app/pages/studio/u/[username].vue`, `web/app/components/studio/social/EditProfile.vue`, `AdminChallenges.vue` |
| Desktop contracts, HTTP client, IPC, route deep-links, and Pet right-click `"Share a Moment…"` | `apps/desktop/src/studio/studio-contract*.ts`, `studio-client.ts`, `feed-timeline.ts`, `control-center/control-center-feed-ipc.ts`, `control-center/control-center-route.ts`, `pets/pet-window-context-menu.ts`, `updates/announcements-contract.ts` |
| Control Center `Community` hub, Notification Bell, Challenges/Pet Vote tabs, User Profile & Edit Profile UI, 1-step composer, trophy links | `apps/desktop/src/renderer/src/shell/AppShell.tsx`, `apps/desktop/src/renderer/src/feed/*`, `apps/desktop/src/renderer/src/pets/motion-rarity.tsx`, `apps/desktop/src/i18n/*` |

### Invariants

- **Pure user experience:** Desktop Control Center and public Studio views never render admin controls; admin workflows stay inside `/studio/admin`.
- **Zero-login browsing with non-interrupting lazy sign-in:** Signed-out users can browse all four `Community` tabs, open creator profiles, inspect challenge galleries/podiums/comments, copy share links, and 1-click install community pets. Sign-in is requested lazily only on Vote / Enter / Heart / Comment / Post / Edit Profile / Notifications, replays and celebrates the pending action immediately upon completion, and keeps first-time profile setup strictly non-blocking.
- **Main-process network boundary & CSP safety:** All Studio API calls and multipart uploads (Moments, Challenge Photos, Profile Covers) remain inside `apps/desktop/src/studio/studio-client.ts` behind Control Center IPC; the renderer stays locked to `connect-src 'self'`, and all Studio media URLs (covers, pet avatars, challenge artwork, pet previews) pass the strict Studio media URL allowlist (`PetSprite.tsx` / `studio-contract.ts`).
- **Web ↔ Desktop 1:1 parity & outward share conversion:** Canonical share URLs (`https://openpets.dev/studio/challenges/<slug>`, `/studio/pet-choice`, `/studio/u/<username>`, `/studio/moments/<id>`) render rich OpenGraph social preview images (`og:image`), the same artwork, profiles, rules, and prize showcase, plus a warm *"Meet [Pet Name] on your desktop"* download CTA so external visitors convert cleanly into `v5.0.0` desktop users.
- **Unlock & offline resilience:** Voting in Pet Choice or viewing settled challenge wins triggers a Motion unlock refresh so earned `pet_choice_vote` and `challenge_won` rewards become claimable/installable immediately; when offline, `Community -> Updates` and cached/bundled announcements remain usable with a non-blocking retry notice for live community tabs.

### Implementation guardrails

- **Media allowlist & CSP parity:** Add `/api/companions/` to `ALLOWED_STUDIO_MEDIA_PREFIXES` (`apps/desktop/src/studio/studio-contract.ts`) and `allowedStudioMediaPrefixes` (`apps/desktop/src/renderer/src/components/PetSprite.tsx`) so private Studio companions render on profiles; serve curated challenge covers via `/api/uploads/`, bundled desktop assets, or an explicitly allowlisted `openpets.dev` prefix with Control Center CSP kept in sync (`apps/desktop/vite.config.ts` and `apps/desktop/src/renderer/index.html`).
- **Sync `creator_view` & Companion outfit contract:** Resolve pet-only catalog avatars without turning sync `creator_view()` (`web/studio/studio/api/community.py`) async across every caller (use a sync in-memory catalog lookup or stable `/api/creators/{username}/avatar.webp` route); explicitly decide/add optional `companion_outfit_id` support in `check_ref` (`web/studio/studio/api/social_views.py`) and `users` during Phase 1 (or ship default-outfit companions first).
- **Server-side surface filtering:** Add `?surface=community|plugins` (or `exclude_kind=plugin`) on `GET /api/challenges` (`web/studio/studio/api/challenges.py`) so Plugin Hackathons never crowd out `past[:20]` history in `Community -> Challenges`.
- **Profile moderation, reserved handles & EXIF stripping:** Add `POST /api/creators/{username}/report` plus admin cover/bio moderation so Profile reporting works end-to-end; ensure official/staff usernames (`openpets`, `admin`, `official`, `support`, `team`, `studio`, `moderator`, `system`) are reserved; preserve EXIF/GPS metadata stripping (`image.info.clear()` + WebP re-encode, matching `web/studio/studio/api/covers.py`) across all photo contest, Moment, and cover uploads; keep high-stakes prizes on `manual` judging with simple burst-anomaly visibility in Studio Admin for `hearts` contests.
- **Idle-friendly Notification Bell polling:** Never poll `/api/notifications/unread` while Control Center is closed in the tray; fetch only on Control Center open, window focus, post-action refresh, or a gentle `>= 5 min` interval while visible.
- **Light & Dark Mode theme tokens:** Map every Challenge `theme` token (`launch`, `amber`, `mint`, `violet`, `blue`, `rose`) to paired semantic Light/Dark CSS variables (never bright light-only pastel cards in Dark Mode) and compose starter illustrations to look rich on both backgrounds.
- **9-locale layout & responsive header:** Keep the header row (`Title`, `+ Post Moment`, `Notification Bell`, `@username` chip) cleanly separated from the full-width 4-tab bar row (`Feed`, `Challenges`, `Pet Vote`, `Updates`) so longer translations (`ru`, `fr`, `pt-BR`, `es-419`) never collide at ~1000 px widths, and translate all new UI strings across all 9 Desktop locales.
- **Motion WebP performance budget:** Render lightweight static thumbnails by default on scrollable grids (`Feed`, `Challenges`, `Trophies & Badges`), animating Motion previews only for the Featured Companion/Hero or on hover/focus.
- **Cold-open pet right-click deep-link:** Preserve `preTaggedPetId` across cold Control Center window launch *and* across a lazy sign-in detour when triggered from `apps/desktop/src/pets/pet-window-context-menu.ts`.
- **Account deletion cleanup:** Wire all new `users` columns (pet-avatar ref, optional `companion_outfit_id`) and any `creator_reports` table into `web/studio/studio/accounts/deletion.py` (and `test_account_deletion_data.py`), alongside cover cleanup, so deleted accounts leave zero orphaned data.
- **Route & announcement filter compatibility:** Keep `"all"` accepted as an alias for `"feed"` in `apps/desktop/src/control-center/control-center-route.ts` and announcement actions so existing tray routes, deep-links, and `announcements/v2.json` entries stay compatible.
- **Partial-success recovery at challenge deadlines:** In `"Post & Enter"` (`POST /api/moments` → `POST /api/challenges/{slug}/enter`), handle a `409` on `enter` after a successful Moment post gracefully (*"Your Moment was posted to Feed, though this challenge just closed"*) and auto-refresh challenge state when the countdown hits zero.
- **Mid-session `@username` rename continuity:** Immediately update cached `StudioSessionSnapshot` (`apps/desktop/src/studio/studio-session.ts`) and rebind any open Profile view after a handle change, with a 1-line note in `Edit Profile` that changing handles updates shareable profile links.
- **Safe visibility for `topEntries` & deleted Notification targets:** Compute `topEntries` strictly from publicly shown entries (`ENTRIES` in `web/studio/studio/accounts/challenges.py`) with clean fallbacks for text-only/pet-only Moments, and fail softly with a calm toast (*"That post is no longer available"*) if a Notification Bell target was deleted.

---

## 8. Delivery Cutline (`v5.0.0` Core vs. `5.0.x` Fast-Follows)

### `v5.0.0` Core (go all-in on craft)

1. **Phase 1 — Studio Backend & Automation (`web/studio`):** Add schema migration and validation for structured Challenge fields (`coverImage`, `coverFit`, `theme`, `category`, `featured`, `tagline`, `rules`, `prizeLabel`, `rewardTargetKey`, optional participation keepsake), include `topEntries` and `?surface=community|plugins` filtering in `GET /api/challenges`, add guarded `DELETE /api/admin/challenges/{id}`, add `POST /api/creators/{username}/report` + reserved-handle checks + EXIF stripping across photo/moment uploads, upgrade `weekly_challenges.py` with structured taglines/rules/default art, and extend `Preferences` / `creator_view` for pet-only inclusive avatars, optional `companion_outfit_id` support, public keepsakes/trophies from `motion_unlocks.py`, and challenge-wins summary on creator profiles with `pytest` coverage.
2. **Phase 2 — Starter Artwork, Share Previews & Web Studio / Admin UI (`web/app`):** Produce a cohesive starter pack of ~6–8 challenge illustrations; upgrade `/studio/challenges`, `/studio/challenges/[slug]`, and `PetChallengeFlyer.vue` to render visual poster cards, prize showcases, `Newest` / `Most Hearted` sorting, payoff celebration banners, and threshold-gated podiums (keeping Plugin Hackathons under `/plugins` & `/plugins/hackathon`); add rich OpenGraph `og:image` previews and contextual desktop download bridges on shared Challenge, Moment, and Profile pages; upgrade `EditProfile.vue` for pet-only avatars & Motion companions and `AdminChallenges.vue` with live card preview, cover upload/picker, presets, clone, and delete.
3. **Phase 3 — Desktop Contracts, Client, IPC, Routing & Pet Menu (`apps/desktop`):** Expand `studio-contract*.ts`, `studio-client.ts`, `control-center-feed-ipc.ts`, `control-center-route.ts`, `pet-window-context-menu.ts`, and `announcements-contract.ts` for full challenge snapshots/details/entries, native entry & photo-contest IPC, creator profile / preferences / cover IPC, Notification Bell endpoints, pet right-click `"Share a Moment…"`, and deep-links to `Community` tabs (`feed` with `"all"` preserved as an alias, `challenges`, `pet-vote`, `updates`), `challengeSlug`, and creator `username`.
4. **Phase 4 — Control Center `Community` Hub, Notification Bell, Challenges, Pet Vote & Profiles (`apps/desktop/src/renderer`):** Rename sidebar entry to `Community` with the 4-tab shell (`Feed`, `Challenges`, `Pet Vote`, `Updates`), Notification Bell popover, calm visit-cleared dot hygiene, smart yielding Slot 0 + `"Happening Now"` rail + Payoff Celebration cards + selective `MotionDropsCard` in `FeedStreamTab.tsx` / `feed-timeline.ts`, full `Challenges` list/detail/threshold podium/`Newest`+`Most Hearted` sort/rank bar, `"Post & Enter"` + screenshot privacy hint + pre-tagged pet support in `MomentComposerDialog.tsx`, native Photo Contest submission, dedicated `Pet Vote` tab with Past Winners install and `Feedback (Pets)` pipeline footer link, native **User Profile** view (with Desktop Primary Pet auto-sync + Companion & Trophy/Keepsake shelf) + **Edit Profile** dialog + non-blocking post-action welcome banner, `motion-rarity.tsx` deep-links, i18n, and behavior tests.
5. **Phase 5 — Docs Sync, Day-0 Launch Prep & Release Verification:** Update `docs/feed.md`, `docs/motion-rarity.md`, `docs/notifications.md`, and affected folder `codemap.md` files; prepare the Day-0 Launch Readiness items; and run full desktop/studio/docs validation (`pnpm --filter @open-pets/desktop check`, `pnpm --filter @open-pets/desktop test`, `pytest`, `pnpm docs:build`, `git diff --check`).

### Intentionally deferred to `5.0.x` / `5.0.1` (protect `v5.0.0` focus)

- **`Feed` consecutive `challenge_entry` burst rollups** (add once live entry volume makes repetition noticeable).
- **Withdraw-entry & multi-winner honorable-mention schema extensions** (let real post-launch usage guide how often users need them).
- **Desktop `Follow` / `Followers` modals & `Collections` tab** (ship together with the `Following` feed tab in `5.0.1`).
