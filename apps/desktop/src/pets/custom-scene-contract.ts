/** Shared by the main process, which stores custom scenes, and the Control Center, which prepares them. */
export const customSceneLimits = {
  maxScenes: 24,
  maxBytes: 4 * 1024 * 1024,
  /** Long edge in pixels, matching the bundled scenes. */
  maxEdge: 1536,
} as const;

export function isCustomSceneId(value: unknown): value is string {
  return typeof value === "string" && /^custom-[a-z0-9]{6,12}-[a-f0-9]{8}$/.test(value);
}

export function customSceneUrl(id: string): string {
  return `openpets-installed://scene/${id}`;
}
