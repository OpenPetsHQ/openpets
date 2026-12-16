import React, { useEffect, useRef, useState } from "react";
import type {
  AnnouncementAction,
  AnnouncementActionSlot,
  AnnouncementDismissTarget,
  AnnouncementSnapshot,
  ResolvedAnnouncement,
} from "../../../updates/announcements-contract.js";
import { useI18n } from "../i18n.js";
import { AnnouncementsModal } from "./AnnouncementsModal.js";

export type AnnouncementsApi = {
  getAnnouncements(openDialogId?: string): Promise<AnnouncementSnapshot>;
  refreshAnnouncements?(openDialogId?: string): Promise<AnnouncementSnapshot>;
  dismissAnnouncement(id: string, target?: AnnouncementDismissTarget): Promise<AnnouncementSnapshot>;
  markAnnouncementsFeedSeen?(ids: readonly string[]): Promise<AnnouncementSnapshot>;
  openAnnouncementLink(id: string, slot?: AnnouncementActionSlot): Promise<void>;
};

const pollIntervalMs = 60 * 1000;
const showDelayMs = 600;
const maxTimeoutMs = 2_147_483_647;

function logAnnouncement(event: string, fields: Record<string, unknown>): void {
  console.info(`[ControlCenterAnnouncements] ${JSON.stringify({ event, ...fields })}`);
}

function useLiveAnnouncement(announcement: ResolvedAnnouncement | null): ResolvedAnnouncement | null {
  const [, setExpiredAt] = useState<number>();
  const expiresAt = announcement?.expiresAt ? Date.parse(announcement.expiresAt) : undefined;

  useEffect(() => {
    if (expiresAt === undefined) {
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const remaining = expiresAt - Date.now();
      if (remaining <= 0) {
        setExpiredAt(expiresAt);
        return;
      }
      timer = setTimeout(schedule, Math.min(remaining, maxTimeoutMs));
    };
    schedule();
    return () => clearTimeout(timer);
  }, [expiresAt]);

  return expiresAt !== undefined && expiresAt <= Date.now() ? null : announcement;
}

export function AnnouncementsHost({
  api,
  whatsNewSettled,
  canAutoShow,
  openDialog,
  closeDialog,
  suppressBanner = false,
  onAction,
  onSnapshotChange,
}: {
  readonly api: AnnouncementsApi;
  readonly whatsNewSettled: boolean;
  readonly canAutoShow: boolean;
  readonly openDialog: (automatic: boolean) => boolean;
  readonly closeDialog: () => void;
  readonly suppressBanner?: boolean;
  readonly onAction: (announcement: ResolvedAnnouncement, action: AnnouncementAction, slot: AnnouncementActionSlot) => Promise<void> | void;
  readonly onSnapshotChange?: (snapshot: AnnouncementSnapshot) => void;
}) {
  const { t, locale } = useI18n();
  const [snapshot, setSnapshot] = useState<AnnouncementSnapshot | null>(null);
  const [openDialogId, setOpenDialogId] = useState<string>();
  const [isBusy, setIsBusy] = useState(false);
  const busy = useRef(false);
  const generation = useRef(0);
  const mounted = useRef(false);
  const onSnapshotChangeRef = useRef(onSnapshotChange);
  onSnapshotChangeRef.current = onSnapshotChange;

  const candidate = useLiveAnnouncement(snapshot?.modal ?? null);
  const banner = useLiveAnnouncement(snapshot?.banner ?? null);
  const selected = snapshot && openDialogId
    ? [snapshot.openDialog, snapshot.modal, snapshot.banner].find((item) => item?.id === openDialogId)
    : undefined;
  const dialog = useLiveAnnouncement(
    selected && (selected.presentation === "modal" || selected.presentation === "modal+banner")
      ? selected
      : null,
  );

  function applySnapshot(next: AnnouncementSnapshot): void {
    setSnapshot(next);
    onSnapshotChangeRef.current?.(next);
  }

  useEffect(() => {
    if (openDialogId && !dialog) {
      setOpenDialogId(undefined);
      closeDialog();
    }
  }, [openDialogId, dialog, closeDialog]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    mounted.current = true;

    const check = async () => {
      const requestGeneration = generation.current;
      try {
        const next = await api.getAnnouncements(openDialogId);
        if (!cancelled && !busy.current && requestGeneration === generation.current) {
          applySnapshot(next);
        }
      } catch (error) {
        if (!cancelled) {
          console.error(`[ControlCenterAnnouncements] fetch failed: ${String(error)}`);
        }
      } finally {
        if (!cancelled) {
          timer = setTimeout(() => void check(), pollIntervalMs);
        }
      }
    };

    void check();
    return () => {
      cancelled = true;
      mounted.current = false;
      if (timer) clearTimeout(timer);
    };
  }, [api, openDialogId, locale]);

  useEffect(() => {
    if (!candidate || !canAutoShow || dialog) {
      return;
    }
    const timer = setTimeout(() => {
      if (candidate.expiresAt && Date.parse(candidate.expiresAt) <= Date.now()) {
        return;
      }
      if (openDialog(true)) {
        logAnnouncement("auto-shown", { id: candidate.id });
        setOpenDialogId(candidate.id);
      }
    }, showDelayMs);
    return () => clearTimeout(timer);
  }, [candidate, canAutoShow, dialog, openDialog]);

  async function runAction(action: () => Promise<void>): Promise<void> {
    if (busy.current) {
      return;
    }
    busy.current = true;
    generation.current += 1;
    setIsBusy(true);
    try {
      await action();
    } catch (error) {
      console.error(`[ControlCenterAnnouncements] action failed: ${String(error)}`);
    } finally {
      generation.current += 1;
      busy.current = false;
      if (mounted.current) {
        setIsBusy(false);
      }
    }
  }

  async function dismiss(id: string, target: AnnouncementDismissTarget): Promise<void> {
    const updated = await api.dismissAnnouncement(id, target);
    logAnnouncement("dismissed", { id, target });
    if (mounted.current) {
      applySnapshot(updated);
    }
  }

  async function dismissDialog(id: string): Promise<void> {
    try {
      await dismiss(id, "modal");
    } finally {
      if (mounted.current) {
        setOpenDialogId((current) => current === id ? undefined : current);
        closeDialog();
      }
    }
  }

  async function followAction(announcement: ResolvedAnnouncement, slot: AnnouncementActionSlot): Promise<void> {
    const action = slot === "secondary" ? announcement.secondaryCta : announcement.cta;
    if (!action) {
      return;
    }
    logAnnouncement("cta-clicked", { id: announcement.id, slot, type: action.type });

    // For in-app actions (especially `update`), close the announcement dialog first
    // so the promo-dialog slot is free before the destination dialog/route opens.
    if (action.type !== "external" && announcement.presentation !== "banner") {
      await dismissDialog(announcement.id);
      await onAction(announcement, action, slot);
      return;
    }

    await onAction(announcement, action, slot);
    if (announcement.presentation !== "banner") {
      await dismissDialog(announcement.id);
    }
  }

  return (
    <>
      {dialog && (
        <AnnouncementsModal
          isOpen={whatsNewSettled}
          announcement={dialog}
          isBusy={isBusy}
          onClose={() => void runAction(() => dismissDialog(dialog.id))}
          onPrimaryAction={() => void runAction(() => followAction(dialog, "primary"))}
          onSecondaryAction={() => void runAction(() => followAction(dialog, "secondary"))}
        />
      )}

      {whatsNewSettled && !dialog && !suppressBanner && banner && (
        <aside aria-label={banner.eyebrow} className="cc-promo-banner-wrap">
          <div className={`cc-promo-banner cc-promo-theme-${banner.theme}`}>
            <div className="cc-promo-banner-content">
              <span className="cc-promo-banner-badge">{banner.eyebrow}</span>
              <span className="cc-promo-banner-title">{banner.title}</span>
            </div>
            <div className="cc-promo-banner-actions">
              {(banner.presentation !== "banner" || banner.cta) && (
                <button
                  type="button"
                  className="cc-promo-banner-btn"
                  onClick={() => {
                    if (banner.presentation === "banner") {
                      void runAction(() => followAction(banner, "primary"));
                    } else if (openDialog(false)) {
                      setOpenDialogId(banner.id);
                    }
                  }}
                  disabled={isBusy}
                >
                  {banner.presentation === "banner" && banner.cta
                    ? banner.cta.label
                    : t("cc.announcements.viewDetails")}
                </button>
              )}
              {banner.bannerDismissible && (
                <button
                  type="button"
                  className="cc-promo-banner-dismiss"
                  aria-label={t("cc.announcements.dismissBanner")}
                  onClick={() => void runAction(() => dismiss(banner.id, "banner"))}
                  disabled={isBusy}
                >
                  ×
                </button>
              )}
            </div>
          </div>
        </aside>
      )}
    </>
  );
}
