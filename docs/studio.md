---
description: "v5.0.0 monetization & Studio plan: Credits Wallet, Stripe Checkout desktop flow, Motion credit_unlock contract, slim in-app Classic Pet Creator, and Product Owner review tuning."
---

# Credits, Motion Unlocks & In-App Studio (`v5.0.0`)

> **Status: Shipped in `v5.0.0`.** Implemented across `@open-pets/pet-format` (`299295f6`, `d0e1cd2d`), nested `web/` (`b1b709e4`, `30ee778a`), and `apps/desktop` (`e2542b9a`, `298157f4`, `59f9b49a`, `1e9eefdc`). Note: `web/` is a separate nested repository not yet connected to the Greptile dashboard.

OpenPets `v5.0.0` connects the already-shipped desktop Studio authentication (`apps/desktop/src/studio/studio-session.ts`) to the existing Stripe billing, credit ledger, Motion unlock gating, and Classic pet generation backend in `web/studio/` so monetization launches cleanly on day one without delaying `v5.0.0` with a duplicate full web editor.

---

## 1. Product Vision, Monetization Tone & Why This Ships in `v5.0.0`

Most of the heavy infrastructure already exists across the workspace:

- **Desktop Studio authentication** is live with `safeStorage`-encrypted tokens, Google PKCE sign-in, and `openpets://studio-auth` callback handling (`apps/desktop/src/studio/studio-session.ts`, `apps/desktop/src/studio/studio-auth-link-protocol.ts`).
- **Prepaid Credits & Stripe Checkout** already run in `web/studio/` with an idempotent credit ledger (`web/studio/studio/accounts/credits.py`), Stripe pack lookup/checkout/confirm/webhook handling (`web/studio/studio/billing.py`, `web/studio/studio/api/billing.py`), and `credits` + `costs` returned on `/api/auth/me` (`web/studio/studio/api/auth.py`).
- **Motion rarity & unlock gating** is already built end to end across `@open-pets/pet-format`, `web/studio`, and `apps/desktop` (`docs/motion-rarity.md`).
- **Classic pet generation** already exposes project creation, look candidates, retry/approve flows, signed asset previews, and ZIP downloads (`web/studio/studio/api/projects.py`, `web/studio/studio/api/assets.py`).

Because those foundations are in place, `v5.0.0` can launch sustainable day-one revenue across three focused pillars:

1. **Native Credits Wallet & Stripe Checkout** inside Control Center (live balance, pack selection, purchase history, browser checkout + `openpets://studio-billing` bounce + webhook/focus fallback).
2. **Engine-ready Motion `credit_unlock` trigger** as a 5th unlock rule alongside `fetch_count`, `pet_choice_vote`, `challenge_won`, and `limited_claim` — ready to enable via `motion/catalog.v1.json` without hardcoding paid launch pets.
3. **Dedicated `Studio` Control Center page** covering the whole life of a generated Classic pet: create it, choose a look, animate it, redo what went wrong, install it and share it. See [The Studio page](#the-studio-page).

### Core monetization principles

Aligned with [v5.md](v5.md) and [challenges.md](challenges.md):

1. **Zero paywall for belonging:** Free desktop users with `0` credits keep full access to free Motion and Classic pets, default plugins, built-in Fetch, Community (`Feed`, `Challenges`, `Pet Vote`, Profiles), Notifications, and all earned unlocks (`fetch_count`, `pet_choice_vote`, `challenge_won`, `limited_claim`).
2. **Cozy companion tone, never gacha/F2P nagging:** Do not plaster a persistent `0 credits +` wallet across `Companions`, `Community`, `Plugins`, or `Settings`. No pulsing upsell badges, no artificial scarcity timers, and no dark-pattern FOMO countdowns on paid unlocks.
3. **Honest Classic vs. Motion framing:** `web/studio/studio/engine/` currently generates **Classic spritesheet pets** (8-column 192×208 atlases), while `v5.0.0` leads with **Motion pets**. Every in-app Studio surface and `Get Pets` CTA explicitly labels generated pets as **"Custom Pixel Pets (Classic sprites)"** so paying users never expect Motion video generation before it exists.
4. **Try-before-you-commit pricing transparency:** Show real pet equivalents (`~N custom pets` per pack, matching `web/app/components/studio/BuyCreditsSheet.vue`) and upfront two-stage costs (`1` credit to preview a look → `11` credits to animate → `12` total; failed generations auto-refunded).
5. **Preview-first, permanent ownership for Motion `credit_unlock`:** Users can always preview locked Motion pets and outfits interactively before spending credits. Once unlocked, ownership persists both server-side (`motion_unlock_claims`) and offline locally (`app-state.ts`), and updating an installed pet never re-locks it.
6. **Direct desktop checkout economics:** Opening Stripe Checkout in the user's system browser avoids 30% app-store fees while keeping payment credentials and raw Studio bearer tokens strictly out of the Electron renderer.

---

## 2. Product Owner Review & Tuning Decisions

The table below records the concrete Product Owner review findings that tuned the initial technical draft into this specification.

| # | Area | Initial Draft | PO-Tuned Decision | Why It Matters |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **Credits Pill placement** | Global wallet pill always visible across the Control Center shell. | **Contextual Credits Pill only** — shown in `Studio` header, in `Get Pets` / `Pet Detail` / `Outfit Panel` when signed in with `> 0` credits or viewing a `credit_unlock` target, and in the Account/Profile popover. | Protects the cozy, uncluttered feel of `Companions`, `Community`, `Plugins`, and `Settings` for free users. |
| 2 | **Buy Credits shortfall flow** | Generic pack picker modal. | **Shortfall-aware modal (`need` parameter) + post-purchase resume** — mirrors `BuyCreditsSheet.vue`: auto-selects the smallest pack covering `need - balance`, displays `~N custom pets` and a `Best Value` tag, and offers a 1-click **"Continue & Unlock"** / **"Continue & Animate"** CTA after purchase confirmation. | Eliminates mental math and drop-off when a user is 2 credits short mid-action. |
| 3 | **Creation pricing honesty** | Shows the look cost (`1–3 credits`) on the create form, revealing animation cost only after look selection. | **Eliminate the 1-credit bait-and-switch** — the create form's button carries the price of the looks, and the line beside it names what animating costs later (`costs.animate`, currently `11` credits). Every button that spends credits shows its price. | Builds trust on the very first purchase and prevents frustrated refund requests. |
| 4 | **`0`-credit Studio empty state** | Standard empty grid + disabled create button. | **Welcoming `0`-credit onboarding state** — shows what Studio creates, transparent 2-step pricing, primary **"Get Credits to Start"** CTA, ways to earn free credits on the Credits page, and a path back to free catalog pets (`Get Pets`). | Turns a cold paywall into an encouraging invitation with clear expectations. |
| 5 | **Paid Motion outfit gating** | Validate `credit_unlock` on the outfit target key independently. | **Parent-pet prerequisite guard** — reject purchasing a `credit_unlock` outfit in both `POST /api/motion-unlocks/purchase` and desktop UI when its parent Motion pet is locked and unowned. | Prevents users from paying credits for an outfit they cannot equip. |
| 6 | **Checkout resilience** | Rely mainly on `openpets://studio-billing` deep link returning to the app. | **Handle real-world Windows/macOS edge cases** — manual **"Return to OpenPets"** button on `/studio/desktop-billing` when browsers block custom schemes; throttled window-focus balance refresh for 15 minutes while checkout is pending (backed by Stripe webhooks) for closed-tab buyers; calm processing state for async `pending` payments; pending checkout bound to `accountId` and cleared on logout/account switch. | Avoids "I paid and nothing happened" support tickets across browsers and OSes. |
| 7 | **Sidebar IA & badge discipline** | Unspecified indicator behavior for the new `Studio` nav item. | **6th primary sidebar item** right after `Get Pets` (updating `docs/desktop.md` and noting the evolution from 5 to 6 primary items in `docs/challenges.md`). Badge-free except for one quiet dot when the user's own active generation job transitions to `awaiting_approval` or `ready` (clears on visit). | Keeps navigation calm while notifying users when their paid generation needs attention. |
| 8 | **Desktop vs. Web Studio boundary** | Ambiguous boundary on how far in-app editing goes. | **Pet generation is in the app and never hands off to the website.** Studio holds only the generation process; anything else belongs elsewhere in the app. The pixel-level tools (frame picking, strip repainting), Classic activities, ZIP import and multi-pet scenes are not part of the app, and the app does not link to them. | Users finish a pet where they started it. |
| 9 | **`credit_unlock` launch scope** | Unclear whether paid pets ship hardcoded in `v5.0.0`. | **Engine-ready rollout** — ship the complete contract, atomic endpoint, and desktop UI in `v5.0.0` with **zero hardcoded paid pets in code**. Entries in `motion/catalog.v1.json` enable paid Motion pets/outfits dynamically without an app release. | Decouples engineering ship date from art/pricing merchandising decisions. |

---

## 3. Architecture, Ownership & Contracts

```mermaid
flowchart LR
  subgraph Desktop["Electron Desktop (Control Center + Main)"]
    UI["StudioPage / BuyCreditsDialog / GetPetsPage"]
    IPC["control-center-studio-ipc.ts"]
    MU["motion-unlocks-service.ts"]
    PROTO["openpets://studio-billing"]
  end

  subgraph Web["openpets.dev (Nuxt + FastAPI)"]
    API_BILL["/api/billing/*"]
    API_MU["/api/motion-unlocks/purchase"]
    API_PROJ["/api/projects/*"]
    NUXT["/studio/desktop-billing.vue"]
  end

  STRIPE["Stripe Checkout"]

  UI <--> IPC
  UI <--> MU
  IPC --> API_BILL
  IPC --> API_PROJ
  MU --> API_MU
  API_BILL --> STRIPE
  STRIPE --> NUXT
  NUXT --> PROTO
  PROTO --> IPC
```

### Ownership & contracts

| Layer | Owner | Responsibility & Contract Changes |
| :--- | :--- | :--- |
| **Shared catalog & unlock contract** | `packages/pet-format/src/catalog-validation.ts` | Extend `CatalogUnlockRule` with `{ kind: "credit_unlock"; credits: number }`. Validate `credits` as an integer in `1..10000` (reject floats, booleans, extra keys, and any `unlock` rule on `"default"` outfits). |
| **Shared unlock evaluator** | `packages/pet-format/src/motion-unlocks.ts` | Add `"credit_unlock"` to `MotionUnlockReason`, optional `claimedReasons` map on `MotionStudioProgress`, and `"purchasable"` to `MotionUnlockStatus`. Signed-out `credit_unlock` evaluates to `sign_in_required`; signed-in unowned evaluates to `purchasable`; owned via local record or `claimedKeys` stays `unlocked` with `reason: "credit_unlock"` (via `claimedReasons` or rule fallback). |
| **Studio catalog parser** | `web/studio/studio/catalog.py` | Extend `_parse_unlock()` to parse `credit_unlock` rules (`credits` int in `1..10000`) on Motion pets and non-default outfits. |
| **Studio database schema & migration** | `web/studio/studio/accounts/social_schema.py`, `web/studio/studio/accounts/database.py` | Add `reason TEXT NOT NULL DEFAULT 'limited_claim'` column on `motion_unlock_claims`, plus an idempotent `ALTER TABLE` migration for existing SQLite databases. |
| **Studio atomic unlock purchase** | `web/studio/studio/accounts/motion_unlocks.py` | Include `claimedReasons` in `snapshot()`. Add `purchase_with_credits(user_id, target_key, credits, now)` in a **single SQLite transaction**: return `(snapshot, True)` if already claimed; verify balance against `BALANCE_SQL` or raise `StudioError(402, "not enough credits")`; insert negative `spend` entry into `credit_entries` with unique ref `motion_unlock:<targetKey>` + emit `credit_notice`; insert `(user_id, target_key, timestamp, "credit_unlock")` into `motion_unlock_claims`. |
| **Studio unlock API** | `web/studio/studio/api/motion_unlocks.py` | Add `POST /api/motion-unlocks/purchase` accepting `{ targetKey }`. Validate `targetKey`, confirm Motion catalog item exists with `rule["kind"] == "credit_unlock"`, enforce the **parent-pet prerequisite guard** for locked outfits, execute `purchase_with_credits()`, and return `{ unlocks, credits, alreadyOwned }`. |
| **Web checkout return page** | `web/app/pages/studio/desktop-billing.vue` | Stays inside the existing `STUDIO_PATH` redirect allowlist in `web/studio/studio/api/billing.py`. Reads `?purchase=cs_...`: bounces valid sessions to `openpets://studio-billing?status=success&session_id=...` and cancellations to `openpets://studio-billing?status=cancelled`. Strips query params from the URL bar and renders a manual **"Return to OpenPets"** fallback button plus safe-to-close reassurance. |
| **Desktop billing link parser** | `apps/desktop/src/studio/studio-billing-link-protocol.ts` | Pure parser (mirroring `studio-auth-link-protocol.ts`) accepting `openpets://studio-billing?status=success&session_id=cs_...` and `openpets://studio-billing?status=cancelled`, rejecting malformed/hostile URLs. |
| **Desktop Studio contracts** | `apps/desktop/src/studio/studio-contract-types.ts`, `apps/desktop/src/studio/studio-contract.ts` | Add `"insufficient_credits"` (HTTP `402`) to `StudioErrorKind`. Add credits/costs (`StudioSessionSnapshot.credits`, `.costs`), billing (`packs`, `checkout`, `confirm`, `purchases`), `claimedReasons` on `StudioMotionUnlocksSnapshot`, and slim Studio Project contracts matching `web/studio/studio/engine/summary.py` (`STUDIO_PROJECT_LIMITS`: 40-char name, 600-char concept, 3 photos, 3 looks, 8 style presets). |
| **Desktop Studio HTTP client** | `apps/desktop/src/studio/studio-client.ts` | Map HTTP `402` → `insufficient_credits`; parse `credits` and `costs` from `GET /api/auth/me`; add billing (`getBillingPacks`, `startBillingCheckout`, `confirmBillingCheckout`, `getBillingPurchases`), `purchaseMotionUnlock`, and project methods (`listProjects`, `getProject`, `createProject`, `moreProjectLooks`, `retryProjectLook`, `approveProjectLook`, `redoProjectAnimation`, `updateProjectDetails`, `setProjectSharing`, `deleteProject`). |
| **Desktop Motion unlock coordinator** | `apps/desktop/src/studio/motion-unlocks-service.ts` | Add `purchaseUnlock(targetKey)` calling `client.purchaseMotionUnlock()`, updating cached Studio unlocks, persisting offline `MotionUnlockedRecord` (`reason: "credit_unlock"`), notifying listeners, and celebrating on newly unlocked targets. |
| **Desktop Studio & billing IPC** | `apps/desktop/src/control-center/control-center-studio-ipc.ts` | Dedicated IPC owner (keeps `control-center-feed-ipc.ts` focused on feed/auth/social). Owns billing IPC (validating `https://checkout.stripe.com/` host before `openExternal`), `completeDesktopBillingLink()` broadcasting `openpets:studio-credits-changed` and `openpets:studio-billing-result`, `openpets:purchase-motion-unlock`, bounded reference photo staging (max 3), Studio project CRUD, 1-click install reusing `installCommunityPetFromZipUrl()` on `${origin}/api/projects/${id}/download?${assetQuery}`, redoing one animation, reading and changing the frames of its versions (`openpets:studio-animation-*`), and renaming a pet or editing its description. |
| **Desktop shell & deep-link wiring** | `control-center-route.ts`, `control-center-ipc-contract.ts`, `control-center-preload.ts`, `control-center-ipc.ts`, `control-center-window.ts`, `lifecycle.ts`, `main.ts` | Register `"studio"` route (with optional `studioProjectId` / `studioCreate`), declare/expose typed invoke channels and events, wire `openpets://studio-billing` in macOS `open-url`, Windows/Linux `second-instance`, and cold-start `argv`, and clear staged Studio photos on window close. |
| **Control Center UI** | `apps/desktop/src/renderer/src/shell/*`, `studio/*`, `pets/*` | Add `Studio` sidebar nav item (right after `Get Pets`), quiet completion dot, contextual `use-studio-credits.ts` pill, shortfall-aware `BuyCreditsDialog.tsx` (with `need`, `~N custom pets`, `Best Value`, purchase history, waiting/pending states, and post-purchase resume), `motion-rarity.tsx` + `GetPetsPage.tsx` / `PetDetailPage.tsx` / `PetOutfitsTab.tsx` `credit_unlock` UI + parent-pet guard + **"Create Custom Pixel Pet"** CTA, and the Studio page described [below](#the-studio-page). |
| **Localization** | `apps/desktop/src/i18n/locales/*.ts` | Add `cc.studio.*`, `cc.credits.*`, and `cc.unlock.credit*` keys in `en.ts` and backfill all 8 shipped locales (`es-419`, `fr`, `ja`, `ko`, `pt-BR`, `ru`, `zh-Hans`, `zh-Hant`) for 100% parity. |

### The Studio page

`apps/desktop/src/renderer/src/studio/`, styled by `studio.css`.

- **Home** (`StudioPage.tsx`): pets still being made, then finished pets, all on the card and grid Get pets uses. A pet waiting for the user has a Continue button, one being drawn has a progress bar. The header shows the balance, which opens Credits. Without any pets, or signed out, `StudioWelcome` explains what Studio does and costs.
- **Create** (`CreatePetDialog.tsx`): one form that starts with the kind of pet (`PetKindPicker.tsx`: each [kind](#kinds-of-pets) with the price of a whole pet, and a line on what it can and cannot do; 3D is shown as coming soon, and so is a kind Studio does not offer), then name and description beside the photos, the styles in one row below, and the number of looks next to the price it changes (`DrawLooksFooter.tsx`, shared with the outfit form). A photo is marked optional; once there is one, the description is. Auto shows an icon instead of a cat, because it is not a style of its own. Short on credits, it opens Buy credits and returns to the filled-in form; it never sends the order by itself.
- **One pet** (`StudioProjectDetailView.tsx`): the pet page's header with progress steps until the pet is ready. Choosing and drawing looks happens on the shared `pets/PetStage.tsx` (`LookStage`). After that the page is a workspace (`AnimationWorkspace`): every animation on one side and the picked one beside them, with what can be done about it ([below](#putting-an-animation-right)). It is deliberately not the page an installed pet has, which is for enjoying a pet, but the tiles and animation names are the same (`ClassicAnimationGrid`). A Motion or Pixel pet has a workspace of its own ([Kinds of pets](#kinds-of-pets)). While a pet is worked on it stands on transparent squares; its own backdrop color is for finished pets, on cards and when shared. The left run is a free mirror of the right run, so when both failed only the right one is redone. Both looking directions are one animation, `eyes`.
- **State** (`use-studio-projects.ts`, `studio-project-state.ts`): polls while anything is being drawn, extra looks included. Studio signs its picture links anew in every answer, so an unchanged picture keeps its old link until shortly before that expires; otherwise it would reload on every poll.
- **Paid actions** (`use-project-actions.ts`): Studio refuses to approve, retry or redo work that is already running. Creating a pet has no such guard, so after an unclear answer the app looks for the new pet instead of ordering again.
- **Balance**: unknown (`null`) is not zero. A failed balance request never sends anyone to Buy credits.

### Kinds of pets

Studio makes Classic, Motion and Pixel pets. `studio/studio-clips-contract.ts` names the kinds and reads what Motion and Pixel pets are made of.

| | Classic | Motion | Pixel |
|---|---|---|---|
| Made of | Rows of a spritesheet | Filmed clips | Clips drawn in true pixels |
| A whole pet with one look | 12 credits | 41 credits | 11 credits |
| A redo, or one more animation | 1 credit | 5 credits | 1 credit |
| Styles | All | All but Pixel | Always pixel art: Big pixels (the normal one) or More detail |
| Extras | Activities (website), outfits, sharing | Ready-made extras and tricks in the owner's words | Tricks in the owner's words |

- **Prices** come from Studio (`kinds` in `/api/auth/me`, kept as `kindCosts`); the numbers above are today's. A kind Studio leaves out is shown as coming soon and cannot be picked. Studio decides this for each person: until Motion and Pixel are out, only the OpenPets team gets them, so they can be tried and tuned on the live Studio. Opening them to everyone is a Studio setting and needs no app release.
- **The list of pets** is asked for with `?kinds=classic,motion,pixel`. Without it Studio answers with Classic pets only, so apps from before there were kinds never get a pet they cannot show.
- **A clip** has takes, like a Classic animation has versions. Each take has a moving preview and a still (`ClipPicture.tsx` shows the still, and the moving one when picked or pointed at, so a page of clips stays light).
- **The workspace** (`ClipWorkspace.tsx`) has the same shape as a Classic pet's: the clips on one side, the picked one beside them (`ClipPanel.tsx`) with its versions and a redo. Under the clips is what else the pet can learn: a trick described in the owner's own words (`NewTrickDialog.tsx`), and ready-made animations. Those can be taken out again; the ones every pet comes with cannot.
- **A failed clip** is refunded and does not hold up the rest. A pet can be added to the desktop once it can stand and walk.
- **Not yet:** outfits, remixes and sharing for Motion and Pixel pets, and 3D pets. The website shows Classic pets only.

How Studio makes them is in `web/studio/README.md`.

### Outfits and remixes

The other two things credits make. `studio/pet-makeover.ts` decides, for a pet on any page, which of them it can get:

| Pet | New outfit | Remix |
|---|---|---|
| The user's own finished Studio pet, up to 16 outfits | Yes | No, they can edit it |
| Official Classic pet, installed or not | Yes, through their own copy | Yes |
| Someone else's shared pet | No, only its maker can | Yes |
| Motion pets, the built-in pet, pets from a file | No | No |

- **An outfit** is a Studio project of its own (`outfitOf`), with looks and then animations like a pet's, on `StudioOutfitView.tsx`. The list of pets leaves these projects out, so `use-outfit-project.ts` loads the open one.
- **An official pet** is dressed through the user's own free copy (`importedFrom`), which the main process makes on the first outfit and reuses after that. When they add that copy to the desktop it takes the official pet's place, because both have the same pet id. Nobody else's pet can do that.
- **A remix** is a new pet that starts from another (`CreatePetDialog` with `remix`). Studio draws from the description alone, so what should be different is added to the original description, or to a line that points at the picture when its maker wrote none (`describeRemix`).
- **Where outfits are offered:** in the Outfits tab, which a pet has on its page in My pets and, once finished, in Studio (`StudioPetTabs.tsx`). The tab says how many there are, and shows the usual look, the outfits and a dashed tile to add one. In Studio, Add outfit is also at the end of the tabs, and a dot marks an outfit that waits for the user. A pet that has no outfits and cannot get any has no such tab.
- **Where remixes are offered:** a Remix button in the pet page's header, and a link on the dashed card after the user's own pets, in My pets, in Studio and on your own profile (`CreatePetCard.tsx`). The card itself starts a new pet. Pet cards carry no such buttons. Remix has a gold of its own (`Button` variant `remix`); blue is for adding a pet as it is.
- **The outfit form** (`NewOutfitDialog.tsx`) asks for the user's own words. The ideas (`outfit-ideas.ts`) are small tiles under the text that fill it in, and are switched off once the text is the user's own, so nothing typed is lost.
- **Credits:** both forms show the price on their button. Signed out, a click asks to sign in and goes on. Short of credits, the button becomes Get credits and the filled-in form stays.

`PetMakeoverDialogs.tsx` holds both dialogs and `use-pet-makeover.ts` the request; `shell/ControlCenterRoutes.tsx` opens them from every page and goes to Studio once drawing has started.

### Putting an animation right

Studio keeps every version of an animation, so trying something never costs what was already there. `AnimationPanel.tsx` offers, for the picked animation:

- **Versions** (`animation-versions.ts`), once there is more than one: Original, Redrawn with the note it was drawn with, or Edited by you. They play side by side, and clicking one puts it in the pet, for free. Both rows of looking around are drawn as a set, so they are only offered and used together; when their histories differ no pair is certain and none is offered. An animation the website mixed from several versions shows as Mixed. The mirrored left run points to the right run instead.
- **Redo**: a new drawing, for credits, with an optional note.
- **Fix a frame** (`FixFrameDialog.tsx`), for free: makes a single frame smaller or larger with the feet in place, or takes that frame from another version (not for looking around), and saves the result as a new version. With only one drawing the window says so and offers the redo that gives a second one. The arithmetic is in `frame-size.ts` and the pixels in `frame-canvas.ts`. The main process fetches and sends the frames, because the page itself may not read Studio's pictures.

When Studio's own check finds something odd, the way to put it right is highlighted and says what, such as "Frame 3 looks smaller than the others". A frame of the wrong size opens already matched to the others. Studio's warnings are about its newest drawing, so one is dropped once those frames are no longer in use.

Drawing frames by hand stays on the website.

**The pet on the desktop** does not follow these changes by itself. The app remembers which version of the pictures it installed (`atlasVersion` in the pet's `studio` source) and which finished outfits came with it (`outfitVersions`, because a new outfit does not change the pet's own version); when Studio has something newer, the pet's page says so and its card offers Update. A pet installed before the app kept versions gets a plain Update button on its page instead, and nothing is claimed about it.

### Sharing a pet

A finished pet is private until its maker shares it. Its card and its page say so: Private with a lock, Public with a globe, or Hidden when a moderator took it out of the Community. A public pet's card also counts its hearts.

Share, on the card and on the pet's page, opens `ShareStudioPetDialog.tsx`. It makes a private pet public; Studio itself adds "shared a pet" to the feed the first time, so the dialog then closes and a toast offers the link instead of a second post. Opened for a public pet, it copies the link, starts a written post with the pet in it, or makes the pet private again.

What others read about a pet is only the description its maker wrote under Edit name and description. The text it was drawn from (`concept`) stays with its maker: a pet without a description shows none.

Posts can show any public pet of the user's own, on this desktop or not (`sharedStudioPetOptions`).

### Credits

Buying credits has two places, because it is two different jobs. Both use `CreditPackPicker.tsx` and `use-credit-packs.ts`: the user picks a pack, then pays with the one button below. A plain top-up starts on the middle pack, not the dearest.

- **Credits page** (`CreditsPage.tsx`, from the profile menu and the balance in Studio's header): the balance and what it is enough for, the packs, what credits pay for (`CreditUses.tsx`), [free credits](#free-credits), help, and past purchases.
- **Top-up dialog** (`BuyCreditsDialog.tsx`): opens only when someone is short of credits in the middle of something, so that work is still there afterwards. It holds the packs and nothing else, and after paying it offers the one button that goes on with what they were doing.

A pack shows as many pets as it is good for (`PetGang.tsx`), what one pet comes to, and how much is saved against the dearest pack. Packs count in Classic pets; a line under them says what a Motion and a Pixel pet take. Every pack has its own buy button with the price. Only one pack stands out: the smallest that covers what is missing, else the best value. Checkout opens in the browser.

### Free credits

Studio pays only for things it sees happen by itself, so nobody sends proof and nobody reviews it. Links to videos and posts, follows and GitHub stars used to pay too and brought spam, so they are gone. The rules and amounts live in `web/studio/studio/accounts/earn.py`; the app shows what `GET /api/earn` says and leaves out rewards that service does not pay.

`EarnCredits.tsx` on the Credits page lists the ways, each with where to go:

- **Invite a friend:** the user's link with a Copy button. Both sides are paid when the friend buys their first pack.
- **Make a pet people love:** the first shared pet, then 10, 50 and 200 hearts on any shared pet, and every remix someone shares. It shows how far the user's most loved pet is.
- **Win a challenge:** the running Community challenge with a credit prize and the time left.
- **Publish a plugin:** opens the Build tab of Plugins. The first published version pays, once per plugin.

Under the packs, `FriendInvite.tsx` lets a new account that never bought anything add a friend's invite by its link or code (`src/studio/earn-contract.ts`), and afterwards reminds it of the extra credits its first pack brings. Every reward sends a notification that says what it was for and opens the Credits page.

---

## 4. Security, Atomicity & Operational Invariants

- **Single transaction + unique spend ref:** `motion_unlock_claims` ownership check, balance check, `credit_entries` spend (`ref = "motion_unlock:<targetKey>"`), and claim insert execute inside one SQLite transaction. Concurrent requests or retries return `alreadyOwned: true` without double-charging.
- **Parent-pet unlock prerequisite:** Purchasing a locked outfit fails with a clear error (server + UI) if the parent Motion pet is itself locked and unowned.
- **Token isolation:** Raw Studio bearer tokens never cross into the Electron renderer and are never appended to external browser URLs.
- **Strict external URL validation:** Checkout URLs returned from the backend must use `https://checkout.stripe.com/` before calling `openExternal`; `web/studio` keeps its strict `STUDIO_PATH` redirect allowlist untouched; `openpets://studio-billing` validates session IDs strictly.
- **Trusted download origin:** 1-click desktop install for Studio projects validates the constructed `${origin}/api/projects/${id}/download?${assetQuery}` URL against the trusted Studio origin before fetching ZIP bytes.
- **Zero CSP widening:** Signed `openpets.dev` candidate PNGs and atlas WebPs already load under `img-src ... https:` in both `apps/desktop/src/renderer/index.html` and `apps/desktop/vite.config.ts`.
- **Bounded lifecycle & account isolation:** Project polling runs at 3s only while jobs are active, uses request-generation guards, and stops on idle/unmount. Staged reference photos (max 3) clear when Control Center closes. Pending checkout state is bound to `accountId` and clears immediately on sign-out or account switch.

---

## 5. Phased Delivery & Release Sequencing

### Implementation phases

1. **Phase 1 — `@open-pets/pet-format`:** Extend `CatalogUnlockRule`, `validateCatalogUnlockRule()`, and `motion-unlocks.ts` with `credit_unlock` / `purchasable` / `claimedReasons` plus unit tests.
2. **Phase 2 — `web/studio` & `web/app`:** Update `catalog.py`, schema migration, atomic `purchase_with_credits()` with parent-pet guard, `POST /api/motion-unlocks/purchase`, `web/app/pages/studio/desktop-billing.vue`, and pytest coverage.
3. **Phase 3 — Desktop main process:** Add `studio-billing-link-protocol.ts`, expand Studio contracts and `studio-client.ts`, add `motion-unlocks-service.ts#purchaseUnlock()`, create `control-center-studio-ipc.ts`, wire routes/preload/lifecycle/deep-links, and add unit/behavior tests.
4. **Phase 4 — Control Center UI & i18n:** Add `Studio` nav item + completion dot, contextual `use-studio-credits.ts`, shortfall-aware `BuyCreditsDialog.tsx` with resume CTA, `credit_unlock` UI + parent-pet guard across `Get Pets` / `Pet Detail` / `Outfit Panel`, `StudioPage` + `CreatePetDialog` + `StudioProjectDetailView`, and full 9-locale i18n parity.
5. **Phase 5 — Docs, codemaps & validation:** Update `docs/motion-rarity.md`, `docs/v5-later.md`, `docs/desktop.md`, `docs/challenges.md` (note 5 → 6 primary sidebar items), folder `codemap.md` files, and run full verification gates.

### Coordination with `v5.0.0` release gates & `v5.1+`

- **Other `v5.0.0` gates remain mandatory:** Motion WebP size reduction + Windows/Linux perf verification, signed RC auto-update dry-runs (especially SignPath + `latest.yml` regeneration on Windows), and live `updates/v1.json` + `announcements/v2.json` feeds.
- **Explicitly deferred to `v5.1+`:** Hosted AI chat/voice powered by Studio credits, Motion pet/outfit AI generation, full in-app pixel/frame/wardrobe editor, and creator revenue sharing.

---

## 6. Verification & Acceptance Criteria

### Automated checks

```bash
pnpm --filter @open-pets/pet-format test
pytest web/studio/tests/
pnpm --filter @open-pets/desktop check
pnpm --filter @open-pets/desktop test
pnpm docs:build
git diff --check
```

Key new automated coverage:

- `@open-pets/pet-format`: `credit_unlock` bounds (`1..10000`), default-outfit rejection, and `evaluateMotionUnlock()` transitions (signed out, signed in unowned, owned with `reason: "credit_unlock"`, offline persistence).
- `web/studio`: `_parse_unlock` for `credit_unlock`, atomic `POST /api/motion-unlocks/purchase` (exact deduction, idempotent repeat returning `alreadyOwned: true`, `402` insufficient credits, `400` wrong unlock kind, parent-pet prerequisite rejection for outfits).
- `apps/desktop`: `studio-billing-link-protocol` parsing/rejection, `studio-client` (`402` → `insufficient_credits`, billing + project endpoints), `motion-unlocks-service#purchaseUnlock()`, `control-center-studio-ipc` (reject non-Stripe checkout URLs, staged photo bounds, trusted download origin), and renderer behavior tests for shortfall-aware `BuyCreditsDialog`, `credit_unlock` CTA/guard, and `StudioPage` Quick Create / Ready states.

### Manual acceptance tests

1. **Stripe Checkout round-trip (test mode):**
   - Sign in → verify contextual Credits Pill matches web Studio balance.
   - Trigger **Buy Credits** from a shortfall → verify smallest covering pack is auto-selected and `~N custom pets` + `Best Value` display accurately.
   - Complete Checkout → confirm `/studio/desktop-billing` bounces via `openpets://studio-billing`, confirms session, updates balance, logs purchase history, and offers the 1-click resume CTA.
   - Repeat and close the browser tab immediately after paying → refocus Control Center → verify webhook + focus-refresh updates the balance.
   - Verify signing out or switching accounts clears any pending checkout state cleanly.
2. **Motion `credit_unlock` end to end (local test `motion/catalog.v1.json`):**
   - Configure one `credit_unlock` Motion pet and one `credit_unlock` outfit.
   - Confirm signed-out shows Sign In CTA; signed-in with locked parent pet blocks outfit purchase; insufficient credits opens shortfall-aware `BuyCreditsDialog`; sufficient credits deducts once, celebrates, allows immediate install/equip, and remains unlocked offline.
3. **Slim in-app Classic Pet Creator:**
   - Click **Create Custom Pixel Pet** in `Get Pets` → lands in the `Studio` create form, with the price of the looks on the button and the cost of animating beside it.
   - Create a pet with prompt + optional reference photo → review look → approve & animate → observe live row progress and quiet `Studio` completion dot if navigated away → click **Install to Desktop** when `ready` → verify pet appears on desktop.
   - Redo one animation with a note → verify only that animation is redrawn and the price matches the button.
   - Click its original version, then use **Fix a frame** to take one frame from the redrawn one and save → verify no credits were used and the pet's page offers to update the desktop pet.
   - Adjust the size of one frame and save → verify a new "Edited by you" version is in use → update the desktop pet and verify it shows the change.
