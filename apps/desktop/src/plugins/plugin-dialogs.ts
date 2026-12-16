import { dialog, type OpenDialogOptions } from "electron";

import { resolvePluginText } from "./plugin-i18n.js";
import type { OpenPetsPluginManifest } from "./plugin-manifest.js";
import { formatPermissionDialogDetail } from "./plugin-service-helpers.js";

function isDialogOptions(value: unknown): value is OpenDialogOptions {
  return typeof value === "object" && value !== null;
}

export async function defaultOpenDialog(): Promise<{ canceled: boolean; filePaths: string[] }> {
  return dialog.showOpenDialog({ properties: ["openDirectory"] });
}

export async function defaultSoundOpenDialog(options?: unknown): Promise<{ canceled: boolean; filePaths: string[] }> {
  return dialog.showOpenDialog(
    isDialogOptions(options) ? options : { properties: ["openFile"], filters: [{ name: "Audio", extensions: ["ogg", "mp3", "wav"] }] },
  );
}

export async function defaultConfirmPermissions(manifest: OpenPetsPluginManifest): Promise<boolean> {
  const name = resolvePluginText(manifest.id, manifest.name) ?? (manifest.name.startsWith("$t:") ? manifest.id : manifest.name);
  const detail = formatPermissionDialogDetail(manifest);
  const result = await dialog.showMessageBox({
    type: "question",
    buttons: ["Load plugin", "Cancel"],
    defaultId: 0,
    cancelId: 1,
    title: "Load OpenPets plugin?",
    message: `Load ${name}?`,
    detail,
  });
  return result.response === 0;
}
