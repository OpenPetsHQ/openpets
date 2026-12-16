import { createElectronVoiceCaptureFactory } from "./voice-capture-electron.js";
import type { VoiceCaptureService } from "./voice-capture.js";
import type { VoiceMicrophoneArbiter } from "./voice-microphone-arbiter.js";
import { VoiceOperationState, type VoiceOperationPhase, type VoiceOperationSnapshot } from "./voice-operation-state.js";
import { createElectronVoicePrivacyIndicator } from "./voice-privacy-indicator-electron.js";
import type { VoicePrivacyIndicator } from "./voice-privacy-indicator.js";
import { VoiceResourceOwner } from "./voice-resource-owner.js";

const voiceResources = new VoiceResourceOwner({
  captureFactory: createElectronVoiceCaptureFactory(),
  privacyIndicator: createElectronVoicePrivacyIndicator(),
});
const voiceOperationState = new VoiceOperationState();

export type SharedVoiceOperationReservation = {
  readonly reservation: symbol;
  begin(cancel: () => Promise<void>): void;
  setPhase(phase: VoiceOperationPhase): void;
  settle(): void;
  release(): void;
};

/** Shared host-owned microphone arbiter used across voice lanes. */
export function getSharedVoiceMicrophoneArbiter(): VoiceMicrophoneArbiter {
  return voiceResources.microphoneArbiter;
}

/** Shared host-owned voice capture service singleton. */
export function getSharedVoiceCaptureService(): VoiceCaptureService {
  return voiceResources.capture();
}

/** Shared host-owned voice privacy indicator singleton. */
export function getSharedVoicePrivacyIndicator(): VoicePrivacyIndicator {
  return voiceResources.privacyIndicator;
}

export function getSharedVoiceOperation(): VoiceOperationSnapshot | null {
  return voiceOperationState.snapshot();
}

export function subscribeSharedVoiceOperation(listener: () => void): () => void {
  return voiceOperationState.subscribe(listener);
}

export function reserveSharedVoiceOperation(): SharedVoiceOperationReservation {
  const reservation = voiceOperationState.reserve();
  let released = false;
  return {
    reservation,
    begin: (cancel) => voiceOperationState.begin(cancel, reservation),
    setPhase: (phase) => voiceOperationState.setPhase(phase),
    settle: () => voiceOperationState.settle(),
    release: () => {
      if (released) return;
      released = true;
      voiceOperationState.releaseReservation(reservation);
    },
  };
}

export function cancelSharedVoiceOperationReservation(): void {
  voiceOperationState.cancelReservation();
}

export function shutdownSharedVoiceResources(): Promise<void> {
  return voiceResources.shutdown();
}
