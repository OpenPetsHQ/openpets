import React from "react";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useCopyFeedback } from "../hooks/useCopyFeedback.js";
import { useI18n } from "../i18n";
import type { RemotePairingResult } from "./connections-types.js";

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
      preventEscapeClose={true}
      className="max-w-lg"
    >
      {result && (
        <>
          <div className="flex items-center gap-2 text-emerald-600">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <path d="m9 12 2 2 4-4" />
            </svg>
            <h3 id="remote-token-title" className="m-0 font-monoDisplay text-xl font-black text-navy">{t("settings.remote.tokenModal.title")}</h3>
          </div>
          <p id="remote-token-warning" className="text-xs font-semibold text-amber-800 bg-amber-50 p-3 rounded-xl border border-amber-200 m-0">
            {t("settings.remote.tokenModal.warning")}
          </p>

          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <span className="text-[10px] font-bold text-slatecopy uppercase tracking-wider">{t("settings.remote.tokenModal.clientIdLabel")}</span>
              <code className="bg-slate-100 p-2 rounded-xl text-xs font-mono text-navy select-all break-all border border-slate-200">
                {result.clientId}
              </code>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-slatecopy uppercase tracking-wider">{t("settings.remote.tokenModal.tokenLabel")}</span>
                <Button variant="secondary" size="compact" onClick={() => void tokenCopy.copy(result.token)}>
                  {tokenCopy.copied ? t("settings.remote.tokenModal.copied") : t("settings.remote.tokenModal.copyToken")}
                </Button>
              </div>
              <code className="bg-blue-50/70 p-3 rounded-xl text-xs font-mono text-brand select-all break-all border border-blue-200/80 font-bold">
                {result.token}
              </code>
            </div>

            <div className="flex flex-col gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-bold text-slatecopy uppercase tracking-wider">{t("settings.remote.tokenModal.guidanceTitle")}</span>
              {endpoint ? (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-slatecopy uppercase">{t("settings.remote.tokenModal.posixLabel")}</span>
                      <Button variant="secondary" size="compact" onClick={() => void posixCopy.copy(posixSnippet)}>
                        {posixCopy.copied ? t("settings.remote.tokenModal.copied") : t("settings.remote.tokenModal.copyToken")}
                      </Button>
                    </div>
                    <pre className="m-0 p-2 bg-white rounded border border-slate-200 text-[11px] font-mono text-navy overflow-x-auto leading-relaxed select-all">
{posixSnippet}
                    </pre>
                  </div>

                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-slatecopy uppercase">{t("settings.remote.tokenModal.powerShellLabel")}</span>
                      <Button variant="secondary" size="compact" onClick={() => void powerShellCopy.copy(powerShellSnippet)}>
                        {powerShellCopy.copied ? t("settings.remote.tokenModal.copied") : t("settings.remote.tokenModal.copyToken")}
                      </Button>
                    </div>
                    <pre className="m-0 p-2 bg-white rounded border border-slate-200 text-[11px] font-mono text-navy overflow-x-auto leading-relaxed select-all">
{powerShellSnippet}
                    </pre>
                  </div>

                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-slatecopy uppercase">{t("settings.remote.tokenModal.cliCheckLabel")}</span>
                      <Button variant="secondary" size="compact" onClick={() => void cliCheckCopy.copy(cliCheckSnippet)}>
                        {cliCheckCopy.copied ? t("settings.remote.tokenModal.copied") : t("settings.remote.tokenModal.copyToken")}
                      </Button>
                    </div>
                    <pre className="m-0 p-2 bg-white rounded border border-slate-200 text-[11px] font-mono text-navy overflow-x-auto leading-relaxed select-all">
{cliCheckSnippet}
                    </pre>
                    <small className="text-[11px] text-slatecopy mt-0.5">{t("settings.remote.tokenModal.cliCheckExplanation")}</small>
                  </div>
                </div>
              ) : (
                <p className="m-0 text-xs text-amber-800 bg-amber-50 p-2 rounded border border-amber-200 font-semibold">
                  {t("settings.remote.tokenModal.noEndpointGuidance")}
                </p>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-3 mt-2">
            <Button variant="primary" size="compact" onClick={handleDone}>
              {t("settings.remote.tokenModal.done")}
            </Button>
          </div>
        </>
      )}
    </AccessibleDialog>
  );
}
