import React from "react";
import { IconEyeOff, IconLock, IconWorld } from "@tabler/icons-react";

import { useI18n } from "../i18n.js";
import type { StudioPetVisibility } from "./studio-project-state.js";

export const studioVisibilityLabelKeys = {
  private: "cc.studio.visibility.private",
  public: "cc.studio.visibility.public",
  hidden: "cc.studio.visibility.hidden",
} as const;

const visibilityIcons = {
  private: IconLock,
  public: IconWorld,
  hidden: IconEyeOff,
} as const;

/** Says who can see a finished Studio pet. */
export function VisibilityLabel({ visibility }: { readonly visibility: StudioPetVisibility }) {
  const { t } = useI18n();
  const Icon = visibilityIcons[visibility];
  return (
    <span className={`cc-visibility is-${visibility}`}>
      <Icon size={13} aria-hidden="true" />
      {t(studioVisibilityLabelKeys[visibility])}
    </span>
  );
}
