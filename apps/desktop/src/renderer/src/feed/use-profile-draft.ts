import { useState } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { ProfileCoverTemplateId } from "../../../studio/profile-cover-templates.js";
import {
  STUDIO_FEED_LIMITS,
  type StudioCreatorCompanion,
  type StudioCreatorProfile,
  type StudioPetRef,
  type StudioProfilePreferencesInput,
  type StudioResult,
  type StudioSessionSnapshot,
} from "../../../studio/studio-contract.js";
import type { CroppedImage } from "./ImageCropper.js";

interface PetIdentity {
  readonly source: StudioPetRef["source"];
  readonly id: string;
}

/** Your own pet and the same pet as you shared it are one pet. */
export function isSamePet(a: PetIdentity | null, b: PetIdentity | null): boolean {
  if (a === null || b === null) return a === b;
  return a.id === b.id && (a.source === "catalog") === (b.source === "catalog");
}

export type AvatarDraft =
  | { readonly kind: "saved-photo" }
  | { readonly kind: "new-photo"; readonly image: CroppedImage }
  | { readonly kind: "pet"; readonly pet: StudioPetRef | null };

export type CoverDraft =
  | { readonly kind: "saved" }
  | { readonly kind: "template"; readonly id: ProfileCoverTemplateId }
  | { readonly kind: "image"; readonly image: CroppedImage };

export interface ProfileDraft {
  readonly displayName: string;
  readonly username: string;
  readonly bio: string;
  readonly companion: StudioPetRef | null;
  readonly avatar: AvatarDraft;
  readonly cover: CoverDraft;
}

function refOf(pet: StudioCreatorCompanion | null): StudioPetRef | null {
  return pet ? { source: pet.source, id: pet.id } : null;
}

function draftFrom(profile: StudioCreatorProfile): ProfileDraft {
  return {
    displayName: profile.displayName || profile.name,
    username: profile.username,
    bio: profile.bio,
    companion: refOf(profile.companion),
    avatar: profile.avatarPhoto ? { kind: "saved-photo" } : { kind: "pet", pet: refOf(profile.avatarPet) },
    cover: { kind: "saved" },
  };
}

/** Pets are only sent when they changed: sending the same companion again would take off its outfit. */
function preferencesFrom(draft: ProfileDraft, profile: StudioCreatorProfile): StudioProfilePreferencesInput {
  const companionChanged = !isSamePet(draft.companion, profile.companion);
  const avatarPetChanged = draft.avatar.kind === "pet" && !isSamePet(draft.avatar.pet, profile.avatarPet);
  return {
    displayName: draft.displayName.trim().slice(0, STUDIO_FEED_LIMITS.displayNameMax),
    username: draft.username.trim().toLowerCase(),
    bio: draft.bio.trim().slice(0, STUDIO_FEED_LIMITS.bioMax),
    ...(companionChanged ? { companion: draft.companion } : {}),
    ...(avatarPetChanged && draft.avatar.kind === "pet" ? { avatarPet: draft.avatar.pet } : {}),
  };
}

type AccountUpdate = () => Promise<StudioResult<StudioSessionSnapshot>>;

/** Unsaved changes to someone's own profile. Nothing reaches Studio before `save`. */
export function useProfileDraft(api: ControlCenterApi, profile: StudioCreatorProfile) {
  const [draft, setDraft] = useState<ProfileDraft>(() => draftFrom(profile));
  const [saving, setSaving] = useState(false);

  async function uploadImage(
    image: CroppedImage,
    name: string,
    send: (handle: string) => Promise<StudioResult<StudioSessionSnapshot>>,
  ): Promise<StudioResult<StudioSessionSnapshot>> {
    const staged = await api.stageFeedImageBytes({ bytes: image.bytes, name });
    if (!staged.ok) return staged;
    const sent = await send(staged.data.handle);
    if (!sent.ok) void api.unstageFeedImage(staged.data.handle);
    return sent;
  }

  function pendingUpdates(): readonly AccountUpdate[] {
    const updates: AccountUpdate[] = [() => api.updateStudioProfile(preferencesFrom(draft, profile))];
    const { avatar, cover } = draft;
    if (cover.kind === "template") {
      updates.push(() => api.applyStudioCoverTemplate(cover.id));
    } else if (cover.kind === "image") {
      updates.push(() => uploadImage(cover.image, "cover.webp", api.uploadStudioCover));
    }
    if (avatar.kind === "new-photo") {
      updates.push(() => uploadImage(avatar.image, "avatar.webp", api.uploadStudioAvatar));
    } else if (avatar.kind === "pet" && profile.avatarPhoto) {
      updates.push(() => api.deleteStudioAvatar());
    }
    return updates;
  }

  /**
   * Saves one part after another and stops at the first that fails. Every part
   * can be sent again, so saving once more finishes the rest. `session` is the
   * account after the last part that worked.
   */
  async function save(): Promise<{ readonly session: StudioSessionSnapshot | null; readonly error: string | null }> {
    setSaving(true);
    let session: StudioSessionSnapshot | null = null;
    try {
      for (const update of pendingUpdates()) {
        const result = await update();
        if (!result.ok) return { session, error: result.message };
        session = result.data;
      }
      return { session, error: null };
    } finally {
      setSaving(false);
    }
  }

  return {
    draft,
    saving,
    save,
    change: (changes: Partial<ProfileDraft>) => setDraft((current) => ({ ...current, ...changes })),
  };
}
