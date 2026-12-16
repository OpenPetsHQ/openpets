import assert from "node:assert/strict";
import { register } from "node:module";
import { join } from "node:path";

const desktopRoot = process.env.OPENPETS_DESKTOP_ROOT ?? join(process.cwd(), "apps/desktop");
const electronMock = `data:text/javascript,${encodeURIComponent(`
  export const app = { getAppPath: () => ${JSON.stringify(desktopRoot)}, getVersion: () => "5.0.0" };
  export default { app };
`)}`;

register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === "electron") return { url: ${JSON.stringify(electronMock)}, shortCircuit: true };
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);

const originalFetch = globalThis.fetch;
const originalFixtureFlag = process.env.OPENPETS_ALLOW_CATALOG_FIXTURE;

try {
  globalThis.fetch = async () => {
    throw new Error("catalog unavailable");
  };

  delete process.env.OPENPETS_ALLOW_CATALOG_FIXTURE;
  const catalog = await import("../../src/pets/catalog.js");

  const offlineProduction = await catalog.getCatalogUiState();
  assert.equal(offlineProduction.source, "error", "production mode never leaks fixture catalog on offline error");
  assert.deepEqual(offlineProduction.pets, []);
  await assert.rejects(() => catalog.getCatalogPet("snoopy"), /Catalog unavailable/);

  process.env.OPENPETS_ALLOW_CATALOG_FIXTURE = "1";
  const fixtureState = await catalog.getCatalogUiState();
  assert.equal(fixtureState.source, "fixture");
  assert.ok(fixtureState.pets.length > 0);
  assert.equal(fixtureState.total, fixtureState.pets.length);
  assert.equal(fixtureState.pets.every((pet) => pet.original === undefined && pet.featured === undefined), true);
  assert.equal((await catalog.getCatalogPet("snoopy")).id, "snoopy");
} finally {
  globalThis.fetch = originalFetch;
  if (originalFixtureFlag === undefined) delete process.env.OPENPETS_ALLOW_CATALOG_FIXTURE;
  else process.env.OPENPETS_ALLOW_CATALOG_FIXTURE = originalFixtureFlag;
}

console.log("Catalog fixture fallback visibility and production gating passed.");
