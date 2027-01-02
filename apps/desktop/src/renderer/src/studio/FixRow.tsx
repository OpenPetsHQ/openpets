import React from "react";
import { IconChevronRight } from "@tabler/icons-react";

/** One way to change a pet: what it does, and what it costs. */
export function FixRow({ icon, title, hint, cost, isAdvised = false, disabled, onClick }: {
  readonly icon: React.ReactNode;
  readonly title: string;
  readonly hint: string;
  readonly cost?: React.ReactNode;
  /** Studio found something wrong that this puts right; the hint says what. */
  readonly isAdvised?: boolean;
  readonly disabled: boolean;
  readonly onClick: () => void;
}) {
  return (
    <button type="button" className={`cc-fix-row ${isAdvised ? "is-advised" : ""}`} disabled={disabled} onClick={onClick}>
      <span className="cc-fix-row-icon">{icon}</span>
      <span className="cc-fix-row-text">
        <strong>{title}</strong>
        <span>{hint}</span>
      </span>
      {cost && <span className="cc-fix-row-cost">{cost}</span>}
      <IconChevronRight className="cc-fix-row-open" aria-hidden="true" />
    </button>
  );
}
