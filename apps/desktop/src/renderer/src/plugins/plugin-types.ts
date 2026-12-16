/**
 * Renderer-side shapes of the plugin service snapshot and the Control Center
 * plugin bridge. The main process owns the data; these types describe what
 * crosses `window.openPetsControlCenter`.
 */

import type {
  ControlCenterPluginConfig,
  ControlCenterPluginInspectorState,
  ControlCenterPluginLogEntry,
  ControlCenterPluginOverviewActionResult,
  ControlCenterPluginServiceResult,
  ControlCenterPluginSnapshot,
  ControlCenterPluginSoundPickResult,
  ControlCenterSafePluginRecord,
} from "../../../ipc/control-center-ipc-contract.js";

export type PluginPermission =
  | "pet:speak" | "pet:reaction" | "pet:move" | "timer" | "schedule" | "storage" | "status" | "commands" | "network"
  | "pet:interact" | "pet:pin" | "pet:animate" | "pet:speak:dynamic" | "pet:drop" | "pets:read" | "pets:manage"
  | "audio" | "events" | "ui:toast" | "ui:panel" | "ui:delivery" | "ui:session" | "notify" | "bus" | "ai" | "secrets" | "voice:speak" | "voice:listen"
  | "auth" | "files" | "system:openExternal" | "system:metrics" | "clipboard" | "network:write" | "network:local";

export type PluginIconName = "plugin" | "bell" | "timer" | "github" | "heart" | "sparkles" | "coffee" | "focus" | "droplet";

export type PluginConfigFieldType =
  | "text" | "textarea" | "number" | "boolean" | "select" | "time" | "date" | "multiSelect" | "list" | "secret" | "sound";

export type PluginConfigOption = {
  label: string;
  value: string;
  previewSprite?: string;
};

export type PluginConfigField = {
  type: PluginConfigFieldType;
  label?: string;
  description?: string;
  default?: string | number | boolean | string[] | Array<Record<string, unknown>>;
  options?: PluginConfigOption[];
  presentation?: "sprite-grid" | string;
  min?: number;
  max?: number;
  step?: number;
  maxLength?: number;
  maxItems?: number;
  itemSchema?: Record<string, PluginConfigField>;
};

export type PluginConfigSchema = Record<string, PluginConfigField>;
export type PluginConfig = ControlCenterPluginConfig;

import type {
  PluginCommand,
  PluginCommandForm,
  PluginCommandFormField,
  PluginStatus,
} from "../../../plugins/plugin-sdk-types.js";
import type {
  PluginOverview,
  PluginOverviewAction,
  PluginOverviewActionStyle,
  PluginOverviewBarItem,
  PluginOverviewBarTone,
  PluginOverviewBlock,
  PluginOverviewListItem,
  PluginOverviewMetricItem,
  PluginOverviewProgressItem,
  PluginOverviewTone,
} from "../../../plugins/plugin-sdk-overview.js";

export type {
  PluginCommand,
  PluginCommandForm,
  PluginCommandFormField,
  PluginStatus,
  PluginOverview,
  PluginOverviewAction,
  PluginOverviewActionStyle,
  PluginOverviewBarItem,
  PluginOverviewBarTone,
  PluginOverviewBlock,
  PluginOverviewListItem,
  PluginOverviewMetricItem,
  PluginOverviewProgressItem,
  PluginOverviewTone,
};

export type PluginOverviewActionResult = ControlCenterPluginOverviewActionResult;

export type PluginConfigError = {
  path?: string;
  code?: string;
  message?: string;
};

export type PluginSpritePreview = {
  url: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
  durationMs: number;
};

export type SafePluginRecord = ControlCenterSafePluginRecord;
export type PluginServiceSnapshot = ControlCenterPluginSnapshot;
export type PluginServiceResult = ControlCenterPluginServiceResult;
export type PluginConfigSoundPickResult = ControlCenterPluginSoundPickResult;
export type PluginLogEntry = ControlCenterPluginLogEntry;
export type PluginInspectorState = ControlCenterPluginInspectorState;
