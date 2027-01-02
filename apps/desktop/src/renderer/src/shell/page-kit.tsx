import React, { useEffect, useId, useRef, useState } from "react";
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconCheck,
  IconChevronDown,
  IconCircleCheck,
  IconInfoCircle,
  IconRefresh,
  IconSearch,
  IconX,
} from "@tabler/icons-react";
import { Button } from "../components/ui/Button.js";
import { useAnchoredPopover } from "../hooks/useAnchoredPopover.js";
import { useI18n } from "../i18n";
import "./notices.css";

/**
 * Shared building blocks for Control Center pages: the illustrated page
 * header, page tabs, settings rows and the small controls they hold. Pages
 * compose these so every destination reads the same way.
 */

export type PageIllustration =
  | "companions"
  | "getpets"
  | "plugins"
  | "assistant"
  | "agents"
  | "teams"
  | "community"
  | "notifications"
  | "feedback"
  | "settings"
  | "empty-companions"
  | "empty-search"
  | "empty-offline"
  | "empty-favorites"
  | "empty-community"
  | "empty-challenges"
  | "empty-vote"
  | "empty-feedback"
  | "empty-notifications"
  | "empty-plugins"
  | "empty-checkins"
  | "wardrobe"
  | "import-pet"
  | "studio";

/** Bundled art lives in renderer/public/illustrations (and studio-hero in public/studio). */
export function illustrationUrl(name: PageIllustration): string {
  if (name === "studio") {
    return "studio/studio-hero.webp";
  }
  return `illustrations/${name}.webp`;
}

export function PageHeader({ title, description, art, actions }: {
  readonly title: React.ReactNode;
  readonly description?: React.ReactNode;
  readonly art?: PageIllustration;
  readonly actions?: React.ReactNode;
}) {
  return (
    <header className={`cc-hero ${art ? "has-art" : ""}`} data-art={art}>
      <div className="cc-hero-copy">
        <h1>{title}</h1>
        {description && <p className="cc-hero-description">{description}</p>}
        {actions && <div className="cc-hero-actions">{actions}</div>}
      </div>
      {art && (
        <div className="cc-hero-art-wrap" aria-hidden="true">
          <img
            className="cc-hero-art"
            src={illustrationUrl(art)}
            alt=""
            draggable={false}
            fetchPriority="high"
          />
        </div>
      )}
    </header>
  );
}

export type PageTab<T extends string> = {
  readonly id: T;
  readonly label: string;
  readonly count?: number;
  readonly dot?: boolean;
  readonly icon?: React.ReactNode;
};

export function PageTabs<T extends string>({ label, tabs, value, onChange }: {
  readonly label: string;
  readonly tabs: readonly PageTab<T>[];
  readonly value: T;
  readonly onChange: (next: T) => void;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  function focusTab(index: number) {
    const count = tabs.length;
    const next = (index + count) % count;
    refs.current[next]?.focus();
    onChange(tabs[next].id);
  }

  return (
    <nav className="cc-tabs" role="tablist" aria-label={label}>
      {tabs.map((tab, index) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            className={`cc-tab ${active ? "active" : ""}`}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight") {
                event.preventDefault();
                focusTab(index + 1);
              } else if (event.key === "ArrowLeft") {
                event.preventDefault();
                focusTab(index - 1);
              }
            }}
          >
            {tab.icon}
            {tab.label}
            {tab.count !== undefined && <span className="cc-tab-count">{tab.count}</span>}
            {tab.dot && <span className="cc-tab-dot" aria-hidden="true" />}
          </button>
        );
      })}
    </nav>
  );
}

/** A titled group of rows on one card. */
export function SettingsGroup({ title, description, actions, children }: {
  readonly title?: React.ReactNode;
  readonly description?: React.ReactNode;
  readonly actions?: React.ReactNode;
  readonly children: React.ReactNode;
}) {
  return (
    <section className="cc-group">
      {(title || actions) && (
        <div className="cc-group-head">
          {title && <h2 className="cc-group-title">{title}</h2>}
          <span className="cc-spacer" />
          {actions}
        </div>
      )}
      {description && <p className="cc-muted cc-group-description">{description}</p>}
      <div className="cc-list">{children}</div>
    </section>
  );
}

export function SettingRow({ label, description, note, control, block, icon }: {
  readonly label: React.ReactNode;
  readonly description?: React.ReactNode;
  /** A warning or error line shown under the description. */
  readonly note?: { readonly tone: "warning" | "error"; readonly text: string } | null;
  readonly control?: React.ReactNode;
  /** Stack the control under the text, for wide controls. */
  readonly block?: boolean;
  readonly icon?: React.ReactNode;
}) {
  return (
    <div className={`cc-row ${block ? "cc-row-block" : ""}`}>
      {icon && <span className="cc-row-icon">{icon}</span>}
      <div className="cc-row-text">
        <strong>{label}</strong>
        {description && <small>{description}</small>}
        {note && <small className={`cc-row-note is-${note.tone}`}>{note.text}</small>}
      </div>
      {control && <div className="cc-row-control">{control}</div>}
    </div>
  );
}

export function Switch({ checked, label, disabled, onChange }: {
  readonly checked: boolean;
  readonly label: string;
  readonly disabled?: boolean;
  readonly onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      className="cc-switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    />
  );
}

export type ChoiceOption<T extends string | number> = {
  readonly value: T;
  readonly label: string;
};

/** A dropdown option can also carry a picture and a second line. */
export type SelectOption<T extends string | number> = ChoiceOption<T> & {
  readonly detail?: string;
  readonly picture?: React.ReactNode;
};

export function Segmented<T extends string | number>({ label, options, value, disabled, small, onChange }: {
  readonly label: string;
  readonly options: readonly ChoiceOption<T>[];
  readonly value: T;
  readonly disabled?: boolean;
  readonly small?: boolean;
  readonly onChange: (next: T) => void;
}) {
  return (
    <div className={`cc-segmented ${small ? "cc-segmented-small" : ""}`} role="radiogroup" aria-label={label}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={active}
            className={active ? "active" : ""}
            disabled={disabled}
            onClick={() => {
              if (!active) onChange(option.value);
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * A styled single-choice dropdown: a trigger showing the current option and a
 * top-layer in-tree `popover="manual"` listbox that escapes `.cc-list`
 * overflow clipping and remains interactive inside native `<dialog>` modals.
 * Arrow keys move, Enter or Space picks, Escape and an outside click close.
 */
export function Select<T extends string | number>({ label, options, value, disabled, placeholder, icon, onChange }: {
  readonly label: string;
  readonly options: readonly SelectOption<T>[];
  readonly value: T | null;
  readonly disabled?: boolean;
  readonly placeholder?: string;
  readonly icon?: React.ReactNode;
  readonly onChange: (next: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const listId = useId();
  const selectedIndex = options.findIndex((option) => option.value === value);
  const current = selectedIndex >= 0 ? options[selectedIndex] : null;
  const shownText = current?.label ?? placeholder ?? "";

  useAnchoredPopover({
    open,
    onClose: () => setOpen(false),
    triggerRef,
    popoverRef: listRef,
    placement: "bottom-end",
    matchTriggerWidth: true,
    offset: 4,
    returnFocusOnEscape: true,
  });

  // Long lists open at the current value and follow the arrow keys.
  useEffect(() => {
    if (open) listRef.current?.children[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  function openList() {
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  }

  function choose(index: number) {
    const option = options[index];
    setOpen(false);
    triggerRef.current?.focus();
    if (option && option.value !== value) onChange(option.value);
  }

  function handleKeyDown(event: React.KeyboardEvent) {
    if (!open) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openList();
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => Math.min(options.length - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(0, index - 1));
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      choose(activeIndex);
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div className="cc-select">
      <button
        ref={triggerRef}
        type="button"
        className="cc-select-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={shownText ? `${label}: ${shownText}` : label}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={handleKeyDown}
      >
        {icon && <span className="cc-select-icon" aria-hidden="true">{icon}</span>}
        <span className={current ? "cc-select-value" : "cc-select-value cc-select-placeholder"}>{shownText}</span>
        <IconChevronDown aria-hidden="true" />
      </button>
      <ul
        ref={listRef}
        id={listId}
        popover="manual"
        className="cc-select-list cc-popover"
        role="listbox"
        aria-label={label}
        aria-activedescendant={open ? `${listId}-${activeIndex}` : undefined}
      >
        {open && options.map((option, index) => {
          const selected = option.value === value;
          return (
            <li
              key={String(option.value)}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={selected}
              className={`cc-select-option ${index === activeIndex ? "is-active" : ""}`}
              onPointerEnter={() => setActiveIndex(index)}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => choose(index)}
            >
              {option.picture}
              <span className="cc-select-option-label">
                {option.label}
                {option.detail && <small>{option.detail}</small>}
              </span>
              {selected && <IconCheck aria-hidden="true" />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Shared search input with a clear (`×`) button when non-empty. */
export function SearchInput({
  value,
  placeholder,
  ariaLabel,
  disabled,
  className = "",
  onChange,
}: {
  readonly value: string;
  readonly placeholder: string;
  readonly ariaLabel: string;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly onChange: (next: string) => void;
}) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <label className={`cc-search ${className}`.trim()}>
      <IconSearch aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
      {value.length > 0 && !disabled && (
        <button
          type="button"
          className="cc-search-clear"
          aria-label={t("common.clearSearch")}
          title={t("common.clearSearch")}
          onClick={() => {
            onChange("");
            inputRef.current?.focus();
          }}
        >
          <IconX size={13} aria-hidden="true" />
        </button>
      )}
    </label>
  );
}

export type NoticeTone = "info" | "success" | "warning" | "error";

const noticeIcons: Readonly<Record<NoticeTone, React.ReactNode>> = {
  info: <IconInfoCircle />,
  success: <IconCircleCheck />,
  warning: <IconAlertTriangle />,
  error: <IconAlertCircle />,
};

/**
 * A condition that lasts and that the page has to say, with the one thing to do
 * about it. The outcome of an action is a toast instead (`shell/toasts.ts`),
 * except in a dialog, where an error sits here right above the buttons.
 */
export function PageNotice({ tone, title, icon, children, action, onDismiss }: {
  readonly tone: NoticeTone;
  readonly title?: React.ReactNode;
  readonly icon?: React.ReactNode;
  readonly children?: React.ReactNode;
  readonly action?: React.ReactNode;
  readonly onDismiss?: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className={`cc-notice is-${tone}`} role={tone === "error" ? "alert" : "status"}>
      <span className="cc-notice-icon" aria-hidden="true">{icon ?? noticeIcons[tone]}</span>
      <div className="cc-notice-copy">
        {title && <strong>{title}</strong>}
        {children}
      </div>
      {action && <div className="cc-notice-action">{action}</div>}
      {onDismiss && (
        <button type="button" className="cc-notice-close" onClick={onDismiss} aria-label={t("common.close")}>
          <IconX aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/** Stands where the content would be when it could not be loaded at all. */
export function LoadFailed({ title, message, busy, onRetry }: {
  readonly title?: string;
  readonly message?: string | null;
  readonly busy?: boolean;
  readonly onRetry?: () => void;
}) {
  const { t } = useI18n();
  return (
    <IllustratedEmpty
      art="empty-offline"
      title={title ?? t("cc.loadFailed")}
      body={message}
      actions={onRetry && (
        <Button variant="secondary" size="compact" icon={<IconRefresh />} disabled={busy} onClick={onRetry}>
          {t("common.retry")}
        </Button>
      )}
    />
  );
}

/** An empty state with an illustration, used where a list has nothing yet. */
export function IllustratedEmpty({ art, title, body, actions }: {
  readonly art: PageIllustration;
  readonly title: React.ReactNode;
  readonly body?: React.ReactNode;
  readonly actions?: React.ReactNode;
}) {
  return (
    <div className="cc-illustrated-empty">
      <span className="cc-illustrated-empty-art" aria-hidden="true">
        <img src={illustrationUrl(art)} alt="" draggable={false} />
      </span>
      <strong>{title}</strong>
      {body && <p>{body}</p>}
      {actions && <div className="cc-actions">{actions}</div>}
    </div>
  );
}

/** Short option lists read best as a segmented control; longer ones get a dropdown. */
const segmentedOptionLimit = 5;

/** A numeric or short-list choice: segmented for short lists, a dropdown for longer ones. */
export function ChoiceControl<T extends string | number>({
  label,
  options,
  value,
  disabled,
  onChange,
}: {
  readonly label: string;
  readonly options: readonly ChoiceOption<T>[];
  readonly value: T;
  readonly disabled?: boolean;
  readonly onChange: (value: T) => void;
}) {
  if (options.length <= segmentedOptionLimit) {
    return <Segmented label={label} options={options} value={value} disabled={disabled} onChange={onChange} small />;
  }
  return <Select label={label} options={options} value={value} disabled={disabled} onChange={onChange} />;
}

/**
 * A 0-1 slider that commits when the drag ends. Keyboard steps wait for a
 * pause, since saving disables the control and would drop focus after the
 * first arrow press.
 */
export function RangeControl({
  label,
  value,
  disabled,
  onCommit,
}: {
  readonly label: string;
  readonly value: number;
  readonly disabled?: boolean;
  readonly onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(value);
  const pointerDown = useRef(false);
  const keyboardTimer = useRef<number | undefined>(undefined);
  const savedValue = useRef(value);

  // Re-sync once a save finishes so a failed save never leaves the slider showing an unused value.
  useEffect(() => {
    savedValue.current = value;
    if (!disabled) setDraft(value);
  }, [value, disabled]);

  useEffect(() => () => window.clearTimeout(keyboardTimer.current), []);

  function commit(next: number) {
    window.clearTimeout(keyboardTimer.current);
    if (next !== savedValue.current) onCommit(next);
  }

  function commitSoon(next: number) {
    window.clearTimeout(keyboardTimer.current);
    keyboardTimer.current = window.setTimeout(() => commit(next), 400);
  }

  return (
    <span className="cc-range">
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={draft}
        disabled={disabled}
        aria-label={label}
        style={{ "--cc-range-fill": `${Math.round(draft * 100)}%` } as React.CSSProperties}
        onPointerDown={() => {
          pointerDown.current = true;
        }}
        onPointerUp={(event) => {
          pointerDown.current = false;
          commit(Number(event.currentTarget.value));
        }}
        onPointerCancel={() => {
          pointerDown.current = false;
          setDraft(savedValue.current);
        }}
        onBlur={() => {
          pointerDown.current = false;
        }}
        onChange={(event) => {
          const next = Number(event.target.value);
          setDraft(next);
          if (!pointerDown.current) commitSoon(next);
        }}
      />
      <span className="cc-range-value">{Math.round(draft * 100)}%</span>
    </span>
  );
}
