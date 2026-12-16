import type { TypedControlCenterRegisterHandle } from "../ipc/control-center-ipc-contract.js";
import type {
  PluginConfigSoundPickResult,
  PluginOverviewActionResult,
  PluginService,
  PluginServiceResult,
} from "../plugins/plugin-service.js";
import { isValidOverviewActionId } from "../plugins/plugin-sdk-overview.js";

export type ControlCenterPluginService = Pick<
  PluginService,
  | "getSnapshot"
  | "setEnabled"
  | "saveConfig"
  | "pickConfigSound"
  | "reload"
  | "refreshLocal"
  | "executeCommand"
  | "loadLocal"
  | "getMarketplacePlugins"
  | "getMarketplacePlugin"
  | "installCatalog"
  | "updateCatalog"
  | "uninstall"
  | "stopLocalOverride"
  | "resetPluginData"
> & {
  readonly getPluginOverview?: PluginService["getPluginOverview"];
  readonly executeOverviewAction?: PluginService["executeOverviewAction"];
  readonly stateStore?: Pick<PluginService["stateStore"], "getRecord">;
  readonly runtime: Pick<PluginService["runtime"], "getInspectorState">;
};

export type ControlCenterPluginIpcLogger = {
  readonly debug: (message: string, fields?: Record<string, unknown>) => void;
  readonly warn: (message: string, fields?: Record<string, unknown>) => void;
  readonly error: (message: string, fields?: Record<string, unknown>) => void;
};

export type ControlCenterPluginIpcDependencies = {
  readonly registerHandle: TypedControlCenterRegisterHandle;
  readonly getPluginService: () => ControlCenterPluginService;
  readonly setInspectedPluginId: (id: string | null) => void;
  readonly revealPathInFolder?: (folderPath: string) => Promise<void> | void;
  readonly logger: ControlCenterPluginIpcLogger;
};

export function installControlCenterPluginIpcHandlers({
  registerHandle,
  getPluginService,
  setInspectedPluginId,
  revealPathInFolder,
  logger,
}: ControlCenterPluginIpcDependencies): void {
  registerHandle("openpets:plugins-snapshot", () => getPluginService().getSnapshot());

  registerHandle("openpets:plugins-set-enabled", async (_event, id: unknown, enabled: unknown): Promise<PluginServiceResult> => {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id) || typeof enabled !== "boolean") return pluginUiError("Invalid plugin enable request.");
    return getPluginService().setEnabled(id, enabled);
  });

  registerHandle("openpets:plugins-save-config", async (_event, id: unknown, config: unknown): Promise<PluginServiceResult> => {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id) || !isPlainObject(config)) return pluginUiError("Invalid plugin config request.");
    return getPluginService().saveConfig(id, config);
  });

  registerHandle("openpets:plugins-pick-config-sound", async (_event, id: unknown): Promise<PluginConfigSoundPickResult> => {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id)) {
      logger.warn("Plugin sound pick invalid request.", { ok: false, reason: "invalid-plugin-id" });
      return pluginUiSoundError("Invalid plugin sound request.");
    }
    logger.debug("Plugin sound pick requested.", { pluginId: id });
    try {
      const result = await getPluginService().pickConfigSound(id);
      if (result.ok && "sound" in result && result.sound.id) logger.debug("Plugin sound pick succeeded.", { pluginId: id, ok: true, soundId: result.sound.id });
      else if (result.ok) logger.debug("Plugin sound pick canceled.", { pluginId: id, ok: true, canceled: true });
      else logger.warn("Plugin sound pick failed.", { pluginId: id, ok: false, reason: result.error });
      return result;
    } catch (error) {
      logger.error("Plugin sound pick errored.", { pluginId: id, ok: false, reason: error instanceof Error ? error.message : "unknown" });
      throw error;
    }
  });

  registerHandle("openpets:plugins-reload", async (_event, id: unknown): Promise<PluginServiceResult> => {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id)) return pluginUiError("Invalid plugin reload request.");
    return getPluginService().reload(id);
  });

  registerHandle("openpets:plugins-refresh-local", async (_event, id: unknown): Promise<PluginServiceResult> => {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id)) return pluginUiError("Invalid plugin refresh request.");
    return getPluginService().refreshLocal(id);
  });

  registerHandle("openpets:plugins-execute-command", async (_event, id: unknown, commandId: unknown, args: unknown): Promise<PluginServiceResult> => {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id) || typeof commandId !== "string" || !/^[A-Za-z0-9._:-]{1,64}$/.test(commandId) || (args !== undefined && !isPlainObject(args))) return pluginUiError("Invalid plugin command request.");
    return getPluginService().executeCommand(id, commandId, isPlainObject(args) ? args as Record<string, unknown> : undefined);
  });

  registerHandle("openpets:plugins-load-local", (): Promise<PluginServiceResult> => getPluginService().loadLocal());

  registerHandle("openpets:plugins-marketplace-list", async (_event, query: unknown) => {
    if (query !== undefined && !isPlainObject(query)) throw new Error("Invalid marketplace query.");
    return getPluginService().getMarketplacePlugins(query as Parameters<PluginService["getMarketplacePlugins"]>[0]);
  });

  registerHandle("openpets:plugins-marketplace-detail", async (_event, id: unknown) => {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id)) throw new Error("Invalid marketplace plugin id.");
    return getPluginService().getMarketplacePlugin(id);
  });

  registerHandle("openpets:plugins-install-catalog", async (_event, id: unknown): Promise<PluginServiceResult> => {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id)) return pluginUiError("Invalid plugin install request.");
    return getPluginService().installCatalog(id);
  });

  registerHandle("openpets:plugins-update-catalog", async (_event, id: unknown): Promise<PluginServiceResult> => {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id)) return pluginUiError("Invalid plugin update request.");
    return getPluginService().updateCatalog(id);
  });

  registerHandle("openpets:plugins-uninstall", async (_event, id: unknown): Promise<PluginServiceResult> => {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id)) return pluginUiError("Invalid plugin uninstall request.");
    return getPluginService().uninstall(id);
  });

  registerHandle("openpets:plugins-stop-local-override", async (_event, id: unknown): Promise<PluginServiceResult> => {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id)) return pluginUiError("Invalid plugin override request.");
    return getPluginService().stopLocalOverride(id);
  });

  registerHandle("openpets:plugins-reset-data", async (_event, id: unknown): Promise<PluginServiceResult> => {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id)) return pluginUiError("Invalid plugin reset request.");
    return getPluginService().resetPluginData(id);
  });

  registerHandle("openpets:plugins-reveal-folder", async (_event, id: unknown): Promise<void> => {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id)) throw new Error("Invalid plugin folder request.");
    const record = getPluginService().stateStore?.getRecord(id);
    if (!record || record.source !== "local" || !record.sourcePath) {
      throw new Error("Plugin does not have a local source folder.");
    }
    if (!revealPathInFolder) {
      throw new Error("Revealing plugin folders is unavailable.");
    }
    await revealPathInFolder(record.sourcePath);
  });

  registerHandle("openpets:plugins-inspector", async (_event, id: unknown) => {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id)) throw new Error("Invalid plugin inspector request.");
    return getPluginService().runtime.getInspectorState(id);
  });
  registerHandle("openpets:plugins-inspected-id", async (_event, id: unknown) => {
    if (id !== null && (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id))) {
      throw new Error("Invalid inspected plugin ID.");
    }
    setInspectedPluginId(id);
  });

  registerHandle("openpets:plugins-overview", async (_event, id: unknown) => {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id)) {
      throw new Error("Invalid plugin overview request.");
    }
    return getPluginService().getPluginOverview?.(id) ?? null;
  });

  registerHandle("openpets:plugins-overview-action", async (_event, id: unknown, actionId: unknown): Promise<PluginOverviewActionResult> => {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id) || !isValidOverviewActionId(actionId)) {
      return { ok: false, error: "Invalid plugin overview action request.", overview: null, snapshot: { plugins: [] } };
    }
    const service = getPluginService();
    if (!service.executeOverviewAction) {
      return { ok: false, error: "Plugin overview actions are unavailable.", overview: null, snapshot: { plugins: [] } };
    }
    return service.executeOverviewAction(id, actionId);
  });
}

function pluginUiError(error: string): PluginServiceResult {
  return { ok: false, error, snapshot: { plugins: [] } };
}

function pluginUiSoundError(error: string): PluginConfigSoundPickResult {
  return { ok: false, error, snapshot: { plugins: [] } };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}
