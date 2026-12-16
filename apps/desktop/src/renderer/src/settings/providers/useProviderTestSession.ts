import { useCallback, useEffect, useRef, useState } from "react";

import type {
  ProviderAdapter,
  ProviderConfigurationSaveInput,
  ProviderConfigurationTestResult,
} from "./types.js";

export type ProviderTestStage = "idle" | "recording" | "testing";

/**
 * Owns connection/recording/voice-preview test state for ProviderModal.
 * Only cancels transcription or stops preview playback when a session/preview
 * was actually started, preventing spurious IPC calls on initial mount.
 */
export function useProviderTestSession({
  isOpen,
  adapter,
  voice,
  buildConfigurationInput,
  onTest,
  onBeginTranscriptionTest,
  onFinishTranscriptionTest,
  onCancelTranscriptionTest,
  onPlayPreview,
  onStopPreview,
  onFormError,
  t,
}: {
  readonly isOpen: boolean;
  readonly adapter: ProviderAdapter;
  readonly voice: string;
  readonly buildConfigurationInput: (shouldActivateRoles: boolean) => ProviderConfigurationSaveInput | null;
  readonly onTest: (params: ProviderConfigurationSaveInput) => Promise<ProviderConfigurationTestResult>;
  readonly onBeginTranscriptionTest: (params: ProviderConfigurationSaveInput) => Promise<{ readonly sessionId: string }>;
  readonly onFinishTranscriptionTest: (sessionId: string) => Promise<ProviderConfigurationTestResult>;
  readonly onCancelTranscriptionTest: (sessionId?: string) => Promise<void>;
  readonly onPlayPreview: (
    bytes: Uint8Array,
    mimeType: string,
  ) => Promise<{ readonly output: "selected" | "system-default"; readonly reason?: string }>;
  readonly onStopPreview: () => Promise<void>;
  readonly onFormError: (message: string | null) => void;
  readonly t: (key: string, vars?: Record<string, string | number>) => string;
}) {
  const [testStage, setTestStage] = useState<ProviderTestStage>("idle");
  const [testResult, setTestResult] = useState<string | null>(null);
  const testSessionIdRef = useRef<string | null>(null);
  const transcriptionStartGenerationRef = useRef(0);
  const transcriptionPendingRef = useRef(false);
  const previewActiveRef = useRef(false);
  const wasOpenRef = useRef(isOpen);

  const stopActiveResources = useCallback(async (): Promise<void> => {
    transcriptionStartGenerationRef.current += 1;
    const sessionId = testSessionIdRef.current;
    const hadTranscription = Boolean(sessionId || transcriptionPendingRef.current);
    const hadPreview = previewActiveRef.current;
    testSessionIdRef.current = null;
    transcriptionPendingRef.current = false;
    previewActiveRef.current = false;

    const tasks: Promise<unknown>[] = [];
    if (hadTranscription) {
      tasks.push(onCancelTranscriptionTest(sessionId ?? undefined).catch(() => undefined));
    }
    if (hadPreview) {
      tasks.push(onStopPreview().catch(() => undefined));
    }
    if (tasks.length > 0) {
      await Promise.all(tasks);
    }
  }, [onCancelTranscriptionTest, onStopPreview]);

  useEffect(() => {
    const previouslyOpen = wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (previouslyOpen && !isOpen) {
      setTestStage("idle");
      setTestResult(null);
      void stopActiveResources();
    }
  }, [isOpen, stopActiveResources]);

  useEffect(() => () => {
    void stopActiveResources();
  }, [stopActiveResources]);

  const playSystemVoicePreview = useCallback((selectedVoice: string) => {
    const voiceName = selectedVoice.trim();
    const systemVoice = voiceName
      ? speechSynthesis.getVoices().find((candidate) => candidate.name === voiceName)
      : undefined;
    if (voiceName && !systemVoice) {
      throw new Error(t("settings.providers.modal.test.systemVoiceUnavailable"));
    }
    const utterance = new SpeechSynthesisUtterance("This is your OpenPets voice preview.");
    if (systemVoice) utterance.voice = systemVoice;
    speechSynthesis.cancel();
    speechSynthesis.speak(utterance);
  }, [t]);

  const runProviderTest = useCallback(async (input: ProviderConfigurationSaveInput) => {
    setTestStage("testing");
    onFormError(null);
    setTestResult(null);
    try {
      const result = await onTest(input);
      if (result.kind === "tts") {
        previewActiveRef.current = true;
        const playback = await onPlayPreview(result.bytes, result.mimeType);
        setTestResult(
          playback.output === "selected"
            ? t("settings.providers.modal.test.voicePreviewReady")
            : `${t("settings.providers.modal.test.voicePreviewReady")} Output fallback: ${playback.reason ?? "system default"}.`,
        );
      } else if (result.kind === "system-tts") {
        playSystemVoicePreview(voice);
        setTestResult(t("settings.providers.modal.test.voicePreviewReady"));
      } else {
        setTestResult(result.detail);
      }
    } catch (error: unknown) {
      onFormError(error instanceof Error ? error.message : t("settings.providers.modal.test.failed"));
    } finally {
      setTestStage("idle");
    }
  }, [onFormError, onPlayPreview, onTest, playSystemVoicePreview, t, voice]);

  const startTranscriptionTest = useCallback(async (input: ProviderConfigurationSaveInput) => {
    const generation = ++transcriptionStartGenerationRef.current;
    transcriptionPendingRef.current = true;
    try {
      const { sessionId } = await onBeginTranscriptionTest(input);
      transcriptionPendingRef.current = false;
      if (generation !== transcriptionStartGenerationRef.current || !isOpen) {
        await onCancelTranscriptionTest(sessionId).catch(() => undefined);
        return;
      }
      testSessionIdRef.current = sessionId;
      setTestStage("recording");
      setTestResult(t("settings.providers.modal.test.recording"));
    } catch (error: unknown) {
      transcriptionPendingRef.current = false;
      onFormError(error instanceof Error ? error.message : t("settings.providers.modal.test.recordingUnavailable"));
    }
  }, [isOpen, onBeginTranscriptionTest, onCancelTranscriptionTest, onFormError, t]);

  const handleTest = useCallback(() => {
    if (testStage === "recording") {
      const sessionId = testSessionIdRef.current;
      if (!sessionId) return;
      testSessionIdRef.current = null;
      setTestStage("testing");
      void onFinishTranscriptionTest(sessionId).then((result) => {
        setTestResult(result.kind === "stt" ? result.detail : t("settings.providers.modal.test.failed"));
      }).catch((error: unknown) => {
        onFormError(error instanceof Error ? error.message : t("settings.providers.modal.test.failed"));
      }).finally(() => setTestStage("idle"));
      return;
    }
    const input = buildConfigurationInput(false);
    if (!input) return;
    if (adapter === "openai-compatible-transcription" || adapter === "elevenlabs-transcription") {
      void startTranscriptionTest(input);
      return;
    }
    void runProviderTest(input);
  }, [adapter, buildConfigurationInput, onFinishTranscriptionTest, onFormError, runProviderTest, startTranscriptionTest, t, testStage]);

  return {
    testStage,
    testResult,
    handleTest,
    stopActiveResources,
  };
}
