import React, { useRef, useState } from "react";
import { IconCheck, IconPhoto, IconPhotoPlus, IconX } from "@tabler/icons-react";

import { customSceneLimits } from "../../../pets/custom-scene-contract.js";
import { useAnchoredPopover } from "../hooks/useAnchoredPopover.js";
import type { PetDetailTranslate } from "./pet-detail-types.js";
import { customScene, plainScene, previewScenes, type PreviewScene } from "./preview-scene.js";

/** The images the user added as scenes, shared by every pet. */
export interface CustomSceneControls {
  readonly ids: readonly string[];
  /** Resolves to the new scene's id. */
  readonly add: (file: File) => Promise<string>;
  readonly remove: (sceneId: string) => Promise<void>;
}

const pictureScenes = previewScenes.filter((option) => option.thumbnailUrl !== null);

/** Button that opens the grid of background scenes. Compact shows only its icon, for a pet card. */
export function ScenePicker({ scene, petName, compact = false, customScenes, onChoose, t }: {
  readonly scene: PreviewScene;
  readonly petName: string;
  readonly compact?: boolean;
  readonly customScenes: CustomSceneControls;
  readonly onChoose: (sceneId: string) => void;
  readonly t: PetDetailTranslate;
}) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const label = t("cc.pet.scene.label", { name: petName });
  // Newest first, so an image that was just added is the first thing in the grid.
  const ownScenes = [...customScenes.ids].reverse().map(customScene);

  useAnchoredPopover({
    open,
    onClose: () => setOpen(false),
    triggerRef,
    popoverRef,
    placement: compact ? "bottom-start" : "top-end",
    offset: 8,
  });

  function toggle(): void {
    setError("");
    setOpen((current) => !current);
  }

  function pickImage(): void {
    if (customScenes.ids.length >= customSceneLimits.maxScenes) {
      setError(t("cc.pet.scene.full", { count: customSceneLimits.maxScenes }));
      return;
    }
    setError("");
    fileInputRef.current?.click();
  }

  async function addImage(file: File): Promise<void> {
    setAdding(true);
    try {
      onChoose(await customScenes.add(file));
    } catch {
      setError(t("cc.pet.scene.addFailed"));
    } finally {
      setAdding(false);
    }
  }

  function removeImage(sceneId: string): void {
    setError("");
    customScenes.remove(sceneId).catch(() => setError(t("cc.pet.scene.removeFailed")));
  }

  return (
    <div className={`cc-scene-picker ${compact ? "is-compact" : ""} ${open ? "is-open" : ""}`}>
      <button
        ref={triggerRef}
        type="button"
        className="cc-stage-pill cc-stage-pill-btn"
        aria-expanded={open}
        aria-label={compact ? label : undefined}
        title={compact ? label : undefined}
        onClick={toggle}
      >
        <IconPhoto aria-hidden="true" />
        {!compact && t("cc.pet.scene.button")}
      </button>

      <div ref={popoverRef} popover="manual" className="cc-popover cc-scene-popover">
        {open && (
          <>
            <div className="cc-scene-grid" role="group" aria-label={label}>
              {ownScenes.map((option, index) => (
                <div key={option.id} className="cc-scene-own">
                  <SceneOption
                    option={option}
                    active={option.id === scene.id}
                    label={t(option.labelKey, { number: ownScenes.length - index })}
                    onChoose={onChoose}
                  />
                  <button
                    type="button"
                    className="cc-scene-remove"
                    aria-label={t("cc.pet.scene.remove", { number: ownScenes.length - index })}
                    title={t("cc.pet.scene.remove", { number: ownScenes.length - index })}
                    onClick={() => removeImage(option.id)}
                  >
                    <IconX aria-hidden="true" />
                  </button>
                </div>
              ))}
              {pictureScenes.map((option) => (
                <SceneOption
                  key={option.id}
                  option={option}
                  active={option.id === scene.id}
                  label={t(option.labelKey)}
                  onChoose={onChoose}
                />
              ))}
            </div>

            <div className="cc-scene-foot">
              {error && <p className="cc-error" role="alert">{error}</p>}
              <button
                type="button"
                className={`cc-scene-action ${scene.id === plainScene.id ? "active" : ""}`}
                aria-pressed={scene.id === plainScene.id}
                onClick={() => onChoose(plainScene.id)}
              >
                {t(plainScene.labelKey)}
              </button>
              <button type="button" className="cc-scene-action is-add" disabled={adding} onClick={pickImage}>
                <IconPhotoPlus aria-hidden="true" />
                {t("cc.pet.scene.add")}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  // Cleared so picking the same file again still counts as a change.
                  event.target.value = "";
                  if (file) void addImage(file);
                }}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function SceneOption({ option, active, label, onChoose }: {
  readonly option: PreviewScene;
  readonly active: boolean;
  readonly label: string;
  readonly onChoose: (sceneId: string) => void;
}) {
  return (
    <button
      type="button"
      className={`cc-scene-option ${active ? "active" : ""}`}
      aria-pressed={active}
      onClick={() => onChoose(option.id)}
    >
      <span className="cc-scene-thumb">
        <img src={option.thumbnailUrl ?? undefined} alt="" draggable={false} />
        {active && <span className="cc-pick-check" aria-hidden="true"><IconCheck /></span>}
      </span>
      <span>{label}</span>
    </button>
  );
}
