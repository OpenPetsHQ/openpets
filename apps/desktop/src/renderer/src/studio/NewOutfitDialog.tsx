import React, { useId, useRef, useState } from "react";
import { IconX } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import {
  STUDIO_PROJECT_LIMITS,
  type StudioActionCosts,
  type StudioProjectSummary,
} from "../../../studio/studio-billing-contract.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice } from "../shell/page-kit.js";
import { CreditCost } from "./CreditCost.js";
import { LookCountPicker } from "./LookCountPicker.js";
import { MakeoverPet } from "./MakeoverPet.js";
import { listOutfitIdeas, outfitIdeaArtUrl, type OutfitIdea } from "./outfit-ideas.js";
import { findCreatedOutfit, type NewOutfitRequest } from "./pet-makeover.js";
import type { OpenBuyCreditsOptions } from "./use-studio-credits.js";

import "./studio.css";
import "./outfits.css";

/** New clothes for a pet the user already has: their own words, or an idea to start from, then the first looks. */
export function NewOutfitDialog({ request, api, balance, costs, projects, onClose, onCreated, onOpenBuyCredits }: {
  readonly request: NewOutfitRequest;
  readonly api: ControlCenterApi;
  /** Null while unknown; Studio then decides whether it is enough. */
  readonly balance: number | null;
  readonly costs: StudioActionCosts;
  readonly projects: readonly StudioProjectSummary[];
  readonly onClose: () => void;
  /** The pet with its new outfit, and the project the outfit is drawn in. */
  readonly onCreated: (pet: StudioProjectSummary, outfitProjectId: string) => void;
  readonly onOpenBuyCredits: (options: OpenBuyCreditsOptions) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const introId = useId();
  const ideasId = useId();
  const nameId = useId();
  const wearsId = useId();

  const [name, setName] = useState("");
  const [wears, setWears] = useState("");
  const [looks, setLooks] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  const looksCost = looks * costs.look;
  const ideas = listOutfitIdeas();
  // An idea replaces the text, so it is only offered while there are no words of the user's own to lose.
  const offersIdeas = wears.trim() === "" || ideas.some((idea) => wears === t(idea.wearsKey));
  const canAfford = balance === null || balance >= looksCost;

  const fillIdea = (idea: OutfitIdea) => {
    setName(t(idea.nameKey));
    setWears(t(idea.wearsKey));
    setError(null);
  };

  const buyThenCreate = () => {
    onOpenBuyCredits({
      need: looksCost,
      resumeLabel: t("cc.studio.create.submit"),
      onResume: (latestBalance) => void create(latestBalance),
    });
  };

  const create = async (latestBalance: number | null) => {
    if (busyRef.current) return;
    const outfit = { name: name.trim(), description: wears.trim(), looks };
    if (!outfit.name || !outfit.description) {
      setError(t("cc.outfits.dialog.needBoth", { name: request.petName }));
      return;
    }
    if (latestBalance !== null && latestBalance < looksCost) {
      buyThenCreate();
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await api.createStudioOutfit(request.target, outfit);
      if (result.ok) {
        onCreated(result.data.pet, result.data.outfit.id);
        return;
      }
      if (result.kind === "insufficient_credits") {
        buyThenCreate();
        return;
      }
      if (result.kind === "offline") {
        const latest = await api.listStudioProjects();
        const created = latest.ok ? findCreatedOutfit(latest.data, projects, outfit.name) : null;
        if (created) {
          onCreated(created.pet, created.outfitProjectId);
          return;
        }
      }
      setError(result.message);
    } catch (err) {
      setError(String((err as Error)?.message ?? err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <AccessibleDialog
      isOpen
      onClose={onClose}
      titleId={titleId}
      descriptionId={introId}
      isBusy={busy}
      className="cc-dialog cc-studio-create"
    >
      <header className="cc-studio-create-head">
        <div>
          <h2 id={titleId}>{t("cc.outfits.dialog.title", { name: request.petName })}</h2>
          <p id={introId}>
            {t(request.target.kind === "gallery" ? "cc.outfits.dialog.copyNote" : "cc.outfits.dialog.body", {
              name: request.petName,
            })}
          </p>
        </div>
        <button
          type="button"
          className="cc-icon-button"
          aria-label={t("common.close")}
          disabled={busy}
          onClick={onClose}
        >
          <IconX size={16} />
        </button>
      </header>

      <form
        className="cc-studio-create-form"
        onSubmit={(event) => {
          event.preventDefault();
          void create(balance);
        }}
      >
        <div className="cc-studio-create-body">
          <div className="cc-studio-create-column cc-makeover-stage">
            <MakeoverPet petName={request.petName} picture={request.picture} />
          </div>

          <div className="cc-studio-create-column cc-makeover-fields">
            <div className="cc-studio-field is-tall">
              <label htmlFor={wearsId}>{t("cc.outfits.dialog.wears", { name: request.petName })}</label>
              <textarea
                id={wearsId}
                data-initial-focus
                rows={5}
                value={wears}
                maxLength={STUDIO_PROJECT_LIMITS.maxOutfitDescription}
                placeholder={t("cc.outfits.dialog.wearsPlaceholder")}
                disabled={busy}
                onChange={(event) => {
                  setWears(event.target.value);
                  setError(null);
                }}
              />
              <div className="cc-outfit-ideas" role="group" aria-labelledby={ideasId}>
                <span id={ideasId}>{t("cc.outfits.dialog.ideas")}</span>
                {ideas.map((idea) => (
                  <button
                    key={idea.id}
                    type="button"
                    className="cc-outfit-idea"
                    disabled={busy || !offersIdeas}
                    onClick={() => fillIdea(idea)}
                  >
                    <img src={outfitIdeaArtUrl(idea.id)} alt="" draggable={false} />
                    <span>{t(idea.nameKey)}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="cc-studio-field">
              <label htmlFor={nameId}>{t("cc.outfits.dialog.name")}</label>
              <input
                id={nameId}
                type="text"
                value={name}
                maxLength={STUDIO_PROJECT_LIMITS.maxOutfitName}
                placeholder={t("cc.outfits.idea.pajamas")}
                disabled={busy}
                onChange={(event) => {
                  setName(event.target.value);
                  setError(null);
                }}
              />
            </div>
            <LookCountPicker value={looks} costs={costs} disabled={busy} onChange={setLooks} />
          </div>
        </div>

        <footer className="cc-studio-create-foot">
          {error && (
            <PageNotice tone="error" onDismiss={() => setError(null)}>
              {error}
            </PageNotice>
          )}
          <div className="cc-studio-create-pay">
            <p>{t("cc.studio.create.thenAnimate", { cost: costs.animate })}</p>
            {canAfford ? (
              <Button type="submit" disabled={busy}>
                {busy ? t("cc.studio.create.submitting") : (
                  <span className="cc-studio-priced">
                    {t("cc.studio.create.submit")}
                    <CreditCost amount={looksCost} />
                  </span>
                )}
              </Button>
            ) : (
              <Button onClick={buyThenCreate}>{t("cc.credits.buy.shortTitle")}</Button>
            )}
          </div>
        </footer>
      </form>
    </AccessibleDialog>
  );
}
