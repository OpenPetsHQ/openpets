# packages/pet-format/src/

## Files

- **index.ts**: Browser-safe aggregate of reactions, sprite layout and animation.
- **reactions.ts**: Canonical reaction names and type.
- **sprite-layout.ts**: V1/V2 atlas geometry, layout selection, and frame position calculation.
- **animation.ts**: Reaction mappings, animation state definitions, waiting durations, and playback selection.
- **catalog-validation.ts**: Catalog schema validation (including optional Motion `rarity`, `edition`, `unlock` incl. `credit_unlock` `1..10000`, and `outfits[]` metadata with timezone-qualified claim windows and wardrobe outfit ID rules), sprite marker normalization, and V3-to-V2 adaptation.
- **motion-unlocks.ts**: Pure deterministic Motion unlock evaluator (`fetch_count`, `pet_choice_vote`, `challenge_won`, `limited_claim`, `credit_unlock` → `purchasable`), `claimedReasons` provenance resolution, target-key helpers (`pet:<id>`, `outfit:<petId>:<outfitId>`), rarity ranking, badge visibility (`shouldShowRarityBadge`), and expired-drop filtering (`isExpiredUnclaimedDrop`).
- **catalog-v3.ts**: Bounded HTTP, retryable/coalesced V3 client, and curated page hydration.
- **metadata.ts**, **wardrobe.ts**, **activities.ts**: Shared package metadata and pure outfit identity, creator schedule validation, preference resolution and logical activity identity and Classic activity contracts; enumerate and resolve exact-outfit activity representations.
- **motion.ts**, **package-types.ts**, **package.ts**: Browser-safe Motion contracts and encoded-clip byte ceiling shared by installation, byte delivery and playback. Package dispatch validates up to 128 Motion clips and otherwise delegates to the Classic validator. Motion outfits supply complete independent bindings against shared clips and animations. Activity duration combines verified clip timing and authored rates.
- **companion.ts**: Pure committed-appearance capability and representation resolution with explicit Classic and versioned Motion adapters; optional internal fetch declarations resolve from the exact committed outfit.
- **Motion coding reactions**: `motion.ts` resolves v1 context/event bindings or translates the same incoming reactions to v2 state/action bindings on the current outfit.
- **node/atlas-validation.ts**: Sequential package atlas checks and decoder-independent image policy; desktop supplies its Sharp adapter in `apps/desktop/src/pet-atlas-validation.ts`.
- **node/package-validation.ts**: Format-dispatched Classic atlas or bounded Motion clip inventory, decode, timing verification and optional copying; validates complete activity duration and static fetch-ball dimensions/alpha/inventory before copying.
- **node/archive.ts**, **node/paths.ts**, **node/files.ts**: Bounded manifest inspection and format-specific ZIP extraction, path validation and safe regular-file reads.
