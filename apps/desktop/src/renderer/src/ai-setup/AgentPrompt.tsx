import React, { useState } from "react";
import { IconChevronDown, IconChevronUp } from "@tabler/icons-react";

import { useI18n } from "../i18n";
import { IntegrationIcon } from "../integrations/IntegrationIcon.js";
import "./ai-setup-page.css";

type AgentBadge =
  | { readonly id: string; readonly label: string; readonly integrationId: string }
  | { readonly id: string; readonly label: string; readonly logoSrc: string };

const compatibleAgents: readonly AgentBadge[] = [
  { id: "claude", label: "Claude Code", integrationId: "claude" },
  { id: "codex", label: "Codex", logoSrc: "provider-logos/openai.svg" },
  { id: "opencode", label: "OpenCode", integrationId: "opencode" },
  { id: "devin", label: "Devin", integrationId: "devin" },
  { id: "zed", label: "Zed", integrationId: "zed" },
  { id: "pi", label: "Pi", integrationId: "pi" },
];

/** A prompt to paste into an agent: a short preview that opens to the full text. */
export function AgentPromptPreview({ prompt }: { readonly prompt: string }): React.ReactElement {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);

  return (
    <div className={`ai-setup-prompt-wrap ${expanded ? "is-expanded" : ""}`}>
      <pre className="ai-setup-prompt-code"><code>{prompt}</code></pre>
      <button
        type="button"
        className="cc-link-button ai-setup-expand-btn"
        aria-expanded={expanded}
        onClick={() => setExpanded((open) => !open)}
      >
        {expanded ? (
          <>
            <IconChevronUp size={14} aria-hidden="true" />
            <span>{t("cc.aiSetup.collapsePrompt")}</span>
          </>
        ) : (
          <>
            <IconChevronDown size={14} aria-hidden="true" />
            <span>{t("cc.aiSetup.expandPrompt")}</span>
          </>
        )}
      </button>
    </div>
  );
}

/** The coding agents a copied prompt is known to work in. */
export function CompatibleAgents(): React.ReactElement {
  const { t } = useI18n();

  return (
    <div className="ai-setup-agents-strip" aria-label={t("cc.aiSetup.worksWithLabel")}>
      <span className="ai-setup-agents-label">{t("cc.aiSetup.worksWithLabel")}:</span>
      {compatibleAgents.map((agent) => (
        <span key={agent.id} className="ai-setup-agent-item">
          <span className="ai-setup-agent-icon" aria-hidden="true">
            {"integrationId" in agent ? (
              <IntegrationIcon id={agent.integrationId} />
            ) : (
              <img src={agent.logoSrc} alt="" draggable="false" />
            )}
          </span>
          <span>{agent.label}</span>
        </span>
      ))}
      <span className="ai-setup-agent-more">{t("cc.aiSetup.worksWithMore")}</span>
    </div>
  );
}
