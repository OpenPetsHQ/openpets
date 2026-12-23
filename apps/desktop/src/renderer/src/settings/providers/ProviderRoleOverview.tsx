import type { ReactNode } from "react";
import { IconBrain, IconEar, IconRefresh, IconVolume, IconWaveform } from "@tabler/icons-react";

import { Button } from "../../components/ui/Button.js";
import { useI18n } from "../../i18n.js";
import { PageNotice, Select, SettingsGroup } from "../../shell/page-kit.js";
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
  readonly loading?: boolean;
  readonly loadError?: string | null;
  readonly onRetryLoad?: () => void;
  readonly busy: string;
  readonly onSelectRole: (role: ProviderRole, profileId: string | null) => void;
  readonly onOpenCreate: (presetId?: string) => void;
  readonly onOpenKeyDrawer: (profileId: string) => void;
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
 * Which saved provider powers each companion role. Three independent roles
 * sit on rows above a slim derived Realtime Voice status strip.
 */
export function ProviderRoleOverview({
  snapshot,
  loading = false,
  loadError = null,
  onRetryLoad,
  busy,
  onSelectRole,
  onOpenCreate,
  onOpenKeyDrawer,
}: ProviderRoleOverviewProps) {
  const { t } = useI18n();
  const profiles = snapshot?.profiles ?? [];
  const selections = snapshot?.selections ?? { text: null, stt: null, tts: null };
  const isBusy = Boolean(busy) || snapshot === null;
  const roles: readonly ProviderRole[] = ["text", "stt", "tts"];

  if (loadError) {
    return (
      <PageNotice tone="error">
        <span className="cc-banner-inline">
          <span>{loadError}</span>
          {onRetryLoad && (
            <Button variant="secondary" size="compact" icon={<IconRefresh size={14} />} onClick={onRetryLoad}>
              {t("common.retry")}
            </Button>
          )}
        </span>
      </PageNotice>
    );
  }

  if (loading && snapshot === null) {
    return (
      <SettingsGroup title={t("cc.assistant.providers.rolesTitle")} description={t("cc.assistant.providers.rolesDescription")}>
        {[0, 1, 2].map((index) => (
          <div key={index} className="cc-row cc-provider-skeleton-row" aria-hidden="true">
            <span className="cc-skeleton cc-provider-skeleton-icon" />
            <div className="cc-row-text">
              <span className="cc-skeleton cc-provider-skeleton-title" />
              <span className="cc-skeleton cc-provider-skeleton-sub" />
            </div>
            <span className="cc-skeleton cc-provider-skeleton-pill" />
          </div>
        ))}
      </SettingsGroup>
    );
  }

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
            onClick={() => onOpenKeyDrawer(activeProfile.id)}
          >
            {t("cc.assistant.providers.addKey")}
          </button>
        )}
      </small>
    );
  }

  const realtimeStatus = statusFor("realtime");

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
            <div className="cc-row-control cc-provider-role-control">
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

      <div className="cc-realtime-strip">
        <span className="cc-realtime-strip-icon" aria-hidden="true">
          <IconWaveform size={15} />
        </span>
        <span className="cc-realtime-strip-text">
          <strong>{t("settings.providers.realtime.title")}</strong>
          <span className="cc-realtime-strip-sep" aria-hidden="true">·</span>
          <span>
            {realtimeStatus.state === "ready"
              ? t("cc.assistant.providers.realtimeActive")
              : t("cc.assistant.providers.realtimeHint")}
          </span>
        </span>
        <ProviderStatusBadge status={realtimeStatus} />
      </div>
    </SettingsGroup>
  );
}
