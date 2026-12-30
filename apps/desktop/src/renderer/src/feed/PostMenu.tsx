import React, { useRef, useState } from "react";
import { IconDots, IconFlag, IconTrash } from "@tabler/icons-react";

import { useAnchoredPopover } from "../hooks/useAnchoredPopover.js";
import { useI18n } from "../i18n.js";

/** The dots on a post: delete your own, or report someone else's. The caller asks for confirmation. */
export function PostMenu({ mine, onSelect }: {
  readonly mine: boolean;
  readonly onSelect: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const Icon = mine ? IconTrash : IconFlag;

  useAnchoredPopover({
    open,
    onClose: () => setOpen(false),
    triggerRef,
    popoverRef,
    placement: "bottom-end",
    offset: 6,
  });

  return (
    <div className="cc-post-menu-wrap">
      <button
        ref={triggerRef}
        type="button"
        className={`cc-feed-icon-btn ${open ? "is-open" : ""}`}
        aria-label={t("cc.feed.moreActions")}
        aria-expanded={open}
        title={t("cc.feed.moreActions")}
        onClick={() => setOpen((current) => !current)}
      >
        <IconDots size={16} />
      </button>

      <div ref={popoverRef} popover="manual" className="cc-popover cc-post-menu-popover">
        {open && (
          <div className="cc-popover-menu-list">
            <button
              type="button"
              className="cc-popover-menu-item is-danger"
              onClick={() => {
                setOpen(false);
                onSelect();
              }}
            >
              <Icon size={14} aria-hidden="true" />
              <span>{t(mine ? "cc.feed.deleteMoment" : "cc.feed.report")}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
