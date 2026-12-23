import type {
  Announcement,
  AnnouncementAction,
  AnnouncementActionSlot,
  AnnouncementCategory,
  AnnouncementDismissTarget,
  AnnouncementImage,
  AnnouncementLocalizedCopy,
  AnnouncementNavigateTab,
  AnnouncementPlatform,
  AnnouncementPresentation,
  AnnouncementRoute,
  AnnouncementTheme,
  AnnouncementVideo,
  ResolvedAnnouncement,
} from "./announcements-contract.js";
import { isVersionNewer, normalizeVersion } from "./update-version.js";

const controlCharPattern = /[\u0000-\u001f\u007f]/;
const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const localeKeyPattern = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,2}$/;
const petIdPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const pluginIdPattern = /^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/;

const validThemes = new Set<AnnouncementTheme>([
  "feature",
  "launch",
  "update",
  "celebration",
  "halloween",
  "holiday",
  "notice",
]);

const validCategories = new Set<AnnouncementCategory>([
  "release",
  "pet",
  "outfit",
  "plugin",
  "feature",
  "event",
]);

const validPresentations = new Set<AnnouncementPresentation>([
  "feed",
  "modal",
  "banner",
  "modal+banner",
]);

const validPlatforms = new Set<AnnouncementPlatform>([
  "darwin",
  "win32",
  "linux",
]);

const validRoutes = new Set<AnnouncementRoute>([
  "pets",
  "feed",
  "get-pets",
  "plugins",
  "assistant",
  "ai-setup",
  "integrations",
  "teams",
  "whats-new",
  "feedback",
  "settings",
]);

export function isAnnouncementId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    !/[\s/\\\u0000-\u001f\u007f]/.test(value)
  );
}

export function isAnnouncementDismissTarget(value: unknown): value is AnnouncementDismissTarget {
  return value === "modal" || value === "banner";
}

export function isAnnouncementActionSlot(value: unknown): value is AnnouncementActionSlot {
  return value === "primary" || value === "secondary";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !timestampPattern.test(value) || !Number.isFinite(Date.parse(value))) {
    return false;
  }
  if (Number(value.slice(11, 13)) > 23) {
    return false;
  }
  const date = value.slice(0, 10);
  const [year, month, day] = date.split("-").map(Number);
  const calendar = new Date(Date.UTC(year, month - 1, day));
  return (
    calendar.getUTCFullYear() === year &&
    calendar.getUTCMonth() === month - 1 &&
    calendar.getUTCDate() === day
  );
}

function isValidTargetVersion(value: unknown): value is string {
  return typeof value === "string" && normalizeVersion(value) === value;
}

export function isAllowedHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    return false;
  }
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function isAllowedAnnouncementExternalUrl(value: unknown): value is string {
  return isAllowedHttpsUrl(value);
}

export function inferAnnouncementCategory(theme: AnnouncementTheme): AnnouncementCategory {
  if (theme === "update") return "release";
  if (theme === "celebration" || theme === "halloween" || theme === "holiday") return "event";
  return "feature";
}

function normalizeTheme(value: unknown): AnnouncementTheme {
  if (typeof value === "string" && validThemes.has(value as AnnouncementTheme)) {
    return value as AnnouncementTheme;
  }
  return "feature";
}

function normalizeCategory(value: unknown, theme: AnnouncementTheme): AnnouncementCategory {
  if (typeof value === "string" && validCategories.has(value as AnnouncementCategory)) {
    return value as AnnouncementCategory;
  }
  return inferAnnouncementCategory(theme);
}

function parseHighlights(value: unknown): readonly string[] | undefined | null {
  if (!Array.isArray(value)) {
    return null;
  }
  if (value.length === 0) {
    return undefined;
  }
  const items: string[] = [];
  for (const entry of value) {
    if (!isNonEmptyText(entry)) {
      return null;
    }
    items.push(entry);
  }
  return items;
}

function parsePlatforms(value: unknown): readonly AnnouncementPlatform[] | undefined | null {
  if (!Array.isArray(value)) {
    return null;
  }
  if (value.length === 0) {
    return undefined;
  }
  const seen = new Set<AnnouncementPlatform>();
  const result: AnnouncementPlatform[] = [];
  for (const entry of value) {
    if (typeof entry !== "string" || !validPlatforms.has(entry as AnnouncementPlatform)) {
      return null;
    }
    const platform = entry as AnnouncementPlatform;
    if (!seen.has(platform)) {
      seen.add(platform);
      result.push(platform);
    }
  }
  return result;
}

function parseImage(value: unknown): AnnouncementImage | null {
  if (!isRecord(value) || !isAllowedHttpsUrl(value.url)) {
    return null;
  }
  const alt = typeof value.alt === "string" ? value.alt.trim() : "";
  if (value.fit !== undefined && value.fit !== "cover" && value.fit !== "contain") {
    return null;
  }
  return {
    url: value.url,
    alt,
    ...(value.fit ? { fit: value.fit } : {}),
  };
}

function parseGallery(value: unknown): readonly AnnouncementImage[] | undefined | null {
  if (!Array.isArray(value)) {
    return null;
  }
  if (value.length === 0) {
    return undefined;
  }
  const items: AnnouncementImage[] = [];
  for (const entry of value) {
    const parsed = parseImage(entry);
    if (!parsed) {
      return null;
    }
    items.push(parsed);
  }
  return items;
}

function parseVideo(value: unknown): AnnouncementVideo | null {
  if (!isRecord(value) || !isAllowedHttpsUrl(value.url)) {
    return null;
  }
  if (value.poster !== undefined && !isAllowedHttpsUrl(value.poster)) {
    return null;
  }
  if (value.alt !== undefined && typeof value.alt !== "string") {
    return null;
  }
  if (value.autoplay !== undefined && typeof value.autoplay !== "boolean") {
    return null;
  }
  if (value.loop !== undefined && typeof value.loop !== "boolean") {
    return null;
  }
  return {
    url: value.url,
    ...(typeof value.poster === "string" ? { poster: value.poster } : {}),
    ...(typeof value.alt === "string" && value.alt.trim().length > 0 ? { alt: value.alt.trim() } : {}),
    ...(typeof value.autoplay === "boolean" ? { autoplay: value.autoplay } : {}),
    ...(typeof value.loop === "boolean" ? { loop: value.loop } : {}),
  };
}

function parseAction(value: unknown): AnnouncementAction | null {
  if (!isRecord(value) || !isNonEmptyText(value.label)) {
    return null;
  }
  if (value.type === "external") {
    if (!isAllowedAnnouncementExternalUrl(value.url)) {
      return null;
    }
    return {
      type: "external",
      label: value.label,
      url: value.url,
    };
  }
  if (value.type === "update") {
    return {
      type: "update",
      label: value.label,
    };
  }
  if (value.type === "navigate") {
    if (typeof value.route !== "string" || !validRoutes.has(value.route as AnnouncementRoute)) {
      return null;
    }
    const route = value.route as AnnouncementRoute;
    let petId: string | undefined;
    if (value.petId !== undefined) {
      if ((route !== "pets" && route !== "get-pets") || typeof value.petId !== "string" || !petIdPattern.test(value.petId)) {
        return null;
      }
      petId = value.petId;
    }
    let pluginId: string | undefined;
    if (value.pluginId !== undefined) {
      if (route !== "plugins" || typeof value.pluginId !== "string" || !pluginIdPattern.test(value.pluginId)) {
        return null;
      }
      pluginId = value.pluginId;
    }
    let challengeSlug: string | undefined;
    if (value.challengeSlug !== undefined) {
      if (
        route !== "feed"
        || typeof value.challengeSlug !== "string"
        || !/^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/.test(value.challengeSlug)
      ) {
        return null;
      }
      challengeSlug = value.challengeSlug;
    }
    let creatorUsername: string | undefined;
    if (value.creatorUsername !== undefined) {
      if (
        route !== "feed"
        || typeof value.creatorUsername !== "string"
        || !/^[a-z0-9](?:[a-z0-9_-]{1,22}[a-z0-9])$/.test(value.creatorUsername.toLowerCase())
      ) {
        return null;
      }
      creatorUsername = value.creatorUsername.toLowerCase();
    }
    let tab: AnnouncementNavigateTab | undefined;
    if (value.tab !== undefined) {
      const validAssistantTab = route === "assistant" && value.tab === "providers";
      const validPluginsTab = route === "plugins" && (value.tab === "installed" || value.tab === "browse");
      const validFeedTab =
        route === "feed"
        && (value.tab === "feed" || value.tab === "challenges" || value.tab === "pet-vote" || value.tab === "updates");
      if (!validAssistantTab && !validPluginsTab && !validFeedTab) {
        return null;
      }
      tab = value.tab as AnnouncementNavigateTab;
    }
    return {
      type: "navigate",
      label: value.label,
      route,
      ...(petId ? { petId } : {}),
      ...(pluginId ? { pluginId } : {}),
      ...(challengeSlug ? { challengeSlug } : {}),
      ...(creatorUsername ? { creatorUsername } : {}),
      ...(tab ? { tab } : {}),
    };
  }
  return null;
}

function parseLocales(value: unknown): Readonly<Record<string, AnnouncementLocalizedCopy>> | undefined | null {
  if (!isRecord(value)) {
    return null;
  }
  const entries = Object.entries(value);
  if (entries.length === 0) {
    return undefined;
  }
  const result: Record<string, AnnouncementLocalizedCopy> = {};
  for (const [key, rawCopy] of entries) {
    if (!localeKeyPattern.test(key) || !isRecord(rawCopy)) {
      continue;
    }
    let highlights: readonly string[] | undefined;
    if (rawCopy.highlights !== undefined) {
      const parsed = parseHighlights(rawCopy.highlights);
      if (parsed === null) continue;
      highlights = parsed;
    }
    let galleryAlts: readonly string[] | undefined;
    if (rawCopy.galleryAlts !== undefined) {
      if (!Array.isArray(rawCopy.galleryAlts) || !rawCopy.galleryAlts.every((entry) => typeof entry === "string")) {
        continue;
      }
      if (rawCopy.galleryAlts.length > 0) {
        galleryAlts = rawCopy.galleryAlts;
      }
    }
    result[key.toLowerCase()] = {
      ...(isNonEmptyText(rawCopy.eyebrow) ? { eyebrow: rawCopy.eyebrow } : {}),
      ...(isNonEmptyText(rawCopy.title) ? { title: rawCopy.title } : {}),
      ...(isNonEmptyText(rawCopy.body) ? { body: rawCopy.body } : {}),
      ...(highlights ? { highlights } : {}),
      ...(isNonEmptyText(rawCopy.ctaLabel) ? { ctaLabel: rawCopy.ctaLabel } : {}),
      ...(isNonEmptyText(rawCopy.secondaryCtaLabel) ? { secondaryCtaLabel: rawCopy.secondaryCtaLabel } : {}),
      ...(isNonEmptyText(rawCopy.imageAlt) ? { imageAlt: rawCopy.imageAlt } : {}),
      ...(isNonEmptyText(rawCopy.videoAlt) ? { videoAlt: rawCopy.videoAlt } : {}),
      ...(galleryAlts ? { galleryAlts } : {}),
    };
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function parseAnnouncement(value: unknown): Announcement | null {
  if (!isRecord(value) || !isAnnouncementId(value.id) || !isTimestamp(value.startsAt)) {
    return null;
  }
  if (value.publishedAt !== undefined && !isTimestamp(value.publishedAt)) {
    return null;
  }
  if (
    value.expiresAt !== undefined &&
    (!isTimestamp(value.expiresAt) || Date.parse(value.expiresAt) <= Date.parse(value.startsAt))
  ) {
    return null;
  }
  if (
    (value.minVersion !== undefined && !isValidTargetVersion(value.minVersion)) ||
    (value.maxVersion !== undefined && !isValidTargetVersion(value.maxVersion))
  ) {
    return null;
  }
  if (
    typeof value.minVersion === "string" &&
    typeof value.maxVersion === "string" &&
    isVersionNewer(value.minVersion, value.maxVersion)
  ) {
    return null;
  }
  if (
    value.priority !== undefined &&
    (typeof value.priority !== "number" || !Number.isFinite(value.priority))
  ) {
    return null;
  }
  if (value.pinned !== undefined && typeof value.pinned !== "boolean") {
    return null;
  }
  if (
    typeof value.presentation !== "string" ||
    !validPresentations.has(value.presentation as AnnouncementPresentation)
  ) {
    return null;
  }
  const presentation = value.presentation as AnnouncementPresentation;
  if (value.showInFeed !== undefined && typeof value.showInFeed !== "boolean") {
    return null;
  }
  if (value.bannerDismissible !== undefined && typeof value.bannerDismissible !== "boolean") {
    return null;
  }
  const theme = normalizeTheme(value.theme);
  const category = normalizeCategory(value.category, theme);
  if (value.version !== undefined && !isNonEmptyText(value.version)) {
    return null;
  }
  if (!isNonEmptyText(value.eyebrow) || !isNonEmptyText(value.title) || !isNonEmptyText(value.body)) {
    return null;
  }

  let cta: AnnouncementAction | undefined;
  if (value.cta !== undefined) {
    const parsed = parseAction(value.cta);
    if (!parsed) return null;
    cta = parsed;
  } else if (presentation !== "feed") {
    return null;
  }

  let secondaryCta: AnnouncementAction | undefined;
  if (value.secondaryCta !== undefined) {
    const parsed = parseAction(value.secondaryCta);
    if (!parsed) return null;
    secondaryCta = parsed;
  }

  let platforms: readonly AnnouncementPlatform[] | undefined;
  if (value.platforms !== undefined) {
    const parsed = parsePlatforms(value.platforms);
    if (parsed === null) return null;
    platforms = parsed;
  }

  let highlights: readonly string[] | undefined;
  if (value.highlights !== undefined) {
    const parsed = parseHighlights(value.highlights);
    if (parsed === null) return null;
    highlights = parsed;
  }

  let image: AnnouncementImage | undefined;
  if (value.image !== undefined) {
    const parsed = parseImage(value.image);
    if (!parsed) return null;
    image = parsed;
  }

  let video: AnnouncementVideo | undefined;
  if (value.video !== undefined) {
    const parsed = parseVideo(value.video);
    if (!parsed) return null;
    video = parsed;
  }

  let gallery: readonly AnnouncementImage[] | undefined;
  if (value.gallery !== undefined) {
    const parsed = parseGallery(value.gallery);
    if (parsed === null) return null;
    gallery = parsed;
  }

  let locales: Readonly<Record<string, AnnouncementLocalizedCopy>> | undefined;
  if (value.locales !== undefined) {
    const parsed = parseLocales(value.locales);
    if (parsed === null) return null;
    locales = parsed;
  }

  return {
    id: value.id,
    startsAt: value.startsAt,
    ...(typeof value.publishedAt === "string" ? { publishedAt: value.publishedAt } : {}),
    ...(typeof value.expiresAt === "string" ? { expiresAt: value.expiresAt } : {}),
    ...(typeof value.minVersion === "string" ? { minVersion: value.minVersion } : {}),
    ...(typeof value.maxVersion === "string" ? { maxVersion: value.maxVersion } : {}),
    ...(platforms ? { platforms } : {}),
    ...(typeof value.priority === "number" ? { priority: value.priority } : {}),
    ...(typeof value.pinned === "boolean" ? { pinned: value.pinned } : {}),
    presentation,
    ...(typeof value.showInFeed === "boolean" ? { showInFeed: value.showInFeed } : {}),
    ...(typeof value.bannerDismissible === "boolean" ? { bannerDismissible: value.bannerDismissible } : {}),
    theme,
    category,
    ...(typeof value.version === "string" ? { version: value.version.trim() } : {}),
    eyebrow: value.eyebrow,
    title: value.title,
    body: value.body,
    ...(highlights ? { highlights } : {}),
    ...(image ? { image } : {}),
    ...(video ? { video } : {}),
    ...(gallery ? { gallery } : {}),
    ...(cta ? { cta } : {}),
    ...(secondaryCta ? { secondaryCta } : {}),
    ...(locales ? { locales } : {}),
  };
}

/**
 * Parses an announcements feed (`schemaVersion: 2`). Individual malformed or
 * duplicate entries are skipped rather than discarding the rest of the feed.
 */
export function parseAnnouncementsFeed(
  value: unknown,
  onSkip?: (reason: string, index: number) => void,
): Announcement[] {
  if (!isRecord(value) || value.schemaVersion !== 2 || !Array.isArray(value.announcements)) {
    throw new Error("Invalid announcements feed.");
  }
  const result: Announcement[] = [];
  const ids = new Set<string>();
  for (let index = 0; index < value.announcements.length; index += 1) {
    const item = value.announcements[index];
    const announcement = parseAnnouncement(item);
    if (!announcement) {
      onSkip?.("invalid-item", index);
      continue;
    }
    if (ids.has(announcement.id)) {
      onSkip?.("duplicate-id", index);
      continue;
    }
    ids.add(announcement.id);
    result.push(announcement);
  }
  return result;
}

export function listEligibleAnnouncements(
  announcements: readonly Announcement[],
  options: {
    readonly version: string;
    readonly now: number;
    readonly platform?: NodeJS.Platform;
  },
): Announcement[] {
  if (!normalizeVersion(options.version)) {
    return [];
  }
  const eligible = announcements.filter((item) => {
    if (Date.parse(item.startsAt) > options.now) {
      return false;
    }
    if (item.expiresAt && Date.parse(item.expiresAt) <= options.now) {
      return false;
    }
    if (item.minVersion && isVersionNewer(item.minVersion, options.version)) {
      return false;
    }
    if (item.maxVersion && isVersionNewer(options.version, item.maxVersion)) {
      return false;
    }
    if (item.platforms && options.platform && !item.platforms.includes(options.platform as AnnouncementPlatform)) {
      return false;
    }
    return true;
  });

  eligible.sort(
    (a, b) =>
      (b.priority ?? 0) - (a.priority ?? 0) ||
      Date.parse(b.startsAt) - Date.parse(a.startsAt) ||
      a.id.localeCompare(b.id, "en"),
  );
  return eligible;
}

/**
 * Returns feed-eligible announcements sorted with pinned entries first,
 * then newest `publishedAt` (falling back to `startsAt`), then priority.
 */
export function listFeedAnnouncements(eligible: readonly Announcement[]): Announcement[] {
  const feedItems = eligible.filter((item) => item.showInFeed !== false);
  feedItems.sort(
    (a, b) =>
      Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
      Date.parse(b.publishedAt ?? b.startsAt) - Date.parse(a.publishedAt ?? a.startsAt) ||
      (b.priority ?? 0) - (a.priority ?? 0) ||
      a.id.localeCompare(b.id, "en"),
  );
  return feedItems;
}

export function resolveAnnouncementForLocale(
  announcement: Announcement,
  locale: string,
): ResolvedAnnouncement {
  const normalizedLocale = locale.trim().toLowerCase().replace(/_/g, "-");
  const baseLang = normalizedLocale.split("-")[0] ?? "";
  const override =
    announcement.locales?.[normalizedLocale] ??
    (baseLang ? announcement.locales?.[baseLang] : undefined);

  const cta: AnnouncementAction | undefined = announcement.cta
    ? override?.ctaLabel
      ? { ...announcement.cta, label: override.ctaLabel }
      : announcement.cta
    : undefined;

  const secondaryCta: AnnouncementAction | undefined = announcement.secondaryCta
    ? override?.secondaryCtaLabel
      ? { ...announcement.secondaryCta, label: override.secondaryCtaLabel }
      : announcement.secondaryCta
    : undefined;

  const highlights = override?.highlights ?? announcement.highlights;

  const image: AnnouncementImage | undefined = announcement.image
    ? {
        ...announcement.image,
        alt: override?.imageAlt ?? announcement.image.alt,
      }
    : undefined;

  const video: AnnouncementVideo | undefined = announcement.video
    ? {
        ...announcement.video,
        ...(override?.videoAlt
          ? { alt: override.videoAlt }
          : announcement.video.alt
            ? { alt: announcement.video.alt }
            : {}),
      }
    : undefined;

  const gallery: readonly AnnouncementImage[] | undefined = announcement.gallery
    ? announcement.gallery.map((item, index) => ({
        ...item,
        alt: override?.galleryAlts?.[index]?.trim() || item.alt,
      }))
    : undefined;

  return {
    id: announcement.id,
    startsAt: announcement.startsAt,
    publishedAt: announcement.publishedAt ?? announcement.startsAt,
    ...(announcement.expiresAt ? { expiresAt: announcement.expiresAt } : {}),
    pinned: announcement.pinned ?? false,
    presentation: announcement.presentation,
    showInFeed: announcement.showInFeed !== false,
    bannerDismissible: announcement.bannerDismissible ?? true,
    theme: announcement.theme,
    category: announcement.category ?? inferAnnouncementCategory(announcement.theme),
    ...(announcement.version ? { version: announcement.version } : {}),
    eyebrow: override?.eyebrow ?? announcement.eyebrow,
    title: override?.title ?? announcement.title,
    body: override?.body ?? announcement.body,
    ...(highlights ? { highlights } : {}),
    ...(image ? { image } : {}),
    ...(video ? { video } : {}),
    ...(gallery ? { gallery } : {}),
    ...(cta ? { cta } : {}),
    ...(secondaryCta ? { secondaryCta } : {}),
  };
}
