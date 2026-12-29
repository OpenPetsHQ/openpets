// Renderer-side wardrobe shapes and pure helpers for the outfit schedule.
// Authoritative types are imported from `../../../pet-wardrobe-types.js`.

import type {
  PetWardrobeSnapshot,
  PetWardrobeUpdate,
} from "../../../pets/pet-wardrobe-types.js";
import { findActiveOutfitRuleIndex, type OutfitScheduleRule } from "@open-pets/pet-format/wardrobe";

export type { PetWardrobeSnapshot, PetWardrobeUpdate };
export type WardrobeRule = OutfitScheduleRule;

export const defaultOutfitId = "default";
export const weekdays = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
export type Weekday = typeof weekdays[number];

export type OutfitRuleDraft = {
  readonly outfit: string;
  readonly useTime: boolean;
  readonly timeFrom: string;
  readonly timeTo: string;
  /** All seven days means every day. */
  readonly days: readonly Weekday[];
  readonly useDates: boolean;
  readonly dateFrom: string;
  readonly dateTo: string;
  readonly enabled: boolean;
};

export function emptyRuleDraft(outfit: string): OutfitRuleDraft {
  return {
    outfit,
    useTime: true,
    timeFrom: "21:00",
    timeTo: "07:00",
    days: weekdays,
    useDates: false,
    dateFrom: "12-20",
    dateTo: "12-26",
    enabled: true,
  };
}

export function ruleDraftFromRule(rule: WardrobeRule): OutfitRuleDraft {
  const base = emptyRuleDraft(rule.outfit);
  return {
    ...base,
    useTime: Boolean(rule.when.time),
    timeFrom: rule.when.time?.from ?? base.timeFrom,
    timeTo: rule.when.time?.to ?? base.timeTo,
    days: rule.when.days ?? base.days,
    useDates: Boolean(rule.when.dates),
    dateFrom: rule.when.dates?.from ?? base.dateFrom,
    dateTo: rule.when.dates?.to ?? base.dateTo,
    enabled: rule.enabled !== false,
  };
}

/** Build a rule from the editor draft, or the i18n key explaining why it is not valid yet. */
export function ruleFromDraft(draft: OutfitRuleDraft): { readonly ok: true; readonly rule: WardrobeRule } | { readonly ok: false; readonly reason: string } {
  const everyDay = draft.days.length === weekdays.length;
  if (!draft.useTime && everyDay && !draft.useDates) return { ok: false, reason: "pets.wardrobe.error.noCondition" };
  if (draft.useTime && (!draft.timeFrom || !draft.timeTo || draft.timeFrom === draft.timeTo)) return { ok: false, reason: "pets.wardrobe.error.time" };
  if (draft.days.length === 0) return { ok: false, reason: "pets.wardrobe.error.days" };
  return {
    ok: true,
    rule: {
      outfit: draft.outfit,
      when: {
        ...(draft.useTime ? { time: { from: draft.timeFrom, to: draft.timeTo } } : {}),
        ...(!everyDay ? { days: weekdays.filter((day) => draft.days.includes(day)) } : {}),
        ...(draft.useDates ? { dates: { from: draft.dateFrom, to: draft.dateTo } } : {}),
      },
      ...(draft.enabled ? {} : { enabled: false as const }),
    },
  };
}

/** Display name for an outfit id, with the built-in default outfit named. */
export function outfitDisplayName(wardrobe: PetWardrobeSnapshot, id: string, t: (key: string) => string): string {
  if (id === defaultOutfitId) return t("pets.wardrobe.defaultOutfit");
  return wardrobe.outfits.find((outfit) => outfit.id === id)?.displayName ?? id;
}

/** Outfits the user still has to unlock; rules naming one leave the pet in its default outfit. */
export function lockedOutfitIds(wardrobe: Pick<PetWardrobeSnapshot, "outfits">): ReadonlySet<string> {
  return new Set(
    wardrobe.outfits
      .filter((outfit) => outfit.unlockState && !outfit.unlockState.unlocked)
      .map((outfit) => outfit.id),
  );
}

export type OutfitDaySegment = {
  readonly outfit: string;
  /** Minutes since midnight; the last segment ends at 1440. */
  readonly from: number;
  readonly to: number;
};

const minutesPerDay = 24 * 60;

/** What the schedule puts the pet in over one local day, as back-to-back segments. */
export function outfitsAcrossDay(
  wardrobe: Pick<PetWardrobeSnapshot, "outfits" | "schedule">,
  day: Date,
): readonly OutfitDaySegment[] {
  const locked = lockedOutfitIds(wardrobe);
  // Within a day, only a rule's start and end time can change the outfit.
  const edges = new Set([0, minutesPerDay]);
  for (const { when } of wardrobe.schedule) {
    if (when.time) {
      edges.add(clockMinutes(when.time.from));
      edges.add(clockMinutes(when.time.to));
    }
  }
  const starts = [...edges].sort((left, right) => left - right);

  const segments: OutfitDaySegment[] = [];
  for (let index = 0; index < starts.length - 1; index += 1) {
    const from = starts[index];
    const to = starts[index + 1];
    const moment = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, from);
    const rule = wardrobe.schedule[findActiveOutfitRuleIndex(wardrobe, wardrobe.schedule, moment)];
    const outfit = rule && !locked.has(rule.outfit) ? rule.outfit : defaultOutfitId;
    const previous = segments.at(-1);
    if (previous?.outfit === outfit) {
      segments[segments.length - 1] = { ...previous, to };
    } else {
      segments.push({ outfit, from, to });
    }
  }
  return segments;
}

function clockMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

/** Human summary such as "Weekends, 22:00–07:00" in the viewer's locale. */
export function describeOutfitRule(rule: WardrobeRule, locale: string, t: (key: string) => string): string {
  const parts: string[] = [];
  if (rule.when.dates) parts.push(`${formatMonthDay(rule.when.dates.from, locale)} – ${formatMonthDay(rule.when.dates.to, locale)}`);
  if (rule.when.days) {
    parts.push(describeDays(rule.when.days, locale, t));
  } else if (!rule.when.dates) {
    parts.push(t("pets.wardrobe.days.everyDay"));
  }
  if (rule.when.time) parts.push(`${rule.when.time.from}–${rule.when.time.to}`);
  return parts.join(", ");
}

function describeDays(days: readonly Weekday[], locale: string, t: (key: string) => string): string {
  const key = [...days].sort((a, b) => weekdays.indexOf(a) - weekdays.indexOf(b)).join(",");
  if (key === weekdays.join(",")) return t("pets.wardrobe.days.everyDay");
  if (key === "mon,tue,wed,thu,fri") return t("pets.wardrobe.days.weekdays");
  if (key === "sun,sat") return t("pets.wardrobe.days.weekends");
  const format = new Intl.DateTimeFormat(locale, { weekday: "short" });
  // 2023-01-01 was a Sunday, so day offsets line up with `weekdays`.
  return days.map((day) => format.format(new Date(2023, 0, 1 + weekdays.indexOf(day)))).join(", ");
}

function formatMonthDay(value: string, locale: string): string {
  const [month, day] = value.split("-").map(Number);
  // A leap year keeps Feb 29 representable.
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(new Date(2000, month - 1, day));
}
/** Full-package URLs are content-addressed; installed catalog source records the chosen URL. */
export function hasCatalogPetExtrasUpdate(installedZip: string | undefined, fullZip: string | undefined): boolean {
  return Boolean(installedZip && fullZip && installedZip !== fullZip);
}
