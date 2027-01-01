import type { IpcRenderer } from "electron";
import type { PetHitTestController } from "./pet-hit-test-and-drag.js";

const maxDropTextBytes = 256 * 1024;
const maxDropFileBytes = 5 * 1024 * 1024;
const hoverThrottleMs = 2000;

export interface PetSensesController {
  setSuppressClickUntil(untilMs: number): void;
}

function collectBubbleInputValues(bubble: Element): Record<string, string | number> {
  const values: Record<string, string | number> = {};
  const controls = bubble.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(".bubble-input-control");
  for (const control of controls) {
    const id = control.dataset.inputId;
    if (!id) continue;
    values[id] = control.type === "number" ? Number(control.value) : String(control.value);
  }
  return values;
}

/**
 * Installs click/double-click/hover/drop pet senses and plugin speech-bubble
 * action/submit/dismiss handlers.
 */
export function installPetSensesAndBubbles(options: {
  readonly ipcRenderer: IpcRenderer;
  readonly hitTest: PetHitTestController;
  readonly onPetClicked: () => void;
}): PetSensesController {
  const { ipcRenderer, hitTest, onPetClicked } = options;

  let lastHoverSentAt = 0;
  let suppressClickUntil = 0;

  const sendPetEvent = (name: string, payload?: Record<string, unknown>): void => {
    ipcRenderer.send("openpets:pet-event", name, payload ?? {});
  };

  const handleBubbleInteraction = (event: MouseEvent): boolean => {
    const target = event.target;
    if (!(target instanceof Element)) return false;
    const actionButton = target.closest<HTMLElement>("[data-bubble-action]");
    if (actionButton) {
      event.preventDefault();
      event.stopPropagation();
      ipcRenderer.send("openpets:bubble-action", actionButton.dataset.bubbleToken, actionButton.dataset.bubbleAction);
      return true;
    }
    const submitButton = target.closest<HTMLElement>("[data-bubble-submit]");
    if (submitButton) {
      event.preventDefault();
      event.stopPropagation();
      const bubble = submitButton.closest(".bubble");
      const required = bubble?.querySelectorAll<HTMLSelectElement>("select.bubble-input-control[required]");
      if (required && Array.from(required).some((control) => !control.value)) return true;
      ipcRenderer.send(
        "openpets:bubble-submit",
        submitButton.dataset.bubbleSubmit,
        bubble ? collectBubbleInputValues(bubble) : {},
      );
      return true;
    }
    if (target.closest(".bubble-input-control")) return true;
    return false;
  };

  const dismissBubble = (event: MouseEvent): void => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;

    const target = event.target;
    if (!(target instanceof Element)) return;

    const bubble = target.closest<HTMLElement>(".bubble");
    if (!bubble) return;

    const dismissToken = bubble.dataset.dismissToken;
    if (!dismissToken) return;

    event.preventDefault();
    event.stopPropagation();

    bubble.remove();

    const newTarget = document.elementFromPoint(event.clientX, event.clientY);
    hitTest.reportInteractiveHit(
      hitTest.isOpaquePetSurfaceHit(newTarget, event.clientX, event.clientY) || hitTest.isDragging(),
      "bubble-dismiss",
      true,
    );

    ipcRenderer.send("openpets:bubble-dismissed", dismissToken);
  };

  document.addEventListener("click", (event) => {
    if (handleBubbleInteraction(event)) return;
    dismissBubble(event);
  });

  document.addEventListener("change", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement) || !target.matches(".bubble-input-control[required]")) return;
    const button = target.closest(".bubble-input")?.querySelector<HTMLButtonElement>("[data-bubble-submit]");
    if (button) button.disabled = !target.value;
  });

  document.addEventListener("click", (event) => {
    if (event.button !== 0) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (hitTest.isInteractivePanelOrBubble(target)) return;
    if (!target.closest(".pet-hitbox, .pet-shell")) return;
    if (Date.now() < suppressClickUntil) return;
    onPetClicked();
    sendPetEvent("pet:clicked", {});
  });

  document.addEventListener("dblclick", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (hitTest.isInteractivePanelOrBubble(target)) return;
    if (!target.closest(".pet-hitbox, .pet-shell")) return;
    sendPetEvent("pet:doubleClicked", {});
  });

  document.addEventListener("mouseover", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (hitTest.isInteractivePanelOrBubble(target)) return;
    if (!target.closest(".pet-hitbox, .pet-shell")) return;
    const now = Date.now();
    if (now - lastHoverSentAt < hoverThrottleMs) return;
    lastHoverSentAt = now;
    sendPetEvent("pet:hover", {});
  }, { passive: true });

  document.addEventListener("dragover", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (hitTest.isInteractivePanelOrBubble(target)) return;
    if (target.closest(".pet-hitbox, .pet-shell")) event.preventDefault();
  });

  document.addEventListener("drop", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (hitTest.isInteractivePanelOrBubble(target)) return;
    if (!target.closest(".pet-hitbox, .pet-shell")) return;
    event.preventDefault();
    const transfer = event.dataTransfer;
    if (!transfer) return;
    const files = [...(transfer.files || [])].slice(0, 4);
    if (files.length > 0) {
      Promise.all(files.map(async (file) => ({
        name: String(file.name).slice(0, 200),
        sizeBytes: file.size,
        text: file.size <= maxDropFileBytes ? await file.text().catch(() => "") : "",
        truncated: file.size > maxDropFileBytes,
      })))
        .then((read) => sendPetEvent("pet:drop", { kind: "files", droppedFiles: read }))
        .catch(() => undefined);
      return;
    }
    const text = String(transfer.getData("text/plain") || "").slice(0, maxDropTextBytes);
    if (text) sendPetEvent("pet:drop", { kind: "text", text });
  });

  return {
    setSuppressClickUntil: (untilMs) => {
      suppressClickUntil = untilMs;
    },
  };
}
