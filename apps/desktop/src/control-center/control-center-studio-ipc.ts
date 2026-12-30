/**
 * Main-process IPC handlers for OpenPets Studio credits, Stripe Checkout,
 * Motion `credit_unlock` purchases, and the slim in-app Classic pet creator.
 *
 * Keeps raw bearer tokens, local reference photo paths, and project download
 * URL construction strictly inside the main process.
 */

import { randomUUID } from "node:crypto";
import { basename } from "node:path";

import type {
  ControlCenterIpcSenderEvent,
  TypedControlCenterRegisterHandle,
} from "../ipc/control-center-ipc-contract.js";
import { marketplaceOrigin } from "../plugins/plugin-marketplace.js";
import {
  isStudioStyleId,
  isValidStripeCheckoutUrl,
  STUDIO_PROJECT_LIMITS,
  type StagedStudioPhotoSummary,
  type StudioBillingLinkEvent,
  type StudioCreditsSnapshot,
  type StudioProjectSummary,
  type StudioStyleId,
} from "../studio/studio-billing-contract.js";
import {
  stripeCheckoutSessionIdPattern,
  type StudioBillingLinkParseResult,
} from "../studio/studio-billing-link-protocol.js";
import type { MotionUnlocksService } from "../studio/motion-unlocks-service.js";
import type { StudioClient } from "../studio/studio-client.js";
import {
  STUDIO_FEED_LIMITS,
  STUDIO_PROJECT_ID_PATTERN,
  type StudioResult,
} from "../studio/studio-contract.js";
import type { StudioSessionStore } from "../studio/studio-session.js";
import type { ControlCenterFeedOpenDialogOptions } from "./control-center-feed-ipc.js";
import {
  detectImageFormat,
  extractByteArray,
  readBoundedUserPickedFile,
  sanitizeImageFilename,
} from "./control-center-feed-helpers.js";

interface StagedStudioPhotoRecord {
  readonly handle: string;
  readonly name: string;
  readonly mimeType: string;
  readonly bytes: Uint8Array;
}

export type { StagedStudioPhotoSummary, StudioCreditsSnapshot };

export interface ControlCenterStudioIpcDependencies {
  readonly registerHandle: TypedControlCenterRegisterHandle;
  readonly getOwnerForSender: (event: ControlCenterIpcSenderEvent) => unknown;
  readonly showOpenDialog: (
    owner: unknown,
    options: ControlCenterFeedOpenDialogOptions,
  ) => Promise<{ readonly canceled: boolean; readonly filePaths: readonly string[] }>;
  readonly readImageFile?: (path: string) => Promise<Uint8Array>;
  readonly openExternal: (url: string) => Promise<void>;
  readonly origin?: () => string;
  readonly sessionStore: StudioSessionStore;
  readonly client: StudioClient;
  readonly motionUnlocksService: MotionUnlocksService;
  readonly installCommunityPetFromZipUrl: (
    zipUrl: string,
    validateUrl: (value: string) => void,
  ) => Promise<{ readonly petId: string; readonly displayName: string }>;
  readonly afterCommunityPetInstalled: () => void;
  readonly notifyCreditsChanged: () => void;
  readonly notifyBillingResult: (event: StudioBillingLinkEvent) => boolean;
  readonly logger: {
    readonly debug: (message: string, fields?: Record<string, unknown>) => void;
    readonly warn: (message: string, fields?: Record<string, unknown>) => void;
  };
}

export interface ControlCenterStudioIpcController {
  readonly clearStagedPhotos: () => void;
  readonly completeDesktopBillingLink: (parsed: StudioBillingLinkParseResult) => Promise<void>;
}

const maxStagedPhotos = STUDIO_PROJECT_LIMITS.maxPhotos;
const maxPriceIdLength = 128;
const animationJobIdPattern = /^[a-z0-9-]{1,40}$/;

export function installControlCenterStudioIpcHandlers({
  registerHandle,
  getOwnerForSender,
  showOpenDialog,
  readImageFile = (filePath) =>
    readBoundedUserPickedFile(filePath, STUDIO_FEED_LIMITS.maxUploadBytes, "reference photo"),
  openExternal,
  origin = marketplaceOrigin,
  sessionStore,
  client,
  motionUnlocksService,
  installCommunityPetFromZipUrl,
  afterCommunityPetInstalled,
  notifyCreditsChanged,
  notifyBillingResult,
  logger,
}: ControlCenterStudioIpcDependencies): ControlCenterStudioIpcController {
  const stagedPhotos = new Map<string, StagedStudioPhotoRecord>();
  let pendingCheckoutAccountId: string | null = null;
  let pendingBillingResult: StudioBillingLinkEvent | null = null;
  let lastKnownAccountId: string | null = sessionStore.getCachedUser()?.id ?? null;
  let lastKnownToken: string | null = sessionStore.getToken();
  let sessionGeneration = 0;

  sessionStore.subscribe(() => {
    const nextToken = sessionStore.getToken();
    const nextAccountId = nextToken ? (sessionStore.getCachedUser()?.id ?? null) : null;
    if (nextToken !== lastKnownToken || nextAccountId !== lastKnownAccountId) {
      sessionGeneration += 1;
      pendingCheckoutAccountId = null;
      pendingBillingResult = null;
      lastKnownToken = nextToken;
      lastKnownAccountId = nextAccountId;
    }
  });

  function emitBillingResult(event: StudioBillingLinkEvent): void {
    const delivered = notifyBillingResult(event);
    pendingBillingResult = delivered ? null : event;
  }

  function requireToken(): StudioResult<string> {
    const token = sessionStore.getToken();
    if (!token) {
      return { ok: false, kind: "unauthorized", message: "Sign in to OpenPets Studio to continue." };
    }
    return { ok: true, data: token };
  }

  function stagePhotoBytes(rawBytes: Uint8Array, rawName: unknown): StudioResult<StagedStudioPhotoSummary> {
    if (rawBytes.byteLength === 0) {
      return { ok: false, kind: "validation", message: "Reference photo is empty." };
    }
    if (rawBytes.byteLength > STUDIO_FEED_LIMITS.maxUploadBytes) {
      return { ok: false, kind: "validation", message: "Reference photo exceeds the 10 MB limit." };
    }
    const format = detectImageFormat(rawBytes);
    if (!format) {
      return { ok: false, kind: "validation", message: "Reference photo must be PNG, JPEG, WebP, or GIF." };
    }
    if (stagedPhotos.size >= maxStagedPhotos) {
      return {
        ok: false,
        kind: "validation",
        message: `You can attach up to ${maxStagedPhotos} reference photos.`,
      };
    }
    const handle = randomUUID();
    const name = sanitizeImageFilename(rawName, format.ext);
    const copy = new Uint8Array(rawBytes.byteLength);
    copy.set(rawBytes);
    const record: StagedStudioPhotoRecord = {
      handle,
      name,
      mimeType: format.mimeType,
      bytes: copy,
    };
    stagedPhotos.set(handle, record);
    const previewDataUrl = `data:${format.mimeType};base64,${Buffer.from(copy).toString("base64")}`;
    return {
      ok: true,
      data: {
        handle,
        name,
        mimeType: format.mimeType,
        bytes: copy.byteLength,
        previewDataUrl,
      },
    };
  }

  function clearStagedPhotos(): void {
    stagedPhotos.clear();
  }

  async function completeDesktopBillingLink(parsed: StudioBillingLinkParseResult): Promise<void> {
    if (!parsed.ok) {
      pendingCheckoutAccountId = null;
      emitBillingResult({ status: "error", message: parsed.reason });
      return;
    }

    if (parsed.link.status === "cancelled") {
      pendingCheckoutAccountId = null;
      emitBillingResult({ status: "cancelled" });
      return;
    }

    const token = sessionStore.getToken();
    const activeAccountId = sessionStore.getCachedUser()?.id ?? null;
    if (!token) {
      pendingCheckoutAccountId = null;
      emitBillingResult({
        status: "error",
        message: "Sign in to OpenPets Studio to confirm your purchase.",
      });
      return;
    }
    if (pendingCheckoutAccountId !== null && pendingCheckoutAccountId !== activeAccountId) {
      logger.warn("ignored billing callback after account switch");
      pendingCheckoutAccountId = null;
      return;
    }
    const capturedSessionGen = sessionGeneration;
    pendingCheckoutAccountId = null;

    const confirmResult = await client.confirmBillingCheckout(token, parsed.link.sessionId);
    if (capturedSessionGen !== sessionGeneration || sessionStore.getToken() !== token) {
      logger.warn("ignored billing confirmation result after session change");
      return;
    }
    if (!confirmResult.ok) {
      emitBillingResult({ status: "error", message: confirmResult.message });
      return;
    }

    notifyCreditsChanged();
    emitBillingResult({
      status: confirmResult.data.status,
      purchased: confirmResult.data.purchased,
      balance: confirmResult.data.credits.balance,
    });
  }

  registerHandle("openpets:studio-credits-get", async () => {
    const token = sessionStore.getToken();
    if (!token) {
      return { ok: true, data: { signedIn: false } satisfies StudioCreditsSnapshot };
    }
    const overview = await client.getAccountOverview(token);
    if (!overview.ok) {
      return overview;
    }
    return {
      ok: true,
      data: {
        signedIn: true,
        credits: overview.data.credits,
        costs: overview.data.costs,
      } satisfies StudioCreditsSnapshot,
    };
  });

  registerHandle("openpets:studio-billing-packs", async () => {
    const tokenResult = requireToken();
    if (!tokenResult.ok) return tokenResult;
    return await client.getBillingPacks(tokenResult.data);
  });

  registerHandle("openpets:studio-billing-checkout", async (_event, rawPriceId: unknown) => {
    const tokenResult = requireToken();
    if (!tokenResult.ok) return tokenResult;
    const priceId = typeof rawPriceId === "string" ? rawPriceId.trim() : "";
    if (!priceId || priceId.length > maxPriceIdLength) {
      return { ok: false, kind: "validation", message: "Invalid credit pack." };
    }
    const capturedSessionGen = sessionGeneration;
    const capturedAccountId = sessionStore.getCachedUser()?.id ?? null;
    const checkout = await client.startBillingCheckout(tokenResult.data, priceId, "/studio/desktop-billing");
    if (!checkout.ok) {
      return checkout;
    }
    if (capturedSessionGen !== sessionGeneration || sessionStore.getToken() !== tokenResult.data) {
      logger.warn("ignored checkout URL after session change");
      return { ok: false, kind: "unauthorized", message: "Studio session changed while opening checkout." };
    }
    if (!isValidStripeCheckoutUrl(checkout.data.url)) {
      logger.warn("rejected non-stripe checkout URL");
      return { ok: false, kind: "server", message: "Checkout service returned an unsupported URL." };
    }
    pendingCheckoutAccountId = capturedAccountId;
    await openExternal(checkout.data.url);
    return { ok: true, data: { opened: true as const } };
  });

  registerHandle("openpets:studio-billing-confirm", async (_event, rawSessionId: unknown) => {
    const tokenResult = requireToken();
    if (!tokenResult.ok) return tokenResult;
    const sessionId = typeof rawSessionId === "string" ? rawSessionId.trim() : "";
    if (!stripeCheckoutSessionIdPattern.test(sessionId)) {
      return { ok: false, kind: "validation", message: "Invalid checkout session id." };
    }
    const capturedSessionGen = sessionGeneration;
    const result = await client.confirmBillingCheckout(tokenResult.data, sessionId);
    if (result.ok && capturedSessionGen === sessionGeneration && sessionStore.getToken() === tokenResult.data) {
      pendingCheckoutAccountId = null;
      notifyCreditsChanged();
    }
    return result;
  });

  registerHandle("openpets:studio-billing-purchases", async () => {
    const tokenResult = requireToken();
    if (!tokenResult.ok) return tokenResult;
    return await client.getBillingPurchases(tokenResult.data);
  });

  registerHandle("openpets:studio-billing-result-consume", async () => {
    const pending = pendingBillingResult;
    pendingBillingResult = null;
    return pending;
  });

  registerHandle("openpets:purchase-motion-unlock", async (_event, rawTargetKey: unknown) => {
    if (typeof rawTargetKey !== "string" || !rawTargetKey.trim()) {
      return { ok: false, kind: "validation", message: "Invalid unlock target." };
    }
    const result = await motionUnlocksService.purchaseUnlock(rawTargetKey.trim());
    if (result.ok) {
      notifyCreditsChanged();
    }
    return result;
  });

  registerHandle("openpets:studio-project-pick-photos", async (event) => {
    const remaining = maxStagedPhotos - stagedPhotos.size;
    if (remaining <= 0) {
      return {
        ok: false,
        kind: "validation",
        message: `You can attach up to ${maxStagedPhotos} reference photos.`,
      };
    }
    const owner = getOwnerForSender(event);
    const result = await showOpenDialog(owner, {
      title: "Choose reference photos",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return { ok: true, data: [] as readonly StagedStudioPhotoSummary[] };
    }
    const added: StagedStudioPhotoSummary[] = [];
    const rollbackAdded = (): void => {
      for (const item of added) {
        stagedPhotos.delete(item.handle);
      }
    };
    for (const filePath of result.filePaths.slice(0, remaining)) {
      let bytes: Uint8Array;
      try {
        bytes = await readImageFile(filePath);
      } catch (error) {
        rollbackAdded();
        return {
          ok: false,
          kind: "validation",
          message: error instanceof Error ? error.message : "Could not read reference photo.",
        };
      }
      const staged = stagePhotoBytes(bytes, basename(filePath));
      if (!staged.ok) {
        rollbackAdded();
        return staged;
      }
      added.push(staged.data);
    }
    return { ok: true, data: added };
  });

  registerHandle("openpets:studio-project-stage-photo", async (_event, rawBytes: unknown, rawName: unknown) => {
    const bytes = extractByteArray(rawBytes);
    if (!bytes) {
      return { ok: false, kind: "validation", message: "Invalid reference photo data." };
    }
    return stagePhotoBytes(bytes, rawName);
  });

  registerHandle("openpets:studio-project-clear-photos", async (_event, rawHandles?: unknown) => {
    if (Array.isArray(rawHandles)) {
      for (const handle of rawHandles) {
        if (typeof handle === "string") {
          stagedPhotos.delete(handle);
        }
      }
    } else {
      clearStagedPhotos();
    }
    return { ok: true, data: { ok: true as const } };
  });

  registerHandle("openpets:studio-projects-list", async () => {
    const tokenResult = requireToken();
    if (!tokenResult.ok) return tokenResult;
    return await client.listProjects(tokenResult.data);
  });

  registerHandle("openpets:studio-project-get", async (_event, rawProjectId: unknown) => {
    const tokenResult = requireToken();
    if (!tokenResult.ok) return tokenResult;
    const projectId = typeof rawProjectId === "string" ? rawProjectId.trim() : "";
    if (!STUDIO_PROJECT_ID_PATTERN.test(projectId)) {
      return { ok: false, kind: "validation", message: "Invalid project id." };
    }
    return await client.getProject(tokenResult.data, projectId);
  });

  registerHandle("openpets:studio-project-create", async (_event, rawInput: unknown) => {
    const tokenResult = requireToken();
    if (!tokenResult.ok) return tokenResult;
    if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
      return { ok: false, kind: "validation", message: "Invalid pet creation request." };
    }
    const input = rawInput as Record<string, unknown>;
    const name = typeof input.name === "string" ? input.name.trim().slice(0, STUDIO_PROJECT_LIMITS.maxName) : "";
    const concept = typeof input.concept === "string" ? input.concept.trim().slice(0, STUDIO_PROJECT_LIMITS.maxConcept) : "";
    const style: StudioStyleId = isStudioStyleId(input.style) ? input.style : "auto";
    const looks = typeof input.looks === "number" && Number.isInteger(input.looks)
      ? Math.max(1, Math.min(STUDIO_PROJECT_LIMITS.maxLooks, input.looks))
      : 1;
    if (!name) {
      return { ok: false, kind: "validation", message: "Give your pet a name." };
    }
    const rawHandles = Array.isArray(input.photoHandles) ? input.photoHandles : [];
    if (rawHandles.length > maxStagedPhotos) {
      return {
        ok: false,
        kind: "validation",
        message: `You can attach up to ${maxStagedPhotos} reference photos.`,
      };
    }
    const photos: StagedStudioPhotoRecord[] = [];
    for (const rawHandle of rawHandles) {
      if (typeof rawHandle !== "string") continue;
      const record = stagedPhotos.get(rawHandle);
      if (!record) {
        return { ok: false, kind: "validation", message: "A reference photo is no longer available. Please re-add it." };
      }
      photos.push(record);
    }
    if (!concept && photos.length === 0) {
      return { ok: false, kind: "validation", message: "Describe your pet or add a reference photo." };
    }
    const created = await client.createProject(tokenResult.data, {
      name,
      concept,
      style,
      looks,
      photos: photos.map((photo) => ({
        bytes: photo.bytes,
        filename: photo.name,
        mimeType: photo.mimeType,
      })),
    });
    if (created.ok) {
      for (const photo of photos) {
        stagedPhotos.delete(photo.handle);
      }
      notifyCreditsChanged();
    }
    return created;
  });

  registerHandle("openpets:studio-project-more-looks", async (_event, rawProjectId: unknown, rawInput: unknown) => {
    const tokenResult = requireToken();
    if (!tokenResult.ok) return tokenResult;
    const projectId = typeof rawProjectId === "string" ? rawProjectId.trim() : "";
    if (!STUDIO_PROJECT_ID_PATTERN.test(projectId)) {
      return { ok: false, kind: "validation", message: "Invalid project id." };
    }
    const input = rawInput && typeof rawInput === "object" && !Array.isArray(rawInput)
      ? (rawInput as Record<string, unknown>)
      : {};
    const looks = typeof input.looks === "number" && Number.isInteger(input.looks)
      ? Math.max(1, Math.min(STUDIO_PROJECT_LIMITS.maxLooks, input.looks))
      : 1;
    const concept = typeof input.concept === "string" ? input.concept.trim().slice(0, STUDIO_PROJECT_LIMITS.maxConcept) : undefined;
    const style = isStudioStyleId(input.style) ? input.style : undefined;
    const updated = await client.moreProjectLooks(tokenResult.data, projectId, {
      looks,
      ...(concept !== undefined ? { concept } : {}),
      ...(style !== undefined ? { style } : {}),
    });
    if (updated.ok) {
      notifyCreditsChanged();
    }
    return updated;
  });

  registerHandle("openpets:studio-project-retry-look", async (_event, rawProjectId: unknown, rawIndex: unknown) => {
    const tokenResult = requireToken();
    if (!tokenResult.ok) return tokenResult;
    const projectId = typeof rawProjectId === "string" ? rawProjectId.trim() : "";
    if (!STUDIO_PROJECT_ID_PATTERN.test(projectId)) {
      return { ok: false, kind: "validation", message: "Invalid project id." };
    }
    if (typeof rawIndex !== "number" || !Number.isInteger(rawIndex) || rawIndex < 0 || rawIndex > 100) {
      return { ok: false, kind: "validation", message: "Invalid look index." };
    }
    const updated = await client.retryProjectLook(tokenResult.data, projectId, rawIndex);
    if (updated.ok) {
      notifyCreditsChanged();
    }
    return updated;
  });

  registerHandle("openpets:studio-project-approve", async (_event, rawProjectId: unknown, rawIndex: unknown) => {
    const tokenResult = requireToken();
    if (!tokenResult.ok) return tokenResult;
    const projectId = typeof rawProjectId === "string" ? rawProjectId.trim() : "";
    if (!STUDIO_PROJECT_ID_PATTERN.test(projectId)) {
      return { ok: false, kind: "validation", message: "Invalid project id." };
    }
    if (typeof rawIndex !== "number" || !Number.isInteger(rawIndex) || rawIndex < 0 || rawIndex > 100) {
      return { ok: false, kind: "validation", message: "Invalid look index." };
    }
    const updated = await client.approveProjectLook(tokenResult.data, projectId, rawIndex);
    if (updated.ok) {
      notifyCreditsChanged();
    }
    return updated;
  });

  registerHandle("openpets:studio-project-set-sharing", async (_event, rawProjectId: unknown, rawPublic: unknown) => {
    const tokenResult = requireToken();
    if (!tokenResult.ok) return tokenResult;
    const projectId = typeof rawProjectId === "string" ? rawProjectId.trim() : "";
    if (!STUDIO_PROJECT_ID_PATTERN.test(projectId)) {
      return { ok: false, kind: "validation", message: "Invalid project id." };
    }
    if (typeof rawPublic !== "boolean") {
      return { ok: false, kind: "validation", message: "Invalid sharing state." };
    }
    return await client.setProjectSharing(tokenResult.data, projectId, rawPublic);
  });

  registerHandle("openpets:studio-project-delete", async (_event, rawProjectId: unknown) => {
    const tokenResult = requireToken();
    if (!tokenResult.ok) return tokenResult;
    const projectId = typeof rawProjectId === "string" ? rawProjectId.trim() : "";
    if (!STUDIO_PROJECT_ID_PATTERN.test(projectId)) {
      return { ok: false, kind: "validation", message: "Invalid project id." };
    }
    return await client.deleteProject(tokenResult.data, projectId);
  });

  registerHandle("openpets:studio-project-install", async (_event, rawProjectId: unknown) => {
    const tokenResult = requireToken();
    if (!tokenResult.ok) return tokenResult;
    const projectId = typeof rawProjectId === "string" ? rawProjectId.trim() : "";
    if (!STUDIO_PROJECT_ID_PATTERN.test(projectId)) {
      return { ok: false, kind: "validation", message: "Invalid project id." };
    }
    const projectResult = await client.getProject(tokenResult.data, projectId);
    if (!projectResult.ok) {
      return projectResult;
    }
    const project: StudioProjectSummary = projectResult.data;
    if (project.status !== "ready" || !project.assetQuery) {
      return { ok: false, kind: "conflict", message: "Finish this pet before installing it." };
    }
    let trustedOrigin: URL;
    try {
      trustedOrigin = new URL(origin());
    } catch {
      return { ok: false, kind: "server", message: "Invalid Studio API origin configuration." };
    }
    const downloadUrl = new URL(
      `/api/projects/${encodeURIComponent(project.id)}/download?${project.assetQuery}`,
      trustedOrigin.origin,
    );
    const validateUrl = (candidate: string): void => {
      const parsed = new URL(candidate);
      if (parsed.protocol !== trustedOrigin.protocol || parsed.origin !== trustedOrigin.origin) {
        throw new Error("Studio project download redirected to an untrusted origin.");
      }
      if (parsed.pathname !== downloadUrl.pathname) {
        throw new Error("Studio project download redirected to an unexpected path.");
      }
    };
    try {
      validateUrl(downloadUrl.href);
      const installed = await installCommunityPetFromZipUrl(downloadUrl.href, validateUrl);
      afterCommunityPetInstalled();
      logger.debug("installed studio project", { projectId: project.id, petId: installed.petId });
      return { ok: true, data: installed };
    } catch (error) {
      logger.warn("failed to install studio project", { projectId: project.id, error: String(error) });
      return {
        ok: false,
        kind: "server",
        message: error instanceof Error ? error.message : "Could not install pet from Studio.",
      };
    }
  });

  registerHandle("openpets:studio-project-redo", async (_event, rawProjectId: unknown, rawJobId: unknown, rawNote: unknown) => {
    const tokenResult = requireToken();
    if (!tokenResult.ok) return tokenResult;
    const projectId = typeof rawProjectId === "string" ? rawProjectId.trim() : "";
    if (!STUDIO_PROJECT_ID_PATTERN.test(projectId)) {
      return { ok: false, kind: "validation", message: "Invalid project id." };
    }
    const jobId = typeof rawJobId === "string" ? rawJobId.trim() : "";
    if (!animationJobIdPattern.test(jobId)) {
      return { ok: false, kind: "validation", message: "Invalid animation." };
    }
    const note = typeof rawNote === "string"
      ? rawNote.trim().slice(0, STUDIO_PROJECT_LIMITS.maxRedoNote)
      : "";
    const updated = await client.redoProjectAnimation(tokenResult.data, projectId, jobId, note);
    if (updated.ok) {
      notifyCreditsChanged();
    }
    return updated;
  });

  registerHandle("openpets:studio-project-update-details", async (_event, rawProjectId: unknown, rawDetails: unknown) => {
    const tokenResult = requireToken();
    if (!tokenResult.ok) return tokenResult;
    const projectId = typeof rawProjectId === "string" ? rawProjectId.trim() : "";
    if (!STUDIO_PROJECT_ID_PATTERN.test(projectId)) {
      return { ok: false, kind: "validation", message: "Invalid project id." };
    }
    const details = rawDetails && typeof rawDetails === "object" && !Array.isArray(rawDetails)
      ? (rawDetails as Record<string, unknown>)
      : {};
    const name = typeof details.name === "string"
      ? details.name.trim().slice(0, STUDIO_PROJECT_LIMITS.maxName)
      : undefined;
    const description = typeof details.description === "string"
      ? details.description.trim().slice(0, STUDIO_PROJECT_LIMITS.maxDescription)
      : undefined;
    if (name === "") {
      return { ok: false, kind: "validation", message: "Give your pet a name." };
    }
    return await client.updateProjectDetails(tokenResult.data, projectId, {
      ...(name !== undefined ? { name } : {}),
      ...(description !== undefined ? { description } : {}),
    });
  });

  return {
    clearStagedPhotos,
    completeDesktopBillingLink,
  };
}
