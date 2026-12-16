import type {
  KnownPluginRuntime,
  PluginAuthDeclaration,
  PluginAuthProviderConfig,
  PluginIcon,
  PluginOauthProvider,
  PluginPermission,
  PluginRuntime,
} from "./plugin-contract-types.js";

export type {
  KnownPluginRuntime,
  PluginAuthDeclaration,
  PluginAuthProviderConfig,
  PluginIcon,
  PluginOauthProvider,
  PluginPermission,
  PluginRuntime,
} from "./plugin-contract-types.js";

export const OPENPETS_PLUGIN_MANIFEST_FILENAME = "openpets.plugin.json";
export const openPetsPluginManifestFilename = OPENPETS_PLUGIN_MANIFEST_FILENAME;

export type PluginJavascriptPermission = Exclude<PluginPermission, "timer">;
/** Permissions flagged sensitive in the UI (louder consent, global toggles). */
export const sensitivePluginPermissions: ReadonlySet<PluginPermission> = new Set(["voice:listen", "clipboard", "pet:speak:dynamic", "network:local", "network:write"]);
export type PluginConfigFieldType = "text" | "textarea" | "number" | "boolean" | "select" | "time" | "date" | "multiSelect" | "list" | "secret" | "sound";

/** Asset kinds a v3 plugin can declare and bundle. */
export type PluginAssetKind = "icons" | "images" | "svgs" | "sprites" | "sounds";
/** Manifest `assets` block: per-kind maps of asset name -> relative file path. */
export type PluginSpriteAsset = { path: string; frameWidth: number; frameHeight: number; frames: number; durationMs: number };
export type PluginAssetsDeclaration = Partial<Omit<Record<PluginAssetKind, Record<string, string>>, "sprites">> & { sprites?: Record<string, PluginSpriteAsset> };

export type PluginConfigField = {
  type: PluginConfigFieldType;
  label?: string;
  description?: string;
  default?: string | number | boolean | string[] | Array<Record<string, unknown>>;
  options?: Array<{ label: string; value: string; previewSprite?: string }>;
  presentation?: "sprite-grid";
  min?: number;
  max?: number;
  step?: number;
  maxLength?: number;
  maxItems?: number;
  itemSchema?: Record<string, PluginConfigField>;
};

export type PluginStringConfigRef = { config: string };
export type PluginAction = { type: "pet.speak"; message: string | PluginStringConfigRef } | { type: "pet.react"; reaction: string | PluginStringConfigRef };
export type PluginTimerEveryMinutes = number | { config: string };
export type PluginTrigger = { on: "timer"; everyMinutes: PluginTimerEveryMinutes; actions: PluginAction[] };

export type OpenPetsDeclarativePluginManifest = {
  manifestVersion: 1;
  id: string;
  name: string;
  description?: string;
  version: string;
  runtime: PluginRuntime;
  icon?: PluginIcon;
  permissions: PluginPermission[];
  configSchema?: Record<string, PluginConfigField>;
  triggers: PluginTrigger[];
};

export type OpenPetsJavascriptPluginManifest = {
  manifestVersion: 2 | 3;
  id: string;
  name: string;
  description?: string;
  version: string;
  runtime: "javascript";
  sdkVersion: string;
  /** Optional inclusive OpenPets application-version bounds (v3 only). */
  minOpenPetsVersion?: string;
  maxOpenPetsVersion?: string;
  entry: string;
  icon?: PluginIcon;
  /** v3 only: declared key in assets.icons used as the plugin's card/menu icon. */
  cardIcon?: string;
  permissions: PluginJavascriptPermission[];
  network?: { hosts: string[] };
  /** v3 only: declared OAuth providers and scopes requested through `ctx.auth.oauth`. */
  auth?: PluginAuthDeclaration;
  configSchema?: Record<string, PluginConfigField>;
  /** v3 only: bundled asset declarations (name -> relative path). */
  assets?: PluginAssetsDeclaration;
  /** v3 only: sandboxed panel pages (name -> relative .html path). */
  panels?: Record<string, string>;
};

export type OpenPetsPluginManifest = OpenPetsDeclarativePluginManifest | OpenPetsJavascriptPluginManifest;

export type PluginManifestValidationError = {
  path: string;
  code: string;
  message: string;
};

export type PluginManifestValidationResult =
  | { ok: true; manifest: OpenPetsPluginManifest; errors: [] }
  | { ok: false; errors: PluginManifestValidationError[] };

export const pluginV3Permissions = [
  "pet:interact",
  "pet:pin",
  "pet:animate",
  "pet:speak:dynamic",
  "pet:drop",
  "pets:read",
  "pets:manage",
  "audio",
  "events",
  "ui:toast",
  "ui:panel",
  "ui:delivery",
  "ui:session",
  "notify",
  "bus",
  "ai",
  "secrets",
  "voice:speak",
  "voice:listen",
  "auth",
  "files",
  "system:openExternal",
  "system:metrics",
  "clipboard",
  "network:write",
  "network:local",
] as const satisfies readonly PluginPermission[];
export const pluginPermissions = ["pet:speak", "pet:reaction", "pet:move", "timer", "schedule", "storage", "status", "commands", "network", ...pluginV3Permissions] as const satisfies readonly PluginPermission[];
export const javascriptPluginPermissionsV2 = ["pet:speak", "pet:reaction", "pet:move", "schedule", "storage", "status", "commands", "network"] as const satisfies readonly PluginJavascriptPermission[];
export const javascriptPluginPermissionsV3 = [...javascriptPluginPermissionsV2, ...pluginV3Permissions] as const satisfies readonly PluginJavascriptPermission[];
export const pluginPermissionSet: ReadonlySet<string> = new Set(pluginPermissions);

/** Per-file size caps enforced when asset files are published/installed. */
export const pluginSvgIconMaxBytes = 64 * 1024;
export const pluginAssetMaxBytes: Record<PluginAssetKind, number> = {
  icons: 256 * 1024,
  images: 1024 * 1024,
  svgs: 256 * 1024,
  sprites: 5 * 1024 * 1024,
  sounds: 1024 * 1024,
};
export const pluginPanelMaxBytes = 1024 * 1024;

export const pluginOauthProviders = ["google", "spotify"] as const satisfies readonly PluginOauthProvider[];
export const maxPluginOauthScopesPerProvider = 32;
export const maxPluginOauthScopeLength = 256;

/**
 * Built-in minimal OAuth scopes kept only for already-published manifests that
 * request `auth` without declaring an explicit `auth` block. Manifests that
 * declare `auth` are restricted strictly to their declared and approved scopes.
 */
export const legacyDefaultOauthScopes: Readonly<Record<PluginOauthProvider, readonly string[]>> = {
  google: ["https://www.googleapis.com/auth/calendar.events.readonly"],
  spotify: [
    "user-read-playback-state",
    "user-modify-playback-state",
    "user-read-currently-playing",
  ],
};
