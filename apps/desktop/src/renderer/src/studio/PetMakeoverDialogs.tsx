import React from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioActionCosts, StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import { CreatePetDialog } from "./CreatePetDialog.js";
import { NewOutfitDialog } from "./NewOutfitDialog.js";
import type { PetMakeoverRequest } from "./pet-makeover.js";
import type { OpenBuyCreditsOptions } from "./use-studio-credits.js";

/** The new outfit or remix form, over whichever page asked for it. */
export function PetMakeoverDialogs({ request, onOpenProject, ...shared }: {
  readonly request: PetMakeoverRequest;
  readonly api: ControlCenterApi;
  /** Null while unknown; Studio then decides whether it is enough. */
  readonly balance: number | null;
  readonly costs: StudioActionCosts;
  readonly projects: readonly StudioProjectSummary[];
  readonly onClose: () => void;
  readonly onOpenBuyCredits: (options: OpenBuyCreditsOptions) => void;
  /** Goes to what was just started: the remix, or the outfit of this pet. */
  readonly onOpenProject: (pet: StudioProjectSummary, projectId: string) => void;
}) {
  if (request.kind === "outfit") {
    return <NewOutfitDialog request={request} onCreated={onOpenProject} {...shared} />;
  }
  return (
    <CreatePetDialog
      isOpen
      remix={request}
      onCreated={(project) => onOpenProject(project, project.id)}
      {...shared}
    />
  );
}
