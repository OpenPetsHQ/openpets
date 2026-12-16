import { ipcRenderer } from "electron";
import { escapeHtml } from "../pets/pet-chat-markdown.js";
import { installDefaultPetSession } from "./pet-session/session-overlay-view.js";
import { installDefaultPetChat } from "./pet/chat-panel-view.js";
import type { DefaultPetCarrierState } from "./pet/chat-voice-controls.js";
import { installPetBodyBridge } from "./pet/pet-body-bridge.js";
import { installDefaultPetManagerCheckIn, type PetCheckInController } from "./pet/pet-checkin-overlay.js";
import { createPetHitTestController } from "./pet/pet-hit-test-and-drag.js";
import { installLayerShellContextMenu } from "./pet/pet-layer-shell-menu.js";
import {
  installPetMediaAndOverrides,
  type MediaDocumentLike,
  type MediaElementLike,
  type MediaIpcRendererLike,
  type MediaWindowLike,
} from "./pet/pet-media-and-overrides.js";
import { installPetSensesAndBubbles } from "./pet/pet-senses-and-bubbles.js";

let chatRefreshTalkButton = (): void => undefined;
let checkInController: PetCheckInController = {
  updateButton: () => undefined,
  closePanel: () => undefined,
  renderCheckIn: () => undefined,
  onCarrierCollapsed: () => undefined,
};

const bodyBridge = installPetBodyBridge({
  ipcRenderer,
  onStageApplied: () => {
    chatRefreshTalkButton();
    checkInController.updateButton();
  },
});

const hitTestController = createPetHitTestController({
  ipcRenderer,
  bodyCoordinator: bodyBridge.bodyCoordinator,
});

installPetMediaAndOverrides({
  ipcRenderer: ipcRenderer as unknown as MediaIpcRendererLike,
  bodyCoordinator: bodyBridge.bodyCoordinator,
  petContentStage: bodyBridge.petContentStage,
  getSpriteOverrideElement: () => bodyBridge.getSpriteOverrideElement() as unknown as MediaElementLike | null,
  setSpriteOverrideElement: (el) => {
    bodyBridge.setSpriteOverrideElement(el as unknown as HTMLElement | null);
  },
  document: document as unknown as MediaDocumentLike,
  window: window as unknown as MediaWindowLike,
});

const installPetInteractiveRuntime = (): void => {
  const senses = installPetSensesAndBubbles({
    ipcRenderer,
    hitTest: hitTestController,
  });

  const carrierStateRef: { current: DefaultPetCarrierState } = { current: "collapsed" };
  checkInController = installDefaultPetManagerCheckIn({
    ipcRenderer,
    carrierStateRef,
  });

  const chatController = installDefaultPetChat({
    ipcRenderer,
    carrierStateRef,
    getCheckInBridge: () => checkInController,
  });
  chatRefreshTalkButton = chatController.refreshTalkButton;

  installDefaultPetSession({
    ipcRenderer: ipcRenderer as unknown as Parameters<typeof installDefaultPetSession>[0]["ipcRenderer"],
    escapeHtml,
  });

  if (document.documentElement?.dataset?.nativePetDrag === "wayland") {
    installLayerShellContextMenu({
      ipcRenderer,
      setInteractiveHit: hitTestController.setInteractiveHit,
    });
  }

  hitTestController.installDragAndMouseInterop({
    onDragClickSuppress: senses.setSuppressClickUntil,
  });

  hitTestController.setInteractiveHit(false, "ready");
  ipcRenderer.send("openpets:pet-ready");
};

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", installPetInteractiveRuntime, { once: true });
} else {
  installPetInteractiveRuntime();
}
