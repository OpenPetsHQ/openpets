/**
 * Practice session overlay descriptor types and shared icon allowlist.
 *
 * Intentionally dependency-free so shared and renderer layers can consume
 * descriptor contracts without pulling in runtime validation or Electron.
 */

export type SessionBreathPhaseKind = "in" | "hold" | "out";

export interface SessionBreathPhase {
  readonly kind: SessionBreathPhaseKind;
  /** Seconds, 1–30, rounded to a quarter second. */
  readonly seconds: number;
  readonly label?: string;
}

/** Pattern-specific inhale/exhale cue pair: raw manifest refs in, bridge-resolved paths out. */
export interface SessionPatternCues {
  readonly inhale?: SessionAssetRef;
  readonly exhale?: SessionAssetRef;
  readonly inhaleSoundPath?: string;
  readonly exhaleSoundPath?: string;
}

export interface SessionBreathPattern {
  readonly id: string;
  readonly name: string;
  readonly hint?: string;
  readonly phases: readonly SessionBreathPhase[];
  /** Cycles per run (1–99) or null for until-stopped. */
  readonly cycles: number | null;
  /** Cues timed to this pattern; overrides the descriptor-level audio pair. */
  readonly cues?: SessionPatternCues;
}

/** Named host icons for Info cards, practice choices, and grounding steps. */
export const sessionInfoIconNames = new Set([
  "activity",
  "wind",
  "trending-down",
  "heart-pulse",
  "shield-check",
  "brain",
  "person-standing",
  "armchair",
  "calendar-check",
  "leaf",
  "sparkles",
  "timer",
  "square",
  "moon",
  "zap",
  "anchor",
  "eye",
  "hand",
  "ear",
  "flower",
  "coffee",
  "headphones",
  "waves",
]);

export interface SessionInfoCard {
  readonly title: string;
  readonly body: string;
  readonly url?: string;
  readonly icon?: string;
  /** Short accent line under the body (e.g. what a pattern is best for). */
  readonly detail?: string;
  /** Marks the card for the practice's current choice (e.g. the selected pattern). */
  readonly highlighted?: boolean;
}

export interface SessionInfoSection {
  readonly heading: string;
  readonly body?: string;
  readonly items?: readonly string[];
  readonly cards?: readonly SessionInfoCard[];
}

export interface SessionCitation {
  readonly label: string;
  readonly url?: string;
}

/** Manifest asset reference passed through for host-side resolution. */
export interface SessionAssetRef {
  readonly kind: string;
  readonly name: string;
}

export interface SessionInfo {
  readonly intro?: string;
  readonly sections: readonly SessionInfoSection[];
  readonly citations: readonly SessionCitation[];
  readonly disclaimer?: string;
  readonly site?: { readonly label: string; readonly url: string };
  /** Raw manifest asset ref; the SDK bridge resolves it into `logoSvgPath`. */
  readonly logo?: SessionAssetRef;
  /** Absolute path of the resolved, manifest-declared logo SVG. */
  readonly logoSvgPath?: string;
}

/** Phase audio cues: raw manifest refs in, bridge-resolved paths out. */
export interface SessionAudio {
  readonly inhale?: SessionAssetRef;
  readonly exhale?: SessionAssetRef;
  readonly enabled: boolean;
  /** Absolute paths of the resolved, manifest-declared cue sounds. */
  readonly inhaleSoundPath?: string;
  readonly exhaleSoundPath?: string;
}

export interface SessionPracticeChoice {
  readonly id: string;
  readonly name: string;
  /** Named host icon shown in the practice picker. */
  readonly icon?: string;
  /** Renderer-only: inline SVG paths for `icon`, attached by the session coordinator. */
  readonly iconPaths?: string;
}

export interface SessionGroundingItem {
  readonly text: string;
  readonly guidance?: string;
}

/** One sense of a grounding run: the user notices each item at their own pace. */
export interface SessionGroundingStep {
  readonly id: string;
  /** Short track label (e.g. "See"). */
  readonly label: string;
  /** Header line (e.g. "Look around you"). */
  readonly title: string;
  /** Header guidance (e.g. "Find 5 things you can see"). */
  readonly prompt: string;
  readonly icon?: string;
  /** Renderer-only: inline SVG paths for `icon`, attached by the session coordinator. */
  readonly iconPaths?: string;
  readonly items: readonly SessionGroundingItem[];
}

export interface SessionPmrStep {
  readonly id: string;
  readonly name: string;
  readonly tenseSeconds: number;
  readonly releaseSeconds: number;
  readonly tenseLabel: string;
  readonly releaseLabel: string;
  readonly tenseCue: string;
  readonly releaseCue: string;
  readonly tenseCues?: readonly string[];
  readonly releaseCues?: readonly string[];
  /** Manifest-declared asset ref; the bridge resolves it into `tenseIllustrationPath`. */
  readonly tenseIllustration?: SessionAssetRef;
  /** Manifest-declared asset ref; the bridge resolves it into `releaseIllustrationPath`. */
  readonly releaseIllustration?: SessionAssetRef;
  /** Absolute path of the resolved, manifest-declared tense illustration SVG. */
  readonly tenseIllustrationPath?: string;
  /** Absolute path of the resolved, manifest-declared release illustration SVG. */
  readonly releaseIllustrationPath?: string;
  /** File URL for renderer display. */
  readonly tenseImageUrl?: string;
  /** File URL for renderer display. */
  readonly releaseImageUrl?: string;
}

export interface PluginBreathingSessionDescriptor {
  readonly kind: "breathing";
  readonly title: string;
  readonly subtitle?: string;
  readonly patterns: readonly SessionBreathPattern[];
  readonly patternId: string;
  readonly autoStart: boolean;
  /** Calm lead-in before the first inhale of every run (0–15 seconds). */
  readonly countdownSeconds: number;
  readonly info?: SessionInfo;
  readonly audio?: SessionAudio;
  readonly practices?: readonly SessionPracticeChoice[];
  readonly practiceId?: string;
}

export interface PluginPmrSessionDescriptor {
  readonly kind: "pmr";
  readonly title: string;
  readonly subtitle?: string;
  readonly steps: readonly SessionPmrStep[];
  readonly autoStart: boolean;
  /** Lead-in countdown before the first step (0–15 seconds). */
  readonly countdownSeconds: number;
  readonly info?: SessionInfo;
  readonly practices?: readonly SessionPracticeChoice[];
  readonly practiceId?: string;
}

/** Self-paced sensory grounding (e.g. 5-4-3-2-1): no phase clock, the user advances. */
export interface PluginGroundingSessionDescriptor {
  readonly kind: "grounding";
  readonly title: string;
  readonly subtitle?: string;
  readonly steps: readonly SessionGroundingStep[];
  readonly autoStart: boolean;
  readonly countdownSeconds: number;
  readonly info?: SessionInfo;
  readonly practices?: readonly SessionPracticeChoice[];
  readonly practiceId?: string;
}

/** One narrated piece of a player track, streamed from an approved https host. */
export interface SessionPlayerSegment {
  readonly audioUrl: string;
  /** Transcript line shown under the title while this segment plays. */
  readonly caption?: string;
}

export interface SessionPlayerTrack {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string;
  /** Manifest-declared cover image or SVG; the bridge resolves it into `coverPath`. */
  readonly cover?: SessionAssetRef;
  readonly coverPath?: string;
  /** Renderer-only: file URL for `coverPath`, attached by the session coordinator. */
  readonly coverUrl?: string;
  readonly segments: readonly SessionPlayerSegment[];
}

/**
 * Narrated media practice (guided meditation, peaceful visualization): the
 * host plays a track's segments in order with a short gap between them.
 * Audio URLs are https on the plugin's approved network hosts; the host
 * downloads and caches them and never exposes the remote origin to the pet
 * window.
 */
export interface PluginPlayerSessionDescriptor {
  readonly kind: "player";
  readonly title: string;
  readonly subtitle?: string;
  readonly tracks: readonly SessionPlayerTrack[];
  readonly trackId: string;
  readonly autoStart: boolean;
  readonly countdownSeconds: number;
  /** Silence between segments (0–10 seconds). */
  readonly segmentGapSeconds: number;
  /** Short note shown on the card, e.g. that narration is in another language. */
  readonly narrationNote?: string;
  readonly info?: SessionInfo;
  readonly practices?: readonly SessionPracticeChoice[];
  readonly practiceId?: string;
}

/** A value that is either fixed or picked uniformly from a range each time it is used. */
export type SessionRange = number | { readonly min: number; readonly max: number };

/** One layer of a soundscape mix: a looping bed or an accent on an interval. */
export interface SessionSoundLayer {
  /** https files on approved hosts; accents pick one at random each time. */
  readonly files: readonly string[];
  readonly volume: SessionRange;
  readonly loop: boolean;
  /** Seconds between accents; "wave" drifts min→max→min by `increment`. */
  readonly interval?: { readonly type: "random" | "wave"; readonly min: number; readonly max: number; readonly increment?: number };
  readonly fadeIn?: number;
  readonly fadeOut?: number;
  /** Loop crossfade seconds at the loop boundary. */
  readonly crossfade?: number;
  /** Accent play length limit in seconds. */
  readonly duration?: number;
  /** 0 = left, 0.5 = centre, 1 = right. */
  readonly pan?: SessionRange;
  /** Playback-rate range for accents (pitch varies with it). */
  readonly pitch?: { readonly min: number; readonly max: number };
}

export interface SessionSoundScene {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly cover?: SessionAssetRef;
  readonly coverPath?: string;
  /** Renderer-only: file URL for `coverPath`, attached by the session coordinator. */
  readonly coverUrl?: string;
  readonly layers: readonly SessionSoundLayer[];
}

/**
 * Layered ambient soundscape (relaxing sounds). The host mixes the layers —
 * loops plus randomly spaced accents with volume/pan/pitch variation — from
 * files it downloads once and caches, with an optional sleep timer.
 */
export interface PluginSoundscapeSessionDescriptor {
  readonly kind: "soundscape";
  readonly title: string;
  readonly subtitle?: string;
  readonly scenes: readonly SessionSoundScene[];
  readonly sceneId: string;
  readonly autoStart: boolean;
  readonly countdownSeconds: number;
  /** Sleep-timer choices in minutes (the overlay adds "no timer"). */
  readonly timerMinutes: readonly number[];
  readonly info?: SessionInfo;
  readonly practices?: readonly SessionPracticeChoice[];
  readonly practiceId?: string;
}

export type PluginSessionDescriptor =
  | PluginBreathingSessionDescriptor
  | PluginPmrSessionDescriptor
  | PluginGroundingSessionDescriptor
  | PluginPlayerSessionDescriptor
  | PluginSoundscapeSessionDescriptor;

/** Patch accepted by `ui.sessionUpdate`. */
export interface PluginSessionUpdate {
  readonly patternId?: string;
  readonly patterns?: readonly SessionBreathPattern[];
  readonly info?: SessionInfo;
}

export type SessionStopReason = "user" | "closed" | "replaced" | "plugin-stopped";

/** Events the overlay reports back to the owning plugin. */
export type PluginSessionEvent =
  | { readonly type: "started"; readonly patternId: string }
  | { readonly type: "paused"; readonly patternId: string; readonly cycle: number }
  | { readonly type: "resumed"; readonly patternId: string; readonly cycle: number }
  | { readonly type: "patternChanged"; readonly patternId: string }
  | { readonly type: "completed"; readonly patternId: string; readonly cycles: number }
  | { readonly type: "stopped"; readonly reason: SessionStopReason; readonly patternId: string; readonly cycle: number }
  | { readonly type: "infoOpened" }
  | { readonly type: "audioToggled"; readonly enabled: boolean }
  | { readonly type: "practiceSelected"; readonly practiceId: string };
