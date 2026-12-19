import React, { useEffect, useId, useState } from "react";
import { IconCheck, IconPhotoPlus, IconSparkles, IconTrash, IconX } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import {
  STUDIO_FEED_LIMITS,
  STUDIO_USERNAME_PATTERN,
  type StudioCreatorProfile,
  type StudioPetRef,
  type StudioSessionSnapshot,
} from "../../../studio/studio-contract.js";
import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice } from "../shell/page-kit.js";
import { FeedModalDialog } from "./FeedModalDialog.js";
import type { ComposerPetOption } from "./MomentComposerDialog.js";

function encodePetRef(ref: { readonly source: "catalog" | "community" | "own"; readonly id: string } | null): string {
  if (!ref) return "";
  return `${ref.source}:${ref.id}`;
}

function decodePetRef(raw: string): StudioPetRef | null {
  if (!raw) return null;
  const sep = raw.indexOf(":");
  if (sep <= 0) return null;
  const source = raw.slice(0, sep);
  const id = raw.slice(sep + 1);
  if ((source !== "catalog" && source !== "community" && source !== "own") || !id) {
    return null;
  }
  return { source, id };
}

export function EditProfileDialog({
  isOpen,
  api,
  profile,
  petOptions,
  primaryPet,
  onClose,
  onSaved,
}: {
  readonly isOpen: boolean;
  readonly api: ControlCenterApi;
  readonly profile: StudioCreatorProfile | null;
  readonly petOptions: readonly ComposerPetOption[];
  readonly primaryPet: ComposerPetOption | null;
  readonly onClose: () => void;
  readonly onSaved: (nextSession: StudioSessionSnapshot, nextUsername: string) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();

  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [bio, setBio] = useState("");
  const [companionKey, setCompanionKey] = useState("");
  const [avatarPetKey, setAvatarPetKey] = useState("");
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !profile) return;
    setDisplayName(profile.displayName || profile.name || "");
    setUsername(profile.username);
    setBio(profile.bio || "");
    setCompanionKey(encodePetRef(profile.companion));
    setAvatarPetKey(encodePetRef(profile.avatarPet));
    setCoverUrl(profile.coverUrl);
    setError(null);
    setSaving(false);
    setCoverBusy(false);
  }, [isOpen, profile]);

  const ownPets = profile?.pets ?? [];
  const mergedOptions: ComposerPetOption[] = [];
  const seenKeys = new Set<string>();
  for (const opt of petOptions) {
    const key = `${opt.source}:${opt.id}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    mergedOptions.push(opt);
  }

  async function handleUploadCover(): Promise<void> {
    if (!api.pickFeedImages || !api.uploadStudioCover || coverBusy) return;
    setCoverBusy(true);
    setError(null);
    try {
      const picked = await api.pickFeedImages(1);
      if (!picked.ok) {
        setError(picked.message);
        return;
      }
      const first = picked.data[0];
      if (!first) return;
      const uploaded = await api.uploadStudioCover(first.handle);
      if (!uploaded.ok) {
        setError(uploaded.message);
        return;
      }
      setCoverUrl(first.previewDataUrl);
      if (uploaded.data.user) {
        onSaved(uploaded.data, uploaded.data.user.username);
      }
    } finally {
      setCoverBusy(false);
    }
  }

  async function handleRemoveCover(): Promise<void> {
    if (!api.deleteStudioCover || coverBusy) return;
    setCoverBusy(true);
    setError(null);
    try {
      const removed = await api.deleteStudioCover();
      if (!removed.ok) {
        setError(removed.message);
        return;
      }
      setCoverUrl(null);
      if (removed.data.user) {
        onSaved(removed.data, removed.data.user.username);
      }
    } finally {
      setCoverBusy(false);
    }
  }

  function handleSyncPrimaryPet(): void {
    if (!primaryPet) return;
    const key = encodePetRef(primaryPet);
    setCompanionKey(key);
    setAvatarPetKey(key);
  }

  async function handleSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!profile || !api.updateStudioProfile || saving) return;
    const nextUsername = username.trim().toLowerCase();
    if (!STUDIO_USERNAME_PATTERN.test(nextUsername)) {
      setError(t("cc.feed.editProfile.usernameInvalid"));
      return;
    }
    setSaving(true);
    setError(null);
    const result = await api.updateStudioProfile({
      displayName: displayName.trim().slice(0, STUDIO_FEED_LIMITS.displayNameMax),
      username: nextUsername,
      bio: bio.trim().slice(0, STUDIO_FEED_LIMITS.bioMax),
      companion: decodePetRef(companionKey),
      avatarPet: decodePetRef(avatarPetKey),
    });
    setSaving(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    onSaved(result.data, result.data.user?.username ?? nextUsername);
    onClose();
  }

  const safeCover = coverUrl?.startsWith("data:image/") ? coverUrl : safeStudioMediaUrl(coverUrl ?? undefined);

  return (
    <FeedModalDialog
      isOpen={isOpen && profile !== null}
      onClose={onClose}
      titleId={titleId}
      isBusy={saving || coverBusy}
      className="cc-feed-composer-modal"
    >
      <div className="cc-feed-dialog-header">
        <div>
          <h1 id={titleId} className="cc-feed-dialog-title">
            {t("cc.feed.editProfile.title")}
          </h1>
          <p className="cc-feed-dialog-subtitle">{t("cc.feed.editProfile.subtitle")}</p>
        </div>
        <button
          type="button"
          className="cc-feed-icon-btn"
          aria-label={t("cc.feed.close")}
          disabled={saving || coverBusy}
          onClick={onClose}
        >
          <IconX size={18} />
        </button>
      </div>

      <form className="cc-feed-dialog-body cc-edit-profile-form" onSubmit={(event) => void handleSubmit(event)}>
        {error && <PageNotice tone="error">{error}</PageNotice>}

        <div className="cc-edit-cover-block">
          <div className="cc-edit-cover-preview">
            {safeCover && <img src={safeCover} alt="" />}
          </div>
          <div className="cc-edit-cover-actions">
            <Button
              type="button"
              variant="secondary"
              size="compact"
              icon={<IconPhotoPlus size={14} />}
              disabled={coverBusy || saving}
              onClick={() => void handleUploadCover()}
            >
              {coverUrl ? t("cc.feed.editProfile.replaceCover") : t("cc.feed.editProfile.uploadCover")}
            </Button>
            {coverUrl && (
              <Button
                type="button"
                variant="secondary"
                size="compact"
                icon={<IconTrash size={14} />}
                disabled={coverBusy || saving}
                onClick={() => void handleRemoveCover()}
              >
                {t("cc.feed.editProfile.removeCover")}
              </Button>
            )}
          </div>
        </div>

        <label className="cc-edit-field">
          <span>{t("cc.feed.editProfile.displayName")}</span>
          <input
            type="text"
            value={displayName}
            maxLength={STUDIO_FEED_LIMITS.displayNameMax}
            disabled={saving}
            onChange={(event) => setDisplayName(event.target.value)}
          />
        </label>

        <label className="cc-edit-field">
          <span>{t("cc.feed.editProfile.username")}</span>
          <div className="cc-edit-handle-input">
            <span aria-hidden="true">@</span>
            <input
              type="text"
              value={username}
              maxLength={24}
              disabled={saving}
              onChange={(event) => setUsername(event.target.value.toLowerCase())}
            />
          </div>
          <small>{t("cc.feed.editProfile.usernameNote")}</small>
        </label>

        <label className="cc-edit-field">
          <span>
            {t("cc.feed.editProfile.bio")} ({bio.length}/{STUDIO_FEED_LIMITS.bioMax})
          </span>
          <textarea
            rows={3}
            value={bio}
            maxLength={STUDIO_FEED_LIMITS.bioMax}
            disabled={saving}
            onChange={(event) => setBio(event.target.value)}
          />
        </label>

        {primaryPet && (
          <div className="cc-edit-sync-row">
            <Button
              type="button"
              variant="secondary"
              size="compact"
              icon={<IconSparkles size={14} />}
              onClick={handleSyncPrimaryPet}
            >
              {t("cc.feed.editProfile.usePrimaryPet", { name: primaryPet.displayName })}
            </Button>
          </div>
        )}

        <div className="cc-edit-pet-pickers">
          <label className="cc-edit-field">
            <span>{t("cc.feed.editProfile.featuredCompanion")}</span>
            <select
              value={companionKey}
              disabled={saving}
              onChange={(event) => setCompanionKey(event.target.value)}
            >
              <option value="">{t("cc.feed.editProfile.noneSelected")}</option>
              {mergedOptions.map((opt) => (
                <option key={`c-${opt.source}:${opt.id}`} value={`${opt.source}:${opt.id}`}>
                  {opt.displayName}
                </option>
              ))}
              {ownPets.map((pet) => (
                <option key={`co-${pet.id}`} value={`own:${pet.id}`}>
                  {pet.name}
                </option>
              ))}
            </select>
          </label>

          <label className="cc-edit-field">
            <span>{t("cc.feed.editProfile.avatarPet")}</span>
            <select
              value={avatarPetKey}
              disabled={saving}
              onChange={(event) => setAvatarPetKey(event.target.value)}
            >
              <option value="">{t("cc.feed.editProfile.defaultAvatar")}</option>
              {mergedOptions.map((opt) => (
                <option key={`a-${opt.source}:${opt.id}`} value={`${opt.source}:${opt.id}`}>
                  {opt.displayName}
                </option>
              ))}
              {ownPets.map((pet) => (
                <option key={`ao-${pet.id}`} value={`own:${pet.id}`}>
                  {pet.name}
                </option>
              ))}
            </select>
            <small>{t("cc.feed.editProfile.avatarPetHint")}</small>
          </label>
        </div>

        <footer className="cc-feed-composer-footer">
          <span />
          <div className="cc-feed-composer-submit-row">
            <Button type="button" variant="secondary" size="compact" disabled={saving || coverBusy} onClick={onClose}>
              {t("cc.feed.cancel")}
            </Button>
            <Button type="submit" variant="primary" size="compact" icon={<IconCheck size={14} />} disabled={saving || coverBusy}>
              {saving ? t("cc.feed.editProfile.saving") : t("cc.feed.editProfile.save")}
            </Button>
          </div>
        </footer>
      </form>
    </FeedModalDialog>
  );
}
