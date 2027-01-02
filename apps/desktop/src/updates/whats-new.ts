/**
 * whats-new.ts — the release changelog shown once in Control Center after an
 * update, plus the pure selection rules for which entries are still unseen.
 *
 * Pure and dependency-light (no Electron, filesystem, or settings): app-state
 * owns persisting the last seen version, and the Control Center IPC adapter
 * owns opening links. Copy is referenced by i18n key so every locale renders it.
 */

import { isVersionNewer, normalizeVersion } from "./update-version.js";
import type { MessageKey } from "../i18n/catalog.js";

/** Files under `src/renderer/public/whats-new/`. */
export interface WhatsNewPicture {
  /** Shown instead of the film to people who prefer less motion. */
  readonly still: string;
  readonly film?: string;
}

export interface WhatsNewItem {
  readonly titleKey: MessageKey;
  readonly bodyKey: MessageKey;
  readonly picture?: WhatsNewPicture;
  /** Gives the picture the full width of the dialog, in a row of its own. */
  readonly isWide?: boolean;
}

export interface WhatsNewLink {
  readonly id: string;
  readonly labelKey: MessageKey;
  readonly url: string;
}

export interface WhatsNewEntry {
  readonly version: string;
  readonly headlineKey: MessageKey;
  readonly summaryKey: MessageKey;
  readonly items: readonly WhatsNewItem[];
  /**
   * A wide picture that carries the headline on its empty left side. Every item
   * of such an entry needs a picture too.
   */
  readonly cover?: WhatsNewPicture;
  /** The one thing to do next. It opens Get pets on its 3D tab. */
  readonly get3dPetsLabelKey?: MessageKey;
  /** Animated preview of the bundled Hoodie Cat beside the headline. */
  readonly showcase?: "built-in-pet";
  /**
   * Optional full-width art under the headline, a file name under
   * `src/renderer/public/whats-new/`.
   */
  readonly art?: string;
  /** i18n key describing `art` or `cover` for screen readers. */
  readonly artAltKey?: MessageKey;
  readonly links: readonly WhatsNewLink[];
}

export interface PendingWhatsNew {
  readonly currentVersion: string;
  /** Newest first. */
  readonly entries: readonly WhatsNewEntry[];
}

export const whatsNewPreviewEnvVar = "OPENPETS_WHATS_NEW_PREVIEW";

export const whatsNewEntries: readonly WhatsNewEntry[] = [
  {
    version: "5.1.0",
    headlineKey: "whatsNew.v5_1_0.headline",
    summaryKey: "whatsNew.v5_1_0.summary",
    items: [
      {
        titleKey: "whatsNew.v5_1_0.spring.title",
        bodyKey: "whatsNew.v5_1_0.spring.body",
        picture: { still: "5.1.0-wind.webp", film: "5.1.0-wind-film.webp" },
      },
      {
        titleKey: "whatsNew.v5_1_0.accessories.title",
        bodyKey: "whatsNew.v5_1_0.accessories.body",
        picture: { still: "5.1.0-wear.webp", film: "5.1.0-wear-film.webp" },
      },
      {
        titleKey: "whatsNew.v5_1_0.yours.title",
        bodyKey: "whatsNew.v5_1_0.yours.body",
        picture: { still: "5.1.0-yours.webp", film: "5.1.0-yours-film.webp" },
      },
      {
        titleKey: "whatsNew.v5_1_0.pixel.title",
        bodyKey: "whatsNew.v5_1_0.pixel.body",
        picture: { still: "5.1.0-pixel.webp", film: "5.1.0-pixel-film.webp" },
        isWide: true,
      },
    ],
    cover: { still: "5.1.0-cover.webp", film: "5.1.0-cover-film.webp" },
    get3dPetsLabelKey: "whatsNew.v5_1_0.cta",
    artAltKey: "whatsNew.v5_1_0.artAlt",
    links: [
      {
        id: "release-notes",
        labelKey: "whatsNew.releaseNotes",
        url: "https://github.com/OpenPetsHQ/openpets/releases/tag/v5.1.0",
      },
    ],
  },
  {
    version: "5.0.0",
    headlineKey: "whatsNew.v5_0_0.headline",
    summaryKey: "whatsNew.v5_0_0.summary",
    items: [
      {
        titleKey: "whatsNew.v5_0_0.motion.title",
        bodyKey: "whatsNew.v5_0_0.motion.body",
      },
      {
        titleKey: "whatsNew.v5_0_0.updates.title",
        bodyKey: "whatsNew.v5_0_0.updates.body",
      },
      {
        titleKey: "whatsNew.v5_0_0.community.title",
        bodyKey: "whatsNew.v5_0_0.community.body",
      },
    ],
    showcase: "built-in-pet",
    links: [
      {
        id: "explore-openpets",
        labelKey: "whatsNew.v5_0_0.cta.explore",
        url: "https://openpets.dev/",
      },
      {
        id: "release-notes",
        labelKey: "whatsNew.releaseNotes",
        url: "https://github.com/OpenPetsHQ/openpets/releases/tag/v5.0.0",
      },
    ],
  },
  {
    version: "4.1.0",
    headlineKey: "whatsNew.v4_1_0.headline",
    summaryKey: "whatsNew.v4_1_0.summary",
    items: [
      {
        titleKey: "whatsNew.v4_1_0.contextMenu.title",
        bodyKey: "whatsNew.v4_1_0.contextMenu.body",
      },
      {
        titleKey: "whatsNew.v4_1_0.wardrobe.title",
        bodyKey: "whatsNew.v4_1_0.wardrobe.body",
      },
    ],
    showcase: "built-in-pet",
    art: "4.1.0-wardrobe.webp",
    artAltKey: "whatsNew.v4_1_0.artAlt",
    links: [
      {
        id: "hoodie-cat-wardrobe",
        labelKey: "whatsNew.v4_1_0.cta.hoodieCat",
        url: "https://openpets.dev/pets/hoodie-cat-openpets",
      },
      {
        id: "release-notes",
        labelKey: "whatsNew.releaseNotes",
        url: "https://github.com/OpenPetsHQ/openpets/releases/tag/v4.1.0",
      },
    ],
  },
];

export interface WhatsNewSelectionInput {
  readonly entries: readonly WhatsNewEntry[];
  readonly currentVersion: string;
  /** Undefined means an upgrade from a version that predates the dialog. */
  readonly lastSeenVersion: string | undefined;
  /** Dev preview: show every entry regardless of versions. */
  readonly preview: boolean;
}

/**
 * Entries newer than the last seen version and not newer than the running app,
 * newest first. A dev build of an older version therefore never shows the next
 * release's entry unless preview is on.
 */
export function selectPendingWhatsNew(input: WhatsNewSelectionInput): PendingWhatsNew | null {
  const pending = input.entries.filter((entry) => {
    if (input.preview) return true;

    const releasedInThisVersion = !isVersionNewer(entry.version, input.currentVersion);
    const unseen = input.lastSeenVersion === undefined || isVersionNewer(entry.version, input.lastSeenVersion);
    return releasedInThisVersion && unseen;
  });

  if (pending.length === 0) return null;

  const newestFirst = [...pending].sort((left, right) => {
    if (isVersionNewer(left.version, right.version)) return -1;
    if (isVersionNewer(right.version, left.version)) return 1;
    return 0;
  });

  return {
    currentVersion: input.currentVersion,
    entries: newestFirst,
  };
}

/** Persisted value: a normalized `major.minor.patch`, or undefined when absent/invalid. */
export function normalizeLastSeenWhatsNewVersion(value: unknown): string | undefined {
  return normalizeVersion(value) ?? undefined;
}

export interface StartupSeenVersionInput {
  readonly storedVersion: string | undefined;
  /** True when no state file existed before this launch. */
  readonly isFreshInstall: boolean;
  readonly currentVersion: string;
}

/**
 * Fresh installs record the running version as already seen so new users never
 * get a changelog. Upgrades from versions without the field keep it unset, so
 * every entry up to the running version is still pending.
 */
export function resolveStartupLastSeenWhatsNewVersion(input: StartupSeenVersionInput): string | undefined {
  if (input.storedVersion !== undefined) return input.storedVersion;
  if (!input.isFreshInstall) return undefined;
  return normalizeLastSeenWhatsNewVersion(input.currentVersion);
}

/** Marking seen never moves the recorded version backwards (e.g. after a downgrade). */
export function resolveMarkedSeenWhatsNewVersion(storedVersion: string | undefined, currentVersion: string): string | undefined {
  const current = normalizeLastSeenWhatsNewVersion(currentVersion);
  if (!current) return storedVersion;
  if (storedVersion && !isVersionNewer(current, storedVersion)) return storedVersion;
  return current;
}

export function findWhatsNewLink(entries: readonly WhatsNewEntry[], version: string, linkId: string): WhatsNewLink | undefined {
  const entry = entries.find((candidate) => candidate.version === version);
  return entry?.links.find((link) => link.id === linkId);
}

export function isWhatsNewPreviewEnabled(environment: NodeJS.ProcessEnv): boolean {
  return environment[whatsNewPreviewEnvVar] === "1";
}
