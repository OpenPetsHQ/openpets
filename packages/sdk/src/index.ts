/**
 * Type definitions for OpenPets plugins — SDK4 (OpenPets v5).
 *
 * This package ships **types only** plus a deterministic `./testing` harness.
 * The OpenPets desktop app injects the `OpenPetsPlugin` global into the plugin
 * sandbox and passes your `start(ctx)` handler an {@link OpenPetsContext}.
 *
 * Recommended testable style:
 *
 * ```js
 * /** @param {import("@open-pets/plugin-sdk").OpenPetsPluginApi} OpenPetsPlugin *\/
 * export function register(OpenPetsPlugin) {
 *   OpenPetsPlugin.register({
 *     async start(ctx) {
 *       const bubble = await ctx.ui.bubble({ text: "Hello!", sticky: true })
 *       bubble.onAction(() => bubble.dismiss())
 *     },
 *   })
 * }
 * ```
 *
 * @packageDocumentation
 */

export type {
  CompanionActionId,
  CompanionActionOptions,
  CompanionActionResult,
  CompanionActionStatus,
  CompanionCapabilities,
  CompanionCoreActionId,
  CompanionMovementCapabilities,
  CompanionPresentationApi,
  CompanionState,
  CompanionStateHandle,
} from "./companion.js";
export { isCompanionActionId } from "./companion.js";
import type { CompanionPresentationApi } from "./companion.js";

/** Capabilities a plugin can request in its manifest's `permissions` array. */
export type OpenPetsPermission =
  // v2 permissions (unchanged)
  | "pet:speak"
  | "pet:reaction"
  | "pet:move"
  | "schedule"
  | "storage"
  | "status"
  | "commands"
  | "network"
  // v3 permissions
  | "pet:interact"
  | "pet:pin"
  | "pet:animate"
  /** @deprecated No longer needed or checked; long-form bubbles only need `pet:speak`. */
  | "pet:speak:dynamic"
  | "pet:drop"
  | "pets:read"
  | "pets:manage"
  | "audio"
  | "events"
  | "ui:toast"
  | "ui:panel"
  | "ui:delivery"
  | "ui:session"
  | "notify"
  | "bus"
  | "ai"
  | "secrets"
  | "voice:speak"
  | "voice:listen"
  | "auth"
  | "files"
  | "system:openExternal"
  | "system:metrics"
  | "clipboard"
  | "network:write"
  | "network:local";

/** Tone shown alongside a plugin's status line or bubble. */
export type OpenPetsStatusTone = "info" | "success" | "warning" | "error";

/** A status line, either a bare string or text plus a {@link OpenPetsStatusTone}. */
export type OpenPetsStatus = string | { text: string; tone?: OpenPetsStatusTone };

/** A point in screen coordinates. */
export interface OpenPetsPoint {
  x: number;
  y: number;
}

/** A rectangle in screen coordinates. */
export interface OpenPetsRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

// ---------------------------------------------------------------------------
// Assets (§6)
// ---------------------------------------------------------------------------

/**
 * An opaque reference to an asset bundled with the plugin and declared in the
 * manifest's `assets` block. Obtained from {@link OpenPetsAssetsApi}; never
 * constructed by hand. Plugins pass references, never raw bytes or markup.
 */
export interface OpenPetsAssetRef {
  readonly kind: "icon" | "image" | "svg" | "sprite" | "sound";
  readonly name: string;
}

/** A named host icon (curated set) or a bundled icon asset reference. */
export type OpenPetsIconRef = string | OpenPetsAssetRef;

/** A JSON-safe reference to a user-imported sound. */
export interface OpenPetsUserSoundRef {
  readonly kind: "user-sound";
  readonly id: string;
  readonly name?: string;
}

/** A named host sound, bundled sound asset, or user-imported sound reference. */
export type OpenPetsSoundRef = string | OpenPetsAssetRef | OpenPetsUserSoundRef;

/** Resolve manifest-declared assets to opaque references. */
export interface OpenPetsAssetsApi {
  /** Resolve a manifest-declared icon. */
  icon(name: string): OpenPetsAssetRef;
  /** Resolve a manifest-declared raster image. */
  image(name: string): OpenPetsAssetRef;
  /** Resolve a manifest-declared, install-time-sanitized SVG. */
  svg(name: string): OpenPetsAssetRef;
  /** Resolve a manifest-declared spritesheet. */
  sprite(name: string): OpenPetsAssetRef;
  /** Resolve a manifest-declared sound. */
  sound(name: string): OpenPetsAssetRef;
}

// ---------------------------------------------------------------------------
// Rich bubbles (§1)
// ---------------------------------------------------------------------------

/** A button rendered inside a bubble. Requires `pet:interact`. */
export interface OpenPetsBubbleAction {
  /** Short, stable id (`[A-Za-z0-9._:-]`, 1–64 chars). */
  id: string;
  label: string;
  style?: "default" | "primary" | "danger";
  icon?: OpenPetsIconRef;
  /** Dismiss the bubble when this action fires. Default true. */
  dismissesBubble?: boolean;
}

/** An inline input rendered inside a bubble. Requires `pet:interact`. */
export interface OpenPetsBubbleInput {
  id: string;
  type: "text" | "number" | "select";
  placeholder?: string;
  default?: string | number;
  /** Options for `select` inputs. */
  options?: Array<{ value: string; label: string }>;
  submitLabel?: string;
}

/** A HUD item shown in the host-rendered pinned mini-HUD bubble. */
export interface OpenPetsBubbleHudItem {
  /** Named host icon or bundled icon asset reference. */
  icon: OpenPetsIconRef;
  /** Numeric value between 0 and 100 inclusive. */
  value: number;
  /** Optional short display label. */
  label?: string;
  /** Optional theme color tone for the bar/indicator. */
  tone?: "amber" | "blue" | "green" | "pink" | "slate" | "red";
}

/** Descriptor for a host-rendered mini HUD layout, used in pinned bubbles. */
export interface OpenPetsBubbleHud {
  /** List of HUD items (usually up to 4 items). */
  items: OpenPetsBubbleHudItem[];
}

/**
 * A structured, host-rendered bubble descriptor. The plugin describes; the
 * host renders — no raw HTML or live DOM ever crosses the SDK boundary.
 */
export interface OpenPetsBubble {
  // --- content ---
  /** Host-rendered mini HUD layout for pinned bubbles. */
  hud?: OpenPetsBubbleHud;
  /** Plain text, length-capped, content-filtered. */
  text?: string;
  /** Limited markdown (bold/italic/code/line breaks), host-sanitized. */
  markdown?: string;
  /** Named host icon or a bundled icon asset. Body media is icon-only; use `indicator` for icon + message. */
  icon?: OpenPetsIconRef;
  /** Bundled, install-time-sanitized SVG. Body media is icon-only; use `indicator` for icon + message. */
  svg?: OpenPetsAssetRef;
  /** Bundled raster image. Body media is icon-only; use `indicator` for icon + message. */
  image?: OpenPetsAssetRef;
  tone?: OpenPetsStatusTone;
  /** Optional top-row indicator/header. Intended primarily for alerts. */
  indicator?: OpenPetsAlertIndicator | false;
  /** Theme-token name, not a raw color string. */
  accent?: string;
  /**
   * Long-form text, such as a model reply: `text` and `markdown` may span
   * multiple lines and use up to 2,000 characters.
   */
  dynamic?: boolean;

  // --- lifetime ---
  /** Auto-dismiss after N ms; omit for the host default. */
  durationMs?: number;
  /** Ignore duration; stay until dismissed or replaced. */
  sticky?: boolean;
  /** Occupy the persistent pinned slot (max 1 per pet). Requires `pet:pin`. */
  pin?: boolean;
  dismissOn?: Array<"timeout" | "click" | "petClick" | "action" | "outsideClick">;
  /** Feeds the bubble arbiter. Default "normal". */
  priority?: "low" | "normal" | "high" | "urgent";

  // --- interaction ---
  actions?: OpenPetsBubbleAction[];
  input?: OpenPetsBubbleInput;
}

/** Why a bubble went away. */
export type OpenPetsBubbleDismissReason = "timeout" | "click" | "replaced" | "manual" | "unpinned";

/**
 * Live handle to a shown bubble. Lets the plugin update it in place
 * (progress, countdowns, streamed tokens) and receive interaction callbacks.
 */
export interface OpenPetsBubbleHandle {
  readonly id: string;
  update(patch: Partial<OpenPetsBubble>): Promise<void>;
  dismiss(): Promise<void>;
  /** Promote this bubble to the pinned slot (§1.5). Requires `pet:pin`. */
  pin(): Promise<void>;
  /** Release the pinned slot. */
  unpin(): Promise<void>;
  onAction(handler: (actionId: string) => void | Promise<void>): void;
  onSubmit(handler: (values: Record<string, string | number>) => void | Promise<void>): void;
  onDismiss(handler: (reason: OpenPetsBubbleDismissReason) => void): void;
}

// ---------------------------------------------------------------------------
// UI surfaces beyond the bubble (§7)
// ---------------------------------------------------------------------------

/** Options for opening a sandboxed plugin panel (§7.2). Requires `ui:panel`. */
export interface OpenPetsPanelOptions {
  /** Name of a manifest-declared panel page (`panels` block). */
  panel: string;
  title?: string;
  width?: number;
  height?: number;
}

/** Handle to a sandboxed plugin panel window. */
export interface OpenPetsPanelHandle {
  readonly id: string;
  show(): Promise<void>;
  hide(): Promise<void>;
  /** Host -> panel. Payload must be clone-safe data. */
  postMessage(msg: unknown): Promise<void>;
  /** Panel -> plugin, clone-safe. Messages received before registration are buffered in order. */
  onMessage(handler: (msg: unknown) => void): void;
  close(): Promise<void>;
}

/** Descriptor for a host-owned, display-level delivery surface. Requires `ui:delivery`. */
export interface OpenPetsDelivery {
  /** Stable, plugin-scoped id (`[A-Za-z0-9._:-]`, 1–96 chars). */
  key: string;
  /** A manifest-declared courier spritesheet (`ctx.assets.sprite(name)`). */
  courier: OpenPetsAssetRef;
  /** Plain-text title (1–160 characters). */
  title: string;
  /** Optional plain-text detail (0–200 characters). */
  detail: string;
  /** Finite epoch milliseconds, in the next seven days. */
  expiresAt: number;
}

export type OpenPetsDeliveryDismissReason = "click" | "manual" | "expired" | "plugin-stopped";

/** Opaque handle for a host-owned delivery surface. */
export interface OpenPetsDeliveryHandle {
  dismiss(): Promise<void>;
  onDismiss(handler: (reason: OpenPetsDeliveryDismissReason) => void): void;
}

// ---------------------------------------------------------------------------
// Practice session overlay (§7.4)
// ---------------------------------------------------------------------------

/** One timed phase of a breathing pattern. */
export interface OpenPetsBreathPhase {
  /** Breath direction: inhale, hold, or exhale. */
  kind: "in" | "hold" | "out";
  /** Phase duration in seconds (1–30; holds may be omitted entirely). */
  seconds: number;
  /** Short guidance line shown with the phase (e.g. "Breathe in slowly"). */
  label?: string;
}

/** A named breathing pattern selectable inside the session overlay. */
export interface OpenPetsBreathPattern {
  /** Stable pattern id (`[A-Za-z0-9._:-]`, 1–48 chars). */
  id: string;
  /** Display name (e.g. "Calm 4-6"). */
  name: string;
  /** One-line hint shown with the pattern chip (e.g. "longer exhale"). */
  hint?: string;
  /** Ordered phases of one cycle (1–8 phases). */
  phases: OpenPetsBreathPhase[];
  /** Cycles per session (1–99), or null/omitted for until-stopped. */
  cycles?: number | null;
  /**
   * Optional cue pair timed to this pattern (manifest-declared sounds). The
   * inhale cue plays when an inhale starts, the exhale cue when an exhale
   * starts; either may run through the hold that follows. Overrides the
   * session-level `audio` pair while this pattern is selected.
   */
  cues?: { inhale: OpenPetsAssetRef; exhale: OpenPetsAssetRef };
}

/**
 * Named host icons available on session Info cards:
 * `activity`, `wind`, `trending-down`, `heart-pulse`, `shield-check`,
 * `brain`, `person-standing`, `armchair`, `calendar-check`, `leaf`,
 * `sparkles`, `timer`, `square`, `moon`, `zap`, `anchor`, `eye`, `hand`,
 * `ear`, `flower`, `coffee`, `headphones`, `waves`. The same names serve practice choices and
 * grounding steps.
 */
export type OpenPetsSessionInfoIcon =
  | "activity"
  | "wind"
  | "trending-down"
  | "heart-pulse"
  | "shield-check"
  | "brain"
  | "person-standing"
  | "armchair"
  | "calendar-check"
  | "leaf"
  | "sparkles"
  | "timer"
  | "square"
  | "moon"
  | "zap"
  | "anchor"
  | "eye"
  | "hand"
  | "ear"
  | "flower"
  | "coffee"
  | "headphones"
  | "waves";

/** A titled card inside an Info section (mechanism, research finding, tip). */
export interface OpenPetsSessionInfoCard {
  title: string;
  body: string;
  /** Optional https link (e.g. the study the card summarizes). */
  url?: string;
  /** Optional named host icon shown beside the title. */
  icon?: OpenPetsSessionInfoIcon;
  /** Optional short accent line under the body (≤160 chars), e.g. "Best for: …". */
  detail?: string;
  /** Marks the card for the practice's current choice (e.g. the selected pattern). */
  highlighted?: boolean;
}

/**
 * One structured section of the session Info window. At least one of `body`,
 * `items`, or `cards` must be present; they may be combined (e.g. a lead
 * paragraph followed by cards).
 */
export interface OpenPetsSessionInfoSection {
  heading: string;
  /** Plain-text body; blank lines separate paragraphs. */
  body?: string;
  /** Bullet list (rendered as a checklist), 1–8 entries. */
  items?: string[];
  /** Titled cards, 1–6 entries. */
  cards?: OpenPetsSessionInfoCard[];
}

/** A citation listed at the end of the Info sheet. */
export interface OpenPetsSessionCitation {
  /** Human-readable reference (authors, year, journal). */
  label: string;
  /** Optional https link to the source. */
  url?: string;
}

/**
 * On-demand knowledge layer for the current technique, rendered by the host
 * as a dedicated Info window (opened from the session overlay's Info button).
 */
export interface OpenPetsSessionInfo {
  /** Short lead paragraph. */
  intro?: string;
  /** Structured sections (how it works, science, tips…), 1–8. */
  sections: OpenPetsSessionInfoSection[];
  citations?: OpenPetsSessionCitation[];
  /** Clinical disclaimer line rendered distinctly. */
  disclaimer?: string;
  /** Product attribution link rendered as a real URL (https only). */
  site?: { label: string; url: string };
  /** Manifest-declared SVG shown centered in the Info window header. */
  logo?: OpenPetsAssetRef;
}

/**
 * Descriptor for the host-rendered practice session overlay. The overlay is
 * drawn around the default pet inside the pet window (night-sky orb, bottom
 * card, and dedicated Info window). The host owns rendering and the phase
 * clock; the plugin supplies patterns or steps and knowledge content and
 * receives lifecycle events.
 */
/**
 * Phase audio cues played by the overlay at inhale/exhale transitions.
 * Sounds are manifest-declared assets; the host gates playback behind the
 * global plugin-audio setting and quiet hours, and the overlay shows a
 * mute toggle that reports back as an `audioToggled` event.
 */
export interface OpenPetsSessionAudio {
  /** Manifest-declared sound played when an inhale phase starts. */
  inhale: OpenPetsAssetRef;
  /** Manifest-declared sound played when an exhale phase starts. */
  exhale: OpenPetsAssetRef;
  /** Initial cue state (default true); the user can toggle it in the overlay. */
  enabled?: boolean;
}

export interface OpenPetsPracticeChoice {
  /** Stable practice id (`[A-Za-z0-9._:-]`, 1–48 chars). */
  id: string;
  /** Display name (1–40 chars). */
  name: string;
  /** Named host icon shown in the overlay's practice picker. */
  icon?: OpenPetsSessionInfoIcon;
}

/** One noticing prompt inside a grounding step. */
export interface OpenPetsGroundingItem {
  /** What to notice (1–80 chars). */
  text: string;
  /** Optional hint on how to notice it (1–120 chars). */
  guidance?: string;
}

/** One sense of a grounding run (e.g. "5 things you can see"). */
export interface OpenPetsGroundingStep {
  /** Stable step id (`[A-Za-z0-9._:-]`, 1–48 chars). */
  id: string;
  /** Short track label (1–16 chars, e.g. "See"). */
  label: string;
  /** Header line (1–60 chars, e.g. "Look around you"). */
  title: string;
  /** Header guidance (1–80 chars, e.g. "Find 5 things you can see"). */
  prompt: string;
  /** Named host icon for the sense. */
  icon?: OpenPetsSessionInfoIcon;
  /** Items to notice (1–6); the count is the step's number. */
  items: OpenPetsGroundingItem[];
}

/**
 * Self-paced sensory grounding (e.g. 5-4-3-2-1). There is no phase clock:
 * the user checks items and moves on with Next, so the overlay never pauses.
 * `started`, `completed` (with `cycles` = items noticed), and `stopped`
 * events carry `patternId: "grounding"`.
 */
export interface OpenPetsGroundingSessionOptions {
  kind: "grounding";
  /** Overlay title (e.g. "Grounding"). */
  title: string;
  /** Small line under the title (e.g. "Anxiety Aid Tools"). */
  subtitle?: string;
  /** Ordered senses (1–8 steps). */
  steps: OpenPetsGroundingStep[];
  /** Start at the first step immediately (default true). */
  autoStart?: boolean;
  /** Lead-in countdown in seconds (0–15, default 5); 0 is usual for grounding. */
  countdownSeconds?: number;
  /** Info sheet content for the current technique. */
  info?: OpenPetsSessionInfo;
  /** Practices offered by the practice picker (1–8 entries). */
  practices?: OpenPetsPracticeChoice[];
  /** Initially active practice id; must match one of practices if present. */
  practiceId?: string;
}

export interface OpenPetsPmrStep {
  /** Stable step id (`[A-Za-z0-9._:-]`, 1–48 chars). */
  id: string;
  /** Group name (1–60 chars). */
  name: string;
  /** Duration in seconds (1–30, quarter-second rounding). */
  tenseSeconds: number;
  /** Duration in seconds (1–30, quarter-second rounding). */
  releaseSeconds: number;
  /** Short phase label (1–24 chars, e.g. "Tense"). */
  tenseLabel: string;
  /** Short phase label (1–24 chars, e.g. "Release"). */
  releaseLabel: string;
  /** Guidance line (1–120 chars, single line). */
  tenseCue: string;
  /** Guidance line (1–120 chars, single line). */
  releaseCue: string;
  /** Optional bulleted tense cues (1–4 items, 1–80 chars each). */
  tenseCues?: string[];
  /** Optional bulleted release cues (1–4 items, 1–80 chars each). */
  releaseCues?: string[];
  /** Optional manifest-declared SVG illustration of the tense pose. */
  tenseIllustration?: OpenPetsAssetRef;
  /** Optional manifest-declared SVG illustration of the release pose. */
  releaseIllustration?: OpenPetsAssetRef;
}

export interface OpenPetsPmrSessionOptions {
  kind: "pmr";
  /** Overlay title (e.g. "Muscle relaxation"). */
  title: string;
  /** Small line under the title (e.g. "Anxiety Aid Tools"). */
  subtitle?: string;
  /** Ordered muscle group steps (1–24 steps). */
  steps: OpenPetsPmrStep[];
  /** Start immediately (default true). */
  autoStart?: boolean;
  /**
   * Lead-in countdown before the first step, in seconds (0–15, default 5).
   */
  countdownSeconds?: number;
  /** Info sheet content for the current technique. */
  info?: OpenPetsSessionInfo;
  /** Practices offered by the practice picker (1–8 entries). */
  practices?: OpenPetsPracticeChoice[];
  /** Initially active practice id; must match one of practices if present. */
  practiceId?: string;
}

export interface OpenPetsBreathingSessionOptions {
  kind: "breathing";
  /** Overlay title (e.g. "Breathing"). */
  title: string;
  /** Small line under the title (e.g. "Anxiety Aid Tools"). */
  subtitle?: string;
  /** Patterns offered by the picker (1–12). */
  patterns: OpenPetsBreathPattern[];
  /** Initially selected pattern id; defaults to the first pattern. */
  patternId?: string;
  /** Start the phase clock immediately (default true). */
  autoStart?: boolean;
  /**
   * Calm lead-in before the first inhale of every run, in seconds (0–15,
   * default 5). The overlay counts it down; 0 starts breathing immediately.
   */
  countdownSeconds?: number;
  /** Info sheet content for the current technique. */
  info?: OpenPetsSessionInfo;
  /** Optional phase audio cues with an overlay mute toggle. */
  audio?: OpenPetsSessionAudio;
  /** Practices offered by the practice picker (1–8 entries). */
  practices?: OpenPetsPracticeChoice[];
  /** Initially active practice id; must match one of practices if present. */
  practiceId?: string;
}

/** One narrated piece of a player track. */
export interface OpenPetsPlayerSegment {
  /** https URL on one of the plugin's approved `network.hosts` (mp3/m4a/ogg/wav, ≤500 chars). */
  audioUrl: string;
  /** Transcript line shown while this segment plays (1–400 chars). */
  caption?: string;
}

export interface OpenPetsPlayerTrack {
  /** Stable track id (`[A-Za-z0-9._:-]`, 1–48 chars). */
  id: string;
  /** Track title (1–60 chars). */
  title: string;
  /** One-line description (1–80 chars). */
  subtitle?: string;
  /** Manifest-declared cover (`ctx.assets.image(...)` or `ctx.assets.svg(...)`). */
  cover?: OpenPetsAssetRef;
  /** Segments played in order (1–40). */
  segments: OpenPetsPlayerSegment[];
}

/**
 * Narrated media practice (e.g. guided meditation, visualization). The host
 * downloads each segment once from the plugin's approved hosts (requires the
 * `network` permission), caches it, and plays the track with a short gap
 * between segments. Events report the selected track id as `patternId`;
 * `patternChanged` fires when the user picks another track, and
 * `paused`/`resumed`/`stopped` carry the 1-based segment as `cycle`.
 */
export interface OpenPetsPlayerSessionOptions {
  kind: "player";
  /** Overlay title (e.g. "Guided meditation"). */
  title: string;
  subtitle?: string;
  /** Tracks offered by the track picker (1–24). */
  tracks: OpenPetsPlayerTrack[];
  /** Initially selected track id; defaults to the first track. */
  trackId?: string;
  /** Start playing immediately (default true). */
  autoStart?: boolean;
  /** Lead-in countdown in seconds (0–15, default 5). */
  countdownSeconds?: number;
  /** Silence between segments in seconds (0–10, default 2). */
  segmentGapSeconds?: number;
  /** Short note on the card, e.g. "Narration in English" (1–60 chars). */
  narrationNote?: string;
  info?: OpenPetsSessionInfo;
  practices?: OpenPetsPracticeChoice[];
  practiceId?: string;
}

/** Fixed value, or a range picked uniformly each time the value is used. */
export type OpenPetsSessionRange = number | { min: number; max: number };

/** Fields shared by looping beds and interval accents. */
export interface OpenPetsSoundLayerBase {
  /** 1–6 https files on approved `network.hosts`; accents pick one at random. */
  files: string[];
  /** 0–1. */
  volume: OpenPetsSessionRange;
  /** Seconds (0–30). */
  fadeIn?: number;
  fadeOut?: number;
  /** Loop crossfade at the loop boundary, seconds (0–30). */
  crossfade?: number;
  /** Accent play-length limit, seconds (1–600). */
  duration?: number;
  /** 0 = left, 0.5 = centre, 1 = right. */
  pan?: OpenPetsSessionRange;
  /** Playback-rate range for accents (0.5–2). */
  pitch?: { min: number; max: number };
}

/** A looping bed. */
export interface OpenPetsLoopSoundLayer extends OpenPetsSoundLayerBase {
  loop: true;
  interval?: never;
}

/** An accent played on an interval. */
export interface OpenPetsIntervalSoundLayer extends OpenPetsSoundLayerBase {
  loop?: false;
  /** Seconds between accents (1–600); "wave" drifts min→max→min by `increment`. */
  interval: { type: "random" | "wave"; min: number; max: number; increment?: number };
}

/** One layer of a soundscape: a looping bed or an accent on an interval, never both. */
export type OpenPetsSoundLayer = OpenPetsLoopSoundLayer | OpenPetsIntervalSoundLayer;

export interface OpenPetsSoundScene {
  id: string;
  /** 1–60 chars. */
  title: string;
  /** 1–80 chars. */
  subtitle?: string;
  /** Manifest-declared cover (`ctx.assets.image(...)` or `ctx.assets.svg(...)`). */
  cover?: OpenPetsAssetRef;
  /** 1–12 layers, at least one looping. */
  layers: OpenPetsSoundLayer[];
}

/**
 * Layered ambient soundscape (relaxing sounds). Requires `network`; the host
 * downloads each file once from approved hosts, caches it, and mixes the
 * layers with an optional sleep timer. Events report the scene id as
 * `patternId`; `completed` fires when the sleep timer ends the session.
 */
export interface OpenPetsSoundscapeSessionOptions {
  kind: "soundscape";
  title: string;
  subtitle?: string;
  /** Scenes offered by the scene picker (1–16). */
  scenes: OpenPetsSoundScene[];
  sceneId?: string;
  autoStart?: boolean;
  countdownSeconds?: number;
  /** Sleep-timer choices in whole minutes (1–480, up to 6; default 15/30/60). */
  timerMinutes?: number[];
  info?: OpenPetsSessionInfo;
  practices?: OpenPetsPracticeChoice[];
  practiceId?: string;
}

export type OpenPetsSessionOptions =
  | OpenPetsBreathingSessionOptions
  | OpenPetsPmrSessionOptions
  | OpenPetsGroundingSessionOptions
  | OpenPetsPlayerSessionOptions
  | OpenPetsSoundscapeSessionOptions;

/** Lifecycle and interaction events emitted by the session overlay. */
export type OpenPetsSessionEvent =
  | { type: "started"; patternId: string }
  | { type: "paused"; patternId: string; cycle: number }
  | { type: "resumed"; patternId: string; cycle: number }
  | { type: "patternChanged"; patternId: string }
  | { type: "completed"; patternId: string; cycles: number }
  | { type: "stopped"; reason: OpenPetsSessionStopReason; patternId: string; cycle: number }
  | { type: "infoOpened" }
  | { type: "audioToggled"; enabled: boolean }
  | { type: "practiceSelected"; practiceId: string };

export type OpenPetsSessionStopReason = "user" | "closed" | "replaced" | "plugin-stopped";

/** Live handle to the session overlay. */
export interface OpenPetsSessionHandle {
  readonly id: string;
  /**
   * Replace the Info content (any session kind), or the selected pattern and
   * pattern list (breathing sessions only).
   */
  update(patch: { patternId?: string; patterns?: OpenPetsBreathPattern[]; info?: OpenPetsSessionInfo }): Promise<void>;
  /** Pause the running phase clock (no-op unless a run is active). */
  pause(): Promise<void>;
  /** Resume a paused run (no-op unless paused). */
  resume(): Promise<void>;
  /** End the current run and return the overlay to its idle state. */
  stop(): Promise<void>;
  /** Close the overlay (emits a final `stopped` event when a run was active). */
  close(): Promise<void>;
  onEvent(handler: (event: OpenPetsSessionEvent) => void): void;
}

/** Alert header indicator rendered above alert text. Custom art must be a manifest-declared asset. */
export interface OpenPetsAlertIndicator {
  /** Visible/accessibility label shown next to the icon. */
  label?: string;
  /** Named host icon or manifest-declared icon asset (`ctx.assets.icon(...)`). */
  icon?: OpenPetsIconRef;
  /** Manifest-declared sanitized SVG asset (`ctx.assets.svg(...)`). */
  svg?: OpenPetsAssetRef;
  /** Manifest-declared raster/icon image asset. */
  image?: OpenPetsAssetRef;
  tone?: OpenPetsStatusTone;
  /** Safe CSS color for the icon/SVG (`#hex`, `rgb(a)`, or `hsl(a)`). */
  color?: string;
  /** Safe CSS background color for the circular icon well. */
  background?: string;
  /** Alias for `background`. */
  backgroundColor?: string;
  /** Safe CSS border color for the circular icon well. */
  borderColor?: string;
}

/**
 * Must-not-miss pet alert. Alerts render as sticky high-priority bubbles and
 * may also request best-effort sound and OS notification delivery.
 */
export interface OpenPetsAlert extends Omit<OpenPetsBubble, "sticky" | "priority"> {
  /** Optional sound to play with the alert. Requires `audio` only when set. */
  sound?: OpenPetsSoundRef;
  /** Optional OS notification. Requires `notify` only when set. */
  notify?: { title: string; body?: string; sound?: boolean };
}

/** Handle to a live alert bubble. */
export interface OpenPetsAlertHandle extends OpenPetsBubbleHandle {
  /** Mark the alert acknowledged and dismiss it. */
  acknowledge(): Promise<void>;
}

/** Semantic tone for Control Center overview notices, metrics, and badges. */
export type OpenPetsOverviewTone = "neutral" | "info" | "success" | "warning" | "danger";

/** Semantic bar color token for Control Center overview progress and bar charts. */
export type OpenPetsOverviewBarTone = "accent" | "blue" | "green" | "amber" | "pink" | "red" | "slate";

/** An interactive action button inside an overview block or list row. */
export type OpenPetsOverviewAction =
  | {
      /** Stable action id (`[A-Za-z0-9._:-]`, 1–64 chars) routed to `ctx.ui.overview.onAction`. */
      id: string;
      /** Button label (1–48 chars). */
      label: string;
      style?: "default" | "primary" | "danger";
      disabled?: boolean;
    }
  | {
      /** Registered command id (`ctx.commands`) to invoke, opening its form when declared. */
      commandId: string;
      /** Button label (1–48 chars). */
      label: string;
      style?: "default" | "primary" | "danger";
      disabled?: boolean;
    };

/** One KPI tile inside a `metrics` overview block. */
export interface OpenPetsOverviewMetricItem {
  /** Short metric label (1–40 chars). */
  label: string;
  /** Formatted primary value (1–40 chars). */
  value: string;
  /** Optional secondary hint (<= 60 chars). */
  hint?: string;
  tone?: OpenPetsOverviewTone;
}

/** One labeled progress bar inside a `progress` overview block. */
export interface OpenPetsOverviewProgressItem {
  /** Progress row label (1–48 chars). */
  label: string;
  /** Current non-negative finite value. */
  value: number;
  /** Positive finite maximum value (default 100). */
  max?: number;
  /** Optional formatted value string (<= 40 chars, e.g. "5 / 8 glasses"). */
  displayValue?: string;
  /** Optional helper line (<= 80 chars). */
  hint?: string;
  tone?: OpenPetsOverviewBarTone;
}

/** One column inside a `bars` overview block. */
export interface OpenPetsOverviewBarItem {
  /** Short bar label (1–16 chars, e.g. "Mon", "Today"). */
  label: string;
  /** Non-negative finite value. */
  value: number;
  /** Optional formatted value string (<= 24 chars, e.g. "6", "45m"). */
  displayValue?: string;
  tone?: OpenPetsOverviewBarTone;
  /** Highlight this column (e.g. today's bar). */
  highlight?: boolean;
}

/** One row inside a `list` overview block. */
export interface OpenPetsOverviewListItem {
  /** Optional stable row key (`[A-Za-z0-9._:-]`, <= 64 chars). */
  id?: string;
  /** Primary row title (1–120 chars). */
  title: string;
  /** Optional secondary line (<= 140 chars). */
  detail?: string;
  /** Optional short badge label (<= 32 chars). */
  badge?: string;
  tone?: OpenPetsOverviewTone;
  /** Optional inline row actions (<= 3). */
  actions?: OpenPetsOverviewAction[];
}

/** Declarative, host-rendered block shown on the plugin's Control Center Overview tab. */
export type OpenPetsOverviewBlock =
  | {
      type: "notice";
      tone?: OpenPetsOverviewTone;
      title?: string;
      text: string;
      actions?: OpenPetsOverviewAction[];
    }
  | {
      type: "actions";
      title?: string;
      items: OpenPetsOverviewAction[];
    }
  | {
      type: "metrics";
      title?: string;
      items: OpenPetsOverviewMetricItem[];
    }
  | {
      type: "progress";
      title?: string;
      items: OpenPetsOverviewProgressItem[];
    }
  | {
      type: "bars";
      title?: string;
      subtitle?: string;
      unit?: string;
      goal?: number;
      items: OpenPetsOverviewBarItem[];
    }
  | {
      type: "list";
      title?: string;
      emptyText?: string;
      items: OpenPetsOverviewListItem[];
    };

/**
 * Bounded declarative overview descriptor rendered natively by the Control Center
 * on the plugin's detail page. No raw HTML or custom styles cross the boundary.
 */
export interface OpenPetsOverview {
  /** Optional short overview summary line (<= 160 chars). */
  summary?: string;
  /** Optional unix-ms timestamp; host fills `Date.now()` when omitted. */
  updatedAt?: number;
  /** Ordered overview blocks (1–12 blocks). */
  blocks: OpenPetsOverviewBlock[];
}

/**
 * Host-rendered Control Center overview surface for the plugin's own detail page.
 * Requires no extra manifest permission; actions still execute under the plugin's
 * existing manifest-declared and approved permissions.
 */
export interface OpenPetsOverviewApi {
  /** Publish or replace the plugin's Control Center overview blocks. */
  set(overview: OpenPetsOverview): Promise<void>;
  /** Clear the plugin's published overview blocks. */
  clear(): Promise<void>;
  /** Listen for clicks on `{ id }` overview actions. Returns an unsubscribe disposer. */
  onAction(handler: (actionId: string) => void | Promise<void>): () => void;
}

/** Bubbles, toasts, panels, dynamic menu, and Control Center overview blocks. */
export interface OpenPetsUiApi {
  /** Show a bubble on the default pet. Requires `pet:speak`. */
  bubble(spec: string | OpenPetsBubble): Promise<OpenPetsBubbleHandle>;
  /** Show a transient host toast. Requires `ui:toast`. */
  toast(spec: { text: string; tone?: OpenPetsStatusTone; durationMs?: number }): Promise<void>;
  /** Show a sticky high-priority alert bubble. Requires `pet:speak`. */
  alert(spec: OpenPetsAlert): Promise<OpenPetsAlertHandle>;
  /** Open a sandboxed plugin webview panel. Requires `ui:panel`. */
  panel(spec: OpenPetsPanelOptions): Promise<OpenPetsPanelHandle>;
  /** Show a host-owned delivery surface on the cursor display. Requires `ui:delivery`. */
  delivery(spec: OpenPetsDelivery): Promise<OpenPetsDeliveryHandle>;
  /**
   * Open the host-rendered practice session overlay around the default pet
   * (§7.4). One session may be open at a time; opening another replaces it.
   * Requires `ui:session`.
   */
  session(spec: OpenPetsSessionOptions): Promise<OpenPetsSessionHandle>;
  /** Fully dynamic context-menu section. Requires `commands`. */
  menu: OpenPetsMenuApi;
  /** Host-rendered Control Center overview blocks. No extra permission required. */
  overview: OpenPetsOverviewApi;
}

/** OS notifications. Requires `notify`. */
export interface OpenPetsNotifyApi {
  notify(spec: { title: string; body?: string; sound?: boolean }): Promise<void>;
}

// ---------------------------------------------------------------------------
// Audio (§2)
// ---------------------------------------------------------------------------

/** Play named host sounds or bundled plugin sounds. Requires `audio`. */
export interface OpenPetsAudioApi {
  /**
   * Play a sound. Named host sounds (`"chime"`, `"pop"`, `"nom"`, `"alert"`,
   * `"level-up"`) need no assets; bundled sounds come from
   * {@link OpenPetsAssetsApi.sound}. Gated by the global sound toggle and
   * quiet hours.
   */
  play(sound: OpenPetsSoundRef, options?: { volume?: number }): Promise<void>;
  /** Import a user-picked sound into plugin-owned host storage. Requires `audio` and `files`. */
  importUserSound(file: OpenPetsPickedFile, opts?: { name?: string }): Promise<OpenPetsUserSoundRef>;
  /** Forget a previously imported user sound. Requires `audio`. */
  forgetUserSound(ref: OpenPetsUserSoundRef): Promise<void>;
  stop(handle?: string): Promise<void>;
}

// ---------------------------------------------------------------------------
// The senses bus (§3)
// ---------------------------------------------------------------------------

/** Curated, read-only host event names. */
export type OpenPetsEventName =
  | "pet:clicked"
  | "pet:doubleClicked"
  | "pet:dragStart"
  | "pet:dragEnd"
  | "pet:hover"
  | "pet:drop"
  | "idle:enter"
  | "idle:exit"
  | "agent:activity"
  | "config:changed"
  | "screen:locked"
  | "screen:unlocked"
  | "power:battery-low"
  | "power:charging"
  | "display:changed"
  | "online"
  | "offline"
  | "day:partChanged";

/** A file delivered by an explicit user drop onto the pet (§13.7). */
export interface OpenPetsDroppedFile {
  name: string;
  sizeBytes: number;
  /** One-shot, size-capped read of the dropped file's text content. */
  readText(): Promise<string>;
}

/** Payload for `pet:drop`. */
export interface OpenPetsDropEvent {
  kind: "text" | "files";
  text?: string;
  files?: OpenPetsDroppedFile[];
  petId: string;
}

/** Payload shapes per event. Unlisted events carry a small data record. */
export interface OpenPetsEventPayloads {
  "pet:clicked": { petId: string };
  "pet:doubleClicked": { petId: string };
  /** petId is the companion UUID, not its catalog artwork ID. */
  "pet:dragStart": { petId: string };
  /** petId is the companion UUID, not its catalog artwork ID. */
  "pet:dragEnd": { petId: string };
  "pet:hover": { petId: string };
  "pet:drop": OpenPetsDropEvent;
  "idle:enter": { idleSeconds: number };
  "idle:exit": { idleSeconds: number };
  /** petId is the companion UUID; it is absent when the host cannot resolve a companion. */
  "agent:activity": { kind: string; reaction?: string; active: boolean; petId?: string };
  "config:changed": Record<string, unknown>;
  "screen:locked": Record<string, never>;
  "screen:unlocked": Record<string, never>;
  "power:battery-low": { percent?: number };
  "power:charging": { charging: boolean };
  "display:changed": { displays: number };
  online: Record<string, never>;
  offline: Record<string, never>;
  "day:partChanged": { part: "morning" | "afternoon" | "evening" | "night" };
}

export type OpenPetsEvent<E extends OpenPetsEventName> = OpenPetsEventPayloads[E];

/**
 * Subscribe to the curated host event stream. Requires `events`
 * (`pet:drop` additionally requires `pet:drop`).
 *
 * The event set is explicitly bounded: no keystrokes, no screen contents, no
 * other apps' window titles, no clipboard, no ambient filesystem watching.
 */
export interface OpenPetsEventsApi {
  on<E extends OpenPetsEventName>(event: E, handler: (e: OpenPetsEvent<E>) => void): () => void;
}

// ---------------------------------------------------------------------------
// Multi-pet & liveness (§4, §5, §13.6)
// ---------------------------------------------------------------------------

/** Options for {@link OpenPetsPetHandle.moveBy}. */
export interface OpenPetsMoveByOptions {
  x: number;
  y: number;
  durationMs?: number;
}

/** Options for {@link OpenPetsPetHandle.wander}. */
export interface OpenPetsWanderOptions {
  distance?: number;
  durationMs?: number;
}

/** Self-perception snapshot returned by {@link OpenPetsPetHandle.getState}. */
export interface OpenPetsPetState {
  position: OpenPetsPoint;
  bounds: OpenPetsRect;
  visible: boolean;
  dragging: boolean;
}

export interface OpenPetsPetInfo {
  companionId: string;
  petId: string;
  name: string;
  visible: boolean;
}

/** Addressable handle to a single pet. */
export interface OpenPetsPetHandle extends CompanionPresentationApi {
  readonly id: string;
  /** Requires `pet:speak`. Accepts plain text or a full bubble descriptor. */
  speak(spec: string | OpenPetsBubble): Promise<OpenPetsBubbleHandle>;
  /** Bounded by the host (0.5–2). Requires `pet:animate`. */
  setScale(scale: number): Promise<void>;
  /** Cancel this plugin generation's interpolation on this companion, never a newer owner's move. Continuous physics is preserved. Requires `pet:move`. */
  cancelMove(): Promise<void>;
  /** Requires `pet:move`. Movement is bounded to the work area. */
  moveBy(options: OpenPetsMoveByOptions): Promise<void>;
  /** Requires `pet:move`. */
  wander(options?: OpenPetsWanderOptions): Promise<void>;
  /** Requires `pet:move`. */
  moveToHome(): Promise<void>;
  /** Animated absolute move. Requires `pet:move`. */
  moveTo(point: OpenPetsPoint, opts?: { durationMs?: number; easing?: string }): Promise<void>;
  /**
   * Mark ongoing automated movement owned by this plugin, including idle gaps
   * between steps. While active, dragging repositions the pet without launching
   * throw physics. The host clears this when the plugin stops. Requires `pet:move`.
   */
  setAutomaticMovement(enabled: boolean): Promise<void>;
  /** Continuous cursor following with lag. Requires `pet:move`. */
  followCursor(opts?: { enabled: boolean; lag?: number }): Promise<void>;
  /** Lightweight physics (gravity/bounce). Requires `pet:move`. */
  physics(opts?: { gravity?: boolean; bounce?: number; climbEdges?: boolean }): Promise<void>;
  /**
   * Continuous behavior loop — host-driven, throttled, auto-paused while the
   * pet is hidden or being dragged. The brain loop for "alive" pets.
   * Requires `events`. Returns an unsubscribe function.
   */
  onTick(handler: (dtMs: number) => void): () => void;
  /** Self-perception. Requires `pets:read`. */
  getState(): Promise<OpenPetsPetState>;
  /** Requires `pets:manage`. */
  show(): Promise<void>;
  /** Requires `pets:manage`. */
  hide(): Promise<void>;
}

/** Multi-companion registry. */
export interface OpenPetsPetsApi {
  readonly default: OpenPetsPetHandle;
  /** Requires `pets:read`. */
  list(): Promise<OpenPetsPetInfo[]>;
  /** Get a full handle pinned to a companion identity. */
  get(companionId: string): OpenPetsPetHandle;
  /** Requires `pets:read`. Returns an unsubscribe function. */
  onChange(handler: (pets: OpenPetsPetInfo[]) => void): () => void;
}

// ---------------------------------------------------------------------------
// Commands & menus (§8)
// ---------------------------------------------------------------------------

/** A single field in a command's input form (extended in v3, §8.1). */
export interface OpenPetsCommandFormField {
  /** Identifier for this field; the submitted value is keyed by it. */
  id: string;
  type:
    | "text"
    | "textarea"
    | "number"
    | "boolean"
    | "select"
    | "multiselect"
    | "time"
    | "date"
    | "list";
  label: string;
  default?: string | number | boolean | string[];
  options?: Array<{ label: string; value: string }>;
  /** Minimum value (number fields only). */
  min?: number;
  /** Maximum value (number fields only). */
  max?: number;
  /** Maximum length (text/textarea fields only). */
  maxLength?: number;
  required?: boolean;
}

/** Optional input form attached to a command. */
export interface OpenPetsCommandForm {
  fields: OpenPetsCommandFormField[];
  submitLabel?: string;
}

/** A right-click pet action registered via {@link OpenPetsCommandsApi.register}. */
export interface OpenPetsCommand {
  /** Short, stable id (`[A-Za-z0-9._:-]`, 1–64 chars). */
  id: string;
  title: string;
  description?: string;
  icon?: OpenPetsIconRef;
  /** When present, the host opens a dialog and passes validated values to the handler. */
  form?: OpenPetsCommandForm;
  /** Top-level item vs grouped plugin submenu. Default "submenu". */
  placement?: "top" | "submenu";
  /** Ordering within its group (higher first). */
  priority?: number;
  featured?: boolean;
  /** Maximum time the host waits for this command (1 second to 5 minutes). Defaults to 5 seconds. */
  timeoutMs?: number;
}

/** A dynamic context-menu item set via {@link OpenPetsMenuApi.setItems}. */
export interface OpenPetsMenuItem {
  id: string;
  title: string;
  enabled?: boolean;
  checked?: boolean;
}

/** Fully dynamic context-menu section. Requires `commands`. */
export interface OpenPetsMenuApi {
  setItems(items: OpenPetsMenuItem[]): Promise<void>;
  onSelect(handler: (id: string) => void | Promise<void>): () => void;
}

/** Handler invoked when a command runs, with validated form values when present. */
export type OpenPetsCommandHandler = (values?: Record<string, unknown>) => void | Promise<void>;

/** Register right-click pet actions. Requires `commands`. */
export interface OpenPetsCommandsApi {
  register(command: OpenPetsCommand, handler: OpenPetsCommandHandler): Promise<void>;
  unregister(id: string): Promise<void>;
}

// ---------------------------------------------------------------------------
// Scheduling (§9)
// ---------------------------------------------------------------------------

/** A daily schedule time, optionally restricted to specific weekdays. */
export type OpenPetsDailySpec = string | { time: string; days?: number[] };

/** A callback fired by a schedule. */
export type OpenPetsScheduleHandler = () => void | Promise<void>;

/**
 * Run callbacks once, on an interval, daily, on a cron expression, or at an
 * absolute time. Wall-clock aware: schedules re-arm after sleep/wake.
 * Requires `schedule`.
 */
export interface OpenPetsScheduleApi {
  /** Fire once after `delayMs`. */
  once(id: string, delayMs: number, handler: OpenPetsScheduleHandler): Promise<void>;
  /** Fire repeatedly every `intervalMs` (a minimum interval is enforced). */
  every(id: string, intervalMs: number, handler: OpenPetsScheduleHandler): Promise<void>;
  /** Fire daily at `HH:mm`, optionally only on the given weekdays (0–6, Sunday = 0). */
  daily(id: string, spec: OpenPetsDailySpec, handler: OpenPetsScheduleHandler): Promise<void>;
  /** Fire on a 5-field cron expression (`m h dom mon dow`). */
  cron(id: string, expr: string, handler: OpenPetsScheduleHandler): Promise<void>;
  /** Fire once at an absolute ISO-8601 timestamp. Past timestamps fire immediately. */
  at(id: string, isoTimestamp: string, handler: OpenPetsScheduleHandler): Promise<void>;
  list(): Promise<Array<{ id: string; nextRunMs: number }>>;
  cancel(id: string): Promise<void>;
  cancelAll(): Promise<void>;
}

// ---------------------------------------------------------------------------
// Storage (§10)
// ---------------------------------------------------------------------------

/** Persist per-plugin state across restarts (quota: a few MB). Requires `storage`. */
export interface OpenPetsStorageApi {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
  /** Reactive subscription to a key. Returns an unsubscribe function. */
  subscribe(key: string, handler: (value: unknown) => void): () => void;
}

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

/** Read user configuration and react to changes. Always available. */
export interface OpenPetsConfigApi {
  get<T = Record<string, unknown>>(): Promise<T>;
  /** Subscribe to config changes. Returns an unsubscribe function. */
  onChange<T = Record<string, unknown>>(handler: (config: T) => void | Promise<void>): () => void;
}

// ---------------------------------------------------------------------------
// Inter-plugin bus (§11)
// ---------------------------------------------------------------------------

/** Inter-plugin pub/sub. Topics should be namespaced `pluginId/topic`. Requires `bus`. */
export interface OpenPetsBusApi {
  /** Publish a clone-safe payload. Rate- and size-capped by the host. */
  publish(topic: string, payload: unknown): Promise<void>;
  subscribe(topic: string, handler: (payload: unknown) => void): () => void;
}

// ---------------------------------------------------------------------------
// Network (§12, §13.4)
// ---------------------------------------------------------------------------

/** Options for {@link OpenPetsNetApi.fetch}. Non-GET methods require `network:write`. */
export interface OpenPetsNetFetchOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

/** Response returned by {@link OpenPetsNetApi.fetch}. */
export interface OpenPetsHttpResponse {
  status: number;
  ok: boolean;
  headers: Record<string, string>;
  text: string;
  json?: unknown;
}

/**
 * Restricted fetch/stream to manifest-declared, user-approved hosts. Requires `network`.
 * Public endpoints are HTTPS-only (redirect, response-size, and private-IP/SSRF guards).
 * Exact declared local HTTP endpoints additionally require `network:local`.
 * Non-GET methods require `network:write`. Signatures below are the contract.
 */
export interface OpenPetsNetApi {
  fetch(url: string, options?: OpenPetsNetFetchOptions): Promise<OpenPetsHttpResponse>;
  /** Streaming fetch (SSE/chunked) for LLM-style responses. */
  stream(
    url: string,
    options: OpenPetsNetFetchOptions,
    onChunk: (chunk: string) => void,
  ): Promise<{ status: number; ok: boolean }>;
}

/** v2 GET-only fetch options, kept for back-compat (`ctx.http`). */
export interface OpenPetsHttpOptions {
  method?: "GET";
  headers?: Record<string, string>;
  timeoutMs?: number;
}

/** v2 HTTP namespace, kept for back-compat. Requires `network`. */
export interface OpenPetsHttpApi {
  fetch(url: string, options?: OpenPetsHttpOptions): Promise<OpenPetsHttpResponse>;
}

// ---------------------------------------------------------------------------
// AI gateway (§13.2)
// ---------------------------------------------------------------------------

/** A tool the model may call (host AI gateway function calling). */
export interface OpenPetsAiTool {
  name: string;
  description?: string;
  /** JSON Schema for the tool's input. */
  inputSchema: Record<string, unknown>;
}

/** A tool call requested by the model. */
export interface OpenPetsAiToolCall {
  name: string;
  input: Record<string, unknown>;
}

/** Request for {@link OpenPetsAiApi.complete} / {@link OpenPetsAiApi.stream}. */
export interface OpenPetsAiRequest {
  system?: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  maxTokens?: number;
  temperature?: number;
  tools?: OpenPetsAiTool[];
}

/**
 * Host AI gateway backed by the user's one configured provider/model.
 * Keys live in host config, never in plugin code. Requires `ai`.
 */
export interface OpenPetsAiApi {
  /** Whether a provider is configured. */
  available(): Promise<boolean>;
  complete(req: OpenPetsAiRequest): Promise<{ text: string; toolCalls?: OpenPetsAiToolCall[] }>;
  stream(req: OpenPetsAiRequest, onToken: (chunk: string) => void): Promise<{ text: string }>;
}

// ---------------------------------------------------------------------------
// Secrets (§13.3)
// ---------------------------------------------------------------------------

/** Encrypted per-plugin credentials (OS keychain / safeStorage). Requires `secrets`. */
export interface OpenPetsSecretsApi {
  set(key: string, value: string): Promise<void>;
  /** Returned only to the owning plugin. */
  get(key: string): Promise<string | undefined>;
  delete(key: string): Promise<void>;
  has(key: string): Promise<boolean>;
}

// ---------------------------------------------------------------------------
// Voice (§13.5)
// ---------------------------------------------------------------------------

/** TTS out (`voice:speak`) and opt-in, push-to-talk STT in (`voice:listen`). */
export interface OpenPetsVoiceApi {
  speak(text: string, opts?: { voice?: string; rate?: number }): Promise<void>;
  /**
   * One-shot speech-to-text. Off by default, never ambient, clearly
   * indicated. Requires `voice:listen` (sensitive) and a configured
   * transcription-capable AI provider.
   */
  listen(opts?: { timeoutMs?: number }): Promise<{ text: string }>;
}

// ---------------------------------------------------------------------------
// Auth (§14.1)
// ---------------------------------------------------------------------------

/** Supported host-mediated OAuth providers. */
export type OpenPetsOauthProvider = "google" | "spotify";

/**
 * Host-mediated OAuth configuration for the host-approved provider registry.
 * Requested `scopes` must be declared under `auth.<provider>.scopes` in
 * `openpets.plugin.json` and approved by the user.
 */
export interface OpenPetsOauthConfig {
  provider: OpenPetsOauthProvider;
  clientId: string;
  /** Optional installed-app credential secret required by the provider token endpoint. */
  clientSecret?: string;
  scopes: string[];
}

/** Tokens returned by the host after running the OAuth dance. */
export interface OpenPetsOauthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
}

/** Stable OAuth error codes returned by host-managed providers. */
export type OpenPetsOauthErrorCode = "invalid_grant";

/** OAuth errors may expose this code for reconnect-required handling. */
export interface OpenPetsOauthError extends Error {
  readonly code: OpenPetsOauthErrorCode;
}

/** Host-mediated OAuth: the host opens the system browser and runs PKCE. Requires `auth`. */
export interface OpenPetsAuthApi {
  oauth(config: OpenPetsOauthConfig): Promise<OpenPetsOauthTokens>;
  refresh(provider: string): Promise<{ accessToken: string; expiresAt?: number }>;
  signOut(provider: string): Promise<void>;
}

// ---------------------------------------------------------------------------
// Files (§14.2)
// ---------------------------------------------------------------------------

/** A user-picked file. Reads are size-capped; no plugin-chosen paths. */
export interface OpenPetsPickedFile {
  name: string;
  sizeBytes: number;
  readText(): Promise<string>;
  readBytes(): Promise<Uint8Array>;
}

/** User-initiated file access behind OS dialogs. Requires `files`. */
export interface OpenPetsFilesApi {
  pick(opts?: { accept?: string[]; multiple?: boolean }): Promise<OpenPetsPickedFile[]>;
  save(opts: { suggestedName: string; data: string | Uint8Array }): Promise<void>;
}

// ---------------------------------------------------------------------------
// System (§14.3, §14.4)
// ---------------------------------------------------------------------------

/** Read-only environment info. Always non-sensitive. */
export interface OpenPetsSystemInfo {
  platform: "mac" | "win" | "linux";
  locale: string;
  timezone: string;
  theme: "light" | "dark";
  appVersion: string;
  online: boolean;
}

export interface OpenPetsSystemNetworkMetrics {
  /** Aggregate receive throughput from successive host counter samples. */
  downloadBytesPerSecond: number;
  /** Aggregate transmit throughput from successive host counter samples. */
  uploadBytesPerSecond: number;
}

/** Aggregate machine metrics — never per-process or per-app data. */
export interface OpenPetsSystemMetrics {
  /** 0–100, recent average. */
  cpuPercent: number;
  /** 0–100. */
  memUsedPercent: number;
  /** Optional aggregate GPU utilization (0–100) when supported by the host OS and hardware. */
  gpuPercent?: number;
  /** Optional used capacity (0–100) of the system volume when supported by the host OS. */
  diskUsedPercent?: number;
  battery?: { percent: number; charging: boolean };
  /** Optional aggregate network throughput; absent until two valid counter samples exist. */
  network?: OpenPetsSystemNetworkMetrics;
  /** Identity of the last successful extended metrics collection. */
  extendedMetricsSampledAt?: number;
  /** False when a new extended reading failed and these are the previous, expired values. */
  extendedMetricsFresh?: boolean;
}

/** Read-only environment + open-external + gated clipboard. */
export interface OpenPetsSystemApi {
  /** Always available. */
  info(): Promise<OpenPetsSystemInfo>;
  /** Requires `system:metrics`. */
  metrics(): Promise<OpenPetsSystemMetrics>;
  /** HTTPS-only; opens the user's real browser. Requires `system:openExternal`. */
  openExternal(url: string): Promise<void>;
  /**
   * Allowed only from inside a user-invoked command handler, never ambient.
   * Requires `clipboard` (sensitive).
   */
  readClipboardText(): Promise<string>;
  /** Requires `clipboard`. */
  writeClipboardText(text: string): Promise<void>;
}

// ---------------------------------------------------------------------------
// Status & log
// ---------------------------------------------------------------------------

/** Show a short status line in the Plugins window. Requires `status`. */
export interface OpenPetsStatusApi {
  set(status: OpenPetsStatus): Promise<void>;
  clear(): Promise<void>;
}

/** Write to the desktop app log under the `plugin` scope. Always available. */
export interface OpenPetsLogApi {
  debug(...args: unknown[]): Promise<void>;
  info(...args: unknown[]): Promise<void>;
  warn(...args: unknown[]): Promise<void>;
  error(...args: unknown[]): Promise<void>;
}

// ---------------------------------------------------------------------------
// Assistant capabilities
// ---------------------------------------------------------------------------

/** Primitive and structured JSON Schema node supported by `ctx.assistant` v1. */
export type OpenPetsAssistantSchemaProperty =
  | {
      type: "string";
      description?: string;
      enum?: readonly string[];
      const?: string;
      minLength?: number;
      maxLength?: number;
    }
  | {
      type: "number" | "integer";
      description?: string;
      enum?: readonly number[];
      const?: number;
      minimum?: number;
      maximum?: number;
    }
  | {
      type: "boolean";
      description?: string;
      enum?: readonly boolean[];
      const?: boolean;
    }
  | {
      type: "null";
      description?: string;
      enum?: readonly null[];
      const?: null;
    }
  | {
      type: "array";
      description?: string;
      items: OpenPetsAssistantSchemaProperty;
      minItems?: number;
      maxItems?: number;
      enum?: readonly unknown[];
      const?: unknown;
    }
  | OpenPetsAssistantInputSchema;

/** Object-rooted JSON Schema subset describing a capability's validated input. */
export type OpenPetsAssistantInputSchema = {
  type: "object";
  description?: string;
  properties?: Record<string, OpenPetsAssistantSchemaProperty>;
  required?: readonly string[];
  additionalProperties?: boolean;
  enum?: readonly Record<string, unknown>[];
  const?: Record<string, unknown>;
};

/** A bounded, explicitly AI-callable plugin capability descriptor. */
export interface OpenPetsAssistantCapability {
  /** Stable capability id (`[A-Za-z0-9._:-]`, 1-64 characters). */
  id: string;
  /** Optional short human-readable label shown in conversation action rows (1-80 chars). */
  label?: string;
  /** Plain-language description shown to the host assistant (1-240 chars). */
  description: string;
  /** Object-rooted JSON Schema subset describing the capability input. */
  inputSchema: OpenPetsAssistantInputSchema;
}

/** Structured object returned by an assistant capability handler. */
export type OpenPetsAssistantCapabilityResult = Record<string, unknown>;

/** Handler invoked by the host with validated object-shaped input. */
export type OpenPetsAssistantCapabilityHandler = (
  input: Record<string, unknown>,
) => OpenPetsAssistantCapabilityResult | Promise<OpenPetsAssistantCapabilityResult>;

/** Explicit registration surface for capabilities the plugin wants the assistant to call. */
export interface OpenPetsAssistantApi {
  registerCapability(capability: OpenPetsAssistantCapability, handler: OpenPetsAssistantCapabilityHandler): Promise<void>;
  unregisterCapability(id: string): Promise<void>;
}

// ---------------------------------------------------------------------------
// Context & registration
// ---------------------------------------------------------------------------

/**
 * The capability object passed to {@link OpenPetsPluginDefinition.start}.
 *
 * Each namespace is only functional when the matching permission is approved
 * in the manifest. `config`, `log`, `assets`, and `system.info` are always
 * available.
 *
 * `pet` is an alias for `pets.default` (back-compat + convenience); the v2
 * surface (`ctx.pet.speak(text)`, `ctx.http.fetch`) keeps working.
 */
export interface OpenPetsContext {
  pets: OpenPetsPetsApi;
  pet: OpenPetsPetHandle;
  ui: OpenPetsUiApi;
  audio: OpenPetsAudioApi;
  events: OpenPetsEventsApi;
  assets: OpenPetsAssetsApi;
  bus: OpenPetsBusApi;
  schedule: OpenPetsScheduleApi;
  storage: OpenPetsStorageApi;
  config: OpenPetsConfigApi;
  net: OpenPetsNetApi;
  notify: OpenPetsNotifyApi;
  ai: OpenPetsAiApi;
  secrets: OpenPetsSecretsApi;
  voice: OpenPetsVoiceApi;
  auth: OpenPetsAuthApi;
  files: OpenPetsFilesApi;
  system: OpenPetsSystemApi;
  commands: OpenPetsCommandsApi;
  status: OpenPetsStatusApi;
  assistant: OpenPetsAssistantApi;
  /** v2 alias of `net` (GET-only). */
  http: OpenPetsHttpApi;
  log: OpenPetsLogApi;
  /**
   * Translate a key against the plugin's own `locales/<locale>.json` catalogs
   * for the active host locale, falling back to the plugin's `en` catalog and
   * then to the raw key. `{var}` placeholders are interpolated from `vars`.
   *
   * Use this for strings the plugin *composes at runtime* (bubble/notify/status
   * bodies). Static manifest strings (`name`, `description`, `configSchema`
   * labels, command titles) should instead use the `$t:key` reference form,
   * which the host resolves at display time.
   *
   * ```ts
   * await ctx.ui.bubble({ text: ctx.t("reminder.fire", { message: "Stretch" }) })
   * // locales/ja.json: { "reminder.fire": "リマインダー: {message}" } -> "リマインダー: Stretch"
   * ```
   */
  t: (key: string, vars?: Record<string, string | number>) => string;
  /**
   * The active host locale string (e.g. `"en"`, `"ja"`, `"pt-BR"`, `"zh-Hans"`).
   * Read it to branch on language at runtime; `ctx.t` already follows it.
   *
   * ```ts
   * if (ctx.locale.startsWith("ja")) { /* ... *\/ }
   * ```
   */
  readonly locale: string;
}

/** The object you pass to {@link OpenPetsPluginApi.register}. */
export interface OpenPetsPluginDefinition {
  /** Runs when the plugin is enabled or the app launches. */
  start(ctx: OpenPetsContext): void | Promise<void>;
  /** Optional cleanup. Schedules, commands, bubbles, and subscriptions are torn down for you. */
  stop?(): void | Promise<void>;
}

/** The injected global used to register a plugin. */
export interface OpenPetsPluginApi {
  readonly sdkVersion?: string;
  register(definition: OpenPetsPluginDefinition): void;
}

/**
 * The signature of an exported `register` function — the testable plugin
 * style used by the official plugins:
 *
 * ```ts
 * export function register(OpenPetsPlugin: OpenPetsPluginApi) {
 *   OpenPetsPlugin.register({ async start(ctx) {} })
 * }
 * ```
 */
export type OpenPetsPluginEntry = (api: OpenPetsPluginApi) => void | Promise<void>;

/** Field types supported by `configSchema` in the manifest. */
export type OpenPetsConfigFieldType =
  | "text"
  | "textarea"
  | "number"
  | "boolean"
  | "select"
  | "time"
  | "date"
  | "list"
  | "multiSelect"
  | "sound"
  /** Masked input, encrypted at rest, never logged or echoed (v3). */
  | "secret";

declare global {
  /**
   * Injected by the OpenPets runtime. Call once at the top level of your
   * entry file to register your plugin.
   */
  const OpenPetsPlugin: OpenPetsPluginApi;
}

export {};
