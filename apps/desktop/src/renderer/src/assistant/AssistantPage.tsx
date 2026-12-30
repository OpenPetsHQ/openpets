import React, { useCallback, useEffect, useState } from "react";
import { IconHistory, IconMessageCircle, IconWaveform } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { CompanionSnapshot } from "../../../state/companion-state.js";
import { useTransientToast } from "../hooks/useTransientToast.js";
import { useI18n } from "../i18n";
import type { CompanionCardPet, CompanionMotionPlaybackApi } from "../pets/CompanionsPage.js";
import { resolveShortcutSaveOutcome } from "../settings-shortcut-state.js";
import type { PreferencePatch, SettingsState } from "../settings/settings-types.js";
import { ConversationArchiveSection } from "../settings/history/index.js";
import { ProvidersSection, type ProviderControlCenterSnapshot } from "../settings/providers/index.js";
import {
  PageHeader,
  PageNotice,
  PageTabs,
  type PageTab,
} from "../shell/page-kit.js";
import { assistantReadiness } from "./assistant-readiness.js";
import { AssistantPetStage } from "./AssistantPetStage.js";
import { ChatAndVoiceTab, type ShortcutField } from "./ChatAndVoiceTab.js";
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

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Assistant: how you talk with your primary pet. Chat & voice shows the pet
 * with its buttons and holds the shortcuts, Models & voices the AI services,
 * and History the chat archive kept on this computer.
 */
export function AssistantPage({
  api,
  initialTab = "chat",
  myPets = [],
  customSceneIds = [],
  motionPlaybackApi,
  onOpenPet,
  onOpenMyPets,
}: {
  readonly api: AssistantPageApi;
  readonly initialTab?: AssistantTab;
  readonly myPets?: readonly CompanionCardPet[];
  readonly customSceneIds?: readonly string[];
  readonly motionPlaybackApi?: CompanionMotionPlaybackApi;
  readonly onOpenPet?: (petId: string) => void;
  readonly onOpenMyPets?: () => void;
}) {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<AssistantTab>(initialTab);
  const [settings, setSettings] = useState<SettingsState | null>(null);
  const [companions, setCompanions] = useState<CompanionSnapshot | null>(null);
  /** The service picked on the Chat tab, whose form opens on the Models tab. */
  const [connecting, setConnecting] = useState<{ readonly presetId?: string } | null>(null);
  const [justConnected, setJustConnected] = useState(false);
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
  const readiness = providerSnapshot ? assistantReadiness(providerSnapshot) : null;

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

  /** The pet beside the settings shows the change, so saving stays silent. */
  function patchPreferences(patch: PreferencePatch) {
    setError("");
    void api.updatePreferences(patch)
      .then(setSettings)
      .catch((err: unknown) => setError(errorText(err)));
  }

  function setShortcutError(field: ShortcutField, text: string) {
    setShortcutErrors((current) => ({ ...current, [field]: text }));
  }

  /** Saves a shortcut and reports whether the OS actually registered it. */
  async function saveShortcut(field: ShortcutField, value: string): Promise<void> {
    const failedKey = field === "voiceAssistantShortcut"
      ? "settings.assistant.talkShortcut.failed"
      : "settings.assistant.chatShortcut.failed";
    setShortcutError(field, "");
    try {
      const next = await api.updatePreferences({ [field]: value });
      setSettings(next);
      const rejection = shortcutRejection(field, value, next);
      if (rejection !== null) {
        setShortcutError(field, rejection || t(failedKey));
      }
    } catch (err) {
      setShortcutError(field, err instanceof Error ? err.message : t("settings.assistant.shortcut.saveFailed"));
    }
  }

  /**
   * The first working model ends setup: return to the pet, and make sure there
   * is something to click, since both buttons start hidden.
   */
  function handleProvidersChanged(next: ProviderControlCenterSnapshot) {
    const isFirstModel = readiness?.nothingConnected && assistantReadiness(next).canChat;
    setProviderSnapshot(next);
    setProviderLoadError(null);
    if (!isFirstModel) return;
    clearMessage();
    setJustConnected(true);
    setActiveTab("chat");
    if (!settings?.preferences.showChatButton && !settings?.preferences.chatShortcut) {
      patchPreferences({ showChatButton: true });
    }
  }

  const tabs: readonly PageTab<AssistantTab>[] = [
    { id: "chat", label: t("cc.assistant.tab.chat"), icon: <IconMessageCircle /> },
    {
      id: "providers",
      label: t("cc.assistant.tab.providers"),
      icon: <IconWaveform />,
      dot: readiness !== null && !readiness.canChat,
    },
    { id: "history", label: t("cc.assistant.tab.history"), icon: <IconHistory /> },
  ];

  return (
    <div className="cc-page cc-assistant-page">
      <div className="cc-bounded">
        <PageHeader title={t("cc.assistant.title")} description={t("cc.assistant.description")} art="assistant" />

        <PageTabs label={t("cc.assistant.title")} tabs={tabs} value={activeTab} onChange={setActiveTab} />

        {error && <PageNotice tone="error" onDismiss={() => setError("")}>{error}</PageNotice>}
        {message && <PageNotice tone="success">{message}</PageNotice>}

        {justConnected && activeTab === "chat" && (
          <PageNotice tone="success" onDismiss={() => setJustConnected(false)}>
            {t("cc.assistant.setup.done")}
          </PageNotice>
        )}

        {activeTab === "chat" && (
          <div role="tabpanel" aria-label={t("cc.assistant.tab.chat")}>
            <ChatAndVoiceTab
              settings={settings}
              readiness={readiness}
              shortcutErrors={shortcutErrors}
              stage={companions && (
                <AssistantPetStage
                  pet={primaryPet}
                  primary={primaryCompanion}
                  companions={companions.companions}
                  buttons={settings?.preferences ?? null}
                  customSceneIds={customSceneIds}
                  motionPlaybackApi={motionPlaybackApi}
                  busy={Boolean(busy)}
                  onSelectPrimary={handleSelectPrimaryCompanion}
                  onOpenPet={onOpenPet}
                  onOpenMyPets={onOpenMyPets}
                />
              )}
              onConnect={(presetId) => {
                setConnecting({ presetId });
                setActiveTab("providers");
              }}
              onOpenModels={() => setActiveTab("providers")}
              onPatch={patchPreferences}
              onSaveShortcut={(field, value) => void saveShortcut(field, value)}
            />
          </div>
        )}

        {activeTab === "providers" && (
          <div role="tabpanel" aria-label={t("cc.assistant.tab.providers")}>
            <ProvidersSection
              snapshot={providerSnapshot}
              loading={providersLoading}
              loadError={providerLoadError}
              connecting={connecting}
              onConnectingOpened={() => setConnecting(null)}
              onRetryLoad={() => void loadProviders()}
              onSnapshotChange={handleProvidersChanged}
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
              key={primaryCompanion?.id ?? "none"}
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
              brainReady={readiness?.canChat ?? false}
              chatShortcut={settings?.preferences.chatShortcut ?? ""}
              chatButtonShown={settings?.preferences.showChatButton ?? false}
              onSetupBrain={() => setActiveTab("providers")}
              onOpenChatSettings={() => setActiveTab("chat")}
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
