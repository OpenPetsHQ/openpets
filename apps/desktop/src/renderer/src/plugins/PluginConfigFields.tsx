import React, { useEffect, useRef, useState } from "react";
import { IconPlus, IconTrash } from "@tabler/icons-react";

import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n";
import { ChoiceControl, Select, Switch } from "../shell/page-kit.js";
import type {
  PluginCommandForm,
  PluginCommandFormField,
  PluginConfig,
  PluginConfigField,
  PluginConfigSchema,
  SafePluginRecord,
} from "./plugin-types.js";

/**
 * Editors for plugin configuration and command-form fields. Values are drafts:
 * the plugin page saves them through the plugin service.
 */

export function initialConfigValue(field: PluginConfigField): unknown {
  if (field.default !== undefined) return field.default;
  if (field.type === "boolean") return false;
  if (field.type === "number") return field.min ?? 0;
  if (field.type === "multiSelect" || field.type === "list") return [];
  return "";
}

export function commandFieldToConfigField(field: PluginCommandFormField): PluginConfigField {
  return {
    type: field.type,
    label: field.label,
    default: field.default,
    options: field.options,
    min: field.min,
    max: field.max,
    maxLength: field.maxLength,
  };
}

export function materializeCommandDraft(form: PluginCommandForm | undefined, values: Record<string, unknown> | undefined): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  for (const field of form?.fields ?? []) {
    next[field.id] = values?.[field.id] ?? initialConfigValue(commandFieldToConfigField(field));
  }
  return next;
}

function materializeListItemDefaults(schema: PluginConfigSchema, value: Record<string, unknown> = {}): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(schema)) {
    next[key] = materializeConfigValue(field, value[key]);
  }
  return next;
}

function listItems(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Record<string, unknown> => item !== null && typeof item === "object" && !Array.isArray(item));
}

function materializeConfigValue(field: PluginConfigField, value: unknown): unknown {
  if (field.type === "list" && field.itemSchema) {
    return listItems(value).map((item) => materializeListItemDefaults(field.itemSchema ?? {}, item));
  }
  return value ?? initialConfigValue(field);
}

export function materializeConfigDraft(schema: PluginConfigSchema | undefined, config: PluginConfig | undefined): PluginConfig {
  const next: PluginConfig = {};
  for (const [key, field] of Object.entries(schema ?? {})) {
    next[key] = materializeConfigValue(field, config?.[key]);
  }
  return next;
}

function nextRovingIndex(key: string, currentIndex: number, totalCount: number): number {
  if (key === "ArrowRight" || key === "ArrowDown") return (currentIndex + 1) % totalCount;
  if (key === "ArrowLeft" || key === "ArrowUp") return (currentIndex - 1 + totalCount) % totalCount;
  if (key === "Home") return 0;
  if (key === "End") return totalCount - 1;
  return currentIndex;
}

type FieldProps = {
  readonly pluginId?: string;
  readonly fieldKey: string;
  readonly field: PluginConfigField;
  readonly value: unknown;
  readonly onChange: (value: unknown) => void;
  readonly onPickSound?: (pluginId: string) => Promise<void>;
  readonly spritePreviews?: SafePluginRecord["spritePreviews"];
  /** Distinguishes input ids when the same field repeats inside list items. */
  readonly idScope?: string;
};

function FieldLabel({ label, description, htmlFor }: {
  readonly label: string;
  readonly description?: string;
  readonly htmlFor?: string;
}) {
  return (
    <span className="cc-field-label">
      {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <strong>{label}</strong>}
      {description && <small>{description}</small>}
    </span>
  );
}

export function ConfigFieldEditor(props: FieldProps) {
  const { field } = props;
  if (field.type === "boolean") return <BooleanField {...props} />;
  if (field.type === "list" && field.itemSchema) return <ListField {...props} />;
  if (field.type === "sound") return <SoundField {...props} />;
  if (field.type === "select" && field.presentation === "sprite-grid") return <SpriteGridField {...props} />;
  if (field.type === "select") return <SelectField {...props} />;
  if (field.type === "multiSelect") return <MultiSelectField {...props} />;
  return <InputField {...props} />;
}

function BooleanField({ fieldKey, field, value, onChange }: FieldProps) {
  const label = field.label || fieldKey;
  return (
    <div className="cc-field cc-field-inline">
      <FieldLabel label={label} description={field.description} />
      <Switch checked={Boolean(value)} label={label} onChange={onChange} />
    </div>
  );
}

function textOf(field: PluginConfigField, value: unknown): string {
  if (typeof value === "string") return value;
  return typeof field.default === "string" ? field.default : "";
}

function SelectField({ fieldKey, field, value, onChange }: FieldProps) {
  const label = field.label || fieldKey;
  const options = (field.options ?? []).map((option) => ({ value: option.value, label: option.label || option.value }));
  const current = textOf(field, value);
  return (
    <div className="cc-field cc-field-inline">
      <FieldLabel label={label} description={field.description} />
      {current ? (
        <ChoiceControl label={label} options={options} value={current} onChange={onChange} />
      ) : (
        <Select label={label} options={options} value={null} onChange={onChange} />
      )}
    </div>
  );
}

function MultiSelectField({ fieldKey, field, value, onChange }: FieldProps) {
  const label = field.label || fieldKey;
  const selectedValues = Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

  function toggle(optionValue: string) {
    const selected = selectedValues.includes(optionValue);
    onChange(selected ? selectedValues.filter((item) => item !== optionValue) : [...selectedValues, optionValue]);
  }

  return (
    <div className="cc-field">
      <FieldLabel label={label} description={field.description} />
      <div className="cc-chip-row" role="group" aria-label={label}>
        {(field.options ?? []).map((option) => {
          const selected = selectedValues.includes(option.value);
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              className={`cc-chip ${selected ? "active" : ""}`}
              onClick={() => toggle(option.value)}
            >
              {option.label || option.value}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function inputTypeFor(field: PluginConfigField): string {
  switch (field.type) {
    case "number":
      return "number";
    case "time":
      return "time";
    case "date":
      return "date";
    case "secret":
      return "password";
    default:
      return "text";
  }
}

function InputField({ pluginId, fieldKey, field, value, onChange, idScope }: FieldProps) {
  const label = field.label || fieldKey;
  const inputId = `plugin-field-${pluginId ?? "form"}-${idScope ?? ""}${fieldKey}`;
  const textValue = textOf(field, value);

  if (field.type === "textarea") {
    return (
      <div className="cc-field">
        <FieldLabel label={label} description={field.description} htmlFor={inputId} />
        <textarea
          id={inputId}
          className="cc-input cc-textarea"
          rows={3}
          value={textValue}
          maxLength={field.maxLength}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
    );
  }

  const isNumber = field.type === "number";
  const [numberDraft, setNumberDraft] = useState<string>(() => (
    typeof value === "number" && Number.isFinite(value) ? String(value) : ""
  ));
  useEffect(() => {
    if (!isNumber) return;
    if (typeof value === "number" && Number.isFinite(value)) {
      setNumberDraft((current) => (current !== "" && Number(current) === value ? current : String(value)));
    }
  }, [isNumber, value]);

  const displayValue = isNumber ? numberDraft : textValue;
  const compact = isNumber || field.type === "time" || field.type === "date";

  return (
    <div className={`cc-field ${compact ? "cc-field-inline" : ""}`}>
      <FieldLabel label={label} description={field.description} htmlFor={inputId} />
      <input
        id={inputId}
        className={`cc-input ${compact ? "cc-input-compact" : ""}`}
        type={inputTypeFor(field)}
        autoComplete={field.type === "secret" ? "off" : undefined}
        value={displayValue}
        min={field.min}
        max={field.max}
        step={field.step}
        maxLength={field.maxLength}
        onChange={(event) => {
          const raw = event.target.value;
          if (!isNumber) {
            onChange(raw);
            return;
          }
          setNumberDraft(raw);
          if (raw.trim() === "") return;
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) {
            onChange(parsed);
          }
        }}
        onBlur={() => {
          if (!isNumber) return;
          if (numberDraft.trim() === "") {
            const fallback = typeof field.default === "number" ? field.default : (field.min ?? 0);
            setNumberDraft(String(fallback));
            onChange(fallback);
          }
        }}
      />
    </div>
  );
}

function SoundField({ pluginId, fieldKey, field, value, onChange, onPickSound }: FieldProps) {
  const { t } = useI18n();
  const label = field.label || fieldKey;
  let soundLabel = t("plugins.config.defaultSound");
  if (typeof value === "string" && value) {
    soundLabel = value;
  } else if (value && typeof value === "object" && "name" in value && typeof value.name === "string") {
    soundLabel = value.name;
  }

  return (
    <div className="cc-field">
      <FieldLabel label={label} description={field.description} />
      <div className="cc-sound-field">
        <span className="cc-sound-name" aria-live="polite">{soundLabel}</span>
        <Button
          variant="secondary"
          size="compact"
          disabled={!pluginId || !onPickSound}
          onClick={() => {
            if (pluginId) void onPickSound?.(pluginId);
          }}
        >
          {t("plugins.config.browseSound")}
        </Button>
        <Button variant="secondary" size="compact" onClick={() => onChange("alert")}>{t("plugins.config.useDefaultSound")}</Button>
        <Button variant="secondary" size="compact" onClick={() => onChange("")}>{t("plugins.config.clearSound")}</Button>
      </div>
    </div>
  );
}

/** A reminder-like list item gets a readable title from its schedule fields. */
function listItemTitle(item: Record<string, unknown>, index: number, isReminders: boolean, t: (key: string, vars?: Record<string, string | number>) => string): string {
  if (!isReminders) return t("plugins.config.item", { index: index + 1 });
  const id = String(item.id || "").trim();
  const name = id || t("plugins.config.reminder");
  if (item.scheduleType === "daily") {
    return t("plugins.config.dailyAt", { id: name, time: String(item.time || "09:00") });
  }
  if (item.scheduleType === "interval") {
    return t("plugins.config.everyMin", { id: name, mins: Number(item.intervalMinutes) || 60 });
  }
  return id || t("plugins.config.item", { index: index + 1 });
}

const reminderGroups: ReadonlyArray<{ readonly titleKey: string; readonly keys: readonly string[] }> = [
  { titleKey: "plugins.config.group.identity", keys: ["id", "enabled", "reaction"] },
  { titleKey: "plugins.config.group.message", keys: ["message"] },
  { titleKey: "plugins.config.group.schedule", keys: ["scheduleType", "time", "days", "intervalMinutes"] },
];

function ListField({ pluginId, fieldKey, field, value, onChange, spritePreviews, idScope }: FieldProps) {
  const { t } = useI18n();
  const label = field.label || fieldKey;
  const items = listItems(value);
  const keysRef = useRef<string[]>([]);
  const keySeqRef = useRef(0);
  if (keysRef.current.length > items.length) {
    keysRef.current = keysRef.current.slice(0, items.length);
  }
  while (keysRef.current.length < items.length) {
    keysRef.current.push(`item-${++keySeqRef.current}`);
  }
  const itemKeys = keysRef.current;
  const maxed = typeof field.maxItems === "number" && items.length >= field.maxItems;
  const isReminders = fieldKey === "reminders" || (pluginId === "openpets.break-buddy" && fieldKey === "breaks");
  const schemaEntries = Object.entries(field.itemSchema ?? {});
  const groupedKeys = new Set(reminderGroups.flatMap((group) => group.keys));

  function updateItem(index: number, childKey: string, nextValue: unknown) {
    onChange(items.map((existing, itemIndex) => (
      itemIndex === index ? { ...existing, [childKey]: nextValue } : existing
    )));
  }

  function removeItem(index: number) {
    keysRef.current = keysRef.current.filter((_, itemIndex) => itemIndex !== index);
    onChange(items.filter((_, itemIndex) => itemIndex !== index));
  }

  function addItem() {
    keysRef.current = [...keysRef.current, `item-${++keySeqRef.current}`];
    onChange([...items, materializeListItemDefaults(field.itemSchema ?? {})]);
  }

  function renderChild(item: Record<string, unknown>, index: number, [childKey, childField]: [string, PluginConfigField]) {
    if (isReminders && item.scheduleType === "daily" && childKey === "intervalMinutes") return null;
    if (isReminders && item.scheduleType === "interval" && (childKey === "time" || childKey === "days")) return null;
    return (
      <ConfigFieldEditor
        key={childKey}
        pluginId={pluginId}
        fieldKey={childKey}
        idScope={`${idScope ?? ""}${fieldKey}-${itemKeys[index]}-`}
        field={childField}
        value={item[childKey] ?? initialConfigValue(childField)}
        onChange={(nextValue) => updateItem(index, childKey, nextValue)}
        spritePreviews={spritePreviews}
      />
    );
  }

  return (
    <div className="cc-field">
      <FieldLabel label={label} description={field.description} />
      <div className="cc-list-editor">
        {items.map((item, index) => (
          <div className="cc-list-item" key={itemKeys[index]}>
            <div className="cc-list-item-head">
              <strong>{listItemTitle(item, index, isReminders, t)}</strong>
              <span className="cc-spacer" />
              <button
                type="button"
                className="cc-icon-button"
                aria-label={isReminders ? t("plugins.config.removeReminder") : t("plugins.config.remove")}
                title={isReminders ? t("plugins.config.removeReminder") : t("plugins.config.remove")}
                onClick={() => removeItem(index)}
              >
                <IconTrash />
              </button>
            </div>
            {isReminders ? (
              <>
                {reminderGroups.map((group) => {
                  const entries = schemaEntries.filter(([key]) => group.keys.includes(key));
                  if (entries.length === 0) return null;
                  return (
                    <div className="cc-list-item-group" key={group.titleKey}>
                      <span className="cc-list-item-group-title">{t(group.titleKey)}</span>
                      {entries.map((entry) => renderChild(item, index, entry))}
                    </div>
                  );
                })}
                {schemaEntries.filter(([key]) => !groupedKeys.has(key)).map((entry) => renderChild(item, index, entry))}
              </>
            ) : (
              schemaEntries.map((entry) => renderChild(item, index, entry))
            )}
          </div>
        ))}
        <div>
          <Button
            variant="secondary"
            size="compact"
            icon={<IconPlus />}
            disabled={maxed}
            onClick={addItem}
          >
            {isReminders ? t("plugins.config.addReminder") : t("plugins.config.addItem")}
          </Button>
        </div>
      </div>
    </div>
  );
}

function SpriteGridField({ fieldKey, field, value, onChange, spritePreviews }: FieldProps) {
  const label = field.label || fieldKey;
  const options = field.options ?? [];
  const textValue = textOf(field, value);
  const [focusedValue, setFocusedValue] = useState<string>(textValue || (options[0]?.value ?? ""));
  const cardRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());

  useEffect(() => {
    if (textValue) setFocusedValue(textValue);
  }, [textValue]);

  function handleKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, optionValue: string) {
    const index = options.findIndex((option) => option.value === optionValue);
    const navigation = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"];
    if (navigation.includes(event.key)) {
      event.preventDefault();
      const target = options[nextRovingIndex(event.key, index, options.length)].value;
      onChange(target);
      setFocusedValue(target);
      setTimeout(() => cardRefs.current.get(target)?.focus(), 0);
    }
  }

  return (
    <div className="cc-field">
      <FieldLabel label={label} description={field.description} />
      <div className="cc-sprite-grid" role="radiogroup" aria-label={label}>
        {options.map((option, index) => {
          const isSelected = textValue === option.value;
          const isFocused = focusedValue === option.value || (!focusedValue && index === 0);
          const sprite = spritePreviews?.[option.previewSprite || ""];
          const frames = sprite?.frames ?? 1;
          const frameWidth = sprite?.frameWidth || 256;
          const frameHeight = sprite?.frameHeight || 256;
          const spriteStyle: React.CSSProperties = {
            "--cc-sprite-url": sprite?.url ? `url("${sprite.url}")` : "none",
            "--cc-sprite-w": `${frameWidth}px`,
            "--cc-sprite-h": `${frameHeight}px`,
            "--cc-sprite-sheet-w": `${frameWidth * frames}px`,
            "--cc-sprite-scale": String(80 / frameWidth),
            "--cc-sprite-total-shift": `-${frameWidth * frames}px`,
            "--cc-sprite-duration": `${sprite?.durationMs ?? 0}ms`,
            "--cc-sprite-frames": String(frames),
          } as React.CSSProperties;

          return (
            <button
              key={option.value}
              type="button"
              ref={(element) => {
                if (element) cardRefs.current.set(option.value, element);
                else cardRefs.current.delete(option.value);
              }}
              role="radio"
              aria-checked={isSelected}
              tabIndex={isFocused ? 0 : -1}
              onFocus={() => setFocusedValue(option.value)}
              onKeyDown={(event) => handleKeyDown(event, option.value)}
              onClick={() => onChange(option.value)}
              className={`cc-sprite-card ${isSelected ? "is-selected" : ""}`}
              style={spriteStyle}
            >
              <span className="cc-sprite-frame" aria-hidden="true">
                {sprite?.url && <span className="cc-sprite-preview" />}
              </span>
              <span className="cc-sprite-card-title">{option.label || option.value}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
