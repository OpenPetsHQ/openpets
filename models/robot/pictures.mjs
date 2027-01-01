/**
 * Packs the baked pictures small. The relief stays exact: a reflection shows the
 * tiniest step in it. The others keep full colour resolution, or flat paint breaks into blocks.
 */
import { createRequire } from "node:module";
import { join } from "node:path";

const sharp = createRequire(new URL("../../apps/desktop/package.json", import.meta.url))("sharp");
const folder = process.argv[2];
const quality = { colour: 78, data: 72 };
await sharp(join(folder, "normal.png")).removeAlpha().webp({ lossless: true, effort: 6 }).toFile(join(folder, "normal.webp")).then(({ size }) => console.log(`  normal: ${(size / 1e6).toFixed(2)} MB`));
for (const [name, value] of Object.entries(quality)) {
  const { size } = await sharp(join(folder, `${name}.png`)).removeAlpha().avif({ quality: value, chromaSubsampling: "4:4:4", effort: 4 }).toFile(join(folder, `${name}.avif`));
  console.log(`  ${name}: ${(size / 1e6).toFixed(2)} MB`);
}
