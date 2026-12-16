import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type {
  ControlCenterApi,
  ControlCenterCatalogState,
  ControlCenterCatalogUiPet,
  ControlCenterInstalledPet,
  ControlCenterPetsStateSnapshot,
} from "../../ipc/control-center-ipc-contract.js";
import {
  normalizeControlCenterRouteTarget,
  type ControlCenterRouteTarget,
} from "../../control-center/control-center-route.js";
import { controlCenterApi } from "./control-center-api.js";
import { I18nProvider, useI18n, type I18nSnapshot } from "./i18n";
import "./styles.css";
import "./shell/control-center.css";
import openPetsLogoUrl from "../../../assets/openpets-logo.webp";
import defaultThumbUrl from "../../../assets/built-in-pet/thumbnail.webp";
import { TeamsView } from "./teams/TeamsView.js";
import { SettingsPage } from "./settings/SettingsPage.js";
import { AssistantPage } from "./assistant/AssistantPage.js";
import { getCatalogPetSpriteLayout, type PetSpriteLayout } from "./pet-preview-state.js";
import {
  createCatalogSearchController,
  initialCatalogSearchState,
  type CatalogSearchFetchController,
  type CatalogSearchState,
  type SearchPetEntry,
} from "./catalog-search-state.js";

import { AgentsPage } from "./integrations/index.js";
import { AccessibleDialog } from "./components/ui/AccessibleDialog.js";
import { Button } from "./components/ui/Button.js";
import { PetPreviewCard, imageDebug, installedPetSpritesheetUrl, logPetsEvent, safePetImage } from "./components/PetSprite.js";
import { PetDetailPage } from "./pets/PetDetailPage.js";
import { CompanionsPage, type CompanionCardPet } from "./pets/CompanionsPage.js";
import { GetPetsPage, type GetPetsFilter, type GetPetsFormatTab, type GetPetsSort } from "./pets/GetPetsPage.js";
import {
  downloadsScore,
  lookupCatalogPetInsights,
  lovedScore,
  popularityScore,
  resolveCatalogSlug,
  sortCatalogPets,
} from "./pets/pet-browser-helpers.js";
import {
  isExpiredUnclaimedDrop,
  motionPetUnlockKey,
  type MotionUnlockState,
} from "@open-pets/pet-format/motion-unlocks";
import type {
  MotionUnlockNotification,
  MotionUnlocksUiSnapshot,
} from "../../studio/motion-unlocks-service.js";
import { IconSparkles, IconX } from "@tabler/icons-react";
import type { MotionUnlockActionHandlers } from "./pets/motion-rarity.js";
import type { CatalogInsightsSnapshot, CatalogPetInsights } from "../../pets/pet-catalog-insights.js";
import type { PetInstallProgress } from "../../pets/pet-installation.js";
import { AppShell, type ShellRoute } from "./shell/AppShell.js";
import type { CompanionRecord, CompanionSnapshot } from "../../state/companion-state.js";
import { WhatsNewHost } from "./whats-new/WhatsNewDialog.js";
import { FeedPage, type FeedDeepLink } from "./feed/FeedPage.js";
import type { ComposerPetOption } from "./feed/MomentComposerDialog.js";
import { FeedbackPage, type FeedbackDeepLink } from "./feedback/FeedbackPage.js";
import { AnnouncementsHost } from "./announcements/AnnouncementsHost.js";
import type {
  AnnouncementAction,
  AnnouncementActionSlot,
  AnnouncementSnapshot,
  ResolvedAnnouncement,
} from "../../updates/announcements-contract.js";
import { UpdateHost } from "./updates/UpdateHost.js";
import { hasCatalogPetExtrasUpdate } from "./pets/wardrobe-state.js";
import type { PetWardrobeApi } from "./pets/use-pet-wardrobe.js";
import type {
  AppearanceTheme,
  UpdateStatus,
} from "./settings/settings-types.js";
import type { RemotePairingResult } from "./integrations/connections-types.js";
import { PluginsPage, type PluginsDeepLink } from "./plugins/PluginsPage.js";
import { AiSetupPage } from "./ai-setup/AiSetupPage.js";

export type { ControlCenterApi };

type InstalledPet = ControlCenterInstalledPet;
type PetEntry = Omit<ControlCenterCatalogUiPet, "description" | "zip"> & {
  description?: string;
  zip?: string;
  searchText?: string;
  thumbnail?: string;
  capabilities?: { outfits: boolean; activities: boolean; gaze: boolean };
  unlockState?: MotionUnlockState;
  spriteLayout?: PetSpriteLayout;
  stats?: CatalogPetInsights | null;
  favorited?: boolean;
  catalogPage?: number;
  sourceKind?: "installed" | "catalog" | "codex";
  installed?: boolean;
  builtIn?: boolean;
  protected?: boolean;
  broken?: boolean;
  brokenReason?: string;
  installedZip?: string;
};
type StateSnapshot = ControlCenterPetsStateSnapshot;
type CatalogState = Omit<ControlCenterCatalogState, "pets" | "motionPets"> & {
  pets: readonly PetEntry[];
  motionPets?: readonly PetEntry[];
};

const api = controlCenterApi();

function resolveAppearanceTheme(theme: AppearanceTheme): "light" | "dark" {
  if (theme === "dark" || theme === "light") return theme;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyAppearanceTheme(theme: AppearanceTheme) {
  const resolved = resolveAppearanceTheme(theme);
  document.documentElement.dataset.appearanceTheme = theme;
  document.body.classList.toggle("theme-dark", resolved === "dark");
  document.body.classList.toggle("theme-light", resolved === "light");
  document.body.style.colorScheme = resolved;
}

// Inline SVG Icons for actions, pagination, and filters

const SetDefaultIcon = () => (
  <svg className="btn-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
  </svg>
);

const RefreshIcon = () => (
  <svg className="btn-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
    <path d="M21 3v5h-5" />
    <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
    <path d="M3 21v-5h5" />
  </svg>
);

const ShieldIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.5 3.8 17 5 19 5a1 1 0 0 1 1 1Z" />
  </svg>
);

/** Routes whose pages read the pets state and catalog. */
function isPetsRoute(route: ShellRoute): boolean {
  return route === "pets" || route === "get-pets";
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
      feedbackCategory: params.get("feedbackCategory"),
      feedbackCompose: rawFeedbackCompose === "1" || rawFeedbackCompose === "true",
      feedbackPostId: params.get("feedbackPostId"),
    });
  } catch {
    return { route: "pets" };
  }
}

type RemoteTokenHandoffState = {
  result: RemotePairingResult;
  endpoint: string | null;
} | null;

function RemoteTokenHandoffModal({
  handoff,
  onDismiss,
}: {
  handoff: RemoteTokenHandoffState;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  const [copiedToken, setCopiedToken] = useState(false);
  const [copiedPosix, setCopiedPosix] = useState(false);
  const [copiedPowerShell, setCopiedPowerShell] = useState(false);
  const [copiedCliCheck, setCopiedCliCheck] = useState(false);

  const result = handoff?.result;
  const endpoint = handoff?.endpoint;

  const posixSnippet = endpoint && result ? `export OPENPETS_REMOTE_ENDPOINT="${endpoint}"
export OPENPETS_REMOTE_CLIENT_ID="${result.clientId}"
export OPENPETS_REMOTE_TOKEN="${result.token}"` : "";

  const powerShellSnippet = endpoint && result ? `$env:OPENPETS_REMOTE_ENDPOINT="${endpoint}"
$env:OPENPETS_REMOTE_CLIENT_ID="${result.clientId}"
$env:OPENPETS_REMOTE_TOKEN="${result.token}"` : "";

  const cliCheckSnippet = "npx -y @open-pets/cli@latest status";

  async function handleCopyToken() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.token);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 2000);
    } catch {
      setCopiedToken(false);
    }
  }

  async function handleCopyPosix() {
    if (!posixSnippet) return;
    try {
      await navigator.clipboard.writeText(posixSnippet);
      setCopiedPosix(true);
      setTimeout(() => setCopiedPosix(false), 2000);
    } catch {
      setCopiedPosix(false);
    }
  }

  async function handleCopyPowerShell() {
    if (!powerShellSnippet) return;
    try {
      await navigator.clipboard.writeText(powerShellSnippet);
      setCopiedPowerShell(true);
      setTimeout(() => setCopiedPowerShell(false), 2000);
    } catch {
      setCopiedPowerShell(false);
    }
  }

  async function handleCopyCliCheck() {
    try {
      await navigator.clipboard.writeText(cliCheckSnippet);
      setCopiedCliCheck(true);
      setTimeout(() => setCopiedCliCheck(false), 2000);
    } catch {
      setCopiedCliCheck(false);
    }
  }

  function handleDone() {
    setCopiedToken(false);
    setCopiedPosix(false);
    setCopiedPowerShell(false);
    setCopiedCliCheck(false);
    onDismiss();
  }

  return (
    <AccessibleDialog
      isOpen={Boolean(handoff)}
      onClose={handleDone}
      titleId="remote-token-title"
      descriptionId="remote-token-warning"
      closeOnBackdropClick={false}
      preventEscapeClose={true}
      className="max-w-lg"
    >
      {result && (
        <>
          <div className="flex items-center gap-2 text-emerald-600">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <path d="m9 12 2 2 4-4" />
            </svg>
            <h3 id="remote-token-title" className="m-0 font-monoDisplay text-xl font-black text-navy">{t("settings.remote.tokenModal.title")}</h3>
          </div>
          <p id="remote-token-warning" className="text-xs font-semibold text-amber-800 bg-amber-50 p-3 rounded-xl border border-amber-200 m-0">
            {t("settings.remote.tokenModal.warning")}
          </p>

          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <span className="text-[10px] font-bold text-slatecopy uppercase tracking-wider">{t("settings.remote.tokenModal.clientIdLabel")}</span>
              <code className="bg-slate-100 p-2 rounded-xl text-xs font-mono text-navy select-all break-all border border-slate-200">
                {result.clientId}
              </code>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-slatecopy uppercase tracking-wider">{t("settings.remote.tokenModal.tokenLabel")}</span>
                <Button variant="secondary" size="compact" onClick={() => void handleCopyToken()}>
                  {copiedToken ? t("settings.remote.tokenModal.copied") : t("settings.remote.tokenModal.copyToken")}
                </Button>
              </div>
              <code className="bg-blue-50/70 p-3 rounded-xl text-xs font-mono text-brand select-all break-all border border-blue-200/80 font-bold">
                {result.token}
              </code>
            </div>

            <div className="flex flex-col gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-bold text-slatecopy uppercase tracking-wider">{t("settings.remote.tokenModal.guidanceTitle")}</span>
              {endpoint ? (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-slatecopy uppercase">{t("settings.remote.tokenModal.posixLabel")}</span>
                      <Button variant="secondary" size="compact" onClick={() => void handleCopyPosix()}>
                        {copiedPosix ? t("settings.remote.tokenModal.copied") : t("settings.remote.tokenModal.copyToken")}
                      </Button>
                    </div>
                    <pre className="m-0 p-2 bg-white rounded border border-slate-200 text-[11px] font-mono text-navy overflow-x-auto leading-relaxed select-all">
{posixSnippet}
                    </pre>
                  </div>

                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-slatecopy uppercase">{t("settings.remote.tokenModal.powerShellLabel")}</span>
                      <Button variant="secondary" size="compact" onClick={() => void handleCopyPowerShell()}>
                        {copiedPowerShell ? t("settings.remote.tokenModal.copied") : t("settings.remote.tokenModal.copyToken")}
                      </Button>
                    </div>
                    <pre className="m-0 p-2 bg-white rounded border border-slate-200 text-[11px] font-mono text-navy overflow-x-auto leading-relaxed select-all">
{powerShellSnippet}
                    </pre>
                  </div>

                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-slatecopy uppercase">{t("settings.remote.tokenModal.cliCheckLabel")}</span>
                      <Button variant="secondary" size="compact" onClick={() => void handleCopyCliCheck()}>
                        {copiedCliCheck ? t("settings.remote.tokenModal.copied") : t("settings.remote.tokenModal.copyToken")}
                      </Button>
                    </div>
                    <pre className="m-0 p-2 bg-white rounded border border-slate-200 text-[11px] font-mono text-navy overflow-x-auto leading-relaxed select-all">
{cliCheckSnippet}
                    </pre>
                    <small className="text-[11px] text-slatecopy mt-0.5">{t("settings.remote.tokenModal.cliCheckExplanation")}</small>
                  </div>
                </div>
              ) : (
                <p className="m-0 text-xs text-amber-800 bg-amber-50 p-2 rounded border border-amber-200 font-semibold">
                  {t("settings.remote.tokenModal.noEndpointGuidance")}
                </p>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-3 mt-2">
            <Button variant="primary" size="compact" onClick={handleDone}>
              {t("settings.remote.tokenModal.done")}
            </Button>
          </div>
        </>
      )}
    </AccessibleDialog>
  );
}

function ControlCenter({ onAppearanceThemeChange }: { onAppearanceThemeChange: (theme: AppearanceTheme) => void }) {
  const { t } = useI18n();
  const [initialTarget] = useState<ControlCenterRouteTarget>(() => initialControlCenterRoute());
  const [currentRoute, setCurrentRoute] = useState<ShellRoute>(() => (
    initialTarget.route === "whats-new" ? "feed" : initialTarget.route
  ));
  const [assistantTab, setAssistantTab] = useState<"providers" | undefined>(initialTarget.assistantTab);
  const [feedbackDeepLink, setFeedbackDeepLink] = useState<FeedbackDeepLink | null>(() => (
    initialTarget.route === "feedback"
      ? {
          category: initialTarget.feedbackCategory,
          compose: initialTarget.feedbackCompose,
          postId: initialTarget.feedbackPostId,
        }
      : null
  ));
  const [remoteTokenHandoff, setRemoteTokenHandoff] = useState<RemoteTokenHandoffState>(null);
  const [state, setState] = useState<StateSnapshot | null>(null);
  const [companions, setCompanions] = useState<CompanionSnapshot | null>(null);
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
  const [whatsNewSettled, setWhatsNewSettled] = useState(false);
  const [updatePromptSettled, setUpdatePromptSettled] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [updateModalRequestCount, setUpdateModalRequestCount] = useState(0);
  const autoModalClaimedRef = useRef(false);
  type PromoDialog = "update" | "announcement";
  const [activePromoDialog, setActivePromoDialog] = useState<PromoDialog | null>(null);
  const activePromoDialogRef = useRef<PromoDialog | null>(null);
  const claimAutoModal = useCallback(() => {
    if (autoModalClaimedRef.current) {
      return false;
    }
    autoModalClaimedRef.current = true;
    return true;
  }, []);
  const openPromoDialog = useCallback((dialog: PromoDialog, automatic: boolean) => {
    if (activePromoDialogRef.current || (automatic && !claimAutoModal())) {
      return false;
    }
    autoModalClaimedRef.current = true;
    activePromoDialogRef.current = dialog;
    setActivePromoDialog(dialog);
    return true;
  }, [claimAutoModal]);
  const closePromoDialog = useCallback((dialog: PromoDialog) => {
    if (activePromoDialogRef.current === dialog) {
      activePromoDialogRef.current = null;
      setActivePromoDialog(null);
    }
  }, []);
  const openUpdateDialog = useCallback((automatic: boolean) => openPromoDialog("update", automatic), [openPromoDialog]);
  const closeUpdateDialog = useCallback(() => closePromoDialog("update"), [closePromoDialog]);
  const openAnnouncementDialog = useCallback((automatic: boolean) => openPromoDialog("announcement", automatic), [openPromoDialog]);
  const closeAnnouncementDialog = useCallback(() => closePromoDialog("announcement"), [closePromoDialog]);
  const handleWhatsNewSettled = useCallback(() => setWhatsNewSettled(true), []);
  const handleUpdatePromptSettled = useCallback(() => setUpdatePromptSettled(true), []);
  const handleUpdateStatusChange = useCallback((next: UpdateStatus | null) => setUpdateStatus(next), []);
  const handleOpenUpdateModal = useCallback(() => setUpdateModalRequestCount((count) => count + 1), []);
  const catalogSearch = catalogSearchState.pets;
  const [catalogInsights, setCatalogInsights] = useState<CatalogInsightsSnapshot | null>(null);
  const [favoritePetIds, setFavoritePetIds] = useState<readonly string[]>([]);
  const [localHeartDeltas, setLocalHeartDeltas] = useState<Readonly<Record<string, number>>>({});
  const [installProgress, setInstallProgress] = useState<PetInstallProgress | null>(null);
  const [catalogPage, setCatalogPage] = useState(0);
  const [selectedId, setSelectedId] = useState(initialTarget.route === "pets" ? initialTarget.petId ?? "" : "");
  const [formatTab, setFormatTab] = useState<GetPetsFormatTab>("all");
  const [filter, setFilter] = useState<GetPetsFilter>("all");
  const [sort, setSort] = useState<GetPetsSort>("recommended");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [announcementSnapshot, setAnnouncementSnapshot] = useState<AnnouncementSnapshot | null>(null);
  const [pluginsDeepLink, setPluginsDeepLink] = useState<PluginsDeepLink | null>(null);
  const [feedDeepLink, setFeedDeepLink] = useState<FeedDeepLink | null>(() =>
    initialTarget.route === "feed" && (initialTarget.feedFilter || initialTarget.feedCompose)
      ? {
          ...(initialTarget.feedFilter ? { filter: initialTarget.feedFilter } : {}),
          ...(initialTarget.feedCompose ? { compose: initialTarget.feedCompose } : {}),
          seq: 1,
        }
      : null,
  );
  const [installedPluginIds, setInstalledPluginIds] = useState<ReadonlySet<string>>(() => new Set());
  const deepLinkSeqRef = useRef(1);
  const petDeepLinkGenRef = useRef(0);
  const pendingDeepLinkPetIdRef = useRef<string | null>(null);
  const petsRequestOwnerRef = useRef({ mounted: false, generation: 0 });
  const petOperationPendingRef = useRef(false);
  const favoriteQueueRef = useRef<Promise<void>>(Promise.resolve());
  const favoriteRequestSeqRef = useRef(0);
  const [motionUnlocks, setMotionUnlocks] = useState<MotionUnlocksUiSnapshot | null>(null);
  const [claimingTargetKey, setClaimingTargetKey] = useState<string | null>(null);
  const [unlockNotice, setUnlockNotice] = useState<MotionUnlockNotification | null>(null);

  const loadMotionUnlocks = useCallback((refreshStudio = false) => {
    if (!api.getMotionUnlocks) return;
    void api.getMotionUnlocks({ refreshStudio })
      .then((snapshot) => {
        setMotionUnlocks(snapshot);
        if (snapshot.newlyUnlocked.length > 0) {
          setUnlockNotice(snapshot.newlyUnlocked[0]!);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadMotionUnlocks(false);
    const unsubUnlocks = api.onMotionUnlocksChanged((event) => {
      if (event.newlyUnlocked.length > 0) {
        setUnlockNotice(event.newlyUnlocked[0]!);
      }
      loadMotionUnlocks(false);
    });
    const unsubSession = api.onStudioSessionChanged(() => {
      loadMotionUnlocks(true);
    });
    const handleWindowFocus = () => {
      loadMotionUnlocks(false);
    };
    window.addEventListener("focus", handleWindowFocus);
    return () => {
      unsubUnlocks();
      unsubSession();
      window.removeEventListener("focus", handleWindowFocus);
    };
  }, [loadMotionUnlocks]);

  // Re-evaluate timed `limited_claim` drops right when their next startsAt or
  // endsAt boundary arrives so open Control Center windows never show stale CTAs.
  useEffect(() => {
    if (!motionUnlocks) return;
    const nowMs = Date.now();
    let nextBoundaryMs = Infinity;
    for (const unlockState of Object.values(motionUnlocks.targets)) {
      if (unlockState.unlocked || unlockState.rule?.kind !== "limited_claim") continue;
      if (unlockState.startsAt) {
        const startMs = Date.parse(unlockState.startsAt);
        if (Number.isFinite(startMs) && startMs > nowMs) {
          nextBoundaryMs = Math.min(nextBoundaryMs, startMs);
        }
      }
      if (unlockState.endsAt) {
        const endMs = Date.parse(unlockState.endsAt);
        if (Number.isFinite(endMs) && endMs > nowMs) {
          nextBoundaryMs = Math.min(nextBoundaryMs, endMs);
        }
      }
    }
    if (!Number.isFinite(nextBoundaryMs)) return;
    const maxTimerDelayMs = 24 * 60 * 60 * 1000;
    const delayMs = Math.max(250, Math.min(nextBoundaryMs - nowMs + 250, maxTimerDelayMs));
    const timer = window.setTimeout(() => {
      loadMotionUnlocks(false);
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [motionUnlocks, loadMotionUnlocks]);

  const handleClaimMotionUnlock = useCallback((targetKey: string) => {
    if (!api.claimMotionUnlock || claimingTargetKey) return;
    setClaimingTargetKey(targetKey);
    setError("");
    void api.claimMotionUnlock(targetKey)
      .then((result) => {
        if (result.ok) {
          setMotionUnlocks(result.data);
          if (result.data.newlyUnlocked.length > 0) {
            setUnlockNotice(result.data.newlyUnlocked[0]!);
          }
        } else {
          setError(result.message);
        }
      })
      .catch((err) => setError(String((err as Error)?.message ?? err)))
      .finally(() => setClaimingTargetKey(null));
  }, [claimingTargetKey]);

  const handleStartPrimaryFetch = useCallback(() => {
    if (!api.startPrimaryFetch) return;
    setError("");
    void api.startPrimaryFetch()
      .then((result) => {
        if (!result.started && result.reason) {
          setError(result.reason);
        }
      })
      .catch((err) => setError(String((err as Error)?.message ?? err)));
  }, []);

  const motionUnlockHandlers = useMemo<MotionUnlockActionHandlers>(() => ({
    onClaim: handleClaimMotionUnlock,
    onStartFetch: handleStartPrimaryFetch,
    onOpenFeed: () => navigateToRoute("feed"),
    onSignIn: () => navigateToRoute("feed"),
  }), [handleClaimMotionUnlock, handleStartPrimaryFetch]);

  useEffect(() => {
    const owner = { mounted: true, generation: 0 };
    petsRequestOwnerRef.current = owner;
    return () => {
      owner.mounted = false;
      owner.generation += 1;
      petDeepLinkGenRef.current += 1;
      pendingDeepLinkPetIdRef.current = null;
    };
  }, []);

  function navigateToRoute(route: ShellRoute): void {
    petDeepLinkGenRef.current += 1;
    pendingDeepLinkPetIdRef.current = null;
    setPluginsDeepLink(null);
    setCurrentRoute(route);
    setAssistantTab(undefined);
    setSelectedId("");
  }

  function openAssistantProviders(): void {
    petDeepLinkGenRef.current += 1;
    pendingDeepLinkPetIdRef.current = null;
    setPluginsDeepLink(null);
    setCurrentRoute("assistant");
    setAssistantTab("providers");
    setSelectedId("");
  }

  function openDeepLinkedPet(route: "pets" | "get-pets", petId: string): void {
    const generation = ++petDeepLinkGenRef.current;
    pendingDeepLinkPetIdRef.current = petId;
    setPluginsDeepLink(null);
    setCurrentRoute(route);
    setAssistantTab(undefined);
    setFormatTab("all");
    setFilter("all");
    setQuery("");
    setSelectedId(petId);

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
  }

  async function handleAnnouncementAction(
    announcement: ResolvedAnnouncement,
    action: AnnouncementAction,
    slot: AnnouncementActionSlot,
  ): Promise<void> {
    if (action.type === "external") {
      await api.openAnnouncementLink(announcement.id, slot);
      return;
    }
    if (action.type === "update") {
      if (updateStatus?.state === "available") {
        handleOpenUpdateModal();
        return;
      }
      const checked = await api.checkForUpdates().catch(() => null);
      if (checked?.state === "available") {
        setUpdateStatus(checked);
        handleOpenUpdateModal();
      } else {
        navigateToRoute("settings");
      }
      return;
    }
    if ((action.route === "pets" || action.route === "get-pets") && action.petId) {
      openDeepLinkedPet(action.route, action.petId);
      return;
    }
    if (action.route === "plugins" && (action.pluginId || action.tab === "installed" || action.tab === "browse")) {
      petDeepLinkGenRef.current += 1;
      setCurrentRoute("plugins");
      setAssistantTab(undefined);
      setSelectedId("");
      setPluginsDeepLink({
        ...(action.pluginId ? { pluginId: action.pluginId } : {}),
        ...(action.tab === "installed" || action.tab === "browse" ? { tab: action.tab } : {}),
        seq: ++deepLinkSeqRef.current,
      });
      return;
    }
    if (action.route === "assistant" && action.tab === "providers") {
      openAssistantProviders();
      return;
    }
    if (action.route === "whats-new") {
      setFeedDeepLink({ filter: "updates", seq: ++deepLinkSeqRef.current });
      navigateToRoute("feed");
      return;
    }
    navigateToRoute(action.route);
  }

  const handleRefreshAnnouncements = useCallback(async () => {
    const next = api.refreshAnnouncements
      ? await api.refreshAnnouncements()
      : await api.getAnnouncements();
    setAnnouncementSnapshot(next);
  }, []);

  const handleMarkAnnouncementsFeedSeen = useCallback(async (ids: readonly string[]) => {
    if (!api.markAnnouncementsFeedSeen || ids.length === 0) return;
    const next = await api.markAnnouncementsFeedSeen(ids);
    setAnnouncementSnapshot(next);
  }, []);

  useEffect(() => api.onRouteChange((target) => {
    const normalized = normalizeControlCenterRouteTarget(target);
    if (normalized.route === "whats-new") {
      return;
    }
    setCurrentRoute(normalized.route);
    setAssistantTab(normalized.route === "assistant" ? normalized.assistantTab : undefined);
    if (normalized.route === "feed" && (normalized.feedFilter || normalized.feedCompose)) {
      setFeedDeepLink({
        ...(normalized.feedFilter ? { filter: normalized.feedFilter } : {}),
        ...(normalized.feedCompose ? { compose: normalized.feedCompose } : {}),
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
      setFilter("all");
      setQuery("");
      setSelectedId(normalized.petId);
    }
  }), []);

  async function loadPetsData() {
    const owner = petsRequestOwnerRef.current;
    const generation = ++owner.generation;
    setError("");
    const [nextState, nextCatalog, nextCompanions] = await Promise.all([
      api.getPetsState(),
      api.getCatalog(),
      api.getCompanions(),
    ]);
    if (!owner.mounted || owner.generation !== generation) return;
    logPetsEvent("load-complete", { installed: nextState.pets.installed.length, defaultPetId: nextState.preferences.defaultPetId, catalogSource: nextCatalog.source, catalogPets: nextCatalog.pets.length, catalogPage: nextCatalog.page, catalogPageCount: nextCatalog.pageCount, companions: nextCompanions.companions.length, catalogError: nextCatalog.error, firstCatalogPet: nextCatalog.pets[0] ? { id: nextCatalog.pets[0].id, preview: imageDebug(nextCatalog.pets[0].preview), spritesheet: imageDebug(nextCatalog.pets[0].spritesheet) } : null });
    setState(nextState);
    setCatalog((current) => ({
      ...nextCatalog,
      motionPets: nextCatalog.motionPets ?? current?.motionPets,
    }));
    setFavoritePetIds(nextState.preferences.favoritePetIds ?? []);
    setCompanions(nextCompanions);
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
        .catch(() => {
          // Motion catalog is optional; Classic browsing remains usable offline.
        });
    }
    if (api.getCatalogInsights) {
      void api.getCatalogInsights()
        .then((nextInsights) => {
          if (owner.mounted && nextInsights.available) {
            setCatalogInsights(nextInsights);
          }
        })
        .catch(() => {
          // Public insights are optional; catalog browsing remains usable offline.
        });
    }
  }
  const petsRouteActive = isPetsRoute(currentRoute);
  const petsDataNeeded = petsRouteActive || currentRoute === "feed";

  useEffect(() => {
    if (!petsDataNeeded) return;
    const unsubscribe = api.onPetInstallProgress((progress) => {
      setInstallProgress(progress);
    });
    return () => {
      unsubscribe();
      setInstallProgress(null);
    };
  }, [petsDataNeeded]);

  useEffect(() => {
    if (!petsDataNeeded) return;
    const owner = petsRequestOwnerRef.current;
    const request = loadPetsData();
    const generation = owner.generation;
    void request.catch((err) => {
      if (owner.mounted && owner.generation === generation) {
        setError(String(err?.message ?? err));
      }
    });
  }, [petsDataNeeded]);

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
        setCompanions(nextCompanions);
      }).catch((err: unknown) => {
        logPetsEvent("pets-refresh-failed", { error: String((err as Error)?.message ?? err) });
      });
    };
    const unsubDashboard = api.onDashboardRefresh(refreshCompanions);
    const unsubCompanions = api.onCompanionsRefresh(refreshCompanions);
    const unsubPets = api.onPetsRefresh(refreshInstalledPets);
    return () => {
      unsubDashboard();
      unsubCompanions();
      unsubPets();
    };
  }, [petsDataNeeded]);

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
  }, [currentRoute]);

  const favoriteSet = useMemo(() => new Set(favoritePetIds), [favoritePetIds]);

  const allPets = useMemo(() => {
    const installed = new Map((state?.pets.installed ?? []).map((p) => [p.id, p]));
    const catalogMap = new Map<string, PetEntry>();
    for (const p of catalog?.motionPets ?? []) {
      catalogMap.set(p.id, p);
    }
    for (const pagePets of Object.values(catalogPages)) {
      for (const p of pagePets) {
        catalogMap.set(p.id, p);
      }
    }

    const withLocalHeartDelta = (petId: string, baseStats: CatalogPetInsights | null): CatalogPetInsights | null => {
      const delta = localHeartDeltas[petId] ?? 0;
      if (!baseStats) {
        return delta > 0 ? { downloads: 0, views: 0, hearts: delta, creator: null } : null;
      }
      if (delta === 0) return baseStats;
      return { ...baseStats, hearts: Math.max(0, baseStats.hearts + delta) };
    };

    const rows: PetEntry[] = (state?.pets.installed ?? []).map((p) => {
      const catalogPet = catalogMap.get(p.id);
      const localSpritesheet = p.id && !catalogPet ? installedPetSpritesheetUrl(p.id) : undefined;
      const spritesheet = safePetImage(catalogPet?.spritesheet) || safePetImage(localSpritesheet);
      const preview = safePetImage(catalogPet?.preview) || safePetImage(catalogPet?.thumbnail) || safePetImage(p.source && "preview" in p.source ? (p.source as { preview?: string }).preview : undefined) || safePetImage(localSpritesheet) || defaultThumbUrl;
      const previewClip = safePetImage(catalogPet?.previewClip);
      const spriteLayout = catalogPet?.spriteLayout ?? getCatalogPetSpriteLayout(catalogPet?.spriteVersionNumber) ?? p.spriteLayout;
      const category = catalogPet?.category;
      const original = catalogPet?.original;
      const featured = catalogPet?.featured;
      const format = p.format ?? catalogPet?.format;
      const previewFormat = p.previewFormat ?? catalogPet?.previewFormat;
      const previewWidth = p.previewWidth ?? catalogPet?.previewWidth;
      const previewHeight = p.previewHeight ?? catalogPet?.previewHeight;
      const capabilities = p.capabilities ?? catalogPet?.capabilities;
      const spriteVersionNumber = catalogPet?.spriteVersionNumber
        ?? (p.spriteLayout?.version === 2 ? 2 : undefined);
      const zip = catalogPet?.zip ?? (p.source && "zip" in p.source ? p.source.zip : undefined);
      const baseStats = catalogPet ? lookupCatalogPetInsights({ id: p.id, zip, preview, spritesheet }, catalogInsights) : null;
      const stats = withLocalHeartDelta(p.id, baseStats);
      const isCatalogBacked = p.builtIn || (p.source && p.source.kind !== "codex" && p.source.kind !== "team");
      const rarity = isCatalogBacked ? (catalogPet?.rarity ?? p.rarity) : undefined;
      const edition = isCatalogBacked ? (catalogPet?.edition ?? p.edition) : undefined;
      const unlockState = format === "motion" && isCatalogBacked
        ? motionUnlocks?.targets[motionPetUnlockKey(p.id)]
        : undefined;
      return {
        ...p,
        spritesheet,
        preview,
        previewClip,
        previewClips: catalogPet?.previewClips,
        zip,
        zipBytes: catalogPet?.zipBytes,
        wardrobeZipBytes: catalogPet?.wardrobeZipBytes,
        createdAt: catalogPet?.createdAt,
        spriteLayout,
        category,
        original,
        featured,
        format,
        rarity,
        edition,
        unlock: catalogPet?.unlock,
        outfits: catalogPet?.outfits,
        unlockState,
        previewFormat,
        previewWidth,
        previewHeight,
        capabilities,
        motionCapabilities: catalogPet?.motionCapabilities,
        stats,
        favorited: favoriteSet.has(p.id),
        spriteVersionNumber,
        wardrobeZip: catalogPet?.wardrobeZip,
        installedZip: p.source && "zip" in p.source ? p.source.zip : undefined,
        sourceKind: "installed" as const,
        installed: true,
      };
    });

    for (const p of catalogMap.values()) {
      if (!installed.has(p.id)) {
        const preview = safePetImage(p.preview) || safePetImage(p.thumbnail) || defaultThumbUrl;
        const spritesheet = safePetImage(p.spritesheet);
        const previewClip = safePetImage(p.previewClip);
        const baseStats = lookupCatalogPetInsights({ id: p.id, zip: p.zip, preview, spritesheet }, catalogInsights);
        const stats = withLocalHeartDelta(p.id, baseStats);
        const unlockState = p.format === "motion"
          ? motionUnlocks?.targets[motionPetUnlockKey(p.id)]
          : undefined;
        rows.push({
          ...p,
          preview,
          previewClip,
          previewClips: p.previewClips,
          spritesheet,
          spriteLayout: getCatalogPetSpriteLayout(p.spriteVersionNumber),
          format: p.format,
          rarity: p.rarity,
          edition: p.edition,
          unlock: p.unlock,
          outfits: p.outfits,
          unlockState,
          previewFormat: p.previewFormat,
          previewWidth: p.previewWidth,
          previewHeight: p.previewHeight,
          capabilities: p.capabilities,
          motionCapabilities: p.motionCapabilities,
          stats,
          favorited: favoriteSet.has(p.id),
          sourceKind: "catalog",
          installed: false,
        });
      }
    }

    return rows;
  }, [state, catalog, catalogPages, catalogInsights, favoriteSet, localHeartDeltas, motionUnlocks]);

  const galleryPets = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchesSearch = (pet: PetEntry): boolean => {
      if (!q) return true;
      const creatorName = pet.stats?.creator?.name ?? "";
      return `${pet.displayName} ${pet.description ?? ""} ${pet.searchText ?? ""} ${pet.id} ${creatorName}`
        .toLowerCase()
        .includes(q);
    };

    const visibleMotionPets = allPets.filter((pet) => {
      if (pet.format !== "motion" || pet.builtIn) return false;
      if (!pet.installed && isExpiredUnclaimedDrop(pet.unlockState)) return false;
      return true;
    });
    const motionCandidates = visibleMotionPets.filter((pet) => {
      if (filter === "favorites" && !pet.favorited) return false;
      return matchesSearch(pet);
    });
    const classicCandidates = allPets.filter((pet) => {
      if (pet.format === "motion") return false;
      if (filter === "favorites" && !pet.favorited) return false;
      if (filter === "originals" && !pet.original && !pet.builtIn) return false;
      if (filter === "featured" && (!pet.featured || pet.original)) return false;
      return matchesSearch(pet);
    });

    return {
      motion: sortCatalogPets(motionCandidates, sort, (pet) => pet.stats ?? null, (pet) => pet.createdAt, (pet) => pet.rarity),
      classic: sortCatalogPets(classicCandidates, sort, (pet) => pet.stats ?? null, (pet) => pet.createdAt, (pet) => pet.rarity),
      totalMotionCount: visibleMotionPets.length,
      favoritesCount: favoritePetIds.length,
    };
  }, [allPets, filter, query, sort, favoritePetIds]);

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

  function companionForPet(petId: string) {
    return companions?.companions.find((companion) => companion.petId === petId) ?? null;
  }
  const selectedCompanion = selected?.installed ? companionForPet(selected.id) : null;

  const closePetDetail = useCallback(() => {
    petDeepLinkGenRef.current += 1;
    pendingDeepLinkPetIdRef.current = null;
    setSelectedId("");
  }, []);

  useEffect(() => {
    if (!selected) return;
    logPetsEvent("selected-pet", { id: selected.id, sourceKind: selected.sourceKind, installed: selected.installed, builtIn: selected.builtIn, spriteVersion: selected.spriteLayout?.version, spriteRows: selected.spriteLayout?.rows, preview: imageDebug(selected.preview), spritesheet: imageDebug(selected.spritesheet), hasSafePreview: Boolean(safePetImage(selected.preview)), hasSafeSpritesheet: Boolean(safePetImage(selected.spritesheet)), catalogPages: Object.keys(catalogPages).join(",") });
    if (!selected.installed && selected.sourceKind === "catalog" && api.recordCatalogPetView) {
      const slug = resolveCatalogSlug(selected);
      void api.recordCatalogPetView(slug).catch(() => {});
    }
  }, [selected?.id]);

  async function act(label: string, fn: () => Promise<unknown>) {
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

  async function handleToggleFavorite(petId: string, favorited: boolean): Promise<void> {
    const entry = allPets.find((candidate) => candidate.id === petId);
    const insightsSlug = entry && (entry.sourceKind === "catalog" || entry.zip)
      ? resolveCatalogSlug(entry)
      : undefined;
    const requestSeq = ++favoriteRequestSeqRef.current;

    setFavoritePetIds((current) => (
      favorited
        ? (current.includes(petId) ? current : [petId, ...current])
        : current.filter((id) => id !== petId)
    ));
    setLocalHeartDeltas((current) => ({
      ...current,
      [petId]: (current[petId] ?? 0) + (favorited ? 1 : -1),
    }));

    if (!api.setPetFavorite) {
      return;
    }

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

  async function handleDesktopVisibility(pet: PetEntry): Promise<void> {
    const companion = companionForPet(pet.id);
    if (!companion || pet.broken) return;
    const visible = !companion.visible;
    await act(visible ? t("pets.busy.showing") : t("pets.busy.hiding"), async () => {
      await api.updateCompanion(companion.id, { visible });
      logPetsEvent("visibility-updated", { petId: pet.id, companionId: companion.id, visible });
    });
  }

  function retryCatalogSearch() {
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
    // The search controller knows one pets route; both pet pages share it.
    controller.onRouteTransition(petsRouteActive ? "pets" : currentRoute);
    if (petsRouteActive) {
      void controller.startFetch("pets", () => api.getCatalogSearch());
    }
    return () => controller.cancelPending();
  }, [petsRouteActive, currentRoute]);

  useEffect(() => {
    if (!petsRouteActive) return;
    if (!catalogSearch) return;
    const q = query.trim().toLowerCase();
    const needsRankingPages = sort === "downloads" || sort === "popular" || sort === "loved" || sort === "newest";
    const needsRemotePages = !!q || filter === "favorites" || filter === "featured" || filter === "originals" || needsRankingPages;

    const pages = new Set<number>();

    if (state?.pets.installed) {
      for (const p of state.pets.installed) {
        const searchPet = catalogSearch.find(sp => sp.id === p.id);
        if (searchPet && typeof searchPet.catalogPage === "number" && !catalogPages[searchPet.catalogPage]) {
          pages.add(searchPet.catalogPage);
        }
      }
    }

    if (needsRemotePages) {
      const creatorMatchingSlugs = q && catalogInsights?.available
        ? Object.entries(catalogInsights.items)
            .filter(([, stats]) => Boolean(stats.creator?.name.toLowerCase().includes(q)))
            .map(([slug]) => slug.toLowerCase())
        : [];
      const searchIds = new Set(catalogSearch.map((pet) => pet.id.toLowerCase()));
      const hasUnmatchedCreatorSlug = creatorMatchingSlugs.some((slug) => !searchIds.has(slug));
      const slugMatchesPetId = (petId: string): boolean => {
        const lowerId = petId.toLowerCase();
        return creatorMatchingSlugs.some((slug) => (
          slug === lowerId
          || slug.startsWith(`${lowerId}-`)
          || slug.endsWith(`-${lowerId}`)
          || slug.includes(`-${lowerId}-`)
        ));
      };

      const candidates = catalogSearch.filter((pet) => {
        if (filter === "favorites" && !favoriteSet.has(pet.id)) return false;
        if (filter === "originals" && !pet.original) return false;
        if (filter === "featured" && (!pet.featured || pet.original)) return false;
        if (q) {
          const creatorName = catalogInsights?.items[pet.id]?.creator?.name ?? "";
          const directMatch = `${pet.displayName} ${pet.searchText ?? ""} ${pet.id} ${creatorName}`.toLowerCase().includes(q);
          if (!directMatch && !slugMatchesPetId(pet.id)) return false;
        }
        return typeof pet.catalogPage === "number";
      });

      if ((sort === "downloads" || sort === "popular" || sort === "loved") && catalogInsights?.available) {
        candidates.sort((left, right) => {
          const scoreFor = (id: string): number => {
            const stats = catalogInsights.items[id] ?? null;
            if (sort === "downloads") return downloadsScore(stats);
            return sort === "popular" ? popularityScore(stats) : lovedScore(stats);
          };
          return scoreFor(right.id) - scoreFor(left.id);
        });
      }

      const maxPagesToHydrate = needsRankingPages && !q ? 6 : 12;
      for (const pet of candidates) {
        if (pages.size >= maxPagesToHydrate) break;
        if (typeof pet.catalogPage === "number" && !catalogPages[pet.catalogPage]) {
          pages.add(pet.catalogPage);
        }
      }
      // If a creator name matches an insights slug that differs from catalogSearch
      // pet IDs (e.g. `/pets/{slug}/...`), hydrate remaining unloaded pages so
      // `matchesSearch` can evaluate full pet URLs against `lookupCatalogPetInsights`.
      if (hasUnmatchedCreatorSlug && pages.size < maxPagesToHydrate) {
        for (const pet of catalogSearch) {
          if (pages.size >= maxPagesToHydrate) break;
          if (typeof pet.catalogPage === "number" && !catalogPages[pet.catalogPage]) {
            pages.add(pet.catalogPage);
          }
        }
      }
    }

    if (!pages.size) return;
    let cancelled = false;
    void Promise.all([...pages].map((page) => api.getCatalogPage(page).catch((err) => ({ source: "error", pets: [], error: String((err as Error)?.message ?? err), page } as CatalogState)))).then((results) => {
      if (cancelled) return;
      setCatalogPages((current) => {
        const next = { ...current };
        for (const result of results) if (result.source !== "error") next[result.page ?? 0] = result.pets;
        return next;
      });
      const firstError = results.find((result) => result.source === "error")?.error;
      if (firstError) setError(firstError);
    });
    return () => { cancelled = true; };
  }, [catalogPages, catalogSearch, catalogInsights, favoriteSet, filter, query, sort, state, petsRouteActive]);

  async function loadCatalogPage(page: number) {
    if (catalogPages[page]) { setCatalogPage(page); return; }
    try {
      setBusy(t("pets.busy.loadingPage")); setError("");
      const next = await api.getCatalogPage(page);
      setCatalog((current) => ({
        ...next,
        motionPets: next.motionPets ?? current?.motionPets,
      }));
      setCatalogPage(next.page ?? page);
      setCatalogPages((pages) => ({ ...pages, [next.page ?? page]: next.pets }));
    } catch (err) { setError(String((err as Error)?.message ?? err)); }
    finally { setBusy(""); }
  }

  // Pet Studio is how people get a pet that is not in the catalog: offer it on
  // the browsing views, and in place of an empty search result.
  const myPets: CompanionCardPet[] = (state?.pets.installed ?? []).map((installed) => {
    const entry = allPets.find((pet) => pet.id === installed.id && pet.installed);
    return {
      id: installed.id,
      artworkName: installed.displayName,
      preview: entry?.preview,
      spritesheet: entry?.spritesheet,
      spriteLayout: entry?.spriteLayout,
      format: entry?.format ?? installed.format,
      rarity: entry?.rarity ?? installed.rarity,
      edition: entry?.edition ?? installed.edition,
      previewFormat: entry?.previewFormat,
      previewWidth: entry?.previewWidth,
      previewHeight: entry?.previewHeight,
      broken: installed.broken,
      canRemove: !installed.builtIn && !installed.protected,
      favorited: favoriteSet.has(installed.id),
      companion: companionForPet(installed.id),
    };
  });

  function openStudio() {
    void api.openStudio().catch((err) => setError(String(err?.message ?? err)));
  }

  const petDetailApi = {
    ...api,
    updatePersonality: async (companionId: string, personality: Omit<CompanionRecord["personality"], "petName">) => {
      const next = await api.updateCompanion(companionId, { personality });
      setCompanions(next);
      return next;
    },
  };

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

  function renderPetsPage(): React.ReactNode {
    if (selected) {
      return (
        <PetDetailPage
          key={selected.id}
          pet={selected}
          companion={selectedCompanion}
          isPrimary={selected.id === defaultId}
          busy={!!busy}
          api={petDetailApi}
          wardrobeApi={wardrobeApiFor(selected)}
          backLabel={currentRoute === "get-pets" ? t("cc.nav.getPets") : t("cc.nav.companions")}
          onBack={closePetDetail}
          onInstall={() => void act(t("pets.busy.installing"), () => api.installPet(selected.id))}
          onRemove={() => void act(t("pets.busy.removing"), async () => {
            await api.removePet(selected.id);
            closePetDetail();
          })}
          onMakePrimary={() => void handleMakePrimary(selected)}
          onToggleVisible={() => void handleDesktopVisibility(selected)}
          onRename={(displayName) => void handleRename(selected, displayName)}
          onRoaming={(enabled) => void handleRoaming(selected, enabled)}
          onOpenAssistantProviders={openAssistantProviders}
          onOpenCreator={(creatorId) => void api.openCreatorPage(creatorId).catch((err) => setError(String((err as Error)?.message ?? err)))}
          onToggleFavorite={(favorited) => void handleToggleFavorite(selected.id, favorited)}
          installProgress={installProgress}
          claimingTargetKey={claimingTargetKey}
          unlockHandlers={motionUnlockHandlers}
        />
      );
    }

    if (currentRoute === "pets") {
      return (
        <CompanionsPage
          pets={myPets}
          primaryCompanionId={companions?.primaryCompanionId ?? null}
          busy={!!busy}
          onOpen={(petId) => {
            pendingDeepLinkPetIdRef.current = null;
            setSelectedId(petId);
          }}
          onToggleVisible={(petId) => {
            const entry = allPets.find((pet) => pet.id === petId);
            if (entry) void handleDesktopVisibility(entry);
          }}
          onToggleFavorite={(petId, favorited) => void handleToggleFavorite(petId, favorited)}
          onRemove={(petId) => void act(t("pets.busy.removing"), () => api.removePet(petId))}
          onGetPets={() => navigateToRoute("get-pets")}
          onOpenStudio={openStudio}
          onImportFile={() => void act(t("pets.busy.importing"), () => api.installLocalPet())}
        />
      );
    }

    return (
      <GetPetsPage
        motionPets={galleryPets.motion}
        classicPets={galleryPets.classic}
        loading={!state || !catalog}
        counts={{
          total: catalog?.total ?? null,
          motion: galleryPets.totalMotionCount,
          favorites: galleryPets.favoritesCount,
          featured: catalog?.featuredCount ?? null,
          originals: catalog?.originalsCount ?? null,
        }}
        formatTab={formatTab}
        filter={filter}
        sort={sort}
        insightsAvailable={Boolean(catalogInsights?.available)}
        query={query}
        page={catalogPage}
        pageCount={catalog?.pageCount ?? 0}
        busy={!!busy}
        installProgress={installProgress}
        onFormatTabChange={setFormatTab}
        onFilterChange={setFilter}
        onSortChange={setSort}
        onQueryChange={setQuery}
        onPageChange={(page) => void loadCatalogPage(page)}
        onOpen={(petId) => setSelectedId(petId)}
        onInstall={(petId) => void act(t("pets.busy.installing"), () => api.installPet(petId))}
        onClaim={handleClaimMotionUnlock}
        claimingTargetKey={claimingTargetKey}
        onToggleFavorite={(petId, favorited) => void handleToggleFavorite(petId, favorited)}
        onOpenMyPets={() => navigateToRoute("pets")}
        onOpenStudio={openStudio}
        onImportFile={() => void act(t("pets.busy.importing"), () => api.installLocalPet())}
        onOpenWebsiteGallery={() => void api.openGallery().catch((err) => setError(String(err?.message ?? err)))}
        onRequestPet={() => {
          setFeedbackDeepLink({ category: "pet", compose: true });
          navigateToRoute("feedback");
        }}
      />
    );
  }

  function renderPage(): React.ReactNode {
    if (petsRouteActive) {
      return renderPetsPage();
    }
    if (currentRoute === "assistant") {
      return <AssistantPage api={api} initialTab={assistantTab ?? "chat"} />;
    }
    if (currentRoute === "settings") {
      return <SettingsPage onAppearanceThemeChange={onAppearanceThemeChange} updateStatus={updateStatus} />;
    }
    if (currentRoute === "plugins") {
      return (
        <PluginsPage
          api={api}
          deepLink={pluginsDeepLink}
          onDeepLinkHandled={() => setPluginsDeepLink(null)}
          onRequestPlugin={() => {
            setFeedbackDeepLink({ category: "plugin", compose: true });
            navigateToRoute("feedback");
          }}
        />
      );
    }
    if (currentRoute === "ai-setup") {
      return <AiSetupPage api={api} />;
    }
    if (currentRoute === "feedback") {
      return (
        <FeedbackPage
          deepLink={feedbackDeepLink}
          onConsumeDeepLink={() => setFeedbackDeepLink(null)}
        />
      );
    }
    if (currentRoute === "feed") {
      const installedPetIdSet = new Set((state?.pets.installed ?? []).map((pet) => pet.id));
      const knownCatalogPetIds = new Set<string>();
      for (const p of catalogSearch ?? []) knownCatalogPetIds.add(p.id);
      for (const p of catalog?.motionPets ?? []) knownCatalogPetIds.add(p.id);
      for (const pagePets of Object.values(catalogPages)) {
        for (const p of pagePets) knownCatalogPetIds.add(p.id);
      }
      const isCatalogInstalledPet = (pet: InstalledPet): boolean => {
        if (pet.broken) return false;
        if (pet.source) {
          return pet.source.kind === undefined || pet.source.kind === "catalog";
        }
        return knownCatalogPetIds.has(pet.id);
      };
      const composerPets: ComposerPetOption[] = (state?.pets.installed ?? [])
        .filter(isCatalogInstalledPet)
        .map((pet) => ({
          id: pet.id,
          displayName: pet.displayName,
          source: "catalog" as const,
        }));
      return (
        <FeedPage
          deepLink={feedDeepLink}
          onConsumeDeepLink={() => setFeedDeepLink(null)}
          announcementSnapshot={announcementSnapshot}
          updateStatus={updateStatus}
          motionPets={feedMotionPets}
          installedPetIds={installedPetIdSet}
          installedPluginIds={installedPluginIds}
          composerPetOptions={composerPets}
          installProgress={installProgress}
          petInstallBusy={!!busy}
          onRefreshAnnouncements={handleRefreshAnnouncements}
          onMarkAnnouncementsSeen={handleMarkAnnouncementsFeedSeen}
          onAnnouncementAction={handleAnnouncementAction}
          onOpenUpdate={handleOpenUpdateModal}
          onInstallCatalogPet={(petId) => void act(t("pets.busy.installing"), () => api.installPet(petId))}
          onClaimCatalogPet={handleClaimMotionUnlock}
          claimingTargetKey={claimingTargetKey}
          onOpenPet={(petId) => openDeepLinkedPet(installedPetIdSet.has(petId) ? "pets" : "get-pets", petId)}
          onBrowseAllPets={() => navigateToRoute("get-pets")}
          onInstallPlugin={async (pluginId) => {
            const result = await api.installCatalogPlugin(pluginId);
            if (result.ok) {
              const nextIds = new Set(result.snapshot.plugins.map((plugin) => plugin.id));
              setInstalledPluginIds(nextIds);
              return { ok: true as const, installed: nextIds.has(pluginId) };
            }
            return { ok: false as const, error: result.error };
          }}
          onRefreshPetsState={async () => {
            await loadPetsData();
          }}
        />
      );
    }
    if (currentRoute === "integrations") {
      return <AgentsPage api={api} onTokenHandoff={(result, endpoint) => setRemoteTokenHandoff({ result, endpoint })} />;
    }
    return (
      <TeamsView
        api={api}
        onNavigate={navigateToRoute}
      />
    );
  }

  return (
    <AppShell
      route={currentRoute}
      logoUrl={openPetsLogoUrl}
      companionCount={state ? myPets.length : null}
      whatsNewUnreadCount={announcementSnapshot?.unreadIds.length ?? 0}
      updateAvailableVersion={updateStatus?.state === "available" ? updateStatus.latestVersion ?? null : null}
      onOpenUpdate={handleOpenUpdateModal}
      onNavigate={navigateToRoute}
    >
      {error && <div className="error cc-banner">{error}</div>}
      {unlockNotice && (
        <div className="cc-unlock-banner" role="status" aria-live="polite">
          <IconSparkles className="cc-unlock-banner-icon" size={18} aria-hidden="true" />
          <span className="cc-unlock-banner-text">
            {unlockNotice.kind === "outfit"
              ? t("cc.unlock.banner.outfit", { name: unlockNotice.displayName })
              : t("cc.unlock.banner.pet", { name: unlockNotice.displayName })}
          </span>
          <button
            type="button"
            className="cc-feed-link-btn"
            onClick={() => {
              const targetPetId = unlockNotice.petId;
              const isInstalled = (state?.pets.installed ?? []).some((pet) => pet.id === targetPetId);
              setUnlockNotice(null);
              openDeepLinkedPet(isInstalled ? "pets" : "get-pets", targetPetId);
            }}
          >
            {t("cc.unlock.banner.open")}
          </button>
          <button
            type="button"
            className="cc-icon-button"
            aria-label={t("common.close")}
            onClick={() => setUnlockNotice(null)}
          >
            <IconX size={15} />
          </button>
        </div>
      )}

      {petsRouteActive && catalogSearchState.status === "error" && catalogSearchState.error && (
        <div className="error cc-banner flex items-center justify-between gap-3">
          <span>{catalogSearchState.error}</span>
          <Button
            variant="secondary"
            size="compact"
            icon={<RefreshIcon />}
            disabled={!!busy}
            onClick={retryCatalogSearch}
          >
            {t("common.retry")}
          </Button>
        </div>
      )}

      {renderPage()}

      <WhatsNewHost
        api={api}
        onShown={claimAutoModal}
        onSettled={handleWhatsNewSettled}
      />
      <UpdateHost
        api={api}
        whatsNewSettled={whatsNewSettled}
        openRequestCount={updateModalRequestCount}
        isOpen={activePromoDialog === "update"}
        hideBanner={activePromoDialog !== null}
        openDialog={openUpdateDialog}
        closeDialog={closeUpdateDialog}
        onStatusChange={handleUpdateStatusChange}
        onSettled={handleUpdatePromptSettled}
      />
      <AnnouncementsHost
        api={api}
        whatsNewSettled={whatsNewSettled}
        canAutoShow={whatsNewSettled && updatePromptSettled}
        openDialog={openAnnouncementDialog}
        closeDialog={closeAnnouncementDialog}
        suppressBanner={activePromoDialog !== null || Boolean(updateStatus?.state === "available" && updateStatus.shouldShowBanner)}
        onAction={handleAnnouncementAction}
        onSnapshotChange={setAnnouncementSnapshot}
      />
      <RemoteTokenHandoffModal
        handoff={remoteTokenHandoff}
        onDismiss={() => setRemoteTokenHandoff(null)}
      />
    </AppShell>
  );
}

function App() {
  const [i18n, setI18n] = useState<I18nSnapshot | null>(null);
  const [appearanceTheme, setAppearanceTheme] = useState<AppearanceTheme>("system");

  const reloadI18n = React.useCallback(() => {
    void api.getI18n().then((snapshot) => {
      setI18n(snapshot);
      document.documentElement.lang = snapshot.locale;
    }).catch(() => undefined);
  }, []);
  useEffect(() => { reloadI18n(); }, [reloadI18n]);
  useEffect(() => {
    void api.getSettingsState().then((snapshot) => setAppearanceTheme(snapshot.preferences.appearanceTheme)).catch(() => undefined);
    return api.onSettingsRefresh(() => {
      reloadI18n();
      void api.getSettingsState().then((snapshot) => setAppearanceTheme(snapshot.preferences.appearanceTheme)).catch(() => undefined);
    });
  }, [reloadI18n]);
  useEffect(() => {
    applyAppearanceTheme(appearanceTheme);
    if (appearanceTheme !== "system") return;
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!media) return;
    const handleChange = () => applyAppearanceTheme("system");
    media.addEventListener("change", handleChange);
    return () => media.removeEventListener("change", handleChange);
  }, [appearanceTheme]);
  const updateAppearanceTheme = React.useCallback((theme: AppearanceTheme) => {
    setAppearanceTheme(theme);
    applyAppearanceTheme(theme);
  }, []);

  return (
    <I18nProvider snapshot={i18n} onReload={reloadI18n}>
      <ControlCenter onAppearanceThemeChange={updateAppearanceTheme} />
    </I18nProvider>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
