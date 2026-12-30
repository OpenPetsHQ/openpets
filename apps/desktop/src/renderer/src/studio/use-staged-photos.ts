import { useCallback, useEffect, useRef, useState } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import {
  STUDIO_PROJECT_LIMITS,
  type StagedStudioPhotoSummary,
} from "../../../studio/studio-billing-contract.js";
import { useI18n } from "../i18n.js";

/**
 * Owns the reference photos of a pet that is not created yet. The app holds the
 * photos themselves; this releases them when the form closes or drops one.
 */
export function useStagedPhotos({ api, active, onProblem }: {
  readonly api: ControlCenterApi;
  /** While false, photos that finish loading late are released instead of added. */
  readonly active: boolean;
  readonly onProblem: (message: string) => void;
}) {
  const { t } = useI18n();
  const [photos, setPhotos] = useState<readonly StagedStudioPhotoSummary[]>([]);
  const photosRef = useRef<readonly StagedStudioPhotoSummary[]>([]);
  const activeRef = useRef(active);

  const update = useCallback((next: readonly StagedStudioPhotoSummary[]) => {
    photosRef.current = next;
    setPhotos(next);
  }, []);

  const release = useCallback((items: readonly StagedStudioPhotoSummary[]) => {
    if (items.length > 0) {
      void api.clearStudioProjectPhotos(items.map((photo) => photo.handle));
    }
  }, [api]);

  const clear = useCallback(() => {
    release(photosRef.current);
    update([]);
  }, [release, update]);

  useEffect(() => {
    activeRef.current = active;
    if (!active) {
      clear();
    }
    return () => {
      activeRef.current = false;
    };
  }, [active, clear]);

  useEffect(() => () => release(photosRef.current), [release]);

  /** Adds what fits and says so when something was left out. */
  const add = (added: readonly StagedStudioPhotoSummary[]) => {
    if (!activeRef.current) {
      release(added);
      return;
    }
    const room = Math.max(0, STUDIO_PROJECT_LIMITS.maxPhotos - photosRef.current.length);
    const leftOut = added.slice(room);
    release(leftOut);
    update([...photosRef.current, ...added.slice(0, room)]);
    if (leftOut.length > 0) {
      onProblem(t("cc.studio.create.tooManyPhotos", { max: STUDIO_PROJECT_LIMITS.maxPhotos }));
    }
  };

  const pick = async () => {
    const result = await api.pickStudioProjectPhotos();
    if (result.ok) {
      add(result.data);
    } else if (activeRef.current) {
      onProblem(result.message);
    }
  };

  const addFiles = async (files: readonly File[]) => {
    const images = files.filter((file) => file.type.startsWith("image/"));
    const room = Math.max(0, STUDIO_PROJECT_LIMITS.maxPhotos - photosRef.current.length);
    if (images.length < files.length) {
      onProblem(t("cc.studio.create.invalidPhotoType"));
    } else if (images.length > room) {
      onProblem(t("cc.studio.create.tooManyPhotos", { max: STUDIO_PROJECT_LIMITS.maxPhotos }));
    }
    for (const file of images.slice(0, room)) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!activeRef.current) return;
      const staged = await api.stageStudioProjectPhoto(bytes, file.name);
      if (!staged.ok) {
        if (activeRef.current) onProblem(staged.message);
        return;
      }
      add([staged.data]);
    }
  };

  const remove = (handle: string) => {
    release(photosRef.current.filter((photo) => photo.handle === handle));
    update(photosRef.current.filter((photo) => photo.handle !== handle));
  };

  return { photos, pick, addFiles, remove, clear };
}
