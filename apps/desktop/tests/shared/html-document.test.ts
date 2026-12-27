import assert from "node:assert/strict";

import {
  buildHtmlDataUrl,
  buildHtmlDocument,
  escapeHtml,
  sanitizeSvgText,
  serializeJsonForHtmlScript,
} from "../../src/shared/html-document.js";

assert.equal(escapeHtml(`<a href="x">'&</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&lt;/a&gt;");
assert.equal(escapeHtml(null), "");
assert.equal(escapeHtml(42), "");

assert.throws(() => buildHtmlDocument({ csp: "   ", body: "<p>hi</p>" }), /requires a non-empty CSP/);

const doc = buildHtmlDocument({
  csp: "default-src 'none'; style-src 'unsafe-inline'",
  lang: "en",
  title: 'Test <script> & "title"',
  styles: "body { color: #111; }",
  bodyAttributes: 'class="shell"',
  body: "<p>Hello</p>",
});

assert.equal(doc.startsWith("<!doctype html>"), true);
assert.equal(
  doc.includes(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`),
  true,
  "CSP attribute keeps literal single quotes around 'none' and 'unsafe-inline'",
);
assert.equal(doc.includes("<title>Test &lt;script&gt; &amp; &quot;title&quot;</title>"), true);
assert.equal(doc.includes('<body class="shell"><p>Hello</p></body>'), true);

const dataUrl = buildHtmlDataUrl({ csp: "default-src 'none'", body: "<p>hi</p>" });
assert.equal(dataUrl.startsWith("data:text/html;charset=utf-8,"), true);
assert.equal(decodeURIComponent(dataUrl.slice("data:text/html;charset=utf-8,".length)).includes("<p>hi</p>"), true);

const serialized = serializeJsonForHtmlScript({ text: "</script><img src=x>&" });
assert.equal(serialized.includes("<"), false);
assert.equal(serialized.includes(">"), false);
assert.equal(serialized.includes("&"), false);
assert.deepEqual(JSON.parse(serialized), { text: "</script><img src=x>&" });

const dirtySvg = '<svg viewBox="0 0 10 10" onload="alert(1)"><script>evil()</script><foreignObject><body/></foreignObject><path d="M0 0" /><use href="https://evil.test/a.svg#x" /></svg>';
const cleanSvg = sanitizeSvgText(dirtySvg);
assert.equal(/<script|onload=|foreignObject|https:\/\/evil\.test/i.test(cleanSvg), false);
assert.equal(cleanSvg.includes('<path d="M0 0" />'), true);

// Structural SVG sanitizer blocks parser/regex bypasses while preserving safe prose and raster images.
const bypassSvg = [
  '<?xml version="1.0"?>',
  '<?xml-stylesheet type="text/css" href="https://evil.test/x.css"?>',
  '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>',
  '<svg/onload=alert(1) viewBox="0 0 24 24"\nonclick="alert(2)">',
  '<style>@import url(https://evil.test/s.css); path { fill: url(https://evil.test/f); }</style>',
  '<sc<script></script>ript>alert(3)</script>',
  '<set attributeName="href" to="javascript:alert(4)" />',
  '<animate attributeName="href" values="javascript:alert(5)" />',
  '<a href="javascript:alert(6)"><path d="M1 1" fill="url(#grad1)" style="fill: url(#grad1); filter: url(https://evil.test/f)" /></a>',
  '<use xlink:href="&#x6a;avascript:alert(7)" />',
  '<use href="#safe-ref" />',
  '<image href="data:image/png;base64,iVBORw0KGgo=" />',
  '<image xlink:href="data:image/jpeg;base64,/9j/4AAQ" />',
  '<image href="data:image/webp;base64,UklGRg==" />',
  '<image href="data:image/svg+xml;base64,PHN2Zz4=" />',
  '<use href="data:image/png;base64,iVBORw0KGgo=" />',
  '<text>on=1 url(https://example.com)</text>',
  '<title>Status: on=1</title>',
  '</svg>',
].join("");
const sanitizedBypass = sanitizeSvgText(bypassSvg).trim();
assert.equal(sanitizedBypass.startsWith("<svg"), true);
assert.equal(sanitizedBypass.endsWith("</svg>"), true);
assert.equal(/<script|<style|<foreignObject|<set\b|<animate|<a\b|<!DOCTYPE|<!ENTITY|<\?xml|onload|onclick|javascript:|evil\.test|image\/svg\+xml/i.test(sanitizedBypass), false);
assert.equal(sanitizedBypass.includes('<path d="M1 1" fill="url(#grad1)" style="fill: url(#grad1); filter: none" />'), true);
assert.equal(sanitizedBypass.includes('<use href="#safe-ref" />'), true);
assert.equal(sanitizedBypass.includes('<image href="data:image/png;base64,iVBORw0KGgo=" />'), true);
assert.equal(sanitizedBypass.includes('<image xlink:href="data:image/jpeg;base64,/9j/4AAQ" />'), true);
assert.equal(sanitizedBypass.includes('<image href="data:image/webp;base64,UklGRg==" />'), true);
assert.equal(sanitizedBypass.includes('<use />'), true, "data:image/png is only permitted on <image>");
assert.equal(sanitizedBypass.includes("<text>on=1 url(https://example.com)</text>"), true);
assert.equal(sanitizedBypass.includes("<title>Status: on=1</title>"), true);

console.log("Shared html-document tests passed.");
