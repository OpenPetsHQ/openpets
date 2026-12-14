import { app } from "electron";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { getAppStateSnapshot, type BubbleTheme, type HudScaleValue, type PetScaleValue } from "./app-state.js";
import { getCodexPetSpritePosition, type CodexPetSpriteLayout } from "@open-pets/pet-format/sprite-layout";
import { getCodexV2GazeSpritePosition } from "./codex-pets-core.js";
import { compactComposerGeometry, getEffectiveBubbleScale, getPetWindowPinnedLift, petBottom, petWindowHitPadding } from "./pet-window-shape.js";
import { defaultPetWindowSize } from "./display.js";
import {
  calculateChatPanelBottom,
  calculateSessionOrbRadius,
  calculateSessionWindowSize,
  defaultPetChatPanelLayout,
  sessionCardTopInset,
  sessionOrbCardGap,
  sessionOrbGlowReach,
} from "./default-pet-chat-geometry.js";
import { defaultPetSprite } from "@open-pets/pet-format/animation";
import { mirrorDirectionalSpriteState, motionToSpriteState, type PetMotionState, type SpriteStateDefinition, type UniversalSpriteState } from "@open-pets/pet-format/animation";

// Dark colors for transient speech bubbles and pinned plugin HUDs.
const darkBubbleCss = `
    .bubble:not(.is-pinned) {
      background: linear-gradient(135deg, rgba(30, 41, 59, 0.96), rgba(46, 38, 78, 0.95));
      color: #e2e8f0;
      border-color: rgba(148, 163, 184, 0.28);
      box-shadow: 0 12px 24px rgba(2, 6, 23, 0.42), 0 2px 5px rgba(2, 6, 23, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.08);
    }
    .bubble:not(.is-pinned)::after {
      border-right-color: rgba(148, 163, 184, 0.22);
      border-bottom-color: rgba(148, 163, 184, 0.22);
      box-shadow: 3px 3px 7px rgba(2, 6, 23, 0.25);
    }
    .bubble:not(.is-pinned) .bubble-body { color: #e2e8f0; }
    .bubble:not(.is-pinned) .bubble-divider { background: rgba(148, 163, 184, 0.2); }
    .bubble:not(.is-pinned) .bubble-markdown code { background: rgba(148, 163, 184, 0.18); }
    .bubble:not(.is-pinned) .bubble-action:not(.is-primary):not(.is-danger) { background: rgba(148, 163, 184, 0.16); color: #e2e8f0; }
    .bubble:not(.is-pinned) .bubble-action:not(.is-primary):not(.is-danger):hover { background: rgba(148, 163, 184, 0.26); }
    .bubble:not(.is-pinned) .bubble-input-control { background: rgba(15, 23, 42, 0.6); color: #e2e8f0; border-color: rgba(148, 163, 184, 0.35); }
    .bubble.is-plugin:not(.is-pinned).accent-blue { background: linear-gradient(135deg, rgba(30, 58, 138, 0.96), rgba(30, 41, 59, 0.95)); }
    .bubble.is-plugin:not(.is-pinned).accent-purple { background: linear-gradient(135deg, rgba(76, 29, 149, 0.96), rgba(46, 38, 78, 0.95)); }
    .bubble.is-plugin:not(.is-pinned).accent-green { background: linear-gradient(135deg, rgba(20, 83, 45, 0.96), rgba(30, 41, 59, 0.95)); }
    .bubble.is-plugin:not(.is-pinned).accent-amber { background: linear-gradient(135deg, rgba(120, 53, 15, 0.96), rgba(41, 37, 36, 0.95)); }
    .bubble.is-plugin:not(.is-pinned).accent-red { background: linear-gradient(135deg, rgba(127, 29, 29, 0.96), rgba(41, 37, 36, 0.95)); }
    .bubble.is-plugin:not(.is-pinned).accent-pink { background: linear-gradient(135deg, rgba(131, 24, 67, 0.96), rgba(46, 38, 78, 0.95)); }
    .bubble.is-plugin:not(.is-pinned).accent-slate { background: linear-gradient(135deg, rgba(51, 65, 85, 0.96), rgba(30, 41, 59, 0.95)); }
    .bubble.is-pinned {
      background: linear-gradient(135deg, rgba(15, 23, 42, 0.9), rgba(30, 41, 59, 0.88));
      color: #f1f5f9;
      border-color: rgba(148, 163, 184, 0.24);
      box-shadow: 0 8px 20px rgba(2, 6, 23, 0.42), 0 1px 3px rgba(2, 6, 23, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.08);
    }
    .bubble.is-pinned .bubble-body,
    .bubble.is-pinned .bubble-text { color: #f1f5f9; }
    .bubble.is-pinned .bubble-hud-item-meta { color: #e2e8f0; }
    .bubble.is-pinned .bubble-hud-item-bar { background: rgba(148, 163, 184, 0.24); }
    .bubble.is-pinned .bubble-action:not(.is-primary):not(.is-danger) { background: rgba(148, 163, 184, 0.18); color: #f1f5f9; }
    .bubble.is-pinned .bubble-action:not(.is-primary):not(.is-danger):hover { background: rgba(148, 163, 184, 0.28); }
    .bubble.is-pinned.accent-blue { background: linear-gradient(135deg, rgba(30, 58, 138, 0.9), rgba(15, 23, 42, 0.88)); }
    .bubble.is-pinned.accent-purple { background: linear-gradient(135deg, rgba(76, 29, 149, 0.9), rgba(30, 27, 75, 0.88)); }
    .bubble.is-pinned.accent-green { background: linear-gradient(135deg, rgba(20, 83, 45, 0.9), rgba(15, 23, 42, 0.88)); }
    .bubble.is-pinned.accent-amber { background: linear-gradient(135deg, rgba(120, 53, 15, 0.9), rgba(28, 25, 23, 0.88)); }
    .bubble.is-pinned.accent-red { background: linear-gradient(135deg, rgba(127, 29, 29, 0.9), rgba(28, 25, 23, 0.88)); }
    .bubble.is-pinned.accent-pink { background: linear-gradient(135deg, rgba(131, 24, 67, 0.9), rgba(30, 27, 75, 0.88)); }
    .bubble.is-pinned.accent-slate { background: linear-gradient(135deg, rgba(30, 41, 59, 0.9), rgba(15, 23, 42, 0.88)); }
`;

/** Bubble color overrides for the theme preference; light keeps the base styles. */
function createBubbleThemeCss(theme: BubbleTheme): string {
  if (theme === "dark") {
    return darkBubbleCss;
  }
  if (theme === "system") {
    return `@media (prefers-color-scheme: dark) {${darkBubbleCss}}`;
  }
  return "";
}

export function createPetWindowCss(paused: boolean, scale: PetScaleValue, hudScale: HudScaleValue, petDragRegion: "drag" | "no-drag"): string {
  const opacity = paused ? "0.62" : "1";
  const playState = paused ? "paused" : "running";
  const scaledWidth = Math.ceil(defaultPetSprite.frameWidth * scale);
  const scaledHeight = Math.ceil(defaultPetSprite.frameHeight * scale);
  const bubbleBottom = Math.ceil(petBottom + scaledHeight + 8);
  const compactComposerBottom = Math.ceil(petBottom + scaledHeight + compactComposerGeometry.bottomGap);
  const chatPanelBottom = calculateChatPanelBottom(scaledHeight, petBottom, defaultPetChatPanelLayout.gap);
  // The pet and transient bubbles are lifted above the pinned plugin bubble
  // (HUD); the lift grows with the HUD's own scale so they never overlap.
  const pinnedLift = getPetWindowPinnedLift(true, hudScale);
  const buttonPreferences = getAppStateSnapshot().preferences;
  // Speech bubbles scale from their arrow tip; the cap differs when the
  // pinned HUD lifts the bubble higher in the window.
  const bubbleScale = getEffectiveBubbleScale(buttonPreferences.bubbleScale, defaultPetWindowSize.width, defaultPetWindowSize.height, bubbleBottom);
  const pinnedBubbleScale = getEffectiveBubbleScale(buttonPreferences.bubbleScale, defaultPetWindowSize.width, defaultPetWindowSize.height, bubbleBottom + pinnedLift);
  const mediaBubbleScale = getEffectiveBubbleScale(buttonPreferences.bubbleScale, defaultPetWindowSize.width, defaultPetWindowSize.height, bubbleBottom, true);
  const pinnedMediaBubbleScale = getEffectiveBubbleScale(buttonPreferences.bubbleScale, defaultPetWindowSize.width, defaultPetWindowSize.height, bubbleBottom + pinnedLift, true);
  const petButtonsSide = buttonPreferences.petButtonsPosition === "left" ? "left" : "right";
  const petButtonSizePx = buttonPreferences.petButtonsSize === "small" ? 18 : buttonPreferences.petButtonsSize === "large" ? 28 : 22;
  const petButtonIconPx = Math.round(petButtonSizePx * 0.55);
  const checkInBadgeSizePx = Math.max(12, Math.round(petButtonSizePx * 0.58));
  const checkInBadgeFontPx = Math.max(8, Math.round(petButtonSizePx * 0.36));
  const emojiFontUrl = pathToFileURL(join(app.getAppPath(), "assets", "NotoColorEmoji.ttf")).toString();
  const compactComposerBackdropFilter = process.platform === "win32" ? "none" : "blur(10px)";
  return `
    @font-face { font-family: "OpenPets Emoji"; src: url("${escapeCssUrl(emojiFontUrl)}") format("truetype"); font-display: block; }
    :root { color-scheme: dark; --pet-opacity: ${opacity}; --play-state: ${playState}; --pinned-hud-lift: ${pinnedLift}px; }
    html, body { width: 100%; height: 100%; margin: 0; overflow: hidden; background: transparent; user-select: none; -webkit-font-smoothing: antialiased; }
    html { color: #172033; }
    body { -webkit-app-region: no-drag; pointer-events: none; }
    .stage { width: 100%; height: 100%; position: relative; box-sizing: border-box; overflow: visible; --bubble-scale: ${bubbleScale}; }
    .stage.has-pinned { --bubble-scale: ${pinnedBubbleScale}; }
    .stage .bubble.has-media { --bubble-scale: ${mediaBubbleScale}; }
    .stage.has-pinned .bubble.has-media { --bubble-scale: ${pinnedMediaBubbleScale}; }
    .openpets-pet-buttons { position: absolute; ${petButtonsSide}: 12px; top: 4px; z-index: 5; display: flex; flex-direction: column; gap: 4px; pointer-events: auto; -webkit-app-region: no-drag; }
    .openpets-companion-launcher { width: ${petButtonSizePx}px; height: ${petButtonSizePx}px; padding: 0; border: 1px solid rgba(255, 255, 255, 0.92); border-radius: 50%; background: linear-gradient(135deg, rgba(255, 255, 255, 0.98) 0%, rgba(239, 246, 255, 0.94) 100%); color: #2563eb; box-shadow: 0 2px 8px rgba(15, 23, 42, 0.14), 0 1px 2px rgba(15, 23, 42, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.95); display: flex; align-items: center; justify-content: center; cursor: pointer; pointer-events: auto; -webkit-app-region: no-drag; transition: transform 140ms cubic-bezier(0.16, 1, 0.3, 1), box-shadow 140ms ease, color 140ms ease, background 140ms ease; }
    .openpets-companion-launcher svg { width: ${petButtonIconPx}px; height: ${petButtonIconPx}px; }
    .openpets-companion-launcher:hover { transform: scale(1.1); background: #ffffff; color: #1d4ed8; box-shadow: 0 4px 12px rgba(37, 99, 235, 0.28), 0 1px 3px rgba(15, 23, 42, 0.12), inset 0 1px 0 #ffffff; }
    .openpets-companion-launcher:active { transform: scale(0.95); }
    .openpets-talk-button { color: #059669; }
    .openpets-talk-button:hover:not(:disabled):not(.is-processing) { color: #047857; box-shadow: 0 4px 12px rgba(5, 150, 105, 0.28), 0 1px 3px rgba(15, 23, 42, 0.12), inset 0 1px 0 #ffffff; }
    .openpets-talk-button.is-active {
      background: #ef4444;
      border-color: rgba(220, 38, 38, 0.85);
      color: #ffffff;
      box-shadow: 0 2px 8px rgba(239, 68, 68, 0.38), 0 1px 2px rgba(15, 23, 42, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.25);
      animation: talk-pulse 1.8s ease-in-out infinite;
    }
    .openpets-talk-button.is-active:hover {
      background: #dc2626;
      border-color: #b91c1c;
      color: #ffffff;
      box-shadow: 0 4px 14px rgba(220, 38, 38, 0.48), 0 1px 3px rgba(15, 23, 42, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.25);
    }
    .openpets-talk-button.is-processing,
    .openpets-talk-button:disabled {
      background: linear-gradient(135deg, rgba(248, 250, 252, 0.94) 0%, rgba(241, 245, 249, 0.92) 100%);
      border-color: rgba(203, 213, 225, 0.85);
      color: #94a3b8;
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.8);
      cursor: not-allowed;
      animation: processing-breathe 2s ease-in-out infinite;
    }
    .openpets-talk-button.is-processing:hover,
    .openpets-talk-button:disabled:hover {
      transform: none;
      background: linear-gradient(135deg, rgba(248, 250, 252, 0.94) 0%, rgba(241, 245, 249, 0.92) 100%);
      border-color: rgba(203, 213, 225, 0.85);
      color: #94a3b8;
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.8);
    }
    .openpets-check-in-button {
      position: relative;
      color: #4338ca;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
    }
    .openpets-check-in-button:hover {
      transform: scale(1.08);
      background: #f8fafc;
      color: #3730a3;
      border-color: #cbd5e1;
      box-shadow: 0 2px 5px rgba(15, 23, 42, 0.12);
    }
    .openpets-check-in-button:active {
      transform: scale(0.95);
    }
    .openpets-check-in-badge {
      display: none;
      position: absolute;
      top: -5px;
      right: -5px;
      min-width: ${checkInBadgeSizePx}px;
      height: ${checkInBadgeSizePx}px;
      padding: 0 3px;
      box-sizing: border-box;
      border-radius: 999px;
      background: #4338ca;
      border: 1px solid #ffffff;
      color: #ffffff;
      font-size: ${checkInBadgeFontPx}px;
      font-weight: 700;
      line-height: ${checkInBadgeSizePx - 2}px;
      text-align: center;
      align-items: center;
      justify-content: center;
    }
    .openpets-check-in-badge.is-visible {
      display: flex;
    }
    /* Hide the assistant buttons while a transient bubble or the chat UI is
       showing. A pinned plugin HUD is NOT in this list: it never expires, so
       hiding on has-pinned would remove the buttons permanently. */
    .stage:has(.bubble:not(.is-pinned)) .openpets-pet-buttons,
    .stage.has-bubble .openpets-pet-buttons,
    .bubble:not(.is-pinned) ~ .pet-hitbox .openpets-pet-buttons,
    html[data-compact-composer-open="true"] .openpets-pet-buttons,
    html[data-chat-expanded="true"] .openpets-pet-buttons,
    html[data-check-in-expanded="true"] .openpets-pet-buttons {
      display: none !important;
    }
    .pet-hitbox { position: absolute; left: 50%; bottom: ${Math.max(0, petBottom - petWindowHitPadding)}px; z-index: 1; width: ${scaledWidth + petWindowHitPadding * 2}px; height: ${scaledHeight + petWindowHitPadding * 2}px; display: grid; place-items: center; transform: translateX(-50%); transition: bottom 160ms cubic-bezier(0.2, 0, 0, 1); pointer-events: auto; -webkit-app-region: ${petDragRegion}; cursor: grab; }
    .pet-shell { position: relative; width: ${scaledWidth}px; height: ${scaledHeight}px; display: block; opacity: var(--pet-opacity); transition-property: opacity; transition-duration: 180ms; transition-timing-function: cubic-bezier(0.2, 0, 0, 1); pointer-events: auto; -webkit-app-region: ${petDragRegion}; cursor: grab; }
    html[data-flip-x="true"] .pet-shell { transform: scaleX(-1); }
    /* Wayland native drag starts on the CSS drag region without consulting the
       preload, so the preload marks transparent-pixel hovers to lift it. */
    html[data-pet-alpha-transparent="true"] .pet-hitbox,
    html[data-pet-alpha-transparent="true"] .pet-shell { -webkit-app-region: no-drag; }
    .bubble { position: absolute; left: 50%; bottom: ${bubbleBottom}px; z-index: 4; box-sizing: border-box; display: inline-flex; flex-direction: column; width: fit-content; min-width: 92px; max-width: min(220px, calc(100vw - 18px)); max-height: 128px; padding: 10px 12px; background: linear-gradient(135deg, rgba(239, 246, 255, 0.97), rgba(237, 233, 254, 0.96)); color: #172033; font: 760 11px/14px Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; text-align: left; border: 1px solid rgba(255, 255, 255, 0.78); border-radius: 14px; box-shadow: 0 12px 24px rgba(15, 23, 42, 0.16), 0 2px 5px rgba(15, 23, 42, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.82); white-space: normal; overflow-wrap: break-word; word-break: normal; overflow: visible; pointer-events: auto; -webkit-app-region: no-drag; opacity: 1; transform: translateX(-50%) scale(var(--bubble-scale, 1)); transform-origin: 64% 100%; animation: bubble-in 180ms cubic-bezier(0.2, 0, 0, 1); }
    .bubble[data-dismiss-token] { cursor: pointer; }
    .bubble::after { content: ""; position: absolute; left: 64%; bottom: -7px; width: 12px; height: 12px; background: inherit; border-right: 1px solid rgba(255, 255, 255, 0.56); border-bottom: 1px solid rgba(255, 255, 255, 0.56); border-bottom-right-radius: 3px; transform: translateX(-50%) rotate(45deg); box-shadow: 3px 3px 7px rgba(15, 23, 42, 0.08); }
    .bubble-header { display: inline-flex; align-items: center; min-width: 0; gap: 7px; color: currentColor; font: 780 11px/14px Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; letter-spacing: 0.01em; }
    .bubble-status-icon { position: relative; display: inline-flex; align-items: center; justify-content: center; flex: 0 0 18px; width: 18px; min-width: 18px; height: 18px; border-radius: 999px; background: #3b82f6; color: #fff; font: 900 12px/18px Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; text-align: center; box-shadow: inset 0 1px 2px rgba(255, 255, 255, 0.28), 0 2px 7px rgba(59, 130, 246, 0.3); }
    .bubble-status-icon::before { content: attr(data-icon); display: block; width: 18px; height: 18px; line-height: 18px; text-align: center; transform: none; }
    .bubble-status-icon.has-svg::before { content: none; }
    .bubble-status-icon svg { display: block; width: 14px; height: 14px; color: currentColor; }
    .bubble-status-icon img { display: block; width: 14px; height: 14px; object-fit: contain; }
    .bubble-status-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .bubble-divider { height: 1px; width: 100%; margin: 8px 0; background: rgba(30, 58, 138, 0.12); }
    .bubble-body { min-width: 0; width: 100%; color: #172033; font: 720 10.5px/13.5px Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", "Malgun Gothic", "Apple SD Gothic Neo", "PingFang SC", "PingFang TC", "Microsoft YaHei", "Microsoft JhengHei", "Noto Sans CJK JP", "Noto Sans CJK KR", "Noto Sans CJK SC", "Noto Sans CJK TC", sans-serif; }
    .bubble-text { display: -webkit-box; min-width: 0; overflow: hidden; -webkit-line-clamp: 4; -webkit-box-orient: vertical; text-wrap: normal; overflow-wrap: break-word; }
    .bubble.is-status-only { max-width: min(156px, calc(100vw - 18px)); padding: 8px 11px; border-radius: 999px; }
    .bubble.is-status-only .bubble-header { display: grid; grid-template-columns: 18px minmax(0, auto); align-items: center; justify-content: center; }
    .bubble.is-message-only { border-radius: 14px 14px 3px 14px; }
    .bubble.has-actions { min-width: min(176px, calc(100vw - 18px)); }
    .bubble.is-reviewable { max-width: min(340px, calc(100vw - 18px)); max-height: min(72vh, 520px); }
    .bubble.is-reviewable .bubble-body { max-height: min(30vh, 300px); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: rgba(100, 116, 139, 0.55) transparent; }
    .bubble.is-reviewable .bubble-text { display: block; overflow: visible; white-space: pre-wrap; -webkit-line-clamp: unset; -webkit-box-orient: initial; font: 620 13px/18px Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", "Malgun Gothic", "Apple SD Gothic Neo", "PingFang SC", "PingFang TC", "Microsoft YaHei", "Microsoft JhengHei", "Noto Sans CJK JP", "Noto Sans CJK KR", "Noto Sans CJK SC", "Noto Sans CJK TC", sans-serif; }
    .bubble.is-reviewable .bubble-actions { flex-wrap: wrap; }
    .bubble.is-reviewable .bubble-action { min-height: 44px; padding: 10px 12px; font: 720 12px/16px Inter, ui-sans-serif, system-ui, sans-serif; white-space: normal; overflow: visible; text-overflow: clip; overflow-wrap: anywhere; }
    .bubble.is-reviewable .bubble-input-control { min-height: 44px; padding: 10px 12px; font: 650 12px/16px Inter, ui-sans-serif, system-ui, sans-serif; }
    .bubble.is-reviewable .bubble-action:focus-visible { outline: 3px solid #1d4ed8; outline-offset: 2px; box-shadow: 0 0 0 2px #fff; }
    .bubble.is-reviewable .bubble-input-control:focus-visible { outline: 3px solid #1d4ed8; outline-offset: 2px; box-shadow: 0 0 0 2px #fff; }
    .bubble.is-reviewable .bubble-action.is-danger { background: #b91c1c; color: #fff; }
    .bubble.is-reviewable .bubble-action.is-danger:hover { background: #991b1b; }
    .bubble.is-reviewable [data-bubble-action="continue-in-claude"] { flex: 1 0 100%; }
    .bubble.is-long-message { max-width: min(220px, calc(100vw - 18px)); max-height: 138px; }
    .bubble.is-long-message .bubble-text { -webkit-line-clamp: 6; font-size: 10px; line-height: 13px; }
    .bubble.is-very-long-message { max-width: min(220px, calc(100vw - 18px)); max-height: 156px; }
    .bubble.is-very-long-message .bubble-text { -webkit-line-clamp: 8; font-size: 9.5px; line-height: 12.5px; }
    .bubble.is-busy .bubble-status-icon { background: #3b82f6; box-shadow: inset 0 1px 2px rgba(255, 255, 255, 0.28), 0 2px 7px rgba(59, 130, 246, 0.34); }
    .bubble.is-waiting .bubble-status-icon { background: #f59e0b; box-shadow: inset 0 1px 2px rgba(255, 255, 255, 0.28), 0 2px 7px rgba(245, 158, 11, 0.34); }
    .bubble.is-success .bubble-status-icon { background: #10b981; box-shadow: inset 0 1px 2px rgba(255, 255, 255, 0.28), 0 2px 7px rgba(16, 185, 129, 0.34); }
    .bubble.is-error .bubble-status-icon { background: #ef4444; box-shadow: inset 0 1px 2px rgba(255, 255, 255, 0.28), 0 2px 7px rgba(239, 68, 68, 0.34); }
    .bubble.is-info .bubble-status-icon { background: #38bdf8; box-shadow: inset 0 1px 2px rgba(255, 255, 255, 0.28), 0 2px 7px rgba(56, 189, 248, 0.34); }
    .bubble-status-icon.is-success { background: #10b981; box-shadow: inset 0 1px 2px rgba(255, 255, 255, 0.28), 0 2px 7px rgba(16, 185, 129, 0.34); }
    .bubble-status-icon.is-error { background: #ef4444; box-shadow: inset 0 1px 2px rgba(255, 255, 255, 0.28), 0 2px 7px rgba(239, 68, 68, 0.34); }
    .bubble-status-icon.is-warning { background: #f59e0b; box-shadow: inset 0 1px 2px rgba(255, 255, 255, 0.28), 0 2px 7px rgba(245, 158, 11, 0.34); }
    .bubble-status-icon.is-info { background: #38bdf8; box-shadow: inset 0 1px 2px rgba(255, 255, 255, 0.28), 0 2px 7px rgba(56, 189, 248, 0.34); }
    .bubble.is-busy .bubble-status-icon::before { content: ""; position: absolute; inset: 0; width: 18px; height: 18px; background: radial-gradient(circle at 50% 50%, #fff 0 4px, transparent 4.5px); animation: status-pulse 820ms ease-in-out infinite; }
    .bubble.is-waiting .bubble-status-icon::before { content: ""; position: absolute; left: 3px; top: 3px; box-sizing: border-box; width: 12px; height: 12px; border: 2px solid rgba(255, 255, 255, 0.96); border-top-color: rgba(255, 255, 255, 0.28); border-radius: 999px; }
    .bubble.is-plugin { gap: 6px; }
    .bubble.is-plugin .bubble-markdown strong { font-weight: 860; }
    .bubble.is-plugin .bubble-markdown em { font-style: italic; }
    .bubble.is-plugin .bubble-markdown code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 9.5px; background: rgba(30, 58, 138, 0.08); border-radius: 4px; padding: 0 3px; }
    .bubble-media { display: block; max-width: 96px; max-height: 64px; margin: 0 auto 2px; pointer-events: none; }
    .bubble.has-media { max-width: min(232px, calc(100vw - 18px)); max-height: 224px; }
    .bubble.is-link { cursor: pointer; }
    .bubble-media-preview { display: block; max-width: 100%; max-height: 150px; margin: 0 auto 2px; border-radius: 8px; pointer-events: none; object-fit: contain; }
    .bubble-plugin-icon { display: inline-block; font-size: 13px; line-height: 14px; margin-bottom: 2px; }
    .bubble-hud-item-icon, .bubble-plugin-icon, .bubble-status-icon::before, .bubble-action [aria-hidden="true"] { font-family: "OpenPets Emoji", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", system-ui, sans-serif; }
    .bubble-actions { display: flex; flex-wrap: nowrap; gap: 5px; width: 100%; margin-top: 6px; min-width: 0; }
    .bubble-action { flex: 1 1 0; min-width: 0; border: 0; border-radius: 8px; padding: 4px 7px; font: 760 10px/12px Inter, ui-sans-serif, system-ui, sans-serif; background: rgba(30, 58, 138, 0.10); color: #172033; cursor: pointer; pointer-events: auto; -webkit-app-region: no-drag; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .bubble-action:hover { background: rgba(30, 58, 138, 0.18); }
    .bubble-action.is-primary { background: #2563eb; color: #fff; }
    .bubble-action.is-primary:hover { background: #1d4ed8; }
    .bubble-action.is-danger { background: #ef4444; color: #fff; }
    .bubble-action.is-danger:hover { background: #dc2626; }
    .bubble-input { display: flex; gap: 5px; margin-top: 6px; align-items: center; }
    .bubble-input-control { box-sizing: border-box; flex: 1 1 auto; min-width: 0; border: 1px solid rgba(30, 58, 138, 0.25); border-radius: 8px; padding: 4px 7px; font: 700 10px/12px Inter, ui-sans-serif, system-ui, sans-serif; background: rgba(255, 255, 255, 0.9); color: #172033; pointer-events: auto; -webkit-app-region: no-drag; }
    .bubble.is-pinned {
      position: absolute;
      left: 50%;
      bottom: 6px;
      z-index: 4;
      width: 188px;
      max-width: calc((100% - 16px) / ${hudScale});
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 7px 9px;
      background: linear-gradient(135deg, rgba(248, 250, 252, 0.94), rgba(226, 232, 240, 0.92));
      color: #334155;
      border: 1px solid rgba(255, 255, 255, 0.72);
      border-radius: 12px;
      box-shadow: 0 6px 16px rgba(15, 23, 42, 0.12), 0 1px 3px rgba(15, 23, 42, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.65);
      backdrop-filter: blur(10px);
      text-align: center;
      max-height: none;
      animation: pinned-bubble-in 200ms cubic-bezier(0.2, 0, 0, 1);
      transform: translateX(-50%) scale(${hudScale});
      transform-origin: bottom center;
    }
    @keyframes pinned-bubble-in { from { opacity: 0; transform: translateX(-50%) translateY(4px) scale(${hudScale * 0.96}); } to { opacity: 1; transform: translateX(-50%) translateY(0) scale(${hudScale}); } }
    .bubble.is-pinned::after { content: none !important; }
    .bubble.is-pinned .bubble-body { width: 100%; text-align: center; }
    .bubble.is-pinned .bubble-text { display: inline-block; -webkit-line-clamp: unset; -webkit-box-orient: initial; white-space: pre; overflow-wrap: normal; word-break: keep-all; font: 800 10px/13px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace; letter-spacing: -0.03em; color: #334155; text-align: left; }
    .bubble.is-pinned .bubble-actions { display: flex; flex-direction: row; flex-wrap: nowrap; gap: 4px; width: 100%; margin-top: 5px; justify-content: center; }
    .bubble.is-pinned .bubble-action { flex: 1 1 auto; min-width: 0; padding: 3px 6px; font-size: 9px; font-weight: 700; line-height: 11px; border-radius: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: center; background: rgba(30, 58, 138, 0.08); color: #1e293b; transition: background 150ms ease; }
    .bubble.is-pinned .bubble-action:hover { background: rgba(30, 58, 138, 0.14); }
    .bubble.is-pinned .bubble-action.is-primary { background: #2563eb; color: #ffffff; }
    .bubble.is-pinned .bubble-action.is-primary:hover { background: #1d4ed8; }
    .bubble.is-pinned .bubble-action.is-danger { background: #ef4444; color: #ffffff; }
    .bubble.is-pinned .bubble-action.is-danger:hover { background: #dc2626; }
    .bubble.is-pinned.accent-blue { background: linear-gradient(135deg, rgba(219, 234, 254, 0.94), rgba(191, 219, 254, 0.92)); }
    .bubble.is-pinned.accent-purple { background: linear-gradient(135deg, rgba(237, 233, 254, 0.94), rgba(221, 214, 254, 0.92)); }
    .bubble.is-pinned.accent-green { background: linear-gradient(135deg, rgba(220, 252, 231, 0.94), rgba(187, 247, 208, 0.92)); }
    .bubble.is-pinned.accent-amber { background: linear-gradient(135deg, rgba(254, 243, 199, 0.94), rgba(253, 230, 138, 0.92)); }
    .bubble.is-pinned.accent-red { background: linear-gradient(135deg, rgba(254, 226, 226, 0.94), rgba(254, 202, 202, 0.92)); }
    .bubble.is-pinned.accent-pink { background: linear-gradient(135deg, rgba(252, 231, 243, 0.94), rgba(251, 207, 232, 0.92)); }
    .bubble.is-pinned.accent-slate { background: linear-gradient(135deg, rgba(241, 245, 249, 0.94), rgba(226, 232, 240, 0.92)); }
    .stage.has-pinned .pet-hitbox { bottom: calc(${Math.max(0, petBottom - petWindowHitPadding)}px + var(--pinned-hud-lift)); }
    .stage.has-pinned .bubble:not(.is-pinned) { bottom: calc(${bubbleBottom}px + var(--pinned-hud-lift)); }
    .stage.has-pinned ~ .openpets-compact-composer { bottom: calc(${compactComposerBottom}px + var(--pinned-hud-lift)); }
    .stage.has-pinned ~ .openpets-chat-panel,
    .stage.has-pinned ~ .openpets-check-in-panel { bottom: calc(${chatPanelBottom}px + var(--pinned-hud-lift)); }
    .bubble.is-plugin.accent-blue { background: linear-gradient(135deg, rgba(219, 234, 254, 0.97), rgba(191, 219, 254, 0.94)); }
    .bubble.is-plugin.accent-purple { background: linear-gradient(135deg, rgba(237, 233, 254, 0.97), rgba(221, 214, 254, 0.94)); }
    .bubble.is-plugin.accent-green { background: linear-gradient(135deg, rgba(220, 252, 231, 0.97), rgba(187, 247, 208, 0.94)); }
    .bubble.is-plugin.accent-amber { background: linear-gradient(135deg, rgba(254, 243, 199, 0.97), rgba(253, 230, 138, 0.94)); }
    .bubble.is-plugin.accent-red { background: linear-gradient(135deg, rgba(254, 226, 226, 0.97), rgba(254, 202, 202, 0.94)); }
    .bubble.is-plugin.accent-pink { background: linear-gradient(135deg, rgba(252, 231, 243, 0.97), rgba(251, 207, 232, 0.94)); }
    .bubble.is-plugin.accent-slate { background: linear-gradient(135deg, rgba(241, 245, 249, 0.97), rgba(226, 232, 240, 0.94)); }
    .bubble-hud {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px 8px;
      width: 100%;
      margin: 2px 0;
      box-sizing: border-box;
    }
    .bubble-hud.items-1 {
      grid-template-columns: 1fr;
    }
    .bubble-hud.items-3 .bubble-hud-item:last-child {
      grid-column: span 2;
    }
    .bubble-hud-item {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      width: 100%;
    }
    .bubble-hud-item-icon {
      flex: 0 0 12px;
      width: 12px;
      height: 12px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 11px;
      line-height: 1;
      font-family: "OpenPets Emoji", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", system-ui, sans-serif;
    }
    .bubble-hud-item-icon img, .bubble-hud-item-icon svg {
      width: 12px;
      height: 12px;
      object-fit: contain;
      display: block;
    }
    .bubble-hud-item-content {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .bubble-hud-item-meta {
      display: flex;
      justify-content: flex-start;
      align-items: baseline;
      gap: 2px;
      font-size: 8px;
      font-weight: 700;
      line-height: 1;
      color: #475569;
    }
    .bubble-hud-item-label {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .bubble-hud-item-bar {
      height: 4px;
      background: rgba(71, 85, 105, 0.15);
      border-radius: 99px;
      overflow: hidden;
      position: relative;
      width: 100%;
    }
    .bubble-hud-item-fill {
      height: 100%;
      border-radius: 99px;
      width: 0%;
      transition: width 200ms ease;
    }
    .bubble-hud-item-fill.tone-amber { background: #d97706; }
    .bubble-hud-item-fill.tone-blue { background: #2563eb; }
    .bubble-hud-item-fill.tone-green { background: #16a34a; }
    .bubble-hud-item-fill.tone-pink { background: #db2777; }
    .bubble-hud-item-fill.tone-slate { background: #475569; }
    .bubble-hud-item-fill.tone-red { background: #dc2626; }
    ${createBubbleThemeCss(buttonPreferences.bubbleTheme)}
    /* --- In-Pet Compact Composer --- */
    .openpets-compact-composer {
      position: absolute;
      left: 50%;
      bottom: ${compactComposerBottom}px;
      transform: translateX(-50%);
       width: calc(100% - ${compactComposerGeometry.horizontalInset * 2}px);
       max-width: ${compactComposerGeometry.maxWidth}px;
       max-height: ${compactComposerGeometry.maxHeight}px;
      box-sizing: border-box;
      display: none;
      flex-direction: column;
       gap: ${compactComposerGeometry.gap}px;
       padding: ${compactComposerGeometry.paddingY}px ${compactComposerGeometry.paddingX}px;
      background: linear-gradient(135deg, rgba(255, 255, 255, 0.98) 0%, rgba(240, 245, 255, 0.96) 55%, rgba(237, 233, 254, 0.95) 100%);
      color: #172033;
      border: 1px solid rgba(255, 255, 255, 0.85);
      border-radius: 14px;
      box-shadow: 0 12px 24px rgba(15, 23, 42, 0.14), 0 2px 6px rgba(15, 23, 42, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.95);
      backdrop-filter: ${compactComposerBackdropFilter};
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      pointer-events: auto;
      -webkit-app-region: no-drag;
      z-index: 10;
      opacity: 0;
      color-scheme: light;
    }
    .openpets-compact-composer::after {
      content: "";
      position: absolute;
      left: 50%;
      bottom: -6px;
      width: 11px;
      height: 11px;
      background: #eef3ff;
      border-right: 1px solid rgba(203, 213, 225, 0.75);
      border-bottom: 1px solid rgba(203, 213, 225, 0.75);
      border-bottom-right-radius: 3px;
      transform: translateX(-50%) rotate(45deg);
      box-shadow: 2px 2px 4px rgba(15, 23, 42, 0.06);
    }
    html[data-compact-composer-open="true"]:not([data-chat-expanded="true"]) .openpets-compact-composer {
      display: flex;
      opacity: 1;
      animation: bubble-in 180ms cubic-bezier(0.2, 0, 0, 1) forwards;
    }
    html[data-compact-composer-open="true"] .bubble:not(.is-pinned),
    html[data-chat-expanded="true"] .bubble:not(.is-pinned),
    html[data-check-in-expanded="true"] .bubble:not(.is-pinned) {
      display: none !important;
    }
    .compact-composer-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      user-select: none;
    }
    .compact-composer-title {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11px;
      font-weight: 780;
      color: #1e293b;
      letter-spacing: -0.01em;
      min-width: 0;
    }
    .compact-composer-status-dot {
      width: 5px;
      height: 5px;
      border-radius: 50%;
      background: #f59e0b;
      animation: status-pulse 800ms infinite ease-in-out;
    }
    .compact-composer-actions {
      display: flex;
      align-items: center;
      gap: 3px;
    }
    .compact-composer-btn {
      width: 18px;
      height: 18px;
      padding: 0;
      border: 1px solid rgba(148, 163, 184, 0.25);
      border-radius: 5px;
      background: rgba(255, 255, 255, 0.7);
      color: #64748b;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      pointer-events: auto;
      -webkit-app-region: no-drag;
      transition: all 120ms ease;
    }
    .compact-composer-btn:hover {
      background: #ffffff;
      color: #0f172a;
      border-color: rgba(148, 163, 184, 0.4);
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
    }
    .compact-composer-btn.is-open-chat:hover {
      color: #2563eb;
      background: #eff6ff;
      border-color: rgba(59, 130, 246, 0.4);
    }
    .compact-composer-btn.is-close:hover {
      color: #ef4444;
      background: #fef2f2;
      border-color: rgba(239, 68, 68, 0.4);
    }
    .compact-composer-form {
      display: flex;
      align-items: flex-end;
      gap: 5px;
      position: relative;
    }
    .compact-composer-textarea {
      box-sizing: border-box;
      flex: 1 1 auto;
      min-width: 0;
      min-height: 28px;
       max-height: ${compactComposerGeometry.textareaMaxHeight}px;
      padding: 5px 8px;
      border: 1px solid rgba(203, 213, 225, 0.85);
      border-radius: 9px;
      background: rgba(255, 255, 255, 0.96);
      color: #0f172a;
      font-family: inherit;
      font-size: 11px;
      line-height: 14.5px;
      resize: none;
      outline: none;
      pointer-events: auto;
      -webkit-app-region: no-drag;
      box-shadow: inset 0 1px 2px rgba(15, 23, 42, 0.04);
      transition: border-color 140ms ease, box-shadow 140ms ease;
    }
    .compact-composer-textarea:focus {
      border-color: #3b82f6;
      box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.2), inset 0 1px 2px rgba(15, 23, 42, 0.04);
    }
    .compact-composer-textarea::placeholder {
      color: #94a3b8;
    }
    .compact-composer-send-btn, .compact-composer-cancel-btn {
      width: 28px;
      height: 28px;
      padding: 0;
      border-radius: 9px;
      border: none;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      cursor: pointer;
      pointer-events: auto;
      -webkit-app-region: no-drag;
      transition: all 120ms ease;
    }
    .compact-composer-send-btn {
      background: linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%);
      color: #ffffff;
      box-shadow: 0 2px 5px rgba(37, 99, 235, 0.28);
    }
    .compact-composer-send-btn:hover:not(:disabled) {
      background: linear-gradient(135deg, #1d4ed8 0%, #1e40af 100%);
      box-shadow: 0 3px 7px rgba(37, 99, 235, 0.38);
      transform: scale(1.03);
    }
    .compact-composer-send-btn:disabled {
      background: rgba(203, 213, 225, 0.45);
      color: #94a3b8;
      box-shadow: none;
      cursor: not-allowed;
      transform: none;
    }
    .compact-composer-cancel-btn {
      background: #fee2e2;
      border: 1px solid rgba(239, 68, 68, 0.35);
      color: #dc2626;
    }
    .compact-composer-cancel-btn:hover {
      background: #fecaca;
      color: #b91c1c;
    }
    .compact-composer-error {
       box-sizing: border-box;
       max-height: ${compactComposerGeometry.errorMaxHeight}px;
       overflow: hidden;
      font-size: 10px;
      font-weight: 600;
      color: #b91c1c;
      background: #fef2f2;
      border: 1px solid rgba(239, 68, 68, 0.3);
      border-radius: 6px;
      padding: 3px 6px;
      line-height: 1.3;
    }
    ${createSessionOverlayCss(scaledHeight)}
    /* --- In-Pet Attached Chat Panel --- */
    .openpets-chat-panel {
      position: absolute;
      bottom: ${chatPanelBottom}px;
      left: 50%;
      transform: translateX(-50%);
      transform-origin: 50% 100%;
      width: ${defaultPetChatPanelLayout.width}px;
      min-height: ${defaultPetChatPanelLayout.minHeight}px;
      max-height: ${defaultPetChatPanelLayout.maxHeight}px;
      height: fit-content;
      z-index: 100;
      box-sizing: border-box;
      display: none;
      flex-direction: column;
      background: linear-gradient(135deg, rgba(255, 255, 255, 0.98) 0%, rgba(240, 245, 255, 0.96) 55%, rgba(237, 233, 254, 0.95) 100%);
      color: #0f172a;
      border: 1px solid rgba(226, 232, 240, 0.95);
      border-radius: 20px;
      box-shadow: 0 24px 48px -12px rgba(15, 23, 42, 0.18), 0 4px 12px rgba(15, 23, 42, 0.08), inset 0 1px 0 rgba(255, 255, 255, 1);
      backdrop-filter: blur(20px);
      overflow: visible;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      pointer-events: auto;
      -webkit-app-region: no-drag;
      opacity: 0;
      color-scheme: light;
    }
    html[data-chat-expanded="true"] .openpets-chat-panel {
      display: flex;
      opacity: 1;
      animation: chat-panel-enter 220ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
    }
    .openpets-chat-panel::after {
      content: "";
      position: absolute;
      left: 50%;
      bottom: -6px;
      width: 12px;
      height: 12px;
      background: #ede9fe;
      border-right: 1px solid rgba(226, 232, 240, 0.95);
      border-bottom: 1px solid rgba(226, 232, 240, 0.95);
      border-bottom-right-radius: 3px;
      transform: translateX(-50%) rotate(45deg);
      box-shadow: 3px 3px 6px rgba(15, 23, 42, 0.08);
      z-index: 1;
    }
    .chat-header {
      height: 46px;
      padding: 0 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid rgba(226, 232, 240, 0.9);
      border-top-left-radius: 19px;
      border-top-right-radius: 19px;
      background: rgba(248, 250, 252, 0.8);
      flex-shrink: 0;
      user-select: none;
    }
    .chat-header-left {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .chat-avatar {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 13px;
      color: #fff;
      flex-shrink: 0;
    }
    .chat-title {
      font-size: 13px;
      font-weight: 780;
      color: #0f172a;
      letter-spacing: -0.01em;
      white-space: nowrap;
    }
    .chat-status-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 7px;
      border-radius: 999px;
      background: #ffffff;
      font-size: 10px;
      font-weight: 600;
      color: #475569;
      border: 1px solid rgba(203, 213, 225, 0.7);
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 130px;
    }
    .chat-status-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #10b981;
      flex-shrink: 0;
    }
    .chat-status-pill.is-thinking .chat-status-dot { background: #f59e0b; animation: status-pulse 800ms infinite ease-in-out; }
    .chat-status-pill.is-acting .chat-status-dot { background: #3b82f6; animation: status-pulse 800ms infinite ease-in-out; }
    .chat-status-pill.is-responding .chat-status-dot { background: #8b5cf6; animation: status-pulse 800ms infinite ease-in-out; }
    .chat-status-pill.is-voice .chat-status-dot { background: #ec4899; animation: status-pulse 600ms infinite ease-in-out; }
    .chat-header-right {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    .chat-voice-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 9px;
      border-radius: 999px;
      border: 1px solid rgba(203, 213, 225, 0.8);
      background: #ffffff;
      color: #334155;
      font-size: 11px;
      font-weight: 600;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
      cursor: pointer;
      pointer-events: auto;
      -webkit-app-region: no-drag;
      transition: all 140ms ease;
    }
    .chat-voice-btn:hover {
      background: #f1f5f9;
      border-color: #cbd5e1;
      color: #0f172a;
    }
    .chat-voice-btn.is-active {
      background: linear-gradient(135deg, rgba(252, 231, 243, 0.95) 0%, rgba(243, 232, 255, 0.95) 100%);
      border-color: rgba(236, 72, 153, 0.4);
      color: #db2777;
    }
    .chat-voice-btn.is-muted {
      background: #fee2e2;
      border-color: rgba(239, 68, 68, 0.35);
      color: #dc2626;
    }
    .chat-close-btn {
      width: 26px;
      height: 26px;
      border-radius: 50%;
      border: none;
      background: transparent;
      color: #64748b;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      pointer-events: auto;
      -webkit-app-region: no-drag;
      transition: all 140ms ease;
    }
    .chat-close-btn:hover {
      background: rgba(148, 163, 184, 0.16);
      color: #0f172a;
    }
    .chat-voice-banner {
      padding: 7px 14px;
      background: linear-gradient(90deg, rgba(239, 246, 255, 0.95) 0%, rgba(243, 232, 255, 0.95) 100%);
      border-bottom: 1px solid rgba(191, 219, 254, 0.8);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      font-size: 11px;
      font-weight: 550;
      color: #1d4ed8;
      flex-shrink: 0;
    }
    .chat-voice-banner-info {
      display: flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
    }
    .chat-voice-wave {
      display: flex;
      align-items: center;
      gap: 2px;
      height: 12px;
    }
    .chat-voice-bar {
      width: 2.5px;
      height: 100%;
      background: #3b82f6;
      border-radius: 99px;
      animation: voice-wave 1s ease-in-out infinite;
    }
    .chat-voice-bar:nth-child(2) { animation-delay: 0.15s; }
    .chat-voice-bar:nth-child(3) { animation-delay: 0.3s; }
    .chat-voice-bar:nth-child(4) { animation-delay: 0.45s; }
    .chat-voice-actions {
      display: flex;
      align-items: center;
      gap: 5px;
    }
    .chat-voice-action-btn {
      padding: 2px 7px;
      border-radius: 6px;
      border: 1px solid rgba(191, 219, 254, 0.8);
      background: #ffffff;
      color: #1e40af;
      font-size: 10px;
      font-weight: 600;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
      cursor: pointer;
      pointer-events: auto;
      -webkit-app-region: no-drag;
      transition: background 120ms ease;
    }
    .chat-voice-action-btn:hover {
      background: #eff6ff;
    }
    .chat-voice-action-btn.is-end {
      background: #fee2e2;
      border-color: rgba(239, 68, 68, 0.35);
      color: #b91c1c;
    }
    .chat-voice-action-btn.is-end:hover {
      background: #fecaca;
    }
    .chat-transcript {
      flex: 1 1 auto;
      overflow-y: auto;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-height: 0;
      scrollbar-width: thin;
      scrollbar-color: rgba(148, 163, 184, 0.35) transparent;
    }
    .chat-transcript::-webkit-scrollbar {
      width: 5px;
    }
    .chat-transcript::-webkit-scrollbar-thumb {
      background: rgba(148, 163, 184, 0.3);
      border-radius: 99px;
    }
    .chat-transcript::-webkit-scrollbar-thumb:hover {
      background: rgba(148, 163, 184, 0.5);
    }
    .chat-empty {
      margin: auto 0;
      text-align: center;
      padding: 20px 10px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
    }
    .chat-empty-icon {
      font-size: 28px;
      line-height: 1;
      margin-bottom: 2px;
    }
    .chat-empty-title {
      font-size: 13px;
      font-weight: 780;
      color: #0f172a;
    }
    .chat-empty-subtitle {
      font-size: 11px;
      color: #64748b;
      max-width: 240px;
      line-height: 1.4;
    }
    .chat-msg {
      display: flex;
      flex-direction: column;
      max-width: 88%;
      animation: msg-appear 160ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
    }
    .chat-msg.is-user {
      align-self: flex-end;
    }
    .chat-msg.is-assistant {
      align-self: flex-start;
      max-width: 92%;
    }
    .chat-msg-bubble {
      padding: 8px 12px;
      font-size: 12px;
      line-height: 16.5px;
      word-break: break-word;
      white-space: pre-wrap;
    }
    .chat-msg.is-user .chat-msg-bubble {
      background: linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%);
      color: #ffffff;
      border-radius: 14px 14px 2px 14px;
      box-shadow: 0 2px 6px rgba(37, 99, 235, 0.22);
    }
    .chat-msg.is-assistant .chat-msg-bubble {
      background: #ffffff;
      border: 1px solid rgba(226, 232, 240, 0.95);
      color: #1e293b;
      border-radius: 14px 14px 14px 2px;
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
      white-space: normal;
    }
    .chat-msg.is-assistant .chat-msg-bubble p {
      margin: 0 0 6px;
    }
    .chat-msg.is-assistant .chat-msg-bubble p:last-child {
      margin-bottom: 0;
    }
    .chat-msg.is-assistant .chat-msg-bubble strong {
      font-weight: 780;
      color: #0f172a;
    }
    .chat-msg.is-assistant .chat-msg-bubble em {
      font-style: italic;
    }
    .chat-msg.is-assistant .chat-msg-bubble ul, .chat-msg.is-assistant .chat-msg-bubble ol {
      margin: 4px 0 6px 16px;
      padding: 0;
    }
    .chat-msg.is-assistant .chat-msg-bubble li {
      margin-bottom: 2px;
    }
    .chat-code-inline {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 11px;
      font-weight: 600;
      background: rgba(241, 245, 249, 0.95);
      border: 1px solid rgba(203, 213, 225, 0.7);
      border-radius: 4px;
      padding: 1px 4px;
      color: #2563eb;
    }
    .chat-code-block {
      margin: 6px 0;
      padding: 8px 10px;
      background: #f8fafc;
      border: 1px solid rgba(226, 232, 240, 0.95);
      border-radius: 8px;
      overflow-x: auto;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 11px;
      line-height: 15px;
      color: #0f172a;
      white-space: pre;
    }
    .chat-typing-cursor {
      display: inline-block;
      width: 5px;
      height: 12px;
      background: #2563eb;
      border-radius: 1px;
      vertical-align: -1px;
      margin-left: 2px;
      animation: cursor-blink 750ms infinite;
    }
    .chat-action-card {
      align-self: stretch;
      padding: 6px 10px;
      background: #ffffff;
      border: 1px solid rgba(226, 232, 240, 0.95);
      border-radius: 10px;
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 11px;
      color: #475569;
    }
    .chat-action-left {
      display: flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
    }
    .chat-action-icon {
      width: 14px;
      height: 14px;
      flex-shrink: 0;
      color: #64748b;
    }
    .chat-action-name {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-weight: 650;
      color: #0f172a;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .chat-action-badge {
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      padding: 1px 5px;
      border-radius: 4px;
      flex-shrink: 0;
    }
    .chat-action-badge.is-running { background: #eff6ff; color: #2563eb; border: 1px solid rgba(59, 130, 246, 0.25); }
    .chat-action-badge.is-completed { background: #ecfdf5; color: #059669; border: 1px solid rgba(16, 185, 129, 0.25); }
    .chat-action-badge.is-failed, .chat-action-badge.is-rejected { background: #fef2f2; color: #dc2626; border: 1px solid rgba(239, 68, 68, 0.25); }
    .chat-error-banner {
      margin: 4px 14px;
      padding: 7px 10px;
      background: #fef2f2;
      border: 1px solid rgba(239, 68, 68, 0.3);
      border-radius: 8px;
      font-size: 11px;
      font-weight: 600;
      color: #b91c1c;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .chat-suggestions {
      padding: 2px 14px 8px;
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      flex-shrink: 0;
    }
    .chat-chip {
      padding: 4px 9px;
      background: #ffffff;
      border: 1px solid rgba(203, 213, 225, 0.8);
      border-radius: 999px;
      font-size: 11px;
      font-weight: 550;
      color: #334155;
      cursor: pointer;
      pointer-events: auto;
      -webkit-app-region: no-drag;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
      transition: all 120ms ease;
      user-select: none;
    }
    .chat-chip:hover {
      background: #eff6ff;
      border-color: rgba(59, 130, 246, 0.4);
      color: #1d4ed8;
      transform: translateY(-1px);
      box-shadow: 0 2px 4px rgba(37, 99, 235, 0.12);
    }
    .chat-composer {
      padding: 10px 14px 14px;
      border-top: 1px solid rgba(226, 232, 240, 0.9);
      border-bottom-left-radius: 19px;
      border-bottom-right-radius: 19px;
      background: rgba(248, 250, 252, 0.85);
      display: flex;
      align-items: flex-end;
      gap: 8px;
      flex-shrink: 0;
    }
    .chat-input-wrapper {
      flex: 1 1 auto;
      position: relative;
      min-width: 0;
    }
    .chat-textarea {
      width: 100%;
      min-height: 36px;
      max-height: 96px;
      padding: 8px 11px;
      box-sizing: border-box;
      border: 1px solid rgba(203, 213, 225, 0.9);
      border-radius: 12px;
      background: #ffffff;
      color: #0f172a;
      font-family: inherit;
      font-size: 12px;
      line-height: 16px;
      resize: none;
      outline: none;
      pointer-events: auto;
      -webkit-app-region: no-drag;
      box-shadow: inset 0 1px 2px rgba(15, 23, 42, 0.03);
      transition: border-color 140ms ease, box-shadow 140ms ease;
    }
    .chat-textarea:focus {
      border-color: #3b82f6;
      box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.2), inset 0 1px 2px rgba(15, 23, 42, 0.03);
    }
    .chat-textarea::placeholder {
      color: #94a3b8;
    }
    .chat-send-btn, .chat-cancel-turn-btn {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      border: none;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      cursor: pointer;
      pointer-events: auto;
      -webkit-app-region: no-drag;
      transition: all 140ms ease;
    }
    .chat-send-btn {
      background: linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%);
      color: #ffffff;
      box-shadow: 0 2px 5px rgba(37, 99, 235, 0.28);
    }
    .chat-send-btn:hover:not(:disabled) {
      background: linear-gradient(135deg, #1d4ed8 0%, #1e40af 100%);
      box-shadow: 0 3px 8px rgba(37, 99, 235, 0.35);
      transform: scale(1.02);
    }
    .chat-send-btn:disabled {
      background: rgba(203, 213, 225, 0.45);
      color: #94a3b8;
      box-shadow: none;
      cursor: not-allowed;
      transform: none;
    }
    .chat-cancel-turn-btn {
      background: #fee2e2;
      border: 1px solid rgba(239, 68, 68, 0.35);
      color: #dc2626;
    }
    .chat-cancel-turn-btn:hover {
      background: #fecaca;
      color: #b91c1c;
    }
    /* --- In-Pet Manager Check-in Panel --- */
    .openpets-check-in-panel {
      position: absolute;
      bottom: ${chatPanelBottom}px;
      left: 50%;
      transform: translateX(-50%);
      transform-origin: 50% 100%;
      width: ${defaultPetChatPanelLayout.width}px;
      min-height: 0;
      max-height: 520px;
      height: fit-content;
      z-index: 100;
      box-sizing: border-box;
      display: none;
      flex-direction: column;
      background: #ffffff;
      color: #0f172a;
      border: 1px solid rgba(226, 232, 240, 0.95);
      border-radius: 16px;
      box-shadow: 0 10px 24px rgba(15, 23, 42, 0.12);
      overflow: visible;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      pointer-events: auto;
      -webkit-app-region: no-drag;
      opacity: 0;
      color-scheme: light;
    }
    html[data-check-in-expanded="true"] .openpets-check-in-panel {
      display: flex;
      opacity: 1;
      animation: chat-panel-enter 220ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
    }
    .openpets-check-in-panel::after {
      content: "";
      position: absolute;
      left: 50%;
      bottom: -6px;
      width: 12px;
      height: 12px;
      background: #ffffff;
      border-right: 1px solid rgba(226, 232, 240, 0.95);
      border-bottom: 1px solid rgba(226, 232, 240, 0.95);
      border-bottom-right-radius: 3px;
      transform: translateX(-50%) rotate(45deg);
      box-shadow: 3px 3px 6px rgba(15, 23, 42, 0.06);
      z-index: 1;
    }
    .check-in-header {
      padding: 12px 14px 10px;
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      border-bottom: 1px solid rgba(226, 232, 240, 0.9);
      background: #ffffff;
      border-top-left-radius: 15px;
      border-top-right-radius: 15px;
      flex-shrink: 0;
      user-select: none;
    }
    .check-in-header-left {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
      padding-right: 8px;
    }
    .check-in-title-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      min-width: 0;
    }
    .check-in-title {
      font-size: 13px;
      font-weight: 700;
      color: #0f172a;
      letter-spacing: -0.01em;
      line-height: 1.3;
      margin: 0;
      min-width: 0;
    }
    .check-in-progress {
      margin: 0;
      flex-shrink: 0;
      font-size: 10px;
      font-weight: 600;
      color: #94a3b8;
      letter-spacing: 0.01em;
    }
    .check-in-intro {
      font-size: 11px;
      line-height: 1.45;
      color: #64748b;
      margin: 0;
    }
    .check-in-close-btn {
      width: 26px;
      height: 26px;
      border-radius: 50%;
      border: 1px solid rgba(226, 232, 240, 0.8);
      background: #ffffff;
      color: #64748b;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
      transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
    }
    .check-in-close-btn:hover {
      background: #f1f5f9;
      color: #0f172a;
      border-color: #cbd5e1;
    }
    .check-in-close-btn:active {
      background: #e2e8f0;
    }
    .check-in-body {
      padding: 13px 15px 15px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      overflow-y: auto;
      max-height: 420px;
      scrollbar-width: thin;
      scrollbar-color: rgba(148, 163, 184, 0.35) transparent;
    }
    .check-in-body::-webkit-scrollbar {
      width: 5px;
    }
    .check-in-body::-webkit-scrollbar-thumb {
      background: rgba(148, 163, 184, 0.3);
      border-radius: 99px;
    }
    .check-in-label {
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0;
      text-transform: none;
      color: #475569;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .check-in-feelings-grid {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 6px;
    }
    .check-in-feeling-btn {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 3px;
      padding: 6px 2px 5px;
      min-height: 52px;
      border-radius: 10px;
      border: 1px solid rgba(226, 232, 240, 0.9);
      background: #ffffff;
      cursor: pointer;
      transition: border-color 140ms ease, background-color 140ms ease;
      user-select: none;
      position: relative;
      min-width: 0;
      box-sizing: border-box;
    }
    .check-in-feeling-btn:hover:not(:disabled) {
      border-color: #cbd5e1;
      background: #f8fafc;
    }
    .check-in-feeling-btn:active:not(:disabled) {
      background: #f1f5f9;
    }
    .check-in-feeling-btn:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
    .check-in-feeling-btn .check-in-feeling-icon {
      width: 28px;
      height: 28px;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: background 140ms ease;
    }
    .check-in-feeling-btn .check-in-feeling-icon svg {
      width: 18px;
      height: 18px;
    }
    .check-in-feeling-btn .check-in-feeling-name {
      font-size: 9px;
      font-weight: 700;
      color: #334155;
      text-align: center;
      line-height: 1.15;
      max-width: 100%;
      white-space: normal;
      word-break: break-word;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 20px;
    }
    .check-in-feeling-btn[data-code="good"] .check-in-feeling-icon { background: #ecfdf5; color: #059669; }
    .check-in-feeling-btn[data-code="good"]:hover:not(:disabled) { border-color: #6ee7b7; background: #f0fdf4; }
    .check-in-feeling-btn[data-code="good"].is-selected {
      border-color: #059669;
      background: #ecfdf5;
    }
    .check-in-feeling-btn[data-code="good"].is-selected .check-in-feeling-name { color: #065f46; font-weight: 700; }

    .check-in-feeling-btn[data-code="steady"] .check-in-feeling-icon { background: #f0f9ff; color: #0284c7; }
    .check-in-feeling-btn[data-code="steady"]:hover:not(:disabled) { border-color: #7dd3fc; background: #f0f9ff; }
    .check-in-feeling-btn[data-code="steady"].is-selected {
      border-color: #0284c7;
      background: #f0f9ff;
    }
    .check-in-feeling-btn[data-code="steady"].is-selected .check-in-feeling-name { color: #0369a1; font-weight: 700; }

    .check-in-feeling-btn[data-code="stretched"] .check-in-feeling-icon { background: #fffbeb; color: #d97706; }
    .check-in-feeling-btn[data-code="stretched"]:hover:not(:disabled) { border-color: #fcd34d; background: #fffbeb; }
    .check-in-feeling-btn[data-code="stretched"].is-selected {
      border-color: #d97706;
      background: #fffbeb;
    }
    .check-in-feeling-btn[data-code="stretched"].is-selected .check-in-feeling-name { color: #92400e; font-weight: 700; }

    .check-in-feeling-btn[data-code="struggling"] .check-in-feeling-icon { background: #fff7ed; color: #ea580c; }
    .check-in-feeling-btn[data-code="struggling"]:hover:not(:disabled) { border-color: #fdba74; background: #fff7ed; }
    .check-in-feeling-btn[data-code="struggling"].is-selected {
      border-color: #ea580c;
      background: #fff7ed;
    }
    .check-in-feeling-btn[data-code="struggling"].is-selected .check-in-feeling-name { color: #9a3412; font-weight: 700; }

    .check-in-feeling-btn[data-code="need_support"] .check-in-feeling-icon { background: #fff1f2; color: #e11d48; }
    .check-in-feeling-btn[data-code="need_support"]:hover:not(:disabled) { border-color: #fda4af; background: #fff1f2; }
    .check-in-feeling-btn[data-code="need_support"].is-selected {
      border-color: #e11d48;
      background: #fff1f2;
    }
    .check-in-feeling-btn[data-code="need_support"].is-selected .check-in-feeling-name { color: #9f1239; font-weight: 700; }

    .check-in-note-field {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .check-in-char-counter {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 10px;
      color: #94a3b8;
    }
    .check-in-textarea {
      width: 100%;
      box-sizing: border-box;
      resize: none;
      min-height: 60px;
      max-height: 96px;
      padding: 8px 11px;
      border-radius: 12px;
      border: 1px solid rgba(203, 213, 225, 0.9);
      background: #ffffff;
      font-size: 12px;
      line-height: 16px;
      color: #0f172a;
      font-family: inherit;
      outline: none;
      transition: border-color 140ms ease;
    }
    .check-in-textarea:focus {
      border-color: #64748b;
    }
    .check-in-textarea::placeholder {
      color: #94a3b8;
    }
    .check-in-visibility-notice {
      display: flex;
      align-items: flex-start;
      gap: 7px;
      padding: 8px 10px;
      border-radius: 8px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      font-size: 10.5px;
      line-height: 1.4;
      color: #475569;
    }
    .check-in-visibility-notice svg {
      width: 14px;
      height: 14px;
      flex-shrink: 0;
      color: #4f46e5;
      margin-top: 1px;
    }
    .check-in-visibility-notice[hidden],
    .check-in-progress[hidden],
    .check-in-intro[hidden] {
      display: none;
    }
    .check-in-error-banner {
      padding: 7px 11px;
      border-radius: 10px;
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #b91c1c;
      font-size: 11px;
      font-weight: 600;
      line-height: 1.35;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .check-in-footer {
      padding: 10px 14px 12px;
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      border-top: 1px solid rgba(226, 232, 240, 0.9);
      background: #ffffff;
      border-bottom-left-radius: 15px;
      border-bottom-right-radius: 15px;
      flex-shrink: 0;
    }
    .check-in-submit-btn {
      padding: 6px 14px;
      border-radius: 8px;
      border: 1px solid #4338ca;
      background: #4338ca;
      color: #ffffff;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      transition: background 140ms ease, border-color 140ms ease;
    }
    .check-in-submit-btn:hover:not(:disabled) {
      background: #3730a3;
      border-color: #3730a3;
    }
    .check-in-submit-btn:active:not(:disabled) {
      background: #312e81;
    }
    .check-in-submit-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .check-in-submit-spinner {
      animation: check-in-spin 1s linear infinite;
    }
    @keyframes check-in-spin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    @keyframes chat-panel-enter {
      from { opacity: 0; transform: translateX(-50%) translateY(8px) scale(0.97); }
      to { opacity: 1; transform: translateX(-50%) translateY(0) scale(1); }
    }
    @keyframes msg-appear {
      from { opacity: 0; transform: translateY(4px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes voice-wave {
      0%, 100% { height: 4px; }
      50% { height: 12px; }
    }
    @keyframes cursor-blink {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.15; }
    }
    @keyframes bubble-in { from { opacity: 0; transform: translateX(-50%) translateY(4px) scale(calc(var(--bubble-scale, 1) * 0.96)); } to { opacity: 1; transform: translateX(-50%) translateY(0) scale(var(--bubble-scale, 1)); } }
    @keyframes status-pulse { 0%, 100% { opacity: 0.52; } 50% { opacity: 1; } }
    @keyframes talk-pulse {
      0%, 100% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.44), 0 2px 8px rgba(239, 68, 68, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.25); }
      50% { box-shadow: 0 0 0 4px rgba(239, 68, 68, 0.12), 0 2px 10px rgba(239, 68, 68, 0.44), inset 0 1px 0 rgba(255, 255, 255, 0.25); }
    }
    @keyframes processing-breathe {
      0%, 100% { opacity: 0.65; }
      50% { opacity: 0.95; }
    }
    @media (prefers-reduced-motion: reduce) {
      .sprite, .installed-sprite, .bubble, .bubble-status-icon::before,
      .openpets-talk-button.is-active, .openpets-talk-button.is-processing,
      html[data-check-in-expanded="true"] .openpets-check-in-panel {
        animation: none !important;
      }
    }
  `;
}
export function createSpriteStateCss(selector: ".sprite" | ".installed-sprite", stateRows: Readonly<Record<UniversalSpriteState, SpriteStateDefinition>>, layout: CodexPetSpriteLayout = {
  version: 1,
  frameWidth: defaultPetSprite.frameWidth,
  frameHeight: defaultPetSprite.frameHeight,
  columns: defaultPetSprite.columns,
  rows: defaultPetSprite.rows,
}): string {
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

export function createInstalledSpriteStateCss(stateRows: Readonly<Record<UniversalSpriteState, SpriteStateDefinition>>, layout: CodexPetSpriteLayout): string {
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

export function createSpriteRule(selector: string, state: UniversalSpriteState, stateRows: Readonly<Record<UniversalSpriteState, SpriteStateDefinition>>, layout: CodexPetSpriteLayout, useNeutralPose = false): string {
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

  return `
    /* --- Practice Session Overlay (ui:session) --- */
    :root {
      --session-pet-lift: ${sessionPetLift}px;
      --session-orb-radius: ${orbRadius};
      --session-orb-center-bottom: ${orbCenterFromBottom};
    }
    .openpets-session-overlay {
      position: absolute;
      inset: 0;
      display: none;
      pointer-events: none;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color-scheme: light;
    }
    html[data-session-open="true"] .openpets-session-overlay {
      display: block;
    }
    html[data-session-open="true"] .bubble:not(.is-pinned),
    html[data-session-open="true"] .openpets-pet-buttons,
    html[data-session-open="true"] .openpets-compact-composer,
    html[data-session-open="true"] .openpets-chat-panel,
    html[data-session-open="true"] .openpets-check-in-panel,
    html[data-session-open="true"] .bubble.is-pinned {
      display: none !important;
    }
    .pet-hitbox {
      transition: transform 1100ms cubic-bezier(0.22, 1, 0.36, 1), bottom 160ms cubic-bezier(0.2, 0, 0, 1);
    }
    html[data-session-open="true"] .pet-hitbox {
      transform: translateX(-50%) translateY(calc(-1 * var(--session-pet-lift)));
      cursor: default;
    }
    .session-orb-canvas {
      position: absolute;
      left: 50%;
      bottom: calc(var(--session-orb-center-bottom) * 1px);
      width: ${windowWidth}px;
      height: calc((var(--session-orb-radius) * 2 + 200) * 1px);
      transform: translate(-50%, 50%);
      z-index: 0;
      pointer-events: none;
    }
    .session-card-header {
      display: flex;
      align-items: center;
      gap: 10px;
      padding-bottom: 10px;
      margin-bottom: 11px;
      border-bottom: 1px solid rgba(148, 163, 184, 0.28);
      user-select: none;
    }
    .session-header-icon {
      width: 28px;
      height: 28px;
      border-radius: 9px;
      display: grid;
      place-items: center;
      background: linear-gradient(to bottom right, #ffffff, #dbeafe);
      border: 1px solid rgba(191, 219, 254, 0.6);
      color: #176df2;
      flex-shrink: 0;
    }
    .session-header-icon svg {
      width: 15px;
      height: 15px;
    }
    .session-header-switch {
      display: flex;
      align-items: center;
      gap: 10px;
      flex: 1 1 auto;
      min-width: 0;
      margin: -4px 0 -4px -4px;
      padding: 4px;
      border: none;
      border-radius: 12px;
      background: transparent;
      font-family: inherit;
      text-align: left;
      color: inherit;
      cursor: default;
      transition: background 140ms ease;
    }
    .session-header-switch.is-switchable {
      cursor: pointer;
    }
    .session-header-switch.is-switchable:hover,
    .session-card.is-practice-menu-open .session-header-switch {
      background: rgba(37, 99, 235, 0.07);
    }
    .session-header-titles {
      display: flex;
      flex-direction: column;
      min-width: 0;
      flex: 1 1 auto;
    }
    .session-header-title-row {
      display: flex;
      align-items: center;
      gap: 4px;
      min-width: 0;
    }
    .session-header-chevron {
      display: grid;
      place-items: center;
      width: 16px;
      height: 16px;
      flex-shrink: 0;
      color: #64748b;
      transition: transform 180ms ease;
    }
    .session-header-chevron svg {
      width: 13px;
      height: 13px;
    }
    .session-card.is-practice-menu-open .session-header-chevron {
      transform: rotate(180deg);
    }
    .session-practice-menu {
      position: absolute;
      left: 12px;
      top: 58px;
      min-width: 220px;
      display: none;
      flex-direction: column;
      gap: 2px;
      padding: 6px;
      border-radius: 16px;
      background: rgba(255, 255, 255, 0.98);
      border: 1px solid rgba(148, 163, 184, 0.4);
      box-shadow: 0 10px 30px rgba(15, 23, 42, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.95);
      z-index: 60;
    }
    .session-card.is-practice-menu-open .session-practice-menu {
      display: flex;
    }
    .session-practice-option {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 7px 8px;
      border: none;
      border-radius: 11px;
      background: transparent;
      font-family: inherit;
      text-align: left;
      cursor: pointer;
      transition: background 120ms ease;
    }
    .session-practice-option:hover {
      background: rgba(37, 99, 235, 0.07);
    }
    .session-practice-option.is-current {
      background: rgba(59, 130, 246, 0.1);
    }
    .session-practice-option-icon {
      width: 28px;
      height: 28px;
      flex-shrink: 0;
      display: grid;
      place-items: center;
      border-radius: 9px;
      background: linear-gradient(to bottom right, #ffffff, #dbeafe);
      border: 1px solid rgba(191, 219, 254, 0.6);
      color: #176df2;
    }
    .session-practice-option-icon svg {
      width: 15px;
      height: 15px;
    }
    .session-practice-option-name {
      flex: 1 1 auto;
      font-size: 12.5px;
      font-weight: 800;
      color: #0f172a;
      white-space: nowrap;
    }
    .session-practice-option.is-current .session-practice-option-name {
      color: #1d4ed8;
    }
    .session-practice-option-mark {
      width: 16px;
      height: 16px;
      flex-shrink: 0;
      color: #176df2;
    }
    .session-practice-option-mark svg {
      width: 14px;
      height: 14px;
    }
    .session-header-title {
      font-size: 15px;
      font-weight: 800;
      color: #0f172a;
      letter-spacing: -0.01em;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .session-header-subtitle {
      font-size: 11px;
      font-weight: 600;
      color: #64748b;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .session-header-count {
      display: flex;
      align-items: baseline;
      flex-shrink: 0;
      margin: 0 4px 0 10px;
      font-size: 25px;
      font-weight: 800;
      line-height: 1;
      letter-spacing: -0.02em;
      color: #1d4ed8;
      font-variant-numeric: tabular-nums;
    }
    .session-header-count .count-unit {
      font-size: 13px;
      font-weight: 700;
      color: #64748b;
      margin-left: 2px;
    }
    .session-close-btn {
      width: 26px;
      height: 26px;
      flex-shrink: 0;
      display: grid;
      place-items: center;
      padding: 0;
      border: none;
      border-radius: 9px;
      background: rgba(15, 23, 42, 0.06);
      color: #64748b;
      cursor: pointer;
      transition: background 140ms ease, color 140ms ease, transform 140ms ease;
    }
    .session-close-btn:hover {
      background: rgba(15, 23, 42, 0.12);
      color: #0f172a;
      transform: scale(1.06);
    }
    .session-card {
      position: absolute;
      left: ${cardInsetX}px;
      right: ${cardInsetX}px;
      top: ${sessionCardTopInset}px;
      z-index: 40;
      box-sizing: border-box;
      padding: 14px 16px 12px;
      background: linear-gradient(160deg, rgba(255, 255, 255, 0.97) 0%, rgba(240, 246, 255, 0.95) 60%, rgba(235, 238, 254, 0.94) 100%);
      border: 1px solid rgba(148, 163, 184, 0.38);
      border-radius: 20px;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.95);
      pointer-events: auto;
      -webkit-app-region: no-drag;
      user-select: none;
      opacity: 0;
      transform: translateY(-14px);
      transition: opacity 500ms ease 200ms, transform 550ms cubic-bezier(0.16, 1, 0.3, 1) 200ms;
    }
    html[data-session-open="true"] .session-card {
      opacity: 1;
      transform: translateY(0);
    }
    .session-pattern-chips {
      display: grid;
      grid-auto-columns: 1fr;
      grid-auto-flow: column;
      gap: 6px;
      margin-bottom: 11px;
    }
    .session-pattern-chip {
      min-width: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      padding: 6px 4px;
      border-radius: 12px;
      border: 1px solid rgba(148, 163, 184, 0.32);
      background: rgba(255, 255, 255, 0.72);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.95);
      font-family: inherit;
      cursor: pointer;
      transition: background 160ms ease, border-color 160ms ease, opacity 200ms ease, transform 150ms ease;
    }
    .session-pattern-chip:hover {
      background: rgba(255, 255, 255, 0.95);
      border-color: rgba(37, 99, 235, 0.4);
    }
    .session-pattern-chip:active {
      transform: scale(0.97);
    }
    .session-pattern-chip.is-selected {
      background: rgba(59, 130, 246, 0.1);
      border-color: rgba(37, 99, 235, 0.55);
    }
    .session-chip-name {
      max-width: 100%;
      font-size: 11px;
      font-weight: 800;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .session-chip-timing {
      font-family: "SFMono-Regular", "Cascadia Code", "Roboto Mono", monospace;
      font-size: 10px;
      font-weight: 700;
      color: #64748b;
      font-variant-numeric: tabular-nums;
    }
    .session-pattern-chip.is-selected .session-chip-name,
    .session-pattern-chip.is-selected .session-chip-timing {
      color: #1d4ed8;
    }
    /* Fixed two-line caption so a longer transcript line never resizes the carrier. */
    .session-player-caption {
      height: 34px;
      margin-bottom: 6px;
      font-size: 12px;
      line-height: 17px;
      font-weight: 600;
      color: #334155;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      transition: opacity 300ms ease;
    }
    .session-player-caption[data-status]:not([data-status=""])::before {
      content: attr(data-status);
      display: block;
      font-size: 10px;
      line-height: 17px;
      font-weight: 700;
      color: #b45309;
    }
    .session-player-caption.is-loading {
      opacity: 0.55;
    }
    .session-player-progress {
      display: flex;
      align-items: center;
      gap: 9px;
      font-size: 10.5px;
      font-weight: 700;
      color: #64748b;
      font-variant-numeric: tabular-nums;
    }
    .session-player-bar {
      flex: 1 1 auto;
      height: 4px;
      border-radius: 999px;
      background: rgba(37, 99, 235, 0.12);
      overflow: hidden;
    }
    .session-player-bar-fill {
      height: 100%;
      width: 0%;
      border-radius: 999px;
      background: #176df2;
    }
    .session-player-controls {
      display: flex;
      align-items: center;
      gap: 4px;
      margin-right: 4px;
    }
    .session-player-btn {
      width: 32px;
      height: 32px;
      display: grid;
      place-items: center;
      padding: 0;
      border: 1px solid rgba(37, 99, 235, 0.28);
      border-radius: 11px;
      background: rgba(255, 255, 255, 0.76);
      color: #176df2;
      cursor: pointer;
      transition: background 150ms ease, opacity 150ms ease, transform 150ms ease;
    }
    .session-player-btn:hover:not(:disabled) {
      background: rgba(255, 255, 255, 0.95);
    }
    .session-player-btn:active:not(:disabled) {
      transform: scale(0.95);
    }
    .session-player-btn:disabled {
      opacity: 0.4;
      cursor: default;
    }
    .session-player-btn svg {
      width: 14px;
      height: 14px;
    }
    .session-sound-row {
      display: flex;
      align-items: center;
      gap: 9px;
    }
    .session-sound-volume-icon {
      width: 16px;
      height: 16px;
      flex-shrink: 0;
      color: #64748b;
    }
    .session-sound-volume-icon svg {
      width: 16px;
      height: 16px;
      display: block;
    }
    .session-sound-volume-input {
      flex: 1 1 auto;
      min-width: 0;
      accent-color: #176df2;
    }
    .session-sound-timer-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
      padding: 4px 9px;
      border-radius: 999px;
      border: 1px solid rgba(148, 163, 184, 0.35);
      background: rgba(255, 255, 255, 0.72);
      font-family: inherit;
      font-size: 10.5px;
      font-weight: 800;
      color: #475569;
      cursor: pointer;
    }
    .session-sound-timer-btn svg {
      width: 12px;
      height: 12px;
    }
    .session-sound-timer-btn.is-set {
      background: rgba(59, 130, 246, 0.12);
      border-color: rgba(37, 99, 235, 0.5);
      color: #1d4ed8;
    }
    /* Compact card (media players): cover in the header, centred transport. */
    .session-card.is-compact {
      padding: 12px 14px;
    }
    .session-card.is-compact .session-card-header {
      padding-bottom: 9px;
      margin-bottom: 9px;
    }
    .session-card.is-compact .session-header-icon {
      width: 44px;
      height: 44px;
      border-radius: 12px;
    }
    .session-header-icon.has-cover {
      padding: 0;
      overflow: hidden;
      background: #1e293b;
      border-color: rgba(148, 163, 184, 0.35);
    }
    .session-header-icon.has-cover img {
      width: 100%;
      height: 100%;
      display: block;
      object-fit: cover;
    }
    .session-card.is-compact .session-footer {
      display: none;
    }
    .session-card.is-compact .session-controls {
      justify-content: space-between;
      margin-top: 10px;
    }
    .session-card.is-compact .session-controls-spacer {
      display: none;
    }
    .session-card.is-compact .session-player-controls {
      display: contents;
    }
    .session-card.is-compact .session-info-btn { order: 1; }
    .session-card.is-compact .session-player-btn.is-prev { order: 2; }
    .session-card.is-compact .session-primary-btn { order: 3; }
    .session-card.is-compact .session-player-btn.is-next { order: 4; }
    .session-card.is-compact .session-ghost-btn { order: 5; }
    .session-card.is-compact .session-player-btn.is-mute { order: 6; }
    .session-card.is-compact .session-primary-btn {
      min-width: 46px;
      width: 46px;
      height: 46px;
      padding: 0;
      border-radius: 50%;
    }
    .session-card.is-compact .session-primary-btn svg {
      width: 17px;
      height: 17px;
    }
    .session-card.is-compact .session-ghost-btn {
      width: 32px;
      min-width: 32px;
      padding: 0;
    }
    .session-card.is-compact .session-ghost-btn + .session-primary-btn {
      margin-left: 0;
    }
    .session-card.is-compact .session-player-btn.is-prev,
    .session-card.is-compact .session-player-btn.is-next {
      width: 38px;
      height: 38px;
      border: none;
      background: transparent;
    }
    .session-card.is-compact .session-player-btn.is-prev svg,
    .session-card.is-compact .session-player-btn.is-next svg {
      width: 19px;
      height: 19px;
    }
    .session-practice-menu-divider {
      height: 1px;
      margin: 4px 6px;
      background: rgba(148, 163, 184, 0.3);
    }
    .session-practice-option-icon.has-image {
      padding: 0;
      overflow: hidden;
    }
    .session-practice-option-icon.has-image img {
      width: 100%;
      height: 100%;
      display: block;
      object-fit: cover;
    }
    .session-practice-menu {
      max-height: 320px;
      overflow-y: auto;
    }
    .session-grounding-list {
      list-style: none;
      margin: 0 0 11px;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .session-grounding-item {
      width: 100%;
      display: flex;
      align-items: flex-start;
      gap: 9px;
      padding: 7px 10px;
      border-radius: 12px;
      border: 1px solid rgba(148, 163, 184, 0.3);
      background: rgba(255, 255, 255, 0.72);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.95);
      font-family: inherit;
      text-align: left;
      cursor: pointer;
      transition: background 160ms ease, border-color 160ms ease, opacity 200ms ease, transform 150ms ease;
    }
    .session-grounding-item:hover {
      background: rgba(255, 255, 255, 0.95);
      border-color: rgba(37, 99, 235, 0.35);
    }
    .session-grounding-item:active {
      transform: scale(0.99);
    }
    .session-grounding-list.is-inert .session-grounding-item {
      cursor: default;
      opacity: 0.72;
    }
    .session-grounding-list.is-inert .session-grounding-item:hover {
      background: rgba(255, 255, 255, 0.72);
      border-color: rgba(148, 163, 184, 0.3);
    }
    .session-grounding-check {
      width: 16px;
      height: 16px;
      flex-shrink: 0;
      margin-top: 1px;
      display: grid;
      place-items: center;
      border-radius: 50%;
      border: 1.5px solid rgba(100, 116, 139, 0.45);
      color: transparent;
      transition: background 180ms ease, border-color 180ms ease, color 180ms ease;
    }
    .session-grounding-check svg {
      width: 10px;
      height: 10px;
    }
    .session-grounding-item.is-checked {
      border-color: var(--session-phase-color, #176df2);
      background: rgba(255, 255, 255, 0.95);
    }
    .session-grounding-item.is-checked .session-grounding-check {
      background: var(--session-phase-color, #176df2);
      border-color: var(--session-phase-color, #176df2);
      color: #ffffff;
    }
    .session-grounding-texts {
      display: flex;
      flex-direction: column;
      gap: 1px;
      min-width: 0;
    }
    .session-grounding-text {
      font-size: 11.5px;
      font-weight: 700;
      line-height: 1.3;
      color: #0f172a;
    }
    .session-grounding-guidance {
      font-size: 10px;
      font-weight: 500;
      line-height: 1.35;
      color: #64748b;
    }
    .session-grounding-summary {
      display: flex;
      align-items: center;
      gap: 9px;
      padding: 6px 10px;
      border-radius: 12px;
      border: 1px solid rgba(148, 163, 184, 0.3);
      background: rgba(255, 255, 255, 0.72);
    }
    .session-grounding-summary-icon {
      width: 22px;
      height: 22px;
      flex-shrink: 0;
      display: grid;
      place-items: center;
      border-radius: 7px;
      background: rgba(255, 255, 255, 0.9);
      color: var(--sense-color, #176df2);
    }
    .session-grounding-summary-icon svg {
      width: 14px;
      height: 14px;
    }
    .session-grounding-summary-label {
      flex: 1 1 auto;
      min-width: 0;
      font-size: 11.5px;
      font-weight: 700;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .session-grounding-summary-count {
      flex-shrink: 0;
      font-size: 11px;
      font-weight: 800;
      color: var(--sense-color, #176df2);
      font-variant-numeric: tabular-nums;
    }
    .session-tile-value.is-icon {
      width: 28px;
      height: 28px;
      color: #3b82f6;
      transition: color 400ms ease;
    }
    .session-tile-value.is-icon svg {
      width: 100%;
      height: 100%;
      display: block;
    }
    .session-step.is-sense-done .session-step-fill {
      opacity: 0.55;
    }
    .session-illustration {
      display: none;
      height: 124px;
      margin-bottom: 11px;
      padding: 6px 12px;
      box-sizing: border-box;
      border-radius: 14px;
      background: rgba(255, 255, 255, 0.72);
      border: 1px solid rgba(148, 163, 184, 0.32);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.95);
      align-items: center;
      justify-content: center;
      overflow: hidden;
    }
    .session-illustration-img {
      max-width: 100%;
      max-height: 100%;
      width: auto;
      height: 100%;
      object-fit: contain;
      display: block;
      pointer-events: none;
      user-select: none;
      -webkit-user-drag: none;
    }
    .session-pmr-cues {
      display: none;
      margin-bottom: 11px;
      box-sizing: border-box;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .session-cues-col {
      box-sizing: border-box;
      padding: 7px 9px 6px;
      border-radius: 13px;
      background: rgba(255, 255, 255, 0.65);
      border: 1px solid rgba(148, 163, 184, 0.28);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      opacity: 0.75;
      transition: background 250ms ease, border-color 250ms ease, box-shadow 250ms ease, opacity 250ms ease, transform 250ms ease;
    }
    .session-pmr-cues.has-active .session-cues-col:not(.is-active) {
      opacity: 0.52;
    }
    .session-cues-col.is-active {
      opacity: 1;
      transform: translateY(-0.5px);
    }
    .session-cues-col.is-tense.is-active {
      background: rgba(230, 163, 107, 0.14);
      border-color: rgba(230, 163, 107, 0.55);
      box-shadow: 0 2px 10px rgba(230, 163, 107, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.95);
    }
    .session-cues-col.is-release.is-active {
      background: rgba(79, 220, 197, 0.15);
      border-color: rgba(79, 220, 197, 0.58);
      box-shadow: 0 2px 10px rgba(79, 220, 197, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.95);
    }
    .session-cues-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 4px;
      flex-shrink: 0;
      min-height: 12px;
    }
    .session-cues-title {
      font-size: 9.5px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #64748b;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      transition: color 240ms ease;
    }
    .session-cues-col.is-tense.is-active .session-cues-title {
      color: #c26d24;
    }
    .session-cues-col.is-release.is-active .session-cues-title {
      color: #0f766e;
    }
    .session-cues-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 3px;
      flex: 1 1 auto;
      min-height: 0;
      overflow: hidden;
    }
    .session-cue-item {
      display: flex;
      align-items: flex-start;
      gap: 6px;
      min-width: 0;
    }
    .session-cue-badge {
      width: 13px;
      height: 13px;
      min-width: 13px;
      border-radius: 50%;
      background: rgba(148, 163, 184, 0.22);
      color: #475569;
      font-size: 8px;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
      display: grid;
      place-items: center;
      line-height: 1;
      flex-shrink: 0;
      transition: background 240ms ease, color 240ms ease, box-shadow 240ms ease;
    }
    .session-cues-col.is-tense.is-active .session-cue-badge {
      background: #e6a36b;
      color: #2b1402;
      box-shadow: 0 1px 3px rgba(230, 163, 107, 0.4);
    }
    .session-cues-col.is-release.is-active .session-cue-badge {
      background: #4fdcc5;
      color: #042e2b;
      box-shadow: 0 1px 3px rgba(79, 220, 197, 0.4);
    }
    /* One text line is exactly the badge height, so each number sits centred
       on the first line of its cue (wrapped lines continue below). */
    .session-cue-text {
      font-size: 9.5px;
      line-height: 13px;
      font-weight: 600;
      color: #475569;
      word-break: break-word;
      transition: color 240ms ease;
    }
    .session-cues-col.is-active .session-cue-text {
      color: #0f172a;
    }
    .session-dots-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 16px;
    }
    .session-dots {
      display: flex;
      align-items: center;
      gap: 7px;
      flex-wrap: wrap;
    }
    .session-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: rgba(37, 99, 235, 0.14);
      transition: background 250ms ease, transform 250ms ease;
    }
    .session-dot.is-done {
      background: #176df2;
    }
    .session-dot.is-current {
      background: var(--session-phase-color, #176df2);
      animation: session-dot-pulse 2.4s ease-in-out infinite;
    }
    @keyframes session-dot-pulse {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.35); }
    }
    .session-dots-bar {
      flex: 1 1 auto;
      height: 5px;
      border-radius: 999px;
      background: rgba(37, 99, 235, 0.12);
      overflow: hidden;
    }
    .session-dots-bar-fill {
      height: 100%;
      width: 0%;
      border-radius: 999px;
      background: #176df2;
    }
    .session-dots-count {
      font-size: 12px;
      font-weight: 700;
      color: #475569;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .session-dots-count .count-current {
      color: #2563eb;
      font-weight: 800;
    }
    .session-tiles {
      margin-top: 12px;
      display: flex;
      gap: 8px;
    }
    .session-tile {
      flex: 1 1 0;
      min-width: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 9px;
      padding: 10px 8px;
      border-radius: 14px;
      background: rgba(255, 255, 255, 0.75);
      border: 1px solid rgba(148, 163, 184, 0.35);
    }
    .session-tile.is-middle {
      flex: 0 0 64px;
      background: rgba(59, 130, 246, 0.08);
      border-color: rgba(59, 130, 246, 0.3);
    }
    .session-tile-icon {
      width: 28px;
      height: 28px;
      flex-shrink: 0;
      display: grid;
      place-items: center;
      border-radius: 50%;
      background: rgba(37, 99, 235, 0.1);
      color: #2563eb;
    }
    .session-tile-icon svg {
      width: 15px;
      height: 15px;
    }
    .session-tile-content {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .session-tile-value {
      font-size: 15px;
      font-weight: 800;
      color: #0f172a;
      letter-spacing: -0.01em;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .session-tile-label {
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #94a3b8;
      white-space: nowrap;
    }
    .session-lungs {
      width: 30px;
      height: 30px;
      color: #3b82f6;
      transition: color 400ms ease;
      will-change: transform;
    }
    .session-lungs svg {
      width: 100%;
      height: 100%;
      display: block;
    }
    .session-steps {
      margin-top: 14px;
      display: flex;
      gap: 7px;
    }
    .session-step {
      flex-grow: 1;
      min-width: 0;
    }
    .session-step-bar {
      height: 10px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.08);
      border: 1px solid rgba(148, 163, 184, 0.25);
      overflow: hidden;
    }
    .session-step-fill {
      height: 100%;
      width: 0%;
      border-radius: 999px;
      background: var(--session-phase-color, #176df2);
    }
    .session-step.is-done .session-step-fill {
      width: 100%;
      background: rgba(37, 99, 235, 0.32);
    }
    .session-step-label {
      margin-top: 6px;
      font-size: 10.5px;
      font-weight: 700;
      color: #94a3b8;
      text-align: center;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      transition: color 250ms ease;
    }
    .session-step.is-active .session-step-label {
      color: #1d4ed8;
    }
    .session-controls {
      margin-top: 12px;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    /* Buttons match the Control Center .btn language: compact rounded-xl,
       mono-display black uppercase labels, vertical two-stop gradients with
       an inset top highlight, secondary = translucent white on brand blue. */
    .session-info-btn {
      width: 32px;
      height: 32px;
      flex-shrink: 0;
      display: grid;
      place-items: center;
      padding: 0;
      border: 1px solid rgba(37, 99, 235, 0.42);
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.76);
      color: #176df2;
      cursor: pointer;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 2px 4px rgba(61, 99, 160, 0.08);
      transition: transform 150ms ease, background-color 150ms ease, border-color 150ms ease, box-shadow 150ms ease;
    }
    .session-info-btn:hover {
      background: rgba(255, 255, 255, 0.95);
      border-color: rgba(37, 99, 235, 0.55);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 1), 0 2px 4px rgba(61, 99, 160, 0.10);
    }
    .session-info-btn:active {
      transform: scale(0.96);
    }
    .session-controls-spacer {
      flex: 1 1 auto;
    }
    .session-primary-btn,
    .session-ghost-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      min-height: 32px;
      border-radius: 12px;
      font-family: "SFMono-Regular", "Cascadia Code", "Roboto Mono", monospace;
      font-size: 11px;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      cursor: pointer;
      user-select: none;
      transition: transform 150ms ease, background-color 150ms ease, border-color 150ms ease, box-shadow 150ms ease;
    }
    .session-primary-btn:active,
    .session-ghost-btn:active {
      transform: scale(0.96);
    }
    .session-primary-btn {
      min-width: 122px;
      padding: 6px 16px;
      border: 1px solid rgba(37, 99, 235, 0.32);
      background: linear-gradient(180deg, #3b96ff, #176df2);
      color: #ffffff;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.38), 0 2px 4px rgba(61, 99, 160, 0.10);
    }
    .session-primary-btn:hover {
      background: linear-gradient(180deg, #55a6ff, #176df2);
    }
    .session-primary-btn svg {
      width: 12px;
      height: 12px;
    }
    .session-ghost-btn {
      padding: 6px 13px;
      border: 1px solid rgba(37, 99, 235, 0.42);
      background: rgba(255, 255, 255, 0.76);
      color: #176df2;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 2px 4px rgba(61, 99, 160, 0.08);
    }
    .session-ghost-btn:hover {
      background: rgba(255, 255, 255, 0.95);
      border-color: rgba(37, 99, 235, 0.55);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 1), 0 2px 4px rgba(61, 99, 160, 0.10);
    }
    .session-ghost-btn svg {
      width: 12px;
      height: 12px;
    }
    /* A deliberate gap between Restart and the primary so a fumbled Pause tap
       cannot wipe progress. */
    .session-ghost-btn + .session-primary-btn {
      margin-left: 6px;
    }
    .session-footer {
      margin-top: 11px;
      text-align: center;
      font-size: 10.5px;
      font-weight: 700;
      color: #94a3b8;
      letter-spacing: 0.02em;
      user-select: none;
    }
  `;
}

export function escapeCssUrl(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "");
}
