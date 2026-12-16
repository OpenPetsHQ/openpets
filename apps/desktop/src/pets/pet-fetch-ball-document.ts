import { buildHtmlDocument, escapeHtml } from "../shared/html-document.js";

/**
 * Pure HTML/CSS document generator for the fetch ball interactive window.
 * Renders a glossy 62x62 ball (asset URL); pointer events are wired in src/preload/pet-fetch-ball-preload.ts.
 */
function normalizeBallDimension(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 62;
  return Math.max(1, Math.round(value));
}

export function createFetchBallDocument(options: { imageUrl: string; label: string; width?: number; height?: number }): string {
  const imageUrl = escapeHtml(options.imageUrl);
  const label = escapeHtml(options.label);
  const width = normalizeBallDimension(options.width);
  const height = normalizeBallDimension(options.height);
  const csp = "default-src 'none'; img-src file: data: openpets-installed:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-src 'none'";

  const styles = `
    * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; }
    html, body {
      width: 100%;
      height: 100%;
      background: transparent;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: system-ui, -apple-system, sans-serif;
    }
    .ball-container {
      position: relative;
      width: ${width}px;
      height: ${height}px;
      cursor: grab;
      touch-action: none;
      transition: transform 0.1s cubic-bezier(0.175, 0.885, 0.32, 1.275);
    }
    .ball-container:active {
      cursor: grabbing;
      transform: scale(0.92);
    }
    .ball-image {
      width: 100%;
      height: 100%;
      object-fit: contain;
      pointer-events: none;
      display: block;
    }
    .hit-margin {
      position: absolute;
      inset: -12px;
      border-radius: 50%;
    }
  `;

  const body = `
  <div class="ball-container" id="ball" title="${label}">
    <div class="hit-margin"></div>
    <img class="ball-image" src="${imageUrl}" alt="${label}" />
  </div>`;

  return buildHtmlDocument({
    csp,
    lang: "en",
    title: options.label,
    styles,
    body,
  });
}
