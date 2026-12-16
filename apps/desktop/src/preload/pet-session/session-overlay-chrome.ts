import { ORB_GLOW_REACH } from "./orb-renderer.js";
import type { SessionDescriptor, SessionPhaseKind, SessionRunState, SessionWidgets } from "./session-types.js";

export const IDLE_COLOR: readonly [number, number, number] = [0.45, 0.62, 0.98];
export const ORB_CARD_GAP = 10;
export const CARD_TOP_INSET = 14;

export const chromeFallback: Readonly<Record<string, string>> = {
  inhale: "Inhale", hold: "Hold", exhale: "Exhale",
  inhaleGuidance: "Breathe in slowly", holdGuidance: "Hold gently", exhaleGuidance: "Breathe out slowly",
  paused: "Paused", pausedGuidance: "Resume when you're ready",
  complete: "Complete", completeGuidance: "Nice work. Take a moment.",
  idleGuidance: "Press start when you're ready",
  pause: "Pause", resume: "Resume", start: "Start", done: "Done", restart: "Restart", again: "Again",
  remaining: "remaining", elapsed: "elapsed", breathPace: "breath pace",
  cyclesCount: "{count} cycles", cycleN: "cycle {n}", untilStopped: "until stopped",
  footerBreathing: "breathing with {name}", footerComplete: "nicely done", footerReady: "ready when you are",
  close: "Close", about: "About this technique",
  mute: "Mute breathing cues", unmute: "Unmute breathing cues",
  getReady: "Get ready", getReadyGuidance: "Settle in. We begin in a moment", startNow: "Start now",
  tense: "Tense", release: "Release", groupProgress: "{n} / {total}", footerRelaxing: "relaxing with {name}",
  currentChoice: "Current", next: "Next", back: "Back", finish: "Finish", noticed: "noticed",
  footerGrounding: "grounding with {name}", switchPractice: "Switch practice",
  footerListening: "listening with {name}", partOf: "Part {n} of {total}", rewind: "Back 15 seconds",
  previousPart: "Previous part", nextPart: "Next part", mediaLoading: "Loading audio…",
  mediaUnavailable: "Audio unavailable. Follow the words at your own pace", chooseTrack: "Choose a session",
  muteAudio: "Mute", unmuteAudio: "Unmute",
  noTimer: "No timer", minutesShort: "{n} min", sleepTimer: "Sleep timer", volume: "Volume",
  preparingSounds: "Preparing sounds… {n} / {total}", soundsUnavailable: "Sounds unavailable. Check your connection",
  playingFor: "Playing for {time}", stopsIn: "Fades out in {time}",
};

export const sessionIcons = {
  volumeOn: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" aria-hidden="true"><path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298zM16 9a5 5 0 0 1 0 6m3.364 3.364a9 9 0 0 0 0-12.728"/></svg>',
  volumeOff: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" aria-hidden="true"><path d="M11 4.702a.7.7 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.7.7 0 0 0 11 19.298zm5.5 9.798l5-5m-5 0l5 5"/></svg>',
  close: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  timer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" aria-hidden="true"><path d="M10 2h4m-2 12l3-3"/><circle cx="12" cy="14" r="8"/></svg>',
  lungs: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true"><path d="M6.081 20C7.693 20 9 18.665 9 17.02V7.257C9 6.563 8.448 6 7.768 6c-.205 0-.405.052-.584.15l-.13.083C5.594 7.292 4.622 8.88 3.65 12.057q-.63 2.055-.648 4.775c-.012 1.675 1.261 3.054 2.877 3.161zm11.839 0C16.307 20 15 18.665 15 17.02V7.257C15 6.563 15.552 6 16.233 6c.204 0 .405.052.584.15l.13.083c1.46 1.059 2.432 2.647 3.405 5.824q.63 2.055.648 4.775c.012 1.675-1.261 3.054-2.878 3.161zM9 12a3 3 0 0 0 3-3a3 3 0 0 0 3 3m-3-8v5"/></svg>',
  waveform: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" aria-hidden="true"><path d="M2 13a2 2 0 0 0 2-2V7a2 2 0 0 1 4 0v13a2 2 0 0 0 4 0V4a2 2 0 0 1 4 0v13a2 2 0 0 0 4 0v-4a2 2 0 0 1 2-2"/></svg>',
  info: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4m0-4h.01"/></svg>',
  chevronDown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.4" aria-hidden="true"><path d="m6 9l6 6l6-6"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.6" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>',
  leaf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" aria-hidden="true"><path d="M11 20a10 10 0 0 0 10-10a25.9 25.9 0 0 0-1.04-7.281a1 1 0 0 0-1.755-.325C15.833 5.5 13 5.5 9.8 6.1A7 7 0 0 0 11 20"/><path d="M2 21a5 5 0 0 1 2.911-4.544C7.613 15.212 8.351 15.24 11 13"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" aria-hidden="true"><rect width="5" height="18" x="14" y="3" rx="1"/><rect width="5" height="18" x="5" y="3" rx="1"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" aria-hidden="true"><path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/></svg>',
  done: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.6" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>',
  restart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9a9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>',
} as const;

export const easeInOutSine = (t: number): number => {
  return 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, t)));
};

export const formatClock = (totalSeconds: number): string => {
  const clamped = Math.max(0, Math.round(totalSeconds));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
};

export const formatSeconds = (seconds: number): string => {
  return Number.isInteger(seconds)
    ? `${seconds}s`
    : `${seconds.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}s`;
};

export const createEl = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
): HTMLElementTagNameMap[K] => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  return element;
};

interface CuePair {
  readonly inhaleEl: HTMLAudioElement | null;
  readonly exhaleEl: HTMLAudioElement | null;
}

interface AudioCuesState {
  enabled: boolean;
  readonly allowed: boolean;
  readonly pair: CuePair;
  readonly patterns: Readonly<Record<string, CuePair>>;
}

export interface PhaseAudioCueController {
  applyPayload(raw: unknown): void;
  playPhaseCue(phaseKind: SessionPhaseKind, patternId: string, runState: SessionRunState): void;
  stopCuePlayback(): void;
  hasAvailableCue(): boolean;
  hasCues(): boolean;
  isEnabled(): boolean;
  toggleEnabled(): boolean;
}

export function createPhaseAudioCues(): PhaseAudioCueController {
  let audioCues: AudioCuesState | null = null;
  const cueElementsByUrl = new Map<string, HTMLAudioElement>();

  const cueElementFor = (dataUrl: unknown): HTMLAudioElement | null => {
    if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:audio/")) return null;
    const cached = cueElementsByUrl.get(dataUrl);
    if (cached) return cached;
    const element = new Audio();
    element.preload = "auto";
    element.src = dataUrl;
    cueElementsByUrl.set(dataUrl, element);
    return element;
  };

  const cuePairFor = (raw: unknown): CuePair => {
    const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
    return {
      inhaleEl: cueElementFor(obj?.inhaleDataUrl),
      exhaleEl: cueElementFor(obj?.exhaleDataUrl),
    };
  };

  const stopCuePlayback = (): void => {
    for (const element of cueElementsByUrl.values()) {
      element.pause();
      element.currentTime = 0;
    }
  };

  const hasAnyCue = (): boolean => {
    if (!audioCues) return false;
    const pairs = [audioCues.pair, ...Object.values(audioCues.patterns)];
    return pairs.some((pair) => pair.inhaleEl || pair.exhaleEl);
  };

  return {
    applyPayload(raw) {
      if (!raw || typeof raw !== "object") {
        stopCuePlayback();
        audioCues = null;
        cueElementsByUrl.clear();
        return;
      }
      const record = raw as Record<string, unknown>;
      const patterns: Record<string, CuePair> = {};
      if (record.patterns && typeof record.patterns === "object") {
        for (const [patternId, pairRaw] of Object.entries(record.patterns as Record<string, unknown>)) {
          patterns[patternId] = cuePairFor(pairRaw);
        }
      }
      audioCues = {
        enabled: record.enabled !== false,
        allowed: record.allowed === true,
        pair: cuePairFor(raw),
        patterns,
      };
    },

    playPhaseCue(phaseKind, patternId, runState) {
      if (!audioCues || !audioCues.enabled || !audioCues.allowed || runState !== "active") return;
      const pair = (patternId && audioCues.patterns[patternId]) || audioCues.pair;
      let element: HTMLAudioElement | null = null;
      if (phaseKind === "in") element = pair.inhaleEl;
      else if (phaseKind === "out") element = pair.exhaleEl;
      if (!element) return;
      stopCuePlayback();
      element.volume = 0.9;
      element.currentTime = 0;
      void element.play().catch(() => undefined);
    },

    stopCuePlayback,

    hasAvailableCue() {
      return Boolean(audioCues && audioCues.allowed && hasAnyCue());
    },

    hasCues() {
      return audioCues !== null;
    },

    isEnabled() {
      return Boolean(audioCues?.enabled);
    },

    toggleEnabled() {
      if (!audioCues) return false;
      audioCues.enabled = !audioCues.enabled;
      if (!audioCues.enabled) stopCuePlayback();
      return audioCues.enabled;
    },
  };
}

export interface SessionCardDom {
  readonly root: HTMLDivElement;
  readonly orbCanvas: HTMLCanvasElement;
  readonly card: HTMLDivElement;
  readonly headerSwitch: HTMLButtonElement;
  readonly headerChevron: HTMLSpanElement;
  readonly phaseName: HTMLDivElement;
  readonly phaseGuidance: HTMLDivElement;
  readonly phaseCount: HTMLDivElement;
  readonly phaseCountValue: HTMLSpanElement;
  readonly phaseCountUnit: HTMLSpanElement;
  readonly audioBtn: HTMLButtonElement;
  readonly closeBtn: HTMLButtonElement;
  readonly practiceMenu: HTMLDivElement;
  readonly practiceRows: HTMLDivElement;
  readonly dotsRow: HTMLDivElement;
  readonly tiles: HTMLDivElement;
  readonly paceTileIcon: HTMLDivElement;
  readonly controls: HTMLDivElement;
  readonly infoBtn: HTMLButtonElement;
  readonly restartBtn: HTMLButtonElement;
  readonly primaryBtn: HTMLButtonElement;
  readonly footer: HTMLDivElement;
  readonly widgets: SessionWidgets;
}

export function createSessionCardDom(): SessionCardDom {
  const root = createEl("div", "openpets-session-overlay");
  root.setAttribute("role", "region");
  root.setAttribute("aria-label", "Practice session");

  const orbCanvas = createEl("canvas", "session-orb-canvas");
  root.appendChild(orbCanvas);

  const card = createEl("div", "session-card");

  const header = createEl("div", "session-card-header");
  const headerSwitch = createEl("button", "session-header-switch");
  headerSwitch.type = "button";
  headerSwitch.setAttribute("aria-haspopup", "menu");
  headerSwitch.setAttribute("aria-expanded", "false");
  const headerIcon = createEl("div", "session-header-icon");
  const headerTitles = createEl("div", "session-header-titles");
  const phaseNameRow = createEl("div", "session-header-title-row");
  const phaseName = createEl("div", "session-header-title");
  const headerChevron = createEl("span", "session-header-chevron");
  headerChevron.innerHTML = sessionIcons.chevronDown;
  phaseNameRow.appendChild(phaseName);
  phaseNameRow.appendChild(headerChevron);
  const phaseGuidance = createEl("div", "session-header-subtitle");
  headerTitles.appendChild(phaseNameRow);
  headerTitles.appendChild(phaseGuidance);
  headerSwitch.appendChild(headerIcon);
  headerSwitch.appendChild(headerTitles);
  const phaseCount = createEl("div", "session-header-count");
  const phaseCountValue = createEl("span");
  const phaseCountUnit = createEl("span", "count-unit");
  phaseCountUnit.textContent = "s";
  phaseCount.appendChild(phaseCountValue);
  phaseCount.appendChild(phaseCountUnit);
  const audioBtn = createEl("button", "session-close-btn session-audio-btn");
  audioBtn.type = "button";
  audioBtn.style.display = "none";
  const closeBtn = createEl("button", "session-close-btn");
  closeBtn.type = "button";
  closeBtn.setAttribute("aria-label", "Close session");
  closeBtn.setAttribute("title", "Close (Esc)");
  closeBtn.innerHTML = sessionIcons.close;
  header.appendChild(headerSwitch);
  header.appendChild(phaseCount);
  header.appendChild(audioBtn);
  header.appendChild(closeBtn);
  card.appendChild(header);

  const practiceMenu = createEl("div", "session-practice-menu");
  practiceMenu.setAttribute("role", "menu");
  card.appendChild(practiceMenu);

  const practiceRows = createEl("div", "session-practice-rows");
  card.appendChild(practiceRows);

  const dotsRow = createEl("div", "session-dots-row");
  const dotsBox = createEl("div", "session-dots");
  const dotsBar = createEl("div", "session-dots-bar");
  const dotsBarFill = createEl("div", "session-dots-bar-fill");
  dotsBar.appendChild(dotsBarFill);
  const dotsCount = createEl("div", "session-dots-count");
  dotsRow.appendChild(dotsBox);
  dotsRow.appendChild(dotsBar);
  dotsRow.appendChild(dotsCount);
  card.appendChild(dotsRow);

  const tiles = createEl("div", "session-tiles");
  const makeLabeledTile = (iconSvg: string) => {
    const tile = createEl("div", "session-tile");
    const icon = createEl("div", "session-tile-icon");
    icon.innerHTML = iconSvg;
    const content = createEl("div", "session-tile-content");
    const value = createEl("div", "session-tile-value");
    const label = createEl("div", "session-tile-label");
    content.appendChild(value);
    content.appendChild(label);
    tile.appendChild(icon);
    tile.appendChild(content);
    return { tile, icon, value, label };
  };
  const timerTile = makeLabeledTile(sessionIcons.timer);
  timerTile.label.textContent = "remaining";
  const lungsTile = createEl("div", "session-tile is-middle");
  const lungsIcon = createEl("div", "session-lungs");
  lungsIcon.setAttribute("aria-hidden", "true");
  lungsIcon.innerHTML = sessionIcons.lungs;
  const phaseWord = createEl("div", "session-tile-value");
  phaseWord.style.display = "none";
  lungsTile.appendChild(lungsIcon);
  lungsTile.appendChild(phaseWord);
  const paceTile = makeLabeledTile(sessionIcons.waveform);
  paceTile.label.textContent = "breath pace";
  tiles.appendChild(timerTile.tile);
  tiles.appendChild(lungsTile);
  tiles.appendChild(paceTile.tile);
  card.appendChild(tiles);

  const steps = createEl("div", "session-steps");
  card.appendChild(steps);

  const controls = createEl("div", "session-controls");
  const infoBtn = createEl("button", "session-info-btn");
  infoBtn.type = "button";
  infoBtn.setAttribute("aria-label", "About this technique");
  infoBtn.setAttribute("title", "About this technique");
  infoBtn.innerHTML = sessionIcons.info;
  const controlsSpacer = createEl("div", "session-controls-spacer");
  const restartBtn = createEl("button", "session-ghost-btn");
  restartBtn.type = "button";
  const primaryBtn = createEl("button", "session-primary-btn");
  primaryBtn.type = "button";
  controls.appendChild(infoBtn);
  controls.appendChild(controlsSpacer);
  controls.appendChild(restartBtn);
  controls.appendChild(primaryBtn);
  card.appendChild(controls);

  const footer = createEl("div", "session-footer");
  card.appendChild(footer);

  root.appendChild(card);
  document.body.appendChild(root);

  return {
    root,
    orbCanvas,
    card,
    headerSwitch,
    headerChevron,
    phaseName,
    phaseGuidance,
    phaseCount,
    phaseCountValue,
    phaseCountUnit,
    audioBtn,
    closeBtn,
    practiceMenu,
    practiceRows,
    dotsRow,
    tiles,
    paceTileIcon: paceTile.icon,
    controls,
    infoBtn,
    restartBtn,
    primaryBtn,
    footer,
    widgets: {
      topbarIcon: headerIcon,
      dotsBox,
      dotsBar,
      dotsBarFill,
      dotsCount,
      timerValue: timerTile.value,
      timerLabel: timerTile.label,
      lungsTile,
      lungsIcon,
      phaseWord,
      paceTile: paceTile.tile,
      paceValue: paceTile.value,
      paceLabel: paceTile.label,
      steps,
    },
  };
}

export function readGeometryVar(name: string, fallback: number): number {
  const raw = Number(getComputedStyle(document.documentElement).getPropertyValue(name));
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

function parseCurrentPetLift(hitbox: Element): number {
  const transform = getComputedStyle(hitbox).transform;
  if (!transform || transform === "none") return 0;
  const match = /matrix\(([^)]+)\)/.exec(transform);
  if (!match?.[1]) return 0;
  const parts = match[1].split(",").map((value) => Number(value.trim()));
  const translateY = parts.length === 6 && Number.isFinite(parts[5]) ? (parts[5] ?? 0) : 0;
  return -translateY;
}

function maxOrbRadius(): number {
  return Math.min(240, Math.floor(window.innerWidth / 2) - ORB_GLOW_REACH);
}

/**
 * Motion pet canvases reserve headroom above the character for jump/stretch
 * frames, so the geometric box midpoint sits above the visible body. Sample
 * the live canvas alpha bounds to find the true vertical visual center.
 */
function measureVisibleVerticalCenterRatio(sprite: Element): number {
  const canvas = sprite.querySelector<HTMLCanvasElement>("canvas.motion-pet-canvas");
  if (!canvas || !(canvas.width > 0) || !(canvas.height > 0)) return 0.5;
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return 0.5;
    const { width, height } = canvas;
    const data = ctx.getImageData(0, 0, width, height).data;
    const step = Math.max(1, Math.min(4, Math.floor(Math.min(width, height) / 32)));
    let minY = height;
    let maxY = -1;
    for (let y = 0; y < height; y += step) {
      const rowOffset = y * width * 4;
      for (let x = 0; x < width; x += step) {
        if ((data[rowOffset + x * 4 + 3] ?? 0) > 16) {
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          break;
        }
      }
    }
    if (maxY < minY) return 0.5;
    return ((minY + maxY + 1) / 2) / height;
  } catch {
    return 0.5;
  }
}

export function createSessionGeometryCoordinator({
  card,
  getDescriptor,
  onOrbRadiusChange,
  sendContentHeight,
}: {
  readonly card: HTMLElement;
  readonly getDescriptor: () => SessionDescriptor | null;
  readonly onOrbRadiusChange: (radius: number) => void;
  readonly sendContentHeight: (payload: Readonly<Record<string, unknown>>) => void;
}): {
  schedule(): void;
  resetLastReportedHeight(): void;
} {
  let lastReportedHeight = 0;

  const reportContentHeight = (measure: {
    readonly cardHeight: number;
    readonly spriteHeight: number;
    readonly spriteClass: string;
    readonly viewportWidth: number;
    readonly viewportHeight: number;
    readonly devicePixelRatio: number;
    readonly orbRadius: number;
    readonly petLift: number;
  }): void => {
    const neededRadius = Math.max(96, Math.min(maxOrbRadius(), Math.round(measure.spriteHeight)));
    const needed = Math.round(CARD_TOP_INSET + measure.cardHeight + ORB_CARD_GAP + neededRadius * 2 + ORB_GLOW_REACH);
    if (Math.abs(needed - lastReportedHeight) < 2) return;
    lastReportedHeight = needed;
    sendContentHeight({ height: needed, ...measure });
  };

  const applySessionGeometry = (): void => {
    if (!getDescriptor()) return;
    const sprite = document.querySelector(".installed-sprite, .sprite");
    const hitbox = document.querySelector(".pet-hitbox");
    if (!sprite || !hitbox) return;
    const cardHeight = Math.max(110, Math.round(card.getBoundingClientRect().height));
    const spriteRect = sprite.getBoundingClientRect();
    if (spriteRect.height <= 0 || window.innerHeight <= 0) return;

    const currentLift = parseCurrentPetLift(hitbox);
    const centerRatio = measureVisibleVerticalCenterRatio(sprite);
    const restCenterY = spriteRect.top + spriteRect.height * centerRatio + currentLift;

    const cardBottom = CARD_TOP_INSET + cardHeight + ORB_CARD_GAP;
    const bandHeight = window.innerHeight - cardBottom - ORB_GLOW_REACH;
    const maxRadius = Math.max(96, Math.min(Math.floor(bandHeight / 2), maxOrbRadius()));
    const nextOrbRadius = Math.max(96, Math.min(maxRadius, Math.round(spriteRect.height)));
    onOrbRadiusChange(nextOrbRadius);

    const restCenterFromBottom = window.innerHeight - restCenterY;
    const lowestCenter = ORB_GLOW_REACH + nextOrbRadius;
    const highestCenter = window.innerHeight - cardBottom - nextOrbRadius;
    const orbCenterBottom = Math.round(Math.min(highestCenter, Math.max(lowestCenter, restCenterFromBottom)));
    const petLift = Math.max(0, Math.round(orbCenterBottom - restCenterFromBottom));

    reportContentHeight({
      cardHeight,
      spriteHeight: Math.round(spriteRect.height),
      spriteClass: sprite.className,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio,
      orbRadius: nextOrbRadius,
      petLift,
    });

    const rootStyle = document.documentElement.style;
    rootStyle.setProperty("--session-orb-radius", String(nextOrbRadius));
    rootStyle.setProperty("--session-orb-center-bottom", String(orbCenterBottom));
    rootStyle.setProperty("--session-pet-lift", `${petLift}px`);
  };

  const schedule = (): void => {
    requestAnimationFrame(() => requestAnimationFrame(applySessionGeometry));
  };

  window.addEventListener("resize", () => {
    if (getDescriptor()) schedule();
  });

  return {
    schedule,
    resetLastReportedHeight() {
      lastReportedHeight = 0;
    },
  };
}
