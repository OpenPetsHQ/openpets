import { useEffect, useId, useState } from "react";
import { useI18n } from "../i18n.js";
import type { PathFieldProps } from "./types.js";

/** A command path with its own Save, so a half-typed path is never applied. */
export function PathField({ label, value, placeholder, onSave, disabled }: PathFieldProps) {
  const { t } = useI18n();
  const inputId = useId();
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  return (
    <div className="cc-path-field">
      <label htmlFor={inputId}>{label}</label>
      <div className="cc-path-field-row">
        <input
          id={inputId}
          className="cc-input"
          value={draft}
          spellCheck={false}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={placeholder}
          disabled={disabled}
        />
        <button
          type="button"
          className="btn btn-secondary btn-compact"
          disabled={disabled || draft === value}
          onClick={() => onSave(draft)}
        >
          <span className="btn-text">{t("common.save")}</span>
        </button>
      </div>
    </div>
  );
}
