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

console.log("Shared html-document tests passed.");
