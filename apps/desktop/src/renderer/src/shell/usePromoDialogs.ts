import { useCallback, useRef, useState } from "react";
import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { AnnouncementSnapshot } from "../../../updates/announcements-contract.js";
import type { UpdateStatus } from "../settings/settings-types.js";

const NO_NEWS: readonly string[] = [];

export type PromoDialog = "update" | "announcement";

/**
 * Coordinates promo modal arbitration across What's New, Updates, and
 * Announcements (`What's New > Update prompt > Announcement modal`).
 */
export function usePromoDialogs(api: ControlCenterApi) {
  const [whatsNewSettled, setWhatsNewSettled] = useState(false);
  const [updatePromptSettled, setUpdatePromptSettled] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [updateModalRequestCount, setUpdateModalRequestCount] = useState(0);
  const [activePromoDialog, setActivePromoDialog] = useState<PromoDialog | null>(null);
  const [announcementSnapshot, setAnnouncementSnapshot] = useState<AnnouncementSnapshot | null>(null);

  const autoModalClaimedRef = useRef(false);
  const activePromoDialogRef = useRef<PromoDialog | null>(null);

  const claimAutoModal = useCallback(() => {
    if (autoModalClaimedRef.current) {
      return false;
    }
    autoModalClaimedRef.current = true;
    return true;
  }, []);

  const openPromoDialog = useCallback((dialog: PromoDialog, automatic: boolean) => {
    if (activePromoDialogRef.current || (automatic && !claimAutoModal())) {
      return false;
    }
    autoModalClaimedRef.current = true;
    activePromoDialogRef.current = dialog;
    setActivePromoDialog(dialog);
    return true;
  }, [claimAutoModal]);

  const closePromoDialog = useCallback((dialog: PromoDialog) => {
    if (activePromoDialogRef.current === dialog) {
      activePromoDialogRef.current = null;
      setActivePromoDialog(null);
    }
  }, []);

  const openUpdateDialog = useCallback((automatic: boolean) => openPromoDialog("update", automatic), [openPromoDialog]);
  const closeUpdateDialog = useCallback(() => closePromoDialog("update"), [closePromoDialog]);
  const openAnnouncementDialog = useCallback(
    (automatic: boolean) => openPromoDialog("announcement", automatic),
    [openPromoDialog],
  );
  const closeAnnouncementDialog = useCallback(() => closePromoDialog("announcement"), [closePromoDialog]);
  const handleWhatsNewSettled = useCallback(() => setWhatsNewSettled(true), []);
  const handleUpdatePromptSettled = useCallback(() => setUpdatePromptSettled(true), []);
  const handleUpdateStatusChange = useCallback((next: UpdateStatus | null) => setUpdateStatus(next), []);
  const handleOpenUpdateModal = useCallback(() => setUpdateModalRequestCount((count) => count + 1), []);

  const handleRefreshAnnouncements = useCallback(async () => {
    const next = api.refreshAnnouncements
      ? await api.refreshAnnouncements()
      : await api.getAnnouncements();
    setAnnouncementSnapshot(next);
  }, [api]);

  const handleMarkAnnouncementsFeedSeen = useCallback(async (ids: readonly string[]) => {
    if (!api.markAnnouncementsFeedSeen || ids.length === 0) return;
    const next = await api.markAnnouncementsFeedSeen(ids);
    setAnnouncementSnapshot(next);
  }, [api]);

  return {
    whatsNewSettled,
    updatePromptSettled,
    updateStatus,
    setUpdateStatus,
    updateModalRequestCount,
    activePromoDialog,
    announcementSnapshot,
    unreadNewsIds: announcementSnapshot?.unreadIds ?? NO_NEWS,
    setAnnouncementSnapshot,
    claimAutoModal,
    openUpdateDialog,
    closeUpdateDialog,
    openAnnouncementDialog,
    closeAnnouncementDialog,
    handleWhatsNewSettled,
    handleUpdatePromptSettled,
    handleUpdateStatusChange,
    handleOpenUpdateModal,
    handleRefreshAnnouncements,
    handleMarkAnnouncementsFeedSeen,
  };
}
