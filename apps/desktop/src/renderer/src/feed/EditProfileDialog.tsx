import React, { useEffect, useId, useMemo, useState } from "react";
import { IconCheck, IconPhotoPlus, IconRefresh, IconSparkles, IconTrash, IconX } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import {
  STUDIO_FEED_LIMITS,
  STUDIO_USERNAME_PATTERN,
  type StudioCreatorProfile,
  type StudioPetRef,
  type StudioSessionSnapshot,
} from "../../../studio/studio-contract.js";
import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice, Select, type ChoiceOption } from "../shell/page-kit.js";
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
  const mergedOptions = useMemo(() => {
    const list: ComposerPetOption[] = [];
    const seenKeys = new Set<string>();
    for (const opt of petOptions) {
      const key = `${opt.source}:${opt.id}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      list.push(opt);
    }
    return list;
  }, [petOptions]);

  const companionSelectOptions = useMemo<readonly ChoiceOption<string>[]>(() => {
    const opts: ChoiceOption<string>[] = [
      { value: "", label: t("cc.feed.editProfile.noneSelected") },
      ...mergedOptions.map((opt) => ({
        value: `${opt.source}:${opt.id}`,
        label: opt.displayName,
      })),
    ];
    for (const pet of ownPets) {
      const value = `own:${pet.id}`;
      if (!opts.some((existing) => existing.value === value)) {
        opts.push({ value, label: pet.name });
      }
    }
    return opts;
  }, [mergedOptions, ownPets, t]);

  const avatarSelectOptions = useMemo<readonly ChoiceOption<string>[]>(() => {
    const opts: ChoiceOption<string>[] = [
      { value: "", label: t("cc.feed.editProfile.defaultAvatar") },
      ...mergedOptions.map((opt) => ({
        value: `${opt.source}:${opt.id}`,
        label: opt.displayName,
      })),
    ];
    for (const pet of ownPets) {
      const value = `own:${pet.id}`;
      if (!opts.some((existing) => existing.value === value)) {
        opts.push({ value, label: pet.name });
      }
    }
    return opts;
  }, [mergedOptions, ownPets, t]);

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
  const dialogOpen = isOpen && (profile !== null || loadingProfile || loadError !== null);

  return (
    <AccessibleDialog
      isOpen={dialogOpen}
      onClose={onClose}
      titleId={titleId}
      isBusy={saving || coverBusy}
      className="cc-dialog cc-dialog-wide cc-edit-profile-dialog"
    >
      <div className="cc-dialog-head">
        <div className="cc-dialog-title-group">
          <h2 id={titleId}>{t("cc.feed.editProfile.title")}</h2>
          <p className="cc-dialog-subtitle">{t("cc.feed.editProfile.subtitle")}</p>
        </div>
        <button
          type="button"
          className="cc-icon-button"
          aria-label={t("cc.feed.close")}
          disabled={saving || coverBusy}
          onClick={onClose}
        >
          <IconX size={16} />
        </button>
      </div>

      {loadingProfile && !profile ? (
        <div className="cc-dialog-body" aria-busy="true">
          <p className="cc-muted">{t("cc.credits.buy.loading")}</p>
        </div>
      ) : loadError && !profile ? (
        <div className="cc-dialog-body">
          <PageNotice tone="error">{loadError}</PageNotice>
          <div className="cc-dialog-footer">
            <Button type="button" variant="secondary" size="compact" onClick={onClose}>
              {t("common.close")}
            </Button>
            {onRetryLoad && (
              <Button type="button" variant="primary" size="compact" icon={<IconRefresh size={14} />} onClick={onRetryLoad}>
                {t("common.retry")}
              </Button>
            )}
          </div>
        </div>
      ) : (
        <form className="cc-dialog-body cc-dialog-form" onSubmit={(event) => void handleSubmit(event)}>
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

          <label className="cc-dialog-field">
            <span>{t("cc.feed.editProfile.displayName")}</span>
            <input
              className="cc-input"
              type="text"
              value={displayName}
              maxLength={STUDIO_FEED_LIMITS.displayNameMax}
              disabled={saving}
              onChange={(event) => setDisplayName(event.target.value)}
            />
          </label>

          <label className="cc-dialog-field">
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

          <label className="cc-dialog-field">
            <span>
              {t("cc.feed.editProfile.bio")} ({bio.length}/{STUDIO_FEED_LIMITS.bioMax})
            </span>
            <textarea
              className="cc-input cc-textarea"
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
            <div className="cc-dialog-field">
              <span>{t("cc.feed.editProfile.featuredCompanion")}</span>
              <Select
                label={t("cc.feed.editProfile.featuredCompanion")}
                options={companionSelectOptions}
                value={companionKey}
                disabled={saving}
                onChange={setCompanionKey}
              />
            </div>

            <div className="cc-dialog-field">
              <span>{t("cc.feed.editProfile.avatarPet")}</span>
              <Select
                label={t("cc.feed.editProfile.avatarPet")}
                options={avatarSelectOptions}
                value={avatarPetKey}
                disabled={saving}
                onChange={setAvatarPetKey}
              />
              <small>{t("cc.feed.editProfile.avatarPetHint")}</small>
            </div>
          </div>

          <footer className="cc-dialog-footer">
            <Button type="button" variant="secondary" size="compact" disabled={saving || coverBusy} onClick={onClose}>
              {t("cc.feed.cancel")}
            </Button>
            <Button type="submit" variant="primary" size="compact" icon={<IconCheck size={14} />} disabled={saving || coverBusy}>
              {saving ? t("cc.feed.editProfile.saving") : t("cc.feed.editProfile.save")}
            </Button>
          </footer>
        </form>
      )}
    </AccessibleDialog>
  );
}
