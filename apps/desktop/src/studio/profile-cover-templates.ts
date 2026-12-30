/**
 * The covers the app offers for a creator's profile. The main process uploads
 * `assets/profile-covers/<id>.webp`; Studio remembers the id, so keep ids stable.
 */
const profileCoverTemplateIds = [
  "toybox",
  "islands",
  "beach",
  "blossom",
  "campfire",
  "market",
  "moon",
  "reef",
  "snow",
  "arcade",
  "desk",
  "pixel",
] as const;

export type ProfileCoverTemplateId = (typeof profileCoverTemplateIds)[number];

export function isProfileCoverTemplateId(value: unknown): value is ProfileCoverTemplateId {
  return profileCoverTemplateIds.some((id) => id === value);
}
