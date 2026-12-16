import type { TypedControlCenterRegisterHandle } from "../ipc/control-center-ipc-contract.js";
import {
  isAnnouncementActionSlot,
  isAnnouncementDismissTarget,
  isAnnouncementId,
} from "../updates/announcements-core.js";
import type { AnnouncementsService } from "../updates/announcements-service.js";

export function installControlCenterAnnouncementsIpcHandlers(options: {
  readonly registerHandle: TypedControlCenterRegisterHandle;
  readonly getService: () => AnnouncementsService;
}): void {
  options.registerHandle("openpets:announcements-get", (_event, openDialogId: unknown) => {
    if (openDialogId !== undefined && !isAnnouncementId(openDialogId)) {
      throw new Error("Invalid announcement ID.");
    }
    return options.getService().get(openDialogId);
  });

  options.registerHandle("openpets:announcements-refresh", (_event, openDialogId: unknown) => {
    if (openDialogId !== undefined && !isAnnouncementId(openDialogId)) {
      throw new Error("Invalid announcement ID.");
    }
    return options.getService().refreshNow(openDialogId);
  });

  options.registerHandle("openpets:announcements-dismiss", (_event, id: unknown, target: unknown) => {
    if (!isAnnouncementId(id)) {
      throw new Error("Invalid announcement ID.");
    }
    if (target !== undefined && !isAnnouncementDismissTarget(target)) {
      throw new Error("Invalid announcement dismiss target.");
    }
    return options.getService().dismiss(id, target);
  });

  options.registerHandle("openpets:announcements-mark-feed-seen", (_event, ids: unknown) => {
    if (!Array.isArray(ids) || !ids.every(isAnnouncementId)) {
      throw new Error("Invalid announcement ID list.");
    }
    return options.getService().markFeedSeen(ids);
  });

  options.registerHandle("openpets:announcements-open-link", (_event, id: unknown, slot: unknown) => {
    if (!isAnnouncementId(id)) {
      throw new Error("Invalid announcement ID.");
    }
    if (slot !== undefined && !isAnnouncementActionSlot(slot)) {
      throw new Error("Invalid announcement action slot.");
    }
    return options.getService().openLink(id, slot);
  });
}
