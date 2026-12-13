/**
 * Pure core for AI Setup / Agent Provisioning (no Electron imports).
 * Owns CLI command formatting, prompt/skill generation, and the bounded
 * in-memory activity ring buffer.
 */

export type AiSetupPreset = "setup" | "tune" | "plugins" | "custom-plugin" | "troubleshoot";

export type AiSetupCliMode = "global" | "bundled" | "npx";

export interface AiSetupCliInfo {
  readonly mode: AiSetupCliMode;
  readonly command: string;
  readonly nodeAvailable: boolean;
  readonly appVersion: string;
  readonly platform: NodeJS.Platform;
}

export interface AgentProvisioningActivityItem {
  readonly id: string;
  readonly timestamp: number;
  readonly method: string;
  readonly summary: string;
  readonly ok: boolean;
  readonly error?: string;
}

const maxActivityItems = 20;

export function isAiSetupPreset(value: unknown): value is AiSetupPreset {
  return value === "setup"
    || value === "tune"
    || value === "plugins"
    || value === "custom-plugin"
    || value === "troubleshoot";
}

export function normalizeAiSetupPreset(value: unknown): AiSetupPreset {
  return isAiSetupPreset(value) ? value : "setup";
}

/**
 * Format the bundled Node + CLI command so it works cleanly across POSIX shells
 * as well as Windows PowerShell, CMD, and Git Bash.
 */
export function formatBundledCliCommand(options: {
  readonly nodeCommand: string;
  readonly cliEntryPath: string;
  readonly platform: NodeJS.Platform;
}): string {
  const nodeTrimmed = options.nodeCommand.trim() || "node";
  const cliQuoted = `"${options.cliEntryPath}"`;
  const nodeHasSpaces = /\s/.test(nodeTrimmed);
  if (!nodeHasSpaces) {
    return `${nodeTrimmed} ${cliQuoted}`;
  }
  if (options.platform === "win32") {
    return `& "${nodeTrimmed}" ${cliQuoted}`;
  }
  return `"${nodeTrimmed}" ${cliQuoted}`;
}

const presetDirectives: Readonly<Record<AiSetupPreset, string>> = {
  setup: "Interview me briefly (2-3 quick questions) about my vibe and workflow, then configure my OpenPets companion, plugins, quiet hours, and feel.",
  tune: "Help me tune my OpenPets look and feel — scale, motion speed, physics, speech bubbles, roaming, personality, and outfit schedule.",
  plugins: "Inspect my installed plugins and the marketplace, recommend great plugins for how I work, and install, enable, configure, or clean them up for me.",
  "custom-plugin": "Help me build, validate, test, and live-load a custom local SDK4 OpenPets plugin (or desktop automation) for my workflow.",
  troubleshoot: "Inspect OpenPets diagnostics and plugin logs, identify anything broken or misconfigured, and help fix it.",
};

export function buildProvisioningPrompt(options: {
  readonly cli: AiSetupCliInfo;
  readonly preset: AiSetupPreset;
  readonly customNote?: string;
}): string {
  const cmd = options.cli.command;
  const note = typeof options.customNote === "string" ? options.customNote.trim() : "";
  const goalLine = note
    ? `${presetDirectives[options.preset]}\nSpecific goal: ${note}`
    : presetDirectives[options.preset];

  const lines = [
    "Manage my local OpenPets desktop app for me using the OpenPets CLI.",
    "",
    `Goal: ${goalLine}`,
    "",
    `CLI command: ${cmd}`,
    "",
    "Rules:",
    `1. Manage OpenPets exclusively through the CLI above — never edit OpenPets app data files directly.`,
    `2. Start by running \`${cmd} guide --json\` and \`${cmd} context --json\` to see all available commands, valid values, and my current setup.`,
    "3. Use `--json` for structured output (and `--json -` via stdin for nested JSON payloads if needed).",
    "4. Double-check with me before removing installed pets or wiping plugin data.",
    "5. After applying changes, verify the final state and optionally send a short greeting with `say` so I see my pet respond.",
  ];

  return lines.join("\n");
}

export function buildProvisioningSkill(cli: AiSetupCliInfo): string {
  const cmd = cli.command;
  return [
    "---",
    "name: openpets",
    "description: Manage, configure, tune, troubleshoot, and extend the local OpenPets desktop companion app (pets, outfits, plugins, settings, quiet hours, providers, and custom SDK4 plugins).",
    "---",
    "",
    "# OpenPets Desktop Management",
    "",
    "Use the OpenPets CLI to manage the user's running local OpenPets desktop app.",
    "Never edit OpenPets `userData` JSON files directly — all changes go through the CLI so live pet windows and Control Center update immediately.",
    "",
    "## CLI Command",
    "",
    "```sh",
    cmd,
    "```",
    "",
    "## Always Start Here",
    "",
    "1. Run `" + cmd + " guide --json` to get the exact command map, valid option values, and version for this install.",
    "2. Run `" + cmd + " context --json` to inspect current pets/companions, installed plugins, unified settings & quiet hours, and redacted provider readiness.",
    "",
    "## Core Workflows",
    "",
    "- **Pets & Companions:** `pet search`, `pet install <id> --show --primary`, `pet set <id> --name ... --visible ... --roaming ...`, `pet personality <id> ...`, `pet wardrobe <id> ...`, `pet activities <id> ...`, `pet play <id> <activity>`.",
    "- **Plugins & Marketplace:** `plugin search`, `plugin inspect <id>` (read `configSchema` & `effectiveConfig` before editing), `plugin install <id>`, `plugin enable|disable <id>`, `plugin config <id> --set key=val` (merges by default), `plugin presenter <id> <petId|primary>`, `plugin run <id> <command>`.",
    "- **Unified Settings & Quiet Hours:** `settings get --json`, `settings set --json '{...}'` (covers scale, motion speed, physics, bubbles, shortcuts, theme, locale, quietHours, and plugin audio/voice/speech/mic gates).",
    "- **Assistant Providers:** `provider list --json`, `provider save ...` (prefer `--api-key-env ENV_VAR`), `provider select --role text|stt|tts <id>`, `provider test <id>`.",
    "- **Custom Plugins / Automations:** `plugin new <name>`, `plugin validate <dir>`, `plugin test <dir>`, `plugin dev <dir>`, `plugin reload <id>`, `plugin logs <id>`.",
    "- **Diagnostics:** `diagnostics --json`, `doctor --json`.",
    "",
    "## Safety & Verification",
    "",
    "- Confirm with the user before removing pets (`pet remove`), uninstalling plugins (`plugin uninstall`), or resetting plugin storage (`plugin reset-data`).",
    "- Verify updated state after mutations and optionally greet the user with `say`.",
    "",
  ].join("\n");
}

export class AgentProvisioningActivityLog {
  #items: AgentProvisioningActivityItem[] = [];
  #counter = 0;
  readonly #listeners = new Set<(items: readonly AgentProvisioningActivityItem[]) => void>();

  list(): readonly AgentProvisioningActivityItem[] {
    return [...this.#items];
  }

  record(entry: {
    readonly method: string;
    readonly summary: string;
    readonly ok: boolean;
    readonly error?: string;
    readonly timestamp?: number;
  }): AgentProvisioningActivityItem {
    this.#counter += 1;
    const item: AgentProvisioningActivityItem = {
      id: `act-${Date.now()}-${this.#counter}`,
      timestamp: entry.timestamp ?? Date.now(),
      method: entry.method,
      summary: entry.summary,
      ok: entry.ok,
      ...(entry.error ? { error: entry.error } : {}),
    };
    this.#items = [item, ...this.#items].slice(0, maxActivityItems);
    this.#emit();
    return item;
  }

  clear(): void {
    if (this.#items.length === 0) return;
    this.#items = [];
    this.#emit();
  }

  subscribe(listener: (items: readonly AgentProvisioningActivityItem[]) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  #emit(): void {
    const snapshot = this.list();
    for (const listener of this.#listeners) {
      listener(snapshot);
    }
  }
}
