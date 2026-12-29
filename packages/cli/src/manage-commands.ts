import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { createOpenPetsClient, OpenPetsClientError, type OpenPetsPluginDevClient } from "@open-pets/client";

export interface ManageIo {
  readonly stdout: (text: string) => void;
  readonly readStdin?: () => string;
  readonly env?: NodeJS.ProcessEnv;
}

const defaultIo: ManageIo = {
  stdout: (text) => process.stdout.write(text),
  readStdin: () => readFileSync(0, "utf8"),
  env: process.env,
};

export const staticGuideCommands = [
  { command: "guide --json", summary: "Show live CLI reference, app version, and valid option values." },
  { command: "context --json", summary: "Full current snapshot: pets/companions, plugins, settings, quiet hours, providers." },
  { command: "diagnostics --json", summary: "Broken pets, plugin errors/logs, shortcut conflicts, updates." },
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
  { command: "plugin list [--json]", summary: "List installed plugins." },
  { command: "plugin search [query] [--category ...] [--limit N] [--json]", summary: "Search compatible marketplace plugins." },
  { command: "plugin inspect <id> [--json]", summary: "Inspect manifest, configSchema, effectiveConfig, commands, status, readme, errors." },
  { command: "plugin install <id> [--json]", summary: "Install a compatible marketplace plugin." },
  { command: "plugin update <id> [--json]", summary: "Update an installed catalog plugin." },
  { command: "plugin uninstall <id> [--json]", summary: "Uninstall a non-team plugin." },
  { command: "plugin enable|disable <id> [--json]", summary: "Enable or disable an installed plugin." },
  { command: "plugin config <id> (--set key=val ... | --patch <json|-> | --replace-json <json|->) [--json]", summary: "Merge (default) or replace validated plugin config." },
  { command: "plugin presenter <id> <petId|companionId|primary> [--json]", summary: "Assign which companion presents a plugin." },
  { command: "plugin run <id> <command-id> [--args-json <json|->] [--json]", summary: "Run a declared plugin command." },
  { command: "plugin reset-data <id> [--json]", summary: "Clear saved storage data for a plugin." },
  { command: "plugin new|validate|test|dev|reload|unload|logs", summary: "Author, test, and live-load custom local SDK4 plugins." },
  { command: "settings get [--json]", summary: "Read unified desktop preferences, quietHours, and global plugin gates." },
  { command: "settings set (--key value ... | --patch <json|-> | --json <json|->) [--json]", summary: "Update desktop preferences, quietHours, or plugin gates." },
  { command: "provider list [--json]", summary: "List redacted AI Assistant provider profiles & active role assignments." },
  { command: "provider save --id ... --adapter ... --model ... [--label ...] [--base-url ...] [--voice ...] [--api-key-env ENV] [--roles text,tts] [--json]", summary: "Create or update a provider profile." },
  { command: "provider select --role text|stt|tts <profile-id|none> [--json]", summary: "Assign or clear an active provider role." },
  { command: "provider test <profile-id> [--json]", summary: "Test a saved provider profile connection." },
  { command: "provider delete <profile-id> [--json]", summary: "Delete a saved provider profile." },
  { command: "configure --agent claude|opencode|zed|devin|openclaw", summary: "Connect a coding agent to OpenPets." },
  { command: "doctor [--json] | react <reaction> | say <message>", summary: "Diagnose coding agents or make the pet react/speak." },
] as const;

export function parseScalarValue(raw: string): unknown {
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (raw === "null") return null;
  if (/^-?\d+(?:\.\d+)?$/.test(raw)) {
    const num = Number(raw);
    if (Number.isFinite(num)) return num;
  }
  if ((raw.startsWith("{") && raw.endsWith("}")) || (raw.startsWith("[") && raw.endsWith("]"))) {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return raw;
    }
  }
  return raw;
}

export function parseBooleanFlag(raw: string, flag: string): boolean {
  if (raw === "true" || raw === "1" || raw === "yes" || raw === "on") return true;
  if (raw === "false" || raw === "0" || raw === "no" || raw === "off") return false;
  throw new Error(`Invalid boolean value for ${flag}: ${raw}. Expected true or false.`);
}

export function parseJsonObjectArg(raw: string, label: string, io: ManageIo = defaultIo): Record<string, unknown> {
  const source = raw === "-" ? (io.readStdin ? io.readStdin() : readFileSync(0, "utf8")) : raw;
  let parsed: unknown;
  try {
    parsed = JSON.parse(source) as unknown;
  } catch {
    throw new Error(`Invalid JSON for ${label}.`);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return parsed as Record<string, unknown>;
}

function readNextValue(args: readonly string[], index: number, flag: string): string {
  const next = args[index + 1];
  if (next === undefined) {
    throw new Error(`Missing value for ${flag}.`);
  }
  return next;
}

function isJsonPayloadToken(value: string | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  return trimmed === "-" || trimmed.startsWith("{") || trimmed.startsWith("[");
}

function writeJson(io: ManageIo, data: unknown): void {
  io.stdout(`${JSON.stringify(data, null, 2)}\n`);
}

function sanitizeLine(value: string): string {
  return value.replace(/[\x00-\x1F\x7F]/g, " ");
}

function hasHelpFlag(args: readonly string[]): boolean {
  return args.includes("--help") || args.includes("-h");
}

export function printGuideUsage(io: ManageIo = defaultIo): void {
  io.stdout("Usage:\n  openpets guide [--json]\n\nPrints the live OpenPets CLI reference, app version, and valid option values. Works even if OpenPets Desktop is not currently running.\n");
}

export function printContextUsage(io: ManageIo = defaultIo): void {
  io.stdout("Usage:\n  openpets context [--json]\n\nPrints a complete snapshot of installed pets/companions, plugins, unified settings, quiet hours, and redacted provider readiness.\n");
}

export function printDiagnosticsUsage(io: ManageIo = defaultIo): void {
  io.stdout("Usage:\n  openpets diagnostics [--json]\n\nReports broken pets, plugin errors and recent warning/error logs, shortcut status, and update status.\n");
}

export function printPetUsage(io: ManageIo = defaultIo): void {
  io.stdout(
    "Usage:\n"
      + "  openpets pet list [--json]\n"
      + "  openpets pet search [query] [--format all|motion|classic] [--sort recommended|downloads|hearts|newest] [--limit N] [--json]\n"
      + "  openpets pet install <pet-id> [--show] [--primary] [--json]\n"
      + "  openpets pet install --from-zip <path> | --from-folder <path> [--show] [--primary] [--json]\n"
      + "  openpets pet remove <pet-id> [--json]\n"
      + "  openpets pet set <id> [--name <name>] [--visible true|false] [--roaming true|false] [--primary] [--json]\n"
      + "      [--bubble-style <style>] [--bubble-accent <color>] [--bubble-font style|plain] [--bubble-default]\n"
      + "  openpets pet personality <id> [--tone <text>] [--style <text>] [--owner-address <text>] [--length concise|balanced|detailed] [--json]\n"
      + "  openpets pet wardrobe <id> [get | set --outfit <outfitId|auto> | set --schedule-json <json|->] [--json]\n"
      + "  openpets pet activities <id> [get | enable <activityId> | disable <activityId> | set <activityId...>] [--json]\n"
      + "  openpets pet play <id> <activityId> [--json]\n"
      + "  openpets pet reset-position [--json]\n\n"
      + "Note: <id> accepts either a petId (e.g. hoodie-cat-motion) or companion UUID. `openpets pets` is an alias for `openpets pet`.\n",
  );
}

export function printSettingsUsage(io: ManageIo = defaultIo): void {
  io.stdout(
    "Usage:\n"
      + "  openpets settings get [--json]\n"
      + "  openpets settings set (--key value ... | --patch <json|-> | --json <json|->) [--json]\n\n"
      + "Manages both desktop preferences (petScale, hudScale, bubbleScale, bubbleDurationScale, bubbleTheme, speechBubblesEnabled,\n"
      + "bubbleTextScale, bubbleStyle, bubbleAccent, bubbleFont,\n"
      + "motionPlaybackSpeed, petLiveliness, idleCursorGazeEnabled, petFeelingsEnabled, petGravityEnabled, petBounciness, petFloorFriction, petConfinementEnabled,\n"
      + "petCrossDisplayEnabled, petPoolEnabled, petPoolOrder, showChatButton, showTalkButton, petButtonsPosition, petButtonsSize,\n"
      + "voiceAssistantShortcut, chatShortcut, petToggleShortcut, appearanceTheme, locale, openDefaultPetOnLaunch, autoUpdate*)\n"
      + "and global plugin gates (quietHours, allowPluginAudio, allowPluginVoice, allowMicrophone).\n",
  );
}

export function printProviderUsage(io: ManageIo = defaultIo): void {
  io.stdout(
    "Usage:\n"
      + "  openpets provider list [--json]\n"
      + "  openpets provider save --id <id> [--label <name>] [--adapter <adapter>] [--model <model>] [--base-url <url>] [--voice <voice>] [--realtime-model <model>] [--api-key-env <ENV>] [--roles text,tts] [--json]\n"
      + "  openpets provider select --role text|stt|tts <profile-id|none> [--json]\n"
      + "  openpets provider test <profile-id> [--json]\n"
      + "  openpets provider delete <profile-id> [--json]\n",
  );
}

export async function runGuideCommand(
  args: readonly string[],
  client: OpenPetsPluginDevClient = createOpenPetsClient(),
  io: ManageIo = defaultIo,
): Promise<void> {
  if (hasHelpFlag(args)) {
    printGuideUsage(io);
    return;
  }
  const json = args.includes("--json");
  const unknown = args.find((arg) => arg !== "--json");
  if (unknown) throw new Error(`Unknown guide option: ${unknown}`);

  let payload: Record<string, unknown>;
  try {
    payload = await client.guide();
  } catch (error) {
    const reason = error instanceof Error ? error.message : "OpenPets Desktop is not running.";
    payload = {
      ok: true,
      appRunning: false,
      unavailableReason: reason,
      launchHint: "Launch OpenPets Desktop, then run `openpets context --json`.",
      platform: process.platform,
      commands: staticGuideCommands,
    };
  }

  if (json) {
    writeJson(io, payload);
    return;
  }

  const running = payload.appRunning === true;
  io.stdout(`OpenPets CLI Guide (${running ? `app v${String(payload.appVersion ?? "unknown")} running` : "desktop app not running"})\n\n`);
  const commands = Array.isArray(payload.commands) ? payload.commands : staticGuideCommands;
  for (const entry of commands) {
    if (entry && typeof entry === "object" && "command" in entry && "summary" in entry) {
      io.stdout(`  openpets ${String(entry.command)}\n    ${String(entry.summary)}\n`);
    }
  }
}

export async function runContextCommand(
  args: readonly string[],
  client: OpenPetsPluginDevClient = createOpenPetsClient(),
  io: ManageIo = defaultIo,
): Promise<void> {
  if (hasHelpFlag(args)) {
    printContextUsage(io);
    return;
  }
  const unknown = args.find((arg) => arg !== "--json");
  if (unknown) throw new Error(`Unknown context option: ${unknown}`);
  const result = await client.context();
  writeJson(io, result);
}

export async function runDiagnosticsCommand(
  args: readonly string[],
  client: OpenPetsPluginDevClient = createOpenPetsClient(),
  io: ManageIo = defaultIo,
): Promise<void> {
  if (hasHelpFlag(args)) {
    printDiagnosticsUsage(io);
    return;
  }
  const unknown = args.find((arg) => arg !== "--json");
  if (unknown) throw new Error(`Unknown diagnostics option: ${unknown}`);
  const result = await client.diagnostics();
  writeJson(io, result);
}

export async function runPetCommand(
  args: readonly string[],
  client: OpenPetsPluginDevClient = createOpenPetsClient(),
  io: ManageIo = defaultIo,
): Promise<void> {
  const [first, ...rest] = args;
  if (first === "--help" || first === "-h") {
    printPetUsage(io);
    return;
  }

  // `openpets pets` or `openpets pets --json` lists installed pets directly.
  if (!first || first === "--json" || first === "list" || first === "ls") {
    const listArgs = first === "list" || first === "ls" ? rest : args;
    if (hasHelpFlag(listArgs)) {
      printPetUsage(io);
      return;
    }
    const json = listArgs.includes("--json");
    const unknown = listArgs.find((arg) => arg !== "--json");
    if (unknown) throw new Error(`Unknown pet list option: ${unknown}`);
    const result = await client.listPets();
    if (json) {
      writeJson(io, result);
      return;
    }
    for (const pet of result.pets) {
      const flags = [
        pet.id === result.defaultPetId || pet.primary ? "default" : undefined,
        pet.visible === true ? "visible" : undefined,
        pet.format,
        pet.broken ? "broken" : undefined,
      ].filter(Boolean).join(", ");
      io.stdout(`${sanitizeLine(pet.displayName)} (${pet.id})${flags ? ` [${flags}]` : ""}\n`);
    }
    return;
  }

  if (hasHelpFlag(rest)) {
    printPetUsage(io);
    return;
  }

  if (first === "search") {
    let query: string | undefined;
    let format: "all" | "motion" | "classic" | undefined;
    let sort: "recommended" | "downloads" | "hearts" | "newest" | undefined;
    let limit: number | undefined;
    let json = false;

    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i]!;
      if (arg === "--json") json = true;
      else if (arg === "--format") {
        const val = readNextValue(rest, i, "--format");
        i += 1;
        if (val !== "all" && val !== "motion" && val !== "classic") throw new Error(`Invalid format: ${val}`);
        format = val;
      } else if (arg.startsWith("--format=")) {
        const val = arg.slice("--format=".length);
        if (val !== "all" && val !== "motion" && val !== "classic") throw new Error(`Invalid format: ${val}`);
        format = val;
      } else if (arg === "--sort") {
        const val = readNextValue(rest, i, "--sort");
        i += 1;
        if (val !== "recommended" && val !== "downloads" && val !== "hearts" && val !== "newest") throw new Error(`Invalid sort: ${val}`);
        sort = val;
      } else if (arg.startsWith("--sort=")) {
        const val = arg.slice("--sort=".length);
        if (val !== "recommended" && val !== "downloads" && val !== "hearts" && val !== "newest") throw new Error(`Invalid sort: ${val}`);
        sort = val;
      } else if (arg === "--limit") {
        limit = Number(readNextValue(rest, i, "--limit"));
        i += 1;
        if (!Number.isInteger(limit) || limit < 1) throw new Error("--limit must be a positive integer.");
      } else if (arg.startsWith("--limit=")) {
        limit = Number(arg.slice("--limit=".length));
        if (!Number.isInteger(limit) || limit < 1) throw new Error("--limit must be a positive integer.");
      } else if (arg.startsWith("-")) {
        throw new Error(`Unknown pet search option: ${arg}`);
      } else {
        query = query ? `${query} ${arg}` : arg;
      }
    }

    const result = await client.searchPetCatalog({ query, format, sort, limit });
    if (json) {
      writeJson(io, result);
      return;
    }
    const pets = Array.isArray(result.pets) ? result.pets as readonly Record<string, unknown>[] : [];
    io.stdout(`Found ${String(result.total ?? pets.length)} pet(s):\n`);
    for (const pet of pets) {
      const tags = [String(pet.format ?? "classic"), pet.installed ? "installed" : undefined].filter(Boolean).join(", ");
      io.stdout(`  ${sanitizeLine(String(pet.displayName ?? pet.id))} (${String(pet.id)}) [${tags}]\n`);
    }
    return;
  }

  if (first === "install") {
    let petId: string | undefined;
    let fromZip: string | undefined;
    let fromFolder: string | undefined;
    let show: boolean | undefined;
    let primary: boolean | undefined;
    let json = false;

    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i]!;
      if (arg === "--json") json = true;
      else if (arg === "--show") show = true;
      else if (arg === "--primary") { primary = true; show = show ?? true; }
      else if (arg === "--from-zip") { fromZip = readNextValue(rest, i, "--from-zip"); i += 1; }
      else if (arg.startsWith("--from-zip=")) fromZip = arg.slice("--from-zip=".length);
      else if (arg === "--from-folder") { fromFolder = readNextValue(rest, i, "--from-folder"); i += 1; }
      else if (arg.startsWith("--from-folder=")) fromFolder = arg.slice("--from-folder=".length);
      else if (arg.startsWith("-")) throw new Error(`Unknown pet install option: ${arg}`);
      else if (!petId) petId = arg;
      else throw new Error(`Unexpected argument for pet install: ${arg}`);
    }

    const sources = [petId, fromZip, fromFolder].filter((item) => item !== undefined).length;
    if (sources !== 1) {
      throw new Error("Usage: openpets pet install <pet-id> | --from-zip <path> | --from-folder <path> [--show] [--primary]");
    }

    const result = petId !== undefined
      ? await client.installPet(petId, { show, primary })
      : await client.installLocalPet(resolve(fromZip ?? fromFolder!), {
        kind: fromZip !== undefined ? "zip" : "folder",
        show,
        primary,
      });

    if (json) {
      writeJson(io, result);
      return;
    }
    io.stdout(`Installed OpenPets pet: ${sanitizeLine(result.displayName)} (${result.petId})\n`);
    return;
  }

  if (first === "remove" || first === "uninstall") {
    const json = rest.includes("--json");
    const petId = rest.find((arg) => !arg.startsWith("-"));
    if (!petId) throw new Error("Usage: openpets pet remove <pet-id>");
    const result = await client.removePet(petId);
    if (json) writeJson(io, result);
    else io.stdout(`Removed pet: ${petId}\n`);
    return;
  }

  if (first === "set") {
    const target = rest.find((arg) => !arg.startsWith("-"));
    if (!target) throw new Error("Usage: openpets pet set <id> [--name ...] [--visible true|false] [--roaming true|false] [--bubble-style <style>] [--bubble-accent <color>] [--bubble-font style|plain] [--bubble-default] [--primary]");
    const patch: Record<string, unknown> = {};
    const bubbleLook: Record<string, string> = {};
    let useDefaultBubble = false;
    let makePrimary = false;
    let json = false;

    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i]!;
      if (arg === target) continue;
      if (arg === "--json") json = true;
      else if (arg === "--primary") makePrimary = true;
      else if (arg === "--name") { patch.displayName = readNextValue(rest, i, "--name"); i += 1; }
      else if (arg.startsWith("--name=")) patch.displayName = arg.slice("--name=".length);
      else if (arg === "--visible") { patch.visible = parseBooleanFlag(readNextValue(rest, i, "--visible"), "--visible"); i += 1; }
      else if (arg.startsWith("--visible=")) patch.visible = parseBooleanFlag(arg.slice("--visible=".length), "--visible");
      else if (arg === "--roaming") { patch.roamingEnabled = parseBooleanFlag(readNextValue(rest, i, "--roaming"), "--roaming"); i += 1; }
      else if (arg.startsWith("--roaming=")) patch.roamingEnabled = parseBooleanFlag(arg.slice("--roaming=".length), "--roaming");
      else if (arg === "--bubble-default") useDefaultBubble = true;
      else if (arg === "--bubble-style") { bubbleLook.style = readNextValue(rest, i, "--bubble-style"); i += 1; }
      else if (arg.startsWith("--bubble-style=")) bubbleLook.style = arg.slice("--bubble-style=".length);
      else if (arg === "--bubble-accent") { bubbleLook.accent = readNextValue(rest, i, "--bubble-accent"); i += 1; }
      else if (arg.startsWith("--bubble-accent=")) bubbleLook.accent = arg.slice("--bubble-accent=".length);
      else if (arg === "--bubble-font") { bubbleLook.font = readNextValue(rest, i, "--bubble-font"); i += 1; }
      else if (arg.startsWith("--bubble-font=")) bubbleLook.font = arg.slice("--bubble-font=".length);
      else throw new Error(`Unknown pet set option: ${arg}`);
    }

    const hasBubbleLook = Object.keys(bubbleLook).length > 0;
    if (useDefaultBubble && hasBubbleLook) {
      throw new Error("--bubble-default cannot be combined with other --bubble options.");
    }
    if (useDefaultBubble) patch.bubbleLook = null;
    else if (hasBubbleLook) patch.bubbleLook = bubbleLook;

    if (Object.keys(patch).length === 0 && !makePrimary) {
      throw new Error("Specify at least one field to update (--name, --visible, --roaming, --bubble-style, --bubble-accent, --bubble-font, --bubble-default, or --primary).");
    }

    let result: Record<string, unknown> = { ok: true };
    if (Object.keys(patch).length > 0) {
      result = await client.updateCompanion(target, patch);
    }
    if (makePrimary) {
      result = await client.setPrimaryCompanion(target);
    }
    if (json) writeJson(io, result);
    else io.stdout(`Updated pet ${target}.\n`);
    return;
  }

  if (first === "personality") {
    const target = rest.find((arg) => !arg.startsWith("-"));
    if (!target) throw new Error("Usage: openpets pet personality <id> [--tone ...] [--style ...] [--owner-address ...] [--length concise|balanced|detailed]");
    const personality: Record<string, unknown> = {};
    let json = false;

    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i]!;
      if (arg === target) continue;
      if (arg === "--json") json = true;
      else if (arg === "--tone") { personality.tone = readNextValue(rest, i, "--tone"); i += 1; }
      else if (arg.startsWith("--tone=")) personality.tone = arg.slice("--tone=".length);
      else if (arg === "--style") { personality.style = readNextValue(rest, i, "--style"); i += 1; }
      else if (arg.startsWith("--style=")) personality.style = arg.slice("--style=".length);
      else if (arg === "--owner-address") { personality.ownerAddress = readNextValue(rest, i, "--owner-address"); i += 1; }
      else if (arg.startsWith("--owner-address=")) personality.ownerAddress = arg.slice("--owner-address=".length);
      else if (arg === "--length") { personality.responseLength = readNextValue(rest, i, "--length"); i += 1; }
      else if (arg.startsWith("--length=")) personality.responseLength = arg.slice("--length=".length);
      else throw new Error(`Unknown pet personality option: ${arg}`);
    }

    if (Object.keys(personality).length === 0) {
      throw new Error("Specify at least one personality field (--tone, --style, --owner-address, or --length).");
    }
    const result = await client.updateCompanion(target, { personality });
    if (json) writeJson(io, result);
    else io.stdout(`Updated personality for ${target}.\n`);
    return;
  }

  if (first === "wardrobe") {
    const target = rest[0];
    if (!target || target.startsWith("-")) {
      throw new Error("Usage: openpets pet wardrobe <id> [get | set --outfit <id|auto> | set --schedule-json <json|->]");
    }
    const action = rest[1] && !rest[1].startsWith("-") ? rest[1] : "get";
    const subRest = rest[1] && !rest[1].startsWith("-") ? rest.slice(2) : rest.slice(1);
    const json = subRest.includes("--json");

    if (action === "get") {
      const result = await client.getPetWardrobe(target);
      writeJson(io, result);
      return;
    }
    if (action === "set") {
      const patch: Record<string, unknown> = {};
      for (let i = 0; i < subRest.length; i += 1) {
        const arg = subRest[i]!;
        if (arg === "--json") continue;
        else if (arg === "--outfit") { patch.outfit = readNextValue(subRest, i, "--outfit"); i += 1; }
        else if (arg.startsWith("--outfit=")) patch.outfit = arg.slice("--outfit=".length);
        else if (arg === "--schedule-json") {
          const raw = readNextValue(subRest, i, "--schedule-json");
          i += 1;
          const text = raw === "-" ? (io.readStdin ? io.readStdin() : readFileSync(0, "utf8")) : raw;
          patch.schedule = JSON.parse(text) as unknown;
        } else if (arg.startsWith("--schedule-json=")) {
          patch.schedule = JSON.parse(arg.slice("--schedule-json=".length)) as unknown;
        } else if (arg === "--patch") {
          Object.assign(patch, parseJsonObjectArg(readNextValue(subRest, i, "--patch"), "--patch", io));
          i += 1;
        } else {
          throw new Error(`Unknown pet wardrobe option: ${arg}`);
        }
      }
      if (Object.keys(patch).length === 0) {
        throw new Error("Specify --outfit <id|auto>, --schedule-json <json>, or --patch <json>.");
      }
      const result = await client.updatePetWardrobe(target, patch);
      if (json) writeJson(io, result);
      else io.stdout(`Updated wardrobe for ${target}.\n`);
      return;
    }
    throw new Error(`Unknown pet wardrobe action: ${action}`);
  }

  if (first === "activities") {
    const target = rest[0];
    if (!target || target.startsWith("-")) {
      throw new Error("Usage: openpets pet activities <id> [get | enable <actId> | disable <actId> | set <actIds...>]");
    }
    const action = rest[1] && !rest[1].startsWith("-") ? rest[1] : "get";
    const subRest = rest[1] && !rest[1].startsWith("-") ? rest.slice(2) : rest.slice(1);
    const json = subRest.includes("--json");
    const positional = subRest.filter((arg) => arg !== "--json");

    if (action === "get") {
      const result = await client.getPetActivities(target);
      writeJson(io, result);
      return;
    }
    if (action === "enable" || action === "disable") {
      const activityId = positional[0];
      if (!activityId) throw new Error(`Usage: openpets pet activities <id> ${action} <activityId>`);
      const result = await client.setPetActivities(target, { activityId, enabled: action === "enable" });
      if (json) writeJson(io, result);
      else io.stdout(`${action === "enable" ? "Enabled" : "Disabled"} activity ${activityId} on ${target}.\n`);
      return;
    }
    if (action === "set") {
      const result = await client.setPetActivities(target, { enabledIds: positional });
      if (json) writeJson(io, result);
      else io.stdout(`Updated activities for ${target}.\n`);
      return;
    }
    throw new Error(`Unknown pet activities action: ${action}`);
  }

  if (first === "play") {
    const json = rest.includes("--json");
    const positional = rest.filter((arg) => arg !== "--json");
    const [target, activityId] = positional;
    if (!target || !activityId) throw new Error("Usage: openpets pet play <id> <activityId>");
    const result = await client.playPetActivity(target, activityId);
    if (json) writeJson(io, result);
    else io.stdout(`Played ${activityId} on ${target}.\n`);
    return;
  }

  if (first === "reset-position") {
    const json = rest.includes("--json");
    const result = await client.resetPetPosition();
    if (json) writeJson(io, result);
    else io.stdout("Reset default pet position.\n");
    return;
  }

  throw new Error(`Unknown pet subcommand: ${first}. Run \`openpets pet --help\` for options.`);
}

export async function runPluginManageSubcommand(
  subcommand: string,
  rest: readonly string[],
  client: OpenPetsPluginDevClient = createOpenPetsClient(),
  io: ManageIo = defaultIo,
): Promise<boolean> {
  if (subcommand === "search") {
    let query: string | undefined;
    let category: string | undefined;
    let limit: number | undefined;
    let json = false;
    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i]!;
      if (arg === "--json") json = true;
      else if (arg === "--category") { category = readNextValue(rest, i, "--category"); i += 1; }
      else if (arg.startsWith("--category=")) category = arg.slice("--category=".length);
      else if (arg === "--limit") { limit = Number(readNextValue(rest, i, "--limit")); i += 1; }
      else if (arg.startsWith("--limit=")) limit = Number(arg.slice("--limit=".length));
      else if (arg.startsWith("-")) throw new Error(`Unknown plugin search option: ${arg}`);
      else query = query ? `${query} ${arg}` : arg;
    }
    const result = await client.searchPlugins({ query, category, limit });
    if (json) {
      writeJson(io, result);
    } else {
      const plugins = Array.isArray(result.plugins) ? result.plugins as readonly Record<string, unknown>[] : [];
      io.stdout(`Found ${String(result.total ?? plugins.length)} plugin(s):\n`);
      for (const item of plugins) {
        const status = item.installed ? (item.enabled ? "installed, enabled" : "installed, disabled") : "available";
        io.stdout(`  ${sanitizeLine(String(item.name ?? item.id))} (${String(item.id)}) v${String(item.version ?? "?")} [${status}]\n`);
      }
    }
    return true;
  }

  if (subcommand === "inspect") {
    const pluginId = rest.find((arg) => !arg.startsWith("-"));
    if (!pluginId) throw new Error("Usage: openpets plugin inspect <plugin-id> [--json]");
    const result = await client.inspectPlugin(pluginId);
    writeJson(io, result);
    return true;
  }

  if (subcommand === "install") {
    const json = rest.includes("--json");
    const pluginId = rest.find((arg) => !arg.startsWith("-"));
    if (!pluginId) throw new Error("Usage: openpets plugin install <plugin-id> [--json]");
    const result = await client.installPlugin(pluginId);
    if (json) writeJson(io, result);
    else io.stdout(`Installed plugin: ${pluginId}\n`);
    return true;
  }

  if (subcommand === "update") {
    const json = rest.includes("--json");
    const pluginId = rest.find((arg) => !arg.startsWith("-"));
    if (!pluginId) throw new Error("Usage: openpets plugin update <plugin-id> [--json]");
    const result = await client.updatePlugin(pluginId);
    if (json) writeJson(io, result);
    else io.stdout(`Updated plugin: ${pluginId}\n`);
    return true;
  }

  if (subcommand === "uninstall" || subcommand === "remove") {
    const json = rest.includes("--json");
    const pluginId = rest.find((arg) => !arg.startsWith("-"));
    if (!pluginId) throw new Error("Usage: openpets plugin uninstall <plugin-id> [--json]");
    const result = await client.uninstallPlugin(pluginId);
    if (json) writeJson(io, result);
    else io.stdout(`Uninstalled plugin: ${pluginId}\n`);
    return true;
  }

  if (subcommand === "enable" || subcommand === "disable") {
    const json = rest.includes("--json");
    const pluginId = rest.find((arg) => !arg.startsWith("-"));
    if (!pluginId) throw new Error(`Usage: openpets plugin ${subcommand} <plugin-id> [--json]`);
    const result = await client.setPluginEnabled(pluginId, subcommand === "enable");
    if (json) writeJson(io, result);
    else io.stdout(`${subcommand === "enable" ? "Enabled" : "Disabled"} plugin: ${pluginId}\n`);
    return true;
  }

  if (subcommand === "config") {
    const pluginId = rest[0];
    if (!pluginId || pluginId.startsWith("-")) {
      throw new Error("Usage: openpets plugin config <plugin-id> (--set key=val ... | --patch <json|-> | --replace-json <json|->) [--json]");
    }
    const config: Record<string, unknown> = {};
    let mode: "merge" | "replace" = "merge";
    let jsonOutput = false;

    for (let i = 1; i < rest.length; i += 1) {
      const arg = rest[i]!;
      if (arg === "--set") {
        const pair = readNextValue(rest, i, "--set");
        i += 1;
        const eq = pair.indexOf("=");
        if (eq <= 0) throw new Error(`Invalid --set entry (expected key=value): ${pair}`);
        config[pair.slice(0, eq)] = parseScalarValue(pair.slice(eq + 1));
      } else if (arg.startsWith("--set=")) {
        const pair = arg.slice("--set=".length);
        const eq = pair.indexOf("=");
        if (eq <= 0) throw new Error(`Invalid --set entry (expected key=value): ${pair}`);
        config[pair.slice(0, eq)] = parseScalarValue(pair.slice(eq + 1));
      } else if (arg === "--patch") {
        Object.assign(config, parseJsonObjectArg(readNextValue(rest, i, "--patch"), "--patch", io));
        i += 1;
      } else if (arg.startsWith("--patch=")) {
        Object.assign(config, parseJsonObjectArg(arg.slice("--patch=".length), "--patch", io));
      } else if (arg === "--replace-json" || arg === "--replace") {
        mode = "replace";
        Object.assign(config, parseJsonObjectArg(readNextValue(rest, i, arg), arg, io));
        i += 1;
      } else if (arg.startsWith("--replace-json=")) {
        mode = "replace";
        Object.assign(config, parseJsonObjectArg(arg.slice("--replace-json=".length), "--replace-json", io));
      } else if (arg === "--json") {
        jsonOutput = true;
        if (isJsonPayloadToken(rest[i + 1])) {
          Object.assign(config, parseJsonObjectArg(rest[i + 1]!, "--json", io));
          i += 1;
        }
      } else if (arg.startsWith("--json=")) {
        jsonOutput = true;
        Object.assign(config, parseJsonObjectArg(arg.slice("--json=".length), "--json", io));
      } else {
        throw new Error(`Unknown plugin config option: ${arg}`);
      }
    }

    if (Object.keys(config).length === 0 && mode === "merge") {
      throw new Error("Provide at least one config field via --set key=value, --patch <json>, or --replace-json <json>.");
    }
    const result = await client.setPluginConfig(pluginId, config, { mode });
    if (jsonOutput) writeJson(io, result);
    else io.stdout(`Updated config for plugin: ${pluginId}\n`);
    return true;
  }

  if (subcommand === "presenter") {
    const json = rest.includes("--json");
    const positional = rest.filter((arg) => arg !== "--json");
    const [pluginId, rawTarget] = positional;
    if (!pluginId || !rawTarget) {
      throw new Error("Usage: openpets plugin presenter <plugin-id> <petId|companionId|primary> [--json]");
    }
    const target = rawTarget === "primary" || rawTarget === "default" || rawTarget === "none" ? null : rawTarget;
    const result = await client.setPluginPresenter(pluginId, target);
    if (json) writeJson(io, result);
    else io.stdout(`Updated presenter for ${pluginId} -> ${target ?? "primary"}\n`);
    return true;
  }

  if (subcommand === "run") {
    let pluginId: string | undefined;
    let commandId: string | undefined;
    let commandArgs: Record<string, unknown> | undefined;
    let json = false;
    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i]!;
      if (arg === "--json") json = true;
      else if (arg === "--args-json" || arg === "--args") {
        commandArgs = parseJsonObjectArg(readNextValue(rest, i, arg), arg, io);
        i += 1;
      } else if (arg.startsWith("--args-json=")) {
        commandArgs = parseJsonObjectArg(arg.slice("--args-json=".length), "--args-json", io);
      } else if (arg.startsWith("-")) {
        throw new Error(`Unknown plugin run option: ${arg}`);
      } else if (!pluginId) {
        pluginId = arg;
      } else if (!commandId) {
        commandId = arg;
      } else {
        throw new Error(`Unexpected argument for plugin run: ${arg}`);
      }
    }
    if (!pluginId || !commandId) throw new Error("Usage: openpets plugin run <plugin-id> <command-id> [--args-json <json|->]");
    const result = await client.runPluginCommand(pluginId, commandId, commandArgs);
    if (json) writeJson(io, result);
    else io.stdout(`Executed ${pluginId}:${commandId}\n`);
    return true;
  }

  if (subcommand === "reset-data") {
    const json = rest.includes("--json");
    const pluginId = rest.find((arg) => !arg.startsWith("-"));
    if (!pluginId) throw new Error("Usage: openpets plugin reset-data <plugin-id> [--json]");
    const result = await client.resetPluginData(pluginId);
    if (json) writeJson(io, result);
    else io.stdout(`Reset data for plugin: ${pluginId}\n`);
    return true;
  }

  return false;
}

const settingsFlagAliases: Readonly<Record<string, string>> = {
  "pet-scale": "petScale",
  "scale": "petScale",
  "hud-scale": "hudScale",
  "bubble-scale": "bubbleScale",
  "bubble-duration": "bubbleDurationScale",
  "bubble-duration-scale": "bubbleDurationScale",
  "bubble-theme": "bubbleTheme",
  "bubble-text-size": "bubbleTextScale",
  "bubble-text-scale": "bubbleTextScale",
  "bubble-style": "bubbleStyle",
  "bubble-accent": "bubbleAccent",
  "bubble-font": "bubbleFont",
  "speech-bubbles": "speechBubblesEnabled",
  "motion-speed": "motionPlaybackSpeed",
  "motion-playback-speed": "motionPlaybackSpeed",
  "liveliness": "petLiveliness",
  "cursor-gaze": "idleCursorGazeEnabled",
  "idle-cursor-gaze": "idleCursorGazeEnabled",
  "cartoon-effects": "petFeelingsEnabled",
  "gravity": "petGravityEnabled",
  "bounciness": "petBounciness",
  "floor-friction": "petFloorFriction",
  "confinement": "petConfinementEnabled",
  "cross-display": "petCrossDisplayEnabled",
  "pet-pool": "petPoolEnabled",
  "pet-pool-order": "petPoolOrder",
  "theme": "appearanceTheme",
  "appearance-theme": "appearanceTheme",
  "locale": "locale",
  "open-on-launch": "openDefaultPetOnLaunch",
  "show-chat-button": "showChatButton",
  "show-talk-button": "showTalkButton",
  "buttons-position": "petButtonsPosition",
  "buttons-size": "petButtonsSize",
  "voice-shortcut": "voiceAssistantShortcut",
  "chat-shortcut": "chatShortcut",
  "toggle-shortcut": "petToggleShortcut",
  "auto-update-app": "autoUpdateApp",
  "auto-update-plugins": "autoUpdatePlugins",
  "auto-update-pets": "autoUpdatePets",
  "update-channel": "appUpdateChannel",
  "allow-audio": "allowPluginAudio",
  "allow-plugin-audio": "allowPluginAudio",
  "allow-voice": "allowPluginVoice",
  "allow-plugin-voice": "allowPluginVoice",
  "allow-mic": "allowMicrophone",
  "allow-microphone": "allowMicrophone",
};

function kebabToCamel(input: string): string {
  return input.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

export async function runSettingsCommand(
  args: readonly string[],
  client: OpenPetsPluginDevClient = createOpenPetsClient(),
  io: ManageIo = defaultIo,
): Promise<void> {
  const [subcommand, ...rest] = args;
  if (!subcommand || subcommand === "--help" || subcommand === "-h" || hasHelpFlag(rest)) {
    printSettingsUsage(io);
    return;
  }

  if (subcommand === "get") {
    const unknown = rest.find((arg) => arg !== "--json");
    if (unknown) throw new Error(`Unknown settings get option: ${unknown}`);
    const result = await client.getSettings();
    writeJson(io, result);
    return;
  }

  if (subcommand === "set") {
    const patch: Record<string, unknown> = {};
    let quietHoursPatch: Record<string, unknown> | null = null;
    let jsonOutput = false;

    const setQuietField = (field: "enabled" | "start" | "end", value: unknown): void => {
      if (!quietHoursPatch) {
        quietHoursPatch = typeof patch.quietHours === "object" && patch.quietHours !== null
          ? { ...(patch.quietHours as Record<string, unknown>) }
          : {};
      }
      quietHoursPatch[field] = value;
      patch.quietHours = quietHoursPatch;
    };

    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i]!;
      if (arg === "--json") {
        jsonOutput = true;
        if (isJsonPayloadToken(rest[i + 1])) {
          Object.assign(patch, parseJsonObjectArg(rest[i + 1]!, "--json", io));
          i += 1;
        }
      } else if (arg.startsWith("--json=")) {
        jsonOutput = true;
        Object.assign(patch, parseJsonObjectArg(arg.slice("--json=".length), "--json", io));
      } else if (arg === "--patch") {
        Object.assign(patch, parseJsonObjectArg(readNextValue(rest, i, "--patch"), "--patch", io));
        i += 1;
      } else if (arg.startsWith("--patch=")) {
        Object.assign(patch, parseJsonObjectArg(arg.slice("--patch=".length), "--patch", io));
      } else if (arg.startsWith("--")) {
        const eq = arg.indexOf("=");
        const rawFlag = eq >= 0 ? arg.slice(2, eq) : arg.slice(2);
        const rawVal = eq >= 0 ? arg.slice(eq + 1) : readNextValue(rest, i, arg);
        if (eq < 0) i += 1;
        if (rawFlag === "quiet-hours" || rawFlag === "quiet-hours-enabled") {
          setQuietField("enabled", parseBooleanFlag(rawVal, `--${rawFlag}`));
        } else if (rawFlag === "quiet-start" || rawFlag === "quiet-hours-start") {
          setQuietField("start", rawVal);
        } else if (rawFlag === "quiet-end" || rawFlag === "quiet-hours-end") {
          setQuietField("end", rawVal);
        } else {
          const targetKey = settingsFlagAliases[rawFlag] ?? kebabToCamel(rawFlag);
          patch[targetKey] = parseScalarValue(rawVal);
        }
      } else {
        throw new Error(`Unexpected argument for settings set: ${arg}`);
      }
    }

    if (Object.keys(patch).length === 0) {
      throw new Error("Provide at least one setting via --key value or --json '{...}'.");
    }

    const result = await client.setSettings(patch);
    if (jsonOutput) writeJson(io, result);
    else io.stdout(`Updated OpenPets settings (${Object.keys(patch).join(", ")}).\n`);
    return;
  }

  throw new Error(`Unknown settings subcommand: ${subcommand}. Run \`openpets settings --help\` for options.`);
}

export async function runProviderCommand(
  args: readonly string[],
  client: OpenPetsPluginDevClient = createOpenPetsClient(),
  io: ManageIo = defaultIo,
): Promise<void> {
  const [subcommand, ...rest] = args;
  if (!subcommand || subcommand === "--help" || subcommand === "-h" || hasHelpFlag(rest)) {
    printProviderUsage(io);
    return;
  }

  if (subcommand === "list" || subcommand === "ls") {
    const unknown = rest.find((arg) => arg !== "--json");
    if (unknown) throw new Error(`Unknown provider list option: ${unknown}`);
    const result = await client.listProviders();
    writeJson(io, result);
    return;
  }

  if (subcommand === "save") {
    const input: Record<string, unknown> = {};
    let jsonOutput = false;
    const env = io.env ?? process.env;

    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i]!;
      if (arg === "--json") {
        jsonOutput = true;
        if (isJsonPayloadToken(rest[i + 1])) {
          Object.assign(input, parseJsonObjectArg(rest[i + 1]!, "--json", io));
          i += 1;
        }
      } else if (arg.startsWith("--json=")) {
        jsonOutput = true;
        Object.assign(input, parseJsonObjectArg(arg.slice("--json=".length), "--json", io));
      } else if (arg === "--id") { input.profileId = readNextValue(rest, i, "--id"); i += 1; }
      else if (arg.startsWith("--id=")) input.profileId = arg.slice("--id=".length);
      else if (arg === "--label") { input.label = readNextValue(rest, i, "--label"); i += 1; }
      else if (arg.startsWith("--label=")) input.label = arg.slice("--label=".length);
      else if (arg === "--adapter") { input.adapter = readNextValue(rest, i, "--adapter"); i += 1; }
      else if (arg.startsWith("--adapter=")) input.adapter = arg.slice("--adapter=".length);
      else if (arg === "--model") { input.model = readNextValue(rest, i, "--model"); i += 1; }
      else if (arg.startsWith("--model=")) input.model = arg.slice("--model=".length);
      else if (arg === "--realtime-model") { input.realtimeModel = readNextValue(rest, i, "--realtime-model"); i += 1; }
      else if (arg.startsWith("--realtime-model=")) input.realtimeModel = arg.slice("--realtime-model=".length);
      else if (arg === "--base-url") { input.baseUrl = readNextValue(rest, i, "--base-url"); i += 1; }
      else if (arg.startsWith("--base-url=")) input.baseUrl = arg.slice("--base-url=".length);
      else if (arg === "--voice") { input.voice = readNextValue(rest, i, "--voice"); i += 1; }
      else if (arg.startsWith("--voice=")) input.voice = arg.slice("--voice=".length);
      else if (arg === "--roles") {
        input.activatedRoles = readNextValue(rest, i, "--roles").split(",").map((item) => item.trim()).filter(Boolean);
        i += 1;
      } else if (arg.startsWith("--roles=")) {
        input.activatedRoles = arg.slice("--roles=".length).split(",").map((item) => item.trim()).filter(Boolean);
      } else if (arg === "--api-key-env") {
        const varName = readNextValue(rest, i, "--api-key-env");
        i += 1;
        const secret = env[varName];
        if (!secret) throw new Error(`Environment variable ${varName} is not set or empty.`);
        input.credentialValue = secret;
      } else if (arg.startsWith("--api-key-env=")) {
        const varName = arg.slice("--api-key-env=".length);
        const secret = env[varName];
        if (!secret) throw new Error(`Environment variable ${varName} is not set or empty.`);
        input.credentialValue = secret;
      } else {
        throw new Error(`Unknown provider save option: ${arg}`);
      }
    }

    if (!input.profileId && !input.id) {
      throw new Error("Usage: openpets provider save --id <profile-id> --adapter <adapter> --model <model> ...");
    }
    const result = await client.saveProvider(input);
    if (jsonOutput) writeJson(io, result);
    else io.stdout(`Saved provider profile: ${String(input.profileId ?? input.id)}\n`);
    return;
  }

  if (subcommand === "select") {
    let role: "text" | "stt" | "tts" | undefined;
    let profileId: string | undefined;
    let json = false;

    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i]!;
      if (arg === "--json") json = true;
      else if (arg === "--role") {
        const val = readNextValue(rest, i, "--role");
        i += 1;
        if (val !== "text" && val !== "stt" && val !== "tts") throw new Error(`Invalid provider role: ${val}`);
        role = val;
      } else if (arg.startsWith("--role=")) {
        const val = arg.slice("--role=".length);
        if (val !== "text" && val !== "stt" && val !== "tts") throw new Error(`Invalid provider role: ${val}`);
        role = val;
      } else if (arg.startsWith("-")) {
        throw new Error(`Unknown provider select option: ${arg}`);
      } else if (!profileId) {
        profileId = arg;
      } else {
        throw new Error(`Unexpected argument for provider select: ${arg}`);
      }
    }
    if (!role || !profileId) {
      throw new Error("Usage: openpets provider select --role text|stt|tts <profile-id|none>");
    }
    const selected = profileId === "none" || profileId === "null" ? null : profileId;
    const result = await client.selectProvider(role, selected);
    if (json) writeJson(io, result);
    else io.stdout(`Selected ${selected ?? "none"} for ${role}.\n`);
    return;
  }

  if (subcommand === "test") {
    const json = rest.includes("--json");
    const profileId = rest.find((arg) => !arg.startsWith("-"));
    if (!profileId) throw new Error("Usage: openpets provider test <profile-id> [--json]");
    const result = await client.testProvider(profileId);
    if (json) writeJson(io, result);
    else io.stdout(`Provider ${profileId} test passed (${String(result.kind ?? "ok")}${result.detail ? `: ${String(result.detail)}` : ""}).\n`);
    return;
  }

  if (subcommand === "delete" || subcommand === "remove") {
    const json = rest.includes("--json");
    const profileId = rest.find((arg) => !arg.startsWith("-"));
    if (!profileId) throw new Error("Usage: openpets provider delete <profile-id> [--json]");
    const result = await client.deleteProvider(profileId);
    if (json) writeJson(io, result);
    else io.stdout(`Deleted provider profile: ${profileId}\n`);
    return;
  }

  throw new Error(`Unknown provider subcommand: ${subcommand}. Run \`openpets provider --help\` for options.`);
}

export function formatCliErrorForJson(error: unknown): string {
  const code = error instanceof OpenPetsClientError ? error.code : "cli_error";
  const message = error instanceof Error ? error.message : String(error);
  return `${JSON.stringify({ ok: false, code, message }, null, 2)}\n`;
}
