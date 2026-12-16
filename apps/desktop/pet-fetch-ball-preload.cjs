const { ipcRenderer } = require("electron");

window.addEventListener("DOMContentLoaded", () => {
  const ball = document.getElementById("ball");
  if (!ball) return;

  let isDragging = false;

  ball.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    isDragging = true;
    ball.setPointerCapture(event.pointerId);
    try {
      ipcRenderer.send("openpets:fetch-ball-begin");
    } catch (error) {
      console.error("beginDrag error:", error);
    }
    event.preventDefault();
  });

  ball.addEventListener("pointerup", (event) => {
    if (!isDragging) return;
    isDragging = false;
    if (typeof ball.hasPointerCapture === "function" && ball.hasPointerCapture(event.pointerId)) {
      ball.releasePointerCapture(event.pointerId);
    }
    try {
      ipcRenderer.send("openpets:fetch-ball-end");
    } catch (error) {
      console.error("endDrag error:", error);
    }
    event.preventDefault();
  });

  ball.addEventListener("pointercancel", (event) => {
    if (!isDragging) return;
    isDragging = false;
    if (typeof ball.hasPointerCapture === "function" && ball.hasPointerCapture(event.pointerId)) {
      ball.releasePointerCapture(event.pointerId);
    }
    try {
      ipcRenderer.send("openpets:fetch-ball-cancel");
    } catch (error) {
      console.error("cancel error:", error);
    }
  });

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isDragging) {
      isDragging = false;
      try {
        ipcRenderer.send("openpets:fetch-ball-cancel");
      } catch (error) {
        console.error("cancel error:", error);
      }
    }
  });
});
