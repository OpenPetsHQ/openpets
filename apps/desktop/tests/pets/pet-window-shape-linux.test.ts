import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mock } from "node:test";
import { fileURLToPath } from "node:url";
import type { BrowserWindow } from "electron";

// Regression test for #238: at a fractional display scaleFactor, the DIP-computed
// shape rects must reach BrowserWindow.setShape() UNSCALED. #183 pre-multiplied them
// by scaleFactor, which double-scaled the mask and clipped the top of the pet.
// This test fails if that pre-scaling is re-introduced.

if (process.platform !== "linux") {
  // Linux-only: verifies the DIP rect units passed to setShape(). On macOS/Windows
  // applyLinuxPetWindowShape() returns before calling setShape(), so there is nothing to assert.
} else if (!process.execArgv.includes("--experimental-test-module-mocks")) {
  const source = fileURLToPath(import.meta.url);
  const loader: string[] = [];
  if (source.endsWith(".ts")) {
    for (let index = 0; index < process.execArgv.length; index++) {
      if (process.execArgv[index] === "--require" || process.execArgv[index] === "--import") {
        loader.push(process.execArgv[index], process.execArgv[++index]);
      }
    }
  }
  const result = spawnSync(process.execPath, ["--experimental-test-module-mocks", ...loader, source], { stdio: "inherit" });
  assert.equal(result.status, 0);
} else {
  const noop = () => {};
  const setShapeCalls: Array<Array<{ x: number; y: number; width: number; height: number }>> = [];

  mock.module("electron", { namedExports: {
    BrowserWindow: { fromWebContents: () => null },
    ipcMain: { on: noop, handle: noop },
    screen: { getDisplayMatching: () => ({ scaleFactor: 1.25, workArea: { x: 0, y: 0, width: 1920, height: 1080 } }) },
  } });

  const stub = (name: string, namedExports: Record<string, unknown>) => {
    const extension = import.meta.url.endsWith(".ts") ? "ts" : "js";
    mock.module(new URL(`../../src/${name}.${extension}`, import.meta.url), { namedExports });
  };

  stub("shared/logger", { debug: noop, error: noop, warn: noop });
  stub("state/state-store", {
    getAppStateSnapshot: () => ({ preferences: { hudScale: 1, bubbleScale: 1, petScale: 1 } }),
  });
  stub("pets/pet-carrier-surface", { isExpandedCarrierState: () => false });
  stub("pets/pet-motion-layout", { calculateMotionLayout: () => undefined });
  stub("pets/pet-window-scale-override", { getPetWindowScaleOverride: () => undefined });

  const DIP_SHAPE = [{ x: 10, y: 20, width: 100, height: 200 }];
  stub("pets/pet-window-shape", {
    calculatePetInteractiveShape: () => ({
      shape: DIP_SHAPE,
      petHitbox: DIP_SHAPE[0],
      companionLauncher: { x: 0, y: 0, width: 0, height: 0 },
    }),
  });

  const fakeRecord: Record<string, unknown> = {
    spriteGeometry: { width: 100, height: 200 },
    motionLayout: undefined,
    measuredPinnedHud: undefined,
  };
  stub("pets/pet-window-registry", {
    ensurePetWindowRecord: () => fakeRecord,
    getPetWindowRecord: () => fakeRecord,
    getPetWindowSurfacePort: () => ({
      getCarrierPanelState: () => "collapsed",
      getCarrierChatPanelHeight: () => 0,
    }),
    trackedPetWindows: new Set(),
  });

  const { applyLinuxPetWindowShape } = await import("../../src/pets/pet-window-shape-linux.js");

  const fakeWindow = {
    id: 1,
    isDestroyed: () => false,
    getBounds: () => ({ x: 0, y: 0, width: 340, height: 420 }),
    setShape: (rects: Array<{ x: number; y: number; width: number; height: number }>) => {
      setShapeCalls.push(rects);
    },
  } as unknown as BrowserWindow;

  applyLinuxPetWindowShape(fakeWindow, 1, false);

  assert.equal(setShapeCalls.length, 1, "setShape should be called exactly once");
  assert.deepEqual(
    setShapeCalls[0],
    DIP_SHAPE,
    "setShape must receive the DIP rects unscaled, even at scaleFactor 1.25 (#238)",
  );
}
