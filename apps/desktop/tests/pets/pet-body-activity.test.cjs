const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createPetBodyCoordinator } = require('../../src/pet-body-coordinator.cjs');
const { createNativePetActivityPlayer } = require('../../src/pet-activity-player.cjs');

function fixture(classic = false) {
  const calls = [];
  const bodyResults = [];
  const activityResults = [];
  const visibility = [];
  const external = [];
  const stops = [];
  const player = {
    play(appearance, clip, callbacks) { calls.push({ appearance, clip, callbacks }); },
    stop() {}, clear() {}, setPaused() {}, remaining: () => 1000, mount() {}, hitTest: () => true, dispose() {},
  };
  const coordinator = createPetBodyCoordinator({
    player, now: () => 0, random: () => 0, onResult: result => bodyResults.push(result),
    onActivityResult: result => activityResults.push(result),
    playExternalActivity: (command, callback) => external.push({ command, callback }),
    stopExternalActivity: generation => stops.push(generation),
    onVisibility: state => visibility.push(state),
    getBindings: metadata => metadata.bindings,
  });
  const appearance = {
    presentationId: 'presentation', outfitId: 'default', reason: 'initial',
    assets: { snapshotId: 'snapshot', metadata: {
      animations: { idle: { play: 'loop', loop: 'idle' }, alternate: { play: 'loop', loop: 'alternate' }, wave: { play: 'once', intro: 'intro', clip: 'wave', outro: 'outro' }, run: { play: 'loop', loop: 'run' }, work: { play: 'loop', loop: 'work' } },
      bindings: { idle: [{ animation: 'idle' }, { animation: 'alternate' }], contexts: { working: [{ animation: 'work' }] }, movement: { left: 'run', right: 'run' }, events: {} }, clips: {},
      activities: [{ id: 'test', outfitId: 'default', animation: 'wave' }],
    }, verifiedClips: {} },
  };
  const input = { epoch: 'epoch', revision: 1, context: 'idle', paused: false, suspended: false };
  coordinator.update({ input, motion: classic ? null : appearance });
  if (!classic) calls.at(-1).callbacks.onStarted();
  const target = { epoch: 'epoch', snapshotId: 'snapshot', presentationId: 'presentation', outfitId: 'default' };
  const motion = generation => ({ kind: 'play', origin: 'user', format: 'motion', generation, activityId: 'test', target, animation: 'wave' });
  const strip = generation => ({ kind: 'play', origin: 'user', format: 'classic', generation, activityId: 'test', imageUrl: 'data:image/webp;base64,AA==', frameCount: 4, fps: 4, scale: 1 });
  const update = (revision, overrides = {}, nextAppearance = classic ? null : appearance) => coordinator.update({ input: { ...input, revision, ...overrides }, motion: nextAppearance });
  return { coordinator, calls, bodyResults, activityResults, visibility, external, stops, motion, strip, update, appearance };
}

test('semantic states use only v2 declared art and clearing restores the latest context', () => {
  const f = fixture();
  f.appearance.assets.metadata.version = 1;
  f.update(2, { context: 'working' });
  assert.equal(f.calls.at(-1).clip, 'work');
  f.update(3, { context: 'working', semanticState: 'listening' });
  assert.equal(f.calls.at(-1).clip, 'idle');
  f.appearance.assets.metadata.version = 2;
  delete f.appearance.assets.metadata.bindings.contexts;
  delete f.appearance.assets.metadata.bindings.events;
  f.appearance.assets.metadata.bindings.states = {
    processing: [{ animation: 'work' }],
    speaking: [{ animation: 'alternate' }],
  };
  f.update(4, { context: 'working', semanticState: 'speaking' });
  assert.equal(f.calls.at(-1).clip, 'alternate');
  f.update(5, { context: 'idle', semanticState: 'speaking' });
  f.update(6, { context: 'working', semanticState: null });
  assert.equal(f.calls.at(-1).clip, 'work');
  f.coordinator.dispose();
});

test('semantic state changes do not interrupt a user activity', () => {
  const f = fixture();
  assert.equal(f.coordinator.startActivity(f.motion(1)), true);
  f.calls.at(-1).callbacks.onStarted();
  f.update(2, { semanticState: 'speaking' });
  assert.deepEqual(f.activityResults.map(result => result.outcome), ['started']);
  f.calls.at(-1).callbacks.onEnd();
  assert.equal(f.calls.at(-1).clip, 'wave');
  f.coordinator.dispose();
});

test('a resting loop plays its wake-up clip when the pet returns to idle', () => {
  const f = fixture();
  const metadata = f.appearance.assets.metadata;
  metadata.version = 2;
  metadata.animations.sleep = {
    play: 'loop',
    intro: 'lie-down',
    loop: 'sleep',
    outro: 'wake-up',
  };
  metadata.bindings.states = { resting: [{ animation: 'sleep' }] };

  f.update(2, { semanticState: 'resting' });
  f.calls.at(-1).callbacks.onStarted();
  f.calls.at(-1).callbacks.onEnd();
  assert.equal(f.calls.at(-1).clip, 'sleep');

  f.update(3);
  const wakeUp = f.calls.at(-1);
  assert.equal(wakeUp.clip, 'wake-up');
  f.update(4);
  assert.equal(f.calls.at(-1), wakeUp, 'an unchanged idle context must let waking finish');
  wakeUp.callbacks.onEnd();
  assert.equal(f.calls.at(-1).clip, 'idle');

  f.coordinator.dispose();
});

test('a resting loop plays its wake-up clip when updated explicitly to semantic idle', () => {
  const f = fixture();
  const metadata = f.appearance.assets.metadata;
  metadata.version = 2;
  metadata.animations.sleep = {
    play: 'loop',
    intro: 'lie-down',
    loop: 'sleep',
    outro: 'wake-up',
  };
  metadata.bindings.states = { resting: [{ animation: 'sleep' }] };

  f.update(2, { semanticState: 'resting' });
  f.calls.at(-1).callbacks.onStarted();
  f.calls.at(-1).callbacks.onEnd();
  assert.equal(f.calls.at(-1).clip, 'sleep');

  f.update(3, { semanticState: 'idle' });
  const wakeUp = f.calls.at(-1);
  assert.equal(wakeUp.clip, 'wake-up');
  wakeUp.callbacks.onEnd();
  assert.equal(f.calls.at(-1).clip, 'idle');

  f.coordinator.dispose();
});

test('fetch stages use the existing player and release settles after the replacement frame', () => {
  const f = fixture();
  f.appearance.assets.metadata.version = 2;
  f.appearance.assets.metadata.bindings.fetch = {
    pickup: 'wave', release: 'wave', carryLeft: 'run', carryRight: 'run',
    ball: { file: 'ball.webp', width: 10, height: 10, pickup: { x: 1, y: 1 }, release: { x: 2, y: 2 } },
  };
  const action = (id, stage) => ({ id, stage, snapshotId: 'snapshot', presentationId: 'presentation', outfitId: 'default' });
  f.update(2, { semanticState: 'speaking', fetchAction: action('chase', 'chaseLeft') });
  assert.equal(f.calls.at(-1).clip, 'run');
  f.calls.at(-1).callbacks.onStarted();
  f.update(3, { semanticState: 'speaking', fetchAction: action('pickup', 'pickup') });
  assert.equal(f.bodyResults.filter(result => result.intentId === 'chase').at(-1).outcome, 'cancelled');
  assert.equal(f.calls.at(-1).clip, 'intro');
  f.calls.at(-1).callbacks.onStarted();
  f.calls.at(-1).callbacks.onEnd();
  f.calls.at(-1).callbacks.onEnd();
  f.calls.at(-1).callbacks.onEnd();
  assert.equal(f.bodyResults.filter(result => result.intentId === 'pickup').at(-1).outcome, 'completed');
  f.update(4, { semanticState: 'resting', fetchAction: action('carry', 'carryRight') });
  f.calls.at(-1).callbacks.onStarted();
  f.update(5, { semanticState: 'resting', fetchAction: action('release', 'release') });
  f.calls.at(-1).callbacks.onStarted();
  f.calls.at(-1).callbacks.onEnd();
  f.calls.at(-1).callbacks.onEnd();
  f.calls.at(-1).callbacks.onEnd();
  assert.equal(f.bodyResults.filter(result => result.intentId === 'release').at(-1).outcome, 'started');
  assert.equal(f.calls.at(-1).clip, 'idle');
  f.calls.at(-1).callbacks.onStarted();
  assert.equal(f.bodyResults.filter(result => result.intentId === 'release').at(-1).outcome, 'completed');
  f.coordinator.dispose();
});

test('flipped fetch directions swap and direct drag cancels without replay', () => {
  const f = fixture();
  f.appearance.assets.metadata.version = 2;
  f.appearance.assets.metadata.bindings.movement = { left: 'run', right: 'work' };
  f.appearance.assets.metadata.bindings.fetch = { pickup: 'wave', release: 'wave', carryLeft: 'run', carryRight: 'work' };
  f.coordinator.setFlipped(true);
  const action = { id: 'fetch', stage: 'carryLeft', snapshotId: 'snapshot', presentationId: 'presentation', outfitId: 'default' };
  f.update(2, { fetchAction: action });
  assert.equal(f.calls.at(-1).clip, 'work');
  f.coordinator.setDragDirection('run-left');
  assert.equal(f.bodyResults.filter(result => result.intentId === 'fetch').at(-1).outcome, 'cancelled');
  f.coordinator.setDragDirection(null);
  f.update(3, { fetchAction: action });
  assert.notEqual(f.calls.at(-1).clip, 'work');
  f.coordinator.dispose();
});

for (const semanticState of ['speaking', 'resting']) {
  test(`automatic activity yields to held ${semanticState} even without artwork`, () => {
    const f = fixture();
    f.appearance.assets.metadata.version = 2;
    f.update(2, { semanticState });
    const current = f.calls.at(-1);
    assert.equal(f.coordinator.startActivity({ ...f.motion(1), origin: 'automatic' }), false);
    assert.equal(f.calls.at(-1), current);
    assert.equal(f.activityResults.at(-1).outcome, 'cancelled');
    f.coordinator.dispose();
  });
}

test('new semantic claim cancels a running automatic activity', () => {
  const f = fixture();
  assert.equal(f.coordinator.startActivity({ ...f.motion(1), origin: 'automatic' }), true);
  const old = f.calls.at(-1).callbacks;
  old.onStarted();
  f.update(2, { semanticState: 'speaking' });
  old.onEnd();
  assert.deepEqual(f.activityResults.map(result => result.outcome), ['started', 'cancelled']);
  f.coordinator.dispose();
});

test('user activity survives semantic release over an unchanged working context', () => {
  const f = fixture();
  f.update(2, { context: 'working', semanticState: 'speaking' });
  assert.equal(f.coordinator.startActivity(f.motion(1)), true);
  f.calls.at(-1).callbacks.onStarted();
  f.update(3, { context: 'working', semanticState: null });
  assert.deepEqual(f.activityResults.map(result => result.outcome), ['started']);
  f.coordinator.dispose();
});

test('Classic automatic activity also yields to logical state without artwork', () => {
  const f = fixture(true);
  f.update(2, { semanticState: 'resting' });
  assert.equal(f.coordinator.startActivity({ ...f.strip(1), origin: 'automatic' }), false);
  assert.equal(f.external.length, 0);
  f.coordinator.dispose();
});

function semanticFixture(version = 2) {
  const f = fixture();
  f.appearance.assets.metadata.version = version;
  f.appearance.assets.metadata.id = 'cat';
  if (version === 1) f.appearance.assets.metadata.bindings.events.waving = [{ animation: 'wave' }];
  else {
    f.appearance.assets.metadata.bindings.actions = { greet: [{ animation: 'wave' }] };
    f.appearance.assets.metadata.bindings.states = { speaking: [{ animation: 'alternate' }] };
  }
  const action = { format: 'motion', id: 'request', actionId: 'greet', snapshotId: 'snapshot', presentationId: 'presentation', outfitId: 'default' };
  return { ...f, action };
}

for (const version of [1, 2]) {
  test(`Motion ${version} semantic action completes only after all authored phases`, () => {
    const f = semanticFixture(version);
    f.update(2, { semanticAction: f.action });
    assert.equal(f.calls.at(-1).clip, 'intro');
    const intro = f.calls.at(-1).callbacks;
    intro.onStarted();
    intro.onEnd();
    assert.equal(f.calls.at(-1).clip, 'wave');
    intro.onEnd();
    assert.equal(f.calls.at(-1).clip, 'wave');
    f.update(3, { semanticAction: f.action, semanticState: 'speaking' });
    f.calls.at(-1).callbacks.onEnd();
    assert.equal(f.calls.at(-1).clip, 'outro');
    assert.equal(f.bodyResults.filter(result => result.intentId === 'request' && result.outcome === 'completed').length, 0);
    f.calls.at(-1).callbacks.onEnd();
    assert.equal(f.bodyResults.filter(result => result.intentId === 'request' && result.outcome === 'completed').length, 1);
    assert.equal(f.calls.at(-1).clip, version === 1 ? 'idle' : 'alternate');
    f.coordinator.dispose();
  });
}

test('drag and user activity cancel semantic action without replay', () => {
  const f = semanticFixture();
  f.update(2, { semanticAction: f.action });
  const late = f.calls.at(-1).callbacks;
  f.coordinator.setDragDirection('run-left');
  late.onEnd();
  assert.deepEqual(f.bodyResults.filter(result => result.intentId === 'request').map(result => result.outcome), ['cancelled']);
  f.coordinator.setDragDirection(null);
  f.update(3, { semanticAction: f.action });
  assert.notEqual(f.calls.at(-1).clip, 'intro');
  const next = { ...f.action, id: 'next' };
  f.update(4, { semanticAction: next });
  assert.equal(f.coordinator.startActivity(f.motion(1)), true);
  assert.deepEqual(f.bodyResults.filter(result => result.intentId === 'next').map(result => result.outcome), ['cancelled']);
  f.coordinator.dispose();
});

test('ordinary movement waits for a semantic finite action to finish', () => {
  const f = semanticFixture();
  f.update(2, { semanticAction: f.action });
  const intro = f.calls.at(-1).callbacks;
  intro.onStarted();
  f.coordinator.setMotionState('run-left');
  assert.equal(f.calls.at(-1).clip, 'intro');
  intro.onEnd();
  f.calls.at(-1).callbacks.onEnd();
  f.calls.at(-1).callbacks.onEnd();
  assert.deepEqual(f.bodyResults.filter(result => result.intentId === 'request').map(result => result.outcome), ['started', 'completed']);
  assert.equal(f.calls.at(-1).clip, 'run');
  f.coordinator.dispose();
});

test('automatic activity cannot interrupt a semantic finite action; user play can', () => {
  const f = semanticFixture();
  f.update(2, { semanticAction: f.action });
  const semantic = f.calls.at(-1).callbacks;
  semantic.onStarted();
  assert.equal(f.coordinator.startActivity({ ...f.motion(1), origin: 'automatic' }), false);
  assert.equal(f.calls.at(-1).callbacks, semantic);
  assert.equal(f.coordinator.startActivity(f.motion(2)), true);
  assert.deepEqual(f.bodyResults.filter(result => result.intentId === 'request').map(result => result.outcome), ['started', 'cancelled']);
  f.update(3, { semanticState: 'speaking' });
  f.calls.at(-1).callbacks.onStarted();
  f.calls.at(-1).callbacks.onEnd();
  f.calls.at(-1).callbacks.onEnd();
  f.calls.at(-1).callbacks.onEnd();
  assert.equal(f.calls.at(-1).clip, 'alternate');
  f.coordinator.dispose();
});

test('semantic decode failure settles once and late callbacks are ignored', () => {
  const f = semanticFixture();
  f.update(2, { semanticAction: f.action });
  const callbacks = f.calls.at(-1).callbacks;
  callbacks.onFailed();
  callbacks.onEnd();
  assert.deepEqual(f.bodyResults.filter(result => result.intentId === 'request').map(result => result.outcome), ['failed']);
  f.coordinator.dispose();
});

test('appearance replacement cancels the old semantic action without replay', () => {
  const f = semanticFixture();
  f.update(2, { semanticAction: f.action });
  const callbacks = f.calls.at(-1).callbacks;
  const replacement = { ...f.appearance, presentationId: 'replacement', reason: 'scheduled' };
  f.update(3, { semanticAction: f.action }, replacement);
  callbacks.onEnd();
  assert.deepEqual(f.bodyResults.filter(result => result.intentId === 'request').map(result => result.outcome), ['cancelled']);
  f.coordinator.dispose();
});

function classicSemanticFixture() {
  let now = 0;
  let sequence = 0;
  const timers = new Map();
  const images = [];
  const results = [];
  const document = {
    querySelector: () => ({ appendChild() {} }),
    createElement: () => ({ style: {}, remove() {} }),
  };
  const native = createNativePetActivityPlayer({
    document, now: () => now,
    setTimeout(callback, delay) { const id = ++sequence; timers.set(id, { at: now + delay, callback }); return id; },
    clearTimeout(id) { timers.delete(id); },
    createImage() {
      const image = { src: '', naturalWidth: 4 * 192, naturalHeight: 208, onload: null, onerror: null };
      images.push(image);
      return image;
    },
  });
  const coordinator = createPetBodyCoordinator({
    player: { stop() {}, clear() {}, setPaused() {}, dispose() {}, hitTest() {} },
    now: () => now, random: () => 0, getBindings: () => ({}),
    onResult: result => results.push(result),
    playExternalActivity: native.play, stopExternalActivity: native.cancel,
  });
  const action = { format: 'classic', id: 'classic-1', actionId: 'pet:cat:dance', snapshotId: 'rev', presentationId: 'rev',
    outfitId: 'default', imageUrl: 'data:image/webp;base64,YQ==', frameCount: 4, fps: 4, scale: 1 };
  function update(revision, semanticAction = action, classicRevision = 'rev') {
    coordinator.update({ input: { epoch: 'epoch', revision, context: 'idle', classicRevision, semanticAction, paused: false, suspended: false }, motion: null });
  }
  function advance(delay) {
    const end = now + delay;
    while (true) {
      const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) break;
      timers.delete(next[0]); now = next[1].at; next[1].callback();
    }
    now = end;
  }
  update(1);
  return { coordinator, images, results, action, update, advance };
}

test('Classic semantic action uses native frame player and completes after the final frame', () => {
  const f = classicSemanticFixture();
  f.images[0].onload();
  assert.deepEqual(f.results.map(result => result.outcome), ['started']);
  f.advance(999);
  assert.equal(f.results.length, 1);
  f.advance(1);
  assert.deepEqual(f.results.map(result => result.outcome), ['started', 'completed']);
  f.update(2);
  assert.equal(f.images.length, 1);
  f.coordinator.dispose();
});

test('Classic semantic load failure, drag and stale callbacks settle without replay', () => {
  const failed = classicSemanticFixture();
  failed.images[0].onerror();
  assert.deepEqual(failed.results.map(result => result.outcome), ['failed']);
  failed.coordinator.dispose();
  const f = classicSemanticFixture();
  const late = f.images[0].onload;
  f.coordinator.setDragDirection('run-left');
  late();
  f.coordinator.setDragDirection(null);
  f.update(2);
  assert.deepEqual(f.results.map(result => result.outcome), ['cancelled']);
  assert.equal(f.images.length, 1);
  f.coordinator.dispose();
});

test('Classic semantic revision change and user play cancel prior operation', () => {
  const f = classicSemanticFixture();
  const late = f.images[0].onload;
  f.update(2, f.action, 'replacement');
  late();
  assert.deepEqual(f.results.map(result => result.outcome), ['cancelled']);
  const next = { ...f.action, id: 'classic-2', snapshotId: 'replacement', presentationId: 'replacement' };
  f.update(3, next, 'replacement');
  assert.equal(f.coordinator.startActivity({ kind: 'play', origin: 'user', format: 'classic', generation: 1, activityId: 'user', imageUrl: 'data:image/webp;base64,YQ==', frameCount: 4, fps: 4, scale: 1 }), true);
  assert.deepEqual(f.results.map(result => result.outcome), ['cancelled', 'cancelled']);
  f.coordinator.dispose();
});

test('motion reports first frame and completes only after all finite phases', () => {
  const f = fixture(); const initial = f.bodyResults.length;
  assert.equal(f.coordinator.startActivity(f.motion(1)), true);
  assert.equal(f.calls.at(-1).clip, 'intro'); assert.deepEqual(f.activityResults, []);
  f.calls.at(-1).callbacks.onStarted();
  assert.equal(f.activityResults.at(-1).outcome, 'started');
  f.calls.at(-1).callbacks.onEnd(); assert.equal(f.calls.at(-1).clip, 'wave');
  f.calls.at(-1).callbacks.onStarted(); f.calls.at(-1).callbacks.onEnd(); assert.equal(f.calls.at(-1).clip, 'outro');
  f.calls.at(-1).callbacks.onStarted(); assert.equal(f.activityResults.length, 1);
  f.calls.at(-1).callbacks.onEnd(); assert.deepEqual(f.activityResults.map(x => x.outcome), ['started', 'completed']);
  assert.deepEqual(f.activityResults[1], { format: 'motion', generation: 1, activityId: 'test', target: f.motion(1).target, outcome: 'completed' });
  assert.equal(f.bodyResults.slice(initial).some(x => x.presentationId === 'presentation' && x.outcome === 'completed'), false);
  assert.equal(f.visibility.some(x => x.activity === 'motion'), true);
  f.coordinator.dispose();
});

test('new scheduled appearance cancels before candidate starts; late callbacks ignored', () => {
  const f = fixture(); f.coordinator.startActivity(f.motion(1)); const callbacks = f.calls.at(-1).callbacks;
  callbacks.onStarted(); const replacement = { ...f.appearance, presentationId: 'new', reason: 'scheduled' };
  f.update(2, {}, replacement); callbacks.onEnd(); callbacks.onFailed(new Error('late'));
  assert.deepEqual(f.activityResults.map(x => x.outcome), ['started', 'cancelled']);
  assert.equal(f.bodyResults.some(x => x.presentationId === 'new' && x.outcome === 'deferred'), true);
  f.coordinator.dispose();
});

test('failed appearance refresh preserves retained activity; fresh retry cancels it before commit', () => {
  const f = fixture();
  const failed = { ...f.appearance, presentationId: 'failed', reason: 'manual' };
  f.update(2, {}, failed);
  assert.equal(f.calls.at(-1).appearance.presentationId, 'failed');
  f.calls.at(-1).callbacks.onFailed(new Error('decode'));
  assert.equal(f.bodyResults.at(-1).outcome, 'failed');

  assert.equal(f.coordinator.startActivity(f.motion(1)), true);
  f.calls.at(-1).callbacks.onStarted();
  const callsBeforeRefresh = f.calls.length;
  const bodyResultsBeforeRefresh = f.bodyResults.length;
  f.update(3, {}, failed);
  assert.equal(f.calls.length, callsBeforeRefresh);
  assert.equal(f.bodyResults.length, bodyResultsBeforeRefresh);
  assert.deepEqual(f.activityResults.map(x => [x.generation, x.outcome]), [[1, 'started']]);

  f.calls.at(-1).callbacks.onEnd();
  assert.equal(f.calls.at(-1).clip, 'wave');
  f.calls.at(-1).callbacks.onStarted();
  f.calls.at(-1).callbacks.onEnd();
  assert.equal(f.calls.at(-1).clip, 'outro');
  f.calls.at(-1).callbacks.onStarted();
  f.calls.at(-1).callbacks.onEnd();
  assert.deepEqual(f.activityResults.map(x => [x.generation, x.outcome]), [[1, 'started'], [1, 'completed']]);

  assert.equal(f.coordinator.startActivity(f.motion(2)), true);
  f.calls.at(-1).callbacks.onStarted();
  const retry = { ...failed, presentationId: 'retry' };
  f.update(4, {}, retry);
  assert.deepEqual(f.activityResults.map(x => [x.generation, x.outcome]), [[1, 'started'], [1, 'completed'], [2, 'started'], [2, 'cancelled']]);
  assert.equal(f.calls.at(-1).appearance.presentationId, 'retry');
  assert.equal(f.bodyResults.some(x => x.presentationId === 'retry' && x.outcome === 'started'), false);
  f.calls.at(-1).callbacks.onStarted();
  assert.equal(f.bodyResults.at(-1).presentationId, 'retry');
  assert.equal(f.bodyResults.at(-1).outcome, 'started');
  f.coordinator.dispose();
});

test('wrong target and cancelled generations cannot start', () => {
  const f = fixture(); f.coordinator.cancelActivity(2);
  assert.equal(f.coordinator.startActivity(f.motion(2)), false);
  assert.equal(f.coordinator.startActivity({ ...f.motion(3), target: { ...f.motion(3).target, outfitId: 'wrong' } }), false);
  assert.deepEqual(f.activityResults.map(x => x.outcome), ['cancelled']);
  assert.equal(f.coordinator.startActivity(f.motion(4)), true); f.coordinator.cancelActivity(4);
  f.calls.at(-2).callbacks.onStarted();
  assert.deepEqual(f.activityResults.map(x => x.outcome), ['cancelled', 'cancelled']);
  f.coordinator.dispose();
});

test('motion activity identity must resolve to the requested outfit animation', () => {
  const f = fixture();
  f.appearance.assets.metadata.animations.other = { play: 'once', clip: 'wave' };
  assert.equal(f.coordinator.startActivity({ ...f.motion(1), activityId: 'missing' }), false);
  assert.equal(f.coordinator.startActivity({ ...f.motion(2), animation: 'other' }), false);
  assert.deepEqual(f.activityResults.map(x => x.outcome), ['cancelled', 'cancelled']);
  assert.equal(f.coordinator.startActivity(f.motion(3)), true);
  f.coordinator.dispose();
});

test('motion activity uses exact outfit variant without default fallback', () => {
  const f = fixture();
  f.appearance.assets.metadata.activities[0].outfitVariants = [{ outfitId: 'coat', animation: 'coatWave' }];
  f.appearance.assets.metadata.animations.coatWave = { play: 'once', clip: 'wave' };
  const coat = { ...f.appearance, outfitId: 'coat', presentationId: 'coat-presentation' };
  f.update(2, {}, coat); f.calls.at(-1).callbacks.onStarted();
  const target = { ...f.motion(1).target, outfitId: 'coat', presentationId: 'coat-presentation' };
  assert.equal(f.coordinator.startActivity({ ...f.motion(1), target }), false);
  assert.equal(f.coordinator.startActivity({ ...f.motion(2), target, animation: 'coatWave' }), true);
  f.coordinator.dispose();
});

test('classic uses same arbiter and ignores stale external callbacks', () => {
  const f = fixture(true); assert.equal(f.coordinator.startActivity(f.strip(1)), true);
  const first = f.external[0].callback; first('started'); f.coordinator.setMotionState('run-left');
  assert.deepEqual(f.activityResults.map(x => x.outcome), ['started', 'cancelled']);
  f.coordinator.setMotionState('idle'); assert.equal(f.coordinator.startActivity(f.strip(2)), true);
  first('completed'); assert.equal(f.activityResults.length, 2);
  f.external[1].callback('started'); f.external[1].callback('completed');
  assert.deepEqual(f.activityResults.map(x => x.outcome), ['started', 'cancelled', 'started', 'completed']);
  assert.deepEqual(f.stops, [1, 2]); f.coordinator.dispose();
});

test('Classic admits activity after a stale working context and cancels on a new busy interruption', () => {
  const f = fixture(true);
  f.update(2, { context: 'working' });
  // The host has since cleared the transient display and badge; body context
  // remains persistent and does not represent Classic's current presentation.
  assert.equal(f.coordinator.startActivity(f.strip(1)), true);
  f.external[0].callback('started');
  f.update(3, { context: 'working' });
  assert.deepEqual(f.activityResults.map(x => x.outcome), ['started']);
  // The host cancels its reservation when a new busy presentation arrives,
  // including another reaction with the same persistent context.
  f.coordinator.cancelActivity(1);
  f.external[0].callback('completed');
  assert.deepEqual(f.activityResults.map(x => x.outcome), ['started', 'cancelled']);
  assert.deepEqual(f.stops, [1]);
  f.coordinator.dispose();
});

test('reduced motion cancels Classic activity and rejects subsequent activities', () => {
  const f = fixture(true);
  assert.equal(f.coordinator.startActivity(f.strip(1)), true);
  f.external[0].callback('started');
  f.coordinator.setReducedMotion(true);
  f.external[0].callback('completed');
  assert.deepEqual(f.activityResults.map(x => x.outcome), ['started', 'cancelled']);
  assert.equal(f.coordinator.startActivity(f.strip(2)), false);
  assert.deepEqual(f.activityResults.map(x => x.outcome), ['started', 'cancelled', 'cancelled']);
  assert.equal(f.coordinator.offerVariation(), false);
  f.coordinator.dispose();
});

test('body updates report acceptance for Classic epochs and reject stale revisions', () => {
  const f = fixture(true);
  const body = { epoch: 'epoch', revision: 1, context: 'idle', paused: false, suspended: false };
  assert.equal(f.coordinator.update({ input: body, motion: null }), false);
  assert.equal(f.coordinator.update({ input: { ...body, revision: 2 }, motion: null }), true);
  assert.equal(f.coordinator.update({ input: { ...body, epoch: 'next', revision: 0 }, motion: null }), true);
  f.coordinator.dispose();
});

test('reduced motion cancels a Motion activity and does not route its result as a body event', () => {
  const f = fixture();
  assert.equal(f.coordinator.startActivity(f.motion(1)), true);
  const old = f.calls.at(-1).callbacks;
  old.onStarted();
  f.coordinator.setReducedMotion(true);
  old.onEnd(); old.onFailed(new Error('stale'));
  assert.deepEqual(f.activityResults.map(x => x.outcome), ['started', 'cancelled']);
  assert.equal(f.bodyResults.some(x => x.intentId === 'test'), false);
  assert.equal(f.coordinator.startActivity(f.motion(2)), false);
  f.coordinator.dispose();
});

test('context preemption cancels activity and restores newest context', () => {
  const f = fixture(); f.coordinator.startActivity(f.motion(1));
  f.update(2, { context: 'working' });
  assert.equal(f.activityResults.at(-1).outcome, 'cancelled'); assert.equal(f.calls.at(-1).clip, 'work');
  f.coordinator.dispose();
});

test('variation waits for one loop boundary, returns to neutral idle, and is discarded by movement', () => {
  const f = fixture(); const idle = f.calls.at(-1).callbacks;
  assert.equal(f.coordinator.offerVariation(), true); assert.equal(f.coordinator.offerVariation(), false);
  idle.onEnd(); assert.equal(f.calls.at(-1).clip, 'alternate');
  assert.equal(f.coordinator.offerVariation(), false);
  f.calls.at(-1).callbacks.onEnd(); assert.equal(f.calls.at(-1).clip, 'idle');
  assert.equal(f.coordinator.offerVariation(), true); f.coordinator.setMotionState('run-left');
  f.coordinator.setMotionState('idle'); const restored = f.calls.at(-1); restored.callbacks.onEnd();
  assert.equal(f.calls.at(-1).clip, 'idle'); f.coordinator.dispose();
});

test('drag, plugin, pause and suspension cancel without reporting asset failure', () => {
  for (const interrupt of [
    f => f.coordinator.setDragDirection('run-left'),
    f => f.coordinator.setPlugin(true),
    f => f.update(2, { paused: true }),
    f => f.update(2, { suspended: true }),
  ]) {
    const f = fixture(); f.coordinator.startActivity(f.motion(1));
    const old = f.calls.at(-1).callbacks;
    interrupt(f); old.onStarted(); old.onFailed(new Error('stale decode'));
    assert.deepEqual(f.activityResults.map(x => x.outcome), ['cancelled']);
    f.coordinator.dispose();
  }
});

test('event preempts activity and decode failure does not poison later activity', () => {
  const f = fixture(); f.coordinator.startActivity(f.motion(1));
  f.calls.at(-1).callbacks.onFailed(new Error('decode'));
  assert.equal(f.activityResults.at(-1).outcome, 'failed');
  assert.equal(f.coordinator.startActivity(f.motion(2)), true);
  f.update(2, { event: { id: 'event', reaction: 'waving' } });
  assert.deepEqual(f.activityResults.map(x => x.outcome), ['failed', 'cancelled']);
  f.coordinator.dispose();
});

test('stale cancellation cannot stop a newer external generation', () => {
  const f = fixture(true); f.coordinator.startActivity(f.strip(1));
  f.coordinator.startActivity(f.strip(2)); f.coordinator.cancelActivity(1);
  f.external[1].callback('started'); f.external[1].callback('completed');
  assert.deepEqual(f.activityResults.map(x => [x.generation, x.outcome]), [[1, 'cancelled'], [2, 'started'], [2, 'completed']]);
  f.coordinator.dispose();
});

test('pending appearance blocks activity admission', () => {
  const f = fixture();
  f.update(2, {}, { ...f.appearance, presentationId: 'other', reason: 'scheduled' });
  assert.equal(f.coordinator.startActivity(f.motion(1)), false);
  assert.equal(f.activityResults.at(-1).outcome, 'cancelled');
  f.coordinator.dispose();
});

test('event decode failure does not disable an unrelated activity', () => {
  const f = fixture();
  f.appearance.assets.metadata.bindings.events.waving = [{ animation: 'wave' }];
  f.update(2, { event: { id: 'event', reaction: 'waving' } });
  f.calls.at(-1).callbacks.onFailed(new Error('event decode'));
  assert.equal(f.coordinator.startActivity(f.motion(1)), true);
  f.calls.at(-1).callbacks.onStarted();
  assert.equal(f.activityResults.at(-1).outcome, 'started');
  f.coordinator.dispose();
});

test('dragging a v2 pet with declared held art plays it in both directions, else movement', () => {
  const f = fixture();
  f.appearance.assets.metadata.version = 2;
  f.appearance.assets.metadata.animations.dangle = { play: 'loop', loop: 'dangle' };
  f.appearance.assets.metadata.bindings.held = 'dangle';
  f.update(2);
  f.coordinator.setDragDirection('run-right');
  assert.equal(f.calls.at(-1).clip, 'dangle');
  const playsBeforeSwing = f.calls.length;
  f.coordinator.setDragDirection('run-left');
  assert.equal(f.calls.length, playsBeforeSwing, 'swinging must not restart the held loop');
  f.coordinator.setDragDirection(null);
  delete f.appearance.assets.metadata.bindings.held;
  f.update(3);
  f.coordinator.setDragDirection('run-left');
  assert.equal(f.calls.at(-1).clip, 'run');
  f.coordinator.dispose();
});
