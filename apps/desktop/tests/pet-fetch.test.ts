import assert from "node:assert/strict";
import { register } from "node:module";

type MockWindow = { isDestroyed(): boolean; isVisible(): boolean; getBounds(): { x: number; y: number; width: number; height: number }; getPosition(): [number, number] };
const globals = globalThis as typeof globalThis & {
  __fetchHost?: {
    windows: Record<string, MockWindow>;
    fullscreen: string;
    observer?: (value: string) => void;
    released: string[];
    disposed: string[];
    hold?: Promise<void>;
    invalidate?: () => void;
    throwBall?: () => void;
    events: Array<{ name: string; payload: { companionId: string } }>;
    displayQueries: number;
    confinement: { x: number; y: number; width: number; height: number } | null;
  };
};
const makeWindow = (): MockWindow => ({
  isDestroyed: () => false, isVisible: () => true,
  getBounds: () => ({ x: -400, y: 300, width: 100, height: 200 }),
  getPosition: () => [-400, 300],
});
globals.__fetchHost = { windows: { a: makeWindow(), b: makeWindow() }, fullscreen: "unknown", released: [], disposed: [], events: [], displayQueries: 0, confinement: null };

const mocks: Record<string, string> = {
  electron: `export const screen = { getCursorScreenPoint: () => ({x:200,y:0}), getDisplayNearestPoint: point => { globalThis.__fetchHost.displayQueries++; return {workArea:point.x < 0 ? {x:-1000,y:0,width:1000,height:800} : {x:0,y:0,width:1200,height:800}}; } };`,
  "@open-pets/pet-format/motion": `export const getMotionOutfitBindings = () => ({fetch:{ball:{file:"ball.webp"}}});`,
  "./app-state.js": `
    export const getAppStateSnapshot = () => ({pets:{installed:[{id:"a"},{id:"b"}]}});
    export const getCompanionSnapshot = () => ({companions:[{id:"a",petId:"a",visible:true},{id:"b",petId:"b",visible:true}]});
  `,
  "./companion-carriers.js": `export const getCompanionCarrier = id => ({getDefaultPetWindowForPlugins: () => globalThis.__fetchHost.windows[id]});`,
  "./confinement-manager.js": `export const getEffectiveConfinementBounds = () => globalThis.__fetchHost.confinement;`,
  "./pet-window.js": `export const getPetFetchBody = () => ({assets:{metadata:{version:2},ballUrls:{"ball.webp":"file:///ball.webp"}},outfitId:"default"});`,
  "./pet-window-effect.js": `export const clearPetWindowEffect = () => {};`,
  "./plugin-events-source.js": `export const emitPluginEvent = (name, payload) => globalThis.__fetchHost.events.push({ name, payload });`,
  "./logger.js": `export const info = () => {}; export const warn = () => {};`,
  "./window-tracker.js": `
    export const getFullscreenStatus = () => globalThis.__fetchHost.fullscreen;
    export const subscribeFullscreenStatus = callback => { globalThis.__fetchHost.observer = callback; callback(globalThis.__fetchHost.fullscreen); return () => { if (globalThis.__fetchHost.observer === callback) globalThis.__fetchHost.observer = undefined; }; };
  `,
  "./pet-motion-engine.js": `
    export const motionAcquirePlay = () => true;
    export const motionReleasePlay = id => globalThis.__fetchHost.released.push(id);
    export const motionMovePlay = async () => {};
  `,
  "./pet-fetch-playback.js": `
    export async function createPetFetchPlayback(_window, invalidate) {
      if (globalThis.__fetchHost.hold) await globalThis.__fetchHost.hold;
      globalThis.__fetchHost.invalidate = invalidate;
      return {
        revision: "r", ballUrl: "file:///ball.webp", ballSize: { width: 20, height: 20 },
        pickupOffset: { x: 50, y: 100 }, releaseOffset: { x: 50, y: 100 },
        async start(stage) {
          const finite = stage === "pickup" || stage === "release";
          return { finished: finite ? Promise.resolve("completed") : new Promise(() => {}), cancel() {} };
        },
        dispose() { globalThis.__fetchHost.disposed.push("playback"); },
      };
    }
  `,
  "./pet-fetch-ball-window.js": `
    export async function createFetchBallWindow({ beginDrag, endDrag }) {
      globalThis.__fetchHost.throwBall = () => { beginDrag(); endDrag(); };
      return { show() {}, move() {}, hide() {}, dispose() { globalThis.__fetchHost.disposed.push("ball"); } };
    }
  `,
};
const urls = Object.fromEntries(Object.entries(mocks).map(([key, source]) => [key, `data:text/javascript,${encodeURIComponent(source)}`]));
register(`data:text/javascript,${encodeURIComponent(`
  const mocks = ${JSON.stringify(urls)};
  export async function resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(mocks, specifier)) return {url:mocks[specifier],shortCircuit:true};
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);

const game = await import("../src/pet-fetch.js");
await game.startPetFetch("a");
assert.equal(globals.__fetchHost.displayQueries, 1);
assert.equal(game.getPetFetchMenuState("a").active, true);
await game.startPetFetch("b");
assert.equal(game.getPetFetchMenuState("a").active, false);
assert.equal(game.getPetFetchMenuState("b").active, true);
game.endPetFetch("a");
assert.equal(game.getPetFetchMenuState("b").active, true);
assert.deepEqual(globals.__fetchHost.released, ["a"]);
globals.__fetchHost.observer!("fullscreen");
assert.equal(game.getPetFetchMenuState("b").active, false);
assert.deepEqual(globals.__fetchHost.released, ["a", "b"]);
assert.deepEqual(globals.__fetchHost.disposed, ["playback", "ball", "playback", "ball"]);
globals.__fetchHost.fullscreen = "fullscreen";
await assert.rejects(game.startPetFetch("a"));
globals.__fetchHost.fullscreen = "unknown";
let finishPending!: () => void;
globals.__fetchHost.hold = new Promise<void>((resolve) => { finishPending = resolve; });
const oldStart = game.startPetFetch("a");
globals.__fetchHost.hold = undefined;
await game.startPetFetch("b");
finishPending();
await assert.rejects(oldStart);
assert.equal(game.getPetFetchMenuState("b").active, true);
game.shutdownPetFetch();
await game.startPetFetch("b");
globals.__fetchHost.invalidate!();
assert.equal(game.getPetFetchMenuState("b").active, false);
globals.__fetchHost.windows.a = { ...makeWindow(), isVisible: () => false };
await assert.rejects(game.startPetFetch("a"));
assert.equal(game.getPetFetchMenuState("a").supported, false);
globals.__fetchHost.windows.a = makeWindow();
globals.__fetchHost.confinement = { x: -450, y: 250, width: 50, height: 100 };
await assert.rejects(game.startPetFetch("a"), /Not enough space/);
assert.deepEqual(globals.__fetchHost.events, [], "starting and cancelling games does not count as play");
globals.__fetchHost.confinement = null;
await game.startPetFetch("a");
try {
  globals.__fetchHost.throwBall!();
  const deadline = Date.now() + 1_000;
  while (globals.__fetchHost.events.length === 0 && Date.now() < deadline) {
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
  }
  assert.deepEqual(globals.__fetchHost.events, [{ name: "pet:fetchCompleted", payload: { companionId: "a" } }]);
} finally {
  game.shutdownPetFetch();
}
