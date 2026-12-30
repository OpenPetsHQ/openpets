import React, { useEffect, useState } from "react";
import {
  IconCheck,
  IconCopy,
  IconFolderOpen,
  IconPencil,
  IconPlus,
  IconSend,
  IconTool,
} from "@tabler/icons-react";

import { buildPluginAgentPrompt } from "../../../plugins/plugin-agent-prompt.js";
import { AgentPromptPreview, CompatibleAgents } from "../ai-setup/AgentPrompt.js";
import { Button } from "../components/ui/Button.js";
import { PawTrail } from "../components/ui/Loading.js";
import { useCopyFeedback } from "../hooks/useCopyFeedback.js";
import { useI18n } from "../i18n.js";
import { PageNotice, SettingsGroup } from "../shell/page-kit.js";
import type { PluginsPageApi } from "./PluginsPage.js";

type LoadedPrompt = {
  readonly text: string;
  readonly nodeAvailable: boolean;
};

const examples = [
  { icon: <IconPlus size={18} />, titleKey: "cc.plugins.build.new", bodyKey: "cc.plugins.build.newBody" },
  { icon: <IconPencil size={18} />, titleKey: "cc.plugins.build.change", bodyKey: "cc.plugins.build.changeBody" },
  { icon: <IconTool size={18} />, titleKey: "cc.plugins.build.fix", bodyKey: "cc.plugins.build.fixBody" },
  { icon: <IconSend size={18} />, titleKey: "cc.plugins.build.publish", bodyKey: "cc.plugins.build.publishBody" },
] as const;

/** One prompt that teaches the user's own coding agent everything about OpenPets plugins. */
export function PluginBuildTab({ api, busy, onLoadFolder }: {
  readonly api: Pick<PluginsPageApi, "getAiSetupPrompt">;
  readonly busy: boolean;
  readonly onLoadFolder: () => void;
}): React.ReactElement {
  const { t } = useI18n();
  const [prompt, setPrompt] = useState<LoadedPrompt | null>(null);
  const [error, setError] = useState("");
  const [clipboardFailed, setClipboardFailed] = useState(false);
  const feedback = useCopyFeedback(2400);

  useEffect(() => {
    let current = true;
    api.getAiSetupPrompt().then(
      ({ cli }) => {
        if (!current) return;
        setPrompt({ text: buildPluginAgentPrompt(cli.command), nodeAvailable: cli.nodeAvailable });
      },
      (err: unknown) => {
        if (current) setError(err instanceof Error ? err.message : String(err));
      },
    );
    return () => {
      current = false;
    };
  }, [api]);

  async function copyPrompt(text: string) {
    const copied = await feedback.copy(text);
    setClipboardFailed(!copied);
    console.info(`[ControlCenterPlugins] ${JSON.stringify({ event: "agent-prompt", copied })}`);
  }

  return (
    <div className="cc-bounded" role="tabpanel" aria-label={t("cc.plugins.tab.build")}>
      {error && <PageNotice tone="error">{error}</PageNotice>}
      {prompt && !prompt.nodeAvailable && (
        <PageNotice tone="warning">{t("cc.aiSetup.nodeMissing")}</PageNotice>
      )}
      {clipboardFailed && (
        <PageNotice tone="warning" onDismiss={() => setClipboardFailed(false)}>
          {t("cc.aiSetup.clipboardFallback")}
        </PageNotice>
      )}

      <SettingsGroup title={t("cc.plugins.build.title")} description={t("cc.plugins.build.body")}>
        <div className="ai-setup-composer">
          {prompt && <AgentPromptPreview prompt={prompt.text} />}
          {!prompt && !error && <PawTrail label={t("cc.aiSetup.cliChecking")} />}
          <div className="ai-setup-actions-buttons">
            <Button
              size="compact"
              icon={feedback.copied ? <IconCheck size={15} /> : <IconCopy size={15} />}
              disabled={!prompt}
              onClick={() => {
                if (prompt) void copyPrompt(prompt.text);
              }}
            >
              {t(feedback.copied ? "cc.aiSetup.copied" : "cc.aiSetup.copyPrompt")}
            </Button>
            <span className="cc-visually-hidden" role="status">
              {feedback.copied ? t("cc.aiSetup.copiedPrompt") : ""}
            </span>
          </div>
          <CompatibleAgents />
        </div>
      </SettingsGroup>

      <section className="cc-group">
        <div className="cc-group-head">
          <h2 className="cc-group-title">{t("cc.plugins.build.examples")}</h2>
        </div>
        <div className="ai-setup-capabilities-grid">
          {examples.map((example) => (
            <div key={example.titleKey} className="ai-setup-capability">
              <span className="ai-setup-capability-icon" aria-hidden="true">{example.icon}</span>
              <div>
                <strong>{t(example.titleKey)}</strong>
                <p>{t(example.bodyKey)}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="cc-plugin-build-folder">
        <span>{t("cc.plugins.build.folder")}</span>
        <button type="button" className="cc-link-button" disabled={busy} onClick={onLoadFolder}>
          <IconFolderOpen aria-hidden="true" />
          {t("cc.plugins.developer.load")}
        </button>
      </div>
    </div>
  );
}
