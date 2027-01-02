---
description: "Have your AI agent draw a tiny pixel character, such as you or your dog, and put it on your desktop."
---

# Make a pixel pet

Your AI agent can draw you a tiny [Pixel pet](/pixel-pets): you, your dog, or
anything you can describe. Copy the prompt from **AI Setup** in OpenPets, paste it
into your agent and say who it should be. The rest of this page is written for the
agent.

## Steps

1. Ask what makes the character easy to recognize: hair, hat, glasses, colors,
   something they carry. Two or three things are enough at this size.
2. Make a work folder, such as `openpets-pets/tiny-me` in the user's home folder.
   Save the script below there as `pixel-pet.mjs` and run `npm install sharp`.
3. Draw the character between "Your drawing starts here" and "Your drawing ends
   here". Pick an id that `openpets context --json` doesn't list yet.
4. Run `node pixel-pet.mjs`. It writes the pet to `pet` and a big picture of the
   drawing to `look.png`. Look at that picture and redraw until it is good.
5. Run `openpets pet install --from-folder pet --show`, with the command from the
   prompt. Installing again replaces this version.
6. Ask the user how it looks, adjust and repeat from step 3.

## Drawing well

- Draw the character looking left: the face sits at the left of the head.
  OpenPets turns the pet around when it stands on the left of the screen.
- Make the head more than half of the height, and the legs one or two rows.
- Use no outline. Put a darker shade of every color on the right instead.
- Two eye pixels, two rows high, are enough. Leave out the mouth unless it is the
  point of the character.
- Stay within 19 letters wide and 17 rows high. The last row is the feet.
- White and very light characters vanish on a white window. Give them some color.
- Draw your own character. Don't copy one that belongs to somebody else.

## Script

```js
import { mkdir, rm, writeFile } from "node:fs/promises";
import sharp from "sharp";

// ---- Your drawing starts here ----
const id = "tiny-me";
const displayName = "Robin";
const description = "Red hair, green hoodie, always up for a walk.";
const colors = {
  h: "#a33a1c", H: "#d9562b", // hair: shade, light
  s: "#d99a75", S: "#f6c6a4", // skin
  g: "#1f7a4d", G: "#35b070", // hoodie
  w: "#f4f1e8", b: "#2f3b66", B: "#4459a0", K: "#241d2b",
};
const drawing = `
..HHHHHHHhh..
.HHHHHHHHhhh.
HHHHHHHHHhhhh
HHHHHHHHHhhhh
SSSSSSSSHHhhh
SSKSSSKSsHhhh
SSKSSSKSsshhh
SSSSSSSSsshh.
.SSSSSSSssh..
..GGGwGGgg...
.GGGGwGGggg..
.GGGGGGGggg..
.S.GGGGGg.s..
...BBBBbb....
...BB..bb....`;
const eye = "K"; // the letter used for the eyes
const headRows = 9; // rows that bob and nod
// ---- Your drawing ends here ----

const [width, height, floor, left] = [25, 22, 20, 3];
const rows = drawing.trim().split("\n");
if (rows.length > 17 || rows.some((row) => row.length > 19)) throw new Error("Stay within 19 letters by 17 rows.");
const top = floor - rows.length + 1;
const shift = left + Math.floor((19 - Math.max(...rows.map((row) => row.length))) / 2);
const still = rows.flatMap((row, y) => [...row].flatMap((letter, x) => {
  if (letter === "." || letter === " ") return [];
  if (!colors[letter]) throw new Error(`No color for "${letter}".`);
  return [{ x: x + shift, y: y + top, letter }];
}));
const neck = top + headRows;
const middle = (Math.min(...still.map((p) => p.x)) + Math.max(...still.map((p) => p.x))) / 2;

const move = (pixels, change) => pixels.map((p) => ({ ...p, ...change(p) }));
const lift = (by) => move(still, (p) => ({ y: p.y - by }));
/** The head sinks one row over the body, which reads as breathing. */
const nod = (pixels, end = neck) => [...pixels.filter((p) => p.y >= end), ...move(pixels.filter((p) => p.y < end), (p) => ({ y: p.y + 1 }))];
const tilt = (by) => move(still, (p) => ({ x: p.x + (p.y < neck ? by : 0) }));
const skin = (p) => still.find((q) => q.y === p.y && q.x === p.x - 1 && q.letter !== eye)?.letter ?? p.letter;
const shut = still.map((p) => p.letter === eye && p.y < neck && still.some((q) => q.x === p.x && q.y === p.y + 1 && q.letter === eye) ? { ...p, letter: skin(p) } : p);
/** One foot stays on the floor while the rest rises. */
const step = (isLeftDown) => [...lift(1), ...still.filter((p) => p.y === floor && p.x < middle === isLeftDown)];
const dangle = (by) => move(still, (p) => ({ x: p.x + (p.y >= neck ? by : 0), y: p.y - 1 }));
const low = nod(still);
const jump = (by) => lift(Math.min(by, top)); // a tall pet jumps lower, or the picture cuts its hat off
const hop = [low, jump(2), jump(4), jump(5), jump(4), jump(2), low, still];
const sitting = move(shut.filter((p) => p.y < floor), (p) => ({ y: p.y + 1 }));
const sleep = Array.from({ length: 12 }, (_, i) => i < 6 ? sitting : nod(sitting, neck + 1));
const walk = [still, step(true), still, step(false)];
const idle = Array.from({ length: 24 }, (_, i) => i === 8 || i === 19 ? shut : i % 10 < 5 ? still : low);
const wiggle = [tilt(-1), still, tilt(1), still];

const clips = {
  idle: [idle, 150], "walk-right": [walk, 130], "walk-left": [walk, 130], sleep: [sleep, 220],
  held: [[dangle(1), dangle(0), dangle(-1), dangle(0)], 130],
  hop: [[...hop, ...hop], 75], greet: [[...wiggle, ...wiggle, ...hop], 90], happy: [[...wiggle, ...wiggle, ...wiggle], 100],
};

function paint(pixels, mirrored) {
  const data = Buffer.alloc(width * height * 4);
  for (const { x, y, letter } of pixels) {
    if (x < 0 || x >= width || y < 0 || y >= height) continue;
    const color = colors[letter];
    const at = (y * width + (mirrored ? width - 1 - x : x)) * 4;
    data.set([1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)), at);
    data[at + 3] = 255;
  }
  return data;
}

await rm("pet", { recursive: true, force: true });
await mkdir("pet/clips", { recursive: true });
const clipFacts = {};
for (const [name, [frames, pace]] of Object.entries(clips)) {
  // Two equal pictures in a row are saved as one that stays longer.
  const merged = [];
  for (const frame of frames) {
    const data = paint(frame, name === "walk-right");
    if (merged.at(-1)?.data.equals(data)) merged.at(-1).delay += pace;
    else merged.push({ data, delay: pace });
  }
  const file = `clips/${name}.webp`;
  await sharp(Buffer.concat(merged.map((frame) => frame.data)), { raw: { width, height: height * merged.length, channels: 4, pageHeight: height } })
    .webp({ lossless: true, exact: true, loop: 0, delay: merged.map((frame) => frame.delay) })
    .toFile(`pet/${file}`);
  clipFacts[name] = { file, frames: merged.length };
}
await sharp(paint(still), { raw: { width, height, channels: 4 } })
  .resize({ width: width * 20, kernel: "nearest" }).flatten({ background: "#78d7fc" }).png().toFile("look.png");

const once = ["hop", "greet", "happy"];
const play = (animation) => [{ animation }];
await writeFile("pet/pet.json", JSON.stringify({
  format: "motion", version: 2, id, displayName, description,
  geometry: { width, height, pixelsPerUnit: 1 / 12, footAnchor: { x: width / 2, y: floor + 1 } },
  clips: clipFacts,
  animations: Object.fromEntries(Object.keys(clips).map((name) => [name, once.includes(name) ? { play: "once", clip: name } : { play: "loop", loop: name }])),
  bindings: {
    idle: play("idle"), movement: { left: "walk-left", right: "walk-right" }, held: "held",
    states: { resting: play("sleep") },
    actions: { greet: play("greet"), celebrate: play("hop"), petted: play("happy") },
  },
}, null, 2));
console.log(`${displayName} is ready in the folder "pet". Look at look.png.`);
```

## Its own trick

A trick makes the pet somebody. Add a clip of pictures that only this character
would do, name it in `once`, and list it in `pet.json`:

```js
activities: [{ id: "juggle", displayName: "Juggle", outfitId: "default", animation: "juggle" }],
```

A trick lasts between 1 and 12 seconds. `openpets pet play tiny-me juggle` plays it.
