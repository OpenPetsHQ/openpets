/**
 * What a post's picture of a pet is made of: an optional calm backdrop and, for
 * Classic pets, a pose. Posts store both ids in Studio (`SCENES` and `ROWS` in
 * web/studio/studio/accounts/social.py), so keep them stable.
 */
export const postBackdropIds = [
  "dusk",
  "meadow",
  "starlight",
  "clouds",
  "blossom",
  "sunroom",
  "snow",
  "lake",
] as const;

export type PostBackdropId = (typeof postBackdropIds)[number];

/** Also false for the scenes older website posts were made with; the app shows those pets on their own color. */
export function isPostBackdropId(value: unknown): value is PostBackdropId {
  return postBackdropIds.some((id) => id === value);
}

/** The poses offered for a post, named after the rows of a Classic pet's sheet. */
export const postPoseIds = ["idle", "waving", "jumping", "waiting", "review"] as const;

export type PostPoseId = (typeof postPoseIds)[number];

export function isPostPoseId(value: unknown): value is PostPoseId {
  return postPoseIds.some((id) => id === value);
}
