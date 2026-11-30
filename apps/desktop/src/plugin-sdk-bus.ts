import type { PluginPermission } from "./plugin-manifest.js";
import type { PluginRuntimeState } from "./plugin-sdk-state.js";

export type PluginBusTopicEntry = { pluginId: string; handler: (payload: unknown) => void };

const virtualPet = "openpets.virtual-pet";
const focusBuddy = "openpets.focus-buddy";
const waterReminder = "openpets.water-reminder";
const waterLogged = "openpets/self-care.water-logged";
const focusCompleted = "openpets/self-care.focus-completed";
const focusUntil = "openpets/self-care.focus-until";
const maxFocusMs = 120 * 60_000;
const startupDeliveryMs = 30_000;
const focusIdPattern = /^[a-z0-9-]{1,80}$/;

function selfCarePublisher(topic: string): string | undefined {
  if (topic === waterLogged) return waterReminder;
  if (topic === focusCompleted || topic === focusUntil) return focusBuddy;
}

/** Holds only session-local focus policy and a completion waiting on plugin startup. */
export class PluginSelfCareBus {
  #focusDeadline: { wallTime: number; monotonicTime: number } | undefined;
  #pendingCompletion: { id: string; expiresAt: number } | undefined;

  supports(pluginId: string): boolean {
    return pluginId === virtualPet || pluginId === focusBuddy || pluginId === waterReminder;
  }

  canPresent(pluginId: string): boolean {
    if (pluginId !== virtualPet || !this.#focusDeadline) return true;
    if (Date.now() < this.#focusDeadline.wallTime && performance.now() < this.#focusDeadline.monotonicTime) {
      return false;
    }
    this.#focusDeadline = undefined;
    return true;
  }

  publish(
    pluginId: string,
    topic: string,
    payload: unknown,
    subscribers: ReadonlySet<PluginBusTopicEntry> | undefined,
    careEnabled: () => boolean,
  ): boolean {
    const publisher = selfCarePublisher(topic);
    if (!publisher) return false;
    check(publisher === pluginId, "Plugin cannot publish this self-care topic.");

    if (topic === focusUntil) {
      const now = Date.now();
      check(typeof payload === "number" && Number.isSafeInteger(payload)
        && payload >= 0 && payload <= now + maxFocusMs, "Invalid focus deadline.");
      this.#focusDeadline = payload > now
        ? { wallTime: payload, monotonicTime: performance.now() + (payload - now) }
        : undefined;
      return true;
    }

    if (topic === waterLogged) {
      check(payload === null, "Water logging takes no payload.");
    } else {
      check(typeof payload === "string" && focusIdPattern.test(payload), "Invalid focus completion id.");
    }
    if (!careEnabled()) return true;
    if (topic === focusCompleted && !subscribers?.size && typeof payload === "string") {
      this.#pendingCompletion = { id: payload, expiresAt: performance.now() + startupDeliveryMs };
    }
    for (const subscription of subscribers ?? []) subscription.handler(payload);
    return true;
  }

  subscribe(pluginId: string, topic: string, handler: PluginBusTopicEntry["handler"], careEnabled: () => boolean): void {
    if (!selfCarePublisher(topic)) return;
    check(topic !== focusUntil && pluginId === virtualPet, "Plugin cannot subscribe to this self-care topic.");
    if (topic !== focusCompleted) return;
    const pending = this.#pendingCompletion;
    this.#pendingCompletion = undefined;
    if (pending && performance.now() < pending.expiresAt && careEnabled()) handler(pending.id);
  }

  clearPlugin(pluginId: string): void {
    if (pluginId === focusBuddy) this.#focusDeadline = undefined;
    if (pluginId === virtualPet) this.#pendingCompletion = undefined;
  }
}

export function createPluginBusApi(options: {
  readonly pluginId: string;
  readonly state: PluginRuntimeState;
  readonly topics: Map<string, Set<PluginBusTopicEntry>>;
  readonly selfCare: PluginSelfCareBus;
  readonly careEnabled: () => boolean;
  readonly requireActive: () => void;
  readonly requirePermission: (permission: PluginPermission) => void;
  readonly guardCallback: <A extends unknown[]>(fn: (...args: A) => unknown) => ((...args: A) => void);
  readonly normalizeJson: (value: unknown, maxBytes: number, label: string) => unknown;
  readonly busPerMinute: number;
  readonly busPayloadBytes: number;
  readonly busSubscriptionsQuota: number;
}) {
  const { pluginId, state, topics, selfCare, careEnabled, requireActive, requirePermission, guardCallback, normalizeJson, busPerMinute, busPayloadBytes, busSubscriptionsQuota } = options;
  return {
    publish: async (topic: unknown, payload: unknown) => {
      requirePermission("bus");
      state.busWindow.tick(busPerMinute, "bus");
      const topicName = String(topic);
      check(busTopicPattern.test(topicName), "Invalid bus topic.");
      const subscribers = topics.get(topicName);
      if (selfCare.publish(pluginId, topicName, payload, subscribers, careEnabled)) return;
      const normalized = normalizeJson(payload, busPayloadBytes, "bus payload");
      for (const subscriber of subscribers ?? []) {
        if (subscriber.pluginId === pluginId) continue;
        try { subscriber.handler(normalized); } catch { /* subscriber errors are isolated */ }
      }
    },
    subscribe: (topic: unknown, handler: (payload: unknown) => void) => {
      requirePermission("bus");
      const topicName = String(topic);
      check(busTopicPattern.test(topicName), "Invalid bus topic.");
      check(state.busSubscriptions.size < busSubscriptionsQuota, "Plugin bus subscription quota exceeded.");
      const entry = { pluginId, handler: guardCallback(handler) };
      selfCare.subscribe(pluginId, topicName, entry.handler, careEnabled);
      let subscribers = topics.get(topicName);
      if (!subscribers) { subscribers = new Set(); topics.set(topicName, subscribers); }
      subscribers.add(entry);
      const subId = opaqueId("bus");
      state.busSubscriptions.set(subId, { topic: topicName, handler: entry.handler });
      state.eventSubscriptions.set(subId, () => { subscribers.delete(entry); state.busSubscriptions.delete(subId); });
      return { subscriptionId: subId };
    },
    unsubscribe: (subscriptionId: unknown) => { requireActive(); state.eventSubscriptions.get(String(subscriptionId))?.(); state.eventSubscriptions.delete(String(subscriptionId)); },
  };
}

const busTopicPattern = /^[A-Za-z0-9._:/-]{1,128}$/;
function opaqueId(prefix: string): string { return `${prefix}-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`; }
function check(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
