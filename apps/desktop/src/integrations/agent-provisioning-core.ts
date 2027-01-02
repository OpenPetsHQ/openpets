/**
 * Pure core for AI Setup / Agent Provisioning (no Electron imports).
 * Owns CLI command formatting, prompt/skill generation, and the bounded
 * in-memory activity ring buffer.
 */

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

/** How an agent adds accessories and animations to a 3D pet. */
export const pet3dGuideUrl = "https://docs.openpets.dev/customize-3d-pets";
/** How an agent draws a new pixel pet; the address must exist in the docs site. */
export const pixelPetGuideUrl = "https://docs.openpets.dev/make-pixel-pets";

export function buildProvisioningPrompt(cli: AiSetupCliInfo): string {
  const cmd = cli.command;

  const lines = [
    "Manage my local OpenPets desktop app for me using the OpenPets CLI.",
    "",
    `CLI command: ${cmd}`,
    "",
    `Start by running \`${cmd} guide --json\` and \`${cmd} context --json\` to see all available commands, valid values, and my current pets, outfits, plugins, settings, quiet hours, and providers. Then ask what I'd like to set up, tune, install, fix, or build — or carry out whatever I ask next.`,
    "",
    "Rules:",
    "1. Manage OpenPets exclusively through the CLI above — never edit OpenPets app data files directly.",
    "2. Use `--json` for structured output (and `--json -` via stdin for nested JSON payloads if needed).",
    "3. Double-check with me before removing installed pets, uninstalling plugins, or resetting plugin data.",
    "4. After applying changes, verify the final state and optionally send a short greeting with `say` so I see my pet respond.",
    `5. My 3D pets (\`is3d\` in \`context --json\`) can get new accessories and animations, and plugins can play those. When I ask for that, first read ${pet3dGuideUrl}.md and work on a copy of the pet, never in its installed folder.`,
    `6. You can draw me a new pixel pet, such as a tiny version of me or my dog. When I ask for one, first read ${pixelPetGuideUrl}.md.`,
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
    "- **Unified Settings & Quiet Hours:** `settings get --json`, `settings set --json '{...}'` (covers scale, motion speed, physics, bubbles, shortcuts, theme, locale, quietHours, and plugin audio/voice/mic gates).",
    "- **Assistant Providers:** `provider list --json`, `provider save ...` (prefer `--api-key-env ENV_VAR`), `provider select --role text|stt|tts <id>`, `provider test <id>`.",
    "- **Custom Plugins / Automations:** `plugin new <name>`, `plugin copy <id>` (editable copy of an installed plugin; `--name` makes it a separate one), `plugin validate <dir>`, `plugin test <dir>`, `plugin load <dir>` (returns once it runs; OpenPets then reloads on every save), `plugin reload <id>`, `plugin logs <id>`.",
    `- **3D pets:** pets with \`is3d\` in \`context --json\` can get new accessories and animations. Read ${pet3dGuideUrl}.md first. Copy the pet's \`folder\`, give the copy its own id, change it there, then \`pet install --from-folder <dir> --show\` and \`pet play <id> <activity>\`.`,
    `- **Pixel pets:** to draw the user a new tiny character, read ${pixelPetGuideUrl}.md first, then \`pet install --from-folder <dir> --show\`.`,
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
