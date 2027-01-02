import React, { useEffect, useId, useState } from "react";
import { IconX } from "@tabler/icons-react";

import { STUDIO_CLIP_LIMITS, type StudioClipTrick } from "../../../studio/studio-clips-contract.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { CreditCost } from "./CreditCost.js";

/** Asks what the pet should learn: a name for the trick, and what happens in it. */
export function NewTrickDialog({ isOpen, petName, cost, onClose, onTeach }: {
  readonly isOpen: boolean;
  readonly petName: string;
  readonly cost: number;
  readonly onClose: () => void;
  readonly onTeach: (trick: StudioClipTrick) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const nameId = useId();
  const descriptionId = useId();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  useEffect(() => {
    if (isOpen) return;
    setName("");
    setDescription("");
  }, [isOpen]);

  const trick = { name: name.trim(), description: description.trim() };
  const isComplete = trick.name !== "" && trick.description !== "";

  return (
    <AccessibleDialog isOpen={isOpen} onClose={onClose} titleId={titleId} className="cc-dialog">
      <div className="cc-dialog-head">
        <h2 id={titleId}>{t("cc.studio.trick.title", { name: petName })}</h2>
        <span className="cc-spacer" />
        <button type="button" className="cc-icon-button" aria-label={t("common.close")} onClick={onClose}>
          <IconX size={16} />
        </button>
      </div>
      <form
        className="cc-studio-dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (isComplete) onTeach(trick);
        }}
      >
        <div className="cc-studio-field">
          <label htmlFor={nameId}>{t("cc.studio.create.nameLabel")}</label>
          <input
            id={nameId}
            type="text"
            data-initial-focus
            value={name}
            maxLength={STUDIO_CLIP_LIMITS.maxTrickName}
            placeholder={t("cc.studio.trick.namePlaceholder")}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="cc-studio-field">
          <label htmlFor={descriptionId}>{t("cc.studio.trick.descriptionLabel")}</label>
          <textarea
            id={descriptionId}
            rows={4}
            value={description}
            maxLength={STUDIO_CLIP_LIMITS.maxTrickDescription}
            placeholder={t("cc.studio.trick.descriptionPlaceholder")}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        <p className="cc-studio-muted">{t("cc.studio.trick.tip")}</p>
        <div className="cc-dialog-footer">
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" disabled={!isComplete}>
            <span className="cc-studio-priced">
              {t("cc.studio.trick.submit")}
              <CreditCost amount={cost} />
            </span>
          </Button>
        </div>
      </form>
    </AccessibleDialog>
  );
}
