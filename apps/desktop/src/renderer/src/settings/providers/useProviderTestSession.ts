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
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const testSessionIdRef = useRef<string | null>(null);
  const transcriptionStartGenerationRef = useRef(0);
  const transcriptionPendingRef = useRef(false);
  const previewActiveRef = useRef(false);
  const previewGenerationRef = useRef(0);
  const systemSpeechActiveRef = useRef(false);
  const wasOpenRef = useRef(isOpen);

  const stopPreview = useCallback(async (): Promise<void> => {
    previewGenerationRef.current += 1;
    const hadNetworkPreview = previewActiveRef.current;
    const hadSystemSpeech = systemSpeechActiveRef.current;
    previewActiveRef.current = false;
    systemSpeechActiveRef.current = false;
    setIsPlayingPreview(false);

    if (hadSystemSpeech && typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore restricted environment cleanup errors.
      }
    }
    if (hadNetworkPreview) {
      await onStopPreview().catch(() => undefined);
    }
  }, [onStopPreview]);

  const stopActiveResources = useCallback(async (): Promise<void> => {
    transcriptionStartGenerationRef.current += 1;
    const sessionId = testSessionIdRef.current;
    const hadTranscription = Boolean(sessionId || transcriptionPendingRef.current);
    testSessionIdRef.current = null;
    transcriptionPendingRef.current = false;

    const tasks: Promise<unknown>[] = [stopPreview()];
    if (hadTranscription) {
      tasks.push(onCancelTranscriptionTest(sessionId ?? undefined).catch(() => undefined));
    }
    await Promise.all(tasks);
  }, [onCancelTranscriptionTest, stopPreview]);

  const clearTestResult = useCallback(() => {
    setTestResult(null);
  }, []);

  useEffect(() => {
    const previouslyOpen = wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (previouslyOpen && !isOpen) {
      setTestStage("idle");
      setTestResult(null);
      setIsPlayingPreview(false);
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
    const utterance = new SpeechSynthesisUtterance(t("settings.providers.modal.test.previewUtterance"));
    if (systemVoice) utterance.voice = systemVoice;
    systemSpeechActiveRef.current = true;
    setIsPlayingPreview(true);
    utterance.onend = () => {
      systemSpeechActiveRef.current = false;
      setIsPlayingPreview(false);
    };
    utterance.onerror = () => {
      systemSpeechActiveRef.current = false;
      setIsPlayingPreview(false);
    };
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
        const previewGeneration = ++previewGenerationRef.current;
        previewActiveRef.current = true;
        setIsPlayingPreview(true);
        setTestResult(t("settings.providers.modal.test.voicePreviewReady"));
        try {
          const playback = await onPlayPreview(result.bytes, result.mimeType);
          if (previewGeneration === previewGenerationRef.current && playback.output !== "selected") {
            setTestResult(
              t("settings.providers.modal.test.voicePreviewFallback", {
                reason: playback.reason ?? t("settings.providers.modal.test.systemDefaultOutput"),
              }),
            );
          }
        } catch (playError: unknown) {
          if (previewGeneration !== previewGenerationRef.current) {
            return;
          }
          throw playError;
        } finally {
          if (previewGeneration === previewGenerationRef.current) {
            previewActiveRef.current = false;
            setIsPlayingPreview(false);
          }
        }
      } else if (result.kind === "system-tts") {
        playSystemVoicePreview(voice);
        setTestResult(t("settings.providers.modal.test.voicePreviewReady"));
      } else {
        setTestResult(result.detail);
      }
    } catch (error: unknown) {
      previewActiveRef.current = false;
      setIsPlayingPreview(false);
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
    isPlayingPreview,
    handleTest,
    stopPreview,
    clearTestResult,
    stopActiveResources,
  };
}
