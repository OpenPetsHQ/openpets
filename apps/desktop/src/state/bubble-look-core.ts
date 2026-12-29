/**
 * How a pet's speech bubbles look: style, accent and font. The global
 * preferences hold the default look; a companion may carry its own. The CSS for
 * each value lives in `assets/pet-bubble.css`.
 */

export const bubbleStyleOptions = ["classic", "comic", "paper", "jelly", "terminal"] as const;
export type BubbleStyle = typeof bubbleStyleOptions[number];

/** "default" keeps the style's own color; the rest are the plugin accent names. */
export const bubbleAccentOptions = ["default", "blue", "purple", "green", "amber", "red", "pink", "slate"] as const;
export type BubbleAccent = typeof bubbleAccentOptions[number];

/** "style" uses the font that belongs to the style; "plain" uses the app's own. */
export const bubbleFontOptions = ["style", "plain"] as const;
export type BubbleFont = typeof bubbleFontOptions[number];

export interface BubbleLook {
  readonly style: BubbleStyle;
  readonly accent: BubbleAccent;
  readonly font: BubbleFont;
}

export const defaultBubbleLook: BubbleLook = { style: "classic", accent: "default", font: "style" };

export function normalizeBubbleStyle(value: unknown): BubbleStyle {
  return bubbleStyleOptions.find((option) => option === value) ?? defaultBubbleLook.style;
}

export function normalizeBubbleAccent(value: unknown): BubbleAccent {
  return bubbleAccentOptions.find((option) => option === value) ?? defaultBubbleLook.accent;
}

export function normalizeBubbleFont(value: unknown): BubbleFont {
  return bubbleFontOptions.find((option) => option === value) ?? defaultBubbleLook.font;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads a saved per-pet look; anything that is not an object means "no own look". */
export function normalizeBubbleLook(value: unknown): BubbleLook | undefined {
  if (!isRecord(value)) return undefined;
  return {
    style: normalizeBubbleStyle(value.style),
    accent: normalizeBubbleAccent(value.accent),
    font: normalizeBubbleFont(value.font),
  };
}

/** Validates a partial look from an IPC caller, throwing on empty input, unknown fields or bad values. */
export function validateBubbleLookPatch(value: unknown): Partial<BubbleLook> {
  if (!isRecord(value) || Object.keys(value).length === 0) throw new Error("Invalid speech bubble look.");
  for (const key of Object.keys(value)) {
    if (key !== "style" && key !== "accent" && key !== "font") {
      throw new Error("Invalid speech bubble look field.");
    }
  }
  const look = normalizeBubbleLook(value);
  if (!look) throw new Error("Invalid speech bubble look.");
  if ("style" in value && value.style !== look.style) throw new Error("Invalid speech bubble style value.");
  if ("accent" in value && value.accent !== look.accent) throw new Error("Invalid speech bubble accent value.");
  if ("font" in value && value.font !== look.font) throw new Error("Invalid speech bubble font value.");
  return {
    ...("style" in value ? { style: look.style } : {}),
    ...("accent" in value ? { accent: look.accent } : {}),
    ...("font" in value ? { font: look.font } : {}),
  };
}

/** The default look stored as flat preferences. */
export interface BubbleLookPreferences {
  readonly bubbleStyle: BubbleStyle;
  readonly bubbleAccent: BubbleAccent;
  readonly bubbleFont: BubbleFont;
}

export function bubbleLookFromPreferences(preferences: BubbleLookPreferences): BubbleLook {
  return {
    style: preferences.bubbleStyle,
    accent: preferences.bubbleAccent,
    font: preferences.bubbleFont,
  };
}
