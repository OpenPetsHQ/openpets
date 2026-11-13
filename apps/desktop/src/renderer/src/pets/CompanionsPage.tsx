import React, { useState } from "react";

import type { CompanionRecord } from "../../../companion-state.js";
import { PetPreviewCard } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import { AudioWaveform, Crown, EyeOff, FileArchive, Grid2x2, Monitor, Paintbrush, Plus, ShoppingBag, X } from "lucide-react";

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
  readonly companion: CompanionRecord | null;
};

/**
 * The Companions page: a picker of the user's pets, primary first and the
 * ones on the desktop before hidden ones. Opening a card shows that pet's
 * page; details are never edited here.
 */
export function CompanionsPage({ pets, primaryCompanionId, busy, onOpen, onToggleVisible, onGetPets, onOpenStudio, onImportFile }: {
  readonly pets: readonly CompanionCardPet[];
  readonly primaryCompanionId: string | null;
  readonly busy: boolean;
  readonly onOpen: (petId: string) => void;
  readonly onToggleVisible: (petId: string) => void;
  readonly onGetPets: () => void;
  readonly onOpenStudio: () => void;
  readonly onImportFile: () => void;
}) {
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
    />
  );

  return (
    <div className="cc-page">
      <header className="cc-page-head">
        <div>
          <h1>Companions</h1>
          <p className="cc-muted">{pets.length === 1 ? "1 pet" : `${pets.length} pets`}, {onDesktop.length} on your desktop</p>
        </div>
        <span className="cc-spacer" />
        <Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>Add companion</Button>
      </header>

      {pets.length === 0 ? (
        <div className="cc-empty cc-empty-large">
          <strong>No companions yet</strong>
          <span>Add a pet and it appears on your desktop.</span>
          <Button variant="primary" onClick={() => setAdding(true)}>Add companion</Button>
        </div>
      ) : (
        <>
          <section className="cc-group">
            <h2 className="cc-group-title">On your desktop</h2>
            <div className="cc-card-grid">
              {onDesktop.map(renderCard)}
              <button type="button" className="cc-card cc-card-add" onClick={() => setAdding(true)}>
                <span className="cc-card-add-icon" aria-hidden="true"><Plus /></span>
                <strong>Add companion</strong>
                <span className="cc-muted">Get, make or import a pet</span>
              </button>
            </div>
          </section>
          {hidden.length > 0 && (
            <section className="cc-group">
              <h2 className="cc-group-title">Hidden <span className="cc-count">{hidden.length}</span></h2>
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

function CompanionCard({ pet, primary, busy, onOpen, onToggleVisible }: {
  readonly pet: CompanionCardPet;
  readonly primary: boolean;
  readonly busy: boolean;
  readonly onOpen: () => void;
  readonly onToggleVisible: () => void;
}) {
  const companion = pet.companion;
  const name = companion?.displayName ?? pet.artworkName;
  const visible = companion?.visible ?? false;
  const usable = companion !== null && !pet.broken;

  return (
    <article className={`cc-card ${primary ? "primary" : ""} ${visible ? "" : "is-hidden"}`}>
      <button type="button" className="cc-card-open" aria-label={`Open ${name}`} onClick={onOpen}>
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
          {primary && <span className="cc-badge cc-badge-accent"><Crown />Primary</span>}
          <span className={`cc-badge ${pet.format === "motion" ? "cc-badge-motion" : ""}`}>
            {pet.format === "motion" ? <AudioWaveform /> : <Grid2x2 />}
            {pet.format === "motion" ? "Motion" : "Classic"}
          </span>
          {pet.broken && <span className="cc-badge cc-badge-danger">Broken</span>}
        </span>
      </button>
      {usable && (
        <div className="cc-card-foot">
          <span className="cc-foot-note">
            {visible ? <Monitor /> : <EyeOff />}
            <span>{visible ? "On desktop" : "Hidden"}</span>
          </span>
          <span className="cc-spacer" />
          <button
            type="button"
            className="cc-switch"
            role="switch"
            aria-checked={visible}
            aria-label={visible ? `Hide ${name} from the desktop` : `Show ${name} on the desktop`}
            disabled={busy}
            onClick={onToggleVisible}
          />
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
  const choices = [
    { title: "Get pets", body: "Browse Motion and Classic pets.", action: "Browse", onClick: onGetPets, icon: <ShoppingBag /> },
    { title: "Pet Studio", body: "Make your own pet from a photo or an idea.", action: "Open Studio", onClick: onOpenStudio, icon: <Paintbrush /> },
    { title: "Import pet file", body: "A .zip someone shared with you.", action: "Choose file", onClick: onImportFile, icon: <FileArchive /> },
  ];

  return (
    <AccessibleDialog isOpen={isOpen} onClose={onClose} titleId="add-companion-title" className="cc-dialog w-full max-w-lg">
      <div className="cc-dialog-head">
        <h2 id="add-companion-title">Add a companion</h2>
        <span className="cc-spacer" />
        <button type="button" className="cc-icon-button" aria-label="Close" onClick={onClose}>
          <X />
        </button>
      </div>
      <div className="cc-list">
        {choices.map((choice) => (
          <div key={choice.title} className="cc-row">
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
