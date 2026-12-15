import assert from "node:assert/strict";

import { createStudioClient } from "../src/studio-client.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function main(): Promise<void> {
  const requests: Array<{ url: string; method: string; auth: string | null; body: unknown }> = [];
  let unauthorizedCount = 0;

  const client = createStudioClient({
    origin: () => "https://studio-api.openpets.dev",
    onUnauthorized: () => {
      unauthorizedCount += 1;
    },
    fetchImpl: async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const headers = new Headers(init?.headers);
      requests.push({
        url,
        method: init?.method ?? "GET",
        auth: headers.get("authorization"),
        body: init?.body,
      });

      if (url.endsWith("/api/feed?tab=foryou")) {
        return jsonResponse({ items: [], next: null });
      }
      if (url.endsWith("/api/moments/mom_1/heart")) {
        return jsonResponse({ detail: "sign in to use Studio" }, 401);
      }
      if (url.endsWith("/api/auth/google/start")) {
        return jsonResponse({ url: "https://evil.example/phish" });
      }
      if (url.endsWith("/api/uploads")) {
        return jsonResponse({ id: "up_42", path: "/api/uploads/up_42.webp", width: 800, height: 600 });
      }
      if (url.endsWith("/api/moments")) {
        return jsonResponse({
          id: "mom_new",
          author: { username: "alvin", name: "Alvin", avatarPath: null },
          caption: "Hello desktop!",
          scene: null,
          pets: [],
          images: [{ id: "up_42", path: "/api/uploads/up_42.webp", width: 800, height: 600 }],
          hearts: 0,
          hearted: false,
          comments: 0,
          createdAt: 1700000200,
          mine: true,
          playdate: false,
          challenge: null,
        });
      }
      return jsonResponse({ detail: "too many requests" }, 429);
    },
  });

  // 1. Anonymous feed request omits Authorization header
  const feedResult = await client.getFeed();
  assert.equal(feedResult.ok, true);
  assert.equal(requests[0]?.auth, null);

  // 2. 401 with token invokes onUnauthorized and returns unauthorized kind
  const heartResult = await client.setHeart("tok_expired", "moment", "mom_1", true);
  assert.equal(heartResult.ok, false);
  if (!heartResult.ok) {
    assert.equal(heartResult.kind, "unauthorized");
    assert.equal(heartResult.message, "sign in to use Studio");
  }
  assert.equal(unauthorizedCount, 1);

  // 3. Google OAuth start rejects non-Google URLs
  const googleResult = await client.startGoogleDesktopAuth("challenge123", "nonce123");
  assert.equal(googleResult.ok, false);
  if (!googleResult.ok) {
    assert.equal(googleResult.kind, "server");
  }

  // 4. Upload enforces local 10 MB / empty bounds before network call
  const emptyUpload = await client.uploadImage("tok_ok", new Uint8Array(), "empty.png", "image/png");
  assert.equal(emptyUpload.ok, false);
  if (!emptyUpload.ok) assert.equal(emptyUpload.kind, "validation");

  const validUpload = await client.uploadImage("tok_ok", new Uint8Array([1, 2, 3, 4]), "snap.png", "image/png");
  assert.equal(validUpload.ok, true);
  if (validUpload.ok) {
    assert.equal(validUpload.data.id, "up_42");
    assert.equal(validUpload.data.url, "https://studio-api.openpets.dev/api/uploads/up_42.webp");
  }

  // 5. Moment creation sends Bearer token and parses response
  const created = await client.createMoment("tok_ok", { caption: "Hello desktop!", images: ["up_42"] });
  assert.equal(created.ok, true);
  if (created.ok) {
    assert.equal(created.data.id, "mom_new");
    assert.equal(created.data.images[0]?.url, "https://studio-api.openpets.dev/api/uploads/up_42.webp");
  }

  // 6. Rate-limit classification
  const limited = await client.getChallenges();
  assert.equal(limited.ok, false);
  if (!limited.ok) assert.equal(limited.kind, "rate_limited");

  console.log("studio-client tests passed");
}

await main();
