import { defaultPetWindowSize, type Point, type WindowSize } from "../platform/display.js";

export const expandedPetWindowSize: WindowSize = {
  width: 420,
  height: 640,
};

/**
 * Practice session overlay geometry. The session card sits at the top of the
 * carrier and the orb wraps the pet near its resting spot below it, so the
 * pet barely moves when a session opens. The orb radius — and from it the
 * carrier height — derives from the pet's scaled sprite size. Width stays
 * fixed: the card needs room for the step track and pattern chips regardless
 * of pet scale.
 */
export const sessionPetWindowWidth = 460;
/**
 * How far the orb's halo reaches beyond its rim, in CSS pixels; the carrier
 * reserves it below and beside the orb so the glow is never clipped. Mirrors
 * ORB_GLOW_REACH in pet-session/orb-renderer.cjs.
 */
export const sessionOrbGlowReach = 40;
const sessionOrbMaxRadius = Math.min(240, sessionPetWindowWidth / 2 - sessionOrbGlowReach);

export function calculateSessionOrbRadius(scaledSpriteHeight: number): number {
  return Math.max(110, Math.min(sessionOrbMaxRadius, Math.round(scaledSpriteHeight)));
}
/**
 * Card height estimates size only the first frame of a session; the overlay
 * then measures its real card and orb and the carrier fits that exactly.
 */
/** Breathing card. The CSS fallback uses this so a breath session does not open tall. */
export const sessionBreathingCardEstimatedHeight = 268;
/** Guided breathing card: the breathing card plus the pattern chip row. */
export const sessionGuidedBreathingCardEstimatedHeight = 328;
/** Grounding card: the shared rows plus the sense checklist (up to five items). */
export const sessionGroundingCardEstimatedHeight = 534;
/** Player card (guided meditation, visualization): cover, captions, progress, controls. */
export const sessionPlayerCardEstimatedHeight = 190;
/** PMR card, including the fixed pose-illustration well and cues row. */
export const sessionPmrCardEstimatedHeight = 400;
export const sessionCardEstimatedHeight = sessionBreathingCardEstimatedHeight;
export const sessionCardTopInset = 14;
export const sessionOrbCardGap = 10;


export function calculateSessionWindowSize(scaledSpriteHeight: number, cardEstimatedHeight = sessionCardEstimatedHeight): WindowSize {
  const orbRadius = calculateSessionOrbRadius(scaledSpriteHeight);
  const height = sessionCardTopInset
    + cardEstimatedHeight
    + sessionOrbCardGap
    + orbRadius * 2
    + sessionOrbGlowReach;
  return { width: sessionPetWindowWidth, height };
}

export const defaultPetChatPanelLayout = {
  width: 390,
  minHeight: 220,
  maxHeight: 500,
  /** Legacy contract ceiling for tests/consumers */
  height: 500,
  gap: 10,
  top: 14,
  insetX: Math.round((expandedPetWindowSize.width - 390) / 2),
};

/**
 * Calculates the distance from the bottom of the carrier window to the bottom edge
 * of the expanded chat panel, preserving a consistent gap above the scaled pet.
 */
export function calculateChatPanelBottom(
  scaledSpriteHeight: number,
  petBottom = 22,
  gap = defaultPetChatPanelLayout.gap,
  pinnedLift = 0,
): number {
  return Math.ceil(petBottom + scaledSpriteHeight + gap) + pinnedLift;
}

/**
 * Calculates the top-left y coordinate for the chat panel within carrier window bounds,
 * anchoring the panel directly above the pet so it grows upward toward maxHeight.
 */
export function calculateChatPanelY(
  windowHeight: number,
  panelHeight: number,
  panelBottom: number,
): number {
  return Math.max(0, windowHeight - panelBottom - panelHeight);
}

export interface CarrierGeometryTransformOptions {
  readonly position: Point;
  readonly fromSize?: WindowSize;
  readonly toSize?: WindowSize;
  readonly workArea?: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
}

/**
 * Transforms a carrier window's top-left position from collapsed coordinates
 * to expanded coordinates so that the pet's on-screen bottom-center anchor
 * point remains perfectly stationary.
 */
export function toExpandedPosition(
  collapsedPosition: Point,
  collapsedSize: WindowSize = defaultPetWindowSize,
  expandedSize: WindowSize = expandedPetWindowSize,
): Point {
  return {
    x: Math.round(collapsedPosition.x + (collapsedSize.width - expandedSize.width) / 2),
    y: Math.round(collapsedPosition.y + (collapsedSize.height - expandedSize.height)),
  };
}

/**
 * Transforms a carrier window's top-left position from expanded coordinates
 * back to collapsed coordinates, preserving the exact on-screen pet anchor.
 */
export function toCollapsedPosition(
  expandedPosition: Point,
  expandedSize: WindowSize = expandedPetWindowSize,
  collapsedSize: WindowSize = defaultPetWindowSize,
): Point {
  return {
    x: Math.round(expandedPosition.x + (expandedSize.width - collapsedSize.width) / 2),
    y: Math.round(expandedPosition.y + (expandedSize.height - collapsedSize.height)),
  };
}

/**
 * Computes the target bounds when expanding the carrier window, clamping to the
 * work area if necessary so the attached panel is not clipped off-screen.
 */
export function calculateExpandedCarrierBounds(
  collapsedPosition: Point,
  collapsedSize: WindowSize = defaultPetWindowSize,
  expandedSize: WindowSize = expandedPetWindowSize,
  workArea?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): { readonly x: number; readonly y: number; readonly width: number; readonly height: number } {
  const raw = toExpandedPosition(collapsedPosition, collapsedSize, expandedSize);
  if (!workArea) {
    return { ...raw, width: expandedSize.width, height: expandedSize.height };
  }

  const minX = workArea.x;
  const minY = workArea.y;
  const maxX = workArea.x + Math.max(0, workArea.width - expandedSize.width);
  const maxY = workArea.y + Math.max(0, workArea.height - expandedSize.height);

  return {
    x: Math.min(maxX, Math.max(minX, raw.x)),
    y: Math.min(maxY, Math.max(minY, raw.y)),
    width: expandedSize.width,
    height: expandedSize.height,
  };
}

/**
 * Converts a persisted collapsed-space pet position into the top-left window
 * position for the window's current dimensions (collapsed or expanded).
 */
export function toWindowPositionForBounds(
  collapsedPosition: Point,
  currentSize: WindowSize,
  collapsedSize: WindowSize = defaultPetWindowSize,
  workArea?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): Point {
  if (currentSize.width > collapsedSize.width || currentSize.height > collapsedSize.height) {
    const expanded = calculateExpandedCarrierBounds(collapsedPosition, collapsedSize, currentSize, workArea);
    return { x: expanded.x, y: expanded.y };
  }
  return {
    x: Math.round(collapsedPosition.x),
    y: Math.round(collapsedPosition.y),
  };
}

/**
 * Computes the target bounds when collapsing the carrier window back to normal size.
 */
export function calculateCollapsedCarrierBounds(
  expandedPosition: Point,
  expandedSize: WindowSize = expandedPetWindowSize,
  collapsedSize: WindowSize = defaultPetWindowSize,
  workArea?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): { readonly x: number; readonly y: number; readonly width: number; readonly height: number } {
  const raw = toCollapsedPosition(expandedPosition, expandedSize, collapsedSize);
  if (!workArea) {
    return { ...raw, width: collapsedSize.width, height: collapsedSize.height };
  }

  const minX = workArea.x;
  const minY = workArea.y;
  const maxX = workArea.x + Math.max(0, workArea.width - collapsedSize.width);
  const maxY = workArea.y + Math.max(0, workArea.height - collapsedSize.height);

  return {
    x: Math.min(maxX, Math.max(minX, raw.x)),
    y: Math.min(maxY, Math.max(minY, raw.y)),
    width: collapsedSize.width,
    height: collapsedSize.height,
  };
}
