import React, { useState } from "react";
import { IconArrowDown, IconArrowUp, IconMessageCircle, IconX } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import { bubbleLookFromPreferences, type BubbleLook } from "../../../state/bubble-look-core.js";
import { BubbleLookRows } from "../components/bubble/BubbleLookRows.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import {
  ChoiceControl,
  RangeControl,
  Segmented,
  Select,
  SettingRow,
  SettingsGroup,
  Switch,
  type ChoiceOption,
} from "../shell/page-kit.js";
import { ShortcutRecorder } from "./ShortcutRecorder.js";
import type { PetPoolCandidate, PetScaleOption, PreferencePatch, SettingsState } from "./settings-types.js";

type Translate = (key: string, vars?: Record<string, string | number>) => string;
type BubbleTheme = SettingsState["preferences"]["bubbleTheme"];
type PetLiveliness = SettingsState["preferences"]["petLiveliness"];

const bubbleScaleLabelKeys = new Map<number, string>([
  [0.85, "settings.general.bubbleScale.small"],
  [1, "settings.general.bubbleScale.normal"],
  [1.2, "settings.general.bubbleScale.large"],
  [1.4, "settings.general.bubbleScale.huge"],
]);

const bubbleTextScaleLabelKeys = new Map<number, string>([
  [0.9, "settings.general.bubbleScale.small"],
  [1, "settings.general.bubbleScale.normal"],
  [1.15, "settings.general.bubbleScale.large"],
  [1.3, "settings.general.bubbleTextScale.extraLarge"],
]);

const bubbleDurationLabelKeys = new Map<number, string>([
  [0.6, "settings.general.bubbleDuration.short"],
  [1, "settings.general.bubbleDuration.normal"],
  [1.75, "settings.general.bubbleDuration.long"],
  [2.5, "settings.general.bubbleDuration.veryLong"],
]);

function labelledOptions(
  options: readonly PetScaleOption[],
  labelKeys: ReadonlyMap<number, string>,
  t: Translate,
): PetScaleOption[] {
  return options.map((option) => {
    const key = labelKeys.get(option.value);
    return { value: option.value, label: key ? t(key) : option.label };
  });
}

/**
 * Pets-on-desktop settings tab:
 * Size & speed → Movement (with Reset position) → Physics → Speech bubbles → Shortcuts → Pet pool.
 */
export function SettingsPetBehaviorSection({
  api,
  settings,
  moverActive,
  shortcutError,
  busy,
  locked,
  run,
  patchPreferences,
  onSaveShortcut,
  onResetPosition,
  onUpdatePetPoolOrder,
}: {
  readonly api: ControlCenterApi;
  readonly settings: SettingsState;
  readonly moverActive: boolean;
  readonly shortcutError: string;
  readonly busy: string;
  readonly locked: boolean;
  readonly run: (label: string, fn: () => Promise<void>) => Promise<void>;
  readonly patchPreferences: (patch: PreferencePatch, successKey: string) => void;
  readonly onSaveShortcut: (accelerator: string) => void;
  readonly onResetPosition: () => void;
  readonly onUpdatePetPoolOrder: (order: string[]) => void;
}) {
  const { t } = useI18n();
  const preferences = settings.preferences;
  const motionSpeedOptions = settings.motionPlaybackSpeedOptions.map((option) => ({
    value: option.value,
    label: option.label,
  }));
  const livelinessOptions: ChoiceOption<PetLiveliness>[] = [
    { value: "calm", label: t("settings.general.liveliness.calm") },
    { value: "normal", label: t("settings.general.liveliness.normal") },
    { value: "lively", label: t("settings.general.liveliness.lively") },
  ];
  const bubbleScaleOptions = labelledOptions(settings.bubbleScaleOptions, bubbleScaleLabelKeys, t);
  const bubbleTextScaleOptions = labelledOptions(settings.bubbleTextScaleOptions, bubbleTextScaleLabelKeys, t);
  const bubbleDurationOptions = labelledOptions(settings.bubbleDurationScaleOptions, bubbleDurationLabelKeys, t);
  const bubbleThemeOptions: ChoiceOption<BubbleTheme>[] = [
    { value: "system", label: t("settings.general.bubbleTheme.system") },
    { value: "light", label: t("settings.general.bubbleTheme.light") },
    { value: "dark", label: t("settings.general.bubbleTheme.dark") },
  ];
  const toggleRow = (
    labelKey: string,
    description: string,
    checked: boolean,
    onChange: (next: boolean) => void,
    disabled = locked,
  ) => (
    <SettingRow
      label={t(labelKey)}
      description={description}
      control={<Switch label={t(labelKey)} checked={checked} disabled={disabled} onChange={onChange} />}
    />
  );

  const shortcutStatusReason = preferences.petToggleShortcut ? settings.petToggleShortcutStatus?.reason : undefined;
  const gravityDisabled = !preferences.petGravityEnabled;
  const bubblesDisabled = !preferences.speechBubblesEnabled;
  const saveBubbleLook = (look: BubbleLook) => patchPreferences({
    bubbleStyle: look.style,
    bubbleAccent: look.accent,
    bubbleFont: look.font,
  }, "settings.toast.bubbleLookSaved");

  return (
    <>
      <SettingsGroup title={t("cc.settings.group.size")}>
        <SettingRow
          label={t("settings.general.petScale.title")}
          description={t("settings.general.petScale.description")}
          control={(
            <ChoiceControl
              label={t("settings.general.petScale.title")}
              options={settings.petScaleOptions}
              value={preferences.petScale}
              disabled={locked}
              onChange={(petScale) => patchPreferences({ petScale }, "settings.toast.petScaleSaved")}
            />
          )}
        />
        <SettingRow
          label={t("settings.general.motionSpeed.title")}
          description={t("settings.general.motionSpeed.description")}
          control={(
            <ChoiceControl
              label={t("settings.general.motionSpeed.title")}
              options={motionSpeedOptions}
              value={preferences.motionPlaybackSpeed}
              disabled={locked}
              onChange={(motionPlaybackSpeed) => patchPreferences({ motionPlaybackSpeed }, "settings.toast.motionSpeedSaved")}
            />
          )}
        />
        <SettingRow
          label={t("settings.general.hudScale.title")}
          description={t("settings.general.hudScale.description")}
          control={(
            <ChoiceControl
              label={t("settings.general.hudScale.title")}
              options={settings.hudScaleOptions}
              value={preferences.hudScale}
              disabled={locked}
              onChange={(hudScale) => patchPreferences({ hudScale }, "settings.toast.hudScaleSaved")}
            />
          )}
        />
      </SettingsGroup>

      <SettingsGroup title={t("cc.settings.group.movement")}>
        <SettingRow
          label={t("settings.general.liveliness.title")}
          description={t("settings.general.liveliness.description")}
          control={(
            <ChoiceControl
              label={t("settings.general.liveliness.title")}
              options={livelinessOptions}
              value={preferences.petLiveliness}
              disabled={locked}
              onChange={(petLiveliness) => patchPreferences({ petLiveliness }, "settings.toast.livelinessSaved")}
            />
          )}
        />
        {toggleRow(
          "settings.general.idleCursorGaze.title",
          t("settings.general.idleCursorGaze.description"),
          preferences.idleCursorGazeEnabled,
          (checked) => patchPreferences({ idleCursorGazeEnabled: checked }, "settings.toast.idleCursorGazeSaved"),
        )}
        {toggleRow(
          "settings.general.petFeelings.title",
          t("settings.general.petFeelings.description"),
          preferences.petFeelingsEnabled,
          (checked) => patchPreferences({ petFeelingsEnabled: checked }, "settings.toast.petFeelingsSaved"),
        )}
        {toggleRow(
          "settings.petConfinement.label",
          t("settings.petConfinement.description"),
          preferences.petConfinementEnabled,
          (checked) => patchPreferences({ petConfinementEnabled: checked }, "settings.toast.confinementSaved"),
        )}
        {toggleRow(
          "settings.petCrossDisplay.label",
          moverActive ? t("settings.petCrossDisplay.description") : t("settings.petCrossDisplay.helperNoMover"),
          preferences.petCrossDisplayEnabled,
          (checked) => patchPreferences({ petCrossDisplayEnabled: checked }, "settings.toast.crossDisplaySaved"),
          locked || !moverActive,
        )}
        <SettingRow
          label={t("cc.settings.resetPosition.title")}
          description={t("cc.settings.resetPosition.description")}
          control={(
            <Button
              variant="secondary"
              size="compact"
              disabled={Boolean(busy)}
              onClick={onResetPosition}
            >
              {t("cc.settings.resetPosition.action")}
            </Button>
          )}
        />
      </SettingsGroup>

      <SettingsGroup title={t("cc.settings.group.physics")}>
        {toggleRow(
          "settings.petGravity.label",
          t("settings.petGravity.description"),
          preferences.petGravityEnabled,
          (checked) => patchPreferences({ petGravityEnabled: checked }, "settings.toast.gravitySaved"),
        )}
        <div className={gravityDisabled ? "cc-row-muted" : undefined}>
          <SettingRow
            label={t("settings.petBounciness.label")}
            description={t("settings.petBounciness.description")}
            control={(
              <div className="cc-range-labeled">
                <RangeControl
                  label={t("settings.petBounciness.label")}
                  value={preferences.petBounciness}
                  disabled={locked || gravityDisabled}
                  onCommit={(petBounciness) => patchPreferences({ petBounciness }, "settings.toast.physicsSaved")}
                />
                <span className="cc-range-micro" aria-hidden="true">
                  <span>{t("cc.settings.physics.still")}</span>
                  <span>{t("cc.settings.physics.bouncy")}</span>
                </span>
              </div>
            )}
          />
        </div>
        <div className={gravityDisabled ? "cc-row-muted" : undefined}>
          <SettingRow
            label={t("settings.petFloorFriction.label")}
            description={t("settings.petFloorFriction.description")}
            control={(
              <div className="cc-range-labeled">
                <RangeControl
                  label={t("settings.petFloorFriction.label")}
                  value={preferences.petFloorFriction}
                  disabled={locked || gravityDisabled}
                  onCommit={(petFloorFriction) => patchPreferences({ petFloorFriction }, "settings.toast.physicsSaved")}
                />
                <span className="cc-range-micro" aria-hidden="true">
                  <span>{t("cc.settings.physics.slide")}</span>
                  <span>{t("cc.settings.physics.grip")}</span>
                </span>
              </div>
            )}
          />
        </div>
      </SettingsGroup>

      <SettingsGroup title={t("cc.settings.group.bubbles")}>
        {toggleRow(
          "settings.general.speechBubbles.title",
          t("settings.general.speechBubbles.description"),
          preferences.speechBubblesEnabled,
          (checked) => patchPreferences({ speechBubblesEnabled: checked }, "settings.toast.speechBubblesSaved"),
        )}
        {/* Plugin bubbles and pinned HUDs use the look too, so it stays editable while speech is off. */}
        <BubbleLookRows
          look={bubbleLookFromPreferences(preferences)}
          theme={preferences.bubbleTheme}
          description={t("settings.general.bubbleStyle.description")}
          disabled={locked}
          onChange={saveBubbleLook}
        />
        <SettingRow
          label={t("settings.general.bubbleTextScale.title")}
          description={t("settings.general.bubbleTextScale.description")}
          control={(
            <ChoiceControl
              label={t("settings.general.bubbleTextScale.title")}
              options={bubbleTextScaleOptions}
              value={preferences.bubbleTextScale}
              disabled={locked}
              onChange={(bubbleTextScale) => patchPreferences({ bubbleTextScale }, "settings.toast.bubbleTextScaleSaved")}
            />
          )}
        />
        <div className={bubblesDisabled ? "cc-row-muted" : undefined}>
          <SettingRow
            label={t("settings.general.bubbleScale.title")}
            description={t("settings.general.bubbleScale.description")}
            control={(
              <ChoiceControl
                label={t("settings.general.bubbleScale.title")}
                options={bubbleScaleOptions}
                value={preferences.bubbleScale}
                disabled={locked || bubblesDisabled}
                onChange={(bubbleScale) => patchPreferences({ bubbleScale }, "settings.toast.bubbleScaleSaved")}
              />
            )}
          />
        </div>
        <div className={bubblesDisabled ? "cc-row-muted" : undefined}>
          <SettingRow
            label={t("settings.general.bubbleDuration.title")}
            description={t("settings.general.bubbleDuration.description")}
            control={(
              <ChoiceControl
                label={t("settings.general.bubbleDuration.title")}
                options={bubbleDurationOptions}
                value={preferences.bubbleDurationScale}
                disabled={locked || bubblesDisabled}
                onChange={(bubbleDurationScale) => patchPreferences({ bubbleDurationScale }, "settings.toast.bubbleDurationSaved")}
              />
            )}
          />
        </div>
        <div className={bubblesDisabled ? "cc-row-muted" : undefined}>
          <SettingRow
            label={t("settings.general.bubbleTheme.title")}
            description={t("settings.general.bubbleTheme.description")}
            control={(
              <Segmented
                label={t("settings.general.bubbleTheme.title")}
                options={bubbleThemeOptions}
                value={preferences.bubbleTheme}
                disabled={locked || bubblesDisabled}
                small
                onChange={(bubbleTheme) => patchPreferences({ bubbleTheme }, "settings.toast.bubbleThemeSaved")}
              />
            )}
          />
        </div>
        <div className={bubblesDisabled ? "cc-row-muted" : undefined}>
          <SettingRow
            label={t("settings.general.bubbleTest.title")}
            description={t(preferences.speechBubblesEnabled
              ? "settings.general.bubbleTest.description"
              : "settings.general.bubbleTest.disabled")}
            control={(
              <Button
                variant="secondary"
                size="compact"
                icon={<IconMessageCircle />}
                disabled={locked || bubblesDisabled}
                onClick={() => void run(t("settings.busy.showing"), async () => {
                  const result = await api.showTestSpeechBubble();
                  if (result.reason === "plugin-bubble") throw new Error(t("settings.general.bubbleTest.otherBubble"));
                  if (!result.shown) throw new Error(t("settings.general.bubbleTest.notShown"));
                })}
              >
                {t("settings.general.bubbleTest.button")}
              </Button>
            )}
          />
        </div>
      </SettingsGroup>

      <SettingsGroup title={t("cc.settings.group.shortcuts")}>
        <SettingRow
          label={t("settings.general.petToggleShortcut.title")}
          description={t("settings.general.petToggleShortcut.description")}
          note={shortcutError
            ? { tone: "error", text: shortcutError }
            : shortcutStatusReason ? { tone: "warning", text: shortcutStatusReason } : null}
          control={(
            <ShortcutRecorder
              label={t("settings.general.petToggleShortcut.title")}
              accelerator={preferences.petToggleShortcut ?? ""}
              disabled={locked}
              clearable
              onCapture={onSaveShortcut}
              onClear={() => onSaveShortcut("")}
            />
          )}
        />
      </SettingsGroup>

      <SettingsGroup title={t("cc.settings.group.petPool")}>
        {toggleRow(
          "settings.petPool.label",
          t("settings.petPool.description"),
          preferences.petPoolEnabled,
          (checked) => patchPreferences({ petPoolEnabled: checked }, "settings.toast.petPoolSaved"),
        )}
        {preferences.petPoolEnabled && (
          <PetPoolOrderList
            order={preferences.petPoolOrder ?? []}
            candidates={settings.petPoolCandidates}
            disabled={locked}
            onChangeOrder={onUpdatePetPoolOrder}
          />
        )}
      </SettingsGroup>
    </>
  );
}

/** The ordered list of pets the pet pool rotates through, with add, move and remove. */
function PetPoolOrderList({ order, candidates, disabled, onChangeOrder }: {
  readonly order: readonly string[];
  readonly candidates: ReadonlyArray<PetPoolCandidate>;
  readonly disabled: boolean;
  readonly onChangeOrder: (order: string[]) => void;
}) {
  const { t } = useI18n();
  const available = candidates.filter((candidate) => !order.includes(candidate.id));
  const [addValue, setAddValue] = useState<string | null>(null);
  const nameFor = (id: string) => candidates.find((candidate) => candidate.id === id)?.displayName ?? id;
  const selectedToAdd = addValue && available.some((candidate) => candidate.id === addValue)
    ? addValue
    : available[0]?.id ?? null;

  function move(index: number, offset: -1 | 1) {
    const target = index + offset;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    const moving = next[index] as string;
    next[index] = next[target] as string;
    next[target] = moving;
    onChangeOrder(next);
  }

  function remove(index: number) {
    onChangeOrder([...order.slice(0, index), ...order.slice(index + 1)]);
  }

  function add() {
    if (!selectedToAdd) return;
    onChangeOrder([...order, selectedToAdd]);
    setAddValue(null);
  }

  function renderAddRow(): React.ReactNode {
    if (candidates.length === 0) {
      return <span className="cc-muted">{t("cc.settings.petPool.noCandidates")}</span>;
    }
    if (available.length === 0) {
      return <span className="cc-muted">{t("cc.settings.petPool.allAdded")}</span>;
    }
    return (
      <>
        <Select
          label={t("cc.settings.petPool.pick")}
          options={available.map((candidate) => ({ value: candidate.id, label: candidate.displayName }))}
          value={selectedToAdd}
          disabled={disabled}
          onChange={setAddValue}
        />
        <Button variant="secondary" size="compact" disabled={disabled} onClick={add}>
          {t("cc.settings.petPool.add")}
        </Button>
      </>
    );
  }

  return (
    <>
      {order.length === 0 && (
        <div className="cc-row cc-pool-empty">
          <span className="cc-muted">{t("cc.settings.petPool.empty")}</span>
        </div>
      )}
      {order.map((id, index) => (
        <div key={id} className="cc-row cc-pool-row">
          <span className="cc-pool-slot">{index + 1}</span>
          <strong className="cc-pool-name">{nameFor(id)}</strong>
          <span className="cc-spacer" />
          <button
            type="button"
            className="cc-icon-button"
            aria-label={t("cc.settings.petPool.moveUp")}
            disabled={disabled || index === 0}
            onClick={() => move(index, -1)}
          >
            <IconArrowUp />
          </button>
          <button
            type="button"
            className="cc-icon-button"
            aria-label={t("cc.settings.petPool.moveDown")}
            disabled={disabled || index === order.length - 1}
            onClick={() => move(index, 1)}
          >
            <IconArrowDown />
          </button>
          <button
            type="button"
            className="cc-icon-button"
            aria-label={t("cc.settings.petPool.remove")}
            disabled={disabled}
            onClick={() => remove(index)}
          >
            <IconX />
          </button>
        </div>
      ))}
      <div className="cc-row cc-pool-add">{renderAddRow()}</div>
    </>
  );
}
