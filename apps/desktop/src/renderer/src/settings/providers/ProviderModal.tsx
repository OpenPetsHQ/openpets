import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  IconAlertTriangle,
  IconBrain,
  IconKey,
  IconPlayerStop,
  IconShieldCheck,
  IconX,
} from "@tabler/icons-react";

import { AccessibleDialog } from "../../components/ui/AccessibleDialog.js";
import { Button } from "../../components/ui/Button.js";
import { useI18n } from "../../i18n.js";
import { PageNotice, Segmented, Select } from "../../shell/page-kit.js";
import { AdvancedConnectionSettings } from "./AdvancedConnectionSettings.js";
import { ModelControls } from "./ModelControls.js";
import {
  CUSTOM_TEMPLATE,
  getPresetById,
  getPresetCatalog,
  getPresetsByRole,
  type CustomProviderTemplate,
} from "./presets.js";
import {
  ADAPTER_OPTIONS,
  buildProviderConfigurationInput,
  getBaseUrlPlaceholder,
  initialProviderFormState,
  providerFormReducer,
} from "./provider-form-reducer.js";
import {
  getProfileCredentialPolicy,
  profileSupportsRole,
  type ProviderConfigurationSaveInput,
  type ProviderConfigurationTestResult,
  type ProviderPreset,
  type ProviderProfileSummary,
  type ProviderRole,
} from "./types.js";
import { useProviderTestSession } from "./useProviderTestSession.js";
import { VoiceControl } from "./VoiceControl.js";
import { isTtsAdapter } from "./voice-options.js";

type TemplateRoleTab = ProviderRole | "custom";

export type ProviderModalProps = {
  readonly isOpen: boolean;
  readonly editingProfile: ProviderProfileSummary | null;
  readonly initialPresetId?: string;
  readonly presets?: readonly ProviderPreset[];
  readonly busy: string;
  readonly onClose: () => void;
  readonly onSave: (params: ProviderConfigurationSaveInput) => Promise<void>;
  readonly onTest: (
    params: ProviderConfigurationSaveInput,
  ) => Promise<ProviderConfigurationTestResult>;
  readonly onBeginTranscriptionTest: (params: ProviderConfigurationSaveInput) => Promise<{ readonly sessionId: string }>;
  readonly onFinishTranscriptionTest: (sessionId: string) => Promise<ProviderConfigurationTestResult>;
  readonly onCancelTranscriptionTest: (sessionId?: string) => Promise<void>;
  readonly onPlayPreview: (
    bytes: Uint8Array,
    mimeType: string,
  ) => Promise<{ readonly output: "selected" | "system-default"; readonly reason?: string }>;
  readonly onStopPreview: () => Promise<void>;
};

function resolveRoleTabForPreset(preset: ProviderPreset | undefined): TemplateRoleTab {
  if (!preset) return "custom";
  if (profileSupportsRole({ adapter: preset.adapter }, "stt")) return "stt";
  if (profileSupportsRole({ adapter: preset.adapter }, "tts")) return "tts";
  return "text";
}

export function ProviderModal({
  isOpen,
  editingProfile,
  initialPresetId,
  presets: rawPresets,
  busy,
  onClose,
  onSave,
  onTest,
  onBeginTranscriptionTest,
  onFinishTranscriptionTest,
  onCancelTranscriptionTest,
  onPlayPreview,
  onStopPreview,
}: ProviderModalProps) {
  const { t } = useI18n();
  const presets = getPresetCatalog(rawPresets ? { presets: rawPresets } : null);
  const isEditing = Boolean(editingProfile);

  const [form, dispatch] = useReducer(
    providerFormReducer,
    initialPresetId ?? (isEditing ? "" : CUSTOM_TEMPLATE.id),
    initialProviderFormState,
  );
  const [templateTab, setTemplateTab] = useState<TemplateRoleTab>("text");
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    if (editingProfile) {
      dispatch({ type: "initProfile", profile: editingProfile });
      return;
    }
    if (initialPresetId === CUSTOM_TEMPLATE.id) {
      setTemplateTab("custom");
      dispatch({ type: "applyCustom" });
      return;
    }
    const targetPresetId = initialPresetId ?? form.selectedPresetId;
    const preset = getPresetById(targetPresetId, presets) ?? presets[0];
    if (preset) {
      setTemplateTab(resolveRoleTabForPreset(preset));
      dispatch({ type: "applyPreset", preset });
    } else {
      setTemplateTab("custom");
      dispatch({ type: "applyCustom" });
    }
  }, [editingProfile, isOpen, initialPresetId]);

  const credentialPolicy = getProfileCredentialPolicy({ adapter: form.adapter, baseUrl: form.baseUrl });
  const isSystem = form.adapter === "system-tts";

  function buildConfigurationInput(shouldActivateRoles: boolean): ProviderConfigurationSaveInput | null {
    setFormError(null);
    const result = buildProviderConfigurationInput(form, isEditing, shouldActivateRoles);
    if (!result.ok) {
      setFormError(t(result.errorKey));
      return null;
    }
    return result.input;
  }

  const testSession = useProviderTestSession({
    isOpen,
    adapter: form.adapter,
    voice: form.voice,
    buildConfigurationInput,
    onTest,
    onBeginTranscriptionTest,
    onFinishTranscriptionTest,
    onCancelTranscriptionTest,
    onPlayPreview,
    onStopPreview,
    onFormError: setFormError,
    t,
  });

  // Clear stale test status whenever connection fields change.
  const configFingerprint = useMemo(
    () => JSON.stringify([
      form.adapter,
      form.model,
      form.realtimeModel,
      form.voice,
      form.baseUrl,
      form.inlineKey,
      form.customAuth,
      form.headers,
    ]),
    [
      form.adapter,
      form.model,
      form.realtimeModel,
      form.voice,
      form.baseUrl,
      form.inlineKey,
      form.customAuth,
      form.headers,
    ],
  );
  const prevFingerprintRef = useRef(configFingerprint);
  useEffect(() => {
    if (prevFingerprintRef.current !== configFingerprint) {
      prevFingerprintRef.current = configFingerprint;
      testSession.clearTestResult();
    }
  }, [configFingerprint, testSession.clearTestResult]);

  async function handleClose(): Promise<void> {
    await testSession.stopActiveResources();
    onClose();
  }

  async function handleSubmit(shouldActivateRoles: boolean) {
    const input = buildConfigurationInput(shouldActivateRoles);
    if (!input) return;
    setIsSaving(true);
    try {
      await onSave(input);
      onClose();
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : t("settings.providers.modal.error.generic"),
      );
    } finally {
      setIsSaving(false);
    }
  }

  const isBusy = Boolean(busy) || isSaving || testSession.testStage === "testing";
  const activeRoleNames = useMemo(() => {
    const roles: ProviderRole[] = ["text", "stt", "tts"];
    return roles
      .filter((role) => profileSupportsRole({ adapter: form.adapter }, role))
      .map((role) => t(`settings.providers.role.${role}.name`));
  }, [form.adapter, t]);

  const activeTemplatePresets: readonly (ProviderPreset | CustomProviderTemplate)[] =
    templateTab === "custom" ? [CUSTOM_TEMPLATE] : getPresetsByRole(presets, templateTab);

  function handleTemplateTabChange(nextTab: TemplateRoleTab) {
    setTemplateTab(nextTab);
    if (nextTab === "custom") {
      dispatch({ type: "applyCustom" });
      return;
    }
    const candidates = getPresetsByRole(presets, nextTab);
    if (candidates.length > 0 && !candidates.some((preset) => preset.id === form.selectedPresetId)) {
      dispatch({ type: "applyPreset", preset: candidates[0] });
    }
  }

  const testButtonLabel = testSession.testStage === "testing"
    ? t("settings.providers.modal.test.testing")
    : testSession.testStage === "recording"
      ? t("settings.providers.modal.test.stopRecording")
      : form.adapter === "openai-compatible-transcription" || form.adapter === "elevenlabs-transcription"
        ? t("settings.providers.modal.test.startRecording")
        : t("settings.providers.modal.test.button");

  return (
    <AccessibleDialog
      isOpen={isOpen}
      onClose={() => void handleClose()}
      titleId="provider-modal-title"
      isBusy={Boolean(busy) || isSaving}
      className="cc-dialog cc-provider-modal"
    >
      <div className="cc-dialog-head cc-provider-modal-head">
        <div className="cc-provider-modal-title-wrap">
          <span className="cc-row-icon cc-role-icon role-text" aria-hidden="true">
            <IconBrain />
          </span>
          <div>
            <h2 id="provider-modal-title" className="cc-provider-modal-title">
              {isEditing
                ? t("settings.providers.modal.titleEdit", { id: form.profileId })
                : t("settings.providers.modal.titleAdd")}
            </h2>
            <p className="cc-provider-modal-subtitle">
              {t("settings.providers.modal.subtitle")}
            </p>
          </div>
        </div>
        <button
          type="button"
          className="cc-icon-button"
          disabled={Boolean(busy) || isSaving}
          onClick={() => void handleClose()}
          aria-label={t("common.close")}
        >
          <IconX size={16} />
        </button>
      </div>

      <div className="cc-provider-modal-body">
        {!isEditing && (
          <div className="cc-provider-template-picker">
            <div className="cc-provider-template-head">
              <span className="cc-provider-modal-label">
                {t("settings.providers.modal.templateLabel")}
              </span>
              <Segmented<TemplateRoleTab>
                label={t("settings.providers.modal.templateLabel")}
                value={templateTab}
                disabled={isBusy}
                small
                options={[
                  { value: "text", label: t("settings.providers.role.text.name") },
                  { value: "stt", label: t("settings.providers.role.stt.name") },
                  { value: "tts", label: t("settings.providers.role.tts.name") },
                  { value: "custom", label: t("settings.providers.modal.templateTabCustom") },
                ]}
                onChange={handleTemplateTabChange}
              />
            </div>

            {templateTab !== "custom" && activeTemplatePresets.length > 0 && (
              <div className="cc-chip-row">
                {activeTemplatePresets.map((preset) => {
                  const isSelected = form.selectedPresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`cc-chip ${isSelected ? "active" : ""}`}
                      aria-pressed={isSelected}
                      disabled={isBusy}
                      onClick={() => {
                        if ("adapter" in preset) {
                          dispatch({ type: "applyPreset", preset });
                        } else {
                          dispatch({ type: "applyCustom" });
                        }
                      }}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {formError && (
          <PageNotice tone="error" onDismiss={() => setFormError(null)}>
            {formError}
          </PageNotice>
        )}

        <div className="cc-provider-form-grid">
          <div className="cc-provider-field">
            <label htmlFor="modal-provider-label" className="cc-provider-field-label">
              {t("settings.providers.modal.field.label")}
            </label>
            <input
              id="modal-provider-label"
              type="text"
              className="cc-input"
              placeholder={t("settings.providers.modal.field.labelPlaceholder")}
              value={form.label}
              maxLength={160}
              disabled={isBusy}
              onChange={(event) => dispatch({ type: "setLabel", value: event.target.value })}
            />
          </div>

          <div className="cc-provider-field">
            <span className="cc-provider-field-label">
              {t("settings.providers.modal.field.adapter")}
            </span>
            <Select
              label={t("settings.providers.modal.field.adapter")}
              value={form.adapter}
              disabled={isBusy}
              options={ADAPTER_OPTIONS.map((adapterOption) => ({
                value: adapterOption,
                label: t(`settings.providers.adapter.${adapterOption}`),
              }))}
              onChange={(value) => dispatch({ type: "setAdapter", value })}
            />
          </div>
        </div>

        <ModelControls
          adapter={form.adapter}
          model={form.model}
          realtimeModel={form.realtimeModel}
          onModelChange={(value) => dispatch({ type: "setModel", value })}
          onRealtimeModelChange={(value) => dispatch({ type: "setRealtimeModel", value })}
          disabled={isBusy}
        />

        {isTtsAdapter(form.adapter) && (
          <VoiceControl
            adapter={form.adapter}
            voice={form.voice}
            onChange={(value) => dispatch({ type: "setVoice", value })}
            disabled={isBusy}
          />
        )}

        {!isSystem && (
          <div className="cc-provider-field">
            <label htmlFor="modal-provider-baseurl" className="cc-provider-field-label">
              {t("settings.providers.modal.field.baseUrl")}
            </label>
            <input
              id="modal-provider-baseurl"
              type="text"
              className="cc-input is-mono"
              placeholder={getBaseUrlPlaceholder(form.adapter)}
              value={form.baseUrl}
              maxLength={512}
              disabled={isBusy}
              onChange={(event) => dispatch({ type: "setBaseUrl", value: event.target.value })}
            />
          </div>
        )}

        <p className="cc-provider-field-hint">
          {t(`settings.providers.adapterHint.${form.adapter}`)}
        </p>

        {!isSystem && (
          <div className="cc-provider-key-card">
            <div className="cc-provider-key-card-head">
              <label htmlFor="modal-provider-key" className="cc-provider-field-label cc-provider-key-label">
                <IconKey size={14} aria-hidden="true" />
                {t("settings.providers.modal.key.label")}
              </label>
              {credentialPolicy === "optional" ? (
                <span className="cc-provider-key ok">
                  <IconShieldCheck size={14} aria-hidden="true" />
                  {t("settings.providers.modal.key.optional")}
                </span>
              ) : editingProfile?.hasCredential ? (
                <span className="cc-provider-key ok">
                  <IconShieldCheck size={14} aria-hidden="true" />
                  {t("settings.providers.modal.key.stored")}
                </span>
              ) : (
                <span className="cc-provider-key warn">
                  <IconAlertTriangle size={14} aria-hidden="true" />
                  {t("settings.providers.modal.key.required")}
                </span>
              )}
            </div>

            <input
              id="modal-provider-key"
              type="password"
              className="cc-input is-mono"
              placeholder={
                credentialPolicy === "optional"
                  ? t("settings.providers.modal.key.optionalPlaceholder")
                  : editingProfile?.hasCredential
                    ? t("settings.providers.modal.key.placeholderReplace")
                    : t("settings.providers.modal.key.placeholderNew")
              }
              value={form.inlineKey}
              disabled={isBusy}
              onChange={(event) => dispatch({ type: "setInlineKey", value: event.target.value })}
            />
            <span className="cc-provider-field-hint">
              {credentialPolicy === "optional"
                ? t("settings.providers.modal.key.optionalBody")
                : t("settings.providers.modal.key.note")}
            </span>
            {(form.adapter === "elevenlabs-tts" || form.adapter === "elevenlabs-transcription") && (
              <a
                href="https://try.elevenlabs.io/vvhacwny8vmg"
                target="_blank"
                rel="noreferrer"
                className="cc-link-button"
              >
                {t("settings.providers.modal.key.elevenlabsReferral")}
              </a>
            )}
          </div>
        )}

        <AdvancedConnectionSettings
          profileId={form.profileId}
          onProfileIdChange={(value) => dispatch({ type: "setProfileId", value })}
          isEditing={isEditing}
          adapter={form.adapter}
          customAuth={form.customAuth}
          onCustomAuthChange={(value) => dispatch({ type: "setCustomAuth", value })}
          headers={form.headers}
          onHeadersChange={(value) => dispatch({ type: "setHeaders", value })}
          disabled={isBusy}
        />

        {(testSession.testResult || testSession.isPlayingPreview) && (
          <div className="cc-provider-test-status" role="status" aria-live="polite">
            <span>{testSession.testResult ?? t("settings.providers.modal.test.voicePreviewReady")}</span>
            {testSession.isPlayingPreview && (
              <Button
                variant="secondary"
                size="compact"
                icon={<IconPlayerStop size={13} />}
                onClick={() => void testSession.stopPreview()}
              >
                {t("settings.providers.modal.test.stopPreview")}
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="cc-dialog-footer cc-provider-modal-footer">
        <div className="cc-provider-modal-footer-left">
          <Button
            variant="secondary"
            size="compact"
            disabled={isBusy}
            onClick={testSession.handleTest}
          >
            {testButtonLabel}
          </Button>
          {activeRoleNames.length > 0 && (
            <span className="cc-provider-activate-hint">
              {t("settings.providers.modal.activatesHint", { roles: activeRoleNames.join(", ") })}
            </span>
          )}
        </div>
        <div className="cc-provider-modal-footer-right">
          <Button
            variant="secondary"
            size="compact"
            disabled={Boolean(busy) || isSaving}
            onClick={() => void handleClose()}
          >
            {t("settings.providers.modal.cancel")}
          </Button>
          <Button
            variant="secondary"
            size="compact"
            disabled={isBusy}
            onClick={() => void handleSubmit(false)}
          >
            {t("settings.providers.modal.saveLibrary")}
          </Button>
          <Button
            variant="primary"
            size="compact"
            disabled={isBusy}
            onClick={() => void handleSubmit(true)}
          >
            {isSaving
              ? t("settings.providers.modal.saving")
              : t("settings.providers.modal.saveActivate")}
          </Button>
        </div>
      </div>
    </AccessibleDialog>
  );
}
