import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import { join } from "node:path";

import { validatePluginConfigReplacement } from "../plugins/plugin-config.js";
import {
  effectiveApprovedAuthScopeEntries,
  effectivePluginAuthScopeEntries,
} from "../plugins/plugin-manifest.js";
import type { PluginRuntime } from "../plugins/plugin-runtime.js";
import type {
  PluginStateRecord,
  PluginStateStore,
  TeamPluginOwnership,
} from "../plugins/plugin-state.js";
import type { InstalledPetState, OpenPetsStateV1, TeamPetOwnership } from "../state/app-state-types.js";
import type { TeamApiClient } from "./team-api-client.js";
import {
  activateTeamArtifact,
  discardStagedTeamArtifact,
  removeTeamArtifact,
  stageTeamArtifact,
  type ActivatedTeamArtifact,
  type StagedTeamArtifact,
} from "./team-package.js";
import type { TeamPackItem } from "./team-protocol.js";
import { resolveTeamPluginPolicy, type TeamOwnedItem } from "./team-reconciler.js";

export type TeamApiClientAdapter = Pick<
  TeamApiClient,
  | "completeEnrollment"
  | "getEnrollmentPreview"
  | "getTeamPack"
  | "downloadArtifact"
  | "reportDeployment"
  | "leaveOrganization"
>;

export type TeamPluginServiceAdapter = {
  readonly currentAppVersion: string;
  readonly stateStore: Pick<
    PluginStateStore,
    "listRecords" | "getRecord" | "upsertRecord" | "removeRecord" | "setEnabled"
  >;
  readonly runtime: Pick<PluginRuntime, "reloadPlugin">;
};

export type TeamPetStateAdapter = {
  readonly snapshot: () => OpenPetsStateV1;
  readonly install: (
    pet: Omit<InstalledPetState, "builtIn" | "protected" | "installed"> & {
      readonly source: TeamPetOwnership;
    },
  ) => OpenPetsStateV1;
  readonly remove: (ownership: TeamPetOwnership) => OpenPetsStateV1;
  readonly upsert: (
    pet: Omit<InstalledPetState, "builtIn" | "protected" | "installed">,
  ) => OpenPetsStateV1;
};

export interface TeamPackApplierContext {
  readonly userDataPath: string;
  readonly apiClient: Pick<TeamApiClientAdapter, "downloadArtifact">;
  readonly pluginService: TeamPluginServiceAdapter;
  readonly petState: TeamPetStateAdapter;
  isCancelled(): boolean;
  log(level: "info" | "warn" | "error", message: string, fields?: Record<string, unknown>): void;
}

export async function stageTeamPackItem(
  context: TeamPackApplierContext,
  item: TeamPackItem,
  credential: string,
  signal: AbortSignal,
): Promise<StagedTeamArtifact> {
  const bytes = await context.apiClient.downloadArtifact(
    credential,
    item.versionId,
    item.size,
    item.sha256,
    signal,
  );
  if (signal.aborted || context.isCancelled()) {
    throw new Error("Teams sync was cancelled.");
  }
  return stageTeamArtifact(context.userDataPath, item, bytes, context.pluginService.currentAppVersion);
}

export async function applyTeamPackItem(
  context: TeamPackApplierContext,
  item: TeamPackItem,
  staged: StagedTeamArtifact,
  organizationId: string,
  signal: AbortSignal,
): Promise<{ readonly pendingApproval?: boolean } | void> {
  if (signal.aborted || context.isCancelled()) {
    throw new Error("Teams sync was cancelled.");
  }
  let activation: ActivatedTeamArtifact | null = null;
  let previousRecord: PluginStateRecord | undefined;
  let replacementCommitted = false;
  let previousRuntimeStopped = false;
  let previousPet: InstalledPetState | undefined;
  let petStateChanged = false;
  try {
    if (item.type === "pet") {
      const existing = context.petState.snapshot().pets.installed.find(
        (pet) => pet.id === item.id,
      );
      previousPet = existing;
      if (existing && existing.source?.kind !== "team") {
        throw new Error(`A personal pet already uses this id: ${item.id}`);
      }
      activation = await activateTeamArtifact(context.userDataPath, staged);
      if (signal.aborted || context.isCancelled()) {
        throw new Error("Teams sync was cancelled.");
      }
      const ownership: TeamPetOwnership = {
        kind: "team",
        organizationId,
        itemId: item.itemId,
        artifactVersionId: item.versionId,
        releaseId: item.releaseId,
      };
      context.petState.install({
        id: item.id,
        displayName: staged.petMetadata!.displayName,
        description: staged.petMetadata!.description,
        source: ownership,
      });
      petStateChanged = true;
      await activation.commit();
      return;
    }

    const manifest = staged.manifest!;
    const existing = context.pluginService.stateStore.getRecord(item.id);
    previousRecord = existing;
    if (existing?.source !== undefined && existing.source !== "team") {
      throw new Error(`A personal plugin already uses this id: ${item.id}`);
    }
    const previousApprovals = existing?.approvedPermissions ?? [];
    const previousHosts = existing?.approvedNetworkHosts ?? [];
    const previousAuthScopes = existing ? effectiveApprovedAuthScopeEntries(existing) : [];
    const networkHosts = "network" in manifest ? manifest.network?.hosts ?? [] : [];
    const authScopes = effectivePluginAuthScopeEntries(manifest) ?? [];
    const policy = resolveTeamPluginPolicy(
      item.policy!,
      existing?.teamPendingApproval?.previousEnabled ?? existing?.enabled,
      manifest.permissions,
      previousApprovals,
      networkHosts,
      previousHosts,
      authScopes,
      previousAuthScopes,
    );
    const config = validatePluginConfigReplacement(manifest, item.config ?? {});
    if (!config.ok) throw new Error("Team plugin configuration is invalid.");
    if (policy.permissionBlocked && existing?.enabled) {
      context.pluginService.stateStore.setEnabled(item.id, false);
      previousRuntimeStopped = true;
      await context.pluginService.runtime.reloadPlugin(item.id);
    }
    const ownership: TeamPluginOwnership = {
      organizationId,
      itemId: item.itemId,
      artifactVersionId: item.versionId,
      releaseId: item.releaseId,
    };
    activation = await activateTeamArtifact(context.userDataPath, staged);
    if (signal.aborted || context.isCancelled()) {
      throw new Error("Teams sync was cancelled.");
    }
    const nextRecord = {
      id: item.id,
      version: item.version,
      source: "team" as const,
      teamOwnership: ownership,
      teamPolicy: item.policy,
      installPath: activation.target,
      manifestPath: join(activation.target, "openpets.plugin.json"),
      manifestVersion: manifest.manifestVersion,
      runtime: manifest.runtime,
      sdkVersion: "sdkVersion" in manifest ? manifest.sdkVersion : undefined,
      enabled: policy.enabled,
      approvedPermissions: manifest.permissions.filter(
        (permission) => previousApprovals.includes(permission),
      ),
      approvedNetworkHosts: networkHosts.filter((host) => previousHosts.includes(host)),
      approvedAuthScopes: manifest.permissions.includes("auth")
        ? authScopes.filter((scope) => previousAuthScopes.includes(scope))
        : undefined,
      teamPendingApproval: policy.permissionBlocked
        ? {
            permissions: manifest.permissions,
            networkHosts,
            ...(authScopes.length > 0 ? { authScopes } : {}),
            previousEnabled: existing?.teamPendingApproval?.previousEnabled ?? existing?.enabled,
          }
        : undefined,
      teamApprovalToken: policy.permissionBlocked
        ? randomBytes(32).toString("base64url")
        : undefined,
      config: config.config,
    };
    context.pluginService.stateStore.upsertRecord(nextRecord);
    replacementCommitted = true;
    await context.pluginService.runtime.reloadPlugin(item.id);
    const reloaded = context.pluginService.stateStore.getRecord(item.id);
    if (reloaded?.brokenReason) {
      throw new Error("Team plugin failed to reload after Team Pack activation.");
    }
    await activation.commit();
    return policy.permissionBlocked ? { pendingApproval: true } : undefined;
  } catch (error) {
    await activation?.rollback().catch(() => undefined);
    if (petStateChanged) {
      if (previousPet?.source?.kind === "team") {
        context.petState.upsert({
          id: previousPet.id,
          displayName: previousPet.displayName,
          description: previousPet.description,
          source: previousPet.source,
          broken: previousPet.broken,
          brokenReason: previousPet.brokenReason,
        });
      } else {
        context.petState.remove({
          kind: "team",
          organizationId,
          itemId: item.itemId,
          artifactVersionId: item.versionId,
          releaseId: item.releaseId,
        });
      }
    }
    if (replacementCommitted || previousRuntimeStopped) {
      if (previousRecord) context.pluginService.stateStore.upsertRecord(previousRecord);
      else context.pluginService.stateStore.removeRecord(item.id);
      await context.pluginService.runtime.reloadPlugin(item.id).catch(() => undefined);
    }
    await discardStagedTeamArtifact(staged).catch(() => undefined);
    throw error;
  }
}

export async function removeTeamPackItem(
  context: Pick<TeamPackApplierContext, "userDataPath" | "pluginService" | "petState">,
  item: TeamOwnedItem,
  organizationId: string,
): Promise<void> {
  if (item.organizationId !== organizationId) return;
  if (item.type === "pet") {
    await removeTeamArtifact(context.userDataPath, "pet", item.id);
    context.petState.remove({
      kind: "team",
      organizationId,
      itemId: item.itemId,
      artifactVersionId: item.artifactVersionId,
      releaseId: item.releaseId,
    });
    return;
  }
  const record = context.pluginService.stateStore.getRecord(item.id);
  if (
    !record
    || record.source !== "team"
    || !sameTeamOwnership(record.teamOwnership, item)
  ) return;
  context.pluginService.stateStore.setEnabled(item.id, false);
  await context.pluginService.runtime.reloadPlugin(item.id);
  await Promise.all([
    removeTeamArtifact(context.userDataPath, "plugin", item.id),
    fs.rm(join(context.userDataPath, "plugin-user-sounds", item.id), {
      recursive: true,
      force: true,
    }),
    fs.rm(join(context.userDataPath, "plugin-storage", `${item.id}.json`), {
      force: true,
    }),
  ]);
  context.pluginService.stateStore.removeRecord(item.id);
}

export function listCurrentTeamItems(
  context: Pick<TeamPackApplierContext, "pluginService" | "petState">,
  organizationId: string,
): TeamOwnedItem[] {
  const pets = context.petState.snapshot().pets.installed.flatMap((pet) => {
    const source = pet.source;
    return source?.kind === "team" && source.organizationId === organizationId
      ? [{
          type: "pet" as const,
          id: pet.id,
          source: "team" as const,
          organizationId,
          itemId: source.itemId,
          artifactVersionId: source.artifactVersionId,
          releaseId: source.releaseId,
          version: "0.0.0",
        }]
      : [];
  });
  const plugins = context.pluginService.stateStore.listRecords().flatMap((record) => {
    const ownership = record.teamOwnership;
    return record.source === "team" && ownership?.organizationId === organizationId
      ? [{
          type: "plugin" as const,
          id: record.id,
          source: "team" as const,
          organizationId,
          itemId: ownership.itemId,
          artifactVersionId: ownership.artifactVersionId,
          releaseId: ownership.releaseId,
          version: record.version,
          enabled: record.enabled,
          policy: record.teamPolicy,
          config: record.config,
          pendingApproval: Boolean(record.teamPendingApproval),
        }]
      : [];
  });
  return [...pets, ...plugins];
}

export async function cleanupAllTeamContent(
  context: Pick<TeamPackApplierContext, "userDataPath" | "pluginService" | "petState" | "log">,
  organizationId: string | undefined,
): Promise<void> {
  if (!organizationId) return;
  let failure: unknown;
  for (const item of listCurrentTeamItems(context, organizationId)) {
    try {
      await removeTeamPackItem(context, item, organizationId);
    } catch (error) {
      failure ??= error;
      context.log("warn", "Teams local cleanup item failed", {
        itemId: item.itemId,
        reason: error instanceof Error
          ? error.message.slice(0, 160)
          : "cleanup_failed",
      });
    }
  }
  if (failure) throw failure;
  await Promise.all([
    fs.rm(join(context.userDataPath, "team-pets"), {
      recursive: true,
      force: true,
    }),
    fs.rm(join(context.userDataPath, "team-plugins"), {
      recursive: true,
      force: true,
    }),
  ]);
}

function sameTeamOwnership(record: TeamPluginOwnership | undefined, item: TeamOwnedItem): boolean {
  return record?.organizationId === item.organizationId
    && record.itemId === item.itemId
    && record.artifactVersionId === item.artifactVersionId
    && record.releaseId === item.releaseId;
}
