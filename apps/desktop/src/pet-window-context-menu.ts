import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  screen,
  type IpcMainEvent,
} from "electron";

import {
  getAppStateSnapshot,
  getCompanionSnapshot,
  getHudScaleForPetScale,
  isPetFlippedHorizontally,
  petScaleOptions,
  togglePetHorizontalFlip,
  updateCompanion,
  updatePreferences,
  type PetScaleValue,
} from "./app-state.js";
import { isFocusActionAvailable } from "./capabilities.js";
import { t } from "./i18n/index.js";
import { error as logError, info } from "./logger.js";
import {
  executeDefaultPetPluginCommand,
  executeDefaultPetPluginMenuSelect,
  getDefaultPetPluginCommands,
  getDefaultPetPluginMenuItems,
} from "./plugin-service.js";
import type { PluginCommandForm } from "./plugin-sdk-bridge.js";
import { escapeHtml } from "./pet-window-render.js";
import { refreshPetWindowsForPetId } from "./pet-window-refresh.js";
import { getPetWardrobeSnapshot, updatePetWardrobe } from "./pet-wardrobe.js";
import { defaultOutfitId } from "@open-pets/pet-format/wardrobe";
import { getPetActivities, playPetActivity } from "./pet-activities.js";
import { getPetFetchMenuState, startPetFetch, endPetFetch } from "./pet-fetch.js";
import { setWindowPosition } from "./window-position.js";
import { getAppLauncherService } from "./app-launcher-runtime.js";
import type { AppLauncherMenuEntry } from "./app-launcher-service.js";
import { isCurrentLayerShellMenuSelection } from "./layer-shell-menu-selection.js";
import { getMenuIconFromDataUrl, loadMenuIcons } from "./menu-icons.js";
import { setPluginInvokedCompanion } from "./plugin-companion-target.js";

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
      void buildPetContextMenuTemplate(action).then((template) => {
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
    void buildPetContextMenuTemplate(action)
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
  void import("./default-pet-controller.js")
    .then(({ refreshDefaultPetContent }) => refreshDefaultPetContent())
    .catch((error) => {
      logError(
        "pet.window",
        "refresh default pet on scale change failed",
        error instanceof Error ? error : { error },
      );
    });
  void import("./agent-pet-controller.js")
    .then(({ refreshAgentPetContent }) => refreshAgentPetContent())
    .catch((error) => {
      logError(
        "pet.window",
        "refresh agent pet on scale change failed",
        error instanceof Error ? error : { error },
      );
    });
  void import("./pinned-pet-controller.js")
    .then(({ refreshPinnedPetContent }) => refreshPinnedPetContent())
    .catch((error) => {
      logError(
        "pet.window",
        "refresh pinned pet on scale change failed",
        error instanceof Error ? error : { error },
      );
    });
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
          import("./windows.js")
            .then(({ openControlCenterWindowTarget }) => openControlCenterWindowTarget({ route: "pets", petId }))
            .catch((error: unknown) => logError("pet.window", "open wardrobe failed", error instanceof Error ? error : { error }));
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
  const [outfitMenuItem, tricksMenuItem] = await Promise.all([
    buildOutfitMenuItem(currentPetId, icons.outfit),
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
    ];
    if (playItems.length > 0) {
      template.push(...playItems, { type: "separator" });
    }
    const appearanceItems = outfitMenuItem
      ? [outfitMenuItem, sizeMenuItem, flipMenuItem]
      : [sizeMenuItem, flipMenuItem];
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
  ];
  if (playItems.length > 0) {
    template.push(...playItems, { type: "separator" });
  }

  // 3. This pet's look & behavior.
  const petBehaviorItems: Electron.MenuItemConstructorOptions[] = [];
  if (outfitMenuItem) petBehaviorItems.push(outfitMenuItem);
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
    template.push({
      label: t("pet.menu.customizeNamed", { name: companion.displayName }),
      ...itemIcon("settings"),
      click: () => {
        openControlCenterPet(currentPetId);
      },
    });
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
      import("./windows.js")
        .then(({ broadcastDashboardRefresh }) => broadcastDashboardRefresh())
        .catch((error: unknown) => {
          logError("pet.window", "refresh after wander toggle failed", error instanceof Error ? error : { error });
        });
    },
  };
}

function openControlCenterRoute(route: "pets" | "plugins" | "settings"): void {
  import("./windows.js")
    .then(({ openControlCenterWindow }) => openControlCenterWindow(route))
    .catch((error) => {
      logError("pet.window", "open control center failed", error);
    });
}

function openControlCenterPet(petId: string): void {
  import("./windows.js")
    .then(({ openControlCenterWindowTarget }) => openControlCenterWindowTarget({ route: "pets", petId }))
    .catch((error: unknown) => {
      logError("pet.window", "open pet in control center failed", error instanceof Error ? error : { error });
    });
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

const openCommandFormCounts = new Map<string, number>();

export function hasOpenPluginCommandForm(pluginId: string): boolean {
  return (openCommandFormCounts.get(pluginId) ?? 0) > 0;
}

async function openPluginCommandForm(
  command: {
    readonly pluginId: string;
    readonly commandId: string;
    readonly commandTitle: string;
    readonly form?: PluginCommandForm;
  },
  companionId?: string,
): Promise<void> {
  if (!command.form) {
    return;
  }

  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) ?? screen.getPrimaryDisplay();
  const maxWidth = Math.max(420, display.workArea.width - 48);
  const maxHeight = Math.max(360, display.workArea.height - 48);
  const width = Math.min(620, maxWidth);
  const height = Math.min(Math.max(380, estimatePluginCommandFormHeight(command.form)), maxHeight);
  const window = new BrowserWindow({
    title: command.commandTitle,
    width,
    height,
    x: Math.round(display.workArea.x + (display.workArea.width - width) / 2),
    y: Math.round(display.workArea.y + (display.workArea.height - height) / 2),
    resizable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    parent: BrowserWindow.getFocusedWindow() ?? undefined,
    modal: false,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      preload: `${app.getAppPath()}/plugin-command-form-preload.cjs`,
    },
  });
  window.setMenu(null);
  window.webContents.setWindowOpenHandler(() => {
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event) => {
    event.preventDefault();
  });
  const token = `plugin-command-form-${window.id}`;
  const resizeToken = `plugin-command-form-resize-${window.id}`;
  ipcMain.handle(token, async (event, values: unknown) => {
    if (event.sender !== window.webContents) {
      throw new Error("Invalid command form sender.");
    }
    if (companionId) {
      setPluginInvokedCompanion(command.pluginId, companionId);
    }
    const result = await executeDefaultPetPluginCommand(
      command.pluginId,
      command.commandId,
      isRecord(values) ? values : {},
    );
    if (!window.isDestroyed()) {
      window.close();
    }
    return result;
  });
  ipcMain.on(resizeToken, (event, size: unknown) => {
    if (event.sender !== window.webContents || window.isDestroyed() || !isRecord(size)) {
      return;
    }
    const nextWidth = clampNumber(Number(size.width), 420, maxWidth);
    const nextHeight = clampNumber(Number(size.height), 260, maxHeight);
    const [currentWidth, currentHeight] = window.getContentSize();
    if (Math.abs(currentWidth - nextWidth) < 8 && Math.abs(currentHeight - nextHeight) < 8) {
      return;
    }
    window.setContentSize(Math.round(nextWidth), Math.round(nextHeight));
    const bounds = window.getBounds();
    const nextX = Math.min(
      Math.max(bounds.x, display.workArea.x),
      display.workArea.x + display.workArea.width - bounds.width,
    );
    const nextY = Math.min(
      Math.max(bounds.y, display.workArea.y),
      display.workArea.y + display.workArea.height - bounds.height,
    );
    if (nextX !== bounds.x || nextY !== bounds.y) {
      setWindowPosition(window, nextX, nextY);
    }
  });
  openCommandFormCounts.set(command.pluginId, (openCommandFormCounts.get(command.pluginId) ?? 0) + 1);
  let formCountReleased = false;
  const releaseFormCount = () => {
    if (formCountReleased) return;
    formCountReleased = true;
    const next = (openCommandFormCounts.get(command.pluginId) ?? 1) - 1;
    if (next <= 0) {
      openCommandFormCounts.delete(command.pluginId);
    } else {
      openCommandFormCounts.set(command.pluginId, next);
    }
  };
  window.once("closed", () => {
    releaseFormCount();
    ipcMain.removeHandler(token);
    ipcMain.removeAllListeners(resizeToken);
  });
  try {
    await window.loadURL(buildPluginCommandFormUrl(command.commandTitle, command.form, token, resizeToken));
    window.show();
  } catch (error) {
    releaseFormCount();
    if (!window.isDestroyed()) {
      window.destroy();
    }
    throw error;
  }
}

function estimatePluginCommandFormHeight(form: PluginCommandForm): number {
  const fieldHeight = form.fields.reduce((total, field) => {
    if (field.type === "textarea" || field.type === "list") {
      return total + 170;
    }
    if (field.type === "boolean") {
      return total + 76;
    }
    return total + 100;
  }, 0);
  return 170 + fieldHeight;
}

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

function buildPluginCommandFormUrl(
  title: string,
  form: PluginCommandForm,
  channel: string,
  resizeChannel: string,
): string {
  const csp = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'";
  const data = JSON.stringify({ title, form, channel, resizeChannel }).replace(/</g, "\\u003c");
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>${escapeHtml(title)}</title><style>*{box-sizing:border-box}html,body{margin:0;min-width:0}body{font:14px system-ui,"Hiragino Sans","Yu Gothic","Malgun Gothic","Apple SD Gothic Neo","PingFang SC","PingFang TC","Microsoft YaHei","Microsoft JhengHei","Noto Sans CJK JP","Noto Sans CJK KR","Noto Sans CJK SC","Noto Sans CJK TC",sans-serif;background:#fff;color:#161616;overflow:hidden}.wrap{padding:24px}h1{font-size:20px;line-height:1.2;margin:0 0 18px}.field{margin-top:14px}label{display:block;font-weight:700;margin:0 0 7px}.hint{display:block;color:#64748b;font-size:12px;line-height:1.35;margin-top:5px}input,textarea,select{width:100%;border:1px solid #aeb8c8;border-radius:10px;padding:11px 12px;font:inherit;outline:none;background:white;color:#161616}input:focus,textarea:focus,select:focus{border-color:#2563eb;box-shadow:0 0 0 3px rgba(37,99,235,.16)}textarea{min-height:148px;resize:vertical}.check{display:flex;align-items:center;gap:10px;font-weight:700}.check input{width:auto}.error{color:#b00020;min-height:20px;margin-top:10px}.buttons{display:flex;justify-content:flex-end;gap:10px;margin-top:18px}button{border:0;border-radius:10px;padding:10px 14px;font:inherit;font-weight:700}button.primary{background:#2563eb;color:white}</style></head><body><form class="wrap"><h1></h1><div id="fields"></div><div class="error" role="alert"></div><div class="buttons"><button type="button" id="cancel">${escapeHtml(t("common.cancel"))}</button><button class="primary" type="submit"></button></div></form><script>const data=${data};const api=window.openPetsCommandForm;const form=document.querySelector('form'),fields=document.getElementById('fields'),err=document.querySelector('.error');document.querySelector('h1').textContent=data.title;document.querySelector('.primary').textContent=data.form.submitLabel||'Set';const values={};function resize(){requestAnimationFrame(()=>{const root=document.documentElement;api.resize(data.resizeChannel,{width:Math.ceil(Math.max(root.scrollWidth,document.body.scrollWidth)+2),height:Math.ceil(Math.max(root.scrollHeight,document.body.scrollHeight)+2)});});}function addOption(select,option){const el=document.createElement('option');el.value=option.value;el.textContent=option.label||option.value;select.appendChild(el);}for(const f of data.form.fields){const box=document.createElement('div');box.className='field';const label=document.createElement('label');label.textContent=f.label;label.htmlFor=f.id;let input;if(f.type==='textarea'){input=document.createElement('textarea');}else if(f.type==='select'){input=document.createElement('select');for(const option of f.options||[])addOption(input,option);}else if(f.type==='boolean'){label.className='check';input=document.createElement('input');input.type='checkbox';label.prepend(input);}else{input=document.createElement('input');if(f.type==='number')input.type='number';else if(f.type==='time')input.type='time';else if(f.type==='date')input.type='date';else input.type='text';}input.id=f.id;input.name=f.id;if(f.default!==undefined){if(input.type==='checkbox')input.checked=Boolean(f.default);else input.value=f.default;}if(f.min!==undefined)input.min=f.min;if(f.max!==undefined)input.max=f.max;if(f.maxLength!==undefined)input.maxLength=f.maxLength;if(f.required)input.required=true;if(f.type==='boolean'){box.append(label);}else{box.append(label,input);}fields.append(box);input.addEventListener('input',resize);}new ResizeObserver(resize).observe(document.body);resize();form.addEventListener('submit',async(event)=>{event.preventDefault();err.textContent='';for(const f of data.form.fields){const el=form.elements[f.id];values[f.id]=el.type==='number'?Number(el.value):el.type==='checkbox'?Boolean(el.checked):el.value;}try{await api.submit(data.channel,values);}catch(error){err.textContent=String(error&&error.message||error);resize();}});document.getElementById('cancel').addEventListener('click',()=>api.close());</script></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
