import { getPluginService } from "../plugins/plugin-service.js";
import { getCompanionSnapshot, setPluginPresenter } from "../state/companions-state.js";
import {
  notifyCompanionsRefresh,
  notifyDashboardRefresh,
  notifyPluginRecordsRefresh,
} from "../shared/shell-ui-port.js";
import { IpcProtocolError } from "./local-ipc-protocol.js";
import {
  resolveCompanionTarget,
  runTrackedMutation,
  summarizePatchKeys,
  type LocalIpcManagementHandlers,
} from "./local-ipc-management-shared.js";

export type LocalIpcPluginHandlers = Pick<
  LocalIpcManagementHandlers,
  | "searchPluginMarketplace"
  | "inspectPlugin"
  | "installPlugin"
  | "updatePlugin"
  | "uninstallPlugin"
  | "setPluginEnabled"
  | "setPluginConfig"
  | "setPluginPresenter"
  | "runPluginCommand"
  | "resetPluginData"
>;

export function createLocalIpcPluginHandlers(): LocalIpcPluginHandlers {
  return {
    searchPluginMarketplace: async (query) => {
      const service = getPluginService();
      const installedSnapshot = await service.getSnapshot();
      const installedById = new Map(installedSnapshot.plugins.map((plugin) => [plugin.id, plugin]));
      const page = await service.getMarketplacePlugins({
        q: query.query,
        category: query.category,
        limit: query.limit ?? 50,
      });
      return {
        ok: true,
        total: page.total,
        plugins: page.plugins.map((item) => {
          const installed = installedById.get(item.id);
          return {
            id: item.id,
            name: item.name,
            description: item.description,
            category: item.category,
            tags: item.tags,
            version: item.version,
            permissions: item.permissions,
            downloads: item.downloadCount,
            hearts: item.heartCount,
            publisherType: item.publisher.publisherType,
            installed: Boolean(installed),
            enabled: installed?.enabled ?? false,
            bundled: installed?.bundled === true,
          };
        }),
      };
    },

    inspectPlugin: async (pluginId) => {
      const service = getPluginService();
      const snapshot = await service.getSnapshot();
      const companions = getCompanionSnapshot();
      const installed = snapshot.plugins.find((item) => item.id === pluginId);

      if (installed) {
        const inspector = service.runtime.getInspectorState(pluginId);
        const logs = service.runtime.getPluginLogs(pluginId, { limit: 30 });
        return {
          ok: true,
          installed: true,
          plugin: {
            id: installed.id,
            name: installed.name,
            description: installed.description,
            version: installed.version,
            source: installed.source,
            bundled: installed.bundled === true,
            enabled: installed.enabled,
            presenterCompanionId: companions.pluginPresenters[installed.id] ?? null,
            approvedPermissions: installed.approvedPermissions,
            runtime: installed.runtime,
            sdkVersion: installed.sdkVersion,
            configSchema: installed.configSchema ?? {},
            effectiveConfig: installed.effectiveConfig ?? {},
            configErrors: installed.configErrors ?? [],
            commands: installed.commands ?? [],
            status: installed.status,
            readme: installed.readme,
            brokenReason: installed.brokenReason,
            lastReloadError: installed.lastReloadError,
            lastError: inspector.lastError,
            recentLogs: logs,
          },
        };
      }

      const detail = await service.getMarketplacePlugin(pluginId);
      return {
        ok: true,
        installed: false,
        plugin: {
          id: detail.id,
          name: detail.name,
          description: detail.description,
          category: detail.category,
          tags: detail.tags,
          publisherType: detail.publisher.publisherType,
          downloads: detail.downloadCount,
          hearts: detail.heartCount,
          version: detail.version,
          permissions: detail.permissions,
          sdkVersion: detail.sdkVersion,
          changelog: detail.changelog,
          readme: detail.readme,
        },
      };
    },

    installPlugin: async (pluginId) => runTrackedMutation("plugins.install", `Installed plugin ${pluginId}`, async () => {
      const result = await getPluginService().installCatalog(pluginId, { autoApprove: true });
      notifyPluginRecordsRefresh();
      if (!result.ok) throw new IpcProtocolError("plugin_install_failed", result.error);
      const installed = result.snapshot.plugins.find((item) => item.id === pluginId);
      return {
        ok: true,
        pluginId,
        version: installed?.version,
        enabled: installed?.enabled ?? true,
        installed: true,
      };
    }),

    updatePlugin: async (pluginId) => runTrackedMutation("plugins.update", `Updated plugin ${pluginId}`, async () => {
      const result = await getPluginService().updateCatalog(pluginId, { autoApprove: true });
      notifyPluginRecordsRefresh();
      if (!result.ok) throw new IpcProtocolError("plugin_update_failed", result.error);
      const updated = result.snapshot.plugins.find((item) => item.id === pluginId);
      return {
        ok: true,
        pluginId,
        version: updated?.version,
        enabled: updated?.enabled ?? true,
        updated: true,
      };
    }),

    uninstallPlugin: async (pluginId) => runTrackedMutation("plugins.uninstall", `Uninstalled plugin ${pluginId}`, async () => {
      const result = await getPluginService().uninstall(pluginId);
      notifyPluginRecordsRefresh();
      if (!result.ok) throw new IpcProtocolError("plugin_uninstall_failed", result.error);
      return { ok: true, pluginId, uninstalled: true };
    }),

    setPluginEnabled: async (pluginId, enabled) => runTrackedMutation(
      "plugins.set-enabled",
      `${enabled ? "Enabled" : "Disabled"} plugin ${pluginId}`,
      async () => {
        const result = await getPluginService().setEnabled(pluginId, enabled);
        notifyPluginRecordsRefresh();
        if (!result.ok) throw new IpcProtocolError("plugin_toggle_failed", result.error);
        const updated = result.snapshot.plugins.find((item) => item.id === pluginId);
        return { ok: true, pluginId, enabled: updated?.enabled ?? enabled };
      },
    ),

    setPluginConfig: async (pluginId, config, mode) => runTrackedMutation(
      "plugins.config.set",
      `Configured plugin ${pluginId} (${summarizePatchKeys(config) || mode})`,
      async () => {
        const service = getPluginService();
        const result = mode === "merge"
          ? await service.mergeConfig(pluginId, config)
          : await service.saveConfig(pluginId, config);
        notifyPluginRecordsRefresh();
        if (!result.ok) throw new IpcProtocolError("plugin_config_failed", result.error);
        const updated = result.snapshot.plugins.find((item) => item.id === pluginId);
        return {
          ok: true,
          pluginId,
          effectiveConfig: updated?.effectiveConfig ?? config,
          configErrors: updated?.configErrors ?? [],
        };
      },
    ),

    setPluginPresenter: async (pluginId, target) => {
      const service = getPluginService();
      const installed = (await service.getSnapshot()).plugins.some((item) => item.id === pluginId);
      if (!installed) {
        throw new IpcProtocolError("not_found", `Plugin is not installed: ${pluginId}`);
      }
      const companion = target === null || target === "primary" ? null : resolveCompanionTarget(target);
      const summary = companion
        ? `Assigned ${pluginId} to ${companion.displayName}`
        : `Assigned ${pluginId} to primary pet`;
      return runTrackedMutation("plugins.presenter.set", summary, async () => {
        const snapshot = setPluginPresenter(pluginId, companion?.id ?? null);
        notifyCompanionsRefresh();
        notifyPluginRecordsRefresh();
        notifyDashboardRefresh();
        return {
          ok: true,
          pluginId,
          presenterCompanionId: snapshot.pluginPresenters[pluginId] ?? null,
        };
      });
    },

    runPluginCommand: async (pluginId, commandId, args) => runTrackedMutation(
      "plugins.command",
      `Ran ${pluginId}:${commandId}`,
      async () => {
        if (typeof commandId !== "string" || !/^[A-Za-z0-9._:-]{1,64}$/.test(commandId)) {
          throw new IpcProtocolError("invalid_params", "Invalid plugin command id.");
        }
        const result = await getPluginService().executeCommand(pluginId, commandId, args);
        notifyPluginRecordsRefresh();
        if (!result.ok) throw new IpcProtocolError("plugin_command_failed", result.error);
        return { ok: true, pluginId, commandId, executed: true };
      },
    ),

    resetPluginData: async (pluginId) => runTrackedMutation(
      "plugins.reset-data",
      `Reset storage data for ${pluginId}`,
      async () => {
        const result = await getPluginService().resetPluginData(pluginId);
        notifyPluginRecordsRefresh();
        if (!result.ok) throw new IpcProtocolError("plugin_reset_failed", result.error);
        return { ok: true, pluginId, reset: true };
      },
    ),
  };
}
