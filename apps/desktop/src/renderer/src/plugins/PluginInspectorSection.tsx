import React from "react";
import { IconAlertTriangle, IconChevronRight } from "@tabler/icons-react";

import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import type { PluginInspectorState } from "./plugin-types.js";

function formatInspectorTime(timestamp: number): string {
  const date = new Date(timestamp);
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

/** Collapsible runtime Inspector section for installed plugins (schedules, logs, capabilities, errors). */
export function PluginInspectorSection({
  inspectorOpen,
  inspectorState,
  isBusy,
  onToggleOpen,
  onRefresh,
  onResetData,
}: {
  readonly inspectorOpen: boolean;
  readonly inspectorState: PluginInspectorState | null;
  readonly isBusy: boolean;
  readonly onToggleOpen: () => void;
  readonly onRefresh: () => void;
  readonly onResetData: () => void;
}): React.ReactElement {
  const { t } = useI18n();
  return (
    <section className="cc-plugin-section cc-plugin-inspector">
      <div className="cc-plugin-inspector-head">
        <button
          type="button"
          className="cc-plugin-inspector-toggle"
          aria-expanded={inspectorOpen}
          onClick={onToggleOpen}
        >
          <IconChevronRight
            className={`cc-plugin-inspector-chevron ${inspectorOpen ? "is-open" : ""}`}
            aria-hidden="true"
          />
          <h3>{t("cc.plugins.detail.inspector")}</h3>
        </button>
        <div className="cc-actions">
          <Button variant="secondary" size="compact" disabled={isBusy} onClick={onRefresh}>
            {t("cc.plugins.detail.inspectorRefresh")}
          </Button>
          <Button variant="secondary" size="compact" disabled={isBusy} onClick={onResetData}>
            {t("cc.plugins.detail.resetData")}
          </Button>
        </div>
      </div>
      {inspectorOpen && (
        <div className="cc-plugin-inspector-body">
          {inspectorState && (
            <p className="cc-plugin-inspector-summary">
              {t("cc.plugins.detail.inspectorSummary", {
                schedules: inspectorState.schedules.length,
                commands: inspectorState.commands.length,
                capabilities: inspectorState.assistantCapabilities?.length ?? 0,
                bubbles: inspectorState.activeBubbles,
                panels: inspectorState.activePanels ?? 0,
                listeners: inspectorState.eventSubscriptions,
              })}
            </p>
          )}
          {inspectorState?.assistantCapabilities && inspectorState.assistantCapabilities.length > 0 && (
            <div className="cc-plugin-inspector-capabilities">
              <span className="cc-plugin-inspector-capabilities-title">
                {t("cc.plugins.detail.inspectorCapabilities")}
              </span>
              <ul className="cc-plugin-inspector-capabilities-list">
                {inspectorState.assistantCapabilities.map((capability) => (
                  <li key={capability.id} className="cc-plugin-inspector-capability">
                    <code>{capability.id}</code>
                    <span>{capability.label ?? capability.description}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {inspectorState?.lastError && (
            <div className="cc-notice is-error">
              <IconAlertTriangle aria-hidden="true" />
              <span>
                <strong>{t("cc.plugins.detail.inspectorLastError")}: </strong>
                {inspectorState.lastError}
              </span>
            </div>
          )}
          <div className="cc-plugin-logs" role="log" aria-live="polite">
            {inspectorState && inspectorState.logs.length > 0 ? (
              inspectorState.logs.slice(-80).map((entry) => (
                <div key={entry.seq} className={`cc-plugin-log-line is-${entry.level}`}>
                  <span className="cc-plugin-log-time">{formatInspectorTime(entry.timestamp)}</span>
                  <span className="cc-plugin-log-level">{entry.level}</span>
                  <span className="cc-plugin-log-msg">{entry.message}</span>
                </div>
              ))
            ) : (
              <span className="cc-muted">{t("cc.plugins.detail.inspectorEmpty")}</span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
