import React, { useEffect, useRef, useState } from "react";
import { IconCheck, IconMinus, IconPlus } from "@tabler/icons-react";

import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { centeredCrop, cropRect, maxCropZoom, panCrop, zoomCrop, type CropView } from "./image-crop.js";

/** What a profile image is cropped to. */
export interface CropShape {
  readonly outline: "round" | "banner";
  readonly aspect: number;
  /** The width it is saved at, unless the picture has fewer pixels. */
  readonly outputWidth: number;
}

export const avatarCropShape: CropShape = { outline: "round", aspect: 1, outputWidth: 512 };
export const coverCropShape: CropShape = { outline: "banner", aspect: 3, outputWidth: 1500 };

export interface CroppedImage {
  readonly bytes: Uint8Array;
  readonly previewUrl: string;
}

const keyboardStep = 0.04;

function drawCrop(canvas: HTMLCanvasElement, picture: ImageBitmap, shape: CropShape, view: CropView): void {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable.");
  const rect = cropRect(picture, shape.aspect, view);
  context.imageSmoothingQuality = "high";
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(picture, rect.left, rect.top, rect.width, rect.height, 0, 0, canvas.width, canvas.height);
}

async function exportCrop(picture: ImageBitmap, shape: CropShape, view: CropView): Promise<CroppedImage> {
  const rect = cropRect(picture, shape.aspect, view);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(Math.min(shape.outputWidth, rect.width)));
  canvas.height = Math.max(1, Math.round(canvas.width / shape.aspect));
  drawCrop(canvas, picture, shape, view);
  const encoded = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, "image/webp", 0.93);
  });
  if (!encoded) throw new Error("The image could not be encoded.");
  return {
    bytes: new Uint8Array(await encoded.arrayBuffer()),
    previewUrl: canvas.toDataURL("image/webp", 0.9),
  };
}

/** Lets someone drag and zoom a picture into the shape their profile shows it in. */
export function ImageCropper({ picture, shape, onApply, onCancel, onError }: {
  readonly picture: ImageBitmap;
  readonly shape: CropShape;
  readonly onApply: (image: CroppedImage) => void;
  readonly onCancel: () => void;
  readonly onError: () => void;
}) {
  const { t } = useI18n();
  const [view, setView] = useState<CropView>(() => centeredCrop(picture));
  const [exporting, setExporting] = useState(false);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{ readonly pointerId: number; x: number; y: number } | null>(null);

  useEffect(() => {
    if (canvasRef.current) drawCrop(canvasRef.current, picture, shape, view);
  }, [picture, shape, view]);

  useEffect(() => frameRef.current?.focus(), []);

  // React listens for the wheel passively, and then the dialog would scroll as well.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const box = frame.getBoundingClientRect();
      const anchor = {
        x: (event.clientX - box.left) / box.width,
        y: (event.clientY - box.top) / box.height,
      };
      const factor = Math.exp(-event.deltaY * 0.0025);
      setView((current) => zoomCrop(picture, shape.aspect, current, current.zoom * factor, anchor));
    };
    frame.addEventListener("wheel", handleWheel, { passive: false });
    return () => frame.removeEventListener("wheel", handleWheel);
  }, [picture, shape]);

  function pan(x: number, y: number): void {
    setView((current) => panCrop(picture, shape.aspect, current, { x, y }));
  }

  function zoomTo(zoom: number): void {
    setView((current) => zoomCrop(picture, shape.aspect, current, zoom));
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>): void {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const box = event.currentTarget.getBoundingClientRect();
    pan((event.clientX - drag.x) / box.width, (event.clientY - drag.y) / box.height);
    drag.x = event.clientX;
    drag.y = event.clientY;
  }

  function handleKeyDown(event: React.KeyboardEvent): void {
    const moves: Readonly<Record<string, readonly [number, number]>> = {
      ArrowLeft: [keyboardStep, 0],
      ArrowRight: [-keyboardStep, 0],
      ArrowUp: [0, keyboardStep],
      ArrowDown: [0, -keyboardStep],
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    pan(move[0], move[1]);
  }

  async function apply(): Promise<void> {
    setExporting(true);
    try {
      onApply(await exportCrop(picture, shape, view));
    } catch {
      onError();
    } finally {
      setExporting(false);
    }
  }

  const canvasWidth = shape.outline === "round" ? 640 : 1272;
  return (
    <div className="cc-cropper">
      <div
        ref={frameRef}
        className={`cc-cropper-frame is-${shape.outline}`}
        role="application"
        tabIndex={0}
        aria-label={t("cc.feed.editProfile.crop.hint")}
        onKeyDown={handleKeyDown}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          dragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
        }}
        onPointerMove={handlePointerMove}
        onPointerUp={() => { dragRef.current = null; }}
        onPointerCancel={() => { dragRef.current = null; }}
      >
        <canvas ref={canvasRef} width={canvasWidth} height={Math.round(canvasWidth / shape.aspect)} />
      </div>
      <p className="cc-cropper-hint">{t("cc.feed.editProfile.crop.hint")}</p>
      <div className="cc-cropper-zoom">
        <button
          type="button"
          className="cc-icon-button"
          aria-label={t("cc.feed.editProfile.crop.zoomOut")}
          disabled={view.zoom <= 1}
          onClick={() => zoomTo(view.zoom - 0.25)}
        >
          <IconMinus />
        </button>
        <input
          type="range"
          min={1}
          max={maxCropZoom}
          step={0.01}
          value={view.zoom}
          aria-label={t("cc.feed.editProfile.crop.zoom")}
          onChange={(event) => zoomTo(Number(event.target.value))}
        />
        <button
          type="button"
          className="cc-icon-button"
          aria-label={t("cc.feed.editProfile.crop.zoomIn")}
          disabled={view.zoom >= maxCropZoom}
          onClick={() => zoomTo(view.zoom + 0.25)}
        >
          <IconPlus />
        </button>
      </div>
      <footer className="cc-dialog-footer">
        <Button variant="secondary" size="compact" disabled={exporting} onClick={onCancel}>
          {t("cc.feed.cancel")}
        </Button>
        <Button size="compact" icon={<IconCheck size={14} />} disabled={exporting} onClick={() => void apply()}>
          {t("cc.feed.editProfile.crop.apply")}
        </Button>
      </footer>
    </div>
  );
}
