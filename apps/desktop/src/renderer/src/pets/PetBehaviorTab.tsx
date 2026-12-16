import React, { useEffect, useState } from "react";
import { IconCrown } from "@tabler/icons-react";

import type { CompanionRecord } from "../../../state/companion-state.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";

/** Behavior tab for an installed pet: desktop wandering, primary companion promotion, and removal. */
export function BehaviorTab({
  companion,
  isPrimary,
  busy,
  canRemove,
  onRoaming,
  onMakePrimary,
  onRemove,
}: {
  readonly companion: CompanionRecord;
  readonly isPrimary: boolean;
  readonly busy: boolean;
  readonly canRemove: boolean;
  readonly onRoaming: (enabled: boolean) => void;
  readonly onMakePrimary: () => void;
  readonly onRemove: () => void;
}) {
  const { t } = useI18n();
  const [confirmingRemove, setConfirmingRemove] = useState(false);

  useEffect(() => {
    setConfirmingRemove(false);
  }, [companion.id]);

  return (
    <div className="cc-stack">
      <section className="cc-group">
        <h3 className="cc-group-title">{t("cc.pet.behavior.desktop")}</h3>
        <div className="cc-list">
          <div className="cc-row">
            <span className="cc-row-text">
              <strong>{t("cc.pet.behavior.wander")}</strong>
              <small>{t("cc.pet.behavior.wanderHint")}</small>
            </span>
            <button
              type="button"
              className="cc-switch"
              role="switch"
              aria-checked={companion.roamingEnabled}
              aria-label={t("cc.pet.behavior.wander")}
              disabled={busy}
              onClick={() => onRoaming(!companion.roamingEnabled)}
            />
          </div>
          <div className="cc-row">
            <span className="cc-row-text">
              <strong>{t("cc.pet.behavior.primary")}</strong>
              <small>{t("cc.pet.behavior.primaryHint")}</small>
            </span>
            {isPrimary ? (
              <span className="cc-badge cc-badge-accent"><IconCrown />{t("pets.badge.primary")}</span>
            ) : (
              <Button variant="secondary" size="compact" icon={<IconCrown />} disabled={busy} onClick={onMakePrimary}>
                {t("cc.pet.behavior.makePrimary")}
              </Button>
            )}
          </div>
        </div>
      </section>

      <section className="cc-group">
        <h3 className="cc-group-title">{t("cc.pet.behavior.remove")}</h3>
        <div className="cc-list">
          {canRemove ? (
            <div className="cc-row">
              <span className="cc-row-text">
                <strong>{t("cc.pet.behavior.removeName", { name: companion.displayName })}</strong>
                <small>{t("cc.pet.behavior.removeHint")}</small>
              </span>
              {confirmingRemove ? (
                <div className="cc-inline">
                  <Button
                    variant="danger"
                    size="compact"
                    disabled={busy}
                    onClick={() => {
                      setConfirmingRemove(false);
                      onRemove();
                    }}
                  >
                    {t("cc.pet.behavior.removeConfirm", { name: companion.displayName })}
                  </Button>
                  <Button
                    variant="secondary"
                    size="compact"
                    disabled={busy}
                    onClick={() => setConfirmingRemove(false)}
                  >
                    {t("common.cancel")}
                  </Button>
                </div>
              ) : (
                <Button variant="danger" size="compact" disabled={busy} onClick={() => setConfirmingRemove(true)}>
                  {t("cc.pet.behavior.remove")}
                </Button>
              )}
            </div>
          ) : (
            <div className="cc-row">
              <span className="cc-row-text">
                <strong>{t("cc.pet.behavior.removeName", { name: companion.displayName })}</strong>
                <small>{t("cc.pet.behavior.removeBuiltInHint", { name: companion.displayName })}</small>
              </span>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
