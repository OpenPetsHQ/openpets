import React, { useRef, useState, type RefObject } from "react";
import {
  IconArrowUpCircle,
  IconBell,
  IconBellFilled,
  IconChevronUp,
  IconCoins,
  IconFlame,
  IconLogin,
  IconLifebuoy,
  IconLogout,
  IconMessageHeart,
  IconPalette,
  IconPaw,
  IconPawFilled,
  IconPuzzle,
  IconRefresh,
  IconSettings,
  IconShoppingBag,
  IconSparkles,
  IconTerminal2,
  IconUser,
  IconUsers,
} from "@tabler/icons-react";

import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { SocialBrandIcon } from "../components/SocialBrandIcon.js";
import { useAnchoredPopover } from "../hooks/useAnchoredPopover.js";
import { useI18n } from "../i18n.js";
import { studioArtUrl } from "../studio/studio-art.js";
import { OPENPETS_SOCIAL_LINKS, type OpenPetsSocialId } from "../../../shared/social-links.js";

/** Page routes. "get-pets", "notifications", "creators", "support" and "credits" are renderer-only, and the last three have no sidebar item; "ai-setup" redirects into Agents > AI Setup. */
export type ShellRoute = "pets" | "feed" | "get-pets" | "studio" | "plugins" | "assistant" | "integrations" | "teams" | "feedback" | "settings" | "notifications" | "creators" | "support" | "credits";

export interface ShellAccountFooterState {
  readonly loading: boolean;
  readonly signedIn: boolean;
  readonly username: string | null;
  readonly displayName: string | null;
  readonly avatarUrl: string | null;
  readonly creditsBalance: number | null;
  readonly creditsError: string | null;
  readonly onSignIn: () => void;
  readonly onOpenProfile: () => void;
  /** Replies from the team not read yet. */
  readonly unreadSupport: number;
  readonly onOpenSupport: () => void;
  readonly onOpenCredits: () => void;
  readonly onRetryCredits: () => void;
  readonly onSignOut: () => void;
}

type NavItem = {
  readonly id: ShellRoute;
  readonly labelKey: string;
  readonly icon: React.ReactNode;
  readonly activeIcon?: React.ReactNode;
};

const companionsNav: readonly NavItem[] = [
  { id: "pets", labelKey: "cc.nav.companions", icon: <IconPaw />, activeIcon: <IconPawFilled /> },
  { id: "get-pets", labelKey: "cc.nav.getPets", icon: <IconShoppingBag /> },
  { id: "studio", labelKey: "cc.nav.studio", icon: <IconPalette /> },
  { id: "feed", labelKey: "cc.nav.feed", icon: <IconFlame /> },
];

const workspaceNav: readonly NavItem[] = [
  { id: "plugins", labelKey: "cc.nav.plugins", icon: <IconPuzzle /> },
  { id: "assistant", labelKey: "cc.nav.assistant", icon: <IconSparkles /> },
  { id: "integrations", labelKey: "cc.nav.agents", icon: <IconTerminal2 /> },
  { id: "teams", labelKey: "cc.nav.teams", icon: <IconUsers /> },
];

const utilityNav: readonly NavItem[] = [
  { id: "feedback", labelKey: "cc.nav.feedback", icon: <IconMessageHeart /> },
  { id: "settings", labelKey: "cc.nav.settings", icon: <IconSettings /> },
  { id: "notifications", labelKey: "cc.nav.notifications", icon: <IconBell />, activeIcon: <IconBellFilled /> },
];

/**
 * The Control Center window frame: a 212px sidebar with labeled Companions and
 * Workspace groups plus a pinned bottom footer for Feedback, Settings,
 * Notifications, update status, and the global Account & Credits strip.
 */
export function AppShell({
  route,
  logoUrl,
  companionCount,
  communityAttentionDot = false,
  hasUnreadNews = false,
  studioAttentionDot = false,
  updateAvailableVersion,
  onOpenUpdate,
  account,
  onOpenSocialLink,
  notificationCount = 0,
  mainRef,
  onNavigate,
  children,
}: {
  readonly route: ShellRoute;
  readonly logoUrl: string;
  readonly companionCount: number | null;
  /** A vote or challenge the user has not seen yet. */
  readonly communityAttentionDot?: boolean;
  /** A post from OpenPets not read yet. It never adds to `notificationCount`, which is about the user. */
  readonly hasUnreadNews?: boolean;
  readonly studioAttentionDot?: boolean;
  readonly updateAvailableVersion?: string | null;
  readonly onOpenUpdate?: () => void;
  readonly account?: ShellAccountFooterState;
  readonly onOpenSocialLink?: (id: OpenPetsSocialId) => void;
  /** Unread notifications plus votes and challenges not seen yet. */
  readonly notificationCount?: number;
  readonly mainRef?: RefObject<HTMLElement | null>;
  readonly onNavigate: (route: ShellRoute) => void;
  readonly children: React.ReactNode;
}) {
  const { t } = useI18n();
  const renderItem = (item: NavItem) => {
    const active = item.id === route;
    const hasDot = (item.id === "feed" && communityAttentionDot)
      || (item.id === "studio" && studioAttentionDot)
      || (item.id === "notifications" && hasUnreadNews && notificationCount === 0);
    const showUnreadDot = hasDot && !active;
    return (
      <button
        key={item.id}
        type="button"
        className={`cc-nav-item ${active ? "active" : ""}`}
        aria-current={active ? "page" : undefined}
        onClick={() => onNavigate(item.id)}
      >
        <span className="cc-nav-icon">{active ? (item.activeIcon ?? item.icon) : item.icon}</span>
        <span className="cc-nav-label">{t(item.labelKey)}</span>
        {item.id === "pets" && companionCount !== null && <span className="cc-nav-count">{companionCount}</span>}
        {item.id === "notifications" && notificationCount > 0 && !active && (
          <span
            className="cc-nav-badge"
            aria-label={t("cc.feed.notifications.unreadCount", { count: notificationCount })}
          >
            {notificationCount > 9 ? "9+" : notificationCount}
          </span>
        )}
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

        <div className="cc-nav-section">
          <span className="cc-nav-group-label" id="cc-nav-companions-label">
            {t("cc.nav.group.companions")}
          </span>
          <nav className="cc-nav" aria-labelledby="cc-nav-companions-label">
            {companionsNav.map(renderItem)}
          </nav>
        </div>

        <div className="cc-nav-section">
          <span className="cc-nav-group-label" id="cc-nav-workspace-label">
            {t("cc.nav.group.workspace")}
          </span>
          <nav className="cc-nav" aria-labelledby="cc-nav-workspace-label">
            {workspaceNav.map(renderItem)}
          </nav>
        </div>

        <div className="cc-sidebar-footer">
          <nav className="cc-nav" aria-label={t("cc.nav.more")}>
            {utilityNav.map(renderItem)}
          </nav>

          {updateAvailableVersion && onOpenUpdate && (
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
          )}

          {account && <SidebarAccountFooter account={account} />}

          {onOpenSocialLink && (
            <div className="cc-sidebar-socials" role="group" aria-label={t("cc.socials.label")}>
              {OPENPETS_SOCIAL_LINKS.map((link) => (
                <button
                  key={link.id}
                  type="button"
                  className="cc-sidebar-social-btn"
                  title={`${link.label} (${link.handle})`}
                  aria-label={t("cc.socials.open", { platform: link.label, handle: link.handle })}
                  onClick={() => onOpenSocialLink(link.id)}
                >
                  <SocialBrandIcon id={link.id} size={15} />
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>
      <main ref={mainRef} className="cc-main">{children}</main>
    </div>
  );
}

function SidebarAccountFooter({ account }: { readonly account: ShellAccountFooterState }) {
  const { t } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useAnchoredPopover({
    open: menuOpen && account.signedIn,
    onClose: () => setMenuOpen(false),
    triggerRef,
    popoverRef,
    placement: "top-start",
    matchTriggerWidth: true,
    offset: 6,
    returnFocusOnEscape: true,
  });

  if (account.loading) {
    return (
      <div className="cc-account-skeleton" role="status" aria-busy="true" aria-label={t("cc.account.loading")}>
        <span className="cc-skeleton cc-account-skeleton-avatar" />
        <span className="cc-skeleton cc-skeleton-title" />
      </div>
    );
  }

  if (!account.signedIn) {
    return (
      <button
        type="button"
        className="cc-account-signin"
        onClick={account.onSignIn}
      >
        <IconLogin size={16} aria-hidden="true" />
        <span>{t("cc.account.signIn")}</span>
      </button>
    );
  }

  const label = account.username ? `@${account.username}` : (account.displayName || t("cc.account.signedInFallback"));
  const safeAvatar = safeStudioMediaUrl(account.avatarUrl ?? undefined);
  const initial = (account.displayName || account.username || "O").slice(0, 1).toUpperCase();

  return (
    <div className="cc-account-wrap">
      <button
        ref={triggerRef}
        type="button"
        className="cc-account-trigger"
        aria-expanded={menuOpen}
        aria-label={t("cc.account.menuLabel", { name: label })}
        onClick={() => setMenuOpen((prev) => !prev)}
      >
        <span className="cc-account-picture">
          <span className="cc-account-avatar" aria-hidden="true">
            {safeAvatar ? <img src={safeAvatar} alt="" /> : initial}
          </span>
          {account.unreadSupport > 0 && (
            <span className="cc-nav-dot" role="img" aria-label={t("cc.support.newReply")} />
          )}
        </span>
        <span className="cc-account-meta">
          <strong className="cc-account-handle">{label}</strong>
          <span className="cc-account-credits">
            <img
              src={studioArtUrl("coin.webp")}
              alt=""
              width={13}
              height={13}
              className="cc-coin-icon"
              draggable={false}
            />
            {account.creditsError !== null ? (
              <span>—</span>
            ) : (
              <span>{t("cc.credits.pill", { count: account.creditsBalance ?? 0 })}</span>
            )}
          </span>
        </span>
        <IconChevronUp
          size={14}
          aria-hidden="true"
          className={`cc-account-chevron ${menuOpen ? "is-open" : ""}`}
        />
      </button>

      <div
        ref={popoverRef}
        popover="manual"
        className="cc-popover cc-account-popover"
      >
        {menuOpen && (
          <div className="cc-account-menu">
            {account.creditsError && (
              <button
                type="button"
                className="cc-account-menu-item is-warn"
                onClick={() => {
                  setMenuOpen(false);
                  account.onRetryCredits();
                }}
              >
                <IconRefresh size={15} aria-hidden="true" />
                <span>{t("cc.account.retryBalance")}</span>
              </button>
            )}
            <button
              type="button"
              className="cc-account-menu-item"
              onClick={() => {
                setMenuOpen(false);
                account.onOpenProfile();
              }}
            >
              <IconUser size={15} aria-hidden="true" />
              <span>{t("cc.account.myProfile")}</span>
            </button>
            <button
              type="button"
              className="cc-account-menu-item"
              onClick={() => {
                setMenuOpen(false);
                account.onOpenCredits();
              }}
            >
              <IconCoins size={15} aria-hidden="true" />
              <span>{t("cc.credits.page.title")}</span>
            </button>
            <button
              type="button"
              className="cc-account-menu-item"
              onClick={() => {
                setMenuOpen(false);
                account.onOpenSupport();
              }}
            >
              <IconLifebuoy size={15} aria-hidden="true" />
              <span>{t("cc.support.title")}</span>
              {account.unreadSupport > 0 && (
                <span className="cc-nav-badge" aria-label={t("cc.support.newReply")}>{account.unreadSupport}</span>
              )}
            </button>
            <div className="cc-account-menu-divider" />
            <button
              type="button"
              className="cc-account-menu-item is-danger"
              onClick={() => {
                setMenuOpen(false);
                account.onSignOut();
              }}
            >
              <IconLogout size={15} aria-hidden="true" />
              <span>{t("cc.account.signOut")}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
