export type OpenPetsSocialId = "discord" | "x" | "instagram" | "tiktok" | "github";

export interface OpenPetsSocialLink {
  readonly id: OpenPetsSocialId;
  readonly label: string;
  readonly handle: string;
  readonly href: string;
}

/**
 * Official live OpenPets social accounts and repository links.
 * Keep planned or unverified channels out until they are publicly live.
 */
export const OPENPETS_SOCIAL_LINKS: readonly OpenPetsSocialLink[] = [
  {
    id: "discord",
    label: "Discord",
    handle: "discord.gg/W5chFQCCFX",
    href: "https://discord.gg/W5chFQCCFX",
  },
  {
    id: "x",
    label: "X",
    handle: "@openpetsdev",
    href: "https://x.com/openpetsdev",
  },
  {
    id: "instagram",
    label: "Instagram",
    handle: "@openpetsdev",
    href: "https://www.instagram.com/openpetsdev/",
  },
  {
    id: "tiktok",
    label: "TikTok",
    handle: "@openpets.dev",
    href: "https://www.tiktok.com/@openpets.dev",
  },
  {
    id: "github",
    label: "GitHub",
    handle: "OpenPetsHQ/openpets",
    href: "https://github.com/OpenPetsHQ/openpets",
  },
];

const socialLinkUrls = new Map<string, string>(
  OPENPETS_SOCIAL_LINKS.map((link) => [link.id, link.href]),
);

export function resolveOpenPetsSocialUrl(id: unknown): string | null {
  if (typeof id !== "string") return null;
  return socialLinkUrls.get(id) ?? null;
}
