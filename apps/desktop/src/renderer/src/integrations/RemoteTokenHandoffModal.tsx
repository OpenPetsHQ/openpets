import React from "react";
import { IconCheck, IconCircleCheck, IconCopy } from "@tabler/icons-react";

import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useCopyFeedback } from "../hooks/useCopyFeedback.js";
import { useI18n } from "../i18n";
import { PageNotice } from "../shell/page-kit.js";
import type { RemotePairingResult } from "./connections-types.js";
import "./connections.css";

export type RemoteTokenHandoffState = {
  result: RemotePairingResult;
  endpoint: string | null;
} | null;

/**
 * Displays a newly paired remote client credential and setup snippets with
 * leak-safe transient copy confirmation.
 */
export function RemoteTokenHandoffModal({
  handoff,
  onDismiss,
}: {
  readonly handoff: RemoteTokenHandoffState;
  readonly onDismiss: () => void;
}) {
  const { t } = useI18n();
  const tokenCopy = useCopyFeedback();
  const posixCopy = useCopyFeedback();
  const powerShellCopy = useCopyFeedback();
  const cliCheckCopy = useCopyFeedback();

  const result = handoff?.result;
  const endpoint = handoff?.endpoint;

  const posixSnippet = endpoint && result
    ? `export OPENPETS_REMOTE_ENDPOINT="${endpoint}"\nexport OPENPETS_REMOTE_CLIENT_ID="${result.clientId}"\nexport OPENPETS_REMOTE_TOKEN="${result.token}"`
    : "";

  const powerShellSnippet = endpoint && result
    ? `$env:OPENPETS_REMOTE_ENDPOINT="${endpoint}"\n$env:OPENPETS_REMOTE_CLIENT_ID="${result.clientId}"\n$env:OPENPETS_REMOTE_TOKEN="${result.token}"`
    : "";

  const cliCheckSnippet = "npx -y @open-pets/cli@latest status";

  function handleDone(): void {
    tokenCopy.reset();
    posixCopy.reset();
    powerShellCopy.reset();
    cliCheckCopy.reset();
    onDismiss();
  }

  return (
    <AccessibleDialog
      isOpen={Boolean(handoff)}
      onClose={handleDone}
      titleId="remote-token-title"
      descriptionId="remote-token-warning"
      closeOnBackdropClick={false}
      preventEscapeClose
      className="cc-dialog cc-token-handoff-dialog"
    >
      {result && (
        <>
          <div className="cc-dialog-head">
            <IconCircleCheck className="cc-token-success-icon" size={20} aria-hidden="true" />
            <h2 id="remote-token-title">{t("settings.remote.tokenModal.title")}</h2>
          </div>

          <div className="cc-token-handoff-body">
            <div id="remote-token-warning">
              <PageNotice tone="warning">{t("settings.remote.tokenModal.warning")}</PageNotice>
            </div>

            <div className="cc-token-block">
              <span className="cc-token-label">{t("settings.remote.tokenModal.clientIdLabel")}</span>
              <code className="cc-token-code">{result.clientId}</code>
            </div>

            <div className="cc-token-block">
              <div className="cc-token-row-head">
                <span className="cc-token-label">{t("settings.remote.tokenModal.tokenLabel")}</span>
                <Button
                  variant="secondary"
                  size="compact"
                  icon={tokenCopy.copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                  onClick={() => void tokenCopy.copy(result.token)}
                >
                  {tokenCopy.copied ? t("settings.remote.tokenModal.copied") : t("settings.remote.tokenModal.copyToken")}
                </Button>
              </div>
              <code className="cc-token-code is-secret">{result.token}</code>
            </div>

            <div className="cc-token-guidance">
              <span className="cc-token-label">{t("settings.remote.tokenModal.guidanceTitle")}</span>
              {endpoint ? (
                <div className="cc-token-snippets">
                  <div className="cc-token-block">
                    <div className="cc-token-row-head">
                      <span className="cc-token-label">{t("settings.remote.tokenModal.posixLabel")}</span>
                      <Button
                        variant="secondary"
                        size="compact"
                        icon={posixCopy.copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                        onClick={() => void posixCopy.copy(posixSnippet)}
                      >
                        {posixCopy.copied ? t("settings.remote.tokenModal.copied") : t("settings.remote.tokenModal.copyToken")}
                      </Button>
                    </div>
                    <pre className="cc-token-pre">{posixSnippet}</pre>
                  </div>

                  <div className="cc-token-block">
                    <div className="cc-token-row-head">
                      <span className="cc-token-label">{t("settings.remote.tokenModal.powerShellLabel")}</span>
                      <Button
                        variant="secondary"
                        size="compact"
                        icon={powerShellCopy.copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                        onClick={() => void powerShellCopy.copy(powerShellSnippet)}
                      >
                        {powerShellCopy.copied ? t("settings.remote.tokenModal.copied") : t("settings.remote.tokenModal.copyToken")}
                      </Button>
                    </div>
                    <pre className="cc-token-pre">{powerShellSnippet}</pre>
                  </div>

                  <div className="cc-token-block">
                    <div className="cc-token-row-head">
                      <span className="cc-token-label">{t("settings.remote.tokenModal.cliCheckLabel")}</span>
                      <Button
                        variant="secondary"
                        size="compact"
                        icon={cliCheckCopy.copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                        onClick={() => void cliCheckCopy.copy(cliCheckSnippet)}
                      >
                        {cliCheckCopy.copied ? t("settings.remote.tokenModal.copied") : t("settings.remote.tokenModal.copyToken")}
                      </Button>
                    </div>
                    <pre className="cc-token-pre">{cliCheckSnippet}</pre>
                    <small className="cc-muted">{t("settings.remote.tokenModal.cliCheckExplanation")}</small>
                  </div>
                </div>
              ) : (
                <PageNotice tone="warning">{t("settings.remote.tokenModal.noEndpointGuidance")}</PageNotice>
              )}
            </div>
          </div>

          <div className="cc-dialog-footer">
            <Button variant="primary" size="compact" onClick={handleDone}>
              {t("settings.remote.tokenModal.done")}
            </Button>
          </div>
        </>
      )}
    </AccessibleDialog>
  );
}
