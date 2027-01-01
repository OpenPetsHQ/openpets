import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  type IpcMainEvent,
} from "electron";

import { getAppStateSnapshot } from "../state/state-store.js";
import { getCompanionSnapshot, updateCompanion } from "../state/companions-state.js";
import { getHudScaleForPetScale, petScaleOptions, type PetScaleValue } from "../state/app-state-core.js";
import { isPetFlippedHorizontally, togglePetHorizontalFlip, updatePreferences } from "../state/preferences-state.js";
import { isFocusActionAvailable } from "../platform/capabilities.js";
import { t } from "../i18n/index.js";
import { error as logError, info } from "../shared/logger.js";
import {
  executeDefaultPetPluginCommand,
  executeDefaultPetPluginMenuSelect,
  getDefaultPetPluginCommands,
  getDefaultPetPluginMenuItems,
} from "../plugins/plugin-service.js";
import { refreshAllPetWindows, refreshPetWindowsForPetId } from "./pet-window-refresh.js";
import { notifyDashboardRefresh, requestOpenControlCenterPet, requestOpenControlCenterRoute, requestOpenControlCenterTarget } from "../shared/shell-ui-port.js";
import { buildAccessoriesMenuItem } from "./pet-accessory-menu.js";
import { getPetWardrobeSnapshot, updatePetWardrobe } from "./pet-wardrobe.js";
import { defaultOutfitId } from "@open-pets/pet-format/wardrobe";
import { getPetActivities, playPetActivity } from "./pet-activities.js";
import { commandPetClockwork, getPetClockworkState } from "./pet-clockwork.js";
import { getPetFetchMenuState, startPetFetch, endPetFetch } from "./pet-fetch.js";
import { getAppLauncherService } from "../app-launcher/app-launcher-runtime.js";
import type { AppLauncherMenuEntry } from "../app-launcher/app-launcher-service.js";
import { isCurrentLayerShellMenuSelection } from "../platform/layer-shell-menu-selection.js";
import { getMenuIconFromDataUrl, loadMenuIcons } from "../app/menu-icons.js";
import { setPluginInvokedCompanion } from "../plugins/plugin-companion-target.js";
import { hasOpenPluginCommandForm, openPluginCommandForm } from "./pet-command-form-window.js";

export { hasOpenPluginCommandForm };

export function installPetContextMenu(
  window: BrowserWindow,
  action: {
    readonly label: string;
    readonly click: () => void;
    /** Persistent user-owned companion: gets the full consumer menu. */
    readonly companion?: boolean;
    readonly petId?: string;
    readonly focusSessionWindow?: () => void;
  },
  shouldUseLayerShellBackend: () => boolean,
): void {
  const webContents = window.webContents;
  let layerShellClicks: Array<{ readonly click: () => void; readonly enabled: boolean }> = [];
  let layerShellMenuId = 0;

  const handleContextMenu = (event: Electron.Event, params: Electron.ContextMenuParams): void => {
    event.preventDefault();
    if (window.isDestroyed()) return;
    const menuId = ++layerShellMenuId;
    layerShellClicks = [];
    if (shouldUseLayerShellBackend()) {
      void buildPetContextMenuTemplate(action, window).then((template) => {
        if (menuId !== layerShellMenuId || window.isDestroyed()) return;
        let nextClickIndex = 0;
        const flatten = (items: readonly Electron.MenuItemConstructorOptions[], parentEnabled = true): unknown[] => items.map((item) => {
          if (item.type === "separator") {
            return { type: "separator" };
          }

          const label = item.type === "checkbox"
            ? `${item.checked ? "✓ " : "  "}${item.label ?? ""}`
            : item.label;
          const enabled = parentEnabled && item.enabled !== false;
          const out: {
            label?: string;
            submenu?: unknown[];
            clickIndex?: number;
            type?: string;
            checked?: boolean;
            enabled?: boolean;
          } = {
            label,
            ...(item.type ? { type: item.type } : {}),
            ...(item.checked !== undefined ? { checked: item.checked } : {}),
            enabled,
          };
          if (item.submenu) {
            out.submenu = flatten(item.submenu as readonly Electron.MenuItemConstructorOptions[], enabled);
          }
          if (typeof item.click === "function") {
            out.clickIndex = nextClickIndex++;
            layerShellClicks.push({ click: item.click as unknown as () => void, enabled });
          }
          return out;
        });
        webContents.send("openpets:pet-menu-data", {
          menuId,
          x: params.x,
          y: params.y,
          items: flatten(template),
        });
      }).catch((error: unknown) => {
        logError(
          "pet.window",
          "layer-shell context menu build failed",
          error instanceof Error ? error : { error },
        );
      });
      return;
    }
    void buildPetContextMenuTemplate(action, window)
      .then((template) => Menu.buildFromTemplate(template).popup({ window }))
      .catch((error) => {
        logError("pet.window", "context menu build failed", error);
        Menu.buildFromTemplate([
          { label: action.label, click: action.click },
        ]).popup({ window });
      });
  };

  const handleLayerShellSelect = (event: IpcMainEvent, selection: unknown): void => {
    if (event.sender !== webContents || !shouldUseLayerShellBackend()) {
      return;
    }
    if (!isCurrentLayerShellMenuSelection(selection, layerShellMenuId)) return;
    const click = layerShellClicks[selection.index];
    layerShellClicks = [];
    if (click?.enabled) {
      click.click();
    }
  };

  webContents.on("context-menu", handleContextMenu);
  ipcMain.on("openpets:pet-menu-select", handleLayerShellSelect);
  window.once("closed", () => {
    if (!webContents.isDestroyed()) {
      webContents.off("context-menu", handleContextMenu);
    }
    ipcMain.removeListener("openpets:pet-menu-select", handleLayerShellSelect);
  });
}

function handlePetHorizontalFlipToggle(petId: string): void {
  const flipped = togglePetHorizontalFlip(petId);
  info("pet.window", "pet horizontal flip toggled", { petId, flipped });
  refreshPetWindowsForPetId(petId, "flip");
}

export function handlePetScaleChange(scale: PetScaleValue): void {
  const previousPreferences = getAppStateSnapshot().preferences;
  const hudScale = getHudScaleForPetScale(scale);
  if (scale === previousPreferences.petScale && hudScale === previousPreferences.hudScale) {
    return;
  }

  updatePreferences({ petScale: scale, hudScale });
  info("pet.window", "pet and HUD scale changed from context menu", {
    petScale: scale,
    hudScale,
    previousPetScale: previousPreferences.petScale,
    previousHudScale: previousPreferences.hudScale,
  });
  refreshAllPetWindows("scale change");
}

/** Outfit picker for pets with a wardrobe; null when the pet has none. */
async function buildOutfitMenuItem(
  petId: string,
  icon: Electron.NativeImage | undefined,
): Promise<Electron.MenuItemConstructorOptions | null> {
  let wardrobe: Awaited<ReturnType<typeof getPetWardrobeSnapshot>>;
  try {
    wardrobe = await getPetWardrobeSnapshot(petId);
  } catch (error) {
    logError("pet.wardrobe", "outfit menu unavailable", error instanceof Error ? error : { error });
    return null;
  }
  if (!wardrobe) return null;
  const outfitName = (id: string): string => wardrobe.outfits.find((outfit) => outfit.id === id)?.displayName ?? t("pet.menu.outfitDefault");
  const choose = (outfit: string) => (): void => {
    void updatePetWardrobe(petId, { outfit }).catch((error: unknown) => {
      logError("pet.wardrobe", "outfit menu choice failed", error instanceof Error ? error : { error });
    });
  };
  const outfitItem = (id: string, label: string): Electron.MenuItemConstructorOptions => ({
    label,
    type: "checkbox",
    checked: wardrobe.choice === id,
    click: choose(id),
  });
  return {
    label: t("pet.menu.outfit"),
    ...(icon ? { icon } : {}),
    submenu: [
      { label: t("pet.menu.outfitAuto", { outfit: outfitName(wardrobe.scheduled) }), type: "checkbox", checked: wardrobe.choice === "auto", click: choose("auto") },
      { type: "separator" },
      outfitItem(defaultOutfitId, t("pet.menu.outfitDefault")),
      ...wardrobe.outfits.map((outfit) => {
        if (outfit.unlockState && !outfit.unlockState.unlocked) {
          return {
            label: t("pet.menu.outfitLocked", { outfit: outfit.displayName }),
            enabled: false,
          } satisfies Electron.MenuItemConstructorOptions;
        }
        return outfitItem(outfit.id, outfit.displayName);
      }),
      { type: "separator" },
      {
        label: t("pet.menu.editWardrobe"),
        click: () => {
          requestOpenControlCenterPet(petId, "outfits");
        },
      },
    ],
  };
}

export async function buildPetContextMenuTemplate(
  action: {
    readonly label: string;
    readonly click: () => void;
    /** Persistent user-owned companion: gets the full consumer menu. */
    readonly companion?: boolean;
    readonly petId?: string;
    readonly focusSessionWindow?: () => void;
  },
  window?: BrowserWindow,
): Promise<Electron.MenuItemConstructorOptions[]> {
  const currentPetId = action.petId ?? getAppStateSnapshot().preferences.defaultPetId;
  const isFlipped = isPetFlippedHorizontally(currentPetId);
  const currentScale = getAppStateSnapshot().preferences.petScale;
  const icons = await loadMenuIcons([
    "apps",
    "controlCenter",
    "fetch",
    "flip",
    "focusWindow",
    "hide",
    "outfit",
    "plugin",
    "settings",
    "size",
    "sparkles",
    "wander",
  ] as const);
  type PetMenuIcon = keyof typeof icons;
  const checkboxIcon = (name: PetMenuIcon): { readonly icon?: Electron.NativeImage } => (
    process.platform === "darwin" && icons[name] ? { icon: icons[name] } : {}
  );
  const itemIcon = (name: PetMenuIcon): { readonly icon?: Electron.NativeImage } => (
    icons[name] ? { icon: icons[name] } : {}
  );

  const sizeMenuItem: Electron.MenuItemConstructorOptions = {
    label: t("pet.menu.size"),
    ...itemIcon("size"),
    submenu: petScaleOptions.map((option) => {
      return {
        label: option.label,
        type: "checkbox",
        checked: currentScale === option.value,
        click: () => {
          handlePetScaleChange(option.value);
        },
      };
    }),
  };

  const flipMenuItem: Electron.MenuItemConstructorOptions = {
    label: t("pet.menu.flipHorizontally"),
    ...checkboxIcon("flip"),
    type: "checkbox",
    checked: isFlipped,
    click: () => {
      handlePetHorizontalFlipToggle(currentPetId);
    },
  };
  const [outfitMenuItem, accessoriesMenuItem, tricksMenuItem] = await Promise.all([
    buildOutfitMenuItem(currentPetId, icons.outfit),
    buildAccessoriesMenuItem(currentPetId, icons.outfit),
    buildTricksMenuItem(currentPetId, icons.sparkles),
  ]);

  const fetchMenu = buildFetchMenuSection(currentPetId, icons.fetch);
  const sessionItems = buildFocusSessionMenuItems(action.focusSessionWindow, icons.focusWindow);

  if (!action.companion) {
    const template: Electron.MenuItemConstructorOptions[] = [];
    const liveItems: Electron.MenuItemConstructorOptions[] = [
      ...sessionItems,
      ...(fetchMenu.activeItem ? [fetchMenu.activeItem] : []),
    ];
    if (liveItems.length > 0) {
      template.push(...liveItems, { type: "separator" });
    }
    const playItems: Electron.MenuItemConstructorOptions[] = [
      ...(fetchMenu.startItem ? [fetchMenu.startItem] : []),
      ...(tricksMenuItem ? [tricksMenuItem] : []),
      ...buildClockworkMenuItems(window, icons.sparkles),
    ];
    if (playItems.length > 0) {
      template.push(...playItems, { type: "separator" });
    }
    const appearanceItems = [
      ...(outfitMenuItem ? [outfitMenuItem] : []),
      ...(accessoriesMenuItem ? [accessoriesMenuItem] : []),
      sizeMenuItem,
      flipMenuItem,
    ];
    template.push(
      ...appearanceItems,
      { type: "separator" },
      { label: action.label, ...itemIcon("hide"), click: action.click },
    );
    return template;
  }

  const companion = getCompanionSnapshot().companions.find((record) => record.petId === currentPetId) ?? null;
  const [pluginSections, appLauncher] = await Promise.all([
    buildPluginMenuSections(icons.plugin, companion?.id),
    buildAppLauncherMenuItem(icons.apps, icons.settings),
  ]);

  const template: Electron.MenuItemConstructorOptions[] = [];

  // 1. Live / in-the-moment controls (borrowed session, active fetch, active plugin controls).
  const activePetControls: Electron.MenuItemConstructorOptions[] = [
    ...sessionItems,
    ...(fetchMenu.activeItem ? [fetchMenu.activeItem] : []),
  ];
  if (activePetControls.length > 0) {
    template.push(...activePetControls, { type: "separator" });
  }
  for (const livePluginGroup of pluginSections.liveGroups) {
    template.push(...livePluginGroup, { type: "separator" });
  }

  // 2. Play & tricks for this pet.
  const playItems: Electron.MenuItemConstructorOptions[] = [
    ...(fetchMenu.startItem ? [fetchMenu.startItem] : []),
    ...(tricksMenuItem ? [tricksMenuItem] : []),
    ...buildClockworkMenuItems(window, icons.sparkles),
  ];
  if (playItems.length > 0) {
    template.push(...playItems, { type: "separator" });
  }

  // 3. This pet's look & behavior.
  const petBehaviorItems: Electron.MenuItemConstructorOptions[] = [];
  if (outfitMenuItem) petBehaviorItems.push(outfitMenuItem);
  if (accessoriesMenuItem) petBehaviorItems.push(accessoriesMenuItem);
  petBehaviorItems.push(sizeMenuItem);
  if (companion) {
    petBehaviorItems.push(buildWanderMenuItem(companion.id, companion.roamingEnabled, checkboxIcon("wander").icon));
  }
  petBehaviorItems.push(flipMenuItem);
  template.push(...petBehaviorItems, { type: "separator" });

  // 4. Enabled plugins & configured app launcher.
  const utilityItems: Electron.MenuItemConstructorOptions[] = [
    ...pluginSections.submenus,
    ...(appLauncher ? [appLauncher] : []),
  ];
  if (utilityItems.length > 0) {
    template.push(...utilityItems, { type: "separator" });
  }

  // 5. Manage this pet & Control Center.
  if (companion) {
    template.push(
      {
        label: t("pet.menu.shareMoment"),
        ...itemIcon("sparkles"),
        click: () => {
          requestOpenControlCenterTarget({
            route: "feed",
            feedFilter: "feed",
            feedCompose: true,
            preTaggedPetId: currentPetId,
          });
        },
      },
      {
        label: t("pet.menu.customizeNamed", { name: companion.displayName }),
        ...itemIcon("settings"),
        click: () => {
          openControlCenterPet(currentPetId);
        },
      },
    );
  }
  template.push(
    {
      label: t("pet.menu.openControlCenter"),
      ...itemIcon("controlCenter"),
      click: () => {
        openControlCenterRoute("pets");
      },
    },
    { type: "separator" },
    {
      label: companion ? t("pet.menu.hideNamed", { name: companion.displayName }) : action.label,
      ...itemIcon("hide"),
      click: action.click,
    },
  );
  return template;
}

/** Coding-session focus shortcut, shown only while an integration borrows this pet. */
function buildFocusSessionMenuItems(
  focusSessionWindow: (() => void) | undefined,
  icon: Electron.NativeImage | undefined,
): Electron.MenuItemConstructorOptions[] {
  if (!focusSessionWindow) return [];
  const label = isFocusActionAvailable()
    ? t("pet.menu.focusSessionWindow")
    : t("pet.menu.focusSessionWindowNoA11y");
  return [{ label, ...(icon ? { icon } : {}), click: focusSessionWindow }];
}

/**
 * Fetch is split into an active live control (top of menu while running) and a
 * start action (in the Play & Tricks section when supported).
 */
function buildFetchMenuSection(
  petId: string,
  icon: Electron.NativeImage | undefined,
): {
  readonly activeItem: Electron.MenuItemConstructorOptions | null;
  readonly startItem: Electron.MenuItemConstructorOptions | null;
} {
  const fetchState = getPetFetchMenuState(petId);
  if (!fetchState.supported && !fetchState.active) {
    return { activeItem: null, startItem: null };
  }
  if (fetchState.active) {
    return {
      activeItem: {
        label: t("pet.menu.endFetchBall"),
        ...(icon ? { icon } : {}),
        click: () => {
          endPetFetch(petId);
        },
      },
      startItem: null,
    };
  }
  const blocked = fetchState.blockedReason === "fullscreen";
  return {
    activeItem: null,
    startItem: {
      label: blocked ? t("pet.menu.fetchPausedFullscreen") : t("pet.menu.fetchBall"),
      ...(icon ? { icon } : {}),
      enabled: !blocked,
      click: () => {
        void startPetFetch(petId).catch((error) => {
          logError("pet.window", "start fetch ball failed", error instanceof Error ? error : { error });
        });
      },
    },
  };
}

/** Tricks submenu for pets that declare native activities; null when the pet has none. */
async function buildTricksMenuItem(
  petId: string,
  icon: Electron.NativeImage | undefined,
): Promise<Electron.MenuItemConstructorOptions | null> {
  let snapshot: Awaited<ReturnType<typeof getPetActivities>>;
  try {
    snapshot = await getPetActivities(petId);
  } catch (error) {
    logError("pet.activities", "tricks menu unavailable", error instanceof Error ? error : { error });
    return null;
  }
  if (!snapshot || snapshot.activities.length === 0) {
    return null;
  }

  const items: Electron.MenuItemConstructorOptions[] = snapshot.activities.map((activity) => {
    const blocked = Boolean(snapshot.availabilityReason || activity.availabilityReason);
    return {
      label: activity.displayName,
      enabled: !blocked,
      click: () => {
        void playPetActivity(petId, activity.id).catch((error: unknown) => {
          logError("pet.activities", "trick menu play failed", error instanceof Error ? error : { error });
        });
      },
    };
  });

  items.push(
    { type: "separator" },
    {
      label: t("pet.menu.manageTricks"),
      click: () => {
        openControlCenterPet(petId);
      },
    },
  );

  return {
    label: t("pet.menu.tricks"),
    ...(icon ? { icon } : {}),
    submenu: items,
  };
}

/** Turning the key by menu, for a pet that has one. */
function buildClockworkMenuItems(window: BrowserWindow | undefined, icon: Electron.NativeImage | undefined): Electron.MenuItemConstructorOptions[] {
  const state = window ? getPetClockworkState(window) : "none";
  if (!window || state === "none") return [];
  const isStopped = state === "stopped";
  return [{
    label: t(isStopped ? "pet.menu.windUp" : "pet.menu.windDown"),
    ...(icon ? { icon } : {}),
    click: () => commandPetClockwork(window, isStopped ? "wind-up" : "wind-down"),
  }];
}

function buildWanderMenuItem(
  companionId: string,
  roamingEnabled: boolean,
  icon: Electron.NativeImage | undefined,
): Electron.MenuItemConstructorOptions {
  return {
    label: t("pet.menu.wander"),
    ...(icon ? { icon } : {}),
    type: "checkbox",
    checked: roamingEnabled,
    click: () => {
      try {
        updateCompanion(companionId, { roamingEnabled: !roamingEnabled });
        info("pet.window", "wander toggled from context menu", { companionId, roamingEnabled: !roamingEnabled });
      } catch (error) {
        logError("pet.window", "wander toggle failed", error instanceof Error ? error : { error });
        return;
      }
      notifyDashboardRefresh();
    },
  };
}

function openControlCenterRoute(route: "pets" | "plugins" | "settings"): void {
  requestOpenControlCenterRoute(route);
}

function openControlCenterPet(petId: string): void {
  requestOpenControlCenterPet(petId);
}

/**
 * Global plugin actions split into live root controls (top of menu while active)
 * and per-plugin submenus (grouped with utilities below pet actions).
 */
async function buildPluginMenuSections(
  pluginIcon: Electron.NativeImage | undefined,
  companionId?: string,
): Promise<{
  readonly liveGroups: Electron.MenuItemConstructorOptions[][];
  readonly submenus: Electron.MenuItemConstructorOptions[];
}> {
  const [commands, menuItems] = await Promise.all([
    getDefaultPetPluginCommands(),
    getDefaultPetPluginMenuItems(),
  ]);
  const iconDataUrls = new Map<string, string>();
  for (const command of commands) {
    if (command.pluginIconDataUrl && !iconDataUrls.has(command.pluginId)) {
      iconDataUrls.set(command.pluginId, command.pluginIconDataUrl);
    }
  }
  for (const item of menuItems) {
    if (item.pluginIconDataUrl && !iconDataUrls.has(item.pluginId)) {
      iconDataUrls.set(item.pluginId, item.pluginIconDataUrl);
    }
  }
  const resolvedPluginIcons = new Map<string, Electron.NativeImage | undefined>(
    await Promise.all(
      [...iconDataUrls.entries()].map(async ([pluginId, dataUrl]) => [
        pluginId,
        await getMenuIconFromDataUrl(dataUrl),
      ] as const),
    ),
  );
  const iconForPlugin = (pluginId: string): Electron.NativeImage | undefined => (
    resolvedPluginIcons.get(pluginId) ?? pluginIcon
  );

  // Root-level plugin actions stay grouped per plugin, so live controls from
  // two plugins (e.g. a timer and a focus session) never interleave.
  const topLevel = new Map<string, Electron.MenuItemConstructorOptions[]>();
  const plugins = new Map<string, { name: string; commands: Electron.MenuItemConstructorOptions[] }>();
  const sorted = [...commands].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  for (const command of sorted) {
    const resolvedIcon = iconForPlugin(command.pluginId);
    const item: Electron.MenuItemConstructorOptions = {
      label: command.commandTitle,
      click: () => {
        if (command.form) {
          openPluginCommandForm(command, companionId).catch((error) => {
            logError("pet.window", "plugin command form failed", error);
          });
          return;
        }

        if (companionId) {
          setPluginInvokedCompanion(command.pluginId, companionId);
        }
        executeDefaultPetPluginCommand(command.pluginId, command.commandId).catch((error) => {
          logError("pet.window", "plugin command failed", error);
        });
      },
    };
    if (command.placement === "top" || command.featured) {
      const pluginTopLevel = topLevel.get(command.pluginId) ?? [];
      pluginTopLevel.push(resolvedIcon ? { ...item, icon: resolvedIcon } : item);
      topLevel.set(command.pluginId, pluginTopLevel);
      continue;
    }
    const group = plugins.get(command.pluginId) ?? { name: command.pluginName, commands: [] };
    group.commands.push(item);
    plugins.set(command.pluginId, group);
  }
  // Fully dynamic per-plugin menu sections (ui.menu.setItems).
  for (const item of menuItems) {
    const group = plugins.get(item.pluginId) ?? { name: item.pluginName, commands: [] };
    group.commands.push({
      label: item.title,
      enabled: item.enabled !== false,
      type: item.checked === true ? "checkbox" : "normal",
      checked: item.checked === true ? true : undefined,
      click: () => {
        if (companionId) {
          setPluginInvokedCompanion(item.pluginId, companionId);
        }
        executeDefaultPetPluginMenuSelect(item.pluginId, item.itemId).catch((error) => {
          logError("pet.window", "plugin menu select failed", error);
        });
      },
    });
    plugins.set(item.pluginId, group);
  }

  const submenus: Electron.MenuItemConstructorOptions[] = [];
  for (const [pluginId, plugin] of plugins.entries()) {
    const resolvedIcon = iconForPlugin(pluginId);
    submenus.push({ label: plugin.name, ...(resolvedIcon ? { icon: resolvedIcon } : {}), submenu: plugin.commands });
  }
  return {
    liveGroups: [...topLevel.values()],
    submenus,
  };
}

/** App launcher submenu; hidden until the user adds at least one application in Settings. */
async function buildAppLauncherMenuItem(
  appsIcon: Electron.NativeImage | undefined,
  settingsIcon: Electron.NativeImage | undefined,
): Promise<Electron.MenuItemConstructorOptions | null> {
  let launchers: readonly AppLauncherMenuEntry[] = [];
  try {
    launchers = await getAppLauncherService().listForMenu();
  } catch {
    logError("pet.window", "app launcher settings could not be loaded");
  }

  if (launchers.length === 0) {
    return null;
  }

  const entries: Electron.MenuItemConstructorOptions[] = launchers.map((launcher) => ({
    label: launcher.available
      ? escapeAppLauncherMenuLabel(launcher.name)
      : `${escapeAppLauncherMenuLabel(launcher.name)} — ${t("pet.menu.appLauncherUnavailable")}`,
    enabled: launcher.available,
    click: () => {
      void getAppLauncherService().launch(launcher.id, launcher.targetRevision).catch(() => {
        logError("pet.window", "selected app launcher could not start", { launcherId: launcher.id });
      });
    },
  }));

  entries.push(
    { type: "separator" },
    {
      label: t("pet.menu.appLauncherManage"),
      ...(settingsIcon ? { icon: settingsIcon } : {}),
      click: () => openControlCenterRoute("settings"),
    },
  );

  return {
    label: t("pet.menu.appLauncher"),
    ...(appsIcon ? { icon: appsIcon } : {}),
    submenu: entries,
  };
}

function escapeAppLauncherMenuLabel(name: string): string {
  return process.platform === "win32" ? name.replace(/&/g, "&&") : name;
}
