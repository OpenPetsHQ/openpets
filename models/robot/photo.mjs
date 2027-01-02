// Turns the frames `photo.py` filmed into the pictures of the What's new dialog.
// node models/robot/photo.mjs <folder with the frames> <version>
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const desktop = new URL("../../apps/desktop/", import.meta.url);
const sharp = createRequire(new URL("package.json", desktop))("sharp");
const [, , frames, version] = process.argv;
const out = fileURLToPath(new URL("src/renderer/public/whats-new/", desktop));

// He waves once in the wide picture, so the words beside him can be read in peace.
const films = {
  hero: { name: "cover", still: 14, loop: 1 },
  wind: { name: "wind", still: 0, loop: 0 },
  wear: { name: "wear", still: 20, loop: 0 },
  yours: { name: "yours", still: 12, loop: 0 },
};

for (const [shot, { name, still, loop }] of Object.entries(films)) {
  const files = readdirSync(frames).filter((file) => file.startsWith(`${shot}-`)).sort().map((file) => join(frames, file));
  await sharp(files[still]).webp({ quality: 88 }).toFile(join(out, `${version}-${name}.webp`));
  await sharp(files, { join: { animated: true } })
    .webp({ quality: 80, effort: 6, loop, delay: files.map(() => 50) })
    .toFile(join(out, `${version}-${name}-film.webp`));
}
