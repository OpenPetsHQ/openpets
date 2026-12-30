import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateMotionLayout, motionLayoutCssVariables } from "../../src/pets/pet-motion-layout.js";
import { createPetContentStageController, type PetContentStageOptions } from "../../src/preload/pet/pet-content-stage.js";
const createStage = (doc: unknown, options?: Record<string, unknown>) =>
  createPetContentStageController(
    doc as Parameters<typeof createPetContentStageController>[0],
    options as PetContentStageOptions | undefined,
  );
type Stage = { motion?: boolean; name?: string; querySelector(selector: string): unknown; replaceWith(next: Stage): void };
function fixture(initialMotion = false) {
  const commits: Array<{ token: string; presentationId: string | null; outfitId: string | null }> = [];
  const errors: unknown[] = [];
  const images: Array<{ onload: (() => void) | null; onerror: (() => void) | null; src: string; decode(): Promise<void> }> = [];
  const sprite = { matches: () => true };
  const hostStyle = { textContent: "old-style", setAttribute() {} };
  let applied = 0;
  let motion = initialMotion;
  let currentStage: Stage = { name: "old", querySelector: () => null, replaceWith(next: Stage) { motion = next.motion ?? false; currentStage = next; } };
  const document = {
    documentElement: { dataset: { flipX: "false", paused: "false" } as Record<string, string>, lang: "en" },
    head: { querySelector: () => hostStyle },
    querySelector(selector: string) {
      if (selector === ".stage") return currentStage;
      if (selector === ".pet-shell .sprite[data-motion-body]") return motion ? {} : null;
      return null;
    },
    importNode(candidate: { motion: boolean; name: string }) {
      const next = { ...candidate, replaceWith: currentStage.replaceWith, querySelector(selector: string) {
        if (selector === ".pet-shell .sprite[data-motion-body]") return next.motion ? sprite : null;
        if (selector === ".pet-shell .installed-sprite, .pet-shell .sprite") return next.motion ? null : sprite;
        return null;
      } };
      return next;
    },
  };
  const controller = createStage(document, {
    parseDocument(html: string) { return { documentElement: { lang: "en", dataset: { paused: "true", flipX: "true" } }, head: { querySelectorAll: () => [{ textContent: `css-${html}` }] }, querySelector: () => ({ motion: html.startsWith("motion"), name: html }) }; },
    createStyleSheet() { return { replaceSync() {}, cssRules: [{ selectorText: ".sprite", style: { backgroundImage: 'url("file:///pet.webp")' } }] }; },
    createImage() { const image = { onload: null, onerror: null, src: "", decode: () => Promise.resolve() }; images.push(image); return image; },
    onCommit: (payload: typeof commits[number]) => commits.push(payload), onError: (error: unknown) => errors.push(error),
  });
  const appearance = (id: string) => ({ assets: { snapshotId: id }, presentationId: id, outfitId: "default" });
  if (initialMotion) controller.motionPresented(appearance("old-snapshot"));
  function replace(html: string, token: string, id: string | null = null) { controller.replaceStage({ documentHtml: html, contentCommitToken: token, motionSnapshotId: id, motionPresentationId: id, motionOutfitId: id ? "default" : null }, () => { applied += 1; }); }
  return { controller, replace, appearance, commits, errors, images, getApplied: () => applied, getMotion: () => motion, getStage: () => currentStage.name, hostStyle, document };
}

test("visible Motion HUD commits immediately without waiting for another frame", () => {
  const f = fixture(true); f.replace("motion-hud", "hud", "old-snapshot");
  assert.equal(f.getApplied(), 1); assert.equal(f.getStage(), "motion-hud");
  assert.equal(f.hostStyle.textContent, "css-motion-hud"); assert.equal(f.document.documentElement.dataset.flipX, "true");
  assert.deepEqual(f.commits, [{ token: "hud", presentationId: "old-snapshot", outfitId: "default" }]);
});

test("replacement retains old stage, dimensions and attributes until matching frame", () => {
  const f = fixture(true); f.replace("motion-new-geometry", "new", "new-snapshot");
  assert.equal(f.getStage(), "old"); assert.equal(f.hostStyle.textContent, "old-style");
  assert.equal(f.document.documentElement.dataset.flipX, "false"); assert.deepEqual(f.commits, []);
  assert.equal(f.controller.prepareMotionPresentation(f.appearance("old-snapshot")), true);
  f.controller.motionPresented(f.appearance("old-snapshot")); assert.equal(f.getStage(), "old"); assert.deepEqual(f.commits, []);
  assert.equal(f.controller.prepareMotionPresentation(f.appearance("new-snapshot")), true);
  assert.equal(f.getStage(), "motion-new-geometry"); assert.deepEqual(f.commits, []);
  f.controller.motionPresented(f.appearance("new-snapshot")); assert.deepEqual(f.commits, [{ token: "new", presentationId: "new-snapshot", outfitId: "default" }]);
});

test("failed Classic artwork leaves existing Motion body and styles intact", () => {
  const f = fixture(true); f.replace("classic-broken", "token"); f.images[0]!.onerror!();
  assert.equal(f.getMotion(), true); assert.equal(f.hostStyle.textContent, "old-style"); assert.equal(f.getApplied(), 0); assert.deepEqual(f.commits, []); assert.equal(f.errors.length, 1);
});

test("superseded Classic decode cannot apply or commit", async () => {
  const f = fixture(true); f.replace("classic-old", "old"); const stale = f.images[0]!.onload!; f.replace("classic-new", "new"); stale(); await Promise.resolve();
  assert.equal(f.getMotion(), true); f.images[1]!.onload!(); await Promise.resolve();
  assert.equal(f.getMotion(), false); assert.equal(f.getApplied(), 1); assert.deepEqual(f.commits, [{ token: "new", presentationId: null, outfitId: null }]);
});

test("Classic remains visible until a new Motion frame and stale candidates never commit", () => {
  const f = fixture(false); f.replace("motion-old", "old", "one"); f.replace("motion-new", "new", "two");
  assert.equal(f.getStage(), "old"); assert.equal(f.controller.prepareMotionPresentation(f.appearance("one")), false); assert.deepEqual(f.commits, []);
  assert.equal(f.controller.prepareMotionPresentation(f.appearance("two")), true); assert.equal(f.getStage(), "motion-new");
  assert.deepEqual(f.commits, []); f.controller.motionPresented(f.appearance("two")); assert.deepEqual(f.commits, [{ token: "new", presentationId: "two", outfitId: "default" }]);
  f.controller.dispose();
});

test("different outfits sharing one snapshot commit only their matching presentation", () => {
  const f = fixture(false);
  const a = { assets: { snapshotId: "shared" }, presentationId: "a", outfitId: "default" };
  const b = { assets: { snapshotId: "shared" }, presentationId: "b", outfitId: "coat" };
  f.controller.replaceStage({ documentHtml: "motion-a", contentCommitToken: "a-token", motionSnapshotId: "shared", motionPresentationId: "a", motionOutfitId: "default" }, () => {});
  assert.equal(f.controller.prepareMotionPresentation(a), true);
  f.controller.motionPresented(a);
  f.controller.replaceStage({ documentHtml: "motion-b", contentCommitToken: "b-token", motionSnapshotId: "shared", motionPresentationId: "b", motionOutfitId: "coat" }, () => {});
  assert.equal(f.getStage(), "motion-a");
  assert.equal(f.controller.prepareMotionPresentation(a), true);
  f.controller.motionPresented(a);
  assert.equal(f.getStage(), "motion-a");
  assert.equal(f.controller.prepareMotionPresentation(b), true);
  f.controller.motionPresented(b);
  assert.equal(f.getStage(), "motion-b");
  assert.deepEqual(f.commits, [{ token: "a-token", presentationId: "a", outfitId: "default" }, { token: "b-token", presentationId: "b", outfitId: "coat" }]);
  f.controller.dispose();
});

test("a remembered scale is fitted to candidate geometry before presentation", () => {
  const layoutInput = { geometry: { width: 4096, height: 4096, pixelsPerUnit: 1, footAnchor: { x: 512, y: 4096 } }, requestedScale: 0.75, windowWidth: 340, windowHeight: 420, hitboxBottomInset: 0, hitPadding: 8, groundInset: 28, flipped: false };
  const variables: Record<string, string> = {};
  const stage = { style: { setProperty(name: string, value: string) { variables[name] = value; } }, querySelector: () => sprite, replaceWith() {} };
  const sprite = { style: { transform: "" }, hasAttribute: () => true, getAttribute: () => JSON.stringify(layoutInput), closest: () => stage };
  let current: typeof stage | null = null;
  const document = {
    documentElement: { dataset: {}, lang: "en" },
    head: { querySelector: () => ({ textContent: "", setAttribute() {} }) },
    body: { firstChild: null, insertBefore(next: typeof stage) { current = next; } },
    querySelector(selector: string) { return selector === ".stage" ? current : current ? sprite : null; },
    importNode: () => stage,
  };
  let applied = false;
  const controller = createStage(document, {
    parseDocument: () => ({ documentElement: { dataset: {}, lang: "en" }, head: { querySelectorAll: () => [] }, querySelector: () => stage }),
  });
  controller.setScaleOverride(2);
  controller.replaceStage({ documentHtml: "motion", contentCommitToken: "one", motionSnapshotId: "one", motionPresentationId: "one", motionOutfitId: "default" }, () => { applied = true; });
  assert.equal(applied, false);
  assert.equal(controller.prepareMotionPresentation({ assets: { snapshotId: "one" }, presentationId: "one", outfitId: "default" }), true);
  assert.equal(applied, true);
  assert.deepEqual(variables, motionLayoutCssVariables(calculateMotionLayout({ ...layoutInput, requestedScale: 2 })));
  assert.equal(sprite.style.transform, "");
  controller.dispose();
});

test("pinned HUD height lifts pet feet above the card and tracks resize until dispose", () => {
  const layoutInput = {
    geometry: { width: 1024, height: 1024, pixelsPerUnit: 1, footAnchor: { x: 512, y: 980 } },
    requestedScale: 1,
    windowWidth: 340,
    windowHeight: 420,
    hitboxBottomInset: 0,
    hitPadding: 8,
    groundInset: 28,
    flipped: false,
  };
  let pinnedHeight = 68;
  const pinnedBubble = { getBoundingClientRect: () => ({ height: pinnedHeight }) };
  const variables: Record<string, string> = {};
  const observerCallbacks: Array<() => void> = [];
  let observedTarget: unknown = null;
  let disconnectCount = 0;

  class FakeResizeObserver {
    constructor(cb: () => void) {
      observerCallbacks.push(cb);
    }
    observe(target: unknown) {
      observedTarget = target;
    }
    disconnect() {
      disconnectCount += 1;
    }
  }

  const stage = {
    classList: { contains: (name: string) => name === "has-pinned" },
    style: { setProperty(name: string, value: string) { variables[name] = value; } },
    querySelector(selector: string) {
      if (selector === ".bubble.is-pinned") return pinnedBubble;
      return sprite;
    },
    replaceWith() {},
  };
  const sprite = {
    style: { transform: "" },
    hasAttribute: (name: string) => name === "data-motion-body",
    getAttribute: () => JSON.stringify(layoutInput),
    closest: () => stage,
  };
  const rootVariables: Record<string, string> = {};
  const reportedHudLayouts: Array<{ lift: number | null; hudHeight: number | null }> = [];
  const document = {
    documentElement: {
      dataset: {},
      lang: "en",
      style: {
        setProperty(name: string, value: string) { rootVariables[name] = value; },
        removeProperty(name: string) { delete rootVariables[name]; },
      },
    },
    head: { querySelector: () => ({ textContent: "", setAttribute() {} }) },
    querySelector(selector: string) {
      if (selector === ".stage") return stage;
      if (selector === ".sprite, .installed-sprite") return sprite;
      return null;
    },
    importNode: () => stage,
  };

  const controller = createStage(document, {
    ResizeObserver: FakeResizeObserver,
    onPinnedHudLayout: (payload: { lift: number | null; hudHeight: number | null }) => {
      reportedHudLayouts.push(payload);
    },
  });

  controller.syncCurrentStage();

  // hudTop = 6 + 68 = 74, lift = 74 + 8 - 28 (ground line) = 54
  assert.equal(variables["--pinned-hud-lift"], "54px");
  assert.equal(rootVariables["--pinned-hud-lift"], "54px");
  assert.deepEqual(reportedHudLayouts, [{ lift: 54, hudHeight: 68 }]);
  assert.equal(observedTarget, pinnedBubble);
  const expectedInitial = motionLayoutCssVariables(
    calculateMotionLayout({ ...layoutInput, hitboxBottomInset: 54 }),
  );
  assert.equal(variables["--motion-hitbox-bottom"], expectedInitial["--motion-hitbox-bottom"]);

  // Grow the pinned HUD (e.g. a 4-stat card) and fire ResizeObserver
  pinnedHeight = 104;
  observerCallbacks[0]!();
  assert.equal(variables["--pinned-hud-lift"], "90px");
  assert.equal(rootVariables["--pinned-hud-lift"], "90px");
  assert.deepEqual(reportedHudLayouts, [{ lift: 54, hudHeight: 68 }, { lift: 90, hudHeight: 104 }]);
  const expectedGrown = motionLayoutCssVariables(
    calculateMotionLayout({ ...layoutInput, hitboxBottomInset: 90 }),
  );
  assert.equal(variables["--motion-hitbox-bottom"], expectedGrown["--motion-hitbox-bottom"]);

  controller.dispose();
  assert.equal(disconnectCount, 1);
});

test("a bubble enters once and stays steady while its content updates", () => {
  type Attributes = Record<string, string>;
  const createBubble = (attributes: Attributes) => ({
    getAttribute: (name: string) => attributes[name] ?? null,
    setAttribute(name: string, value: string) { attributes[name] = value; },
    isEntering: () => attributes["data-bubble-continued"] === undefined,
  });
  type Bubble = ReturnType<typeof createBubble>;
  const createBubbleStage = (pinned: Bubble, speech: Bubble | null) => ({
    querySelector(selector: string) {
      if (selector === ".bubble.is-pinned") return pinned;
      if (selector === ".bubble:not(.is-pinned)") return speech;
      if (selector === ".pet-shell .sprite[data-motion-body]") return {};
      return null;
    },
    replaceWith(next: unknown) { current = next; },
  });
  let current: unknown = null;
  let incoming: unknown = null;
  const document = {
    documentElement: { dataset: {}, lang: "en" },
    head: { querySelector: () => ({ textContent: "", setAttribute() {} }) },
    body: { firstChild: null, insertBefore(next: unknown) { current = next; } },
    querySelector: (selector: string) => selector === ".stage" ? current : null,
    importNode: () => incoming,
  };
  const controller = createStage(document, {
    parseDocument: () => ({ documentElement: { dataset: {}, lang: "en" }, head: { querySelectorAll: () => [] }, querySelector: () => ({}) }),
  });
  controller.motionPresented({ assets: { snapshotId: "pet" }, presentationId: "pet", outfitId: "default" });
  const show = (pinnedToken: string, speechToken: string | null) => {
    const pinned = createBubble({ "data-bubble-token": pinnedToken });
    const speech = speechToken === null ? null : createBubble({ "data-dismiss-token": speechToken });
    incoming = createBubbleStage(pinned, speech);
    controller.replaceStage({ documentHtml: "motion", motionSnapshotId: "pet", motionPresentationId: "pet", motionOutfitId: "default" });
    return { pinnedEnters: pinned.isEntering(), speechEnters: speech?.isEntering() };
  };

  assert.deepEqual(show("timer", null), { pinnedEnters: true, speechEnters: undefined });
  assert.deepEqual(show("timer", "hello"), { pinnedEnters: false, speechEnters: true });
  assert.deepEqual(show("timer", "hello"), { pinnedEnters: false, speechEnters: false });
  assert.deepEqual(show("resources", "goodbye"), { pinnedEnters: true, speechEnters: true });
  controller.dispose();
});
