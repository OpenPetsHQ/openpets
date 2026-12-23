import { useEffect, useState } from "react";
import { useI18n } from "../../i18n.js";
import { Select } from "../../shell/page-kit.js";
import {
  getCuratedVoicesForAdapter,
  getVoiceFieldLabelKey,
  getVoiceHintKey,
  getVoicePlaceholderKey,
  isKnownCuratedVoice,
  isTtsAdapter,
} from "./voice-options.js";
import type { ProviderAdapter } from "./types.js";

/** Installed voices keyed by name; a name is the saved value, so duplicates collapse to the first. */
function uniqueSystemVoiceNames(voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  const seen = new Set<string>();
  return voices.filter((voice) => {
    if (seen.has(voice.name)) return false;
    seen.add(voice.name);
    return true;
  });
}

export type VoiceControlProps = {
  readonly adapter: ProviderAdapter;
  readonly voice: string;
  readonly onChange: (voice: string) => void;
  readonly disabled?: boolean;
};

export function VoiceControl({
  adapter,
  voice,
  onChange,
  disabled = false,
}: VoiceControlProps) {
  const { t } = useI18n();

  const isSystem = adapter === "system-tts";
  const [systemVoices, setSystemVoices] = useState<readonly SpeechSynthesisVoice[]>([]);
  const [isCustomSystemMode, setIsCustomSystemMode] = useState(false);

  // Populate system voices from window.speechSynthesis and handle voiceschanged
  useEffect(() => {
    if (!isSystem || typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }

    const loadVoices = () => {
      try {
        const voices = window.speechSynthesis.getVoices();
        if (Array.isArray(voices) && voices.length > 0) {
          const sorted = [...voices].sort((a, b) => {
            const nameCompare = a.name.localeCompare(b.name);
            if (nameCompare !== 0) return nameCompare;
            return a.lang.localeCompare(b.lang);
          });
          setSystemVoices(sorted);
        }
      } catch {
        // Fallback gracefully if speechSynthesis fails in restricted environments
      }
    };

    loadVoices();

    window.speechSynthesis.addEventListener("voiceschanged", loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", loadVoices);
    };
  }, [isSystem]);

  if (!isTtsAdapter(adapter)) {
    return null;
  }

  // System TTS UI
  if (isSystem) {
    const isKnownSystemVoice = systemVoices.some(
      (candidate) => candidate.name === voice,
    );
    const showCustomInput =
      isCustomSystemMode || (voice.trim().length > 0 && !isKnownSystemVoice);

    const selectValue = showCustomInput
      ? "__custom__"
      : voice.trim().length > 0
        ? voice
        : "";

    const handleSystemSelectChange = (nextValue: string) => {
      if (nextValue === "__custom__") {
        setIsCustomSystemMode(true);
      } else {
        setIsCustomSystemMode(false);
        onChange(nextValue);
      }
    };

    return (
      <div className="cc-provider-voice-block">
        <div className="cc-provider-field">
          <span className="cc-provider-field-label">
            {t("settings.providers.field.voice")}
          </span>
          <Select
            label={t("settings.providers.field.voice")}
            value={selectValue}
            disabled={disabled}
            options={[
              { value: "", label: t("settings.providers.field.voiceSystemDefault") },
              ...uniqueSystemVoiceNames(systemVoices).map((sysVoice) => ({
                value: sysVoice.name,
                label: `${sysVoice.name} (${sysVoice.lang})`,
              })),
              { value: "__custom__", label: t("settings.providers.field.voiceCustomSystem") },
            ]}
            onChange={handleSystemSelectChange}
          />
        </div>

        {showCustomInput && (
          <div className="cc-provider-field">
            <label htmlFor="modal-provider-custom-system-voice" className="cc-provider-field-label">
              {t("settings.providers.field.voiceCustomSystemLabel")}
            </label>
            <input
              id="modal-provider-custom-system-voice"
              type="text"
              className="cc-input is-mono"
              placeholder={t("settings.providers.field.voiceCustomSystemPlaceholder")}
              value={voice}
              disabled={disabled}
              maxLength={128}
              onChange={(event) => onChange(event.target.value)}
            />
          </div>
        )}

        <p className="cc-provider-field-hint">
          {t("settings.providers.field.voiceSystemHint")}
        </p>
      </div>
    );
  }

  // Network TTS UI (ElevenLabs, MiniMax, OpenAI-compatible speech)
  const curatedVoices = getCuratedVoicesForAdapter(adapter);
  const isCurated = isKnownCuratedVoice(adapter, voice);
  const fieldLabelKey = getVoiceFieldLabelKey(adapter);
  const placeholderKey = getVoicePlaceholderKey(adapter);
  const hintKey = getVoiceHintKey(adapter);

  const handlePresetChange = (nextPresetValue: string) => {
    if (nextPresetValue !== "__custom__" && nextPresetValue.trim().length > 0) {
      onChange(nextPresetValue);
    }
  };

  return (
    <div className="cc-provider-voice-block">
      <div className="cc-provider-form-grid">
        <div className="cc-provider-field">
          <span className="cc-provider-field-label">
            {t("settings.providers.field.voicePresets")}
          </span>
          <Select
            label={t("settings.providers.field.voicePresets")}
            value={isCurated ? voice : "__custom__"}
            disabled={disabled}
            options={[
              {
                value: "__custom__",
                label: isCurated
                  ? t("settings.providers.field.voicePresetCustomOption")
                  : t("settings.providers.field.voicePresetCustomActive"),
              },
              ...curatedVoices.map((curatedVoice) => ({
                value: curatedVoice.id,
                label: curatedVoice.description ? `${curatedVoice.label} (${curatedVoice.description})` : curatedVoice.label,
              })),
            ]}
            onChange={handlePresetChange}
          />
        </div>

        <div className="cc-provider-field">
          <label htmlFor="modal-provider-voice" className="cc-provider-field-label">
            {t(fieldLabelKey)}
          </label>
          <input
            id="modal-provider-voice"
            type="text"
            className="cc-input is-mono"
            placeholder={t(placeholderKey)}
            value={voice}
            disabled={disabled}
            maxLength={128}
            onChange={(event) => onChange(event.target.value)}
          />
        </div>
      </div>

      <p className="cc-provider-field-hint">
        {t(hintKey)}
      </p>
    </div>
  );
}
