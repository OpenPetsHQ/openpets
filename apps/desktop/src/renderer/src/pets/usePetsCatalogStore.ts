import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import {
  withPetRatingSummary,
  type CatalogInsightsSnapshot,
  type PetInsightsTarget,
} from "../../../pets/pet-insights-snapshot.js";
import type { PetInstallProgress } from "../../../pets/pet-installation.js";
import type { PersistedPetRating } from "../../../pets/pet-rating-contract.js";
import type { BubbleLook } from "../../../state/bubble-look-core.js";
import type { CompanionRecord, CompanionSnapshot } from "../../../state/companion-state.js";
import type { MotionUnlocksUiSnapshot } from "../../../studio/motion-unlocks-service.js";
import type { FeaturedPetTarget, FeedCommunityPet } from "../../../studio/studio-contract.js";
import {
  createCatalogSearchController,
  initialCatalogSearchState,
  type CatalogSearchFetchController,
  type CatalogSearchState,
  type SearchPetEntry,
} from "../catalog-search-state.js";
import { imageDebug, logPetsEvent, safePetImage } from "../components/PetSprite.js";
import type { ShellRoute } from "../shell/AppShell.js";
import type { InstalledStudioVersion } from "../studio/studio-project-state.js";
import type { GetPetsFilter, GetPetsFormatTab, GetPetsSort } from "./GetPetsPage.js";
import {
  isExpiredUnclaimedDrop,
} from "@open-pets/pet-format/motion-unlocks";
import {
  petOpinionId,
  resolveCatalogSlug,
} from "./pet-browser-helpers.js";
import {
  buildAllPetsList,
  buildComposerPetOptions,
  buildGalleryPets,
  buildMakerPets,
  buildMyPetsList,
  canRemovePet,
  collectRemotePagesToHydrate,
  featuredPetTarget,
  withPetOutfit,
  type CatalogState,
  type PetEntry,
  type StateSnapshot,
} from "./pets-catalog-selectors.js";
import type { PetWardrobeApi } from "./use-pet-wardrobe.js";
import { hasCatalogPetExtrasUpdate } from "./wardrobe-state.js";
import { prepareSceneImage } from "./scene-image.js";
import type { CustomSceneControls } from "./ScenePicker.js";

export type { PetEntry, StateSnapshot, CatalogState };

/** How many pets the gallery shows at first, and how many more each "Load more" adds. */
const galleryStep = 60;
const maxGalleryWaitMs = 4_000;

/** The public pet a rating counts for. A Studio pet nobody can see online has none. */
function ratingTarget(pet: PetEntry): PetInsightsTarget | undefined {
  if (pet.communityId) {
    return pet.createdAt ? { source: "studio", petId: pet.communityId } : undefined;
  }
  const slug = resolveCatalogSlug(pet);
  return slug ? { source: "catalog", petId: slug } : undefined;
}

/**
 * Owns Control Center pets/companions/catalog/search/favorites state, remote
 * page hydration, and mutation helpers for Pets, Get Pets, and Feed views.
 */
export function usePetsCatalogStore(options: {
  readonly api: ControlCenterApi;
  readonly t: (key: string, vars?: Record<string, string | number>) => string;
  readonly currentRoute: ShellRoute;
  readonly petsRouteActive: boolean;
  readonly selectedId: string;
  /** Whose page is open, or null. All their pets are loaded while it is. */
  readonly makerName: string | null;
  readonly setSelectedId: Dispatch<SetStateAction<string>>;
  readonly petDeepLinkGenRef: MutableRefObject<number>;
  readonly pendingDeepLinkPetIdRef: MutableRefObject<string | null>;
  readonly motionUnlocks: MotionUnlocksUiSnapshot | null;
}) {
  const {
    api,
    t,
    currentRoute,
    petsRouteActive,
    selectedId,
    makerName,
    setSelectedId,
    petDeepLinkGenRef,
    pendingDeepLinkPetIdRef,
    motionUnlocks,
  } = options;

  const [state, setState] = useState<StateSnapshot | null>(null);
  const [companions, setCompanions] = useState<CompanionSnapshot | null>(null);
  const [customSceneIds, setCustomSceneIds] = useState<readonly string[]>([]);
  const [catalog, setCatalog] = useState<CatalogState | null>(null);
  const [catalogPages, setCatalogPages] = useState<Record<number, readonly PetEntry[]>>({});
  const [catalogSearchState, setCatalogSearchState] = useState<CatalogSearchState>(initialCatalogSearchState);
  const catalogSearchControllerRef = useRef<CatalogSearchFetchController | null>(null);
  if (!catalogSearchControllerRef.current) {
    catalogSearchControllerRef.current = createCatalogSearchController(
      initialCatalogSearchState,
      setCatalogSearchState,
    );
  }
  const catalogSearch = catalogSearchState.pets;
  const [communityPets, setCommunityPets] = useState<readonly FeedCommunityPet[]>([]);
  const [featuredGalleryIds, setFeaturedGalleryIds] = useState<ReadonlySet<string>>(() => new Set());
  const [communityFailed, setCommunityFailed] = useState(false);
  const communityPetIdsRef = useRef<ReadonlySet<string>>(new Set());
  const [catalogInsights, setCatalogInsights] = useState<CatalogInsightsSnapshot | null>(null);
  const [favoritePetIds, setFavoritePetIds] = useState<readonly string[]>([]);
  const [petRatings, setPetRatings] = useState<Readonly<Record<string, PersistedPetRating>>>({});
  const [localHeartDeltas, setLocalHeartDeltas] = useState<Readonly<Record<string, number>>>({});
  const [installProgress, setInstallProgress] = useState<PetInstallProgress | null>(null);
  const [formatTab, setFormatTab] = useState<GetPetsFormatTab>("all");
  const [filter, setFilter] = useState<GetPetsFilter>("all");
  const [sort, setSort] = useState<GetPetsSort>("hot");
  const [query, setQuery] = useState("");
  const [shownGallery, setShownGallery] = useState({ view: "", count: galleryStep });
  const [activitySettled, setActivitySettled] = useState({ insights: false, community: false });
  const [pagesSettled, setPagesSettled] = useState(false);
  const [galleryReady, setGalleryReady] = useState(false);
  const [busy, setBusy] = useState("");
  const [installingPetId, setInstallingPetId] = useState<string | null>(null);
  const [hydratingRemotePages, setHydratingRemotePages] = useState(false);
  const [remotePagesCapped, setRemotePagesCapped] = useState(false);
  const [error, setError] = useState("");
  const [installedPluginIds, setInstalledPluginIds] = useState<ReadonlySet<string>>(() => new Set());

  const petsRequestOwnerRef = useRef({ mounted: false, generation: 0 });
  const petOperationPendingRef = useRef(false);
  const favoriteQueueRef = useRef<Promise<void>>(Promise.resolve());
  const favoriteRequestSeqRef = useRef(0);
  const ratingQueueRef = useRef<Promise<void>>(Promise.resolve());
  const ratingRequestSeqRef = useRef(0);

  useEffect(() => {
    const owner = { mounted: true, generation: 0 };
    petsRequestOwnerRef.current = owner;
    return () => {
      owner.mounted = false;
      owner.generation += 1;
    };
  }, []);

  /** Reads every shared pet and returns their ids; `fresh` also finds one shared moments ago. */
  const loadCommunityPets = useCallback(async (options?: { readonly fresh?: boolean }): Promise<ReadonlySet<string>> => {
    const owner = petsRequestOwnerRef.current;
    try {
      const result = await api.listCommunityPets(options);
      if (!owner.mounted) return communityPetIdsRef.current;
      setCommunityFailed(!result.ok);
      if (!result.ok) {
        logPetsEvent("community-pets-load-failed", { kind: result.kind, message: result.message });
        return communityPetIdsRef.current;
      }
      communityPetIdsRef.current = new Set(result.data.map((pet) => pet.id));
      setCommunityPets(result.data);
      logPetsEvent("community-pets-loaded", { pets: result.data.length });
    } catch (err) {
      if (owner.mounted) setCommunityFailed(true);
      logPetsEvent("community-pets-load-failed", { error: String((err as Error)?.message ?? err) });
    }
    return communityPetIdsRef.current;
  }, [api]);

  const loadPetsData = useCallback(async () => {
    const owner = petsRequestOwnerRef.current;
    const generation = ++owner.generation;
    setError("");
    // The user's own pets are on disk: show them at once instead of after the online catalog.
    const loadInstalledPets = async () => {
      const [installedState, installedCompanions, sceneIds] = await Promise.all([
        api.getPetsState(),
        api.getCompanions(),
        // Scenes are decoration: a pet falls back to its default one instead of blocking the page.
        api.listCustomScenes().catch((err: unknown) => {
          logPetsEvent("custom-scenes-load-failed", { error: String((err as Error)?.message ?? err) });
          return [];
        }),
      ]);
      if (owner.mounted && owner.generation === generation) {
        setState(installedState);
        setFavoritePetIds(installedState.preferences.favoritePetIds ?? []);
        setPetRatings(installedState.preferences.petRatings ?? {});
        setCompanions(installedCompanions);
        setCustomSceneIds(sceneIds);
      }
      return { nextState: installedState, nextCompanions: installedCompanions };
    };
    const [{ nextState, nextCompanions }, nextCatalog] = await Promise.all([
      loadInstalledPets(),
      api.getCatalog(),
    ]);
    if (!owner.mounted || owner.generation !== generation) return;
    logPetsEvent("load-complete", {
      installed: nextState.pets.installed.length,
      defaultPetId: nextState.preferences.defaultPetId,
      catalogSource: nextCatalog.source,
      catalogPets: nextCatalog.pets.length,
      catalogPage: nextCatalog.page,
      catalogPageCount: nextCatalog.pageCount,
      companions: nextCompanions.companions.length,
      catalogError: nextCatalog.error,
      firstCatalogPet: nextCatalog.pets[0]
        ? {
            id: nextCatalog.pets[0].id,
            preview: imageDebug(nextCatalog.pets[0].preview),
            spritesheet: imageDebug(nextCatalog.pets[0].spritesheet),
          }
        : null,
    });
    setCatalog((current) => ({
      ...nextCatalog,
      motionPets: nextCatalog.motionPets ?? current?.motionPets,
    }));
    // Keep the pages already loaded, so adding a pet does not empty the gallery behind the user.
    const basePage = nextCatalog.page ?? 0;
    setCatalogPages((current) => ({ ...current, [basePage]: nextCatalog.pets }));
    const visiblePetIds = new Set<string>([
      ...nextState.pets.installed.map((pet) => pet.id),
      ...nextCatalog.pets.map((pet) => pet.id),
      ...(nextCatalog.motionPets ?? []).map((pet) => pet.id),
    ]);
    setSelectedId((current) => (
      current
      && (
        visiblePetIds.has(current)
        || communityPetIdsRef.current.has(current)
        || current === pendingDeepLinkPetIdRef.current
      )
        ? current
        : ""
    ));
    if (api.getMotionCatalog) {
      void api.getMotionCatalog()
        .then((nextMotionPets) => {
          if (!owner.mounted || owner.generation !== generation) return;
          if (!Array.isArray(nextMotionPets)) return;
          setCatalog((current) => (current ? { ...current, motionPets: nextMotionPets } : current));
        })
        .catch(() => undefined);
    }
    void api.listFeaturedGalleryPets()
      .then((result) => {
        if (owner.mounted && result.ok) setFeaturedGalleryIds(new Set(result.data));
      })
      .catch((err: unknown) => {
        logPetsEvent("featured-pets-load-failed", { error: String((err as Error)?.message ?? err) });
      });
    void loadCommunityPets().finally(() => {
      if (owner.mounted) setActivitySettled((current) => ({ ...current, community: true }));
    });
    if (api.getCatalogInsights) {
      void api.getCatalogInsights()
        .then((nextInsights) => {
          if (owner.mounted && nextInsights.available) {
            setCatalogInsights(nextInsights);
          }
        })
        .catch(() => undefined)
        .finally(() => {
          if (owner.mounted) setActivitySettled((current) => ({ ...current, insights: true }));
        });
    }
  }, [api, loadCommunityPets, pendingDeepLinkPetIdRef, setSelectedId]);

  const hydrateDeepLinkedPet = useCallback((petId: string, generation: number) => {
    setFormatTab("all");
    setFilter("all");
    setQuery("");
    void (async () => {
      try {
        // Resolve paginated Classic catalog page or Motion catalog so `loadPetsData`
        // never clears `selectedId` while the target pet's metadata is still loading.
        const [searchResult, motionPets] = await Promise.all([
          api.getCatalogSearch().catch(() => ({ pets: [] as SearchPetEntry[] })),
          api.getMotionCatalog ? api.getMotionCatalog().catch(() => null) : Promise.resolve(null),
        ]);
        if (generation !== petDeepLinkGenRef.current) return;

        if (Array.isArray(motionPets)) {
          setCatalog((current) => (current ? { ...current, motionPets } : current));
        }
        const match = searchResult.pets.find((pet) => pet.id === petId);
        if (match && typeof match.catalogPage === "number") {
          const targetPage = match.catalogPage;
          const pageData = await api.getCatalogPage(targetPage);
          if (generation !== petDeepLinkGenRef.current) return;
          if (pageData.pets.length > 0) {
            setCatalogPages((current) => ({ ...current, [targetPage]: pageData.pets }));
          }
        }
      } catch (err) {
        if (generation === petDeepLinkGenRef.current) {
          logPetsEvent("deep-link-pet-failed", { petId, error: String((err as Error)?.message ?? err) });
        }
      }
    })();
  }, [api, petDeepLinkGenRef]);

  const petsDataNeeded =
    petsRouteActive
    || currentRoute === "feed"
    || currentRoute === "notifications"
    || currentRoute === "studio"
    || currentRoute === "assistant";

  useEffect(() => {
    if (!petsDataNeeded) return;
    const unsubscribe = api.onPetInstallProgress((progress) => {
      setInstallProgress(progress);
    });
    return () => {
      unsubscribe();
      setInstallProgress(null);
    };
  }, [api, petsDataNeeded]);

  const reloadPetsData = useCallback(() => {
    const owner = petsRequestOwnerRef.current;
    const request = loadPetsData();
    const generation = owner.generation;
    void request.catch((err) => {
      if (owner.mounted && owner.generation === generation) {
        setError(String((err as Error)?.message ?? err));
      }
    });
  }, [loadPetsData]);

  useEffect(() => {
    if (petsDataNeeded) reloadPetsData();
  }, [petsDataNeeded, reloadPetsData]);

  // Companion and pet changes made elsewhere (a pet's menu, CLI / AI Setup)
  // keep the companion list, gallery badges, and detail actions current.
  useEffect(() => {
    if (!petsDataNeeded) return;
    const owner = petsRequestOwnerRef.current;
    const refreshCompanions = () => {
      void api.getCompanions().then((next) => {
        if (owner.mounted) setCompanions(next);
      }).catch((err: unknown) => {
        logPetsEvent("companions-refresh-failed", { error: String((err as Error)?.message ?? err) });
      });
    };
    const refreshInstalledPets = () => {
      void Promise.all([api.getPetsState(), api.getCompanions()]).then(([nextState, nextCompanions]) => {
        if (!owner.mounted) return;
        setState(nextState);
        setFavoritePetIds(nextState.preferences.favoritePetIds ?? []);
        setPetRatings(nextState.preferences.petRatings ?? {});
        setCompanions(nextCompanions);
      }).catch((err: unknown) => {
        logPetsEvent("pets-refresh-failed", { error: String((err as Error)?.message ?? err) });
      });
    };
    // Fires several times while a pet changes clothes, so only that pet is read again.
    const refreshOutfit = (petId: string) => {
      void api.getPetWardrobe(petId).then((wardrobe) => {
        if (!owner.mounted || !wardrobe) return;
        setState((current) => withPetOutfit(current, petId, wardrobe.requested));
      }).catch((err: unknown) => {
        logPetsEvent("outfit-refresh-failed", { petId, error: String((err as Error)?.message ?? err) });
      });
    };
    const unsubDashboard = api.onDashboardRefresh(refreshCompanions);
    const unsubWardrobe = api.onPetWardrobeChanged(refreshOutfit);
    const unsubCompanions = api.onCompanionsRefresh(refreshCompanions);
    const unsubPets = api.onPetsRefresh(refreshInstalledPets);
    return () => {
      unsubDashboard();
      unsubWardrobe();
      unsubCompanions();
      unsubPets();
    };
  }, [api, petsDataNeeded]);

  useEffect(() => {
    if (currentRoute !== "feed") return;
    let active = true;
    const refreshInstalledPlugins = () => {
      void api.getPluginsSnapshot().then((snapshot) => {
        if (!active) return;
        setInstalledPluginIds(new Set(snapshot.plugins.map((plugin) => plugin.id)));
      }).catch(() => undefined);
    };
    refreshInstalledPlugins();
    const unsubscribe = api.onPluginsRefresh(refreshInstalledPlugins);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [api, currentRoute]);

  const favoriteSet = useMemo(() => new Set(favoritePetIds), [favoritePetIds]);

  const allPets = useMemo(() => buildAllPetsList({
    state,
    catalog,
    catalogPages,
    communityPets,
    featuredGalleryIds,
    catalogInsights,
    favoriteSet,
    petRatings,
    localHeartDeltas,
    motionUnlocks,
  }), [state, catalog, catalogPages, communityPets, featuredGalleryIds, catalogInsights, favoriteSet, petRatings, localHeartDeltas, motionUnlocks]);

  const galleryPets = useMemo(() => buildGalleryPets({
    allPets,
    filter,
    query,
    sort,
    favoriteIds: favoritePetIds,
  }), [allPets, filter, query, sort, favoritePetIds]);

  const makerPets = useMemo(
    () => (makerName ? buildMakerPets(allPets, makerName) : []),
    [allPets, makerName],
  );

  // Any change to what the gallery lists starts it from the top again.
  const galleryView = makerName ? `maker|${makerName}` : [formatTab, filter, sort, query.trim()].join("|");
  const galleryLimit = shownGallery.view === galleryView ? shownGallery.count : galleryStep;
  const showMoreGalleryPets = useCallback(() => {
    setShownGallery({ view: galleryView, count: galleryLimit + galleryStep });
  }, [galleryView, galleryLimit]);

  const feedMotionPets = useMemo(
    () => allPets.filter((pet) => (
      pet.format === "motion" && !pet.builtIn && (pet.installed || !isExpiredUnclaimedDrop(pet.unlockState))
    )),
    [allPets],
  );

  // A Studio pet opened from the gallery gets its own id once installed; its page stays open.
  const selected = selectedId
    ? allPets.find((p) => p.id === selectedId) ?? allPets.find((p) => p.communityId === selectedId) ?? null
    : null;
  const primaryCompanion = companions?.companions.find((companion) => companion.id === companions.primaryCompanionId) ?? null;
  const defaultId = primaryCompanion?.petId ?? state?.preferences.defaultPetId;
  const companionForPet = useCallback(
    (petId: string) => companions?.companions.find((companion) => companion.petId === petId) ?? null,
    [companions],
  );
  const selectedCompanion = selected?.installed ? companionForPet(selected.id) : null;
  const canRemoveSelected = Boolean(selected?.installed && canRemovePet(selected, state?.pets.installed ?? []));

  useEffect(() => {
    if (!selected) return;
    logPetsEvent("selected-pet", {
      id: selected.id,
      sourceKind: selected.sourceKind,
      installed: selected.installed,
      builtIn: selected.builtIn,
      spriteVersion: selected.spriteLayout?.version,
      spriteRows: selected.spriteLayout?.rows,
      preview: imageDebug(selected.preview),
      spritesheet: imageDebug(selected.spritesheet),
      hasSafePreview: Boolean(safePetImage(selected.preview)),
      hasSafeSpritesheet: Boolean(safePetImage(selected.spritesheet)),
      catalogPages: Object.keys(catalogPages).join(","),
    });
    if (!selected.installed && selected.sourceKind === "catalog" && api.recordCatalogPetView) {
      const slug = resolveCatalogSlug(selected);
      void api.recordCatalogPetView(slug).catch(() => undefined);
    }
  }, [api, selected?.id]);

  async function act(label: string, fn: () => Promise<unknown>): Promise<void> {
    const owner = petsRequestOwnerRef.current;
    if (!owner.mounted || petOperationPendingRef.current || busy) return;
    petOperationPendingRef.current = true;
    owner.generation += 1;
    try {
      setBusy(label);
      setError("");
      await fn();
      if (owner.mounted) await loadPetsData();
    } catch (err) {
      if (owner.mounted) setError(String((err as Error)?.message ?? err));
    } finally {
      petOperationPendingRef.current = false;
      if (owner.mounted) setBusy("");
    }
  }

  async function installCommunityPet(projectId: string): Promise<void> {
    const result = await api.installFeedCommunityPet(projectId);
    if (!result.ok) throw new Error(result.message);
    logPetsEvent("community-pet-installed", { projectId, petId: result.data.petId });
  }

  /** Add a pet from Get pets: an official one by its id, a Studio one by its project. */
  async function handleInstallGalleryPet(petId: string): Promise<void> {
    const entry = allPets.find((pet) => pet.id === petId);
    setInstallingPetId(petId);
    try {
      await act(t("pets.busy.installing"), () => (
        entry?.sourceKind === "community" ? installCommunityPet(petId) : api.installPet(petId)
      ));
    } finally {
      if (petsRequestOwnerRef.current.mounted) {
        setInstallingPetId(null);
      }
    }
  }

  async function handleMakePrimary(pet: PetEntry): Promise<void> {
    const companion = companionForPet(pet.id);
    if (!companion || pet.broken) return;
    await act(t("pets.busy.settingPrimary"), async () => {
      await api.setPrimaryCompanion(companion.id);
      logPetsEvent("primary-updated", { petId: pet.id, companionId: companion.id });
    });
  }

  async function handleRename(pet: PetEntry, displayName: string): Promise<void> {
    const companion = companionForPet(pet.id);
    if (!companion || !displayName || displayName === companion.displayName) return;
    await act(t("pets.busy.renaming"), async () => {
      await api.updateCompanion(companion.id, { displayName });
      logPetsEvent("companion-renamed", { petId: pet.id, companionId: companion.id });
    });
  }

  async function handleRoaming(pet: PetEntry, roamingEnabled: boolean): Promise<void> {
    const companion = companionForPet(pet.id);
    if (!companion) return;
    await act(t("pets.busy.saving"), async () => {
      await api.updateCompanion(companion.id, { roamingEnabled });
      logPetsEvent("companion-roaming-updated", { petId: pet.id, companionId: companion.id, roamingEnabled });
    });
  }

  /** Scenes only change the Control Center, so this skips the busy state and full reload. */
  async function handleChooseScene(petId: string, previewScene: string): Promise<void> {
    const companion = companionForPet(petId);
    if (!companion) return;
    try {
      setCompanions(await api.updateCompanion(companion.id, { previewScene }));
      logPetsEvent("companion-scene-updated", { petId, companionId: companion.id, previewScene });
    } catch (err) {
      setError(String((err as Error)?.message ?? err));
    }
  }

  const customScenes = useMemo<CustomSceneControls>(() => ({
    ids: customSceneIds,
    add: async (file) => {
      const bytes = await prepareSceneImage(file);
      const sceneId = await api.addCustomScene(bytes);
      logPetsEvent("custom-scene-added", { sceneId, bytes: bytes.byteLength });
      setCustomSceneIds((current) => [...current, sceneId]);
      return sceneId;
    },
    remove: async (sceneId) => {
      await api.removeCustomScene(sceneId);
      logPetsEvent("custom-scene-removed", { sceneId });
      setCustomSceneIds((current) => current.filter((id) => id !== sceneId));
    },
  }), [api, customSceneIds]);

  async function handleBubbleLook(pet: PetEntry, bubbleLook: BubbleLook | null): Promise<void> {
    const companion = companionForPet(pet.id);
    if (!companion) return;
    await act(t("pets.busy.saving"), async () => {
      await api.updateCompanion(companion.id, { bubbleLook });
      logPetsEvent("companion-bubble-look-updated", {
        petId: pet.id,
        companionId: companion.id,
        style: bubbleLook?.style ?? "default",
      });
    });
  }

  async function handleDesktopVisibility(pet: PetEntry): Promise<void> {
    const companion = companionForPet(pet.id);
    if (!companion || pet.broken) return;
    const visible = !companion.visible;
    await act(visible ? t("pets.busy.showing") : t("pets.busy.hiding"), async () => {
      await api.updateCompanion(companion.id, { visible });
      logPetsEvent("visibility-updated", { petId: pet.id, companionId: companion.id, visible });
    });
  }

  async function handleToggleFavorite(petId: string, favorited: boolean): Promise<void> {
    const entry = allPets.find((candidate) => candidate.id === petId);
    const favoriteId = entry ? petOpinionId(entry) : petId;
    const insightsSlug = entry && (entry.sourceKind === "catalog" || entry.zip || entry.builtIn) ? resolveCatalogSlug(entry) : undefined;
    const requestSeq = ++favoriteRequestSeqRef.current;

    setFavoritePetIds((current) => (
      favorited
        ? (current.includes(favoriteId) ? current : [favoriteId, ...current])
        : current.filter((id) => id !== favoriteId)
    ));
    setLocalHeartDeltas((current) => ({ ...current, [favoriteId]: (current[favoriteId] ?? 0) + (favorited ? 1 : -1) }));

    if (!api.setPetFavorite) return;
    const setPetFavorite = api.setPetFavorite;
    const run = async () => {
      try {
        const result = await setPetFavorite(favoriteId, favorited, insightsSlug);
        if (favoriteRequestSeqRef.current === requestSeq) {
          setFavoritePetIds(result.favoritePetIds);
        }
        if (result.synced && typeof result.hearts === "number" && insightsSlug) {
          const syncedHearts = result.hearts;
          setCatalogInsights((current) => {
            if (!current) return current;
            const existing = current.items[insightsSlug];
            return {
              ...current,
              available: true,
              items: {
                ...current.items,
                [insightsSlug]: existing
                  ? { ...existing, hearts: syncedHearts }
                  : { downloads: 0, views: 0, hearts: syncedHearts, creator: null },
              },
            };
          });
          setLocalHeartDeltas((current) => {
            if (!(favoriteId in current)) return current;
            const next = { ...current };
            delete next[favoriteId];
            return next;
          });
        }
      } catch (err) {
        setFavoritePetIds((current) => (
          favorited
            ? current.filter((id) => id !== favoriteId)
            : (current.includes(favoriteId) ? current : [favoriteId, ...current])
        ));
        setLocalHeartDeltas((current) => {
          const next = { ...current };
          delete next[favoriteId];
          return next;
        });
        setError(String((err as Error)?.message ?? err));
      }
    };
    const queued = favoriteQueueRef.current.then(run, run);
    favoriteQueueRef.current = queued;
    await queued;
  }

  function showFeatured(target: FeaturedPetTarget, featured: boolean): void {
    if (target.source === "community") {
      setCommunityPets((current) => current.map((pet) => (pet.id === target.id ? { ...pet, featured } : pet)));
      return;
    }
    setFeaturedGalleryIds((current) => {
      const next = new Set(current);
      if (featured) {
        next.add(target.id);
      } else {
        next.delete(target.id);
      }
      return next;
    });
  }

  /** The team's own switch: shown at once, and taken back when Studio refuses. */
  async function handleToggleFeatured(petId: string, featured: boolean): Promise<void> {
    const entry = allPets.find((candidate) => candidate.id === petId);
    const target = entry ? featuredPetTarget(entry) : null;
    if (!target) return;
    showFeatured(target, featured);
    const result = await api.setPetFeatured(target, featured);
    logPetsEvent("featured-updated", { ...target, featured, ok: result.ok });
    if (!result.ok && petsRequestOwnerRef.current.mounted) {
      showFeatured(target, !featured);
      setError(result.message);
    }
  }

  async function handleRatePet(
    petId: string,
    paws: number | null,
  ): Promise<void> {
    const entry = allPets.find((candidate) => candidate.id === petId);
    const opinionId = entry ? petOpinionId(entry) : petId;
    const insightsTarget = entry ? ratingTarget(entry) : undefined;
    const requestSeq = ++ratingRequestSeqRef.current;
    const previousRating = petRatings[opinionId] ?? null;

    setPetRatings((current) => {
      const next = { ...current };
      if (paws === null) {
        delete next[opinionId];
      } else {
        next[opinionId] = { paws, updatedAt: Date.now() };
      }
      return next;
    });

    if (!api.setPetRating) return;
    const setPetRatingApi = api.setPetRating;
    const run = async () => {
      try {
        const result = await setPetRatingApi(opinionId, paws, insightsTarget);
        if (ratingRequestSeqRef.current === requestSeq) {
          setPetRatings(result.petRatings);
        }
        const { summary } = result;
        if (result.synced && summary && insightsTarget) {
          setCatalogInsights((current) => (
            current ? withPetRatingSummary(current, insightsTarget, summary) : current
          ));
        }
      } catch (err) {
        setPetRatings((current) => {
          const next = { ...current };
          if (previousRating) {
            next[opinionId] = previousRating;
          } else {
            delete next[opinionId];
          }
          return next;
        });
        setError(String((err as Error)?.message ?? err));
      }
    };
    const queued = ratingQueueRef.current.then(run, run);
    ratingQueueRef.current = queued;
    await queued;
  }

  function retryCatalogSearch(): void {
    const controller = catalogSearchControllerRef.current;
    if (!controller) return;
    controller.retry();
    if (petsRouteActive) {
      void controller.startFetch("pets", () => api.getCatalogSearch());
    }
  }

  useEffect(() => {
    const controller = catalogSearchControllerRef.current;
    if (!controller) return;
    controller.onRouteTransition(petsRouteActive ? "pets" : currentRoute);
    if (petsRouteActive) {
      void controller.startFetch("pets", () => api.getCatalogSearch());
    }
    return () => controller.cancelPending();
  }, [api, petsRouteActive, currentRoute]);

  useEffect(() => {
    if (!petsRouteActive || !catalogSearch) {
      setHydratingRemotePages(false);
      setRemotePagesCapped(false);
      return;
    }
    const { pages, capped } = collectRemotePagesToHydrate({
      state,
      catalogSearch,
      catalogPages,
      catalogInsights,
      favoriteSet,
      filter: makerName ? "all" : filter,
      query: makerName ?? query,
      sort,
    });
    setRemotePagesCapped(capped);
    if (!pages.size) {
      setHydratingRemotePages(false);
      setPagesSettled(true);
      return;
    }
    let cancelled = false;
    setHydratingRemotePages(true);
    void Promise.all(
      [...pages].map((page) => api.getCatalogPage(page).catch((err) => ({
        source: "error",
        pets: [],
        error: String((err as Error)?.message ?? err),
        page,
      } as CatalogState))),
    ).then((results) => {
      if (cancelled) return;
      setHydratingRemotePages(false);
      const loaded = results.filter((result) => result.source !== "error");
      // Without a new page the state must stay as it is, or this effect would ask again at once.
      if (loaded.length) {
        setCatalogPages((current) => {
          const next = { ...current };
          for (const result of loaded) next[result.page ?? 0] = result.pets;
          return next;
        });
      }
      const firstError = results.find((result) => result.source === "error")?.error;
      if (firstError) setError(firstError);
    });
    return () => {
      cancelled = true;
    };
  }, [api, catalogPages, catalogSearch, catalogInsights, favoriteSet, filter, query, makerName, sort, state, petsRouteActive]);

  // The first ranking needs numbers and pages that arrive separately. Waiting for them keeps cards from
  // jumping around, but never for long: offline, the gallery opens with what it has.
  useEffect(() => {
    if (!petsRouteActive || galleryReady || !catalog) return;
    if (catalog.error || (pagesSettled && activitySettled.insights && activitySettled.community)) {
      setGalleryReady(true);
      return;
    }
    const timer = window.setTimeout(() => setGalleryReady(true), maxGalleryWaitMs);
    return () => window.clearTimeout(timer);
  }, [petsRouteActive, galleryReady, catalog, pagesSettled, activitySettled]);

  const myPets = useMemo(
    () => buildMyPetsList({ state, allPets, companionForPet }),
    [state, allPets, companionForPet],
  );

  // Studio pets count under their project id too, which is how the Community and Studio pages know them.
  const installedPetIdSet = useMemo(() => {
    const ids = new Set<string>();
    for (const pet of state?.pets.installed ?? []) {
      ids.add(pet.id);
      if (pet.source?.kind === "studio") ids.add(pet.source.projectId);
    }
    return ids;
  }, [state]);

  const installedStudioVersions = useMemo(() => {
    const versions = new Map<string, InstalledStudioVersion>();
    for (const { source } of state?.pets.installed ?? []) {
      if (source?.kind === "studio" && source.atlasVersion !== undefined) {
        versions.set(source.projectId, {
          atlasVersion: source.atlasVersion,
          outfitVersions: source.outfitVersions ?? [],
        });
      }
    }
    return versions;
  }, [state]);

  const composerPets = useMemo(
    () => buildComposerPetOptions({ state, catalogSearch, catalog, catalogPages, communityPets }),
    [state, catalogSearch, catalog, catalogPages, communityPets],
  );

  const petDetailApi = useMemo(() => ({
    ...api,
    updatePersonality: async (companionId: string, personality: Omit<CompanionRecord["personality"], "petName">) => {
      const next = await api.updateCompanion(companionId, { personality });
      setCompanions(next);
      return next;
    },
  }), [api]);

  function wardrobeApiFor(pet: PetEntry): PetWardrobeApi {
    const canGetCatalogOutfits = hasCatalogPetExtrasUpdate(pet.installedZip, pet.wardrobeZip);
    return {
      load: api.getPetWardrobe,
      update: api.updatePetWardrobe,
      retryOutfit: api.retryPetOutfit,
      onWardrobeChanged: api.onPetWardrobeChanged,
      installCatalogOutfits: canGetCatalogOutfits
        ? async () => {
            await api.installPetWardrobe(pet.id);
            await loadPetsData();
          }
        : undefined,
    };
  }

  const resetFilters = useCallback(() => {
    setFilter("all");
    setQuery("");
  }, []);

  return {
    state,
    companions,
    catalog,
    catalogSearchState,
    catalogInsights,
    installProgress,
    galleryLimit,
    galleryReady,
    communityFailed,
    formatTab,
    setFormatTab,
    filter,
    setFilter,
    sort,
    setSort,
    query,
    setQuery,
    makerPets,
    busy,
    installingPetId,
    hydratingRemotePages,
    remotePagesCapped,
    error,
    setError,
    installedPluginIds,
    setInstalledPluginIds,
    installedPetIdSet,
    installedStudioVersions,
    composerPets,
    loadPetsData,
    reloadPetsData,
    hydrateDeepLinkedPet,
    loadCommunityPets,
    allPets,
    galleryPets,
    feedMotionPets,
    myPets,
    selected,
    selectedCompanion,
    canRemoveSelected,
    defaultId,
    act,
    handleInstallGalleryPet,
    handleMakePrimary,
    handleRename,
    handleRoaming,
    handleChooseScene,
    customScenes,
    handleBubbleLook,
    handleToggleFavorite,
    handleToggleFeatured,
    handleRatePet,
    handleDesktopVisibility,
    retryCatalogSearch,
    showMoreGalleryPets,
    petDetailApi,
    wardrobeApiFor,
    resetFilters,
  };
}
