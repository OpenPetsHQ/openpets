export type AnnouncementTheme =
  | "feature"
  | "launch"
  | "update"
  | "celebration"
  | "halloween"
  | "holiday"
  | "notice";

export type AnnouncementPresentation = "modal" | "banner" | "modal+banner";

export type AnnouncementPlatform = "darwin" | "win32" | "linux";

export type AnnouncementImageFit = "cover" | "contain";

export type AnnouncementRoute =
  | "pets"
  | "get-pets"
  | "plugins"
  | "assistant"
  | "integrations"
  | "teams"
  | "settings";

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
    };

export interface AnnouncementImage {
  readonly url: string;
  readonly alt: string;
  readonly fit?: AnnouncementImageFit;
}

export interface AnnouncementLocalizedCopy {
  readonly eyebrow?: string;
  readonly title?: string;
  readonly body?: string;
  readonly highlights?: readonly string[];
  readonly ctaLabel?: string;
  readonly secondaryCtaLabel?: string;
}

export interface Announcement {
  readonly id: string;
  readonly startsAt: string;
  readonly expiresAt?: string;
  readonly minVersion?: string;
  readonly maxVersion?: string;
  readonly platforms?: readonly AnnouncementPlatform[];
  readonly priority?: number;
  readonly presentation: AnnouncementPresentation;
  readonly bannerDismissible?: boolean;
  readonly theme: AnnouncementTheme;
  readonly eyebrow: string;
  readonly title: string;
  readonly body: string;
  readonly highlights?: readonly string[];
  readonly image?: AnnouncementImage;
  readonly cta: AnnouncementAction;
  readonly secondaryCta?: AnnouncementAction;
  readonly locales?: Readonly<Record<string, AnnouncementLocalizedCopy>>;
}

export interface ResolvedAnnouncement {
  readonly id: string;
  readonly startsAt: string;
  readonly expiresAt?: string;
  readonly presentation: AnnouncementPresentation;
  readonly bannerDismissible: boolean;
  readonly theme: AnnouncementTheme;
  readonly eyebrow: string;
  readonly title: string;
  readonly body: string;
  readonly highlights?: readonly string[];
  readonly image?: AnnouncementImage;
  readonly cta: AnnouncementAction;
  readonly secondaryCta?: AnnouncementAction;
}

export type AnnouncementDismissTarget = "modal" | "banner";

export type AnnouncementActionSlot = "primary" | "secondary";

export interface AnnouncementSnapshot {
  readonly modal: ResolvedAnnouncement | null;
  readonly banner: ResolvedAnnouncement | null;
  readonly openDialog?: ResolvedAnnouncement;
}
