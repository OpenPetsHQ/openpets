import { getPluginHostCapabilitiesForUi } from "../plugins/plugin-host-capabilities.js";
import { testProviderConfiguration, transcribeProviderConfigurationAudio } from "../providers/provider-configuration-test.js";
import { hostSecretsOwner, providerSecretKey } from "../providers/provider-service.js";
import { notifyProvidersRefresh } from "../shared/shell-ui-port.js";
import {
  buildProviderControlCenterSnapshot,
  deleteProviderProfile,
  getPluginPlatformSettings,
  isProviderRole,
  isProviderSecretRefReferenced,
  queueProviderSettingsMutation,
  saveProviderConfiguration,
  selectProviderProfile,
  type ProviderConfigurationSaveInput,
} from "../state/plugin-platform-settings.js";
import { IpcProtocolError, isRecord } from "./local-ipc-protocol.js";
import { runTrackedMutation, type LocalIpcManagementHandlers } from "./local-ipc-management-shared.js";

function getProviderCapabilitiesOrThrow() {
  const capabilities = getPluginHostCapabilitiesForUi();
  if (!capabilities) {
    throw new IpcProtocolError("unavailable", "Provider capabilities are unavailable.");
  }
  return capabilities;
}

function createCredentialStore() {
  const capabilities = getProviderCapabilitiesOrThrow();
  return {
    get: (ref: string) => capabilities.secretsStore.get(hostSecretsOwner, providerSecretKey(ref)),
    set: (ref: string, value: string) => capabilities.secretsStore.set(hostSecretsOwner, providerSecretKey(ref), value),
    delete: (ref: string) => capabilities.secretsStore.delete(hostSecretsOwner, providerSecretKey(ref)),
  };
}

export async function getRedactedProvidersSnapshot() {
  const settings = getPluginPlatformSettings();
  const capabilities = getPluginHostCapabilitiesForUi();
  const credentialRefs = new Set<string>();
  if (capabilities) {
    for (const profile of Object.values(settings.profiles)) {
      if (profile.secretRef && await capabilities.secretsStore.has(hostSecretsOwner, providerSecretKey(profile.secretRef))) {
        credentialRefs.add(profile.secretRef);
      }
    }
  }
  return buildProviderControlCenterSnapshot(settings, (profile) => Boolean(profile.secretRef && credentialRefs.has(profile.secretRef)));
}

function parseProviderSaveInput(value: unknown): ProviderConfigurationSaveInput {
  if (!isRecord(value) || Array.isArray(value)) {
    throw new IpcProtocolError("invalid_params", "Provider save input must be an object.");
  }
  const profileId = typeof value.profileId === "string"
    ? value.profileId.trim()
    : typeof value.id === "string"
      ? value.id.trim()
      : "";
  if (!profileId) {
    throw new IpcProtocolError("invalid_params", "Provider profile id is required.");
  }

  const existing = getPluginPlatformSettings().profiles[profileId];
  const isEditing = typeof value.isEditing === "boolean" ? value.isEditing : Boolean(existing);
  const payload = isRecord(value.payload) && !Array.isArray(value.payload)
    ? value.payload
    : {
      id: profileId,
      ...(typeof value.label === "string" ? { label: value.label } : existing ? {} : { label: profileId }),
      ...(typeof value.adapter === "string" ? { adapter: value.adapter } : {}),
      ...(typeof value.model === "string" ? { model: value.model } : {}),
      ...(typeof value.realtimeModel === "string" || value.realtimeModel === null ? { realtimeModel: value.realtimeModel } : {}),
      ...(typeof value.voice === "string" || value.voice === null ? { voice: value.voice } : {}),
      ...(typeof value.baseUrl === "string" || value.baseUrl === null ? { baseUrl: value.baseUrl } : {}),
      ...(Array.isArray(value.headers) ? { headers: value.headers } : {}),
      ...(isRecord(value.auth) || value.auth === null ? { auth: value.auth } : {}),
    };

  const activatedRoles = Array.isArray(value.activatedRoles)
    ? value.activatedRoles.filter(isProviderRole)
    : Array.isArray(value.roles)
      ? value.roles.filter(isProviderRole)
      : [];
  const deactivatedRoles = Array.isArray(value.deactivatedRoles)
    ? value.deactivatedRoles.filter(isProviderRole)
    : [];
  const credentialValue = typeof value.credentialValue === "string" && value.credentialValue.length > 0
    ? value.credentialValue
    : typeof value.apiKey === "string" && value.apiKey.length > 0
      ? value.apiKey
      : undefined;

  return {
    isEditing,
    profileId,
    payload: payload as ProviderConfigurationSaveInput["payload"],
    ...(credentialValue === undefined ? {} : { credentialValue }),
    activatedRoles,
    deactivatedRoles,
  };
}

function createSilentTestWavBytes(): Uint8Array {
  const sampleRate = 8_000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const numSamples = 2_000; // 0.25s of silence
  const dataSize = numSamples * numChannels * (bitsPerSample / 8);
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeAscii = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
  view.setUint16(32, numChannels * (bitsPerSample / 8), true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, "data");
  view.setUint32(40, dataSize, true);
  return new Uint8Array(buffer);
}

export type LocalIpcProviderHandlers = Pick<
  LocalIpcManagementHandlers,
  "listProviders" | "saveProvider" | "selectProvider" | "testProvider" | "deleteProvider"
>;

export function createLocalIpcProviderHandlers(): LocalIpcProviderHandlers {
  return {
    listProviders: async () => {
      const snapshot = await getRedactedProvidersSnapshot();
      return { ok: true, ...snapshot };
    },

    saveProvider: async (input) => {
      const save = parseProviderSaveInput(input);
      return runTrackedMutation("providers.save", `Saved provider ${save.profileId}`, async () => {
        await saveProviderConfiguration(save, createCredentialStore());
        notifyProvidersRefresh();
        const snapshot = await getRedactedProvidersSnapshot();
        return { ok: true, ...snapshot };
      });
    },

    selectProvider: async (role, profileId) => {
      if (!isProviderRole(role)) {
        throw new IpcProtocolError("invalid_params", "Provider role must be text, stt, or tts.");
      }
      const summary = profileId
        ? `Selected ${profileId} for ${role}`
        : `Cleared ${role} provider`;
      return runTrackedMutation("providers.select", summary, async () => {
        await queueProviderSettingsMutation(() => {
          selectProviderProfile(role, profileId);
        });
        notifyProvidersRefresh();
        const snapshot = await getRedactedProvidersSnapshot();
        return { ok: true, ...snapshot };
      });
    },

    testProvider: async (profileId) => {
      const profile = getPluginPlatformSettings().profiles[profileId];
      if (!profile) {
        throw new IpcProtocolError("not_found", `Provider profile not found: ${profileId}`);
      }
      const credential = profile.secretRef
        ? await createCredentialStore().get(profile.secretRef)
        : undefined;
      const isTranscription = profile.adapter === "openai-compatible-transcription"
        || profile.adapter === "elevenlabs-transcription";
      const result = isTranscription
        ? await transcribeProviderConfigurationAudio(profile, credential, {
          bytes: createSilentTestWavBytes(),
          mimeType: "audio/wav",
        })
        : await testProviderConfiguration(profile, credential);
      return {
        ok: true,
        profileId,
        kind: result.kind,
        ...("detail" in result ? { detail: result.detail } : {}),
        ...("bytes" in result ? { audioBytes: result.bytes.byteLength, mimeType: result.mimeType } : {}),
      };
    },

    deleteProvider: async (profileId) => runTrackedMutation(
      "providers.delete",
      `Deleted provider ${profileId}`,
      async () => {
        await queueProviderSettingsMutation(async () => {
          const existing = getPluginPlatformSettings().profiles[profileId];
          if (!existing) {
            throw new IpcProtocolError("not_found", `Provider profile not found: ${profileId}`);
          }
          const settings = deleteProviderProfile(profileId);
          const ref = existing.secretRef;
          if (ref && !isProviderSecretRefReferenced(settings, ref)) {
            await getProviderCapabilitiesOrThrow().secretsStore.delete(hostSecretsOwner, providerSecretKey(ref));
          }
        });
        notifyProvidersRefresh();
        const snapshot = await getRedactedProvidersSnapshot();
        return { ok: true, ...snapshot };
      },
    ),
  };
}
