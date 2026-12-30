import React, { useRef } from "react";
import { IconCheck } from "@tabler/icons-react";

import { STUDIO_STYLE_IDS, type StudioStyleId } from "../../../studio/studio-billing-contract.js";
import { useI18n } from "../i18n.js";
import { studioStyleArtUrl } from "./studio-art.js";
import { studioStyleLabelKeys } from "./studio-labels.js";

const columns = 4;

function nextStyleIndex(key: string, index: number): number | null {
  const count = STUDIO_STYLE_IDS.length;
  switch (key) {
    case "ArrowRight":
      return (index + 1) % count;
    case "ArrowLeft":
      return (index - 1 + count) % count;
    case "ArrowDown":
      return (index + columns) % count;
    case "ArrowUp":
      return (index - columns + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

/** The art styles, each shown on the same cat. */
export function StylePicker({ value, disabled, onChange }: {
  readonly value: StudioStyleId;
  readonly disabled: boolean;
  readonly onChange: (next: StudioStyleId) => void;
}) {
  const { t } = useI18n();
  const buttonsRef = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const nextIndex = nextStyleIndex(event.key, index);
    const next = nextIndex === null ? undefined : STUDIO_STYLE_IDS[nextIndex];
    if (nextIndex === null || !next) return;
    event.preventDefault();
    onChange(next);
    buttonsRef.current[nextIndex]?.focus();
  };

  return (
    <div className="cc-studio-styles" role="radiogroup" aria-label={t("cc.studio.create.styleLabel")}>
      {STUDIO_STYLE_IDS.map((styleId, index) => {
        const selected = value === styleId;
        return (
          <button
            key={styleId}
            ref={(node) => {
              buttonsRef.current[index] = node;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            className="cc-studio-style"
            disabled={disabled}
            onClick={() => onChange(styleId)}
            onKeyDown={(event) => handleKeyDown(event, index)}
          >
            <img src={studioStyleArtUrl(styleId)} alt="" width={52} height={52} loading="lazy" draggable={false} />
            <span>{t(studioStyleLabelKeys[styleId])}</span>
            {selected && (
              <span className="cc-studio-pick-mark" aria-hidden="true">
                <IconCheck size={11} />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
