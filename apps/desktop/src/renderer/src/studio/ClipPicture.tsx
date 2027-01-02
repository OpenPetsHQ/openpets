import React, { useState } from "react";

import type { StudioClipTake } from "../../../studio/studio-clips-contract.js";
import { keepPixelsSharp } from "../components/pixel-art.js";

/**
 * One version of a clip: a still that plays when asked to. The still stays until
 * the moving picture is there, so nothing blinks in between.
 */
export function ClipPicture({ take, label, playing }: {
  readonly take: StudioClipTake;
  readonly label: string;
  readonly playing: boolean;
}) {
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const { previewUrl, posterUrl } = take;
  const isShowingPreview = playing && previewUrl !== null && loadedUrl === previewUrl;

  return (
    <span className="cc-clip-picture" role="img" aria-label={label}>
      {posterUrl && !isShowingPreview && (
        <img
          src={posterUrl}
          alt=""
          draggable={false}
          onLoad={(event) => keepPixelsSharp(event.currentTarget, event.currentTarget.naturalWidth)}
        />
      )}
      {playing && previewUrl && (
        <img
          key={previewUrl}
          src={previewUrl}
          alt=""
          hidden={!isShowingPreview}
          draggable={false}
          onLoad={(event) => {
            keepPixelsSharp(event.currentTarget, event.currentTarget.naturalWidth);
            setLoadedUrl(previewUrl);
          }}
        />
      )}
    </span>
  );
}
