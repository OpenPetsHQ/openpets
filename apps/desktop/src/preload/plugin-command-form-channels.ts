export const COMMAND_FORM_TOKEN_ARG_PREFIX = "--openpets-command-form-token=";

const commandFormTokenPattern = /^[a-zA-Z0-9_-]{8,128}$/;

export interface PluginCommandFormChannels {
  readonly submitChannel: string;
  readonly resizeChannel: string;
}

export function isValidPluginCommandFormToken(token: string): boolean {
  return commandFormTokenPattern.test(token);
}

/** Derives the authenticated submit and resize IPC channels from a main-supplied form token. */
export function buildPluginCommandFormChannels(token: string): PluginCommandFormChannels {
  if (!isValidPluginCommandFormToken(token)) {
    throw new Error("Invalid plugin command form token.");
  }
  return {
    submitChannel: `openpets:plugin-command-form:${token}:submit`,
    resizeChannel: `openpets:plugin-command-form:${token}:resize`,
  };
}

/** Extracts and validates the command-form channels from preload process arguments. */
export function resolvePluginCommandFormChannels(argv: readonly string[]): PluginCommandFormChannels | null {
  const tokenArg = argv.find((arg) => arg.startsWith(COMMAND_FORM_TOKEN_ARG_PREFIX));
  if (!tokenArg) return null;
  const token = tokenArg.slice(COMMAND_FORM_TOKEN_ARG_PREFIX.length);
  if (!isValidPluginCommandFormToken(token)) return null;
  return buildPluginCommandFormChannels(token);
}
