---
description: Reference the OpenPets pet and plugin catalogs, generated artifacts, ZIP hosting, sidecars, validation gates, and desktop fetch behavior.
---

# Catalogs

The app discovers pets from versioned JSON **catalogs** served at
`openpets.dev`, with ZIPs hosted on R2 behind `zip.openpets.dev`. Current plugin
discovery and publication use the Studio-hosted [marketplace](/marketplace),
which serves immutable administrator-reviewed packages. This
doc describes those catalogs as **contracts** and how the desktop **consumes**
them. It is intentionally scoped to the app-facing data of `web/` - catalogs,
ZIP hosting, pet/plugin metadata - and not the marketing site/frontend.

This doc is the consumer-and-contract view. Producer commands and release gates
are covered in [Testing and validation](/testing-and-validation) and the package
scripts they reference; do not treat older website-local notes as authoritative
when they disagree with the generated catalog.

## Direction (read this first)

- **Pet catalog v3 is the source of truth.** v2 exists only for old app versions
  and as a fallback. New work targets v3.
- **Marketplace records own current plugin discovery.** Its catalog v2 API is a
  strict install-metadata projection, not a second publishing authority.
  Website-hosted plugin v2 and empty v1 remain versioned boundaries for older
  desktop builds.
- This matches the forward-only direction in `AGENTS.md`: don't optimize new
  behavior for legacy catalog versions.

## Endpoints the app fetches

| Data                             | URL                                                    | Owner in app                  |
| -------------------------------- | ------------------------------------------------------ | ----------------------------- |
| Pet catalog v3 (index)           | `https://openpets.dev/pets/catalog.v3.json`            | shared pet-format V3 client; `catalog.ts` façade |
| Pet catalog v3 pages             | `…/pets/catalog.v3/page-NNN.json`                      | shared V3 client; desktop policy |
| Pet catalog v3 search            | `…/pets/catalog.v3/search.json` (+ search pages)       | shared V3 client; desktop policy |
| Motion pet library v1            | `https://openpets.dev/pets/motion/library.v1.json`     | `catalog-remote.ts`; `catalog.ts` (v5.1+) |
| Motion pet catalog v1            | `https://openpets.dev/pets/motion/catalog.v1.json`     | OpenPets 5.0 only                       |
| Pet public insights summary      | `https://studio-api.openpets.dev/api/insights/summary?period=all` | `pet-catalog-insights.ts` |
| Pet catalog detail view ping     | `https://studio-api.openpets.dev/api/insights/views`   | `pet-catalog-insights.ts` |
| Pet catalog v2 (legacy/fallback) | `https://openpets.dev/pets/catalog.v2.json`            | `catalog-remote.ts` transport/cache; `catalog.ts` fallback |
| Pet ZIPs                         | `https://zip.openpets.dev/pets/{slug}/{installId}.zip` | `pet-installation.ts`         |
| Plugin marketplace browse/details | `https://studio-api.openpets.dev/api/marketplace/plugins` | `plugin-marketplace.ts` |
| Plugin catalog v2 projection | `https://studio-api.openpets.dev/api/marketplace/catalog.v2.json` | `plugin-catalog.ts` |
| Plugin immutable ZIPs | `…/api/marketplace/plugins/{id}/releases/{version}/download` | `plugin-package.ts` |
| Plugin catalog v2 (older apps) | `https://openpets.dev/plugins/catalog.v2.json` | versioned older-client boundary |
| Plugin catalog v1 (empty compat) | `https://openpets.dev/plugins/catalog.v1.json` | versioned older-client boundary |
| Plugin ZIPs (older apps) | `https://zip.openpets.dev/plugins/{plugin-id}.zip` | older-client boundary |

## Pet catalog v3 contract

v3 is **paginated** to keep each runtime fetch small. The flow the app follows:

1. Fetch the **root index** (`catalog.v3.json`): `version: 3`, `generatedAt`,
   `total`, `pageSize`, a `search` URL, `filters` (categories with counts,
   `originalsCount`, `featuredCount`), and a `pages[]` array of page URLs.
2. Fetch **pages** on demand. Each page entry carries install + render data:
   `id`, `displayName`, `description`, `thumbnail`, `spritesheet`, `zip`,
   `category`, optional `subcategory`, `featured`, `original`, `author` (who to
   credit: a named creator, OpenPets for originals, else the owner of the source
   repository; `petAuthor` in `web/scripts/lib/catalog-v3.js`), and optional
   `spriteVersionNumber: 2`. Published entries may explicitly carry numeric
   `1` for V1 pets; the remote catalog boundary normalizes that marker to an
   omitted field internally. Omitted fields also retain V1 behavior. Only the
   exact numeric values `1` and `2` are accepted when a marker is supplied;
   strings, null, and other numbers are invalid.
3. Use **search pages** for lightweight lookup: `id`, `displayName`,
   `searchText`, `category`, `catalogPage`, `featured`, `original`, `author`, and the
   optional `spriteVersionNumber: 1 | 2` in published JSON. The remote
   boundary normalizes numeric `1` to omission, matching the internal
   optional-`2` type.

Pet-specific rendering metadata such as `gazeAnchor` remains owned by the ZIP's
validated `pet.json`, not duplicated into catalog entries. Catalog omission of
that optional field therefore does not affect installed V2 gaze behavior.

Only pets with a valid `category` (`western` or `asian`) appear in v3 - the
generator drops the rest and logs a warning. To keep the app UI clean, the
Control Center browsing/search indexes surface only "curated" (original or
featured) pets. However, explicit lookup/installation by ID allows installing
any valid v3 catalog pet. This catalog flag only decides what is listed: the
**Featured** badge and filter in the app show the pets the team picked in the app,
which Studio keeps (see [Desktop](/desktop)). The validators on the app side live
in `packages/pet-format/src/catalog-validation.ts` (`validateCatalogV3Index`, `validateCatalogV3Page`,
`validateCatalogV3SearchIndex`, `validateCatalogV3SearchPage`, plus
`validateCatalogV2`). Treat the generator output plus those validators as the
contract, not any hand-written copy.

### Fetch fallback chain

`catalog.ts` resolves the catalog **V3 → V2 → bundled fixture**. The fixture
(`catalog.v2.fixture.json`) keeps the app usable offline / in tests. The fixture
should never be the path real users hit online; it is a last-resort floor, not a
shipping catalog.

The shared `catalog-v3.ts` owns HTTP requests, five-second deadlines, bounded
streaming, final-URL checks, validation, V1-marker normalization, curated page
hydration, and per-client V3 caches. Desktop `catalog-remote.ts` adapts V3
pets to its V2-compatible shape and caches V2. Successful V3 data stays cacheable;
failed V3 index, search, or page requests can be retried, while successful
search/index data remains coalesced and cached. Local V2/fixture validation
does not accept an explicit V1 marker; omission is the internal V1 form.
`catalog.ts` remains the product façade: it owns fixture fallback,
V3-only curated visibility, virtual pagination/search composition, and explicit
lookup semantics. When V3 is unavailable, the validated V2 catalog and bundled
fixture expose all of their validated pets for browsing and lookup/install;
their V2-compatible entries do not require V3 `original`/`featured` metadata.
The V3 → V2 → fixture precedence and error behavior remain unchanged.

Control Center search stays on V3. A failed search load is distinct from a
successful empty index: it is not cached as an empty result. The user can retry
the failed load, and returning to the Pets route can attempt it again. Successful
search data remains cached; failures do not trigger an automatic retry loop.
The Pets route reports a search-load failure as an error toast with a retry
action. Retrying search clears only the search failure; it does not dismiss an
unrelated pet action error.

The legacy V2 catalog may carry numeric `spriteVersionNumber: 1` or `2` in
published JSON. The remote boundary strips `1`, retains `2`, and V3-to-compat
conversion preserves the normalized optional-`2` representation. Local
fixture/catalog validation remains strict and requires omission for V1.

## Motion pet catalog v1 contract

Motion packages cannot be placed into `catalog.v3.json` because pre-v5 desktop
releases only validate two-file Classic archives (`pet.json` + spritesheet).
Instead, v5+ clients fetch a dedicated Motion catalog, validated by
`validateCatalogMotionV1` in `packages/pet-format/src/catalog-validation.ts`.
It is published as two files in the same format:

- `https://openpets.dev/pets/motion/library.v1.json` lists every Motion, Pixel
  and 3D pet. OpenPets 5.1 and later, the website and Studio read it. The app
  leaves out pets whose `minOpenPetsVersion` is newer than itself, so a pet can
  be published before the release that plays it.
- `https://openpets.dev/pets/motion/catalog.v1.json` is read by OpenPets 5.0,
  which shows pets it is too old for as locked. It therefore only lists pets
  that 5.0 can play; everything in it is in the library too.

The format:

- `version: 1`, `generatedAt` ISO timestamp, and `pets[]` (up to 500 entries).
- Each entry requires `id`, `displayName`, `description`, `thumbnail`
  (`https://openpets.dev/pets/...`), `zip` (`https://zip.openpets.dev/pets/...`),
  and `zipBytes` (positive archive size in bytes so the UI can warn users before
  downloading large Motion packages).
- Optional fields: `is3d` (the pet is drawn live from a 3D model; older
  apps ignore it and show the version it needs), `isPixel` (drawn as pixel art;
  older apps ignore it and list the pet under Motion), `previewClip` (lightweight animated idle WebP served from
  `openpets.dev/pets/...` for hover/detail previews before install),
  `previewClips` (up to 24 labeled preview clips for interactive animation
  switching on the uninstalled detail page), `previewWidth`, `previewHeight`,
  `minOpenPetsVersion`, `revision`, `zipSha256`, `original`, `featured`,
  `author`, `createdAt`, `capabilities` (`outfitsCount`, `fetch`, `tricksCount`,
  `care`), `rarity` (`"common" | "rare" | "epic" | "legendary"`), `edition`
  (short display label such as `"v5 Launch"`), `unlock` (`fetch_count`,
  `pet_choice_vote`, `challenge_won`, or timezone-qualified `limited_claim`),
  and `outfits[]` (per-outfit `id`, optional `rarity`, `edition`, and `unlock`;
  up to 16 named outfits plus `default`, with `unlock` forbidden on `default`).
  See [Motion Rarity & Unlocks](/motion-rarity).
- When `motion/library.v1.json` is unavailable or returns 404, desktop degrades
  cleanly to an empty Motion list without blocking Classic catalog browsing.
- `openFreshCatalogV3LookupSession()` also loads the Motion catalog so installed
  catalog Motion pets participate in SHA-256-verified background auto-updates.

## Public pet insights integration

Desktop fetches `GET /api/insights/summary?period=all` via
`apps/desktop/src/pets/pet-catalog-insights.ts` (cached for 5 minutes) to display
downloads, hearts, views, paw ratings (1–5 paws), and
creator attribution (with the avatar of a Studio creator) on **Get pets** cards and pet detail pages (a pet without an
insights creator is credited to its catalog `author`, then to OpenPets for
originals; `petAuthorName`), and to power
**Hot** (the default), **Top rated** (Bayesian-smoothed), **Most downloaded**
and **Most hearted** sorting. Hot is the server's `hot` number: installs, views,
hearts and ratings of the last 28 days, worth half as much every 7 days, with
ratings below 3 paws counting against a pet. A new pet starts at zero, so sharing
one does not put it on top; **Newest** is there for that. Opening an uninstalled catalog pet detail view sends a
deduplicated best-effort `POST /api/insights/views` ping keyed by the pet's
catalog slug. Hearting a pet in Control Center saves it to local persisted
`favoritePetIds` (`app-state.ts`) and syncs an anonymous per-install hashed
heart via `PUT /api/insights/pets/catalog/{slug}/device-heart`, combining with
account hearts in the global total (degrading cleanly to local-only offline).
Rating a pet (1–5 paws, `apps/desktop/src/pets/pet-rating-contract.ts`) saves locally in `petRatings`
and syncs via `PUT /api/insights/pets/{source}/{id}/device-rating` (`source` is
`catalog` or `studio`; `paws: null` clears), combining with signed-in account ratings
(`PUT/DELETE /api/insights/pets/{source}/{slug}/rating`). Every gallery card
shows five paws: the public average with its number of ratings, else the user's
own rating, else empty paws and "No ratings yet" (left out while insights are
unavailable). The Motion Hoodie Cat that comes with the app is hearted and rated like
any catalog pet, under its id `hoodie-cat-motion`, and listed in **Get pets**; it shows no download count.
The user's own heart and rating count at once, also while Studio has not received them. If the insights API is unreachable,
browsing still loads immediately without stats.

## Pet generated artifacts

The publishing scripts (`web/scripts/`) treat `web/public/pets/manifest.json` as
the **canonical generated state** and derive everything else from it:

```
web/public/pets/
  manifest.json          canonical generated catalog state
  install.json           install metadata
  catalog.v2.json        legacy/fallback catalog
  catalog.v3.json        v3 index
  catalog.v3/
    page-000.json …       paginated pages
    search.json
    search-page-NNN.json
  {slug}/
    spritesheet.webp      or spritesheet.svg for a static vector atlas
    thumb.webp
    thumb.webp.meta.json
```

Regenerating artifacts from the manifest is `generate:catalog-artifacts`;
verifying them is the `verify:catalog*` family (see
[Testing and validation](/testing-and-validation)). The web build also emits
`app/lib/pets.generated.js` / `pets.preview.js` for the site - out of scope here.

## Plugin catalog contract

The plugin catalog (`plugin-catalog-validation.ts`) is validated strictly:
schema version, unique ids, semver + SHA fields, canonicalized permissions, and
an optional minimum-OpenPets-version gate. Catalog cards may carry an
`iconDataUrl` (base64 SVG) so the Plugins UI renders an icon without an extra
fetch. Current marketplace downloads are bound to the configured API origin and
the exact plugin/version download path. Old R2 URLs remain accepted at the
versioned catalog boundary; neither path authorizes an arbitrary ZIP origin.
Catalog v2 also carries `publisherType: "official" | "community"`; older
catalogs without the field are treated as official by the desktop validator.
Community entries are public catalog plugins but cannot be bundled/default-on.

### Older-app sidecars and import provenance

The older repository-generated catalog boundary serves sidecar metadata files:

| File                                            | Purpose                                                                       |
| ----------------------------------------------- | ----------------------------------------------------------------------------- |
| `https://openpets.dev/plugins/provenance.json`  | Reviewed provenance for installable community plugins.                        |
| `https://openpets.dev/plugins/submissions.json` | Pending external GitHub submissions shown on the website but not installable. |

These are historical catalog/import provenance and legacy release-validation
inputs, not current marketplace review state. `provenance.json` is keyed by plugin
ID and defines:

- `publisher`: GitHub user/organization owner.
- `sourceUrl`: Upstream GitHub repository.
- `sourceSubdirectory`: Optional subdirectory under the repository root.
- `sourceCommit`: The reviewed and approved commit SHA.
- `reviewedAt`: ISO date/time of review.
- `updatePolicy`: the historical `safe-auto` or `manual-review` policy; neither
  bypasses current marketplace review of every version.

`submissions.json` is also keyed by plugin ID and contains older candidate
submissions, never install authority. New submissions live in the marketplace
database and become public only after approval of their immutable snapshot.

The desktop fetch (`plugin-catalog.ts`) is hardened: timeout, redirect
rejection, response-size cap, and caching with refresh. Install/verification of
the downloaded ZIP (SHA-256, host/path allowlist, entry restrictions, manifest
↔ catalog consistency) is `plugin-package.ts`. See [Plugin platform](/plugins).

## Pet ZIP archive contract

The desktop installer accepts a pet ZIP only when its final non-directory file
set is exactly:

```txt
pet.json
spritesheet.webp OR spritesheet.svg
```

The atlas filename must match `pet.json.spritesheetPath`; both assets together
or a mismatched asset are rejected. SVG uses the same V1/V2 atlas/frame geometry,
not SVG-native animation. The static, self-contained vector profile and bounded
dimensions/complexity are specified in [Pets](/pets#static-svg-atlas-profile).
Catalog v3 `spritesheet` URLs may point to the canonical `.svg` atlas;
thumbnails can remain raster images.

A pet entry's optional **`wardrobeZip`** points at a second archive containing
all declared outfits and activity strips, including for activity-only pets.
The field name is historical: its presence means a full package exists, not
that it contains outfits. Desktop records the installed package URL as its source
identity and offers an extras update only when the catalog full-package URL differs.
`zip` must stay the two-file base package (with `wardrobe` and `activities` stripped from its
`pet.json`), because apps released before wardrobes reject `outfits/`. Entries
may also carry **`minOpenPetsVersion`** (`MAJOR.MINOR.PATCH`) and optional
update-verification metadata (**`revision`** positive integer, **`zipSha256`**,
and **`wardrobeZipSha256`** lowercase 64-hex SHA-256 digests); apps that know
these fields gate incompatible installs, verify downloaded archive digests, and
detect catalog pet updates automatically (see [Auto-Updates](/auto-updates)).
A manual **Update pets** run lists each failed pet and its error in Settings,
while successfully updated pets keep their new packages.
Old apps ignore unknown fields.
Activity publication requires an explicitly configured confirmed released
supporting version; the full ZIP and SHA-256 are retained in web Git LFS for
lossless repair rather than reconstructed from preview images.
See [Wardrobe](/wardrobe#catalog-distribution-and-compatibility).

Those files may be at the archive root or below exactly one top-level directory.
Optional directory entries for that one directory are allowed. Paths must be
safe, layouts cannot be mixed, and QA artifacts such as `validation.json`,
contact sheets, and motion previews must stay outside the staged pet directory.
The release verifier checks this contract from ZIP central-directory range
reads, without downloading the spritesheet payload.

## ZIP hosting (R2)

Both pet and plugin ZIPs live on the R2 bucket (default `openpets`) backing
`zip.openpets.dev`. The hard rule: **never ship a catalog entry whose ZIP is
missing or fails the pet ZIP archive contract.** `verify:catalog:remote` validates
every ZIP URL in the local v3 catalog, while `verify:catalog:prod` validates
every ZIP referenced by the deployed v3 catalog and also reports local-vs-prod
drift. Both checks use bounded central-directory range reads. Override the
bucket with `OPENPETS_R2_BUCKET`; `--skip-r2` is for local testing only.

## How the app uses all this

- **Browsing**: Get pets shows the pets people are into right now first (**Hot**).
  Every order ranks the whole catalog, so the app loads its curated pages up front
  and shows 60 pets at a time; **Load more** adds 60. Loading placeholders stay up
  (4 seconds at most) until the numbers are in, so cards do not jump. Without
  Studio, Hot falls back to the catalog's own order. For **Newest**, the catalog
  publishes each pet's gallery date as `createdAt` (its review date, else its
  creation date), the same key its pages are ordered by; pets published without
  one follow in the catalog's own order.
- **Studio pets**: pets shared in the Studio Community are mixed into the same
  list and have their own **Community** filter. They are never copied into the
  catalog: `studio/community-gallery.ts` reads every page of
  `GET /api/community?sort=new` (cached for 5 minutes, last good list kept while
  offline), and `renderer/src/pets/pets-catalog-selectors.ts` merges them. Studio
  lists a pet as soon as its owner shares it, and drops it when it is hidden or
  made private. They are rated like any other pet; hearts given to them in Get pets
  stay on this device. Cards use Studio's small `posePath` picture; without one, the
  sheet loads only once the card is on screen.
- **Pictures**: a catalog entry with `spriteVersionNumber: 2`
  carries the same 8×11 layout metadata as an imported/local Codex V2 pet;
  entries without it remain V1-compatible. Gallery cards show the small
  `thumbnail` and fetch a pet's `spritesheet` (2 MB on average) only when someone
  points at it, so opening Get pets costs under 1 MB of pictures.
- **Installing**: see the install flow in [Pets](/pets) - catalog lookup (which allows installing any valid v3 catalog pet by ID, even if not original or featured) →
  ZIP download → validated extraction → state update → tray refresh. (Control Center UI surfaces only curated original/featured pets, but explicit install by ID allows any valid v3 pet).
- **Plugins**: the Plugins page browses marketplace records and approved releases filtered by app version
  and install state; install downloads + verifies the plugin ZIP. See
  [Plugin platform](/plugins).

## Teams private catalog lane

Teams is an optional cloud service separate from the public catalog. The desktop
uses `OPENPETS_TEAMS_API_URL` (default
`https://openpets-teams-api.tokozedg793.workers.dev`) and downloads
Team artifacts only through the authenticated configured API origin. Team Packs
contain published pets/plugins, required/optional policy, organization
configuration, immutable release references, and removals. Dedicated storage,
strict package validation, and ZIP safety preserve public catalog restrictions.
Updates are staged before activation and applied revision advances only after
convergence. Offline leave/removal retains pending state and never claims remote
deletion.

## Related docs

- [Official plugins](/official-plugins) lists the current plugin catalog lineup
  and bundling defaults.
- [Plugin platform](/plugins) explains plugin packaging and publishing behavior.
- [Testing and validation](/testing-and-validation) lists the catalog and plugin
  release gates.
