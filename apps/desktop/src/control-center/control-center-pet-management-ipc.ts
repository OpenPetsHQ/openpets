import type { getAppStateSnapshot } from "../state/state-store.js";
import type { InstalledPetPresentation } from "../pets/installed-pet-layout.js";
import type { MotionUnlocksUiSnapshot } from "../studio/motion-unlocks-service.js";
import { buildCreatorProfileUrl, type CatalogInsightsSnapshot } from "../pets/pet-catalog-insights.js";
import type { StudioResult } from "../studio/studio-contract.js";

export type ControlCenterPetManagementIpcChannel =
  | "openpets:get-pets-state"
  | "openpets:get-catalog"
  | "openpets:get-motion-catalog"
  | "openpets:get-motion-unlocks"
  | "openpets:claim-motion-unlock"
  | "openpets:start-primary-fetch"
  | "openpets:get-catalog-page"
  | "openpets:get-catalog-search"
  | "openpets:get-catalog-insights"
  | "openpets:record-catalog-pet-view"
  | "openpets:set-pet-favorite"
  | "openpets:get-codex-pets"
  | "openpets:set-default-pet"
  | "openpets:set-pet-pool-order"
  | "openpets:get-pet-wardrobe"
  | "openpets:get-pet-animations"
  | "openpets:get-pet-animation-clip"
  | "openpets:update-pet-wardrobe"
  | "openpets:retry-pet-outfit"
  | "openpets:install-pet-wardrobe"
  | "openpets:install-pet"
  | "openpets:install-local-pet"
  | "openpets:open-gallery"
  | "openpets:open-studio"
  | "openpets:open-creator-page"
  | "openpets:open-marketplace-page"
  | "openpets:import-codex-pet"
  | "openpets:remove-pet"
  | "openpets:reset-default-pet-position";

export type ControlCenterPetManagementIpcEvent = {
  readonly sender: { readonly id: number };
};

export type ControlCenterPetManagementIpcHandler = (
  event: ControlCenterPetManagementIpcEvent,
  ...args: unknown[]
) => unknown | Promise<unknown>;

export type ControlCenterPetManagementIpcHandleRegistrar = (
  channel: ControlCenterPetManagementIpcChannel,
  handler: ControlCenterPetManagementIpcHandler,
) => void;

type AppStateSnapshot = ReturnType<typeof getAppStateSnapshot>;
type InstalledPet = AppStateSnapshot["pets"]["installed"][number];

type MessageBoxOptions = {
  type: "question";
  title: string;
  message: string;
  detail: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
  noLink: true;
};

type OpenDialogOptions = {
  title: string;
  buttonLabel: string;
  properties: ("openFile" | "openDirectory")[];
  filters?: { name: string; extensions: string[] }[];
};

type OpenDialogResult = {
  readonly canceled: boolean;
  readonly filePaths: readonly string[];
};

type ControlCenterPetManagementIpcLogger = {
  readonly debug: (message: string, fields?: Record<string, unknown>) => void;
  readonly error: (message: string, fields?: Record<string, unknown>) => void;
};

export type ControlCenterPetManagementIpcDependencies = {
  readonly registerHandle: ControlCenterPetManagementIpcHandleRegistrar;
  readonly authorizeSender: (event: ControlCenterPetManagementIpcEvent) => void;
  readonly isCurrentControlCenterSender: (event: ControlCenterPetManagementIpcEvent) => boolean;
  readonly getOwnerForSender: (event: ControlCenterPetManagementIpcEvent) => unknown;
  readonly showMessageBox: (owner: unknown, options: MessageBoxOptions) => Promise<{ readonly response: number }>;
  readonly showOpenDialog: (owner: unknown, options: OpenDialogOptions) => Promise<OpenDialogResult>;
  readonly stat: (path: string) => Promise<{ readonly isDirectory: () => boolean }>;
  readonly openExternal: (url: string) => Promise<void>;
  readonly setTimeout: (callback: () => void, delayMs: number) => { readonly unref?: () => void };
  readonly getAppStateSnapshot: () => AppStateSnapshot;
  readonly getSettingsStateSnapshot: () => unknown;
  readonly readInstalledPetPresentation: (petId: string, source: "personal" | "team") => Promise<InstalledPetPresentation>;
  readonly getCatalogUiState: () => unknown | Promise<unknown>;
  readonly getMotionCatalogUiState?: () => unknown | Promise<unknown>;
  readonly getMotionUnlocks?: (options?: { readonly refreshStudio?: boolean }) => Promise<MotionUnlocksUiSnapshot>;
  readonly claimMotionUnlock?: (targetKey: string) => Promise<StudioResult<MotionUnlocksUiSnapshot>>;
  readonly startPrimaryFetch?: () => Promise<{ readonly started: boolean; readonly petId?: string; readonly reason?: string }>;
  readonly getCatalogPageUiState: (page: number) => unknown | Promise<unknown>;
  readonly getCatalogSearchUiState: () => unknown | Promise<unknown>;
  readonly getCatalogInsightsSummary?: () => Promise<CatalogInsightsSnapshot>;
  readonly recordCatalogPetView?: (slug: string) => Promise<boolean>;
  readonly setPetFavorite?: (
    petId: string,
    favorited: boolean,
    insightsSlug?: string,
  ) => Promise<{ readonly favoritePetIds: readonly string[]; readonly synced?: boolean; readonly hearts?: number }>;
  readonly getCodexPetsUiState: () => unknown | Promise<unknown>;
  readonly setDefaultInstalledPet: (petId: string) => unknown | Promise<unknown>;
  readonly refreshDefaultPetContent: () => void;
  readonly recoverDefaultPetMouseInterop: (reason: string) => void;
  readonly broadcastDashboardRefresh: () => void;
  readonly normalizePetPoolOrder: (ids: unknown) => readonly string[] | undefined;
  readonly setPetPoolOrder: (ids: readonly string[]) => unknown;
  /** Reconcile the pinned pet windows with the updated installed-pet set. */
  readonly syncPinnedPets: () => void;
  /** Wardrobe view for one installed pet, or null when it has no outfits. */
  readonly getPetWardrobeSnapshot: (petId: string) => Promise<unknown>;
  /** Everything one installed pet can show in one outfit, for the pet detail page. */
  readonly getPetAnimations: (petId: string, outfitId: string) => Promise<unknown>;
  /** Encoded bytes of one declared Motion clip, for speed-aware previews. */
  readonly getPetAnimationClip: (petId: string, clipId: string) => Promise<Uint8Array>;
  /** Validate and apply a wardrobe change; returns the updated wardrobe view. */
  readonly updatePetWardrobe: (petId: string, patch: unknown) => Promise<unknown>;
  readonly retryPetOutfit: (petId: string, outfitId: string) => Promise<unknown>;
  /** Replace an installed catalog pet with its catalog wardrobe package. */
  readonly installPetWardrobe: (petId: string) => unknown | Promise<unknown>;
  /** Re-render every window showing this pet after its files changed. */
  readonly refreshPetWindowsForPetId: (petId: string, reason: string) => void;
  readonly installPet: (petId: string) => unknown | Promise<unknown>;
  readonly installPetFromFolder: (path: string) => unknown | Promise<unknown>;
  readonly installPetFromZipFile: (path: string) => unknown | Promise<unknown>;
  readonly importCodexPet: (petId: string) => unknown | Promise<unknown>;
  readonly removePet: (petId: string) => unknown | Promise<unknown>;
  readonly resetDefaultPetToInitialPosition: () => void;
  readonly logger: ControlCenterPetManagementIpcLogger;
};

export function installMarketplacePageIpcHandler({ registerHandle, authorizeSender, openExternal, logger }: Pick<ControlCenterPetManagementIpcDependencies, "registerHandle" | "authorizeSender" | "openExternal" | "logger">): void {
  registerHandle("openpets:open-marketplace-page", async (event, pluginId: unknown) => {
    authorizeSender(event);
    if (pluginId !== undefined && (typeof pluginId !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(pluginId))) {
      throw new Error("Invalid plugin id.");
    }
    const path = pluginId === undefined ? "publish" : encodeURIComponent(pluginId);
    logger.debug("marketplace page opened", { pluginId: pluginId ?? null });
    await openExternal(`https://openpets.dev/plugins/${path}`);
  });
}

export function installControlCenterPetManagementIpcHandlers({
  registerHandle,
  authorizeSender,
  isCurrentControlCenterSender,
  getOwnerForSender,
  showMessageBox,
  showOpenDialog,
  stat,
  openExternal,
  setTimeout,
  getAppStateSnapshot,
  getSettingsStateSnapshot,
  readInstalledPetPresentation,
  getCatalogUiState,
  getMotionCatalogUiState,
  getMotionUnlocks,
  claimMotionUnlock,
  startPrimaryFetch,
  getCatalogPageUiState,
  getCatalogSearchUiState,
  getCatalogInsightsSummary,
  recordCatalogPetView,
  setPetFavorite,
  getCodexPetsUiState,
  setDefaultInstalledPet,
  refreshDefaultPetContent,
  recoverDefaultPetMouseInterop,
  broadcastDashboardRefresh,
  normalizePetPoolOrder,
  setPetPoolOrder,
  /** Bring pinned pet windows in line with the pinned-pet preference after install/remove. */
  syncPinnedPets,
  getPetWardrobeSnapshot,
  getPetAnimations,
  getPetAnimationClip,
  updatePetWardrobe,
  retryPetOutfit,
  installPetWardrobe,
  refreshPetWindowsForPetId,
  installPet,
  installPetFromFolder,
  installPetFromZipFile,
  importCodexPet,
  removePet,
  resetDefaultPetToInitialPosition,
  logger,
}: ControlCenterPetManagementIpcDependencies): void {
  registerHandle("openpets:get-pets-state", (event) => {
    authorizeSender(event);
    return getPetsStateSnapshot(getAppStateSnapshot, readInstalledPetPresentation);
  });

  registerHandle("openpets:get-catalog", async (event) => {
    authorizeSender(event);
    return getCatalogUiState();
  });

  registerHandle("openpets:get-motion-catalog", async (event) => {
    authorizeSender(event);
    if (!getMotionCatalogUiState) {
      return [];
    }
    return getMotionCatalogUiState();
  });

  registerHandle("openpets:get-motion-unlocks", async (event, rawOptions?: unknown) => {
    authorizeSender(event);
    if (!getMotionUnlocks) {
      return {
        localProgress: { fetchRounds: 0, unlockedRecords: {} },
        studioProgress: { signedIn: false, votedRoundIds: [], voteCount: 0, challengeWonSlugs: [], claimedKeys: {} },
        targets: {},
        newlyUnlocked: [],
      };
    }
    const refreshStudio = Boolean(
      rawOptions
      && typeof rawOptions === "object"
      && !Array.isArray(rawOptions)
      && (rawOptions as { readonly refreshStudio?: unknown }).refreshStudio === true,
    );
    return getMotionUnlocks({ refreshStudio });
  });

  registerHandle("openpets:claim-motion-unlock", async (event, rawTargetKey: unknown) => {
    authorizeSender(event);
    if (typeof rawTargetKey !== "string" || !rawTargetKey.trim()) {
      return { ok: false, kind: "validation", message: "Invalid unlock target." } as const;
    }
    if (!claimMotionUnlock) {
      return { ok: false, kind: "server", message: "Unlock claims are unavailable." } as const;
    }
    return claimMotionUnlock(rawTargetKey.trim());
  });

  registerHandle("openpets:start-primary-fetch", async (event) => {
    authorizeSender(event);
    if (!startPrimaryFetch) {
      return { started: false, reason: "Fetch is unavailable." };
    }
    return startPrimaryFetch();
  });

  registerHandle("openpets:get-catalog-page", async (event, page: unknown) => {
    authorizeSender(event);
    if (typeof page !== "number" || !Number.isInteger(page) || page < 0) throw new Error("Invalid catalog page.");
    return getCatalogPageUiState(page);
  });

  registerHandle("openpets:get-catalog-search", async (event) => {
    authorizeSender(event);
    return getCatalogSearchUiState();
  });

  registerHandle("openpets:get-catalog-insights", async (event) => {
    authorizeSender(event);
    if (!getCatalogInsightsSummary) {
      return { available: false, items: {} };
    }
    return getCatalogInsightsSummary();
  });

  registerHandle("openpets:record-catalog-pet-view", async (event, slug: unknown) => {
    authorizeSender(event);
    if (typeof slug !== "string" || !slug.trim()) {
      return { counted: false };
    }
    if (!recordCatalogPetView) {
      return { counted: false };
    }
    const counted = await recordCatalogPetView(slug);
    return { counted };
  });

  registerHandle("openpets:set-pet-favorite", async (event, payload: unknown) => {
    authorizeSender(event);
    if (
      typeof payload !== "object"
      || payload === null
      || !("petId" in payload)
      || !("favorited" in payload)
      || typeof payload.petId !== "string"
      || typeof payload.favorited !== "boolean"
    ) {
      throw new Error("Invalid favorite pet request.");
    }
    const insightsSlug = "insightsSlug" in payload && typeof payload.insightsSlug === "string"
      ? payload.insightsSlug
      : undefined;
    if (!setPetFavorite) {
      return { favoritePetIds: [] };
    }
    return await setPetFavorite(payload.petId, payload.favorited, insightsSlug);
  });

  registerHandle("openpets:get-codex-pets", async (event) => {
    authorizeSender(event);
    return getCodexPetsUiState();
  });

  registerHandle("openpets:set-default-pet", async (event, petId: unknown) => {
    authorizeSender(event);
    if (typeof petId !== "string") throw new Error("Invalid pet id.");

    const state = await setDefaultInstalledPet(petId);
    refreshDefaultPetContent();
    recoverDefaultPetMouseInterop("default-pet-changed");
    setTimeout(() => recoverDefaultPetMouseInterop("default-pet-changed+500ms"), 500).unref?.();
    broadcastDashboardRefresh();
    // The default pet is not eligible to be pinned, so a pinned pet that becomes the
    // default must lose its pinned window.
    syncPinnedPets();
    return isCurrentControlCenterSender(event)
      ? getPetsStateSnapshot(getAppStateSnapshot, readInstalledPetPresentation)
      : state;
  });

  registerHandle("openpets:set-pet-pool-order", (event, ids: unknown) => {
    authorizeSender(event);
    if (!Array.isArray(ids)) throw new Error("Invalid pet pool order: expected an array.");
    const normalized = normalizePetPoolOrder(ids);
    setPetPoolOrder(normalized ?? []);
    return getSettingsStateSnapshot();
  });

  registerHandle("openpets:get-pet-wardrobe", async (event, petId: unknown) => {
    authorizeSender(event);
    if (typeof petId !== "string") throw new Error("Invalid pet id.");
    return getPetWardrobeSnapshot(petId);
  });

  registerHandle("openpets:get-pet-animations", async (event, payload: unknown) => {
    authorizeSender(event);
    if (typeof payload !== "object" || payload === null || !("petId" in payload) || !("outfitId" in payload)
      || typeof payload.petId !== "string" || typeof payload.outfitId !== "string") {
      throw new Error("Invalid pet animations request.");
    }
    return getPetAnimations(payload.petId, payload.outfitId);
  });

  registerHandle("openpets:get-pet-animation-clip", async (event, payload: unknown) => {
    authorizeSender(event);
    if (typeof payload !== "object" || payload === null || !("petId" in payload) || !("clipId" in payload)
      || typeof payload.petId !== "string" || typeof payload.clipId !== "string") {
      throw new Error("Invalid pet animation clip request.");
    }
    return getPetAnimationClip(payload.petId, payload.clipId);
  });

  registerHandle("openpets:update-pet-wardrobe", async (event, payload: unknown) => {
    authorizeSender(event);
    if (typeof payload !== "object" || payload === null) throw new Error("Invalid wardrobe update: expected an object.");
    const { petId, patch } = payload as { readonly petId?: unknown; readonly patch?: unknown };
    if (typeof petId !== "string") throw new Error("Invalid wardrobe update: expected a pet id.");
    return updatePetWardrobe(petId, patch);
  });

  registerHandle("openpets:retry-pet-outfit", async (event, payload: unknown) => {
    authorizeSender(event);
    if (typeof payload !== "object" || payload === null || !("petId" in payload) || !("outfitId" in payload)
      || typeof payload.petId !== "string" || typeof payload.outfitId !== "string") {
      throw new Error("Invalid outfit retry request.");
    }
    return retryPetOutfit(payload.petId, payload.outfitId);
  });

  registerHandle("openpets:install-pet-wardrobe", async (event, petId: unknown) => {
    authorizeSender(event);
    if (typeof petId !== "string") throw new Error("Invalid pet id.");

    const state = await installPetWardrobe(petId);
    refreshPetWindowsForPetId(petId, "wardrobe-install");
    return isCurrentControlCenterSender(event)
      ? getPetsStateSnapshot(getAppStateSnapshot, readInstalledPetPresentation)
      : state;
  });

  registerHandle("openpets:install-pet", async (event, petId: unknown) => {
    authorizeSender(event);
    if (typeof petId !== "string") throw new Error("Invalid pet id.");

    const state = await installPet(petId);
    syncPinnedPets();
    return isCurrentControlCenterSender(event)
      ? getPetsStateSnapshot(getAppStateSnapshot, readInstalledPetPresentation)
      : state;
  });

  registerHandle("openpets:install-local-pet", async (event) => {
    authorizeSender(event);
    const owner = getOwnerForSender(event);
    const importKind = await chooseLocalPetImportKind(owner, showMessageBox);
    if (!importKind) return getPetsStateSnapshot(getAppStateSnapshot, readInstalledPetPresentation);

    const options: OpenDialogOptions = importKind === "zip" ? {
      title: "Install pet from ZIP",
      buttonLabel: "Install Pet",
      properties: ["openFile"],
      filters: [{ name: "OpenPets ZIP", extensions: ["zip"] }],
    } : {
      title: "Install pet from folder",
      buttonLabel: "Install Pet",
      properties: ["openDirectory"],
    };
    const result = await showOpenDialog(owner, options);
    if (result.canceled || !result.filePaths[0]) return getPetsStateSnapshot(getAppStateSnapshot, readInstalledPetPresentation);
    const selectedPath = result.filePaths[0];
    try {
      const selectedStats = await stat(selectedPath);
      const state = selectedStats.isDirectory()
        ? await installPetFromFolder(selectedPath)
        : await installPetFromZipFile(selectedPath);
      logger.debug("local pet import succeeded", { kind: selectedStats.isDirectory() ? "folder" : "zip" });
      refreshDefaultPetContent();
      // A freshly imported pet that is already pinned gets its window back.
      syncPinnedPets();
      return isCurrentControlCenterSender(event)
        ? getPetsStateSnapshot(getAppStateSnapshot, readInstalledPetPresentation)
        : state;
    } catch (error) {
      logger.error("local pet import failed", { error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  });

  registerHandle("openpets:open-gallery", async (event) => {
    authorizeSender(event);
    await openExternal("https://openpets.dev/gallery");
  });

  registerHandle("openpets:open-studio", async (event) => {
    authorizeSender(event);
    logger.debug("pet studio opened from pets page");
    await openExternal("https://openpets.dev/studio?utm_source=openpets-desktop&utm_medium=app&utm_campaign=pets-page");
  });

  registerHandle("openpets:open-creator-page", async (event, creatorId: unknown) => {
    authorizeSender(event);
    if (typeof creatorId !== "string") {
      throw new Error("Invalid creator id.");
    }
    const url = buildCreatorProfileUrl(creatorId);
    logger.debug("creator page opened from pets page", { creatorId });
    await openExternal(url);
  });

  installMarketplacePageIpcHandler({ registerHandle, authorizeSender, openExternal, logger });

  registerHandle("openpets:import-codex-pet", async (event, petId: unknown) => {
    authorizeSender(event);
    if (typeof petId !== "string") throw new Error("Invalid pet id.");

    const state = await importCodexPet(petId);
    syncPinnedPets();
    return isCurrentControlCenterSender(event)
      ? getPetsStateSnapshot(getAppStateSnapshot, readInstalledPetPresentation)
      : state;
  });

  registerHandle("openpets:remove-pet", async (event, petId: unknown) => {
    authorizeSender(event);
    if (typeof petId !== "string") throw new Error("Invalid pet id.");

    const state = await removePet(petId);
    syncPinnedPets();
    refreshDefaultPetContent();
    return isCurrentControlCenterSender(event)
      ? getPetsStateSnapshot(getAppStateSnapshot, readInstalledPetPresentation)
      : state;
  });

  registerHandle("openpets:reset-default-pet-position", (event) => {
    authorizeSender(event);
    resetDefaultPetToInitialPosition();
    return isCurrentControlCenterSender(event) ? getSettingsStateSnapshot() : getAppStateSnapshot();
  });
}

async function getPetsStateSnapshot(
  getAppStateSnapshot: () => AppStateSnapshot,
  readInstalledPetPresentation: (petId: string, source: "personal" | "team") => Promise<InstalledPetPresentation>,
): Promise<{
  readonly preferences: { readonly defaultPetId: string; readonly favoritePetIds: readonly string[] };
  readonly pets: { readonly installed: ReadonlyArray<InstalledPet & Partial<InstalledPetPresentation>> };
}> {
  const state = getAppStateSnapshot();
  const cachedMeta = state.preferences.installedPetCatalogMeta;
  const installed = await Promise.all(state.pets.installed.map(async (pet) => {
    const isCatalogBacked = pet.builtIn || (pet.source && pet.source.kind !== "codex" && pet.source.kind !== "team");
    const meta = isCatalogBacked ? cachedMeta?.[pet.id] : undefined;
    const rarityFields = meta
      ? {
          ...(meta.rarity ? { rarity: meta.rarity } : {}),
          ...(meta.edition ? { edition: meta.edition } : {}),
        }
      : {};
    try {
      return {
        ...pet,
        ...await readInstalledPetPresentation(pet.id, pet.source?.kind === "team" ? "team" : "personal"),
        ...rarityFields,
      };
    } catch {
      return {
        ...pet,
        ...rarityFields,
      };
    }
  }));
  return {
    preferences: {
      defaultPetId: state.preferences.defaultPetId,
      favoritePetIds: state.preferences.favoritePetIds ?? [],
    },
    pets: { installed },
  };
}

async function chooseLocalPetImportKind(
  owner: unknown,
  showMessageBox: ControlCenterPetManagementIpcDependencies["showMessageBox"],
): Promise<"zip" | "folder" | null> {
  const options: MessageBoxOptions = {
    type: "question",
    title: "Install pet",
    message: "Install pet from ZIP or folder?",
    detail: "Choose the source type before selecting the pet package.",
    buttons: ["ZIP", "Folder", "Cancel"],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  };
  const result = await showMessageBox(owner, options);
  if (result.response === 0) return "zip";
  if (result.response === 1) return "folder";
  return null;
}
