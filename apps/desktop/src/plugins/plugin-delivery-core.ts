export type DeliveryLogFields = Readonly<Record<string, unknown>>;

export interface DeliveryLogger {
  warn(scope: string, message: string, fields?: DeliveryLogFields): void;
  info(scope: string, message: string, fields?: DeliveryLogFields): void;
  debug(scope: string, message: string, fields?: DeliveryLogFields): void;
  error(scope: string, message: string, errorOrFields?: unknown, fields?: DeliveryLogFields): void;
}

const noopDeliveryLogger: DeliveryLogger = {
  warn: () => undefined,
  info: () => undefined,
  debug: () => undefined,
  error: () => undefined,
};

export interface DeliveryDisplay {
  readonly bounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly id?: number;
}

export interface DeliveryWebContents {
  isDestroyed(): boolean;
  send(channel: string, ...args: unknown[]): void;
  setWindowOpenHandler(handler: (details: { url: string }) => { action: "allow" | "deny" }): void;
  on(event: "will-navigate", listener: (event: { preventDefault(): void }) => void): unknown;
  on(event: "did-fail-load", listener: (event: unknown, errorCode: number, errorDescription: string, validatedURL: string) => void): unknown;
  on(event: "render-process-gone", listener: (event: unknown, details: { reason?: string }) => void): unknown;
  loadURL(url: string): Promise<void>;
}

export interface DeliveryBrowserWindow {
  readonly webContents: DeliveryWebContents;
  isDestroyed(): boolean;
  destroy(): void;
  setMenu(menu: null): void;
  setVisibleOnAllWorkspaces(visible: boolean, options: { visibleOnFullScreen?: boolean; skipTransformProcessType?: boolean }): void;
  getPosition(): number[];
  setPosition(x: number, y: number): void;
  showInactive(): void;
  getContentBounds(): { x: number; y: number; width: number; height: number };
  setIgnoreMouseEvents(ignore: boolean, options?: { forward: boolean }): void;
  loadURL(url: string): Promise<void>;
  once(event: "closed", listener: () => void): unknown;
}

export interface DeliveryDescriptor {
  readonly key: string;
  readonly courier: { readonly kind: "sprite"; readonly name: string };
  readonly title: string;
  readonly detail: string;
  readonly expiresAt: number;
}

export interface DeliveryHandle {
  dismiss(): void;
  onDismiss(handler: (reason: DismissReason) => void): void;
}

export type DismissReason = "click" | "manual" | "expired" | "plugin-stopped";

export interface CourierSpriteLayout {
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly frames: number;
  readonly durationMs: number;
}

export interface QueuedDelivery {
  pluginId: string;
  key: string;
  courier: { pluginId: string; assetName: string; layout: CourierSpriteLayout; version: string };
  title: string;
  detail: string;
  expiresAt: number;
  addedAt: number;
  displayKey: string;
  generationId: string;
}

export interface SpriteStateDefinition {
  readonly row: number;
  readonly frames: number;
  readonly durationMs: number;
  readonly iterations?: number | "infinite";
}

export interface AirmailQueueManagerOptions {
  now(): number;
  getActiveDisplays(): { bounds: { x: number; y: number; width: number; height: number }; id?: number }[];
  getCursorDisplayKey(): string;
  getDisplayKey(bounds: { x: number; y: number; width: number; height: number }): string;
  createOrUpdateWindow(displayKey: string, activeItem: QueuedDelivery): void;
  destroyWindow(displayKey: string): void;
  logger?: DeliveryLogger;
}

export function findNearestDisplay(
  removedBounds: { x: number; y: number; width: number; height: number },
  surviving: readonly { bounds: { x: number; y: number; width: number; height: number } }[],
): { bounds: { x: number; y: number; width: number; height: number } } {
  let closest = surviving[0];
  let minDistance = Infinity;
  const rcX = removedBounds.x + removedBounds.width / 2;
  const rcY = removedBounds.y + removedBounds.height / 2;
  for (const s of surviving) {
    const scX = s.bounds.x + s.bounds.width / 2;
    const scY = s.bounds.y + s.bounds.height / 2;
    const dist = Math.hypot(rcX - scX, rcY - scY);
    if (dist < minDistance) {
      minDistance = dist;
      closest = s;
    }
  }
  return closest;
}

export function getDisplayBoundsFromKey(displayKey: string): { x: number; y: number; width: number; height: number } {
  return parseDisplayKeyBounds(displayKey);
}

export function parseDisplayKeyBounds(displayKey: string): { x: number; y: number; width: number; height: number } {
  const match = displayKey.match(/^(-?\d+),(-?\d+),(\d+)x(\d+)$/);
  if (match) {
    return {
      x: parseInt(match[1], 10),
      y: parseInt(match[2], 10),
      width: parseInt(match[3], 10),
      height: parseInt(match[4], 10),
    };
  }
  return { x: 0, y: 0, width: 1920, height: 1080 };
}

/** Pure multi-display priority/rate-limited queue for plugin airmail deliveries. */
export class AirmailQueueManager {
  public queues = new Map<string, QueuedDelivery[]>();
  public rateLimits = new Map<string, number[]>();
  public dismissCallbacks = new Map<string, (reason: DismissReason) => void>();

  constructor(private options: AirmailQueueManagerOptions) {}

  private log(): DeliveryLogger {
    return this.options.logger ?? noopDeliveryLogger;
  }

  public register(pluginId: string, descriptor: DeliveryDescriptor, courier: QueuedDelivery["courier"]): void {
    const now = this.options.now();

    // 1. Validate key characters [A-Za-z0-9._:-] (1–96)
    if (!descriptor.key || descriptor.key.length > 96 || !/^[A-Za-z0-9._:-]+$/.test(descriptor.key)) {
      this.log().warn("ui", "delivery registration rejected: invalid key format or length", { pluginId, key: descriptor.key });
      throw new Error(`Invalid delivery key: ${descriptor.key}`);
    }

    // 3. Title length check (1-160)
    if (!descriptor.title || descriptor.title.length < 1 || descriptor.title.length > 160) {
      this.log().warn("ui", "delivery registration rejected: title length boundaries violated", { pluginId, key: descriptor.key });
      throw new Error("Invalid title length. Expected 1-160 characters.");
    }

    // 4. Detail length check (0-200)
    if (descriptor.detail === undefined || descriptor.detail.length > 200) {
      this.log().warn("ui", "delivery registration rejected: detail length boundaries violated", { pluginId, key: descriptor.key });
      throw new Error("Invalid detail length. Expected 0-200 characters.");
    }

    // 5. Expiry validation (expiresAt <= now or > now + 7 days)
    if (!Number.isFinite(descriptor.expiresAt) || descriptor.expiresAt <= now || descriptor.expiresAt > now + 7 * 24 * 60 * 60 * 1000) {
      this.log().warn("ui", "delivery registration rejected: invalid expiresAt window", { pluginId, key: descriptor.key, expiresAt: descriptor.expiresAt });
      throw new Error("Invalid expiresAt time. Must be in the future, up to 7 days ahead.");
    }

    // 6. Rate limiting (max 9 requests per minute, 10th blocks)
    let history = this.rateLimits.get(pluginId) || [];
    history = history.filter((t) => t > now - 60000);
    if (history.length >= 9) {
      this.log().warn("ui", "delivery registration rejected: rate limit exceeded (9/min)", { pluginId, key: descriptor.key });
      throw new Error(`Rate limit exceeded for plugin: ${pluginId}. Max 9 requests per minute.`);
    }
    history.push(now);
    this.rateLimits.set(pluginId, history);

    // 7. Check if deduplication is needed
    let existingEntry: QueuedDelivery | null = null;
    let existingDisplayKey: string | null = null;
    for (const [dk, queue] of this.queues.entries()) {
      const idx = queue.findIndex((item) => item.pluginId === pluginId && item.key === descriptor.key);
      if (idx !== -1) {
        existingEntry = queue[idx];
        existingDisplayKey = dk;
        break;
      }
    }

    const targetDisplayKey = this.options.getCursorDisplayKey();

    if (existingEntry && existingDisplayKey) {
      // Deduplicate: replace descriptor in-place on its current display screen
      this.log().debug("ui", "delivery registration info: updating duplicate item in place", { pluginId, key: descriptor.key });
      const index = this.queues.get(existingDisplayKey)!.findIndex((item) => item.pluginId === pluginId && item.key === descriptor.key);
      if (index !== -1) {
        const item = this.queues.get(existingDisplayKey)![index];
        const updatedItem: QueuedDelivery = {
          ...item,
          courier,
          title: descriptor.title,
          detail: descriptor.detail,
          expiresAt: descriptor.expiresAt,
          addedAt: now,
        };
        this.queues.get(existingDisplayKey)![index] = updatedItem;

        // If it is active, notify rendering window immediately
        if (index === 0) {
          this.options.createOrUpdateWindow(existingDisplayKey, updatedItem);
        }
      }
      return;
    }

    // Checking global limit (8 entries per plugin max across all display screens)
    let globalPluginCount = 0;
    for (const queue of this.queues.values()) {
      globalPluginCount += queue.filter((item) => item.pluginId === pluginId).length;
    }
    if (globalPluginCount >= 8) {
      this.log().warn("ui", "delivery registration rejected: global capacity limit reached (8/plugin)", { pluginId, key: descriptor.key });
      throw new Error(`Plugin ${pluginId} queue capacity limit (8) reached.`);
    }

    // Checking local display limit (16 entries max per display screen)
    const displayQueue = this.queues.get(targetDisplayKey) || [];
    if (displayQueue.length >= 16) {
      this.log().warn("ui", "delivery registration rejected: display capacity limit reached (16/display)", { pluginId, key: descriptor.key, displayKey: targetDisplayKey });
      throw new Error(`Display ${targetDisplayKey} queue capacity limit (16) reached.`);
    }

    const newDelivery: QueuedDelivery = {
      pluginId,
      key: descriptor.key,
      courier,
      title: descriptor.title,
      detail: descriptor.detail,
      expiresAt: descriptor.expiresAt,
      addedAt: now,
      displayKey: targetDisplayKey,
      generationId: `${pluginId}-${descriptor.key}-${now}-${Math.random()}`,
    };

    displayQueue.push(newDelivery);
    this.queues.set(targetDisplayKey, displayQueue);

    if (displayQueue.length === 1) {
      this.advanceQueue(targetDisplayKey);
    }
  }

  public registerDismissHandler(pluginId: string, key: string, handler: (reason: DismissReason) => void): void {
    this.dismissCallbacks.set(`${pluginId}:${key}`, handler);
  }

  public dismiss(pluginId: string, key: string, reason: DismissReason, skipCallbacks = false, generationId?: string): void {
    for (const [dk, queue] of this.queues.entries()) {
      const idx = queue.findIndex((item) => item.pluginId === pluginId && item.key === key);
      if (idx !== -1) {
        const item = queue[idx];
        if (generationId && item.generationId !== generationId) {
          continue; // generation mismatch, skip dismissing this successor!
        }

        queue.splice(idx, 1);
        this.finishDismissal(item, reason, skipCallbacks);

        if (idx === 0) {
          this.advanceQueue(dk);
        }

        break;
      }
    }
  }

  private finishDismissal(item: QueuedDelivery, reason: DismissReason, skipCallbacks = false): void {
    const callbackKey = `${item.pluginId}:${item.key}`;
    const callback = this.dismissCallbacks.get(callbackKey);
    this.dismissCallbacks.delete(callbackKey);
    this.log().info("ui", "delivery dismissed", { pluginId: item.pluginId, key: item.key, reason, generationId: item.generationId });
    if (callback && !skipCallbacks) {
      try {
        callback(reason);
      } catch (error) {
        this.log().error("ui", "delivery dismiss callback exception", error);
      }
    }
  }

  public teardownPlugin(pluginId: string): void {
    this.log().info("ui", "teardown plugin deliveries", { pluginId });

    // Collect all items registered by this plugin
    const toDismiss: { pluginId: string; key: string }[] = [];
    for (const queue of this.queues.values()) {
      for (const item of queue) {
        if (item.pluginId === pluginId) {
          toDismiss.push({ pluginId: item.pluginId, key: item.key });
        }
      }
    }

    // Clean them up WITHOUT invoking their callbacks (plugin host has stopped)
    for (const item of toDismiss) {
      this.dismiss(item.pluginId, item.key, "plugin-stopped", true);
    }
  }

  public cleanupExpired(): void {
    const now = this.options.now();

    for (const [dk, queue] of this.queues.entries()) {
      const expiredItems = queue.filter((item) => item.expiresAt <= now);
      if (expiredItems.length === 0) continue;

      const remainingItems = queue.filter((item) => item.expiresAt > now);
      this.queues.set(dk, remainingItems);
      if (queue[0]?.expiresAt <= now || remainingItems.length === 0) {
        this.advanceQueue(dk);
      }
      for (const item of expiredItems) this.finishDismissal(item, "expired");
    }
  }

  public handleDisplayRemoved(removedDisplayKey: string, survivingDisplays: { bounds: { x: number; y: number; width: number; height: number }; id?: number }[]): void {
    const queue = this.queues.get(removedDisplayKey);
    if (!queue || queue.length === 0) {
      this.queues.delete(removedDisplayKey);
      this.options.destroyWindow(removedDisplayKey);
      return;
    }

    if (survivingDisplays.length === 0) {
      // No display surviving, clear and close
      this.log().info("ui", "no surviving displays left; clearing deliveries", { count: queue.length });
      this.queues.delete(removedDisplayKey);
      this.options.destroyWindow(removedDisplayKey);
      for (const item of queue) this.finishDismissal(item, "expired");
      return;
    }

    // Find surviving display with bounds closest to removed display
    const removedBounds = parseDisplayKeyBounds(removedDisplayKey);
    const closestDisplay = findNearestDisplay(removedBounds, survivingDisplays);
    const closestDisplayKey = this.options.getDisplayKey(closestDisplay.bounds);

    this.log().info("ui", "migrating deliveries from removed display to nearest display", {
      from: removedDisplayKey,
      to: closestDisplayKey,
      count: queue.length,
    });

    const targetQueue = this.queues.get(closestDisplayKey) || [];
    this.queues.delete(removedDisplayKey);
    this.options.destroyWindow(removedDisplayKey);

    // Ensure display capacity limit: only copy up to what fits
    const copyLimit = Math.max(0, 16 - targetQueue.length);
    const copies = queue.slice(0, copyLimit);

    for (const item of copies) {
      item.displayKey = closestDisplayKey;
      targetQueue.push(item);
    }

    // Any items that overflowed are expired/dismissed
    const overflows = queue.slice(copyLimit);
    for (const item of overflows) this.finishDismissal(item, "expired");

    this.queues.set(closestDisplayKey, targetQueue);
    this.advanceQueue(closestDisplayKey);
  }

  private advanceQueue(displayKey: string): void {
    const queue = this.queues.get(displayKey) || [];
    if (queue.length > 0) {
      this.options.createOrUpdateWindow(displayKey, queue[0]);
    } else {
      this.options.destroyWindow(displayKey);
    }
  }
}
