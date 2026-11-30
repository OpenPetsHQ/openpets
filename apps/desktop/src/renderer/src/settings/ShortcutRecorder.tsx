import React, { useState } from "react";

import { useI18n } from "../i18n";
import "./shortcut-recorder.css";
import { acceleratorDisplayParts, acceleratorFromKeyboardEvent, isModifierOnlyKeyEvent } from "../settings-shortcut-state.js";

const isMacPlatform = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

/**
 * Click-to-record shortcut capture. There is deliberately no free-text entry:
 * the button arms recording and the next key combination the canonical
 * validator accepts becomes the accelerator. Bare Escape cancels;
 * modifier-only presses keep waiting.
 */
export function ShortcutRecorder({ accelerator, disabled, clearable, label, onCapture, onClear }: {
  readonly accelerator: string;
  readonly disabled?: boolean;
  readonly clearable?: boolean;
  /** Accessible name, e.g. the setting's title. */
  readonly label?: string;
  readonly onCapture: (accelerator: string) => void;
  readonly onClear?: () => void;
}) {
  const { t } = useI18n();
  const [recording, setRecording] = useState(false);

  function handleKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (!recording) return;
    event.preventDefault();
    event.stopPropagation();
    if (isModifierOnlyKeyEvent(event.nativeEvent)) return;
    const bareEscape = event.code === "Escape"
      && !event.metaKey
      && !event.ctrlKey
      && !event.altKey
      && !event.shiftKey;
    if (bareEscape) {
      setRecording(false);
      return;
    }
    const captured = acceleratorFromKeyboardEvent(event.nativeEvent);
    if (!captured) return;
    setRecording(false);
    onCapture(captured);
  }

  const displayParts = acceleratorDisplayParts(accelerator, isMacPlatform);

  function renderContent(): React.ReactNode {
    if (recording) {
      return <span className="cc-shortcut-hint">{t("settings.shortcut.recording")}</span>;
    }
    if (displayParts.length === 0) {
      return <span className="cc-shortcut-hint">{t("settings.shortcut.record")}</span>;
    }
    return displayParts.map((part, index) => (
      <kbd key={index} className="cc-keycap">{part}</kbd>
    ));
  }

  return (
    <span className="cc-shortcut">
      <button
        type="button"
        className={`cc-shortcut-recorder ${recording ? "armed" : ""}`}
        disabled={disabled}
        aria-pressed={recording}
        aria-label={label}
        onClick={() => setRecording((current) => !current)}
        onKeyDown={handleKeyDown}
        onBlur={() => setRecording(false)}
      >
        {renderContent()}
      </button>
      {clearable && !!accelerator && !recording && (
        <button
          type="button"
          className="cc-icon-button cc-shortcut-clear"
          disabled={disabled}
          onClick={onClear}
          aria-label={t("settings.shortcut.clear")}
          title={t("settings.shortcut.clear")}
        >
          ×
        </button>
      )}
    </span>
  );
}
