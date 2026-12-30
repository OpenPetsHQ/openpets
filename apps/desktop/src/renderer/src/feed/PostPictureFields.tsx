import React from "react";
import { IconBan } from "@tabler/icons-react";

import {
  postBackdropIds,
  postPoseIds,
  type PostBackdropId,
  type PostPoseId,
} from "../../../studio/post-picture.js";
import { PetPreviewCard } from "../components/PetSprite.js";
import { useI18n } from "../i18n.js";
import { petTone } from "../pets/pet-tone.js";
import { Select } from "../shell/page-kit.js";
import type { ComposerPetOption } from "./composer-pet-option.js";
import { postBackdropThumbnailUrl } from "./post-backdrop.js";
import { spriteStateForRow } from "./post-pose.js";
import { PostPetStage } from "./PostPetStage.js";

const poseLabelKeys = {
  idle: "cc.pet.explore.anim.idle",
  waving: "cc.pet.explore.anim.wave",
  jumping: "cc.pet.explore.anim.happy",
  waiting: "cc.pet.explore.anim.waiting",
  review: "cc.pet.explore.anim.thinking",
} as const satisfies Record<PostPoseId, string>;

const backdropLabelKeys = {
  dusk: "cc.feed.composer.backdrop.dusk",
  meadow: "cc.feed.composer.backdrop.meadow",
  starlight: "cc.feed.composer.backdrop.starlight",
  clouds: "cc.feed.composer.backdrop.clouds",
  blossom: "cc.feed.composer.backdrop.blossom",
  sunroom: "cc.feed.composer.backdrop.sunroom",
  snow: "cc.feed.composer.backdrop.snow",
  lake: "cc.feed.composer.backdrop.lake",
} as const satisfies Record<PostBackdropId, string>;

/** Shows a post's pet as the feed will, and lets the author pick where it stands and what it does. */
export function PostPictureFields({ pet, canPose, backdrop, pose, disabled, onBackdropChange, onPoseChange }: {
  readonly pet: ComposerPetOption;
  readonly canPose: boolean;
  readonly backdrop: PostBackdropId | null;
  readonly pose: PostPoseId;
  readonly disabled: boolean;
  readonly onBackdropChange: (backdrop: PostBackdropId | null) => void;
  readonly onPoseChange: (pose: PostPoseId) => void;
}) {
  const { t } = useI18n();

  return (
    <div className="cc-post-picture-fields">
      <PostPetStage scene={backdrop} tone={petTone(pet)}>
        <span className="cc-post-stage-pet">
          <span className="cc-post-pet-picture">
            <PetPreviewCard
              {...pet.picture}
              label={pet.displayName}
              state={canPose ? spriteStateForRow(pose) : "idle"}
            />
          </span>
          <span className="cc-feed-moment-pet-pill">{pet.displayName}</span>
        </span>
      </PostPetStage>

      <div className="cc-post-picture-choices">
        <div className="cc-backdrop-options" role="group" aria-label={t("cc.feed.composer.backdrop.label")}>
          <button
            type="button"
            className="cc-backdrop-option is-none"
            data-pet-tone={petTone(pet)}
            aria-label={t("cc.feed.composer.backdrop.none")}
            title={t("cc.feed.composer.backdrop.none")}
            aria-pressed={backdrop === null}
            disabled={disabled}
            onClick={() => onBackdropChange(null)}
          >
            <IconBan size={16} aria-hidden="true" />
          </button>
          {postBackdropIds.map((id) => (
            <button
              key={id}
              type="button"
              className="cc-backdrop-option"
              aria-label={t(backdropLabelKeys[id])}
              title={t(backdropLabelKeys[id])}
              aria-pressed={backdrop === id}
              disabled={disabled}
              onClick={() => onBackdropChange(id)}
            >
              <img src={postBackdropThumbnailUrl(id)} alt="" draggable={false} />
            </button>
          ))}
        </div>
        {canPose && (
          <Select<PostPoseId>
            label={t("cc.feed.composer.pose")}
            value={pose}
            disabled={disabled}
            options={postPoseIds.map((id) => ({ value: id, label: t(poseLabelKeys[id]) }))}
            onChange={onPoseChange}
          />
        )}
      </div>
    </div>
  );
}
