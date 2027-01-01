import type {
  ControlCenterCatalogInsightsSnapshot,
  ControlCenterCatalogSearchState,
  ControlCenterCatalogState,
  ControlCenterCatalogUiPet,
  ControlCenterInstalledPet,
  ControlCenterIpcSenderEvent,
  ControlCenterMotionUnlocksSnapshot,
  ControlCenterPetRatingResult,
  ControlCenterPetsStateSnapshot,
  ControlCenterPrimaryFetchResult,
  ControlCenterSettingsStateSnapshot,
  TypedControlCenterRegisterHandle,
} from "../ipc/control-center-ipc-contract.js";
import { builtInPet } from "../pets/built-in-pet.js";
import { parsePetInsightsTarget, type PetInsightsTarget } from "../pets/pet-insights-snapshot.js";
import type { getAppStateSnapshot } from "../state/state-store.js";
import type { OpenPetsStateV1 } from "../state/app-state-types.js";
import type { InstalledPetPresentation } from "../pets/installed-pet-layout.js";
import type { PetAnimationCatalog } from "../pets/pet-animation-catalog-types.js";
import type { PetModelSnapshot } from "../pets/pet-accessories-types.js";
import type { PetWardrobeSnapshot } from "../pets/pet-wardrobe-types.js";
import type { StudioResult } from "../studio/studio-contract.js";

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
  readonly registerHandle: TypedControlCenterRegisterHandle;
  readonly getOwnerForSender: (event: ControlCenterIpcSenderEvent) => unknown;
  readonly showMessageBox: (owner: unknown, options: MessageBoxOptions) => Promise<{ readonly response: number }>;
  readonly showOpenDialog: (owner: unknown, options: OpenDialogOptions) => Promise<OpenDialogResult>;
  readonly stat: (path: string) => Promise<{ readonly isDirectory: () => boolean }>;
  readonly openExternal: (url: string) => Promise<void>;
  readonly setTimeout: (callback: () => void, delayMs: number) => { readonly unref?: () => void };
  readonly getAppStateSnapshot: () => AppStateSnapshot;
  readonly getSettingsStateSnapshot: () => ControlCenterSettingsStateSnapshot;
  readonly readInstalledPetPresentation: (petId: string, source: "personal" | "team") => Promise<InstalledPetPresentation>;
  readonly getRequestedPetOutfitId: (petId: string) => Promise<string>;
  readonly getCatalogUiState: () => Promise<ControlCenterCatalogState>;
  readonly getMotionCatalogUiState?: () => Promise<readonly ControlCenterCatalogUiPet[]>;
  readonly getMotionUnlocks?: (options?: { readonly refreshStudio?: boolean }) => Promise<ControlCenterMotionUnlocksSnapshot>;
  readonly claimMotionUnlock?: (targetKey: string) => Promise<StudioResult<ControlCenterMotionUnlocksSnapshot>>;
  readonly startPrimaryFetch?: () => Promise<ControlCenterPrimaryFetchResult>;
  readonly getCatalogPageUiState: (page: number) => Promise<ControlCenterCatalogState>;
  readonly getCatalogSearchUiState: () => Promise<ControlCenterCatalogSearchState>;
  readonly getCatalogInsightsSummary?: () => Promise<ControlCenterCatalogInsightsSnapshot>;
  readonly recordCatalogPetView?: (slug: string) => Promise<boolean>;
  readonly setPetFavorite?: (
    petId: string,
    favorited: boolean,
    insightsSlug?: string,
  ) => Promise<{ readonly favoritePetIds: readonly string[]; readonly synced?: boolean; readonly hearts?: number }>;
  readonly setPetRating?: (
    petId: string,
    paws: number | null,
    insightsTarget?: PetInsightsTarget,
  ) => Promise<ControlCenterPetRatingResult>;
  readonly setDefaultInstalledPet: (petId: string) => unknown | Promise<unknown>;
  readonly refreshDefaultPetContent: () => void;
  readonly recoverDefaultPetMouseInterop: (reason: string) => void;
  readonly broadcastDashboardRefresh: () => void;
  readonly normalizePetPoolOrder: (ids: unknown) => readonly string[] | undefined;
  readonly setPetPoolOrder: (ids: readonly string[]) => OpenPetsStateV1;
  /** Reconcile the pinned pet windows with the updated installed-pet set. */
  readonly syncPinnedPets: () => void;
  /** Wardrobe view for one installed pet, or null when it has no outfits. */
  readonly getPetWardrobeSnapshot: (petId: string) => Promise<PetWardrobeSnapshot | null>;
  readonly getPetModelSnapshot: (petId: string) => Promise<PetModelSnapshot | null>;
  readonly readInstalledPetModel: (petId: string) => Promise<Uint8Array>;
  readonly updatePetAccessory: (petId: string, accessoryId: string, choice: unknown) => Promise<PetModelSnapshot | null>;
  /** Everything one installed pet can show in one outfit, for the pet detail page. */
  readonly getPetAnimations: (petId: string, outfitId: string) => Promise<PetAnimationCatalog>;
  /** Encoded bytes of one declared Motion clip, for speed-aware previews. */
  readonly getPetAnimationClip: (petId: string, clipId: string) => Promise<Uint8Array>;
  /** Validate and apply a wardrobe change; returns the updated wardrobe view. */
  readonly updatePetWardrobe: (petId: string, patch: unknown) => Promise<PetWardrobeSnapshot | null>;
  readonly retryPetOutfit: (petId: string, outfitId: string) => Promise<PetWardrobeSnapshot | null>;
  /** Replace an installed catalog pet with its catalog wardrobe package. */
  readonly installPetWardrobe: (petId: string) => Promise<OpenPetsStateV1>;
  /** Re-render every window showing this pet after its files changed. */
  readonly refreshPetWindowsForPetId: (petId: string, reason: string) => void;
  /** The installs the user asks for here also put a new pet on the desktop. */
  readonly installPet: (petId: string) => Promise<unknown>;
  readonly installPetFromFolder: (path: string) => Promise<unknown>;
  readonly installPetFromZipFile: (path: string) => Promise<unknown>;
  readonly removePet: (petId: string) => Promise<OpenPetsStateV1>;
  readonly resetDefaultPetToInitialPosition: () => void;
  readonly logger: ControlCenterPetManagementIpcLogger;
};

export function installMarketplacePageIpcHandler({ registerHandle, openExternal, logger }: Pick<ControlCenterPetManagementIpcDependencies, "registerHandle" | "openExternal" | "logger">): void {
  registerHandle("openpets:open-marketplace-page", async (_event, pluginId: unknown) => {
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
  getOwnerForSender,
  showMessageBox,
  showOpenDialog,
  stat,
  openExternal,
  setTimeout,
  getAppStateSnapshot,
  getSettingsStateSnapshot,
  readInstalledPetPresentation,
  getRequestedPetOutfitId,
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
  setPetRating,
  setDefaultInstalledPet,
  refreshDefaultPetContent,
  recoverDefaultPetMouseInterop,
  broadcastDashboardRefresh,
  normalizePetPoolOrder,
  setPetPoolOrder,
  /** Bring pinned pet windows in line with the pinned-pet preference after install/remove. */
  syncPinnedPets,
  getPetWardrobeSnapshot,
  getPetModelSnapshot,
  readInstalledPetModel,
  updatePetAccessory,
  getPetAnimations,
  getPetAnimationClip,
  updatePetWardrobe,
  retryPetOutfit,
  installPetWardrobe,
  refreshPetWindowsForPetId,
  installPet,
  installPetFromFolder,
  installPetFromZipFile,
  removePet,
  resetDefaultPetToInitialPosition,
  logger,
}: ControlCenterPetManagementIpcDependencies): void {
  const readPetsState = (): Promise<ControlCenterPetsStateSnapshot> =>
    getPetsStateSnapshot({ getAppStateSnapshot, readInstalledPetPresentation, getRequestedPetOutfitId });

  registerHandle("openpets:get-pets-state", readPetsState);

  registerHandle("openpets:get-catalog", () => getCatalogUiState());

  registerHandle("openpets:get-motion-catalog", async () => {
    if (!getMotionCatalogUiState) {
      return [];
    }
    return getMotionCatalogUiState();
  });

  registerHandle("openpets:get-motion-unlocks", async (_event, rawOptions?: unknown) => {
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

  registerHandle("openpets:claim-motion-unlock", async (_event, rawTargetKey: unknown) => {
    if (typeof rawTargetKey !== "string" || !rawTargetKey.trim()) {
      return { ok: false, kind: "validation", message: "Invalid unlock target." } as const;
    }
    if (!claimMotionUnlock) {
      return { ok: false, kind: "server", message: "Unlock claims are unavailable." } as const;
    }
    return claimMotionUnlock(rawTargetKey.trim());
  });

  registerHandle("openpets:start-primary-fetch", async () => {
    if (!startPrimaryFetch) {
      return { started: false, reason: "Fetch is unavailable." };
    }
    return startPrimaryFetch();
  });

  registerHandle("openpets:get-catalog-page", async (_event, page: unknown) => {
    if (typeof page !== "number" || !Number.isInteger(page) || page < 0) throw new Error("Invalid catalog page.");
    return getCatalogPageUiState(page);
  });

  registerHandle("openpets:get-catalog-search", () => getCatalogSearchUiState());

  registerHandle("openpets:get-catalog-insights", async () => {
    if (!getCatalogInsightsSummary) {
      return { available: false, items: {} };
    }
    return getCatalogInsightsSummary();
  });

  registerHandle("openpets:record-catalog-pet-view", async (_event, slug: unknown) => {
    if (typeof slug !== "string" || !slug.trim()) {
      return { counted: false };
    }
    if (!recordCatalogPetView) {
      return { counted: false };
    }
    const counted = await recordCatalogPetView(slug);
    return { counted };
  });

  registerHandle("openpets:set-pet-favorite", async (_event, payload: unknown) => {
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
    return setPetFavorite(payload.petId, payload.favorited, insightsSlug);
  });

  registerHandle("openpets:set-pet-rating", async (_event, payload: unknown) => {
    if (
      typeof payload !== "object"
      || payload === null
      || !("petId" in payload)
      || !("paws" in payload)
      || typeof payload.petId !== "string"
    ) {
      throw new Error("Invalid pet rating request.");
    }
    const rawPaws = payload.paws;
    const paws = rawPaws === null
      ? null
      : (typeof rawPaws === "number" && Number.isInteger(rawPaws) && rawPaws >= 1 && rawPaws <= 5 ? rawPaws : undefined);
    if (paws === undefined) {
      throw new Error("Invalid paw rating: expected null or an integer between 1 and 5.");
    }
    const insightsTarget = "insightsTarget" in payload ? parsePetInsightsTarget(payload.insightsTarget) : undefined;
    if (!setPetRating) {
      return { petRatings: {} };
    }
    return setPetRating(payload.petId, paws, insightsTarget);
  });

  registerHandle("openpets:set-default-pet", async (_event, petId: unknown) => {
    if (typeof petId !== "string") throw new Error("Invalid pet id.");

    await setDefaultInstalledPet(petId);
    refreshDefaultPetContent();
    recoverDefaultPetMouseInterop("default-pet-changed");
    setTimeout(() => recoverDefaultPetMouseInterop("default-pet-changed+500ms"), 500).unref?.();
    broadcastDashboardRefresh();
    // The default pet is not eligible to be pinned, so a pinned pet that becomes the
    // default must lose its pinned window.
    syncPinnedPets();
    return readPetsState();
  });

  registerHandle("openpets:set-pet-pool-order", (_event, ids: unknown) => {
    if (!Array.isArray(ids)) throw new Error("Invalid pet pool order: expected an array.");
    const normalized = normalizePetPoolOrder(ids);
    setPetPoolOrder(normalized ?? []);
    return getSettingsStateSnapshot();
  });

  registerHandle("openpets:get-pet-wardrobe", async (_event, petId: unknown) => {
    if (typeof petId !== "string") throw new Error("Invalid pet id.");
    return getPetWardrobeSnapshot(petId);
  });

  registerHandle("openpets:get-pet-model-facts", async (_event, petId: unknown) => {
    if (typeof petId !== "string") throw new Error("Invalid pet id.");
    return getPetModelSnapshot(petId);
  });

  registerHandle("openpets:get-pet-model", async (_event, petId: unknown) => {
    if (typeof petId !== "string") throw new Error("Invalid pet id.");
    return readInstalledPetModel(petId);
  });

  registerHandle("openpets:update-pet-accessory", async (_event, payload: unknown) => {
    if (typeof payload !== "object" || payload === null || !("petId" in payload) || !("accessoryId" in payload) || !("choice" in payload)
      || typeof payload.petId !== "string" || typeof payload.accessoryId !== "string") {
      throw new Error("Invalid accessory update.");
    }
    return updatePetAccessory(payload.petId, payload.accessoryId, payload.choice);
  });

  registerHandle("openpets:get-pet-animations", async (_event, payload: unknown) => {
    if (typeof payload !== "object" || payload === null || !("petId" in payload) || !("outfitId" in payload)
      || typeof payload.petId !== "string" || typeof payload.outfitId !== "string") {
      throw new Error("Invalid pet animations request.");
    }
    return getPetAnimations(payload.petId, payload.outfitId);
  });

  registerHandle("openpets:get-pet-animation-clip", async (_event, payload: unknown) => {
    if (typeof payload !== "object" || payload === null || !("petId" in payload) || !("clipId" in payload)
      || typeof payload.petId !== "string" || typeof payload.clipId !== "string") {
      throw new Error("Invalid pet animation clip request.");
    }
    return getPetAnimationClip(payload.petId, payload.clipId);
  });

  registerHandle("openpets:update-pet-wardrobe", async (_event, payload: unknown) => {
    if (typeof payload !== "object" || payload === null) throw new Error("Invalid wardrobe update: expected an object.");
    const { petId, patch } = payload as { readonly petId?: unknown; readonly patch?: unknown };
    if (typeof petId !== "string") throw new Error("Invalid wardrobe update: expected a pet id.");
    return updatePetWardrobe(petId, patch);
  });

  registerHandle("openpets:retry-pet-outfit", async (_event, payload: unknown) => {
    if (typeof payload !== "object" || payload === null || !("petId" in payload) || !("outfitId" in payload)
      || typeof payload.petId !== "string" || typeof payload.outfitId !== "string") {
      throw new Error("Invalid outfit retry request.");
    }
    return retryPetOutfit(payload.petId, payload.outfitId);
  });

  registerHandle("openpets:install-pet-wardrobe", async (_event, petId: unknown) => {
    if (typeof petId !== "string") throw new Error("Invalid pet id.");

    await installPetWardrobe(petId);
    refreshPetWindowsForPetId(petId, "wardrobe-install");
    return readPetsState();
  });

  registerHandle("openpets:install-pet", async (_event, petId: unknown) => {
    if (typeof petId !== "string") throw new Error("Invalid pet id.");

    await installPet(petId);
    syncPinnedPets();
    return readPetsState();
  });

  registerHandle("openpets:install-local-pet", async (event) => {
    const owner = getOwnerForSender(event);
    const importKind = await chooseLocalPetImportKind(owner, showMessageBox);
    if (!importKind) return readPetsState();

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
    if (result.canceled || !result.filePaths[0]) return readPetsState();
    const selectedPath = result.filePaths[0];
    try {
      const selectedStats = await stat(selectedPath);
      if (selectedStats.isDirectory()) {
        await installPetFromFolder(selectedPath);
      } else {
        await installPetFromZipFile(selectedPath);
      }
      logger.debug("local pet import succeeded", { kind: selectedStats.isDirectory() ? "folder" : "zip" });
      refreshDefaultPetContent();
      // A freshly imported pet that is already pinned gets its window back.
      syncPinnedPets();
      return readPetsState();
    } catch (error) {
      logger.error("local pet import failed", { error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  });

  registerHandle("openpets:open-gallery", async () => {
    await openExternal("https://openpets.dev/gallery");
  });

  installMarketplacePageIpcHandler({ registerHandle, openExternal, logger });

  registerHandle("openpets:remove-pet", async (_event, petId: unknown) => {
    if (typeof petId !== "string") throw new Error("Invalid pet id.");

    await removePet(petId);
    syncPinnedPets();
    refreshDefaultPetContent();
    return readPetsState();
  });

  registerHandle("openpets:reset-default-pet-position", () => {
    resetDefaultPetToInitialPosition();
    return getSettingsStateSnapshot();
  });
}

async function getPetsStateSnapshot({
  getAppStateSnapshot,
  readInstalledPetPresentation,
  getRequestedPetOutfitId,
}: Pick<
  ControlCenterPetManagementIpcDependencies,
  "getAppStateSnapshot" | "readInstalledPetPresentation" | "getRequestedPetOutfitId"
>): Promise<ControlCenterPetsStateSnapshot> {
  const state = getAppStateSnapshot();
  const cachedMeta = state.preferences.installedPetCatalogMeta;
  const describePet = async (pet: InstalledPet): Promise<ControlCenterInstalledPet> => {
    const isCatalogBacked = pet.builtIn
      || (pet.source && (pet.source.kind === undefined || pet.source.kind === "catalog"));
    const meta = isCatalogBacked ? cachedMeta?.[pet.id] : undefined;
    const rarityFields = meta
      ? {
          ...(meta.rarity ? { rarity: meta.rarity } : {}),
          ...(meta.edition ? { edition: meta.edition } : {}),
        }
      : {};
    try {
      const presentation = await readInstalledPetPresentation(pet.id, pet.source?.kind === "team" ? "team" : "personal");
      return {
        ...pet,
        ...presentation,
        ...(presentation.capabilities.outfits ? { outfitId: await getRequestedPetOutfitId(pet.id) } : {}),
        ...rarityFields,
      };
    } catch {
      return {
        ...pet,
        ...rarityFields,
      };
    }
  };
  const installed = await Promise.all(state.pets.installed.map(describePet));
  const hasBuiltInPet = installed.some((pet) => pet.builtIn);
  return {
    preferences: {
      defaultPetId: state.preferences.defaultPetId,
      favoritePetIds: state.preferences.favoritePetIds ?? [],
      petRatings: state.preferences.petRatings ?? {},
    },
    pets: {
      installed,
      ...(hasBuiltInPet ? {} : { removedBuiltIn: await describePet(builtInPet) }),
    },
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
