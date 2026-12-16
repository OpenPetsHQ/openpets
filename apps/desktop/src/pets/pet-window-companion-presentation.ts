import type { CompanionCapabilities } from "@open-pets/plugin-sdk/companion";
import {
  createCompanionPresentation,
  type CompanionRenderPort,
  type PresentationClock,
} from "./companion-presentation.js";

/** Adapts one window's established body owner to the semantic operation owner. */
export function createWindowCompanionPresentation(
  companionId: string,
  body: CompanionRenderPort,
  clock: PresentationClock,
  logFailure: (operation: string, error: unknown) => void,
) {
  let available = true;
  let faulted = false;
  let disposed = false;
  let dragBlocked = false;
  let activityBlocked = false;
  let revision: string | null = null;
  let invalidating = false;

  function clearState() {
    try {
      body.applyWinningState(null);
    } catch (error) {
      faulted = true;
      available = false;
      logFailure("clear state", error);
    }
  }

  function invalidate() {
    available = false;
    if (invalidating || disposed) return;
    invalidating = true;
    try {
      engine.invalidateCarrier();
      clearState();
    } finally {
      invalidating = false;
    }
  }

  function fail(operation: string, error: unknown) {
    faulted = true;
    available = false;
    logFailure(operation, error);
    invalidate();
  }

  const port: CompanionRenderPort = {
    capabilities(): CompanionCapabilities {
      if (!available || disposed) return { available: false };
      try {
        return body.capabilities();
      } catch (error) {
        fail("read capabilities", error);
        return { available: false };
      }
    },
    applyWinningState(state) {
      try {
        body.applyWinningState(state);
      } catch (error) {
        fail("deliver state", error);
      }
    },
    startFiniteAction(id, action, appearance, onTerminal) {
      try {
        const pending = body.startFiniteAction(id, action, appearance, onTerminal);
        if (pending) return pending.catch((error: unknown) => { fail("start action", error); });
      } catch (error) {
        fail("start action", error);
      }
    },
    cancelFiniteAction(id) {
      try {
        body.cancelFiniteAction(id);
      } catch (error) {
        fail("cancel action", error);
      }
    },
  };
  const engine = createCompanionPresentation(companionId, port, clock);

  return {
    engine,
    invalidate,
    recover(documentReady: boolean) {
      if (disposed || (faulted && !documentReady)) return;
      if (documentReady) faulted = false;
      available = true;
    },
    committed(next: string) {
      if (disposed) return;
      if (revision !== null && revision !== next) {
        invalidate();
        if (!faulted) available = true;
      }
      revision = next;
    },
    setDragBlocked(blocked: boolean) {
      dragBlocked = blocked;
      engine.setBlocked(dragBlocked || activityBlocked);
    },
    setActivityBlocked(blocked: boolean) {
      activityBlocked = blocked;
      engine.setBlocked(dragBlocked || activityBlocked);
    },
    dispose() {
      if (disposed) return;
      available = false;
      disposed = true;
      engine.dispose();
      clearState();
    },
  };
}
