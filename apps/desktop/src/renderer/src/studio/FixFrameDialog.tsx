import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { IconMinus, IconPlus, IconX } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { PawTrail } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";
import { usePrefersReducedMotion } from "../pets/use-pet-animations.js";
import { LoadFailed, PageNotice } from "../shell/page-kit.js";
import { CreditCost } from "./CreditCost.js";
import { listAnimationVersions, listFramesInUse, type AnimationVersion } from "./animation-versions.js";
import { encodeStrip, measureCanvas, readStripFrames, resizeFrame, showFrame } from "./frame-canvas.js";
import { clampPercent, frameCell, matchingPercent, sizeLimits, type FrameShape } from "./frame-size.js";
import { studioVersionLabelKeys } from "./studio-labels.js";
import type { StudioAnimation } from "./studio-project-state.js";

const loopFrameMs = 170;

interface LoadedFrame {
  readonly takeId: number;
  readonly original: HTMLCanvasElement;
  readonly shape: FrameShape | null;
}

interface FixFrameDialogProps {
  readonly api: ControlCenterApi;
  readonly project: StudioProjectSummary;
  readonly animation: StudioAnimation;
  readonly animationName: string;
  readonly redoCost: number;
  /** Leaves for a redo, which gives a second drawing to take frames from. */
  readonly onRedo: () => void;
  readonly onClose: () => void;
  readonly onSaved: (project: StudioProjectSummary) => void;
}

/**
 * Puts single frames right, by their size or with the drawing another version
 * has for them, and saves the animation as a new version.
 */
export function FixFrameDialog({
  api,
  project,
  animation,
  animationName,
  redoCost,
  onRedo,
  onClose,
  onSaved,
}: FixFrameDialogProps) {
  const { t } = useI18n();
  const titleId = useId();
  // A frame Studio found too small or too large opens already matched to the others.
  const [oddFrame] = useState(animation.warning?.frame ?? null);
  const [frames, setFrames] = useState<readonly LoadedFrame[] | null>(null);
  const [percents, setPercents] = useState<readonly number[]>([]);
  const [openedFrames, setOpenedFrames] = useState<readonly LoadedFrame[]>([]);
  const [swapping, setSwapping] = useState(false);
  const [current, setCurrent] = useState(oddFrame ?? 0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // The frames as they were when it opened; an update from Studio must not swap them underneath.
  const [rows] = useState(animation.rows);
  // The directions of looking around are drawn as one set, so their frames only fit each other.
  const versions = rows.length === 1 ? listAnimationVersions(rows) : [];
  const isPixelArt = project.style === "pixel";
  const loadIdRef = useRef(0);

  const load = useCallback(async () => {
    const loadId = loadIdRef.current + 1;
    loadIdRef.current = loadId;
    setLoadError(null);
    try {
      const wanted = listFramesInUse(rows);
      const takes = [...new Map(wanted.map(({ rowId, takeId }) => [`${rowId}/${takeId}`, { rowId, takeId }])).values()];
      const answer = await api.getStudioAnimationFrames(project.id, takes);
      if (loadId !== loadIdRef.current) return;
      if (!answer.ok) {
        setLoadError(answer.message);
        return;
      }
      const strips = await Promise.all(answer.data.map(readStripFrames));
      if (loadId !== loadIdRef.current) return;
      const stripOf = new Map(takes.map(({ rowId, takeId }, index) => [`${rowId}/${takeId}`, strips[index]]));
      const loaded = wanted.map(({ rowId, takeId, column }): LoadedFrame => {
        const original = stripOf.get(`${rowId}/${takeId}`)?.[column];
        if (!original) throw new Error("A frame is missing.");
        return { takeId, original, shape: measureCanvas(original) };
      });
      const shapes = loaded.map((frame) => frame.shape);
      setFrames(loaded);
      setOpenedFrames(loaded);
      setPercents(loaded.map((_, index) => (index === oddFrame ? matchingPercent(shapes, index) : 100)));
    } catch (error) {
      if (loadId === loadIdRef.current) setLoadError(String((error as Error)?.message ?? error));
    }
  }, [api, project.id, rows, oddFrame]);

  useEffect(() => {
    void load();
    return () => {
      loadIdRef.current += 1;
    };
  }, [load]);

  const isSwapped = frames?.some((frame, index) => frame !== openedFrames[index]) ?? false;
  const isChanged = isSwapped || percents.some((percent) => percent !== 100);

  const changePercent = (percent: number) => {
    const shape = frames?.[current]?.shape;
    if (!shape || saving) return;
    const next = clampPercent(shape, percent);
    setPercents(percents.map((value, index) => (index === current ? next : value)));
  };

  const reset = () => {
    setFrames(openedFrames);
    setPercents(openedFrames.map(() => 100));
  };

  /** Takes this one frame from another version. */
  const swapFrame = async (takeId: number) => {
    const [row] = rows;
    if (!row || !frames || saving || swapping || frames[current]?.takeId === takeId) return;
    const loadId = loadIdRef.current;
    setSwapping(true);
    setSaveError(null);
    try {
      const opened = openedFrames[current];
      let next = opened?.takeId === takeId ? opened : null;
      if (!next) {
        const answer = await api.getStudioAnimationFrames(project.id, [{ rowId: row.id, takeId }]);
        if (loadId !== loadIdRef.current) return;
        if (!answer.ok) {
          setSaveError(answer.message);
          setSwapping(false);
          return;
        }
        const original = (await readStripFrames(answer.data[0]!))[current];
        if (!original) throw new Error("A frame is missing.");
        next = { takeId, original, shape: measureCanvas(original) };
      }
      if (loadId !== loadIdRef.current) return;
      const swapped = next;
      setFrames(frames.map((frame, index) => (index === current ? swapped : frame)));
      setPercents(percents.map((percent, index) => (index === current ? 100 : percent)));
    } catch (error) {
      if (loadId === loadIdRef.current) setSaveError(String((error as Error)?.message ?? error));
    }
    if (loadId === loadIdRef.current) setSwapping(false);
  };

  const save = async () => {
    if (!frames || saving || swapping) return;
    setSaving(true);
    setSaveError(null);
    try {
      const resized = frames.map(({ original, shape }, index) =>
        resizeFrame(original, shape, percents[index] ?? 100, isPixelArt));
      const edited = [];
      let start = 0;
      // Looking around saves both of its rows, so its versions stay complete sets.
      for (const row of rows) {
        const end = start + row.picks.length;
        edited.push({ rowId: row.id, strip: await encodeStrip(resized.slice(start, end)) });
        start = end;
      }
      const answer = await api.saveStudioAnimationFrames(project.id, edited);
      if (answer.ok) {
        onSaved(answer.data);
        return;
      }
      setSaveError(answer.message);
    } catch (error) {
      setSaveError(String((error as Error)?.message ?? error));
    }
    setSaving(false);
  };

  return (
    <AccessibleDialog
      isOpen
      onClose={onClose}
      titleId={titleId}
      isBusy={saving}
      closeOnBackdropClick={!isChanged}
      className="cc-dialog cc-fix-frame"
    >
      <div className="cc-dialog-head">
        <h2 id={titleId}>{`${t("cc.studio.frames.title")}: ${animationName}`}</h2>
        <span className="cc-spacer" />
        <button
          type="button"
          className="cc-icon-button"
          aria-label={t("common.close")}
          disabled={saving}
          onClick={onClose}
        >
          <IconX size={16} />
        </button>
      </div>

      {loadError && <LoadFailed message={loadError} onRetry={() => void load()} />}
      {!loadError && !frames && <div className="cc-fix-frame-loading"><PawTrail /></div>}
      {!loadError && frames && (
        <FrameEditor
          frames={frames}
          percents={percents}
          current={current}
          isPixelArt={isPixelArt}
          versions={versions}
          busy={saving || swapping}
          matchedFrame={oddFrame !== null && percents[oddFrame] !== 100 ? oddFrame : null}
          onSelect={setCurrent}
          onPercent={changePercent}
          onSwap={(takeId) => void swapFrame(takeId)}
          redo={(
            <Button variant="secondary" size="compact" disabled={isChanged || saving} onClick={onRedo}>
              <span className="cc-studio-priced">
                {t("cc.studio.redo.submit")}
                <CreditCost amount={redoCost} />
              </span>
            </Button>
          )}
        />
      )}

      {saveError && <PageNotice tone="error">{saveError}</PageNotice>}

      <div className="cc-dialog-footer">
        {isChanged && (
          <Button variant="secondary" disabled={saving || swapping} onClick={reset}>
            {t("cc.studio.size.reset")}
          </Button>
        )}
        <span className="cc-spacer" />
        <Button variant="secondary" disabled={saving} onClick={onClose}>{t("common.cancel")}</Button>
        <Button disabled={!isChanged || saving || swapping} onClick={() => void save()}>{t("cc.studio.size.save")}</Button>
      </div>
    </AccessibleDialog>
  );
}

function FrameEditor({ frames, percents, current, isPixelArt, versions, busy, matchedFrame, onSelect, onPercent, onSwap, redo }: {
  readonly frames: readonly LoadedFrame[];
  readonly percents: readonly number[];
  readonly current: number;
  readonly isPixelArt: boolean;
  readonly versions: readonly AnimationVersion[];
  readonly busy: boolean;
  /** The frame that was resized for the user when the window opened. */
  readonly matchedFrame: number | null;
  readonly onSelect: (frame: number) => void;
  readonly onPercent: (percent: number) => void;
  readonly onSwap: (takeId: number) => void;
  /** Offered while there is only one drawing. */
  readonly redo: React.ReactNode;
}) {
  const { t } = useI18n();
  const resized = useResizedFrames(frames, percents, isPixelArt);
  const loopFrame = useLoop(resized.length);
  const shape = frames[current]?.shape ?? null;
  const percent = percents[current] ?? 100;
  const limits = shape ? sizeLimits(shape) : { min: 100, max: 100 };
  const range = Math.max(1, limits.max - limits.min);
  const fill = `${Math.round(((percent - limits.min) / range) * 100)}%`;
  const beforeIndex = (current + resized.length - 1) % resized.length;
  // The frame before shows through only while sizes are compared; otherwise it looks like a shadow.
  const isComparing = percent !== 100 && resized.length > 1;

  return (
    <>
      <p className="cc-studio-muted">
        {matchedFrame === null
          ? t("cc.studio.size.hint")
          : t("cc.studio.size.matched", { frame: matchedFrame + 1 })}
      </p>
      <div className={`cc-fix-frame-frames ${isPixelArt ? "is-pixel" : ""}`}>
        {resized.map((frame, index) => (
          <button
            key={index}
            type="button"
            className={percents[index] === 100 ? undefined : "is-changed"}
            aria-pressed={index === current}
            aria-label={t("cc.studio.size.frame", { frame: index + 1 })}
            disabled={busy}
            onClick={() => onSelect(index)}
          >
            <FrameCanvas frame={frame} />
            <span aria-hidden="true">{index + 1}</span>
          </button>
        ))}
      </div>

      <div className={`cc-fix-frame-stages ${isPixelArt ? "is-pixel" : ""}`}>
        <figure>
          <FrameCanvas frame={resized[current]!} ghost={isComparing ? resized[beforeIndex] : undefined} />
          <figcaption>
            {isComparing
              ? t("cc.studio.frames.over", { frame: current + 1, before: beforeIndex + 1 })
              : t("cc.studio.size.frame", { frame: current + 1 })}
          </figcaption>
        </figure>
        <figure>
          <FrameCanvas frame={resized[loopFrame] ?? resized[0]!} />
          <figcaption>{t("cc.studio.size.loop")}</figcaption>
        </figure>
      </div>

      <div className="cc-fix-frame-tool">
        <span className="cc-fix-frame-label">{t("cc.studio.frames.size")}</span>
        <div className="cc-range cc-fix-frame-slider">
          <button
            type="button"
            className="cc-icon-button"
            aria-label={t("cc.studio.size.smaller")}
            disabled={busy || percent <= limits.min}
            onClick={() => onPercent(percent - 1)}
          >
            <IconMinus />
          </button>
          <input
            type="range"
            data-initial-focus
            min={limits.min}
            max={limits.max}
            step={1}
            value={percent}
            disabled={busy || !shape}
            aria-label={t("cc.studio.size.slider")}
            style={{ "--cc-range-fill": fill } as React.CSSProperties}
            onChange={(event) => onPercent(Number(event.target.value))}
          />
          <button
            type="button"
            className="cc-icon-button"
            aria-label={t("cc.studio.size.larger")}
            disabled={busy || percent >= limits.max}
            onClick={() => onPercent(percent + 1)}
          >
            <IconPlus />
          </button>
          <span className="cc-range-value">{percent}%</span>
        </div>
      </div>
      {versions.length === 1 && (
        <div className="cc-fix-frame-tool">
          <span className="cc-fix-frame-label">{t("cc.studio.frames.drawing")}</span>
          <p className="cc-studio-muted cc-fix-frame-single">{t("cc.studio.frames.onlyOne")}</p>
          {redo}
        </div>
      )}
      {versions.length > 1 && (
        <div className="cc-fix-frame-tool">
          <span className="cc-fix-frame-label">{t("cc.studio.frames.drawing")}</span>
          <div className="cc-fix-frame-drawings">
            {versions.map((version) => (
              <DrawingChoice
                key={version.key}
                version={version}
                column={current}
                isUsed={version.strips[0]?.takeId === frames[current]?.takeId}
                disabled={busy}
                onClick={onSwap}
              />
            ))}
          </div>
        </div>
      )}
    </>
  );
}

/** The same frame as another version has it. */
function DrawingChoice({ version, column, isUsed, disabled, onClick }: {
  readonly version: AnimationVersion;
  readonly column: number;
  readonly isUsed: boolean;
  readonly disabled: boolean;
  readonly onClick: (takeId: number) => void;
}) {
  const { t } = useI18n();
  const strip = version.strips[0]!;
  return (
    <button
      type="button"
      aria-pressed={isUsed}
      title={version.note || undefined}
      disabled={disabled}
      onClick={() => onClick(strip.takeId)}
    >
      <svg viewBox={`0 0 ${frameCell.width} ${frameCell.height}`} aria-hidden="true">
        {strip.url && (
          <image
            href={strip.url}
            x={-column * frameCell.width}
            width={strip.frames * frameCell.width}
            height={frameCell.height}
            preserveAspectRatio="none"
          />
        )}
      </svg>
      {t(studioVersionLabelKeys[version.kind])}
    </button>
  );
}

/** Resizes only the frame that changed; the others keep their canvas. */
function useResizedFrames(
  frames: readonly LoadedFrame[],
  percents: readonly number[],
  isPixelArt: boolean,
): readonly HTMLCanvasElement[] {
  const cacheRef = useRef(new Map<number, { readonly original: HTMLCanvasElement; readonly percent: number; readonly canvas: HTMLCanvasElement }>());
  return frames.map(({ original, shape }, index) => {
    const percent = percents[index] ?? 100;
    const cached = cacheRef.current.get(index);
    if (cached?.original === original && cached.percent === percent) return cached.canvas;
    const canvas = resizeFrame(original, shape, percent, isPixelArt);
    cacheRef.current.set(index, { original, percent, canvas });
    return canvas;
  });
}

function useLoop(count: number): number {
  const reducedMotion = usePrefersReducedMotion();
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (reducedMotion || count < 2) return;
    const timer = window.setInterval(() => setFrame((value) => (value + 1) % count), loopFrameMs);
    return () => window.clearInterval(timer);
  }, [count, reducedMotion]);
  return frame;
}

function FrameCanvas({ frame, ghost }: {
  readonly frame: HTMLCanvasElement;
  /** Shows through faintly, to compare sizes. */
  readonly ghost?: HTMLCanvasElement;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvasRef.current) showFrame(canvasRef.current, frame, ghost);
  }, [frame, ghost]);
  return <canvas ref={canvasRef} width={frameCell.width} height={frameCell.height} />;
}
