import type { ReactNode } from "react";
import { IconBrain, IconEar, IconVolume, IconWaveform } from "@tabler/icons-react";

import { useI18n } from "../../i18n.js";
import { Select, SettingsGroup } from "../../shell/page-kit.js";
import { ProviderStatusBadge } from "./ProviderStatusBadge.js";
import {
  getProfileCredentialPolicy,
  profileSupportsRole,
  type ProviderControlCenterSnapshot,
  type ProviderProfileSummary,
  type ProviderRole,
  type ProviderStatus,
} from "./types.js";
import { getVoiceDisplayLabel, isTtsAdapter } from "./voice-options.js";

export type ProviderRoleOverviewProps = {
  readonly snapshot: ProviderControlCenterSnapshot | null;
  readonly busy: string;
  readonly onSelectRole: (role: ProviderRole, profileId: string | null) => void;
  readonly onOpenCreate: (presetId?: string) => void;
  readonly onOpenEdit: (profile: ProviderProfileSummary) => void;
};

const ROLE_DEFAULT_PRESET: Record<ProviderRole, string> = {
  text: "openrouter",
  stt: "whisper",
  tts: "system-tts",
};

const ROLE_ICON: Record<ProviderRole, ReactNode> = {
  text: <IconBrain />,
  stt: <IconEar />,
  tts: <IconVolume />,
};

const OFF_VALUE = "";

function disabledStatus(role: ProviderRole | "realtime"): ProviderStatus {
  return { role, state: "disabled", code: "", message: "" };
}

/** The model (and voice) a profile runs, as one short line. */
function profileModelLine(profile: ProviderProfileSummary, role: ProviderRole): string {
  if (role === "text" && profile.adapter === "openai-realtime") {
    return profile.model || profile.label;
  }
  if (role === "tts" && isTtsAdapter(profile.adapter) && profile.voice) {
    const voice = getVoiceDisplayLabel(profile.adapter, profile.voice);
    return profile.model ? `${profile.model} · ${voice}` : voice;
  }
  return profile.model || profile.label;
}

/**
 * Which saved provider powers each companion role. Each role is one row:
 * what the role does, the provider picked for it, and whether it is ready.
 * Realtime voice follows the Pet Brain and has no picker of its own.
 */
export function ProviderRoleOverview({
  snapshot,
  busy,
  onSelectRole,
  onOpenCreate,
  onOpenEdit,
}: ProviderRoleOverviewProps) {
  const { t } = useI18n();
  const profiles = snapshot?.profiles ?? [];
  const selections = snapshot?.selections ?? { text: null, stt: null, tts: null };
  const isBusy = Boolean(busy) || snapshot === null;
  const roles: readonly ProviderRole[] = ["text", "stt", "tts"];

  function statusFor(role: ProviderRole | "realtime"): ProviderStatus {
    return snapshot?.statuses[role] ?? disabledStatus(role);
  }

  function roleName(role: ProviderRole): string {
    return t(`settings.providers.role.${role}.name`);
  }

  function renderContext(role: ProviderRole, activeProfile: ProviderProfileSummary | undefined, compatibleCount: number) {
    if (!activeProfile) {
      if (compatibleCount === 0) {
        return (
          <button
            type="button"
            className="cc-link-button"
            disabled={isBusy}
            onClick={() => onOpenCreate(ROLE_DEFAULT_PRESET[role])}
          >
            {t("cc.assistant.providers.addForRole", { role: roleName(role) })}
          </button>
        );
      }
      return <small>{t(`settings.providers.role.${role}.subtitle`)}</small>;
    }

    const policy = getProfileCredentialPolicy(activeProfile);
    const needsKey = policy === "required" && !activeProfile.hasCredential;
    return (
      <small className="cc-provider-context">
        <span>{profileModelLine(activeProfile, role)}</span>
        {needsKey && (
          <button
            type="button"
            className="cc-link-button"
            disabled={isBusy}
            onClick={() => onOpenEdit(activeProfile)}
          >
            {t("cc.assistant.providers.addKey")}
          </button>
        )}
      </small>
    );
  }

  return (
    <SettingsGroup title={t("cc.assistant.providers.rolesTitle")} description={t("cc.assistant.providers.rolesDescription")}>
      {roles.map((role) => {
        const activeId = selections[role];
        const activeProfile = profiles.find((profile) => profile.id === activeId);
        const compatible = profiles.filter((profile) => profileSupportsRole(profile, role));
        const options = [
          { value: OFF_VALUE, label: t("cc.assistant.providers.off") },
          ...compatible.map((profile) => ({ value: profile.id, label: profile.label })),
        ];

        return (
          <div key={role} className="cc-row cc-provider-role">
            <span className={`cc-row-icon cc-role-icon role-${role}`} aria-hidden="true">{ROLE_ICON[role]}</span>
            <div className="cc-row-text">
              <strong>{roleName(role)}</strong>
              {renderContext(role, activeProfile, compatible.length)}
            </div>
            <div className="cc-row-control">
              {compatible.length > 0 && (
                <Select
                  label={t("settings.providers.role.selectLabel", { role: roleName(role) })}
                  options={options}
                  value={activeId ?? OFF_VALUE}
                  disabled={isBusy}
                  onChange={(value) => onSelectRole(role, value === OFF_VALUE ? null : value)}
                />
              )}
              <ProviderStatusBadge status={statusFor(role)} />
            </div>
          </div>
        );
      })}

      <div className="cc-row cc-provider-role">
        <span className="cc-row-icon cc-role-icon role-realtime" aria-hidden="true"><IconWaveform /></span>
        <div className="cc-row-text">
          <strong>{t("settings.providers.realtime.title")}</strong>
          <small>
            {statusFor("realtime").state === "ready"
              ? t("cc.assistant.providers.realtimeActive")
              : t("cc.assistant.providers.realtimeHint")}
          </small>
        </div>
        <div className="cc-row-control">
          <ProviderStatusBadge status={statusFor("realtime")} />
        </div>
      </div>
    </SettingsGroup>
  );
}
