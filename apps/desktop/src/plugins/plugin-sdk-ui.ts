import type { OpenPetsJavascriptPluginManifest, PluginAssetKind, PluginPermission } from "./plugin-manifest.js";
import type { PluginAudioApi } from "./plugin-sdk-audio.js";
import type { BubbleSlot, DeliverySlot, PluginPanelMessageState, PluginPanelSlot, PluginRuntimeState, SessionSlot } from "./plugin-sdk-state.js";
import type { PluginBubbleDescriptor, PluginBubbleDismissReason, PluginBubbleHostHandle, PluginDeliveryDescriptor, PluginDeliveryDismissReason, PluginHostCapabilities, PluginLogLevel, PluginMenuItem, PluginPanelHostHandle, PluginSessionHostHandle, PluginStatus } from "./plugin-sdk-bridge.js";
import { validatePluginOverview } from "./plugin-sdk-overview.js";
import { validateSessionDescriptor, validateSessionUpdate, type PluginSessionDescriptor, type PluginSessionEvent, type SessionAudio as PluginSessionAudio, type SessionAssetRef, type SessionBreathPattern, type SessionInfo as PluginSessionInfo } from "../shared/plugin-session-descriptor.js";

export function createPluginUiApi(options: {
  readonly pluginId: string;
  readonly manifest: OpenPetsJavascriptPluginManifest;
  readonly installPath: string;
  readonly state: PluginRuntimeState;
  readonly capabilities: PluginHostCapabilities;
  readonly audio: PluginAudioApi;
  readonly requireActive: () => void;
  readonly requirePermission: (permission: PluginPermission) => void;
  readonly onOverviewChanged?: () => void;
  readonly guardCallback: <A extends unknown[]>(fn: (...args: A) => unknown) => ((...args: A) => void);
  readonly validateBubbleSpec: (spec: unknown, forUpdate?: boolean) => PluginBubbleDescriptor;
  readonly validatePetHandleId: (value: unknown) => string;
  readonly resolveAssetRef: (ref: unknown, kinds: readonly PluginAssetKind[]) => { path: string };
  /** The plugin's approved network hosts (manifest hosts the user approved). */
  readonly allowedNetworkHosts: () => ReadonlySet<string>;
  readonly resolvePanelPath: (name: string) => string;
  readonly normalizeJson: (value: unknown, maxBytes: number, label: string) => unknown;
  readonly validateMenuItems: (value: unknown) => PluginMenuItem[];
  readonly validatePluginText: (value: string, options: { readonly maxLength: number; readonly singleLine?: boolean; readonly label?: string }) => string;
  readonly safeError: (error: unknown) => string;
  readonly logger: (level: PluginLogLevel, message: string, fields?: Record<string, unknown>) => void;
  readonly onError: (reason: string) => void;
  readonly quotas: { petActionsPerMinute: number; activeBubbles: number; notifyPerMinute: number; toastPerMinute: number; activePanels: number; deliveriesPerMinute: number; overviewBytes: number; overviewUpdatesPerMinute: number; overviewActionHandlers: number; busPayloadBytes: number };
}) {
  const { pluginId, manifest, state, capabilities, audio, requireActive, requirePermission, onOverviewChanged, guardCallback, validateBubbleSpec, validatePetHandleId, resolveAssetRef, allowedNetworkHosts, resolvePanelPath, normalizeJson, validateMenuItems, validatePluginText, safeError, logger, onError, quotas } = options;

  const maxEarlyPanelMessages = 16;

  const deliverPanelMessage = (messages: PluginPanelMessageState, message: unknown): void => {
    if (messages.closed) return;
    if (!messages.onMessage) {
      if (messages.pendingMessages.length < maxEarlyPanelMessages) {
        messages.pendingMessages.push(message);
      }
      return;
    }
    try {
      messages.onMessage(message);
    } catch (error) {
      onError(safeError(error));
    }
  };

  const closePanelSlot = (panelId: string, messages: PluginPanelMessageState): void => {
    messages.closed = true;
    messages.pendingMessages.length = 0;
    if (state.panels.get(panelId)?.messages === messages) {
      state.panels.delete(panelId);
    }
  };

  const showBubble = async (petHandleId: string, spec: unknown): Promise<{ bubbleId: string }> => {
    requirePermission("pet:speak");
    state.petWindow.tick(Number.MAX_SAFE_INTEGER, "pet action");
    state.petUiWindow.tick(quotas.petActionsPerMinute, "pet action");
    const bubble = validateBubbleSpec(spec);
    check(state.bubbles.size < quotas.activeBubbles, "Plugin active bubble quota exceeded.");
    const bubbleId = opaqueId("bubble");
    const slot: BubbleSlot = { host: undefined as unknown as PluginBubbleHostHandle, dismissed: false };
    const callbacks = {
      onAction: (actionId: string) => { try { slot.onAction?.(actionId); } catch (error) { onError(safeError(error)); } },
      onSubmit: (values: Record<string, string | number>) => { try { slot.onSubmit?.(values); } catch (error) { onError(safeError(error)); } },
      onDismiss: (reason: PluginBubbleDismissReason) => { slot.dismissed = true; state.bubbles.delete(bubbleId); try { slot.onDismiss?.(reason); } catch (error) { onError(safeError(error)); } },
    };
    slot.host = await capabilities.bubbles.show({ petId: validatePetHandleId(petHandleId), pluginId, bubble, callbacks });
    if (!slot.dismissed) state.bubbles.set(bubbleId, slot);
    return { bubbleId };
  };

  const requireBubble = (bubbleId: unknown): BubbleSlot => {
    const slot = state.bubbles.get(String(bubbleId));
    if (!slot) throw new Error("Plugin bubble is no longer live.");
    return slot;
  };

  const sendNotify = async (spec: unknown) => {
    requirePermission("notify");
    state.notifyWindow.tick(quotas.notifyPerMinute, "notification");
    if (!isRecord(spec)) throw new Error("Invalid notification spec.");
    const title = validatePluginText(String(spec.title ?? ""), {
      maxLength: 140,
      singleLine: true,
      label: "Notification title",
    });
    const body = spec.body === undefined
      ? undefined
      : validatePluginText(String(spec.body), {
          maxLength: 240,
          label: "Notification body",
        });
    await capabilities.notify({ title, body, sound: spec.sound === true && capabilities.settings.audioAllowed() && !capabilities.settings.inQuietHours() });
  };

  const delivery = async (spec: unknown): Promise<{ deliveryId: string }> => {
    requirePermission("ui:delivery");
    state.deliveryWindow.tick(quotas.deliveriesPerMinute, "delivery");
    const descriptor = validateDelivery(spec);
    const deliveryId = opaqueId("delivery");
    const previousId = [...state.deliveries.entries()].find(([, current]) => current.key === descriptor.key)?.[0];
    if (previousId) {
      const previous = state.deliveries.get(previousId);
      if (previous) previous.dismissed = true;
      state.deliveries.delete(previousId);
    }
    const slot: DeliverySlot = { key: descriptor.key, dismissed: false };
    state.deliveries.set(deliveryId, slot);
    try {
      slot.host = await capabilities.delivery.register(pluginId, descriptor);
    } catch (error) {
      if (state.deliveries.get(deliveryId) === slot) {
        state.deliveries.delete(deliveryId);
      }
      throw error;
    }
    // A newer registration for this key won while the host call was pending.
    // Its handle exclusively owns dismissal callbacks and host interactions.
    if (slot.dismissed || state.deliveries.get(deliveryId) !== slot) {
      slot.dismissed = true;
      try { slot.host.dismiss(); } catch { return { deliveryId }; }
      return { deliveryId };
    }
    slot.host.onDismiss((reason) => {
      if (slot.dismissed || !state.deliveries.has(deliveryId)) return;
      slot.dismissed = true;
      state.deliveries.delete(deliveryId);
      try { slot.onDismiss?.(reason); } catch (error) { onError(safeError(error)); }
    });
    return { deliveryId };
  };

  /** Swap raw manifest asset refs for their resolved on-disk paths. */
  const resolveSessionInfoLogo = <T extends { info?: PluginSessionInfo }>(validated: T): T => {
    const info = validated.info;
    if (!info?.logo) return validated;
    const { logo, ...rest } = info;
    const resolved = resolveAssetRef(logo, ["svgs"]);
    return { ...validated, info: { ...rest, logoSvgPath: resolved.path } };
  };

  /** Resolve per-pattern cue refs into sound paths (open and update both carry patterns). */
  const resolvePatternCues = <T extends { patterns?: readonly SessionBreathPattern[] }>(validated: T): T => {
    if (!validated.patterns) return validated;
    const patterns = validated.patterns.map((pattern) => {
      if (!pattern.cues?.inhale || !pattern.cues.exhale) return pattern;
      return {
        ...pattern,
        cues: {
          inhaleSoundPath: resolveAssetRef(pattern.cues.inhale, ["sounds"]).path,
          exhaleSoundPath: resolveAssetRef(pattern.cues.exhale, ["sounds"]).path,
        },
      };
    });
    return { ...validated, patterns };
  };

  const resolveSessionAudio = (validated: PluginSessionDescriptor): PluginSessionDescriptor => {
    if (validated.kind !== "breathing" || !validated.audio) return validated;
    const audio = validated.audio;
    if (!audio.inhale || !audio.exhale) return validated;
    const { inhale, exhale, ...rest } = audio;
    return {
      ...validated,
      audio: {
        ...rest,
        inhaleSoundPath: resolveAssetRef(inhale, ["sounds"]).path,
        exhaleSoundPath: resolveAssetRef(exhale, ["sounds"]).path,
      },
    };
  };

  const resolveSessionPmrIllustrations = (validated: PluginSessionDescriptor): PluginSessionDescriptor => {
    if (validated.kind !== "pmr") return validated;
    const steps = validated.steps.map((step) => {
      if (!step.tenseIllustration || !step.releaseIllustration) return step;
      const { tenseIllustration, releaseIllustration, ...rest } = step;
      return {
        ...rest,
        tenseIllustrationPath: resolveAssetRef(tenseIllustration, ["svgs"]).path,
        releaseIllustrationPath: resolveAssetRef(releaseIllustration, ["svgs"]).path,
      };
    });
    return {
      ...validated,
      steps,
    };
  };

  /**
   * Player sessions stream media on the plugin's behalf: every segment must be
   * on a host the user approved, and covers resolve to declared images or SVGs.
   */
  const resolvePlayerMedia = (validated: PluginSessionDescriptor): { descriptor: PluginSessionDescriptor; mediaHosts?: ReadonlySet<string> } => {
    if (validated.kind !== "player" && validated.kind !== "soundscape") return { descriptor: validated };
    requirePermission("network");
    const hosts = allowedNetworkHosts();
    const urls = validated.kind === "player"
      ? validated.tracks.flatMap((track) => track.segments.map((segment) => segment.audioUrl))
      : validated.scenes.flatMap((scene) => scene.layers.flatMap((layer) => layer.files));
    for (const url of urls) {
      const host = new URL(url).hostname.toLowerCase();
      if (!hosts.has(host)) throw new Error(`Session media host "${host}" is not an approved network host.`);
    }
    const withCover = <T extends { cover?: SessionAssetRef }>(item: T): Omit<T, "cover"> & { coverPath?: string } => {
      if (!item.cover) return item;
      const { cover, ...rest } = item;
      return { ...rest, coverPath: resolveAssetRef(cover, ["images", "svgs"]).path };
    };
    if (validated.kind === "player") {
      return { descriptor: { ...validated, tracks: validated.tracks.map(withCover) }, mediaHosts: hosts };
    }
    return { descriptor: { ...validated, scenes: validated.scenes.map(withCover) }, mediaHosts: hosts };
  };

  const maxEarlySessionEvents = 16;
  const sessionEventBuffers = new WeakMap<SessionSlot, PluginSessionEvent[]>();

  const openSession = async (spec: unknown): Promise<{ sessionId: string }> => {
    requirePermission("ui:session");
    state.petWindow.tick(Number.MAX_SAFE_INTEGER, "pet action");
    state.petUiWindow.tick(quotas.petActionsPerMinute, "pet action");
    const validated = validateSessionDescriptor(spec);
    const withCues = validated.kind === "breathing" ? resolvePatternCues(validated) : validated;
    const player = resolvePlayerMedia(withCues);
    const descriptor = resolveSessionPmrIllustrations(
      resolveSessionAudio(resolveSessionInfoLogo(player.descriptor))
    );
    const sessionId = opaqueId("session");
    const slot: SessionSlot = { host: undefined as unknown as PluginSessionHostHandle, closed: false };
    sessionEventBuffers.set(slot, []);

    try {
      slot.host = await capabilities.session.open({
        pluginId,
        descriptor,
        ...(player.mediaHosts ? { mediaHosts: player.mediaHosts } : {}),
        callbacks: {
          onEvent: (event: PluginSessionEvent) => {
            if (slot.closed) return;
            if (slot.onEvent) {
              try {
                slot.onEvent(event);
              } catch (error) {
                onError(safeError(error));
              }
              return;
            }
            const buffer = sessionEventBuffers.get(slot);
            if (buffer && buffer.length < maxEarlySessionEvents) {
              buffer.push(event);
            }
          },
          onClosed: () => {
            slot.closed = true;
            sessionEventBuffers.delete(slot);
            state.sessions.delete(sessionId);
          },
        },
      });
    } catch (error) {
      sessionEventBuffers.delete(slot);
      throw error;
    }

    if (!slot.closed) {
      state.sessions.set(sessionId, slot);
    } else {
      sessionEventBuffers.delete(slot);
    }
    return { sessionId };
  };

  const requireSession = (sessionId: unknown): SessionSlot => {
    const slot = state.sessions.get(String(sessionId));
    if (!slot || slot.closed) throw new Error("Plugin session overlay is no longer open.");
    return slot;
  };

  const validateDelivery = (value: unknown): PluginDeliveryDescriptor => {
    if (!isRecord(value)) throw new Error("Invalid delivery descriptor.");
    check(Object.keys(value).every((key) => ["key", "courier", "title", "detail", "expiresAt"].includes(key)), "Invalid delivery descriptor field.");
    const key = typeof value.key === "string" ? value.key : "";
    const courier = value.courier;
    const title = typeof value.title === "string" ? value.title : "";
    const detail = typeof value.detail === "string" ? value.detail : "";
    const expiresAt = Number(value.expiresAt);
    const now = Date.now();
    check(/^[A-Za-z0-9._:-]{1,96}$/.test(key), "Invalid delivery key.");
    check(isRecord(courier) && courier.kind === "sprite" && typeof courier.name === "string" && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(courier.name) && Object.keys(courier).every((key) => key === "kind" || key === "name"), "Invalid delivery courier.");
    check(title.length >= 1 && title.length <= 160 && !/[\u0000-\u001f\u007f]/.test(title), "Invalid delivery title.");
    check(detail.length <= 200 && !/[\u0000-\u001f\u007f]/.test(detail), "Invalid delivery detail.");
    check(Number.isFinite(expiresAt) && expiresAt > now && expiresAt <= now + 7 * 24 * 60 * 60 * 1000, "Invalid delivery expiresAt.");
    return { key, courier: { kind: "sprite", name: courier.name }, title, detail, expiresAt };
  };

  return {
    api: {
      bubble: (spec: unknown) => showBubble("default", spec),
      alert: async (spec: unknown) => {
        const alertOptions = isRecord(spec) ? spec : { text: spec };
        const { indicator, ...bubbleOptions } = alertOptions;
        const handle = await showBubble("default", { ...bubbleOptions, ...(indicator === false ? {} : { indicator }), sticky: true, priority: "high" });
        if (alertOptions.sound !== undefined) {
          void Promise.resolve().then(async () => {
            try { await audio.play(alertOptions.sound, { volume: alertOptions.volume }); }
            catch (error) { logger("warn", "plugin alert sound skipped", { id: manifest.id, reason: safeError(error) }); }
          });
        }
        if (alertOptions.notify !== undefined) {
          void Promise.resolve().then(async () => {
            try { await sendNotify(alertOptions.notify === true ? { title: alertOptions.title ?? alertOptions.text ?? manifest.name, body: alertOptions.body } : alertOptions.notify); }
            catch (error) { logger("warn", "plugin alert notify skipped", { id: manifest.id, reason: safeError(error) }); }
          });
        }
        return handle;
      },
      bubbleUpdate: async (bubbleId: unknown, patch: unknown) => { const slot = requireBubble(bubbleId); await slot.host.update(validateBubbleSpec(patch, true)); },
      bubbleDismiss: async (bubbleId: unknown) => { const slot = state.bubbles.get(String(bubbleId)); if (slot) await slot.host.dismiss().catch(() => undefined); },
      bubblePin: async (bubbleId: unknown) => { requirePermission("pet:pin"); await requireBubble(bubbleId).host.pin(); },
      bubbleUnpin: async (bubbleId: unknown) => { const slot = state.bubbles.get(String(bubbleId)); if (slot) await slot.host.unpin().catch(() => undefined); },
      bubbleSubscribe: (bubbleId: unknown, kind: unknown, handler: (...args: never[]) => void) => {
        const slot = state.bubbles.get(String(bubbleId));
        if (!slot) { logger("debug", "plugin bubble subscribe skipped", { id: manifest.id, bubbleId: String(bubbleId), reason: "not-live" }); return { ok: false }; }
        if (kind === "action") slot.onAction = handler as (actionId: string) => void;
        else if (kind === "submit") slot.onSubmit = handler as (values: Record<string, string | number>) => void;
        else if (kind === "dismiss") slot.onDismiss = handler as (reason: PluginBubbleDismissReason) => void;
        else throw new Error("Invalid bubble subscription kind.");
        return { ok: true };
      },
      toast: async (spec: unknown) => {
        requirePermission("ui:toast");
        state.toastWindow.tick(quotas.toastPerMinute, "toast");
        if (!isRecord(spec)) throw new Error("Invalid toast spec.");
        const text = validatePluginText(String(spec.text ?? ""), {
          maxLength: 140,
          singleLine: true,
          label: "Toast text",
        });
        const tone = spec.tone === undefined ? undefined : (check(["info", "success", "warning", "error"].includes(String(spec.tone)), "Invalid toast tone."), spec.tone as PluginStatus["tone"]);
        const durationMs = spec.durationMs === undefined ? undefined : clampNumber(Number(spec.durationMs), 1_000, 15_000);
        await capabilities.toast({ text, tone, durationMs });
      },
      panel: async (spec: unknown) => {
        requirePermission("ui:panel");
        check(state.panels.size < quotas.activePanels, "Plugin panel quota exceeded.");
        if (!isRecord(spec) || typeof spec.panel !== "string") throw new Error("Invalid panel spec.");
        const width = spec.width === undefined ? 420 : clampNumber(Number(spec.width), 200, 1200);
        const height = spec.height === undefined ? 480 : clampNumber(Number(spec.height), 160, 900);
        const title = spec.title === undefined ? manifest.name : String(spec.title).slice(0, 80);
        const panelId = opaqueId("panel");
        const messages: PluginPanelMessageState = { pendingMessages: [], closed: false };
        let host: PluginPanelHostHandle | undefined;
        try {
          host = await capabilities.panels.open({
            pluginId,
            installPath: options.installPath,
            panelPath: resolvePanelPath(String(spec.panel)),
            title,
            width,
            height,
            onMessage: (message) => deliverPanelMessage(messages, message),
            onClosed: () => closePanelSlot(panelId, messages),
          });
          requirePermission("ui:panel");
          if (messages.closed) {
            throw new Error("Plugin panel closed before it could be opened.");
          }
          state.panels.set(panelId, { host, messages });
        } catch (error) {
          closePanelSlot(panelId, messages);
          if (host) await host.close().catch(() => undefined);
          throw error;
        }
        return { panelId };
      },
      panelShow: async (panelId: unknown) => { await requirePanel(state, panelId).host.show(); },
      panelHide: async (panelId: unknown) => { await requirePanel(state, panelId).host.hide(); },
      panelPost: async (panelId: unknown, msg: unknown) => { await requirePanel(state, panelId).host.postMessage(normalizeJson(msg, quotas.busPayloadBytes, "panel message")); },
      panelClose: async (panelId: unknown) => {
        const id = String(panelId);
        const slot = state.panels.get(id);
        if (!slot) return;
        await requirePanel(state, id).host.close();
        closePanelSlot(id, slot.messages);
      },
      panelOnMessage: (panelId: unknown, handler: (msg: unknown) => void) => {
        const messages = requirePanel(state, panelId).messages;
        messages.onMessage = guardCallback(handler);
        for (const message of messages.pendingMessages.splice(0)) {
          deliverPanelMessage(messages, message);
        }
      },
      session: openSession,
      sessionUpdate: async (sessionId: unknown, patch: unknown) => {
        const slot = requireSession(sessionId);
        await slot.host.update(resolvePatternCues(resolveSessionInfoLogo(validateSessionUpdate(patch))));
      },
      sessionPause: async (sessionId: unknown) => { await requireSession(sessionId).host.pause(); },
      sessionResume: async (sessionId: unknown) => { await requireSession(sessionId).host.resume(); },
      sessionStop: async (sessionId: unknown) => { await requireSession(sessionId).host.stop(); },
      sessionClose: async (sessionId: unknown) => {
        const slot = state.sessions.get(String(sessionId));
        if (slot) {
          sessionEventBuffers.delete(slot);
          if (!slot.closed) {
            await slot.host.close().catch(() => undefined);
          }
        }
        state.sessions.delete(String(sessionId));
      },
      sessionSubscribe: (sessionId: unknown, handler: (event: PluginSessionEvent) => void) => {
        const slot = state.sessions.get(String(sessionId));
        if (!slot || slot.closed) {
          logger("debug", "plugin session subscribe skipped", {
            id: manifest.id,
            sessionId: String(sessionId),
            reason: "not-live",
          });
          return { ok: false };
        }
        slot.onEvent = handler;
        const buffered = sessionEventBuffers.get(slot);
        sessionEventBuffers.delete(slot);
        if (buffered && buffered.length > 0) {
          for (const event of buffered) {
            if (slot.closed) {
              break;
            }
            try {
              handler(event);
            } catch (error) {
              onError(safeError(error));
            }
          }
        }
        return { ok: true };
      },
      delivery,
      deliveryDismiss: async (deliveryId: unknown) => { await Promise.resolve(state.deliveries.get(String(deliveryId))?.host?.dismiss()); },
      deliverySubscribe: (deliveryId: unknown, handler: (reason: PluginDeliveryDismissReason) => void) => {
        const slot = state.deliveries.get(String(deliveryId));
        if (!slot) return { ok: false };
        slot.onDismiss = handler;
        return { ok: true };
      },
      menuSetItems: async (items: unknown) => { requirePermission("commands"); state.menuItems = validateMenuItems(items); },
      menuOnSelect: (handler: (id: string) => void) => { requirePermission("commands"); const wrapped = guardCallback(handler); state.menuHandlers.add(wrapped); return { subscriptionId: registerDisposer(state, () => state.menuHandlers.delete(wrapped)) }; },
      menuOffSelect: (subscriptionId: unknown) => { state.eventSubscriptions.get(String(subscriptionId))?.(); state.eventSubscriptions.delete(String(subscriptionId)); },
      overviewSet: async (spec: unknown) => {
        requireActive();
        state.overviewWindow.tick(quotas.overviewUpdatesPerMinute, "overview");
        state.overview = validatePluginOverview(spec, { maxBytes: quotas.overviewBytes });
        onOverviewChanged?.();
      },
      overviewClear: async () => {
        requireActive();
        if (state.overview === undefined) return;
        state.overview = undefined;
        onOverviewChanged?.();
      },
      overviewOnAction: (handler: (actionId: string) => unknown | Promise<unknown>) => {
        requireActive();
        if (typeof handler !== "function") {
          throw new Error("Invalid plugin overview action handler.");
        }
        check(state.overviewActionHandlers.size < quotas.overviewActionHandlers, "Plugin overview action handler quota exceeded.");
        const subscriptionId = opaqueId("overview");
        state.overviewActionHandlers.set(subscriptionId, handler);
        return { subscriptionId };
      },
      overviewOffAction: (subscriptionId: unknown) => {
        state.overviewActionHandlers.delete(String(subscriptionId));
      },
    },
    showBubble,
  };
}

function requirePanel(state: PluginRuntimeState, panelId: unknown): PluginPanelSlot {
  const panel = state.panels.get(String(panelId));
  if (!panel || panel.messages.closed) throw new Error("Plugin panel is no longer open.");
  return panel;
}

function registerDisposer(state: PluginRuntimeState, dispose: () => void): string {
  const subId = opaqueId("sub");
  state.eventSubscriptions.set(subId, dispose);
  return subId;
}

function opaqueId(prefix: string): string { return `${prefix}-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`; }
function check(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
function clampNumber(value: number, min: number, max: number): number { return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min)); }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
