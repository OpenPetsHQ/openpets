---
description: "Give any 3D pet new accessories and animations with your AI agent, and play them from plugins."
---

# Customize a 3D pet

Every [3D pet](/3d-pets) can get new accessories, new tricks and its own name.
Ask your AI agent: copy the prompt from **AI Setup** in OpenPets, paste it into
your agent and say what you want, such as "give Otto a party hat and a cheer".
You need no 3D program. The rest of this page is written for the agent.

What you add shows up where OpenPets already has it: accessories on the pet's
page and in its menu, tricks in its list of tricks and among the things it does
by itself.

## Steps

1. Run `openpets context --json` with the command from the prompt. A 3D pet has
   `is3d: true` and a `folder`. A pet without a `folder` belongs to a team and
   can't be changed.
2. Make a work folder, such as `openpets-pets/my-otto` in the user's home
   folder. Save the script below there as `customize.mjs` and run
   `npm install @gltf-transform/core three`.
3. Run `node customize.mjs "<folder>"`. It prints every joint, how far the body
   reaches from it, and the animations.
4. Change the part between "Your changes start here" and "Your changes end here".
   Pick an id that `context --json` doesn't list yet, and keep it from then on.
5. Run `node customize.mjs "<folder>" pet`. It writes the changed pet to `pet`.
6. Run `openpets pet install --from-folder pet --show`. OpenPets checks the
   package first and says what is wrong. Installing again replaces this version.
7. Try it: `openpets pet play my-otto hooray`. Ask the user how it looks, adjust
   and repeat from step 4.

Never write to the installed `folder`. The script always starts from it, so run
steps 5 and 6 again after the original pet was updated.

## Script

```js
import { copyFile, cp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ConeGeometry, Euler, Quaternion, SphereGeometry, TorusGeometry } from "three";

const io = new NodeIO();
const [source, output] = process.argv.slice(2);
const model = await io.read(join(source, "model.glb"));
const pet = JSON.parse(await readFile(join(source, "pet.json"), "utf8"));
const root = model.getRoot();
const buffer = root.listBuffers()[0];
const fail = (message) => { throw new Error(message); };
const joint = (name) => root.listNodes().find((node) => node.getName() === name) ?? fail(`No joint named ${name}.`);

/** One solid piece in a plain colour, from any Three.js geometry. Colours are linear RGB from 0 to 1. */
function piece(name, geometry, { colour, metallic = 0, roughness = 0.5, at = [0, 0, 0] }) {
  const accessor = (type, array) => model.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  geometry.translate(...at);
  const material = model.createMaterial(`added-${name}`).setBaseColorFactor([...colour, 1]).setMetallicFactor(metallic).setRoughnessFactor(roughness);
  const shape = model.createPrimitive().setMaterial(material)
    .setAttribute("POSITION", accessor("VEC3", geometry.attributes.position.array))
    .setAttribute("NORMAL", accessor("VEC3", geometry.attributes.normal.array))
    .setIndices(accessor("SCALAR", new Uint16Array(geometry.index.array)));
  return model.createNode(`part-${name}`).setMesh(model.createMesh(name).addPrimitive(shape));
}

/** Hangs pieces on a joint. `at` and `turn` (degrees) are measured from that joint. */
function addAccessory({ id, displayName, on, at = [0, 0, 0], turn = [0, 0, 0], during, pieces }) {
  const holder = model.createNode(id).setTranslation(at).setRotation(turned(turn).toArray());
  for (const part of pieces) holder.addChild(part);
  joint(on).addChild(holder);
  const parts = pieces.map((part) => part.getName().replace(/^part-/, ""));
  (pet.model.accessories ??= []).push({ id, displayName, parts, bones: [id], ...(during ? { during } : {}) });
}

const turned = (degrees) => new Quaternion().setFromEuler(new Euler(...degrees.map((value) => (value * Math.PI) / 180)));

/** A new trick. It starts from the first pose of `from` and turns joints by degrees at the given seconds. */
async function addTrick({ id, displayName, from, seconds, turns, extras = { look: 0.3 } }) {
  const base = root.listAnimations().find((animation) => animation.getName() === from) ?? fail(`No animation named ${from}.`);
  const trick = model.createAnimation(id).setExtras(extras);
  const track = (node, path, times, values) => {
    const sampler = model.createAnimationSampler().setInterpolation("LINEAR")
      .setInput(model.createAccessor().setType("SCALAR").setArray(new Float32Array(times)).setBuffer(buffer))
      .setOutput(model.createAccessor().setType(path === "rotation" ? "VEC4" : "VEC3").setArray(new Float32Array(values.flat())).setBuffer(buffer));
    trick.addSampler(sampler).addChannel(model.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sampler));
  };
  const rest = new Map();
  for (const channel of base.listChannels()) {
    const [node, path] = [channel.getTargetNode(), channel.getTargetPath()];
    const first = channel.getSampler().getOutput().getElement(0, []);
    if (path === "rotation" && turns[node.getName()]) rest.set(node.getName(), first);
    else track(node, path, [0, seconds], [first, first]);
  }
  for (const [name, keys] of Object.entries(turns)) {
    const start = new Quaternion(...(rest.get(name) ?? joint(name).getRotation()));
    // Extra steps in between ease every move in and out.
    const times = Array.from({ length: Math.round(seconds * 30) + 1 }, (_, index) => index / 30);
    const at = (time) => {
      const next = keys.findIndex(([second]) => second >= time);
      if (next <= 0) return keys[next === 0 ? 0 : keys.length - 1][1];
      const [[t0, a], [t1, b]] = [keys[next - 1], keys[next]];
      const part = (time - t0) / (t1 - t0);
      const eased = part * part * (3 - 2 * part);
      return a.map((value, axis) => value + (b[axis] - value) * eased);
    };
    track(joint(name), "rotation", times, times.map((time) => start.clone().multiply(turned(at(time))).toArray()));
  }
  const still = pet.clips[Object.values(pet.animations[pet.bindings.idle[0].animation]).find((name) => pet.clips[name])];
  await copyFile(join(output, still.file), join(output, "clips", `${id}.webp`));
  pet.clips[id] = { file: `clips/${id}.webp`, frames: 1, animation: id, yaw: still.yaw ?? 0 };
  pet.animations[id] = { play: "once", clip: id };
  (pet.activities ??= []).push({ id, displayName, outfitId: "default", animation: id });
}

/** How far the body reaches from every joint, in the joint's own place: where a hat can sit or a tie can hang. */
function reaches() {
  const found = new Map();
  for (const node of root.listNodes()) {
    if (!node.getSkin()) continue;
    const joints = node.getSkin().listJoints();
    for (const shape of node.getMesh().listPrimitives()) {
      const [points, owners, weights] = ["POSITION", "JOINTS_0", "WEIGHTS_0"].map((name) => shape.getAttribute(name));
      for (let index = 0; index < points.getCount(); index += 1) {
        const weight = weights.getElement(index, []);
        const owner = joints[owners.getElement(index, [])[weight.indexOf(Math.max(...weight))]];
        const origin = owner.getWorldTranslation();
        const box = found.get(owner) ?? [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
        points.getElement(index, []).forEach((value, axis) => {
          box[0][axis] = Math.min(box[0][axis], value - origin[axis]);
          box[1][axis] = Math.max(box[1][axis], value - origin[axis]);
        });
        found.set(owner, box);
      }
    }
  }
  return found;
}

if (!output) {
  const row = (values) => values.map((value) => value.toFixed(2).padStart(5)).join(" ");
  for (const [node, [low, high]] of reaches()) console.log(node.getName().padEnd(9), "at", row(node.getWorldTranslation()), "  reaches from", row(low), "to", row(high));
  console.log("animations:", root.listAnimations().map((animation) => animation.getName()).join(", "));
  process.exit();
}

await rm(output, { recursive: true, force: true });
await cp(source, output, { recursive: true });

// Your changes start here. The id keeps this pet apart from the original and its updates.
pet.id = "my-otto";
pet.displayName = "My Otto";

addAccessory({
  id: "party-hat", displayName: "Party hat", on: "head", at: [-0.13, 0.34, 0.02], turn: [0, 0, 6],
  pieces: [
    piece("hat-cone", new ConeGeometry(0.1, 0.24, 48), { colour: [0.02, 0.2, 0.55], roughness: 0.35, at: [0, 0.12, 0] }),
    piece("hat-brim", new TorusGeometry(0.1, 0.011, 16, 64).rotateX(Math.PI / 2), { colour: [0.9, 0.6, 0.15], metallic: 1, roughness: 0.25 }),
    piece("hat-bobble", new SphereGeometry(0.032, 32, 24), { colour: [0.9, 0.85, 0.75], roughness: 0.8, at: [0, 0.25, 0] }),
  ],
});
await addTrick({
  id: "hooray", displayName: "Hooray", from: "idle", seconds: 2,
  turns: {
    armL: [[0, [0, 0, 0]], [0.4, [0, 0, 120]], [1.5, [0, 0, 120]], [2, [0, 0, 0]]],
    armR: [[0, [0, 0, 0]], [0.4, [0, 0, -120]], [1.5, [0, 0, -120]], [2, [0, 0, 0]]],
    head: [[0, [0, 0, 0]], [0.5, [-12, 0, 0]], [0.9, [-12, 0, 10]], [1.3, [-12, 0, -10]], [2, [0, 0, 0]]],
  },
});

// Your changes end here.
await io.write(join(output, "model.glb"), model);
await writeFile(join(output, "pet.json"), `${JSON.stringify(pet, null, 2)}\n`);
```

## Accessories

- `on` is the joint that carries it. `at` and `turn` are measured from that
  joint, in model units: x is the pet's left, y is
  up, z is toward the viewer.
- `pieces` can use any Three.js geometry with an index: boxes, spheres, cones,
  tubes, lathes and extruded outlines. Use enough segments for round edges.
- Pieces have plain colours, which are linear, so they look lighter than the
  same numbers in a colour picker. Pictures on new pieces are not supported.
- `during` is optional. It lists moments in which the pet puts the accessory on
  by itself: `idle`, `listening`, `processing`, `focusing`, `speaking` or
  `resting`. Without it the user puts it on.
- `bones` in `pet.json` names what grows when the accessory goes on. Only name
  the accessory's own holder there, never a joint of the body.
- To remove one, delete its entry from `pet.model.accessories`. To recolour a
  piece you added, change its `colour`. The pet's own paint is baked and stays.
- Anything above the picture is cut off. The room above the feet, in model
  units, is `footAnchor.y / pixelsPerUnit / model.scale` from `pet.json`.

## Animations

- `from` gives the pose the trick starts in, usually `idle`.
- `turns` lists joints with `[second, [x, y, z]]` in degrees from that pose. End
  on `[0, 0, 0]`, so the pet returns smoothly. A joint carries all joints
  attached to it.
- Small moves of the head and body next to the main one make it look alive.
- `extras.look` from 0 to 1 says how freely the pet may look at the cursor
  meanwhile.
- A trick plays when the user picks it, when the pet feels like it, and with
  `openpets pet play`.
- To use a new animation for something the pet already does, such as greeting,
  point that entry of `bindings` in `pet.json` at it.

## Plugins

A plugin can play every trick of a pet and put on accessories that have a
moment:

```js
const trick = "pet:my-otto:hooray";
const now = await ctx.pet.capabilities();
await ctx.pet.perform(now.available && now.actions.includes(trick) ? trick : "celebrate");

// Puts on whatever the pet wears while it focuses.
const focus = await ctx.pet.holdState("focusing");
await focus.release();
```

Add a command with `ctx.commands` to get a button in the pet's menu. See
[Plugins](/plugins) and the [SDK guide](/sdk).

## Limits

| What | At most |
| --- | --- |
| Accessories | 12 |
| Tricks | 16 |
| Animation | 60 seconds |
| Triangles in the whole model | 400,000 |
| Model file | 32 MB |

Changes to a pet from the catalog are for your own desktop. Ask its maker before
you share them.
