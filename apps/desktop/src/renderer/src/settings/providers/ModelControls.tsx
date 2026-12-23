import { useI18n } from "../../i18n.js";
import type { ProviderAdapter } from "./types.js";

export type ModelControlsProps = {
  readonly adapter: ProviderAdapter;
  readonly model: string;
  readonly realtimeModel?: string;
  readonly onModelChange: (model: string) => void;
  readonly onRealtimeModelChange?: (realtimeModel: string) => void;
  readonly disabled?: boolean;
};

export function ModelControls({
  adapter,
  model,
  realtimeModel = "",
  onModelChange,
  onRealtimeModelChange,
  disabled = false,
}: ModelControlsProps) {
  const { t } = useI18n();

  if (adapter === "system-tts") {
    return null;
  }

  if (adapter === "openai-realtime") {
    return (
      <div className="cc-provider-form-grid">
        <div className="cc-provider-field">
          <label htmlFor="modal-provider-model" className="cc-provider-field-label">
            {t("settings.providers.field.textModel")}
          </label>
          <input
            id="modal-provider-model"
            type="text"
            className="cc-input is-mono"
            placeholder={t("settings.providers.field.textModelPlaceholder")}
            value={model}
            maxLength={256}
            disabled={disabled}
            onChange={(event) => onModelChange(event.target.value)}
          />
        </div>

        <div className="cc-provider-field">
          <label htmlFor="modal-provider-realtime-model" className="cc-provider-field-label">
            {t("settings.providers.field.realtimeModel")}
          </label>
          <input
            id="modal-provider-realtime-model"
            type="text"
            className="cc-input is-mono"
            placeholder={t("settings.providers.field.realtimeModelPlaceholder")}
            value={realtimeModel}
            maxLength={256}
            disabled={disabled}
            onChange={(event) => onRealtimeModelChange?.(event.target.value)}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="cc-provider-field">
      <label htmlFor="modal-provider-model" className="cc-provider-field-label">
        {t("settings.providers.modal.field.model")}
      </label>
      <input
        id="modal-provider-model"
        type="text"
        className="cc-input is-mono"
        placeholder={t("settings.providers.modal.field.modelPlaceholder")}
        value={model}
        maxLength={256}
        disabled={disabled}
        onChange={(event) => onModelChange(event.target.value)}
      />
    </div>
  );
}
