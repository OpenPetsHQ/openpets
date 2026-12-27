import { constants } from "node:fs";
import { open, stat } from "node:fs/promises";
import { basename, resolve } from "node:path";

import {
  STUDIO_PLUGIN_ID_PATTERN,
  STUDIO_PROJECT_ID_PATTERN,
  STUDIO_USERNAME_PATTERN,
  type ShareLinkTarget,
  type StudioCommentTargetKind,
  type StudioHeartTargetKind,
  type StudioReportTargetKind,
} from "../studio/studio-contract.js";

export function detectImageFormat(bytes: Uint8Array): { readonly mimeType: string; readonly ext: string } | null {
  if (bytes.byteLength < 12) {
    return null;
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89
    && bytes[1] === 0x50
    && bytes[2] === 0x4e
    && bytes[3] === 0x47
    && bytes[4] === 0x0d
    && bytes[5] === 0x0a
    && bytes[6] === 0x1a
    && bytes[7] === 0x0a
  ) {
    return { mimeType: "image/png", ext: "png" };
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mimeType: "image/jpeg", ext: "jpg" };
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52
    && bytes[1] === 0x49
    && bytes[2] === 0x46
    && bytes[3] === 0x46
    && bytes[8] === 0x57
    && bytes[9] === 0x45
    && bytes[10] === 0x42
    && bytes[11] === 0x50
  ) {
    return { mimeType: "image/webp", ext: "webp" };
  }
  // GIF: GIF87a or GIF89a
  if (
    bytes[0] === 0x47
    && bytes[1] === 0x49
    && bytes[2] === 0x46
    && bytes[3] === 0x38
    && (bytes[4] === 0x37 || bytes[4] === 0x39)
    && bytes[5] === 0x61
  ) {
    return { mimeType: "image/gif", ext: "gif" };
  }
  return null;
}

export function sanitizeImageFilename(rawName: unknown, fallbackExt: string): string {
  const base = typeof rawName === "string" ? basename(rawName).replace(/[^a-zA-Z0-9._-]/g, "_") : "";
  const trimmed = base.slice(0, 64);
  if (trimmed.length >= 3 && trimmed.includes(".")) {
    return trimmed;
  }
  return `moment-image.${fallbackExt}`;
}

export function isSafeIdForHeart(kind: StudioHeartTargetKind, id: string): boolean {
  if (kind === "plugin") {
    return STUDIO_PLUGIN_ID_PATTERN.test(id);
  }
  return STUDIO_PROJECT_ID_PATTERN.test(id);
}

export function isSafeIdForComment(id: string): boolean {
  return STUDIO_PROJECT_ID_PATTERN.test(id);
}

export function isHeartKind(value: unknown): value is StudioHeartTargetKind {
  return value === "moment" || value === "pet" || value === "plugin";
}

export function isCommentKind(value: unknown): value is StudioCommentTargetKind {
  return value === "moment" || value === "pet";
}

export function isReportKind(value: unknown): value is StudioReportTargetKind {
  return value === "moment" || value === "pet" || value === "comment" || value === "creator";
}

export function isSafeIdForReport(kind: StudioReportTargetKind, id: string): boolean {
  if (kind === "creator") {
    return STUDIO_USERNAME_PATTERN.test(id.toLowerCase());
  }
  return STUDIO_PROJECT_ID_PATTERN.test(id);
}

export function parseShareTarget(raw: unknown): ShareLinkTarget | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const input = raw as Record<string, unknown>;
  const kind = input.kind;
  if (kind === "moment" || kind === "community-pet" || kind === "catalog-pet" || kind === "plugin") {
    return typeof input.id === "string" ? { kind, id: input.id } : null;
  }
  if (kind === "pet-choice") {
    return typeof input.roundId === "string" ? { kind, roundId: input.roundId } : null;
  }
  if (kind === "challenge") {
    return typeof input.slug === "string" ? { kind, slug: input.slug } : null;
  }
  if (kind === "creator") {
    return typeof input.username === "string" ? { kind, username: input.username } : null;
  }
  return null;
}

export function extractByteArray(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) {
    return value;
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return null;
}

/**
 * Read a file chosen by the user through the native OS file picker.
 * Follows symlinks (unlike package extraction helpers that pass `O_NOFOLLOW`)
 * while enforcing that the target is a regular file within `maxBytes`.
 */
export async function readBoundedUserPickedFile(
  filePath: string,
  maxBytes: number,
  label: string,
): Promise<Uint8Array> {
  const resolved = resolve(filePath);
  const stats = await stat(resolved);
  if (!stats.isFile()) {
    throw new Error(`${label} must be a file.`);
  }
  if (stats.size > maxBytes) {
    throw new Error(`${label} exceeds the size limit.`);
  }
  if (stats.size === 0) {
    return new Uint8Array(0);
  }
  const file = await open(resolved, constants.O_RDONLY);
  try {
    const openedStats = await file.stat();
    if (!openedStats.isFile()) {
      throw new Error(`${label} must be a file.`);
    }
    if (openedStats.size > maxBytes) {
      throw new Error(`${label} exceeds the size limit.`);
    }
    const chunks: Buffer[] = [];
    let total = 0;
    const chunkSize = Math.min(64 * 1024, maxBytes);
    while (true) {
      const remaining = maxBytes - total + 1;
      const toRead = Math.min(chunkSize, remaining);
      const buffer = Buffer.allocUnsafe(toRead);
      const { bytesRead } = await file.read(buffer, 0, toRead, null);
      if (bytesRead === 0) {
        break;
      }
      total += bytesRead;
      if (total > maxBytes) {
        throw new Error(`${label} exceeds the size limit.`);
      }
      chunks.push(bytesRead === toRead ? buffer : buffer.subarray(0, bytesRead));
    }
    if (total === 0) {
      return new Uint8Array(0);
    }
    const combined = chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks, total);
    return new Uint8Array(combined.buffer, combined.byteOffset, combined.byteLength);
  } finally {
    await file.close();
  }
}
