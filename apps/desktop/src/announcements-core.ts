import type {
  Announcement,
  AnnouncementAction,
  AnnouncementActionSlot,
  AnnouncementDismissTarget,
  AnnouncementImage,
  AnnouncementLocalizedCopy,
  AnnouncementPlatform,
  AnnouncementPresentation,
  AnnouncementRoute,
  AnnouncementTheme,
  ResolvedAnnouncement,
} from "./announcements-contract.js";
import { isVersionNewer, normalizeVersion } from "./update-version.js";

const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/;
const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const localeKeyPattern = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,2}$/;

const validThemes = new Set<AnnouncementTheme>([
  "feature",
  "launch",
  "update",
  "celebration",
  "halloween",
  "holiday",
  "notice",
]);

const validPresentations = new Set<AnnouncementPresentation>([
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
  "get-pets",
  "plugins",
  "assistant",
  "integrations",
  "teams",
  "settings",
]);

const defaultRepository = "OpenPetsHQ/openpets";

export function isAnnouncementId(value: unknown): value is string {
  return typeof value === "string" && idPattern.test(value);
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

function isText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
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

function isValidVersion(value: unknown): value is string {
  return typeof value === "string" && value.length <= 64 && normalizeVersion(value) === value;
}

function isOpenPetsAssetUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) {
    return false;
  }
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      (url.hostname === "openpets.dev" || url.hostname.endsWith(".openpets.dev"))
    );
  } catch {
    return false;
  }
}

export function isAllowedAnnouncementExternalUrl(
  value: unknown,
  repository = defaultRepository,
): value is string {
  if (isOpenPetsAssetUrl(value)) {
    return true;
  }
  if (typeof value !== "string" || value.length > 2048) {
    return false;
  }
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      url.hostname === "github.com" &&
      (url.pathname === `/${repository}` || url.pathname.startsWith(`/${repository}/`))
    );
  } catch {
    return false;
  }
}

function parseHighlights(value: unknown): readonly string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 4) {
    return null;
  }
  const items: string[] = [];
  for (const entry of value) {
    if (!isText(entry, 120)) {
      return null;
    }
    items.push(entry);
  }
  return items;
}

function parsePlatforms(value: unknown): readonly AnnouncementPlatform[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 3) {
    return null;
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
  if (!isRecord(value) || !isOpenPetsAssetUrl(value.url) || !isText(value.alt, 240)) {
    return null;
  }
  if (value.fit !== undefined && value.fit !== "cover" && value.fit !== "contain") {
    return null;
  }
  return {
    url: value.url,
    alt: value.alt,
    ...(value.fit ? { fit: value.fit } : {}),
  };
}

function parseAction(value: unknown, repository: string): AnnouncementAction | null {
  if (!isRecord(value) || !isText(value.label, 80)) {
    return null;
  }
  if (value.type === "external") {
    if (!isAllowedAnnouncementExternalUrl(value.url, repository)) {
      return null;
    }
    return {
      type: "external",
      label: value.label,
      url: value.url,
    };
  }
  if (value.type === "navigate") {
    if (typeof value.route !== "string" || !validRoutes.has(value.route as AnnouncementRoute)) {
      return null;
    }
    return {
      type: "navigate",
      label: value.label,
      route: value.route as AnnouncementRoute,
    };
  }
  return null;
}

function parseLocales(value: unknown): Readonly<Record<string, AnnouncementLocalizedCopy>> | null {
  if (!isRecord(value)) {
    return null;
  }
  const entries = Object.entries(value);
  if (entries.length === 0 || entries.length > 25) {
    return null;
  }
  const result: Record<string, AnnouncementLocalizedCopy> = {};
  for (const [key, rawCopy] of entries) {
    if (!localeKeyPattern.test(key) || !isRecord(rawCopy)) {
      return null;
    }
    if (rawCopy.eyebrow !== undefined && !isText(rawCopy.eyebrow, 80)) return null;
    if (rawCopy.title !== undefined && !isText(rawCopy.title, 160)) return null;
    if (rawCopy.body !== undefined && !isText(rawCopy.body, 2000)) return null;
    if (rawCopy.ctaLabel !== undefined && !isText(rawCopy.ctaLabel, 80)) return null;
    if (rawCopy.secondaryCtaLabel !== undefined && !isText(rawCopy.secondaryCtaLabel, 80)) return null;
    let highlights: readonly string[] | undefined;
    if (rawCopy.highlights !== undefined) {
      const parsed = parseHighlights(rawCopy.highlights);
      if (!parsed) return null;
      highlights = parsed;
    }
    result[key.toLowerCase()] = {
      ...(typeof rawCopy.eyebrow === "string" ? { eyebrow: rawCopy.eyebrow } : {}),
      ...(typeof rawCopy.title === "string" ? { title: rawCopy.title } : {}),
      ...(typeof rawCopy.body === "string" ? { body: rawCopy.body } : {}),
      ...(highlights ? { highlights } : {}),
      ...(typeof rawCopy.ctaLabel === "string" ? { ctaLabel: rawCopy.ctaLabel } : {}),
      ...(typeof rawCopy.secondaryCtaLabel === "string"
        ? { secondaryCtaLabel: rawCopy.secondaryCtaLabel }
        : {}),
    };
  }
  return result;
}

function parseAnnouncement(value: unknown, repository: string): Announcement | null {
  if (!isRecord(value) || !isAnnouncementId(value.id) || !isTimestamp(value.startsAt)) {
    return null;
  }
  if (
    value.expiresAt !== undefined &&
    (!isTimestamp(value.expiresAt) || Date.parse(value.expiresAt) <= Date.parse(value.startsAt))
  ) {
    return null;
  }
  if (
    (value.minVersion !== undefined && !isValidVersion(value.minVersion)) ||
    (value.maxVersion !== undefined && !isValidVersion(value.maxVersion))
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
    (typeof value.priority !== "number" || !Number.isInteger(value.priority) || Math.abs(value.priority) > 100)
  ) {
    return null;
  }
  if (
    typeof value.presentation !== "string" ||
    !validPresentations.has(value.presentation as AnnouncementPresentation)
  ) {
    return null;
  }
  if (value.bannerDismissible !== undefined && typeof value.bannerDismissible !== "boolean") {
    return null;
  }
  if (typeof value.theme !== "string" || !validThemes.has(value.theme as AnnouncementTheme)) {
    return null;
  }
  if (!isText(value.eyebrow, 80) || !isText(value.title, 160) || !isText(value.body, 2000)) {
    return null;
  }

  const cta = parseAction(value.cta, repository);
  if (!cta) {
    return null;
  }

  let secondaryCta: AnnouncementAction | undefined;
  if (value.secondaryCta !== undefined) {
    const parsed = parseAction(value.secondaryCta, repository);
    if (!parsed) return null;
    secondaryCta = parsed;
  }

  let platforms: readonly AnnouncementPlatform[] | undefined;
  if (value.platforms !== undefined) {
    const parsed = parsePlatforms(value.platforms);
    if (!parsed) return null;
    platforms = parsed;
  }

  let highlights: readonly string[] | undefined;
  if (value.highlights !== undefined) {
    const parsed = parseHighlights(value.highlights);
    if (!parsed) return null;
    highlights = parsed;
  }

  let image: AnnouncementImage | undefined;
  if (value.image !== undefined) {
    const parsed = parseImage(value.image);
    if (!parsed) return null;
    image = parsed;
  }

  let locales: Readonly<Record<string, AnnouncementLocalizedCopy>> | undefined;
  if (value.locales !== undefined) {
    const parsed = parseLocales(value.locales);
    if (!parsed) return null;
    locales = parsed;
  }

  return {
    id: value.id,
    startsAt: value.startsAt,
    presentation: value.presentation as AnnouncementPresentation,
    theme: value.theme as AnnouncementTheme,
    eyebrow: value.eyebrow,
    title: value.title,
    body: value.body,
    cta,
    ...(typeof value.expiresAt === "string" ? { expiresAt: value.expiresAt } : {}),
    ...(typeof value.minVersion === "string" ? { minVersion: value.minVersion } : {}),
    ...(typeof value.maxVersion === "string" ? { maxVersion: value.maxVersion } : {}),
    ...(platforms ? { platforms } : {}),
    ...(typeof value.priority === "number" ? { priority: value.priority } : {}),
    ...(typeof value.bannerDismissible === "boolean"
      ? { bannerDismissible: value.bannerDismissible }
      : {}),
    ...(highlights ? { highlights } : {}),
    ...(image ? { image } : {}),
    ...(secondaryCta ? { secondaryCta } : {}),
    ...(locales ? { locales } : {}),
  };
}

export function parseAnnouncementsFeed(
  value: unknown,
  repository = defaultRepository,
): Announcement[] {
  if (
    !isRecord(value) ||
    value.schemaVersion !== 2 ||
    !Array.isArray(value.announcements) ||
    value.announcements.length > 50
  ) {
    throw new Error("Invalid announcements feed.");
  }
  const result: Announcement[] = [];
  const ids = new Set<string>();
  for (const item of value.announcements) {
    const announcement = parseAnnouncement(item, repository);
    if (!announcement || ids.has(announcement.id)) {
      throw new Error("Invalid announcement or duplicate ID.");
    }
    ids.add(announcement.id);
    result.push(announcement);
  }
  return result;
}

export function selectAnnouncement(
  announcements: readonly Announcement[],
  options: {
    readonly version: string;
    readonly now: number;
    readonly platform?: NodeJS.Platform;
  },
): Announcement | null {
  if (!normalizeVersion(options.version)) {
    return null;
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
  return eligible[0] ?? null;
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

  const cta: AnnouncementAction = override?.ctaLabel
    ? { ...announcement.cta, label: override.ctaLabel }
    : announcement.cta;

  const secondaryCta: AnnouncementAction | undefined = announcement.secondaryCta
    ? override?.secondaryCtaLabel
      ? { ...announcement.secondaryCta, label: override.secondaryCtaLabel }
      : announcement.secondaryCta
    : undefined;

  const highlights = override?.highlights ?? announcement.highlights;

  return {
    id: announcement.id,
    startsAt: announcement.startsAt,
    ...(announcement.expiresAt ? { expiresAt: announcement.expiresAt } : {}),
    presentation: announcement.presentation,
    bannerDismissible: announcement.bannerDismissible ?? true,
    theme: announcement.theme,
    eyebrow: override?.eyebrow ?? announcement.eyebrow,
    title: override?.title ?? announcement.title,
    body: override?.body ?? announcement.body,
    ...(highlights ? { highlights } : {}),
    ...(announcement.image ? { image: announcement.image } : {}),
    cta,
    ...(secondaryCta ? { secondaryCta } : {}),
  };
}
