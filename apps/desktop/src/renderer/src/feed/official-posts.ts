import type { ResolvedAnnouncement } from "../../../updates/announcements-contract.js";
import { buildBundledV5Fallback } from "../whats-new/bundled-announcement.js";

/** News from OpenPets, newest first. The v5 release is always there, even before the online list has it. */
export function listOfficialPosts(
  remote: readonly ResolvedAnnouncement[],
  t: (key: string) => string,
): readonly ResolvedAnnouncement[] {
  const hasRemoteV5 = remote.some(
    (post) => post.category === "release" && post.version?.replace(/^v/i, "") === "5.0.0",
  );
  return hasRemoteV5 ? remote : [...remote, buildBundledV5Fallback(t)];
}

/** The post to put first: the pinned one, or else the newest. */
export function pickLeadPost(posts: readonly ResolvedAnnouncement[]): ResolvedAnnouncement | null {
  return posts.find((post) => post.pinned) ?? posts[0] ?? null;
}
