/**
 * Pure HTML/CSS document generator for the fetch ball interactive window.
 * Renders a glossy 62x62 ball (asset URL) with pointer events for dragging and throwing.
 */
export function createFetchBallDocument(options: { imageUrl: string; label: string; width?: number; height?: number }): string {
  const imageUrl = options.imageUrl;
  const label = options.label;
  const width = options.width ?? 62;
  const height = options.height ?? 62;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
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
      filter: drop-shadow(0 4px 12px rgba(0, 0, 0, 0.35));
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
