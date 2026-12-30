import React, { useState } from "react";
import { IconX } from "@tabler/icons-react";

import { useI18n } from "../i18n";
import { acceleratorDisplayParts, acceleratorFromKeyboardEvent, isModifierOnlyKeyEvent } from "../settings-shortcut-state.js";
import "./shortcut-recorder.css";

const isMacPlatform = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

/** A saved shortcut as the keycaps of this computer. */
export function ShortcutKeys({ accelerator }: { readonly accelerator: string }) {
  const parts = acceleratorDisplayParts(accelerator, isMacPlatform);
  return parts.map((part, index) => (
    <kbd key={index} className="cc-keycap">{part}</kbd>
  ));
}

/**
 * Click-to-record shortcut capture. Bare Escape cancels; modifier-only presses
 * keep waiting; invalid non-modifier keys show an inline hint.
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
  const [invalidCombo, setInvalidCombo] = useState(false);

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
      setInvalidCombo(false);
      return;
    }
    const captured = acceleratorFromKeyboardEvent(event.nativeEvent);
    if (!captured) {
      setInvalidCombo(true);
      return;
    }
    setInvalidCombo(false);
    setRecording(false);
    onCapture(captured);
  }

  function renderContent(): React.ReactNode {
    if (recording) {
      return (
        <span className="cc-shortcut-hint">
          {invalidCombo ? t("settings.shortcut.invalidCombo") : t("settings.shortcut.recording")}
        </span>
      );
    }
    if (!accelerator) {
      return <span className="cc-shortcut-hint">{t("settings.shortcut.record")}</span>;
    }
    return <ShortcutKeys accelerator={accelerator} />;
  }

  return (
    <span className="cc-shortcut">
      <button
        type="button"
        className={`cc-shortcut-recorder ${recording ? "armed" : ""} ${invalidCombo ? "is-invalid" : ""}`}
        disabled={disabled}
        aria-pressed={recording}
        aria-label={label}
        onClick={() => {
          setRecording((current) => !current);
          setInvalidCombo(false);
        }}
        onKeyDown={handleKeyDown}
        onBlur={() => {
          setRecording(false);
          setInvalidCombo(false);
        }}
      >
        {renderContent()}
      </button>
      {clearable && Boolean(accelerator) && !recording && (
        <button
          type="button"
          className="cc-icon-button cc-shortcut-clear"
          disabled={disabled}
          onClick={onClear}
          aria-label={t("settings.shortcut.clear")}
          title={t("settings.shortcut.clear")}
        >
          <IconX size={14} aria-hidden="true" />
        </button>
      )}
    </span>
  );
}
