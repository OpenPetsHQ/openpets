import type { IpcRenderer } from "electron";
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
import {
  createPetMotionPlayer,
  type MotionImageDecoder,
  type PetMotionPlayerOptions,
} from "./pet-motion-player.js";
import {
  createPetBodyCoordinator,
  type ActivityRequest,
  type PetBodyCoordinator,
  type PetBodyStateSnapshot,
} from "./pet-body-coordinator.js";

const allowedMotionStates = new Set(["idle", "run-left", "run-right"]);
const allowedReactionStates = new Set([
  "idle",
  "running-right",
  "running-left",
  "waving",
  "jumping",
  "failed",
  "waiting",
  "running",
  "review",
]);
const allowedCodexGazeIndices = new Set(Array.from({ length: 16 }, (_value, index) => index));

interface BrowserImageDecoderGlobal {
  readonly ImageDecoder?: new (init: {
    readonly data: Uint8Array;
    readonly type: string;
    readonly preferAnimation?: boolean;
  }) => MotionImageDecoder;
}

type IncomingPetContentState = PetContentState & {
  readonly bodyHtml: string;
  readonly reactionState: string;
  readonly assetName?: string;
  readonly displayName?: string;
};

export interface PetBodyBridgeOptions {
  readonly ipcRenderer: IpcRenderer;
  readonly onStageApplied?: () => void;
}

export interface PetBodyBridge {
  readonly bodyCoordinator: PetBodyCoordinator;
  readonly petContentStage: PetContentStageController;
  getSpriteOverrideElement(): HTMLElement | null;
  setSpriteOverrideElement(element: HTMLElement | null): void;
  updateAssistantHeader(displayName?: unknown, assetName?: unknown): void;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIncomingContentState(value: unknown): value is IncomingPetContentState {
  if (!isObjectRecord(value)) return false;
  if (typeof value.bodyHtml !== "string" || value.bodyHtml.length > 64 * 1024) return false;
  if (typeof value.documentHtml !== "string" || value.documentHtml.length > 2 * 1024 * 1024) return false;
  if (typeof value.reactionState !== "string" || !allowedReactionStates.has(value.reactionState)) return false;
  return true;
}

function isPetBodyStateSnapshot(value: unknown): value is PetBodyStateSnapshot {
  if (!isObjectRecord(value)) return false;
  return isObjectRecord(value.input) && typeof value.input.epoch === "string";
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

  const motionPlayer = createPetMotionPlayer<number>({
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
  });

  const nativeActivityPlayer = createNativePetActivityPlayer<number>({
    document: document as unknown as NativePetActivityPlayerOptions["document"],
    createImage: () => new Image() as unknown as ActivityImageProbe,
    setTimeout: window.setTimeout.bind(window),
    clearTimeout: window.clearTimeout.bind(window),
    now: () => performance.now(),
  });

  const bodyCoordinator = createPetBodyCoordinator({
    player: motionPlayer,
    getBindings: (metadata, outfitId) => getMotionOutfitBindings(metadata as unknown as MotionPetMetadata, outfitId),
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
    if (!bodyCoordinator.update(snapshot)) return;
    if (snapshot.input.epoch !== bodyEpoch) {
      bodyEpoch = snapshot.input.epoch;
      reportMotionPreference();
    }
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

  const installMotionPlayer = (): void => {
    applyMotionSpeed();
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

  ipcRenderer.on("openpets:pet-motion", (_event, state: unknown) => {
    if (typeof state !== "string" || !allowedMotionStates.has(state)) {
      return;
    }
    runOnDocumentReady(() => {
      document.documentElement.dataset.motionState = state;
      bodyCoordinator.setMotionState(state);
    });
  });

  ipcRenderer.on("openpets:pet-reaction-state", (_event, state: unknown) => {
    if (typeof state !== "string" || !allowedReactionStates.has(state)) {
      return;
    }
    runOnDocumentReady(() => {
      document.documentElement.dataset.reactionState = state;
    });
  });

  ipcRenderer.on("openpets:pet-gaze", (_event, payload: unknown) => {
    if (
      !isObjectRecord(payload)
      || Object.keys(payload).length !== 1
      || !Object.hasOwn(payload, "index")
    ) {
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
        document.documentElement.dataset.reactionState = state.reactionState;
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
  };
}
