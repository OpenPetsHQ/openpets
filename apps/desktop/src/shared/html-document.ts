export interface HtmlDocumentOptions {
  readonly csp: string;
  readonly lang?: string;
  readonly htmlAttributes?: string;
  readonly title?: string;
  readonly viewport?: string;
  readonly styles?: string;
  readonly headExtra?: string;
  readonly bodyAttributes?: string;
  readonly body: string;
}

/** Escape untrusted text for safe inclusion in HTML text nodes and attributes. */
export function escapeHtml(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const blockedSvgSubtreeTags = new Set([
  "script",
  "foreignobject",
  "style",
  "set",
  "animate",
  "animatemotion",
  "animatetransform",
  "animatecolor",
  "mpath",
  "handler",
  "iframe",
  "object",
  "embed",
  "applet",
  "base",
  "meta",
  "link",
]);

const strippedSvgWrapperTags = new Set(["a"]);
const svgTextContainerTags = new Set(["text", "tspan", "textpath", "title", "desc"]);

const blockedSvgAttributeNames = new Set([
  "src",
  "srcdoc",
  "formaction",
  "action",
  "ping",
  "dynsrc",
  "lowsrc",
  "background",
]);

const safeRasterImageDataUrlPattern = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+$/i;
const safeFragmentRefPattern = /^#[A-Za-z0-9_.:-]+$/;
const validSvgAttrNamePattern = /^[A-Za-z_:][A-Za-z0-9:._-]*$/;
const dangerousSchemePattern = /^(?:javascript|vbscript|data):/i;
const cssUrlPattern = /url\(\s*([^)]*)\)/gi;
const cssDangerousFunctionPattern = /(?:expression\s*\(|-moz-binding\s*:|behavior\s*:)/gi;
const cssImportPattern = /@import\b[^;]*(?:;|$)/gi;

/**
 * Structurally sanitize SVG markup before embedding or packaging: strips
 * executable/style/animation/link elements, DTD/ENTITY/PI declarations,
 * event-handler attributes, and external or script URLs while preserving
 * safe vector geometry, text content, `#id` fragment refs, and raster
 * `data:image/(png|jpeg|webp)` `<image>` sources.
 */
export function sanitizeSvgText(svg: string): string {
  let current = svg;
  for (let pass = 0; pass < 5; pass += 1) {
    const next = sanitizeSvgPass(current);
    if (next === current) {
      return next;
    }
    current = next;
  }
  return current;
}

function sanitizeSvgPass(svg: string): string {
  const output: string[] = [];
  const skipStack: string[] = [];
  const textContainerStack: string[] = [];
  let index = 0;

  const pushText = (chunk: string): void => {
    if (skipStack.length > 0 || chunk.length === 0) {
      return;
    }
    if (textContainerStack.length > 0) {
      output.push(chunk);
      return;
    }
    // Outside SVG text-bearing elements, only whitespace between tags is meaningful;
    // dropping stray non-whitespace text prevents malformed tag residue from leaking.
    if (/^\s+$/.test(chunk)) {
      output.push(chunk);
    }
  };

  while (index < svg.length) {
    const nextLt = svg.indexOf("<", index);
    if (nextLt < 0) {
      pushText(svg.slice(index));
      break;
    }

    if (nextLt > index) {
      pushText(svg.slice(index, nextLt));
    }

    // HTML/XML comment: <!-- ... -->
    if (svg.startsWith("<!--", nextLt)) {
      const end = svg.indexOf("-->", nextLt + 4);
      index = end < 0 ? svg.length : end + 3;
      continue;
    }

    // CDATA section: <![CDATA[ ... ]]>
    if (svg.startsWith("<![CDATA[", nextLt)) {
      const end = svg.indexOf("]]>", nextLt + 9);
      if (end < 0) {
        index = svg.length;
        continue;
      }
      const cdataText = svg.slice(nextLt + 9, end);
      pushText(escapeHtml(cdataText));
      index = end + 3;
      continue;
    }

    // Processing instruction: <? ... ?>
    if (svg.startsWith("<?", nextLt)) {
      const end = svg.indexOf("?>", nextLt + 2);
      index = end < 0 ? svg.length : end + 2;
      continue;
    }

    // DTD / ENTITY / markup declaration: <!DOCTYPE ...>, <!ENTITY ...>, etc.
    if (svg.startsWith("<!", nextLt)) {
      index = consumeMarkupDeclaration(svg, nextLt);
      continue;
    }

    // Closing tag: </name>
    if (svg.startsWith("</", nextLt)) {
      const parsed = parseClosingTag(svg, nextLt);
      if (!parsed) {
        pushText("&lt;");
        index = nextLt + 1;
        continue;
      }
      index = parsed.nextIndex;
      const localName = localSvgName(parsed.rawName);
      if (skipStack.length > 0) {
        const matchIndex = skipStack.lastIndexOf(localName);
        if (matchIndex >= 0) {
          skipStack.length = matchIndex;
        }
        continue;
      }
      if (!isBlockedSvgSubtreeTag(localName) && !strippedSvgWrapperTags.has(localName)) {
        const textMatchIndex = textContainerStack.lastIndexOf(localName);
        if (textMatchIndex >= 0) {
          textContainerStack.length = textMatchIndex;
        }
        output.push(`</${parsed.rawName}>`);
      }
      continue;
    }

    // Opening or self-closing tag: <name ...>
    const parsed = parseOpeningTag(svg, nextLt);
    if (!parsed) {
      pushText("&lt;");
      index = nextLt + 1;
      continue;
    }

    index = parsed.nextIndex;
    const localName = localSvgName(parsed.rawName);

    if (skipStack.length > 0) {
      if (!parsed.selfClosing && isBlockedSvgSubtreeTag(localName)) {
        skipStack.push(localName);
      }
      continue;
    }

    if (isBlockedSvgSubtreeTag(localName)) {
      if (!parsed.selfClosing) {
        skipStack.push(localName);
      }
      continue;
    }

    if (strippedSvgWrapperTags.has(localName)) {
      continue;
    }

    if (!parsed.selfClosing && svgTextContainerTags.has(localName)) {
      textContainerStack.push(localName);
    }

    const sanitizedAttributes = sanitizeSvgAttributes(localName, parsed.attributes);
    const attributeText = sanitizedAttributes.length > 0 ? ` ${sanitizedAttributes.join(" ")}` : "";
    const closing = parsed.selfClosing ? (parsed.spaceBeforeSelfClose ? " />" : "/>") : ">";
    output.push(`<${parsed.rawName}${attributeText}${closing}`);
  }

  return output.join("");
}

function localSvgName(rawName: string): string {
  const colonIndex = rawName.indexOf(":");
  const local = colonIndex >= 0 ? rawName.slice(colonIndex + 1) : rawName;
  return local.toLowerCase();
}

function isBlockedSvgSubtreeTag(localName: string): boolean {
  return blockedSvgSubtreeTags.has(localName) || localName.startsWith("animate");
}

function consumeMarkupDeclaration(svg: string, startIndex: number): number {
  let index = startIndex + 2;
  let bracketDepth = 0;
  let quote: string | null = null;

  while (index < svg.length) {
    const ch = svg[index]!;
    if (quote !== null) {
      if (ch === quote) {
        quote = null;
      }
      index += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "[") {
      bracketDepth += 1;
    } else if (ch === "]" && bracketDepth > 0) {
      bracketDepth -= 1;
    } else if (ch === ">" && bracketDepth === 0) {
      return index + 1;
    }
    index += 1;
  }

  return svg.length;
}

function parseClosingTag(svg: string, startIndex: number): { readonly rawName: string; readonly nextIndex: number } | null {
  let index = startIndex + 2;
  while (index < svg.length && isAsciiWhitespace(svg[index]!)) {
    index += 1;
  }
  const nameStart = index;
  if (nameStart >= svg.length || !isAsciiAlpha(svg[nameStart]!)) {
    return null;
  }
  while (index < svg.length && isTagNameChar(svg[index]!)) {
    index += 1;
  }
  const rawName = svg.slice(nameStart, index);
  while (index < svg.length) {
    const ch = svg[index]!;
    if (ch === ">") {
      return { rawName, nextIndex: index + 1 };
    }
    if (ch === "<") {
      return null;
    }
    index += 1;
  }
  return { rawName, nextIndex: svg.length };
}

interface ParsedSvgAttribute {
  readonly name: string;
  readonly value: string | null;
}

interface ParsedOpeningTag {
  readonly rawName: string;
  readonly attributes: readonly ParsedSvgAttribute[];
  readonly selfClosing: boolean;
  readonly spaceBeforeSelfClose: boolean;
  readonly nextIndex: number;
}

function parseOpeningTag(svg: string, startIndex: number): ParsedOpeningTag | null {
  let index = startIndex + 1;
  if (index >= svg.length || !isAsciiAlpha(svg[index]!)) {
    return null;
  }
  const nameStart = index;
  while (index < svg.length && isTagNameChar(svg[index]!)) {
    index += 1;
  }
  const rawName = svg.slice(nameStart, index);
  const attributes: ParsedSvgAttribute[] = [];

  while (index < svg.length) {
    const beforeSep = index;
    while (index < svg.length && isAsciiWhitespace(svg[index]!)) {
      index += 1;
    }
    if (index >= svg.length) {
      return { rawName, attributes, selfClosing: false, spaceBeforeSelfClose: false, nextIndex: svg.length };
    }

    const ch = svg[index]!;
    if (ch === ">") {
      return { rawName, attributes, selfClosing: false, spaceBeforeSelfClose: false, nextIndex: index + 1 };
    }
    if (ch === "/") {
      if (svg[index + 1] === ">") {
        const hadSpace = index > beforeSep;
        return { rawName, attributes, selfClosing: true, spaceBeforeSelfClose: hadSpace, nextIndex: index + 2 };
      }
      // In HTML5 parsing, stray `/` separates attributes (e.g. `<svg/onload=alert(1)>`).
      index += 1;
      continue;
    }
    if (ch === "<") {
      return null;
    }

    const attrNameStart = index;
    while (index < svg.length && !isAttrNameStopChar(svg[index]!)) {
      index += 1;
    }
    if (index === attrNameStart) {
      index += 1;
      continue;
    }
    const attrName = svg.slice(attrNameStart, index);

    while (index < svg.length && isAsciiWhitespace(svg[index]!)) {
      index += 1;
    }

    let attrValue: string | null = null;
    if (index < svg.length && svg[index] === "=") {
      index += 1;
      while (index < svg.length && isAsciiWhitespace(svg[index]!)) {
        index += 1;
      }
      if (index < svg.length && (svg[index] === '"' || svg[index] === "'")) {
        const quote = svg[index]!;
        index += 1;
        const valueStart = index;
        while (index < svg.length && svg[index] !== quote) {
          index += 1;
        }
        attrValue = svg.slice(valueStart, index);
        if (index < svg.length && svg[index] === quote) {
          index += 1;
        }
      } else {
        const valueStart = index;
        while (index < svg.length && !isUnquotedValueStopChar(svg[index]!)) {
          index += 1;
        }
        attrValue = svg.slice(valueStart, index);
      }
    }

    attributes.push({ name: attrName, value: attrValue });
  }

  return { rawName, attributes, selfClosing: false, spaceBeforeSelfClose: false, nextIndex: svg.length };
}

function sanitizeSvgAttributes(localTagName: string, attributes: readonly ParsedSvgAttribute[]): string[] {
  const kept: string[] = [];

  for (const attr of attributes) {
    if (!validSvgAttrNamePattern.test(attr.name)) {
      continue;
    }

    const lowerName = attr.name.toLowerCase();
    const localAttr = localSvgName(attr.name);

    if (lowerName.startsWith("on") || localAttr.startsWith("on")) {
      continue;
    }
    if (blockedSvgAttributeNames.has(lowerName) || blockedSvgAttributeNames.has(localAttr)) {
      continue;
    }

    const rawValue = attr.value ?? "";
    const decodedValue = decodeXmlEntities(rawValue);

    if (lowerName === "href" || lowerName === "xlink:href" || localAttr === "href") {
      const safeHref = sanitizeSvgHrefValue(localTagName, decodedValue);
      if (safeHref === null) {
        continue;
      }
      kept.push(`${attr.name}="${escapeSvgAttributeValue(safeHref)}"`);
      continue;
    }

    if (lowerName === "style") {
      const safeStyle = sanitizeSvgStyleValue(decodedValue);
      if (safeStyle.length > 0) {
        kept.push(`${attr.name}="${escapeSvgAttributeValue(safeStyle)}"`);
      }
      continue;
    }

    const compactValue = stripControlAndWhitespace(decodedValue);
    if (dangerousSchemePattern.test(compactValue)) {
      continue;
    }

    const sanitizedValue = sanitizeSvgUrlFunctions(decodedValue);
    if (attr.value === null) {
      kept.push(attr.name);
    } else {
      kept.push(`${attr.name}="${escapeSvgAttributeValue(sanitizedValue)}"`);
    }
  }

  return kept;
}

function sanitizeSvgHrefValue(localTagName: string, decodedValue: string): string | null {
  const trimmed = decodedValue.trim();
  const compact = stripControlAndWhitespace(trimmed);
  if (safeFragmentRefPattern.test(compact)) {
    return compact;
  }
  if (localTagName === "image" && safeRasterImageDataUrlPattern.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function sanitizeSvgStyleValue(decodedValue: string): string {
  // Remove CSS backslash escapes so obfuscated `\75rl(...)` or `\@import` cannot evade checks.
  const withoutEscapes = decodedValue.replace(/\\[0-9a-f]{1,6}\s?|\\[^\r\n]/gi, "");
  const withoutComments = withoutEscapes.replace(/\/\*[\s\S]*?\*\//g, "");
  const withoutImports = withoutComments.replace(cssImportPattern, "");
  const withoutExpressions = withoutImports.replace(cssDangerousFunctionPattern, "none");
  return sanitizeSvgUrlFunctions(withoutExpressions).trim();
}

function sanitizeSvgUrlFunctions(value: string): string {
  if (!/url\s*\(/i.test(value)) {
    return value;
  }
  return value.replace(cssUrlPattern, (_match, rawArg: string) => {
    const trimmed = rawArg.trim();
    const unquoted = (trimmed.startsWith('"') && trimmed.endsWith('"'))
      || (trimmed.startsWith("'") && trimmed.endsWith("'"))
      ? trimmed.slice(1, -1).trim()
      : trimmed;
    if (safeFragmentRefPattern.test(unquoted)) {
      return `url(${unquoted})`;
    }
    return "none";
  });
}

function decodeXmlEntities(value: string): string {
  if (!value.includes("&")) {
    return value;
  }
  return value.replace(/&(?:#x([0-9a-f]+)|#([0-9]+)|(amp|lt|gt|quot|apos));?/gi, (match, hex, dec, named) => {
    if (hex) {
      const codePoint = Number.parseInt(hex, 16);
      return Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : match;
    }
    if (dec) {
      const codePoint = Number.parseInt(dec, 10);
      return Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : match;
    }
    switch ((named as string).toLowerCase()) {
      case "amp": return "&";
      case "lt": return "<";
      case "gt": return ">";
      case "quot": return '"';
      case "apos": return "'";
      default: return match;
    }
  });
}

function stripControlAndWhitespace(value: string): string {
  return value.replace(/[\u0000-\u0020\u007f]+/g, "");
}

function escapeSvgAttributeValue(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function isAsciiWhitespace(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f";
}

function isAsciiAlpha(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isTagNameChar(ch: string): boolean {
  return isAsciiAlpha(ch) || (ch >= "0" && ch <= "9") || ch === ":" || ch === "-" || ch === "_" || ch === ".";
}

function isAttrNameStopChar(ch: string): boolean {
  return isAsciiWhitespace(ch) || ch === "=" || ch === "/" || ch === ">" || ch === "<" || ch === '"' || ch === "'";
}

function isUnquotedValueStopChar(ch: string): boolean {
  return isAsciiWhitespace(ch) || ch === ">" || ch === "<" || ch === "/";
}

/** Serialize JSON so it cannot break out of a non-executable JSON script block. */
export function serializeJsonForHtmlScript(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026");
}

/** Build a complete HTML document with a mandatory Content-Security-Policy meta header. */
export function buildHtmlDocument(options: HtmlDocumentOptions): string {
  if (options.csp.trim().length === 0) {
    throw new Error("HTML document requires a non-empty CSP.");
  }
  const safeCsp = options.csp
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  const lang = escapeHtml(options.lang ?? "en");
  const htmlAttributes = formatTagAttributes(options.htmlAttributes);
  const bodyAttributes = formatTagAttributes(options.bodyAttributes);
  const viewportTag = options.viewport ? `<meta name="viewport" content="${escapeHtml(options.viewport)}">` : "";
  const titleTag = options.title !== undefined ? `<title>${escapeHtml(options.title)}</title>` : "";
  const styleTag = options.styles ? `<style>${options.styles}</style>` : "";
  const headExtra = options.headExtra ?? "";

  return [
    "<!doctype html>",
    `<html lang="${lang}"${htmlAttributes}>`,
    "<head>",
    `<meta charset="utf-8">`,
    `<meta http-equiv="Content-Security-Policy" content="${safeCsp}">`,
    viewportTag,
    titleTag,
    styleTag,
    headExtra,
    "</head>",
    `<body${bodyAttributes}>${options.body}</body>`,
    "</html>",
  ].join("");
}

/** Build a UTF-8 HTML data URL backed by a mandatory-CSP document. */
export function buildHtmlDataUrl(options: HtmlDocumentOptions): string {
  return `data:text/html;charset=utf-8,${encodeURIComponent(buildHtmlDocument(options))}`;
}

function formatTagAttributes(attributes: string | undefined): string {
  const trimmed = attributes?.trim();
  return trimmed ? ` ${trimmed}` : "";
}
