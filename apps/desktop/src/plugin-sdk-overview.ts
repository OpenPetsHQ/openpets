/**
 * Pure validator and normalizer for declarative plugin overview descriptors
 * rendered natively in the Control Center (`ctx.ui.overview`).
 *
 * Dependency-free: no Electron, filesystem, or UI imports.
 */

export type PluginOverviewTone = "neutral" | "info" | "success" | "warning" | "danger";
export type PluginOverviewBarTone = "accent" | "blue" | "green" | "amber" | "pink" | "red" | "slate";
export type PluginOverviewActionStyle = "default" | "primary" | "danger";

export type PluginOverviewAction =
  | {
      readonly id: string;
      readonly label: string;
      readonly style?: PluginOverviewActionStyle;
      readonly disabled?: boolean;
    }
  | {
      readonly commandId: string;
      readonly label: string;
      readonly style?: PluginOverviewActionStyle;
      readonly disabled?: boolean;
    };

export type PluginOverviewMetricItem = {
  readonly label: string;
  readonly value: string;
  readonly hint?: string;
  readonly tone?: PluginOverviewTone;
};

export type PluginOverviewProgressItem = {
  readonly label: string;
  readonly value: number;
  readonly max: number;
  readonly displayValue?: string;
  readonly hint?: string;
  readonly tone?: PluginOverviewBarTone;
};

export type PluginOverviewBarItem = {
  readonly label: string;
  readonly value: number;
  readonly displayValue?: string;
  readonly tone?: PluginOverviewBarTone;
  readonly highlight?: boolean;
};

export type PluginOverviewListItem = {
  readonly id?: string;
  readonly title: string;
  readonly detail?: string;
  readonly badge?: string;
  readonly tone?: PluginOverviewTone;
  readonly actions?: readonly PluginOverviewAction[];
};

export type PluginOverviewBlock =
  | {
      readonly type: "notice";
      readonly tone?: PluginOverviewTone;
      readonly title?: string;
      readonly text: string;
      readonly actions?: readonly PluginOverviewAction[];
    }
  | {
      readonly type: "actions";
      readonly title?: string;
      readonly items: readonly PluginOverviewAction[];
    }
  | {
      readonly type: "metrics";
      readonly title?: string;
      readonly items: readonly PluginOverviewMetricItem[];
    }
  | {
      readonly type: "progress";
      readonly title?: string;
      readonly items: readonly PluginOverviewProgressItem[];
    }
  | {
      readonly type: "bars";
      readonly title?: string;
      readonly subtitle?: string;
      readonly unit?: string;
      readonly goal?: number;
      readonly items: readonly PluginOverviewBarItem[];
    }
  | {
      readonly type: "list";
      readonly title?: string;
      readonly emptyText?: string;
      readonly items: readonly PluginOverviewListItem[];
    };

export type PluginOverview = {
  readonly summary?: string;
  readonly updatedAt: number;
  readonly blocks: readonly PluginOverviewBlock[];
};

const overviewIdPattern = /^[A-Za-z0-9._:-]{1,64}$/;
const validTones = new Set<string>(["neutral", "info", "success", "warning", "danger"]);
const validBarTones = new Set<string>(["accent", "blue", "green", "amber", "pink", "red", "slate"]);
const validActionStyles = new Set<string>(["default", "primary", "danger"]);

export const pluginOverviewLimits = {
  maxBytes: 16 * 1024,
  maxBlocks: 12,
  maxNoticeActions: 3,
  maxActionsBlockItems: 6,
  maxMetricsItems: 4,
  maxProgressItems: 6,
  maxBarsItems: 14,
  maxListItems: 20,
  maxListItemActions: 3,
  maxSummaryChars: 160,
  maxTitleChars: 80,
  maxSectionTitleChars: 60,
  maxSubtitleChars: 100,
  maxNoticeTextChars: 240,
  maxActionLabelChars: 48,
  maxMetricLabelChars: 40,
  maxMetricValueChars: 40,
  maxMetricHintChars: 60,
  maxProgressLabelChars: 48,
  maxProgressDisplayChars: 40,
  maxProgressHintChars: 80,
  maxBarLabelChars: 16,
  maxBarDisplayChars: 24,
  maxUnitChars: 16,
  maxListTitleChars: 120,
  maxListDetailChars: 140,
  maxListBadgeChars: 32,
  maxEmptyTextChars: 120,
} as const;

export function isValidOverviewActionId(value: unknown): value is string {
  return typeof value === "string" && overviewIdPattern.test(value);
}

export function validatePluginOverview(
  value: unknown,
  options: { readonly now?: number; readonly maxBytes?: number } = {},
): PluginOverview {
  if (!isPlainObject(value)) {
    throw new Error("Plugin overview must be an object.");
  }

  const summary = value.summary === undefined
    ? undefined
    : readRequiredText(value.summary, pluginOverviewLimits.maxSummaryChars, "overview summary");

  const now = options.now ?? Date.now();
  let updatedAt = now;
  if (value.updatedAt !== undefined) {
    if (typeof value.updatedAt !== "number" || !Number.isFinite(value.updatedAt) || value.updatedAt < 0) {
      throw new Error("Plugin overview updatedAt must be a non-negative finite timestamp.");
    }
    updatedAt = Math.floor(value.updatedAt);
  }

  if (!Array.isArray(value.blocks) || value.blocks.length === 0) {
    throw new Error("Plugin overview must include at least one block.");
  }
  if (value.blocks.length > pluginOverviewLimits.maxBlocks) {
    throw new Error(`Plugin overview cannot exceed ${pluginOverviewLimits.maxBlocks} blocks.`);
  }

  const blocks = value.blocks.map((block, index) => validateBlock(block, index));
  const normalized: PluginOverview = {
    ...(summary ? { summary } : {}),
    updatedAt,
    blocks,
  };

  const maxBytes = options.maxBytes ?? pluginOverviewLimits.maxBytes;
  const bytes = Buffer.byteLength(JSON.stringify(normalized), "utf8");
  if (bytes > maxBytes) {
    throw new Error(`Plugin overview exceeds ${maxBytes} byte limit.`);
  }

  return normalized;
}

function validateBlock(value: unknown, index: number): PluginOverviewBlock {
  if (!isPlainObject(value) || typeof value.type !== "string") {
    throw new Error(`Plugin overview block ${index} must be an object with a type.`);
  }

  switch (value.type) {
    case "notice":
      return validateNoticeBlock(value);
    case "actions":
      return validateActionsBlock(value);
    case "metrics":
      return validateMetricsBlock(value);
    case "progress":
      return validateProgressBlock(value);
    case "bars":
      return validateBarsBlock(value);
    case "list":
      return validateListBlock(value);
    default:
      throw new Error(`Unsupported plugin overview block type: ${String(value.type)}`);
  }
}

function validateNoticeBlock(value: Record<string, unknown>): PluginOverviewBlock {
  const tone = readOptionalTone(value.tone, "notice tone");
  const title = readOptionalText(value.title, pluginOverviewLimits.maxTitleChars, "notice title");
  const text = readRequiredText(value.text, pluginOverviewLimits.maxNoticeTextChars, "notice text");
  const actions = value.actions === undefined
    ? undefined
    : validateActionList(value.actions, 1, pluginOverviewLimits.maxNoticeActions, "notice actions");
  return {
    type: "notice",
    ...(tone ? { tone } : {}),
    ...(title ? { title } : {}),
    text,
    ...(actions ? { actions } : {}),
  };
}

function validateActionsBlock(value: Record<string, unknown>): PluginOverviewBlock {
  const title = readOptionalText(value.title, pluginOverviewLimits.maxSectionTitleChars, "actions title");
  const items = validateActionList(value.items, 1, pluginOverviewLimits.maxActionsBlockItems, "actions items");
  return {
    type: "actions",
    ...(title ? { title } : {}),
    items,
  };
}

function validateMetricsBlock(value: Record<string, unknown>): PluginOverviewBlock {
  const title = readOptionalText(value.title, pluginOverviewLimits.maxSectionTitleChars, "metrics title");
  if (!Array.isArray(value.items) || value.items.length < 1 || value.items.length > pluginOverviewLimits.maxMetricsItems) {
    throw new Error(`Plugin overview metrics block must contain 1..${pluginOverviewLimits.maxMetricsItems} items.`);
  }
  const items = value.items.map((raw, index): PluginOverviewMetricItem => {
    if (!isPlainObject(raw)) {
      throw new Error(`Plugin overview metric item ${index} must be an object.`);
    }
    const label = readRequiredText(raw.label, pluginOverviewLimits.maxMetricLabelChars, "metric label");
    const metricValue = readRequiredText(raw.value, pluginOverviewLimits.maxMetricValueChars, "metric value");
    const hint = readOptionalText(raw.hint, pluginOverviewLimits.maxMetricHintChars, "metric hint");
    const tone = readOptionalTone(raw.tone, "metric tone");
    return {
      label,
      value: metricValue,
      ...(hint ? { hint } : {}),
      ...(tone ? { tone } : {}),
    };
  });
  return {
    type: "metrics",
    ...(title ? { title } : {}),
    items,
  };
}

function validateProgressBlock(value: Record<string, unknown>): PluginOverviewBlock {
  const title = readOptionalText(value.title, pluginOverviewLimits.maxSectionTitleChars, "progress title");
  if (!Array.isArray(value.items) || value.items.length < 1 || value.items.length > pluginOverviewLimits.maxProgressItems) {
    throw new Error(`Plugin overview progress block must contain 1..${pluginOverviewLimits.maxProgressItems} items.`);
  }
  const items = value.items.map((raw, index): PluginOverviewProgressItem => {
    if (!isPlainObject(raw)) {
      throw new Error(`Plugin overview progress item ${index} must be an object.`);
    }
    const label = readRequiredText(raw.label, pluginOverviewLimits.maxProgressLabelChars, "progress label");
    const current = readNonNegativeFinite(raw.value, "progress value");
    const max = raw.max === undefined ? 100 : readPositiveFinite(raw.max, "progress max");
    const displayValue = readOptionalText(raw.displayValue, pluginOverviewLimits.maxProgressDisplayChars, "progress displayValue");
    const hint = readOptionalText(raw.hint, pluginOverviewLimits.maxProgressHintChars, "progress hint");
    const tone = readOptionalBarTone(raw.tone, "progress tone");
    return {
      label,
      value: current,
      max,
      ...(displayValue ? { displayValue } : {}),
      ...(hint ? { hint } : {}),
      ...(tone ? { tone } : {}),
    };
  });
  return {
    type: "progress",
    ...(title ? { title } : {}),
    items,
  };
}

function validateBarsBlock(value: Record<string, unknown>): PluginOverviewBlock {
  const title = readOptionalText(value.title, pluginOverviewLimits.maxSectionTitleChars, "bars title");
  const subtitle = readOptionalText(value.subtitle, pluginOverviewLimits.maxSubtitleChars, "bars subtitle");
  const unit = readOptionalText(value.unit, pluginOverviewLimits.maxUnitChars, "bars unit");
  const goal = value.goal === undefined ? undefined : readPositiveFinite(value.goal, "bars goal");
  if (!Array.isArray(value.items) || value.items.length < 1 || value.items.length > pluginOverviewLimits.maxBarsItems) {
    throw new Error(`Plugin overview bars block must contain 1..${pluginOverviewLimits.maxBarsItems} items.`);
  }
  const items = value.items.map((raw, index): PluginOverviewBarItem => {
    if (!isPlainObject(raw)) {
      throw new Error(`Plugin overview bar item ${index} must be an object.`);
    }
    const label = readRequiredText(raw.label, pluginOverviewLimits.maxBarLabelChars, "bar label");
    const barValue = readNonNegativeFinite(raw.value, "bar value");
    const displayValue = readOptionalText(raw.displayValue, pluginOverviewLimits.maxBarDisplayChars, "bar displayValue");
    const tone = readOptionalBarTone(raw.tone, "bar tone");
    const highlight = raw.highlight === true ? true : undefined;
    return {
      label,
      value: barValue,
      ...(displayValue ? { displayValue } : {}),
      ...(tone ? { tone } : {}),
      ...(highlight ? { highlight } : {}),
    };
  });
  return {
    type: "bars",
    ...(title ? { title } : {}),
    ...(subtitle ? { subtitle } : {}),
    ...(unit ? { unit } : {}),
    ...(goal !== undefined ? { goal } : {}),
    items,
  };
}

function validateListBlock(value: Record<string, unknown>): PluginOverviewBlock {
  const title = readOptionalText(value.title, pluginOverviewLimits.maxSectionTitleChars, "list title");
  const emptyText = readOptionalText(value.emptyText, pluginOverviewLimits.maxEmptyTextChars, "list emptyText");
  if (!Array.isArray(value.items) || value.items.length > pluginOverviewLimits.maxListItems) {
    throw new Error(`Plugin overview list block must contain 0..${pluginOverviewLimits.maxListItems} items.`);
  }
  const items = value.items.map((raw, index): PluginOverviewListItem => {
    if (!isPlainObject(raw)) {
      throw new Error(`Plugin overview list item ${index} must be an object.`);
    }
    const id = raw.id === undefined ? undefined : readOverviewId(raw.id, "list item id");
    const itemTitle = readRequiredText(raw.title, pluginOverviewLimits.maxListTitleChars, "list item title");
    const detail = readOptionalText(raw.detail, pluginOverviewLimits.maxListDetailChars, "list item detail");
    const badge = readOptionalText(raw.badge, pluginOverviewLimits.maxListBadgeChars, "list item badge");
    const tone = readOptionalTone(raw.tone, "list item tone");
    const actions = raw.actions === undefined
      ? undefined
      : validateActionList(raw.actions, 1, pluginOverviewLimits.maxListItemActions, "list item actions");
    return {
      ...(id ? { id } : {}),
      title: itemTitle,
      ...(detail ? { detail } : {}),
      ...(badge ? { badge } : {}),
      ...(tone ? { tone } : {}),
      ...(actions ? { actions } : {}),
    };
  });
  return {
    type: "list",
    ...(title ? { title } : {}),
    ...(emptyText ? { emptyText } : {}),
    items,
  };
}

function validateActionList(
  value: unknown,
  min: number,
  max: number,
  label: string,
): readonly PluginOverviewAction[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    throw new Error(`Plugin overview ${label} must contain ${min}..${max} items.`);
  }
  return value.map((raw) => validateAction(raw));
}

function validateAction(value: unknown): PluginOverviewAction {
  if (!isPlainObject(value)) {
    throw new Error("Plugin overview action must be an object.");
  }
  const hasId = value.id !== undefined;
  const hasCommandId = value.commandId !== undefined;
  if (hasId === hasCommandId) {
    throw new Error("Plugin overview action must declare exactly one of id or commandId.");
  }
  const label = readRequiredText(value.label, pluginOverviewLimits.maxActionLabelChars, "action label");
  const style = value.style === undefined ? undefined : readActionStyle(value.style);
  const disabled = value.disabled === true ? true : undefined;

  if (hasId) {
    return {
      id: readOverviewId(value.id, "action id"),
      label,
      ...(style ? { style } : {}),
      ...(disabled ? { disabled } : {}),
    };
  }
  return {
    commandId: readOverviewId(value.commandId, "action commandId"),
    label,
    ...(style ? { style } : {}),
    ...(disabled ? { disabled } : {}),
  };
}

function readOverviewId(value: unknown, label: string): string {
  if (!isValidOverviewActionId(value)) {
    throw new Error(`Invalid plugin overview ${label}.`);
  }
  return value;
}

function readRequiredText(value: unknown, maxChars: number, label: string): string {
  if (typeof value !== "string") {
    throw new Error(`Plugin overview ${label} must be a string.`);
  }
  const cleaned = sanitizeSingleLine(value);
  if (cleaned.length === 0 || cleaned.length > maxChars) {
    throw new Error(`Plugin overview ${label} must be 1..${maxChars} characters.`);
  }
  return cleaned;
}

function readOptionalText(value: unknown, maxChars: number, label: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    throw new Error(`Plugin overview ${label} must be a string.`);
  }
  const cleaned = sanitizeSingleLine(value);
  if (cleaned.length === 0) return undefined;
  if (cleaned.length > maxChars) {
    throw new Error(`Plugin overview ${label} must be at most ${maxChars} characters.`);
  }
  return cleaned;
}

function readOptionalTone(value: unknown, label: string): PluginOverviewTone | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !validTones.has(value)) {
    throw new Error(`Invalid plugin overview ${label}.`);
  }
  return value as PluginOverviewTone;
}

function readOptionalBarTone(value: unknown, label: string): PluginOverviewBarTone | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !validBarTones.has(value)) {
    throw new Error(`Invalid plugin overview ${label}.`);
  }
  return value as PluginOverviewBarTone;
}

function readActionStyle(value: unknown): PluginOverviewActionStyle {
  if (typeof value !== "string" || !validActionStyles.has(value)) {
    throw new Error("Invalid plugin overview action style.");
  }
  return value as PluginOverviewActionStyle;
}

function readNonNegativeFinite(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`Plugin overview ${label} must be a non-negative finite number.`);
  }
  return value;
}

function readPositiveFinite(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new Error(`Plugin overview ${label} must be a positive finite number.`);
  }
  return value;
}

function sanitizeSingleLine(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}
