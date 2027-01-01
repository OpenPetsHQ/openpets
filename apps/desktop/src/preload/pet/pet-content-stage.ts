import { calculateMotionLayout, motionLayoutCssVariables, type MotionLayoutInput } from "../../pets/pet-motion-layout.js";

export interface PetContentState {
  readonly documentHtml: string;
  readonly contentCommitToken?: string;
  readonly motionSnapshotId?: string | null;
  readonly motionPresentationId?: string | null;
  readonly motionOutfitId?: string | null;
  readonly reactionState?: string;
  readonly pauseAnimations?: boolean;
  readonly hasActiveBubble?: boolean;
  readonly bubbleDismissToken?: string;
  readonly isDefaultPet?: boolean;
  readonly assistantDisplayName?: string | null;
  readonly assistantAssetName?: string | null;
  readonly onPetTalkButtonVisible?: boolean;
}

export interface PetContentCommitPayload {
  readonly token: string;
  readonly presentationId: string | null;
  readonly outfitId: string | null;
}

export interface PetPinnedHudLayoutPayload {
  readonly lift: number | null;
  readonly hudHeight: number | null;
}

export interface StageMotionAppearance {
  readonly presentationId: string;
  readonly outfitId: string;
  readonly assets: { readonly snapshotId: string };
}

interface StageStyleDeclaration {
  transform?: string;
  backgroundImage?: string;
  setProperty?(name: string, value: string | null): void;
  removeProperty?(name: string): string | void;
}

interface StageElement {
  readonly classList?: { contains(token: string): boolean };
  readonly style?: StageStyleDeclaration;
  textContent: string | null;
  getAttribute?(name: string): string | null;
  setAttribute?(name: string, value: string): void;
  hasAttribute?(name: string): boolean;
  matches?(selector: string): boolean;
  closest?(selector: string): StageElement | null;
  querySelector(selector: string): StageElement | null;
  getBoundingClientRect?(): { readonly height: number };
  replaceWith?(...nodes: StageElement[]): void;
}

interface StageParsedDocument {
  readonly documentElement: {
    readonly lang: string;
    readonly dataset: Readonly<Record<string, string | undefined>>;
  };
  readonly head: {
    querySelectorAll(selector: string): Iterable<{ readonly textContent: string | null }>;
  };
  querySelector(selector: string): StageElement | null;
}

interface StageDocument {
  readonly documentElement: {
    lang: string;
    readonly dataset: Record<string, string | undefined>;
    readonly style?: StageStyleDeclaration;
  };
  readonly head: {
    querySelector(selector: string): StageElement | null;
    prepend(node: StageElement): void;
  } | null;
  readonly body: {
    readonly firstChild: unknown;
    insertBefore(node: StageElement, child: unknown): unknown;
  };
  querySelector(selector: string): StageElement | null;
  createElement(tagName: string): StageElement;
  importNode(node: StageElement, deep: boolean): StageElement;
}

interface StageImageProbe {
  src: string;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  decode?: () => Promise<void>;
}

interface StageCssRule {
  readonly selectorText?: string;
  readonly style?: { readonly backgroundImage?: string };
}

interface StageStyleSheet {
  replaceSync(text: string): void;
  readonly cssRules: Iterable<StageCssRule>;
}

interface StageResizeObserver {
  observe(target: StageElement): void;
  disconnect(): void;
}

export interface PetContentStageOptions {
  readonly parseDocument?: (html: string) => StageParsedDocument;
  readonly createImage?: () => StageImageProbe;
  readonly createStyleSheet?: () => StageStyleSheet;
  readonly ResizeObserver?: new (callback: () => void) => StageResizeObserver;
  readonly onCommit?: (payload: PetContentCommitPayload) => void;
  readonly onPinnedHudLayout?: (payload: PetPinnedHudLayoutPayload) => void;
  readonly onError?: (error: unknown) => void;
}

export interface PetContentStageController {
  replaceStage(state: PetContentState, onApplied?: (state: PetContentState) => void): void;
  setScaleOverride(scale: unknown): void;
  syncCurrentStage(): void;
  prepareMotionPresentation(appearance: StageMotionAppearance): boolean;
  motionPresented(appearance: StageMotionAppearance): void;
  dispose(): void;
}

interface BrowserConstructors {
  readonly DOMParser?: new () => { parseFromString(html: string, type: string): StageParsedDocument };
  readonly Image?: new () => StageImageProbe;
  readonly CSSStyleSheet?: new () => StageStyleSheet;
  readonly ResizeObserver?: new (callback: () => void) => StageResizeObserver;
}

interface StageCandidate {
  readonly parsed: StageParsedDocument;
  readonly stage: StageElement;
  readonly state: PetContentState;
  readonly onApplied?: (state: PetContentState) => void;
  readonly generation: number;
}

interface PinnedHudMetrics {
  readonly lift: number;
  readonly hudHeight: number;
}

const bubbleSlots = [".bubble.is-pinned", ".bubble:not(.is-pinned)"] as const;

function bubbleToken(bubble: StageElement | null): string | null {
  return bubble?.getAttribute?.("data-bubble-token") ?? bubble?.getAttribute?.("data-dismiss-token") ?? null;
}

/**
 * A stage replacement recreates every bubble, which would replay its entrance.
 * Bubbles that were already on screen are marked so they stay steady instead.
 */
function markContinuedBubbles(current: StageElement, next: StageElement): void {
  for (const slot of bubbleSlots) {
    const nextBubble = next.querySelector(slot);
    const token = bubbleToken(nextBubble);
    if (token !== null && token === bubbleToken(current.querySelector(slot))) {
      nextBubble?.setAttribute?.("data-bubble-continued", "");
    }
  }
}

/** Commits only a candidate whose artwork is usable, preserving the current presentation until then. */
export function createPetContentStageController(
  document: StageDocument,
  options: PetContentStageOptions = {},
): PetContentStageController {
  const globals = globalThis as unknown as BrowserConstructors;
  const parseDocument = options.parseDocument ?? ((html: string) => {
    if (!globals.DOMParser) throw new Error("DOMParser is unavailable.");
    return new globals.DOMParser().parseFromString(html, "text/html");
  });
  const createImage = options.createImage ?? (() => {
    if (!globals.Image) throw new Error("Image constructor is unavailable.");
    return new globals.Image();
  });
  const createStyleSheet = options.createStyleSheet ?? (() => {
    if (!globals.CSSStyleSheet) throw new Error("CSSStyleSheet constructor is unavailable.");
    return new globals.CSSStyleSheet();
  });
  const ResizeObserverCtor = options.ResizeObserver
    ?? (typeof globals.ResizeObserver === "function" ? globals.ResizeObserver : null);

  let receivedScaleOverride: number | null = null;
  let generation = 0;
  let loadingImage: StageImageProbe | null = null;
  let pendingMotion: StageCandidate | null = null;
  let pendingPresentation: StageCandidate | null = null;
  let visibleMotion: StageMotionAppearance | null = null;
  let pinnedResizeObserver: StageResizeObserver | null = null;
  let lastReportedPinnedLift: number | null | undefined = undefined;
  let lastReportedHudHeight: number | null | undefined = undefined;
  let disposed = false;

  const pinnedHudBottomOffset = 6;
  const pinnedHudGap = 8;
  /** Classic and Motion pets share this ground line. */
  const baseFootBottom = 28;
  const maxMeasuredPinnedLift = 164;

  function computePinnedHudMetrics(stage: StageElement): PinnedHudMetrics | null {
    if (!stage.classList?.contains("has-pinned")) return null;
    const pinned = stage.querySelector(".bubble.is-pinned");
    if (!pinned || typeof pinned.getBoundingClientRect !== "function") return null;
    const rect = pinned.getBoundingClientRect();
    if (!rect || !Number.isFinite(rect.height) || rect.height <= 0) return null;
    const hudHeight = Math.ceil(rect.height);
    const hudTop = pinnedHudBottomOffset + hudHeight;
    return {
      lift: Math.min(maxMeasuredPinnedLift, Math.max(0, hudTop + pinnedHudGap - baseFootBottom)),
      hudHeight,
    };
  }

  function reportPinnedHudLayout(metrics: PinnedHudMetrics | null): void {
    const lift = metrics ? metrics.lift : null;
    const hudHeight = metrics ? metrics.hudHeight : null;
    if (lift === lastReportedPinnedLift && hudHeight === lastReportedHudHeight) return;
    lastReportedPinnedLift = lift;
    lastReportedHudHeight = hudHeight;
    if (typeof options.onPinnedHudLayout === "function") {
      options.onPinnedHudLayout({ lift, hudHeight });
    }
  }

  function disconnectPinnedObserver(): void {
    if (pinnedResizeObserver) {
      pinnedResizeObserver.disconnect();
      pinnedResizeObserver = null;
    }
  }

  function observePinnedHud(stage: StageElement | null): void {
    disconnectPinnedObserver();
    if (disposed || !stage || typeof ResizeObserverCtor !== "function") return;
    const pinned = stage.querySelector(".bubble.is-pinned");
    if (!pinned) return;
    pinnedResizeObserver = new ResizeObserverCtor(() => {
      if (!disposed) applyCurrentLayout();
    });
    pinnedResizeObserver.observe(pinned);
  }

  function syncCurrentStage(): void {
    if (disposed) return;
    applyCurrentLayout();
    observePinnedHud(document.querySelector(".stage"));
  }

  function applyCurrentLayout(): void {
    const sprite = document.querySelector(".sprite, .installed-sprite");
    if (!sprite) return;
    const stage = sprite.closest?.(".stage") ?? null;
    const isMotion = Boolean(sprite.hasAttribute?.("data-motion-body"));
    const measured = stage ? computePinnedHudMetrics(stage) : null;
    const measuredLift = measured ? measured.lift : null;
    const rootStyle = document.documentElement?.style;
    if (measuredLift !== null) {
      stage?.style?.setProperty?.("--pinned-hud-lift", `${measuredLift}px`);
      rootStyle?.setProperty?.("--pinned-hud-lift", `${measuredLift}px`);
    } else {
      stage?.style?.removeProperty?.("--pinned-hud-lift");
      rootStyle?.removeProperty?.("--pinned-hud-lift");
    }
    reportPinnedHudLayout(measured);
    if (isMotion) {
      const rawLayout = sprite.getAttribute?.("data-motion-layout");
      if (!rawLayout) throw new Error("Motion layout metadata is unavailable.");
      const input = JSON.parse(rawLayout) as MotionLayoutInput;
      const layout = calculateMotionLayout({
        ...input,
        requestedScale: receivedScaleOverride ?? input.requestedScale,
        ...(measuredLift !== null ? { hitboxBottomInset: measuredLift } : {}),
      });
      if (!stage?.style?.setProperty) throw new Error("Motion stage is unavailable.");
      for (const [name, value] of Object.entries(motionLayoutCssVariables(layout))) {
        stage.style.setProperty(name, value);
      }
    } else if (receivedScaleOverride !== null && sprite.style) {
      sprite.style.transform = `scale(${receivedScaleOverride})`;
    }
  }

  function setScaleOverride(scale: unknown): void {
    const value = Number(scale);
    if (!Number.isFinite(value) || value < 0.25 || value > 3) return;
    receivedScaleOverride = value;
    applyCurrentLayout();
  }

  function artworkUrl(parsed: StageParsedDocument, sprite: StageElement): string {
    const sheet = createStyleSheet();
    sheet.replaceSync([...parsed.head.querySelectorAll("style")].map((style) => style.textContent ?? "").join("\n"));
    let value = "";
    for (const rule of sheet.cssRules) {
      if (rule.selectorText && sprite.matches?.(rule.selectorText) && rule.style?.backgroundImage) {
        value = rule.style.backgroundImage;
      }
    }
    const match = /^url\((?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^)]*))\)$/.exec(value.trim());
    if (!match) throw new Error("Classic pet artwork URL is unavailable.");
    return (match[1] ?? match[2] ?? match[3] ?? "").replace(/\\(.)/g, "$1");
  }

  function applyDocument(candidate: StageCandidate): void {
    const { parsed, stage, state, onApplied } = candidate;
    const current = document.querySelector(".stage");
    if (current) markContinuedBubbles(current, stage);
    if (current?.replaceWith) current.replaceWith(stage);
    else document.body.insertBefore(stage, document.body.firstChild);

    const styles = [...parsed.head.querySelectorAll("style")].map((style) => style.textContent ?? "").join("\n");
    const head = document.head;
    if (head) {
      let hostStyle = head.querySelector("style[data-openpets-pet-document]");
      if (!hostStyle) {
        hostStyle = head.querySelector("style");
        if (!hostStyle) {
          hostStyle = document.createElement("style");
          head.prepend(hostStyle);
        }
        hostStyle.setAttribute?.("data-openpets-pet-document", "");
      }
      hostStyle.textContent = styles;
    }
    const root = document.documentElement;
    root.lang = parsed.documentElement.lang;
    for (const name of ["petRole", "petDisplayName", "petAssetName", "reactionState", "nativePetDrag", "flipX", "codexSpriteVersion", "paused", "motionSpeed", "petAccessories"]) {
      const value = parsed.documentElement.dataset[name];
      if (value === undefined) delete root.dataset[name];
      else root.dataset[name] = value;
    }
    applyCurrentLayout();
    observePinnedHud(stage);
    onApplied?.(state);
  }

  function commit(candidate: StageCandidate): void {
    if (candidate.state.contentCommitToken) {
      options.onCommit?.({
        token: candidate.state.contentCommitToken,
        presentationId: candidate.state.motionPresentationId ?? null,
        outfitId: candidate.state.motionOutfitId ?? null,
      });
    }
  }

  function cancelLoad(): void {
    if (!loadingImage) return;
    loadingImage.onload = null;
    loadingImage.onerror = null;
    loadingImage.src = "";
    loadingImage = null;
  }

  function matches(state: PetContentState, appearance: StageMotionAppearance | null): boolean {
    return Boolean(
      appearance
      && state.motionSnapshotId === appearance.assets.snapshotId
      && state.motionPresentationId === appearance.presentationId
      && state.motionOutfitId === appearance.outfitId,
    );
  }

  function replaceStage(state: PetContentState, onApplied?: (state: PetContentState) => void): void {
    const token = ++generation;
    cancelLoad();
    pendingMotion = null;
    pendingPresentation = null;
    if (disposed) return;
    try {
      const parsed = parseDocument(state.documentHtml);
      const original = parsed.querySelector(".stage");
      if (!original) throw new Error("Pet document has no stage.");
      const stage = document.importNode(original, true);
      const candidate: StageCandidate = { parsed, stage, state, onApplied, generation: token };
      const motion = stage.querySelector(".pet-shell .sprite[data-motion-body]");
      if (motion) {
        if (
          typeof state.motionSnapshotId !== "string"
          || !state.motionSnapshotId
          || typeof state.motionPresentationId !== "string"
          || !state.motionPresentationId
          || typeof state.motionOutfitId !== "string"
          || !state.motionOutfitId
        ) {
          throw new Error("Motion content has no snapshot identity.");
        }
        if (matches(state, visibleMotion)) {
          applyDocument(candidate);
          commit(candidate);
        } else {
          pendingMotion = candidate;
        }
        return;
      }
      const sprite = stage.querySelector(".pet-shell .installed-sprite, .pet-shell .sprite");
      if (!sprite) throw new Error("Classic pet document has no sprite.");
      const url = artworkUrl(parsed, sprite);
      const image = createImage();
      loadingImage = image;
      image.onload = async () => {
        try {
          if (typeof image.decode === "function") await image.decode();
          if (disposed || token !== generation || loadingImage !== image) return;
          image.onload = null;
          image.onerror = null;
          loadingImage = null;
          applyDocument(candidate);
          visibleMotion = null;
          commit(candidate);
        } catch (error) {
          if (!disposed && token === generation && loadingImage === image) {
            image.onload = null;
            image.onerror = null;
            loadingImage = null;
            options.onError?.(error);
          }
        }
      };
      image.onerror = () => {
        if (disposed || token !== generation) return;
        loadingImage = null;
        options.onError?.(new Error("Classic pet artwork failed to load."));
      };
      image.src = url;
    } catch (error) {
      if (!disposed && token === generation) options.onError?.(error);
    }
  }

  function prepareMotionPresentation(appearance: StageMotionAppearance): boolean {
    if (disposed) return false;
    if (
      visibleMotion
      && appearance.presentationId === visibleMotion.presentationId
      && appearance.outfitId === visibleMotion.outfitId
      && appearance.assets.snapshotId === visibleMotion.assets.snapshotId
    ) {
      return true;
    }
    if (pendingMotion && matches(pendingMotion.state, appearance)) {
      const candidate = pendingMotion;
      pendingMotion = null;
      applyDocument(candidate);
      pendingPresentation = candidate;
      return true;
    }
    // The initial document is already loaded before the first body snapshot.
    const initial = !visibleMotion
      && !pendingMotion
      && Boolean(document.querySelector(".pet-shell .sprite[data-motion-body]"));
    if (initial) {
      applyCurrentLayout();
      observePinnedHud(document.querySelector(".stage"));
    }
    return initial;
  }

  function motionPresented(appearance: StageMotionAppearance): void {
    if (disposed) return;
    visibleMotion = appearance;
    if (
      pendingPresentation
      && matches(pendingPresentation.state, appearance)
      && pendingPresentation.generation === generation
    ) {
      const candidate = pendingPresentation;
      pendingPresentation = null;
      commit(candidate);
    }
  }

  function dispose(): void {
    disposed = true;
    generation += 1;
    cancelLoad();
    disconnectPinnedObserver();
    pendingMotion = null;
    pendingPresentation = null;
  }

  return {
    replaceStage,
    setScaleOverride,
    syncCurrentStage,
    prepareMotionPresentation,
    motionPresented,
    dispose,
  };
}
