import type { PluginAssetKind, PluginPermission } from "./plugin-manifest.js";
import { pluginSdkQuotas } from "./plugin-sdk-quotas.js";
import type {
  PluginBubbleDescriptor,
  PluginBubbleHud,
  PluginBubbleHudItem,
  PluginBubbleIndicator,
} from "./plugin-sdk-types.js";
import {
  allowedAccents,
  check,
  isRecord,
  namedHostIcons,
  renderLimitedMarkdown,
  validateBubbleActions,
  validateBubbleInput,
  validateCssColor,
  validateDynamicText,
  validatePinnedBubbleText,
  validatePluginText,
} from "./plugin-sdk-validators-core.js";

export type BubbleSpecValidatorDeps = {
  readonly requirePermission: (permission: PluginPermission) => void;
  readonly dynamicSpeechAllowed: () => boolean;
  readonly resolveAssetRef: (ref: unknown, kinds: readonly PluginAssetKind[]) => { kind: PluginAssetKind; name: string; path: string };
};

export function createBubbleSpecValidator(deps: BubbleSpecValidatorDeps): (spec: unknown, forUpdate?: boolean) => PluginBubbleDescriptor {
  const { requirePermission, dynamicSpeechAllowed, resolveAssetRef } = deps;

  const assignIndicatorAssetPath = (indicator: PluginBubbleIndicator, path: string): void => {
    if (path.toLowerCase().endsWith(".svg")) indicator.iconSvgPath = path;
    else indicator.imagePath = path;
  };

  const validateBubbleIndicator = (value: unknown): PluginBubbleIndicator => {
    if (!isRecord(value)) throw new Error("Invalid bubble indicator.");
    const indicator: PluginBubbleIndicator = {};
    if (value.label !== undefined) {
      indicator.label = validatePluginText(String(value.label), {
        maxLength: 140,
        singleLine: true,
        label: "Bubble indicator label",
      });
    }
    if (value.tone !== undefined) {
      check(["info", "success", "warning", "error"].includes(String(value.tone)), "Invalid bubble indicator tone.");
      indicator.tone = value.tone as PluginBubbleIndicator["tone"];
    }
    if (value.icon !== undefined) {
      if (typeof value.icon === "string") {
        check(namedHostIcons.has(value.icon), "Unknown host icon name.");
        indicator.iconName = value.icon;
      } else {
        assignIndicatorAssetPath(indicator, resolveAssetRef(value.icon, ["icons"]).path);
      }
    }
    if (value.svg !== undefined) indicator.iconSvgPath = resolveAssetRef(value.svg, ["svgs", "icons"]).path;
    if (value.image !== undefined) indicator.imagePath = resolveAssetRef(value.image, ["images", "icons"]).path;
    if (value.color !== undefined) indicator.color = validateCssColor(value.color, "Invalid bubble indicator color.");
    if (value.background !== undefined) indicator.background = validateCssColor(value.background, "Invalid bubble indicator background.");
    if (value.backgroundColor !== undefined) indicator.background = validateCssColor(value.backgroundColor, "Invalid bubble indicator background color.");
    if (value.borderColor !== undefined) indicator.borderColor = validateCssColor(value.borderColor, "Invalid bubble indicator border color.");
    check(indicator.label !== undefined || indicator.iconName !== undefined || indicator.iconSvgPath !== undefined || indicator.imagePath !== undefined, "Bubble indicator needs a label or icon.");
    return indicator;
  };

  const validateBubbleHud = (value: unknown): PluginBubbleHud => {
    if (!isRecord(value)) throw new Error("Invalid bubble HUD descriptor.");
    const rawItems = value.items;
    check(Array.isArray(rawItems), "Bubble HUD items must be an array.");
    const itemsList = rawItems as unknown[];
    check(itemsList.length >= 1 && itemsList.length <= 4, "Bubble HUD items must contain between 1 and 4 items.");
    const items: PluginBubbleHudItem[] = [];
    for (const item of itemsList) {
      if (!isRecord(item)) throw new Error("Invalid bubble HUD item.");
      check(item.value !== undefined, "Bubble HUD item must have a value.");
      const val = Number(item.value);
      check(Number.isFinite(val) && val >= 0 && val <= 100, "Bubble HUD item value must be a number between 0 and 100.");

      const hudItem: PluginBubbleHudItem = { value: Math.round(val) };

      if (item.icon !== undefined) {
        if (typeof item.icon === "string") {
          check(namedHostIcons.has(item.icon), "Unknown host icon name in HUD item.");
          hudItem.iconName = item.icon;
        } else {
          const resolvedPath = resolveAssetRef(item.icon, ["icons"]).path;
          if (resolvedPath.toLowerCase().endsWith(".svg")) {
            hudItem.svgPath = resolvedPath;
          } else {
            hudItem.imagePath = resolvedPath;
          }
        }
      } else {
        throw new Error("Bubble HUD item must have an icon.");
      }

      if (item.label !== undefined) {
        hudItem.label = validatePluginText(String(item.label), {
          maxLength: 140,
          singleLine: true,
          label: "Bubble HUD label",
        });
      }

      if (item.tone !== undefined) {
        check(["amber", "blue", "green", "pink", "slate", "red"].includes(String(item.tone)), "Invalid HUD item tone.");
        hudItem.tone = item.tone as PluginBubbleHudItem["tone"];
      }
      items.push(hudItem);
    }
    return { items };
  };

  return (spec: unknown, forUpdate = false): PluginBubbleDescriptor => {
    const raw = typeof spec === "string" ? { text: spec } : spec;
    if (!isRecord(raw)) throw new Error("Invalid plugin bubble descriptor.");
    const out: PluginBubbleDescriptor = { priority: "normal" };
    const dynamic = raw.dynamic === true;
    if (dynamic) {
      requirePermission("pet:speak:dynamic");
      check(dynamicSpeechAllowed(), "AI-generated pet speech is disabled in settings.");
      out.dynamic = true;
    }
    const pinned = raw.pin === true;
    if (raw.text !== undefined) {
      out.text = dynamic
        ? validateDynamicText(String(raw.text))
        : pinned
          ? validatePinnedBubbleText(String(raw.text))
          : validatePluginText(String(raw.text), {
              maxLength: 140,
              singleLine: true,
              label: "Bubble text",
            });
    }
    if (raw.markdown !== undefined) {
      const rawMarkdown = String(raw.markdown);
      const markdown = dynamic
        ? validateDynamicText(rawMarkdown)
        : validatePluginText(rawMarkdown, {
            maxLength: pluginSdkQuotas.markdownChars,
            label: "Plugin bubble markdown",
          });
      out.markdownHtml = renderLimitedMarkdown(markdown);
    }
    if (raw.icon !== undefined) {
      if (typeof raw.icon === "string") {
        check(namedHostIcons.has(raw.icon), "Unknown host icon name.");
        out.iconName = raw.icon;
      } else {
        out.svgPath = resolveAssetRef(raw.icon, ["icons"]).path;
      }
    }
    if (raw.svg !== undefined) out.svgPath = resolveAssetRef(raw.svg, ["svgs", "icons"]).path;
    if (raw.image !== undefined) out.imagePath = resolveAssetRef(raw.image, ["images"]).path;
    if (raw.tone !== undefined) {
      check(["info", "success", "warning", "error"].includes(String(raw.tone)), "Invalid bubble tone.");
      out.tone = raw.tone as PluginBubbleDescriptor["tone"];
    }
    if (raw.accent !== undefined) {
      check(allowedAccents.has(String(raw.accent)), "Invalid bubble accent token.");
      out.accent = String(raw.accent);
    }
    if (raw.durationMs !== undefined) {
      const duration = Number(raw.durationMs);
      check(Number.isFinite(duration) && duration >= 500 && duration <= 10 * 60_000, "Invalid bubble durationMs.");
      out.durationMs = duration;
    }
    if (raw.sticky !== undefined) out.sticky = raw.sticky === true;
    if (raw.pin !== undefined && raw.pin === true) {
      requirePermission("pet:pin");
      out.pin = true;
      if (out.sticky === undefined && out.durationMs === undefined) out.sticky = true;
    }
    if (raw.hud !== undefined) {
      if (!forUpdate) {
        check(raw.pin === true, "Bubble HUD descriptor is only allowed for pinned bubbles.");
      }
      out.hud = validateBubbleHud(raw.hud);
    }
    if (raw.dismissOn !== undefined) {
      check(Array.isArray(raw.dismissOn) && raw.dismissOn.length <= 5, "Invalid bubble dismissOn.");
      const allowed = new Set(["timeout", "click", "petClick", "action", "outsideClick"]);
      out.dismissOn = (raw.dismissOn as unknown[]).map((entry) => {
        check(allowed.has(String(entry)), "Invalid bubble dismissOn entry.");
        return String(entry) as NonNullable<PluginBubbleDescriptor["dismissOn"]>[number];
      });
    }
    if (raw.priority !== undefined) {
      check(["low", "normal", "high", "urgent"].includes(String(raw.priority)), "Invalid bubble priority.");
      out.priority = raw.priority as PluginBubbleDescriptor["priority"];
    }
    if (raw.indicator !== undefined && raw.indicator !== false) out.indicator = validateBubbleIndicator(raw.indicator);
    if (raw.actions !== undefined) {
      requirePermission("pet:interact");
      out.actions = validateBubbleActions(raw.actions);
    }
    if (raw.input !== undefined) {
      requirePermission("pet:interact");
      out.input = validateBubbleInput(raw.input);
    }
    if (out.text !== undefined || out.markdownHtml !== undefined) {
      check(out.iconName === undefined && out.svgPath === undefined && out.imagePath === undefined, "Plugin bubble body media cannot be combined with text or markdown. Use indicator for icon + message alerts.");
      check(out.hud === undefined, "Plugin bubble HUD cannot be combined with text or markdown.");
    }
    if (out.hud !== undefined) {
      check(out.text === undefined && out.markdownHtml === undefined && out.svgPath === undefined && out.imagePath === undefined && out.iconName === undefined && out.indicator === undefined, "Plugin bubble HUD cannot be combined with text, markdown, body media, or indicator.");
    }
    if (!forUpdate && out.text === undefined && out.markdownHtml === undefined && out.svgPath === undefined && out.imagePath === undefined && out.iconName === undefined && out.hud === undefined) {
      throw new Error("Plugin bubble needs content (text, markdown, icon, svg, image, or hud).");
    }
    return out;
  };
}
