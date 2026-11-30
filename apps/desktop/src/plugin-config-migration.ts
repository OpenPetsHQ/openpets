import type { PluginStateRecord } from "./plugin-state.js";
import type { OpenPetsPluginManifest } from "./plugin-manifest.js";

/** Migrate the saved Launch Buddy v1 selection once as its package is replaced. */
export function migratePluginConfig(
  previous: PluginStateRecord | undefined,
  next: OpenPetsPluginManifest,
): { config: Record<string, unknown>; decision?: string } {
  const config = previous?.config ?? {};
  if (!previous || previous.id !== "openpets.launch-buddy" || next.id !== previous.id) return { config };
  const oldMajor = /^(0|[1-9]\d*)\./.exec(previous.version)?.[1];
  const newMajor = /^(0|[1-9]\d*)\./.exec(next.version)?.[1];
  if (oldMajor === undefined || newMajor === undefined || BigInt(oldMajor) >= 2n || BigInt(newMajor) < 2n) return { config };

  const { reaction, ...rest } = config;
  const actions: Record<string, string> = {
    waving: "greet",
    celebrating: "celebrate",
    success: "acknowledge",
    none: "none",
    thinking: "none",
  };
  const oldReaction = reaction === undefined ? "waving" : reaction;
  const action = typeof oldReaction === "string" && Object.hasOwn(actions, oldReaction) ? actions[oldReaction] : "none";
  return {
    config: { ...rest, action: rest.action ?? action },
    decision: `${String(oldReaction)} -> ${String(rest.action ?? action)}`,
  };
}
