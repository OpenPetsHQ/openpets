import type { PetModelPlayer } from "./pet-model-player.js";
import type { PetMotionPlayer } from "./pet-motion-player.js";

/**
 * Plays 3D pets through the live 3D player and everything else as artwork. A
 * 3D pet also carries a still of every clip, so it stays usable on a computer
 * that cannot draw 3D.
 */
export function createPetPlayerRouter(flat: PetMotionPlayer, model: PetModelPlayer): PetMotionPlayer {
  let current: PetMotionPlayer | PetModelPlayer = flat;

  /** The old picture stays until the next one is there to take its place. */
  function use(next: PetMotionPlayer | PetModelPlayer): void {
    if (current === next) return;
    current.clear();
    current = next;
  }

  async function playFlat(...[appearance, clipId, callbacks]: Parameters<PetMotionPlayer["play"]>): Promise<void> {
    model.stop();
    await flat.play(appearance, clipId, {
      ...callbacks,
      onStarted() {
        use(flat);
        callbacks.onStarted();
      },
    });
  }

  return {
    async play(appearance, clipId, callbacks) {
      if (!model.canPlay(appearance)) {
        await playFlat(appearance, clipId, callbacks);
        return;
      }
      flat.stop();
      await model.play(appearance, clipId, {
        ...callbacks,
        onStarted() {
          use(model);
          callbacks.onStarted();
        },
        onFailed(error) {
          if (model.canPlay(appearance)) callbacks.onFailed(error);
          else void playFlat(appearance, clipId, callbacks);
        },
      });
    },
    stop() {
      flat.stop();
      model.stop();
    },
    clear() {
      flat.clear();
      model.clear();
    },
    setPaused(value) {
      flat.setPaused(value);
      model.setPaused(value);
    },
    setSpeed(value) {
      flat.setSpeed(value);
      model.setSpeed(value);
    },
    clipDurationMs: (appearance, clipId) => flat.clipDurationMs(appearance, clipId),
    remaining: () => current.remaining(),
    mount: () => current.mount(),
    hitTest: (x, y) => current.hitTest(x, y),
    readArtwork: () => current.readArtwork(),
    dispose() {
      flat.dispose();
      model.dispose();
    },
  };
}
