/**
 * Turns the built model into an installable pet: a folder and a ZIP with
 * pet.json, the model, one still for each clip, the ball and a thumbnail.
 *
 *   apps/desktop/node_modules/.bin/electron models/robot/package/main.mjs <robot.glb> <output folder> [--measure | --previews]
 *
 * --measure only prints the space he needs. --previews writes what the catalog shows before he is installed.
 */
import { build } from "esbuild";
import { app, BrowserWindow } from "electron";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { accessories, actions, activities, description, framing, idle, pictures, pixelsPerUnit, previews, turned, walks } from "./otto.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const desktop = resolve(here, "../../../apps/desktop");
const sharp = createRequire(join(desktop, "package.json"))("sharp");
const args = process.argv.slice(process.argv.findIndex((argument) => argument.endsWith("main.mjs")) + 1);
const [modelPath, outputPath] = args.filter((argument) => !argument.startsWith("--")).map((path) => resolve(path));
const isMeasuring = args.includes("--measure");
const isPreviewing = args.includes("--previews");

async function openPage() {
  const { outputFiles } = await build({
    entryPoints: [join(here, "page.ts")],
    bundle: true,
    write: false,
    nodePaths: [join(desktop, "node_modules")],
  });
  const window = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  await window.loadURL("data:text/html,<meta charset=utf-8>");
  await window.webContents.executeJavaScript(`${outputFiles[0].text};undefined`);
  return (name, ...values) => window.webContents.executeJavaScript(
    `window.tools.${name}(...${JSON.stringify(values)})`,
  );
}

const pngOf = (dataUrl) => Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
const scaled = (point) => ({ x: Math.round(point.x * pixelsPerUnit), y: Math.round(point.y * pixelsPerUnit) });

/** Every clip, by the id the manifest uses. One animation can serve several, such as walking left and right. */
function listClips() {
  const clips = {};
  const add = (id, animation, yaw = turned.rest) => {
    clips[id] = { animation, yaw };
  };
  for (const { name } of idle) add(name, name);
  for (const { clip } of Object.values(actions)) add(clip, clip);
  for (const { id } of activities) add(id, id);
  for (const id of ["listen", "think", "focus", "speak", "sleep", "sleep-in", "sleep-out", "held"]) add(id, id);
  for (const kind of walks) {
    for (const side of ["left", "right"]) {
      for (const part of ["in", "", "out"]) {
        const animation = part ? `${kind}-${part}` : kind;
        add(part ? `${kind}-${side}-${part}` : `${kind}-${side}`, animation, turned[side]);
      }
    }
  }
  return clips;
}

function listAnimations() {
  const animations = {};
  const loop = (name, extra = {}) => {
    animations[name] = { play: "loop", loop: name, ...extra };
  };
  const once = (name) => {
    animations[name] = { play: "once", clip: name };
  };
  for (const { name } of idle) loop(name);
  for (const name of ["listen", "think", "focus", "speak", "held"]) loop(name);
  loop("sleep", { intro: "sleep-in", outro: "sleep-out" });
  for (const kind of walks) {
    for (const side of ["left", "right"]) loop(`${kind}-${side}`, { intro: `${kind}-${side}-in`, outro: `${kind}-${side}-out` });
  }
  for (const { clip } of Object.values(actions)) once(clip);
  for (const { id } of activities) once(id);
  return animations;
}

/** One animated picture, drawn at twice its size like the stills. */
async function film(page, { animation, yaw = turned.rest, wear = [] }, file) {
  const length = await page("duration", animation);
  const frames = Math.max(2, Math.round(length * previews.fps));
  const size = { width: framing.width * previews.pixelsPerUnit, height: framing.height * previews.pixelsPerUnit };
  const pictures = [];
  for (let index = 0; index < frames; index += 1) {
    const large = pngOf(await page("draw", { animation, yaw, time: (length * index) / frames, wear }, previews.pixelsPerUnit));
    pictures.push(await sharp(large).resize(size.width, size.height, { kernel: "lanczos3" }).png().toBuffer());
  }
  await sharp(pictures, { join: { animated: true } })
    .webp({ quality: 82, alphaQuality: 90, effort: 5, loop: 0, delay: pictures.map(() => Math.round(1000 / previews.fps)) })
    .toFile(file);
}

async function main() {
  const page = await openPage();
  const logical = { width: framing.width, height: framing.height, foot: framing.foot, pixelsPerModelUnit: framing.scale };
  await page("load", readFileSync(modelPath).toString("base64"), logical, accessories);
  const clips = listClips();

  if (isMeasuring) {
    const all = [Infinity, Infinity, 0, 0];
    const shots = Object.values(clips).concat([{ animation: "fall", yaw: turned.rest }, { animation: "twist", yaw: turned.rest }, { animation: "land", yaw: turned.rest }]);
    for (const { animation, yaw } of shots) {
      const length = await page("duration", animation);
      const own = [Infinity, Infinity, 0, 0];
      for (let time = 0; time <= length; time += length / 24) {
        const found = await page("extent", { animation, yaw, time, wear: accessories.map(({ id }) => id) });
        for (const list of [all, own]) found.forEach((value, index) => { list[index] = (index < 2 ? Math.min : Math.max)(list[index], value); });
      }
      console.log(animation.padEnd(12), String(yaw).padStart(4), own.join(" "));
    }
    console.log("needs", all.join(" "), "of", logical.width, logical.height);
    return;
  }

  if (isPreviewing) {
    mkdirSync(outputPath, { recursive: true });
    for (const clip of previews.clips) await film(page, clip, join(outputPath, `${clip.id}.webp`));
    console.log(`Filmed ${previews.clips.length} previews in ${outputPath}`);
    return;
  }

  rmSync(outputPath, { recursive: true, force: true });
  mkdirSync(join(outputPath, "clips"), { recursive: true });
  const size = { width: framing.width * pixelsPerUnit, height: framing.height * pixelsPerUnit };
  const saving = [];
  for (const [id, { animation, yaw }] of Object.entries(clips)) {
    const length = await page("duration", animation);
    const { at = 0.5, wear = [] } = pictures[animation] ?? {};
    // Drawn twice as large and scaled down, so the scratches stay fine.
    const large = pngOf(await page("draw", { animation, yaw, time: length * at, wear }, pixelsPerUnit));
    saving.push(sharp(large).resize(size.width, size.height, { kernel: "lanczos3" }).webp({ quality: 92, alphaQuality: 100 })
      .toFile(join(outputPath, "clips", `${id}.webp`)));
  }
  await Promise.all(saving);

  const portrait = pngOf(await page("draw", { animation: "idle", yaw: turned.rest, time: 1, wear: [] }, 4));
  await sharp(portrait).trim().resize(480, 480, { fit: "contain", background: "#0000" }).webp({ quality: 92 })
    .toFile(join(outputPath, "thumbnail.webp"));

  const ballRadius = framing.ballRadius;
  const ballPixels = Math.round(ballRadius * 2 * framing.scale * pixelsPerUnit);
  const pickup = await page("project", framing.pickup, turned.rest);
  const release = await page("project", framing.release, turned.rest);
  const ballShot = pngOf(await page("draw", { animation: "ball-take", yaw: turned.rest, time: 0, wear: [] }, 8));
  const crop = Math.round(ballRadius * 2.24 * framing.scale * 8);
  const ball = await sharp(ballShot)
    .extract({ left: Math.round(pickup.x * 8 - crop / 2), top: Math.round(pickup.y * 8 - crop / 2), width: crop, height: crop })
    .png()
    .toBuffer();
  const roundBall = await sharp(ball)
    .composite([{ input: Buffer.from(`<svg width="${crop}" height="${crop}"><circle cx="${crop / 2}" cy="${crop / 2}" r="${crop / 2.14}"/></svg>`), blend: "dest-in" }])
    .png()
    .toBuffer();
  await sharp(roundBall)
    .resize(ballPixels, ballPixels)
    .webp({ quality: 94 })
    .toFile(join(outputPath, "ball.webp"));

  const binding = (name) => [{ animation: name }];
  const manifest = {
    format: "motion",
    version: 3,
    id: "otto",
    displayName: "Otto",
    description,
    geometry: { ...size, pixelsPerUnit, footAnchor: scaled(framing.foot) },
    model: { file: "model.glb", scale: framing.scale, accessories },
    clips: Object.fromEntries(Object.entries(clips).map(([id, clip]) => [id, { file: `clips/${id}.webp`, frames: 1, ...clip }])),
    animations: listAnimations(),
    bindings: {
      idle: idle.map(({ name, weight }) => ({ animation: name, ...(weight ? { weight } : {}) })),
      movement: { left: "walk-left", right: "walk-right" },
      states: {
        listening: binding("listen"), processing: binding("think"), focusing: binding("focus"),
        speaking: binding("speak"), resting: binding("sleep"),
      },
      actions: Object.fromEntries(Object.entries(actions).filter(([id]) => !["pickup", "release"].includes(id)).map(([id, { clip }]) => [id, binding(clip)])),
      held: "held",
      fetch: {
        pickup: actions.pickup.clip,
        carryLeft: "carry-left",
        carryRight: "carry-right",
        release: actions.release.clip,
        ball: { file: "ball.webp", width: ballPixels, height: ballPixels, pickup: scaled(pickup), release: scaled(release) },
      },
    },
    activities: activities.map(({ id, displayName }) => ({ id, displayName, outfitId: "default", animation: id })),
  };
  writeFileSync(join(outputPath, "pet.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(join(outputPath, "model.glb"), readFileSync(modelPath));
  rmSync(`${outputPath}.zip`, { force: true });
  execFileSync("zip", ["-qr", `${outputPath}.zip`, "."], { cwd: outputPath });
  console.log(`Packaged ${Object.keys(clips).length} clips in ${outputPath}`);
}

app.dock?.hide();
app.whenReady().then(main).then(() => app.exit(0), (error) => {
  console.error(error);
  app.exit(1);
});
