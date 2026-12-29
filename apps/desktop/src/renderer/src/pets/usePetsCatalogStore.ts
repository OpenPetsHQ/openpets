import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { CatalogInsightsSnapshot } from "../../../pets/pet-catalog-insights.js";
import type { PetInstallProgress } from "../../../pets/pet-installation.js";
import type { PersistedPetRating, PetRatingTagId } from "../../../pets/pet-rating-contract.js";
import type { BubbleLook } from "../../../state/bubble-look-core.js";
import type { CompanionRecord, CompanionSnapshot } from "../../../state/companion-state.js";
import type { MotionUnlocksUiSnapshot } from "../../../studio/motion-unlocks-service.js";
import {
  createCatalogSearchController,
  initialCatalogSearchState,
  type CatalogSearchFetchController,
  type CatalogSearchState,
  type SearchPetEntry,
} from "../catalog-search-state.js";
import { imageDebug, logPetsEvent, safePetImage } from "../components/PetSprite.js";
import type { ShellRoute } from "../shell/AppShell.js";
import type { GetPetsFilter, GetPetsFormatTab, GetPetsSort } from "./GetPetsPage.js";
import {
  isExpiredUnclaimedDrop,
} from "@open-pets/pet-format/motion-unlocks";
import {
  resolveCatalogSlug,
  sortCatalogPets,
} from "./pet-browser-helpers.js";
import {
  buildAllPetsList,
  buildComposerPetOptions,
  buildGalleryPets,
  buildMyPetsList,
  collectRemotePagesToHydrate,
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
  const [catalogInsights, setCatalogInsights] = useState<CatalogInsightsSnapshot | null>(null);
  const [favoritePetIds, setFavoritePetIds] = useState<readonly string[]>([]);
  const [petRatings, setPetRatings] = useState<Readonly<Record<string, PersistedPetRating>>>({});
  const [localHeartDeltas, setLocalHeartDeltas] = useState<Readonly<Record<string, number>>>({});
  const [installProgress, setInstallProgress] = useState<PetInstallProgress | null>(null);
  const [catalogPage, setCatalogPage] = useState(0);
  const [formatTab, setFormatTab] = useState<GetPetsFormatTab>("all");
  const [filter, setFilter] = useState<GetPetsFilter>("all");
  const [sort, setSort] = useState<GetPetsSort>("recommended");
  const [query, setQuery] = useState("");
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
    const basePage = nextCatalog.page ?? 0;
    setCatalogPage(basePage);
    setCatalogPages((current) => (
      pendingDeepLinkPetIdRef.current
        ? { ...current, [basePage]: nextCatalog.pets }
        : { [basePage]: nextCatalog.pets }
    ));
    const visiblePetIds = new Set<string>([
      ...nextState.pets.installed.map((pet) => pet.id),
      ...nextCatalog.pets.map((pet) => pet.id),
      ...(nextCatalog.motionPets ?? []).map((pet) => pet.id),
    ]);
    setSelectedId((current) => (
      current && (visiblePetIds.has(current) || current === pendingDeepLinkPetIdRef.current)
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
    if (api.getCatalogInsights) {
      void api.getCatalogInsights()
        .then((nextInsights) => {
          if (owner.mounted && nextInsights.available) {
            setCatalogInsights(nextInsights);
          }
        })
        .catch(() => undefined);
    }
  }, [api, pendingDeepLinkPetIdRef, setSelectedId]);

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
    catalogInsights,
    favoriteSet,
    petRatings,
    localHeartDeltas,
    motionUnlocks,
  }), [state, catalog, catalogPages, catalogInsights, favoriteSet, petRatings, localHeartDeltas, motionUnlocks]);

  const galleryPets = useMemo(() => buildGalleryPets({
    allPets,
    filter,
    query,
    sort,
    favoriteIds: favoritePetIds,
  }), [allPets, filter, query, sort, favoritePetIds]);

  const feedMotionPets = useMemo(
    () =>
      sortCatalogPets(
        allPets.filter((pet) => pet.format === "motion" && !pet.builtIn && (pet.installed || !isExpiredUnclaimedDrop(pet.unlockState))),
        "recommended",
        (pet) => pet.stats ?? null,
        (pet) => pet.createdAt,
        (pet) => pet.rarity,
      ),
    [allPets],
  );

  const selected = selectedId ? allPets.find((p) => p.id === selectedId) ?? null : null;
  const primaryCompanion = companions?.companions.find((companion) => companion.id === companions.primaryCompanionId) ?? null;
  const defaultId = primaryCompanion?.petId ?? state?.preferences.defaultPetId;
  const companionForPet = useCallback(
    (petId: string) => companions?.companions.find((companion) => companion.petId === petId) ?? null,
    [companions],
  );
  const selectedCompanion = selected?.installed ? companionForPet(selected.id) : null;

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

  async function handleInstallCatalogPet(petId: string): Promise<void> {
    setInstallingPetId(petId);
    try {
      await act(t("pets.busy.installing"), () => api.installPet(petId));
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
    const insightsSlug = entry && (entry.sourceKind === "catalog" || entry.zip) ? resolveCatalogSlug(entry) : undefined;
    const requestSeq = ++favoriteRequestSeqRef.current;

    setFavoritePetIds((current) => (
      favorited
        ? (current.includes(petId) ? current : [petId, ...current])
        : current.filter((id) => id !== petId)
    ));
    setLocalHeartDeltas((current) => ({ ...current, [petId]: (current[petId] ?? 0) + (favorited ? 1 : -1) }));

    if (!api.setPetFavorite) return;
    const setPetFavorite = api.setPetFavorite;
    const run = async () => {
      try {
        const result = await setPetFavorite(petId, favorited, insightsSlug);
        if (favoriteRequestSeqRef.current === requestSeq) {
          setFavoritePetIds(result.favoritePetIds);
        }
        if (result.synced && typeof result.hearts === "number" && insightsSlug) {
          const syncedHearts = result.hearts;
          setCatalogInsights((current) => {
            if (!current) return current;
            const existing = current.items[insightsSlug];
            return {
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
            if (!(petId in current)) return current;
            const next = { ...current };
            delete next[petId];
            return next;
          });
        }
      } catch (err) {
        setFavoritePetIds((current) => (
          favorited
            ? current.filter((id) => id !== petId)
            : (current.includes(petId) ? current : [petId, ...current])
        ));
        setLocalHeartDeltas((current) => {
          const next = { ...current };
          delete next[petId];
          return next;
        });
        setError(String((err as Error)?.message ?? err));
      }
    };
    const queued = favoriteQueueRef.current.then(run, run);
    favoriteQueueRef.current = queued;
    await queued;
  }

  async function handleRatePet(
    petId: string,
    paws: number | null,
    tags: readonly PetRatingTagId[],
  ): Promise<void> {
    const entry = allPets.find((candidate) => candidate.id === petId);
    const insightsSlug = entry && (entry.sourceKind === "catalog" || entry.zip || entry.installedZip)
      ? resolveCatalogSlug({
          id: entry.id,
          zip: entry.zip ?? entry.installedZip,
          preview: entry.preview,
          spritesheet: entry.spritesheet,
        })
      : undefined;
    const requestSeq = ++ratingRequestSeqRef.current;
    const previousRating = petRatings[petId] ?? null;

    setPetRatings((current) => {
      const next = { ...current };
      if (paws === null) {
        delete next[petId];
      } else {
        next[petId] = { paws, tags, updatedAt: Date.now() };
      }
      return next;
    });

    if (!api.setPetRating) return;
    const setPetRatingApi = api.setPetRating;
    const run = async () => {
      try {
        const result = await setPetRatingApi(petId, paws, tags, insightsSlug);
        if (ratingRequestSeqRef.current === requestSeq) {
          setPetRatings(result.petRatings);
        }
        if (result.synced && result.summary && insightsSlug) {
          const syncedSummary = result.summary;
          setCatalogInsights((current) => {
            if (!current) return current;
            const existing = current.items[insightsSlug];
            return {
              available: true,
              items: {
                ...current.items,
                [insightsSlug]: existing
                  ? {
                      ...existing,
                      ratingAverage: syncedSummary.average,
                      ratingCount: syncedSummary.count,
                      ratingDistribution: syncedSummary.distribution,
                      topTags: syncedSummary.topTags,
                    }
                  : {
                      downloads: 0,
                      views: 0,
                      hearts: 0,
                      ratingAverage: syncedSummary.average,
                      ratingCount: syncedSummary.count,
                      ratingDistribution: syncedSummary.distribution,
                      topTags: syncedSummary.topTags,
                      creator: null,
                    },
              },
            };
          });
        }
      } catch (err) {
        setPetRatings((current) => {
          const next = { ...current };
          if (previousRating) {
            next[petId] = previousRating;
          } else {
            delete next[petId];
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
      filter,
      query,
      sort,
    });
    setRemotePagesCapped(capped);
    if (!pages.size) {
      setHydratingRemotePages(false);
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
      setCatalogPages((current) => {
        const next = { ...current };
        for (const result of results) if (result.source !== "error") next[result.page ?? 0] = result.pets;
        return next;
      });
      const firstError = results.find((result) => result.source === "error")?.error;
      if (firstError) setError(firstError);
    });
    return () => {
      cancelled = true;
    };
  }, [api, catalogPages, catalogSearch, catalogInsights, favoriteSet, filter, query, sort, state, petsRouteActive]);

  async function loadCatalogPage(page: number): Promise<void> {
    if (catalogPages[page]) {
      setCatalogPage(page);
      return;
    }
    try {
      setBusy(t("pets.busy.loadingPage"));
      setError("");
      const next = await api.getCatalogPage(page);
      setCatalog((current) => ({ ...next, motionPets: next.motionPets ?? current?.motionPets }));
      setCatalogPage(next.page ?? page);
      setCatalogPages((pages) => ({ ...pages, [next.page ?? page]: next.pets }));
    } catch (err) {
      setError(String((err as Error)?.message ?? err));
    } finally {
      setBusy("");
    }
  }

  const myPets = useMemo(
    () => buildMyPetsList({ state, allPets, favoriteSet, companionForPet }),
    [state, allPets, favoriteSet, companionForPet],
  );

  const installedPetIdSet = useMemo(
    () => new Set((state?.pets.installed ?? []).map((pet) => pet.id)),
    [state],
  );

  const composerPets = useMemo(
    () => buildComposerPetOptions({ state, catalogSearch, catalog, catalogPages }),
    [state, catalogSearch, catalog, catalogPages],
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
    catalogPage,
    formatTab,
    setFormatTab,
    filter,
    setFilter,
    sort,
    setSort,
    query,
    setQuery,
    busy,
    installingPetId,
    hydratingRemotePages,
    remotePagesCapped,
    error,
    setError,
    installedPluginIds,
    setInstalledPluginIds,
    installedPetIdSet,
    composerPets,
    loadPetsData,
    reloadPetsData,
    hydrateDeepLinkedPet,
    allPets,
    galleryPets,
    feedMotionPets,
    myPets,
    selected,
    selectedCompanion,
    defaultId,
    act,
    handleInstallCatalogPet,
    handleMakePrimary,
    handleRename,
    handleRoaming,
    handleChooseScene,
    customScenes,
    handleBubbleLook,
    handleToggleFavorite,
    handleRatePet,
    handleDesktopVisibility,
    retryCatalogSearch,
    loadCatalogPage,
    openStudio: () => void api.openStudio().catch((err) => setError(String((err as Error)?.message ?? err))),
    petDetailApi,
    wardrobeApiFor,
    resetFilters,
  };
}
