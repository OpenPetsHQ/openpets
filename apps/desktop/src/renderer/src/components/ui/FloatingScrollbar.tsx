import React, { useEffect, useRef } from "react";

const edge = 8;
const smallestThumb = 44;

/**
 * A scrollbar that floats over what it scrolls, for a dialog whose picture runs
 * to the edges. It serves the `<dialog>` around it, which hides its own bar,
 * and belongs in something that sticks to the top of it.
 */
export function FloatingScrollbar() {
  const thumbRef = useRef<HTMLDivElement>(null);
  const heldRef = useRef<{ readonly pointerY: number; readonly scrollTop: number } | null>(null);

  useEffect(() => {
    const thumb = thumbRef.current;
    const scroller = thumb?.closest("dialog");
    if (!thumb || !scroller) return;
    const place = (): void => {
      const { clientHeight, scrollHeight, scrollTop } = scroller;
      const hidden = scrollHeight - clientHeight;
      const track = clientHeight - edge * 2;
      const height = Math.max(smallestThumb, (track * clientHeight) / scrollHeight);
      thumb.hidden = hidden <= 1;
      thumb.style.height = `${height}px`;
      thumb.style.translate = `0 ${edge + (track - height) * (scrollTop / Math.max(1, hidden))}px`;
    };
    const observer = new ResizeObserver(place);
    observer.observe(scroller);
    for (const child of scroller.children) observer.observe(child);
    scroller.addEventListener("scroll", place, { passive: true });
    place();
    return () => {
      observer.disconnect();
      scroller.removeEventListener("scroll", place);
    };
  }, []);

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>): void {
    const scroller = event.currentTarget.closest("dialog");
    if (!scroller || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    heldRef.current = { pointerY: event.clientY, scrollTop: scroller.scrollTop };
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>): void {
    const scroller = event.currentTarget.closest("dialog");
    const held = heldRef.current;
    if (!scroller || !held) return;
    const travel = scroller.clientHeight - edge * 2 - event.currentTarget.offsetHeight;
    const perPixel = (scroller.scrollHeight - scroller.clientHeight) / Math.max(1, travel);
    scroller.scrollTop = held.scrollTop + (event.clientY - held.pointerY) * perPixel;
  }

  function onPointerEnd(): void {
    heldRef.current = null;
  }

  return (
    <div
      ref={thumbRef}
      className="cc-floating-scrollbar"
      aria-hidden="true"
      hidden
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
    />
  );
}
