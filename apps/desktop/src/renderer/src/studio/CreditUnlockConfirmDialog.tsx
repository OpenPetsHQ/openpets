import React, { useId } from "react";
import { IconCoins, IconLock, IconX } from "@tabler/icons-react";

import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";

export function CreditUnlockConfirmDialog({
  isOpen,
  title,
  cost,
  balance,
  parentLocked,
  busy,
  error,
  onConfirm,
  onGetCredits,
  onClose,
}: {
  readonly isOpen: boolean;
  readonly title: string;
  readonly cost: number;
  readonly balance: number;
  readonly parentLocked: boolean;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onConfirm: () => void;
  readonly onGetCredits: () => void;
  readonly onClose: () => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const descId = useId();
  const canAfford = balance >= cost;

  return (
    <AccessibleDialog
      isOpen={isOpen}
      onClose={onClose}
      titleId={titleId}
      descriptionId={descId}
      isBusy={busy}
      className="cc-studio-modal is-compact"
    >
      <div className="cc-studio-modal-head">
        <div className="cc-studio-modal-title-row">
          <IconCoins size={18} aria-hidden="true" />
          <h2 id={titleId}>{t("cc.unlock.confirm.title", { name: title })}</h2>
        </div>
        <button
          type="button"
          className="cc-icon-button"
          aria-label={t("cc.credits.buy.close")}
          disabled={busy}
          onClick={onClose}
        >
          <IconX size={16} />
        </button>
      </div>

      <p id={descId} className="cc-studio-modal-intro">
        {parentLocked
          ? t("cc.unlock.confirm.parentRequired")
          : canAfford
            ? t("cc.unlock.confirm.body", { cost, balance })
            : t("cc.unlock.confirm.short", { cost, balance })}
      </p>

      {error && (
        <div className="cc-studio-callout is-error" role="alert">
          <span>{error}</span>
        </div>
      )}

      <div className="cc-studio-modal-actions">
        <span className="cc-spacer" />
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          {t("cc.credits.buy.close")}
        </Button>
        {parentLocked ? (
          <Button variant="secondary" icon={<IconLock size={14} />} disabled>
            {t("cc.unlock.locked")}
          </Button>
        ) : canAfford ? (
          <Button
            variant="primary"
            icon={<IconCoins size={14} />}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy
              ? t("cc.unlock.unlocking")
              : t("cc.unlock.buyWithCredits", { credits: cost })}
          </Button>
        ) : (
          <Button variant="primary" icon={<IconCoins size={14} />} onClick={onGetCredits}>
            {t("cc.credits.buy.title")}
          </Button>
        )}
      </div>
    </AccessibleDialog>
  );
}
