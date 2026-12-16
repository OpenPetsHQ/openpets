import React, { useEffect, useState } from "react";
import { IconArrowsHorizontal, IconHistory, IconKeyboard, IconMessageCircle, IconMicrophone, IconResize, IconWaveform } from "@tabler/icons-react";

import type { CompanionSnapshot } from "../../../state/companion-state.js";
import { useI18n } from "../i18n";
import { resolveShortcutSaveOutcome } from "../settings-shortcut-state.js";
import { ShortcutRecorder } from "../settings/ShortcutRecorder.js";
import type { PreferencePatch, SettingsState } from "../settings/settings-types.js";
import { ConversationArchiveSection } from "../settings/history/index.js";
import { ProvidersSection, type ProviderControlCenterSnapshot } from "../settings/providers/index.js";
import { PageHeader, PageNotice, PageTabs, Segmented, SettingRow, SettingsGroup, Switch, type PageTab } from "../shell/page-kit.js";
import "./assistant-page.css";

/** Assistant tabs. "providers" is also a host deep-link target. */
export type AssistantTab = "chat" | "providers" | "history";

export type AssistantPageApi = {
  getSettingsState(): Promise<SettingsState>;
  updatePreferences(patch: PreferencePatch): Promise<SettingsState>;
  getProviderProfiles(): Promise<ProviderControlCenterSnapshot>;
  getCompanions(): Promise<CompanionSnapshot>;
  onDashboardRefresh?(callback: () => void): () => void;
  onSettingsRefresh?(callback: () => void): () => void;
  onCompanionsRefresh?(callback: () => void): () => void;
  onProvidersRefresh?(callback: () => void): () => void;
};

type ShortcutField = "voiceAssistantShortcut" | "chatShortcut";

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Assistant: how you talk with your primary pet. Chat & voice holds the
 * on-pet buttons and global shortcuts, Models & voices the AI providers, and
 * History the chat archive kept on this computer.
 */
export function AssistantPage({ api, initialTab = "chat" }: {
  readonly api: AssistantPageApi;
  readonly initialTab?: AssistantTab;
}) {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<AssistantTab>(initialTab);
  const [settings, setSettings] = useState<SettingsState | null>(null);
  const [companions, setCompanions] = useState<CompanionSnapshot | null>(null);
  const [providerSnapshot, setProviderSnapshot] = useState<ProviderControlCenterSnapshot | null>(null);
  const [shortcutErrors, setShortcutErrors] = useState<Record<ShortcutField, string>>({ voiceAssistantShortcut: "", chatShortcut: "" });
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    void (async () => {
      const [nextSettings, nextProvider, nextCompanions] = await Promise.all([
        api.getSettingsState(),
        api.getProviderProfiles().catch(() => null),
        api.getCompanions(),
      ]);
      setSettings(nextSettings);
      setProviderSnapshot(nextProvider);
      setCompanions(nextCompanions);
    })().catch((err: unknown) => setError(errorText(err)));
  }, [api]);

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
        .then(setProviderSnapshot)
        .catch((err: unknown) => setError(errorText(err)));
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

  useEffect(() => {
    if (!message) return;
    const timeout = window.setTimeout(() => setMessage(""), 2200);
    return () => window.clearTimeout(timeout);
  }, [message]);

  const primaryCompanion = companions?.companions.find((companion) => companion.id === companions.primaryCompanionId) ?? null;

  async function run(label: string, fn: () => Promise<void>) {
    try {
      setBusy(label);
      setError("");
      setMessage("");
      await fn();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  }

  function patchPreferences(patch: PreferencePatch) {
    void run(t("settings.busy.saving"), async () => {
      const next = await api.updatePreferences(patch);
      setSettings(next);
      setMessage(t("settings.toast.assistantButtonsSaved"));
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
          setMessage(t(savedKey));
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
    { id: "providers", label: t("cc.assistant.tab.providers"), icon: <IconWaveform /> },
    { id: "history", label: t("cc.assistant.tab.history"), icon: <IconHistory /> },
  ];

  const description = primaryCompanion
    ? t("cc.assistant.description", { name: primaryCompanion.displayName })
    : t("cc.assistant.descriptionNoPet");

  return (
    <div className="cc-page cc-assistant-page">
      <PageHeader title={t("cc.assistant.title")} description={description} art="assistant" />
      <PageTabs label={t("cc.assistant.title")} tabs={tabs} value={activeTab} onChange={setActiveTab} />

      {error && <PageNotice tone="error" onDismiss={() => setError("")}>{error}</PageNotice>}
      {message && <PageNotice tone="success">{message}</PageNotice>}

      {activeTab === "chat" && (
        <ChatAndVoiceTab
          settings={settings}
          busy={Boolean(busy)}
          shortcutErrors={shortcutErrors}
          onPatch={patchPreferences}
          onSaveShortcut={saveShortcut}
        />
      )}

      {activeTab === "providers" && (
        <ProvidersSection
          snapshot={providerSnapshot}
          onSnapshotChange={setProviderSnapshot}
          busy={busy}
          run={run}
          setMessage={setMessage}
          setError={setError}
        />
      )}

      {activeTab === "history" && (
        <ConversationArchiveSection
          petName={primaryCompanion?.displayName ?? null}
          busy={busy}
          setMessage={setMessage}
          setError={setError}
        />
      )}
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

function ChatAndVoiceTab({ settings, busy, shortcutErrors, onPatch, onSaveShortcut }: {
  readonly settings: SettingsState | null;
  readonly busy: boolean;
  readonly shortcutErrors: Record<ShortcutField, string>;
  readonly onPatch: (patch: PreferencePatch) => void;
  readonly onSaveShortcut: (field: ShortcutField, value: string) => void;
}) {
  const { t } = useI18n();
  const preferences = settings?.preferences;
  const disabled = !settings || busy;
  const talkShortcut = preferences?.voiceAssistantShortcut ?? "";
  const talkStatusReason = talkShortcut ? settings?.voiceAssistantShortcutStatus?.reason : undefined;

  const talkNote = shortcutErrors.voiceAssistantShortcut
    ? { tone: "error" as const, text: shortcutErrors.voiceAssistantShortcut }
    : talkStatusReason
      ? { tone: "warning" as const, text: talkStatusReason }
      : null;
  const chatNote = shortcutErrors.chatShortcut
    ? { tone: "error" as const, text: shortcutErrors.chatShortcut }
    : null;

  return (
    <div className="cc-stack">
      <SettingsGroup title={t("cc.assistant.onPet.title")} description={t("cc.assistant.onPet.description")}>
        <SettingRow
          icon={<IconMessageCircle />}
          label={t("settings.assistant.chatButton.title")}
          description={t("settings.assistant.chatButton.description")}
          control={(
            <Switch
              checked={preferences?.showChatButton ?? false}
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
              checked={preferences?.showTalkButton ?? false}
              label={t("settings.assistant.talkButton.title")}
              disabled={disabled}
              onChange={(checked) => onPatch({ showTalkButton: checked })}
            />
          )}
        />
        <SettingRow
          icon={<IconArrowsHorizontal />}
          label={t("settings.assistant.buttons.position.title")}
          description={t("settings.assistant.buttons.position.description")}
          control={(
            <Segmented
              label={t("settings.assistant.buttons.position.title")}
              value={preferences?.petButtonsPosition ?? "right"}
              disabled={disabled}
              options={[
                { value: "left", label: t("settings.assistant.buttons.position.left") },
                { value: "right", label: t("settings.assistant.buttons.position.right") },
              ]}
              onChange={(value) => onPatch({ petButtonsPosition: value })}
            />
          )}
        />
        <SettingRow
          icon={<IconResize />}
          label={t("settings.assistant.buttons.size.title")}
          description={t("settings.assistant.buttons.size.description")}
          control={(
            <Segmented
              label={t("settings.assistant.buttons.size.title")}
              value={preferences?.petButtonsSize ?? "medium"}
              disabled={disabled}
              options={[
                { value: "small", label: t("settings.assistant.buttons.size.small") },
                { value: "medium", label: t("settings.assistant.buttons.size.medium") },
                { value: "large", label: t("settings.assistant.buttons.size.large") },
              ]}
              onChange={(value) => onPatch({ petButtonsSize: value })}
            />
          )}
        />
      </SettingsGroup>

      <SettingsGroup title={t("cc.assistant.shortcuts.title")} description={t("cc.assistant.shortcuts.description")}>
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
        <SettingRow
          icon={<IconKeyboard />}
          label={t("settings.assistant.chatShortcut.title")}
          description={t("settings.assistant.chatShortcut.description")}
          note={chatNote}
          control={(
            <ShortcutRecorder
              accelerator={preferences?.chatShortcut ?? ""}
              label={t("settings.assistant.chatShortcut.title")}
              disabled={disabled}
              clearable
              onCapture={(value) => onSaveShortcut("chatShortcut", value)}
              onClear={() => onSaveShortcut("chatShortcut", "")}
            />
          )}
        />
      </SettingsGroup>
    </div>
  );
}
