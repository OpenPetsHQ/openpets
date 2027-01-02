---
description: "How 3D pets work: the package, the live player, spring, accessories and how to try one."
---

# 3D pets

A 3D pet is a [Motion pet](/motion-pets) with a body. It has the same bindings,
activities and plugin behavior, but it is drawn live, so it can look at the
cursor, swing in your hand, land on its feet and wear accessories. Otto, a
wind-up tin robot, is the first one.

## Package

A 3D pet is `format: "motion"`, `version: 3`. On top of version 2 it has:

- `model`: the GLB file, its scale in logical pixels per model unit, and its
  accessories. An accessory names the parts it shows and may list the companion
  states (`during`) in which the pet puts it on by itself.
- For every clip, one still picture plus the `animation` in the GLB and the
  `yaw` the pet turns to. Stills are used on cards and by computers that cannot
  draw 3D.

`packages/pet-format/src/motion.ts` owns the contract and
`packages/pet-format/src/node/model-facts.ts` checks the GLB at install. The file
must carry its own geometry and pictures; nothing in it may point elsewhere.
Versions 1 and 2 are unchanged.

## Player

- `src/preload/pet/pet-player-router.ts` sends 3D pets to the 3D player and
  everything else, including a 3D pet whose model fails, to the picture player.
- `src/preload/pet/pet-model-player.ts` keeps time, chooses what he wears and
  decides when a thrown pet flies, somersaults and lands. A light toss only makes
  him glide.
- `src/pet-model/` draws him. The desktop pet, the pet page and the packaging
  tool share it:
  - `pet-model-pose.ts` poses the bones for a clip and eases between clips.
  - `pet-model-face.ts` has the measures of his lids and pupils.
  - `pet-model-life.ts` adds what nobody animated: gaze, lids, blinking, ticking,
    the dial, and loose parts that lag behind.
  - `tin-materials.ts` is enamel, brass, glass and lamplight, and cuts his lids.
  - `pet-model-studio.ts` is the room his paint and brass reflect.
  - `pet-model-scene.ts` holds the lights and loads the model.

An animation can carry notes for the live layer in its GLB `extras`: `look`
(how freely he may look around), `resting`, `winds`, `calm`, `airborne`, `hand`
and `parts`.

## His spring

A pet whose model has `wind-down`, `wound-down` and `wind-up` runs on a spring.
`src/preload/pet/pet-clockwork.ts` owns it:

- A full spring lasts 50 minutes. Sleep costs nothing, and petting refills it.
- He only runs down while he hangs around. Anything he is asked to do still
  plays, and he slumps again afterwards.
- A click, petting, or **Wind up** in his menu winds him. **Wind down** in the
  menu lets the spring run out at once.
- It is not saved. A pet that appears is fully wound.

Main only hears `none`, `running` or `stopped` (`src/pets/pet-clockwork.ts`) and
keeps a stopped pet from wandering off or starting tricks.

## Look and cost

One set of baked pictures gives him colour, relief, shade, roughness and metal.
The relief is stored without loss and with a little noise, because a mirror-like
surface shows every rounding step. He is drawn at twice the screen's resolution
and scaled down.

Quality comes first, and time is saved only where nobody can see it: he naps
between frames when he hangs around, sleeps at 16 frames a second, and clicks
share one small picture of him instead of drawing a new one each time.

One reading on an Apple M4 (2027-01-02, one pet, normal size, on top of the app
without a pet):

| | One CPU core | GPU |
| --- | --- | --- |
| Otto, hanging around | 10% | 9 points |
| Hoodie Cat, hanging around | 11% | 4 points |
| Otto, cursor moving on him | 29% | 34 points |
| Hoodie Cat, cursor moving on him | 26% | 28 points |

Drawing live needs a graphics card. Without one, a PC would draw him on its
processor and keep about three cores busy, so the pet plays from its stills
there instead. Single pictures, such as accessory tiles, are still drawn.

Windows and Linux computers with a graphics card are not measured yet.

Building him is the slow part, so the Control Center does it once. The view that
My pets, the pet page or Assistant lets go of stays ready for a minute, and the
next page takes it over with its canvas (`pet-model-pool.ts` and
`live-pet-model.ts` in `src/renderer/src/pets/`). The model file is not read
again either, and accessory tiles are photographed once per model file. The first
build hands pictures and shaders to the graphics card in small steps
(`prepare` in `pet-model-scene.ts`), so the window keeps drawing meanwhile.

On the same M4, going from My pets to Otto's page took 0.2 to 0.6 seconds with
freezes of about 0.1 second; it now takes under 0.1 second without a freeze. The
first time after starting the app takes about 0.4 seconds.

## Accessories

The user picks Never, Always or, for accessories with moods, automatic. Choices
are stored per pet in preferences and owned by `src/pets/pet-accessories.ts`.
They are set on the pet page or in the pet's menu.

A model may also carry parts of its own making: a shape whose material is not one
of the built-in tin materials keeps its plain colour, and an empty node hung on a
joint can hold it. [Customize a 3D pet](/customize-3d-pets) builds on that, and
the AI Setup prompt sends agents there.

## Try one

`models/robot/try.sh` starts a separate test copy of OpenPets with Otto. To
install any unpacked pet in a capture session, use `pet install <folder>` (see
[Screenshots](/screenshots)).
