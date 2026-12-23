import React, { useId } from "react";
import { IconLock, IconX } from "@tabler/icons-react";

import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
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
      className="cc-studio-modal is-compact"
    >
      <div className="cc-studio-modal-hero is-warm">
        <div className="cc-studio-modal-hero-art is-sm">
          <div className="cc-studio-glow is-warm" aria-hidden="true" />
          <img
            src={studioArtUrl("cat-coin.webp")}
            alt=""
            width={64}
            height={53}
            draggable={false}
          />
        </div>
        <div className="cc-studio-modal-hero-copy">
          <h2 id={titleId}>{t("cc.unlock.confirm.title", { name: title })}</h2>
          <p id={descId} className="cc-studio-modal-intro">
            {parentLocked
              ? t("cc.unlock.confirm.parentRequired")
              : canAfford
                ? t("cc.unlock.confirm.body", { cost, balance })
                : t("cc.unlock.confirm.short", { cost, balance })}
          </p>
        </div>
        <button
          type="button"
          className="cc-icon-button cc-studio-modal-close"
          aria-label={t("cc.credits.buy.close")}
          disabled={busy}
          onClick={onClose}
        >
          <IconX size={16} />
        </button>
      </div>

      {!parentLocked && (
        <div className="cc-studio-cost-note">
          <img
            src={studioArtUrl("coin.webp")}
            alt=""
            width={16}
            height={16}
            className="cc-coin-icon"
            draggable={false}
          />
          <span>
            {t("cc.credits.pill", { count: cost })} · {t("cc.credits.buy.newBalance", { balance })}
          </span>
        </div>
      )}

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
