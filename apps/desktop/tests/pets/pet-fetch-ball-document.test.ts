import assert from "node:assert/strict";

import { createFetchBallDocument } from "../../src/pets/pet-fetch-ball-document.js";

// 1. Escapes XSS characters in both label and imageUrl.
const hostileHtml = createFetchBallDocument({
  imageUrl: 'file:///ball.png" onerror="alert(1)',
  label: 'Ball <script>alert("xss")</script> & \'test\'',
  width: 64,
  height: 64,
});

assert.equal(hostileHtml.includes("<script>alert("), false, "label must not inject executable tags");
assert.equal(hostileHtml.includes('onerror="alert(1)'), false, "imageUrl must not break out of attribute quotes");
assert.equal(
  hostileHtml.includes("Ball &lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;test&#39;"),
  true,
  "escaped label must be preserved cleanly",
);
assert.equal(
  hostileHtml.includes('src="file:///ball.png&quot; onerror=&quot;alert(1)"'),
  true,
  "escaped imageUrl attribute must keep quotes entity-encoded",
);

// 2. Includes a strict CSP meta header allowing local/data ball artwork only, with no inline scripts.
assert.equal(
  hostileHtml.includes('http-equiv="Content-Security-Policy"'),
  true,
  "fetch ball document must include a CSP meta header",
);
assert.equal(
  hostileHtml.includes("default-src 'none'; img-src file: data: openpets-installed:"),
  true,
  "fetch ball CSP must restrict default-src and img-src",
);
assert.equal(hostileHtml.includes("script-src 'unsafe-inline'"), false, "fetch ball CSP must not allow inline scripts");
assert.equal(/<script\b/i.test(hostileHtml), false, "fetch ball document must not embed script elements");

// 3. Sanitizes non-finite or non-positive dimensions back to safe defaults.
const invalidSizeHtml = createFetchBallDocument({
  imageUrl: "file:///ball.webp",
  label: "Fetch",
  width: Number.NaN,
  height: -10,
});
assert.equal(invalidSizeHtml.includes("width: 62px;"), true);
assert.equal(invalidSizeHtml.includes("height: 62px;"), true);

console.log("Fetch ball document security and sanitization tests passed.");
