---
description: Motion pet and outfit rarity tiers, unlock rules, provenance, Studio API endpoints, and desktop enforcement boundaries.
---

# Motion Rarity & Unlocks

Motion pets and individual Motion outfits support an optional **4-tier rarity system** (`common`, `rare`, `epic`, `legendary`), optional **edition labels** (such as `v5 Launch` or `Drop #01`), and **earned or claimable unlock rules**.

## Product direction

- **Five high-signal unlock triggers:**
  - `fetch_count` — local desktop play (completing Fetch rounds; works offline with zero sign-in).
  - `limited_claim` — time-boxed Motion Drops and Launch gifts claimed through Studio sign-in within `[startsAt, endsAt]`.
  - `pet_choice_vote` — participating in Weekly Pet Choice ballots.
  - `challenge_won` — prestige trophy unlocks for Challenge winners.
  - `credit_unlock` — permanent unlock for Studio credits (`1..10000`), verified and deducted atomically via `POST /api/motion-unlocks/purchase` with a parent-pet unlock prerequisite guard for outfits.
- **Visual restraint:** `common` pets and outfits stay clean and unbadged so `rare`, `epic`, and `legendary` stand out. Browse cards surface at most one compact rarity pill and subtle card framing; edition chips, unlock progress, and provenance live on Pet Detail, Outfit Panel, and Motion Drops cards.
- **No dead FOMO cards:** Once a `limited_claim` drop window expires, unclaimed drops are hidden from the public Get Pets browser and Feed Motion Drops shelf while owners continue to see their badges in Companions, Pet Detail, and Feed Moments. In `Community -> Feed`, `MotionDropsCard` only surfaces active unclaimed `limited_claim` drops (evergreen catalog Motion pets stay in `Get Pets`).
- **Direct unlock deep links & trophy shelf:** `pet_choice_vote` unlock callouts jump straight to `Community -> Pet Vote`, `challenge_won` unlock callouts route directly to `Community -> Challenges` (with `challengeSlug`), and Creator Profiles surface server-verified keepsakes & Motion trophies (`claimedKeys`, `challengeWonSlugs`, `votedRoundIds`) on the `Trophies & Badges` tab.
- **Keepsake provenance:** Unlocked pets and outfits persist `{ targetKey, unlockedAt, reason }` so Pet Detail can surface how and when the companion or outfit was earned.
- **Safe defaults:** The `default` outfit of any pet is always unlocked. If a creator schedule points at a currently locked outfit, runtime rendering falls back cleanly to `default`, and the Outfit Schedule UI labels the locked rule honestly.

## Ownership & contracts

| Layer | Owner | Responsibility |
| :--- | :--- | :--- |
| Catalog contract & validation | `packages/pet-format/src/catalog-validation.ts` | Optional `rarity`, `edition`, `unlock`, and `outfits[]` fields on `CatalogMotionPetV1` / `CatalogPetV2`, strict bounds validation, and rejecting `unlock` on `"default"`. |
| Pure unlock evaluator | `packages/pet-format/src/motion-unlocks.ts` | Target keys (`pet:<id>`, `outfit:<petId>:<outfitId>`), rarity ranking, deterministic `evaluateMotionUnlock()`, badge visibility, and expired-drop filtering. |
| Studio catalog & API | `web/studio/studio/catalog.py`, `web/studio/studio/accounts/motion_unlocks.py`, `web/studio/studio/api/motion_unlocks.py`, `web/studio/studio/api/social_views.py` | Load `motion/catalog.v1.json` rarity/edition/unlock metadata (incl. `credit_unlock`), expose `rarity`/`edition` on Feed Moment catalog pets, serve `GET /api/motion-unlocks` (incl. `claimedReasons`), validate/record `POST /api/motion-unlocks/claim` against server time, and atomically charge/record `POST /api/motion-unlocks/purchase` with parent-pet outfit checks. |
| Local state & cache | `apps/desktop/src/state/motion-progress-core.ts` | Persist `preferences.motionProgress` (`fetchRounds`, `unlockedRecords`, `accountUnlockedRecords` incl. `credit_unlock`) and `preferences.installedPetCatalogMeta` (preserving cached `credit_unlock` rules) so unlocks and badges work offline and across pet updates. |
| Unlock coordinator | `apps/desktop/src/studio/motion-unlocks-service.ts` | Combine local progress, Studio unlock snapshots, and catalog rules; handle Fetch completion increments, Studio claims, `credit_unlock` purchases (with desktop parent-pet guard and session-change rechecks), invalidation on Feed/auth changes, celebration triggers, and change notifications. |
| Enforcement boundaries | `apps/desktop/src/pets/pet-installation.ts`, `apps/desktop/src/pets/pet-wardrobe.ts`, `apps/desktop/src/pets/pet-window-context-menu.ts` | Gate installing locked Motion pets, block equipping/scheduling locked outfits, fall back locked scheduled outfits to `default`, and disable locked outfits in the context menu. |
| Control Center UI | `apps/desktop/src/renderer/src/pets/motion-rarity.tsx`, `GetPetsPage.tsx`, `PetDetailPage.tsx`, `OutfitScheduleDialog.tsx`, `CompanionsPage.tsx`, `MotionDropsCard.tsx`, `FeedItemCard.tsx`, `studio/CreditUnlockConfirmDialog.tsx`, `studio/BuyCreditsDialog.tsx` | Render rarity framing/badges, interactive previews for locked pets/outfits, actionable unlock CTAs (incl. shortfall-aware credit purchase & resume), provenance lines, and unlock celebration notices. |

## Invariants

- Rarity and unlock rules live in remote catalog / Studio metadata, never as authoritative truth inside `pet.json` ZIPs.
- Public R2 ZIP URLs remain unchanged; enforcement is lightweight desktop + Studio-verified gating before install/equip.
- Updating an already-installed Motion pet never re-locks it, and once a target is earned or claimed it stays unlocked offline and after a `limited_claim` window closes.
- Local/Codex-imported pets never receive catalog rarity badges.

## Phased delivery

1. **Phase 1:** Shared `@open-pets/pet-format` catalog validation + `motion-unlocks.ts` evaluator + unit tests.
2. **Phase 2:** `web/studio` Motion catalog URL alignment, rarity/edition in Feed Moments, `motion_unlock_claims` table, and `/api/motion-unlocks` endpoints + pytest tests.
3. **Phase 3:** Desktop `app-state.ts`, `studio-contract.ts`, `studio-client.ts`, `motion-unlocks-service.ts`, Fetch hook, install/wardrobe/context-menu gating, IPC + behavior tests.
4. **Phase 4:** Control Center `motion-rarity.tsx`, Get Pets / Pet Detail / Outfit Panel / Outfit Schedule / Companions / Feed UI, CSS, i18n + tests.
5. **Phase 5:** Permanent docs updates (`catalog.md`, `motion-pets.md`, `wardrobe.md`, `feed.md`), folder codemaps, and full-branch Greptile review + validation.
