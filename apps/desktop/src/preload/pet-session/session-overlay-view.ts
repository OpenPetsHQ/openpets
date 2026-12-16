// ---------------------------------------------------------------------------
// Practice session overlay (ui:session) — the host-rendered surface around
// the default pet. The host coordinator sends a validated descriptor over
// "openpets:session-overlay"; this shell owns the run state machine and lead-in
// countdown, the frame loop, the practice picker, and reports control events
// back. Each descriptor kind has a practice view under `pet-session/`.
// ---------------------------------------------------------------------------

import type { IpcRenderer } from "electron";

import { createSessionOrb } from "./orb-renderer.js";
import { createBreathingPractice } from "./breathing-practice.js";
import { createPmrPractice } from "./pmr-practice.js";
import { createGroundingPractice } from "./grounding-practice.js";
import { createPlayerPractice } from "./player-practice.js";
import { createSoundscapePractice } from "./soundscape-practice.js";
import {
  chromeFallback,
  createEl,
  createPhaseAudioCues,
  createSessionCardDom,
  createSessionGeometryCoordinator,
  easeInOutSine,
  formatClock,
  formatSeconds,
  IDLE_COLOR,
  readGeometryVar,
  sessionIcons,
} from "./session-overlay-chrome.js";
import type {
  SessionDescriptor,
  SessionHeaderMenuItem,
  SessionPracticeUi,
  SessionPracticeView,
  SessionRunCompletion,
  SessionRunState,
} from "./session-types.js";

export interface InstallDefaultPetSessionOptions {
  readonly ipcRenderer: IpcRenderer;
  readonly escapeHtml: (text: string) => string;
}

export function installDefaultPetSession({ ipcRenderer, escapeHtml }: InstallDefaultPetSessionOptions): void {
  if (document.documentElement?.dataset?.petRole !== "default") return;

  let orbRadius = readGeometryVar("--session-orb-radius", 140);
  let chromeStrings: Readonly<Record<string, string>> = { ...chromeFallback };
  const chromeText = (key: string, vars?: Readonly<Record<string, string | number>>): string => {
    const own = chromeStrings[key];
    let text = typeof own === "string" && own ? own : (chromeFallback[key] ?? "");
    if (vars) {
      for (const [name, value] of Object.entries(vars)) {
        text = text.split(`{${name}}`).join(String(value));
      }
    }
    return text;
  };
  const escapeChromeText = (key: string, vars?: Readonly<Record<string, string | number>>): string => {
    return escapeHtml(chromeText(key, vars));
  };

  let descriptor: SessionDescriptor | null = null;
  let practice: SessionPracticeView | null = null;
  let runState: SessionRunState = "idle";
  let countdownRemainingMs = 0;
  let lastFrameAt = 0;
  let rafHandle: number | null = null;
  let pulseStartedAt = -10;
  let breathValue = 0;
  const currentColor: [number, number, number] = [...IDLE_COLOR];
  let targetColor: readonly [number, number, number] = IDLE_COLOR;
  let currentPhaseCss = "#7ab3ff";
  let lastCountdownText = "";

  const sendSessionEvent = (payload: Readonly<Record<string, unknown>>): void => {
    ipcRenderer.send("openpets:session-overlay-event", payload);
  };

  const audioCues = createPhaseAudioCues();
  const dom = createSessionCardDom();
  const geometry = createSessionGeometryCoordinator({
    card: dom.card,
    getDescriptor: () => descriptor,
    onOrbRadiusChange: (radius) => {
      orbRadius = radius;
    },
    sendContentHeight: (payload) => ipcRenderer.send("openpets:session-overlay-content-height", payload),
  });
  const orb = createSessionOrb(dom.orbCanvas);

  // --- Rendering helpers ---------------------------------------------------

  const triggerPulse = (nowSeconds: number): void => {
    pulseStartedAt = nowSeconds;
  };

  const setPhaseColor = (rgb: readonly [number, number, number], css: string): void => {
    targetColor = rgb;
    currentPhaseCss = css;
    document.documentElement.style.setProperty("--session-phase-color", css);
  };

  const setCountText = (text: string): void => {
    if (text === lastCountdownText) return;
    lastCountdownText = text;
    dom.phaseCountValue.textContent = text;
  };

  const appendStepSegment = (seconds: number, labelText: string): void => {
    const step = createEl("div", "session-step");
    step.style.flexGrow = String(Math.max(1, seconds));
    const bar = createEl("div", "session-step-bar");
    bar.appendChild(createEl("div", "session-step-fill"));
    const label = createEl("div", "session-step-label");
    label.textContent = labelText;
    step.appendChild(bar);
    step.appendChild(label);
    dom.widgets.steps.appendChild(step);
  };

  const petCompanionName = (): string => {
    const name = document.documentElement.dataset.petDisplayName;
    return typeof name === "string" && name.trim() ? name.trim() : "your pet";
  };

  const renderPhaseText = (): void => {
    if (!descriptor || !practice) return;
    const custom = practice.headerText?.(runState);
    if (custom) {
      dom.phaseName.textContent = custom.title;
      dom.phaseGuidance.textContent = custom.subtitle ?? "";
      dom.phaseCount.style.display = "none";
      practice.renderPhaseDetails();
      return;
    }
    if (runState === "complete") {
      dom.phaseName.textContent = chromeText("complete");
      dom.phaseGuidance.textContent = chromeText("completeGuidance");
      dom.phaseCount.style.display = "none";
    } else if (runState === "countdown") {
      dom.phaseName.textContent = chromeText("getReady");
      dom.phaseGuidance.textContent = chromeText("getReadyGuidance");
      dom.phaseCount.style.display = "";
    } else if (runState === "idle") {
      dom.phaseName.textContent = descriptor.title;
      dom.phaseGuidance.textContent = descriptor.subtitle ?? chromeText("idleGuidance");
      dom.phaseCount.style.display = "none";
      practice.renderIdle();
    } else {
      const phase = practice.runningPhase();
      if (!phase) return;
      const paused = runState === "paused";
      dom.phaseName.textContent = paused ? chromeText("paused") : phase.name;
      dom.phaseGuidance.textContent = paused ? chromeText("pausedGuidance") : phase.guidance;
      dom.phaseCount.style.display = paused || practice.hidesCount ? "none" : "";
    }
    practice.renderPhaseDetails();
  };

  /** Dots/bar state, the count label, and the paw footer line. */
  const renderProgressMeta = (): void => {
    if (!descriptor || !practice) return;
    practice.renderProgressMeta();
    let footerText: string;
    if (runState === "complete") footerText = chromeText("footerComplete");
    else if (runState === "idle" || runState === "countdown") footerText = chromeText("footerReady");
    else footerText = chromeText(practice.footerActiveKey, { name: petCompanionName() });
    dom.footer.textContent = `🐾  ${footerText}  🐾`;
  };

  const primaryButtonContent = (): string => {
    const custom = practice?.primaryContent?.(runState);
    if (custom) return custom;
    if (runState === "countdown") return `${sessionIcons.play}<span>${escapeChromeText("startNow")}</span>`;
    if (runState === "active") return `${sessionIcons.pause}<span>${escapeChromeText("pause")}</span>`;
    if (runState === "paused") return `${sessionIcons.play}<span>${escapeChromeText("resume")}</span>`;
    if (runState === "complete") return `${sessionIcons.done}<span>${escapeChromeText("done")}</span>`;
    return `${sessionIcons.play}<span>${escapeChromeText("start")}</span>`;
  };

  const currentPracticeId = (): string => descriptor?.practiceId ?? descriptor?.kind ?? "";

  // --- Practice picker ---------------------------------------------------

  let practiceMenuOpen = false;

  const headerItems = (): readonly SessionHeaderMenuItem[] => practice?.headerMenuItems?.() ?? [];

  const canSwitchPractice = (): boolean => {
    if (headerItems().length > 1) return true;
    const practices = descriptor?.practices;
    return Boolean(practices && practices.length > 1 && (runState === "idle" || runState === "complete"));
  };

  const practiceMenuOptions = (): HTMLButtonElement[] => {
    return Array.from(dom.practiceMenu.querySelectorAll<HTMLButtonElement>(".session-practice-option"));
  };

  const menuThumb = (item: SessionHeaderMenuItem): HTMLSpanElement => {
    const thumb = createEl("span", "session-practice-option-icon");
    if (item.imageUrl) {
      thumb.classList.add("has-image");
      const img = createEl("img");
      img.alt = "";
      img.src = item.imageUrl;
      thumb.appendChild(img);
    } else {
      thumb.innerHTML = item.iconSvg ?? sessionIcons.leaf;
    }
    return thumb;
  };

  const renderPracticeMenu = (): void => {
    if (!descriptor) return;
    dom.practiceMenu.textContent = "";
    const items = headerItems();
    for (const item of items) {
      const option = createEl("button", "session-practice-option");
      option.type = "button";
      option.tabIndex = -1;
      option.setAttribute("role", "menuitemradio");
      option.setAttribute("aria-checked", item.current ? "true" : "false");
      option.classList.toggle("is-current", item.current);
      const name = createEl("span", "session-practice-option-name");
      name.textContent = item.label;
      const mark = createEl("span", "session-practice-option-mark");
      if (item.current) mark.innerHTML = sessionIcons.check;
      option.appendChild(menuThumb(item));
      option.appendChild(name);
      option.appendChild(mark);
      option.addEventListener("click", () => {
        setPracticeMenuOpen(false);
        if (!item.current) item.select();
      });
      dom.practiceMenu.appendChild(option);
    }
    const practicesOpen = runState === "idle" || runState === "complete";
    if (items.length > 0 && practicesOpen && (descriptor.practices?.length ?? 0) > 1) {
      dom.practiceMenu.appendChild(createEl("div", "session-practice-menu-divider"));
    }
    if (items.length > 0 && !practicesOpen) return;
    const currentId = currentPracticeId();
    for (const choice of descriptor.practices ?? []) {
      const option = createEl("button", "session-practice-option");
      option.type = "button";
      option.tabIndex = -1;
      option.setAttribute("role", "menuitemradio");
      const isCurrent = choice.id === currentId;
      option.setAttribute("aria-checked", isCurrent ? "true" : "false");
      option.classList.toggle("is-current", isCurrent);

      const icon = createEl("span", "session-practice-option-icon");
      icon.innerHTML = choice.iconPaths
        ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" aria-hidden="true">${choice.iconPaths}</svg>`
        : sessionIcons.leaf;
      const name = createEl("span", "session-practice-option-name");
      name.textContent = choice.name;
      const mark = createEl("span", "session-practice-option-mark");
      if (isCurrent) mark.innerHTML = sessionIcons.check;

      option.appendChild(icon);
      option.appendChild(name);
      option.appendChild(mark);
      option.addEventListener("click", () => {
        setPracticeMenuOpen(false);
        if (!isCurrent) sendSessionEvent({ type: "practiceSelected", practiceId: choice.id });
      });
      dom.practiceMenu.appendChild(option);
    }
  };

  const setPracticeMenuOpen = (open: boolean): void => {
    const focusWasInMenu = dom.practiceMenu.contains(document.activeElement);
    practiceMenuOpen = open && canSwitchPractice();
    dom.card.classList.toggle("is-practice-menu-open", practiceMenuOpen);
    dom.headerSwitch.setAttribute("aria-expanded", practiceMenuOpen ? "true" : "false");
    if (practiceMenuOpen) {
      renderPracticeMenu();
      const options = practiceMenuOptions();
      const current = options.find((option) => option.getAttribute("aria-checked") === "true");
      (current ?? options[0])?.focus();
    } else if (focusWasInMenu) {
      dom.headerSwitch.focus();
    }
  };

  dom.practiceMenu.addEventListener("keydown", (event) => {
    const options = practiceMenuOptions();
    if (options.length === 0) return;
    const index = document.activeElement instanceof HTMLButtonElement
      ? options.indexOf(document.activeElement)
      : -1;
    let next = -1;
    if (event.key === "ArrowDown") next = (index + 1) % options.length;
    else if (event.key === "ArrowUp") next = (index - 1 + options.length) % options.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = options.length - 1;
    else if (event.key === "Tab") {
      setPracticeMenuOpen(false);
      return;
    }
    if (next < 0) return;
    event.preventDefault();
    options[next]?.focus();
  });

  const renderPracticeSwitch = (): void => {
    const switchable = canSwitchPractice();
    dom.headerSwitch.classList.toggle("is-switchable", switchable);
    dom.headerSwitch.tabIndex = switchable ? 0 : -1;
    dom.headerSwitch.setAttribute("aria-label", switchable ? chromeText("switchPractice") : "");
    dom.headerChevron.style.display = switchable ? "" : "none";
    if (!switchable && practiceMenuOpen) setPracticeMenuOpen(false);
  };

  const renderAudioButton = (): void => {
    const available = audioCues.hasAvailableCue();
    dom.audioBtn.style.display = available ? "" : "none";
    if (!available) return;
    const muted = !audioCues.isEnabled();
    dom.audioBtn.innerHTML = muted ? sessionIcons.volumeOff : sessionIcons.volumeOn;
    dom.audioBtn.setAttribute("aria-label", chromeText(muted ? "unmute" : "mute"));
    dom.audioBtn.setAttribute("title", chromeText(muted ? "unmute" : "mute"));
    dom.audioBtn.setAttribute("aria-pressed", muted ? "true" : "false");
  };

  const renderStatics = (): void => {
    if (!descriptor || !practice) return;
    practice.renderStatics();

    renderAudioButton();
    dom.closeBtn.setAttribute("aria-label", chromeText("close"));
    dom.closeBtn.setAttribute("title", `${chromeText("close")} (Esc)`);
    dom.infoBtn.setAttribute("aria-label", chromeText("about"));
    dom.infoBtn.setAttribute("title", chromeText("about"));
    dom.card.classList.toggle("is-complete", runState === "complete");
    dom.primaryBtn.innerHTML = primaryButtonContent();
    const secondary = practice.secondaryContent?.(runState);
    if (secondary === undefined) {
      dom.restartBtn.innerHTML = `${sessionIcons.restart}<span>${escapeChromeText(runState === "complete" ? "again" : "restart")}</span>`;
      dom.restartBtn.style.display = runState === "idle" || runState === "countdown" ? "none" : "";
    } else {
      dom.restartBtn.innerHTML = secondary ?? "";
      dom.restartBtn.style.display = secondary ? "" : "none";
    }
    dom.infoBtn.style.display = descriptor.info ? "" : "none";
    dom.phaseCountUnit.textContent = practice.countUnit ?? "s";
    dom.paceTileIcon.innerHTML = practice.paceIconSvg ?? sessionIcons.waveform;
    renderPracticeSwitch();

    renderProgressMeta();
    renderPhaseText();
    geometry.schedule();
  };

  // --- Run control ---------------------------------------------------------

  const resetClock = (): void => {
    practice?.reset();
    lastCountdownText = "";
  };

  const eventProgress = (): { readonly patternId: string | null; readonly cycle: number } => {
    return practice ? practice.eventProgress() : { patternId: null, cycle: 0 };
  };

  const completeRun = (completion: SessionRunCompletion): void => {
    runState = "complete";
    audioCues.stopCuePlayback();
    sendSessionEvent({ type: "completed", patternId: completion.patternId, cycles: completion.cycles });
    renderStatics();
  };

  const beginActiveRun = (): void => {
    if (!descriptor || !practice) return;
    resetClock();
    breathValue = Math.min(breathValue, 0.05);
    runState = "active";
    triggerPulse(performance.now() / 1000);
    renderStatics();
    practice.onBegin();
    sendSessionEvent({ type: "started", patternId: eventProgress().patternId });
  };

  const startRun = (): void => {
    if (!descriptor || !practice || !practice.canStart()) return;
    const countdownSeconds = Number(descriptor.countdownSeconds);
    if (Number.isFinite(countdownSeconds) && countdownSeconds > 0) {
      resetClock();
      runState = "countdown";
      countdownRemainingMs = countdownSeconds * 1000;
      renderStatics();
      return;
    }
    beginActiveRun();
  };

  const pauseRun = (): void => {
    if (!practice || practice.pausable === false) return;
    practice.onPause?.();
    runState = "paused";
    audioCues.stopCuePlayback();
    const progress = eventProgress();
    sendSessionEvent({ type: "paused", patternId: progress.patternId, cycle: progress.cycle });
    renderStatics();
  };

  const resumeRun = (): void => {
    if (!practice) return;
    runState = "active";
    practice.onResume?.();
    const progress = eventProgress();
    sendSessionEvent({ type: "resumed", patternId: progress.patternId, cycle: progress.cycle });
    renderStatics();
  };

  const stopRun = (): void => {
    audioCues.stopCuePlayback();
    practice?.onStop?.();
    const progress = eventProgress();
    sendSessionEvent({ type: "stopped", patternId: progress.patternId, cycle: progress.cycle });
    runState = "idle";
    resetClock();
    renderStatics();
  };

  const returnToIdle = (): void => {
    runState = "idle";
    resetClock();
  };

  const dismissOverlay = (): void => {
    sendSessionEvent({ type: "dismissed" });
  };

  // --- Practices -----------------------------------------------------------

  const ui: SessionPracticeUi = {
    descriptor: () => descriptor,
    runState: () => runState,
    chromeText,
    escapeChromeText,
    completeRun,
    resolveMedia: (url) => (
      ipcRenderer.invoke("openpets:session-media-get", url).catch(() => null) as Promise<string | null>
    ),
    send: sendSessionEvent,
    playPhaseCue: (phaseKind, patternId) => audioCues.playPhaseCue(phaseKind, patternId, runState),
    stopCuePlayback: () => audioCues.stopCuePlayback(),
    triggerPulse,
    setPhaseColor,
    setCountText,
    appendStepSegment,
    scheduleGeometry: () => geometry.schedule(),
    renderStatics,
    renderPhaseText,
    renderProgressMeta,
    resetClock,
    returnToIdle,
    easeInOutSine,
    formatClock,
    formatSeconds,
    widgets: dom.widgets,
  };

  const practiceViews = {
    breathing: createBreathingPractice(ui) as SessionPracticeView,
    pmr: createPmrPractice(ui) as SessionPracticeView,
    grounding: createGroundingPractice(ui) as SessionPracticeView,
    player: createPlayerPractice(ui) as SessionPracticeView,
    soundscape: createSoundscapePractice(ui) as SessionPracticeView,
  } as const;

  const mountPractice = (next: SessionPracticeView | null): void => {
    if (practice === next) return;
    practice?.deactivate();
    practice?.extraControls?.remove();
    practice = next;
    dom.card.classList.toggle("is-compact", Boolean(next?.compact));
    dom.practiceRows.replaceChildren(...(next ? next.topRows : []));
    const sharedDisplay = next?.hidesSharedRows ? "none" : "";
    dom.dotsRow.style.display = sharedDisplay;
    dom.tiles.style.display = sharedDisplay;
    dom.widgets.steps.style.display = sharedDisplay;
    if (next?.extraControls) dom.controls.insertBefore(next.extraControls, dom.restartBtn);
  };

  // --- Frame loop ----------------------------------------------------------

  const frame = (now: number): void => {
    rafHandle = null;
    if (!descriptor || !practice) return;
    const nowSeconds = now / 1000;
    const deltaMs = lastFrameAt > 0 ? Math.min(120, now - lastFrameAt) : 0;
    lastFrameAt = now;

    if (runState === "active") {
      const completion = practice.advance(deltaMs, nowSeconds);
      if (completion) completeRun(completion);
    }

    if (runState === "countdown") {
      countdownRemainingMs -= deltaMs;
      if (countdownRemainingMs <= 0) {
        beginActiveRun();
      } else {
        setCountText(String(Math.max(1, Math.ceil(countdownRemainingMs / 1000))));
      }
    }

    const settlingToStart = runState === "countdown" && countdownRemainingMs < 1600;
    const breathTarget = practice.breathTarget(nowSeconds, settlingToStart);
    const smoothing = runState === "active" ? 0.16 : 0.05;
    breathValue += (breathTarget - breathValue) * smoothing;

    for (let channel = 0; channel < 3; channel += 1) {
      const target = runState === "active" ? (targetColor[channel] ?? 0) : (IDLE_COLOR[channel] ?? 0);
      currentColor[channel] = (currentColor[channel] ?? 0) + (target - (currentColor[channel] ?? 0)) * 0.06;
    }

    practice.renderFrame(breathValue, currentPhaseCss);

    let energy = 1.0;
    if (runState === "paused") energy = 0.55;
    else if (runState === "idle") energy = 0.7;
    else if (runState === "countdown") energy = 0.8;
    orb.draw({
      radius: orbRadius,
      time: nowSeconds,
      breath: breathValue,
      energy,
      pulse: pulseStartedAt,
      tint: currentColor,
    });

    rafHandle = requestAnimationFrame(frame);
  };

  const startFrameLoop = (): void => {
    if (rafHandle === null) {
      lastFrameAt = 0;
      rafHandle = requestAnimationFrame(frame);
    }
  };

  const stopFrameLoop = (): void => {
    if (rafHandle !== null) {
      cancelAnimationFrame(rafHandle);
      rafHandle = null;
    }
  };

  // --- Controls ------------------------------------------------------------

  dom.primaryBtn.addEventListener("click", () => {
    if (!descriptor || !practice) return;
    if (practice.onPrimary?.(runState)) return;
    if (runState === "active") pauseRun();
    else if (runState === "paused") resumeRun();
    else if (runState === "complete") dismissOverlay();
    else if (runState === "countdown") beginActiveRun();
    else startRun();
  });

  dom.restartBtn.addEventListener("click", () => {
    if (!descriptor || !practice || runState === "idle") return;
    if (practice.onSecondary?.(runState)) return;
    startRun();
  });

  dom.headerSwitch.addEventListener("click", () => {
    if (!descriptor || !canSwitchPractice()) return;
    setPracticeMenuOpen(!practiceMenuOpen);
  });

  document.addEventListener("mousedown", (event) => {
    if (!practiceMenuOpen || !(event.target instanceof Element)) return;
    if (dom.practiceMenu.contains(event.target) || dom.headerSwitch.contains(event.target)) return;
    setPracticeMenuOpen(false);
  });

  dom.audioBtn.addEventListener("click", () => {
    if (!audioCues.hasCues()) return;
    const enabled = audioCues.toggleEnabled();
    renderAudioButton();
    sendSessionEvent({ type: "audioToggled", enabled });
  });

  dom.infoBtn.addEventListener("click", () => {
    if (!descriptor?.info) return;
    sendSessionEvent({ type: "infoOpened" });
  });

  dom.closeBtn.addEventListener("click", dismissOverlay);

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !descriptor) return;
    if (practiceMenuOpen) {
      setPracticeMenuOpen(false);
      return;
    }
    dismissOverlay();
  });

  // --- Descriptor intake ---------------------------------------------------

  const applyPayload = (payload: unknown): void => {
    const payloadObj = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
    if (payloadObj?.chrome && typeof payloadObj.chrome === "object") {
      chromeStrings = { ...chromeFallback, ...(payloadObj.chrome as Record<string, string>) };
    }
    audioCues.applyPayload(payloadObj ? payloadObj.audio : null);

    const previous = descriptor;
    const rawDescriptor = payloadObj?.descriptor;
    const next = rawDescriptor && typeof rawDescriptor === "object"
      ? (rawDescriptor as SessionDescriptor)
      : null;
    const nextPractice = next && next.kind in practiceViews ? practiceViews[next.kind] : null;
    descriptor = nextPractice ? next : null;

    if (!descriptor || !nextPractice) {
      geometry.resetLastReportedHeight();
      document.documentElement.dataset.sessionOpen = "false";
      runState = "idle";
      resetClock();
      stopFrameLoop();
      mountPractice(null);
      return;
    }

    document.documentElement.dataset.sessionOpen = "true";
    const practiceChanged = Boolean(
      previous && (previous.kind !== descriptor.kind || previous.practiceId !== descriptor.practiceId),
    );
    if (!previous || practiceChanged) {
      geometry.resetLastReportedHeight();
      setPracticeMenuOpen(false);
      mountPractice(nextPractice);
      nextPractice.enter(descriptor);
      runState = "idle";
      resetClock();
      renderStatics();
      startFrameLoop();
      if (descriptor.autoStart) startRun();
    } else {
      nextPractice.update(descriptor);
    }
  };

  ipcRenderer.on("openpets:session-overlay", (_event, payload) => applyPayload(payload));

  // Plugin-driven controls (pet menu commands relayed through the host).
  ipcRenderer.on("openpets:session-overlay-control", (_event, action) => {
    if (!descriptor || !practice || !eventProgress().patternId) return;
    if (action === "pause" && runState === "active") pauseRun();
    else if (action === "resume" && runState === "paused") resumeRun();
    else if (action === "stop" && (runState === "active" || runState === "paused")) stopRun();
  });

  ipcRenderer
    .invoke("openpets:session-overlay-get")
    .then((existing) => {
      if (existing && !descriptor) applyPayload(existing);
    })
    .catch(() => undefined);
}
