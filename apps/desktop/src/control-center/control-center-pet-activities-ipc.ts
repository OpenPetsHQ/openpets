import type { TypedControlCenterRegisterHandle } from "../ipc/control-center-ipc-contract.js";
import type { PetActivitiesSnapshot } from "../pets/pet-activities-types.js";

export function installControlCenterPetActivitiesIpcHandlers(options: {
  readonly registerHandle: TypedControlCenterRegisterHandle;
  readonly getPetActivities: (petId: string) => Promise<PetActivitiesSnapshot | null>;
  readonly setPetActivityEnabled: (petId: string, activityId: string, enabled: boolean) => Promise<PetActivitiesSnapshot | null>;
  readonly playPetActivity: (petId: string, activityId: string) => Promise<PetActivitiesSnapshot | null>;
}): void {
  options.registerHandle("openpets:get-pet-activities", async (_event, petId: unknown) => {
    if (typeof petId !== "string") throw new Error("Invalid pet id.");
    return options.getPetActivities(petId);
  });
  options.registerHandle("openpets:set-pet-activity-enabled", async (_event, payload: unknown) => {
    const { petId, activityId, enabled } = parseActivityRequest(payload);
    if (typeof enabled !== "boolean") throw new Error("Invalid activity preference.");
    return options.setPetActivityEnabled(petId, activityId, enabled);
  });
  options.registerHandle("openpets:play-pet-activity", async (_event, payload: unknown) => {
    const { petId, activityId } = parseActivityRequest(payload);
    return options.playPetActivity(petId, activityId);
  });
}

function parseActivityRequest(payload: unknown): { readonly petId: string; readonly activityId: string; readonly enabled: unknown } {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) throw new Error("Invalid activity request.");
  const { petId, activityId, enabled } = payload as Record<string, unknown>;
  if (typeof petId !== "string" || typeof activityId !== "string") throw new Error("Invalid pet activity id.");
  return { petId, activityId, enabled };
}
