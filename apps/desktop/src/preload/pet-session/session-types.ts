export type SessionRunState = "idle" | "countdown" | "active" | "paused" | "complete";

export type SessionPhaseKind = "in" | "hold" | "out";

export interface BreathingPhase {
  readonly kind: SessionPhaseKind;
  readonly seconds: number;
  readonly label?: string;
}

export interface BreathingPattern {
  readonly id: string;
  readonly name: string;
  readonly hint?: string;
  readonly cycles: number | null;
  readonly phases: readonly BreathingPhase[];
}

export interface BreathingDescriptor {
  readonly kind: "breathing";
  readonly practiceId?: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly countdownSeconds?: number;
  readonly autoStart?: boolean;
  readonly info?: unknown;
  readonly practices?: readonly SessionPracticeChoice[];
  readonly patternId: string;
  readonly patterns: readonly BreathingPattern[];
}

export interface PmrStep {
  readonly name?: string;
  readonly tenseSeconds: number;
  readonly releaseSeconds: number;
  readonly tenseLabel?: string;
  readonly releaseLabel?: string;
  readonly tenseCue?: string;
  readonly releaseCue?: string;
  readonly tenseCues?: readonly string[];
  readonly releaseCues?: readonly string[];
  readonly tenseImageUrl?: string | null;
  readonly releaseImageUrl?: string | null;
}

export interface PmrDescriptor {
  readonly kind: "pmr";
  readonly practiceId?: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly countdownSeconds?: number;
  readonly autoStart?: boolean;
  readonly info?: unknown;
  readonly practices?: readonly SessionPracticeChoice[];
  readonly steps: readonly PmrStep[];
}

export interface GroundingItem {
  readonly text: string;
  readonly guidance?: string;
}

export interface GroundingStep {
  readonly title: string;
  readonly prompt: string;
  readonly label: string;
  readonly iconPaths?: string;
  readonly items: readonly GroundingItem[];
}

export interface GroundingDescriptor {
  readonly kind: "grounding";
  readonly practiceId?: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly countdownSeconds?: number;
  readonly autoStart?: boolean;
  readonly info?: unknown;
  readonly practices?: readonly SessionPracticeChoice[];
  readonly steps: readonly GroundingStep[];
}

export interface PlayerSegment {
  readonly caption: string;
  readonly audioUrl: string;
}

export interface PlayerTrack {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly coverUrl?: string;
  readonly segments: readonly PlayerSegment[];
}

export interface PlayerDescriptor {
  readonly kind: "player";
  readonly practiceId?: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly narrationNote?: string;
  readonly countdownSeconds?: number;
  readonly autoStart?: boolean;
  readonly info?: unknown;
  readonly practices?: readonly SessionPracticeChoice[];
  readonly trackId: string;
  readonly segmentGapSeconds?: number;
  readonly tracks: readonly PlayerTrack[];
}

export type SoundscapeRange = number | { readonly min: number; readonly max: number };

export interface SoundscapeLayer {
  readonly loop?: boolean;
  readonly files: readonly string[];
  readonly volume: SoundscapeRange;
  readonly pan?: SoundscapeRange;
  readonly fadeIn?: number;
  readonly fadeOut?: number;
  readonly crossfade?: number;
  readonly pitch?: SoundscapeRange;
  readonly duration?: number;
  readonly interval?: {
    readonly type?: "random" | "wave";
    readonly min: number;
    readonly max: number;
    readonly increment?: number;
  };
}

export interface SoundscapeScene {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly coverUrl?: string;
  readonly layers: readonly SoundscapeLayer[];
}

export interface SoundscapeDescriptor {
  readonly kind: "soundscape";
  readonly practiceId?: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly countdownSeconds?: number;
  readonly autoStart?: boolean;
  readonly info?: unknown;
  readonly practices?: readonly SessionPracticeChoice[];
  readonly sceneId: string;
  readonly timerMinutes?: readonly number[];
  readonly scenes: readonly SoundscapeScene[];
}

export type SessionDescriptor =
  | BreathingDescriptor
  | PmrDescriptor
  | GroundingDescriptor
  | PlayerDescriptor
  | SoundscapeDescriptor;

export interface SessionPracticeChoice {
  readonly id: string;
  readonly name: string;
  readonly iconPaths?: string;
}

export interface SessionRunCompletion {
  readonly patternId: string | null;
  readonly cycles: number;
}

export interface SessionPhaseDisplay {
  readonly name: string;
  readonly guidance: string;
}

export interface SessionHeaderDisplay {
  readonly title: string;
  readonly subtitle?: string;
}

export interface SessionHeaderMenuItem {
  readonly label: string;
  readonly imageUrl?: string;
  readonly iconSvg?: string;
  readonly current: boolean;
  readonly select: () => void;
}

export interface SessionWidgets {
  readonly topbarIcon: HTMLElement;
  readonly dotsBox: HTMLElement;
  readonly dotsBar: HTMLElement;
  readonly dotsBarFill: HTMLElement;
  readonly dotsCount: HTMLElement;
  readonly timerValue: HTMLElement;
  readonly timerLabel: HTMLElement;
  readonly lungsTile: HTMLElement;
  readonly lungsIcon: HTMLElement;
  readonly phaseWord: HTMLElement;
  readonly paceTile: HTMLElement;
  readonly paceValue: HTMLElement;
  readonly paceLabel: HTMLElement;
  readonly steps: HTMLElement;
}

export interface SessionPracticeUi {
  descriptor(): SessionDescriptor | null;
  runState(): SessionRunState;
  chromeText(key: string, vars?: Readonly<Record<string, string | number>>): string;
  escapeChromeText(key: string, vars?: Readonly<Record<string, string | number>>): string;
  completeRun(completion: SessionRunCompletion): void;
  resolveMedia(url: string): Promise<string | null>;
  send(payload: Readonly<Record<string, unknown>>): void;
  playPhaseCue(phaseKind: SessionPhaseKind, patternId: string): void;
  stopCuePlayback(): void;
  triggerPulse(nowSeconds: number): void;
  setPhaseColor(rgb: readonly [number, number, number], css: string): void;
  setCountText(text: string): void;
  appendStepSegment(seconds: number, labelText: string): void;
  scheduleGeometry(): void;
  renderStatics(): void;
  renderPhaseText(): void;
  renderProgressMeta(): void;
  resetClock(): void;
  returnToIdle(): void;
  easeInOutSine(t: number): number;
  formatClock(totalSeconds: number): string;
  formatSeconds(seconds: number): string;
  readonly widgets: SessionWidgets;
}

export interface SessionPracticeView<TDescriptor extends SessionDescriptor = SessionDescriptor> {
  readonly kind: TDescriptor["kind"];
  readonly topRows: readonly HTMLElement[];
  readonly extraControls?: HTMLElement;
  readonly footerActiveKey: string;
  readonly compact?: boolean;
  readonly hidesSharedRows?: boolean;
  readonly hidesCount?: boolean;
  readonly pausable?: boolean;
  readonly countUnit?: string;
  readonly paceIconSvg?: string;
  enter(descriptor: TDescriptor): void;
  update(descriptor: TDescriptor): void;
  reset(): void;
  canStart(): boolean;
  eventProgress(): { readonly patternId: string | null; readonly cycle: number };
  onBegin(): void;
  onPause?(): void;
  onResume?(): void;
  onStop?(): void;
  advance(deltaMs: number, nowSeconds: number): SessionRunCompletion | null;
  primaryContent?(runState: SessionRunState): string | null | undefined;
  onPrimary?(runState: SessionRunState): boolean;
  secondaryContent?(runState: SessionRunState): string | null | undefined;
  onSecondary?(runState: SessionRunState): boolean;
  headerText?(runState: SessionRunState): SessionHeaderDisplay | null;
  headerMenuItems?(): readonly SessionHeaderMenuItem[];
  renderStatics(): void;
  renderProgressMeta(): void;
  renderIdle(): void;
  runningPhase(): SessionPhaseDisplay | null;
  renderPhaseDetails(): void;
  breathTarget(nowSeconds: number, settlingToStart: boolean): number;
  renderFrame(breathValue: number, phaseCss: string): void;
  deactivate(): void;
}
