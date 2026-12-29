import { defaultPetSprite } from "@open-pets/pet-format/animation";
import { codexV1SpriteLayout } from "@open-pets/pet-format/sprite-layout";
import type { SpriteSheetPixels } from "../../pets/pet-alpha-hit-test.js";
import type { PetHeartsReason } from "../../pets/pet-body-contract.js";
import { findBlinkFrame } from "./classic-sleep-face.js";
import { locatePetHead, type PetArtworkView, type PetHeadAnchor } from "./pet-head-anchor.js";
import { createRubGesture, type RubPoint } from "./pet-rub-gesture.js";
import { selectStandingSign, type PetFeelingsInput, type StandingSign } from "./pet-sign-selection.js";
import { bangArea, bangKeyframes, bangRoundMs, floatArea, floatKeyframes, type FloatingSign, type PetSignKind, type SignArea } from "./pet-sign-motion.js";

export interface PetFeelingsOptions {
  readonly readArtwork: () => PetArtworkView | null;
  readonly readClassicSheet: () => SpriteSheetPixels | null;
  /** The pet is being rubbed while awake; repeats about once a second. */
  readonly onRubbed: () => void;
  /** The part of the window the signs draw in; null once they are gone. */
  readonly onSignAreaChange: (area: SignArea | null) => void;
}

export interface PetFeelingsLayer {
  update(input: PetFeelingsInput): void;
  /** The stage was replaced: the pet, its size, or its bubble may have changed. */
  refresh(): void;
  stroke(point: RubPoint | null): void;
  dispose(): void;
}

interface SignArt {
  readonly soft: { readonly width: number; readonly height: number };
  readonly pixel: { readonly width: number; readonly height: number };
}

/** Artwork sizes; only the proportions of the soft signs matter, the pixel ones are exact. */
const signArt: Readonly<Record<PetSignKind, SignArt>> = {
  heart: { soft: { width: 192, height: 173 }, pixel: { width: 11, height: 10 } },
  z: { soft: { width: 186, height: 192 }, pixel: { width: 9, height: 10 } },
  bang: { soft: { width: 80, height: 192 }, pixel: { width: 6, height: 13 } },
};

/** Visible height of a pet for which the sign sizes below were chosen. */
const referencePetHeight = 185;
const maxHeartsAlive = 7;
const heartEveryPx = 46;
const sleepyHeartEveryPx = 90;
const sleepyHeartPauseMs = 2_600;
const rubReportMs = 1_000;
/** How long a pet stays happy after the last stroke or heart. */
const happyAfterMs = 900;
const snoreEveryMs = 1_800;
const hushMs = 260;
const bangLeaveMs = 180;
/** Motion pets lie down, stand up, and bite before the sign makes sense. */
const motionDelayMs = { sleep: 2_600, fed: 1_500, petted: 300, welcome: 1_500 } as const;
const classicDelayMs = { sleep: 700, fed: 200, petted: 200, welcome: 300 } as const;
const heartCounts: Readonly<Record<PetHeartsReason, number>> = { fed: 4, petted: 3, welcome: 1 };
const heartStaggerMs = 190;
/** Reading back a frame is not free, and a head hardly moves between two signs. */
const headFreshMs = 400;
/** Reported areas grow in steps, so a few more hearts rarely change them. */
const areaStepPx = 24;

const between = (low: number, high: number): number => low + Math.random() * (high - low);
const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));

function isSameArea(a: SignArea | null, b: SignArea | null): boolean {
  if (!a || !b) return a === b;
  return a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom;
}

/**
 * Draws a pet's feelings: Zs while it sleeps, hearts while it is loved, and a
 * "!" while an agent needs the user. The signs belong to the app, not to the
 * artwork, so they sit on every pet and outfit.
 */
export function createPetFeelingsLayer(options: PetFeelingsOptions): PetFeelingsLayer {
  const root = document.documentElement;
  const layer = document.createElement("div");
  layer.className = "pet-signs";
  layer.setAttribute("aria-hidden", "true");
  document.body.append(layer);

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const rubGesture = createRubGesture();
  const hearts = new Set<HTMLElement>();
  const snores = new Set<HTMLElement>();
  const timers = new Set<number>();
  /** Hearts of a burst that have yet to appear. */
  const queuedHearts = new Set<number>();

  let input: PetFeelingsInput = { paused: false, suspended: true };
  let standing: StandingSign = null;
  let bang: HTMLElement | null = null;
  let snoreTimer: number | null = null;
  let snoreCount = 0;
  let happyUntil = 0;
  let happyTimer: number | null = null;
  let lastHeartsId: string | null = null;
  let strokedPx = 0;
  let lastSleepyHeartAt = -Infinity;
  let lastRubReportAt = -Infinity;
  /** Where every sign still on screen may draw. */
  const areas = new Map<HTMLElement, SignArea>();
  let reportedArea: SignArea | null = null;
  let signScale = 1;
  /** Share of its frame the pet fills when it stands; lying down must not shrink the signs. */
  let tallestShare = 0;
  let measuredHead: { readonly at: number; readonly anchor: PetHeadAnchor } | null = null;
  let blinkSheet: SpriteSheetPixels | null = null;
  let blinkColumn: number | null = null;
  let disposed = false;

  function currentInput(): PetFeelingsInput {
    return reducedMotion.matches ? { ...input, feelings: undefined } : input;
  }

  function isClassic(): boolean {
    return document.querySelector(".pet-shell .installed-sprite") !== null;
  }

  function hasBubble(): boolean {
    return document.querySelector(".stage.has-bubble") !== null;
  }

  function later(callback: () => void, delayMs: number): number {
    const timer = window.setTimeout(() => {
      timers.delete(timer);
      callback();
    }, delayMs);
    timers.add(timer);
    return timer;
  }

  function cancel(timer: number | null): void {
    if (timer === null) return;
    window.clearTimeout(timer);
    timers.delete(timer);
  }

  function findHead(): PetHeadAnchor | null {
    const now = performance.now();
    if (measuredHead && now - measuredHead.at < headFreshMs) return measuredHead.anchor;
    const artwork = options.readArtwork();
    const anchor = artwork && locatePetHead(artwork);
    if (!artwork || !anchor) return null;
    measuredHead = { at: now, anchor };
    tallestShare = Math.max(tallestShare, anchor.height / artwork.rect.height);
    signScale = clamp((artwork.rect.height * tallestShare) / referencePetHeight, 0.6, 1.8);
    return anchor;
  }

  function measureArea(): SignArea | null {
    if (areas.size === 0) return null;
    const all = [...areas.values()];
    const down = (value: number): number => Math.floor(value / areaStepPx) * areaStepPx;
    const up = (value: number): number => Math.ceil(value / areaStepPx) * areaStepPx;
    return {
      left: down(Math.min(...all.map((area) => area.left))),
      top: down(Math.min(...all.map((area) => area.top))),
      right: up(Math.max(...all.map((area) => area.right))),
      bottom: up(Math.max(...all.map((area) => area.bottom))),
    };
  }

  function reportArea(): void {
    const area = measureArea();
    if (isSameArea(area, reportedArea)) return;
    reportedArea = area;
    options.onSignAreaChange(area);
  }

  function occupy(element: HTMLElement, area: SignArea): void {
    areas.set(element, area);
    reportArea();
  }

  function discard(element: HTMLElement): void {
    element.remove();
    areas.delete(element);
    reportArea();
  }

  /** Size of one drawn pixel. Fractions are fine as long as they land on real screen pixels. */
  function pixelCell(cells: number, scale: number): number {
    const ratio = window.devicePixelRatio || 1;
    return Math.max(1, Math.round(cells * scale * ratio)) / ratio;
  }

  function createSign(kind: PetSignKind, at: { readonly x: number; readonly y: number }, size: { readonly soft: number; readonly cells: number }, scale: number) {
    const element = document.createElement("div");
    const cell = isClassic() ? pixelCell(size.cells, scale) : null;
    const art = signArt[kind];
    const height = cell === null ? size.soft * scale : art.pixel.height * cell;
    const width = cell === null ? height * (art.soft.width / art.soft.height) : art.pixel.width * cell;
    element.className = `pet-sign is-${kind}${cell === null ? "" : " is-pixel"}`;
    element.style.width = `${width}px`;
    element.style.height = `${height}px`;
    element.style.left = `${at.x}px`;
    element.style.top = `${at.y}px`;
    layer.append(element);
    return { element, cell, width, height };
  }

  function float(
    group: Set<HTMLElement>,
    at: { readonly x: number; readonly y: number },
    size: { readonly soft: number; readonly cells: number },
    sign: FloatingSign,
  ): void {
    const scale = signScale;
    const { element, cell, width, height } = createSign(sign.kind, at, size, scale);
    // Large pets leave little room above them; a sign must not be cut off by the window.
    const risePx = Math.max(0, Math.min(sign.risePx * scale, at.y - height / 2 - 2));
    const flight = { ...sign, risePx, driftPx: sign.driftPx * scale, swayPx: sign.swayPx * scale };
    group.add(element);
    occupy(element, floatArea({ ...at, width, height }, flight));
    const animation = element.animate(floatKeyframes(flight, cell), { duration: sign.lifeMs, fill: "both" });
    animation.onfinish = () => {
      group.delete(element);
      discard(element);
    };
  }

  /** Lets signs of one kind fade at once instead of finishing their flight. */
  function hush(group: Set<HTMLElement>): void {
    for (const element of group) {
      const opacity = getComputedStyle(element).opacity;
      const fade = element.animate([{ opacity }, { opacity: 0 }], { duration: hushMs, fill: "forwards" });
      fade.onfinish = () => discard(element);
    }
    group.clear();
  }

  function showHeart(side: number, overrides: Partial<FloatingSign> = {}, size = { soft: between(19, 33), cells: between(1.8, 3) }): void {
    const head = findHead();
    if (!head) return;
    const scale = signScale;
    // A speech bubble sits right on the head, so hearts rise beside the pet instead.
    const beside = hasBubble();
    const x = head.x + (beside ? Math.sign(side || 1) * (62 + Math.abs(side) * 0.3) : side) * scale;
    const y = beside
      ? head.top + head.height * 0.5
      : head.top + (Math.abs(side) * 0.35 - 4) * scale;
    float(hearts, { x, y }, size, {
      kind: "heart",
      lifeMs: between(1_300, 1_800),
      risePx: beside ? head.height * 0.5 / scale : between(74, 114),
      driftPx: side * 0.45 + between(-12, 12),
      swayPx: 10,
      tiltDeg: between(-11, 11),
      phase: between(0, Math.PI * 2),
      ...overrides,
    });
  }

  function showSnore(): void {
    applyClassicFace();
    const head = hasBubble() ? null : findHead();
    if (!head) return;
    const step = snoreCount % 3;
    snoreCount += 1;
    const scale = signScale;
    // Zs come from the face, so they start beside the head rather than on its tip.
    const at = { x: head.x + 14 * scale, y: head.top + 4 * scale };
    float(snores, at, { soft: [24, 30, 38][step] ?? 30, cells: [2, 2, 3][step] ?? 2 }, {
      kind: "z",
      lifeMs: 4_300,
      risePx: 112,
      driftPx: 50,
      swayPx: 7,
      tiltDeg: -6 + step * 6,
      phase: between(0, Math.PI * 2),
    });
  }

  function scheduleSnore(delayMs: number): void {
    snoreTimer = later(() => {
      if (standing !== "sleep") return;
      showSnore();
      scheduleSnore(snoreEveryMs);
    }, delayMs);
  }

  function hop(): void {
    const shell = document.querySelector<HTMLElement>(".pet-shell");
    shell?.animate([
      { translate: "0 0", easing: "cubic-bezier(0.2, 0.7, 0.4, 1)" },
      { translate: "0 -20px", offset: 0.28, easing: "cubic-bezier(0.6, 0, 0.8, 0.4)" },
      { translate: "0 0", offset: 0.56, easing: "cubic-bezier(0.2, 0.7, 0.4, 1)" },
      { translate: "0 -10px", offset: 0.76, easing: "cubic-bezier(0.6, 0, 0.8, 0.4)" },
      { translate: "0 0" },
    ], { duration: 620 });
  }

  function showBang(popIn: boolean): void {
    if (bang) discard(bang);
    bang = null;
    const head = findHead();
    if (!head) {
      // The first frame may still be decoding.
      later(() => {
        if (standing === "needs-you" && !bang) showBang(popIn);
      }, 500);
      return;
    }
    const scale = signScale;
    const beside = hasBubble();
    const bottom = beside ? head.top + 66 * scale : head.top - 4 * scale;
    const height = 50 * scale;
    const at = {
      x: head.x + (beside ? 70 * scale : 4 * scale),
      y: Math.max(bottom, height + 6),
    };
    const { element, cell, width } = createSign("bang", at, { soft: 50, cells: 3.6 }, scale);
    bang = element;
    occupy(element, bangArea({ ...at, width, height }));
    const round = element.animate(bangKeyframes(cell), { duration: bangRoundMs });
    if (popIn && cell === null) {
      // Added on top of the round, so the sign grows out of its own point.
      element.animate([
        { transform: "scale(0)", easing: "cubic-bezier(0.3, 1.6, 0.6, 1)" },
        { transform: "scale(1)" },
      ], { duration: 320, composite: "add" });
    }
    // The head moves with every pose, so each round finds it again.
    round.onfinish = () => {
      if (bang === element) showBang(false);
    };
  }

  function hideBang(): void {
    const element = bang;
    bang = null;
    if (element) {
      element.animate([{ opacity: 1 }, { opacity: 0 }], { duration: bangLeaveMs, fill: "forwards" })
        .onfinish = () => discard(element);
    }
  }

  /** Classic pets have no sleeping or petted artwork: hold their blink frame instead. */
  function applyClassicFace(): void {
    const classic = isClassic();
    const asleep = classic && standing === "sleep";
    const happy = classic && !asleep && isHappy();
    if (asleep || happy) readBlink();
    // Without a blink a sleeping pet at least stands still.
    const column = blinkColumn ?? (asleep ? 0 : null);
    const closed = (asleep || happy) && column !== null;
    if (closed) {
      root.style.setProperty("--pet-held-frame-x", `${-column * codexV1SpriteLayout.frameWidth}px`);
    }
    root.toggleAttribute("data-pet-eyes-held", closed);
    root.toggleAttribute("data-pet-asleep", asleep);
    root.toggleAttribute("data-pet-happy", happy);
  }

  function readBlink(): void {
    const sheet = options.readClassicSheet();
    if (!sheet || sheet === blinkSheet) return;
    blinkSheet = sheet;
    blinkColumn = findBlinkFrame(sheet, {
      frameWidth: codexV1SpriteLayout.frameWidth,
      frameHeight: codexV1SpriteLayout.frameHeight,
      row: defaultPetSprite.states.idle.row,
      frames: defaultPetSprite.states.idle.frames,
    });
  }

  function isHappy(): boolean {
    return performance.now() < happyUntil;
  }

  function stayHappy(durationMs: number): void {
    happyUntil = Math.max(happyUntil, performance.now() + durationMs);
    cancel(happyTimer);
    happyTimer = later(syncStandingSign, happyUntil - performance.now() + 20);
    syncStandingSign();
  }

  function syncStandingSign(): void {
    const next = selectStandingSign(currentInput(), isHappy());
    if (next !== standing) {
      const previous = standing;
      standing = next;
      if (previous === "sleep") {
        cancel(snoreTimer);
        hush(snores);
      }
      if (previous === "needs-you") hideBang();
      if (next === "sleep") {
        hush(hearts);
        snoreCount = 0;
        scheduleSnore((isClassic() ? classicDelayMs : motionDelayMs).sleep);
      }
      if (next === "needs-you") showBang(true);
    }
    applyClassicFace();
  }

  function showHearts(reason: PetHeartsReason): void {
    if (reason === "welcome" && input.feelings?.needsYou) return;
    const delay = (isClassic() ? classicDelayMs : motionDelayMs)[reason];
    const count = heartCounts[reason];
    if (reason !== "welcome") stayHappy(delay + count * heartStaggerMs + happyAfterMs);
    for (let index = 0; index < count; index += 1) {
      const timer = later(() => {
        queuedHearts.delete(timer);
        if (standing === "sleep" || hearts.size >= maxHeartsAlive) return;
        const side = count === 1 ? between(-8, 8) : (index % 2 ? 1 : -1) * between(8, 34);
        showHeart(side);
      }, delay + index * heartStaggerMs);
      queuedHearts.add(timer);
    }
  }

  function strokeSleeping(): void {
    if (strokedPx < sleepyHeartEveryPx || performance.now() - lastSleepyHeartAt < sleepyHeartPauseMs) return;
    strokedPx = 0;
    lastSleepyHeartAt = performance.now();
    showHeart(-10, { lifeMs: 2_600, risePx: 60, driftPx: -30 }, { soft: 18, cells: 2 });
  }

  function strokeAwake(point: RubPoint): void {
    const now = performance.now();
    if (now - lastRubReportAt >= rubReportMs) {
      lastRubReportAt = now;
      options.onRubbed();
    }
    stayHappy(happyAfterMs);
    if (strokedPx < heartEveryPx || hearts.size >= maxHeartsAlive) return;
    strokedPx = 0;
    const head = findHead();
    if (!head) return;
    const scale = signScale;
    showHeart(clamp(((point.x - head.x) * 0.9) / scale + between(-17, 17), -58, 58));
  }

  function reset(): void {
    cancel(happyTimer);
    happyUntil = 0;
    for (const timer of queuedHearts) cancel(timer);
    queuedHearts.clear();
    hush(hearts);
    syncStandingSign();
  }

  const onReducedMotionChange = (): void => reset();
  reducedMotion.addEventListener("change", onReducedMotionChange);

  return {
    update(next) {
      if (disposed) return;
      const newlyNeeded = Boolean(next.feelings?.needsYou) && !input.feelings?.needsYou;
      input = next;
      const active = currentInput();
      if (!active.feelings || active.paused || active.suspended) {
        reset();
        return;
      }
      syncStandingSign();
      if (newlyNeeded && standing === "needs-you" && next.semanticState !== "resting") hop();
      const burst = active.feelings.hearts;
      if (burst && burst.id !== lastHeartsId) {
        lastHeartsId = burst.id;
        showHearts(burst.reason);
      }
    },
    refresh() {
      if (disposed) return;
      measuredHead = null;
      if (bang) showBang(false);
      if (hasBubble()) hush(snores);
      applyClassicFace();
    },
    stroke(point) {
      const travelled = rubGesture.move(point, performance.now());
      const active = currentInput();
      if (disposed || !point || travelled === 0 || !active.feelings || active.paused || active.suspended) return;
      strokedPx += travelled;
      if (active.semanticState === "resting") strokeSleeping();
      else strokeAwake(point);
    },
    dispose() {
      disposed = true;
      reducedMotion.removeEventListener("change", onReducedMotionChange);
      for (const timer of timers) window.clearTimeout(timer);
      timers.clear();
      layer.remove();
      if (reportedArea) options.onSignAreaChange(null);
    },
  };
}
