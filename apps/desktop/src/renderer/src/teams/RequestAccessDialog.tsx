import React, { useEffect, useId, useState } from "react";
import { IconX } from "@tabler/icons-react";

import {
  isEmailAddress,
  TEAM_ACCESS_REQUEST_LIMITS,
  TEAM_HOSTING_CHOICES,
  TEAM_SIZES,
  type TeamAccessRequest,
  type TeamHostingChoice,
  type TeamSize,
} from "../../../teams/team-access-request-contract.js";
import type { SiteRequestFailure, SiteRequestResult } from "../../../shared/site-request.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice, Segmented } from "../shell/page-kit.js";
import { TeamPet } from "./TeamPet.js";

const failureKeys: Record<SiteRequestFailure, string> = {
  invalid: "cc.teams.request.error.invalid",
  offline: "cc.teams.request.error.offline",
  unavailable: "cc.teams.request.error.unavailable",
};

const hostingLabelKeys: Record<TeamHostingChoice, string> = {
  either: "cc.teams.request.hosting.either",
  cloud: "cc.teams.request.hosting.cloud",
  selfhost: "cc.teams.request.hosting.selfhost",
};

/** Asks for OpenPets Teams without leaving the app. */
export function RequestAccessDialog({ isOpen, onClose, onSend }: {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly onSend: (request: TeamAccessRequest) => Promise<SiteRequestResult>;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [teamSize, setTeamSize] = useState<TeamSize | null>(null);
  const [hosting, setHosting] = useState<TeamHostingChoice>("either");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // What was typed stays when the dialog is closed by accident; only a sent request starts over.
  useEffect(() => {
    if (!isOpen) return;
    setSentTo(null);
    setError(null);
  }, [isOpen]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (sending) return;

    const request: TeamAccessRequest = {
      email: email.trim(),
      company: company.trim(),
      teamSize,
      hosting,
      message: message.trim(),
    };
    if (!isEmailAddress(request.email)) {
      setError(t("cc.teams.request.error.email"));
      return;
    }
    if (!request.company) {
      setError(t("cc.teams.request.error.company"));
      return;
    }

    setSending(true);
    setError(null);
    try {
      const result = await onSend(request);
      if (result.ok) {
        setSentTo(request.email);
        setMessage("");
      } else {
        setError(t(failureKeys[result.reason]));
      }
    } catch (sendError) {
      console.error(`[ControlCenterTeams] ${JSON.stringify({ event: "access-request-failed", error: sendError instanceof Error ? sendError.message : String(sendError) })}`);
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
      className="cc-dialog cc-teams-request"
    >
      {sentTo ? (
        <div className="cc-teams-sent" role="status">
          <TeamPet pose="celebrate" />
          <h2 id={titleId}>{t("cc.teams.request.sent.title")}</h2>
          <p>{t("cc.teams.request.sent.body", { email: sentTo })}</p>
          <Button onClick={onClose}>{t("cc.teams.request.sent.done")}</Button>
        </div>
      ) : (
        <>
          <div className="cc-dialog-head">
            <div className="cc-dialog-title-group">
              <h2 id={titleId}>{t("cc.teams.request.title")}</h2>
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

          <form className="cc-dialog-form cc-teams-request-form" noValidate onSubmit={(event) => void handleSubmit(event)}>
            <label className="cc-dialog-field">
              <span>{t("cc.teams.request.email")}</span>
              <input
                className="cc-input"
                type="email"
                autoComplete="email"
                data-initial-focus
                maxLength={TEAM_ACCESS_REQUEST_LIMITS.email}
                value={email}
                placeholder="you@company.com"
                disabled={sending}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>

            <label className="cc-dialog-field">
              <span>{t("cc.teams.request.company")}</span>
              <input
                className="cc-input"
                type="text"
                autoComplete="organization"
                maxLength={TEAM_ACCESS_REQUEST_LIMITS.company}
                value={company}
                disabled={sending}
                onChange={(event) => setCompany(event.target.value)}
              />
            </label>

            <div className="cc-dialog-field">
              <span>{t("cc.teams.request.size")}</span>
              <Segmented<TeamSize | "">
                label={t("cc.teams.request.size")}
                options={TEAM_SIZES.map((size) => ({ value: size, label: size }))}
                value={teamSize ?? ""}
                disabled={sending}
                onChange={(next) => setTeamSize(next || null)}
              />
            </div>

            <div className="cc-dialog-field">
              <span>{t("cc.teams.request.hosting")}</span>
              <Segmented
                label={t("cc.teams.request.hosting")}
                options={TEAM_HOSTING_CHOICES.map((choice) => ({
                  value: choice,
                  label: t(hostingLabelKeys[choice]),
                }))}
                value={hosting}
                disabled={sending}
                onChange={setHosting}
              />
            </div>

            <label className="cc-dialog-field">
              <span>{t("cc.teams.request.message")}</span>
              <textarea
                className="cc-input cc-textarea"
                rows={3}
                maxLength={TEAM_ACCESS_REQUEST_LIMITS.message}
                value={message}
                disabled={sending}
                onChange={(event) => setMessage(event.target.value)}
              />
            </label>

            {error && <PageNotice tone="error">{error}</PageNotice>}

            <Button type="submit" fullWidth disabled={sending}>
              {sending ? t("cc.teams.request.sending") : t("cc.teams.request.send")}
            </Button>
          </form>
        </>
      )}
    </AccessibleDialog>
  );
}
