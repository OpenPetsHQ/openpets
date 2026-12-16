import React from "react";
import { IconCheck, IconChevronDown, IconCopy, IconDownload, IconTool, IconTrash } from "@tabler/icons-react";

import { Button } from "../../components/ui/Button.js";
import { IntegrationIcon } from "../IntegrationIcon.js";
import type {
  AgentSetupAction,
  AgentSetupCommandPaths,
  AgentSetupSnapshot,
  IntegrationStatusTone,
} from "../types.js";
import type { AgentAction, AgentsTranslate } from "./agent-status.js";

export type AgentDetailProps = {
  readonly snapshot: AgentSetupSnapshot;
  readonly isBusy: boolean;
  readonly confirmingAction: "remove" | "update" | null;
  readonly t: AgentsTranslate;
  readonly run: (label: string, action: AgentSetupAction) => void;
  readonly updatePath: (key: keyof AgentSetupCommandPaths, value: string) => void;
  readonly setConfirmingAction: (value: "remove" | "update" | null) => void;
};

export type AgentRowModel = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly status: string;
  readonly tone: IntegrationStatusTone;
  readonly primary: AgentAction | null;
  readonly details: React.ReactNode;
};

export function AgentRow({ agent, expanded, isBusy, t, onToggle, onRun }: {
  readonly agent: AgentRowModel;
  readonly expanded: boolean;
  readonly isBusy: boolean;
  readonly t: AgentsTranslate;
  readonly onToggle: () => void;
  readonly onRun: (action: AgentAction) => void;
}) {
  const detailsId = `agent-details-${agent.id}`;

  return (
    <div className={`cc-agent ${expanded ? "is-open" : ""}`}>
      <div className="cc-row cc-agent-row">
        <span className="cc-agent-logo" aria-hidden="true">
          <IntegrationIcon id={agent.id} />
        </span>
        <div className="cc-row-text">
          <strong>{agent.name}</strong>
          <small>{agent.description}</small>
        </div>
        <span className={`cc-status cc-status-${agent.tone}`}>{agent.status}</span>
        <div className="cc-agent-actions">
          {agent.primary && (
            <Button
              variant="primary"
              size="compact"
              icon={<IconDownload />}
              disabled={isBusy}
              onClick={() => {
                if (agent.primary) onRun(agent.primary);
              }}
            >
              {agent.primary.label}
            </Button>
          )}
          <button
            type="button"
            className="cc-agent-toggle"
            aria-expanded={expanded}
            aria-controls={detailsId}
            onClick={onToggle}
          >
            {t("cc.agents.details")}
            <IconChevronDown aria-hidden="true" />
          </button>
        </div>
      </div>
      {expanded && (
        <div className="cc-agent-details" id={detailsId}>
          {agent.details}
        </div>
      )}
    </div>
  );
}

export function StatusText({ details }: { readonly details: string }) {
  if (!details) return null;
  return <p className="cc-agent-status-text">{details}</p>;
}

export function Facts({ items }: { readonly items: ReadonlyArray<readonly [string, React.ReactNode]> }) {
  return (
    <dl className="cc-agent-facts">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function DetailSection({ title, description, children }: {
  readonly title: string;
  readonly description?: string;
  readonly children: React.ReactNode;
}) {
  return (
    <section className="cc-agent-section">
      <h3>{title}</h3>
      {description && <p className="cc-muted">{description}</p>}
      {children}
    </section>
  );
}

export function CodePreview({ title, children }: { readonly title: string; readonly children: React.ReactNode }) {
  return (
    <details className="cc-agent-preview">
      <summary>
        <IconChevronDown aria-hidden="true" />
        {title}
      </summary>
      <pre>{children}</pre>
    </details>
  );
}

export function ReplaceButton({ isBusy, t, onClick }: {
  readonly isBusy: boolean;
  readonly t: AgentsTranslate;
  readonly onClick: () => void;
}) {
  return (
    <Button variant="secondary" size="compact" icon={<IconTool />} disabled={isBusy} onClick={onClick}>
      {t("integrations.replaceMcp")}
    </Button>
  );
}

export function RemoveButton({ label, isBusy, onClick }: {
  readonly label: string;
  readonly isBusy: boolean;
  readonly onClick: () => void;
}) {
  return (
    <Button variant="danger" size="compact" icon={<IconTrash />} disabled={isBusy} onClick={onClick}>
      {label}
    </Button>
  );
}

export function CopyableSnippet({
  id,
  title,
  description,
  content,
  copiedId,
  onCopy,
  t,
}: {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly content: string;
  readonly copiedId: string | null;
  readonly onCopy: (id: string, text: string) => void;
  readonly t: AgentsTranslate;
}) {
  const copied = copiedId === id;
  return (
    <section className="cc-agent-section">
      <div className="cc-agent-snippet-head">
        <h3>{title}</h3>
        <Button
          variant="secondary"
          size="compact"
          icon={copied ? <IconCheck /> : <IconCopy />}
          onClick={() => onCopy(id, content)}
        >
          {copied ? t("integrations.mcp.copied") : t("integrations.mcp.copy")}
        </Button>
      </div>
      {description && <p className="cc-muted">{description}</p>}
      <pre className="cc-agent-code">{content}</pre>
    </section>
  );
}
