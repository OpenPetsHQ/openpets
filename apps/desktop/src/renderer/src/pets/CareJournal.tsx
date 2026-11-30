import React, { useEffect, useMemo, useState } from "react";

import type { CareJournalMemory, CareJournalSnapshot } from "../../../care-journal.js";
import type { PetAnimationEntry, PetAnimationSubject } from "../../../pet-animation-catalog-types.js";
import { PetPreviewCard, safePetImage } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import type { PetDetailPet } from "./PetDetailPage.js";
import "./care-journal.css";

export type LoadCareJournal = (companionId: string) => Promise<CareJournalSnapshot>;

function useCareJournal(companionId: string, load: LoadCareJournal) {
  const [journal, setJournal] = useState<CareJournalSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let alive = true;
    let pending = false;
    const refresh = async () => {
      if (!alive || pending || document.visibilityState === "hidden") return;
      pending = true;
      try {
        const snapshot = await load(companionId);
        if (alive) {
          setJournal(snapshot);
          setFailed(false);
        }
      } catch {
        if (alive) setFailed(true);
      } finally {
        pending = false;
      }
    };

    void refresh();
    const timer = window.setInterval(refresh, 5_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [companionId, load, retry]);

  return { journal, failed, refresh: () => setRetry((value) => value + 1) };
}

function spotLabel(point: { readonly x: number; readonly y: number }): string {
  const vertical = point.y < 0.5 ? "upper" : "lower";
  const horizontal = point.x < 0.42 ? "left" : point.x > 0.58 ? "right" : "middle";
  return `cc.careJournal.spot.${vertical}.${horizontal}`;
}

function memoryArt(id: CareJournalMemory["id"]): string {
  if (id.startsWith("heart:")) return "♥";
  if (id.startsWith("reunion:")) return "✦";
  switch (id) {
    case "first:feed": case "favorite": case "treat-time":
      return "🍪";
    case "first:pet": case "sweet-spot":
      return "♥";
    case "first:play":
      return "●";
    case "first:nap":
      return "z z";
    case "first-gift":
      return "✦";
    default:
      return "★";
  }
}

function memorySubject(id: CareJournalMemory["id"]): PetAnimationSubject {
  if (id.startsWith("heart:")) return { kind: "action", action: "celebrate" };
  switch (id) {
    case "first:feed":
    case "favorite":
    case "treat-time":
      return { kind: "action", action: "eat" };
    case "first:pet":
    case "sweet-spot":
      return { kind: "action", action: "petted" };
    case "first:nap":
      return { kind: "state", state: "resting" };
    case "first:play":
      return { kind: "fetch" };
    case "first-gift":
      return { kind: "action", action: "celebrate" };
    default:
      return { kind: "action", action: "greet" };
  }
}

function memoryPoster(id: CareJournalMemory["id"], entries: readonly PetAnimationEntry[]): string | undefined {
  const subject = memorySubject(id);
  for (const { subject: candidate, preview } of entries) {
    if (preview?.format !== "motion") continue;
    const matches = (candidate.kind === "action" && subject.kind === "action" && candidate.action === subject.action)
      || (candidate.kind === "state" && subject.kind === "state" && candidate.state === subject.state)
      || (candidate.kind === "fetch" && subject.kind === "fetch");
    if (matches) return safePetImage(preview.posterUrl);
  }
}

function MemoryPhoto({ pet, name, id, entries }: {
  readonly pet: PetDetailPet;
  readonly name: string;
  readonly id: CareJournalMemory["id"];
  readonly entries: readonly PetAnimationEntry[];
}) {
  const poster = memoryPoster(id, entries);
  const [failedPoster, setFailedPoster] = useState<string | null>(null);
  const artwork = pet.previewFormat === "image"
    ? pet.preview ?? pet.spritesheet
    : pet.spritesheet ?? pet.preview;
  return (
    <div className="cc-care-journal-photo" aria-hidden="true">
      {poster && poster !== failedPoster ? (
        <img
          className="cc-care-journal-pose"
          src={poster}
          alt=""
          onError={() => setFailedPoster(poster)}
        />
      ) : (
        <PetPreviewCard
          src={artwork}
          label={name}
          spriteLayout={pet.spriteLayout}
          previewFormat={pet.previewFormat}
          previewWidth={pet.previewWidth}
          previewHeight={pet.previewHeight}
          size="thumb"
        />
      )}
      <span className="cc-care-journal-stamp">{memoryArt(id)}</span>
    </div>
  );
}

export function CareJournal({ companionId, name, pet, entries, load }: {
  readonly companionId: string;
  readonly name: string;
  readonly pet: PetDetailPet;
  readonly entries: readonly PetAnimationEntry[];
  readonly load: LoadCareJournal;
}) {
  const { t, locale } = useI18n();
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }), [locale]);
  const { journal, failed, refresh } = useCareJournal(companionId, load);
  const bond = journal?.bond;

  return (
    <section id="cc-pet-journal-panel" className="cc-care-journal" aria-labelledby="cc-pet-journal-tab" role="tabpanel">
      <header className="cc-care-journal-heading">
        <h2>{t("cc.careJournal.title", { name })}</h2>
        {bond && (
          <div className="cc-care-journal-hearts" role="img" aria-label={t("cc.careJournal.hearts", { count: bond.hearts })}>
            {Array.from({ length: 10 }, (_, index) => (
              <span aria-hidden="true" key={index} data-earned={index < bond.hearts}>
                {index < bond.hearts ? "♥" : "♡"}
              </span>
            ))}
          </div>
        )}
      </header>
      {failed && (
        <div className="cc-care-journal-message" role="status">
          <p>{t("cc.careJournal.failed")}</p>
          <Button variant="secondary" size="compact" onClick={refresh}>{t("cc.careJournal.retry")}</Button>
        </div>
      )}
      {!journal && !failed && <p role="status">{t("cc.careJournal.loading")}</p>}
      {journal && !bond && (
        <p className="cc-care-journal-message">
          {t(journal.enabled ? "cc.careJournal.locked" : "cc.careJournal.disabled", { name })}
        </p>
      )}
      {bond && (
        <>
          <dl className="cc-care-journal-facts">
            <div>
              <dt>{t("cc.careJournal.daysTogether")}</dt>
              <dd>{bond.daysTogether}</dd>
            </div>
            {bond.trait && (
              <div>
                <dt>{t("cc.careJournal.trait")}</dt>
                <dd>{t(`cc.careJournal.trait.${bond.trait}`)}</dd>
              </div>
            )}
            {bond.favoriteTreat && (
              <div>
                <dt>{t("cc.careJournal.favoriteTreat")}</dt>
                <dd>{t(`cc.careJournal.treat.${bond.favoriteTreat}`)}</dd>
              </div>
            )}
            {bond.favoriteTime && (
              <div>
                <dt>{t("cc.careJournal.favoriteTime")}</dt>
                <dd>{t(`cc.careJournal.time.${bond.favoriteTime}`)}</dd>
              </div>
            )}
            {bond.sweetSpot && (
              <div>
                <dt>{t("cc.careJournal.sweetSpot")}</dt>
                <dd>{t(spotLabel(bond.sweetSpot))}</dd>
              </div>
            )}
            {bond.hearts === 10 && (
              <div>
                <dt>{t("cc.careJournal.accessory")}</dt>
                <dd>{t(bond.wearsBandana ? "cc.careJournal.bandanaWearing" : "cc.careJournal.bandanaUnlocked")}</dd>
              </div>
            )}
          </dl>

          {bond.memories.length > 0 && (
            <section aria-labelledby="care-journal-memories">
              <h3 id="care-journal-memories">{t("cc.careJournal.memories")}</h3>
              <ol className="cc-care-journal-memories">
                {bond.memories.map((memory) => {
                  const title = memory.id.startsWith("heart:")
                    ? t("cc.careJournal.memory.heart", { count: Number(memory.id.slice(6)) })
                    : t(`cc.careJournal.memory.${memory.id}`);
                  return (
                    <li key={memory.id}>
                      <article className="cc-care-journal-polaroid">
                        <MemoryPhoto pet={pet} name={name} id={memory.id} entries={entries} />
                        <h4>{title}</h4>
                        <time dateTime={new Date(memory.at).toISOString()}>{dateFormat.format(memory.at)}</time>
                      </article>
                    </li>
                  );
                })}
              </ol>
            </section>
          )}
        </>
      )}
    </section>
  );
}
