import React, { useId, useState } from "react";
import { IconGift } from "@tabler/icons-react";

import { readInviteCode } from "../../../studio/earn-contract.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice } from "../shell/page-kit.js";
import type { EarnState } from "./use-earn.js";

/** Beside the packs, for a new account: the extra credits a friend's invite brings with the first one. */
export function FriendInvite({ state }: { readonly state: EarnState }) {
  const { t } = useI18n();
  const invite = state.earn?.invite;

  if (invite?.invitedBy === "waiting") {
    return (
      <PageNotice tone="info" icon={<IconGift aria-hidden="true" />}>
        {t("cc.credits.earn.join.waiting", { count: invite.credits })}
      </PageNotice>
    );
  }
  if (invite?.canJoin) {
    return <InviteField state={state} credits={invite.credits} />;
  }
  return null;
}

function InviteField({ state, credits }: { readonly state: EarnState; readonly credits: number }) {
  const { t } = useI18n();
  const fieldId = useId();
  const errorId = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function add(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    const code = readInviteCode(text);
    setError(code ? await state.join(code) : t("cc.credits.earn.join.invalid"));
  }

  return (
    <form className="cc-friend-invite" onSubmit={(event) => void add(event)}>
      <label htmlFor={fieldId}>
        <strong>{t("cc.credits.earn.join.question")}</strong>
        <span>{t("cc.credits.earn.join.body", { count: credits })}</span>
      </label>
      <div className="cc-copy-field">
        <input
          id={fieldId}
          className="cc-input"
          value={text}
          placeholder={t("cc.credits.earn.join.placeholder")}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error !== null}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => {
            setText(event.target.value);
            setError(null);
          }}
        />
        <Button type="submit" variant="secondary" disabled={state.joining || text.trim() === ""}>
          {t("cc.credits.earn.join.action")}
        </Button>
      </div>
      {error && <p id={errorId} role="alert">{error}</p>}
    </form>
  );
}
