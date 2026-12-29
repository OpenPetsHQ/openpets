import { app } from "electron";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { getAppStateSnapshot } from "../state/state-store.js";
import type { BubbleTheme, HudScaleValue, PetScaleValue } from "../state/app-state-core.js";
import { getCodexPetSpritePosition, type CodexPetSpriteLayout } from "@open-pets/pet-format/sprite-layout";
import { getCodexV2GazeSpritePosition } from "./codex-pets-core.js";
import { compactComposerGeometry, getBubbleMaxHeight, getBubbleWrapWidth, getEffectiveBubbleScale, getPetWindowPinnedLift, petBottom, petWindowHitPadding } from "./pet-window-shape.js";
import { defaultPetWindowSize } from "../platform/display.js";
import {
  calculateChatPanelBottom,
  calculateSessionOrbRadius,
  calculateSessionWindowSize,
  defaultPetChatPanelLayout,
  sessionCardTopInset,
  sessionOrbGlowReach,
} from "./default-pet-chat-geometry.js";
import {
  defaultPetSprite,
  mirrorDirectionalSpriteState,
  motionToSpriteState,
  type PetMotionState,
  type SpriteStateDefinition,
  type UniversalSpriteState,
} from "@open-pets/pet-format/animation";

const moduleDir = dirname(fileURLToPath(import.meta.url));
const cssAssetCache = new Map<string, string>();

function loadPetCssAsset(fileName: string): string {
  const cached = cssAssetCache.get(fileName);
  if (cached !== undefined) {
    return cached;
  }
  const appPath = typeof app?.getAppPath === "function" ? app.getAppPath() : "";
  const candidates = [
    ...(appPath ? [join(appPath, "assets", fileName)] : []),
    resolve(moduleDir, "..", "..", "assets", fileName),
    resolve(moduleDir, "..", "..", "..", "assets", fileName),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      const content = readFileSync(candidate, "utf8");
      cssAssetCache.set(fileName, content);
      return content;
    }
  }
  throw new Error(`Missing pet CSS asset: ${fileName}`);
}

/** The `color-scheme` that picks each light-dark() pair in pet-bubble.css. */
function getBubbleColorScheme(theme: BubbleTheme): string {
  return theme === "system" ? "light dark" : theme;
}

/** Bubble fonts with their relative URLs made absolute, since this CSS is inlined. */
function createBubbleFontCss(assetsUrl: string): string {
  return loadPetCssAsset("pet-bubble-fonts.css").replaceAll('url("./', `url("${escapeCssUrl(assetsUrl)}/`);
}

export function createPetWindowCss(
  paused: boolean,
  scale: PetScaleValue,
  hudScale: HudScaleValue,
  petDragRegion: "drag" | "no-drag",
  motionBodyHeight?: number,
): string {
  const opacity = paused ? "0.62" : "1";
  const playState = paused ? "paused" : "running";
  const scaledWidth = Math.ceil(defaultPetSprite.frameWidth * scale);
  const scaledHeight = motionBodyHeight === undefined
    ? Math.ceil(defaultPetSprite.frameHeight * scale)
    : Math.ceil(motionBodyHeight);
  const bubbleBottom = Math.ceil(petBottom + scaledHeight + 8);
  const compactComposerBottom = Math.ceil(petBottom + scaledHeight + compactComposerGeometry.bottomGap);
  const chatPanelBottom = calculateChatPanelBottom(scaledHeight, petBottom, defaultPetChatPanelLayout.gap);
  // The pet and transient bubbles are lifted above the pinned plugin bubble
  // (HUD); the lift grows with the HUD's own scale so they never overlap.
  const pinnedLift = getPetWindowPinnedLift(true, hudScale);
  const buttonPreferences = getAppStateSnapshot().preferences;
  // Speech bubbles scale from their arrow tip; the cap differs when the
  // pinned HUD lifts the bubble higher in the window.
  const bubbleTextScale = buttonPreferences.bubbleTextScale;
  const bubbleScale = getEffectiveBubbleScale(buttonPreferences.bubbleScale, defaultPetWindowSize.width, defaultPetWindowSize.height, bubbleBottom, false, bubbleTextScale);
  const pinnedBubbleScale = getEffectiveBubbleScale(buttonPreferences.bubbleScale, defaultPetWindowSize.width, defaultPetWindowSize.height, bubbleBottom + pinnedLift, false, bubbleTextScale);
  const mediaBubbleScale = getEffectiveBubbleScale(buttonPreferences.bubbleScale, defaultPetWindowSize.width, defaultPetWindowSize.height, bubbleBottom, true);
  const pinnedMediaBubbleScale = getEffectiveBubbleScale(buttonPreferences.bubbleScale, defaultPetWindowSize.width, defaultPetWindowSize.height, bubbleBottom + pinnedLift, true);
  const petButtonsSide = buttonPreferences.petButtonsPosition === "left" ? "left" : "right";
  const petButtonSizePx = buttonPreferences.petButtonsSize === "small" ? 18 : buttonPreferences.petButtonsSize === "large" ? 28 : 22;
  const petButtonIconPx = Math.round(petButtonSizePx * 0.55);
  const checkInBadgeSizePx = Math.max(12, Math.round(petButtonSizePx * 0.58));
  const checkInBadgeFontPx = Math.max(8, Math.round(petButtonSizePx * 0.36));
  const appPath = typeof app?.getAppPath === "function" ? app.getAppPath() : resolve(moduleDir, "..", "..");
  const assetsUrl = pathToFileURL(join(appPath, "assets")).toString();
  const emojiFontUrl = `${assetsUrl}/NotoColorEmoji.ttf`;
  const signImageVars = ["heart", "z", "bang"].flatMap((sign) => [
    `--pet-sign-${sign}: ${createSignUrl(assetsUrl, `${sign}.webp`)}`,
    `--pet-sign-${sign}-pixel: ${createSignUrl(assetsUrl, `${sign}-pixel.png`)}`,
  ]);
  const compactComposerBackdropFilter = process.platform === "win32" ? "none" : "blur(10px)";

  const rootVars = [
    "color-scheme: dark",
    `--pet-opacity: ${opacity}`,
    `--play-state: ${playState}`,
    `--pinned-hud-lift: ${pinnedLift}px`,
    `--pet-bubble-scale: ${bubbleScale}`,
    `--pet-pinned-bubble-scale: ${pinnedBubbleScale}`,
    `--pet-media-bubble-scale: ${mediaBubbleScale}`,
    `--pet-pinned-media-bubble-scale: ${pinnedMediaBubbleScale}`,
    `--pet-bubble-color-scheme: ${getBubbleColorScheme(buttonPreferences.bubbleTheme)}`,
    `--pet-bubble-text-scale: ${bubbleTextScale}`,
    `--pet-bubble-wrap-width: ${getBubbleWrapWidth(bubbleTextScale)}px`,
    `--pet-bubble-max-height: ${getBubbleMaxHeight(false, bubbleTextScale)}px`,
    `--pet-media-bubble-max-height: ${getBubbleMaxHeight(true)}px`,
    `--pet-button-size: ${petButtonSizePx}px`,
    `--pet-button-icon-size: ${petButtonIconPx}px`,
    `--pet-check-in-badge-size: ${checkInBadgeSizePx}px`,
    `--pet-check-in-badge-font-size: ${checkInBadgeFontPx}px`,
    `--pet-check-in-badge-line-height: ${checkInBadgeSizePx - 2}px`,
    `--pet-hitbox-bottom: ${Math.max(0, petBottom - petWindowHitPadding)}px`,
    `--pet-hitbox-width: ${scaledWidth + petWindowHitPadding * 2}px`,
    `--pet-hitbox-height: ${scaledHeight + petWindowHitPadding * 2}px`,
    `--pet-shell-width: ${scaledWidth}px`,
    `--pet-shell-height: ${scaledHeight}px`,
    `--pet-drag-region: ${petDragRegion}`,
    `--pet-bubble-bottom: ${bubbleBottom}px`,
    `--pet-hud-scale: ${hudScale}`,
    `--pet-hud-scale-in: ${hudScale * 0.96}`,
    `--pet-compact-composer-bottom: ${compactComposerBottom}px`,
    `--pet-compact-composer-inset-x2: ${compactComposerGeometry.horizontalInset * 2}px`,
    `--pet-compact-composer-max-width: ${compactComposerGeometry.maxWidth}px`,
    `--pet-compact-composer-max-height: ${compactComposerGeometry.maxHeight}px`,
    `--pet-compact-composer-gap: ${compactComposerGeometry.gap}px`,
    `--pet-compact-composer-padding-y: ${compactComposerGeometry.paddingY}px`,
    `--pet-compact-composer-padding-x: ${compactComposerGeometry.paddingX}px`,
    `--pet-compact-composer-backdrop-filter: ${compactComposerBackdropFilter}`,
    `--pet-compact-composer-textarea-max-height: ${compactComposerGeometry.textareaMaxHeight}px`,
    `--pet-compact-composer-error-max-height: ${compactComposerGeometry.errorMaxHeight}px`,
    `--pet-chat-panel-bottom: ${chatPanelBottom}px`,
    `--pet-chat-panel-width: ${defaultPetChatPanelLayout.width}px`,
    `--pet-chat-panel-min-height: ${defaultPetChatPanelLayout.minHeight}px`,
    `--pet-chat-panel-max-height: ${defaultPetChatPanelLayout.maxHeight}px`,
    ...signImageVars,
  ].join("; ");

  return [
    `@font-face { font-family: "OpenPets Emoji"; src: url("${escapeCssUrl(emojiFontUrl)}") format("truetype"); font-display: block; }`,
    createBubbleFontCss(assetsUrl),
    `:root { ${rootVars}; }`,
    loadPetCssAsset("pet-window.css"),
    loadPetCssAsset("pet-bubble.css"),
    `.openpets-pet-buttons { ${petButtonsSide}: 12px; }`,
    createSessionOverlayCss(scaledHeight),
  ]
    .filter((section) => section.length > 0)
    .join("\n");
}

function createSignUrl(assetsUrl: string, signFile: string): string {
  return `url("${escapeCssUrl(`${assetsUrl}/pet-signs/${signFile}`)}")`;
}

export function createSpriteStateCss(
  selector: ".sprite" | ".installed-sprite",
  stateRows: Readonly<Record<UniversalSpriteState, SpriteStateDefinition>>,
  layout: CodexPetSpriteLayout = {
    version: 1,
    frameWidth: defaultPetSprite.frameWidth,
    frameHeight: defaultPetSprite.frameHeight,
    columns: defaultPetSprite.columns,
    rows: defaultPetSprite.rows,
  },
): string {
  // A flipped pet is mirrored with scaleX(-1), which visually reverses the
  // directional run rows; emit a flip-specific variant that plays the
  // opposite row so the on-screen direction stays correct.
  const rulesFor = (attributeClause: string, state: UniversalSpriteState, useNeutralPose = false): string => {
    const mirrored = mirrorDirectionalSpriteState(state);
    if (mirrored === state) {
      return createSpriteRule(`html${attributeClause} ${selector}`, state, stateRows, layout, useNeutralPose);
    }
    return [
      createSpriteRule(`html:not([data-flip-x="true"])${attributeClause} ${selector}`, state, stateRows, layout, useNeutralPose),
      createSpriteRule(`html[data-flip-x="true"]${attributeClause} ${selector}`, mirrored, stateRows, layout, useNeutralPose),
    ].join("\n");
  };

  const reactionRules = Object.keys(stateRows).flatMap((state) => {
    const spriteState = state as UniversalSpriteState;
    if (spriteState !== "idle" || !layout.neutralPose) {
      return [rulesFor(`[data-reaction-state="${state}"]`, spriteState)];
    }
    // Animated idle stays at normal reaction specificity so movement rules
    // still win. Paused neutral is only a more specific override, and it sets
    // sprite variables rather than the animation property so a later movement
    // rule can replace it.
    return [
      rulesFor(`[data-reaction-state="idle"]`, spriteState),
      rulesFor(`[data-reaction-state="idle"][data-paused="true"]`, spriteState, true),
    ];
  });
  const motionRules = (Object.entries(motionToSpriteState) as Array<[PetMotionState, UniversalSpriteState]>)
    .filter(([motion]) => motion !== "idle")
    .map(([motion, state]) => rulesFor(`[data-motion-state="${motion}"]`, state));
  return [...reactionRules, ...motionRules].join("\n");
}

export function createInstalledSpriteStateCss(
  stateRows: Readonly<Record<UniversalSpriteState, SpriteStateDefinition>>,
  layout: CodexPetSpriteLayout,
): string {
  if (layout.version === 1) return createSpriteStateCss(".installed-sprite", stateRows);
  return `${createSpriteStateCss(".installed-sprite", stateRows, layout)}\n${createCodexV2GazeCss(".installed-sprite", layout)}`;
}

export function createCodexV2GazeCss(selector: ".sprite" | ".installed-sprite", layout: CodexPetSpriteLayout): string {
  if (layout.version !== 2) return "";
  return Array.from({ length: 16 }, (_, index) => {
    const position = getCodexV2GazeSpritePosition(index);
    if (!position) return "";
    const x = -(position.column * layout.frameWidth);
    const y = -(position.row * layout.frameHeight);
    return `html[data-codex-sprite-version="2"][data-paused="false"][data-reaction-state="idle"][data-motion-state="idle"][data-codex-gaze-index="${index}"] ${selector} { --sprite-row-y: ${y}px; --sprite-offset-x: ${x}px; --sprite-end-offset-x: ${x}px; --sprite-animation: none; animation: none; background-position: ${x}px ${y}px; }`;
  }).join("\n");
}

export function createSpriteRule(
  selector: string,
  state: UniversalSpriteState,
  stateRows: Readonly<Record<UniversalSpriteState, SpriteStateDefinition>>,
  layout: CodexPetSpriteLayout,
  useNeutralPose = false,
): string {
  const row = stateRows[state];
  const iterations = "iterations" in row ? row.iterations : "infinite";
  const position = getCodexPetSpritePosition(layout, row, useNeutralPose);
  const startOffset = -(position.startColumn * layout.frameWidth);
  const endOffset = -(position.endColumn * layout.frameWidth);
  const animation = position.animated
    ? " --sprite-animation: pet-frames var(--sprite-duration) steps(var(--sprite-frames)) var(--sprite-iterations);"
    : " --sprite-animation: none;";
  return `${selector} { --sprite-row-y: -${row.row * layout.frameHeight}px; --sprite-offset-x: ${startOffset}px; --sprite-end-offset-x: ${endOffset}px; --sprite-frames: ${row.frames}; --sprite-duration: ${row.durationMs}ms; --sprite-iterations: ${iterations};${animation} }`;
}

/**
 * Practice session overlay (`ui:session`) chrome drawn around the pet inside
 * the expanded session carrier. The WebGL orb itself is painted onto
 * `.session-orb-canvas` by the pet preload; everything here is layout, the
 * session card, the phase text, and the Info sheet. All geometry derives from
 * `sessionPetWindowSize` so the carrier and the CSS stay in lockstep.
 */
function createSessionOverlayCss(scaledSpriteHeight: number): string {
  const windowSize = calculateSessionWindowSize(scaledSpriteHeight);
  const windowWidth = windowSize.width;
  // Static fallbacks only: the preload measures the real rendered sprite and
  // the real card at runtime and overrides these variables so the orb hugs
  // the pet, the pet sits at the orb centre, and the orb rests on the card
  // for every pet asset and scale.
  const orbRadius = calculateSessionOrbRadius(scaledSpriteHeight);
  // Card on top, orb below it around the pet's resting spot: the pet only
  // rises as far as the orb needs to keep its rim glow inside the window.
  const petRestCenterFromBottom = petBottom + scaledSpriteHeight / 2;
  const orbCenterFromBottom = Math.max(Math.round(petRestCenterFromBottom), sessionOrbGlowReach + orbRadius);
  const sessionPetLift = Math.max(0, Math.round(orbCenterFromBottom - petRestCenterFromBottom));
  const cardInsetX = 18;

  const sessionVars = [
    `--session-pet-lift: ${sessionPetLift}px`,
    `--session-orb-radius: ${orbRadius}`,
    `--session-orb-center-bottom: ${orbCenterFromBottom}`,
    `--session-window-width: ${windowWidth}px`,
    `--session-card-inset-x: ${cardInsetX}px`,
    `--session-card-top-inset: ${sessionCardTopInset}px`,
  ].join("; ");

  return `:root { ${sessionVars}; }\n${loadPetCssAsset("pet-session-overlay.css")}`;
}

export function escapeCssUrl(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "");
}
