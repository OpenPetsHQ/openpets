import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { app, BrowserWindow, ipcMain, screen } from "electron";

import { t } from "../i18n/index.js";
import { setWindowPosition } from "../platform/window-position.js";
import { setPluginInvokedCompanion } from "../plugins/plugin-companion-target.js";
import type { PluginCommandForm } from "../plugins/plugin-sdk-bridge.js";
import { executeDefaultPetPluginCommand } from "../plugins/plugin-service.js";
import {
  buildPluginCommandFormChannels,
  COMMAND_FORM_TOKEN_ARG_PREFIX,
} from "../preload/plugin-command-form-channels.js";
import { buildHtmlDataUrl, escapeHtml, serializeJsonForHtmlScript } from "../shared/html-document.js";
import { createHardenedBrowserWindow } from "../shared/window-factory.js";

const openCommandFormCounts = new Map<string, number>();

export function hasOpenPluginCommandForm(pluginId: string): boolean {
  return (openCommandFormCounts.get(pluginId) ?? 0) > 0;
}

export async function openPluginCommandForm(
  command: {
    readonly pluginId: string;
    readonly commandId: string;
    readonly commandTitle: string;
    readonly form?: PluginCommandForm;
  },
  companionId?: string,
): Promise<void> {
  if (!command.form) {
    return;
  }

  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) ?? screen.getPrimaryDisplay();
  const maxWidth = Math.max(420, display.workArea.width - 48);
  const maxHeight = Math.max(360, display.workArea.height - 48);
  const width = Math.min(620, maxWidth);
  const height = Math.min(Math.max(380, estimatePluginCommandFormHeight(command.form)), maxHeight);
  const formToken = randomUUID();
  const { submitChannel, resizeChannel } = buildPluginCommandFormChannels(formToken);
  const window = createHardenedBrowserWindow({
    title: command.commandTitle,
    width,
    height,
    x: Math.round(display.workArea.x + (display.workArea.width - width) / 2),
    y: Math.round(display.workArea.y + (display.workArea.height - height) / 2),
    resizable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    parent: BrowserWindow.getFocusedWindow() ?? undefined,
    modal: false,
    show: false,
    webPreferences: {
      preload: join(app.getAppPath(), "dist", "preloads", "plugin-command-form-preload.cjs"),
      additionalArguments: [`${COMMAND_FORM_TOKEN_ARG_PREFIX}${formToken}`],
    },
  }, {
    label: "plugin-command-form",
    logScope: "ui",
    hideMenu: true,
  });
  ipcMain.handle(submitChannel, async (event, values: unknown) => {
    if (event.sender !== window.webContents) {
      throw new Error("Invalid command form sender.");
    }
    if (companionId) {
      setPluginInvokedCompanion(command.pluginId, companionId);
    }
    const result = await executeDefaultPetPluginCommand(
      command.pluginId,
      command.commandId,
      isRecord(values) ? values : {},
    );
    if (!window.isDestroyed()) {
      window.close();
    }
    return result;
  });
  ipcMain.on(resizeChannel, (event, size: unknown) => {
    if (event.sender !== window.webContents || window.isDestroyed() || !isRecord(size)) {
      return;
    }
    const nextWidth = clampNumber(Number(size.width), 420, maxWidth);
    const nextHeight = clampNumber(Number(size.height), 260, maxHeight);
    const [currentWidth, currentHeight] = window.getContentSize();
    if (Math.abs(currentWidth - nextWidth) < 8 && Math.abs(currentHeight - nextHeight) < 8) {
      return;
    }
    window.setContentSize(Math.round(nextWidth), Math.round(nextHeight));
    const bounds = window.getBounds();
    const nextX = Math.min(
      Math.max(bounds.x, display.workArea.x),
      display.workArea.x + display.workArea.width - bounds.width,
    );
    const nextY = Math.min(
      Math.max(bounds.y, display.workArea.y),
      display.workArea.y + display.workArea.height - bounds.height,
    );
    if (nextX !== bounds.x || nextY !== bounds.y) {
      setWindowPosition(window, nextX, nextY);
    }
  });
  openCommandFormCounts.set(command.pluginId, (openCommandFormCounts.get(command.pluginId) ?? 0) + 1);
  let formCountReleased = false;
  const releaseFormCount = () => {
    if (formCountReleased) return;
    formCountReleased = true;
    const next = (openCommandFormCounts.get(command.pluginId) ?? 1) - 1;
    if (next <= 0) {
      openCommandFormCounts.delete(command.pluginId);
    } else {
      openCommandFormCounts.set(command.pluginId, next);
    }
  };
  window.once("closed", () => {
    releaseFormCount();
    ipcMain.removeHandler(submitChannel);
    ipcMain.removeAllListeners(resizeChannel);
  });
  try {
    await window.loadURL(buildPluginCommandFormUrl(command.commandTitle, command.form));
    window.show();
  } catch (error) {
    releaseFormCount();
    if (!window.isDestroyed()) {
      window.destroy();
    }
    throw error;
  }
}

function estimatePluginCommandFormHeight(form: PluginCommandForm): number {
  const fieldHeight = form.fields.reduce((total, field) => {
    if (field.type === "textarea" || field.type === "list") {
      return total + 170;
    }
    if (field.type === "boolean") {
      return total + 76;
    }
    return total + 100;
  }, 0);
  return 170 + fieldHeight;
}

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

function buildPluginCommandFormUrl(
  title: string,
  form: PluginCommandForm,
): string {
  const csp = "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'";
  const dataJson = serializeJsonForHtmlScript({ title, form });
  const styles = '*{box-sizing:border-box}html,body{margin:0;min-width:0}body{font:14px system-ui,"Hiragino Sans","Yu Gothic","Malgun Gothic","Apple SD Gothic Neo","PingFang SC","PingFang TC","Microsoft YaHei","Microsoft JhengHei","Noto Sans CJK JP","Noto Sans CJK KR","Noto Sans CJK SC","Noto Sans CJK TC",sans-serif;background:#fff;color:#161616;overflow:hidden}.wrap{padding:24px}h1{font-size:20px;line-height:1.2;margin:0 0 18px}.field{margin-top:14px}label{display:block;font-weight:700;margin:0 0 7px}.hint{display:block;color:#64748b;font-size:12px;line-height:1.35;margin-top:5px}input,textarea,select{width:100%;border:1px solid #aeb8c8;border-radius:10px;padding:11px 12px;font:inherit;outline:none;background:white;color:#161616}input:focus,textarea:focus,select:focus{border-color:#2563eb;box-shadow:0 0 0 3px rgba(37,99,235,.16)}textarea{min-height:148px;resize:vertical}.check{display:flex;align-items:center;gap:10px;font-weight:700}.check input{width:auto}.error{color:#b00020;min-height:20px;margin-top:10px}.buttons{display:flex;justify-content:flex-end;gap:10px;margin-top:18px}button{border:0;border-radius:10px;padding:10px 14px;font:inherit;font-weight:700}button.primary{background:#2563eb;color:white}';
  const body = `<form class="wrap"><h1></h1><div id="fields"></div><div class="error" role="alert"></div><div class="buttons"><button type="button" id="cancel">${escapeHtml(t("common.cancel"))}</button><button class="primary" type="submit"></button></div></form><script id="openpets-command-form-data" type="application/json">${dataJson}</script>`;
  return buildHtmlDataUrl({
    csp,
    title,
    styles,
    body,
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
