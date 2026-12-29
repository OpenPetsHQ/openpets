import React from "react";
import { IconChevronRight, IconX } from "@tabler/icons-react";

import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { useI18n } from "../i18n.js";
import { illustrationUrl, type PageIllustration } from "../shell/page-kit.js";

/** Every way to get a new pet, as pictures to click. Each one goes straight there. */
export function AddPetDialog({ isOpen, onClose, onGetPets, onOpenStudio, onImportFile }: {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly onGetPets: () => void;
  readonly onOpenStudio: () => void;
  readonly onImportFile: () => void;
}) {
  const { t } = useI18n();

  function choose(action: () => void): void {
    onClose();
    action();
  }

  return (
    <AccessibleDialog isOpen={isOpen} onClose={onClose} titleId="add-pet-title" className="cc-dialog cc-add-pet">
      <div className="cc-dialog-head">
        <h2 id="add-pet-title">{t("cc.addCompanion.title")}</h2>
        <button type="button" className="cc-icon-button" aria-label={t("common.close")} onClick={onClose}>
          <IconX />
        </button>
      </div>
      <div className="cc-add-pet-grid">
        <AddPetChoice
          art="getpets"
          featured
          title={t("cc.addCompanion.get.title")}
          body={t("cc.addCompanion.get.body")}
          onClick={() => choose(onGetPets)}
        />
        <AddPetChoice
          art="studio"
          title={t("cc.addCompanion.studio.title")}
          body={t("cc.addCompanion.studio.body")}
          onClick={() => choose(onOpenStudio)}
        />
        <AddPetChoice
          art="import-pet"
          title={t("cc.getPets.import.action")}
          body={t("cc.getPets.import.body")}
          onClick={() => choose(onImportFile)}
        />
      </div>
    </AccessibleDialog>
  );
}

function AddPetChoice({ art, title, body, featured = false, onClick }: {
  readonly art: PageIllustration;
  readonly title: string;
  readonly body: string;
  readonly featured?: boolean;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`cc-add-pet-choice ${featured ? "is-featured" : ""}`}
      data-art={art}
      onClick={onClick}
    >
      <span className="cc-add-pet-art" aria-hidden="true">
        <img src={illustrationUrl(art)} alt="" draggable={false} />
      </span>
      <span className="cc-add-pet-copy">
        <strong>
          {title}
          <IconChevronRight aria-hidden="true" />
        </strong>
        <span>{body}</span>
      </span>
    </button>
  );
}
