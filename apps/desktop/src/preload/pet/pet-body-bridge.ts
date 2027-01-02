import type { IpcRenderer } from "electron";
import type { CompanionState } from "@open-pets/plugin-sdk/companion";
import { normalizePetAccessoryChoices } from "@open-pets/pet-format/accessories";
import { getMotionOutfitBindings, type MotionPetMetadata } from "@open-pets/pet-format/motion";
import { assistantDisplayName } from "../../pets/pet-chat-view-state.js";
import {
  createNativePetActivityPlayer,
  type ActivityImageProbe,
  type NativePetActivityPlayerOptions,
} from "./pet-activity-player.js";
import {
  createPetContentStageController,
  type PetContentStageController,
  type PetContentState,
} from "./pet-content-stage.js";
import { createPetModelView, readPetModelFraming } from "../../pet-model/pet-model-view.js";
import { createPetModelPlayer } from "./pet-model-player.js";
import { shouldMirrorClip } from "./pet-facing.js";
import { createPetPlayerRouter } from "./pet-player-router.js";
import {
  createPetMotionPlayer,
  type MotionImageDecoder,
  type MotionPetBodyMetadata,
  type PetMotionPlayerOptions,
} from "./pet-motion-player.js";
import {
  createPetBodyCoordinator,
  type ActivityRequest,
  type PetBodyCoordinator,
  type PetBodyStateSnapshot,
} from "./pet-body-coordinator.js";

const allowedMotionStates = new Set(["idle", "run-left", "run-right"]);
const allowedCodexGazeIndices = new Set(Array.from({ length: 16 }, (_value, index) => index));

interface BrowserImageDecoderGlobal {
  readonly ImageDecoder?: new (init: {
    readonly data: Uint8Array;
    readonly type: string;
    readonly preferAnimation?: boolean;
  }) => MotionImageDecoder;
}

type IncomingPetContentState = PetContentState & {
  readonly reactionState?: string;
  readonly assetName?: string;
  readonly displayName?: string;
};

/** The middle of the screen the pet is on, which is not the first one when there are several. */
function readScreenCenterX(): number {
  const { availLeft = 0, availWidth } = window.screen as Screen & { readonly availLeft?: number };
  return availLeft + availWidth / 2;
}

export interface PetBodyBridgeOptions {
  readonly ipcRenderer: IpcRenderer;
  readonly onStageApplied?: () => void;
  /** Every body state this window accepts, after the body has taken it over. */
  readonly onBodyInput?: (input: PetBodyStateSnapshot["input"]) => void;
}

export interface PetBodyBridge {
  readonly bodyCoordinator: PetBodyCoordinator;
  readonly petContentStage: PetContentStageController;
  getSpriteOverrideElement(): HTMLElement | null;
  setSpriteOverrideElement(element: HTMLElement | null): void;
  updateAssistantHeader(displayName?: unknown, assetName?: unknown): void;
  /** The user clicked the pet himself, not a bubble or panel. */
  petClicked(): void;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIncomingContentState(value: unknown): value is IncomingPetContentState {
  if (!isObjectRecord(value)) return false;
  if (typeof value.documentHtml !== "string" || value.documentHtml.length > 2 * 1024 * 1024) return false;
  if (value.reactionState !== undefined && typeof value.reactionState !== "string") return false;
  return true;
}

function isPetBodyStateSnapshot(value: unknown): value is PetBodyStateSnapshot {
  if (!isObjectRecord(value)) return false;
  return isObjectRecord(value.input) && typeof value.input.epoch === "string";
}

const moods: readonly CompanionState[] = ["idle", "listening", "processing", "speaking", "resting", "focusing"];

/** The mood that decides what a 3D pet puts on by itself. */
function moodOf(input: PetBodyStateSnapshot["input"]): CompanionState {
  const mood = moods.find((candidate) => candidate === input.semanticState);
  if (mood) return mood;
  if (input.context === "idle") return "idle";
  return input.context === "waiting" ? "listening" : "processing";
}

function runOnDocumentReady(callback: () => void): void {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", callback, { once: true });
  } else {
    callback();
  }
}

/**
 * Installs motion playback, native/motion activities, content stage commits,
 * reaction/gaze dataset sync, and fetch measurement IPC bindings for the pet window.
 */
export function installPetBodyBridge(options: PetBodyBridgeOptions): PetBodyBridge {
  const { ipcRenderer } = options;

  let spriteOverrideElement: HTMLElement | null = null;
  let interactionActivityGeneration: number | null = null;
  let bodyEpoch: string | null = null;

  const petContentStage = createPetContentStageController(
    document as unknown as Parameters<typeof createPetContentStageController>[0],
    {
      onCommit: (payload) => ipcRenderer.send("openpets:pet-content-committed", payload),
      onPinnedHudLayout: (payload) => ipcRenderer.send("openpets:pet-pinned-hud-layout", payload),
      onError: (error) => console.warn("[openpets:pet-content] update failed", String(error)),
    },
  );

  let cursor: { readonly x: number; readonly y: number } | null = null;
  /** Only told when this page's own window is not the one on screen. */
  let place: { readonly x: number; readonly y: number; readonly screenCenterX: number | null } | null = null;
  let isThrown = false;

  const windowPosition = () => place ?? { x: window.screenX, y: window.screenY };
  const bindingsFor = (metadata: MotionPetBodyMetadata, outfitId: string) =>
    getMotionOutfitBindings(metadata as unknown as MotionPetMetadata, outfitId);

  const modelPlayer = createPetModelPlayer({
    document,
    loadBytes: (url) => ipcRenderer.invoke("openpets:pet-sprite-bytes", url),
    createView: ({ canvas, bytes, appearance }) => {
      const { geometry, model } = appearance.assets.metadata;
      if (!model) throw new Error("This pet has no 3D model.");
      return createPetModelView({
        drawing: "live",
        canvas,
        bytes,
        framing: readPetModelFraming(geometry, model.scale),
        accessories: model.accessories ?? [],
      });
    },
    senses: {
      cursor: () => cursor,
      windowPosition,
      isThrown: () => isThrown,
    },
    now: () => performance.now(),
    setTimeout: window.setTimeout.bind(window),
    clearTimeout: window.clearTimeout.bind(window),
    requestFrame: (callback) => window.requestAnimationFrame(callback),
    cancelFrame: (frame) => window.cancelAnimationFrame(frame),
    pixelRatio: () => window.devicePixelRatio,
    onError: (fields) => console.warn("[openpets:3d] playback failed", JSON.stringify(fields)),
    onWillPresent: (appearance) => petContentStage.prepareMotionPresentation(appearance),
    onPresented: (appearance) => petContentStage.motionPresented(appearance),
    onClockworkChanged: (state) => ipcRenderer.send("openpets:pet-clockwork", state),
  });

  const artworkPlayer = createPetMotionPlayer<number>({
    document: document as unknown as PetMotionPlayerOptions["document"],
    loadBytes: (url) => ipcRenderer.invoke("openpets:pet-sprite-bytes", url),
    createDecoder: (init) => {
      const ImageDecoderCtor = (globalThis as unknown as BrowserImageDecoderGlobal).ImageDecoder;
      if (!ImageDecoderCtor) {
        throw new Error("ImageDecoder is unavailable.");
      }
      return new ImageDecoderCtor(init);
    },
    now: () => performance.now(),
    setTimeout: window.setTimeout.bind(window),
    clearTimeout: window.clearTimeout.bind(window),
    onError: (fields) => console.warn("[openpets:motion] playback failed", JSON.stringify(fields)),
    onWillPresent: (appearance) => petContentStage.prepareMotionPresentation(appearance),
    onPresented: (appearance) => petContentStage.motionPresented(appearance),
    shouldMirror: ({ assets: { metadata }, outfitId }, clipId) => shouldMirrorClip({
      metadata,
      bindings: bindingsFor(metadata, outfitId),
      clipId,
      petCenterX: windowPosition().x + window.innerWidth / 2,
      screenCenterX: place?.screenCenterX ?? readScreenCenterX(),
    }),
  });

  const motionPlayer = createPetPlayerRouter(artworkPlayer, modelPlayer);

  const nativeActivityPlayer = createNativePetActivityPlayer<number>({
    document: document as unknown as NativePetActivityPlayerOptions["document"],
    createImage: () => new Image() as unknown as ActivityImageProbe,
    setTimeout: window.setTimeout.bind(window),
    clearTimeout: window.clearTimeout.bind(window),
    now: () => performance.now(),
  });

  const bodyCoordinator = createPetBodyCoordinator({
    player: motionPlayer,
    getBindings: bindingsFor,
    now: () => performance.now(),
    random: Math.random,
    onResult: (result) => ipcRenderer.send("openpets:pet-body-result", result),
    onActivityResult: (result) => {
      if (result.outcome !== "started" && interactionActivityGeneration === result.generation) {
        interactionActivityGeneration = null;
      }
      ipcRenderer.send("openpets:pet-activity-complete", result);
    },
    playExternalActivity: (command, onOutcome) => {
      const generation = typeof command.generation === "number"
        ? command.generation
        : Number(command.generation);
      if (!Number.isSafeInteger(generation)) {
        onOutcome("failed");
        return;
      }
      nativeActivityPlayer.play({
        generation,
        imageUrl: command.imageUrl,
        frameCount: command.frameCount,
        fps: command.fps,
        scale: command.scale,
      }, onOutcome);
    },
    stopExternalActivity: (generation) => {
      if (typeof generation === "number") {
        nativeActivityPlayer.cancel(generation);
      }
    },
    onVisibility: ({ drag, plugin, activity, motion }) => {
      if (spriteOverrideElement) {
        spriteOverrideElement.style.visibility = drag ? "hidden" : "";
      }
      const base = document.querySelector<HTMLElement>(
        motion
          ? ".pet-shell .sprite[data-motion-body]"
          : ".pet-shell .sprite, .pet-shell .installed-card",
      );
      if (base) {
        base.style.visibility = (plugin || activity === "classic") && !drag ? "hidden" : "";
      }
    },
  });

  function updateAssistantHeader(displayName?: unknown, assetName?: unknown): void {
    const header = document.querySelector(".chat-title");
    if (!header) return;
    header.textContent = assistantDisplayName(
      displayName ?? document.documentElement.dataset.petDisplayName,
      assetName ?? document.documentElement.dataset.petAssetName,
    );
  }

  function applyMotionSpeed(): void {
    const speed = Number(document.documentElement.dataset.motionSpeed ?? 1);
    motionPlayer.setSpeed(Number.isFinite(speed) && speed > 0 ? speed : 1);
  }

  function applyAccessories(): void {
    const stored = document.documentElement.dataset.petAccessories;
    modelPlayer.setAccessories(stored ? normalizePetAccessoryChoices(JSON.parse(stored)) ?? {} : {});
  }

  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  bodyCoordinator.setReducedMotion(reducedMotionQuery.matches);

  const reportMotionPreference = (): void => {
    if (bodyEpoch !== null) {
      ipcRenderer.send("openpets:pet-motion-preference", {
        epoch: bodyEpoch,
        reducedMotion: reducedMotionQuery.matches,
      });
    }
  };

  const onMotionPreferenceChange = (): void => {
    bodyCoordinator.setReducedMotion(reducedMotionQuery.matches);
    reportMotionPreference();
  };

  reducedMotionQuery.addEventListener("change", onMotionPreferenceChange);

  const acceptBodySnapshot = (snapshot: PetBodyStateSnapshot): void => {
    modelPlayer.setMood(moodOf(snapshot.input));
    if (!bodyCoordinator.update(snapshot)) return;
    if (snapshot.input.epoch !== bodyEpoch) {
      bodyEpoch = snapshot.input.epoch;
      reportMotionPreference();
    }
    options.onBodyInput?.(snapshot.input);
  };

  ipcRenderer.on("openpets:pet-body-state", (_event, snapshot: unknown) => {
    if (!isPetBodyStateSnapshot(snapshot)) return;
    runOnDocumentReady(() => acceptBodySnapshot(snapshot));
  });

  ipcRenderer.on("openpets:pet-fetch-measure", (_event, request: unknown) => {
    if (!isObjectRecord(request) || typeof request.token !== "string") return;
    const body = document.querySelector(".sprite[data-motion-body]");
    if (!body) return;
    const rect = body.getBoundingClientRect();
    ipcRenderer.send("openpets:pet-fetch-measured", {
      token: request.token,
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      flipped: document.documentElement.dataset.flipX === "true",
    });
  });

  const readPoint = (point: unknown): { readonly x: number; readonly y: number } | null =>
    isObjectRecord(point) && typeof point.x === "number" && typeof point.y === "number" ? { x: point.x, y: point.y } : null;

  ipcRenderer.on("openpets:pet-cursor", (_event, point: unknown) => {
    cursor = readPoint(point);
  });

  ipcRenderer.on("openpets:pet-place", (_event, point: unknown) => {
    const position = readPoint(point);
    const screenCenterX = isObjectRecord(point) && typeof point.screenCenterX === "number" ? point.screenCenterX : null;
    place = position && { ...position, screenCenterX };
  });

  ipcRenderer.on("openpets:pet-thrown", (_event, value: unknown) => {
    isThrown = value === true;
  });

  ipcRenderer.on("openpets:pet-clockwork-command", (_event, command: unknown) => {
    if (command === "wind-up" || command === "wind-down") modelPlayer.commandClockwork(command);
  });

  const installMotionPlayer = (): void => {
    applyMotionSpeed();
    applyAccessories();
    petContentStage.syncCurrentStage();
    bodyCoordinator.setFlipped(document.documentElement.dataset.flipX === "true");
    bodyCoordinator.setMotionState(document.documentElement.dataset.motionState);
    bodyCoordinator.refresh();
    ipcRenderer.send("openpets:pet-body-ready");
  };

  window.addEventListener("beforeunload", () => {
    reducedMotionQuery.removeEventListener("change", onMotionPreferenceChange);
    bodyCoordinator.dispose();
    nativeActivityPlayer.dispose();
    petContentStage.dispose();
  }, { once: true });

  runOnDocumentReady(installMotionPlayer);

  ipcRenderer.on("openpets:pet-activity", (_event, payload: unknown) => {
    if (!isObjectRecord(payload)) return;
    if (payload.kind === "play" && typeof payload.generation === "number" && Number.isSafeInteger(payload.generation)) {
      if (interactionActivityGeneration === null || payload.generation > interactionActivityGeneration) {
        interactionActivityGeneration = payload.generation;
      }
      bodyCoordinator.startActivity(payload as unknown as ActivityRequest);
    } else if (payload.kind === "cancel" && typeof payload.generation === "number" && Number.isSafeInteger(payload.generation)) {
      if (interactionActivityGeneration === payload.generation) {
        interactionActivityGeneration = null;
      }
      bodyCoordinator.cancelActivity(payload.generation);
    } else if (payload.kind === "variation") {
      bodyCoordinator.offerVariation();
    }
  });

  for (const eventName of ["mousedown", "contextmenu"] as const) {
    document.addEventListener(eventName, () => {
      if (interactionActivityGeneration !== null) {
        bodyCoordinator.cancelActivity(interactionActivityGeneration);
      }
      ipcRenderer.send("openpets:pet-activity-interaction");
    }, true);
  }

  ipcRenderer.on("openpets:pet-motion", (_event, state: unknown, strollPasses: unknown) => {
    if (typeof state !== "string" || !allowedMotionStates.has(state)) {
      return;
    }
    runOnDocumentReady(() => {
      document.documentElement.dataset.motionState = state;
      bodyCoordinator.setMotionState(state, strollPasses);
    });
  });

  ipcRenderer.on("openpets:pet-reaction-state", (_event, state: unknown) => {
    if (typeof state !== "string" || state.length === 0) {
      return;
    }
    runOnDocumentReady(() => {
      document.documentElement.dataset.reactionState = state;
    });
  });

  ipcRenderer.on("openpets:pet-gaze", (_event, payload: unknown) => {
    if (!isObjectRecord(payload) || !Object.hasOwn(payload, "index")) {
      return;
    }
    const index = payload.index;
    if (index !== null && (typeof index !== "number" || !Number.isInteger(index) || !allowedCodexGazeIndices.has(index))) {
      return;
    }
    runOnDocumentReady(() => {
      document.documentElement.dataset.codexGazeIndex = index === null ? "neutral" : String(index);
    });
  });

  ipcRenderer.on("openpets:pet-content-state", (_event, state: unknown) => {
    if (!isIncomingContentState(state)) {
      return;
    }
    runOnDocumentReady(() => {
      petContentStage.replaceStage(state, () => {
        if (typeof state.assetName === "string") {
          document.documentElement.dataset.petAssetName = state.assetName;
        }
        if (typeof state.displayName === "string") {
          document.documentElement.dataset.petDisplayName = state.displayName;
          updateAssistantHeader(state.displayName, state.assetName);
        }
        if (typeof state.reactionState === "string") {
          document.documentElement.dataset.reactionState = state.reactionState;
        }
        if (spriteOverrideElement) {
          const shell = document.querySelector(".pet-shell");
          if (shell && !shell.contains(spriteOverrideElement)) {
            const base = shell.querySelector<HTMLElement>(".sprite, .installed-card");
            if (base) base.style.visibility = "hidden";
            shell.appendChild(spriteOverrideElement);
          }
        }
        nativeActivityPlayer.refreshStage();
        applyMotionSpeed();
        applyAccessories();
        bodyCoordinator.setFlipped(document.documentElement.dataset.flipX === "true");
        bodyCoordinator.refresh();
        options.onStageApplied?.();
      });
    });
  });

  return {
    bodyCoordinator,
    petContentStage,
    getSpriteOverrideElement: () => spriteOverrideElement,
    setSpriteOverrideElement: (element) => {
      spriteOverrideElement = element;
    },
    updateAssistantHeader,
    petClicked: () => modelPlayer.clicked(),
  };
}
