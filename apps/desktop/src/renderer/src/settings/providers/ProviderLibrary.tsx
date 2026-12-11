import { useState } from "react";
import { IconAlertTriangle, IconCloud, IconKey, IconPencil, IconPlus, IconServer, IconShieldCheck, IconTrash, IconVolume } from "@tabler/icons-react";

import { Button } from "../../components/ui/Button.js";
import { useI18n } from "../../i18n.js";
import { SettingsGroup } from "../../shell/page-kit.js";
import { providerBrand } from "./provider-brand.js";
import {
  getProfileCredentialPolicy,
  type CredentialPolicy,
  type ProviderControlCenterSnapshot,
  type ProviderProfileSummary,
  type ProviderRole,
} from "./types.js";
import { getVoiceDisplayLabel, isTtsAdapter } from "./voice-options.js";

export type ProviderLibraryProps = {
  readonly snapshot: ProviderControlCenterSnapshot | null;
  readonly busy: string;
  readonly onOpenCreate: (presetId?: string) => void;
  readonly onOpenEdit: (profile: ProviderProfileSummary) => void;
  readonly onDeleteProfile: (profileId: string) => void;
  readonly onSaveCredential: (profileId: string, credentialValue: string) => Promise<void>;
  readonly onDeleteCredential: (profileId: string) => Promise<void>;
};

const ROLES: readonly ProviderRole[] = ["text", "stt", "tts"];

function ProviderLogo({ profile }: { readonly profile: ProviderProfileSummary }) {
  const brand = providerBrand(profile);
  if (brand) {
    return (
      <span className="cc-provider-logo" aria-hidden="true">
        <img src={brand.logo} alt="" className={brand.monochrome ? "is-mono" : ""} draggable={false} />
      </span>
    );
  }
  const policy = getProfileCredentialPolicy(profile);
  const icon = profile.adapter === "system-tts" ? <IconVolume /> : policy === "optional" ? <IconServer /> : <IconCloud />;
  return <span className="cc-provider-logo is-generic" aria-hidden="true">{icon}</span>;
}

/** The models and voice a profile runs, joined into one line. */
function modelLine(profile: ProviderProfileSummary, systemVoiceLabel: string): string {
  const parts: string[] = [];
  if (profile.adapter === "system-tts") {
    parts.push(systemVoiceLabel);
  } else if (profile.model) {
    parts.push(profile.model);
  }
  if (profile.adapter === "openai-realtime" && profile.realtimeModel) {
    parts.push(profile.realtimeModel);
  }
  if (isTtsAdapter(profile.adapter) && profile.voice) {
    parts.push(getVoiceDisplayLabel(profile.adapter, profile.voice));
  }
  return parts.join(" · ");
}

/**
 * The saved providers. Each row says what the provider runs, which roles
 * use it and whether its key is set; roles are picked in the overview above.
 */
export function ProviderLibrary({
  snapshot,
  busy,
  onOpenCreate,
  onOpenEdit,
  onDeleteProfile,
  onSaveCredential,
  onDeleteCredential,
}: ProviderLibraryProps) {
  const { t } = useI18n();
  const profiles = snapshot?.profiles ?? [];
  const selections = snapshot?.selections ?? { text: null, stt: null, tts: null };

  const [activeKeyDrawerId, setActiveKeyDrawerId] = useState<string | null>(null);
  const [keyDraft, setKeyDraft] = useState("");
  const [keySaving, setKeySaving] = useState(false);

  const isBusy = Boolean(busy) || keySaving;

  async function handleInlineKeySubmit(profileId: string) {
    if (!keyDraft.trim()) return;
    setKeySaving(true);
    try {
      await onSaveCredential(profileId, keyDraft.trim());
      setKeyDraft("");
      setActiveKeyDrawerId(null);
    } finally {
      setKeySaving(false);
    }
  }

  async function handleInlineKeyDelete(profileId: string) {
    setKeySaving(true);
    try {
      await onDeleteCredential(profileId);
      setActiveKeyDrawerId(null);
    } finally {
      setKeySaving(false);
    }
  }

  function toggleKeyDrawer(profileId: string) {
    setActiveKeyDrawerId((current) => (current === profileId ? null : profileId));
    setKeyDraft("");
  }

  function usedForLine(profile: ProviderProfileSummary): string {
    const roles = ROLES.filter((role) => selections[role] === profile.id)
      .map((role) => t(`settings.providers.role.${role}.name`));
    if (roles.length === 0) return t("cc.assistant.providers.notUsed");
    return t("cc.assistant.providers.usedFor", { roles: roles.join(", ") });
  }

  function renderKeyState(profile: ProviderProfileSummary, policy: CredentialPolicy) {
    if (policy === "none") {
      return <span className="cc-provider-key ok"><IconShieldCheck />{t("cc.assistant.providers.noKeyNeeded")}</span>;
    }
    const drawerOpen = activeKeyDrawerId === profile.id;
    if (profile.hasCredential) {
      return (
        <>
          <span className="cc-provider-key ok"><IconShieldCheck />{t("cc.assistant.providers.keySaved")}</span>
          <button type="button" className="cc-link-button" disabled={isBusy} onClick={() => toggleKeyDrawer(profile.id)}>
            {drawerOpen ? t("common.close") : t("cc.assistant.providers.changeKey")}
          </button>
        </>
      );
    }
    if (policy === "optional") {
      return (
        <>
          <span className="cc-provider-key">{t("cc.assistant.providers.keyOptional")}</span>
          <button type="button" className="cc-link-button" disabled={isBusy} onClick={() => toggleKeyDrawer(profile.id)}>
            {drawerOpen ? t("common.close") : t("cc.assistant.providers.setKey")}
          </button>
        </>
      );
    }
    return (
      <>
        <span className="cc-provider-key warn"><IconAlertTriangle />{t("cc.assistant.providers.keyMissing")}</span>
        <Button variant="secondary" size="compact" icon={<IconKey />} disabled={isBusy} onClick={() => toggleKeyDrawer(profile.id)}>
          {drawerOpen ? t("common.close") : t("cc.assistant.providers.setKey")}
        </Button>
      </>
    );
  }

  return (
    <SettingsGroup
      title={<>{t("cc.assistant.providers.libraryTitle")} <span className="cc-count">{profiles.length}</span></>}
      description={t("cc.assistant.providers.libraryDescription")}
      actions={profiles.length > 0 && (
        <Button variant="secondary" size="compact" icon={<IconPlus />} disabled={isBusy} onClick={() => onOpenCreate()}>
          {t("cc.assistant.providers.add")}
        </Button>
      )}
    >
      {profiles.length === 0 ? (
        <div className="cc-row cc-provider-empty">
          <div className="cc-row-text">
            <strong>{t("settings.providers.library.empty.title")}</strong>
            <small>{t("cc.assistant.providers.emptyBody")}</small>
          </div>
          <div className="cc-row-control">
            <Button variant="primary" size="compact" icon={<IconPlus />} disabled={isBusy} onClick={() => onOpenCreate()}>
              {t("cc.assistant.providers.add")}
            </Button>
          </div>
        </div>
      ) : profiles.map((profile) => {
        const policy = getProfileCredentialPolicy(profile);
        const inUse = ROLES.some((role) => selections[role] === profile.id);
        const drawerOpen = activeKeyDrawerId === profile.id && policy !== "none";

        return (
          <div key={profile.id} className="cc-provider-item">
            <div className="cc-row cc-provider-row">
              <ProviderLogo profile={profile} />
              <div className="cc-row-text">
                <strong>{profile.label}</strong>
                <small className="cc-provider-model">{modelLine(profile, t("cc.assistant.providers.systemVoice"))}</small>
                <small className={inUse ? "cc-provider-used" : ""}>{usedForLine(profile)}</small>
              </div>
              <div className="cc-row-control cc-provider-key-control">
                {renderKeyState(profile, policy)}
              </div>
              <div className="cc-provider-actions">
                <button
                  type="button"
                  className="cc-icon-button"
                  aria-label={t("cc.assistant.providers.editAria", { name: profile.label })}
                  title={t("settings.providers.library.edit")}
                  disabled={isBusy}
                  onClick={() => onOpenEdit(profile)}
                >
                  <IconPencil />
                </button>
                <button
                  type="button"
                  className="cc-icon-button"
                  aria-label={t("cc.assistant.providers.deleteAria", { name: profile.label })}
                  title={inUse ? t("cc.assistant.providers.deleteBlocked") : t("settings.providers.library.deleteHint")}
                  disabled={isBusy || inUse}
                  onClick={() => onDeleteProfile(profile.id)}
                >
                  <IconTrash />
                </button>
              </div>
            </div>

            {drawerOpen && (
              <div className="cc-provider-key-drawer">
                <label className="cc-provider-key-field">
                  <span>{profile.hasCredential ? t("cc.assistant.providers.replaceKey") : t("cc.assistant.providers.enterKey")}</span>
                  <input
                    type="password"
                    className="cc-input"
                    placeholder={t("cc.assistant.providers.keyPlaceholder")}
                    value={keyDraft}
                    disabled={isBusy}
                    autoFocus
                    onChange={(event) => setKeyDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void handleInlineKeySubmit(profile.id);
                      if (event.key === "Escape") setActiveKeyDrawerId(null);
                    }}
                  />
                </label>
                <div className="cc-actions">
                  <Button variant="primary" size="compact" disabled={isBusy || !keyDraft.trim()} onClick={() => void handleInlineKeySubmit(profile.id)}>
                    {keySaving ? t("settings.providers.library.drawer.saving") : t("cc.assistant.providers.saveKey")}
                  </Button>
                  {profile.hasCredential && (
                    <Button variant="secondary" size="compact" disabled={isBusy} onClick={() => void handleInlineKeyDelete(profile.id)}>
                      {t("cc.assistant.providers.removeKey")}
                    </Button>
                  )}
                  <span className="cc-spacer" />
                  <small className="cc-muted">{t("cc.assistant.providers.keyNote")}</small>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </SettingsGroup>
  );
}
