import { randomUUID } from "node:crypto";
import type { BrowserWindow } from "electron";
import { getMotionOutfitBindings } from "@open-pets/pet-format/motion";
import {
  cancelPetFetchBodyStage,
  getPetFetchBody,
  measurePetFetchBody,
  observePetFetchChanges,
  acquirePetFetchBlocking,
  startPetFetchBodyStage,
} from "./pet-window.js";

export type FetchStage = "chaseLeft" | "chaseRight" | "pickup" | "carryLeft" | "carryRight" | "release";
export interface FetchPlayback {
  readonly revision: string;
  readonly ballUrl: string;
  readonly ballSize: { readonly width: number; readonly height: number };
  readonly pickupOffset: { readonly x: number; readonly y: number };
  readonly releaseOffset: { readonly x: number; readonly y: number };
  start(stage: FetchStage): Promise<{ finished: Promise<"completed" | "cancelled" | "failed">; cancel(): void }>;
  dispose(): void;
}

/** Projects authored canvas coordinates through the renderer's actual body rectangle. */
export function projectFetchGeometry(
  canvas: { width: number; height: number },
  ball: { width: number; height: number; pickup: { x: number; y: number }; release: { x: number; y: number } },
  rect: { x: number; y: number; width: number; height: number; flipped: boolean },
) {
  const scaleX = rect.width / canvas.width;
  const scaleY = rect.height / canvas.height;
  const point = (value: { x: number; y: number }) => ({
    x: rect.x + (rect.flipped ? canvas.width - value.x : value.x) * scaleX,
    y: rect.y + value.y * scaleY,
  });
  return {
    ballSize: { width: ball.width * scaleX, height: ball.height * scaleY },
    pickupOffset: point(ball.pickup),
    releaseOffset: point(ball.release),
  };
}

export async function createPetFetchPlayback(window: BrowserWindow, onInvalidated: () => void, signal: AbortSignal): Promise<FetchPlayback> {
  if (signal.aborted) throw new Error("Fetch playback preparation cancelled.");
  const appearance = getPetFetchBody(window);
  if (!appearance || appearance.assets.metadata.version !== 2) throw new Error("Fetch appearance is unavailable.");
  const fetch = getMotionOutfitBindings(appearance.assets.metadata, appearance.outfitId).fetch;
  const ballUrl = fetch && appearance.assets.ballUrls?.[fetch.ball.file];
  if (!fetch || !ballUrl) throw new Error("Committed appearance has no fetch artwork.");
  const bounds = window.getBounds();
  let disposed = false;
  let invalidated = false;
  let current: { cancel(): void } | null = null;
  const preparation = new AbortController();
  const releaseBlocking = acquirePetFetchBlocking(window);
  const invalidate = () => {
    if (disposed) return;
    dispose();
    if (!invalidated) {
      invalidated = true;
      onInvalidated();
    }
  };
  const unobserve = observePetFetchChanges(window, invalidate);
  const contents = window.webContents;
  window.on("hide", invalidate);
  window.on("closed", invalidate);
  window.on("resize", invalidate);
  contents.on("did-start-loading", invalidate);
  contents.on("render-process-gone", invalidate);
  const abort = () => dispose();
  signal.addEventListener("abort", abort, { once: true });
  function dispose() {
    if (disposed) return;
    disposed = true;
    preparation.abort();
    current?.cancel();
    current = null;
    unobserve();
    window.off("hide", invalidate);
    window.off("closed", invalidate);
    window.off("resize", invalidate);
    contents.off("did-start-loading", invalidate);
    contents.off("render-process-gone", invalidate);
    signal.removeEventListener("abort", abort);
    releaseBlocking();
  }
  try {
    const rect = await measurePetFetchBody(window, preparation.signal);
    const latest = window.getBounds();
    if (disposed || getPetFetchBody(window) !== appearance || bounds.width !== latest.width || bounds.height !== latest.height) {
      throw new Error("Fetch appearance changed during measurement.");
    }
    const geometry = projectFetchGeometry(appearance.assets.metadata.geometry, fetch.ball, rect);
    return {
      revision: appearance.presentationId,
      ballUrl,
      ...geometry,
      start(stage) {
        if (disposed) return Promise.reject(new Error("Fetch playback is disposed."));
        current?.cancel();
        const id = randomUUID();
        let started = false;
        let settled = false;
        let timer: NodeJS.Timeout | undefined;
        let resolveFinished!: (outcome: "completed" | "cancelled" | "failed") => void;
        const finished = new Promise<"completed" | "cancelled" | "failed">((resolve) => { resolveFinished = resolve; });
        return new Promise((resolve, reject) => {
          const settle = (outcome: "completed" | "cancelled" | "failed") => {
            if (settled) return;
            settled = true;
            if (timer) clearTimeout(timer);
            if (current === operation) current = null;
            resolveFinished(outcome);
            if (!started) reject(new Error(`Fetch ${stage} ${outcome} before presentation.`));
          };
          const operation = {
            cancel() {
              if (settled) return;
              cancelPetFetchBodyStage(window, id);
              settle("cancelled");
            },
          };
          current = operation;
          timer = setTimeout(() => {
            settle("failed");
            cancelPetFetchBodyStage(window, id);
          }, 30_000);
          try {
            startPetFetchBodyStage(window, id, stage, appearance.presentationId, (outcome) => {
              if (settled) return;
              if (outcome === "started") {
                if (started) return;
                started = true;
                if (stage !== "pickup" && stage !== "release" && timer) {
                  clearTimeout(timer);
                  timer = undefined;
                }
                resolve({ finished, cancel: operation.cancel });
              } else {
                settle(outcome);
              }
            });
          } catch (error) {
            settle("failed");
            reject(error);
          }
        });
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
