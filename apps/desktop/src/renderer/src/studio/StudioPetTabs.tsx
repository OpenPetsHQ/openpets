import React from "react";
import { IconCirclePlay, IconShirt } from "@tabler/icons-react";

import type { StudioProjectStatus, StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { canAddOutfit } from "./pet-makeover.js";
import { studioStatusLabelKeys } from "./studio-labels.js";
import { listStudioAnimations } from "./studio-project-state.js";

import "./outfits.css";

export type StudioPetTab = "animations" | "outfits";

const usersTurnStatuses: ReadonlySet<StudioProjectStatus> = new Set(["awaiting_approval", "needs_attention"]);

/** The two sides of a finished pet in Studio, the same tabs its page in My pets has. */
export function StudioPetTabs({ pet, shown, onShow, onNewOutfit }: {
  readonly pet: StudioProjectSummary;
  readonly shown: StudioPetTab;
  readonly onShow: (tab: StudioPetTab) => void;
  readonly onNewOutfit: () => void;
}) {
  const { t } = useI18n();
  const waitingOutfit = pet.outfits.find((outfit) => usersTurnStatuses.has(outfit.status));
  const waitingLabel = waitingOutfit
    ? `${waitingOutfit.name}: ${t(studioStatusLabelKeys[waitingOutfit.status])}`
    : null;

  return (
    <div className="cc-studio-pet-tabs">
      <nav className="cc-tabs" role="tablist" aria-label={t("cc.pet.sectionsLabel", { name: pet.name })}>
        <button
          type="button"
          role="tab"
          aria-selected={shown === "animations"}
          className={`cc-tab ${shown === "animations" ? "active" : ""}`}
          onClick={() => onShow("animations")}
        >
          <IconCirclePlay />
          {t("cc.studio.detail.animations")}
          <span className="cc-tab-count">{listStudioAnimations(pet.rows).length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={shown === "outfits"}
          className={`cc-tab ${shown === "outfits" ? "active" : ""}`}
          onClick={() => onShow("outfits")}
        >
          <IconShirt />
          {t("cc.pet.outfit.title")}
          <span className="cc-tab-count">{pet.outfits.length}</span>
          {waitingLabel && shown !== "outfits" && (
            <span className="cc-tab-dot" role="img" aria-label={waitingLabel} title={waitingLabel} />
          )}
        </button>
      </nav>
      {shown === "animations" && canAddOutfit(pet) && (
        <Button variant="secondary" size="compact" icon={<IconShirt />} onClick={onNewOutfit}>
          {t("cc.outfits.new")}
        </Button>
      )}
    </div>
  );
}
