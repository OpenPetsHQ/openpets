import React, { useRef, useState } from "react";
import { IconPaw, IconPawFilled } from "@tabler/icons-react";

import { useAnchoredPopover } from "../hooks/useAnchoredPopover.js";
import type { PetDetailPet, PetDetailTranslate } from "./pet-detail-types.js";
import { PetRatingPanel, type RatePet } from "./PetRatingPanel.js";

/**
 * Rating for a pet the user already has: a quiet header button that shows their
 * own paws once given, with the paws and tags in a popover.
 */
export function PetRatingButton({ pet, petName, onRate, t }: {
  readonly pet: PetDetailPet;
  readonly petName: string;
  readonly onRate: RatePet;
  readonly t: PetDetailTranslate;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const myPaws = pet.userRating?.paws ?? 0;
  const label = myPaws > 0
    ? t("cc.getPets.stats.yourPaws", { paws: myPaws })
    : t("cc.pet.rating.title", { name: petName });

  useAnchoredPopover({
    open,
    onClose: () => setOpen(false),
    triggerRef,
    popoverRef,
    placement: "bottom-end",
    offset: 8,
  });

  return (
    <div className="cc-rate">
      <button
        ref={triggerRef}
        type="button"
        className={`cc-heart-btn cc-heart-header-btn cc-rate-btn ${myPaws > 0 ? "is-rated" : ""}`}
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => setOpen((current) => !current)}
      >
        {myPaws > 0 ? <IconPawFilled aria-hidden="true" /> : <IconPaw aria-hidden="true" />}
        <span>{myPaws > 0 ? myPaws : t("cc.pet.rating.button")}</span>
      </button>
      <div ref={popoverRef} popover="manual" className="cc-popover cc-rate-popover">
        {open && (
          <PetRatingPanel
            petName={petName}
            stats={pet.stats}
            userRating={pet.userRating}
            onRate={onRate}
            t={t}
          />
        )}
      </div>
    </div>
  );
}
