import React from "react";
import { IconPawFilled } from "@tabler/icons-react";

export const pawScoreSteps = [1, 2, 3, 4, 5] as const;

/** A score out of five paws. Unrated pets show five empty paws. */
export function PawScore({ value, label }: {
  readonly value: number;
  /** Spoken score; leave out when the text beside the paws already says it. */
  readonly label?: string;
}) {
  const filledPercent = Math.min(100, Math.max(0, (value / pawScoreSteps.length) * 100));
  const paws = pawScoreSteps.map((step) => <IconPawFilled key={step} aria-hidden="true" />);

  return (
    <span
      className="cc-paw-score"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <span className="cc-paw-score-row">{paws}</span>
      {filledPercent > 0 && (
        <span className="cc-paw-score-row is-filled" style={{ width: `${filledPercent}%` }}>{paws}</span>
      )}
    </span>
  );
}
