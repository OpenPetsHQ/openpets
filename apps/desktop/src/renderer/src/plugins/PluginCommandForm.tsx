import React from "react";

import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { ConfigFieldEditor, commandFieldToConfigField } from "./PluginConfigFields.js";

/** Parameterized plugin command form rendered inline on PluginDetailPage Overview. */
export function PluginCommandForm({
  pluginId,
  title,
  submitLabel,
  fields,
  draft,
  busy,
  onChange,
  onSubmit,
  onCancel,
}: {
  readonly pluginId: string;
  readonly title: string;
  readonly submitLabel: string;
  readonly fields: ReadonlyArray<{ readonly id: string; readonly field: ReturnType<typeof commandFieldToConfigField> }>;
  readonly draft: Record<string, unknown>;
  readonly busy: boolean;
  readonly onChange: (fieldId: string, value: unknown) => void;
  readonly onSubmit: (draft: Record<string, unknown>) => void;
  readonly onCancel: () => void;
}): React.ReactElement {
  const { t } = useI18n();
  return (
    <div className="cc-plugin-command-form">
      <strong>{title}</strong>
      <div className="cc-plugin-form">
        {fields.map(({ id, field }) => (
          <ConfigFieldEditor
            key={id}
            pluginId={pluginId}
            fieldKey={id}
            field={field}
            value={draft[id]}
            onChange={(value) => onChange(id, value)}
          />
        ))}
      </div>
      <div className="cc-actions">
        <Button variant="primary" size="compact" disabled={busy} onClick={() => onSubmit(draft)}>
          {submitLabel}
        </Button>
        <Button variant="secondary" size="compact" disabled={busy} onClick={onCancel}>
          {t("common.cancel")}
        </Button>
      </div>
    </div>
  );
}
