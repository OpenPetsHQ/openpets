import React from "react";

import {
  bubbleAccentOptions,
  bubbleStyleOptions,
  type BubbleAccent,
  type BubbleFont,
  type BubbleLook,
  type BubbleStyle,
} from "../../../../state/bubble-look-core.js";
import { useI18n } from "../../i18n.js";
import type { SettingsPreferences } from "../../settings/settings-types.js";
import { Segmented, SettingRow, type ChoiceOption } from "../../shell/page-kit.js";
// The stylesheets the pet windows use, so a preview is the real bubble.
import "../../../../../assets/pet-bubble-fonts.css";
import "../../../../../assets/pet-bubble.css";
import "./bubble-look.css";

type BubbleTheme = SettingsPreferences["bubbleTheme"];

const styleLabelKeys: Readonly<Record<BubbleStyle, string>> = {
  classic: "settings.general.bubbleStyle.classic",
  comic: "settings.general.bubbleStyle.comic",
  paper: "settings.general.bubbleStyle.paper",
  jelly: "settings.general.bubbleStyle.jelly",
  terminal: "settings.general.bubbleStyle.terminal",
};

const accentLabelKeys: Readonly<Record<BubbleAccent, string>> = {
  default: "settings.general.bubbleAccent.default",
  blue: "settings.general.bubbleAccent.blue",
  purple: "settings.general.bubbleAccent.purple",
  green: "settings.general.bubbleAccent.green",
  amber: "settings.general.bubbleAccent.amber",
  red: "settings.general.bubbleAccent.red",
  pink: "settings.general.bubbleAccent.pink",
  slate: "settings.general.bubbleAccent.slate",
};

function BubblePreview({ look, theme, text }: {
  readonly look: BubbleLook;
  readonly theme: BubbleTheme;
  readonly text: string;
}) {
  const accentClass = look.accent === "default" ? "" : ` accent-${look.accent}`;
  const colorScheme = theme === "system" ? "light dark" : theme;
  const variables = { "--pet-bubble-color-scheme": colorScheme } as React.CSSProperties;
  return (
    <span className="cc-bubble-stage" style={variables} aria-hidden="true">
      <span
        className={`bubble is-message-only${accentClass}`}
        data-bubble-style={look.style}
        data-bubble-font={look.font === "plain" ? "plain" : undefined}
      >
        <span className="bubble-body">
          <span className="bubble-text">{text}</span>
        </span>
      </span>
    </span>
  );
}

/** Style, accent and font rows for a speech bubble look, for use inside a settings card. */
export function BubbleLookRows({ look, theme, description, disabled, onChange }: {
  readonly look: BubbleLook;
  readonly theme: BubbleTheme;
  readonly description?: string;
  readonly disabled: boolean;
  readonly onChange: (look: BubbleLook) => void;
}) {
  const { t } = useI18n();
  const styleTitle = t("settings.general.bubbleStyle.title");
  const accentTitle = t("settings.general.bubbleAccent.title");
  const fontTitle = t("settings.general.bubbleFont.title");
  const sample = t("settings.general.bubbleStyle.sample");
  const fontOptions: ChoiceOption<BubbleFont>[] = [
    { value: "style", label: t("settings.general.bubbleFont.style") },
    { value: "plain", label: t("settings.general.bubbleFont.plain") },
  ];

  return (
    <>
      <SettingRow
        label={styleTitle}
        description={description}
        block
        control={(
          <div className="cc-bubble-styles" role="radiogroup" aria-label={styleTitle}>
            {bubbleStyleOptions.map((style) => {
              const active = style === look.style;
              return (
                <button
                  key={style}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`cc-bubble-style ${active ? "active" : ""}`}
                  disabled={disabled}
                  onClick={() => {
                    if (!active) onChange({ ...look, style });
                  }}
                >
                  <BubblePreview look={{ ...look, style }} theme={theme} text={sample} />
                  <span className="cc-bubble-style-name">{t(styleLabelKeys[style])}</span>
                </button>
              );
            })}
          </div>
        )}
      />
      <SettingRow
        label={accentTitle}
        description={t("settings.general.bubbleAccent.description")}
        control={(
          <div className="cc-bubble-accents" role="radiogroup" aria-label={accentTitle}>
            {bubbleAccentOptions.map((accent) => {
              const active = accent === look.accent;
              const label = t(accentLabelKeys[accent]);
              return (
                <button
                  key={accent}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={label}
                  title={label}
                  data-accent={accent}
                  className={`cc-bubble-accent ${active ? "active" : ""}`}
                  disabled={disabled}
                  onClick={() => {
                    if (!active) onChange({ ...look, accent });
                  }}
                />
              );
            })}
          </div>
        )}
      />
      {/* Classic already uses the plain font, so the choice would do nothing there. */}
      {look.style !== "classic" && (
        <SettingRow
          label={fontTitle}
          description={t("settings.general.bubbleFont.description")}
          control={(
            <Segmented
              label={fontTitle}
              options={fontOptions}
              value={look.font}
              disabled={disabled}
              small
              onChange={(font) => onChange({ ...look, font })}
            />
          )}
        />
      )}
    </>
  );
}
