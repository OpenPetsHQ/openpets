import type { PluginAiGateway } from "./plugin-ai-gateway.js";
import { VoiceListeningService } from "../voice/voice-listening-service.js";
import type { VoiceOperationSnapshot } from "../voice/voice-operation-state.js";
import { getSharedVoiceDeviceService } from "../voice/voice-device-service.js";
import { shutdownSharedVoiceMediaPlayer } from "../voice/voice-media-player.js";
import {
  cancelSharedVoiceOperationReservation,
  getSharedVoiceCaptureService,
  getSharedVoiceMicrophoneArbiter,
  getSharedVoiceOperation,
  getSharedVoicePrivacyIndicator,
  reserveSharedVoiceOperation,
  shutdownSharedVoiceResources,
  subscribeSharedVoiceOperation,
  type SharedVoiceOperationReservation,
} from "../voice/voice-shared-resources.js";

/**
 * Plugin voice (§13.5). TTS uses configured MiniMax speech synthesis when
 * available, with the renderer's OS voice as a fallback. STT is strictly
 * one-shot push-to-talk: a
 * dedicated capture window records a bounded clip in its own session (the only
 * session granted microphone permission), and the clip is transcribed through
 * the user's configured AI provider. Never ambient.
 */

let activeListeningService: VoiceListeningService | null = null;
let activePluginId: string | undefined;
let initializingPluginListen: { readonly pluginId?: string; readonly controller: AbortController; readonly reservation: symbol } | null = null;
let pluginVoiceShutdownPromise: Promise<void> | null = null;

export {
  getSharedVoiceCaptureService,
  getSharedVoiceMicrophoneArbiter,
  getSharedVoicePrivacyIndicator,
  reserveSharedVoiceOperation,
  type SharedVoiceOperationReservation,
};

export function getPluginVoiceOperation(): VoiceOperationSnapshot | null {
  return getSharedVoiceOperation();
}

export function isPluginVoiceActive(pluginId: string): boolean {
  return activePluginId === pluginId || initializingPluginListen?.pluginId === pluginId;
}

export function subscribePluginVoiceOperation(listener: () => void): () => void {
  return subscribeSharedVoiceOperation(listener);
}

export async function pluginVoiceListen(gateway: PluginAiGateway, opts: { timeoutMs: number; pluginId?: string }): Promise<{ text: string }> {
  if (activeListeningService || initializingPluginListen) throw new Error("A voice capture is already in progress.");
  const reservation = reserveSharedVoiceOperation();
  const controller = new AbortController();
  initializingPluginListen = { pluginId: opts.pluginId, controller, reservation: reservation.reservation };
  activePluginId = opts.pluginId;
  try {
    const deviceOperation = await getSharedVoiceDeviceService().snapshotOperation(controller.signal);
    if (controller.signal.aborted) throw new Error("Voice capture was cancelled before microphone acquisition.");
    const transcribe = await gateway.beginTranscriptionOperation();
    if (controller.signal.aborted) throw new Error("Voice capture was cancelled before microphone acquisition.");
    const service = new VoiceListeningService(
      getSharedVoiceCaptureService(),
      (capture, signal) => transcribe(capture.bytes, capture.mimeType, signal),
      { onPhaseChange: (phase) => reservation.setPhase(phase) },
    );
    activeListeningService = service;
    initializingPluginListen = null;
    reservation.begin(() => service.cancel());
    return await service.listenOnce(opts.timeoutMs, undefined, deviceOperation.inputDeviceId);
  } finally {
    if (initializingPluginListen?.reservation === reservation.reservation) initializingPluginListen = null;
    if (activeListeningService) {
      activeListeningService = null;
      activePluginId = undefined;
      reservation.settle();
    } else {
      reservation.release();
      activePluginId = undefined;
    }
  }
}

export async function cancelPluginVoiceListen(pluginId?: string, reason = "Voice capture was cancelled."): Promise<void> {
  if (pluginId && activePluginId !== pluginId) return;
  if (initializingPluginListen) {
    initializingPluginListen.controller.abort(reason);
    return;
  }
  if (!activeListeningService) return;
  await activeListeningService.cancel(reason).catch(() => undefined);
}

export function shutdownPluginVoice(): Promise<void> {
  if (pluginVoiceShutdownPromise) return pluginVoiceShutdownPromise;
  pluginVoiceShutdownPromise = (async () => {
    initializingPluginListen?.controller.abort("OpenPets is shutting down.");
    cancelSharedVoiceOperationReservation();
    if (activeListeningService) await activeListeningService.shutdown().catch(() => undefined);
    await shutdownSharedVoiceResources();
    await shutdownSharedVoiceMediaPlayer();
    activeListeningService = null;
    activePluginId = undefined;
  })();
  return pluginVoiceShutdownPromise;
}
