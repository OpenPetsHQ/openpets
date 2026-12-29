import {
  calculateChatPanelBottom,
  calculateChatPanelY,
  defaultPetChatPanelLayout,
} from "./default-pet-chat-geometry.js";
import type { MotionLayout } from "./pet-motion-layout.js";

export type PetShapeRectangle = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export type PetInteractiveShapeOptions = {
  readonly windowWidth: number;
  readonly windowHeight: number;
  readonly spriteWidth: number;
  readonly spriteHeight: number;
  readonly scale: number;
  readonly motionLayout?: MotionLayout;
  /** Body height the committed document's overlay CSS was built with, not a live sprite override. */
  readonly motionDocumentBodyHeight?: number;
  readonly hasBubble: boolean;
  readonly hasPinned?: boolean;
  readonly hudScale?: number;
  /** Renderer-measured pinned HUD lift (DIP) overriding the fixed hudScale estimate when available. */
  readonly measuredPinnedLift?: number;
  /** Renderer-measured pinned HUD height (DIP) for the Linux click region. */
  readonly measuredPinnedHudHeight?: number;
  /** Preferred speech bubble scale; the effective scale is capped by {@link getEffectiveBubbleScale}. */
  readonly bubbleScale?: number;
  /** Text size inside the bubble; larger text gets a taller box. */
  readonly bubbleTextScale?: number;
  /** The transient bubble shows a media preview, which can be larger than a text bubble. */
  readonly bubbleHasMedia?: boolean;
  readonly bubbleIsReviewable?: boolean;
  /** Where the renderer put the bubble or chat (DIP from the window bottom), once it has found the pet's head. */
  readonly measuredOverlayBottom?: number;
  /** Where the signs above or beside the pet currently draw, in window coordinates (DIP). */
  readonly signArea?: PetShapeRectangle;
  readonly isExpanded?: boolean;
  readonly isCompactOpen?: boolean;
  /** Practice session overlay: orb + card fill the carrier, so the whole window is interactive. */
  readonly isSessionOpen?: boolean;
  readonly panelWidth?: number;
  readonly panelHeight?: number;
  readonly panelTop?: number;
};

export type PetInteractiveShape = {
  readonly shape: readonly PetShapeRectangle[];
  readonly petHitbox: PetShapeRectangle;
  readonly companionLauncher: PetShapeRectangle;
  readonly chatPanel?: PetShapeRectangle;
  readonly compactComposer?: PetShapeRectangle;
};

/**
 * Shared compact-composer envelope. The renderer keeps its normal auto-sized
 * layout, but its textarea and error feedback are bounded to this envelope so
 * the Linux input mask can cover the same maximum geometry.
 */
export const compactComposerGeometry = Object.freeze({
  maxWidth: 196,
  horizontalInset: 8,
  maxHeight: 152,
  bottomGap: 18,
  paddingX: 10,
  paddingY: 8,
  gap: 6,
  borderWidth: 1,
  headerHeight: 20,
  errorMaxHeight: 34,
  textareaMaxHeight: 68,
  controlHeight: 30,
});

export const petBottom = 22;
export const petWindowHitPadding = 28;
const petWindowPinnedLiftUnit = 56;
const companionLauncherSize = 22;
const companionLauncherInset = 8;
const defaultPanelWidth = 390;
const defaultPanelHeight = 500;
const defaultPanelTop = 14;

// Largest box a transient speech bubble can take at scale 1. The width matches
// the `.stage .bubble` max-width in assets/pet-window.css; the heights reach
// the CSS as variables from pet-window-styles.
const bubbleMaxWidth = 220;
const bubbleMaxHeight = 156;
const mediaBubbleMaxHeight = 224;
const bubbleWindowGutter = 18;
// Text wraps at this width at the normal text size.
const bubbleTextWrapWidth = 170;

/** Tallest a bubble may get before its text scrolls. Media sets its own height. */
export function getBubbleMaxHeight(hasMedia: boolean, textScale = 1): number {
  return hasMedia ? mediaBubbleMaxHeight : Math.ceil(bubbleMaxHeight * Math.max(1, textScale));
}

/** Wrap width that keeps larger text breaking at the same words. */
export function getBubbleWrapWidth(textScale: number): number {
  return Math.round(bubbleTextWrapWidth * Math.max(1, textScale));
}

/**
 * The speech bubble scale actually rendered. Shrinking is always honored;
 * growing is capped so the largest bubble still fits inside the pet window
 * above the pet, and never drops below the unscaled size. Media bubbles are
 * larger, so they get a tighter cap.
 */
export function getEffectiveBubbleScale(preferredScale: number, windowWidth: number, windowHeight: number, bubbleBottom: number, hasMedia = false, textScale = 1): number {
  if (preferredScale <= 1) return preferredScale;
  const fitWidth = (windowWidth - bubbleWindowGutter) / bubbleMaxWidth;
  const fitHeight = (windowHeight - bubbleBottom) / getBubbleMaxHeight(hasMedia, textScale);
  return Math.floor(Math.max(1, Math.min(preferredScale, fitWidth, fitHeight)) * 100) / 100;
}

export function getPetWindowPinnedLift(hasPinned: boolean, hudScale = 1): number {
  return hasPinned ? Math.round(petWindowPinnedLiftUnit * hudScale) : 0;
}

/** Distance from the carrier bottom to the sprite bottom, including the pinned-HUD lift. */
export function getPetWindowSpriteBottomInset(hasPinned: boolean, hudScale = 1): number {
  return petWindowHitPadding + getPetWindowPinnedLift(hasPinned, hudScale);
}

/**
 * Computes the Linux input shape for the carrier window.
 * When passive, the shape covers the pet hitbox and speech bubbles. When the
 * compact composer is open, it replaces the bubble region. When expanded, the
 * shape encompasses both the pet at the bottom and the attached chat panel above it.
 */
export function calculatePetInteractiveShape(options: PetInteractiveShapeOptions): PetInteractiveShape {
  const scaledWidth = Math.ceil(options.motionLayout?.bodyBounds.width ?? options.spriteWidth * options.scale);
  const scaledHeight = Math.ceil(options.motionLayout?.bodyBounds.height ?? options.spriteHeight * options.scale);
  const overlayHeight = Math.ceil(options.motionDocumentBodyHeight ?? scaledHeight);
  const measuredLift = typeof options.measuredPinnedLift === "number" && Number.isFinite(options.measuredPinnedLift)
    ? Math.max(0, Math.min(200, Math.round(options.measuredPinnedLift)))
    : undefined;
  const pinnedLift = options.hasPinned
    ? (measuredLift ?? getPetWindowPinnedLift(true, options.hudScale ?? 1))
    : 0;

  if (options.isSessionOpen) {
    const fullWindow: PetShapeRectangle = { x: 0, y: 0, width: options.windowWidth, height: options.windowHeight };
    return {
      shape: [fullWindow],
      petHitbox: fullWindow,
      companionLauncher: { x: 0, y: 0, width: 0, height: 0 },
    };
  }

  const classicHitbox: PetShapeRectangle = {
    x: Math.round((options.windowWidth - (scaledWidth + petWindowHitPadding * 2)) / 2),
    y: Math.round(options.windowHeight - Math.max(0, petBottom - petWindowHitPadding) - pinnedLift - (scaledHeight + petWindowHitPadding * 2)),
    width: scaledWidth + petWindowHitPadding * 2,
    height: scaledHeight + petWindowHitPadding * 2,
  };
  const translateMotionRect = (rect: PetShapeRectangle, layout: MotionLayout): PetShapeRectangle => {
    const x = rect.x + (options.windowWidth - layout.input.windowWidth) / 2;
    const y = rect.y + options.windowHeight - layout.input.windowHeight;
    const left = Math.floor(x);
    const top = Math.floor(y);
    return { x: left, y: top, width: Math.ceil(x + rect.width) - left, height: Math.ceil(y + rect.height) - top };
  };
  const petHitbox = options.motionLayout ? translateMotionRect(options.motionLayout.hitboxBounds, options.motionLayout) : classicHitbox;
  const companionLauncher: PetShapeRectangle = {
    x: petHitbox.x + petHitbox.width - companionLauncherInset - companionLauncherSize,
    y: petHitbox.y + petHitbox.height - companionLauncherInset - companionLauncherSize,
    width: companionLauncherSize,
    height: companionLauncherSize,
  };
  const shape: PetShapeRectangle[] = [petHitbox];
  if (options.motionLayout) shape.push(translateMotionRect(options.motionLayout.bodyBounds, options.motionLayout));

  if (options.hasPinned && !options.isExpanded) {
    const rawHudWidth = 188;
    const effectiveHudScale = options.hudScale ?? 1;
    const maxHudWidth = Math.max(0, options.windowWidth - 16);
    const hudWidth = Math.min(maxHudWidth, Math.ceil(rawHudWidth * effectiveHudScale));
    const measuredHeight = typeof options.measuredPinnedHudHeight === "number" && Number.isFinite(options.measuredPinnedHudHeight) && options.measuredPinnedHudHeight > 0
      ? Math.min(options.windowHeight, Math.ceil(options.measuredPinnedHudHeight))
      : undefined;
    const hudHeight = measuredHeight ?? Math.ceil(64 * effectiveHudScale);
    shape.push({
      x: Math.round((options.windowWidth - hudWidth) / 2),
      y: Math.max(0, options.windowHeight - hudHeight - 6),
      width: hudWidth,
      height: Math.min(hudHeight + 6, options.windowHeight),
    });
  }

  let chatPanel: PetShapeRectangle | undefined;
  let compactComposer: PetShapeRectangle | undefined;
  if (options.isExpanded) {
    const width = options.panelWidth ?? defaultPanelWidth;
    const height = options.panelHeight ?? defaultPanelHeight;
    const panelBottom = options.measuredOverlayBottom ?? calculateChatPanelBottom(overlayHeight, petBottom, defaultPetChatPanelLayout.gap, pinnedLift);
    const y = options.panelTop !== undefined
      ? options.panelTop
      : calculateChatPanelY(options.windowHeight, height, panelBottom);
    chatPanel = {
      x: Math.round((options.windowWidth - width) / 2),
      y,
      width,
      height,
    };
    shape.push(chatPanel);
  } else if (options.isCompactOpen) {
    const width = Math.min(compactComposerGeometry.maxWidth, Math.max(0, options.windowWidth - compactComposerGeometry.horizontalInset * 2));
    const height = Math.min(compactComposerGeometry.maxHeight, options.windowHeight);
    const compactComposerBottom = options.measuredOverlayBottom ?? Math.ceil(petBottom + overlayHeight + compactComposerGeometry.bottomGap) + pinnedLift;
    compactComposer = {
      x: Math.round((options.windowWidth - width) / 2),
      y: options.windowHeight - compactComposerBottom - height,
      width,
      height,
    };
    shape.push(compactComposer);
  }

  if (options.hasBubble && !options.isExpanded && !options.isCompactOpen) {
    const stylesheetBottom = Math.ceil(petBottom + overlayHeight + 8) + pinnedLift;
    const bubbleBottom = options.measuredOverlayBottom ?? stylesheetBottom;
    const hasMedia = options.bubbleHasMedia === true;
    const bubbleScale = getEffectiveBubbleScale(options.bubbleScale ?? 1, options.windowWidth, options.windowHeight, stylesheetBottom, hasMedia, options.bubbleTextScale);
    const maxHeight = options.bubbleIsReviewable
      ? Math.min(options.windowHeight * 0.72, 520)
      : getBubbleMaxHeight(hasMedia, options.bubbleTextScale);
    const scaledBubbleHeight = Math.min(Math.max(0, options.windowHeight - bubbleBottom), Math.ceil(maxHeight * bubbleScale));
    shape.push({
      x: 0,
      y: Math.max(0, options.windowHeight - bubbleBottom - scaledBubbleHeight),
      width: options.windowWidth,
      height: Math.min(scaledBubbleHeight, options.windowHeight),
    });
  }

  if (options.signArea && !options.isExpanded && !options.isCompactOpen) {
    const signArea = clipToWindow(options.signArea, options.windowWidth, options.windowHeight);
    if (signArea) shape.push(signArea);
  }

  return {
    shape,
    petHitbox,
    companionLauncher,
    ...(chatPanel ? { chatPanel } : {}),
    ...(compactComposer ? { compactComposer } : {}),
  };
}

function clipToWindow(area: PetShapeRectangle, windowWidth: number, windowHeight: number): PetShapeRectangle | null {
  const left = Math.max(0, Math.floor(area.x));
  const top = Math.max(0, Math.floor(area.y));
  const right = Math.min(windowWidth, Math.ceil(area.x + area.width));
  const bottom = Math.min(windowHeight, Math.ceil(area.y + area.height));
  if (right <= left || bottom <= top) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function isRectangleContained(inner: PetShapeRectangle, outer: PetShapeRectangle): boolean {
  return inner.x >= outer.x
    && inner.y >= outer.y
    && inner.x + inner.width <= outer.x + outer.width
    && inner.y + inner.height <= outer.y + outer.height;
}
