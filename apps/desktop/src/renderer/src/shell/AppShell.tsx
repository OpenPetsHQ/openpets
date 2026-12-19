import React from "react";
import { useI18n } from "../i18n.js";
import { IconArrowUpCircle, IconFlame, IconMessageHeart, IconPalette, IconPaw, IconPuzzle, IconSettings, IconShoppingBag, IconSparkles, IconTerminal2, IconUsers, IconWand } from "@tabler/icons-react";

/** Sidebar destinations. "get-pets" is renderer-only; the rest match host route targets. */
export type ShellRoute = "pets" | "feed" | "get-pets" | "studio" | "plugins" | "assistant" | "ai-setup" | "integrations" | "teams" | "feedback" | "settings";

type NavItem = {
  readonly id: ShellRoute;
  readonly labelKey: string;
  readonly icon: React.ReactNode;
};

const primaryNav: readonly NavItem[] = [
  { id: "pets", labelKey: "cc.nav.companions", icon: <IconPaw /> },
  { id: "feed", labelKey: "cc.nav.feed", icon: <IconFlame /> },
  { id: "get-pets", labelKey: "cc.nav.getPets", icon: <IconShoppingBag /> },
  { id: "studio", labelKey: "cc.nav.studio", icon: <IconPalette /> },
  { id: "plugins", labelKey: "cc.nav.plugins", icon: <IconPuzzle /> },
  { id: "assistant", labelKey: "cc.nav.assistant", icon: <IconSparkles /> },
];

const secondaryNav: readonly NavItem[] = [
  { id: "ai-setup", labelKey: "cc.nav.aiSetup", icon: <IconWand /> },
  { id: "integrations", labelKey: "cc.nav.agents", icon: <IconTerminal2 /> },
  { id: "teams", labelKey: "cc.nav.teams", icon: <IconUsers /> },
  { id: "feedback", labelKey: "cc.nav.feedback", icon: <IconMessageHeart /> },
  { id: "settings", labelKey: "cc.nav.settings", icon: <IconSettings /> },
];

/**
 * The Control Center window frame: a sidebar with the main destinations and a
 * quieter group for AI setup, agents, teams, what's new, and settings.
 */
export function AppShell({
  route,
  logoUrl,
  companionCount,
  whatsNewUnreadCount = 0,
  studioAttentionDot = false,
  updateAvailableVersion,
  onOpenUpdate,
  onNavigate,
  children,
}: {
  readonly route: ShellRoute;
  readonly logoUrl: string;
  readonly companionCount: number | null;
  readonly whatsNewUnreadCount?: number;
  readonly studioAttentionDot?: boolean;
  readonly updateAvailableVersion?: string | null;
  readonly onOpenUpdate?: () => void;
  readonly onNavigate: (route: ShellRoute) => void;
  readonly children: React.ReactNode;
}) {
  const { t } = useI18n();
  const renderItem = (item: NavItem, quiet: boolean) => {
    const active = item.id === route;
    const showUnreadDot = (item.id === "feed" && whatsNewUnreadCount > 0 && !active)
      || (item.id === "studio" && studioAttentionDot && !active);
    return (
      <button
        key={item.id}
        type="button"
        className={`cc-nav-item ${active ? "active" : ""} ${quiet ? "quiet" : ""}`}
        aria-current={active ? "page" : undefined}
        onClick={() => onNavigate(item.id)}
      >
        <span className="cc-nav-icon">{item.icon}</span>
        <span className="cc-nav-label">{t(item.labelKey)}</span>
        {item.id === "pets" && companionCount !== null && <span className="cc-nav-count">{companionCount}</span>}
        {showUnreadDot && <span className="cc-nav-dot" aria-label={t("cc.whatsNew.unreadBadge")} />}
      </button>
    );
  };

  return (
    <div className="cc-shell">
      <aside className="cc-sidebar">
        <div className="cc-brand">
          <img src={logoUrl} alt="" className="cc-brand-logo" />
          <div className="cc-brand-text">
            <strong>OpenPets</strong>
            <span>{t("cc.nav.subtitle")}</span>
          </div>
        </div>
        <nav className="cc-nav" aria-label={t("cc.nav.main")}>
          {primaryNav.map((item) => renderItem(item, false))}
        </nav>
        <div className="cc-nav-divider" />
        <nav className="cc-nav" aria-label={t("cc.nav.more")}>
          {secondaryNav.map((item) => renderItem(item, true))}
        </nav>
        {updateAvailableVersion && onOpenUpdate && (
          <div className="cc-sidebar-footer">
            <button
              type="button"
              className="cc-update-pill"
              onClick={onOpenUpdate}
            >
              <span className="cc-update-pill-icon">
                <IconArrowUpCircle />
              </span>
              <span className="cc-update-pill-label">
                {t("cc.updates.sidebarPill", { version: updateAvailableVersion })}
              </span>
              <span className="cc-update-pill-dot" aria-hidden="true" />
            </button>
          </div>
        )}
      </aside>
      <main className="cc-main">{children}</main>
    </div>
  );
}
