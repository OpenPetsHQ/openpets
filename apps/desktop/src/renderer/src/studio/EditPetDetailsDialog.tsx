import React, { useEffect, useId, useState } from "react";
import { IconX } from "@tabler/icons-react";

import { STUDIO_PROJECT_LIMITS, type StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice } from "../shell/page-kit.js";

/** Renames a pet or changes the text shown with it. The drawing stays the same. */
export function EditPetDetailsDialog({ isOpen, project, busy, error, onClose, onSave }: {
  readonly isOpen: boolean;
  readonly project: StudioProjectSummary;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onClose: () => void;
  readonly onSave: (details: { readonly name: string; readonly description: string }) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const nameId = useId();
  const descriptionId = useId();
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);

  useEffect(() => {
    if (!isOpen) return;
    setName(project.name);
    setDescription(project.description);
    // Only when it opens: a check on the pet meanwhile must not undo what is being typed.
  }, [isOpen]);

  return (
    <AccessibleDialog isOpen={isOpen} onClose={onClose} titleId={titleId} isBusy={busy} className="cc-dialog">
      <div className="cc-dialog-head">
        <h2 id={titleId}>{t("cc.studio.detail.edit")}</h2>
        <span className="cc-spacer" />
        <button
          type="button"
          className="cc-icon-button"
          aria-label={t("common.close")}
          disabled={busy}
          onClick={onClose}
        >
          <IconX size={16} />
        </button>
      </div>
      <form
        className="cc-studio-dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSave({ name: name.trim(), description: description.trim() });
        }}
      >
        <div className="cc-studio-field">
          <label htmlFor={nameId}>{t("cc.studio.create.nameLabel")}</label>
          <input
            id={nameId}
            type="text"
            data-initial-focus
            value={name}
            maxLength={STUDIO_PROJECT_LIMITS.maxName}
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="cc-studio-field">
          <label htmlFor={descriptionId}>{t("cc.studio.create.conceptLabel")}</label>
          <textarea
            id={descriptionId}
            rows={3}
            value={description}
            maxLength={STUDIO_PROJECT_LIMITS.maxDescription}
            disabled={busy}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        {error && <PageNotice tone="error">{error}</PageNotice>}
        <div className="cc-dialog-footer">
          <Button variant="secondary" disabled={busy} onClick={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" disabled={busy || !name.trim()}>{t("common.save")}</Button>
        </div>
      </form>
    </AccessibleDialog>
  );
}
