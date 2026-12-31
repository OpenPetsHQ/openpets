import { contextBridge, ipcRenderer, webFrame } from "electron";

const webRtcLockdownScript =
  'for (const k of ["RTCPeerConnection", "webkitRTCPeerConnection"]) { if (Object.getOwnPropertyDescriptor(globalThis, k)?.configurable !== false) { Object.defineProperty(globalThis, k, { value: undefined, writable: false, configurable: false }); } }';

void webFrame.executeJavaScript(webRtcLockdownScript).catch(() => undefined);

const tokenArg = process.argv.find((arg) => arg.startsWith("--openpets-panel-token="));
const channel = tokenArg ? `openpets:plugin-panel:${tokenArg.slice("--openpets-panel-token=".length)}` : "";
const handlers = new Set<(msg: unknown) => void>();

ipcRenderer.on(`${channel}:message`, (_event, msg: unknown) => {
  for (const handler of handlers) {
    try {
      handler(msg);
    } catch (error) {
      // Panel handler errors stay isolated inside the panel.
      void error;
    }
  }
});

contextBridge.exposeInMainWorld("openPetsPanel", {
  postMessage: (msg: unknown) => {
    if (channel) ipcRenderer.send(`${channel}:to-plugin`, msg);
  },
  onMessage: (handler: unknown) => {
    if (typeof handler === "function") {
      handlers.add(handler as (msg: unknown) => void);
    }
    return () => handlers.delete(handler as (msg: unknown) => void);
  },
  close: () => {
    if (channel) ipcRenderer.send(`${channel}:close`);
  },
});
