import { locatePetHead, type PetArtworkView } from "./pet-head-anchor.js";
import { createHeadLine, type HeadLine } from "./pet-head-line.js";

export interface PetOverlayPlacementOptions {
  readonly readArtwork: () => PetArtworkView | null;
  /** Distance from the bottom of the window to the overlay, whenever it changes. */
  readonly onBottomChange: (bottom: number) => void;
}

export interface PetOverlayPlacement {
  /** The stage was replaced: a bubble may have appeared, changed, or gone. */
  refresh(): void;
  dispose(): void;
}

/** What sits above the pet. Only one of these shows at a time. */
interface PetOverlay {
  readonly element: HTMLElement;
  /** Text to read may ride on a jumping pet; something being typed in must hold still. */
  readonly ridesJumps: boolean;
  /** The chat panels get shorter instead when there is little room above the pet. */
  readonly mayCoverEars: boolean;
}

const bubbleTiming = { followMs: 80, settleMs: 900 } as const;
/** Longer than any jump, so the chat only moves when the pet lies down or gets up. */
const chatTiming = { followMs: 240, settleMs: 2_500 } as const;
/** Room for the overlay's tail plus a little air above the ears. */
const headGapPx = 14;
const windowTopMarginPx = 4;
/** An overlay too tall for the room above the pet may cover its ears, never its face. */
const maxCoveredShareOfPet = 0.2;

function findOverlay(): PetOverlay | null {
  const { chatExpanded, checkInExpanded, compactComposerOpen } = document.documentElement.dataset;
  const find = (selector: string): HTMLElement | null => document.querySelector<HTMLElement>(selector);

  if (chatExpanded === "true" || checkInExpanded === "true") {
    const element = find(chatExpanded === "true" ? ".openpets-chat-panel" : ".openpets-check-in-panel");
    return element && { element, ridesJumps: false, mayCoverEars: false };
  }
  if (compactComposerOpen === "true") {
    const element = find(".openpets-compact-composer");
    return element && { element, ridesJumps: false, mayCoverEars: true };
  }
  const element = find(".stage .bubble:not(.is-pinned)");
  return element && { element, ridesJumps: true, mayCoverEars: true };
}

/**
 * Keeps the speech bubble and the chat surfaces right above the head the pet
 * is showing. Artwork frames carry a different amount of empty space above
 * every pet and pose, so the frame alone cannot tell where the head is. Until
 * the artwork can be read, the stylesheet's own position applies.
 */
export function createPetOverlayPlacement(options: PetOverlayPlacementOptions): PetOverlayPlacement {
  const root = document.documentElement;
  let headLine: { readonly line: HeadLine; readonly ridesJumps: boolean } | null = null;
  let timer: number | null = null;
  let currentBottom: number | null = null;

  function stopTimer(): void {
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
  }

  function place(overlay: PetOverlay): void {
    const artwork = options.readArtwork();
    const head = artwork && locatePetHead(artwork);
    if (!head) return;

    if (!headLine || headLine.ridesJumps !== overlay.ridesJumps) {
      const { ridesJumps } = overlay;
      const { settleMs } = ridesJumps ? bubbleTiming : chatTiming;
      headLine = { line: createHeadLine({ pushedByJumps: ridesJumps, settleMs }), ridesJumps };
    }
    const restingOn = headLine.line.follow({
      headHeight: window.innerHeight - head.top,
      petHeight: head.height,
      atMs: performance.now(),
    });
    const aboveHead = restingOn + headGapPx;
    const bottom = Math.round(overlay.mayCoverEars ? keepInWindow(overlay.element, aboveHead, head.height) : aboveHead);
    if (bottom === currentBottom) return;

    currentBottom = bottom;
    root.style.setProperty("--pet-overlay-line", `${bottom}px`);
    options.onBottomChange(bottom);
  }

  function keepInWindow(element: HTMLElement, aboveHead: number, petHeight: number): number {
    const highestInWindow = window.innerHeight - windowTopMarginPx - element.getBoundingClientRect().height;
    const lowestOverEars = aboveHead - petHeight * maxCoveredShareOfPet;
    return Math.max(lowestOverEars, Math.min(aboveHead, highestInWindow));
  }

  function refresh(): void {
    stopTimer();
    const overlay = findOverlay();
    if (!overlay) {
      headLine = null;
      return;
    }
    place(overlay);
    const { followMs } = overlay.ridesJumps ? bubbleTiming : chatTiming;
    timer = window.setTimeout(refresh, followMs);
  }

  const chatStateObserver = new MutationObserver(refresh);
  chatStateObserver.observe(root, {
    attributeFilter: ["data-chat-expanded", "data-check-in-expanded", "data-compact-composer-open"],
  });

  return {
    refresh,
    dispose() {
      stopTimer();
      chatStateObserver.disconnect();
    },
  };
}
