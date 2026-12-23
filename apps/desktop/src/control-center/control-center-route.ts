export type ControlCenterRoute =
  | "pets"
  | "feed"
  | "studio"
  | "assistant"
  | "settings"
  | "plugins"
  | "ai-setup"
  | "integrations"
  | "teams"
  | "whats-new"
  | "feedback";

export type ControlCenterAssistantTab = "providers";
export type ControlCenterFeedFilter = "all" | "feed" | "challenges" | "pet-vote" | "updates";
export type ControlCenterFeedbackCategory = "all" | "pet" | "plugin" | "feature" | "bug";

export type ControlCenterRouteTarget =
  | { readonly route: "assistant"; readonly assistantTab?: ControlCenterAssistantTab; readonly petId?: never }
  /** `petId` opens that pet's detail (e.g. its wardrobe) once the Pets page loads. */
  | { readonly route: "pets"; readonly petId?: string; readonly assistantTab?: never }
  | {
      readonly route: "feed";
      readonly feedFilter?: ControlCenterFeedFilter;
      readonly feedCompose?: boolean;
      readonly challengeSlug?: string;
      readonly creatorUsername?: string;
      readonly preTaggedPetId?: string;
      readonly assistantTab?: never;
      readonly petId?: never;
    }
  | {
      readonly route: "feedback";
      readonly feedbackCategory?: ControlCenterFeedbackCategory;
      readonly feedbackCompose?: boolean;
      readonly feedbackPostId?: string;
      readonly assistantTab?: never;
      readonly petId?: never;
    }
  | {
      readonly route: "studio";
      readonly studioProjectId?: string;
      readonly studioCreate?: boolean;
      readonly assistantTab?: never;
      readonly petId?: never;
    }
  | { readonly route: Exclude<ControlCenterRoute, "assistant" | "pets" | "feed" | "feedback" | "studio">; readonly assistantTab?: never; readonly petId?: never };

const controlCenterRoutes = new Set<ControlCenterRoute>([
  "pets",
  "feed",
  "studio",
  "assistant",
  "settings",
  "plugins",
  "ai-setup",
  "integrations",
  "teams",
  "whats-new",
  "feedback",
]);

export function isControlCenterRoute(value: unknown): value is ControlCenterRoute {
  return typeof value === "string" && controlCenterRoutes.has(value as ControlCenterRoute);
}

export function normalizeControlCenterRoute(route: unknown): ControlCenterRoute {
  return isControlCenterRoute(route) ? route : "pets";
}

export function normalizeControlCenterRouteTarget(target: unknown): ControlCenterRouteTarget {
  if (typeof target === "string") {
    const normalized = normalizeControlCenterRoute(target);
    if (normalized === "whats-new") {
      return { route: "feed", feedFilter: "updates" };
    }
    return { route: normalized };
  }
  if (!target || typeof target !== "object") return { route: "pets" };

  const candidate = target as {
    readonly route?: unknown;
    readonly assistantTab?: unknown;
    readonly petId?: unknown;
    readonly feedFilter?: unknown;
    readonly feedCompose?: unknown;
    readonly challengeSlug?: unknown;
    readonly creatorUsername?: unknown;
    readonly preTaggedPetId?: unknown;
    readonly feedbackCategory?: unknown;
    readonly feedbackCompose?: unknown;
    readonly feedbackPostId?: unknown;
    readonly studioProjectId?: unknown;
    readonly studioCreate?: unknown;
  };
  const route = normalizeControlCenterRoute(candidate.route);
  if (route === "whats-new") {
    return { route: "feed", feedFilter: "updates" };
  }
  if (route === "feed") {
    const rawFilter = candidate.feedFilter;
    const feedFilter: ControlCenterFeedFilter | undefined =
      rawFilter === "all" || rawFilter === "feed"
        ? "feed"
        : rawFilter === "challenges" || rawFilter === "pet-vote" || rawFilter === "updates"
          ? rawFilter
          : undefined;
    const feedCompose = candidate.feedCompose === true ? true : undefined;
    const challengeSlug =
      typeof candidate.challengeSlug === "string" && /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/.test(candidate.challengeSlug)
        ? candidate.challengeSlug
        : undefined;
    const creatorUsername =
      typeof candidate.creatorUsername === "string" && /^[a-z0-9](?:[a-z0-9_-]{1,22}[a-z0-9])$/.test(candidate.creatorUsername.toLowerCase())
        ? candidate.creatorUsername.toLowerCase()
        : undefined;
    const preTaggedPetId =
      typeof candidate.preTaggedPetId === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(candidate.preTaggedPetId)
        ? candidate.preTaggedPetId
        : undefined;
    return {
      route,
      ...(feedFilter ? { feedFilter } : {}),
      ...(feedCompose ? { feedCompose } : {}),
      ...(challengeSlug ? { challengeSlug } : {}),
      ...(creatorUsername ? { creatorUsername } : {}),
      ...(preTaggedPetId ? { preTaggedPetId } : {}),
    };
  }
  if (route === "assistant" && candidate.assistantTab === "providers") {
    return { route, assistantTab: "providers" };
  }
  if (route === "pets" && typeof candidate.petId === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(candidate.petId)) {
    return { route, petId: candidate.petId };
  }
  if (route === "feedback") {
    const validCategories = new Set<ControlCenterFeedbackCategory>(["all", "pet", "plugin", "feature", "bug"]);
    const feedbackCategory =
      typeof candidate.feedbackCategory === "string" && validCategories.has(candidate.feedbackCategory as ControlCenterFeedbackCategory)
        ? (candidate.feedbackCategory as ControlCenterFeedbackCategory)
        : undefined;
    const feedbackCompose = candidate.feedbackCompose === true ? true : undefined;
    const feedbackPostId =
      typeof candidate.feedbackPostId === "string" && /^[a-zA-Z0-9_-]{3,64}$/.test(candidate.feedbackPostId)
        ? candidate.feedbackPostId
        : undefined;
    return {
      route,
      ...(feedbackCategory ? { feedbackCategory } : {}),
      ...(feedbackCompose ? { feedbackCompose } : {}),
      ...(feedbackPostId ? { feedbackPostId } : {}),
    };
  }
  if (route === "studio") {
    const studioProjectId =
      typeof candidate.studioProjectId === "string" && /^[a-zA-Z0-9_-]{3,64}$/.test(candidate.studioProjectId)
        ? candidate.studioProjectId
        : undefined;
    const studioCreate = candidate.studioCreate === true ? true : undefined;
    return {
      route,
      ...(studioProjectId ? { studioProjectId } : {}),
      ...(studioCreate ? { studioCreate } : {}),
    };
  }
  return { route };
}

export type DevControlCenterRouteResolution =
  | { readonly kind: "route"; readonly route: ControlCenterRoute }
  | { readonly kind: "target"; readonly target: ControlCenterRouteTarget }
  | { readonly kind: "invalid"; readonly rawValue: string }
  | null;

const maxInvalidRouteLogLength = 80;

export function resolveDevControlCenterRoute(
  rawValue: string | undefined,
  isPackaged: boolean,
): DevControlCenterRouteResolution {
  if (isPackaged || rawValue === undefined) return null;
  if (rawValue === "whats-new") {
    return { kind: "target", target: { route: "feed", feedFilter: "updates" } };
  }
  if (isControlCenterRoute(rawValue)) return { kind: "route", route: rawValue };
  if (rawValue === "providers") {
    return { kind: "target", target: { route: "assistant", assistantTab: "providers" } };
  }

  return {
    kind: "invalid",
    rawValue: rawValue.slice(0, maxInvalidRouteLogLength).replace(/[\u0000-\u001f\u007f]/g, "�"),
  };
}
