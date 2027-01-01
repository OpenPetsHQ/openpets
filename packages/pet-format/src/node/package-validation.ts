import { link, lstat, mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { maxCodexSpritesheetBytes } from "../metadata.js";
import { maxPetActivityDurationMs, minPetActivityDurationMs } from "../activities.js";
import { motionMaxDecodedPixels } from "../package.js";
import { calculateMotionActivityDurationMs, enumerateMotionActivityAnimations, enumerateMotionBallAssets, hasCompanionBindings, motionMaxClipBytes, motionMaxModelBytes, type MotionPetMetadata, type VerifiedMotionClip } from "../motion.js";
import type { PetPackage, ValidatedPetPackage } from "../package-types.js";
import { validatePetAtlases, type ImageDecoder } from "./atlas-validation.js";
import { readBoundedRegularFile } from "./files.js";
import { assertPetModelCanPlay, assertPetModelPictureSize, readPetModelFacts, type PetModelFacts } from "./model-facts.js";

// Safety ceilings, not a distribution or runtime performance budget.
export const motionMaxTotalBytes = motionMaxClipBytes;

export interface ValidatePetPackageAssetsOptions {
  readonly exactPackage?: boolean;
  readonly copyTo?: string;
  /**
   * Full pixel decoding is enabled by default for installs and imports.
   * Runtime snapshots of already-installed packages may set this to false to
   * validate container headers, dimensions, alpha, frame count, and timings
   * without decoding every frame into raw RGBA on cold start.
   */
  readonly verifyPixelDecode?: boolean;
  /**
   * How Motion assets are materialized into `copyTo`. `"hardlink"` pins the
   * same inode without duplicating bytes on disk and falls back to `"copy"`
   * when hard-linking is unsupported on the target filesystem.
   */
  readonly snapshotStrategy?: "copy" | "hardlink";
}

const hardlinkFallbackCodes = new Set(["EXDEV", "EPERM", "EACCES", "ENOTSUP", "EOPNOTSUPP", "EMLINK", "EROFS"]);

async function readAndStageMotionAsset(
  sourcePath: string,
  targetPath: string | undefined,
  maxBytes: number,
  label: string,
  strategy: "copy" | "hardlink",
): Promise<{ readonly bytes: Buffer; readonly staged: boolean }> {
  if (targetPath && strategy === "hardlink") {
    const info = await lstat(sourcePath);
    if (info.isSymbolicLink() || !info.isFile()) {
      throw new Error(`${label} must be a regular file.`);
    }
    if (info.size > maxBytes) {
      throw new Error(`${label} exceeds the size limit.`);
    }
    try {
      await link(sourcePath, targetPath);
      const bytes = await readBoundedRegularFile(targetPath, maxBytes, label);
      return { bytes, staged: true };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (!code || !hardlinkFallbackCodes.has(code)) {
        throw error;
      }
    }
  }
  const bytes = await readBoundedRegularFile(sourcePath, maxBytes, label);
  return { bytes, staged: false };
}

function assertModelHasWhatTheManifestNames(metadata: MotionPetMetadata, facts: PetModelFacts): void {
  for (const accessory of metadata.model?.accessories ?? []) {
    const missing = [...accessory.parts, ...accessory.bones].find((name) => !facts.nodeNames.has(name));
    if (missing !== undefined) throw new Error(`Motion model has no part for accessory ${accessory.id}: ${missing}.`);
  }
}

export async function validatePetPackageAssets(
  directory: string,
  petPackage: PetPackage,
  decoder: ImageDecoder,
  options: ValidatePetPackageAssetsOptions = {},
): Promise<ValidatedPetPackage> {
  if (petPackage.format === "classic") {
    await validatePetAtlases(directory, petPackage.metadata, maxCodexSpritesheetBytes, decoder, options);
    return { package: petPackage };
  }

  const verifyPixelDecode = options.verifyPixelDecode !== false;
  const snapshotStrategy = options.snapshotStrategy ?? "copy";
  const { metadata } = petPackage;
  const names = await readdir(directory);
  const balls = enumerateMotionBallAssets(metadata);
  const hasThumbnail = hasCompanionBindings(metadata.version) && names.includes("thumbnail.webp");
  const allowed = new Set(["pet.json", "clips", ...balls.map((ball) => ball.file), ...(hasThumbnail ? ["thumbnail.webp"] : []), ...(metadata.model ? [metadata.model.file] : [])]);
  if (options.exactPackage && (names.length !== allowed.size || names.some((name) => !allowed.has(name)))) {
    throw new Error("Motion package must contain exactly its manifest, clips, declared balls, declared model and optional thumbnail.");
  }
  const clipsDirectory = join(directory, "clips");
  const stats = await lstat(clipsDirectory);
  if (stats.isSymbolicLink() || !stats.isDirectory()) throw new Error("Motion clips must be a directory.");
  const expected = new Set(Object.values(metadata.clips).map((clip) => clip.file.slice("clips/".length)));
  const actual = await readdir(clipsDirectory);
  if (actual.length !== expected.size || actual.some((name) => !expected.has(name))) {
    throw new Error("Motion clips directory must contain exactly the declared clips.");
  }
  if (options.copyTo) await mkdir(join(options.copyTo, "clips"), { mode: 0o700 });
  let totalBytes = 0;
  for (const ball of balls) {
    const targetPath = options.copyTo ? join(options.copyTo, ball.file) : undefined;
    const { bytes, staged } = await readAndStageMotionAsset(
      join(directory, ball.file),
      targetPath,
      motionMaxClipBytes,
      `Motion ball ${ball.file}`,
      snapshotStrategy,
    );
    totalBytes += bytes.byteLength;
    if (totalBytes > motionMaxTotalBytes) throw new Error("Motion assets exceed the aggregate size limit.");
    const image = decoder.open(bytes, motionMaxDecodedPixels);
    const facts = await image.metadata();
    if (facts.format !== "webp" || (facts.pages ?? 1) !== 1 || !facts.hasAlpha || facts.width !== ball.width || facts.height !== ball.height) {
      throw new Error(`Motion ball ${ball.file} has invalid format, alpha, dimensions or frame count.`);
    }
    if (verifyPixelDecode) await image.decode();
    if (targetPath && !staged) await writeFile(targetPath, bytes, { mode: 0o600, flag: "wx" });
  }
  if (hasThumbnail) {
    const targetPath = options.copyTo ? join(options.copyTo, "thumbnail.webp") : undefined;
    const { bytes, staged } = await readAndStageMotionAsset(
      join(directory, "thumbnail.webp"),
      targetPath,
      motionMaxClipBytes,
      "Motion thumbnail",
      snapshotStrategy,
    );
    totalBytes += bytes.byteLength;
    if (totalBytes > motionMaxTotalBytes) throw new Error("Motion assets exceed the aggregate size limit.");
    const image = decoder.open(bytes, motionMaxDecodedPixels);
    const facts = await image.metadata();
    if (facts.format !== "webp" || (facts.pages ?? 1) !== 1) throw new Error("Motion thumbnail must be static WebP.");
    if (verifyPixelDecode) await image.decode();
    if (targetPath && !staged) await writeFile(targetPath, bytes, { mode: 0o600, flag: "wx" });
  }
  let modelFacts: PetModelFacts | undefined;
  if (metadata.model) {
    const targetPath = options.copyTo ? join(options.copyTo, metadata.model.file) : undefined;
    const { bytes, staged } = await readAndStageMotionAsset(
      join(directory, metadata.model.file),
      targetPath,
      motionMaxModelBytes,
      "Motion model",
      snapshotStrategy,
    );
    totalBytes += bytes.byteLength;
    if (totalBytes > motionMaxTotalBytes) throw new Error("Motion assets exceed the aggregate size limit.");
    modelFacts = readPetModelFacts(bytes);
    assertPetModelCanPlay(modelFacts);
    assertModelHasWhatTheManifestNames(metadata, modelFacts);
    for (const picture of modelFacts.pictures) {
      const image = decoder.open(picture.bytes, motionMaxDecodedPixels);
      assertPetModelPictureSize(await image.metadata());
      if (verifyPixelDecode) await image.decode();
    }
    if (targetPath && !staged) await writeFile(targetPath, bytes, { mode: 0o600, flag: "wx" });
  }
  const verifiedClips: Record<string, VerifiedMotionClip> = Object.create(null);
  for (const [name, clip] of Object.entries(metadata.clips)) {
    const targetPath = options.copyTo ? join(options.copyTo, clip.file) : undefined;
    const { bytes, staged } = await readAndStageMotionAsset(
      join(clipsDirectory, clip.file.slice("clips/".length)),
      targetPath,
      motionMaxClipBytes,
      `Motion clip ${name}`,
      snapshotStrategy,
    );
    totalBytes += bytes.byteLength;
    if (totalBytes > motionMaxTotalBytes) throw new Error("Motion clips exceed the aggregate size limit.");
    const image = decoder.open(bytes, motionMaxDecodedPixels);
    const facts = await image.metadata();
    if (modelFacts) {
      if (facts.format !== "webp" || !facts.hasAlpha || (facts.pages ?? 1) !== 1
        || facts.width !== metadata.geometry.width || facts.height !== metadata.geometry.height) {
        throw new Error(`Motion clip ${name} needs one still picture with transparency, in the pet's own size.`);
      }
      if (verifyPixelDecode) await image.decode();
      const durationMs = modelFacts.animationDurationsMs.get(clip.animation ?? "");
      if (durationMs === undefined) throw new Error(`Motion model has no animation for clip ${name}.`);
      verifiedClips[name] = { frameDurationsMs: [durationMs], durationMs };
      if (targetPath && !staged) await writeFile(targetPath, bytes, { mode: 0o600, flag: "wx" });
      continue;
    }
    if (facts.format !== "webp" || !facts.hasAlpha || facts.pages !== clip.frames
      || facts.width !== metadata.geometry.width || facts.pageHeight !== metadata.geometry.height
      || facts.height !== metadata.geometry.height * clip.frames) {
      throw new Error(`Motion clip ${name} has invalid format, alpha, dimensions, or frame count.`);
    }
    if (!facts.delay || facts.delay.length !== clip.frames
      || facts.delay.some((delay) => !Number.isFinite(delay) || delay <= 0 || delay > 60_000)) {
      throw new Error(`Motion clip ${name} has invalid frame durations.`);
    }
    const frameDurationsMs = [...facts.delay];
    const durationMs = frameDurationsMs.reduce((total, delay) => total + delay, 0);
    if (durationMs > 300_000) throw new Error(`Motion clip ${name} exceeds the duration limit.`);
    if (verifyPixelDecode) await image.decode();
    verifiedClips[name] = { frameDurationsMs, durationMs };
    if (targetPath && !staged) await writeFile(targetPath, bytes, { mode: 0o600, flag: "wx" });
  }
  for (const activity of metadata.activities ?? []) {
    for (const representation of enumerateMotionActivityAnimations(activity)) {
      const animation = metadata.animations[representation.animation];
      if (!animation || animation.play !== "once") throw new Error(`Motion activity ${activity.id} needs a finite animation.`);
      const durationMs = calculateMotionActivityDurationMs(animation, metadata.clips, verifiedClips);
      if (durationMs < minPetActivityDurationMs || durationMs > maxPetActivityDurationMs) {
        throw new Error(`Motion activity ${activity.id} duration must be from 1000 to 12000 milliseconds.`);
      }
    }
  }
  return { package: petPackage, verifiedClips };
}
