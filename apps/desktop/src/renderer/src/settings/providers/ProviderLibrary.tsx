import { useEffect, useState } from "react";
import {
  IconAlertTriangle,
  IconCloud,
  IconKey,
  IconPencil,
  IconPlus,
  IconServer,
  IconShieldCheck,
  IconTrash,
  IconVolume,
} from "@tabler/icons-react";

import { ConfirmDialog } from "../../components/ui/AccessibleDialog.js";
import { Button } from "../../components/ui/Button.js";
import { useI18n } from "../../i18n.js";
import { SettingsGroup } from "../../shell/page-kit.js";
import { CUSTOM_TEMPLATE } from "./presets.js";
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
  readonly loading?: boolean;
  readonly busy: string;
  readonly activeKeyDrawerId: string | null;
  readonly onActiveKeyDrawerIdChange: (profileId: string | null) => void;
  readonly onOpenCreate: (presetId?: string) => void;
  readonly onOpenEdit: (profile: ProviderProfileSummary) => void;
  readonly onDeleteProfile: (profileId: string) => void;
  readonly onSaveCredential: (profileId: string, credentialValue: string) => Promise<void>;
  readonly onDeleteCredential: (profileId: string) => Promise<void>;
};

const ROLES: readonly ProviderRole[] = ["text", "stt", "tts"];

const QUICK_START_PROVIDERS = [
  {
    presetId: "openai",
    name: "OpenAI",
    subtitleKey: "cc.assistant.providers.quickStart.openai",
    logo: "provider-logos/openai.svg",
    monochrome: true,
  },
  {
    presetId: "anthropic",
    name: "Anthropic",
    subtitleKey: "cc.assistant.providers.quickStart.anthropic",
    logo: "provider-logos/anthropic.svg",
    monochrome: false,
  },
  {
    presetId: "openrouter",
    name: "OpenRouter",
    subtitleKey: "cc.assistant.providers.quickStart.openrouter",
    logo: "provider-logos/openrouter.svg",
    monochrome: true,
  },
  {
    presetId: "ollama",
    name: "Ollama (Local)",
    subtitleKey: "cc.assistant.providers.quickStart.ollama",
    logo: "provider-logos/ollama.svg",
    monochrome: true,
  },
] as const;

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
 * The saved providers. Shows a 4-tile Quick-Start picker when empty, and
 * clean rows with unified keychain key management + delete confirmation when populated.
 */
export function ProviderLibrary({
  snapshot,
  loading = false,
  busy,
  activeKeyDrawerId,
  onActiveKeyDrawerIdChange,
  onOpenCreate,
  onOpenEdit,
  onDeleteProfile,
  onSaveCredential,
  onDeleteCredential,
}: ProviderLibraryProps) {
  const { t } = useI18n();
  const profiles = snapshot?.profiles ?? [];
  const selections = snapshot?.selections ?? { text: null, stt: null, tts: null };

  const [keyDraft, setKeyDraft] = useState("");
  const [keySaving, setKeySaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<ProviderProfileSummary | null>(null);

  // Clear unsaved API-key drafts whenever the active key drawer switches to another provider.
  useEffect(() => {
    setKeyDraft("");
  }, [activeKeyDrawerId]);

  const isBusy = Boolean(busy) || keySaving;

  async function handleInlineKeySubmit(profileId: string) {
    if (!keyDraft.trim()) return;
    setKeySaving(true);
    try {
      await onSaveCredential(profileId, keyDraft.trim());
      setKeyDraft("");
      onActiveKeyDrawerIdChange(null);
    } finally {
      setKeySaving(false);
    }
  }

  async function handleInlineKeyDelete(profileId: string) {
    setKeySaving(true);
    try {
      await onDeleteCredential(profileId);
      onActiveKeyDrawerIdChange(null);
    } finally {
      setKeySaving(false);
    }
  }

  function toggleKeyDrawer(profileId: string) {
    onActiveKeyDrawerIdChange(activeKeyDrawerId === profileId ? null : profileId);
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

  if (loading && snapshot === null) {
    return (
      <SettingsGroup title={t("cc.assistant.providers.libraryTitle")} description={t("cc.assistant.providers.libraryDescription")}>
        <div className="cc-row cc-provider-skeleton-row" aria-hidden="true">
          <span className="cc-skeleton cc-provider-skeleton-icon" />
          <div className="cc-row-text">
            <span className="cc-skeleton cc-provider-skeleton-title" />
            <span className="cc-skeleton cc-provider-skeleton-sub" />
          </div>
          <span className="cc-skeleton cc-provider-skeleton-pill" />
        </div>
      </SettingsGroup>
    );
  }

  return (
    <>
      <SettingsGroup
        title={<>{t("cc.assistant.providers.libraryTitle")} <span className="cc-count">{profiles.length}</span></>}
        description={t("cc.assistant.providers.libraryDescription")}
        actions={
          profiles.length === 0 ? (
            <Button
              variant="secondary"
              size="compact"
              icon={<IconPlus />}
              disabled={isBusy}
              onClick={() => onOpenCreate(CUSTOM_TEMPLATE.id)}
            >
              {t("cc.assistant.providers.addCustom")}
            </Button>
          ) : (
            <Button variant="secondary" size="compact" icon={<IconPlus />} disabled={isBusy} onClick={() => onOpenCreate()}>
              {t("cc.assistant.providers.add")}
            </Button>
          )
        }
      >
        {profiles.length === 0 ? (
          <div className="cc-provider-quickstart">
            <div className="cc-provider-quickstart-grid">
              {QUICK_START_PROVIDERS.map((provider) => (
                <button
                  key={provider.presetId}
                  type="button"
                  className="cc-provider-quickstart-tile"
                  disabled={isBusy}
                  onClick={() => onOpenCreate(provider.presetId)}
                >
                  <span className="cc-provider-logo" aria-hidden="true">
                    <img
                      src={provider.logo}
                      alt=""
                      className={provider.monochrome ? "is-mono" : ""}
                      draggable={false}
                    />
                  </span>
                  <span className="cc-provider-quickstart-copy">
                    <strong>{provider.name}</strong>
                    <small>{t(provider.subtitleKey)}</small>
                  </span>
                </button>
              ))}
            </div>
            <p className="cc-provider-quickstart-foot">
              <IconShieldCheck size={14} aria-hidden="true" />
              <span>{t("cc.assistant.providers.keyNote")}</span>
            </p>
          </div>
        ) : profiles.map((profile) => {
          const policy = getProfileCredentialPolicy(profile);
          const inUse = ROLES.some((role) => selections[role] === profile.id);
          const drawerOpen = activeKeyDrawerId === profile.id && policy !== "none";

          return (
            <div key={profile.id} className="cc-provider-item" data-provider-row-id={profile.id}>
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
                    onClick={() => setPendingDelete(profile)}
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
                        if (event.key === "Escape") onActiveKeyDrawerIdChange(null);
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

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title={t("cc.assistant.providers.deleteConfirmTitle", { name: pendingDelete?.label ?? "" })}
        message={t("cc.assistant.providers.deleteConfirmBody")}
        confirmLabel={t("cc.assistant.providers.deleteConfirmBtn")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        danger
        busy={isBusy}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => {
          if (!pendingDelete) return;
          const id = pendingDelete.id;
          setPendingDelete(null);
          onDeleteProfile(id);
        }}
      />
    </>
  );
}
