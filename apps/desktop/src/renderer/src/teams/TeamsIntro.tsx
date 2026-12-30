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
import { TeamsHero } from "./TeamsHero.js";
import type { TeamsApi } from "./teams-types.js";
import "./teams-intro.css";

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
 * to try, what they can make their own, and a request form. People who were invited find their way at the end.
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
      <TeamsHero onRequestAccess={openRequest} />

      <CheckInDemo />

      <section className="cc-teams-own">
        <article className="cc-teams-panel" data-pet-tone="mint">
          <img src="teams/mascot.webp" alt="" loading="lazy" draggable={false} />
          <h2>{t("cc.teams.mascot.title")}</h2>
          <p>{t("cc.teams.mascot.body")}</p>
        </article>
        <article className="cc-teams-panel" data-pet-tone="lilac">
          <img src="teams/plugins.webp" alt="" loading="lazy" draggable={false} />
          <h2>{t("cc.teams.plugins.title")}</h2>
          <p>{t("cc.teams.plugins.body")}</p>
        </article>
      </section>

      <ul className="cc-teams-promises">
        {promises.map((promise) => (
          <li key={promise.titleKey}>
            <span className="cc-panel-icon" aria-hidden="true">{promise.icon}</span>
            <strong>{t(promise.titleKey)}</strong>
            <p>{t(promise.bodyKey)}</p>
          </li>
        ))}
      </ul>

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
