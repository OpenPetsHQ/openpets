/**
 * Pure HTML/CSS document generator for the fetch ball interactive window.
 * Renders a glossy 62x62 ball (asset URL) with pointer events for dragging and throwing.
 */
function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function normalizeBallDimension(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 62;
  return Math.max(1, Math.round(value));
}

export function createFetchBallDocument(options: { imageUrl: string; label: string; width?: number; height?: number }): string {
  const imageUrl = escapeHtml(options.imageUrl);
  const label = escapeHtml(options.label);
  const width = normalizeBallDimension(options.width);
  const height = normalizeBallDimension(options.height);
  const csp = "default-src 'none'; img-src file: data: openpets-installed:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-src 'none'";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <title>${label}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; }
    html, body {
      width: 100%;
      height: 100%;
      background: transparent;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: system-ui, -apple-system, sans-serif;
    }
    .ball-container {
      position: relative;
      width: ${width}px;
      height: ${height}px;
      cursor: grab;
      touch-action: none;
      transition: transform 0.1s cubic-bezier(0.175, 0.885, 0.32, 1.275);
    }
    .ball-container:active {
      cursor: grabbing;
      transform: scale(0.92);
    }
    .ball-image {
      width: 100%;
      height: 100%;
      object-fit: contain;
      pointer-events: none;
      display: block;
    }
    .hit-margin {
      position: absolute;
      inset: -12px;
      border-radius: 50%;
    }
  </style>
</head>
<body>
  <div class="ball-container" id="ball" title="${label}">
    <div class="hit-margin"></div>
    <img class="ball-image" src="${imageUrl}" alt="${label}" />
  </div>
  <script>
    (function() {
      const ball = document.getElementById('ball');
      if (!ball || !window.openPetsFetchBall) return;

      let isDragging = false;

      ball.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return; // Left click only
        isDragging = true;
        ball.setPointerCapture(e.pointerId);
        try {
          window.openPetsFetchBall.beginDrag();
        } catch (err) {
          console.error('beginDrag error:', err);
        }
        e.preventDefault();
      });

      ball.addEventListener('pointerup', (e) => {
        if (!isDragging) return;
        isDragging = false;
        try {
          ball.releasePointerCapture(e.pointerId);
        } catch (_) {}
        try {
          window.openPetsFetchBall.endDrag();
        } catch (err) {
          console.error('endDrag error:', err);
        }
        e.preventDefault();
      });

      ball.addEventListener('pointercancel', (e) => {
        if (!isDragging) return;
        isDragging = false;
        try {
          ball.releasePointerCapture(e.pointerId);
        } catch (_) {}
        try {
          window.openPetsFetchBall.cancel();
        } catch (err) {
          console.error('cancel error:', err);
        }
      });

      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && isDragging) {
          isDragging = false;
          try {
            window.openPetsFetchBall.cancel();
          } catch (err) {
            console.error('cancel error:', err);
          }
        }
      });
    })();
  </script>
</body>
</html>`;
}
