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

/**
 * Strip script, foreignObject, entity declarations, event handlers, and
 * external/javascript URLs from SVG markup before embedding or packaging.
 */
export function sanitizeSvgText(svg: string): string {
  let out = svg;
  // Drop processing risks wholesale.
  out = out.replace(/<script\b[\s\S]*?(?:<\/script\s*>|$)/gi, "");
  out = out.replace(/<foreignObject\b[\s\S]*?(?:<\/foreignObject\s*>|$)/gi, "");
  out = out.replace(/<!ENTITY[\s\S]*?>/gi, "");
  // Strip on* event handler attributes.
  out = out.replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, "");
  out = out.replace(/\son[a-z]+\s*=\s*'[^']*'/gi, "");
  out = out.replace(/\son[a-z]+\s*=\s*[^\s>]+/gi, "");
  // Strip external or javascript hrefs; keep same-document fragment refs.
  out = out.replace(/\s(href|xlink:href)\s*=\s*"(?!#)[^"]*"/gi, "");
  out = out.replace(/\s(href|xlink:href)\s*=\s*'(?!#)[^']*'/gi, "");
  // No external style imports or url() loads.
  out = out.replace(/@import[^;]*;/gi, "");
  out = out.replace(/url\(\s*(?!['"]?#)[^)]*\)/gi, "none");
  return out;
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
