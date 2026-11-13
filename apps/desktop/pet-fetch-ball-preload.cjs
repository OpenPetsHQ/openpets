const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("openPetsFetchBall", {
  beginDrag: () => ipcRenderer.send("openpets:fetch-ball-begin"),
  endDrag: () => ipcRenderer.send("openpets:fetch-ball-end"),
  cancel: () => ipcRenderer.send("openpets:fetch-ball-cancel"),
});
