/**
 * Checks and repairs the walks of a Motion pet package.
 *
 *   node scripts/motion-walks.mjs check <pet-dir>
 *   node scripts/motion-walks.mjs cut <pet-dir> <clip-id> <frames>
 *
 * `cut` rebuilds a clip from the listed frames, in the listed order: "0-1,10-46".
 * "9-0" plays backwards and "other-clip:3-8" borrows frames from another clip.
 * Encoded frames move as they are. A frame that only stored its difference from
 * the previous one is saved whole and lossless, so no artwork loses quality.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import sharp from "sharp";

const sampleWidth = 150;
const background = { r: 235, g: 240, b: 250 };
/** A join may jump this much more than the biggest step inside the loop. */
const jumpTolerance = 1.3;
/** Inside a turn the body moves faster, but a step this much bigger is a broken take. */
const brokenStepTolerance = 2;
/** The window starts gliding after this share of the turn (see `standingShare` in pet-walk.ts). */
const standingShare = 0.4;
const stillDifference = 4;
const unevenTurnRatio = 1.3;

async function readFrames(path) {
  const { pages, width, pageHeight } = await sharp(path, { pages: -1 }).metadata();
  if (!pages || !width || !pageHeight) throw new Error("This is not an animated WebP.");
  const pixels = await sharp(path, { pages: -1 }).ensureAlpha().raw().toBuffer();
  const frameBytes = width * pageHeight * 4;
  return Array.from({ length: pages }, (_, index) => ({
    pixels: pixels.subarray(index * frameBytes, (index + 1) * frameBytes),
    raw: { width, height: pageHeight, channels: 4 },
  }));
}

function shrink(frame) {
  return sharp(frame.pixels, { raw: frame.raw }).flatten({ background }).resize(sampleWidth).raw().toBuffer();
}

async function readSamples(petDir, pet, clipId) {
  const frames = await readFrames(join(petDir, pet.clips[clipId].file));
  return Promise.all(frames.map(shrink));
}

function difference(a, b) {
  let total = 0;
  for (let i = 0; i < a.length; i++) total += Math.abs(a[i] - b[i]);
  return total / a.length;
}

function median(values) {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

/**
 * Which of these frames is closest to a pose, or -1 when none is within a normal step.
 * The closest match wins: half a stride away the pose looks similar on the other leg.
 */
function findPose(frames, pose, normalStep) {
  let closest = { index: -1, distance: normalStep };
  frames.forEach((frame, index) => {
    const distance = difference(frame, pose);
    if (distance < closest.distance) closest = { index, distance };
  });
  return closest.index;
}

async function checkWalk(petDir, pet, animationId) {
  const animation = pet.animations[animationId];
  const loop = await readSamples(petDir, pet, animation.loop);
  const intro = animation.intro ? await readSamples(petDir, pet, animation.intro) : [];
  const outro = animation.outro ? await readSamples(petDir, pet, animation.outro) : [];
  const steps = loop.slice(1).map((frame, index) => difference(loop[index], frame));
  const largestJump = Math.max(...steps) * jumpTolerance;
  const problems = [];

  const checkJoin = (name, from, to) => {
    const jump = difference(from, to);
    if (jump > largestJump) problems.push(`${name} jumps (${jump.toFixed(1)}, at most ${largestJump.toFixed(1)})`);
  };
  checkJoin("loop end to loop start", loop.at(-1), loop[0]);
  const halfStride = Math.ceil(loop.length / 2);
  const checkInside = (name, frames) => {
    const limit = Math.max(...steps) * brokenStepTolerance;
    frames.slice(1).forEach((frame, index) => {
      if (difference(frames[index], frame) > limit) problems.push(`${name} breaks between frames ${index} and ${index + 1}`);
    });
  };
  checkInside("the turn", intro);
  checkInside("the turn back", outro);
  if (outro.length > 0) {
    checkJoin("loop to turn back", loop.at(-1), outro[0]);
    const extraStride = findPose(outro.slice(halfStride), loop.at(-1), median(steps));
    if (extraStride >= 0) {
      problems.push(`the turn back repeats the loop; start it at frame ${extraStride + halfStride + 1}`);
    }
  }
  if (intro.length > 0) {
    checkJoin("turn to loop", intro.at(-1), loop[0]);
    const firstMove = intro.findIndex((frame) => difference(intro[0], frame) > stillDifference);
    if (firstMove > intro.length * standingShare) {
      problems.push(`the turn stands still for ${firstMove} of ${intro.length} frames; the window moves before the pet does`);
    }
    const extraStride = findPose(intro.slice(0, Math.max(0, intro.length - halfStride)), loop[0], median(steps));
    if (extraStride > 0) {
      problems.push(`the turn already matches the loop start at frame ${extraStride}; end it at frame ${extraStride - 1}`);
    }
  }
  console.log(`${animationId}: turn ${intro.length}, loop ${loop.length}, turn back ${outro.length} frames`);
  for (const problem of problems) console.log(`  ! ${problem}`);
  return { introFrames: intro.length, problemCount: problems.length };
}

async function check(petDir) {
  const pet = JSON.parse(await readFile(join(petDir, "pet.json"), "utf8"));
  const outfits = [pet.bindings, ...(pet.wardrobe?.outfits ?? []).map((outfit) => outfit.bindings)];
  let problemCount = 0;
  for (const { movement, fetch } of outfits) {
    const pairs = [[movement.left, movement.right]];
    if (fetch) pairs.push([fetch.carryLeft, fetch.carryRight]);
    for (const [leftId, rightId] of pairs) {
      const left = await checkWalk(petDir, pet, leftId);
      const right = await checkWalk(petDir, pet, rightId);
      problemCount += left.problemCount + right.problemCount;
      const longer = Math.max(left.introFrames, right.introFrames);
      const shorter = Math.min(left.introFrames, right.introFrames);
      if (longer > shorter * unevenTurnRatio) {
        console.log(`  ! ${leftId} and ${rightId} take ${left.introFrames} and ${right.introFrames} frames to turn`);
        problemCount += 1;
      }
    }
  }
  console.log(problemCount === 0 ? "All walks look right." : `${problemCount} to look at.`);
  if (problemCount > 0) process.exitCode = 1;
}

/** Turns "0-1,other-clip:9-5" into an ordered list of source frames. */
function parseFrames(list, ownClipId) {
  const frames = list.split(",").flatMap((part) => {
    const match = /^(?:([a-z0-9_-]+):)?(\d+)(?:-(\d+))?$/.exec(part);
    if (!match) throw new Error(`Not a frame range: ${part}`);
    const clipId = match[1] ?? ownClipId;
    const first = Number(match[2]);
    const last = Number(match[3] ?? first);
    const direction = last < first ? -1 : 1;
    return Array.from({ length: Math.abs(last - first) + 1 }, (_, index) => ({ clipId, index: first + index * direction }));
  });
  if (frames.length < 2) throw new Error("A clip needs at least two frames.");
  return frames;
}

function readChunks(bytes) {
  const chunks = [];
  for (let offset = 12; offset < bytes.length;) {
    const size = bytes.readUInt32LE(offset + 4);
    chunks.push({ type: bytes.toString("latin1", offset, offset + 4), data: bytes.subarray(offset + 8, offset + 8 + size) });
    offset += 8 + size + (size % 2);
  }
  return chunks;
}

function writeChunk(type, data) {
  const header = Buffer.alloc(8);
  header.write(type, "latin1");
  header.writeUInt32LE(data.length, 4);
  return Buffer.concat([header, data, Buffer.alloc(data.length % 2)]);
}

const frameFlagsOffset = 15;
const frameHeaderSize = 16;
const clearAfterwards = 1;
const doNotBlend = 2;

function follows(previous, next) {
  return previous?.clipId === next?.clipId && previous?.index + 1 === next?.index;
}

/**
 * A frame may leave pixels behind for its original successor. Before any other
 * frame the canvas has to be cleared, so nothing of the old pose shows through.
 */
function placeFrame(encoded, clearsCanvas) {
  if (!clearsCanvas) return encoded;
  const frame = Buffer.from(encoded);
  frame[frameFlagsOffset] |= clearAfterwards;
  return frame;
}

/** Saves one decoded frame as a complete, lossless picture with its original timing. */
async function encodeWholeFrame(decoded, original, clearsCanvas) {
  const picture = await sharp(decoded.pixels, { raw: decoded.raw }).webp({ lossless: true, effort: 6 }).toBuffer();
  const bitstream = readChunks(picture).find((chunk) => chunk.type === "VP8L");
  if (!bitstream) throw new Error("Could not encode a lossless frame.");
  const header = Buffer.alloc(frameHeaderSize);
  header.writeUIntLE(decoded.raw.width - 1, 6, 3);
  header.writeUIntLE(decoded.raw.height - 1, 9, 3);
  original.copy(header, 12, 12, frameFlagsOffset);
  header[frameFlagsOffset] = doNotBlend | (clearsCanvas ? clearAfterwards : 0);
  return Buffer.concat([header, writeChunk(bitstream.type, bitstream.data)]);
}

function looksIdentical(a, b) {
  for (let offset = 0; offset < a.length; offset += 4) {
    if (a[offset + 3] !== b[offset + 3]) return false;
    const visible = a[offset + 3] > 0;
    if (visible && (a[offset] !== b[offset] || a[offset + 1] !== b[offset + 1] || a[offset + 2] !== b[offset + 2])) return false;
  }
  return true;
}

async function readClip(petDir, clips, clipId) {
  if (!clips[clipId]) throw new Error(`Unknown clip: ${clipId}`);
  const path = join(petDir, clips[clipId].file);
  const chunks = readChunks(await readFile(path));
  return {
    path,
    chunks,
    encoded: chunks.filter((chunk) => chunk.type === "ANMF").map((chunk) => chunk.data),
    decoded: await readFrames(path),
  };
}

function buildAnimation(chunks, frames) {
  const settings = chunks.filter((chunk) => chunk.type === "VP8X" || chunk.type === "ANIM");
  return writeChunk("RIFF", Buffer.concat([
    Buffer.from("WEBP", "latin1"),
    ...settings.map((chunk) => writeChunk(chunk.type, chunk.data)),
    ...frames.map((frame) => writeChunk("ANMF", frame)),
  ]));
}

async function cut(petDir, clipId, frameList) {
  const manifestPath = join(petDir, "pet.json");
  const manifest = await readFile(manifestPath, "utf8");
  const { clips } = JSON.parse(manifest);
  const kept = parseFrames(frameList, clipId);
  const sources = new Map();
  for (const id of new Set([clipId, ...kept.map((frame) => frame.clipId)])) {
    sources.set(id, await readClip(petDir, clips, id));
  }
  const target = sources.get(clipId);
  for (const { clipId: id, index } of kept) {
    if (index >= sources.get(id).encoded.length) throw new Error(`${id} has no frame ${index}.`);
  }
  const frameCount = new RegExp(`("${clipId}":\\s*\\{\\s*"file":\\s*"[^"]+",\\s*"frames":\\s*)${clips[clipId].frames}\\b`);
  if (!frameCount.test(manifest)) throw new Error(`Could not find the frame count of ${clipId} in pet.json.`);

  const originals = kept.map(({ clipId: id, index }) => sources.get(id).decoded[index]);
  const clears = kept.map((frame, position) => !follows(frame, kept[position + 1]));
  const frames = kept.map(({ clipId: id, index }, position) => placeFrame(sources.get(id).encoded[index], clears[position]));
  const matches = (decoded) => originals.map((original, position) => looksIdentical(original.pixels, decoded[position].pixels));

  const incomplete = matches(await readFrames(buildAnimation(target.chunks, frames)))
    .flatMap((isSame, position) => (isSame ? [] : [position]));
  for (const position of incomplete) {
    frames[position] = await encodeWholeFrame(originals[position], frames[position], clears[position]);
  }
  const result = buildAnimation(target.chunks, frames);
  const after = await readFrames(result);
  if (after.length !== kept.length || matches(after).includes(false)) {
    throw new Error("The cut would change the artwork; nothing was written.");
  }

  await writeFile(target.path, result);
  await writeFile(manifestPath, manifest.replace(frameCount, `$1${kept.length}`));
  console.log(`${clipId}: ${target.encoded.length} -> ${kept.length} frames, artwork unchanged (${incomplete.length} saved whole)`);
}

const [command, petDir, clipId, frames] = process.argv.slice(2);
if (command === "check" && petDir) {
  await check(petDir);
} else if (command === "cut" && petDir && clipId && frames) {
  await cut(petDir, clipId, frames);
} else {
  console.error("Usage: motion-walks.mjs check <pet-dir> | cut <pet-dir> <clip-id> <frames, e.g. 0-1,10-46>");
  process.exitCode = 1;
}
