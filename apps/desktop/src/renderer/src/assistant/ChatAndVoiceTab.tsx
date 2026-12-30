import type { ReactNode } from "react";
import { IconAlertTriangle, IconMessageCircle, IconMicrophone } from "@tabler/icons-react";

import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n";
import { ProviderQuickStart } from "../settings/providers/index.js";
import type { ProviderRole } from "../settings/providers/types.js";
import type { PreferencePatch, SettingsState } from "../settings/settings-types.js";
import { ShortcutRecorder } from "../settings/ShortcutRecorder.js";
import { Segmented, SettingRow, Switch } from "../shell/page-kit.js";
import type { AssistantReadiness } from "./assistant-readiness.js";

export type ShortcutField = "voiceAssistantShortcut" | "chatShortcut";

type RowNote = { readonly tone: "warning" | "error"; readonly text: string } | null;

function shortcutNote(error: string, accelerator: string, statusReason: string | undefined): RowNote {
  if (error) return { tone: "error", text: error };
  if (accelerator && statusReason) return { tone: "warning", text: statusReason };
  return null;
}

/** The two ways to reach the pet, each with its button and shortcut, beside the pet that wears them. */
export function ChatAndVoiceTab({
  settings,
  readiness,
  shortcutErrors,
  stage,
  onConnect,
  onOpenModels,
  onPatch,
  onSaveShortcut,
}: {
  readonly settings: SettingsState | null;
  /** Null until the providers have loaded. */
  readonly readiness: AssistantReadiness | null;
  readonly shortcutErrors: Readonly<Record<ShortcutField, string>>;
  readonly stage: ReactNode;
  readonly onConnect: (presetId?: string) => void;
  readonly onOpenModels: () => void;
  readonly onPatch: (patch: PreferencePatch) => void;
  readonly onSaveShortcut: (field: ShortcutField, value: string) => void;
}) {
  const { t, locale } = useI18n();
  const preferences = settings?.preferences;
  const disabled = !settings;
  const buttonsHidden = !preferences?.showChatButton && !preferences?.showTalkButton;
  const chatShortcut = preferences?.chatShortcut ?? "";
  const talkShortcut = preferences?.voiceAssistantShortcut ?? "";

  function roleList(roles: readonly ProviderRole[]): string {
    const names = roles.map((role) => t(`settings.providers.role.${role}.name`));
    return new Intl.ListFormat(locale, { type: "conjunction" }).format(names);
  }

  return (
    <div className="cc-stack">
      {readiness?.nothingConnected && <ProviderQuickStart onPick={onConnect} />}
      {readiness && !readiness.nothingConnected && !readiness.canChat && (
        <div className="cc-assistant-fix" role="status">
          <IconAlertTriangle aria-hidden="true" />
          <span>{t("cc.assistant.setup.fixBody")}</span>
          <Button variant="primary" size="compact" onClick={onOpenModels}>
            {t("cc.assistant.setup.fixCta")}
          </Button>
        </div>
      )}

      <div className="cc-assistant-reach">
        {stage}

        <div className="cc-assistant-ways">
          <section className="cc-list">
            <WayHeading
              icon={<IconMessageCircle />}
              title={t("cc.assistant.chat.title")}
              body={t("cc.assistant.chat.body")}
            />
            <SettingRow
              label={t("cc.assistant.way.button")}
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
              label={t("cc.assistant.way.shortcut")}
              description={t("cc.assistant.way.shortcutHint")}
              note={shortcutNote(shortcutErrors.chatShortcut, chatShortcut, settings?.chatShortcutStatus?.reason)}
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
          </section>

          <section className="cc-list">
            <WayHeading
              icon={<IconMicrophone />}
              tone="talk"
              title={t("cc.assistant.talk.title")}
              body={t("cc.assistant.talk.body")}
            />
            {readiness?.canChat && readiness.missingForTalk.length > 0 && (
              <div className="cc-assistant-needs" role="status">
                <span>{t("cc.assistant.talk.needs", { roles: roleList(readiness.missingForTalk) })}</span>
                <button type="button" className="cc-link-button" onClick={onOpenModels}>
                  {t("cc.assistant.talk.setUp")}
                </button>
              </div>
            )}
            <SettingRow
              label={t("cc.assistant.way.button")}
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
              label={t("cc.assistant.way.shortcut")}
              description={t("cc.assistant.way.shortcutHint")}
              note={shortcutNote(
                shortcutErrors.voiceAssistantShortcut,
                talkShortcut,
                settings?.voiceAssistantShortcutStatus?.reason,
              )}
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
          </section>

          <section className={`cc-list ${buttonsHidden ? "cc-row-muted" : ""}`}>
            <SettingRow
              label={t("settings.assistant.buttons.position.title")}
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
            <SettingRow
              label={t("settings.assistant.buttons.size.title")}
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
          </section>
        </div>
      </div>
    </div>
  );
}

function WayHeading({ icon, tone = "chat", title, body }: {
  readonly icon: ReactNode;
  readonly tone?: "chat" | "talk";
  readonly title: string;
  readonly body: string;
}) {
  return (
    <header className="cc-assistant-way-head">
      <span className={`cc-assistant-way-icon is-${tone}`} aria-hidden="true">{icon}</span>
      <div>
        <h2>{title}</h2>
        <p>{body}</p>
      </div>
    </header>
  );
}
