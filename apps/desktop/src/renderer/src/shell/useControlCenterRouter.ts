import { useCallback, useEffect, useRef, useState } from "react";
import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import {
  normalizeControlCenterRouteTarget,
  type ControlCenterPetTab,
  type ControlCenterRouteTarget,
} from "../../../control-center/control-center-route.js";
import { readBeforeReload, useReloadState } from "../hooks/useReloadState.js";
import type { FeedDeepLink } from "../feed/FeedPage.js";
import type { FeedbackDeepLink } from "../feedback/FeedbackPage.js";
import type { AgentsTab } from "../integrations/AgentsPage.js";
import type { NotificationsTabId } from "../feed/NotificationsPage.js";
import type { PluginsDeepLink } from "../plugins/PluginsPage.js";
import type { StudioDeepLink } from "../studio/StudioPage.js";
import type { ShellRoute } from "./AppShell.js";

/** Routes whose pages read the pets state and catalog. */
export function isPetsRoute(route: ShellRoute): boolean {
  return route === "pets" || route === "get-pets";
}

/** Where a page goes back to when another page opened it. */
export interface DetailReturnTarget {
  readonly route: ShellRoute;
  readonly backLabel: string;
  readonly teamsTab?: "overview" | "pets" | "plugins" | "check-ins";
  /** The pet page to go back to, when the other page was opened from one. */
  readonly petId?: string;
}

export interface PetTabLink {
  readonly petId: string;
  readonly tab: ControlCenterPetTab;
}

/** The open page of someone who made gallery pets, and where it was opened from. */
export interface OpenPetMaker {
  readonly name: string;
  readonly returnTarget: DetailReturnTarget;
}

function resolveShellRoute(target: ControlCenterRouteTarget): ShellRoute {
  if (target.route === "whats-new") return "notifications";
  if (target.route === "ai-setup") return "integrations";
  return target.route;
}

const routeKey = "route";
/** The Studio pet that was open; Studio opens it again once its pets are loaded. */
export const studioProjectKey = "studio-project";

function initialControlCenterRoute(): ControlCenterRouteTarget {
  // The address still holds the link that first opened the window; a reload must not follow it again.
  if (readBeforeReload(routeKey) !== null) return { route: "pets" };
  try {
    const params = new URLSearchParams(window.location.search);
    const rawFeedCompose = params.get("feedCompose");
    const rawFeedbackCompose = params.get("feedbackCompose");
    return normalizeControlCenterRouteTarget({
      route: params.get("route"),
      assistantTab: params.get("assistantTab"),
      petId: params.get("petId"),
      petTab: params.get("petTab"),
      feedFilter: params.get("feedFilter"),
      feedCompose: rawFeedCompose === "1" || rawFeedCompose === "true",
      challengeSlug: params.get("challengeSlug"),
      creatorUsername: params.get("creatorUsername"),
      preTaggedPetId: params.get("preTaggedPetId"),
      feedbackCategory: params.get("feedbackCategory"),
      feedbackCompose: rawFeedbackCompose === "1" || rawFeedbackCompose === "true",
      feedbackPostId: params.get("feedbackPostId"),
      studioProjectId: params.get("studioProjectId"),
      studioCreate: params.get("studioCreate") === "1" || params.get("studioCreate") === "true",
    });
  } catch {
    return { route: "pets" };
  }
}

function petTabLinkOf(target: ControlCenterRouteTarget): PetTabLink | null {
  if (target.route !== "pets" || !target.petId || !target.petTab) return null;
  return { petId: target.petId, tab: target.petTab };
}

/**
 * Owns active Control Center route, deep-link targets, selected pet ID,
 * return-target routing for cross-tab `PetDetailPage` opens, and `onRouteChange`
 * subscription with stable navigation callbacks.
 */
export function useControlCenterRouter(options: {
  readonly api: ControlCenterApi;
  readonly onRouteResetPetFilters?: () => void;
}) {
  const { api, onRouteResetPetFilters } = options;

  const [initialTarget] = useState<ControlCenterRouteTarget>(() => initialControlCenterRoute());
  const [currentRoute, setCurrentRoute] = useReloadState<ShellRoute>(routeKey, () => resolveShellRoute(initialTarget));
  const [agentsTab, setAgentsTab] = useReloadState<AgentsTab>("agents-link", () => (
    initialTarget.route === "ai-setup" ? "ai-setup" : "agents"
  ));
  const [agentsTabSeq, setAgentsTabSeq] = useState(1);
  const [teamsReturnTab, setTeamsReturnTab] = useState<DetailReturnTarget["teamsTab"] | undefined>(undefined);
  const [teamsReturnTabSeq, setTeamsReturnTabSeq] = useState(0);
  const [studioDeepLink, setStudioDeepLink] = useState<StudioDeepLink | null>(() => {
    const reopenedProjectId = readBeforeReload<string>(studioProjectKey);
    if (reopenedProjectId) return { projectId: reopenedProjectId, seq: 1 };
    if (initialTarget.route !== "studio" || (!initialTarget.studioProjectId && !initialTarget.studioCreate)) {
      return null;
    }
    return {
      ...(initialTarget.studioProjectId ? { projectId: initialTarget.studioProjectId } : {}),
      ...(initialTarget.studioCreate ? { create: true } : {}),
      seq: 1,
    };
  });
  const [assistantTab, setAssistantTab] = useState<"providers" | undefined>(initialTarget.assistantTab);
  const [selectedId, setSelectedId] = useReloadState<string>(
    "pet",
    initialTarget.route === "pets" ? initialTarget.petId ?? "" : "",
  );
  /** A pet page tab that a link asked for; the page clears it once open. */
  const [petTabLink, setPetTabLink] = useState<PetTabLink | null>(() => petTabLinkOf(initialTarget));
  const [detailReturnTarget, setDetailReturnTarget] = useReloadState<DetailReturnTarget | null>("return-target", null);
  const [openMaker, setOpenMaker] = useReloadState<OpenPetMaker | null>("maker", null);
  const [notificationsTab, setNotificationsTab] = useReloadState<NotificationsTabId>(
    "notifications-tab",
    initialTarget.route === "whats-new" ? "whats-new" : "for-you",
  );
  const [pluginsDeepLink, setPluginsDeepLink] = useState<PluginsDeepLink | null>(null);
  const [feedbackDeepLink, setFeedbackDeepLink] = useState<FeedbackDeepLink | null>(() => (
    initialTarget.route === "feedback"
      ? {
          category: initialTarget.feedbackCategory,
          compose: initialTarget.feedbackCompose,
          postId: initialTarget.feedbackPostId,
        }
      : null
  ));
  const [feedDeepLink, setFeedDeepLink] = useState<FeedDeepLink | null>(() => (
    initialTarget.route === "feed"
      && (
        initialTarget.feedFilter
        || initialTarget.feedCompose
        || initialTarget.challengeSlug
        || initialTarget.creatorUsername
        || initialTarget.preTaggedPetId
      )
      ? {
          ...(initialTarget.feedFilter ? { filter: initialTarget.feedFilter } : {}),
          ...(initialTarget.feedCompose ? { compose: initialTarget.feedCompose } : {}),
          ...(initialTarget.challengeSlug ? { challengeSlug: initialTarget.challengeSlug } : {}),
          ...(initialTarget.creatorUsername ? { creatorUsername: initialTarget.creatorUsername } : {}),
          ...(initialTarget.preTaggedPetId ? { preTaggedPetId: initialTarget.preTaggedPetId } : {}),
          seq: 1,
        }
      : null
  ));

  const deepLinkSeqRef = useRef(1);
  const petDeepLinkGenRef = useRef(0);
  // A pet that was open may be in a part of the gallery that is still to load.
  const pendingDeepLinkPetIdRef = useRef<string | null>(selectedId || null);
  const detailReturnTargetRef = useRef<DetailReturnTarget | null>(null);
  detailReturnTargetRef.current = detailReturnTarget;

  const navigateToRoute = useCallback((route: ShellRoute): void => {
    petDeepLinkGenRef.current += 1;
    pendingDeepLinkPetIdRef.current = null;
    setPluginsDeepLink(null);
    setDetailReturnTarget(null);
    setCurrentRoute(route);
    setAssistantTab(undefined);
    setSelectedId("");
    setOpenMaker(null);
    if (route === "notifications") {
      setNotificationsTab("for-you");
    }
  }, []);

  const openAgentsTab = useCallback((tab: AgentsTab): void => {
    petDeepLinkGenRef.current += 1;
    pendingDeepLinkPetIdRef.current = null;
    setPluginsDeepLink(null);
    setDetailReturnTarget(null);
    setAgentsTab(tab);
    setAgentsTabSeq((seq) => seq + 1);
    setCurrentRoute("integrations");
    setAssistantTab(undefined);
    setSelectedId("");
  }, []);

  const openAssistantProviders = useCallback((): void => {
    petDeepLinkGenRef.current += 1;
    pendingDeepLinkPetIdRef.current = null;
    setPluginsDeepLink(null);
    setDetailReturnTarget(null);
    setCurrentRoute("assistant");
    setAssistantTab("providers");
    setSelectedId("");
  }, []);

  const closeDetail = useCallback((): void => {
    petDeepLinkGenRef.current += 1;
    pendingDeepLinkPetIdRef.current = null;
    const returnTarget = detailReturnTargetRef.current;
    setSelectedId(returnTarget?.petId ?? "");
    setDetailReturnTarget(null);
    if (returnTarget) {
      if (returnTarget.route === "teams" && returnTarget.teamsTab) {
        setTeamsReturnTab(returnTarget.teamsTab);
        setTeamsReturnTabSeq((seq) => seq + 1);
      }
      setCurrentRoute(returnTarget.route);
    }
  }, []);

  const openPluginsDeepLink = useCallback((target: {
    readonly pluginId?: string;
    readonly tab?: PluginsDeepLink["tab"];
    readonly returnTarget?: DetailReturnTarget;
  }): void => {
    petDeepLinkGenRef.current += 1;
    setDetailReturnTarget(target.returnTarget ?? null);
    setCurrentRoute("plugins");
    setAssistantTab(undefined);
    setSelectedId("");
    setPluginsDeepLink({
      ...(target.pluginId ? { pluginId: target.pluginId } : {}),
      ...(target.tab ? { tab: target.tab } : {}),
      seq: ++deepLinkSeqRef.current,
    });
  }, []);

  const openFeedDeepLink = useCallback((target: {
    readonly filter?: FeedDeepLink["filter"];
    readonly challengeSlug?: string;
    readonly creatorUsername?: string;
    readonly creatorTab?: FeedDeepLink["creatorTab"];
    readonly compose?: boolean;
    readonly preTaggedPetId?: string;
    readonly returnTarget?: DetailReturnTarget;
  }): void => {
    setFeedDeepLink({
      ...(target.filter ? { filter: target.filter } : {}),
      ...(target.challengeSlug ? { challengeSlug: target.challengeSlug } : {}),
      ...(target.creatorUsername ? { creatorUsername: target.creatorUsername } : {}),
      ...(target.creatorTab ? { creatorTab: target.creatorTab } : {}),
      ...(target.compose ? { compose: target.compose } : {}),
      ...(target.preTaggedPetId ? { preTaggedPetId: target.preTaggedPetId } : {}),
      seq: ++deepLinkSeqRef.current,
    });
    navigateToRoute("feed");
    setDetailReturnTarget(target.returnTarget ?? null);
  }, [navigateToRoute]);

  /** News from OpenPets is a tab of Notifications. */
  const openWhatsNew = useCallback((): void => {
    navigateToRoute("notifications");
    setNotificationsTab("whats-new");
  }, [navigateToRoute]);

  const activatePetDeepLinkState = useCallback(
    (route: "pets" | "get-pets", petId: string, returnTarget: DetailReturnTarget | null = null): number => {
      const generation = ++petDeepLinkGenRef.current;
      pendingDeepLinkPetIdRef.current = petId;
      setPluginsDeepLink(null);
      setDetailReturnTarget(returnTarget);
      setOpenMaker(null);
      setCurrentRoute(route);
      setAssistantTab(undefined);
      setSelectedId(petId);
      return generation;
    },
    [],
  );

  useEffect(() => {
    return () => {
      petDeepLinkGenRef.current += 1;
      pendingDeepLinkPetIdRef.current = null;
    };
  }, []);

  useEffect(() => api.onRouteChange((target) => {
    const normalized = normalizeControlCenterRouteTarget(target);
    if (normalized.route === "whats-new") {
      openWhatsNew();
      return;
    }
    setDetailReturnTarget(null);
    setOpenMaker(null);
    if (normalized.route === "ai-setup") {
      setAgentsTab("ai-setup");
      setAgentsTabSeq((seq) => seq + 1);
      setCurrentRoute("integrations");
      setAssistantTab(undefined);
      setSelectedId("");
      return;
    }
    setCurrentRoute(normalized.route);
    setPetTabLink(petTabLinkOf(normalized));
    if (normalized.route === "studio" && (normalized.studioProjectId || normalized.studioCreate)) {
      setStudioDeepLink({
        ...(normalized.studioProjectId ? { projectId: normalized.studioProjectId } : {}),
        ...(normalized.studioCreate ? { create: true } : {}),
        seq: ++deepLinkSeqRef.current,
      });
    }
    setAssistantTab(normalized.route === "assistant" ? normalized.assistantTab : undefined);
    if (
      normalized.route === "feed"
      && (
        normalized.feedFilter
        || normalized.feedCompose
        || normalized.challengeSlug
        || normalized.creatorUsername
        || normalized.preTaggedPetId
      )
    ) {
      setFeedDeepLink({
        ...(normalized.feedFilter ? { filter: normalized.feedFilter } : {}),
        ...(normalized.feedCompose ? { compose: normalized.feedCompose } : {}),
        ...(normalized.challengeSlug ? { challengeSlug: normalized.challengeSlug } : {}),
        ...(normalized.creatorUsername ? { creatorUsername: normalized.creatorUsername } : {}),
        ...(normalized.preTaggedPetId ? { preTaggedPetId: normalized.preTaggedPetId } : {}),
        seq: ++deepLinkSeqRef.current,
      });
    }
    if (normalized.route === "feedback") {
      setFeedbackDeepLink({
        category: normalized.feedbackCategory,
        compose: normalized.feedbackCompose,
        postId: normalized.feedbackPostId,
      });
    }
    if (normalized.route === "pets" && normalized.petId) {
      // A pet link must open even if the current search or filter hides it.
      onRouteResetPetFilters?.();
      setSelectedId(normalized.petId);
    }
  }), [api, onRouteResetPetFilters, openWhatsNew]);

  const clearPetTabLink = useCallback((): void => setPetTabLink(null), []);

  /** Asks the page of a pet to start on this tab, whether it is already open or about to be. */
  const requestPetTab = useCallback((petId: string, tab: PetTabLink["tab"]): void => {
    setPetTabLink({ petId, tab });
  }, []);

  const openMakerPage = useCallback((maker: OpenPetMaker): void => {
    navigateToRoute("get-pets");
    setOpenMaker(maker);
  }, [navigateToRoute]);

  const closeMakerPage = useCallback((): void => {
    if (!openMaker) return;
    const { route, petId } = openMaker.returnTarget;
    navigateToRoute(route);
    setSelectedId(petId ?? "");
  }, [navigateToRoute, openMaker]);

  const openCreators = useCallback((returnTarget: DetailReturnTarget): void => {
    navigateToRoute("creators");
    setDetailReturnTarget(returnTarget);
  }, [navigateToRoute]);

  /** Without a return target the page has no way back of its own, as when a menu opens it. */
  const openSupport = useCallback((returnTarget: DetailReturnTarget | null): void => {
    navigateToRoute("support");
    setDetailReturnTarget(returnTarget);
  }, [navigateToRoute]);

  const openStudioDeepLink = useCallback((options: { readonly projectId?: string; readonly create?: boolean } = {}): void => {
    petDeepLinkGenRef.current += 1;
    pendingDeepLinkPetIdRef.current = null;
    setPluginsDeepLink(null);
    setDetailReturnTarget(null);
    setSelectedId("");
    if (options.projectId || options.create) {
      setStudioDeepLink({
        ...(options.projectId ? { projectId: options.projectId } : {}),
        ...(options.create ? { create: true } : {}),
        seq: ++deepLinkSeqRef.current,
      });
    }
    setCurrentRoute("studio");
  }, []);

  return {
    currentRoute,
    petsRouteActive: isPetsRoute(currentRoute),
    agentsTab,
    agentsTabSeq,
    teamsReturnTab,
    teamsReturnTabSeq,
    assistantTab,
    selectedId,
    setSelectedId,
    petTabLink,
    clearPetTabLink,
    requestPetTab,
    detailReturnTarget,
    openMaker,
    openMakerPage,
    closeMakerPage,
    pluginsDeepLink,
    setPluginsDeepLink,
    feedbackDeepLink,
    setFeedbackDeepLink,
    feedDeepLink,
    setFeedDeepLink,
    studioDeepLink,
    setStudioDeepLink,
    petDeepLinkGenRef,
    pendingDeepLinkPetIdRef,
    navigateToRoute,
    openAgentsTab,
    openAssistantProviders,
    closeDetail,
    openPluginsDeepLink,
    openFeedDeepLink,
    openStudioDeepLink,
    openCreators,
    openSupport,
    openWhatsNew,
    notificationsTab,
    setNotificationsTab,
    activatePetDeepLinkState,
  };
}
