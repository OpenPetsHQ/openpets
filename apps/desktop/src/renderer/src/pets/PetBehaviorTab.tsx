import React, { useEffect, useState } from "react";
import { IconCrown } from "@tabler/icons-react";

import { bubbleLookFromPreferences, type BubbleLook } from "../../../state/bubble-look-core.js";
import type { CompanionRecord } from "../../../state/companion-state.js";
import { BubbleLookRows } from "../components/bubble/BubbleLookRows.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { useAppSettings } from "../settings/AppSettingsContext.js";
import { SettingRow, SettingsGroup, Switch } from "../shell/page-kit.js";

/** Behavior tab for an installed pet: desktop wandering, its own speech bubble look, primary companion promotion, and removal. */
export function BehaviorTab({
  companion,
  isPrimary,
  busy,
  canRemove,
  onRoaming,
  onBubbleLook,
  onMakePrimary,
  onRemove,
}: {
  readonly companion: CompanionRecord;
  readonly isPrimary: boolean;
  readonly busy: boolean;
  readonly canRemove: boolean;
  readonly onRoaming: (enabled: boolean) => void;
  /** Saves this pet's own bubble look; null returns it to the default from Settings. */
  readonly onBubbleLook: (look: BubbleLook | null) => void;
  readonly onMakePrimary: () => void;
  readonly onRemove: () => void;
}) {
  const { t } = useI18n();
  const preferences = useAppSettings().settings?.preferences;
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

      {preferences && (
        <SettingsGroup title={t("cc.pet.behavior.bubble")}>
          <SettingRow
            label={t("cc.pet.behavior.ownBubble")}
            description={t("cc.pet.behavior.ownBubbleHint", { name: companion.displayName })}
            control={(
              <Switch
                label={t("cc.pet.behavior.ownBubble")}
                checked={companion.bubbleLook !== undefined}
                disabled={busy}
                onChange={(own) => onBubbleLook(own ? bubbleLookFromPreferences(preferences) : null)}
              />
            )}
          />
          {companion.bubbleLook && (
            <BubbleLookRows
              look={companion.bubbleLook}
              theme={preferences.bubbleTheme}
              disabled={busy}
              onChange={onBubbleLook}
            />
          )}
        </SettingsGroup>
      )}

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
