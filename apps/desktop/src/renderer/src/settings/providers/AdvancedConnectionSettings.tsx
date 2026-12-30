import { useId, useState, type ReactNode } from "react";
import { IconChevronDown, IconChevronRight, IconPlus, IconTrash } from "@tabler/icons-react";

import { Button } from "../../components/ui/Button.js";
import { useI18n } from "../../i18n.js";
import { Segmented } from "../../shell/page-kit.js";
import {
  getDefaultAuthHeader,
  getDefaultAuthStrategy,
  type HeaderDraft,
  type ProviderAdapter,
  type ProviderAuth,
} from "./types.js";

export type { HeaderDraft } from "./types.js";

export type AdvancedConnectionSettingsProps = {
  readonly profileId: string;
  readonly onProfileIdChange: (id: string) => void;
  readonly isEditing: boolean;
  readonly adapter: ProviderAdapter;
  readonly customAuth: ProviderAuth | null;
  readonly onCustomAuthChange: (auth: ProviderAuth | null) => void;
  readonly headers: readonly HeaderDraft[];
  readonly onHeadersChange: (headers: readonly HeaderDraft[]) => void;
  readonly disabled?: boolean;
  /** Connection fields most people never touch, shown first. */
  readonly children?: ReactNode;
};

export function AdvancedConnectionSettings({
  profileId,
  onProfileIdChange,
  isEditing,
  adapter,
  customAuth,
  onCustomAuthChange,
  headers,
  onHeadersChange,
  disabled = false,
  children,
}: AdvancedConnectionSettingsProps) {
  const { t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const panelId = useId();

  const isSystem = adapter === "system-tts";

  function handleAddHeader() {
    onHeadersChange([
      ...headers,
      { key: `new-${Date.now()}-${headers.length}`, name: "", value: "" },
    ]);
  }

  function handleUpdateHeaderName(key: string, name: string) {
    onHeadersChange(
      headers.map((header) => (header.key === key ? { ...header, name } : header)),
    );
  }

  function handleUpdateHeaderValue(key: string, value: string) {
    onHeadersChange(
      headers.map((header) => (header.key === key ? { ...header, value } : header)),
    );
  }

  function handleDeleteHeader(key: string) {
    onHeadersChange(
      headers
        .map((header) => (header.key === key && header.originalName ? { ...header, deleted: true } : header))
        .filter((header) => header.key !== key || Boolean(header.originalName)),
    );
  }

  const activeHeaders = headers.filter((header) => !header.deleted);

  return (
    <div className="cc-provider-advanced">
      <button
        type="button"
        className="cc-provider-advanced-toggle"
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => setIsOpen((open) => !open)}
      >
        {isOpen ? <IconChevronDown size={15} aria-hidden="true" /> : <IconChevronRight size={15} aria-hidden="true" />}
        <span>{t("settings.providers.modal.advanced")}</span>
      </button>

      {isOpen && (
        <div id={panelId} className="cc-provider-advanced-panel">
          {children}
          <div className="cc-provider-field">
            <label htmlFor="modal-provider-slug" className="cc-provider-field-label">
              {t("settings.providers.modal.advanced.slug")}
            </label>
            <input
              id="modal-provider-slug"
              type="text"
              className="cc-input is-mono"
              placeholder={t("settings.providers.modal.advanced.slugPlaceholder")}
              value={profileId}
              maxLength={64}
              disabled={isEditing || disabled}
              onChange={(event) => onProfileIdChange(event.target.value)}
            />
          </div>

          {!isSystem && (
            <div className="cc-provider-field">
              <div className="cc-provider-inline-head">
                <span className="cc-provider-field-label">
                  {t("settings.providers.modal.advanced.authScheme")}
                </span>
                <Segmented<"default" | "custom">
                  label={t("settings.providers.modal.advanced.authScheme")}
                  value={customAuth ? "custom" : "default"}
                  disabled={disabled}
                  small
                  options={[
                    { value: "default", label: t("settings.providers.modal.advanced.authModeDefault") },
                    { value: "custom", label: t("settings.providers.modal.advanced.authModeCustom") },
                  ]}
                  onChange={(value) => {
                    if (value === "default") {
                      onCustomAuthChange(null);
                    } else {
                      onCustomAuthChange({
                        headerName: getDefaultAuthHeader(adapter),
                        strategy: getDefaultAuthStrategy(adapter),
                      });
                    }
                  }}
                />
              </div>

              {!customAuth ? (
                <span className="cc-provider-field-hint">
                  {t("settings.providers.modal.advanced.authDefault", {
                    header: getDefaultAuthHeader(adapter),
                    strategy: getDefaultAuthStrategy(adapter),
                  })}
                </span>
              ) : (
                <div className="cc-provider-auth-custom-row">
                  <input
                    type="text"
                    className="cc-input is-mono"
                    aria-label={t("settings.providers.modal.advanced.authHeaderLabel")}
                    placeholder={t("settings.providers.modal.advanced.authHeaderPlaceholder")}
                    value={customAuth.headerName}
                    disabled={disabled}
                    onChange={(event) =>
                      onCustomAuthChange({ ...customAuth, headerName: event.target.value })
                    }
                  />
                  <Segmented<"bearer" | "raw">
                    label={t("settings.providers.modal.advanced.authStrategyLabel")}
                    value={customAuth.strategy}
                    disabled={disabled}
                    small
                    options={[
                      { value: "bearer", label: t("settings.providers.modal.advanced.authStrategyBearer") },
                      { value: "raw", label: t("settings.providers.modal.advanced.authStrategyRaw") },
                    ]}
                    onChange={(strategy) => onCustomAuthChange({ ...customAuth, strategy })}
                  />
                </div>
              )}
            </div>
          )}

          {!isSystem && (
            <div className="cc-provider-field">
              <div className="cc-provider-inline-head">
                <span className="cc-provider-field-label">
                  {t("settings.providers.modal.advanced.headers", { count: activeHeaders.length })}
                </span>
                <Button
                  variant="secondary"
                  size="compact"
                  icon={<IconPlus size={13} />}
                  disabled={disabled || activeHeaders.length >= 16}
                  onClick={handleAddHeader}
                >
                  {t("settings.providers.modal.advanced.addHeader")}
                </Button>
              </div>

              {activeHeaders.map((header) => (
                <div key={header.key} className="cc-provider-header-row">
                  <input
                    type="text"
                    className="cc-input is-mono"
                    placeholder={t("settings.providers.modal.advanced.headerName")}
                    value={header.name}
                    disabled={disabled}
                    onChange={(event) => handleUpdateHeaderName(header.key, event.target.value)}
                  />
                  <input
                    type="text"
                    className="cc-input is-mono"
                    placeholder={
                      header.originalName
                        ? t("settings.providers.modal.advanced.headerKeep")
                        : t("settings.providers.modal.advanced.headerValue")
                    }
                    value={header.value}
                    disabled={disabled}
                    onChange={(event) => handleUpdateHeaderValue(header.key, event.target.value)}
                  />
                  <button
                    type="button"
                    className="cc-icon-button"
                    aria-label={t("settings.providers.modal.advanced.removeHeaderAria", {
                      name: header.name.trim() || t("settings.providers.modal.advanced.headerName"),
                    })}
                    title={t("settings.providers.modal.advanced.removeHeader")}
                    disabled={disabled}
                    onClick={() => handleDeleteHeader(header.key)}
                  >
                    <IconTrash size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
