import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";

import { app } from "electron";
import { mapAsarPathToUnpacked } from "@open-pets/claude";
import { allowedReactions } from "@open-pets/pet-format/reactions";

import {
  AgentProvisioningActivityLog,
  buildProvisioningPrompt,
  buildProvisioningSkill,
  formatBundledCliCommand,
  pet3dGuideUrl,
  pixelPetGuideUrl,
  type AgentProvisioningActivityItem,
  type AiSetupCliInfo,
} from "./agent-provisioning-core.js";
import {
  appearanceThemeOptions,
  appUpdateChannelOptions,
  bubbleDurationScaleOptions,
  bubbleScaleOptions,
  bubbleTextScaleOptions,
  bubbleThemeOptions,
  motionPlaybackSpeedOptions,
  petLivelinessOptions,
  hudScaleOptions,
  petScaleOptions,
  waitingAnimationDurationOptions,
} from "../state/app-state-core.js";
import { bubbleAccentOptions, bubbleFontOptions, bubbleStyleOptions } from "../state/bubble-look-core.js";
import { getAppStateSnapshot } from "../state/state-store.js";
import { buildExtraCommandPaths, isAppImageEnvironment } from "./agent-command-env.js";
import { SUPPORTED_LOCALES } from "../i18n/index.js";
import { petAssistantResponseLengthOptions } from "../assistant/pet-assistant-personality.js";
import { providerCatalog, providerPresets } from "../providers/provider-contract.js";

export type { AgentProvisioningActivityItem, AiSetupCliInfo, AiSetupCliMode } from "./agent-provisioning-core.js";

export interface AiSetupSnapshot {
  readonly cli: AiSetupCliInfo;
  readonly prompt: string;
  readonly activity: readonly AgentProvisioningActivityItem[];
}

export interface AgentGuideData {
  readonly appRunning: true;
  readonly appVersion: string;
  readonly platform: NodeJS.Platform;
  readonly cli: AiSetupCliInfo;
  readonly enums: {
    readonly petScale: readonly number[];
    readonly hudScale: readonly number[];
    readonly bubbleScale: readonly number[];
    readonly bubbleDurationScale: readonly number[];
    readonly motionPlaybackSpeed: readonly number[];
    readonly petLiveliness: readonly string[];
    readonly waitingAnimationDurationMs: readonly number[];
    readonly bubbleTheme: readonly string[];
    readonly bubbleTextScale: readonly number[];
    readonly bubbleStyle: readonly string[];
    readonly bubbleAccent: readonly string[];
    readonly bubbleFont: readonly string[];
    readonly appearanceTheme: readonly string[];
    readonly locale: readonly string[];
    readonly petButtonsPosition: readonly string[];
    readonly petButtonsSize: readonly string[];
    readonly appUpdateChannel: readonly string[];
    readonly personalityResponseLength: readonly string[];
    readonly reactions: readonly string[];
    readonly providerAdapters: readonly string[];
    readonly providerPresets: readonly { readonly id: string; readonly label: string; readonly adapter: string; readonly roles: readonly string[] }[];
  };
  readonly commands: readonly { readonly command: string; readonly summary: string }[];
  readonly tips: readonly string[];
}

const require = createRequire(import.meta.url);
const activityLog = new AgentProvisioningActivityLog();

export function recordAgentProvisioningActivity(entry: {
  readonly method: string;
  readonly summary: string;
  readonly ok: boolean;
  readonly error?: string;
}): AgentProvisioningActivityItem {
  return activityLog.record(entry);
}

export function listAgentProvisioningActivity(): readonly AgentProvisioningActivityItem[] {
  return activityLog.list();
}

export function clearAgentProvisioningActivity(): void {
  activityLog.clear();
}

export function subscribeAgentProvisioningActivity(
  listener: (items: readonly AgentProvisioningActivityItem[]) => void,
): () => void {
  return activityLog.subscribe(listener);
}

function getEnvWithExtraPaths(): NodeJS.ProcessEnv {
  const extra = buildExtraCommandPaths({
    platform: process.platform,
    homeDir: app.getPath("home"),
    env: process.env,
  });
  const sep = process.platform === "win32" ? ";" : ":";
  const current = process.env.PATH ?? "";
  return {
    ...process.env,
    PATH: extra.length > 0 ? `${extra.join(sep)}${current ? `${sep}${current}` : ""}` : current,
  };
}

const CLI_PROBE_CACHE_TTL_MS = 60_000;

let cachedCliInfo: {
  readonly key: string;
  readonly resolvedAt: number;
  readonly value: AiSetupCliInfo;
} | null = null;
let pendingCliProbe: {
  readonly key: string;
  readonly promise: Promise<AiSetupCliInfo>;
} | null = null;

function probeCommandOk(
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): Promise<{ readonly ok: boolean; readonly stdout: string }> {
  return new Promise((resolve) => {
    const isWindowsCmd = process.platform === "win32" && command.toLowerCase().endsWith(".cmd");
    const spawnCommand = isWindowsCmd ? "cmd.exe" : command;
    const spawnArgs = isWindowsCmd ? ["/d", "/s", "/c", command, ...args] : [...args];
    try {
      execFile(
        spawnCommand,
        spawnArgs,
        {
          env,
          encoding: "utf8",
          timeout: 2_000,
          windowsHide: true,
        },
        (error, stdout) => {
          resolve({
            ok: !error,
            stdout: typeof stdout === "string" ? stdout.trim() : "",
          });
        },
      );
    } catch {
      resolve({ ok: false, stdout: "" });
    }
  });
}

function resolveBundledCliEntryPath(): string | null {
  if (app.isPackaged && isAppImageEnvironment(process.env)) {
    return null;
  }
  try {
    const entry = require.resolve("@open-pets/cli");
    const unpacked = app.isPackaged ? mapAsarPathToUnpacked(entry) : entry;
    return existsSync(unpacked) ? unpacked : null;
  } catch {
    return null;
  }
}

async function probeProvisioningCliInfo(configuredNode: string | undefined): Promise<AiSetupCliInfo> {
  const appVersion = app.getVersion() || "5.0.0";
  const platform = process.platform;
  const env = getEnvWithExtraPaths();

  // 1. Prefer global `openpets` on PATH when it supports v5 `guide`.
  const globalProbe = await probeCommandOk(platform === "win32" ? "openpets.cmd" : "openpets", ["guide", "--help"], env);
  if (globalProbe.ok) {
    return {
      mode: "global",
      command: "openpets",
      nodeAvailable: true,
      appVersion,
      platform,
    };
  }

  // 2. Prefer bundled @open-pets/cli unpacked from desktop app (instant, offline, exact version).
  const cliEntryPath = resolveBundledCliEntryPath();
  const nodeOnPath = (await probeCommandOk("node", ["--version"], env)).ok;
  const nodeCmd = nodeOnPath
    ? "node"
    : configuredNode && (await probeCommandOk(configuredNode, ["--version"], env)).ok
      ? configuredNode
      : null;

  if (cliEntryPath && nodeCmd) {
    return {
      mode: "bundled",
      command: formatBundledCliCommand({
        nodeCommand: nodeCmd,
        cliEntryPath,
        platform,
      }),
      nodeAvailable: true,
      appVersion,
      platform,
    };
  }

  // 3. Fallback to pinned npx invocation.
  return {
    mode: "npx",
    command: `npx -y @open-pets/cli@${appVersion}`,
    nodeAvailable: Boolean(nodeCmd),
    appVersion,
    platform,
  };
}

export async function resolveProvisioningCliInfo(options: { readonly forceRefresh?: boolean } = {}): Promise<AiSetupCliInfo> {
  const configuredNode = getAppStateSnapshot().preferences.nodeCommandPath?.trim() || undefined;
  const cacheKey = `${configuredNode ?? ""}\0${process.env.PATH ?? ""}`;
  const now = Date.now();

  if (
    !options.forceRefresh
    && cachedCliInfo
    && cachedCliInfo.key === cacheKey
    && now - cachedCliInfo.resolvedAt < CLI_PROBE_CACHE_TTL_MS
  ) {
    return cachedCliInfo.value;
  }

  if (!options.forceRefresh && pendingCliProbe && pendingCliProbe.key === cacheKey) {
    return pendingCliProbe.promise;
  }

  const probePromise = probeProvisioningCliInfo(configuredNode).then((value) => {
    cachedCliInfo = {
      key: cacheKey,
      resolvedAt: Date.now(),
      value,
    };
    if (pendingCliProbe?.promise === probePromise) {
      pendingCliProbe = null;
    }
    return value;
  }).catch((error) => {
    if (pendingCliProbe?.promise === probePromise) {
      pendingCliProbe = null;
    }
    throw error;
  });

  pendingCliProbe = { key: cacheKey, promise: probePromise };
  return probePromise;
}

export async function getAiSetupSnapshot(): Promise<AiSetupSnapshot> {
  const cli = await resolveProvisioningCliInfo();
  return {
    cli,
    prompt: buildProvisioningPrompt(cli),
    activity: activityLog.list(),
  };
}

export async function getAiSetupPrompt(): Promise<{
  readonly prompt: string;
  readonly cli: AiSetupCliInfo;
}> {
  const cli = await resolveProvisioningCliInfo();
  return {
    prompt: buildProvisioningPrompt(cli),
    cli,
  };
}

export async function getAiSetupSkill(): Promise<{ readonly skillMarkdown: string; readonly cli: AiSetupCliInfo }> {
  const cli = await resolveProvisioningCliInfo();
  return {
    skillMarkdown: buildProvisioningSkill(cli),
    cli,
  };
}

export async function buildAgentGuideData(): Promise<AgentGuideData> {
  const cli = await resolveProvisioningCliInfo();
  return {
    appRunning: true,
    appVersion: cli.appVersion,
    platform: cli.platform,
    cli,
    enums: {
      petScale: petScaleOptions.map((option) => option.value),
      hudScale: hudScaleOptions.map((option) => option.value),
      bubbleScale: bubbleScaleOptions.map((option) => option.value),
      bubbleDurationScale: bubbleDurationScaleOptions.map((option) => option.value),
      motionPlaybackSpeed: motionPlaybackSpeedOptions.map((option) => option.value),
      petLiveliness: [...petLivelinessOptions],
      waitingAnimationDurationMs: waitingAnimationDurationOptions.map((option) => option.value),
      bubbleTheme: [...bubbleThemeOptions],
      bubbleTextScale: bubbleTextScaleOptions.map((option) => option.value),
      bubbleStyle: [...bubbleStyleOptions],
      bubbleAccent: [...bubbleAccentOptions],
      bubbleFont: [...bubbleFontOptions],
      appearanceTheme: [...appearanceThemeOptions],
      locale: ["system", ...SUPPORTED_LOCALES],
      petButtonsPosition: ["right", "left"],
      petButtonsSize: ["small", "medium", "large"],
      appUpdateChannel: [...appUpdateChannelOptions],
      personalityResponseLength: petAssistantResponseLengthOptions.map((option) => option.value),
      reactions: [...allowedReactions],
      providerAdapters: Object.keys(providerCatalog),
      providerPresets: providerPresets.map((preset) => ({
        id: preset.id,
        label: preset.label,
        adapter: preset.adapter,
        roles: [...providerCatalog[preset.adapter].roles],
      })),
    },
    commands: [
      { command: "guide --json", summary: "Show this live CLI reference, app version, and valid option values." },
      { command: "context --json", summary: "Full current snapshot: pets/companions, plugins, settings, quiet hours, providers." },
      { command: "diagnostics --json", summary: "Broken pets, plugin errors/logs, shortcut conflicts, updates, coding-agent doctor." },
      { command: "pet list [--json]", summary: "List installed pets & companions." },
      { command: "pet search [query] [--format all|motion|classic] [--sort recommended|downloads|hearts|newest] [--limit N] [--json]", summary: "Search Motion + Classic catalog pets." },
      { command: "pet install <pet-id> [--show] [--primary] [--json] | --from-zip <path> | --from-folder <path>", summary: "Install a catalog or local pet." },
      { command: "pet remove <pet-id> [--json]", summary: "Uninstall a non-built-in, non-team pet." },
      { command: "pet set <id> [--name ...] [--visible true|false] [--roaming true|false] [--bubble-style <style>] [--bubble-accent <color>] [--bubble-font style|plain] [--bubble-default] [--primary] [--json]", summary: "Update companion name, visibility, roaming, speech bubble look, or primary." },
      { command: "pet personality <id> [--tone ...] [--style ...] [--owner-address ...] [--length concise|balanced|detailed] [--json]", summary: "Customize companion personality." },
      { command: "pet wardrobe <id> [get | set --outfit <id|auto> | set --schedule-json <json>] [--json]", summary: "Inspect or change outfits & outfit schedule." },
      { command: "pet activities <id> [get | enable <actId> | disable <actId> | set <actIds...>] [--json]", summary: "Inspect or toggle native idle activities." },
      { command: "pet play <id> <activity-id> [--json]", summary: "Trigger a pet trick/activity on screen." },
      { command: "pet reset-position [--json]", summary: "Reset default pet to its initial screen position." },
      { command: "plugin list [--json]", summary: "List installed plugins and status." },
      { command: "plugin search [query] [--category ...] [--limit N] [--json]", summary: "Search compatible v5/SDK4 marketplace plugins." },
      { command: "plugin inspect <id> [--json]", summary: "Read manifest, configSchema, effectiveConfig, commands, status, readme, errors." },
      { command: "plugin install <id> [--json]", summary: "Install a compatible marketplace plugin." },
      { command: "plugin update <id> [--json]", summary: "Update an installed catalog plugin." },
      { command: "plugin uninstall <id> [--json]", summary: "Uninstall a non-team plugin." },
      { command: "plugin enable|disable <id> [--json]", summary: "Enable or disable an installed plugin." },
      { command: "plugin config <id> (--set key=val ... | --json <obj> | --replace-json <obj>) [--json]", summary: "Merge (default) or replace validated plugin config." },
      { command: "plugin presenter <id> <petId|companionId|primary> [--json]", summary: "Assign which desktop pet presents a plugin." },
      { command: "plugin run <id> <command-id> [--args-json <obj>] [--json]", summary: "Run a declared plugin command." },
      { command: "plugin reset-data <id> [--json]", summary: "Clear saved storage data for a plugin." },
      { command: "plugin copy <id> [--name <new name>] [--json]", summary: "Copy an installed plugin into a folder you can edit, and run that copy. With --name it becomes a separate plugin." },
      { command: "plugin new|validate|test|load|dev|reload|unload|logs", summary: "Author, test, and live-load custom local SDK4 plugins. `load` returns once the plugin runs; `dev` keeps running to stream logs." },
      { command: "settings get [--json]", summary: "Read unified desktop preferences, quietHours, and global plugin gates." },
      { command: "settings set (--key value ... | --json <patch>) [--json]", summary: "Update desktop preferences, quietHours, or plugin gates in one call." },
      { command: "provider list [--json]", summary: "List redacted AI Assistant provider profiles & active role assignments." },
      { command: "provider save --id ... --adapter ... --model ... [--label ...] [--base-url ...] [--voice ...] [--api-key-env ENV] [--roles text,tts] [--json]", summary: "Create or update an AI Assistant provider profile." },
      { command: "provider select --role text|stt|tts <profile-id|none> [--json]", summary: "Assign or clear an active provider role." },
      { command: "provider test <profile-id> [--json]", summary: "Test a saved provider profile connection." },
      { command: "provider delete <profile-id> [--json]", summary: "Delete a saved provider profile." },
      { command: "configure --agent claude|opencode|zed|devin|openclaw", summary: "Connect a coding agent to OpenPets." },
      { command: "doctor [--json] | react <reaction> | say <message>", summary: "Diagnose coding agents or make the pet react/speak." },
    ],
    tips: [
      "Every <id> on `pet` and `plugin presenter` commands accepts either petId (e.g. hoodie-cat-motion) or companion UUID.",
      "Always run `plugin inspect <id> --json` before `plugin config` so you use the exact configSchema keys and types.",
      "Pass `--json -` on write commands to read JSON cleanly from stdin and avoid shell escaping issues.",
      `To add accessories or animations to a pet with is3d, read ${pet3dGuideUrl}.md. Work on a copy of its folder with its own id, never in the folder itself.`,
      `To draw a new pixel pet, read ${pixelPetGuideUrl}.md.`,
      "Use `settings set` for both desktop preferences AND quietHours / allowPluginAudio / allowPluginVoice / allowMicrophone.",
    ],
  };
}
