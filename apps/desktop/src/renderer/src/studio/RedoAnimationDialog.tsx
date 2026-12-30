import React, { useEffect, useId, useState } from "react";
import { IconX } from "@tabler/icons-react";

import { STUDIO_PROJECT_LIMITS } from "../../../studio/studio-billing-contract.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { CreditCost } from "./CreditCost.js";

/** Asks what should be different before one animation is drawn again. */
export function RedoAnimationDialog({ animationName, keepsEarlier, cost, onClose, onRedo }: {
  /** Null keeps the dialog closed. */
  readonly animationName: string | null;
  /** A finished animation stays in use until, and unless, the new one works. */
  readonly keepsEarlier: boolean;
  readonly cost: number;
  readonly onClose: () => void;
  readonly onRedo: (note: string) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const noteId = useId();
  const [note, setNote] = useState("");

  useEffect(() => {
    setNote("");
  }, [animationName]);

  return (
    <AccessibleDialog
      isOpen={animationName !== null}
      onClose={onClose}
      titleId={titleId}
      className="cc-dialog"
    >
      <div className="cc-dialog-head">
        <h2 id={titleId}>{t("cc.studio.redo.title", { name: animationName ?? "" })}</h2>
        <span className="cc-spacer" />
        <button type="button" className="cc-icon-button" aria-label={t("common.close")} onClick={onClose}>
          <IconX size={16} />
        </button>
      </div>
      <form
        className="cc-studio-dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          onRedo(note.trim());
        }}
      >
        <div className="cc-studio-field">
          <label htmlFor={noteId}>{t("cc.studio.redo.note")}</label>
          <textarea
            id={noteId}
            data-initial-focus
            rows={3}
            value={note}
            maxLength={STUDIO_PROJECT_LIMITS.maxRedoNote}
            placeholder={t("cc.studio.redo.placeholder")}
            onChange={(event) => setNote(event.target.value)}
          />
        </div>
        {keepsEarlier && <p className="cc-studio-muted">{t("cc.studio.redo.keeps")}</p>}
        <div className="cc-dialog-footer">
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
          <Button type="submit">
            <span className="cc-studio-priced">
              {t("cc.studio.redo.submit")}
              <CreditCost amount={cost} />
            </span>
          </Button>
        </div>
      </form>
    </AccessibleDialog>
  );
}
