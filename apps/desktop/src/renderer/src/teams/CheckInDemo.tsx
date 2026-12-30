import { useState } from "react";

import { useI18n } from "../i18n.js";
import { FEELING_CONFIGS } from "./manager-check-ins/manager-check-ins-state.js";
import { TeamPet, type TeamPetPose } from "./TeamPet.js";
import { managerCheckInFeelingCodes, type ManagerCheckInFeelingCode } from "./teams-types.js";

interface DemoAnswer {
  readonly labelKey: string;
  readonly noteKey: string;
  readonly faceUrl: string;
  /** What the pet does when it hears this answer. */
  readonly reaction: TeamPetPose;
}

const answers: Record<ManagerCheckInFeelingCode, DemoAnswer> = {
  good: {
    labelKey: "cc.teams.feeling.good",
    noteKey: "cc.teams.demo.note.good",
    faceUrl: "teams/feeling-good.webp",
    reaction: "celebrate",
  },
  steady: {
    labelKey: "cc.teams.feeling.steady",
    noteKey: "cc.teams.demo.note.steady",
    faceUrl: "teams/feeling-steady.webp",
    reaction: "idle",
  },
  stretched: {
    labelKey: "cc.teams.feeling.stretched",
    noteKey: "cc.teams.demo.note.stretched",
    faceUrl: "teams/feeling-stretched.webp",
    reaction: "breathe",
  },
  struggling: {
    labelKey: "cc.teams.feeling.struggling",
    noteKey: "cc.teams.demo.note.struggling",
    faceUrl: "teams/feeling-struggling.webp",
    reaction: "comfort",
  },
  need_support: {
    labelKey: "cc.teams.feeling.need_support",
    noteKey: "cc.teams.demo.note.need_support",
    faceUrl: "teams/feeling-need-support.webp",
    reaction: "listen",
  },
};

/**
 * One check-in seen from both sides: a teammate's pet asks at their desk, and the
 * answer shows on the lead's dashboard. It opens already answered so it explains
 * itself; picking another answer changes both sides. Sample data, nothing is sent.
 */
export function CheckInDemo() {
  const { t } = useI18n();
  const [feeling, setFeeling] = useState<ManagerCheckInFeelingCode>("need_support");
  const answer = answers[feeling];
  const note = t(answer.noteKey);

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
          <div
            className={`cc-teams-ask tone-${FEELING_CONFIGS[feeling].tone}`}
            role="group"
            aria-labelledby="cc-teams-ask-title"
          >
            <strong id="cc-teams-ask-title">{t("cc.teams.demo.question")}</strong>
            <div className="cc-teams-feelings">
              {managerCheckInFeelingCodes.map((code) => {
                const label = t(answers[code].labelKey);
                return (
                  <button
                    key={code}
                    type="button"
                    className="cc-teams-feeling"
                    aria-label={label}
                    aria-pressed={feeling === code}
                    title={label}
                    onClick={() => setFeeling(code)}
                  >
                    <img src={answers[code].faceUrl} alt="" draggable={false} />
                  </button>
                );
              })}
            </div>
            <div className="cc-teams-answer">
              <b>{t(answer.labelKey)}</b>
              <p>{note}</p>
            </div>
          </div>
          <TeamPet pose={answer.reaction} className="cc-teams-desk-pet" />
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
              <DashboardEntry name="Aiko" time={t("teams.checkIn.relativeDate.today")} feeling="steady" note={t("cc.teams.demo.note.aiko")} />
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
  const { labelKey, faceUrl } = answers[feeling];

  return (
    <li className={`cc-teams-entry tone-${FEELING_CONFIGS[feeling].tone} ${isLive ? "is-live" : ""}`}>
      <img src={faceUrl} alt="" draggable={false} />
      <div>
        <div className="cc-teams-entry-head">
          <strong>{name}</strong>
          <small>{time}</small>
        </div>
        <b>{t(labelKey)}</b>
        <p>{note}</p>
      </div>
    </li>
  );
}
