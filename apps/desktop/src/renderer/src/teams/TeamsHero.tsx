import { IconDroplet, IconMoodSmile, IconPaw, IconPuzzle, type Icon } from "@tabler/icons-react";
import { useState } from "react";

import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { TeamPet, type TeamPetPose } from "./TeamPet.js";

interface TeamsOffer {
  readonly pose: TeamPetPose;
  readonly icon: Icon;
  readonly tone: string;
  readonly titleKey: string;
  readonly bodyKey: string;
  /** What the pet says while this offer is on stage. */
  readonly speechKey: string;
}

/** Everything a company gets. All of it is always readable; the pet acts out one at a time. */
const offers: readonly TeamsOffer[] = [
  {
    pose: "drink",
    icon: IconDroplet,
    tone: "sky",
    titleKey: "cc.teams.offer.breaks.title",
    bodyKey: "cc.teams.offer.breaks.body",
    speechKey: "cc.teams.offer.breaks.speech",
  },
  {
    pose: "listen",
    icon: IconMoodSmile,
    tone: "peach",
    titleKey: "cc.teams.offer.checkins.title",
    bodyKey: "cc.teams.offer.checkins.body",
    speechKey: "cc.teams.demo.question",
  },
  {
    pose: "mascot",
    icon: IconPaw,
    tone: "mint",
    titleKey: "cc.teams.offer.mascot.title",
    bodyKey: "cc.teams.offer.mascot.body",
    speechKey: "cc.teams.offer.mascot.speech",
  },
  {
    pose: "talk",
    icon: IconPuzzle,
    tone: "lilac",
    titleKey: "cc.teams.offer.plugins.title",
    bodyKey: "cc.teams.offer.plugins.body",
    speechKey: "cc.teams.offer.plugins.speech",
  },
];

/**
 * Moves through the offers until the visitor picks one. The progress bar of the
 * offer on stage is the clock: it asks for the next one when it is full. It has
 * no animation for people who prefer less motion, so nothing moves for them.
 */
function useOfferOnStage() {
  const [index, setIndex] = useState(0);
  const [isAutomatic, setIsAutomatic] = useState(true);

  const showNext = () => {
    setIndex((current) => (current + 1) % offers.length);
  };

  const pick = (next: number) => {
    setIsAutomatic(false);
    setIndex(next);
  };

  return { index, isAutomatic, showNext, pick };
}

export function TeamsHero({ onRequestAccess }: { readonly onRequestAccess: () => void }) {
  const { t } = useI18n();
  const { index, isAutomatic, showNext, pick } = useOfferOnStage();
  const offer = offers[index];

  return (
    <section className="cc-teams-hero" data-pet-tone="sky">
      <div className="cc-teams-hero-copy">
        <h1>{t("cc.teams.intro.title")}</h1>
        <p>{t("cc.teams.intro.body")}</p>
        <Button onClick={onRequestAccess}>{t("cc.teams.request.cta")}</Button>
        <small>{t("cc.teams.intro.note")}</small>
      </div>

      <div className="cc-teams-hero-art" aria-hidden="true">
        <img src="teams/desk.webp" alt="" draggable={false} fetchPriority="high" />
        <TeamPet pose={offer.pose} />
        <span key={offer.speechKey} className="cc-teams-hero-speech">{t(offer.speechKey)}</span>
      </div>

      <div className="cc-teams-offers">
        {offers.map((item, itemIndex) => {
          const isOnStage = itemIndex === index;
          const OfferIcon = item.icon;

          return (
            <button
              key={item.titleKey}
              type="button"
              data-pet-tone={item.tone}
              aria-pressed={isOnStage}
              onClick={() => pick(itemIndex)}
            >
              <span className="cc-teams-offer-icon" aria-hidden="true">
                <OfferIcon size={20} />
              </span>
              <strong>{t(item.titleKey)}</strong>
              <span>{t(item.bodyKey)}</span>
              <span className="cc-teams-offer-progress" aria-hidden="true">
                {isOnStage && (
                  <i className={isAutomatic ? "is-running" : undefined} onAnimationEnd={showNext} />
                )}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
