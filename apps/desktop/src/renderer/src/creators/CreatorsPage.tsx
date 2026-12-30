import React, { useState } from "react";
import { IconBulb, IconChevronLeft, IconHeart, IconSignature } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { CreatorKind } from "../../../creators/creator-request-contract.js";
import { Button } from "../components/ui/Button.js";
import { LinkTile, LinkTiles } from "../components/ui/LinkTile.js";
import { useI18n } from "../i18n.js";
import { CreatorRequestDialog } from "./CreatorRequestDialog.js";
import "./creators-page.css";

const offers = [
  {
    kind: "creator",
    art: "fans.webp",
    tone: "peach",
    titleKey: "cc.creators.offer.creator.title",
    bodyKey: "cc.creators.offer.creator.body",
  },
  {
    kind: "artist",
    art: "artists.webp",
    tone: "lilac",
    titleKey: "cc.creators.offer.artist.title",
    bodyKey: "cc.creators.offer.artist.body",
  },
  {
    kind: "brand",
    art: "brands.webp",
    tone: "mint",
    titleKey: "cc.creators.offer.brand.title",
    bodyKey: "cc.creators.offer.brand.body",
  },
] as const satisfies readonly { readonly kind: CreatorKind; readonly [key: string]: string }[];

const expectations = [
  {
    icon: <IconSignature size={18} />,
    titleKey: "cc.creators.look.rights.title",
    bodyKey: "cc.creators.look.rights.body",
  },
  {
    icon: <IconHeart size={18} />,
    titleKey: "cc.creators.look.people.title",
    bodyKey: "cc.creators.look.people.body",
  },
  {
    icon: <IconBulb size={18} />,
    titleKey: "cc.creators.look.idea.title",
    bodyKey: "cc.creators.look.idea.body",
  },
] as const;

const stepKeys = [
  "cc.creators.next.send",
  "cc.creators.next.review",
  "cc.creators.next.preview",
  "cc.creators.next.launch",
] as const;

/** For people with an audience or a character: what OpenPets offers them and how to propose something. */
export function CreatorsPage({ api, backLabel, onBack, onOpenStudio }: {
  readonly api: Pick<ControlCenterApi, "sendCreatorRequest">;
  readonly backLabel: string;
  readonly onBack: () => void;
  readonly onOpenStudio: () => void;
}): React.ReactElement {
  const { t } = useI18n();
  const [kind, setKind] = useState<CreatorKind>("creator");
  const [isRequesting, setIsRequesting] = useState(false);

  function openRequest(nextKind: CreatorKind) {
    setKind(nextKind);
    setIsRequesting(true);
  }

  return (
    <div className="cc-page cc-creators">
      <button type="button" className="cc-back" onClick={onBack}>
        <IconChevronLeft aria-hidden="true" />
        {backLabel}
      </button>

      <section className="cc-creators-hero" data-pet-tone="sky">
        <div className="cc-creators-hero-copy">
          <h1>{t("cc.creators.title")}</h1>
          <p>{t("cc.creators.body")}</p>
          <Button onClick={() => openRequest("creator")}>{t("cc.creators.cta")}</Button>
          <small>{t("cc.creators.note")}</small>
        </div>
        <img src="creators/hero.webp" alt="" draggable={false} fetchPriority="high" />
      </section>

      <ul className="cc-creators-offers">
        {offers.map((offer) => (
          <li key={offer.kind}>
            <button type="button" onClick={() => openRequest(offer.kind)}>
              <span className="cc-creators-offer-art" data-pet-tone={offer.tone}>
                <img src={`creators/${offer.art}`} alt="" loading="lazy" draggable={false} />
              </span>
              <span className="cc-creators-offer-copy">
                <strong>{t(offer.titleKey)}</strong>
                <span>{t(offer.bodyKey)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>

      <div className="cc-creators-details">
        <section>
          <h2>{t("cc.creators.look.title")}</h2>
          <ul className="cc-creators-look">
            {expectations.map((item) => (
              <li key={item.titleKey}>
                <span className="cc-panel-icon" aria-hidden="true">{item.icon}</span>
                <div>
                  <strong>{t(item.titleKey)}</strong>
                  <p>{t(item.bodyKey)}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2>{t("cc.creators.next.title")}</h2>
          <ol className="cc-creators-steps">
            {stepKeys.map((key) => <li key={key}>{t(key)}</li>)}
          </ol>
        </section>
      </div>

      <LinkTiles>
        <LinkTile
          art="studio/egg-hatching.webp"
          tone="lilac"
          title={t("cc.creators.studio.title")}
          body={t("cc.creators.studio.body")}
          action={t("cc.creators.studio.action")}
          onClick={onOpenStudio}
        />
      </LinkTiles>

      <CreatorRequestDialog
        isOpen={isRequesting}
        kind={kind}
        onKindChange={setKind}
        onClose={() => setIsRequesting(false)}
        onSend={(request) => api.sendCreatorRequest(request)}
      />
    </div>
  );
}
