import React, { useMemo } from "react";

import { Button } from "../components/ui/Button.js";
import { Segmented, Select, type ChoiceOption } from "../shell/page-kit.js";
import { OutfitPicture } from "./OutfitPicture.js";
import type { PetDetailPet, PetDetailTranslate } from "./pet-detail-types.js";
import {
  defaultOutfitId,
  describeOutfitRule,
  lockedOutfitIds,
  outfitDisplayName,
  ruleFromDraft,
  weekdays,
  type OutfitRuleDraft,
  type PetWardrobeSnapshot,
  type Weekday,
  type WardrobeRule,
} from "./wardrobe-state.js";

/** One planned time: which outfit to wear, and the hours, days and dates it is for. */
export function OutfitTimeEditor({ pet, petName, wardrobe, draft, saving, locale, t, onChange, onCancel, onSave }: {
  readonly pet: PetDetailPet;
  readonly petName: string;
  readonly wardrobe: PetWardrobeSnapshot;
  readonly draft: OutfitRuleDraft;
  readonly saving: boolean;
  readonly locale: string;
  readonly t: PetDetailTranslate;
  readonly onChange: (draft: OutfitRuleDraft) => void;
  readonly onCancel: () => void;
  readonly onSave: (rule: WardrobeRule) => void;
}) {
  const result = ruleFromDraft(draft);
  const update = (patch: Partial<OutfitRuleDraft>): void => onChange({ ...draft, ...patch });
  const locked = lockedOutfitIds(wardrobe);
  // A locked outfit stays visible only where it is already chosen.
  const outfitIds = [defaultOutfitId, ...wardrobe.outfits.map((outfit) => outfit.id)]
    .filter((id) => !locked.has(id) || id === draft.outfit);

  return (
    <div className="cc-time-editor">
      <div className="cc-time-editor-outfits" role="radiogroup" aria-label={t("cc.schedule.wear")}>
        {outfitIds.map((id) => {
          const name = outfitDisplayName(wardrobe, id, t);
          const active = id === draft.outfit;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              className={`cc-outfit ${active ? "active" : ""}`}
              onClick={() => update({ outfit: id })}
            >
              <OutfitPicture pet={pet} wardrobe={wardrobe} outfitId={id} label={name} />
              <span className="cc-outfit-name">{name}</span>
            </button>
          );
        })}
      </div>

      <div className="cc-list">
        <EditorRow label={t("cc.schedule.hours")}>
          <Segmented
            label={t("cc.schedule.hours")}
            small
            value={draft.useTime ? "set" : "all"}
            options={[
              { value: "all", label: t("cc.schedule.allDay") },
              { value: "set", label: t("cc.schedule.between") },
            ]}
            onChange={(next) => update({ useTime: next === "set" })}
          />
          {draft.useTime && (
            <span className="cc-time-editor-range">
              <Select
                label={t("cc.schedule.from")}
                value={draft.timeFrom}
                options={timeOptions(draft.timeFrom)}
                onChange={(timeFrom) => update({ timeFrom })}
              />
              <span>–</span>
              <Select
                label={t("cc.schedule.to")}
                value={draft.timeTo}
                options={timeOptions(draft.timeTo)}
                onChange={(timeTo) => update({ timeTo })}
              />
            </span>
          )}
        </EditorRow>

        <EditorRow label={t("cc.schedule.days")}>
          <DayPicker days={draft.days} locale={locale} onChange={(days) => update({ days })} />
        </EditorRow>

        <EditorRow label={t("cc.schedule.dates")}>
          <Segmented
            label={t("cc.schedule.dates")}
            small
            value={draft.useDates ? "set" : "all"}
            options={[
              { value: "all", label: t("cc.schedule.allYear") },
              { value: "set", label: t("cc.schedule.between") },
            ]}
            onChange={(next) => update({ useDates: next === "set" })}
          />
          {draft.useDates && (
            <span className="cc-time-editor-range">
              <MonthDayInput
                value={draft.dateFrom}
                label={t("cc.schedule.from")}
                locale={locale}
                t={t}
                onChange={(dateFrom) => update({ dateFrom })}
              />
              <span>–</span>
              <MonthDayInput
                value={draft.dateTo}
                label={t("cc.schedule.to")}
                locale={locale}
                t={t}
                onChange={(dateTo) => update({ dateTo })}
              />
            </span>
          )}
        </EditorRow>
      </div>

      <div className="cc-time-editor-foot">
        <p role="status" className={result.ok ? "" : "is-incomplete"}>
          {result.ok
            ? t("cc.schedule.preview", {
                name: petName,
                outfit: outfitDisplayName(wardrobe, draft.outfit, t),
                when: describeOutfitRule(result.rule, locale, t),
              })
            : t(result.reason)}
        </p>
        <Button variant="secondary" size="compact" disabled={saving} onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button
          variant="primary"
          size="compact"
          disabled={saving || !result.ok}
          onClick={() => {
            if (result.ok) onSave(result.rule);
          }}
        >
          {t("common.save")}
        </Button>
      </div>
    </div>
  );
}

const halfHours = Array.from({ length: 48 }, (_, index) => (
  `${twoDigits(Math.floor(index / 2))}:${index % 2 === 0 ? "00" : "30"}`
));

/** Every half hour, plus the current time when a creator's schedule uses another minute. */
function timeOptions(current: string): readonly ChoiceOption<string>[] {
  const times = halfHours.includes(current) ? halfHours : [...halfHours, current].sort();
  return times.map((time) => ({ value: time, label: time }));
}

function EditorRow({ label, children }: {
  readonly label: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="cc-time-editor-row">
      <strong>{label}</strong>
      <div>{children}</div>
    </div>
  );
}

function DayPicker({ days, locale, onChange }: {
  readonly days: readonly Weekday[];
  readonly locale: string;
  readonly onChange: (days: readonly Weekday[]) => void;
}) {
  const names = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { weekday: "short" });
    // 2023-01-01 was a Sunday, so day offsets line up with `weekdays`.
    return weekdays.map((_, index) => format.format(new Date(2023, 0, 1 + index)));
  }, [locale]);

  return (
    <div className="cc-day-picker">
      {weekdays.map((day, index) => {
        const active = days.includes(day);
        return (
          <button
            key={day}
            type="button"
            className={active ? "is-on" : ""}
            aria-pressed={active}
            onClick={() => onChange(weekdays.filter((candidate) => (
              candidate === day ? !active : days.includes(candidate)
            )))}
          >
            {names[index]}
          </button>
        );
      })}
    </div>
  );
}

function MonthDayInput({ value, label, locale, t, onChange }: {
  readonly value: string;
  readonly label: string;
  readonly locale: string;
  readonly t: PetDetailTranslate;
  readonly onChange: (value: string) => void;
}) {
  const [month, day] = value.split("-");
  const monthOptions = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { month: "short" });
    return Array.from({ length: 12 }, (_, index) => ({
      value: twoDigits(index + 1),
      label: format.format(new Date(2000, index, 1)),
    }));
  }, [locale]);
  const dayOptions = Array.from({ length: daysInMonth(month) }, (_, index) => ({
    value: twoDigits(index + 1),
    label: String(index + 1),
  }));

  return (
    <span className="cc-month-day" role="group" aria-label={label}>
      <Select
        label={t("cc.schedule.monthOf", { label })}
        value={month}
        options={monthOptions}
        onChange={(nextMonth) => {
          const nextDay = Math.min(Number(day), daysInMonth(nextMonth));
          onChange(`${nextMonth}-${twoDigits(nextDay)}`);
        }}
      />
      <Select
        label={t("cc.schedule.dayOf", { label })}
        value={day}
        options={dayOptions}
        onChange={(nextDay) => onChange(`${month}-${nextDay}`)}
      />
    </span>
  );
}

/** Year 2000 is a leap year, so February 29 can be picked. */
function daysInMonth(month: string): number {
  return new Date(2000, Number(month), 0).getDate();
}

function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}
