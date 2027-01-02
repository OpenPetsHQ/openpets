---
description: "How Pixel pets work: what makes a pet one, sharp drawing, which way they look, and how ours are drawn."
---

# Pixel pets

A Pixel pet is a [Motion pet](/motion-pets) drawn pixel by pixel. It has the same
package, bindings, tricks and plugin behavior, its own sticker, and its own tab
in Get pets.

## What makes a pet one

Its clips are saved at the size they are drawn, one image pixel for each drawn
pixel, and `geometry.pixelsPerUnit` is below 1, so OpenPets shows them bigger.
`isPixelArt` in `packages/pet-format/src/motion.ts` is the one place that decides
this. There is no extra field in the package; the catalog repeats the answer as
`isPixel` for pets that aren't installed.

- `1 / 12` suits a character about 13 pixels wide, `1 / 4` a detailed one about
  45 pixels tall. Both land on whole screen pixels at Small, Medium, Large and
  Huge. Other values can make some pixels wider than others.
- The pet window and the Control Center draw them with `image-rendering:
  pixelated`, never smoothed.

## Which way they look

Pixel pets are drawn looking left, which is how the gallery and their own page
show them. `pet-facing.ts` turns them around on the left half of the screen, so
they look towards its middle rather than off its edge. It decides at the start
of every pass of a clip. Walking and fetching have a left and a right clip and
are left alone. **Flip horizontally** in the menu still turns the whole pet
around.

## Ours

`models/pixel-pets/` holds the drawings as text and the scripts that animate and
pack them:

- `characters.py` has the tiny characters as letter grids, and `tricks.py` the one
  trick each of them has.
- `skeleton.py` is Rattle, built from loose bones so he can lose them.
- `knight.py` is Sir Bones: a hand-drawn skull, ribcage, hips and shield on bones
  that are posed by their joints.
- `animate.py <out folder> [names]` packs them, ready for `pet install
  --from-folder`. With `--store` it writes what publishing needs: the ZIP files,
  the previews and the catalog entries.
- `look.py` puts every picture of some clips on one sheet, and `crew_photo.py`
  films the whole crew for the What's new dialog.

They need Python with Pillow: `uv run --with pillow python models/pixel-pets/animate.py local/crew`.

White art needs a dark edge or a shaded side, or it disappears on a white window.

Anyone can have their own drawn by an AI agent: see
[Make a pixel pet](/make-pixel-pets).
