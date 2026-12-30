import React, { useId } from "react";
import { IconLock, IconX } from "@tabler/icons-react";

import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice } from "../shell/page-kit.js";
import { studioArtUrl } from "./studio-art.js";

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
      className="cc-dialog cc-credits-dialog is-compact"
    >
      <div className="cc-credits-dialog-head">
        <img src={studioArtUrl("cat-coin.webp")} alt="" draggable={false} />
        <div>
          <h2 id={titleId}>{t("cc.unlock.confirm.title", { name: title })}</h2>
          <p id={descId}>
            {parentLocked
              ? t("cc.unlock.confirm.parentRequired")
              : canAfford
                ? t("cc.unlock.confirm.body", { cost, balance })
                : t("cc.unlock.confirm.short", { cost, balance })}
          </p>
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

      {error && <PageNotice tone="error">{error}</PageNotice>}

      <div className="cc-dialog-footer">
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
            icon={(
              <img
                src={studioArtUrl("coin.webp")}
                alt=""
                width={15}
                height={15}
                className="cc-coin-icon is-sm"
                draggable={false}
              />
            )}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy
              ? t("cc.unlock.unlocking")
              : t("cc.unlock.buyWithCredits", { credits: cost })}
          </Button>
        ) : (
          <Button
            variant="primary"
            icon={(
              <img
                src={studioArtUrl("coin.webp")}
                alt=""
                width={15}
                height={15}
                className="cc-coin-icon is-sm"
                draggable={false}
              />
            )}
            onClick={onGetCredits}
          >
            {t("cc.credits.buy.title")}
          </Button>
        )}
      </div>
    </AccessibleDialog>
  );
}
