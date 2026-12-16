import { useEffect, useReducer, useState } from "react";
import { AccessibleDialog } from "../../components/ui/AccessibleDialog.js";
import { useI18n } from "../../i18n.js";
import { Select } from "../../shell/page-kit.js";
import { AdvancedConnectionSettings } from "./AdvancedConnectionSettings.js";
import {
  BrainIcon,
  CloseIcon,
  KeyIcon,
  MicIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  SpeakerIcon,
} from "./icons.js";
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
  TEMPLATE_ROLE_GROUPS,
  buildProviderConfigurationInput,
  getBaseUrlPlaceholder,
  initialProviderFormState,
  providerFormReducer,
} from "./provider-form-reducer.js";
import {
  getProfileCredentialPolicy,
  type ProviderConfigurationSaveInput,
  type ProviderConfigurationTestResult,
  type ProviderPreset,
  type ProviderProfileSummary,
} from "./types.js";
import { useProviderTestSession } from "./useProviderTestSession.js";
import { VoiceControl } from "./VoiceControl.js";
import { isTtsAdapter } from "./voice-options.js";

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
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    if (editingProfile) {
      dispatch({ type: "initProfile", profile: editingProfile });
    } else {
      const targetPresetId = initialPresetId ?? form.selectedPresetId;
      const preset = getPresetById(targetPresetId, presets) ?? presets[0];
      if (preset) {
        dispatch({ type: "applyPreset", preset });
      } else {
        dispatch({ type: "applyCustom" });
      }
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
  const testButtonDisabled = isBusy;

  function renderTemplateChip(preset: ProviderPreset | CustomProviderTemplate) {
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
  }

  return (
    <AccessibleDialog
      isOpen={isOpen}
      onClose={() => void handleClose()}
      titleId="provider-modal-title"
      isBusy={Boolean(busy) || isSaving}
      className="cc-provider-modal"
    >
      <div className="flex items-start justify-between gap-3 border-b border-blue-50 dark:border-slate-800 pb-3">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-brand/10 text-brand">
            <BrainIcon className="w-5 h-5" />
          </div>
          <div>
            <h2 id="provider-modal-title" className="cc-provider-modal-title">
              {isEditing
                ? t("settings.providers.modal.titleEdit", { id: form.profileId })
                : t("settings.providers.modal.titleAdd")}
            </h2>
            <p className="text-xs text-slatecopy m-0">
              {t("settings.providers.modal.subtitle")}
            </p>
          </div>
        </div>
        <button
          type="button"
          className="text-slatecopy hover:text-navy dark:hover:text-slate-100 cursor-pointer p-1"
          disabled={Boolean(busy) || isSaving}
          onClick={() => void handleClose()}
          aria-label={t("common.close")}
        >
          <CloseIcon />
        </button>
      </div>

      {!isEditing && (
        <div className="flex flex-col gap-3 border-b border-blue-100 dark:border-slate-800 pb-4">
          <span className="cc-provider-modal-label">
            {t("settings.providers.modal.templateLabel")}
          </span>
          {TEMPLATE_ROLE_GROUPS.map((group) => {
            const groupPresets =
              group.key === "custom"
                ? [CUSTOM_TEMPLATE]
                : getPresetsByRole(presets, group.key);
            if (groupPresets.length === 0) return null;
            return (
              <div key={group.key} className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  {group.key === "text" && (
                    <BrainIcon className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  )}
                  {group.key === "stt" && (
                    <MicIcon className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  )}
                  {group.key === "tts" && (
                    <SpeakerIcon className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  )}
                  <span className="cc-provider-modal-group">
                    {t(group.titleKey)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {groupPresets.map(renderTemplateChip)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {formError && (
        <div className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900 p-3 text-xs text-red-800 dark:text-red-300" role="alert">
          {formError}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div>
          <label
            htmlFor="modal-provider-label"
            className="block text-xs font-bold text-navy dark:text-slate-100 mb-1"
          >
            {t("settings.providers.modal.field.label")}
          </label>
          <input
            id="modal-provider-label"
            type="text"
            className="settings-select w-full text-xs font-medium"
            placeholder={t("settings.providers.modal.field.labelPlaceholder")}
            value={form.label}
            maxLength={160}
            disabled={isBusy}
            onChange={(e) => dispatch({ type: "setLabel", value: e.target.value })}
          />
        </div>

        <div>
          <span className="block text-xs font-bold text-navy dark:text-slate-100 mb-1">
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
        <div>
          <label
            htmlFor="modal-provider-baseurl"
            className="block text-xs font-bold text-navy dark:text-slate-100 mb-1"
          >
            {t("settings.providers.modal.field.baseUrl")}
          </label>
          <input
            id="modal-provider-baseurl"
            type="text"
            className="settings-select w-full text-xs font-mono"
            placeholder={getBaseUrlPlaceholder(form.adapter)}
            value={form.baseUrl}
            maxLength={512}
            disabled={isBusy}
            onChange={(e) => dispatch({ type: "setBaseUrl", value: e.target.value })}
          />
        </div>
      )}

      <p className="text-[11px] text-slatecopy -mt-2 m-0">
        {t(`settings.providers.adapterHint.${form.adapter}`)}
      </p>

      {!isSystem && (
        <div className="rounded-2xl border border-blue-200/80 dark:border-slate-700 bg-blue-50/60 dark:bg-slate-800/60 p-3.5 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <label
              htmlFor="modal-provider-key"
              className="text-xs font-bold text-navy dark:text-slate-100 flex items-center gap-1.5"
            >
              <KeyIcon className="w-4 h-4 text-brand" />
              {t("settings.providers.modal.key.label")}
            </label>
            {credentialPolicy === "optional" ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                <ShieldCheckIcon className="w-3.5 h-3.5" />
                {t("settings.providers.modal.key.optional")}
              </span>
            ) : editingProfile?.hasCredential ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                <ShieldCheckIcon className="w-3.5 h-3.5" />
                {t("settings.providers.modal.key.stored")}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400 font-semibold">
                <ShieldAlertIcon className="w-3.5 h-3.5" />
                {t("settings.providers.modal.key.required")}
              </span>
            )}
          </div>

          <div>
            <input
              id="modal-provider-key"
              type="password"
              className="settings-select w-full text-xs font-mono"
              placeholder={
                credentialPolicy === "optional"
                  ? t("settings.providers.modal.key.optionalPlaceholder")
                  : editingProfile?.hasCredential
                    ? t("settings.providers.modal.key.placeholderReplace")
                    : t("settings.providers.modal.key.placeholderNew")
              }
              value={form.inlineKey}
              disabled={isBusy}
              onChange={(e) => dispatch({ type: "setInlineKey", value: e.target.value })}
            />
            <span className="text-[10px] text-slatecopy block mt-1">
              {credentialPolicy === "optional"
                ? t("settings.providers.modal.key.optionalBody")
                : t("settings.providers.modal.key.note")}
            </span>
            {(form.adapter === "elevenlabs-tts" || form.adapter === "elevenlabs-transcription") && (
              <a
                href="https://try.elevenlabs.io/vvhacwny8vmg"
                target="_blank"
                rel="noreferrer"
                className="mt-1.5 inline-block text-[11px] text-brand hover:underline font-medium"
              >
                {t("settings.providers.modal.key.elevenlabsReferral")}
              </a>
            )}
          </div>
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

      {testSession.testResult && (
        <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
          {testSession.testResult}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-blue-50 dark:border-slate-800">
        <button
          type="button"
          className="btn btn-secondary btn-compact text-xs"
          disabled={testButtonDisabled}
          onClick={testSession.handleTest}
        >
          {testSession.testStage === "recording"
            ? t("settings.providers.modal.test.stopRecording")
            : form.adapter === "openai-compatible-transcription" || form.adapter === "elevenlabs-transcription"
              ? t("settings.providers.modal.test.startRecording")
              : t("settings.providers.modal.test.button")}
        </button>
        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            className="btn btn-secondary btn-compact text-xs"
            disabled={Boolean(busy) || isSaving}
            onClick={() => void handleClose()}
          >
            {t("settings.providers.modal.cancel")}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-compact text-xs"
            disabled={isBusy}
            onClick={() => void handleSubmit(false)}
          >
            {t("settings.providers.modal.saveLibrary")}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-compact text-xs font-bold"
            disabled={isBusy}
            onClick={() => void handleSubmit(true)}
          >
            {isSaving
              ? t("settings.providers.modal.saving")
              : t("settings.providers.modal.saveActivate")}
          </button>
        </div>
      </div>
    </AccessibleDialog>
  );
}
