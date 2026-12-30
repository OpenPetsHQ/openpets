import React from "react";
import { IconChevronRight } from "@tabler/icons-react";
import "./link-tile.css";

/** Holds one or more tiles; two sit side by side when there is room. */
export function LinkTiles({ children }: { readonly children: React.ReactNode }) {
  return <div className="cc-link-tiles">{children}</div>;
}

/** A small illustrated way to another page. The whole tile is the button. */
export function LinkTile({ art, tone, title, body, action, onClick }: {
  /** Path of a transparent picture under `renderer/public`. */
  readonly art: string;
  readonly tone: "peach" | "sky" | "lilac" | "mint" | "rose";
  readonly title: string;
  readonly body: string;
  readonly action: string;
  readonly onClick: () => void;
}) {
  return (
    <button type="button" className="cc-link-tile" onClick={onClick}>
      <span className="cc-link-tile-art" data-pet-tone={tone}>
        <img src={art} alt="" loading="lazy" draggable={false} />
      </span>
      <span className="cc-link-tile-copy">
        <strong>{title}</strong>
        <span>{body}</span>
        <span className="cc-link-tile-action">
          {action}
          <IconChevronRight size={14} aria-hidden="true" />
        </span>
      </span>
    </button>
  );
}
