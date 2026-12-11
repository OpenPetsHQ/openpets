import { IconX } from "@tabler/icons-react";

import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";

export type TeamLeaveModalProps = {
  readonly isOpen: boolean;
  readonly organizationName: string;
  readonly teamPetsCount: number;
  readonly teamPluginsCount: number;
  readonly leaving: boolean;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
};

/** Confirms leaving the organization and says exactly what is removed and what stays. */
export function TeamLeaveModal({
  isOpen,
  organizationName,
  teamPetsCount,
  teamPluginsCount,
  leaving,
  busy,
  onClose,
  onConfirm,
}: TeamLeaveModalProps) {
  const { t } = useI18n();

  return (
    <AccessibleDialog
      isOpen={isOpen}
      onClose={() => {
        if (!busy) onClose();
      }}
      titleId="team-leave-title"
      className="cc-dialog w-full max-w-md"
    >
      <div className="cc-dialog-head">
        <h2 id="team-leave-title">{t("cc.teams.leave.title", { name: organizationName })}</h2>
        <span className="cc-spacer" />
        <button type="button" className="cc-icon-button" aria-label={t("common.close")} disabled={busy} onClick={onClose}>
          <IconX />
        </button>
      </div>
      <ul className="cc-team-leave-list">
        <li>{t("cc.teams.leave.removed", { pets: teamPetsCount, plugins: teamPluginsCount })}</li>
        <li>{t("cc.teams.leave.kept")}</li>
        <li>{t("cc.teams.leave.rejoin")}</li>
      </ul>
      <div className="cc-actions">
        <span className="cc-spacer" />
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button variant="danger" disabled={busy} onClick={onConfirm}>
          {leaving ? t("cc.teams.leave.leaving") : t("cc.teams.leave.confirm")}
        </Button>
      </div>
    </AccessibleDialog>
  );
}
