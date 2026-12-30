import React, { useId, useMemo, useRef, useState } from "react";
import { IconCamera, IconCheck, IconPhotoPlus, IconRefresh, IconX } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import {
  STUDIO_FEED_LIMITS,
  STUDIO_USERNAME_PATTERN,
  type StudioCreatorCompanion,
  type StudioCreatorProfile,
  type StudioPetRef,
  type StudioSessionSnapshot,
} from "../../../studio/studio-contract.js";
import { PetPreviewCard, safeStudioMediaUrl } from "../components/PetSprite.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice, Segmented } from "../shell/page-kit.js";
import { SharedPetPicture } from "./EntryTile.js";
import { avatarCropShape, coverCropShape, ImageCropper, type CroppedImage } from "./ImageCropper.js";
import type { ComposerPetOption } from "./MomentComposerDialog.js";
import { defaultProfileCoverId, profileCoverTemplates } from "./profile-covers.js";
import { CompanionArt, initialOf, ProfileAvatar, ProfileCover } from "./ProfileBanner.js";
import { isSamePet, useProfileDraft, type ProfileDraft } from "./use-profile-draft.js";
import "./profile.css";

type ProfileSection = "about" | "picture" | "cover" | "companion";

interface PetChoice {
  readonly pet: StudioPetRef;
  readonly name: string;
  readonly picture: React.ReactNode;
}

/** The avatar pet. For someone's own pet Studio sends its picture where other pets have a sprite sheet. */
function AvatarPetPicture({ pet }: { readonly pet: StudioCreatorCompanion }) {
  const ownPicture = pet.source === "own" ? safeStudioMediaUrl(pet.atlasUrl ?? undefined) : undefined;
  return ownPicture ? <img src={ownPicture} alt={pet.name} /> : <CompanionArt companion={pet} />;
}

/** The pets someone can put on their profile: what it shows now, the ones they have and the ones they shared. */
function petChoicesFor(
  profile: StudioCreatorProfile,
  petOptions: readonly ComposerPetOption[],
  primaryPet: ComposerPetOption | null,
): readonly PetChoice[] {
  const choices: PetChoice[] = [];
  const add = (pet: StudioPetRef, name: string, picture: React.ReactNode) => {
    if (!choices.some((choice) => isSamePet(choice.pet, pet))) {
      choices.push({ pet: { source: pet.source, id: pet.id }, name, picture });
    }
  };
  if (profile.companion) {
    add(profile.companion, profile.companion.name, <CompanionArt companion={profile.companion} />);
  }
  if (profile.avatarPet) {
    add(profile.avatarPet, profile.avatarPet.name, <AvatarPetPicture pet={profile.avatarPet} />);
  }
  for (const option of primaryPet ? [primaryPet, ...petOptions] : petOptions) {
    add(option, option.displayName, (
      <PetPreviewCard {...option.picture} label={option.displayName} size="mini" playing={false} />
    ));
  }
  for (const shared of profile.pets) {
    add({ source: "own", id: shared.id }, shared.name, <SharedPetPicture pet={shared} />);
  }
  return choices;
}

export function EditProfileDialog({
  isOpen,
  api,
  profile,
  loadingProfile = false,
  loadError = null,
  onRetryLoad,
  petOptions,
  primaryPet,
  onClose,
  onSaved,
}: {
  readonly isOpen: boolean;
  readonly api: ControlCenterApi;
  readonly profile: StudioCreatorProfile | null;
  readonly loadingProfile?: boolean;
  readonly loadError?: string | null;
  readonly onRetryLoad?: () => void;
  readonly petOptions: readonly ComposerPetOption[];
  readonly primaryPet: ComposerPetOption | null;
  readonly onClose: () => void;
  readonly onSaved: (nextSession: StudioSessionSnapshot, nextUsername: string) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const [busy, setBusy] = useState(false);

  return (
    <AccessibleDialog
      isOpen={isOpen && (profile !== null || loadingProfile || loadError !== null)}
      onClose={onClose}
      titleId={titleId}
      isBusy={busy}
      // A stray click must not throw away a picture someone just positioned.
      closeOnBackdropClick={false}
      className="cc-dialog cc-dialog-wide cc-edit-profile-dialog"
    >
      <div className="cc-dialog-head">
        <h2 id={titleId}>{t("cc.feed.editProfile.title")}</h2>
        <button type="button" className="cc-icon-button" aria-label={t("cc.feed.close")} disabled={busy} onClick={onClose}>
          <IconX size={16} />
        </button>
      </div>

      {profile ? (
        <ProfileEditor
          key={profile.username}
          api={api}
          profile={profile}
          petOptions={petOptions}
          primaryPet={primaryPet}
          onBusyChange={setBusy}
          onClose={onClose}
          onSaved={onSaved}
        />
      ) : loadError ? (
        <div className="cc-dialog-body">
          <PageNotice tone="error">{loadError}</PageNotice>
          {onRetryLoad && (
            <div className="cc-dialog-footer">
              <Button size="compact" icon={<IconRefresh size={14} />} onClick={onRetryLoad}>
                {t("common.retry")}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="cc-dialog-body" aria-busy="true">
          <p className="cc-muted">{t("cc.credits.buy.loading")}</p>
        </div>
      )}
    </AccessibleDialog>
  );
}

function ProfileEditor({ api, profile, petOptions, primaryPet, onBusyChange, onClose, onSaved }: {
  readonly api: ControlCenterApi;
  readonly profile: StudioCreatorProfile;
  readonly petOptions: readonly ComposerPetOption[];
  readonly primaryPet: ComposerPetOption | null;
  readonly onBusyChange: (busy: boolean) => void;
  readonly onClose: () => void;
  readonly onSaved: (nextSession: StudioSessionSnapshot, nextUsername: string) => void;
}) {
  const { t } = useI18n();
  const { draft, change, save, saving } = useProfileDraft(api, profile);
  const [section, setSection] = useState<ProfileSection>("about");
  const [cropping, setCropping] = useState<{ readonly target: "picture" | "cover"; readonly picture: ImageBitmap } | null>(null);
  // Kept apart from the draft, so trying a pet or another cover does not lose them.
  const [newPhoto, setNewPhoto] = useState<CroppedImage | null>(null);
  const [newCover, setNewCover] = useState<CroppedImage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const petChoices = useMemo(
    () => petChoicesFor(profile, petOptions, primaryPet),
    [profile, petOptions, primaryPet],
  );

  async function openPicture(target: "picture" | "cover", file: File): Promise<void> {
    setError(null);
    try {
      setCropping({ target, picture: await createImageBitmap(file, { imageOrientation: "from-image" }) });
    } catch {
      setError(t("cc.feed.editProfile.crop.failed"));
    }
  }

  function closeCropper(): void {
    cropping?.picture.close();
    setCropping(null);
  }

  function applyCrop(image: CroppedImage): void {
    if (cropping?.target === "cover") {
      setNewCover(image);
      change({ cover: { kind: "image", image } });
    } else {
      setNewPhoto(image);
      change({ avatar: { kind: "new-photo", image } });
    }
    closeCropper();
  }

  async function handleSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (saving) return;
    const nextUsername = draft.username.trim().toLowerCase();
    if (!STUDIO_USERNAME_PATTERN.test(nextUsername)) {
      setSection("about");
      setError(t("cc.feed.editProfile.usernameInvalid"));
      return;
    }
    setError(null);
    onBusyChange(true);
    const { session, error: saveError } = await save();
    onBusyChange(false);
    if (session) {
      onSaved(session, session.user?.username ?? nextUsername);
    }
    if (saveError) {
      setError(saveError);
      return;
    }
    onClose();
  }

  if (cropping) {
    return (
      <ImageCropper
        picture={cropping.picture}
        shape={cropping.target === "cover" ? coverCropShape : avatarCropShape}
        onApply={applyCrop}
        onCancel={closeCropper}
        onError={() => {
          closeCropper();
          setError(t("cc.feed.editProfile.crop.failed"));
        }}
      />
    );
  }

  return (
    <form className="cc-dialog-body cc-profile-editor" onSubmit={(event) => void handleSubmit(event)}>
      <ProfilePreview
        profile={profile}
        draft={draft}
        petChoices={petChoices}
        onOpenSection={setSection}
      />

      <Segmented<ProfileSection>
        label={t("cc.feed.profile.tabsLabel")}
        value={section}
        options={[
          { value: "about", label: t("cc.feed.editProfile.section.about") },
          { value: "picture", label: t("cc.feed.editProfile.section.picture") },
          { value: "cover", label: t("cc.feed.editProfile.section.cover") },
          { value: "companion", label: t("cc.feed.editProfile.section.companion") },
        ]}
        onChange={setSection}
      />

      {error && <PageNotice tone="error">{error}</PageNotice>}

      <div className="cc-profile-editor-panel">
        {section === "about" && <AboutFields draft={draft} disabled={saving} onChange={change} />}
        {section === "picture" && (
          <PictureChoices
            profile={profile}
            draft={draft}
            newPhoto={newPhoto}
            petChoices={petChoices}
            onChange={change}
            onPickFile={(file) => void openPicture("picture", file)}
          />
        )}
        {section === "cover" && (
          <CoverChoices
            profile={profile}
            draft={draft}
            newImage={newCover}
            onChange={change}
            onPickFile={(file) => void openPicture("cover", file)}
          />
        )}
        {section === "companion" && (
          <div className="cc-pet-choices" role="group" aria-label={t("cc.feed.editProfile.section.companion")}>
            <PetChoiceButton
              name={t("cc.feed.editProfile.noneSelected")}
              selected={draft.companion === null}
              onChoose={() => change({ companion: null })}
            >
              <IconX size={22} aria-hidden="true" />
            </PetChoiceButton>
            {petChoices.map((choice) => (
              <PetChoiceButton
                key={`${choice.pet.source}:${choice.pet.id}`}
                name={choice.name}
                selected={isSamePet(draft.companion, choice.pet)}
                onChoose={() => change({ companion: choice.pet })}
              >
                {choice.picture}
              </PetChoiceButton>
            ))}
          </div>
        )}
      </div>

      <footer className="cc-dialog-footer">
        <Button variant="secondary" size="compact" disabled={saving} onClick={onClose}>
          {t("cc.feed.cancel")}
        </Button>
        <Button type="submit" size="compact" icon={<IconCheck size={14} />} disabled={saving}>
          {saving ? t("cc.feed.editProfile.saving") : t("cc.feed.editProfile.save")}
        </Button>
      </footer>
    </form>
  );
}

/** The header as it will look; each part opens the section that changes it. */
function ProfilePreview({ profile, draft, petChoices, onOpenSection }: {
  readonly profile: StudioCreatorProfile;
  readonly draft: ProfileDraft;
  readonly petChoices: readonly PetChoice[];
  readonly onOpenSection: (section: ProfileSection) => void;
}) {
  const { t } = useI18n();
  const name = draft.displayName.trim() || draft.username || profile.username;
  const companion = petChoices.find((choice) => isSamePet(choice.pet, draft.companion));
  const { avatar, cover } = draft;

  let coverUrl = safeStudioMediaUrl(profile.coverUrl ?? undefined);
  if (cover.kind === "image") {
    coverUrl = cover.image.previewUrl;
  } else if (cover.kind === "template") {
    coverUrl = profileCoverTemplates.find((template) => template.id === cover.id)?.previewUrl;
  }

  let avatarUrl = safeStudioMediaUrl(profile.avatarUrl ?? undefined);
  let avatarPet: React.ReactNode = null;
  if (avatar.kind === "new-photo") {
    avatarUrl = avatar.image.previewUrl;
  } else if (avatar.kind === "pet" && (profile.avatarPhoto || !isSamePet(avatar.pet, profile.avatarPet))) {
    avatarUrl = undefined;
    avatarPet = petChoices.find((choice) => isSamePet(choice.pet, avatar.pet))?.picture;
  }

  return (
    <div className="cc-profile-preview">
      <button
        type="button"
        className="cc-profile-preview-cover"
        aria-label={t("cc.feed.profile.changeCover")}
        onClick={() => onOpenSection("cover")}
      >
        <ProfileCover imageUrl={coverUrl}>
          {companion && (
            <span key={companion.pet.id} className="cc-profile-stand-pet cc-profile-pet-picture">{companion.picture}</span>
          )}
        </ProfileCover>
        <span className="cc-profile-change" aria-hidden="true"><IconCamera size={15} /></span>
      </button>
      <div className="cc-profile-preview-foot">
        <button
          type="button"
          className="cc-profile-avatar-button"
          aria-label={t("cc.feed.profile.changePicture")}
          onClick={() => onOpenSection("picture")}
        >
          <ProfileAvatar
            imageUrl={avatarUrl}
            isPhoto={avatar.kind !== "pet"}
            name={name}
            petPicture={avatarPet}
          />
          <span className="cc-profile-change" aria-hidden="true"><IconCamera size={14} /></span>
        </button>
        <div className="cc-profile-preview-names">
          <strong>{name}</strong>
          <span>@{draft.username}</span>
        </div>
      </div>
    </div>
  );
}

function AboutFields({ draft, disabled, onChange }: {
  readonly draft: ProfileDraft;
  readonly disabled: boolean;
  readonly onChange: (changes: Partial<ProfileDraft>) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="cc-profile-about">
      <label className="cc-dialog-field">
        <span>{t("cc.feed.editProfile.displayName")}</span>
        <input
          className="cc-input"
          type="text"
          value={draft.displayName}
          maxLength={STUDIO_FEED_LIMITS.displayNameMax}
          disabled={disabled}
          onChange={(event) => onChange({ displayName: event.target.value })}
        />
      </label>
      <label className="cc-dialog-field">
        <span>{t("cc.feed.editProfile.username")}</span>
        <span className="cc-edit-handle-input">
          <span aria-hidden="true">@</span>
          <input
            type="text"
            value={draft.username}
            maxLength={24}
            disabled={disabled}
            onChange={(event) => onChange({ username: event.target.value.toLowerCase() })}
          />
        </span>
        <small>{t("cc.feed.editProfile.usernameNote")}</small>
      </label>
      <label className="cc-dialog-field is-wide">
        <span className="cc-profile-bio-label">
          {t("cc.feed.editProfile.bio")}
          <small>{draft.bio.length}/{STUDIO_FEED_LIMITS.bioMax}</small>
        </span>
        <textarea
          className="cc-input cc-textarea"
          rows={3}
          value={draft.bio}
          maxLength={STUDIO_FEED_LIMITS.bioMax}
          disabled={disabled}
          onChange={(event) => onChange({ bio: event.target.value })}
        />
      </label>
    </div>
  );
}

function PictureChoices({ profile, draft, newPhoto, petChoices, onChange, onPickFile }: {
  readonly profile: StudioCreatorProfile;
  readonly draft: ProfileDraft;
  readonly newPhoto: CroppedImage | null;
  readonly petChoices: readonly PetChoice[];
  readonly onChange: (changes: Partial<ProfileDraft>) => void;
  readonly onPickFile: (file: File) => void;
}) {
  const { t } = useI18n();
  const { avatar } = draft;
  const savedPhotoUrl = profile.avatarPhoto ? safeStudioMediaUrl(profile.avatarUrl ?? undefined) : undefined;

  return (
    <div className="cc-pet-choices" role="group" aria-label={t("cc.feed.editProfile.section.picture")}>
      <ImageFileButton className="cc-pet-choice is-upload" onPickFile={onPickFile}>
        <span className="cc-pet-choice-art"><IconPhotoPlus size={22} aria-hidden="true" /></span>
        <span className="cc-pet-choice-name">{t("cc.feed.editProfile.uploadPhoto")}</span>
      </ImageFileButton>
      {newPhoto && (
        <PetChoiceButton
          name={t("cc.feed.editProfile.newPhoto")}
          selected={avatar.kind === "new-photo"}
          isPhoto
          onChoose={() => onChange({ avatar: { kind: "new-photo", image: newPhoto } })}
        >
          <img src={newPhoto.previewUrl} alt="" />
        </PetChoiceButton>
      )}
      {savedPhotoUrl && (
        <PetChoiceButton
          name={t("cc.feed.editProfile.yourPhoto")}
          selected={avatar.kind === "saved-photo"}
          isPhoto
          onChoose={() => onChange({ avatar: { kind: "saved-photo" } })}
        >
          <img src={savedPhotoUrl} alt="" />
        </PetChoiceButton>
      )}
      {petChoices.map((choice) => (
        <PetChoiceButton
          key={`${choice.pet.source}:${choice.pet.id}`}
          name={choice.name}
          selected={avatar.kind === "pet" && isSamePet(avatar.pet, choice.pet)}
          onChoose={() => onChange({ avatar: { kind: "pet", pet: choice.pet } })}
        >
          {choice.picture}
        </PetChoiceButton>
      ))}
      <PetChoiceButton
        name={t("cc.feed.editProfile.defaultAvatar")}
        selected={avatar.kind === "pet" && avatar.pet === null}
        onChoose={() => onChange({ avatar: { kind: "pet", pet: null } })}
      >
        <span className="cc-pet-choice-initial">{initialOf(draft.displayName || draft.username)}</span>
      </PetChoiceButton>
    </div>
  );
}

function CoverChoices({ profile, draft, newImage, onChange, onPickFile }: {
  readonly profile: StudioCreatorProfile;
  readonly draft: ProfileDraft;
  readonly newImage: CroppedImage | null;
  readonly onChange: (changes: Partial<ProfileDraft>) => void;
  readonly onPickFile: (file: File) => void;
}) {
  const { t } = useI18n();
  const { cover } = draft;
  const savedTemplateId = profile.coverUrl ? profile.coverTemplate : defaultProfileCoverId;
  const savedImageUrl = savedTemplateId === null ? safeStudioMediaUrl(profile.coverUrl ?? undefined) : undefined;
  const selectedTemplateId = cover.kind === "saved" ? savedTemplateId : cover.kind === "template" ? cover.id : null;

  return (
    <div className="cc-cover-choices" role="group" aria-label={t("cc.feed.editProfile.section.cover")}>
      <ImageFileButton className="cc-cover-choice is-upload" onPickFile={onPickFile}>
        <span className="cc-cover-choice-art"><IconPhotoPlus size={22} aria-hidden="true" /></span>
        <span>{t("cc.feed.editProfile.uploadCover")}</span>
      </ImageFileButton>
      {newImage && (
        <CoverChoiceButton
          label={t("cc.feed.editProfile.newCover")}
          imageUrl={newImage.previewUrl}
          selected={cover.kind === "image"}
          onChoose={() => onChange({ cover: { kind: "image", image: newImage } })}
        />
      )}
      {savedImageUrl && (
        <CoverChoiceButton
          label={t("cc.feed.editProfile.yourCover")}
          imageUrl={savedImageUrl}
          selected={cover.kind === "saved"}
          onChoose={() => onChange({ cover: { kind: "saved" } })}
        />
      )}
      {profileCoverTemplates.map((template) => (
        <CoverChoiceButton
          key={template.id}
          label={t(template.labelKey)}
          imageUrl={template.previewUrl}
          selected={selectedTemplateId === template.id}
          onChoose={() => onChange({
            cover: template.id === savedTemplateId ? { kind: "saved" } : { kind: "template", id: template.id },
          })}
        />
      ))}
    </div>
  );
}

function PickCheck() {
  return <span className="cc-pick-check" aria-hidden="true"><IconCheck /></span>;
}

function CoverChoiceButton({ label, imageUrl, selected, onChoose }: {
  readonly label: string;
  readonly imageUrl: string;
  readonly selected: boolean;
  readonly onChoose: () => void;
}) {
  return (
    <button
      type="button"
      className={`cc-cover-choice ${selected ? "active" : ""}`}
      aria-pressed={selected}
      onClick={onChoose}
    >
      <span className="cc-cover-choice-art">
        <img src={imageUrl} alt="" draggable={false} />
        {selected && <PickCheck />}
      </span>
      <span>{label}</span>
    </button>
  );
}

function PetChoiceButton({ name, selected, isPhoto = false, onChoose, children }: {
  readonly name: string;
  readonly selected: boolean;
  readonly isPhoto?: boolean;
  readonly onChoose: () => void;
  readonly children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className={`cc-pet-choice ${selected ? "active" : ""}`}
      aria-pressed={selected}
      title={name}
      onClick={onChoose}
    >
      <span className={`cc-pet-choice-art ${isPhoto ? "is-photo" : "cc-profile-pet-picture"}`}>{children}</span>
      {selected && <PickCheck />}
      <span className="cc-pet-choice-name">{name}</span>
    </button>
  );
}

/** Opens the file picker, and takes an image dropped onto it. */
function ImageFileButton({ className, onPickFile, children }: {
  readonly className: string;
  readonly onPickFile: (file: File) => void;
  readonly children: React.ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dropping, setDropping] = useState(false);
  return (
    <>
      <button
        type="button"
        className={`${className} ${dropping ? "is-dropping" : ""}`}
        onClick={() => inputRef.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          setDropping(true);
        }}
        onDragLeave={() => setDropping(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDropping(false);
          const file = event.dataTransfer.files[0];
          if (file) onPickFile(file);
        }}
      >
        {children}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Cleared so picking the same file again still counts as a change.
          event.target.value = "";
          if (file) onPickFile(file);
        }}
      />
    </>
  );
}
