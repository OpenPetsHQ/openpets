import React from "react";

import { STUDIO_PROJECT_LIMITS, type StudioActionCosts } from "../../../studio/studio-billing-contract.js";
import { useI18n } from "../i18n.js";
import { Segmented } from "../shell/page-kit.js";

/** How many looks to draw at once. */
export function LookCountPicker({ value, costs, disabled, onChange }: {
  readonly value: number;
  readonly costs: StudioActionCosts;
  readonly disabled: boolean;
  readonly onChange: (next: number) => void;
}) {
  const { t } = useI18n();
  const maxLooks = Math.min(STUDIO_PROJECT_LIMITS.maxLooks, Math.max(1, costs.maxLooks));
  const options = Array.from({ length: maxLooks }, (_, index) => ({
    value: index + 1,
    label: String(index + 1),
  }));

  return (
    <div className="cc-studio-count">
      <span>{t("cc.studio.create.looksLabel")}</span>
      <Segmented
        label={t("cc.studio.create.looksLabel")}
        small
        value={value}
        options={options}
        disabled={disabled}
        onChange={onChange}
      />
    </div>
  );
}
