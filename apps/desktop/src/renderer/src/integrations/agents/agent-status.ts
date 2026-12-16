import type {
  AgentSetupAction,
  AgentSetupSnapshot,
  ClaudeCodeStatus,
  DevinSetupStatus,
  IntegrationStatusTone,
  OpenClawSetupState,
  OpenCodeSetupStatus,
  ZedSetupStatus,
} from "../types.js";

export type AgentsTranslate = (key: string, vars?: Record<string, string | number>) => string;

/** One action button on an agent: what it says, what it runs and what the busy state says. */
export type AgentAction = {
  readonly label: string;
  readonly busyLabel: string;
  readonly action: AgentSetupAction;
};

export const commandModeLabelKeys: Record<AgentSetupSnapshot["commandMode"], string> = {
  published: "integrations.commandMode.published",
  bundled: "integrations.commandMode.bundled",
  local: "integrations.commandMode.local",
};

export function claudeStatusTone(state: ClaudeCodeStatus["state"]): IntegrationStatusTone {
  if (state === "configured") return "green";
  if (state === "error") return "red";
  if (state === "needs_setup" || state === "detected") return "blue";
  return "slate";
}

export function opencodeStatusTone(state: OpenCodeSetupStatus["state"]): IntegrationStatusTone {
  if (state === "configured") return "green";
  if (state === "error") return "red";
  if (state === "needs_setup") return "blue";
  return "slate";
}

export function openclawStatusTone(state: OpenClawSetupState): IntegrationStatusTone {
  if (state === "installed-enabled") return "green";
  if (state === "installed-disabled") return "yellow";
  if (state === "not-installed") return "blue";
  if (state === "invalid" || state === "conflict") return "red";
  if (state === "indeterminate") return "orange";
  return "slate";
}

export function zedStatusTone(state: ZedSetupStatus["state"]): IntegrationStatusTone {
  if (state === "configured") return "green";
  if (state === "error" || state === "conflict") return "red";
  if (state === "disabled" || state === "needs_update") return "orange";
  if (state === "needs_setup") return "blue";
  return "slate";
}

export function devinStatusTone(state: DevinSetupStatus["state"]): IntegrationStatusTone {
  if (state === "configured") return "green";
  if (state === "error" || state === "conflict") return "red";
  if (state === "disabled" || state === "needs_update") return "orange";
  if (state === "needs_setup") return "blue";
  return "slate";
}

export function devinHookStatusTone(state: DevinSetupStatus["hooks"]["cli"]["state"]): IntegrationStatusTone {
  if (state === "configured") return "green";
  if (state === "error") return "red";
  if (state === "needs_update") return "orange";
  return "blue";
}

export function setupOrUpdate(
  status: { readonly state: string; readonly canInstall: boolean; readonly canReplace: boolean },
  installAction: AgentSetupAction,
  replaceAction: AgentSetupAction,
  t: AgentsTranslate,
): AgentAction | null {
  if (status.canInstall) {
    return { label: t("cc.agents.action.setUp"), busyLabel: t("integrations.busy.installing"), action: installAction };
  }
  if (status.state === "needs_update" && status.canReplace) {
    return { label: t("cc.agents.action.update"), busyLabel: t("integrations.busy.replacing"), action: replaceAction };
  }
  return null;
}

export function openclawPrimary(snapshot: AgentSetupSnapshot, t: AgentsTranslate): AgentAction | null {
  const status = snapshot.openclawStatus;
  if (status.canInstall) {
    return { label: t("integrations.openclaw.install"), busyLabel: t("integrations.openclaw.busy.installing"), action: "openclaw-install" };
  }
  if (status.canEnable) {
    return { label: t("integrations.openclaw.enable"), busyLabel: t("integrations.openclaw.busy.enabling"), action: "openclaw-install" };
  }
  return null;
}

export function readStdioMcpServer(
  mcpJson: Record<string, unknown>,
  selectedPetId?: string,
): { readonly command: string; readonly args: readonly string[] } {
  const servers = mcpJson.mcpServers;
  if (typeof servers === "object" && servers !== null && "openpets" in servers) {
    const entry = (servers as Record<string, unknown>).openpets;
    if (typeof entry === "object" && entry !== null) {
      const command = (entry as Record<string, unknown>).command;
      const args = (entry as Record<string, unknown>).args;
      if (
        typeof command === "string"
        && command.length > 0
        && Array.isArray(args)
        && args.length > 0
        && args.every((item) => typeof item === "string" && item.length > 0)
      ) {
        return { command, args };
      }
    }
  }
  return {
    command: "npx",
    args: selectedPetId ? ["-y", "@open-pets/mcp", "--pet", selectedPetId] : ["-y", "@open-pets/mcp"],
  };
}

export function formatCodexTomlSnippet(server: { readonly command: string; readonly args: readonly string[] }): string {
  const argsList = server.args.map((arg) => JSON.stringify(arg)).join(", ");
  return [
    "[mcp_servers.openpets]",
    `command = ${JSON.stringify(server.command)}`,
    `args = [${argsList}]`,
  ].join("\n");
}

export function isWindowsPath(token: string): boolean {
  return /^[A-Za-z]:\\/.test(token) || token.includes("\\");
}

export function formatShellToken(token: string): string {
  if (/^[A-Za-z0-9_./:@=-]+$/.test(token)) {
    return token;
  }
  if (isWindowsPath(token)) {
    return `"${token.replace(/"/g, '\\"')}"`;
  }
  return `'${token.replace(/'/g, "'\\''")}'`;
}

export function formatHttpMcpCommand(server: { readonly command: string; readonly args: readonly string[] }): string {
  const baseArgs: string[] = [];
  for (let index = 0; index < server.args.length; index += 1) {
    const arg = server.args[index];
    if (arg === "--pet") {
      index += 1;
      continue;
    }
    if (arg.startsWith("--pet=")) {
      continue;
    }
    baseArgs.push(arg);
  }
  const commandToken = formatShellToken(server.command);
  const invocation = isWindowsPath(server.command) && commandToken.startsWith("\"")
    ? `& ${commandToken}`
    : commandToken;
  const formattedArgs = [...baseArgs, "--transport", "http", "--port", "7901"]
    .map(formatShellToken)
    .join(" ");
  return `${invocation} ${formattedArgs}`;
}
