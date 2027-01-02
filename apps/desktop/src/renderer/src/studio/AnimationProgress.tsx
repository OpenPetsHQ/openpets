import React from "react";
import { IconAlertTriangle } from "@tabler/icons-react";

import { PawMark } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";

/** Stands in the tile of an animation that is still being made, or did not work out. */
export function AnimationTilePlaceholder({ failed, note }: { readonly failed: boolean; readonly note: string | null }) {
  if (!failed) {
    return <span className="cc-studio-tile-wait"><PawMark /></span>;
  }
  return (
    <span className="cc-studio-tile-failed">
      <IconAlertTriangle size={20} aria-hidden="true" />
      <small>{note}</small>
    </span>
  );
}

/** While animations are made, the heading of the list says how far they are. */
export function AnimationsWorkingHead({ titleId, done, total }: {
  readonly titleId: string;
  readonly done: number;
  readonly total: number;
}) {
  const { t } = useI18n();
  return (
    <div className="cc-group-head cc-studio-working">
      <h2 className="cc-group-title" id={titleId}>{t("cc.studio.detail.animatingTitle", { done, total })}</h2>
      <progress className="cc-studio-progress" value={done} max={total} aria-labelledby={titleId} />
      <span className="cc-muted cc-group-subtitle">{t("cc.studio.detail.leave")}</span>
    </div>
  );
}
