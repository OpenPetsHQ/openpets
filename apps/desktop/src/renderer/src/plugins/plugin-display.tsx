import React from "react";
import { IconBell, IconCoffee, IconDroplet, IconFocus2, IconHeart, IconPuzzle, IconSparkles, IconStopwatch } from "@tabler/icons-react";

import { isPluginIconDataUrl } from "../plugin-icon.js";
import type { PluginIconName, PluginPermission, SafePluginRecord } from "./plugin-types.js";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** GitHub is a brand mark, so it is drawn here rather than taken from the icon set. */
function GithubMark() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 19c-4.3 1.4-4.3-2.5-6-3" />
      <path d="M15 21v-3.5c0-1 .1-1.4-.5-2c2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2a4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6c-.6.6-.6 1.2-.5 2V21" />
    </svg>
  );
}

function PluginGlyph({ icon }: { readonly icon: PluginIconName }) {
  switch (icon) {
    case "bell":
      return <IconBell aria-hidden="true" />;
    case "timer":
      return <IconStopwatch aria-hidden="true" />;
    case "github":
      return <GithubMark />;
    case "heart":
      return <IconHeart aria-hidden="true" />;
    case "sparkles":
      return <IconSparkles aria-hidden="true" />;
    case "coffee":
      return <IconCoffee aria-hidden="true" />;
    case "focus":
      return <IconFocus2 aria-hidden="true" />;
    case "droplet":
      return <IconDroplet aria-hidden="true" />;
    default:
      return <IconPuzzle aria-hidden="true" />;
  }
}

/** The plugin's own icon when it ships one, otherwise its declared glyph, on a tile. */
export function PluginIconTile({ plugin, size = "row" }: {
  readonly plugin: SafePluginRecord;
  readonly size?: "row" | "large";
}) {
  const iconDataUrl = isPluginIconDataUrl(plugin.iconDataUrl) ? plugin.iconDataUrl : undefined;
  return (
    <span className={`cc-plugin-icon ${size === "large" ? "large" : ""}`} aria-hidden="true">
      {iconDataUrl ? (
        <img src={iconDataUrl} alt="" draggable={false} />
      ) : (
        <PluginGlyph icon={plugin.icon ?? "plugin"} />
      )}
    </span>
  );
}

export function pluginName(plugin: SafePluginRecord): string {
  return plugin.name || plugin.id;
}

export function pluginDescription(plugin: SafePluginRecord, t: Translate): string {
  return plugin.description || t("plugins.description.installedReady");
}

export type PluginHealth = "broken" | "catalogDisabled" | "on" | "off";

export function pluginHealth(plugin: SafePluginRecord): PluginHealth {
  if (plugin.brokenReason) return "broken";
  if (plugin.catalogDisabled) return "catalogDisabled";
  return plugin.enabled ? "on" : "off";
}

/** A plugin can be switched on or off unless it failed to load or the catalog turned it off. */
export function pluginCanToggle(plugin: SafePluginRecord): boolean {
  return !plugin.brokenReason && !plugin.catalogDisabled;
}

export const sensitivePermissions: ReadonlySet<PluginPermission> = new Set<PluginPermission>([
  "voice:listen",
  "clipboard",
  "pet:speak:dynamic",
  "network:local",
  "network:write",
]);

export function permissionLabel(permission: PluginPermission, t: Translate): string {
  return t(`plugins.permission.${permission}`);
}
