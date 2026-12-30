---
description: "v5.0.0 plan and contracts for the in-app Feedback & Requests board in OpenPets Desktop, Studio API, and Studio Admin."
---

# In-App Feedback & Requests

OpenPets v5 adds a native **Feedback** section to Control Center so users can
browse, search, upvote, submit, and comment on **Pets**, **Plugins**,
**Features**, and **Bugs** directly inside the app — without creating an account
or leaving their desktop.

The board is backed by the Studio API (`studio-api.openpets.dev`, owned by
`web/studio`) and moderated from Studio Admin (`web/app/pages/studio/admin.vue`).

## Why this belongs in v5.0.0

`What's New` and remote announcements (`docs/notifications.md`) give OpenPets a
rich outbound channel to users. **Feedback** completes the two-way loop on day
one of v5.0.0 so real users across macOS, Windows, and Linux directly guide
what ships in 5.0.x and 5.1+ (new Motion pets, official/community plugins,
desktop companion features, and platform bug fixes).

### Explicit non-goals for v5.0.0

- **No Roadmap tab or `"Planned"` promise queue.** Status is intentionally
  lightweight (`open`, `building`, `shipped`, `closed`); default `open` shows
  no badge at all.
- **No profiles, accounts, or login wall.** Upvoting is 1-click anonymous;
  submitting/commenting needs only an optional display name remembered locally.
- **No email collection in v5.0.0.** Do not collect emails without a real
  notification/unsubscribe lifecycle; Studio sign-in in 5.1 adds native
  notifications.
- **No nested comment trees, webviews/iframes, or image/screenshot uploads in
  v5.0.0.**
- **Separate from weekly Pet Choice ballots and 1-on-1 billing support.**
  `web/studio/studio/api/pet_choice.py` owns curated visual polls;
  `web/studio/studio/api/support.py` owns signed-in Studio account support.
  Top-voted `Pets` requests in Feedback naturally feed future Pet Choice
  candidate ideas.

---

## Cross-cutting invariants

- **Main process is the sole network & identity authority.** The desktop main
  process owns all HTTPS requests to `marketplaceOrigin()`
  (`https://studio-api.openpets.dev`), timeouts, response byte caps, schema
  validation, `X-OpenPets-Device` attachment, and bug diagnostics assembly. The
  Control Center renderer only calls narrow preload IPC methods and never sees
  the raw `deviceId`.
- **Anonymous-first, domain-separated identity.** Desktop reuses its existing
  persistent install token (`getOrCreateInsightsDeviceId()` in
  `apps/desktop/src/app-state.ts`). The Studio API hashes it with
  `HMAC-SHA256(studio_secret, "feedback:device:" + device_id)` so feedback
  records cannot be rainbow-tabled or cross-correlated with
  `insights_catalog_device_hearts`. Nullable `author_user_id` / `user_id`
  columns preserve a zero-migration upgrade path when Studio auth lands in 5.1.
- **Strict cache isolation.** Any `GET` endpoint that inspects
  `X-OpenPets-Device` (to return `votedByMe`, `authoredByMe`, or caller-owned
  private bug reports) MUST emit `Cache-Control: private, no-store` so
  Cloudflare and intermediate proxies never serve one install's state to
  another.
- **Dual-bucket anti-spam.** Mutations enforce independent rolling rate limits
  on **both** `device_hash` and `ip_hash` (HMAC-hashed `CF-Connecting-IP` /
  client IP) so rotating random UUIDs cannot stuff votes or flood posts.
- **Private bug isolation.** Posts with `visibility = "private"` (allowed only
  for `category = "bug"`) are readable solely by the authoring device and
  admins. Private bugs are excluded from public listings and
  `/api/feedback/similar`, cannot receive public votes, and **cannot be merged
  into public posts**.
- **Strict diagnostics allowlist.** Opt-in bug diagnostics are assembled in the
  main process from allowlisted fields only: `appVersion`, `platform`, `arch`,
  `installedPetCount`, `motionPetCount`, and `enabledPluginCount`. Filesystem
  paths, provider keys, tokens, companion names, and conversation history are
  never included.
- **Plain text & CSP safety.** Titles, descriptions, and comments are plain
  text rendered through React escaping (never raw HTML), preserving Control
  Center's strict CSP (`default-src 'none'`, `script-src 'self'`,
  `frame-src 'none'`).
- **Localization hygiene & unified auto-translation.** Blank author display
  names are stored as `NULL` in SQLite (never English `"Pet owner"`) so every
  desktop locale renders its own localized anonymous fallback string
  (`apps/desktop/src/i18n/locales/*.ts`). Users write posts and comments in any
  language on a single unified board (no per-country silos or split votes);
  Studio detects the post's `source_locale` from script/hint and serves
  SQLite-cached LLM translations into the viewer's chosen locale with instant
  *Show original* toggles and cross-language search. When no translation API key
  is configured or the provider fails, endpoints degrade gracefully to original
  text.
- **Non-blocking & offline-safe.** Network timeouts or offline states render an
  inline retryable offline view inside the Feedback page without affecting app
  startup or other Control Center routes.

---

## Control Center UX design

### Sidebar & navigation

- **Sidebar item:** `Feedback` in the quiet secondary navigation group of
  `apps/desktop/src/renderer/src/shell/AppShell.tsx`, right below `What's New`
  and above `Settings`, using `@tabler/icons-react` (`IconMessageHeart`).
- **Host route:** `"feedback"` added to `ControlCenterRoute` /
  `ControlCenterRouteTarget` in `apps/desktop/src/control-center-route.ts`
  (supporting optional deep-link fields `category`, `compose`, `draft`, and `postId`)
  and to `AnnouncementRoute` in `apps/desktop/src/announcements-contract.ts` /
  `announcements-core.ts`.

### Board view

Built with the shared `shell/page-kit.tsx` primitives:

- **Header:** Illustrated `PageHeader` (`public/illustrations/feedback.webp`)
  titled **Feedback & Requests** with a primary **`+ Share feedback`** button.
- **Category tabs:** `All`, `Pets`, `Plugins`, `Features`, `Bugs`.
- **Controls row:** Search input, Sort selector (`Top`, `Trending`, `New`,
  `Mine`), Language selector (`Auto (<app locale>)`, `Original languages`, or
  any of the 9 supported desktop locales — independent of the app UI language
  setting), and a quiet **Shipped** filter pill (by default the board shows
  active `open` + `building` items so users vote on live requests; toggling
  `Shipped` surfaces delivered requests and `closed` items).
- **Card anatomy:**
  - Left: Tactile vertical upvote button (chevron + count) with optimistic
    toggle. Private bugs show a subtle lock indicator instead of a public vote
    counter.
  - Body: Bold title, 2-line preview, color-tinted category chip, optional
    `Building` / `Shipped` (with optional version) / `Private · Team only`
    badge, optional `Team replied` chip, comment count, display name (or
    localized fallback), relative timestamp, and a quiet `Translated from <lang>`
    indicator when displaying a cached translation.

### Detail view

Clicking any card opens an inline detail view (`← Back to Feedback`, matching
`PetDetailPage.tsx`):

- Full plain-text description, upvote pill, category/status badges, instant
  `Show original` / `Show translation` toggle when translated (editing always
  loads the original text), and (for private bugs owned by the viewer) an
  expandable summary of any attached diagnostics.
- Merged posts show a clear redirect banner linking straight to the canonical
  target post.
- **Pinned OpenPets Team reply** highlighted at the top of the discussion when
  set by an admin.
- **Flat chronological comments** below with `OpenPets Team` badge on staff
  replies, author edit (within 15 minutes while unlocked and unmerged) and
  delete-own controls, and a lightweight `Report` action on other users' posts
  and comments.
- Private bug reports stay visible under `Mine` so the author can read OpenPets
  Team replies and follow up directly on that thread.

### Tailored submit modal

Opened from **`+ Share feedback`** (or contextual links) via `AccessibleDialog`:

1. **Category selector** (4 tiles/pills: `Request a Pet`, `Request a Plugin`,
   `Suggest a Feature`, `Report a Bug`) — dynamically switches the title and
   body placeholders to match the chosen pillar.
2. **Live duplicate deflection** (public posts): debounced
   `GET /api/feedback/similar` shows up to 3 matching open posts under the
   title input (*"Similar request already open — upvote instead?"*) with a
   direct 1-click upvote or open button.
3. **Optional display name** (`<= 40` chars), remembered locally in
   `app-state.ts` (`feedbackDisplayName`) so returning users never re-type it.
4. **Bug-only options:**
   - **Attach basic app info** (checked by default) with an expandable preview
     showing the exact sanitized fields sent.
   - **Private to OpenPets team** (unchecked by default) for sensitive reports.
5. Submitting a public post automatically inserts the author's own upvote
   (`voteCount: 1`, `votedByMe: true`) in the same database transaction.

### Contextual entry points

- `apps/desktop/src/renderer/src/pets/GetPetsPage.tsx` (catalog footer and
  empty search state): *"Can't find your dream pet? Request a pet →"* opens
  `Feedback` on `Pets` (with composer ready).
- `apps/desktop/src/renderer/src/components/MarketplaceBrowser.tsx` (footer and
  empty search state): *"Missing an integration? Request a plugin →"* opens
  `Feedback` on `Plugins` (with composer ready).
- `apps/desktop/src/renderer/src/plugins/PluginsPage.tsx` (row menu and Details
  tab of a Marketplace or bundled plugin): *"Report a problem"* opens the composer
  on `Bugs` with the plugin's name, id and version filled in.

Account, credit and pet problems are private. The tile below the board leads to
[Help & support](/desktop) instead.

---

## System architecture & module ownership

| Layer | Files | Responsibility |
| --- | --- | --- |
| Studio DB schema | `web/studio/studio/accounts/feedback_schema.py`, `database.py` | SQLite tables, indexes, idempotent migrations on `studio.db`. |
| Studio domain store | `web/studio/studio/accounts/feedback.py`, `accounts/__init__.py` | HMAC hashing, validation, rate limits, CRUD, atomic auto-upvote, safe merge vote transfer, cross-language search, triage queries. |
| Studio translator | `web/studio/studio/feedback_translate.py`, `config.py` | Script-based `source_locale` detection, SQLite-cached batched LLM translation (`gemini` or `openai`-compatible), in-flight coalescing, graceful fallback. |
| Studio HTTP API | `web/studio/studio/api/feedback.py`, `api/__init__.py` | Public/device endpoints (`Cache-Control: private, no-store`), `admin_user` endpoints, background team email notices for private bugs & abuse reports. |
| Studio Admin UI | `web/app/pages/studio/admin.vue`, `web/app/components/studio/AdminFeedback.vue`, `web/app/composables/useStudio.js` | Triage filters, status/version updates, team reply + pin, merge picker, hide/lock/ban controls. |
| Desktop pure contract | `apps/desktop/src/feedback-contract.ts` | Shared types, bounds, diagnostics allowlist, response parser/normalizer. |
| Desktop HTTP client | `apps/desktop/src/feedback-client.ts` | Bounded `fetch` client targeting `marketplaceOrigin()`, timeouts, byte limits, offline error classification. |
| Desktop IPC & state | `apps/desktop/src/control-center-feedback-ipc.ts`, `app-state.ts`, `windows.ts`, `control-center-preload.cjs`, `control-center-route.ts` | Main-process IPC handlers, `deviceId` & `feedbackDisplayName` ownership, sanitized diagnostics collection, deep-link routing. |
| Desktop UI & i18n | `apps/desktop/src/renderer/src/feedback/*`, `shell/AppShell.tsx`, `main.tsx`, `pets/GetPetsPage.tsx`, `components/MarketplaceBrowser.tsx`, `i18n/locales/*.ts`, `public/illustrations/feedback.webp` | Native React UI, optimistic voting, duplicate deflection, 9 locale catalogs, header artwork. |

---

## Backend data model (`web/studio`)

All tables live in `studio.db` via `web/studio/studio/accounts/feedback_schema.py`:

### Tables

1. **`feedback_posts`**
   - `id TEXT PRIMARY KEY` (URL-safe short ID)
   - `category TEXT NOT NULL` (`pet | plugin | feature | bug`)
   - `title TEXT NOT NULL`
   - `body TEXT NOT NULL`
   - `source_locale TEXT NOT NULL DEFAULT 'en'`
   - `status TEXT NOT NULL DEFAULT 'open'` (`open | building | shipped | closed`)
   - `shipped_version TEXT` (nullable, e.g. `"5.0.2"`)
   - `visibility TEXT NOT NULL DEFAULT 'public'` (`public | private`)
   - `approved INTEGER NOT NULL DEFAULT 1` (`0` when `FEEDBACK_REQUIRE_APPROVAL=1` holds new public posts)
   - `author_device_hash TEXT NOT NULL`
   - `author_user_id TEXT REFERENCES users(id)` (nullable, reserved for 5.1 Studio auth)
   - `author_name TEXT` (nullable; blank stored as `NULL`)
   - `diagnostics_json TEXT` (nullable JSON of allowlisted fields)
   - `merged_into_id TEXT REFERENCES feedback_posts(id)` (nullable)
   - `hidden INTEGER NOT NULL DEFAULT 0`
   - `locked INTEGER NOT NULL DEFAULT 0`
   - `pinned_comment_id TEXT` (nullable)
   - `vote_count INTEGER NOT NULL DEFAULT 0`
   - `comment_count INTEGER NOT NULL DEFAULT 0`
   - `team_replied INTEGER NOT NULL DEFAULT 0`
   - `created_at REAL NOT NULL`, `updated_at REAL NOT NULL`
   - Indexes on `(visibility, hidden, approved, status, vote_count DESC, created_at DESC)`, `(category, status, created_at DESC)`, and `(author_device_hash, created_at DESC)`.

2. **`feedback_votes`**
   - `post_id TEXT NOT NULL REFERENCES feedback_posts(id)`
   - `device_hash TEXT NOT NULL`
   - `user_id TEXT REFERENCES users(id)` (nullable)
   - `created_at REAL NOT NULL`
   - `PRIMARY KEY (post_id, device_hash)`

3. **`feedback_comments`**
   - `id TEXT PRIMARY KEY`
   - `post_id TEXT NOT NULL REFERENCES feedback_posts(id)`
   - `body TEXT NOT NULL`
   - `source_locale TEXT NOT NULL DEFAULT 'en'`
   - `author_device_hash TEXT` (nullable for admin-authored replies)
   - `author_user_id TEXT REFERENCES users(id)` (nullable)
   - `author_name TEXT` (nullable)
   - `is_team INTEGER NOT NULL DEFAULT 0`
   - `hidden INTEGER NOT NULL DEFAULT 0`
   - `created_at REAL NOT NULL`, `updated_at REAL NOT NULL`
   - Index on `(post_id, hidden, created_at ASC)`.

4. **`feedback_reports`**
   - `target_kind TEXT NOT NULL` (`post | comment`)
   - `target_id TEXT NOT NULL`
   - `device_hash TEXT NOT NULL`
   - `reason TEXT NOT NULL` (`spam | abusive | off_topic | duplicate`)
   - `created_at REAL NOT NULL`
   - `PRIMARY KEY (target_kind, target_id, device_hash)`

5. **`feedback_device_bans`**
   - `device_hash TEXT PRIMARY KEY`
   - `reason TEXT NOT NULL DEFAULT ''`
   - `created_at REAL NOT NULL`

6. **`feedback_rate_events`**
   - `actor_key TEXT NOT NULL` (`dev:<hash>` or `ip:<hash>`)
   - `action TEXT NOT NULL` (`post | comment | vote | report`)
   - `created_at REAL NOT NULL`
   - Index on `(actor_key, action, created_at)` (pruned automatically for rows older than 24h).

7. **`feedback_translations`**
   - `target_kind TEXT NOT NULL` (`post | comment`)
   - `target_id TEXT NOT NULL`
   - `locale TEXT NOT NULL` (one of OpenPets' 9 supported locales)
   - `source_hash TEXT NOT NULL` (truncated SHA-256 of source text; invalidates automatically on post edit)
   - `title TEXT` (non-null for `post`, `NULL` for `comment`)
   - `body TEXT NOT NULL`
   - `created_at REAL NOT NULL`
   - `PRIMARY KEY (target_kind, target_id, locale)`

### Auto-translation configuration (`STUDIO_FEEDBACK_TRANSLATE_*`)

Translation is opt-in via environment variables in `web/studio/studio/config.py`;
when `STUDIO_FEEDBACK_TRANSLATE_API_KEY` is unset, endpoints return original
text with `translated: false`:

- `STUDIO_FEEDBACK_TRANSLATE_PROVIDER` — `gemini` (default) or `openai` (works with OpenAI, OpenRouter, DeepSeek, or any OpenAI-compatible `/chat/completions` endpoint).
- `STUDIO_FEEDBACK_TRANSLATE_API_KEY` — provider API key.
- `STUDIO_FEEDBACK_TRANSLATE_MODEL` — defaults to `gemini-2.5-flash-lite` for `gemini` and `gpt-4.1-nano` for `openai`.
- `STUDIO_FEEDBACK_TRANSLATE_BASE_URL` — optional endpoint base URL override (e.g. `https://openrouter.ai/api/v1`).
- `STUDIO_FEEDBACK_TRANSLATE_TIMEOUT_SECONDS` — per-request timeout (default `8`).

Creating or editing a non-English post/comment pre-warms its English translation
in the background; posting a team reply on a non-English thread pre-warms its
translation into the post's `source_locale`. Other locales translate lazily in
batched calls (up to 10 items per call, coalesced per `(kind, id, hash, locale)`)
and stay cached in SQLite.

### Portable SQLite trending formula

To avoid depending on SQLite compile-time math extensions (`POW()`), trending
ranking uses pure arithmetic supported on every SQLite build:

```text
score = (vote_count + 1.0) / (1.0 + MAX(0.0, (now - created_at) / 86400.0) / 7.0)
```

---

## REST API contract (`web/studio/studio/api/feedback.py`)

### Device identity header

- Desktop sends `X-OpenPets-Device: <deviceId>` (16–128 printable non-whitespace
  characters).
- Any `GET` request carrying `X-OpenPets-Device` receives
  `Cache-Control: private, no-store` and `Vary: X-OpenPets-Device`.
- Mutations require a valid `X-OpenPets-Device` header (or admin session for
  `/api/admin/feedback/*`).

### Public & device endpoints

| Method & Path | Purpose | Key behavior & invariants |
| --- | --- | --- |
| `GET /api/feedback` | List feedback posts | Query params: `category` (`all\|pet\|plugin\|feature\|bug`), `sort` (`top\|trending\|new`), `status` (`active\|building\|shipped\|closed\|all`), `q` (matches originals and cached translations), `mine` (`bool`), `locale` (target locale or `original`), `offset`, `limit` (`<= 50`). Public view excludes `private`, `hidden`, `merged`, and unapproved posts. `mine=true` returns the caller device's own posts including `private` and pending-approval items. |
| `GET /api/feedback/similar` | Duplicate deflection while typing | Query params: `q` (supports CJK tokens and translated matches), optional `category`, optional `locale`. Returns top 3 open, approved, public, non-merged matches (never returns private bugs). |
| `GET /api/feedback/{post_id}` | Post detail + flat comments | Query param: optional `locale`. Returns post, `votedByMe`, `authoredByMe`, `canEdit`, `sourceLocale`, `translated`, `translatedLocale`, `originalTitle`/`originalBody` (when translated), `mergedInto` summary (if merged), `pinnedComment`, and visible flat comments. Private posts return `404` unless caller is the authoring device or an admin. |
| `POST /api/feedback` | Create post | Validates category, title (`4..120`), body (`10..3000`), optional `authorName` (`<= 40`), optional `visibility` (`private` allowed only for `bug`), optional sanitized `diagnostics`, optional UI `locale` hint. Enforces device + IP rate limits and ban check. Public posts insert the author's initial vote in the same transaction (`voteCount: 1`, `votedByMe: true`). Private bugs trigger a background team email notice; non-English posts pre-warm an English translation. |
| `PATCH /api/feedback/{post_id}` | Author edit | Author device may edit `title`/`body` within 15 minutes of creation while unlocked, unmerged, and unhidden (`403`/`409` otherwise). |
| `DELETE /api/feedback/{post_id}` | Author self-delete | Author device soft-hides/removes their own post (`403` for non-authors). |
| `PUT /api/feedback/{post_id}/vote` | Toggle upvote | Body `{ on: boolean }`. Idempotent. Rejects `409` on `private`, `hidden`, `locked`, `closed`, or `merged` posts. Returns updated `{ postId, votedByMe, voteCount }`. |
| `POST /api/feedback/{post_id}/comments` | Add comment | Body `{ body, authorName? }` (`2..1500` chars). Allowed on open/building/shipped public posts and caller's own private bug; rejected `409` on locked/hidden/merged posts. |
| `DELETE /api/feedback/comments/{comment_id}` | Author delete comment | Author device hides their own comment and decrements `comment_count`. |
| `POST /api/feedback/report` | Report post or comment | Body `{ targetKind: "post"\|"comment", targetId, reason }`. Idempotent 1 report per device per target; triggers background team email notice on first report for a target. |

### Admin endpoints (`Depends(admin_user)`, `404` for non-admins)

| Method & Path | Purpose |
| --- | --- |
| `GET /api/admin/feedback` | Triage list with filters (`view`: `active\|private\|reported\|pending\|building\|shipped\|closed\|hidden\|all`, `category`, `q`, `locale` defaulting to `en`, `offset`, `limit`), including report counts, diagnostics, `sourceLocale`, translations, and truncated device hash for moderation. |
| `PATCH /api/admin/feedback/{post_id}` | Update `status`, `shippedVersion`, `category`, `approved`, `hidden`, `locked`, or `pinnedCommentId`. |
| `POST /api/admin/feedback/{post_id}/reply` | Post an official `OpenPets Team` comment (`is_team = 1`, sets `team_replied = 1`, optional `pin: true`). Works on both public posts and private bugs. |
| `POST /api/admin/feedback/{post_id}/merge` | Body `{ targetPostId }`. Rejects if source is `private`, source == target, or target is `private`/`hidden`/`merged`. Atomically sets `merged_into_id = targetPostId`, `status = 'closed'`, transfers unique `feedback_votes` via `INSERT OR IGNORE`, and recomputes target `vote_count`. |
| `POST /api/admin/feedback/bans` | Ban a `deviceHash` (with optional reason); blocks future writes from that install. |
| `DELETE /api/admin/feedback/bans/{device_hash}` | Lift a device ban. |

### Rate limits & spam kill-switch

| Action | Per `device_hash` | Per `ip_hash` | Window |
| --- | --- | --- | --- |
| Create post | 3 | 8 | 24 hours |
| Create comment | 10 | 30 | 1 hour |
| Vote toggle | 60 | 180 | 1 hour |
| Report | 10 | 25 | 24 hours |

Setting `FEEDBACK_REQUIRE_APPROVAL=1` in the Studio API environment puts newly
created public posts into `approved = 0` until approved in Studio Admin
(authors still see their own post under `Mine` with a *Pending review* pill).

---

## Desktop IPC surface (`apps/desktop`)

Exposed on `window.openPetsControlCenter` in `apps/desktop/control-center-preload.cjs`
and registered via `apps/desktop/src/control-center-feedback-ipc.ts`:

- `listFeedback(query)` → `openpets:feedback-list`
- `findSimilarFeedback(query, category)` → `openpets:feedback-similar`
- `getFeedbackDetail(postId)` → `openpets:feedback-detail`
- `createFeedbackPost(input)` → `openpets:feedback-create`
- `editFeedbackPost(postId, patch)` → `openpets:feedback-edit`
- `deleteFeedbackPost(postId)` → `openpets:feedback-delete`
- `voteFeedbackPost(postId, on)` → `openpets:feedback-vote`
- `addFeedbackComment(postId, input)` → `openpets:feedback-comment-add`
- `deleteFeedbackComment(commentId)` → `openpets:feedback-comment-delete`
- `reportFeedback(input)` → `openpets:feedback-report`
- `getFeedbackProfile()` → `openpets:feedback-profile-get` (returns saved `displayName` + live sanitized `diagnosticsPreview` so the Bug form can preview exact fields before submission)

---

## Delivery passes & launch checklist

1. **Pass 1 — Studio backend (`web/studio`):** Schema, store, API routes, and
   `pytest` coverage for auto-upvote, idempotent voting, merge vote
   deduplication, private bug isolation, `Cache-Control: private, no-store`,
   dual device/IP rate limits, and admin moderation.
2. **Pass 2 — Desktop app (`apps/desktop`):** Pure contract, bounded HTTP
   client, IPC module, route/preload wiring, Control Center `Feedback` page +
   detail + submit modal, contextual links from `GetPetsPage` and
   `MarketplaceBrowser`, 9 `.ts` locale catalogs, `feedback.webp` illustration,
   and desktop behavior/contract tests.
3. **Pass 3 — Studio Admin UI (`web/app`) & Day-1 Seeding:** Add `Feedback`
   section in `web/app/pages/studio/admin.vue` (`AdminFeedback.vue`),
   deploy, and seed 6–8 real starter posts from `v5.txt` across Pets, Plugins,
   and Features before v5.0.0 goes live.
4. **Post-v5.0.0 additive upgrades:** 5.1 Studio account linking, public
   `openpets.dev/feedback` web mirror on the same API, unread sidebar indicator
   when the team replies to or ships a post the user created/voted on, bug
   screenshot uploads (R2), and `What's New` shipped-request deep-links.
