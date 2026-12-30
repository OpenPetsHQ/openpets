import { useState } from "react";
import { IconMessage } from "@tabler/icons-react";

import { useI18n } from "../i18n.js";
import { FeelingIcon } from "./manager-check-ins/FeelingIcon.js";
import { FEELING_CONFIGS } from "./manager-check-ins/manager-check-ins-state.js";
import { managerCheckInFeelingCodes, type ManagerCheckInFeelingCode } from "./teams-types.js";

const answers: Record<ManagerCheckInFeelingCode, { readonly labelKey: string; readonly noteKey: string }> = {
  good: { labelKey: "cc.teams.feeling.good", noteKey: "cc.teams.demo.note.good" },
  steady: { labelKey: "cc.teams.feeling.steady", noteKey: "cc.teams.demo.note.steady" },
  stretched: { labelKey: "cc.teams.feeling.stretched", noteKey: "cc.teams.demo.note.stretched" },
  struggling: { labelKey: "cc.teams.feeling.struggling", noteKey: "cc.teams.demo.note.struggling" },
  need_support: { labelKey: "cc.teams.feeling.need_support", noteKey: "cc.teams.demo.note.need_support" },
};

/**
 * One check-in seen from both sides: a teammate's pet asks at their desk, and the
 * answer shows on the lead's dashboard. It opens already answered so it explains
 * itself; picking another answer changes both sides. Sample data, nothing is sent.
 */
export function CheckInDemo() {
  const { t } = useI18n();
  const [feeling, setFeeling] = useState<ManagerCheckInFeelingCode>("need_support");
  const note = t(answers[feeling].noteKey);

  return (
    <section className="cc-teams-section">
      <div className="cc-teams-section-head">
        <h2>{t("cc.teams.demo.title")}</h2>
        <p>{t("cc.teams.demo.body")}</p>
      </div>

      <div className="cc-teams-demo">
        <img className="cc-teams-demo-scene" src="scenes/desk.webp" alt="" draggable={false} />

        <div className="cc-teams-desk">
          <h3 className="cc-stage-pill">{t("cc.teams.demo.desk")}</h3>
          <div className="cc-teams-ask" role="group" aria-labelledby="cc-teams-ask-title">
            <strong id="cc-teams-ask-title">{t("cc.teams.demo.question")}</strong>
            <div className="cc-teams-feelings">
              {managerCheckInFeelingCodes.map((code) => (
                <button
                  key={code}
                  type="button"
                  className={`cc-teams-feeling tone-${FEELING_CONFIGS[code].tone}`}
                  aria-pressed={feeling === code}
                  onClick={() => setFeeling(code)}
                >
                  <FeelingIcon code={code} size={24} />
                  <span>{t(answers[code].labelKey)}</span>
                </button>
              ))}
            </div>
            <p className="cc-teams-ask-note">{note}</p>
          </div>
          <span className="cc-teams-desk-pet" aria-hidden="true" />
        </div>

        <div className="cc-teams-dashboard">
          <h3 className="cc-stage-pill">{t("cc.teams.demo.dashboard")}</h3>
          <div className="cc-teams-window">
            <div className="cc-teams-window-bar" aria-hidden="true">
              <i /><i /><i />
              <span>OpenPets Teams</span>
            </div>
            <ul aria-label={t("cc.teams.tab.checkins")} aria-live="polite">
              <DashboardEntry key={feeling} name="Maya" time={t("cc.teams.demo.justNow")} feeling={feeling} note={note} isLive />
              <DashboardEntry name="Noah" time={t("teams.checkIn.relativeDate.today")} feeling="good" note={t("cc.teams.demo.note.noah")} />
            </ul>
          </div>
        </div>
      </div>

      <div className="cc-teams-demo-notes">
        <p>{t("cc.teams.demo.hint")}</p>
        <p>{t("cc.teams.demo.skips")}</p>
      </div>
    </section>
  );
}

function DashboardEntry({ name, time, feeling, note, isLive = false }: {
  readonly name: string;
  readonly time: string;
  readonly feeling: ManagerCheckInFeelingCode;
  readonly note: string;
  readonly isLive?: boolean;
}) {
  const { t } = useI18n();
  const { tone } = FEELING_CONFIGS[feeling];

  return (
    <li className={`cc-teams-entry tone-${tone} ${isLive ? "is-live" : ""}`}>
      <div className="cc-teams-entry-head">
        <span className="cc-teams-avatar" aria-hidden="true">{name.slice(0, 1)}</span>
        <div>
          <strong>{name}</strong>
          <small>{time}</small>
        </div>
        <span className={`cc-checkin-badge tone-${tone}`}>
          <FeelingIcon code={feeling} />
          <span>{t(answers[feeling].labelKey)}</span>
        </span>
      </div>
      <p>
        <IconMessage size={14} aria-hidden="true" />
        {note}
      </p>
    </li>
  );
}
