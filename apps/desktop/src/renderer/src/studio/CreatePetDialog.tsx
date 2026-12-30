import React, { useEffect, useId, useRef, useState } from "react";
import { IconArrowsShuffle, IconX } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import {
  STUDIO_PROJECT_LIMITS,
  type StudioActionCosts,
  type StudioProjectSummary,
  type StudioStyleId,
} from "../../../studio/studio-billing-contract.js";
import { AccessibleDialog, ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice } from "../shell/page-kit.js";
import { CreditCost } from "./CreditCost.js";
import { LookCountPicker } from "./LookCountPicker.js";
import { MakeoverPet } from "./MakeoverPet.js";
import { describeRemix, type RemixRequest } from "./pet-makeover.js";
import { PhotoField } from "./PhotoField.js";
import { StylePicker } from "./StylePicker.js";
import { findCreatedProject } from "./studio-project-state.js";
import type { OpenBuyCreditsOptions } from "./use-studio-credits.js";
import { useStagedPhotos } from "./use-staged-photos.js";

import "./studio.css";

/** Leaves room for the description of the pet that is remixed. */
const maxRemixChange = 300;

const suggestedNames = [
  "Mochi",
  "Bean",
  "Pip",
  "Biscuit",
  "Nori",
  "Tofu",
  "Maple",
  "Juniper",
  "Pebble",
  "Sprout",
] as const;

/**
 * Everything a new pet needs on one form: a photo, a description or both, then a
 * style. A remix starts from a published pet instead, and asks what should differ.
 */
export function CreatePetDialog({
  isOpen,
  api,
  balance,
  costs,
  projects,
  remix = null,
  onClose,
  onCreated,
  onOpenBuyCredits,
}: {
  readonly isOpen: boolean;
  readonly api: ControlCenterApi;
  /** Null while unknown; Studio then decides whether it is enough. */
  readonly balance: number | null;
  readonly costs: StudioActionCosts;
  readonly projects: readonly StudioProjectSummary[];
  readonly remix?: RemixRequest | null;
  readonly onClose: () => void;
  readonly onCreated: (project: StudioProjectSummary) => void;
  readonly onOpenBuyCredits: (options: OpenBuyCreditsOptions) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const introId = useId();
  const nameId = useId();
  const conceptId = useId();

  const remixName = remix
    ? t("cc.remix.name", { name: remix.petName }).slice(0, STUDIO_PROJECT_LIMITS.maxName)
    : "";
  const [name, setName] = useState(remixName);
  const [concept, setConcept] = useState("");
  const [style, setStyle] = useState<StudioStyleId>("auto");
  const [looks, setLooks] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  const busyRef = useRef(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const conceptInputRef = useRef<HTMLTextAreaElement>(null);
  const { photos, pick, addFiles, remove } = useStagedPhotos({ api, active: isOpen, onProblem: setError });

  useEffect(() => {
    if (isOpen) return;
    setName("");
    setConcept("");
    setStyle("auto");
    setLooks(1);
    setError(null);
    setConfirmDiscardOpen(false);
  }, [isOpen]);

  const looksCost = looks * costs.look;
  const canAfford = balance === null || balance >= looksCost;
  const hasDraft = name.trim() !== remixName || concept.trim().length > 0 || photos.length > 0;

  const requestClose = (): boolean => {
    if (busyRef.current) return false;
    if (hasDraft) {
      setConfirmDiscardOpen(true);
      return false;
    }
    return true;
  };

  const suggestName = () => {
    const others = suggestedNames.filter((candidate) => candidate !== name.trim());
    setName(others[Math.floor(Math.random() * others.length)] ?? suggestedNames[0]);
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
    const petName = name.trim();
    if (!petName) {
      setError(t("cc.studio.create.needName"));
      nameInputRef.current?.focus();
      return;
    }
    if (remix && !concept.trim() && style === "auto") {
      setError(t("cc.remix.needChange"));
      conceptInputRef.current?.focus();
      return;
    }
    if (!remix && photos.length === 0 && !concept.trim()) {
      setError(t("cc.studio.create.either"));
      conceptInputRef.current?.focus();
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
      const result = await api.createStudioProject({
        name: petName,
        concept: remix ? describeRemix(remix.description, concept) : concept.trim(),
        style,
        looks,
        photoHandles: photos.map((photo) => photo.handle),
        ...(remix ? { remix: remix.source } : {}),
      });
      if (result.ok) {
        onCreated(result.data);
        return;
      }
      if (result.kind === "insufficient_credits") {
        buyThenCreate();
        return;
      }
      if (result.kind === "offline") {
        const knownIds = new Set(projects.map((project) => project.id));
        const latest = await api.listStudioProjects();
        const created = latest.ok ? findCreatedProject(latest.data, knownIds, petName) : null;
        if (created) {
          onCreated(created);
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
    <>
      <AccessibleDialog
        isOpen={isOpen}
        onClose={onClose}
        onRequestClose={requestClose}
        titleId={titleId}
        descriptionId={introId}
        isBusy={busy}
        className="cc-dialog cc-studio-create"
      >
        <header className="cc-studio-create-head">
          <div>
            <h2 id={titleId}>
              {remix ? t("cc.remix.title", { name: remix.petName }) : t("cc.studio.create.title")}
            </h2>
            <p id={introId}>
              {remix ? t("cc.remix.body", { name: remix.petName }) : t("cc.studio.create.either")}
            </p>
          </div>
          <button
            type="button"
            className="cc-icon-button"
            aria-label={t("common.close")}
            disabled={busy}
            onClick={() => {
              if (requestClose()) onClose();
            }}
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
            <div className="cc-studio-create-column">
              {remix ? (
                <MakeoverPet petName={remix.petName} picture={remix.picture} />
              ) : (
                <PhotoField
                  photos={photos}
                  disabled={busy}
                  onPick={() => {
                    setError(null);
                    void pick();
                  }}
                  onDropFiles={(files) => {
                    setError(null);
                    void addFiles(files);
                  }}
                  onRemove={remove}
                />
              )}
              <div className="cc-studio-field">
                <label htmlFor={conceptId}>
                  {t(remix ? "cc.remix.changeLabel" : "cc.studio.create.conceptLabel")}
                </label>
                <textarea
                  ref={conceptInputRef}
                  id={conceptId}
                  data-initial-focus={remix ? true : undefined}
                  rows={5}
                  value={concept}
                  maxLength={remix ? maxRemixChange : STUDIO_PROJECT_LIMITS.maxConcept}
                  placeholder={t(remix ? "cc.remix.changePlaceholder" : "cc.studio.create.conceptPlaceholder")}
                  disabled={busy}
                  onChange={(event) => {
                    setConcept(event.target.value);
                    setError(null);
                  }}
                />
              </div>
            </div>

            <div className="cc-studio-create-column">
              <div className="cc-studio-field">
                <label htmlFor={nameId}>{t("cc.studio.create.nameLabel")}</label>
                <div className="cc-studio-name">
                  <input
                    ref={nameInputRef}
                    id={nameId}
                    type="text"
                    data-initial-focus={remix ? undefined : true}
                    value={name}
                    maxLength={STUDIO_PROJECT_LIMITS.maxName}
                    placeholder={t("cc.studio.create.namePlaceholder")}
                    disabled={busy}
                    onChange={(event) => {
                      setName(event.target.value);
                      setError(null);
                    }}
                  />
                  <button
                    type="button"
                    className="cc-icon-button"
                    aria-label={t("cc.studio.create.suggestName")}
                    title={t("cc.studio.create.suggestName")}
                    disabled={busy}
                    onClick={suggestName}
                  >
                    <IconArrowsShuffle size={16} />
                  </button>
                </div>
              </div>
              <div className="cc-studio-field">
                <span>{t("cc.studio.create.styleLabel")}</span>
                <StylePicker value={style} disabled={busy} onChange={setStyle} />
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

      <ConfirmDialog
        isOpen={confirmDiscardOpen}
        title={t("cc.studio.create.discardTitle")}
        message={t("cc.studio.create.discardBody")}
        confirmLabel={t("cc.studio.create.discardConfirm")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        onClose={() => setConfirmDiscardOpen(false)}
        onConfirm={onClose}
      />
    </>
  );
}
