import { CUSTOM_TEMPLATE, generateRandomProfileId } from "./presets.js";
import {
  profileSupportsRole,
  type HeaderDraft,
  type ProviderAdapter,
  type ProviderAuth,
  type ProviderConfigurationSaveInput,
  type ProviderHeaderPatch,
  type ProviderPreset,
  type ProviderProfileInput,
  type ProviderProfilePatch,
  type ProviderProfileSummary,
  type ProviderRole,
} from "./types.js";
import {
  getDefaultVoiceForAdapter,
  isKnownCuratedVoice,
  isTtsAdapter,
} from "./voice-options.js";

export const ADAPTER_OPTIONS: readonly ProviderAdapter[] = [
  "openai-compatible-text",
  "openai-realtime",
  "anthropic-text",
  "openai-compatible-transcription",
  "elevenlabs-transcription",
  "system-tts",
  "elevenlabs-tts",
  "minimax-tts",
  "openai-compatible-speech",
];

export const TEMPLATE_ROLE_GROUPS: readonly {
  readonly key: ProviderRole | "custom";
  readonly titleKey: string;
}[] = [
  { key: "text", titleKey: "settings.providers.modal.group.text" },
  { key: "stt", titleKey: "settings.providers.modal.group.stt" },
  { key: "tts", titleKey: "settings.providers.modal.group.tts" },
  { key: "custom", titleKey: "settings.providers.modal.group.custom" },
];

export function getBaseUrlPlaceholder(adapter: ProviderAdapter): string {
  switch (adapter) {
    case "elevenlabs-tts":
      return "https://api.elevenlabs.io/v1";
    case "minimax-tts":
      return "https://api.minimax.io/v1";
    case "anthropic-text":
      return "https://api.anthropic.com";
    case "openai-compatible-text":
      return "https://openrouter.ai/api/v1";
    case "openai-realtime":
    case "openai-compatible-transcription":
    case "openai-compatible-speech":
    default:
      return "https://api.openai.com/v1";
  }
}

export interface ProviderFormState {
  readonly selectedPresetId: string;
  readonly profileId: string;
  readonly label: string;
  readonly adapter: ProviderAdapter;
  readonly model: string;
  readonly realtimeModel: string;
  readonly voice: string;
  readonly baseUrl: string;
  readonly inlineKey: string;
  readonly customAuth: ProviderAuth | null;
  readonly authEdited: boolean;
  readonly headers: readonly HeaderDraft[];
  readonly headersEdited: boolean;
}

export type ProviderFormAction =
  | { readonly type: "initProfile"; readonly profile: ProviderProfileSummary }
  | { readonly type: "applyPreset"; readonly preset: ProviderPreset; readonly profileId?: string }
  | { readonly type: "applyCustom"; readonly profileId?: string }
  | { readonly type: "setProfileId"; readonly value: string }
  | { readonly type: "setLabel"; readonly value: string }
  | { readonly type: "setAdapter"; readonly value: ProviderAdapter }
  | { readonly type: "setModel"; readonly value: string }
  | { readonly type: "setRealtimeModel"; readonly value: string }
  | { readonly type: "setVoice"; readonly value: string }
  | { readonly type: "setBaseUrl"; readonly value: string }
  | { readonly type: "setInlineKey"; readonly value: string }
  | { readonly type: "setCustomAuth"; readonly value: ProviderAuth | null }
  | { readonly type: "setHeaders"; readonly value: readonly HeaderDraft[] };

export function initialProviderFormState(selectedPresetId: string = CUSTOM_TEMPLATE.id): ProviderFormState {
  return {
    selectedPresetId,
    profileId: "",
    label: "",
    adapter: "openai-compatible-text",
    model: "",
    realtimeModel: "",
    voice: "",
    baseUrl: "",
    inlineKey: "",
    customAuth: null,
    authEdited: false,
    headers: [],
    headersEdited: false,
  };
}

export function createProfileFormState(profile: ProviderProfileSummary): ProviderFormState {
  return {
    selectedPresetId: "",
    profileId: profile.id,
    label: profile.label,
    adapter: profile.adapter,
    model: profile.model,
    realtimeModel: profile.realtimeModel ?? (profile.adapter === "openai-realtime" ? "gpt-realtime-2.1" : ""),
    voice: profile.voice ?? (isTtsAdapter(profile.adapter) ? getDefaultVoiceForAdapter(profile.adapter) : ""),
    baseUrl: profile.baseUrl ?? "",
    inlineKey: "",
    customAuth: profile.auth ?? null,
    authEdited: false,
    headers: profile.headerNames.map((name) => ({
      key: `existing-${name}`,
      originalName: name,
      name,
      value: "",
    })),
    headersEdited: false,
  };
}

export function createPresetFormState(preset: ProviderPreset, profileId?: string): ProviderFormState {
  const hasSuggestedHeaders = Boolean(preset.suggestedHeaders && preset.suggestedHeaders.length > 0);
  return {
    selectedPresetId: preset.id,
    profileId: profileId ?? generateRandomProfileId(preset.id),
    label: preset.label,
    adapter: preset.adapter,
    model: preset.model,
    realtimeModel: preset.realtimeModel ?? (preset.adapter === "openai-realtime" ? "gpt-realtime-2.1" : ""),
    voice: preset.voice ?? (isTtsAdapter(preset.adapter) ? getDefaultVoiceForAdapter(preset.adapter) : ""),
    baseUrl: preset.baseUrl ?? "",
    inlineKey: "",
    customAuth: null,
    authEdited: false,
    headers: hasSuggestedHeaders
      ? preset.suggestedHeaders!.map((header, index) => ({
          ...header,
          key: `suggested-${index}`,
        }))
      : [],
    headersEdited: hasSuggestedHeaders,
  };
}

export function createCustomFormState(profileId?: string): ProviderFormState {
  return {
    ...initialProviderFormState(CUSTOM_TEMPLATE.id),
    profileId: profileId ?? generateRandomProfileId("custom"),
  };
}

function applyAdapterChange(state: ProviderFormState, nextAdapter: ProviderAdapter): ProviderFormState {
  if (nextAdapter === "system-tts") {
    return {
      ...state,
      adapter: nextAdapter,
      model: "",
      realtimeModel: "",
      voice: "",
      baseUrl: "",
      customAuth: null,
      headers: [],
    };
  }
  const realtimeModel =
    nextAdapter === "openai-realtime" && !state.realtimeModel
      ? "gpt-realtime-2.1"
      : state.realtimeModel;
  const shouldUpdateVoice =
    isTtsAdapter(nextAdapter) && (!state.voice || isKnownCuratedVoice(state.adapter, state.voice));
  return {
    ...state,
    adapter: nextAdapter,
    realtimeModel,
    voice: shouldUpdateVoice ? getDefaultVoiceForAdapter(nextAdapter) : state.voice,
  };
}

export function providerFormReducer(
  state: ProviderFormState,
  action: ProviderFormAction,
): ProviderFormState {
  switch (action.type) {
    case "initProfile":
      return createProfileFormState(action.profile);
    case "applyPreset":
      return createPresetFormState(action.preset, action.profileId);
    case "applyCustom":
      return createCustomFormState(action.profileId);
    case "setProfileId":
      return { ...state, profileId: action.value };
    case "setLabel":
      return { ...state, label: action.value };
    case "setAdapter":
      return applyAdapterChange(state, action.value);
    case "setModel":
      return { ...state, model: action.value };
    case "setRealtimeModel":
      return { ...state, realtimeModel: action.value };
    case "setVoice":
      return { ...state, voice: action.value };
    case "setBaseUrl":
      return { ...state, baseUrl: action.value };
    case "setInlineKey":
      return { ...state, inlineKey: action.value };
    case "setCustomAuth":
      return { ...state, customAuth: action.value, authEdited: true };
    case "setHeaders":
      return { ...state, headers: action.value, headersEdited: true };
  }
}

export type BuildProviderConfigResult =
  | { readonly ok: true; readonly input: ProviderConfigurationSaveInput }
  | { readonly ok: false; readonly errorKey: string };

export function buildProviderConfigurationInput(
  state: ProviderFormState,
  isEditing: boolean,
  shouldActivateRoles: boolean,
): BuildProviderConfigResult {
  const isSystem = state.adapter === "system-tts";
  const trimmedId = state.profileId.trim();
  const trimmedLabel = state.label.trim();
  const trimmedModel = state.model.trim();
  const trimmedRealtimeModel = state.realtimeModel.trim();
  const trimmedVoice = state.voice.trim();
  const trimmedBaseUrl = state.baseUrl.trim();

  if (!trimmedId) {
    return { ok: false, errorKey: "settings.providers.modal.error.id" };
  }
  if (!trimmedLabel) {
    return { ok: false, errorKey: "settings.providers.modal.error.label" };
  }
  if (!isSystem && !trimmedModel) {
    return { ok: false, errorKey: "settings.providers.modal.error.model" };
  }
  if (isTtsAdapter(state.adapter) && !isSystem && !trimmedVoice) {
    return { ok: false, errorKey: "settings.providers.modal.error.voice" };
  }
  if (!isSystem && !trimmedBaseUrl) {
    return { ok: false, errorKey: "settings.providers.modal.error.baseUrl" };
  }

  const headerPatch: ProviderHeaderPatch[] = [];
  if (isEditing && state.headersEdited) {
    for (const header of state.headers) {
      if (header.deleted) {
        if (header.originalName) {
          headerPatch.push({ op: "delete", name: header.originalName });
        }
        continue;
      }
      const name = header.name.trim();
      const value = header.value.trim();
      if (header.originalName) {
        if (name !== header.originalName || value) {
          headerPatch.push({ op: "replace", oldName: header.originalName, name, value });
        }
      } else if (name || value) {
        headerPatch.push({ op: "add", name, value });
      }
    }
  }

  const payload: ProviderProfileInput | ProviderProfilePatch = isEditing
    ? {
        id: trimmedId,
        label: trimmedLabel,
        adapter: state.adapter,
        model: isSystem ? "" : trimmedModel,
        realtimeModel:
          state.adapter === "openai-realtime" ? trimmedRealtimeModel || null : null,
        voice: isTtsAdapter(state.adapter) ? trimmedVoice || null : null,
        baseUrl: isSystem ? null : trimmedBaseUrl || null,
        auth: isSystem ? null : state.authEdited ? state.customAuth : undefined,
        ...(isSystem
          ? { headers: [] }
          : state.headersEdited
            ? { headerPatch }
            : {}),
      }
    : {
        id: trimmedId,
        label: trimmedLabel,
        adapter: state.adapter,
        model: isSystem ? "" : trimmedModel,
        ...(state.adapter === "openai-realtime" && trimmedRealtimeModel
          ? { realtimeModel: trimmedRealtimeModel }
          : {}),
        ...(isTtsAdapter(state.adapter) && trimmedVoice ? { voice: trimmedVoice } : {}),
        ...(isSystem
          ? {}
          : {
              baseUrl: trimmedBaseUrl || undefined,
              auth: state.customAuth ?? undefined,
              headers: state.headers
                .filter((header) => !header.deleted)
                .map(({ name, value }) => ({ name, value })),
            }),
      };

  const activatedRoles: ProviderRole[] = [];
  if (shouldActivateRoles) {
    if (profileSupportsRole({ adapter: state.adapter }, "text")) activatedRoles.push("text");
    if (profileSupportsRole({ adapter: state.adapter }, "stt")) activatedRoles.push("stt");
    if (profileSupportsRole({ adapter: state.adapter }, "tts")) activatedRoles.push("tts");
  }

  return {
    ok: true,
    input: {
      isEditing,
      profileId: trimmedId,
      payload,
      credentialValue: state.inlineKey.trim() || undefined,
      activatedRoles,
      deactivatedRoles: [],
    },
  };
}
