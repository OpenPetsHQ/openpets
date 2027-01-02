import assert from "node:assert/strict";
import { register } from "node:module";

const electronMock = `data:text/javascript,${encodeURIComponent(`
  export const app = { isPackaged: true, getAppPath: () => "/", getVersion: () => "5.1.0" };
  export default { app };
`)}`;

register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === "electron") return { url: ${JSON.stringify(electronMock)}, shortCircuit: true };
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);

function motionPet(id: string, minOpenPetsVersion: string) {
  return {
    id,
    displayName: id,
    description: "A pet.",
    thumbnail: `https://openpets.dev/pets/motion/${id}/thumbnail.webp`,
    zip: `https://zip.openpets.dev/pets/${id}/${id}.zip`,
    zipBytes: 1000,
    minOpenPetsVersion,
  };
}

const libraryUrl = "https://openpets.dev/pets/motion/library.v1.json";
const originalFetch = globalThis.fetch;

try {
  const library = {
    version: 1,
    generatedAt: "2027-01-01T00:00:00.000Z",
    pets: [motionPet("older", "5.0.0"), motionPet("current", "5.1.0"), motionPet("from-the-future", "5.2.0")],
  };
  globalThis.fetch = async (input) => {
    assert.equal(String(input), libraryUrl);
    const response = new Response(JSON.stringify(library));
    Object.defineProperty(response, "url", { value: libraryUrl });
    return response;
  };

  // The catalog takes hold of fetch as it loads.
  const { getMotionCatalogUiState } = await import("../../src/pets/catalog.js");
  const shown = await getMotionCatalogUiState();
  assert.deepEqual(shown.map((pet) => pet.id), ["older", "current"], "a pet made for a newer app is not shown");
} finally {
  globalThis.fetch = originalFetch;
}

console.log("Motion catalog visibility passed.");
