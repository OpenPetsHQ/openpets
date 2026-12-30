import React, { useEffect, useId, useState } from "react";
import { IconX } from "@tabler/icons-react";

import {
  CREATOR_KINDS,
  CREATOR_REQUEST_LIMITS,
  creatorRequestProblem,
  type CreatorKind,
  type CreatorRequest,
  type CreatorRequestProblem,
} from "../../../creators/creator-request-contract.js";
import type { SiteRequestFailure, SiteRequestResult } from "../../../shared/site-request.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice, Segmented } from "../shell/page-kit.js";

const kindLabelKeys: Record<CreatorKind, string> = {
  creator: "cc.creators.request.kind.creator",
  artist: "cc.creators.request.kind.artist",
  brand: "cc.creators.request.kind.brand",
  other: "cc.creators.request.kind.other",
};

const problemKeys: Record<CreatorRequestProblem, string> = {
  email: "cc.teams.request.error.email",
  link: "cc.creators.request.error.link",
  idea: "cc.creators.request.error.idea",
};

const failureKeys: Record<SiteRequestFailure, string> = {
  invalid: "cc.teams.request.error.unavailable",
  offline: "cc.teams.request.error.offline",
  unavailable: "cc.teams.request.error.unavailable",
};

/** Sends an idea for review without leaving the app. */
export function CreatorRequestDialog({ isOpen, kind, onKindChange, onClose, onSend }: {
  readonly isOpen: boolean;
  readonly kind: CreatorKind;
  readonly onKindChange: (kind: CreatorKind) => void;
  readonly onClose: () => void;
  readonly onSend: (request: CreatorRequest) => Promise<SiteRequestResult>;
}): React.ReactElement {
  const { t } = useI18n();
  const titleId = useId();
  const [idea, setIdea] = useState("");
  const [link, setLink] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // What was typed stays when the dialog is closed by accident; only a sent idea starts over.
  useEffect(() => {
    if (!isOpen) return;
    setSentTo(null);
    setError(null);
  }, [isOpen]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (sending) return;

    const request: CreatorRequest = {
      kind,
      email: email.trim(),
      name: name.trim(),
      link: link.trim(),
      idea: idea.trim(),
    };
    const problem = creatorRequestProblem(request);
    if (problem) {
      setError(t(problemKeys[problem]));
      return;
    }

    setSending(true);
    setError(null);
    try {
      const result = await onSend(request);
      if (result.ok) {
        setSentTo(request.email);
        setIdea("");
      } else {
        setError(t(failureKeys[result.reason]));
      }
    } catch (sendError) {
      console.error(`[ControlCenterCreators] ${JSON.stringify({ event: "request-failed", error: sendError instanceof Error ? sendError.message : String(sendError) })}`);
      setError(t("cc.teams.request.error.unavailable"));
    } finally {
      setSending(false);
    }
  }

  return (
    <AccessibleDialog
      isOpen={isOpen}
      onClose={onClose}
      titleId={titleId}
      isBusy={sending}
      className="cc-dialog cc-creators-request"
    >
      {sentTo ? (
        <div className="cc-creators-sent" role="status">
          <img src="creators/sent.webp" alt="" draggable={false} />
          <h2 id={titleId}>{t("cc.creators.request.sent")}</h2>
          <p>{t("cc.teams.request.sent.body", { email: sentTo })}</p>
          <Button onClick={onClose}>{t("cc.teams.request.sent.done")}</Button>
        </div>
      ) : (
        <>
          <div className="cc-dialog-head">
            <div className="cc-dialog-title-group">
              <h2 id={titleId}>{t("cc.creators.cta")}</h2>
              <p className="cc-dialog-subtitle">{t("cc.teams.request.body")}</p>
            </div>
            <button
              type="button"
              className="cc-icon-button"
              aria-label={t("common.close")}
              disabled={sending}
              onClick={onClose}
            >
              <IconX size={16} />
            </button>
          </div>

          <form className="cc-dialog-form cc-creators-form" noValidate onSubmit={(event) => void handleSubmit(event)}>
            <Segmented
              label={t("cc.creators.request.kind")}
              options={CREATOR_KINDS.map((choice) => ({ value: choice, label: t(kindLabelKeys[choice]) }))}
              value={kind}
              disabled={sending}
              onChange={onKindChange}
            />

            <label className="cc-dialog-field">
              <span>{t("cc.creators.request.idea")}</span>
              <textarea
                className="cc-input cc-textarea"
                rows={4}
                data-initial-focus
                maxLength={CREATOR_REQUEST_LIMITS.idea}
                value={idea}
                placeholder={t("cc.creators.request.ideaPlaceholder")}
                disabled={sending}
                onChange={(event) => setIdea(event.target.value)}
              />
            </label>

            <label className="cc-dialog-field">
              <span>{t("cc.creators.request.link")}</span>
              <input
                className="cc-input"
                type="text"
                inputMode="url"
                maxLength={CREATOR_REQUEST_LIMITS.link}
                value={link}
                placeholder="https://"
                disabled={sending}
                onChange={(event) => setLink(event.target.value)}
              />
            </label>

            <div className="cc-creators-form-pair">
              <label className="cc-dialog-field">
                <span>{t("cc.creators.request.name")}</span>
                <input
                  className="cc-input"
                  type="text"
                  autoComplete="name"
                  maxLength={CREATOR_REQUEST_LIMITS.name}
                  value={name}
                  disabled={sending}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <label className="cc-dialog-field">
                <span>{t("cc.creators.request.email")}</span>
                <input
                  className="cc-input"
                  type="email"
                  autoComplete="email"
                  maxLength={CREATOR_REQUEST_LIMITS.email}
                  value={email}
                  placeholder="you@example.com"
                  disabled={sending}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </label>
            </div>

            {error && <PageNotice tone="error">{error}</PageNotice>}

            <Button type="submit" fullWidth disabled={sending}>
              {sending ? t("cc.teams.request.sending") : t("cc.creators.cta")}
            </Button>
          </form>
        </>
      )}
    </AccessibleDialog>
  );
}
