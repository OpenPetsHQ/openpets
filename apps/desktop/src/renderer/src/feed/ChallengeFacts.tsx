import React from "react";

import type { StudioChallengeDetail } from "../../../studio/studio-contract.js";
import { useI18n } from "../i18n.js";
import { formatDay } from "./time-left.js";

/** Beside the entries while a challenge is open or about to be: how to take part, and how far along it is. */
export function ChallengeFacts({ challenge, nowSeconds }: {
  readonly challenge: StudioChallengeDetail;
  readonly nowSeconds: number;
}) {
  const { t, locale } = useI18n();
  const { startsAt, endsAt, rules } = challenge;
  const hasStarted = nowSeconds >= startsAt;
  const elapsed = Math.min(1, Math.max(0, (nowSeconds - startsAt) / Math.max(1, endsAt - startsAt)));
  // The poster shows the description itself when there is no tagline.
  const description = challenge.tagline ? challenge.description : "";

  return (
    <aside className="cc-challenge-facts">
      {(rules.length > 0 || description) && (
        <section>
          <h3>{t("cc.feed.challenges.howItWorks")}</h3>
          {rules.length > 0
            ? <ol>{rules.map((rule) => <li key={rule}>{rule}</li>)}</ol>
            : <p>{description}</p>}
        </section>
      )}
      <section>
        <div className="cc-challenge-progress" aria-hidden="true">
          <span style={{ width: `${elapsed * 100}%` }} />
        </div>
        <dl>
          <div>
            <dt>{hasStarted ? t("cc.feed.challenges.started") : t("cc.feed.challenges.starts")}</dt>
            <dd>{formatDay(startsAt, locale)}</dd>
          </div>
          <div>
            <dt>{t("cc.feed.challenges.ends")}</dt>
            <dd>{formatDay(endsAt, locale)}</dd>
          </div>
        </dl>
      </section>
    </aside>
  );
}
