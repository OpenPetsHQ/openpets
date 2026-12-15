# Community Feed

The v5.0.0 Control Center **Feed** unifies official OpenPets updates, Motion pet drops, weekly Pet Choice voting, and the global Studio community stream into a single primary destination (`Feed`), replacing the standalone `What's New` sidebar tab while keeping `Feedback` separate.

## Product direction

- **Single primary destination (`Feed`)** positioned in the primary sidebar right after `Companions` (keeping `Companions` as the default landing route).
- **Two filter tabs**:
  - **`All` (Global Feed)** — shows at most one pinned hero at the top (an open weekly Pet Choice ballot takes priority over a pinned official announcement), followed by a chronological stream interleaving official `announcements/v2.json` posts with global Studio community items (`GET /api/feed?tab=foryou`), with Motion Pet Drops and active Challenges woven in as native cards.
  - **`Updates`** — filters the Feed to official releases, changelogs, and announcements (`announcements/v2.json` + app update banner). Legacy `"whats-new"` routes, tray entries, and announcement CTAs resolve to `Feed -> Updates`.
- **Zero-login browsing and native 1-click install** — anonymous users browse `All` and `Updates`, read comment threads, copy canonical share links, and 1-click install Motion catalog pets, Studio community pets, and Marketplace plugins directly from feed cards.
- **Outward share loops** — every Moment, Community Pet, Motion Drop, and Pet Choice ballot exposes a 1-click canonical `https://openpets.dev/...` share link (and posting a Moment surfaces an immediate copy-link action).
- **Low-friction Studio sign-in** — Google 1-click sign-in (PKCE one-time-code desktop handoff via `openpets://studio-auth`) and Email 6-digit code, prompted lazily when clicking Heart, Vote, Comment, or Post a Moment.
- **Tweet-simple Quick Post** — caption, pasted/dropped/picked screenshots (up to 4 images, <= 10 MB each), and an optional single installed-pet tag. Multi-pet Playdate scene editing and pet generation stay on Studio web (`openpets.dev/studio`).
- **Scope intentionally deferred past v5.0.0** — `Following` tab and Follow buttons (deferred until creator density warrants a follow graph).

## Ownership & architecture

| Layer | Owner | Responsibility |
| :--- | :--- | :--- |
| Pure contract & parsers | `apps/desktop/src/studio-contract.ts` | Feed/Auth/Ballot/Comment types, strict runtime parsers, Studio media URL allowlist, canonical `openpets.dev` share-link builder. |
| PKCE link parser | `apps/desktop/src/studio-auth-link-protocol.ts` | Electron-free parser for `openpets://studio-auth?code=...&nonce=...` deep links. |
| Encrypted session store | `apps/desktop/src/studio-session.ts` | OS-keychain (`safeStorage`) bearer token persistence (`studio-session.enc`), cached public account summary, pending PKCE verifier/nonce state, `401` auto-invalidation, and session-change notifications. |
| Bounded HTTP client | `apps/desktop/src/studio-client.ts` | Main-process HTTPS client targeting `studio-api.openpets.dev` with timeouts, response byte caps, `redirect: "error"`, optional Bearer auth, and multipart image uploads. |
| Control Center IPC | `apps/desktop/src/control-center-feed-ipc.ts` | Sender-authorized IPC handlers, staged image-upload handles (no raw filesystem paths over IPC), origin-locked community pet ZIP installs, and Studio web deep-link validation. |
| Renderer timeline & UI | `apps/desktop/src/renderer/src/feed/*` | Unified `FeedPage` (`All` / `Updates`), pure timeline composer (`feed-timeline.ts`), `FeedBallotCard`, `MotionDropsCard`, `FeedItemCard`, `FeedCommentsDialog`, `MomentComposerDialog`, `StudioSignInDialog`. |
| Studio API & web handoff | `web/studio/studio/api/auth.py`, `web/studio/studio/accounts/google.py`, `web/app/pages/studio/sign-in.vue`, `web/studio/studio/catalog.py`, `web/studio/studio/api/social_views.py` | PKCE single-use desktop Google OAuth exchange (`POST /api/auth/desktop/exchange`) and Motion catalog ref resolution in Moments/Feed. |

## Security & operational invariants

- **No raw bearer tokens in the renderer or OS URLs.** The bearer token never leaves the main process; `openpets:studio-session-get` returns only public profile summary and provider availability. Google desktop OAuth passes a short-lived (60 s), single-use PKCE exchange code through `openpets://studio-auth` and verifies `SHA-256(codeVerifier)` server-side.
- **Control Center CSP stays locked (`connect-src 'self'`).** All Studio API calls and uploads go through main-process IPC. Studio images (`atlas.webp`, `avatar.webp`, uploaded Moment images, Pet Choice portraits, Marketplace media) are allowlisted explicitly in `PetSprite.tsx` and `studio-contract.ts` by exact Studio API host and path prefix.
- **Community pet installs stay origin-locked.** `openpets:feed-install-community-pet` validates the project ID and downloads strictly from `${marketplaceOrigin()}/api/community/${projectId}/download` through the shared `installPetFromZipUrlWithResult()` pipeline (25 MB cap, ZIP validation, atomic install transaction, pinned-pet sync, dashboard refresh).
- **Offline resilience.** If `studio-api.openpets.dev` is unreachable, the Feed still renders official announcements (cached or bundled v5 fallback) and Motion Drops with a non-blocking retry notice for community items.

## Phased delivery

1. **Phase 1**: Shared Studio contracts, PKCE deep-link parser, `safeStorage` session store, bounded Studio HTTP client, and unit tests.
2. **Phase 2**: Main-process Feed IPC handlers, `"whats-new"` → `Feed -> Updates` route aliasing, `openpets://studio-auth` lifecycle wiring, preload bridge, Studio media allowlist, and IPC tests.
3. **Phase 3**: Unified Control Center `FeedPage` (`All` / `Updates`), `AppShell` consolidation, extracted official announcement cards, Pet Choice ballot, Motion Drops card, community feed cards, Comments dialog, tweet-simple Moment composer, Google + Email sign-in dialog, and i18n.
4. **Phase 4**: `web/studio` + `web/app` PKCE desktop Google OAuth handoff and Motion catalog ref resolution + backend `pytest` tests + permanent docs/codemap updates.
