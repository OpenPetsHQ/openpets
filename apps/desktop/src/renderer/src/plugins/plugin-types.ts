/**
 * Renderer-side shapes of the plugin service snapshot and the Control Center
 * plugin bridge. The main process owns the data; these types describe what
 * crosses `window.openPetsControlCenter`.
 */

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
export type PluginConfig = Record<string, unknown>;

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

export type PluginCommandForm = {
  fields: PluginCommandFormField[];
  submitLabel?: string;
};

export type PluginCommand = {
  id: string;
  title: string;
  description?: string;
  form?: PluginCommandForm;
};

export type PluginCategory = "Companion" | "Wellness" | "Focus" | "Developer" | "Advanced";

export type PluginStatus = {
  text: string;
  tone?: "info" | "success" | "warning" | "error";
};

export type PluginOverviewTone = "neutral" | "info" | "success" | "warning" | "danger";
export type PluginOverviewBarTone = "accent" | "blue" | "green" | "amber" | "pink" | "red" | "slate";
export type PluginOverviewActionStyle = "default" | "primary" | "danger";

export type PluginOverviewAction =
  | {
      readonly id: string;
      readonly label: string;
      readonly style?: PluginOverviewActionStyle;
      readonly disabled?: boolean;
    }
  | {
      readonly commandId: string;
      readonly label: string;
      readonly style?: PluginOverviewActionStyle;
      readonly disabled?: boolean;
    };

export type PluginOverviewMetricItem = {
  readonly label: string;
  readonly value: string;
  readonly hint?: string;
  readonly tone?: PluginOverviewTone;
};

export type PluginOverviewProgressItem = {
  readonly label: string;
  readonly value: number;
  readonly max: number;
  readonly displayValue?: string;
  readonly hint?: string;
  readonly tone?: PluginOverviewBarTone;
};

export type PluginOverviewBarItem = {
  readonly label: string;
  readonly value: number;
  readonly displayValue?: string;
  readonly tone?: PluginOverviewBarTone;
  readonly highlight?: boolean;
};

export type PluginOverviewListItem = {
  readonly id?: string;
  readonly title: string;
  readonly detail?: string;
  readonly badge?: string;
  readonly tone?: PluginOverviewTone;
  readonly actions?: readonly PluginOverviewAction[];
};

export type PluginOverviewBlock =
  | {
      readonly type: "notice";
      readonly tone?: PluginOverviewTone;
      readonly title?: string;
      readonly text: string;
      readonly actions?: readonly PluginOverviewAction[];
    }
  | {
      readonly type: "actions";
      readonly title?: string;
      readonly items: readonly PluginOverviewAction[];
    }
  | {
      readonly type: "metrics";
      readonly title?: string;
      readonly items: readonly PluginOverviewMetricItem[];
    }
  | {
      readonly type: "progress";
      readonly title?: string;
      readonly items: readonly PluginOverviewProgressItem[];
    }
  | {
      readonly type: "bars";
      readonly title?: string;
      readonly subtitle?: string;
      readonly unit?: string;
      readonly goal?: number;
      readonly items: readonly PluginOverviewBarItem[];
    }
  | {
      readonly type: "list";
      readonly title?: string;
      readonly emptyText?: string;
      readonly items: readonly PluginOverviewListItem[];
    };

export type PluginOverview = {
  readonly summary?: string;
  readonly updatedAt: number;
  readonly blocks: readonly PluginOverviewBlock[];
};

export type PluginOverviewActionResult =
  | { readonly ok: true; readonly overview: PluginOverview | null; readonly snapshot: PluginServiceSnapshot }
  | { readonly ok: false; readonly error: string; readonly overview: PluginOverview | null; readonly snapshot: PluginServiceSnapshot };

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

export type SafePluginRecord = {
  id: string;
  name?: string;
  description?: string;
  version: string;
  icon?: PluginIconName;
  iconDataUrl?: string;
  source: "catalog" | "local" | "team";
  sourcePath?: string;
  localOverride?: true;
  lastReloadError?: string;
  bundled?: boolean;
  category?: PluginCategory;
  enabled: boolean;
  brokenReason?: string;
  approvedPermissions: PluginPermission[];
  approvedAuthScopes?: string[];
  runtime?: "declarative" | "javascript";
  sdkVersion?: string;
  catalogDisabled?: boolean;
  catalogDeprecated?: boolean;
  catalogStatusReason?: string;
  update?: {
    availableVersion?: string;
    checkedAt?: string;
    catalogUrl?: string;
    pendingApproval?: {
      version: string;
      addedPermissions: PluginPermission[];
      addedNetworkHosts: string[];
      addedAuthScopes?: string[];
      detectedAt?: string;
    };
  };
  configSchema?: PluginConfigSchema;
  effectiveConfig?: PluginConfig;
  configErrors?: PluginConfigError[];
  spritePreviews?: Record<string, PluginSpritePreview>;
  commands?: PluginCommand[];
  status?: PluginStatus;
  readme?: string;
};

export type PluginServiceSnapshot = { plugins: SafePluginRecord[] };

export type PluginServiceResult =
  | { ok: true; cancelled?: true; pluginId?: string; snapshot: PluginServiceSnapshot }
  | { ok: false; error: string; snapshot: PluginServiceSnapshot };

export type PluginConfigSoundPickResult =
  | { ok: true; sound: { kind: "user-sound"; id: string; name?: string }; snapshot: PluginServiceSnapshot }
  | { ok: false; error: string; snapshot: PluginServiceSnapshot };

export type PluginLogEntry = {
  seq: number;
  timestamp: number;
  level: "debug" | "info" | "warn" | "error";
  source: "sdk" | "console" | "runtime";
  message: string;
};

export type PluginInspectorState = {
  schedules: Array<{ id: string; type: string; nextRunMs: number }>;
  commands: PluginCommand[];
  assistantCapabilities?: Array<{ id: string; label?: string; description: string }>;
  menuItems: Array<{ id: string; title: string }>;
  status?: PluginStatus;
  activeBubbles: number;
  activePanels: number;
  eventSubscriptions: number;
  lastError?: string;
  quotaCounters: Record<string, number>;
  logs: PluginLogEntry[];
};
