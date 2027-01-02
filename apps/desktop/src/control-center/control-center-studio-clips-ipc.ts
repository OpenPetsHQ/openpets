import type { TypedControlCenterRegisterHandle } from "../ipc/control-center-ipc-contract.js";
import type { StudioProjectSummary } from "../studio/studio-billing-contract.js";
import type { StudioClient } from "../studio/studio-client.js";
import {
  isStudioAddableClipId,
  isStudioClipJobId,
  STUDIO_CLIP_LIMITS,
  type StudioNewClip,
} from "../studio/studio-clips-contract.js";
import { STUDIO_PROJECT_ID_PATTERN, type StudioResult } from "../studio/studio-contract.js";

interface StudioClipsIpcDependencies {
  readonly registerHandle: TypedControlCenterRegisterHandle;
  readonly client: Pick<StudioClient, "addClip" | "redoClip" | "useClipTake" | "removeClip">;
  readonly requireToken: () => StudioResult<string>;
  readonly notifyCreditsChanged: () => void;
}

const invalidAnimation = { ok: false, kind: "validation", message: "Invalid animation." } as const;

function readText(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function readNewClip(raw: unknown): StudioNewClip | null {
  if (!raw || typeof raw !== "object") return null;
  const { clipId, name, description } = raw as Record<string, unknown>;
  if (clipId !== undefined) {
    return isStudioAddableClipId(clipId) ? { clipId } : null;
  }
  const trick = {
    name: readText(name, STUDIO_CLIP_LIMITS.maxTrickName),
    description: readText(description, STUDIO_CLIP_LIMITS.maxTrickDescription),
  };
  return trick.name && trick.description ? trick : null;
}

/** What the owner of a Motion or Pixel pet does with its animations. */
export function installStudioClipsIpcHandlers({
  registerHandle,
  client,
  requireToken,
  notifyCreditsChanged,
}: StudioClipsIpcDependencies): void {
  /** Most changes spend credits or give them back, so the balance is read again after each. */
  const change = async (
    rawProjectId: unknown,
    send: (token: string, projectId: string) => Promise<StudioResult<StudioProjectSummary>>,
  ): Promise<StudioResult<StudioProjectSummary>> => {
    const token = requireToken();
    if (!token.ok) return token;
    const projectId = readText(rawProjectId, 80);
    if (!STUDIO_PROJECT_ID_PATTERN.test(projectId)) {
      return { ok: false, kind: "validation", message: "Invalid project id." };
    }
    const updated = await send(token.data, projectId);
    if (updated.ok) {
      notifyCreditsChanged();
    }
    return updated;
  };

  registerHandle("openpets:studio-clip-add", async (_event, rawProjectId: unknown, rawClip: unknown) => {
    const clip = readNewClip(rawClip);
    if (!clip) return invalidAnimation;
    return change(rawProjectId, (token, projectId) => client.addClip(token, projectId, clip));
  });

  registerHandle("openpets:studio-clip-redo", async (_event, rawProjectId: unknown, clipId: unknown, rawNote: unknown) => {
    if (!isStudioClipJobId(clipId)) return invalidAnimation;
    const note = readText(rawNote, STUDIO_CLIP_LIMITS.maxNote);
    return change(rawProjectId, (token, projectId) => client.redoClip(token, projectId, clipId, note));
  });

  registerHandle("openpets:studio-clip-use-take", async (_event, rawProjectId: unknown, clipId: unknown, takeId: unknown) => {
    const isTake = typeof takeId === "number" && Number.isInteger(takeId) && takeId > 0;
    if (!isStudioClipJobId(clipId) || !isTake) return invalidAnimation;
    return change(rawProjectId, (token, projectId) => client.useClipTake(token, projectId, clipId, takeId));
  });

  registerHandle("openpets:studio-clip-remove", async (_event, rawProjectId: unknown, clipId: unknown) => {
    if (!isStudioClipJobId(clipId)) return invalidAnimation;
    return change(rawProjectId, (token, projectId) => client.removeClip(token, projectId, clipId));
  });
}
