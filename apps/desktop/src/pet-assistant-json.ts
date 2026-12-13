/** Pure JSON value guards, deep cloning, freezing, and UTF-8 byte helpers for Pet Assistant. */

export type AssistantJsonObject = Record<string, unknown>;

export function isPlainObject(value: unknown): value is AssistantJsonObject {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function isStrictJsonValue(value: unknown): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return true;
  }
  if (typeof value === "number") {
    return Number.isFinite(value);
  }
  if (Array.isArray(value)) {
    return value.every(isStrictJsonValue);
  }
  if (!isPlainObject(value)) {
    return false;
  }
  return Object.values(value).every(isStrictJsonValue);
}

export function isStrictJsonObject(value: unknown): value is AssistantJsonObject {
  return isPlainObject(value) && isStrictJsonValue(value);
}

export function deepFreeze<T>(value: T): T {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) {
    return value;
  }
  for (const child of Object.values(value as Record<string, unknown>)) {
    deepFreeze(child);
  }
  return Object.freeze(value);
}

export function cloneAndFreeze<T>(value: T): T {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return Object.freeze(value.map((child) => cloneAndFreeze(child))) as T;
  }
  const clone: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    clone[key] = cloneAndFreeze(child);
  }
  return Object.freeze(clone) as T;
}

export function byteLength(value: string): number {
  return Buffer.byteLength(value, "utf8");
}

export function jsonByteLength(value: unknown, errorMessage = "Assistant data is not JSON-compatible."): number {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) {
    throw new Error(errorMessage);
  }
  return byteLength(serialized);
}
