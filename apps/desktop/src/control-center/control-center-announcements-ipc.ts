import {
  isAnnouncementActionSlot,
  isAnnouncementDismissTarget,
  isAnnouncementId,
} from "../updates/announcements-core.js";
import type { AnnouncementsService } from "../updates/announcements-service.js";

type Event = { readonly sender: { readonly id: number } };
type Channel =
  | "openpets:announcements-get"
  | "openpets:announcements-refresh"
  | "openpets:announcements-dismiss"
  | "openpets:announcements-mark-feed-seen"
  | "openpets:announcements-open-link";
type Handler = (event: Event, ...args: unknown[]) => unknown | Promise<unknown>;

export function installControlCenterAnnouncementsIpcHandlers(options: {
  registerHandle: (channel: Channel, handler: Handler) => void;
  authorizeSender: (event: Event) => void;
  getService: () => AnnouncementsService;
}): void {
  options.registerHandle("openpets:announcements-get", (event, openDialogId) => {
    options.authorizeSender(event);
    if (openDialogId !== undefined && !isAnnouncementId(openDialogId)) {
      throw new Error("Invalid announcement ID.");
    }
    return options.getService().get(openDialogId);
  });

  options.registerHandle("openpets:announcements-refresh", (event, openDialogId) => {
    options.authorizeSender(event);
    if (openDialogId !== undefined && !isAnnouncementId(openDialogId)) {
      throw new Error("Invalid announcement ID.");
    }
    return options.getService().refreshNow(openDialogId);
  });

  options.registerHandle("openpets:announcements-dismiss", (event, id, target) => {
    options.authorizeSender(event);
    if (!isAnnouncementId(id)) {
      throw new Error("Invalid announcement ID.");
    }
    if (target !== undefined && !isAnnouncementDismissTarget(target)) {
      throw new Error("Invalid announcement dismiss target.");
    }
    return options.getService().dismiss(id, target);
  });

  options.registerHandle("openpets:announcements-mark-feed-seen", (event, ids) => {
    options.authorizeSender(event);
    if (!Array.isArray(ids) || !ids.every(isAnnouncementId)) {
      throw new Error("Invalid announcement ID list.");
    }
    return options.getService().markFeedSeen(ids);
  });

  options.registerHandle("openpets:announcements-open-link", (event, id, slot) => {
    options.authorizeSender(event);
    if (!isAnnouncementId(id)) {
      throw new Error("Invalid announcement ID.");
    }
    if (slot !== undefined && !isAnnouncementActionSlot(slot)) {
      throw new Error("Invalid announcement action slot.");
    }
    return options.getService().openLink(id, slot);
  });
}
