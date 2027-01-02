import React, { useRef } from "react";
import { IconCheck, IconSparkles } from "@tabler/icons-react";

import { STUDIO_PIXEL_STYLE_IDS, STUDIO_STYLE_IDS, type StudioStyleId } from "../../../studio/studio-billing-contract.js";
import type { StudioPetKind } from "../../../studio/studio-clips-contract.js";
import { useI18n } from "../i18n.js";
import { studioStyleArtUrl } from "./studio-art.js";
import { studioStyleLabelKeys } from "./studio-labels.js";

/** The styles of each kind, its normal one first. A Pixel pet is always pixel art, with bigger or smaller pixels. */
export function stylesFor(kind: StudioPetKind): readonly StudioStyleId[] {
  switch (kind) {
    case "classic":
      return STUDIO_STYLE_IDS;
    case "motion":
      return STUDIO_STYLE_IDS.filter((styleId) => styleId !== "pixel");
    case "pixel":
      return STUDIO_PIXEL_STYLE_IDS;
  }
}

/** The styles fill one row or two, depending on the space there is. */
function countColumns(buttons: ReadonlyArray<HTMLButtonElement | null>): number {
  const firstRowTop = buttons[0]?.offsetTop;
  return Math.max(1, buttons.filter((button) => button?.offsetTop === firstRowTop).length);
}

function nextStyleIndex(key: string, index: number, columns: number, count: number): number | null {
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

/** The art styles of a kind, each shown on the same pet. Auto is no style of its own, so it has an icon instead. */
export function StylePicker({ styles, value, disabled, onChange }: {
  readonly styles: readonly StudioStyleId[];
  readonly value: StudioStyleId;
  readonly disabled: boolean;
  readonly onChange: (next: StudioStyleId) => void;
}) {
  const { t } = useI18n();
  const buttonsRef = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const nextIndex = nextStyleIndex(event.key, index, countColumns(buttonsRef.current), styles.length);
    const next = nextIndex === null ? undefined : styles[nextIndex];
    if (nextIndex === null || !next) return;
    event.preventDefault();
    onChange(next);
    buttonsRef.current[nextIndex]?.focus();
  };

  return (
    <div className="cc-studio-styles" role="radiogroup" aria-label={t("cc.studio.create.styleLabel")}>
      {styles.map((styleId, index) => {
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
            {styleId === "auto" ? (
              <span className="cc-studio-style-auto" aria-hidden="true">
                <IconSparkles size={30} stroke={1.6} />
              </span>
            ) : (
              <img src={studioStyleArtUrl(styleId)} alt="" width={52} height={52} loading="lazy" draggable={false} />
            )}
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
