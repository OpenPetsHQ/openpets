import React, { useEffect, useId, useState } from "react";

import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import type { PathFieldProps } from "./types.js";

/** A command path with its own Save form, so a half-typed path is never applied. */
export function PathField({ label, value, placeholder, onSave, disabled }: PathFieldProps) {
  const { t } = useI18n();
  const inputId = useId();
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (disabled || draft === value) return;
    onSave(draft);
  }

  return (
    <form className="cc-path-field" onSubmit={handleSubmit}>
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
        <Button variant="secondary" size="compact" type="submit" disabled={disabled || draft === value}>
          {t("common.save")}
        </Button>
      </div>
    </form>
  );
}
