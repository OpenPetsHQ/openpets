import {
  defaultProviderAuth,
  providerDefinition,
  providerSupportsRole,
  type ProviderAdapter,
  type ProviderAuth,
  type ProviderCredentialPolicy,
  type ProviderHeader,
  type ProviderHeaderPatch,
  type ProviderPreset,
  type ProviderProfile,
  type ProviderRole,
} from "../../../../providers/provider-contract.js";

export {
  defaultProviderAuth,
  providerDefinition,
  providerSupportsRole,
  type ProviderAdapter,
  type ProviderAuth,
  type ProviderCredentialPolicy,
  type ProviderHeader,
  type ProviderHeaderPatch,
  type ProviderPreset,
  type ProviderProfile,
  type ProviderRole,
} from "../../../../providers/provider-contract.js";

import type {
  ControlCenterProviderConfigurationSaveInput,
  ControlCenterProviderConfigurationTestResult,
  ControlCenterProviderControlCenterSnapshot,
  ControlCenterProviderGates,
  ControlCenterProviderGatesPatch,
  ControlCenterProviderProfileInput,
  ControlCenterProviderProfilePatch,
  ControlCenterProviderProfileSummary,
  ControlCenterProviderSelections,
  ControlCenterProviderStatus,
  ControlCenterProviderStatusState,
} from "../../../../ipc/control-center-ipc-contract.js";

export type CredentialPolicy = ProviderCredentialPolicy;
export type ProviderProfileSummary = ControlCenterProviderProfileSummary;
export type ProviderSelections = ControlCenterProviderSelections;
export type ProviderStatusState = ControlCenterProviderStatusState;
export type ProviderStatus = ControlCenterProviderStatus;
export type ProviderGates = ControlCenterProviderGates;
export type ProviderGatesPatch = ControlCenterProviderGatesPatch;
export type ProviderControlCenterSnapshot = ControlCenterProviderControlCenterSnapshot;
export type ProviderProfileInput = ControlCenterProviderProfileInput;
export type ProviderProfilePatch = ControlCenterProviderProfilePatch;
export type ProviderConfigurationSaveInput = ControlCenterProviderConfigurationSaveInput;
export type ProviderConfigurationTestResult = ControlCenterProviderConfigurationTestResult;

export function profileSupportsRole(
  profile: { adapter: ProviderAdapter },
  role: ProviderRole,
): boolean {
  return providerSupportsRole(profile.adapter, role);
}

export function isLocalEndpointUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]" ||
      host.endsWith(".local")
    ) {
      return true;
    }
    const octets = host.split(".").map(Number);
    if (
      octets.length === 4 &&
      octets.every((octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255)
    ) {
      if (
        octets[0] === 10 ||
        octets[0] === 127 ||
        (octets[0] === 192 && octets[1] === 168) ||
        (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)
      ) {
        return true;
      }
    }
  } catch {
    const lower = url.toLowerCase();
    return (
      lower.includes("127.0.0.1") ||
      lower.includes("localhost") ||
      lower.includes("::1") ||
      lower.includes(".local")
    );
  }
  return false;
}

export function getProfileCredentialPolicy(profile: {
  adapter: ProviderAdapter;
  baseUrl?: string;
  credentialMode?: ProviderCredentialPolicy;
}): ProviderCredentialPolicy {
  if (profile.credentialMode) return profile.credentialMode;
  const definition = providerDefinition(profile.adapter);
  if (definition.credentialPolicy === "none") return "none";
  if (isLocalEndpointUrl(profile.baseUrl)) return "optional";
  return definition.credentialPolicy;
}

export function getDefaultAuthHeader(adapter: ProviderAdapter): string {
  return defaultProviderAuth(adapter).headerName;
}

export function getDefaultAuthStrategy(adapter: ProviderAdapter): "bearer" | "raw" {
  return defaultProviderAuth(adapter).strategy;
}

export type HeaderDraft = {
  readonly key: string;
  readonly originalName?: string;
  readonly name: string;
  readonly value: string;
  readonly deleted?: boolean;
};
