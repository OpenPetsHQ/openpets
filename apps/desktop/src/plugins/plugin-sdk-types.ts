import type { MotionOwner } from "../pets/pet-motion-engine.js";
import type { PresentationOwnerToken } from "../pets/companion-presentation.js";
import type {
  PluginSessionDescriptor,
  PluginSessionEvent,
  PluginSessionUpdate,
  SessionStopReason as PluginSessionStopReason,
} from "../shared/plugin-session-descriptor.js";
import type { PluginPresentationProvider } from "./plugin-sdk-companion.js";
import type { PluginStorageStore } from "./plugin-storage-store.js";

// ---------------------------------------------------------------------------
// Public bridge types
// ---------------------------------------------------------------------------

export const pluginNamedHostSounds = new Set(["chime", "pop", "nom", "alert", "level-up", "tick", "success", "error"]);

export type PluginCommandFormField = {
  id: string;
  type: "text" | "textarea" | "number" | "boolean" | "select" | "multiSelect" | "time" | "date" | "list";
  label: string;
  default?: string | number | boolean | string[];
  options?: Array<{ label: string; value: string }>;
  min?: number;
  max?: number;
  maxLength?: number;
  required?: boolean;
};
export type PluginCommandForm = { fields: readonly PluginCommandFormField[]; submitLabel?: string };
export type PluginIconAssetRef = { kind: "icon"; name: string };
export type PluginCommandIcon = string | PluginIconAssetRef;
export type PluginCommand = { id: string; title: string; description?: string; form?: PluginCommandForm; placement?: "top" | "submenu"; priority?: number; featured?: boolean; icon?: PluginCommandIcon; timeoutMs?: number };
export type PluginMenuItem = { id: string; title: string; enabled?: boolean; checked?: boolean };
export type PluginStatus = { text: string; tone?: "info" | "success" | "warning" | "error" };
export type PluginRuntimePublicState = { commands: readonly PluginCommand[]; status?: PluginStatus; menuItems?: readonly PluginMenuItem[] };
export type PluginLogLevel = "debug" | "info" | "warn" | "error";
export type PluginRuntimeLogger = (level: PluginLogLevel, message: string, fields?: Record<string, unknown>) => void;
export type { PluginStorageStore };

// ---------------------------------------------------------------------------
// Validated bubble descriptors (the host renders these; plugins only describe)
// ---------------------------------------------------------------------------

export type PluginBubbleAction = { id: string; label: string; style: "default" | "primary" | "danger"; iconName?: string; dismissesBubble: boolean };
export type PluginBubbleInput = { id: string; type: "text" | "number" | "select"; placeholder?: string; default?: string | number; options?: Array<{ value: string; label: string }>; submitLabel?: string };
export type PluginBubbleIndicator = {
  label?: string;
  tone?: "info" | "success" | "warning" | "error";
  iconName?: string;
  iconSvgPath?: string;
  imagePath?: string;
  color?: string;
  background?: string;
  borderColor?: string;
};
export type PluginBubbleHudItem = {
  iconName?: string;
  svgPath?: string;
  imagePath?: string;
  value: number;
  label?: string;
  tone?: "amber" | "blue" | "green" | "pink" | "slate" | "red";
};
export type PluginBubbleHud = {
  items: PluginBubbleHudItem[];
};
export type PluginBubbleDescriptor = {
  hud?: PluginBubbleHud;
  text?: string;
  /** Pre-sanitized HTML rendered from limited markdown (everything escaped first). */
  markdownHtml?: string;
  iconName?: string;
  /** Absolute path to an install-time sanitized bundled SVG. */
  svgPath?: string;
  /** Absolute path to a bundled raster image. */
  imagePath?: string;
  tone?: "info" | "success" | "warning" | "error";
  accent?: string;
  dynamic?: boolean;
  durationMs?: number;
  sticky?: boolean;
  pin?: boolean;
  dismissOn?: Array<"timeout" | "click" | "petClick" | "action" | "outsideClick">;
  priority: "low" | "normal" | "high" | "urgent";
  indicator?: PluginBubbleIndicator;
  actions?: PluginBubbleAction[];
  input?: PluginBubbleInput;
};
export type PluginBubbleDismissReason = "timeout" | "click" | "replaced" | "manual" | "unpinned";
export type PluginBubbleCallbacks = {
  onAction(actionId: string): void;
  onSubmit(values: Record<string, string | number>): void;
  onDismiss(reason: PluginBubbleDismissReason): void;
};
export interface PluginBubbleHostHandle {
  readonly id: string;
  update(patch: PluginBubbleDescriptor): Promise<void>;
  dismiss(): Promise<void>;
  pin(): Promise<void>;
  unpin(): Promise<void>;
}

// ---------------------------------------------------------------------------
// Host capabilities — injected by the Electron layer, defaulted for tests
// ---------------------------------------------------------------------------

export type PluginPetState = { position: { x: number; y: number }; bounds: { x: number; y: number; width: number; height: number }; visible: boolean; dragging: boolean };
export type PluginPickedFileHost = { fileId: string; name: string; sizeBytes: number };
export type PluginAiRequest = { system?: string; messages: Array<{ role: "user" | "assistant"; content: string }>; maxTokens?: number; temperature?: number; tools?: Array<{ name: string; description?: string; inputSchema: Record<string, unknown> }> };
export type PluginAiResult = { text: string; toolCalls?: Array<{ name: string; input: Record<string, unknown> }> };
export type PluginOauthTokens = { accessToken: string; refreshToken?: string; expiresAt?: number };
export interface PluginPanelHostHandle { readonly id: string; show(): Promise<void>; hide(): Promise<void>; postMessage(msg: unknown): Promise<void>; close(): Promise<void> }

/** Host handle for the practice session overlay (§7.4). */
export interface PluginSessionHostHandle {
  update(patch: PluginSessionUpdate): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<void>;
  close(): Promise<void>;
}
export type PluginDeliveryDescriptor = { key: string; courier: { kind: "sprite"; name: string }; title: string; detail: string; expiresAt: number };
export type PluginDeliveryDismissReason = "click" | "manual" | "expired" | "plugin-stopped";
export interface PluginDeliveryHostHandle { dismiss(): void; onDismiss(handler: (reason: PluginDeliveryDismissReason) => void): void }

export interface PluginHostCapabilities {
  presentations?: PluginPresentationProvider;
  bubbles: {
    show(opts: { petId: string; pluginId: string; bubble: PluginBubbleDescriptor; callbacks: PluginBubbleCallbacks }): Promise<PluginBubbleHostHandle>;
  };
  audio: {
    play(owner: PresentationOwnerToken, spec: { kind: "named"; name: string } | { kind: "file"; path: string } | { kind: "user-sound"; pluginId: string; id: string }, volume: number): Promise<void>;
    importUserSound(pluginId: string, fileId: string, opts?: { name?: string }): Promise<{ kind: "user-sound"; id: string; name?: string }>;
    importUserSoundFromPath?(pluginId: string, path: string, opts?: { name?: string }): Promise<{ kind: "user-sound"; id: string; name?: string }>;
    forgetUserSound(pluginId: string, ref: { kind: "user-sound"; id: string }): Promise<void>;
    stop(owner: PresentationOwnerToken): void | Promise<void>;
    stopOwner(owner: PresentationOwnerToken): void | Promise<void>;
  };
  events: {
    subscribe(event: string, handler: (payload: Record<string, unknown>) => void): () => void;
  };
  pets: {
    show(petHandleId: string): Promise<void>;
    hide(petHandleId: string): Promise<void>;
    setScale(petHandleId: string, scale: number): Promise<void>;
    cancelMove(petHandleId: string, owner: MotionOwner): void | Promise<void>;
    clearMovementOwner(owner: MotionOwner): void;
    moveBy(petHandleId: string, opts: { x: number; y: number; durationMs?: number }, owner: MotionOwner): Promise<void>;
    wander(petHandleId: string, opts: { distance?: number; durationMs?: number }, owner: MotionOwner): Promise<void>;
    moveToHome(petHandleId: string, owner: MotionOwner): Promise<void>;
    moveTo(petHandleId: string, point: { x: number; y: number }, opts: { durationMs?: number; easing?: string }, owner: MotionOwner): Promise<void>;
    setAutomaticMovement(petHandleId: string, owner: MotionOwner, active: boolean): Promise<void>;
    followCursor(petHandleId: string, opts: { enabled: boolean; lag?: number }, owner: MotionOwner): Promise<void>;
    physics(petHandleId: string, opts: { gravity?: boolean; bounce?: number; climbEdges?: boolean }, owner: MotionOwner): Promise<void>;
    getState(petHandleId: string): Promise<PluginPetState>;
    onTick(petHandleId: string, handler: (dtMs: number) => void): () => void;
  };
  toast(spec: { text: string; tone?: "info" | "success" | "warning" | "error"; durationMs?: number }): Promise<void>;
  notify(spec: { title: string; body?: string; sound?: boolean }): Promise<void>;
  panels: {
    open(opts: { pluginId: string; installPath: string; panelPath: string; title?: string; width?: number; height?: number; onMessage: (msg: unknown) => void; onClosed: () => void }): Promise<PluginPanelHostHandle>;
  };
  delivery: {
    register(pluginId: string, descriptor: PluginDeliveryDescriptor): Promise<PluginDeliveryHostHandle>;
    teardown(pluginId: string): void;
  };
  session: {
    open(opts: { pluginId: string; descriptor: PluginSessionDescriptor; callbacks: { onEvent: (event: PluginSessionEvent) => void; onClosed?: (reason: PluginSessionStopReason) => void }; mediaHosts?: ReadonlySet<string> }): Promise<PluginSessionHostHandle>;
  };
  secrets: {
    get(pluginId: string, key: string): Promise<string | undefined>;
    set(pluginId: string, key: string, value: string): Promise<void>;
    delete(pluginId: string, key: string): Promise<void>;
    has(pluginId: string, key: string): Promise<boolean>;
  };
  ai: {
    available(): Promise<boolean>;
    complete(req: PluginAiRequest): Promise<PluginAiResult>;
    stream(req: PluginAiRequest, onToken: (chunk: string) => void): Promise<{ text: string }>;
  };
  voice: {
    speak(owner: PresentationOwnerToken, text: string, opts: { voice?: string; rate?: number }): Promise<void>;
    listen(opts: { timeoutMs?: number; pluginId?: string }): Promise<{ text: string }>;
  };
  auth: {
    oauth(pluginId: string, config: { provider: "google" | "spotify"; clientId: string; clientSecret?: string; scopes: string[] }): Promise<PluginOauthTokens>;
    refresh(pluginId: string, provider: string, allowedScopes?: ReadonlySet<string>): Promise<{ accessToken: string; expiresAt?: number }>;
    signOut(pluginId: string, provider: string): Promise<void>;
  };
  files: {
    pick(opts: { accept?: string[]; multiple?: boolean }): Promise<PluginPickedFileHost[]>;
    read(fileId: string, encoding: "text" | "bytes"): Promise<string | Uint8Array>;
    save(opts: { suggestedName: string; data: string | Uint8Array }): Promise<void>;
  };
  system: {
    info(): Promise<{ platform: "mac" | "win" | "linux"; locale: string; timezone: string; theme: "light" | "dark"; appVersion: string; online: boolean }>;
    metrics(): Promise<{
      cpuPercent: number;
      memUsedPercent: number;
      gpuPercent?: number;
      diskUsedPercent?: number;
      battery?: { percent: number; charging: boolean };
      network?: { downloadBytesPerSecond: number; uploadBytesPerSecond: number };
      extendedMetricsSampledAt?: number;
      extendedMetricsFresh?: boolean;
    }>;
    openExternal(url: string): Promise<void>;
    readClipboardText(): Promise<string>;
    writeClipboardText(text: string): Promise<void>;
  };
  settings: {
    audioAllowed(): boolean;
    dynamicSpeechAllowed(): boolean;
    voiceAllowed(): boolean;
    listenAllowed(): boolean;
    inQuietHours(): boolean;
  };
  /** Trusted host lifecycle hook; not exposed through the plugin SDK. */
  clearPlugin?(pluginId: string, isCurrentGeneration?: () => boolean): void | Promise<void>;
}
