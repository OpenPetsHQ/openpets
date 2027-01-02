import React from "react";
import { IconLogin, IconSparkles } from "@tabler/icons-react";

import { STUDIO_STYLE_IDS, studioPetPrice, type StudioKindCosts } from "../../../studio/studio-billing-contract.js";
import { Button } from "../components/ui/Button.js";
import { LinkTile, LinkTiles } from "../components/ui/LinkTile.js";
import { useI18n } from "../i18n.js";
import { CreditCost } from "./CreditCost.js";
import { studioArtUrl, studioStyleArtUrl, type StudioArtFile } from "./studio-art.js";
import { studioStyleLabelKeys } from "./studio-labels.js";

const steps: readonly { readonly art: StudioArtFile; readonly titleKey: string; readonly bodyKey: string }[] = [
  {
    art: "step-describe.webp",
    titleKey: "cc.studio.steps.describe",
    bodyKey: "cc.studio.steps.describeCaption",
  },
  {
    art: "look-2.webp",
    titleKey: "cc.studio.steps.choose",
    bodyKey: "cc.studio.steps.chooseCaption",
  },
  {
    art: "step-home.webp",
    titleKey: "cc.studio.steps.install",
    bodyKey: "cc.studio.steps.installCaption",
  },
];

/** Studio before the first pet: what it makes, how, and what it costs. */
export function StudioWelcome({ signedIn, kindCosts, onCreate, onSignIn, onBrowsePets, onOpenCreators }: {
  readonly signedIn: boolean;
  readonly kindCosts: StudioKindCosts;
  readonly onCreate: () => void;
  readonly onSignIn: () => void;
  readonly onBrowsePets: () => void;
  readonly onOpenCreators: () => void;
}) {
  const { t } = useI18n();

  return (
    <div className="cc-studio-welcome">
      <section className="cc-studio-intro">
        <div className="cc-studio-intro-copy">
          <h1>{signedIn ? t("cc.studio.empty.title") : t("cc.studio.signedOut.title")}</h1>
          <p>{t("cc.studio.empty.body")}</p>
          <p>{t(kindCosts.motion || kindCosts.pixel ? "cc.studio.kinds" : "cc.studio.kindsSoon")}</p>
          <div className="cc-actions">
            {signedIn ? (
              <Button icon={<IconSparkles size={16} />} onClick={onCreate}>{t("cc.studio.createCta")}</Button>
            ) : (
              <Button icon={<IconLogin size={16} />} onClick={onSignIn}>{t("cc.studio.signedOut.cta")}</Button>
            )}
            <Button variant="secondary" onClick={onBrowsePets}>{t("cc.studio.empty.browseFree")}</Button>
          </div>
          <ul className="cc-studio-prices">
            <li>{t("cc.studio.price.look")}<CreditCost amount={kindCosts.classic.look} /></li>
            <li>{t("cc.credits.uses.pet")}<CreditCost amount={studioPetPrice(kindCosts.classic)} /></li>
            {kindCosts.pixel && (
              <li>{t("cc.credits.uses.pixelPet")}<CreditCost amount={studioPetPrice(kindCosts.pixel)} /></li>
            )}
            {kindCosts.motion && (
              <li>{t("cc.credits.uses.motionPet")}<CreditCost amount={studioPetPrice(kindCosts.motion)} /></li>
            )}
            <li>{t("cc.studio.price.refund")}</li>
          </ul>
        </div>
        <img
          className="cc-studio-intro-art"
          src={studioArtUrl("studio-hero.webp")}
          alt=""
          draggable={false}
          fetchPriority="high"
        />
      </section>

      <ol className="cc-studio-how">
        {steps.map((step, index) => (
          <li key={step.titleKey}>
            <img src={studioArtUrl(step.art)} alt="" loading="lazy" draggable={false} />
            <div>
              <strong>{index + 1}. {t(step.titleKey)}</strong>
              <span>{t(step.bodyKey)}</span>
            </div>
          </li>
        ))}
      </ol>

      <section className="cc-studio-gallery">
        <h2>{t("cc.studio.welcome.styles")}</h2>
        <ul>
          {STUDIO_STYLE_IDS.filter((styleId) => styleId !== "auto").map((styleId) => (
            <li key={styleId}>
              <img src={studioStyleArtUrl(styleId)} alt="" loading="lazy" draggable={false} />
              <span>{t(studioStyleLabelKeys[styleId])}</span>
            </li>
          ))}
        </ul>
      </section>

      <LinkTiles>
        <LinkTile
          art="studio/look-1.webp"
          tone="lilac"
          title={t("cc.remix.entry.title")}
          body={t("cc.remix.entry.body")}
          action={t("cc.remix.entry.action")}
          onClick={onBrowsePets}
        />
        <LinkTile
          art="creators/brands.webp"
          tone="peach"
          title={t("cc.creators.entry.title")}
          body={t("cc.creators.entry.body")}
          action={t("cc.creators.entry.action")}
          onClick={onOpenCreators}
        />
      </LinkTiles>
    </div>
  );
}
