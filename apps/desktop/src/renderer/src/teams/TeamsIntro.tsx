import { useState } from "react";
import {
  IconArrowUpRight,
  IconEyeOff,
  IconLink,
  IconMailOpened,
  IconRefresh,
  IconServer,
} from "@tabler/icons-react";

import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { CheckInDemo } from "./CheckInDemo.js";
import { RequestAccessDialog } from "./RequestAccessDialog.js";
import type { TeamsApi } from "./teams-types.js";
import "./teams-intro.css";

const nudges = [
  { art: "morning.webp", labelKey: "cc.teams.nudge.morning" },
  { art: "focus.webp", labelKey: "cc.teams.nudge.focus" },
  { art: "water.webp", labelKey: "cc.teams.nudge.water" },
  { art: "stretch.webp", labelKey: "cc.teams.nudge.stretch" },
  { art: "breathe.webp", labelKey: "cc.teams.nudge.breathe" },
] as const;

const promises = [
  {
    icon: <IconEyeOff size={18} />,
    titleKey: "cc.teams.promise.private.title",
    bodyKey: "cc.teams.promise.private.body",
  },
  {
    icon: <IconServer size={18} />,
    titleKey: "cc.teams.promise.hosting.title",
    bodyKey: "cc.teams.promise.hosting.body",
  },
  {
    icon: <IconLink size={18} />,
    titleKey: "cc.teams.promise.link.title",
    bodyKey: "cc.teams.promise.link.body",
  },
] as const;

/**
 * Teams for someone who is not in one: what it does for a workplace, a check-in
 * to try, and a request form. People who were invited find their way at the end.
 */
export function TeamsIntro({ api, checkingInvitation, onCheckInvitation }: {
  readonly api: Pick<TeamsApi, "requestTeamAccess" | "openOrganizationsPage">;
  readonly checkingInvitation: boolean;
  readonly onCheckInvitation: () => void;
}) {
  const { t } = useI18n();
  const [isRequesting, setIsRequesting] = useState(false);
  const openRequest = () => setIsRequesting(true);

  return (
    <div className="cc-teams-intro">
      <section className="cc-teams-hero" data-pet-tone="sky">
        <div className="cc-teams-hero-copy">
          <h1>{t("cc.teams.intro.title")}</h1>
          <p>{t("cc.teams.intro.body")}</p>
          <Button onClick={openRequest}>{t("cc.teams.request.cta")}</Button>
          <small>{t("cc.teams.intro.note")}</small>
        </div>
        <img src="teams/hero.webp" alt="" draggable={false} fetchPriority="high" />
      </section>

      <CheckInDemo />

      <section className="cc-teams-section">
        <div className="cc-teams-section-head">
          <h2>{t("cc.teams.nudges.title")}</h2>
          <p>{t("cc.teams.nudges.body")}</p>
        </div>
        <ul className="cc-teams-nudges">
          {nudges.map((nudge) => (
            <li key={nudge.art}>
              <img src={`teams/${nudge.art}`} alt="" loading="lazy" draggable={false} />
              <strong>{t(nudge.labelKey)}</strong>
            </li>
          ))}
        </ul>
      </section>

      <section className="cc-teams-company">
        <div className="cc-teams-mascot" data-pet-tone="mint">
          <img src="teams/mascot.webp" alt="" loading="lazy" draggable={false} />
          <div>
            <h2>{t("cc.teams.mascot.title")}</h2>
            <p>{t("cc.teams.mascot.body")}</p>
          </div>
        </div>
        <ul className="cc-teams-promises">
          {promises.map((promise) => (
            <li key={promise.titleKey}>
              <span className="cc-panel-icon" aria-hidden="true">{promise.icon}</span>
              <div>
                <strong>{t(promise.titleKey)}</strong>
                <p>{t(promise.bodyKey)}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="cc-teams-closing" data-pet-tone="sky">
        <div>
          <h2>{t("cc.teams.closing.title")}</h2>
          <p>{t("cc.teams.closing.body")}</p>
        </div>
        <div className="cc-teams-closing-actions">
          <Button onClick={openRequest}>{t("cc.teams.request.cta")}</Button>
          <Button
            variant="secondary"
            icon={<IconArrowUpRight size={15} />}
            iconPosition="right"
            onClick={() => void api.openOrganizationsPage()}
          >
            {t("cc.teams.closing.tour")}
          </Button>
        </div>
      </section>

      <section className="cc-teams-invited">
        <IconMailOpened size={20} aria-hidden="true" />
        <div>
          <strong>{t("cc.teams.join.title")}</strong>
          <p>{t("cc.teams.join.body")}</p>
        </div>
        <Button
          variant="secondary"
          size="compact"
          icon={<IconRefresh size={14} />}
          disabled={checkingInvitation}
          onClick={onCheckInvitation}
        >
          {t("cc.teams.join.check")}
        </Button>
      </section>

      <RequestAccessDialog
        isOpen={isRequesting}
        onClose={() => setIsRequesting(false)}
        onSend={(request) => api.requestTeamAccess(request)}
      />
    </div>
  );
}
