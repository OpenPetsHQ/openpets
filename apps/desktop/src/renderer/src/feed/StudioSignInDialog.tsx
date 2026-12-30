import React, { useEffect, useId, useState } from "react";
import { IconBrandGoogle, IconKey, IconMail, IconX } from "@tabler/icons-react";

import type { StudioSessionSnapshot } from "../../../studio/studio-contract.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice } from "../shell/page-kit.js";
import { studioArtUrl } from "../studio/studio-art.js";

export interface StudioSignInDialogProps {
  readonly isOpen: boolean;
  readonly reasonMessage: string | null;
  readonly session: StudioSessionSnapshot | null;
  readonly externalError: string | null;
  readonly onClose: () => void;
  readonly onStartGoogle: () => Promise<{ readonly ok: boolean; readonly message?: string }>;
  readonly onStartEmail: (email: string) => Promise<{
    readonly ok: boolean;
    readonly challengeId?: string;
    readonly developmentCode?: string;
    readonly message?: string;
  }>;
  readonly onVerifyEmail: (challengeId: string, code: string) => Promise<{
    readonly ok: boolean;
    readonly message?: string;
  }>;
}

export function StudioSignInDialog({
  isOpen,
  reasonMessage,
  session,
  externalError,
  onClose,
  onStartGoogle,
  onStartEmail,
  onVerifyEmail,
}: StudioSignInDialogProps) {
  const { t } = useI18n();
  const titleId = useId();
  const descriptionId = useId();

  const [email, setEmail] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [devCodeHint, setDevCodeHint] = useState<string | null>(null);
  const [googlePending, setGooglePending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setChallengeId(null);
      setCode("");
      setDevCodeHint(null);
      setGooglePending(false);
      setBusy(false);
      setError(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (externalError) {
      setGooglePending(false);
      setError(externalError);
    }
  }, [externalError]);

  const encryptionUnavailable = session !== null && !session.encryptionAvailable;
  const googleAvailable = session?.providers.google ?? false;

  async function handleGoogleClick(): Promise<void> {
    if (busy || encryptionUnavailable) return;
    setBusy(true);
    setError(null);
    try {
      const result = await onStartGoogle();
      if (!result.ok) {
        setError(result.message ?? t("cc.feed.auth.errorGeneric"));
      } else {
        setGooglePending(true);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleEmailStart(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (busy || encryptionUnavailable) return;
    const trimmed = email.trim();
    if (!trimmed) {
      setError(t("cc.feed.auth.emailRequired"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await onStartEmail(trimmed);
      if (!result.ok || !result.challengeId) {
        setError(result.message ?? t("cc.feed.auth.errorGeneric"));
      } else {
        setChallengeId(result.challengeId);
        setDevCodeHint(result.developmentCode ?? null);
        setGooglePending(false);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleEmailVerify(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (busy || !challengeId) return;
    const trimmedCode = code.trim();
    if (!trimmedCode) {
      setError(t("cc.feed.auth.codeRequired"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await onVerifyEmail(challengeId, trimmedCode);
      if (!result.ok) {
        setError(result.message ?? t("cc.feed.auth.errorGeneric"));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <AccessibleDialog
      isOpen={isOpen}
      onClose={onClose}
      titleId={titleId}
      descriptionId={descriptionId}
      isBusy={busy}
      className="cc-dialog cc-signin-dialog"
    >
      <div className="cc-dialog-head">
        <div className="cc-signin-head-main">
          <img
            src={studioArtUrl("cat-wave.webp")}
            alt=""
            className="cc-signin-cameo"
            width={52}
            height={52}
            draggable={false}
          />
          <div className="cc-dialog-title-group">
            <h2 id={titleId}>{t("cc.feed.auth.title")}</h2>
            <p id={descriptionId} className="cc-dialog-subtitle">
              {reasonMessage || t("cc.feed.auth.subtitle")}
            </p>
          </div>
        </div>
        <button
          type="button"
          className="cc-icon-button"
          aria-label={t("cc.feed.close")}
          disabled={busy}
          onClick={onClose}
        >
          <IconX size={16} />
        </button>
      </div>

      <div className="cc-dialog-body">
        {encryptionUnavailable && (
          <PageNotice tone="warning">{t("cc.feed.auth.encryptionUnavailable")}</PageNotice>
        )}

        {googlePending && (
          <PageNotice tone="info">{t("cc.feed.auth.googlePending")}</PageNotice>
        )}

        {googleAvailable && (
          <>
            <Button
              variant="primary"
              fullWidth
              icon={<IconBrandGoogle size={16} />}
              disabled={busy || encryptionUnavailable}
              onClick={() => void handleGoogleClick()}
            >
              {t("cc.feed.auth.continueGoogle")}
            </Button>
            <div className="cc-dialog-divider">
              <span>{t("cc.feed.auth.orEmail")}</span>
            </div>
          </>
        )}

        {!challengeId ? (
          <form className="cc-dialog-form" onSubmit={(event) => void handleEmailStart(event)}>
            <label className="cc-dialog-field">
              <span>{t("cc.feed.auth.emailLabel")}</span>
              <input
                className="cc-input"
                type="email"
                autoComplete="email"
                data-initial-focus={googleAvailable ? undefined : true}
                value={email}
                placeholder="you@example.com"
                disabled={busy || encryptionUnavailable}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            {error && <PageNotice tone="error">{error}</PageNotice>}
            <Button
              type="submit"
              variant={googleAvailable ? "secondary" : "primary"}
              fullWidth
              icon={<IconMail size={15} />}
              disabled={busy || encryptionUnavailable || !email.trim()}
            >
              {busy ? t("cc.feed.auth.sendingCode") : t("cc.feed.auth.sendCode")}
            </Button>
          </form>
        ) : (
          <form className="cc-dialog-form" onSubmit={(event) => void handleEmailVerify(event)}>
            <p className="cc-dialog-subtitle">
              {t("cc.feed.auth.codeSentTo", { email })}
            </p>
            {devCodeHint && (
              <PageNotice tone="info">Dev code: {devCodeHint}</PageNotice>
            )}
            <label className="cc-dialog-field">
              <span>{t("cc.feed.auth.codeLabel")}</span>
              <input
                className="cc-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                value={code}
                placeholder="123456"
                disabled={busy}
                onChange={(event) => setCode(event.target.value)}
              />
            </label>
            {error && <PageNotice tone="error">{error}</PageNotice>}
            <div className="cc-dialog-footer">
              <Button
                type="button"
                variant="secondary"
                size="compact"
                disabled={busy}
                onClick={() => {
                  setChallengeId(null);
                  setCode("");
                  setError(null);
                }}
              >
                {t("cc.feed.auth.changeEmail")}
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="compact"
                icon={<IconKey size={15} />}
                disabled={busy || !code.trim()}
              >
                {busy ? t("cc.feed.auth.verifying") : t("cc.feed.auth.verify")}
              </Button>
            </div>
          </form>
        )}
      </div>
    </AccessibleDialog>
  );
}
