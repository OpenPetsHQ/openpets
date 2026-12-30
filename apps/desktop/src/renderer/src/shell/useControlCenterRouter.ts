import { useCallback, useEffect, useRef, useState } from "react";
import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import {
  normalizeControlCenterRouteTarget,
  type ControlCenterRouteTarget,
} from "../../../control-center/control-center-route.js";
import type { FeedDeepLink } from "../feed/FeedPage.js";
import type { FeedbackDeepLink } from "../feedback/FeedbackPage.js";
import type { AgentsTab } from "../integrations/AgentsPage.js";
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

/** The open page of someone who made gallery pets, and where it was opened from. */
export interface OpenPetMaker {
  readonly name: string;
  readonly returnTarget: DetailReturnTarget;
}

function resolveShellRoute(target: ControlCenterRouteTarget): ShellRoute {
  if (target.route === "whats-new") return "feed";
  if (target.route === "ai-setup") return "integrations";
  return target.route;
}

function initialControlCenterRoute(): ControlCenterRouteTarget {
  try {
    const params = new URLSearchParams(window.location.search);
    const rawFeedCompose = params.get("feedCompose");
    const rawFeedbackCompose = params.get("feedbackCompose");
    return normalizeControlCenterRouteTarget({
      route: params.get("route"),
      assistantTab: params.get("assistantTab"),
      petId: params.get("petId"),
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
  const [currentRoute, setCurrentRoute] = useState<ShellRoute>(() => resolveShellRoute(initialTarget));
  const [agentsTab, setAgentsTab] = useState<AgentsTab>(() => (
    initialTarget.route === "ai-setup" ? "ai-setup" : "agents"
  ));
  const [agentsTabSeq, setAgentsTabSeq] = useState(1);
  const [teamsReturnTab, setTeamsReturnTab] = useState<DetailReturnTarget["teamsTab"] | undefined>(undefined);
  const [teamsReturnTabSeq, setTeamsReturnTabSeq] = useState(0);
  const [studioDeepLink, setStudioDeepLink] = useState<StudioDeepLink | null>(() => (
    initialTarget.route === "studio" && (initialTarget.studioProjectId || initialTarget.studioCreate)
      ? {
          ...(initialTarget.studioProjectId ? { projectId: initialTarget.studioProjectId } : {}),
          ...(initialTarget.studioCreate ? { create: true } : {}),
          seq: 1,
        }
      : null
  ));
  const [assistantTab, setAssistantTab] = useState<"providers" | undefined>(initialTarget.assistantTab);
  const [selectedId, setSelectedId] = useState(initialTarget.route === "pets" ? initialTarget.petId ?? "" : "");
  const [detailReturnTarget, setDetailReturnTarget] = useState<DetailReturnTarget | null>(null);
  const [openMaker, setOpenMaker] = useState<OpenPetMaker | null>(null);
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
  const pendingDeepLinkPetIdRef = useRef<string | null>(null);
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
    readonly tab?: string;
    readonly returnTarget?: DetailReturnTarget;
  }): void => {
    petDeepLinkGenRef.current += 1;
    setDetailReturnTarget(target.returnTarget ?? null);
    setCurrentRoute("plugins");
    setAssistantTab(undefined);
    setSelectedId("");
    setPluginsDeepLink({
      ...(target.pluginId ? { pluginId: target.pluginId } : {}),
      ...(target.tab === "installed" || target.tab === "browse" ? { tab: target.tab } : {}),
      seq: ++deepLinkSeqRef.current,
    });
  }, []);

  const openFeedDeepLink = useCallback((target: {
    readonly filter?: FeedDeepLink["filter"];
    readonly challengeSlug?: string;
    readonly creatorUsername?: string;
    readonly compose?: boolean;
    readonly preTaggedPetId?: string;
    readonly returnTarget?: DetailReturnTarget;
  }): void => {
    setFeedDeepLink({
      ...(target.filter ? { filter: target.filter } : {}),
      ...(target.challengeSlug ? { challengeSlug: target.challengeSlug } : {}),
      ...(target.creatorUsername ? { creatorUsername: target.creatorUsername } : {}),
      ...(target.compose ? { compose: target.compose } : {}),
      ...(target.preTaggedPetId ? { preTaggedPetId: target.preTaggedPetId } : {}),
      seq: ++deepLinkSeqRef.current,
    });
    navigateToRoute("feed");
    setDetailReturnTarget(target.returnTarget ?? null);
  }, [navigateToRoute]);

  const openFeedUpdatesDeepLink = useCallback((): void => {
    openFeedDeepLink({ filter: "updates" });
  }, [openFeedDeepLink]);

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
  }), [api, onRouteResetPetFilters]);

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
    openFeedUpdatesDeepLink,
    activatePetDeepLinkState,
  };
}
