import React, { useMemo, useState } from "react";

import { useI18n } from "../i18n.js";
import { IconChevronDown, IconChevronUp, IconPencil, IconTrash } from "@tabler/icons-react";

import { Button } from "../components/ui/Button.js";
import { PawTrail } from "../components/ui/Loading.js";
import { IllustratedEmpty, Segmented, Select } from "../shell/page-kit.js";
import type { PetWardrobeState } from "./use-pet-wardrobe.js";
import {
  defaultOutfitId,
  describeOutfitRule,
  emptyRuleDraft,
  ruleDraftFromRule,
  ruleFromDraft,
  weekdays,
  type OutfitRuleDraft,
  type PetWardrobeSnapshot,
  type WardrobeRule,
} from "./wardrobe-state.js";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/**
 * The pet page's "Outfit schedule" tab: whether the pet always wears one
 * outfit or follows its schedule, and the schedule rules themselves. Reads and
 * writes through the page's shared wardrobe state.
 */
export function OutfitSchedule({ petName, state }: {
  readonly petName: string;
  readonly state: PetWardrobeState;
}) {
  const { t, locale } = useI18n();
  const [editing, setEditing] = useState<{ readonly index: number; readonly draft: OutfitRuleDraft } | null>(null);
  const wardrobe = state.wardrobe;

  if (wardrobe === undefined) {
    return <PawTrail label={t("cc.schedule.loading")} />;
  }
  if (wardrobe === null || wardrobe.outfits.length === 0) {
    return (
      <IllustratedEmpty
        art="wardrobe"
        title={t("cc.schedule.singleTitle", { name: petName })}
        body={t("cc.schedule.singleBody")}
      />
    );
  }

  const outfitName = (id: string): string => outfitDisplayName(wardrobe, id, t);
  const lockedOutfitIds = new Set(
    wardrobe.outfits
      .filter((outfit) => outfit.unlockState && !outfit.unlockState.unlocked)
      .map((outfit) => outfit.id),
  );
  const unlockedOutfitIds = [
    defaultOutfitId,
    ...wardrobe.outfits.filter((outfit) => !lockedOutfitIds.has(outfit.id)).map((outfit) => outfit.id),
  ];
  const schedule = wardrobe.schedule;
  const saving = state.saving;
  const rowsLocked = saving || editing !== null;
  const following = wardrobe.choice === "auto";

  function startNewRule(overrides?: Partial<OutfitRuleDraft>): void {
    const firstUnlockedOutfit = wardrobe?.outfits.find((outfit) => !lockedOutfitIds.has(outfit.id))?.id ?? defaultOutfitId;
    setEditing({ index: schedule.length, draft: { ...emptyRuleDraft(firstUnlockedOutfit), ...overrides } });
  }

  function saveSchedule(next: readonly WardrobeRule[], enableAuto = false): Promise<boolean> {
    return state.apply(enableAuto ? { schedule: next, outfit: "auto" } : { schedule: next });
  }

  const showSourceChip = wardrobe.scheduleCustomized || schedule.length > 0;
  const showPausedChip = !following && schedule.length > 0;

  return (
    <div className="cc-stack">
      <section className="cc-group">
        <div className="cc-list">
          <div className="cc-row">
            <span className="cc-row-text">
              <strong>{t("cc.schedule.modeTitle")}</strong>
              <small>
                {following
                  ? t("cc.schedule.following", { outfit: outfitName(wardrobe.scheduled) })
                  : t("cc.schedule.fixed", { name: petName, outfit: outfitName(wardrobe.choice) })}
              </small>
            </span>
            <Segmented
              label={t("cc.schedule.modeLabel")}
              value={following ? "auto" : "fixed"}
              disabled={saving}
              options={[
                { value: "fixed", label: t("cc.schedule.mode.fixed") },
                { value: "auto", label: t("cc.schedule.mode.auto") },
              ]}
              onChange={(next) => {
                if (next === "auto") {
                  void state.apply({ outfit: "auto" });
                } else {
                  void state.apply({ outfit: wardrobe.scheduled });
                }
              }}
            />
          </div>
        </div>
      </section>

      <section className="cc-group">
        <div className="cc-group-head">
          <h3 className="cc-group-title">{t("cc.schedule.rules")}</h3>
          {showSourceChip && (
            <span className="cc-chip-static">
              {wardrobe.scheduleCustomized ? t("cc.schedule.yours") : t("cc.schedule.creators")}
            </span>
          )}
          {showPausedChip && (
            <span className="cc-chip-static">{t("cc.schedule.paused")}</span>
          )}
          <span className="cc-spacer" />
          {wardrobe.scheduleCustomized && (
            <Button
              variant="secondary"
              size="compact"
              disabled={saving}
              onClick={() => {
                setEditing(null);
                void state.apply({ schedule: null });
              }}
            >
              {t("cc.schedule.reset")}
            </Button>
          )}
        </div>

        {schedule.length === 0 && !editing && (
          <div className="cc-empty">
            <span>{t("cc.schedule.noRules", { name: petName, outfit: outfitName(wardrobe.scheduled) })}</span>
            <div className="cc-empty-actions">
              <Button
                variant="secondary"
                size="compact"
                disabled={saving}
                onClick={() => startNewRule({ useTime: true, timeFrom: "21:00", timeTo: "07:00", useDays: false, useDates: false })}
              >
                {t("cc.schedule.starter.night")}
              </Button>
              <Button
                variant="secondary"
                size="compact"
                disabled={saving}
                onClick={() => startNewRule({ useTime: false, useDays: true, days: ["sat", "sun"], useDates: false })}
              >
                {t("cc.schedule.starter.weekends")}
              </Button>
              <Button variant="primary" size="compact" disabled={saving} onClick={() => startNewRule()}>
                {t("cc.schedule.addRule")}
              </Button>
            </div>
          </div>
        )}

        <ol className={`cc-rule-list ${showPausedChip ? "is-paused" : ""}`}>
          {schedule.map((rule, index) => editing?.index === index ? (
            <li key={`edit-${index}`}>
              <RuleEditor
                draft={editing.draft}
                outfitIds={lockedOutfitIds.has(rule.outfit) ? [rule.outfit, ...unlockedOutfitIds] : unlockedOutfitIds}
                outfitName={outfitName}
                saving={saving}
                locale={locale}
                t={t}
                onChange={(draft) => setEditing({ index, draft })}
                onCancel={() => setEditing(null)}
                onSave={(nextRule) => {
                  const next = schedule.map((current, i) => (i === index ? nextRule : current));
                  void saveSchedule(next).then((ok) => {
                    if (ok) setEditing(null);
                  });
                }}
              />
            </li>
          ) : (
            <li
              key={index}
              className={`cc-rule ${rule.enabled === false ? "disabled" : ""} ${wardrobe.activeRuleIndex === index ? "active" : ""}`}
            >
              <button
                type="button"
                className="cc-switch"
                role="switch"
                aria-checked={rule.enabled !== false}
                aria-label={t("pets.wardrobe.ruleEnabled")}
                disabled={rowsLocked}
                onClick={() => {
                  const next = schedule.map((current, i) => (i === index ? toggleRule(current, rule.enabled === false) : current));
                  void saveSchedule(next);
                }}
              />
              <div className="cc-rule-info">
                <strong>{outfitName(rule.outfit)}</strong>
                <small>{describeOutfitRule(rule, locale, t)}</small>
              </div>
              {lockedOutfitIds.has(rule.outfit) && (
                <span className="cc-chip-static">{t("cc.schedule.lockedFallback")}</span>
              )}
              {wardrobe.activeRuleIndex === index && !lockedOutfitIds.has(rule.outfit) && (
                <span className="cc-chip-static active">{t("cc.schedule.activeNow")}</span>
              )}
              <div className="cc-rule-actions">
                <IconButton label={t("cc.schedule.moveUp")} disabled={rowsLocked || index === 0} onClick={() => void saveSchedule(move(schedule, index, -1))}>
                  <IconChevronUp />
                </IconButton>
                <IconButton label={t("cc.schedule.moveDown")} disabled={rowsLocked || index === schedule.length - 1} onClick={() => void saveSchedule(move(schedule, index, 1))}>
                  <IconChevronDown />
                </IconButton>
                <IconButton label={t("cc.schedule.edit")} disabled={rowsLocked} onClick={() => setEditing({ index, draft: ruleDraftFromRule(rule) })}>
                  <IconPencil />
                </IconButton>
                <IconButton label={t("cc.schedule.delete")} disabled={rowsLocked} onClick={() => void saveSchedule(schedule.filter((_, i) => i !== index))}>
                  <IconTrash />
                </IconButton>
              </div>
            </li>
          ))}
          {editing?.index === schedule.length && (
            <li>
              <RuleEditor
                draft={editing.draft}
                outfitIds={unlockedOutfitIds}
                outfitName={outfitName}
                saving={saving}
                locale={locale}
                t={t}
                onChange={(draft) => setEditing({ index: schedule.length, draft })}
                onCancel={() => setEditing(null)}
                onSave={(nextRule) => {
                  const autoEnable = schedule.length === 0 && !following;
                  void saveSchedule([...schedule, nextRule], autoEnable).then((ok) => {
                    if (ok) setEditing(null);
                  });
                }}
              />
            </li>
          )}
        </ol>

        {schedule.length > 0 && !editing && (
          <div>
            <Button
              variant="secondary"
              size="compact"
              disabled={saving || schedule.length >= maxRules}
              onClick={() => startNewRule()}
            >
              {t("cc.schedule.addRule")}
            </Button>
          </div>
        )}
        {schedule.length > 1 && <p className="cc-muted">{t("cc.schedule.firstWins")}</p>}
      </section>

      {state.error && <p className="cc-error" role="alert">{state.error}</p>}
    </div>
  );
}

/** Display name for an outfit id, with the built-in default outfit named. */
export function outfitDisplayName(wardrobe: PetWardrobeSnapshot, id: string, t: Translate): string {
  if (id === defaultOutfitId) return t("pets.wardrobe.defaultOutfit");
  return wardrobe.outfits.find((outfit) => outfit.id === id)?.displayName ?? id;
}

function RuleEditor({ draft, outfitIds, outfitName, saving, locale, t, onChange, onCancel, onSave }: {
  readonly draft: OutfitRuleDraft;
  readonly outfitIds: readonly string[];
  readonly outfitName: (id: string) => string;
  readonly saving: boolean;
  readonly locale: string;
  readonly t: Translate;
  readonly onChange: (draft: OutfitRuleDraft) => void;
  readonly onCancel: () => void;
  readonly onSave: (rule: WardrobeRule) => void;
}) {
  const result = ruleFromDraft(draft);
  const set = (patch: Partial<OutfitRuleDraft>): void => onChange({ ...draft, ...patch });
  const months = useMemo(
    () => Array.from({ length: 12 }, (_, month) => new Intl.DateTimeFormat(locale, { month: "short" }).format(new Date(2000, month, 1))),
    [locale],
  );
  const dayNames = useMemo(
    () => weekdays.map((_, index) => new Intl.DateTimeFormat(locale, { weekday: "short" }).format(new Date(2023, 0, 1 + index))),
    [locale],
  );

  return (
    <div className="cc-rule-editor">
      <div className="cc-rule-editor-row">
        <span className="cc-rule-editor-label">{t("cc.schedule.wear")}</span>
        <div className="cc-chip-row">
          {outfitIds.map((id) => (
            <button
              key={id}
              type="button"
              className={`cc-chip ${draft.outfit === id ? "active" : ""}`}
              aria-pressed={draft.outfit === id}
              onClick={() => set({ outfit: id })}
            >
              {outfitName(id)}
            </button>
          ))}
        </div>
      </div>

      <ConditionRow label={t("cc.schedule.atTimes")} enabled={draft.useTime} onToggle={(useTime) => set({ useTime })}>
        <input className="cc-input" type="time" value={draft.timeFrom} aria-label={t("cc.schedule.from")} onChange={(event) => set({ timeFrom: event.target.value })} />
        <span>–</span>
        <input className="cc-input" type="time" value={draft.timeTo} aria-label={t("cc.schedule.to")} onChange={(event) => set({ timeTo: event.target.value })} />
      </ConditionRow>

      <ConditionRow label={t("cc.schedule.onDays")} enabled={draft.useDays} onToggle={(useDays) => set({ useDays })}>
        <div className="cc-chip-row">
          {weekdays.map((day, index) => {
            const active = draft.days.includes(day);
            return (
              <button
                key={day}
                type="button"
                className={`cc-chip ${active ? "active" : ""}`}
                aria-pressed={active}
                onClick={() => {
                  const days = active ? draft.days.filter((candidate) => candidate !== day) : [...draft.days, day];
                  set({ days });
                }}
              >
                {dayNames[index]}
              </button>
            );
          })}
        </div>
      </ConditionRow>

      <ConditionRow label={t("cc.schedule.betweenDates")} enabled={draft.useDates} onToggle={(useDates) => set({ useDates })}>
        <MonthDayInput months={months} value={draft.dateFrom} label={t("cc.schedule.from")} onChange={(dateFrom) => set({ dateFrom })} />
        <span>–</span>
        <MonthDayInput months={months} value={draft.dateTo} label={t("cc.schedule.to")} onChange={(dateTo) => set({ dateTo })} />
      </ConditionRow>

      {!result.ok && <p className="cc-muted">{t(result.reason)}</p>}
      <div className="cc-rule-editor-actions">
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
          {t("cc.schedule.saveRule")}
        </Button>
      </div>
    </div>
  );
}

function ConditionRow({ label, enabled, onToggle, children }: {
  readonly label: string;
  readonly enabled: boolean;
  readonly onToggle: (enabled: boolean) => void;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="cc-rule-editor-row">
      <button type="button" className="cc-switch" role="switch" aria-checked={enabled} aria-label={label} onClick={() => onToggle(!enabled)} />
      <span className="cc-rule-editor-label">{label}</span>
      {enabled && <div className="cc-rule-editor-inline">{children}</div>}
    </div>
  );
}

function MonthDayInput({ months, value, label, onChange }: {
  readonly months: readonly string[];
  readonly value: string;
  readonly label: string;
  readonly onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const [month, day] = value.split("-");
  const daysInMonth = new Date(2000, Number(month), 0).getDate();
  const monthOptions = months.map((name, index) => ({ value: String(index + 1).padStart(2, "0"), label: name }));
  const dayOptions = Array.from({ length: daysInMonth }, (_, index) => {
    const value = String(index + 1).padStart(2, "0");
    return { value, label: String(index + 1) };
  });
  return (
    <span className="cc-month-day" role="group" aria-label={label}>
      <Select
        label={t("cc.schedule.monthOf", { label })}
        value={month}
        options={monthOptions}
        onChange={(nextMonth) => {
          const maxDay = new Date(2000, Number(nextMonth), 0).getDate();
          const nextDay = String(Math.min(Number(day), maxDay)).padStart(2, "0");
          onChange(`${nextMonth}-${nextDay}`);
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

function IconButton({ label, disabled, onClick, children }: {
  readonly label: string;
  readonly disabled?: boolean;
  readonly onClick: () => void;
  readonly children: React.ReactNode;
}) {
  return (
    <button type="button" className="cc-icon-button" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}

const maxRules = 32;

function toggleRule(rule: WardrobeRule, enabled: boolean): WardrobeRule {
  const { enabled: _previous, ...rest } = rule;
  return enabled ? rest : { ...rest, enabled: false };
}

function move<T>(items: readonly T[], index: number, delta: number): T[] {
  const next = [...items];
  const [item] = next.splice(index, 1);
  next.splice(index + delta, 0, item);
  return next;
}
