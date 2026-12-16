import assert from "node:assert/strict";

import { createPetCarrierSurface, type PetCarrierSurfacePort } from "../../src/pets/pet-carrier-surface.js";

function createPort() {
  let bounds = { x: 600, y: 700, width: 200, height: 200 };
  const changes: typeof bounds[] = [];
  const port: PetCarrierSurfacePort = {
    getBounds: () => bounds,
    getWorkArea: () => undefined,
    getCollapsedSize: () => ({ width: 200, height: 200 }),
    getScaledSpriteHeight: () => 156,
    applyBounds: (next) => { bounds = { ...next }; changes.push(bounds); },
    interruptActivity: () => {},
    publishPanelState: () => {},
    refreshInput: () => {},
    activate: () => {},
    onListenerError: (error) => { throw error; },
  };
  return {
    port,
    changes,
    bounds: () => bounds,
    move: (x: number, y: number) => { bounds = { ...bounds, x, y }; },
  };
}

const a = createPort();
const b = createPort();
const surfaceA = createPetCarrierSurface(a.port);
const surfaceB = createPetCarrierSurface(b.port);
surfaceB.openSession(268);
surfaceB.setSessionMeasuredHeight(700);
assert.equal(surfaceA.getState(), "collapsed");
assert.equal(a.changes.length, 0);
assert.equal(b.bounds().height, 700);

// A user move while expanded must be reflected in the collapse anchor.
b.move(400, 100);
const beforeCollapse = b.bounds();
surfaceB.closeSession();
assert.equal(b.bounds().x + b.bounds().width / 2, beforeCollapse.x + beforeCollapse.width / 2);
assert.equal(b.bounds().y + b.bounds().height, beforeCollapse.y + beforeCollapse.height);

surfaceB.openSession(268);
surfaceB.dispose();
const changesAfterDispose = b.changes.length;
surfaceB.setSessionMeasuredHeight(800);
assert.equal(b.changes.length, changesAfterDispose);
assert.equal(surfaceA.getState(), "collapsed");
