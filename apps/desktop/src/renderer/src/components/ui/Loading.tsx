import React from "react";
import { IconPawFilled } from "@tabler/icons-react";
import "./loading.css";

/**
 * The one loading look of the Control Center: paw prints that light up one
 * after another, as if a pet walks across the page. Skeletons keep the shape
 * of what is coming and hold a paw where its picture goes; `PawTrail` covers
 * places with no shape to hold. Both stay invisible for the first moment, so a
 * fast load never flashes.
 */

/** A paw where a picture will appear. */
export function PawMark() {
  return <IconPawFilled className="cc-paw-mark" aria-hidden="true" />;
}

const trailSteps = [0, 1, 2, 3, 4];

/** A row of paw prints walking to the right, with an optional line of text. */
export function PawTrail({ label }: { readonly label?: string }) {
  return (
    <div className="cc-paw-trail" role="status" aria-busy="true">
      <span className="cc-paw-trail-steps" aria-hidden="true">
        {trailSteps.map((step) => <IconPawFilled key={step} />)}
      </span>
      {label && <span>{label}</span>}
    </div>
  );
}

/** Two bars standing in for a name and a line of text. */
export function SkeletonText() {
  return (
    <span className="cc-skeleton-text">
      <span className="cc-skeleton cc-skeleton-title" />
      <span className="cc-skeleton cc-skeleton-line" />
    </span>
  );
}

/** Repeats one placeholder inside the grid or list the real items will use. */
export function SkeletonGroup({ count, className = "", label, children }: {
  readonly count: number;
  readonly className?: string;
  readonly label?: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className={`cc-loading ${className}`.trim()} role="status" aria-busy="true" aria-label={label}>
      {Array.from({ length: count }, (_, index) => (
        <React.Fragment key={index}>{children}</React.Fragment>
      ))}
    </div>
  );
}

/** Pet cards, for the My pets and Get pets grids. */
export function PetCardSkeletons({ count, className, label }: {
  readonly count: number;
  readonly className: string;
  readonly label?: string;
}) {
  return (
    <SkeletonGroup count={count} className={className} label={label}>
      <div className="cc-card cc-loading-card" aria-hidden="true">
        <span className="cc-card-open">
          <span className="cc-card-art"><PawMark /></span>
          <SkeletonText />
        </span>
        <span className="cc-card-foot">
          <span className="cc-skeleton cc-skeleton-line" />
          <span className="cc-spacer" />
          <span className="cc-skeleton cc-skeleton-pill" />
        </span>
      </div>
    </SkeletonGroup>
  );
}

/** Settings-style rows; place inside a `cc-list` or `SettingsGroup`. */
export function RowSkeletons({ count, label }: { readonly count: number; readonly label?: string }) {
  return (
    <SkeletonGroup count={count} label={label}>
      <div className="cc-row" aria-hidden="true">
        <span className="cc-row-icon"><PawMark /></span>
        <span className="cc-row-text"><SkeletonText /></span>
        <span className="cc-skeleton cc-skeleton-pill" />
      </div>
    </SkeletonGroup>
  );
}

/** Plain picture tiles, sized by the grid they stand in. */
export function TileSkeletons({ count, className, label }: {
  readonly count: number;
  readonly className: string;
  readonly label?: string;
}) {
  return (
    <SkeletonGroup count={count} className={className} label={label}>
      <div className="cc-loading-tile" aria-hidden="true"><PawMark /></div>
    </SkeletonGroup>
  );
}
