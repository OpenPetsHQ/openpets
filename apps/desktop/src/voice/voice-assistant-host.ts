import { applyExternalPetSay, getDefaultPetWindowForPlugins } from "../pets/default-pet-controller.js";
import { getCompanionSnapshot } from "../state/companions-state.js";
import { companionConversationId } from "../assistant/v5-conversation-store.js";
import { info, warn } from "../shared/logger.js";
import type { PetAssistantService } from "../assistant/pet-assistant-service.js";
import { beforePetAssistantConversationSwitch, getPetAssistantConversationController, getPetAssistantConversationId, getPetAssistantModalityCoordinator, isPetAssistantConversationSwitching } from "../assistant/pet-assistant-host.js";
import { createHostStateProjection, PetAssistantFeedbackReducer } from "../assistant/pet-assistant-feedback.js";
import type { HostProviderOperations } from "../providers/provider-service.js";
import { getCompanionPresentation, speakPetWindowTts, stopPetWindowTts, subscribePetWindowSpeechCompletion, subscribePetWindowSpeechStart } from "../pets/pet-window.js";
import { acquireVoiceOutput } from "./voice-output-owner.js";
import type { VoiceAssistantPlayer, VoiceAssistantSessionLike, VoiceAssistantSessionSnapshot, VoiceAssistantSpeech } from "./voice-assistant-session-contract.js";
import { VoiceAssistantSession } from "./voice-assistant-session.js";
import { getVoicePlaybackTimeoutMs, VoiceAssistantPlaybackCoordinator } from "./voice-assistant-playback.js";
import { installWindowLossHandlers } from "./voice-playback-window.js";
import { HostVoiceInput, PetAssistantVoiceAdapter, ProviderVoiceSynthesizer, VoiceAssistantHostController, type VoiceAssistantHostEvent } from "./voice-assistant-host-core.js";
import type { VoiceCaptureService } from "./voice-capture.js";
import { getSharedVoiceCaptureService, getSharedVoiceMicrophoneArbiter, getSharedVoicePrivacyIndicator } from "./voice-shared-resources.js";
import type { VoiceMicrophoneArbiter } from "./voice-microphone-arbiter.js";
import type { PetAssistantModalityCoordinator } from "../assistant/pet-assistant-modality.js";
import { getGlobalShortcutSnapshot, type GlobalShortcutSnapshot } from "../app/global-shortcut-service.js";
import { shutdownVoiceAssistantResources, shutdownVoiceAssistantWithCleanup } from "./voice-assistant-host-cleanup.js";
import { createElectronVoiceRealtimeTransportFactory } from "./voice-realtime-electron.js";
import { OpenAIRealtimeVoiceAssistantSession } from "./voice-realtime-assistant.js";
import { getSharedVoiceDeviceService } from "./voice-device-service.js";
import { getSharedVoiceMediaPlayer } from "./voice-media-player.js";

export interface VoiceAssistantHostRuntimeOptions {
  readonly isChatExpanded?: () => boolean;
  readonly isNativeRealtimeSelected?: () => boolean;
}

export type VoiceAssistantHostOptions = {
  readonly conversationId: string;
  readonly sessionId: number;
  readonly provider: HostProviderOperations;
  readonly assistant: PetAssistantService;
  readonly microphoneArbiter?: VoiceMicrophoneArbiter;
  readonly capture?: VoiceCaptureService;
  readonly feedbackReducer?: PetAssistantFeedbackReducer;
  readonly modalityCoordinator?: PetAssistantModalityCoordinator;
  readonly isNativeRealtimeSelected?: () => boolean;
};

/** Single main-process Talk contract used by IPC, preload, and host controls. */
export type VoiceAssistantTalkSnapshot = VoiceAssistantSessionSnapshot & {
  readonly sessionId: number;
  readonly shortcut: GlobalShortcutSnapshot["accelerator"];
  readonly shortcutStatus: GlobalShortcutSnapshot["status"];
  readonly shortcutReason: string | null;
};
export type VoiceAssistantTalkEvent = (Exclude<VoiceAssistantHostEvent, { readonly type: "snapshot" }> & { readonly sessionId: number }) | {
  readonly type: "snapshot";
  readonly sequence: number;
  readonly sessionId: number;
  readonly snapshot: VoiceAssistantTalkSnapshot;
};

/** Host-private composition of bounded voice I/O, Pet Assistant, and pet speech. */
export class VoiceAssistantHost {
  readonly sessionId: number;
  readonly #player: PetWindowVoicePlayer;
  readonly #session: VoiceAssistantSessionLike;
  readonly #unsubscribeSession: () => void;
  readonly #feedbackReducer?: PetAssistantFeedbackReducer;
  readonly #conversationController = getPetAssistantConversationController();

  constructor(options: VoiceAssistantHostOptions) {
    this.sessionId = options.sessionId;
    this.#feedbackReducer = options.feedbackReducer;
    const input = new HostVoiceInput(options.provider, options.capture ?? getSharedVoiceCaptureService(), getSharedVoiceDeviceService());
    const adapter = new PetAssistantVoiceAdapter(options.assistant);
    const synthesizer = new ProviderVoiceSynthesizer(options.provider);
    this.#player = new PetWindowVoicePlayer();
    const microphoneArbiter = options.microphoneArbiter ?? getSharedVoiceMicrophoneArbiter();
    const modalityCoordinator = options.modalityCoordinator ?? getPetAssistantModalityCoordinator();
    const deviceService = getSharedVoiceDeviceService();
    const nativeRealtime = options.isNativeRealtimeSelected ? options.isNativeRealtimeSelected() : isNativeRealtimeSelectedHook();
    this.#session = nativeRealtime
      ? new OpenAIRealtimeVoiceAssistantSession({
        conversationId: options.conversationId,
        provider: options.provider,
        assistant: options.assistant,
        microphoneArbiter,
         privacyIndicator: getSharedVoicePrivacyIndicator(),
         modalityCoordinator,
         deviceService,
        transportFactory: (provider) => createElectronVoiceRealtimeTransportFactory({
          negotiate: (sdp, session, signal) => options.provider.negotiateRealtime(provider, sdp, session, signal),
        }),
        turnIdPrefix: `voice-session-${options.sessionId}`,
      })
      : new VoiceAssistantSession({
        conversationId: options.conversationId,
        turnIdPrefix: `voice-session-${options.sessionId}`,
        microphoneArbiter,
        input,
        assistant: adapter,
        synthesizer,
        player: this.#player,
        modalityCoordinator,
      });
    const realtimeBrainStarts = new Map<string, number>();
    let latestSnapshot = this.#session.snapshot();
    this.#unsubscribeSession = this.#session.subscribe((event) => {
      if (getPetAssistantConversationId() !== options.conversationId) return;
      if (event.type === "snapshot") {
        latestSnapshot = event.snapshot;
        if (nativeRealtime && event.snapshot.turnId && !realtimeBrainStarts.has(event.snapshot.turnId)) {
          realtimeBrainStarts.set(event.snapshot.turnId, Date.now());
          info("voice", "brain turn requested", { turnId: event.snapshot.turnId });
        }
      } else if (nativeRealtime && event.type === "turn-settled") {
        const startedAt = realtimeBrainStarts.get(event.turnId);
        realtimeBrainStarts.delete(event.turnId);
        const elapsedMs = startedAt === undefined ? undefined : Date.now() - startedAt;
        if (event.outcome === "completed") info("voice", "brain turn completed", { turnId: event.turnId, elapsedMs, replyChars: latestSnapshot.assistantTranscript?.length ?? 0 });
        else if (event.outcome === "cancelled") info("voice", "brain turn cancelled", { turnId: event.turnId, elapsedMs, reason: latestSnapshot.status === "ending" ? "session" : "user" });
        else warn("voice", "brain turn failed", { turnId: event.turnId, elapsedMs, errorCode: "assistant.turn.failed" });
      }
      this.#feedbackReducer?.applyVoiceEvent(event);
      if (event.type === "transcript") {
        this.#conversationController?.applyNormalizedVoiceTranscript({
          type: "transcript",
          sequence: nextVoiceProjectionSequence(),
          conversationId: options.conversationId,
          turnId: event.turnId,
          entryId: `voice-${event.sequence}-${event.turnId}-${event.speaker}`,
          speaker: event.speaker,
          text: event.text,
          status: event.kind,
        });
      }
    });
  }

  get session(): VoiceAssistantSessionLike { return this.#session; }

  async shutdown(): Promise<void> {
    await shutdownVoiceAssistantResources(
      () => this.#session.shutdown(),
      this.#unsubscribeSession,
      () => this.#player.dispose(),
    );
  }

}

let activeHost: VoiceAssistantHostController | null = null;
let stopping: Promise<void> | null = null;
const voiceEventListeners = new Set<(event: VoiceAssistantTalkEvent) => void>();
const voiceEventUnsubscribers = new Map<(event: VoiceAssistantTalkEvent) => void, () => void>();
let voiceProjectionSequence = 0;
let voiceSessionOrdinal = 0;
let activeSessionId = 0;
let feedbackReducer: PetAssistantFeedbackReducer | null = null;
let unsubscribeAssistantFeedback: (() => void) | null = null;
let unsubscribeConversationSwitch: (() => void) | null = null;
let isChatExpandedHook: () => boolean = () => false;
let isNativeRealtimeSelectedHook: () => boolean = () => false;

export function startVoiceAssistantHost(
  provider: HostProviderOperations,
  assistant: PetAssistantService,
  options: VoiceAssistantHostRuntimeOptions = {},
): VoiceAssistantHostController {
  if (activeHost) return activeHost;
  if (stopping) throw new Error("Voice assistant host shutdown is in progress.");
  isChatExpandedHook = options.isChatExpanded ?? (() => false);
  isNativeRealtimeSelectedHook = options.isNativeRealtimeSelected ?? (() => false);
  feedbackReducer = new PetAssistantFeedbackReducer(defaultPetFeedbackTarget);
  unsubscribeAssistantFeedback = assistant.subscribe((event) => {
    const conversationId = event.type === "terminal" ? event.result.conversationId : event.conversationId;
    if (conversationId === getPetAssistantConversationId()) feedbackReducer?.applyAssistantEvent(event);
  });
  activeHost = new VoiceAssistantHostController(() => {
    const conversationId = getPetAssistantConversationId();
    if (!conversationId) throw new Error("Pet Assistant conversation is not ready.");
    activeSessionId = ++voiceSessionOrdinal;
    return new VoiceAssistantHost({ provider, assistant, conversationId, feedbackReducer: feedbackReducer!, sessionId: activeSessionId });
  });
  unsubscribeConversationSwitch = beforePetAssistantConversationSwitch(async () => {
    await activeHost?.end();
    feedbackReducer?.clear();
  });
  for (const listener of voiceEventListeners) voiceEventUnsubscribers.set(listener, activeHost.subscribe((event) => forwardVoiceEvent(listener, event)));
  info("app", "Voice assistant host ready");
  return activeHost;
}

export function stopVoiceAssistantHost(): Promise<void> {
  if (stopping) return stopping;
  const host = activeHost;
  if (!host) return Promise.resolve();
  stopping = shutdownVoiceAssistantWithCleanup(
    () => host.shutdown(),
    () => {
      for (const unsubscribe of voiceEventUnsubscribers.values()) unsubscribe();
      voiceEventUnsubscribers.clear();
      unsubscribeAssistantFeedback?.();
      unsubscribeAssistantFeedback = null;
      unsubscribeConversationSwitch?.();
      unsubscribeConversationSwitch = null;
      feedbackReducer?.clear();
      feedbackReducer = null;
      isChatExpandedHook = () => false;
      isNativeRealtimeSelectedHook = () => false;
      getPetAssistantModalityCoordinator().releaseModality("voice");
      if (activeHost === host) activeHost = null;
      activeSessionId = 0;
      info("app", "Voice assistant host stopped");
    },
  ).finally(() => { stopping = null; });
  return stopping!;
}

export function getVoiceAssistantSnapshot(): VoiceAssistantTalkSnapshot {
  const snapshot = activeHost?.session?.snapshot();
  const current = snapshot?.conversationId === getPetAssistantConversationId() ? snapshot : createIdleVoiceAssistantSnapshot();
  return addShortcutSnapshot(current, current === snapshot ? activeSessionId : 0);
}

export function onVoiceAssistantEvent(listener: (event: VoiceAssistantTalkEvent) => void): () => void {
  voiceEventListeners.add(listener);
  const unsubscribe = activeHost?.subscribe((event) => forwardVoiceEvent(listener, event));
  if (unsubscribe) voiceEventUnsubscribers.set(listener, unsubscribe);
  else listener({ type: "snapshot", sequence: 0, sessionId: activeSessionId, snapshot: getVoiceAssistantSnapshot() });
  return () => {
    voiceEventListeners.delete(listener);
    voiceEventUnsubscribers.get(listener)?.();
    voiceEventUnsubscribers.delete(listener);
  };
}

export async function startVoiceAssistant(): Promise<VoiceAssistantTalkSnapshot> {
  if (isPetAssistantConversationSwitching()) throw new Error("Companion selection is in progress.");
  if (!getPetAssistantConversationController()) throw new Error("Companion conversation is changing.");
  const host = activeHost;
  if (!host) throw new Error("Voice assistant is still starting.");
  const session = await host.activate();
  return addShortcutSnapshot(session.snapshot(), activeSessionId);
}

export async function retryVoiceAssistant(): Promise<VoiceAssistantTalkSnapshot> {
  const host = activeHost;
  if (!host?.session) throw new Error("Voice assistant is not active.");
  await host.session.retry();
  return getVoiceAssistantSnapshot();
}

export async function toggleVoiceAssistant(): Promise<VoiceAssistantTalkSnapshot> {
  if (isPetAssistantConversationSwitching()) throw new Error("Companion selection is in progress.");
  if (!getPetAssistantConversationController()) throw new Error("Companion conversation is changing.");
  const host = activeHost;
  if (!host) throw new Error("Voice assistant is still starting.");
  const session = await host.toggle();
  return addShortcutSnapshot(session?.snapshot() ?? createIdleVoiceAssistantSnapshot(), activeSessionId);
}

export async function muteVoiceAssistant(): Promise<VoiceAssistantTalkSnapshot> {
  return runVoiceAssistantControl((session) => session.mute());
}

export async function unmuteVoiceAssistant(): Promise<VoiceAssistantTalkSnapshot> {
  return runVoiceAssistantControl((session) => session.unmute());
}

export async function interruptVoiceAssistant(): Promise<VoiceAssistantTalkSnapshot> {
  return runVoiceAssistantControl((session) => session.interrupt());
}

export async function endVoiceAssistant(): Promise<VoiceAssistantTalkSnapshot> {
  const host = activeHost;
  if (!host) return getVoiceAssistantSnapshot();
  await host.end();
  return getVoiceAssistantSnapshot();
}

async function runVoiceAssistantControl(operation: (session: NonNullable<VoiceAssistantHostController["session"]>) => Promise<void>): Promise<VoiceAssistantTalkSnapshot> {
  const host = activeHost;
  if (!host?.session) throw new Error("Voice assistant is not active.");
  await operation(host.session);
  return getVoiceAssistantSnapshot();
}

function createIdleVoiceAssistantSnapshot(): VoiceAssistantSessionSnapshot {
  return Object.freeze({ status: "ended", activity: null, muted: false, conversationId: getPetAssistantConversationId() ?? "", generation: 0, turnId: null, userTranscript: null, assistantTranscript: null, interruptionCount: 0, error: null, canSubmitRecording: false });
}

function addShortcutSnapshot(snapshot: VoiceAssistantSessionSnapshot, sessionId: number): VoiceAssistantTalkSnapshot {
  const shortcut = getGlobalShortcutSnapshot("voiceAssistant");
  return Object.freeze({ ...snapshot, canSubmitRecording: snapshot.canSubmitRecording ?? false, sessionId, shortcut: shortcut.accelerator, shortcutStatus: shortcut.status, shortcutReason: shortcut.reason ?? null });
}

function addShortcutToEvent(event: VoiceAssistantHostEvent): VoiceAssistantTalkEvent {
  return event.type === "snapshot" ? { ...event, snapshot: addShortcutSnapshot(event.snapshot, event.sessionId) } : event;
}

function forwardVoiceEvent(listener: (event: VoiceAssistantTalkEvent) => void, event: VoiceAssistantHostEvent): void {
  const conversationId = event.type === "snapshot" ? event.snapshot.conversationId : activeHost?.session?.snapshot().conversationId;
  if (conversationId !== getPetAssistantConversationId()) return;
  listener(addShortcutToEvent(event));
}

function nextVoiceProjectionSequence(): number { voiceProjectionSequence += 1; return voiceProjectionSequence; }

function resolvePrimaryConversationPresentation() {
  if (isPetAssistantConversationSwitching()) return null;
  const companionId = getCompanionSnapshot().primaryCompanionId;
  if (!companionId || companionConversationId(companionId) !== getPetAssistantConversationId()) return null;
  const window = getDefaultPetWindowForPlugins();
  if (!window || window.isDestroyed()) return null;
  return { presentation: getCompanionPresentation(window, companionId) };
}

const hostStateProjection = createHostStateProjection(resolvePrimaryConversationPresentation, (error) => warn("voice", "companion state presentation unavailable", {
  error: error instanceof Error ? error.message : String(error),
}));

const conversationActionOwner = { pluginId: "openpets.host.conversation", generation: 1 } as const;

const defaultPetFeedbackTarget = {
  setActivity: hostStateProjection.setActivity,
  performAction: (actionId: "greet" | "acknowledge" | "celebrate" | "error" | "eat" | "petted" | `pet:${string}:${string}`) => {
    try {
      const target = resolvePrimaryConversationPresentation();
      if (!target) return;
      void target.presentation.perform(conversationActionOwner, actionId, { expiresAt: Date.now() + 8_000 }).catch((error) => {
        warn("voice", "companion action presentation unavailable", { actionId, error: error instanceof Error ? error.message : String(error) });
      });
    } catch (error) {
      warn("voice", "companion action presentation unavailable", { actionId, error: error instanceof Error ? error.message : String(error) });
    }
  },
  showMessage: (message: string) => {
    try {
      if (!isPetAssistantConversationSwitching()) applyExternalPetSay(message);
    } catch (error) {
      warn("voice", "companion message presentation unavailable", { error: error instanceof Error ? error.message : String(error) });
    }
  },
  isChatExpanded: () => isChatExpandedHook(),
};

export class PetWindowVoicePlayer implements VoiceAssistantPlayer {
  readonly #coordinator = new VoiceAssistantPlaybackCoordinator();
  readonly #mediaPlayer = getSharedVoiceMediaPlayer();
  readonly #speechStarts = new Map<string, { window: NonNullable<ReturnType<typeof getDefaultPetWindowForPlugins>>; started?: () => void }>();
  readonly #unsubscribeStart = subscribePetWindowSpeechStart((event) => {
    const pending = this.#speechStarts.get(event.requestId);
    if (!pending || pending.window !== event.window || event.kind !== "system") return;
    this.#speechStarts.delete(event.requestId);
    pending.started?.();
  });
  readonly #unsubscribe = subscribePetWindowSpeechCompletion((completion) => {
    this.#coordinator.complete({ owner: completion.window, requestId: completion.requestId, kind: completion.kind, outcome: completion.outcome });
  });
  readonly #cancelReasons = new Map<string, "user" | "session">();
  readonly #mediaRequestIds = new Set<string>();
  readonly #systemRequests = new Map<string, AbortController>();
  #disposed = false;

  play(requestId: string, speech: VoiceAssistantSpeech, signal: AbortSignal, onStarted?: () => void): Promise<void> {
    if (this.#disposed) return Promise.reject(new Error("Voice playback owner has been disposed."));
    const startedAt = Date.now();
    const window = getDefaultPetWindowForPlugins();
    if (signal.aborted) {
      info("voice", "playback cancelled", { elapsedMs: Date.now() - startedAt, reason: "session" });
      return Promise.reject(new Error("Voice playback was cancelled."));
    }
    const kind = speech.kind;
    const mediaFields = speech.kind === "audio" ? { mimeType: speech.mimeType, byteCount: speech.bytes.byteLength } : {};
    if (speech.kind === "audio") {
      this.#mediaRequestIds.add(requestId);
      const playback = this.#mediaPlayer.play(requestId, speech.bytes, speech.mimeType, signal, (outcome) => {
        info("voice", "playback started", { ...mediaFields, output: outcome.output, outputReason: outcome.reason ?? null });
        onStarted?.();
      });
      const abort = () => { void this.#mediaPlayer.stop(requestId); };
      signal.addEventListener("abort", abort, { once: true });
      void playback.then(
        () => info("voice", "playback completed", mediaFields),
        () => warn("voice", "playback failed", { ...mediaFields, errorCode: "voice.playback.failed" }),
      ).finally(() => {
        signal.removeEventListener("abort", abort);
        this.#mediaRequestIds.delete(requestId);
      }).catch(() => undefined);
      return playback.then(() => undefined);
    }
    if (!window) {
      warn("voice", "playback failed", { elapsedMs: Date.now() - startedAt, errorCode: "voice.pet_window.missing" });
      return Promise.reject(new Error("No pet window is available for speech."));
    }
    const controller = new AbortController();
    const cancel = () => {
      controller.abort();
      this.#coordinator.stop(requestId);
    };
    this.#systemRequests.set(requestId, controller);
    const abort = () => {
      this.#cancelReasons.set(requestId, "session");
      cancel();
    };
    signal.addEventListener("abort", abort, { once: true });
    const output = acquireVoiceOutput("host", cancel);
    return (async () => {
      let cleanupWindow: (() => void) | undefined;
      try {
        await waitForOutput(output.ready, controller.signal);
        if (!output.isCurrent() || signal.aborted || controller.signal.aborted) {
          throw new Error("Voice playback was cancelled.");
        }
        cleanupWindow = installWindowLossHandlers(window, () => this.#coordinator.failOwner(window));
        this.#speechStarts.set(requestId, {
          window,
          started: () => {
            info("voice", "playback started", mediaFields);
            onStarted?.();
          },
        });
        const playback = this.#coordinator.play(requestId, kind, window, {
          start: () => {
            speakPetWindowTts(window, speech.text, { requestId });
          },
          stop: () => {
            stopPetWindowTts(window, requestId);
          },
        }, getVoicePlaybackTimeoutMs(speech));
        await playback;
        info("voice", "playback completed", { elapsedMs: Date.now() - startedAt, ...mediaFields });
      } catch (error) {
        const reason = this.#cancelReasons.get(requestId);
        if (signal.aborted || controller.signal.aborted || reason) info("voice", "playback cancelled", { elapsedMs: Date.now() - startedAt, reason: reason ?? "session", ...mediaFields });
        else warn("voice", "playback failed", { elapsedMs: Date.now() - startedAt, errorCode: "voice.playback.failed", ...mediaFields });
        throw error;
      } finally {
        signal.removeEventListener("abort", abort);
        cleanupWindow?.();
        this.#speechStarts.delete(requestId);
        this.#cancelReasons.delete(requestId);
        if (this.#systemRequests.get(requestId) === controller) this.#systemRequests.delete(requestId);
        output.release();
      }
    })();
  }

  async stop(requestId: string, reason: "user" | "session" = "session"): Promise<void> {
    this.#cancelReasons.set(requestId, reason);
    this.#systemRequests.get(requestId)?.abort();
    this.#coordinator.stop(requestId);
    await this.#mediaPlayer.stop(requestId);
  }

  async dispose(): Promise<void> {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const controller of this.#systemRequests.values()) controller.abort();
    this.#coordinator.shutdown();
    await Promise.all([...this.#mediaRequestIds].map((requestId) => this.#mediaPlayer.stop(requestId)));
    this.#mediaRequestIds.clear();
    this.#cancelReasons.clear();
    this.#speechStarts.clear();
    this.#unsubscribeStart();
    this.#unsubscribe();
  }
}

async function waitForOutput(ready: Promise<void>, signal: AbortSignal): Promise<void> {
  if (signal.aborted) throw new Error("Voice playback was cancelled.");
  let abort!: () => void;
  const cancelled = new Promise<never>((_resolve, reject) => {
    abort = () => reject(new Error("Voice playback was cancelled."));
    signal.addEventListener("abort", abort, { once: true });
  });
  try {
    await Promise.race([ready, cancelled]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}
