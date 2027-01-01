---
description: "Plan for 3D pets: what we are building, what the first launch includes, and what comes later."
---

# 3D pets: the plan

Status: the first pet, Otto the wind-up robot, is built on `feat/3d-pets` and waits
for the final OK. He replaced a fur cat, which never looked premium enough.
How it works is in [3D pets](/3d-pets). Not done: the Windows check, the catalog
list and the release.

## The idea

OpenPets has two kinds of pets today. Classic pets are small pixel sprites.
Motion pets are smooth, pre-made clips. 3D pets are the third kind.

A Motion pet is a character you watch. A 3D pet is a character that responds to
you live and wears its own things.

3D pets are for regular people who want a companion on their desktop. They are
official pets, made by us. They join Classic and Motion and replace neither.

## Why 3D

- **It notices you.** It looks at your cursor, reacts to where you pet it, and
  swings when you lift it.
- **Accessories mix freely.** A hat, lamp and a bow tie can be worn together.
  In Motion, every outfit needs its own full set of clips.
- **Work is shared.** Pets with the same body can use the same animations and
  accessories.

If a 3D pet does not feel more alive than Hoodie Cat, it is not worth shipping.

## The first pet

The first 3D pet is a tin robot, like the wind-up toys people remember.

- **Look:** red enamel with worn corners, navy bellows arms and boots, brass
  trim, big round eyes, a dial on his chest and a large key in his back. Quality
  comes before running on old computers.
- **Character:** Otto. Polite, curious, and out of breath by the end of the hour.

## The first launch

Otto is a free download in a normal app update. Hoodie Cat stays the default
pet. The launch includes:

- All the animations listed below
- Three accessories
- A pet page where you can spin him around and try accessories on
- Support for the plugins people already use, such as Focus Buddy and Simple Timer

## What he can do

### He runs on a spring

This is what makes him special. He ticks, and his key turns now and then. After
most of an hour he slows down, his dial falls, his eyelids droop and he stops.
Click him and the key winds him up again. He never refuses to work because of
it: focus sessions, sleep and reactions always go ahead.

### Everything Motion pets do

- **Everyday:** small idle moves, walk left and right
- **Busy:** listen, think, focus, talk
- **Sleep:** sit down, sleep, wake up
- **Reactions:** greet, "got it", celebrate, oops, eat, enjoy petting
- **Play:** be carried, and play fetch: chase, pick up, carry, drop

### Live reactions

- Eyes and head follow the cursor, and his lids open when you come near
- He leans into the hand that strokes him
- He swings when lifted, and his antenna and arms lag behind
- Thrown, he somersaults and lands on his boots
- He blinks and ticks while doing other things

### Tricks

Robot dance, spin head, march, polish the dial, tip over onto his key, look for
signals, sit and sing, pirouette.

## Accessories

| Accessory | When it is worn |
| --- | --- |
| Headlamp | Put on by itself during a focus session |
| Nightcap | Put on by itself when he sleeps |
| Bow tie | Worn whenever you like |

You can mix accessories, and you can turn the automatic ones off.

## How it fits the app

- Plugins already ask a pet to "focus", "rest" or "celebrate", and the pet
  decides how to show it. 3D pets answer the same requests, so existing plugins
  should work without changes.
- Dragging, throwing, speech bubbles, menus and plugins are reused.
- We add one new engine, Three.js, to draw him, and our own small layer for
  the live reactions.
- 3D pets get their own list in the catalog, so older versions of the app are
  not affected.
- Pet cards use pictures. Only the pet page shows live 3D.

## Steps

Each step is finished and looked at before the next one starts.

1. **Character.** Study the best desktop pets, design several characters and
   pick one. Done: Otto.
2. **First test.** Look at him in a small test window before building the rest.
   Done.
3. **Go or stop.** Put it next to Hoodie Cat on an ordinary Windows laptop.
   Continue only if every answer is yes:
   - Does it feel more alive than Hoodie Cat?
   - Does it still look good at normal desktop size?
   - Can it stay open all day without draining the battery or slowing the laptop?
4. **Into the app.** Connect it to the pet window and plugins. Finish the
   remaining animations and tricks.
5. **Accessories and pet page.**
6. **Test and release.** Check Windows, Mac and Linux. Linux on Wayland draws
   pets differently, so it may come later.

## After the launch

In this order, each as its own update:

1. Sitting on top of windows
2. A toy box he sleeps in
3. More accessories, such as headphones for music and a mailbag for calendar
   reminders. Some can be earned, seasonal or unlocked with credits.
4. A gecko that climbs the edges of the screen

Later ideas are a small bird that flies between windows, a dog that runs along
the floor, and 3D pets that play together.

## Not part of this plan

- Making your own 3D pet in Studio, or from a photo
- Uploading 3D models
- Turning Classic or Motion pets into 3D

## Still to decide

- Whether the name Otto stays
- Whether he is free forever or only at launch
- What we call these pets in the app: "3D" or something warmer
