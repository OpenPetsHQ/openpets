import { byteLength, cloneAndFreeze, isPlainObject } from "../shared/pet-assistant-json.js";
import type {
  AssistantJsonObject,
  PetAssistantCapability,
  PetAssistantCapabilitySnapshot,
  PetAssistantMessage,
  PetAssistantTool,
  PetAssistantToolOutcome,
} from "./pet-assistant-types.js";

const providerSafeName = /^[a-z0-9_-]+$/;
export const PET_ASSISTANT_PROVIDER_TOOL_NAME_MAX_BYTES = 64;
const shortIdentitySuffixLength = 8;
const fullIdentitySuffixLength = 16;

export type PetAssistantToolTarget = {
  readonly pluginId: string;
  readonly capabilityId: string;
  readonly label?: string;
  readonly description: string;
  readonly handle: PetAssistantCapability["handle"];
};

export type PetAssistantToolSet = {
  readonly tools: readonly PetAssistantTool[];
  readonly targetsByName: ReadonlyMap<string, PetAssistantToolTarget>;
  readonly snapshot: PetAssistantCapabilitySnapshot;
};

type ProviderToolNameInput = {
  readonly identity: string;
  readonly baseName: string;
  readonly requiresSuffix: boolean;
};

/** A stable readable name suitable for providers that reject punctuation. */
export function petAssistantToolName(pluginId: string, capabilityId: string): string {
  const baseName = normalizeIdentity(pluginId, capabilityId);
  const suffixLength = byteLength(baseName) > PET_ASSISTANT_PROVIDER_TOOL_NAME_MAX_BYTES
    ? shortIdentitySuffixLength
    : 0;
  return createProviderToolName(baseName, `${pluginId}\u0000${capabilityId}`, suffixLength);
}

type IndexedToolOutcome = {
  readonly id: string;
  readonly name: string;
  readonly result: PetAssistantToolOutcome["result"];
  readonly step: number;
  readonly arguments: AssistantJsonObject | null;
};

/**
 * Collect structured tool outcomes from a turn's messages and mark a failure
 * as `resolvedByRetry` ONLY when all of the following hold:
 * - the failure was a single-call step rejected specifically for
 *   `missingInformation: true`,
 * - the immediately next step was a single completed call to the exact same
 *   tool, and
 * - every argument provided on the failed call is preserved verbatim in the
 *   retry, with at least one newly supplied argument.
 *
 * This schema-agnostic rule guarantees that a retry can never hide a failure on
 * a different target item or an indeterminate/unavailable execution.
 */
export function collectCapabilityOutcomes(
  messages: readonly PetAssistantMessage[] | undefined,
): PetAssistantToolOutcome[] {
  if (!messages || messages.length === 0) {
    return [];
  }
  const callsById = new Map<string, { readonly step: number; readonly arguments: AssistantJsonObject | null }>();
  const stepCallCounts = new Map<number, number>();
  const indexed: IndexedToolOutcome[] = [];
  let step = 0;
  let sawToolResultSinceLastAssistant = true;

  for (const message of messages) {
    if (message.role === "assistant" && message.toolCalls && message.toolCalls.length > 0) {
      if (sawToolResultSinceLastAssistant) {
        step += 1;
        sawToolResultSinceLastAssistant = false;
      }
      stepCallCounts.set(step, (stepCallCounts.get(step) ?? 0) + message.toolCalls.length);
      for (const call of message.toolCalls) {
        callsById.set(call.id, {
          step,
          arguments: isPlainObject(call.arguments) ? call.arguments : null,
        });
      }
      continue;
    }
    if (message.role === "tool") {
      sawToolResultSinceLastAssistant = true;
      const callMeta = callsById.get(message.toolCallId);
      indexed.push({
        id: message.toolCallId,
        name: message.name,
        result: message.result,
        step: callMeta?.step ?? step,
        arguments: callMeta?.arguments ?? null,
      });
    }
  }

  return indexed.map((entry, index): PetAssistantToolOutcome => {
    const next = indexed[index + 1];
    const isStrictMissingInfoRetry =
      entry.result.status === "rejected"
      && entry.result.missingInformation === true
      && next !== undefined
      && stepCallCounts.get(entry.step) === 1
      && stepCallCounts.get(next.step) === 1
      && next.step === entry.step + 1
      && next.name === entry.name
      && next.result.status === "completed"
      && isStrictArgumentAugmentation(entry.arguments, next.arguments);

    if (isStrictMissingInfoRetry) {
      return { id: entry.id, name: entry.name, result: entry.result, resolvedByRetry: true };
    }
    return { id: entry.id, name: entry.name, result: entry.result };
  });
}

function isStrictArgumentAugmentation(
  failedArgs: AssistantJsonObject | null,
  succeededArgs: AssistantJsonObject | null,
): boolean {
  if (!failedArgs || !succeededArgs) {
    return false;
  }
  const failedKeys = Object.keys(failedArgs);
  const succeededKeys = Object.keys(succeededArgs);
  if (succeededKeys.length <= failedKeys.length) {
    return false;
  }
  for (const key of failedKeys) {
    if (!Object.prototype.hasOwnProperty.call(succeededArgs, key)) {
      return false;
    }
    if (!jsonValuesEqual(failedArgs[key], succeededArgs[key])) {
      return false;
    }
  }
  return true;
}

function jsonValuesEqual(left: unknown, right: unknown): boolean {
  if (left === right) {
    return true;
  }
  if (typeof left !== typeof right || left === null || right === null) {
    return false;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left)
      && Array.isArray(right)
      && left.length === right.length
      && left.every((value, index) => jsonValuesEqual(value, right[index]))
    );
  }
  if (isPlainObject(left) && isPlainObject(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    return (
      leftKeys.length === rightKeys.length
      && leftKeys.every((key) => Object.prototype.hasOwnProperty.call(right, key) && jsonValuesEqual(left[key], right[key]))
    );
  }
  return false;
}

/**
 * Return capability outcomes that did not succeed and were not resolved by a
 * strictly verified missing-information augmentation retry.
 */
export function unresolvedCapabilityOutcomes(
  outcomes: readonly PetAssistantToolOutcome[],
): readonly PetAssistantToolOutcome[] {
  return outcomes.filter(
    (outcome) => outcome.result.status !== "completed" && outcome.resolvedByRetry !== true,
  );
}

export function buildPetAssistantTools(snapshot: PetAssistantCapabilitySnapshot): PetAssistantToolSet {
  const capabilities = [...snapshot.capabilities]
    .map((entry) => cloneCapability(entry))
    .sort((left, right) => {
      const pluginOrder = compare(left.pluginId, right.pluginId);
      return pluginOrder || compare(left.capability.id, right.capability.id);
    });
  const tools: PetAssistantTool[] = [];
  const targetsByName = new Map<string, PetAssistantToolTarget>();
  const identities = new Set<string>();
  const normalized = capabilities.map((entry) => {
    const identity = `${entry.pluginId}\u0000${entry.capability.id}`;
    return {
      entry,
      identity,
      baseName: normalizeIdentity(entry.pluginId, entry.capability.id),
    };
  });
  for (const value of normalized) {
    if (identities.has(value.identity)) throw new Error(`Duplicate assistant capability: ${value.entry.pluginId}/${value.entry.capability.id}.`);
    identities.add(value.identity);
  }
  const baseCounts = new Map<string, number>();
  for (const value of normalized) baseCounts.set(value.baseName, (baseCounts.get(value.baseName) ?? 0) + 1);
  const names = assignProviderToolNames(normalized.map((value) => ({
    identity: value.identity,
    baseName: value.baseName,
    requiresSuffix: (baseCounts.get(value.baseName) ?? 0) > 1,
  })));

  for (const value of normalized) {
    const entry = value.entry;
    const target = { pluginId: entry.pluginId, capabilityId: entry.capability.id, handle: entry.handle };
    const identity = `${target.pluginId}\u0000${target.capabilityId}`;
    const name = names.get(identity);
    if (!name) throw new Error("Assistant tool name was not assigned.");
    if (!providerSafeName.test(name)) throw new Error("Assistant tool name is not provider-safe.");
    const existing = targetsByName.get(name);
    if (existing && (existing.pluginId !== target.pluginId || existing.capabilityId !== target.capabilityId)) {
      throw new Error(`Assistant tool name collision for ${name}.`);
    }
    targetsByName.set(name, {
      ...target,
      ...(entry.capability.label ? { label: entry.capability.label } : {}),
      description: entry.capability.description,
    });
    tools.push(Object.freeze({
      name,
      description: entry.capability.description,
      inputSchema: normalizeProviderToolSchema(entry.capability.inputSchema),
    }));
  }

  return Object.freeze({
    tools: Object.freeze(tools),
    targetsByName,
    snapshot: Object.freeze({
      capabilities: Object.freeze(capabilities),
    }),
  });
}

function cloneCapability(value: PetAssistantCapability): PetAssistantCapability {
  if (!value || typeof value.pluginId !== "string" || value.pluginId.length === 0) throw new Error("Invalid assistant capability plugin id.");
  if (!value.capability || typeof value.capability.id !== "string" || value.capability.id.length === 0) throw new Error("Invalid assistant capability id.");
  if (!value.handle || typeof value.handle !== "object") throw new Error("Invalid assistant capability handle.");
  if (value.capability.label !== undefined && (typeof value.capability.label !== "string" || value.capability.label.trim() === "")) {
    throw new Error("Invalid assistant capability label.");
  }
  if (typeof value.capability.description !== "string" || value.capability.description.trim() === "") throw new Error("Invalid assistant capability description.");
  if (!isPlainObject(value.capability.inputSchema)) throw new Error("Invalid assistant capability input schema.");
  return Object.freeze({
    pluginId: value.pluginId,
    handle: value.handle,
    capability: Object.freeze({
      id: value.capability.id,
      ...(value.capability.label ? { label: value.capability.label.trim() } : {}),
      description: value.capability.description,
      inputSchema: cloneAndFreeze(value.capability.inputSchema),
    }),
  });
}

function assignProviderToolNames(values: readonly ProviderToolNameInput[]): ReadonlyMap<string, string> {
  let suffixLength = shortIdentitySuffixLength;
  const forcedSuffixes = new Set(values.filter((value) => value.requiresSuffix).map((value) => value.identity));
  for (;;) {
    const assigned = new Map<string, string>();
    const identitiesByName = new Map<string, string>();
    const collisions = new Map<string, string[]>();
    for (const value of values) {
      const needsSuffix = forcedSuffixes.has(value.identity)
        || byteLength(value.baseName) > PET_ASSISTANT_PROVIDER_TOOL_NAME_MAX_BYTES;
      const name = createProviderToolName(value.baseName, value.identity, needsSuffix ? suffixLength : 0);
      const existingIdentity = identitiesByName.get(name);
      if (existingIdentity && existingIdentity !== value.identity) {
        const identitiesForName = collisions.get(name) ?? [existingIdentity];
        identitiesForName.push(value.identity);
        collisions.set(name, identitiesForName);
      }
      identitiesByName.set(name, value.identity);
      assigned.set(value.identity, name);
    }
    if (collisions.size === 0 && assigned.size === values.length) return assigned;
    for (const identitiesForName of collisions.values()) {
      for (const identity of identitiesForName) forcedSuffixes.add(identity);
    }
    if (suffixLength === fullIdentitySuffixLength) throw new Error("Assistant tool name collision could not be resolved.");
    suffixLength = fullIdentitySuffixLength;
  }
}

function normalizeIdentity(pluginId: string, capabilityId: string): string {
  const pluginTokens = normalizeNameTokens(pluginId);
  const capabilityTokens = normalizeNameTokens(capabilityId);
  const overlap = boundaryOverlapCount(pluginTokens, capabilityTokens);
  const merged = [...pluginTokens, ...capabilityTokens.slice(overlap)];
  return merged.join("_") || "capability";
}

function normalizeNameTokens(value: string): string[] {
  const normalized = value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return normalized ? normalized.split("_") : [];
}

/**
 * Deduplicate overlapping suffix/prefix tokens between pluginId and capabilityId
 * (for example, `openpets.reminders` + `reminders.create` -> `openpets_reminders_create`)
 * while preserving at least one trailing capability token.
 */
function boundaryOverlapCount(pluginTokens: readonly string[], capabilityTokens: readonly string[]): number {
  const maxOverlap = Math.min(pluginTokens.length, capabilityTokens.length - 1);
  for (let overlap = maxOverlap; overlap >= 1; overlap -= 1) {
    let matches = true;
    for (let index = 0; index < overlap; index += 1) {
      if (pluginTokens[pluginTokens.length - overlap + index] !== capabilityTokens[index]) {
        matches = false;
        break;
      }
    }
    if (matches) {
      return overlap;
    }
  }
  return 0;
}

/** Ensure every object schema node includes `properties` for strict provider compatibility. */
function normalizeProviderToolSchema(schema: AssistantJsonObject): AssistantJsonObject {
  const next: AssistantJsonObject = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === "properties" && isPlainObject(value)) {
      const normalizedProperties: AssistantJsonObject = {};
      for (const [propName, propSchema] of Object.entries(value)) {
        normalizedProperties[propName] = isPlainObject(propSchema)
          ? normalizeProviderToolSchema(propSchema)
          : cloneAndFreeze(propSchema);
      }
      next.properties = Object.freeze(normalizedProperties);
    } else if (key === "items" && isPlainObject(value)) {
      next.items = normalizeProviderToolSchema(value);
    } else {
      next[key] = cloneAndFreeze(value);
    }
  }
  if (next.type === "object" && !Object.prototype.hasOwnProperty.call(next, "properties")) {
    next.properties = Object.freeze({});
  }
  return Object.freeze(next);
}

function createProviderToolName(baseName: string, identity: string, suffixLength: number): string {
  if (suffixLength === 0 && byteLength(baseName) <= PET_ASSISTANT_PROVIDER_TOOL_NAME_MAX_BYTES) return baseName;
  const suffix = identitySuffix(identity).slice(0, suffixLength);
  const prefixLength = PET_ASSISTANT_PROVIDER_TOOL_NAME_MAX_BYTES - suffix.length - 1;
  if (prefixLength < 1) throw new Error("Assistant tool name suffix is too large.");
  return `${baseName.slice(0, prefixLength)}_${suffix}`;
}

function identitySuffix(identity: string): string {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < identity.length; index += 1) {
    const code = identity.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ (code + index), 0x01000193);
  }
  return `${toHex(first)}${toHex(second)}`;
}

function toHex(value: number): string {
  return (value >>> 0).toString(16).padStart(8, "0");
}

function compare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
