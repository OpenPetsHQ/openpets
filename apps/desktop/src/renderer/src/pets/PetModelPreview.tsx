import React, { useEffect, useMemo, useRef, useState } from "react";

import type { PetModelView } from "../../../pet-model/pet-model-view.js";
import type { PetAnimationPreview as Preview } from "../../../pets/pet-animation-catalog-types.js";
import { logPetsEvent } from "../components/PetSprite.js";
import { PetAnimationPreview } from "./PetAnimationPreview.js";
import { accessoriesDuring, usePetModel, type LoadedPetModel, type PetModelApi } from "./use-pet-model.js";

/** Anything above this only costs battery. */
const frameMs = 1000 / 61;
/** One pixel of dragging turns the pet by this many degrees. */
const degreesPerPixel = 0.7;
/** How quickly a let-go pet stops turning. */
const turnFriction = 3.2;

interface Turning {
  degrees: number;
  perSecond: number;
  /** Where the dragging pointer was last, or null when nobody holds the pet. */
  heldAt: { readonly x: number; readonly time: number } | null;
}

/**
 * A 3D pet alive on the page: it plays the chosen animation, follows the
 * pointer with its eyes, can be turned by dragging, and wears what it is told.
 * Its picture of that animation stands in until the model is drawn, unless the
 * page has a picture there already and asks to be told with `onLiveChange`.
 */
export function PetModelPreview({ model, preview, label, worn, speed, paused, visible, turnable = false, onTurned, onLiveChange }: {
  readonly model: LoadedPetModel | null;
  readonly preview: Extract<Preview, { readonly format: "motion" }>;
  readonly label: string;
  readonly worn: ReadonlySet<string>;
  /** The user's Motion speed. */
  readonly speed: number;
  /** Holds the animation still; the pet keeps looking around. */
  readonly paused: boolean;
  /** False while nobody can see it, so nothing is drawn. */
  readonly visible: boolean;
  readonly turnable?: boolean;
  /** The user has found out that the pet can be turned. */
  readonly onTurned?: () => void;
  readonly onLiveChange?: (isLive: boolean) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState<PetModelView | null>(null);
  /** The view that has drawn its first frame: until then the canvas is empty. */
  const [drawnView, setDrawnView] = useState<PetModelView | null>(null);
  const [failed, setFailed] = useState(false);
  const isLive = view !== null && drawnView === view && !failed;
  const pointerRef = useRef<{ readonly x: number; readonly y: number } | null>(null);
  const turningRef = useRef<Turning>({ degrees: 0, perSecond: 0, heldAt: null });
  const petId = model?.facts.petId ?? null;
  const bytes = model?.bytes ?? null;
  const modelRef = useRef(model);
  modelRef.current = model;
  const clip = model?.facts.clips[preview.clipId];
  const shownRef = useRef({ clip, worn, paused, rate: 1 });
  shownRef.current = { clip, worn, paused, rate: preview.playbackRate * (preview.followsMotionSpeed ? speed : 1) };

  useEffect(() => {
    const canvas = canvasRef.current;
    const loaded = modelRef.current;
    setFailed(false);
    if (!canvas || !loaded) return;
    let created: PetModelView | null = null;
    let isCurrent = true;
    const giveUp = (reason: unknown): void => {
      if (!isCurrent) return;
      setFailed(true);
      setView(null);
      logPetsEvent("pet-model-preview-failed", {
        petId: loaded.facts.petId,
        message: reason instanceof Error ? reason.message : String(reason),
      });
    };
    const onContextLost = (): void => giveUp("The graphics context was lost.");
    canvas.addEventListener("webglcontextlost", onContextLost);
    createView(canvas, loaded)
      .then((next) => {
        if (!isCurrent) {
          next.dispose();
          return;
        }
        created = next;
        setView(next);
      })
      .catch(giveUp);
    return () => {
      isCurrent = false;
      canvas.removeEventListener("webglcontextlost", onContextLost);
      setView(null);
      created?.dispose();
    };
  }, [petId, bytes]);

  // Another animation is a new scene: the pet faces the viewer again.
  useEffect(() => {
    const turning = turningRef.current;
    turning.degrees = ((turning.degrees + 540) % 360) - 180;
    turning.perSecond = 0;
    let frame = 0;
    const settle = (): void => {
      if (turning.heldAt || Math.abs(turning.degrees) < 0.3) return;
      turning.degrees *= 0.86;
      frame = requestAnimationFrame(settle);
    };
    settle();
    return () => cancelAnimationFrame(frame);
  }, [preview.clipId]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!view || !canvas || !visible) return;
    let frame = 0;
    let last: number | null = null;
    let time = 0;
    let animation = "";
    const step = (now: number): void => {
      frame = requestAnimationFrame(step);
      if (last !== null && now - last < frameMs - 2) return;
      const seconds = last === null ? 0 : Math.min(0.1, (now - last) / 1000);
      const isFirst = last === null;
      last = now;
      const shown = shownRef.current;
      if (!shown.clip?.animation) return;
      if (shown.clip.animation !== animation) {
        animation = shown.clip.animation;
        time = 0;
      } else if (!shown.paused) {
        time = (time + seconds * shown.rate) % Math.max(0.01, view.duration(animation));
      }
      const turning = turningRef.current;
      if (!turning.heldAt) {
        turning.degrees += turning.perSecond * seconds;
        turning.perSecond *= Math.exp(-turnFriction * seconds);
      }
      const box = canvas.getBoundingClientRect();
      const width = canvas.width / Math.max(1, canvas.height);
      const drawnHeight = Math.min(box.height, box.width / width);
      const frameHeight = (modelRef.current?.facts.geometry.height ?? 1) / (modelRef.current?.facts.geometry.pixelsPerUnit ?? 1);
      const scale = drawnHeight / frameHeight;
      if (!(scale > 0)) return;
      view.resize(window.devicePixelRatio * scale);
      view.wear(shown.worn, isFirst);
      view.spin(turning.degrees);
      const pointer = pointerRef.current;
      view.render(
        { animation, time, yaw: shown.clip.yaw ?? 0 },
        seconds,
        {
          cursor: pointer && !turning.heldAt
            ? {
                x: (pointer.x - box.left - (box.width - drawnHeight * width) / 2) / scale,
                y: (pointer.y - box.top - (box.height - drawnHeight) / 2) / scale,
              }
            : null,
          velocity: { x: 0, y: 0 },
        },
      );
      if (isFirst) setDrawnView(view);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [view, visible]);

  useEffect(() => {
    if (!isLive || !onLiveChange) return;
    onLiveChange(true);
    return () => onLiveChange(false);
  }, [isLive, onLiveChange]);

  useEffect(() => {
    if (!view) return;
    const onMove = (event: PointerEvent): void => {
      pointerRef.current = { x: event.clientX, y: event.clientY };
    };
    const onLeave = (): void => {
      pointerRef.current = null;
    };
    window.addEventListener("pointermove", onMove);
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, [view]);

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>): void {
    if (!turnable || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    turningRef.current.heldAt = { x: event.clientX, time: event.timeStamp };
    turningRef.current.perSecond = 0;
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>): void {
    const turning = turningRef.current;
    if (!turning.heldAt) return;
    const moved = (event.clientX - turning.heldAt.x) * degreesPerPixel;
    const seconds = Math.max(0.004, (event.timeStamp - turning.heldAt.time) / 1000);
    turning.degrees += moved;
    turning.perSecond += (Math.max(-900, Math.min(900, moved / seconds)) - turning.perSecond) * 0.35;
    turning.heldAt = { x: event.clientX, time: event.timeStamp };
    if (moved !== 0) onTurned?.();
  }

  function onPointerEnd(event: React.PointerEvent<HTMLDivElement>): void {
    const turning = turningRef.current;
    if (!turning.heldAt) return;
    // Held still before letting go means: stay like this.
    if (event.timeStamp - turning.heldAt.time > 80) turning.perSecond = 0;
    turning.heldAt = null;
  }

  return (
    <>
      {!isLive && !onLiveChange && (
        <PetAnimationPreview preview={preview} label={label} size="stage" playing={false} />
      )}
      {model && !failed && (
        <div
          className={`pet-anim-preview pet-anim-stage cc-model-preview ${turnable ? "is-turnable" : ""} ${isLive ? "" : "is-waiting"}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
        >
          <canvas ref={canvasRef} role="img" aria-label={label} />
        </div>
      )}
    </>
  );
}

/** An installed 3D pet sitting around, dressed as on the desktop, where there is nothing to choose or turn. */
export function LivePetModelPreview({ petId, changedAt, preview, label, speed, api, onLiveChange }: {
  readonly petId: string;
  readonly changedAt: number | undefined;
  readonly preview: Extract<Preview, { readonly format: "motion" }>;
  readonly label: string;
  readonly speed: number;
  readonly api: PetModelApi;
  readonly onLiveChange?: (isLive: boolean) => void;
}) {
  const { model } = usePetModel(petId, changedAt, api);
  const facts = model?.facts;
  const worn = useMemo(() => (facts ? accessoriesDuring(facts, null, null) : new Set<string>()), [facts]);
  return (
    <PetModelPreview
      model={model}
      preview={preview}
      label={label}
      worn={worn}
      speed={speed}
      paused={false}
      visible
      onLiveChange={onLiveChange}
    />
  );
}

/** Three.js is only loaded for people who look at a 3D pet. */
async function createView(canvas: HTMLCanvasElement, model: LoadedPetModel): Promise<PetModelView> {
  const { createPetModelView, readPetModelFraming } = await import("../../../pet-model/pet-model-view.js");
  const { facts, bytes } = model;
  return createPetModelView({
    drawing: "live",
    canvas,
    bytes: bytes.slice().buffer,
    framing: readPetModelFraming(facts.geometry, facts.scale),
    accessories: facts.accessories,
  });
}
