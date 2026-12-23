import React from "react";
import { IconAlertTriangle, IconCircleCheck, IconInfoCircle } from "@tabler/icons-react";

import { Button } from "../components/ui/Button.js";
import type {
  PluginOverview,
  PluginOverviewAction,
  PluginOverviewBarItem,
  PluginOverviewBlock,
} from "./plugin-types.js";

export type PluginOverviewBlocksProps = {
  readonly overview: PluginOverview;
  readonly busy: boolean;
  readonly onOverviewAction: (actionId: string) => void;
  readonly onRunCommand: (commandId: string) => void;
};

/**
 * Host-rendered renderer for declarative plugin overview descriptors.
 * All visual tokens come from Control Center's page-kit theme; plugins never
 * inject raw HTML or arbitrary styles.
 */
export function PluginOverviewBlocks({
  overview,
  busy,
  onOverviewAction,
  onRunCommand,
}: PluginOverviewBlocksProps): React.ReactElement {
  function triggerAction(action: PluginOverviewAction): void {
    if (busy || action.disabled) return;
    if ("commandId" in action) {
      onRunCommand(action.commandId);
      return;
    }
    onOverviewAction(action.id);
  }

  return (
    <div className="cc-plugin-overview">
      {overview.summary && <p className="cc-plugin-overview-summary">{overview.summary}</p>}
      {overview.blocks.map((block, index) => (
        <OverviewBlockView
          key={`${block.type}-${index}`}
          block={block}
          busy={busy}
          onAction={triggerAction}
        />
      ))}
    </div>
  );
}

function OverviewBlockView({
  block,
  busy,
  onAction,
}: {
  readonly block: PluginOverviewBlock;
  readonly busy: boolean;
  readonly onAction: (action: PluginOverviewAction) => void;
}): React.ReactElement {
  switch (block.type) {
    case "notice":
      return <NoticeBlock block={block} busy={busy} onAction={onAction} />;
    case "actions":
      return <ActionsBlock block={block} busy={busy} onAction={onAction} />;
    case "metrics":
      return <MetricsBlock block={block} />;
    case "progress":
      return <ProgressBlock block={block} />;
    case "bars":
      return <BarsBlock block={block} />;
    case "list":
      return <ListBlock block={block} busy={busy} onAction={onAction} />;
  }
}

function NoticeBlock({
  block,
  busy,
  onAction,
}: {
  readonly block: Extract<PluginOverviewBlock, { readonly type: "notice" }>;
  readonly busy: boolean;
  readonly onAction: (action: PluginOverviewAction) => void;
}): React.ReactElement {
  const tone = block.tone ?? "info";
  const Icon = tone === "success"
    ? IconCircleCheck
    : tone === "warning" || tone === "danger"
      ? IconAlertTriangle
      : IconInfoCircle;

  return (
    <section className={`cc-ov-notice tone-${tone}`}>
      <div className="cc-ov-notice-main">
        <Icon className="cc-ov-notice-icon" aria-hidden="true" />
        <div className="cc-ov-notice-copy">
          {block.title && <strong>{block.title}</strong>}
          <p>{block.text}</p>
        </div>
      </div>
      {block.actions && block.actions.length > 0 && (
        <div className="cc-ov-action-row">
          {block.actions.map((action) => (
            <ActionButton key={actionKey(action)} action={action} busy={busy} onAction={onAction} />
          ))}
        </div>
      )}
    </section>
  );
}

function ActionsBlock({
  block,
  busy,
  onAction,
}: {
  readonly block: Extract<PluginOverviewBlock, { readonly type: "actions" }>;
  readonly busy: boolean;
  readonly onAction: (action: PluginOverviewAction) => void;
}): React.ReactElement {
  return (
    <section className="cc-ov-section">
      {block.title && <h3 className="cc-ov-title">{block.title}</h3>}
      <div className="cc-ov-action-row">
        {block.items.map((action) => (
          <ActionButton key={actionKey(action)} action={action} busy={busy} onAction={onAction} />
        ))}
      </div>
    </section>
  );
}

function MetricsBlock({
  block,
}: {
  readonly block: Extract<PluginOverviewBlock, { readonly type: "metrics" }>;
}): React.ReactElement {
  const count = Math.min(4, Math.max(1, block.items.length));
  return (
    <section className="cc-ov-section">
      {block.title && <h3 className="cc-ov-title">{block.title}</h3>}
      <div className={`cc-ov-metrics cols-${count}`}>
        {block.items.map((item, index) => (
          <div key={`${item.label}-${index}`} className={`cc-ov-metric tone-${item.tone ?? "neutral"}`}>
            <span className="cc-ov-metric-label">{item.label}</span>
            <strong className="cc-ov-metric-value">{item.value}</strong>
            {item.hint && <small className="cc-ov-metric-hint">{item.hint}</small>}
          </div>
        ))}
      </div>
    </section>
  );
}

function ProgressBlock({
  block,
}: {
  readonly block: Extract<PluginOverviewBlock, { readonly type: "progress" }>;
}): React.ReactElement {
  return (
    <section className="cc-ov-section">
      {block.title && <h3 className="cc-ov-title">{block.title}</h3>}
      <div className="cc-ov-card cc-ov-progress-list">
        {block.items.map((item, index) => {
          const ratio = item.max > 0 ? Math.max(0, Math.min(1, item.value / item.max)) : 0;
          const percent = Math.round(ratio * 100);
          const display = item.displayValue ?? `${percent}%`;
          const tone = item.tone ?? "accent";
          return (
            <div key={`${item.label}-${index}`} className="cc-ov-progress-item">
              <div className="cc-ov-progress-head">
                <span className="cc-ov-progress-label">{item.label}</span>
                <strong className="cc-ov-progress-value">{display}</strong>
              </div>
              <div
                className="cc-ov-progress-track"
                role="progressbar"
                aria-label={item.label}
                aria-valuemin={0}
                aria-valuemax={item.max}
                aria-valuenow={Math.min(item.max, item.value)}
                aria-valuetext={display}
              >
                <span className={`cc-ov-progress-fill bar-${tone}`} style={{ width: `${percent}%` }} />
              </div>
              {item.hint && <small className="cc-ov-progress-hint">{item.hint}</small>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function BarsBlock({
  block,
}: {
  readonly block: Extract<PluginOverviewBlock, { readonly type: "bars" }>;
}): React.ReactElement {
  const maxItemValue = block.items.reduce((max, item) => Math.max(max, item.value), 0);
  const scaleMax = Math.max(1, maxItemValue, block.goal ?? 0);
  const goalPercent = block.goal !== undefined ? Math.min(100, Math.round((block.goal / scaleMax) * 100)) : null;
  // Bar track inner fill starts 23px from bottom (16px label + 5px gap + 2px track padding) and spans 88px.
  const goalBottomPx = goalPercent !== null ? 23 + Math.round((goalPercent / 100) * 88) : null;

  return (
    <section className="cc-ov-section">
      {(block.title || block.subtitle) && (
        <div className="cc-ov-bars-head">
          {block.title && <h3 className="cc-ov-title">{block.title}</h3>}
          {block.subtitle && <span className="cc-ov-subtitle">{block.subtitle}</span>}
        </div>
      )}
      <div className="cc-ov-card cc-ov-bars-card">
        <div className="cc-ov-bars-scroll">
          <div className="cc-ov-bars-plot">
            {goalBottomPx !== null && (
              <div className="cc-ov-bars-goal" style={{ bottom: `${goalBottomPx}px` }} aria-hidden="true">
                <span>{block.unit ? `${block.goal} ${block.unit}` : String(block.goal)}</span>
              </div>
            )}
            <div
              className="cc-ov-bars-grid"
              style={{
                gridTemplateColumns: `repeat(${block.items.length}, minmax(${block.items.length > 10 ? "32px" : "0px"}, 1fr))`,
              }}
            >
              {block.items.map((item, index) => (
                <BarColumn key={`${item.label}-${index}`} item={item} scaleMax={scaleMax} unit={block.unit} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function BarColumn({
  item,
  scaleMax,
  unit,
}: {
  readonly item: PluginOverviewBarItem;
  readonly scaleMax: number;
  readonly unit?: string;
}): React.ReactElement {
  const heightPercent = item.value > 0 ? Math.max(6, Math.min(100, Math.round((item.value / scaleMax) * 100))) : 0;
  const display = item.displayValue ?? (unit ? `${item.value} ${unit}` : String(item.value));
  const tone = item.tone ?? "accent";

  return (
    <div className={`cc-ov-bar-col ${item.highlight ? "is-highlight" : ""}`} title={`${item.label}: ${display}`}>
      <span className="cc-ov-bar-value">{item.displayValue ?? (item.value > 0 ? String(item.value) : "")}</span>
      <div className="cc-ov-bar-track">
        {heightPercent > 0 && <span className={`cc-ov-bar-fill bar-${tone}`} style={{ height: `${heightPercent}%` }} />}
      </div>
      <span className="cc-ov-bar-label">{item.label}</span>
    </div>
  );
}

function ListBlock({
  block,
  busy,
  onAction,
}: {
  readonly block: Extract<PluginOverviewBlock, { readonly type: "list" }>;
  readonly busy: boolean;
  readonly onAction: (action: PluginOverviewAction) => void;
}): React.ReactElement {
  return (
    <section className="cc-ov-section">
      {block.title && <h3 className="cc-ov-title">{block.title}</h3>}
      {block.items.length === 0 ? (
        <div className="cc-ov-card cc-ov-empty">
          <span>{block.emptyText ?? "—"}</span>
        </div>
      ) : (
        <div className="cc-list cc-ov-list">
          {block.items.map((item, index) => (
            <div key={item.id ?? `${item.title}-${index}`} className="cc-row cc-ov-list-row">
              <div className="cc-row-text">
                <span className="cc-ov-list-title-row">
                  <strong>{item.title}</strong>
                  {item.badge && (
                    <span className={`cc-ov-pill tone-${item.tone ?? "neutral"}`}>{item.badge}</span>
                  )}
                </span>
                {item.detail && <small>{item.detail}</small>}
              </div>
              {item.actions && item.actions.length > 0 && (
                <div className="cc-ov-row-actions">
                  {item.actions.map((action) => (
                    <ActionButton key={actionKey(action)} action={action} busy={busy} onAction={onAction} />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function ActionButton({
  action,
  busy,
  onAction,
}: {
  readonly action: PluginOverviewAction;
  readonly busy: boolean;
  readonly onAction: (action: PluginOverviewAction) => void;
}): React.ReactElement {
  const variant = action.style === "primary"
    ? "primary"
    : action.style === "danger"
      ? "danger"
      : "secondary";

  return (
    <Button
      variant={variant}
      size="compact"
      disabled={busy || action.disabled === true}
      onClick={() => onAction(action)}
    >
      {action.label}
    </Button>
  );
}

function actionKey(action: PluginOverviewAction): string {
  return "commandId" in action ? `cmd:${action.commandId}:${action.label}` : `act:${action.id}:${action.label}`;
}
