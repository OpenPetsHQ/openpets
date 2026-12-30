import React, { useEffect, useState } from "react";
import {
  IconBeach,
  IconChevronDown,
  IconChevronUp,
  IconClock,
  IconMoon,
  IconPencil,
  IconPlus,
  IconTrash,
  IconX,
} from "@tabler/icons-react";

import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { PawTrail } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";
import { IllustratedEmpty, PageNotice, Switch } from "../shell/page-kit.js";
import { OutfitDayStrip } from "./OutfitDayStrip.js";
import { OutfitPicture } from "./OutfitPicture.js";
import { OutfitTimeEditor } from "./OutfitTimeEditor.js";
import type { PetDetailPet, PetDetailTranslate } from "./pet-detail-types.js";
import type { PetWardrobeState } from "./use-pet-wardrobe.js";
import {
  defaultOutfitId,
  describeOutfitRule,
  emptyRuleDraft,
  lockedOutfitIds,
  outfitDisplayName,
  ruleDraftFromRule,
  weekdays,
  type OutfitRuleDraft,
  type PetWardrobeSnapshot,
  type WardrobeRule,
} from "./wardrobe-state.js";

type EditedTime = {
  /** Position in the schedule; one past the end for a new time. */
  readonly index: number;
  readonly draft: OutfitRuleDraft;
};

const maxTimes = 32;

/**
 * When the pet changes clothes: today at a glance, then every planned time
 * with the outfit it puts on. Adding or editing a time replaces the list, so
 * the dialog only ever asks one thing.
 */
export function OutfitScheduleDialog({ isOpen, onClose, pet, petName, state }: {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly pet: PetDetailPet;
  readonly petName: string;
  readonly state: PetWardrobeState;
}) {
  const { t, locale } = useI18n();
  const [edited, setEdited] = useState<EditedTime | null>(null);
  const wardrobe = state.wardrobe;
  const schedule = wardrobe?.schedule ?? [];
  const following = wardrobe?.choice === "auto";

  useEffect(() => {
    if (!isOpen) setEdited(null);
  }, [isOpen, pet.id]);

  let title = t("cc.pet.tab.schedule");
  if (edited) {
    title = t(edited.index === schedule.length ? "cc.schedule.newTitle" : "cc.schedule.editTitle");
  }

  function saveTime(rule: WardrobeRule): void {
    if (!edited) return;
    const isNew = edited.index === schedule.length;
    const next = isNew
      ? [...schedule, rule]
      : schedule.map((current, index) => (index === edited.index ? rule : current));
    // Someone who adds a time expects it to work, so it also switches the schedule on.
    const update = isNew ? { schedule: next, outfit: "auto" } : { schedule: next };
    void state.apply(update).then((saved) => {
      if (saved) setEdited(null);
    });
  }

  let content: React.ReactNode;
  if (wardrobe === undefined) {
    content = <PawTrail label={t("cc.schedule.loading")} />;
  } else if (wardrobe === null || wardrobe.outfits.length === 0) {
    content = (
      <IllustratedEmpty
        art="wardrobe"
        title={t("cc.schedule.singleTitle", { name: petName })}
        body={t("cc.schedule.singleBody")}
      />
    );
  } else if (edited) {
    content = (
      <OutfitTimeEditor
        pet={pet}
        petName={petName}
        wardrobe={wardrobe}
        draft={edited.draft}
        saving={state.saving}
        locale={locale}
        t={t}
        onChange={(draft) => setEdited({ ...edited, draft })}
        onCancel={() => setEdited(null)}
        onSave={saveTime}
      />
    );
  } else {
    content = (
      <ScheduleOverview
        pet={pet}
        petName={petName}
        wardrobe={wardrobe}
        saving={state.saving}
        locale={locale}
        t={t}
        onEdit={setEdited}
        onSaveSchedule={(next) => void state.apply({ schedule: next })}
      />
    );
  }

  return (
    <AccessibleDialog
      isOpen={isOpen}
      onClose={onClose}
      titleId="outfit-schedule-title"
      className="cc-dialog cc-dialog-wide"
    >
      <div className="cc-dialog-head">
        <h2 id="outfit-schedule-title">{title}</h2>
        <span className="cc-spacer" />
        {wardrobe && !edited && schedule.length > 0 && (
          <label className="cc-switch-label cc-schedule-switch">
            <span>{t("cc.schedule.switch")}</span>
            <Switch
              checked={following}
              label={t("cc.schedule.switch")}
              disabled={state.saving}
              onChange={(next) => void state.apply({ outfit: next ? "auto" : wardrobe.scheduled })}
            />
          </label>
        )}
        <button type="button" className="cc-icon-button" aria-label={t("common.close")} onClick={onClose}>
          <IconX />
        </button>
      </div>
      {content}
      {state.error && <PageNotice tone="error">{state.error}</PageNotice>}
    </AccessibleDialog>
  );
}

function ScheduleOverview({ pet, petName, wardrobe, saving, locale, t, onEdit, onSaveSchedule }: {
  readonly pet: PetDetailPet;
  readonly petName: string;
  readonly wardrobe: PetWardrobeSnapshot;
  readonly saving: boolean;
  readonly locale: string;
  readonly t: PetDetailTranslate;
  readonly onEdit: (edited: EditedTime) => void;
  readonly onSaveSchedule: (schedule: readonly WardrobeRule[] | null) => void;
}) {
  const { schedule } = wardrobe;
  const following = wardrobe.choice === "auto";
  const outfitName = (id: string): string => outfitDisplayName(wardrobe, id, t);
  const locked = lockedOutfitIds(wardrobe);
  const newTimeOutfit = wardrobe.outfits.find((outfit) => !locked.has(outfit.id))?.id ?? defaultOutfitId;

  function addTime(overrides: Partial<OutfitRuleDraft> = {}): void {
    onEdit({ index: schedule.length, draft: { ...emptyRuleDraft(newTimeOutfit), ...overrides } });
  }

  if (schedule.length === 0) {
    return (
      <>
        <p className="cc-schedule-status">
          {t("cc.schedule.statusNone", { name: petName, outfit: outfitName(wardrobe.requested) })}
        </p>
        <div className="cc-schedule-starters">
          <ScheduleStarter
            icon={<IconMoon />}
            title={t("cc.schedule.starter.night")}
            detail="21:00–07:00"
            onClick={() => addTime()}
          />
          <ScheduleStarter
            icon={<IconBeach />}
            title={t("cc.schedule.starter.weekends")}
            detail={t("cc.schedule.allDay")}
            onClick={() => addTime({ useTime: false, days: ["sun", "sat"] })}
          />
          <ScheduleStarter
            icon={<IconClock />}
            title={t("cc.schedule.starter.custom")}
            detail={t("cc.schedule.starter.customDetail")}
            onClick={() => addTime({ timeFrom: "09:00", timeTo: "17:00", days: weekdays })}
          />
        </div>
      </>
    );
  }

  return (
    <>
      <p className="cc-schedule-status">
        {following
          ? t("cc.schedule.statusOn", { name: petName, outfit: outfitName(wardrobe.scheduled) })
          : t("cc.schedule.statusOff", { name: petName, outfit: outfitName(wardrobe.choice) })}
      </p>

      <div className={`cc-schedule-plan ${following ? "" : "is-off"}`}>
        <OutfitDayStrip pet={pet} wardrobe={wardrobe} locale={locale} t={t} />

        <ol className="cc-schedule-list">
          {schedule.map((rule, index) => (
            <ScheduledTime
              key={index}
              pet={pet}
              wardrobe={wardrobe}
              rule={rule}
              name={outfitName(rule.outfit)}
              when={describeOutfitRule(rule, locale, t)}
              locked={locked.has(rule.outfit)}
              active={following && wardrobe.activeRuleIndex === index}
              saving={saving}
              t={t}
              onToggle={(enabled) => onSaveSchedule(replaceAt(schedule, index, withEnabled(rule, enabled)))}
              onEdit={() => onEdit({ index, draft: ruleDraftFromRule(rule) })}
              onDelete={() => onSaveSchedule(schedule.filter((_, position) => position !== index))}
              onMoveUp={index > 0 ? () => onSaveSchedule(swapWithNext(schedule, index - 1)) : undefined}
              onMoveDown={index < schedule.length - 1 ? () => onSaveSchedule(swapWithNext(schedule, index)) : undefined}
            />
          ))}
          <li className="cc-schedule-time is-rest">
            <OutfitPicture pet={pet} wardrobe={wardrobe} outfitId={defaultOutfitId} label={outfitName(defaultOutfitId)} />
            <span className="cc-schedule-time-text">
              <strong>{outfitName(defaultOutfitId)}</strong>
              <span>{t("cc.schedule.otherTimes")}</span>
            </span>
            {following && wardrobe.activeRuleIndex === -1 && (
              <span className="cc-badge cc-badge-accent">{t("cc.schedule.now")}</span>
            )}
          </li>
        </ol>
      </div>

      <div className="cc-schedule-foot">
        <Button
          variant="primary"
          size="compact"
          icon={<IconPlus />}
          disabled={saving || schedule.length >= maxTimes}
          onClick={() => addTime()}
        >
          {t("cc.schedule.add")}
        </Button>
        {schedule.length > 1 && <span className="cc-muted">{t("cc.schedule.order")}</span>}
        <span className="cc-spacer" />
        {wardrobe.scheduleCustomized && wardrobe.creatorSchedule.length > 0 && (
          <button type="button" className="cc-link-button" disabled={saving} onClick={() => onSaveSchedule(null)}>
            {t("cc.schedule.reset")}
          </button>
        )}
      </div>
    </>
  );
}

function ScheduleStarter({ icon, title, detail, onClick }: {
  readonly icon: React.ReactNode;
  readonly title: string;
  readonly detail: string;
  readonly onClick: () => void;
}) {
  return (
    <button type="button" className="cc-schedule-starter" onClick={onClick}>
      <span className="cc-schedule-starter-icon" aria-hidden="true">{icon}</span>
      <strong>{title}</strong>
      <span>{detail}</span>
    </button>
  );
}

function ScheduledTime({ pet, wardrobe, rule, name, when, locked, active, saving, t, onToggle, onEdit, onDelete, onMoveUp, onMoveDown }: {
  readonly pet: PetDetailPet;
  readonly wardrobe: PetWardrobeSnapshot;
  readonly rule: WardrobeRule;
  readonly name: string;
  readonly when: string;
  readonly locked: boolean;
  readonly active: boolean;
  readonly saving: boolean;
  readonly t: PetDetailTranslate;
  readonly onToggle: (enabled: boolean) => void;
  readonly onEdit: () => void;
  readonly onDelete: () => void;
  readonly onMoveUp?: () => void;
  readonly onMoveDown?: () => void;
}) {
  const enabled = rule.enabled !== false;
  const canReorder = Boolean(onMoveUp || onMoveDown);
  return (
    <li className={`cc-schedule-time ${enabled ? "" : "is-disabled"}`}>
      <OutfitPicture pet={pet} wardrobe={wardrobe} outfitId={rule.outfit} label={name} />
      <span className="cc-schedule-time-text">
        <strong>{name}</strong>
        <span>{when}</span>
        {locked && <small>{t("cc.schedule.lockedFallback")}</small>}
      </span>
      {active && !locked && <span className="cc-badge cc-badge-accent">{t("cc.schedule.now")}</span>}
      <span className="cc-schedule-time-actions">
        {canReorder && (
          <>
            <TimeAction label={t("cc.schedule.moveUp")} disabled={saving || !onMoveUp} onClick={onMoveUp}>
              <IconChevronUp />
            </TimeAction>
            <TimeAction label={t("cc.schedule.moveDown")} disabled={saving || !onMoveDown} onClick={onMoveDown}>
              <IconChevronDown />
            </TimeAction>
          </>
        )}
        <TimeAction label={t("cc.schedule.edit")} disabled={saving} onClick={onEdit}>
          <IconPencil />
        </TimeAction>
        <TimeAction label={t("cc.schedule.delete")} disabled={saving} onClick={onDelete}>
          <IconTrash />
        </TimeAction>
      </span>
      <Switch checked={enabled} label={`${name}, ${when}`} disabled={saving} onChange={onToggle} />
    </li>
  );
}

function TimeAction({ label, disabled, onClick, children }: {
  readonly label: string;
  readonly disabled: boolean;
  readonly onClick?: () => void;
  readonly children: React.ReactNode;
}) {
  return (
    <button type="button" className="cc-icon-button" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}

function withEnabled(rule: WardrobeRule, enabled: boolean): WardrobeRule {
  const { enabled: _previous, ...rest } = rule;
  return enabled ? rest : { ...rest, enabled: false };
}

function replaceAt<T>(items: readonly T[], index: number, item: T): readonly T[] {
  return items.map((current, position) => (position === index ? item : current));
}

function swapWithNext<T>(items: readonly T[], index: number): readonly T[] {
  const next = [...items];
  [next[index], next[index + 1]] = [next[index + 1], next[index]];
  return next;
}
