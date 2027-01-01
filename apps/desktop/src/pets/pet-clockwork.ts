import { BrowserWindow, ipcMain } from "electron";

import { petClockworkStates, type PetClockworkCommand, type PetClockworkState } from "./pet-clockwork-types.js";
import { motionHoldWindowRoaming } from "./pet-motion-engine.js";

/**
 * Some 3D pets run on a spring. The pet window owns it; main only remembers
 * what each window last reported, so that a stopped pet stays where he is.
 */
const states = new WeakMap<BrowserWindow, PetClockworkState>();

export function getPetClockworkState(window: BrowserWindow): PetClockworkState {
  return states.get(window) ?? "none";
}

export function commandPetClockwork(window: BrowserWindow, command: PetClockworkCommand): void {
  if (!window.isDestroyed()) window.webContents.send("openpets:pet-clockwork-command", command);
}

function setState(window: BrowserWindow, state: PetClockworkState): void {
  states.set(window, state);
  motionHoldWindowRoaming(window, "wound-down", state === "stopped");
}

export function installPetClockwork(window: BrowserWindow): void {
  const { webContents } = window;
  const onReport = (event: Electron.IpcMainEvent, value: unknown): void => {
    const state = petClockworkStates.find((candidate) => candidate === value);
    if (event.sender === webContents && state) setState(window, state);
  };
  ipcMain.on("openpets:pet-clockwork", onReport);
  webContents.on("did-start-loading", () => setState(window, "none"));
  window.once("closed", () => ipcMain.off("openpets:pet-clockwork", onReport));
}
