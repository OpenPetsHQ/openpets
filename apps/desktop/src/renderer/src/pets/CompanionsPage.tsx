import React, { useState } from "react";

import type { CompanionRecord } from "../../../companion-state.js";
import { PetPreviewCard } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { useI18n } from "../i18n.js";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import { IllustratedEmpty, PageHeader } from "../shell/page-kit.js";
import { IconBrush, IconCrown, IconDeviceDesktop, IconEyeOff, IconFileZip, IconLayoutGrid, IconPlus, IconShoppingBag, IconTrash, IconWaveform, IconX } from "@tabler/icons-react";

/** One installed pet and its companion identity, as the Companions page shows it. */
export type CompanionCardPet = {
  readonly id: string;
  readonly artworkName: string;
  readonly preview?: string;
  readonly spritesheet?: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly format?: "classic" | "motion";
  readonly previewFormat?: "image" | "atlas";
  readonly previewWidth?: number;
  readonly previewHeight?: number;
  readonly broken?: boolean;
  readonly canRemove?: boolean;
  readonly companion: CompanionRecord | null;
};

/**
 * The Companions page: a picker of the user's pets, primary first and the
 * ones on the desktop before hidden ones. Opening a card shows that pet's
 * page; details are never edited here.
 */
export function CompanionsPage({ pets, primaryCompanionId, busy, onOpen, onToggleVisible, onRemove, onGetPets, onOpenStudio, onImportFile }: {
  readonly pets: readonly CompanionCardPet[];
  readonly primaryCompanionId: string | null;
  readonly busy: boolean;
  readonly onOpen: (petId: string) => void;
  readonly onToggleVisible: (petId: string) => void;
  readonly onRemove: (petId: string) => void;
  readonly onGetPets: () => void;
  readonly onOpenStudio: () => void;
  readonly onImportFile: () => void;
}) {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  const isPrimary = (pet: CompanionCardPet): boolean => pet.companion !== null && pet.companion.id === primaryCompanionId;
  const rank = (pet: CompanionCardPet): number => {
    if (isPrimary(pet)) return 0;
    if (pet.format === "motion") return 1;
    return 2;
  };
  const ordered = [...pets].sort((left, right) => rank(left) - rank(right));
  const onDesktop = ordered.filter((pet) => pet.companion?.visible);
  const hidden = ordered.filter((pet) => !pet.companion?.visible);

  const renderCard = (pet: CompanionCardPet) => (
    <CompanionCard
      key={pet.id}
      pet={pet}
      primary={isPrimary(pet)}
      busy={busy}
      onOpen={() => onOpen(pet.id)}
      onToggleVisible={() => onToggleVisible(pet.id)}
      onRemove={() => onRemove(pet.id)}
    />
  );

  return (
    <div className="cc-page">
      <PageHeader
        title={t("cc.companions.title")}
        description={pets.length === 0
          ? t("cc.companions.descriptionEmpty")
          : t("cc.companions.description", { pets: pets.length, desktop: onDesktop.length })}
        art="companions"
        actions={(
          <Button variant="primary" size="compact" icon={<IconPlus />} onClick={() => setAdding(true)}>
            {t("cc.companions.add")}
          </Button>
        )}
      />

      {pets.length === 0 ? (
        <IllustratedEmpty
          art="empty-companions"
          title={t("cc.companions.emptyTitle")}
          body={t("cc.companions.emptyBody")}
          actions={(
            <Button variant="primary" size="compact" icon={<IconPlus />} onClick={() => setAdding(true)}>
              {t("cc.companions.add")}
            </Button>
          )}
        />
      ) : (
        <>
          <section className="cc-group">
            <h2 className="cc-group-title">{t("cc.companions.onDesktop")}</h2>
            <div className="cc-card-grid">
              {onDesktop.map(renderCard)}
              <button type="button" className="cc-card cc-card-add" onClick={() => setAdding(true)}>
                <span className="cc-card-add-icon" aria-hidden="true"><IconPlus /></span>
                <strong>{t("cc.companions.add")}</strong>
                <span className="cc-muted">{t("cc.companions.addHint")}</span>
              </button>
            </div>
          </section>
          {hidden.length > 0 && (
            <section className="cc-group">
              <h2 className="cc-group-title">
                {t("cc.companions.hidden")} <span className="cc-count">{hidden.length}</span>
              </h2>
              <div className="cc-card-grid">{hidden.map(renderCard)}</div>
            </section>
          )}
        </>
      )}

      <AddCompanionDialog
        isOpen={adding}
        onClose={() => setAdding(false)}
        onGetPets={() => {
          setAdding(false);
          onGetPets();
        }}
        onOpenStudio={() => {
          setAdding(false);
          onOpenStudio();
        }}
        onImportFile={() => {
          setAdding(false);
          onImportFile();
        }}
      />
    </div>
  );
}

function CompanionCard({ pet, primary, busy, onOpen, onToggleVisible, onRemove }: {
  readonly pet: CompanionCardPet;
  readonly primary: boolean;
  readonly busy: boolean;
  readonly onOpen: () => void;
  readonly onToggleVisible: () => void;
  readonly onRemove: () => void;
}) {
  const { t } = useI18n();
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const companion = pet.companion;
  const name = companion?.displayName ?? pet.artworkName;
  const visible = companion?.visible ?? false;
  const usable = companion !== null && !pet.broken;
  const canRemove = Boolean(pet.canRemove);
  const showFooter = usable || canRemove;

  return (
    <article className={`cc-card ${primary ? "primary" : ""} ${visible ? "" : "is-hidden"}`}>
      <button type="button" className="cc-card-open" aria-label={t("cc.companions.open", { name })} onClick={onOpen}>
        <span className="cc-card-art">
          <PetPreviewCard
            src={pet.spritesheet || pet.preview}
            label={name}
            spriteLayout={pet.spriteLayout}
            previewFormat={pet.previewFormat}
            previewWidth={pet.previewWidth}
            previewHeight={pet.previewHeight}
            size="detail"
          />
        </span>
        <span className="cc-card-name">{name}</span>
        <span className="cc-badges">
          {primary && <span className="cc-badge cc-badge-accent"><IconCrown />{t("pets.badge.primary")}</span>}
          <span className={`cc-badge ${pet.format === "motion" ? "cc-badge-motion" : ""}`}>
            {pet.format === "motion" ? <IconWaveform /> : <IconLayoutGrid />}
            {pet.format === "motion" ? t("pets.badge.motion") : t("pets.badge.classic")}
          </span>
          {pet.broken && <span className="cc-badge cc-badge-danger">{t("pets.badge.broken")}</span>}
        </span>
      </button>
      {showFooter && (
        <div className="cc-card-foot">
          {confirmingRemove ? (
            <>
              <Button
                variant="danger"
                size="compact"
                disabled={busy}
                onClick={() => {
                  setConfirmingRemove(false);
                  onRemove();
                }}
              >
                {t("cc.pet.behavior.remove")}
              </Button>
              <span className="cc-spacer" />
              <Button variant="secondary" size="compact" disabled={busy} onClick={() => setConfirmingRemove(false)}>
                {t("common.cancel")}
              </Button>
            </>
          ) : (
            <>
              {usable && (
                <span className="cc-foot-note">
                  {visible ? <IconDeviceDesktop /> : <IconEyeOff />}
                  <span>{visible ? t("cc.pet.onDesktop") : t("cc.companions.hidden")}</span>
                </span>
              )}
              <span className="cc-spacer" />
              {canRemove && (
                <button
                  type="button"
                  className="cc-card-remove-btn"
                  aria-label={t("cc.pet.behavior.removeName", { name })}
                  title={t("cc.pet.behavior.removeName", { name })}
                  disabled={busy}
                  onClick={() => setConfirmingRemove(true)}
                >
                  <IconTrash />
                </button>
              )}
              {usable && (
                <button
                  type="button"
                  className="cc-switch"
                  role="switch"
                  aria-checked={visible}
                  aria-label={visible ? t("cc.companions.hide", { name }) : t("cc.companions.show", { name })}
                  disabled={busy}
                  onClick={onToggleVisible}
                />
              )}
            </>
          )}
        </div>
      )}
    </article>
  );
}

/** Every way to get a new pet, in one place. Each choice ends back on Companions. */
function AddCompanionDialog({ isOpen, onClose, onGetPets, onOpenStudio, onImportFile }: {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly onGetPets: () => void;
  readonly onOpenStudio: () => void;
  readonly onImportFile: () => void;
}) {
  const { t } = useI18n();
  const choices = [
    { id: "get", title: t("cc.getPets.title"), body: t("cc.addCompanion.get.body"), action: t("cc.addCompanion.get.action"), onClick: onGetPets, icon: <IconShoppingBag /> },
    { id: "studio", title: t("pets.studio.eyebrow"), body: t("cc.addCompanion.studio.body"), action: t("cc.addCompanion.studio.action"), onClick: onOpenStudio, icon: <IconBrush /> },
    { id: "import", title: t("cc.getPets.import.action"), body: t("cc.getPets.import.body"), action: t("cc.addCompanion.import.action"), onClick: onImportFile, icon: <IconFileZip /> },
  ];

  return (
    <AccessibleDialog isOpen={isOpen} onClose={onClose} titleId="add-companion-title" className="cc-dialog">
      <div className="cc-dialog-head">
        <h2 id="add-companion-title">{t("cc.addCompanion.title")}</h2>
        <span className="cc-spacer" />
        <button type="button" className="cc-icon-button" aria-label={t("common.close")} onClick={onClose}>
          <IconX />
        </button>
      </div>
      <div className="cc-list">
        {choices.map((choice) => (
          <div key={choice.id} className="cc-row">
            <span className="cc-row-icon" aria-hidden="true">{choice.icon}</span>
            <span className="cc-row-text">
              <strong>{choice.title}</strong>
              <small>{choice.body}</small>
            </span>
            <Button variant="secondary" size="compact" onClick={choice.onClick}>{choice.action}</Button>
          </div>
        ))}
      </div>
    </AccessibleDialog>
  );
}
