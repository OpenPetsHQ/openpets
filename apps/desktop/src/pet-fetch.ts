import { randomUUID } from "node:crypto";
import { screen, type BrowserWindow } from "electron";
import { getMotionOutfitBindings } from "@open-pets/pet-format/motion";
import { getAppStateSnapshot, getCompanionSnapshot } from "./app-state.js";
import { getCompanionCarrier } from "./companion-carriers.js";
import { getEffectiveConfinementBounds } from "./confinement-manager.js";
import { t } from "./i18n/index.js";
import { info, warn } from "./logger.js";
import { motionAcquirePlay, motionMovePlay, motionReleasePlay, type PlayOwner } from "./pet-motion-engine.js";
import { createFetchBallWindow } from "./pet-fetch-ball-window.js";
import { createPetFetchPlayback, type FetchPlayback } from "./pet-fetch-playback.js";
import { clampWindow, createFetchSession, intersectFetchArea, type FetchBall } from "./pet-fetch-session.js";
import { getPetFetchBody } from "./pet-window.js";
import { clearPetWindowEffect } from "./pet-window-effect.js";
import { emitPluginEvent } from "./plugin-events-source.js";
import { getFullscreenStatus, subscribeFullscreenStatus } from "./window-tracker.js";

interface Game {
  readonly petId: string;
  readonly companionId: string;
  readonly owner: PlayOwner;
  readonly window: BrowserWindow;
  readonly abort: AbortController;
  ended: boolean;
  playback?: FetchPlayback;
  ball?: FetchBall;
  session?: ReturnType<typeof createFetchSession>;
  unsubscribe?: () => void;
}

let current: Game | undefined;
let generation = 0;

function target(petId: string, companionId?: string): { companionId: string; window: BrowserWindow } | undefined {
  const state = getAppStateSnapshot();
  const companion = getCompanionSnapshot().companions.find((item) => item.petId === petId && (companionId === undefined || item.id === companionId));
  if (!companion?.visible || !state.pets.installed.some((pet) => pet.id === petId && !pet.broken)) return undefined;
  const window = getCompanionCarrier(companion.id)?.getDefaultPetWindowForPlugins();
  if (!window || window.isDestroyed() || !window.isVisible()) return undefined;
  return { companionId: companion.id, window };
}

function supports(window: BrowserWindow): boolean {
  const appearance = getPetFetchBody(window);
  if (!appearance || appearance.assets.metadata.version !== 2) return false;
  const fetch = getMotionOutfitBindings(appearance.assets.metadata, appearance.outfitId).fetch;
  return Boolean(fetch && appearance.assets.ballUrls?.[fetch.ball.file]);
}

export function getPetFetchMenuState(petId: string): { supported: boolean; active: boolean; blockedReason?: string } {
  const active = current?.petId === petId && !current.ended;
  const resolved = target(petId);
  const supported = Boolean(resolved && supports(resolved.window));
  return {
    supported,
    active,
    ...(supported && getFullscreenStatus() === "fullscreen" ? { blockedReason: "fullscreen" } : {}),
  };
}

function endGame(game: Game, reason: string): void {
  if (game.ended) return;
  game.ended = true;
  game.abort.abort();
  if (current === game) current = undefined;
  game.unsubscribe?.();
  game.unsubscribe = undefined;
  if (game.session) {
    game.session.end(reason);
  } else {
    game.playback?.dispose();
    game.ball?.dispose();
    motionReleasePlay(game.companionId, game.owner);
  }
  info("pet.window", "fetch ended", { petId: game.petId, reason });
}

export async function startFetchForCompanion(companionId: string, window: BrowserWindow): Promise<boolean> {
  const record = getCompanionSnapshot().companions.find((item) => item.id === companionId);
  if (!record || target(record.petId, companionId)?.window !== window || !supports(window)
    || getFullscreenStatus() === "fullscreen") return false;
  if (current?.window === window && current.companionId === companionId && !current.ended) {
    return current.session !== undefined;
  }
  try {
    await startPetFetch(record.petId, companionId);
    return true;
  } catch {
    // startPetFetch logs the failure and handles its own player feedback.
    return false;
  }
}

export async function startPetFetch(petId: string, companionId?: string): Promise<void> {
  const resolved = target(petId, companionId);
  if (!resolved || !supports(resolved.window)) throw new Error("Fetch is unavailable for this companion.");
  if (getFullscreenStatus() === "fullscreen") throw new Error("Fetch is unavailable while a fullscreen app is active.");
  const originBounds = resolved.window.getBounds();
  const display = screen.getDisplayNearestPoint({
    x: Math.round(originBounds.x + originBounds.width / 2),
    y: Math.round(originBounds.y + originBounds.height / 2),
  });
  const workArea = { ...display.workArea };
  const confinement = getEffectiveConfinementBounds(petId);
  const capturedConfinement = confinement ? { ...confinement } : null;
  if (current) endGame(current, "replaced");
  const owner = { sessionId: randomUUID(), generation: ++generation };
  const game: Game = { petId, companionId: resolved.companionId, window: resolved.window, owner, abort: new AbortController(), ended: false };
  current = game;
  const accessor = () => {
    const latest = target(petId, game.companionId);
    return latest?.companionId === game.companionId && latest.window === game.window ? game.window : null;
  };
  if (!motionAcquirePlay(game.companionId, accessor, owner, (reason) => endGame(game, reason))) {
    endGame(game, "movement unavailable");
    tellFetchUnavailable(game.companionId);
    throw new Error("Companion movement is unavailable.");
  }
  try {
    clearPetWindowEffect(game.window);
    game.unsubscribe = subscribeFullscreenStatus((status) => {
      if (status === "fullscreen") endGame(game, "fullscreen");
    });
    if (game.ended) throw new Error("Fetch was cancelled.");
    const playback = await createPetFetchPlayback(game.window, () => endGame(game, "appearance invalidated"), game.abort.signal);
    if (game.ended) { playback.dispose(); throw new Error("Fetch was cancelled."); }
    game.playback = playback;
    const windowSize = { width: originBounds.width, height: originBounds.height };
    const area = intersectFetchArea(workArea, capturedConfinement, windowSize, playback.ballSize);
    const startPoint = { x: originBounds.x, y: originBounds.y };
    // A pet resting near a screen edge first steps into the play area.
    const origin = clampWindow(startPoint, area, windowSize);
    if (Math.hypot(startPoint.x - origin.x, startPoint.y - origin.y) > 2) {
      await motionMovePlay(game.companionId, owner, origin, { durationMs: 300, easing: "linear" });
      if (game.ended) throw new Error("Fetch was cancelled.");
      const [x, y] = game.window.getPosition();
      if (Math.hypot(x - origin.x, y - origin.y) > 2) {
        throw new Error("The companion could not step into the fetch play area.");
      }
    }
    let session: ReturnType<typeof createFetchSession> | undefined;
    const ball = await createFetchBallWindow({
      imageUrl: playback.ballUrl,
      size: playback.ballSize,
      beginDrag: () => session?.beginDrag(),
      endDrag: () => session?.endDrag(),
      cancelDrag: () => session?.cancelDrag(),
      onLost: () => endGame(game, "ball window lost"),
      signal: game.abort.signal,
    });
    if (game.ended) { ball.dispose(); throw new Error("Fetch was cancelled."); }
    game.ball = ball;
    session = createFetchSession({
      playback, ball,
      origin,
      windowSize,
      position: () => { const [x, y] = game.window.getPosition(); return { x, y }; },
      cursor: () => screen.getCursorScreenPoint(),
      area,
      move: (point, durationMs) => motionMovePlay(game.companionId, owner, point, { durationMs, easing: "linear" }),
      release: () => motionReleasePlay(game.companionId, owner),
      onEnd: (reason) => endGame(game, reason),
      onStage: (stage, result) => info("pet.window", "fetch stage", { sessionId: owner.sessionId, companionId: game.companionId, windowId: game.window.id, stage, result }),
      onRoundComplete: () => {
        info("pet.window", "fetch round completed", {
          sessionId: owner.sessionId,
          companionId: game.companionId,
          windowId: game.window.id,
        });
        emitPluginEvent("pet:fetchCompleted", { companionId: game.companionId });
      },
    });
    game.session = session;
    info("pet.window", "fetch started", { petId, companionId: game.companionId, revision: playback.revision });
  } catch (error) {
    const cancelled = game.ended;
    endGame(game, "start failed");
    warn("pet.window", "fetch start failed", { petId, cancelled, error: String(error) });
    if (!cancelled) tellFetchUnavailable(game.companionId);
    throw error;
  }
}

/** Explain a failed start on the pet itself; the user asked for this game. */
function tellFetchUnavailable(companionId: string): void {
  // Best effort: a failed message must never replace the start error itself.
  try {
    const carrier = getCompanionCarrier(companionId);
    if (!carrier) return;
    const result = carrier.applyExternalPetSay(t("pet.fetch.cantStart"));
    if (!result.shown) info("pet.window", "fetch failure message not shown", { companionId, reason: result.reason });
  } catch (error) {
    warn("pet.window", "fetch failure message failed", { companionId, error: String(error) });
  }
}

export function endPetFetch(petId: string): void {
  if (current?.petId === petId) endGame(current, "user ended");
}

export function shutdownPetFetch(): void {
  if (current) endGame(current, "shutdown");
}
