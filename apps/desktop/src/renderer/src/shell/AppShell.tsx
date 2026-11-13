import React from "react";
import { PawPrint, Puzzle, Settings, ShoppingBag, Sparkles, SquareTerminal, Users } from "lucide-react";

/** Sidebar destinations. "get-pets" is renderer-only; the rest match host route targets. */
export type ShellRoute = "pets" | "get-pets" | "plugins" | "assistant" | "integrations" | "teams" | "settings";

type NavItem = {
  readonly id: ShellRoute;
  readonly label: string;
  readonly icon: React.ReactNode;
};

const primaryNav: readonly NavItem[] = [
  { id: "pets", label: "Companions", icon: <PawPrint /> },
  { id: "get-pets", label: "Get pets", icon: <ShoppingBag /> },
  { id: "plugins", label: "Plugins", icon: <Puzzle /> },
  { id: "assistant", label: "Assistant", icon: <Sparkles /> },
];

const secondaryNav: readonly NavItem[] = [
  { id: "integrations", label: "Agents", icon: <SquareTerminal /> },
  { id: "teams", label: "Teams", icon: <Users /> },
  { id: "settings", label: "Settings", icon: <Settings /> },
];

/**
 * The Control Center window frame: a sidebar with the main destinations and a
 * quieter group for agents, teams and settings, next to one scrolling page.
 */
export function AppShell({ route, logoUrl, companionCount, onNavigate, children }: {
  readonly route: ShellRoute;
  readonly logoUrl: string;
  readonly companionCount: number | null;
  readonly onNavigate: (route: ShellRoute) => void;
  readonly children: React.ReactNode;
}) {
  const renderItem = (item: NavItem, quiet: boolean) => {
    const active = item.id === route;
    return (
      <button
        key={item.id}
        type="button"
        className={`cc-nav-item ${active ? "active" : ""} ${quiet ? "quiet" : ""}`}
        aria-current={active ? "page" : undefined}
        onClick={() => onNavigate(item.id)}
      >
        <span className="cc-nav-icon">{item.icon}</span>
        <span className="cc-nav-label">{item.label}</span>
        {item.id === "pets" && companionCount !== null && <span className="cc-nav-count">{companionCount}</span>}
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
            <span>Control Center</span>
          </div>
        </div>
        <nav className="cc-nav" aria-label="Main">
          {primaryNav.map((item) => renderItem(item, false))}
        </nav>
        <div className="cc-nav-divider" />
        <nav className="cc-nav" aria-label="More">
          {secondaryNav.map((item) => renderItem(item, true))}
        </nav>
      </aside>
      <main className="cc-main">{children}</main>
    </div>
  );
}
