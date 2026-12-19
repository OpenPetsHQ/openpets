export type AnnouncementTheme =
  | "feature"
  | "launch"
  | "update"
  | "celebration"
  | "halloween"
  | "holiday"
  | "notice";

export type AnnouncementCategory =
  | "release"
  | "pet"
  | "outfit"
  | "plugin"
  | "feature"
  | "event";

export type AnnouncementPresentation = "feed" | "modal" | "banner" | "modal+banner";

export type AnnouncementPlatform = "darwin" | "win32" | "linux";

export type AnnouncementImageFit = "cover" | "contain";

export type AnnouncementRoute =
  | "pets"
  | "feed"
  | "get-pets"
  | "plugins"
  | "assistant"
  | "ai-setup"
  | "integrations"
  | "teams"
  | "whats-new"
  | "feedback"
  | "settings";

export type AnnouncementNavigateTab = "providers" | "installed" | "browse" | "feed" | "challenges" | "pet-vote" | "updates";

export type AnnouncementAction =
  | {
      readonly type: "external";
      readonly label: string;
      readonly url: string;
    }
  | {
      readonly type: "navigate";
      readonly label: string;
      readonly route: AnnouncementRoute;
      readonly petId?: string;
      readonly pluginId?: string;
      readonly challengeSlug?: string;
      readonly creatorUsername?: string;
      readonly tab?: AnnouncementNavigateTab;
    }
  | {
      readonly type: "update";
      readonly label: string;
    };

export interface AnnouncementImage {
  readonly url: string;
  readonly alt: string;
  readonly fit?: AnnouncementImageFit;
}

export interface AnnouncementVideo {
  readonly url: string;
  readonly poster?: string;
  readonly alt?: string;
  readonly autoplay?: boolean;
  readonly loop?: boolean;
}

export interface AnnouncementLocalizedCopy {
  readonly eyebrow?: string;
  readonly title?: string;
  readonly body?: string;
  readonly highlights?: readonly string[];
  readonly ctaLabel?: string;
  readonly secondaryCtaLabel?: string;
  readonly imageAlt?: string;
  readonly videoAlt?: string;
  readonly galleryAlts?: readonly string[];
}

export interface Announcement {
  readonly id: string;
  readonly startsAt: string;
  readonly publishedAt?: string;
  readonly expiresAt?: string;
  readonly minVersion?: string;
  readonly maxVersion?: string;
  readonly platforms?: readonly AnnouncementPlatform[];
  readonly priority?: number;
  readonly pinned?: boolean;
  readonly presentation: AnnouncementPresentation;
  readonly showInFeed?: boolean;
  readonly bannerDismissible?: boolean;
  readonly theme: AnnouncementTheme;
  readonly category?: AnnouncementCategory;
  readonly version?: string;
  readonly eyebrow: string;
  readonly title: string;
  readonly body: string;
  readonly highlights?: readonly string[];
  readonly image?: AnnouncementImage;
  readonly video?: AnnouncementVideo;
  readonly gallery?: readonly AnnouncementImage[];
  readonly cta?: AnnouncementAction;
  readonly secondaryCta?: AnnouncementAction;
  readonly locales?: Readonly<Record<string, AnnouncementLocalizedCopy>>;
}

export interface ResolvedAnnouncement {
  readonly id: string;
  readonly startsAt: string;
  readonly publishedAt: string;
  readonly expiresAt?: string;
  readonly pinned: boolean;
  readonly presentation: AnnouncementPresentation;
  readonly showInFeed: boolean;
  readonly bannerDismissible: boolean;
  readonly theme: AnnouncementTheme;
  readonly category: AnnouncementCategory;
  readonly version?: string;
  readonly eyebrow: string;
  readonly title: string;
  readonly body: string;
  readonly highlights?: readonly string[];
  readonly image?: AnnouncementImage;
  readonly video?: AnnouncementVideo;
  readonly gallery?: readonly AnnouncementImage[];
  readonly cta?: AnnouncementAction;
  readonly secondaryCta?: AnnouncementAction;
}

export type AnnouncementDismissTarget = "modal" | "banner";

export type AnnouncementActionSlot = "primary" | "secondary";

export interface AnnouncementSnapshot {
  readonly modal: ResolvedAnnouncement | null;
  readonly banner: ResolvedAnnouncement | null;
  readonly openDialog?: ResolvedAnnouncement;
  readonly feed: readonly ResolvedAnnouncement[];
  readonly unreadIds: readonly string[];
}
