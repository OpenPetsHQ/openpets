import React from "react";
import { IconBrush } from "@tabler/icons-react";

import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { outfitIdeaArtUrl } from "./outfit-ideas.js";

import "./outfits.css";

/** Under the outfits of someone else's pet, which only its maker can add to. */
export function RemixNote({ petName, onRemix }: { readonly petName: string; readonly onRemix: () => void }) {
  const { t } = useI18n();
  return (
    <div className="cc-remix-note">
      <img src={outfitIdeaArtUrl("rain")} alt="" draggable={false} />
      <div>
        <strong>{t("cc.outfits.remixOnly.title", { name: petName })}</strong>
        <p>{t("cc.outfits.remixOnly.body", { name: petName })}</p>
      </div>
      <Button icon={<IconBrush />} onClick={onRemix}>{t("cc.remix.action")}</Button>
    </div>
  );
}
