import type { IpcRenderer } from "electron";
import {
  createPetAlphaHitTester,
  decodeSpriteSheetPixels,
  type PetAlphaHitTestDocument,
  type PetAlphaHitTester,
  type SpriteSheetPixels,
} from "../../pets/pet-alpha-hit-test.js";
import type { PetBodyCoordinator } from "./pet-body-coordinator.js";
import type { PetArtworkView } from "./pet-head-anchor.js";
import type { RubPoint } from "./pet-rub-gesture.js";

const interactivePanelSelector =
  ".openpets-chat-panel, .openpets-compact-composer, .openpets-check-in-panel, .openpets-session-overlay, [data-openpets-companion-launcher], [data-openpets-check-in-button], .openpets-pet-buttons, .bubble, .openpets-context-menu";

const dragVisualThresholdPx = 4;

export interface PetHitTestAndDragOptions {
  readonly ipcRenderer: IpcRenderer;
  readonly bodyCoordinator: PetBodyCoordinator;
}

export interface PetHitTestController {
  isInteractivePanelOrBubble(target: unknown): boolean;
  isOpaquePetSurfaceHit(target: unknown, clientX: number, clientY: number): boolean;
  isDragging(): boolean;
  reportInteractiveHit(interactive: boolean, source: string, force?: boolean): void;
  setInteractiveHit(interactive: boolean, source?: string): void;
  /** The artwork on screen right now, whatever the pet's format. */
  readArtwork(): PetArtworkView | null;
  /** A Classic pet's own sheet; null for Motion pets and until decoded. */
  readClassicSheet(): SpriteSheetPixels | null;
  installDragAndMouseInterop(options: PetMouseInteropHooks): void;
}

export interface PetMouseInteropHooks {
  readonly onDragClickSuppress: (untilMs: number) => void;
  /** Every cursor position over the pet itself with no button held; null once it leaves. */
  readonly onPetStroke: (point: RubPoint | null) => void;
}

export function isInteractivePanelOrBubble(target: unknown): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest(interactivePanelSelector));
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * Manages pixel-accurate sprite alpha hit-testing, Wayland alpha drag-region toggling,
 * probe requests from main, and mouse dragging over the pet window.
 */
export function createPetHitTestController(options: PetHitTestAndDragOptions): PetHitTestController {
  const { ipcRenderer, bodyCoordinator } = options;

  let lastInteractiveHit: boolean | null = null;
  let dragging = false;
  let petAlphaHitTester: PetAlphaHitTester | null = null;

  const getPetAlphaHitTester = (): PetAlphaHitTester => {
    if (!petAlphaHitTester) {
      const alphaDoc = document as unknown as PetAlphaHitTestDocument;
      petAlphaHitTester = createPetAlphaHitTester({
        document: alphaDoc,
        loadSpritePixels: async (url) => {
          if (url.startsWith("data:image/webp;base64,")) {
            const binary = atob(url.slice("data:image/webp;base64,".length));
            const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
            return decodeSpriteSheetPixels(bytes, alphaDoc);
          }
          const bytes: unknown = await ipcRenderer.invoke("openpets:pet-sprite-bytes", url);
          if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
            throw new Error("Sprite bytes unavailable.");
          }
          return decodeSpriteSheetPixels(bytes, alphaDoc);
        },
      });
    }
    return petAlphaHitTester;
  };

  // Wayland native drag (`-webkit-app-region: drag`) starts a window move
  // without consulting this preload, so transparent-pixel hovers must also lift
  // the CSS drag region itself (see pet-window-styles.ts).
  const markAlphaTransparency = (transparent: boolean): void => {
    const root = document.documentElement;
    if (!root) return;
    const next = transparent ? "true" : "false";
    if (root.dataset.petAlphaTransparent !== next) {
      root.dataset.petAlphaTransparent = next;
    }
  };

  const isOpaquePetSurfaceHit = (target: unknown, clientX: number, clientY: number): boolean => {
    if (!(target instanceof Element) || isInteractivePanelOrBubble(target) || !target.closest(".pet-hitbox, .pet-shell")) {
      markAlphaTransparency(false);
      return target instanceof Element && isInteractivePanelOrBubble(target);
    }
    let opaque: boolean;
    try {
      opaque = bodyCoordinator.hitTest(clientX, clientY) ?? getPetAlphaHitTester().isOpaqueAt(clientX, clientY);
    } catch {
      // A hit-test failure must never make the pet ungrabbable.
      opaque = true;
    }
    markAlphaTransparency(!opaque);
    return opaque;
  };

  const reportInteractiveHit = (interactive: boolean, source: string, force = false): void => {
    if (!force && lastInteractiveHit === interactive) return;
    lastInteractiveHit = interactive;
    ipcRenderer.send("openpets:pet-hit-test", interactive, source);
  };

  const setInteractiveHit = (interactive: boolean, source = "mouse"): void => {
    if (lastInteractiveHit === interactive) return;
    reportInteractiveHit(interactive, source);
  };

  /** Returns whether the cursor is over the pet itself rather than a bubble or panel. */
  const updateInteractiveHit = (event: MouseEvent): boolean => {
    const target = document.elementFromPoint(event.clientX, event.clientY);
    const hit = isOpaquePetSurfaceHit(target, event.clientX, event.clientY);
    setInteractiveHit(hit || dragging);
    return hit && !isInteractivePanelOrBubble(target);
  };

  ipcRenderer.on("openpets:pet-probe-hit-test", (_event, point: unknown) => {
    if (
      !isObjectRecord(point)
      || typeof point.clientX !== "number"
      || typeof point.clientY !== "number"
      || !Number.isFinite(point.clientX)
      || !Number.isFinite(point.clientY)
    ) {
      return;
    }
    const clientX = point.clientX;
    const clientY = point.clientY;
    const target = document.elementFromPoint(clientX, clientY);
    reportInteractiveHit(
      isOpaquePetSurfaceHit(target, clientX, clientY) || dragging,
      typeof point.reason === "string" ? point.reason.slice(0, 80) : "probe",
      true,
    );
  });

  const installDragAndMouseInterop = ({
    onDragClickSuppress,
    onPetStroke,
  }: PetMouseInteropHooks): void => {
    lastInteractiveHit = null;
    dragging = false;

    const usesNativePetDrag = (): boolean => document.documentElement?.dataset?.nativePetDrag === "wayland";

    let dragStartPoint: { readonly screenX: number; readonly screenY: number } | null = null;
    let previousDragX: number | null = null;
    let dragVisualActive = false;

    window.addEventListener("blur", () => {
      dragVisualActive = false;
      bodyCoordinator.setDragDirection(null);
    });

    document.addEventListener("mousemove", (event) => {
      const overPet = updateInteractiveHit(event);
      const stroking = overPet && !dragging && event.buttons === 0;
      onPetStroke(stroking ? { x: event.clientX, y: event.clientY } : null);
      if (dragging && previousDragX !== null) {
        if (
          !dragVisualActive
          && dragStartPoint
          && Math.hypot(event.screenX - dragStartPoint.screenX, event.screenY - dragStartPoint.screenY) > dragVisualThresholdPx
        ) {
          dragVisualActive = true;
          const initialDelta = event.screenX - dragStartPoint.screenX;
          bodyCoordinator.setDragDirection(initialDelta < 0 ? "run-left" : "run-right");
        } else if (dragVisualActive) {
          const delta = event.screenX - previousDragX;
          if (delta !== 0) {
            bodyCoordinator.setDragDirection(delta < 0 ? "run-left" : "run-right");
          }
        }
        previousDragX = event.screenX;
      }
      if (dragging && !usesNativePetDrag()) {
        ipcRenderer.send("openpets:pet-drag-move", { screenX: event.screenX, screenY: event.screenY });
      }
    }, { passive: true });

    document.addEventListener("mousedown", (event) => {
      const target = event.target instanceof Element
        ? event.target
        : document.elementFromPoint(event.clientX, event.clientY);
      const interactive = isOpaquePetSurfaceHit(target, event.clientX, event.clientY);
      setInteractiveHit(interactive);
      if (event.button !== 0 || !interactive || !(target instanceof Element)) return;
      if (isInteractivePanelOrBubble(target)) return;
      if (!target.closest(".pet-hitbox, .pet-shell")) return;
      previousDragX = event.screenX;
      dragVisualActive = false;
      if (usesNativePetDrag()) {
        dragging = true;
        dragStartPoint = { screenX: event.screenX, screenY: event.screenY };
        ipcRenderer.send("openpets:pet-drag-start", { screenX: event.screenX, screenY: event.screenY });
        return;
      }
      event.preventDefault();
      dragging = true;
      dragStartPoint = { screenX: event.screenX, screenY: event.screenY };
      setInteractiveHit(true);
      ipcRenderer.send("openpets:pet-drag-start", { screenX: event.screenX, screenY: event.screenY });
    });

    document.addEventListener("mouseup", (event) => {
      if (!dragging) return;
      dragging = false;
      previousDragX = null;
      dragVisualActive = false;
      bodyCoordinator.setDragDirection(null);
      if (
        dragStartPoint
        && Math.hypot(event.screenX - dragStartPoint.screenX, event.screenY - dragStartPoint.screenY) > dragVisualThresholdPx
      ) {
        onDragClickSuppress(Date.now() + 300);
      }
      dragStartPoint = null;
      ipcRenderer.send("openpets:pet-drag-end");
    });

    document.addEventListener("mouseleave", () => {
      markAlphaTransparency(false);
      onPetStroke(null);
      if (!dragging) setInteractiveHit(false);
    }, { passive: true });
  };

  return {
    isInteractivePanelOrBubble,
    isOpaquePetSurfaceHit,
    isDragging: () => dragging,
    reportInteractiveHit,
    setInteractiveHit,
    readArtwork: () => bodyCoordinator.readArtwork() ?? getPetAlphaHitTester().readArtwork(),
    readClassicSheet: () => getPetAlphaHitTester().readBaseSheet(),
    installDragAndMouseInterop,
  };
}
