import React, { useEffect, useRef, useState } from "react";
import type {
  AnnouncementActionSlot,
  AnnouncementDismissTarget,
  AnnouncementRoute,
  AnnouncementSnapshot,
} from "../../../announcements-contract.js";
import { useI18n } from "../i18n.js";
import { AnnouncementsModal } from "./AnnouncementsModal.js";

export type AnnouncementsApi = {
  getAnnouncements(): Promise<AnnouncementSnapshot>;
  dismissAnnouncement(id: string, target?: AnnouncementDismissTarget): Promise<AnnouncementSnapshot>;
  openAnnouncementLink(id: string, slot?: AnnouncementActionSlot): Promise<void>;
};

const pollIntervalMs = 60 * 1000;
const showDelayMs = 600;
const maxTimeoutMs = 2_147_483_647;

function logAnnouncement(event: string, fields: Record<string, unknown>): void {
  console.info(`[ControlCenterAnnouncements] ${JSON.stringify({ event, ...fields })}`);
}

export function AnnouncementsHost({
  api,
  whatsNewSettled,
  canAutoShow,
  claimAutoModal,
  suppressBanner = false,
  onNavigate,
}: {
  readonly api: AnnouncementsApi;
  readonly whatsNewSettled: boolean;
  readonly canAutoShow: boolean;
  readonly claimAutoModal: () => boolean;
  readonly suppressBanner?: boolean;
  readonly onNavigate: (route: AnnouncementRoute) => void;
}) {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<AnnouncementSnapshot | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const handledIds = useRef(new Set<string>());
  const busy = useRef(false);
  const generation = useRef(0);
  const mounted = useRef(false);
  const announcement = snapshot?.announcement ?? null;
  const isOpen = announcement !== null && openId === announcement.id;

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    mounted.current = true;

    const check = async () => {
      const requestGeneration = generation.current;
      try {
        const next = await api.getAnnouncements();
        if (!cancelled && !busy.current && requestGeneration === generation.current) {
          const expiresAt = next.announcement?.expiresAt;
          if (expiresAt && Date.parse(expiresAt) <= Date.now()) {
            setSnapshot(null);
            setOpenId(null);
          } else {
            setSnapshot(next);
            setOpenId((current) => (current === next.announcement?.id ? current : null));
          }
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
  }, [api]);

  useEffect(() => {
    if (
      !announcement ||
      !snapshot?.modalUnseen ||
      !canAutoShow ||
      isOpen ||
      handledIds.current.has(announcement.id)
    ) {
      return;
    }
    const id = announcement.id;
    const timer = setTimeout(() => {
      handledIds.current.add(id);
      if (claimAutoModal()) {
        logAnnouncement("auto-shown", { id });
        setOpenId(id);
      }
    }, showDelayMs);
    return () => clearTimeout(timer);
  }, [announcement?.id, snapshot?.modalUnseen, canAutoShow, isOpen, claimAutoModal]);

  useEffect(() => {
    if (!announcement?.expiresAt) return;
    const id = announcement.id;
    const expiresAt = Date.parse(announcement.expiresAt);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      const remaining = expiresAt - Date.now();
      if (remaining <= 0) {
        logAnnouncement("expired", { id });
        setSnapshot((current) =>
          current?.announcement?.id === id && current.announcement.expiresAt === announcement.expiresAt
            ? null
            : current,
        );
        setOpenId((current) => (current === id ? null : current));
        return;
      }
      timer = setTimeout(schedule, Math.min(remaining, maxTimeoutMs));
    };
    schedule();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [announcement?.id, announcement?.expiresAt]);

  const handleModalClose = async () => {
    if (!announcement || busy.current) return;
    const id = announcement.id;
    busy.current = true;
    generation.current += 1;
    setIsBusy(true);
    try {
      handledIds.current.add(id);
      try {
        const updated = await api.dismissAnnouncement(id, "modal");
        logAnnouncement("dismissed", { id, target: "modal" });
        if (mounted.current) {
          setSnapshot(updated);
        }
      } catch (error) {
        console.error(`[ControlCenterAnnouncements] dismiss failed: ${String(error)}`);
      }
      if (mounted.current) {
        setOpenId((current) => (current === id ? null : current));
      }
    } finally {
      generation.current += 1;
      busy.current = false;
      if (mounted.current) setIsBusy(false);
    }
  };

  const handleAction = async (slot: AnnouncementActionSlot) => {
    if (!announcement || busy.current) return;
    const action = slot === "secondary" ? announcement.secondaryCta : announcement.cta;
    if (!action) return;

    const id = announcement.id;
    busy.current = true;
    generation.current += 1;
    setIsBusy(true);
    try {
      if (action.type === "external") {
        try {
          await api.openAnnouncementLink(id, slot);
          logAnnouncement("cta-clicked", { id, slot, type: "external" });
        } catch (error) {
          console.error(`[ControlCenterAnnouncements] open link failed: ${String(error)}`);
          return;
        }
      } else {
        logAnnouncement("cta-clicked", { id, slot, type: "navigate", route: action.route });
        onNavigate(action.route);
      }

      handledIds.current.add(id);
      try {
        const updated = await api.dismissAnnouncement(id, "modal");
        if (mounted.current) {
          setSnapshot(updated);
        }
      } catch (error) {
        console.error(`[ControlCenterAnnouncements] dismiss failed: ${String(error)}`);
      }
      if (mounted.current) {
        setOpenId((current) => (current === id ? null : current));
      }
    } finally {
      generation.current += 1;
      busy.current = false;
      if (mounted.current) setIsBusy(false);
    }
  };

  const handleBannerDismiss = async () => {
    if (!announcement || !announcement.bannerDismissible || busy.current) return;
    const id = announcement.id;
    busy.current = true;
    generation.current += 1;
    setIsBusy(true);
    try {
      const updated = await api.dismissAnnouncement(id, "banner");
      logAnnouncement("dismissed", { id, target: "banner" });
      if (mounted.current) {
        setSnapshot(updated);
      }
    } catch (error) {
      console.error(`[ControlCenterAnnouncements] banner dismiss failed: ${String(error)}`);
    } finally {
      generation.current += 1;
      busy.current = false;
      if (mounted.current) setIsBusy(false);
    }
  };

  const handleBannerPrimary = () => {
    if (!announcement) return;
    if (announcement.presentation === "banner") {
      void handleAction("primary");
      return;
    }
    handledIds.current.add(announcement.id);
    setOpenId(announcement.id);
  };

  if (!announcement) return null;

  return (
    <>
      <AnnouncementsModal
        isOpen={isOpen && whatsNewSettled}
        announcement={announcement}
        isBusy={isBusy}
        onClose={() => void handleModalClose()}
        onPrimaryAction={() => void handleAction("primary")}
        onSecondaryAction={() => void handleAction("secondary")}
      />

      {whatsNewSettled && !isOpen && !suppressBanner && snapshot?.bannerVisible && (
        <aside aria-label={announcement.eyebrow} className="cc-promo-banner-wrap">
          <div className={`cc-promo-banner cc-promo-theme-${announcement.theme}`}>
            <div className="cc-promo-banner-content">
              <span className="cc-promo-banner-badge">{announcement.eyebrow}</span>
              <span className="cc-promo-banner-title">{announcement.title}</span>
            </div>
            <div className="cc-promo-banner-actions">
              <button
                type="button"
                className="cc-promo-banner-btn"
                onClick={handleBannerPrimary}
                disabled={isBusy}
              >
                {announcement.presentation === "banner"
                  ? announcement.cta.label
                  : t("cc.announcements.viewDetails")}
              </button>
              {announcement.bannerDismissible && (
                <button
                  type="button"
                  className="cc-promo-banner-dismiss"
                  aria-label={t("cc.announcements.dismissBanner")}
                  onClick={() => void handleBannerDismiss()}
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
