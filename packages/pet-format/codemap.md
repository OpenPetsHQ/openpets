# packages/pet-format/

Shared pet-format contracts and validation boundaries for independent hosts.

## Responsibility

Defines reaction names, sprite layouts, animations, metadata, wardrobe and activities, catalog v3, and Node package validation boundaries.

## Design

The root aggregates the browser-safe `reactions`, `sprite-layout`, and `animation` exports. Metadata, Motion contracts and package dispatch, wardrobe, activities, and catalog have separate host-neutral subpaths; Node filesystem, archive, and package/atlas-validation policy have separate Node subpaths. Image policy receives a decoder from the host: the desktop Sharp adapter is `apps/desktop/src/pet-atlas-validation.ts`.

## Flow

Desktop and other hosts share pet contracts and catalog V3 validation/transport. Activity metadata validates outfit references and the Node validator checks and copies every declared representation under one aggregate budget. Host-specific lifecycle, installation, persistence and rendering remain outside this package.

Motion v1 and v2 metadata are validated before the package's animated WebP clips are inventoried, fully decoded and optionally copied. Each package can declare up to 128 clips with up to 40 million decoded pixels per clip. Byte ceilings are 1 GiB per clip, total clip assets, and ZIP download or extraction. ZIP inspection reads bounded `pet.json` before selecting the explicit Motion extraction mode. The Classic path allowlist is format-specific, and the standalone Classic catalog installer has its own byte policy.

Optional Motion wardrobes share the Classic outfit identity, schedule and preference-resolution rules. Each named outfit supplies its own complete idle and movement bindings, plus optional context and event bindings, referencing the package-wide clips and animations. The default outfit uses root bindings; named outfits do not inherit them.

Motion activities share Classic logical identity and outfit matching, but reference finite package animations instead of strip atlases. Every representation must match an actual outfit; after all clips are decoded, its full intro/main/outro playback duration, adjusted by each clip's authored rate, must be 1–12 seconds. They use the same package-wide clip inventory and budgets.

The companion subpath resolves validated metadata for an owner-supplied committed outfit and appearance revision. Motion v1 uses an explicit legacy event adapter; v2 permits explicitly authored state and finite-action bindings. Classic activities resolve only for their declared outfit.

## Integration Points

**Consumers**: Desktop and standalone browser surfaces.
