import React, { useCallback, useEffect, useState } from "react";
import {
  IconArrowRight,
  IconArrowsHorizontal,
  IconBrain,
  IconHistory,
  IconKeyboard,
  IconMessageCircle,
  IconMicrophone,
  IconResize,
  IconWaveform,
} from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { CompanionSnapshot } from "../../../state/companion-state.js";
import { PetPreviewCard } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useTransientToast } from "../hooks/useTransientToast.js";
import { useI18n } from "../i18n";
import type { CompanionCardPet } from "../pets/CompanionsPage.js";
import { resolveShortcutSaveOutcome } from "../settings-shortcut-state.js";
import { ShortcutRecorder } from "../settings/ShortcutRecorder.js";
import type { PreferencePatch, SettingsState } from "../settings/settings-types.js";
import { ConversationArchiveSection } from "../settings/history/index.js";
import { ProvidersSection, type ProviderControlCenterSnapshot } from "../settings/providers/index.js";
import {
  PageHeader,
  PageNotice,
  PageTabs,
  Segmented,
  Select,
  SettingRow,
  SettingsGroup,
  Switch,
  type PageTab,
} from "../shell/page-kit.js";
import "./assistant-page.css";

/** Assistant tabs. "providers" is also a host deep-link target. */
export type AssistantTab = "chat" | "providers" | "history";

export type AssistantPageApi = Pick<
  ControlCenterApi,
  | "getSettingsState"
  | "updatePreferences"
  | "getProviderProfiles"
  | "getCompanions"
  | "setPrimaryCompanion"
  | "onDashboardRefresh"
  | "onSettingsRefresh"
  | "onCompanionsRefresh"
  | "onProvidersRefresh"
>;

type ShortcutField = "voiceAssistantShortcut" | "chatShortcut";

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Assistant: how you talk with your primary pet. Chat & voice holds the
 * on-pet buttons and global shortcuts, Models & voices the AI providers, and
 * History the chat archive kept on this computer.
 */
export function AssistantPage({
  api,
  initialTab = "chat",
  myPets = [],
  onOpenPet,
  onOpenMyPets,
}: {
  readonly api: AssistantPageApi;
  readonly initialTab?: AssistantTab;
  readonly myPets?: readonly CompanionCardPet[];
  readonly onOpenPet?: (petId: string) => void;
  readonly onOpenMyPets?: () => void;
}) {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<AssistantTab>(initialTab);
  const [settings, setSettings] = useState<SettingsState | null>(null);
  const [companions, setCompanions] = useState<CompanionSnapshot | null>(null);
  const [providerSnapshot, setProviderSnapshot] = useState<ProviderControlCenterSnapshot | null>(null);
  const [providersLoading, setProvidersLoading] = useState(true);
  const [providerLoadError, setProviderLoadError] = useState<string | null>(null);
  const [shortcutErrors, setShortcutErrors] = useState<Record<ShortcutField, string>>({
    voiceAssistantShortcut: "",
    chatShortcut: "",
  });
  const [busy, setBusy] = useState("");
  const { toast: rawMessage, showToast: showMessage, clearToast: clearMessage } = useTransientToast(2200);
  const message = rawMessage ?? "";
  const setMessage = useCallback((next: string) => {
    if (next) showMessage(next);
    else clearMessage();
  }, [showMessage, clearMessage]);
  const [error, setError] = useState("");

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const loadProviders = useCallback(async () => {
    setProvidersLoading(true);
    setProviderLoadError(null);
    try {
      const next = await api.getProviderProfiles();
      setProviderSnapshot(next);
    } catch (err: unknown) {
      setProviderLoadError(errorText(err));
    } finally {
      setProvidersLoading(false);
    }
  }, [api]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [settingsResult, companionsResult] = await Promise.allSettled([
        api.getSettingsState(),
        api.getCompanions(),
      ]);
      if (!active) return;
      if (settingsResult.status === "fulfilled") {
        setSettings(settingsResult.value);
      } else {
        setError(errorText(settingsResult.reason));
      }
      if (companionsResult.status === "fulfilled") {
        setCompanions(companionsResult.value);
      } else {
        setError(errorText(companionsResult.reason));
      }
    })();
    void loadProviders();
    return () => {
      active = false;
    };
  }, [api, loadProviders]);

  // Keep companion, settings, and provider snapshots current when changed elsewhere (e.g. CLI / AI Setup).
  useEffect(() => {
    const refreshCompanions = () => {
      void api.getCompanions()
        .then(setCompanions)
        .catch((err: unknown) => setError(errorText(err)));
    };
    const refreshSettings = () => {
      void api.getSettingsState()
        .then(setSettings)
        .catch((err: unknown) => setError(errorText(err)));
    };
    const refreshProviders = () => {
      void api.getProviderProfiles()
        .then((next) => {
          setProviderSnapshot(next);
          setProviderLoadError(null);
        })
        .catch((err: unknown) => setProviderLoadError(errorText(err)));
    };
    const unsubDashboard = api.onDashboardRefresh?.(refreshCompanions);
    const unsubCompanions = api.onCompanionsRefresh?.(refreshCompanions);
    const unsubSettings = api.onSettingsRefresh?.(refreshSettings);
    const unsubProviders = api.onProvidersRefresh?.(refreshProviders);
    return () => {
      unsubDashboard?.();
      unsubCompanions?.();
      unsubSettings?.();
      unsubProviders?.();
    };
  }, [api]);

  const primaryCompanion =
    companions?.companions.find((companion) => companion.id === companions.primaryCompanionId) ?? null;
  const primaryPet = primaryCompanion
    ? myPets.find((pet) => pet.id === primaryCompanion.petId) ?? null
    : null;
  const brainReady = providerSnapshot?.statuses.text.state === "ready";
  const hasProvidersLoaded = providerSnapshot !== null;

  async function run(label: string, fn: () => Promise<void>) {
    try {
      setBusy(label);
      setError("");
      clearMessage();
      await fn();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  }

  function handleSelectPrimaryCompanion(companionId: string) {
    if (!companionId || companionId === companions?.primaryCompanionId) return;
    void run(t("pets.busy.settingPrimary"), async () => {
      await api.setPrimaryCompanion(companionId);
      setCompanions(await api.getCompanions());
    });
  }

  function patchPreferences(patch: PreferencePatch) {
    void run(t("settings.busy.saving"), async () => {
      const next = await api.updatePreferences(patch);
      setSettings(next);
      showMessage(t("settings.toast.assistantButtonsSaved"));
    });
  }

  function setShortcutError(field: ShortcutField, text: string) {
    setShortcutErrors((current) => ({ ...current, [field]: text }));
  }

  /** Saves a shortcut and reports whether the OS actually registered it. */
  function saveShortcut(field: ShortcutField, value: string) {
    const failedKey = field === "voiceAssistantShortcut"
      ? "settings.assistant.talkShortcut.failed"
      : "settings.assistant.chatShortcut.failed";
    const savedKey = field === "voiceAssistantShortcut"
      ? "settings.toast.talkShortcutSaved"
      : "settings.toast.chatShortcutSaved";
    setShortcutError(field, "");
    void run(t("settings.busy.saving"), async () => {
      try {
        const next = await api.updatePreferences({ [field]: value });
        setSettings(next);
        const rejection = shortcutRejection(field, value, next);
        if (rejection === null) {
          showMessage(t(savedKey));
          return;
        }
        const reason = rejection || t(failedKey);
        setShortcutError(field, reason);
        setError(reason);
      } catch (err) {
        const reason = err instanceof Error ? err.message : t("settings.assistant.shortcut.saveFailed");
        setShortcutError(field, reason);
        setError(reason);
      }
    });
  }

  const tabs: readonly PageTab<AssistantTab>[] = [
    { id: "chat", label: t("cc.assistant.tab.chat"), icon: <IconMessageCircle /> },
    {
      id: "providers",
      label: t("cc.assistant.tab.providers"),
      icon: <IconWaveform />,
      dot: hasProvidersLoaded && !brainReady,
    },
    { id: "history", label: t("cc.assistant.tab.history"), icon: <IconHistory /> },
  ];

  const description = primaryCompanion
    ? t("cc.assistant.description", { name: primaryCompanion.displayName })
    : t("cc.assistant.descriptionNoPet");

  const companionOptions = (companions?.companions ?? []).map((companion) => ({
    value: companion.id,
    label: companion.displayName,
  }));

  return (
    <div className="cc-page cc-assistant-page">
      <div className="cc-bounded">
        <PageHeader title={t("cc.assistant.title")} description={description} art="assistant" />

        {companions && (
          <div className="cc-assistant-strip">
            {primaryCompanion ? (
              <>
                <span className="cc-assistant-pet-avatar" aria-hidden="true">
                  <PetPreviewCard
                    src={primaryPet?.spritesheet ?? primaryPet?.preview}
                    label={primaryCompanion.displayName}
                    spriteLayout={primaryPet?.spriteLayout}
                    previewFormat={primaryPet?.previewFormat}
                    previewWidth={primaryPet?.previewWidth}
                    previewHeight={primaryPet?.previewHeight}
                    size="mini"
                    playing={false}
                  />
                </span>
                <span className="cc-assistant-strip-label">{t("cc.assistant.primaryPetLabel")}</span>
                {companionOptions.length > 1 ? (
                  <Select
                    label={t("cc.assistant.primaryPetLabel")}
                    options={companionOptions}
                    value={primaryCompanion.id}
                    disabled={Boolean(busy)}
                    onChange={handleSelectPrimaryCompanion}
                  />
                ) : (
                  <strong className="cc-assistant-strip-name">{primaryCompanion.displayName}</strong>
                )}
                {onOpenPet && (
                  <button
                    type="button"
                    className="cc-link-button cc-assistant-customize"
                    onClick={() => onOpenPet(primaryCompanion.petId)}
                  >
                    {t("cc.assistant.customizePet")}
                    <IconArrowRight size={13} aria-hidden="true" />
                  </button>
                )}
              </>
            ) : (
              <div className="cc-assistant-strip-empty">
                <span>{t("cc.assistant.noPetSelected")}</span>
                {onOpenMyPets && (
                  <button type="button" className="cc-link-button" onClick={onOpenMyPets}>
                    {t("cc.assistant.chooseInMyPets")}
                  </button>
                )}
              </div>
            )}

            <span className="cc-spacer" />

            {hasProvidersLoaded && (
              brainReady ? (
                <span className="cc-assistant-readiness is-ready">
                  <span className="cc-provider-status-dot" aria-hidden="true" />
                  {t("cc.assistant.readiness.ready")}
                </span>
              ) : (
                <button
                  type="button"
                  className="cc-assistant-readiness is-needs-setup"
                  onClick={() => setActiveTab("providers")}
                >
                  <span className="cc-provider-status-dot" aria-hidden="true" />
                  {t("cc.assistant.readiness.needsProvider")}
                </button>
              )
            )}
          </div>
        )}

        <PageTabs label={t("cc.assistant.title")} tabs={tabs} value={activeTab} onChange={setActiveTab} />

        {error && <PageNotice tone="error" onDismiss={() => setError("")}>{error}</PageNotice>}
        {message && <PageNotice tone="success">{message}</PageNotice>}

        {activeTab === "chat" && (
          <div role="tabpanel" aria-label={t("cc.assistant.tab.chat")}>
            <ChatAndVoiceTab
              settings={settings}
              busy={Boolean(busy)}
              shortcutErrors={shortcutErrors}
              primaryPetName={primaryCompanion?.displayName ?? null}
              showReadinessBanner={hasProvidersLoaded && !brainReady}
              onSetupBrain={() => setActiveTab("providers")}
              onPatch={patchPreferences}
              onSaveShortcut={saveShortcut}
            />
          </div>
        )}

        {activeTab === "providers" && (
          <div role="tabpanel" aria-label={t("cc.assistant.tab.providers")}>
            <ProvidersSection
              snapshot={providerSnapshot}
              loading={providersLoading}
              loadError={providerLoadError}
              onRetryLoad={() => void loadProviders()}
              onSnapshotChange={(next) => {
                setProviderSnapshot(next);
                setProviderLoadError(null);
              }}
              busy={busy}
              run={run}
              setMessage={setMessage}
              setError={setError}
            />
          </div>
        )}

        {activeTab === "history" && (
          <div role="tabpanel" aria-label={t("cc.assistant.tab.history")}>
            <ConversationArchiveSection
              petName={primaryCompanion?.displayName ?? null}
              primaryPet={primaryPet ? {
                name: primaryCompanion?.displayName ?? primaryPet.artworkName,
                preview: primaryPet.preview,
                spritesheet: primaryPet.spritesheet,
                previewFormat: primaryPet.previewFormat,
                previewWidth: primaryPet.previewWidth,
                previewHeight: primaryPet.previewHeight,
                spriteLayout: primaryPet.spriteLayout,
              } : null}
              brainReady={brainReady}
              chatShortcut={settings?.preferences.chatShortcut ?? ""}
              onSetupBrain={() => setActiveTab("providers")}
              busy={busy}
              setMessage={setMessage}
              setError={setError}
            />
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Returns null when the shortcut was saved and registered, otherwise the
 * reason it was not (an empty string when the host gave none).
 */
function shortcutRejection(field: ShortcutField, requested: string, next: SettingsState): string | null {
  if (field === "voiceAssistantShortcut") {
    const outcome = resolveShortcutSaveOutcome(requested, next);
    return outcome.accepted ? null : outcome.reason ?? "";
  }
  const saved = next.preferences.chatShortcut ?? "";
  const status = next.chatShortcutStatus;
  const registered = status?.status === "registered" && status.accelerator === requested && !status.reason;
  const accepted = saved === requested && (requested === "" || registered);
  return accepted ? null : status?.reason ?? "";
}

function ChatAndVoiceTab({
  settings,
  busy,
  shortcutErrors,
  primaryPetName,
  showReadinessBanner,
  onSetupBrain,
  onPatch,
  onSaveShortcut,
}: {
  readonly settings: SettingsState | null;
  readonly busy: boolean;
  readonly shortcutErrors: Record<ShortcutField, string>;
  readonly primaryPetName: string | null;
  readonly showReadinessBanner: boolean;
  readonly onSetupBrain: () => void;
  readonly onPatch: (patch: PreferencePatch) => void;
  readonly onSaveShortcut: (field: ShortcutField, value: string) => void;
}) {
  const { t } = useI18n();
  const preferences = settings?.preferences;
  const disabled = !settings || busy;
  const showChatButton = preferences?.showChatButton ?? false;
  const showTalkButton = preferences?.showTalkButton ?? false;
  const buttonsHidden = !showChatButton && !showTalkButton;
  const chatShortcut = preferences?.chatShortcut ?? "";
  const talkShortcut = preferences?.voiceAssistantShortcut ?? "";
  const chatStatusReason = chatShortcut ? settings?.chatShortcutStatus?.reason : undefined;
  const talkStatusReason = talkShortcut ? settings?.voiceAssistantShortcutStatus?.reason : undefined;

  const chatNote = shortcutErrors.chatShortcut
    ? { tone: "error" as const, text: shortcutErrors.chatShortcut }
    : chatStatusReason
      ? { tone: "warning" as const, text: chatStatusReason }
      : null;
  const talkNote = shortcutErrors.voiceAssistantShortcut
    ? { tone: "error" as const, text: shortcutErrors.voiceAssistantShortcut }
    : talkStatusReason
      ? { tone: "warning" as const, text: talkStatusReason }
      : null;

  return (
    <div className="cc-stack">
      {showReadinessBanner && (
        <div className="cc-assistant-readiness-banner" role="status">
          <span className="cc-row-icon cc-role-icon role-text" aria-hidden="true">
            <IconBrain />
          </span>
          <span className="cc-assistant-readiness-copy">
            {primaryPetName
              ? t("cc.assistant.readiness.bannerWithPet", { name: primaryPetName })
              : t("cc.assistant.readiness.bannerNoPet")}
          </span>
          <Button variant="primary" size="compact" onClick={onSetupBrain}>
            {t("cc.assistant.readiness.setupCta")}
          </Button>
        </div>
      )}

      <SettingsGroup title={t("cc.assistant.onPet.title")} description={t("cc.assistant.onPet.description")}>
        <SettingRow
          icon={<IconMessageCircle />}
          label={t("settings.assistant.chatButton.title")}
          description={t("settings.assistant.chatButton.description")}
          control={(
            <Switch
              checked={showChatButton}
              label={t("settings.assistant.chatButton.title")}
              disabled={disabled}
              onChange={(checked) => onPatch({ showChatButton: checked })}
            />
          )}
        />
        <SettingRow
          icon={<IconMicrophone />}
          label={t("settings.assistant.talkButton.title")}
          description={t("settings.assistant.talkButton.description")}
          control={(
            <Switch
              checked={showTalkButton}
              label={t("settings.assistant.talkButton.title")}
              disabled={disabled}
              onChange={(checked) => onPatch({ showTalkButton: checked })}
            />
          )}
        />
        <div className={buttonsHidden ? "cc-row-muted" : undefined}>
          <SettingRow
            icon={<IconArrowsHorizontal />}
            label={t("settings.assistant.buttons.position.title")}
            description={t("settings.assistant.buttons.position.description")}
            control={(
              <Segmented
                label={t("settings.assistant.buttons.position.title")}
                value={preferences?.petButtonsPosition ?? "right"}
                disabled={disabled || buttonsHidden}
                small
                options={[
                  { value: "left", label: t("settings.assistant.buttons.position.left") },
                  { value: "right", label: t("settings.assistant.buttons.position.right") },
                ]}
                onChange={(value) => onPatch({ petButtonsPosition: value })}
              />
            )}
          />
        </div>
        <div className={buttonsHidden ? "cc-row-muted" : undefined}>
          <SettingRow
            icon={<IconResize />}
            label={t("settings.assistant.buttons.size.title")}
            description={t("settings.assistant.buttons.size.description")}
            control={(
              <Segmented
                label={t("settings.assistant.buttons.size.title")}
                value={preferences?.petButtonsSize ?? "medium"}
                disabled={disabled || buttonsHidden}
                small
                options={[
                  { value: "small", label: t("settings.assistant.buttons.size.small") },
                  { value: "medium", label: t("settings.assistant.buttons.size.medium") },
                  { value: "large", label: t("settings.assistant.buttons.size.large") },
                ]}
                onChange={(value) => onPatch({ petButtonsSize: value })}
              />
            )}
          />
        </div>
      </SettingsGroup>

      <SettingsGroup title={t("cc.assistant.shortcuts.title")} description={t("cc.assistant.shortcuts.description")}>
        <SettingRow
          icon={<IconKeyboard />}
          label={t("settings.assistant.chatShortcut.title")}
          description={t("settings.assistant.chatShortcut.description")}
          note={chatNote}
          control={(
            <ShortcutRecorder
              accelerator={chatShortcut}
              label={t("settings.assistant.chatShortcut.title")}
              disabled={disabled}
              clearable
              onCapture={(value) => onSaveShortcut("chatShortcut", value)}
              onClear={() => onSaveShortcut("chatShortcut", "")}
            />
          )}
        />
        <SettingRow
          icon={<IconKeyboard />}
          label={t("settings.assistant.talkShortcut.title")}
          description={t("settings.assistant.talkShortcut.description")}
          note={talkNote}
          control={(
            <ShortcutRecorder
              accelerator={talkShortcut}
              label={t("settings.assistant.talkShortcut.title")}
              disabled={disabled}
              clearable
              onCapture={(value) => onSaveShortcut("voiceAssistantShortcut", value)}
              onClear={() => onSaveShortcut("voiceAssistantShortcut", "")}
            />
          )}
        />
      </SettingsGroup>
    </div>
  );
}
