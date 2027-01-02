---
description: How OpenPets wardrobes work — outfits, schedules, user choices, packaging, catalog distribution, compatibility with older apps, and where to extend it.
---

# Wardrobe and outfits

A pet can change how it looks over time: night pajamas, a weekend look,
seasonal and holiday outfits. This page is the single reference for that
feature — the vocabulary, the `pet.json` contract, how the app decides what a
pet wears, how wardrobe pets are packaged and published, and what stays
compatible with older apps. For the general pet model see [Pets](/pets); for
catalog contracts see [Catalogs](/catalog).

## Vocabulary

These terms are deliberate; use them in code, UI, and docs.

| Term | Meaning |
|------|---------|
| **Pet** | The installable unit. Unchanged — there is no separate "bundle" or "pack" format (Team Packs already use "pack"). |
| **Wardrobe** | A pet's optional set of outfits plus its schedule. A pet *has* a wardrobe. |
| **Outfit** | A coherent alternate appearance for the same pet: a complete Classic atlas or a Motion outfit's own animation bindings. |
| **Default outfit** | The base artwork. Id `default`, always present, never declared as an extra outfit. |
| **Schedule** | Ordered rules saying when to wear which outfit. The first matching rule wins. |
| **Creator schedule** | The schedule shipped in `pet.json`. |
| **User schedule** | The user's edited copy; replaces the creator schedule for that pet. |
| **Always wear** | The user's fixed outfit choice; pauses the schedule. "Automatic" means no fixed choice. |
| **Base ZIP / wardrobe ZIP** | Catalog packaging: the outfit-free package every app can install, and the full package with `outfits/`. |

## What users see

- **Pet context menu → Outfit**: *Automatic · {current scheduled outfit}*,
  *Default*, each outfit (checkmark on the active choice), and *Edit
  Wardrobe…*, which opens the pet's Control Center page on its **Outfits** tab.
- **Control Center → Companions → pet page**:
  - the **Outfits** tab: a grid of outfit previews (the default outfit first);
    the one being worn is selected, and clicking another makes the pet always
    wear it. The line above says whether the pet follows its schedule or
    always wears one outfit, offers *Retry outfit* when a window failed to
    switch, and *Get new outfits* when the catalog has a newer wardrobe package
    than the installed copy (see [Upgrading installed pets](#upgrading-installed-pets));
  - the **Outfit schedule** dialog, opened from that tab. Without any rules it
    offers *Nights*, *Weekends* and *Your own time* as starting points. With
    rules it shows today from midnight to midnight with the outfit worn when
    (`outfitsAcrossDay`), then every planned time with its picture, a *Now*
    badge, on/off, reorder, edit and delete, and always ends with *Default: the
    rest of the time*. *Change automatically* switches between following the
    schedule and staying in the current outfit; adding a time turns it on.
    *Reset to creator's schedule* only appears when the creator made one. Adding
    or editing replaces the list with one form: outfit, hours, days and dates.
- Pets without a wardrobe show none of this and behave exactly as before.

Motion keeps the same manual choices, schedule rules and preference ownership.
Its loading, deferred and failure states distinguish a saved request from the
outfit actually committed in each pet window. No rendered window means no
current wear; different committed outfits are reported per window rather than
choosing one arbitrary result. A failed switch keeps the previous outfit, and
an explicit retry creates a new presentation attempt without changing the
saved preference.

## The `pet.json` contract

The following example describes a **Classic** wardrobe. `wardrobe` is an optional
top-level field:

```json
{
  "id": "mochi",
  "displayName": "Mochi",
  "description": "A sleepy cat",
  "spritesheetPath": "spritesheet.webp",
  "spriteVersionNumber": 2,
  "wardrobe": {
    "outfits": [
      { "id": "pajamas", "displayName": "Pajamas", "spritesheetPath": "outfits/pajamas.webp" },
      { "id": "weekend", "displayName": "Weekend", "spritesheetPath": "outfits/weekend.webp" },
      { "id": "santa",   "displayName": "Santa",   "spritesheetPath": "outfits/santa.svg" }
    ],
    "schedule": [
      { "outfit": "santa",   "when": { "dates": { "from": "12-20", "to": "12-26" } } },
      { "outfit": "pajamas", "when": { "time":  { "from": "22:00", "to": "07:00" } } },
      { "outfit": "weekend", "when": { "days":  ["sat", "sun"] } }
    ]
  }
}
```

Package layout:

```txt
mochi/
  pet.json
  spritesheet.webp
  outfits/
    pajamas.webp
    weekend.webp
    santa.svg
```

### Outfits

- 1–16 outfits. `id` matches `^[a-z0-9][a-z0-9_-]{0,31}$`, unique, never
  `default` or `auto` (`auto` is the update value for "follow the schedule"). `displayName` is 1–40 characters.
- `spritesheetPath` must be exactly `outfits/{id}.webp` or `outfits/{id}.svg`.
- Each outfit atlas must match the pet's own layout (V1 8×9 or V2 8×11, same
  pixel size) and passes the same validation as the base atlas (V2 WebP
  checks, the static SVG profile). Outfits of V1 pets must also be decodable
  WebP at the exact V1 size, even though legacy V1 base atlases are not
  decoded — a broken outfit would otherwise render a blank pet. Formats may mix: a WebP pet can have an SVG
  outfit. The pet's `gazeAnchor` applies to every outfit.
- The `outfits/` folder must contain **exactly** the declared atlases; a
  missing or extra file rejects the package.

### Schedule rules

- 0–32 rules, evaluated **in order; the first matching enabled rule wins**.
  No match means the default outfit.
- `outfit` names a declared outfit or `default` (so a rule can switch back).
- `when` needs at least one condition; every present condition must match:
  - `time: { from, to }` — local `HH:MM`, `to` exclusive, `from ≠ to`; wraps
    midnight when `to < from` (`22:00`–`07:00`).
  - `days: [...]` — any of `sun mon tue wed thu fri sat`, non-empty.
  - `dates: { from, to }` — `MM-DD`, inclusive, repeats every year; wraps the
    new year when `to < from` (`12-20`–`01-02`). `02-29` is valid.
- Conditions are evaluated independently on the current local moment:
  `{ days: ["fri"], time: 22:00–07:00 }` matches Friday 23:00 but not Saturday
  02:00.
- `enabled: false` keeps a rule but never matches it (mainly for user
  schedules).

Order is the priority model on purpose: creators put holidays first, then
time-of-day, then broad rules, and users reorder by dragging rows. "Most
specific wins" was rejected as harder to explain.

### Motion wardrobes

Motion v1 uses the same outfit identities and schedule contract, but an outfit
contains complete semantic `bindings` rather than a `spritesheetPath`.
`@open-pets/pet-format/motion` and `package` own these types and validation.
Geometry, named clips and animations remain at the package root; all asset
limits apply to the whole package, not separately to each outfit.

Every outfit supplies its own neutral and both directional movement bindings.
Optional contexts fall back to that outfit's neutral artwork. Optional events
do not borrow the default outfit's clothes. The implicit `default` appearance
uses the root bindings. Clothing is initially baked into clips, not composited
as independently generated layers.

Assets have one immutable snapshot identity; each window's appearance request
has a separate presentation identity. Switching outfits within the same package
does not copy its assets again. The renderer retains the committed canvas until
the requested outfit's first usable frame is presented. Manual changes start
promptly; scheduled changes prefer a suitable boundary with a bounded eligible
wait. Dragging, plugin overrides and suspension defer the clothing commitment.
Paused manual selection can show the new first frame without resuming playback.

The main process owns requested/committed projections in
`pet-wardrobe-render-state.ts`. The renderer body coordinator owns when the
appearance may play; content-stage owns its DOM commitment and the player owns
decoding. Hidden selection saves preferences immediately rather than awaiting
an invisible renderer. Motion outfit cards decode the explicitly named outfit's
neutral frame; they never fabricate a Classic atlas.

Catalog-backed Motion outfits may also declare optional rarity, edition, and
unlock metadata in `motion/library.v1.json` (see [Motion Rarity & Unlocks](/motion-rarity)).
The `default` outfit is always unlocked. Locked outfits cannot be manually
equipped or added to a schedule, appear disabled in the pet context menu, and
cause matching creator schedule rules to fall back cleanly to `default` until
unlocked (labelled honestly in `OutfitScheduleDialog`). Custom/local/Codex pets are
never gated by catalog outfit locks.

## Which outfit a pet wears

Highest precedence first:

1. *(reserved)* a plugin override — see [Future work](#future-work);
2. the user's **always wear** outfit;
3. the **user schedule**, when the user edited one;
4. the **creator schedule**;
5. the **default outfit**.

Unknown outfit ids in preferences or rules are ignored at every level, so a
pet update that drops an outfit falls back instead of breaking. An empty user
schedule is meaningful: "never change automatically".

User choices persist in `openpets-state.json` under
`preferences.petWardrobePreferences[petId] = { outfit?, schedule? }`. Absent
means the pet's own behavior; *Reset* removes `schedule`; *Follow schedule*
removes `outfit`. Every write goes through `normalizeState()`, which drops
malformed rules and ids, so there is no state version bump and no migration.
Preferences are keyed by pet id and are kept when a pet is reinstalled or
upgraded.

## How it works in the app

| Concern | Owner |
|---------|-------|
| Contract, validation, resolution (pure) | `packages/pet-format/src/wardrobe.ts` |
| Render-time resolution, schedule timer, snapshot, preference updates | `apps/desktop/src/pets/pet-wardrobe.ts` |
| `wardrobe` in validated metadata | `packages/pet-format/src/metadata.ts` (`validateCodexPetMetadata`) |
| Atlas file checks, validated read/write for installs | `packages/pet-format/src/node/atlas-validation.ts` and desktop `pet-atlas-validation.ts` Sharp adapter |
| ZIP entry paths (`outfits/…`) | `packages/pet-format/src/node/paths.ts` |
| Folder / ZIP / catalog installs, wardrobe upgrade | `pet-installation.ts` |
| Codex dev imports | `codex-pets.ts` |
| Choosing the atlas a window renders | `pet-window-render.ts` (`resolveRenderableAtlas`) |
| Re-rendering every window showing a pet | `pet-window-refresh.ts` |
| Persisted preferences | `app-state.ts` (`petWardrobePreferences`) |
| Control Center IPC | `control-center-pet-management-ipc.ts` (`get-pet-wardrobe`, `update-pet-wardrobe`, `install-pet-wardrobe`) |
| Outfit previews | `openpets-installed://spritesheet/{petId}/{outfitId}` in `windows.ts` |
| Context menu | `pet-window-context-menu.ts` (`buildOutfitMenuItem`) |
| Control Center UI | `renderer/src/pets/use-pet-wardrobe.ts` (load/poll/mutate owner), `renderer/src/pets/PetOutfitsTab.tsx`, `renderer/src/pets/OutfitScheduleDialog.tsx` (with `OutfitDayStrip.tsx` and `OutfitTimeEditor.tsx`), `renderer/src/pets/wardrobe-state.ts` |
| Deep link to a pet | `control-center-route.ts` (`{ route: "pets", petId }`) |

### Render flow

1. Any pet window (default, agent, pinned, plugin-spawned, LAN visitor)
   renders through `createInstalledPetRender`.
2. `resolveRenderableAtlas` asks `resolveRenderedPetOutfit(petId, wardrobe)`
   for the outfit, which also records the pet for schedule watching.
3. The outfit atlas is checked (size; SVG profile) and used. If it is missing
   or invalid it logs `pet.wardrobe` and **falls back to the base atlas** —
   only a broken base atlas marks a pet broken. Teams packages that carry a
   wardrobe manifest without outfit files therefore keep working.
4. The atlas path is part of the render cache key, so switching outfits
   re-renders.

### Schedule timer

`pet-wardrobe.ts` arms one unref'd timer just after each minute boundary while
any rendered pet, or any pet whose outfit Control Center shows, has a wardrobe.
Each tick re-resolves the recorded pets, tells open wardrobe views, and
calls `refreshPetWindowsForPetId` for those whose outfit changed. A pet that is
no longer on screen drops out on its next re-render; there is no per-pet
timer. Sleep/resume needs no special handling: the next tick catches up.

### Preference changes

Control Center and the context menu both call `updatePetWardrobe(petId,
patch)`: `outfit: "auto" | id` and/or `schedule: rules | null`. It validates
against the installed wardrobe (unknown outfit or malformed rule → error),
persists, re-renders the pet's windows, and returns the fresh snapshot.
The Control Center panel coalesces change notifications while a wardrobe update,
retry, or catalog installation is in flight, then refreshes after it settles.
Earlier reads and callbacks from a replaced pet panel cannot overwrite the
current panel or close its editor.

The My pets cards use the same resolution: `get-pets-state` carries each pet's
requested outfit as `outfitId` (`getRequestedPetOutfitId`), and a
`pet-wardrobe-changed` event re-reads only that pet. Catalog previews show the
default outfit only, so any other outfit is drawn from the installed package.

## Packaging and installation

Every install path validates the package with the same rules
(`validatePetAtlases`, one atlas in memory at a time), copies `outfits/` along with the base atlas, and
promotes through the backup-and-rollback install transaction:

- **Local folder** and **local ZIP** (Control Center → Import pet).
- **Codex dev folder** `~/.codex/pets/{id}/` — the authoring loop: edit the
  folder, remove and re-import (or import the folder as a local pet, which
  replaces in place), check the Wardrobe panel.
- **Catalog** — see below.
- **ZIP layout**: files at the root or under exactly one top-level folder;
  `outfits/` sits next to `pet.json`; no deeper nesting, no mixed layouts.

Not yet wardrobe-aware: the standalone `install-pet` CLI's direct-download
fallback (it keeps installing the base ZIP, which is safe) and Teams packages
(base atlas only; a wardrobe manifest there falls back as described above).

## Catalog distribution and compatibility

### The constraint

Apps released before wardrobes **ignore unknown `pet.json` and catalog
fields** but **reject any ZIP containing `outfits/`** ("Unexpected zip file"),
and pets had no minimum-version gate. Those apps cannot be changed, so the
catalog must keep serving them something they can install.

### The solution: two ZIPs per wardrobe pet

| Catalog field | Contents | Who installs it |
|---------------|----------|-----------------|
| `zip` (unchanged) | `pet.json` **without** `wardrobe` or `activities` + base atlas | Old apps; also `install-pet` CLI fallback |
| `wardrobeZip` (optional) | Full metadata, base atlas, declared outfits and activity strips | Supported apps, including activity-only pets |

- Host rules are the same as `zip`: `https://zip.openpets.dev/pets/…`.
  Convention: `pets/{slug}/{installId}.wardrobe.zip`.
- The base ZIP's `pet.json` must **strip `wardrobe`**. A manifest that declares
  outfits without the files would make the app offer outfits it cannot show,
  and would hide the *Get outfits* upgrade.
- Fresh installs on a wardrobe-capable app download `wardrobeZip` when present
  and record that URL as the installed `source.zip`.

| | catalog entry without `wardrobeZip` | entry with `wardrobeZip` |
|---|---|---|
| **Old app** | installs `zip` | installs `zip` (no outfits, no error) |
| **New app** | installs `zip` | installs `wardrobeZip` (outfits) |

### Minimum app version

Pet entries may carry `minOpenPetsVersion` (`MAJOR.MINOR.PATCH`, the same name
plugins use). A wardrobe-capable app that is older than it shows *Needs
OpenPets X* on the card, disables Install, and `getCatalogPet` refuses the
install. Wardrobe pets don't strictly need it — the base ZIP already covers
old apps — but the web pipeline sets `minOpenPetsVersion: "4.1.0"` on them to
document the requirement (it only affects app versions that know the field,
and all of them are 4.1 or later). It exists so the next breaking package
change can gate cleanly.

Activity packages require the publisher's explicitly configured
`OPENPETS_ACTIVITY_MIN_APP_VERSION`, the confirmed first released desktop
version supporting outfit activities. No version is inferred from the checkout.
The greatest applicable requirement is published. The full content-addressed
ZIP is retained losslessly in web Git LFS for repair; activity-only entries do
not imply a wardrobe preview or any outfits.

### Upgrading installed pets

An app that installed a pet's base ZIP (because the app was old, or the
outfits were published later) can upgrade in place:

- The Wardrobe section shows *Get outfits* (pet has no wardrobe yet) or
  *Update outfits* (pet has one) whenever the catalog entry's `wardrobeZip`
  differs from the installed `source.zip`.
- `installPetWardrobe(petId)` downloads `wardrobeZip`, requires the same id and
  a wardrobe, and swaps the pet through the install transaction. A failed
  download or invalid package leaves the current pet untouched; user
  preferences survive.
- Publishing a new outfit set should use a **new `wardrobeZip` URL** (for
  example a new installId or a version suffix); that is what makes *Update
  outfits* appear for existing users.
- Only catalog pets upgrade this way. Local folder/ZIP pets update by
  importing again (the import replaces the installed copy); a Codex pet must be
  removed and re-imported, because Codex import refuses an installed id.

### Publishing (web repository)

The website/catalog pipeline lives in the separate `web/` checkout
(`OpenPetsHQ/dev.openpets`). For OpenPets originals synced from a local Codex
pets folder (`scripts/sync-local-pets.js`), a source folder with a `wardrobe`
and `outfits/` is published like this:

1. `validateLocalPet` (`scripts/lib/validation.js`) checks the wardrobe the way
   the desktop does: outfit ids and paths, an `outfits/` folder with exactly the
   declared files, and each outfit as a valid V2 atlas.
2. `createZipArchive(source, zip)` builds the **base ZIP** `{installId}.zip`
   with `wardrobe` stripped from `pet.json`; `createZipArchive(source, zip,
   { variant: "wardrobe" })` builds the **wardrobe ZIP** with the full
   `pet.json` and `outfits/` (`scripts/lib/zip.js`, staged so nothing else in
   the folder leaks in).
3. The wardrobe ZIP is named `{installId}.wardrobe-{hash}.zip`, where `hash`
   is a 12-character SHA-256 of `pet.json` and every atlas
   (`wardrobeContentHash` in `scripts/lib/wardrobe.js`). The URL changes only
   when the wardrobe really changes, which is what makes *Update outfits*
   appear for installed pets; rebuilding identical inputs keeps it.
4. The manifest entry gets `wardrobeZipPath`; `toV3Pet` / `toV2Catalog`
   (`scripts/lib/catalog-v3.js`) publish it as `wardrobeZip`, and an optional
   manifest `minOpenPetsVersion` as `minOpenPetsVersion`. Both ZIPs upload to
   R2 under `pets/{slug}/` (`uploadZipToR2(..., { objectName })`).
5. `verify:catalog` checks the base `zip` with the strict contract — two files,
   and its `pet.json` must **not** declare a wardrobe — and `wardrobeZip` with
   `{ wardrobe: true }`: exactly the outfits its `pet.json` declares
   (`scripts/lib/zip-contract.js`).
6. ZIP repair (`scripts/lib/pet-zip-repair.js`) only rebuilds base ZIPs, whose
   `pet.json` never carries `wardrobe`; it does not touch `wardrobeZip`.

7. The manifest entry also gets `minOpenPetsVersion: "4.1.0"` and a
   `wardrobe` preview (outfit names, public `/pets/{slug}/outfits/{id}.webp`
   atlases written as lossy WebP previews, the schedule) for the website. The
   catalog itself only publishes `wardrobeZip` and `minOpenPetsVersion`.
   `app/lib/wardrobes.generated.js` lists just the wardrobe pets for the site.
8. `sync:local-pets -- --only=<installId>` publishes one pet without touching
   the others.

Never publish `outfits/` inside `zip`: that breaks every old app. Reviewed and
upstream imports (`import-reviewed-pets.js`, `sync-pets.js`) do not produce
wardrobe pets yet.

## Authoring outfits in Pet Studio

Pet Studio (`web/studio`, OpenPetsHQ/dev.openpets) builds wardrobes end to end;
`web/studio/README.md` § Wardrobes is the reference.

- A finished pet gets a **Wardrobe** tab: outfit cards, *New outfit* (presets
  such as Pajamas, Weekend, Halloween, Winter Holidays, Summer, each with a
  suggested rule, or an existing spritesheet), *Try the schedule* (any moment,
  day and year timelines), and the schedule editor, using the same rule
   semantics as `packages/pet-format/src/wardrobe.ts`.
- Each outfit is a child project (`outfitOf`) drawn like a pet: looks of the
  same character in the outfit (from the pet's chosen look), then every row,
  each also given the pet's own frames for that row so motion matches. Outfits
  keep the pet's size.
- *Install* downloads the wardrobe ZIP (finished outfits + schedule) or, for
  apps before 4.1, the plain pet. Importing a wardrobe ZIP brings its outfits.

The desktop app makes outfits too, for Classic pets: see
[Outfits and remixes](/studio#outfits-and-remixes). It has no schedule editor for
Studio pets of its own; an installed pet's schedule is edited on its page.

## The first wardrobe pet: Hoodie Cat

Hoodie Cat (the built-in pet's art, published as `hoodie-cat` /
`hoodie-cat-openpets`) has five outfits drawn in Pet Studio — Pajamas, Weekend,
Halloween, Winter Holidays, Summer — and this schedule:

| # | Outfit | When |
|---|--------|------|
| 1 | Winter Holidays | 12-15 – 01-02 |
| 2 | Halloween | 10-24 – 11-01 |
| 3 | Pajamas | 22:00 – 07:00 |
| 4 | Weekend | sat, sun |
| 5 | Summer | 06-21 – 08-31 |

Its source folder is the local Codex pet `hoodie-cat` (pet.json with the
wardrobe, `outfits/`).

The desktop app bundles Motion Hoodie Cat. Its Amber Raincoat outfit is
declared in the bundled `pet.json`.

## On the website

openpets.dev shows wardrobes on the homepage (a week/year time-lapse of Hoodie
Cat following its schedule), in the gallery (a *Wardrobes* tab, a spotlight,
and an *Outfits* badge on cards with `wardrobeZip`), and on pet pages (pick an
outfit to preview every animation in it, the schedule in words, ZIPs with and
without outfits). Matching logic for those previews lives in
`web/app/lib/wardrobe.js` and must stay in step with `packages/pet-format/src/wardrobe.ts`.

## What's new in 4.1

The one-time What's new dialog (`apps/desktop/src/whats-new.ts`, see
[Release](/release)) introduces wardrobes with Hoodie Cat's outfit lineup
(`src/renderer/public/whats-new/4.1.0-wardrobe.webp`) and links to its pet page.

## Testing

- `apps/desktop/tests/pet-wardrobe-core.test.ts` — resolution order, midnight
  and new-year wrap, exclusive end time, user overrides, unknown-outfit
  fallback, preference normalization, manifest rejection.
- `apps/desktop/tests/pet-wardrobe-installation.test.ts` — outfits survive
  folder, Codex, root/nested ZIP, and catalog installs; mismatched packages are
  rejected; plain pets unchanged; base ZIP then *Get outfits* upgrade with
  preferences kept; fresh installs prefer `wardrobeZip`.
- `apps/desktop/tests/zip-safety.test.ts` — accepted and rejected `outfits/`
  paths, mixed layouts.
- `apps/desktop/tests/catalog-validation.test.ts` — `wardrobeZip` and
  `minOpenPetsVersion` validation and v2 compat.
- `web/scripts/lib/wardrobe.test.js` — base ZIP drops outfits and the
  manifest wardrobe, wardrobe ZIP carries exactly the declared outfits,
  manifest/archive agreement both ways, content-hash naming, catalog fields.
- Manual: `pnpm capture` (isolated profile, see [Screenshots](/screenshots))
  with a wardrobe pet copied into `.capture/session/profile/pets/` lets you
  check the pet window, the Wardrobe panel, and the rule editor without
  touching your real profile.

## Future work

- **Plugin SDK override** — e.g. `pet.setOutfit(id | null)`: an in-memory
  override owned by `pet-wardrobe.ts`, above the user's choice, cleared when
  the plugin unloads. Needs a permission and SDK docs.
- **Agent integration** — MCP/`openpets_status` could report the worn outfit;
  deliberately out of scope for now.
- **More conditions** — e.g. agent or project, work state, growth/unlocks
  (an outfit unlocked by activity counts). Add them to `OutfitScheduleWhen`
  with validation in `parseOutfitScheduleRule`; keep first-match semantics.
- **Outfit add-ons** — shipping new seasonal outfits without republishing the
  base pet. Today that means a new `wardrobeZip`.
- **`install-pet` CLI** — prefer `wardrobeZip` and extract `outfits/`.
- **Reviewed/upstream imports** — wardrobe support in `import-reviewed-pets.js`
  and `sync-pets.js` on the web side.
- **Studio row keys** — the chroma key for an outfit's rows is chosen from its
  look; a moving part close to that key (a purple cape on magenta) fails the
  leftover-key check and needs a redraw on another key.
