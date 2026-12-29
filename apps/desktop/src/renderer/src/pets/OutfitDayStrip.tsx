import React, { useEffect, useState } from "react";

import { OutfitPicture } from "./OutfitPicture.js";
import type { PetDetailPet, PetDetailTranslate } from "./pet-detail-types.js";
import {
  defaultOutfitId,
  outfitDisplayName,
  outfitsAcrossDay,
  type PetWardrobeSnapshot,
} from "./wardrobe-state.js";

const minutesPerDay = 24 * 60;
const hourMarks = [0, 6, 12, 18, 24];
/** Shorter stretches have no room for the pet's picture. */
const minPictureMinutes = 120;

/** Today from midnight to midnight, showing which outfit the pet has on when. */
export function OutfitDayStrip({ pet, wardrobe, locale, t }: {
  readonly pet: PetDetailPet;
  readonly wardrobe: PetWardrobeSnapshot;
  readonly locale: string;
  readonly t: PetDetailTranslate;
}) {
  const now = useCurrentMinute();
  const minuteOfDay = now.getHours() * 60 + now.getMinutes();
  const today = new Intl.DateTimeFormat(locale, { weekday: "long", month: "short", day: "numeric" }).format(now);

  return (
    <div className="cc-day-strip">
      <div className="cc-day-strip-head">
        <strong>{t("cc.schedule.today")}</strong>
        <span>{today}</span>
      </div>
      <div className="cc-day-strip-bar">
        {outfitsAcrossDay(wardrobe, now).map((segment) => {
          const name = outfitDisplayName(wardrobe, segment.outfit, t);
          const minutes = segment.to - segment.from;
          return (
            <span
              key={segment.from}
              className={`cc-day-strip-segment ${segment.outfit === defaultOutfitId ? "" : "is-outfit"}`}
              style={{ flexGrow: minutes }}
              title={`${name}, ${formatClock(segment.from)}–${formatClock(segment.to)}`}
            >
              {minutes >= minPictureMinutes && (
                <OutfitPicture pet={pet} wardrobe={wardrobe} outfitId={segment.outfit} label={name} />
              )}
            </span>
          );
        })}
        <span
          className="cc-day-strip-now"
          style={{ left: `${(minuteOfDay / minutesPerDay) * 100}%` }}
          aria-hidden="true"
        />
      </div>
      <div className="cc-day-strip-hours" aria-hidden="true">
        {hourMarks.map((hour) => (
          <span key={hour} style={{ left: `${(hour / 24) * 100}%` }}>{formatClock(hour * 60)}</span>
        ))}
      </div>
    </div>
  );
}

function useCurrentMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

function formatClock(minutes: number): string {
  const hours = String(Math.floor(minutes / 60)).padStart(2, "0");
  return `${hours}:${String(minutes % 60).padStart(2, "0")}`;
}
