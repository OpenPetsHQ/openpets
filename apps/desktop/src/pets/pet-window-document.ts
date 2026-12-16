import { buildHtmlDocument, escapeHtml } from "../shared/html-document.js";

/** Shared envelope for the trusted pet document; callers own the style and body markup. */
export function createPetWindowDocument(options: {
  readonly language: string;
  readonly role: "default" | "agent";
  readonly displayName: string;
  readonly assetName: string;
  readonly reactionState: string;
  readonly dragRegion: "drag" | "no-drag";
  readonly flipped: boolean;
  readonly spriteVersion: 1 | 2;
  readonly paused: boolean;
  /** Motion clip timing multiplier; omitted for Classic documents. */
  readonly motionSpeed?: number;
  readonly title: string;
  readonly styles: string;
  readonly bodyHtml: string;
}): string {
  const htmlAttributes = [
    `data-pet-role="${options.role}"`,
    `data-pet-display-name="${escapeHtml(options.displayName)}"`,
    `data-pet-asset-name="${escapeHtml(options.assetName)}"`,
    `data-reaction-state="${escapeHtml(options.reactionState)}"`,
    'data-motion-state="idle"',
    `data-native-pet-drag="${options.dragRegion === "drag" ? "wayland" : "manual"}"`,
    `data-flip-x="${options.flipped}"`,
    `data-codex-sprite-version="${options.spriteVersion}"`,
    `data-paused="${options.paused}"`,
    ...(options.motionSpeed === undefined ? [] : [`data-motion-speed="${options.motionSpeed}"`]),
    'data-codex-gaze-index="neutral"',
  ].join(" ");

  return buildHtmlDocument({
    csp: "default-src 'none'; img-src file: data: blob:; media-src data: openpets-session-media:; connect-src openpets-session-media:; font-src file:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-src 'none'",
    lang: options.language,
    htmlAttributes,
    viewport: "width=device-width, initial-scale=1",
    title: options.title,
    styles: options.styles,
    body: options.bodyHtml,
  });
}
