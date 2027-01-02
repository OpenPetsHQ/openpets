/** Something slow to build that the next page can take over, such as a 3D pet on its canvas. */
export interface PooledView {
  dispose(): void;
}

export interface PooledViewLease<View extends PooledView> {
  readonly view: Promise<View>;
  /** Hands the view back. It stays ready for a while, in case the next page shows the same pet. */
  release(): void;
  /** The view broke, so nobody may get it again. */
  discard(): void;
}

interface Entry<View> {
  readonly key: object;
  readonly view: Promise<View>;
  isDropped: boolean;
  expiry: ReturnType<typeof setTimeout> | null;
}

/**
 * Keeps the last unused view for `keepMs`, so moving between two pages that
 * show the same pet does not build it twice. A view is never shared: a second
 * user at the same time gets one of their own.
 */
export function createPetModelPool<View extends PooledView>(keepMs: number): {
  /** `key` stands for what the view shows; `build` only runs when no view of it is ready. */
  lease(key: object, build: () => Promise<View>): PooledViewLease<View>;
} {
  let resting: Entry<View> | null = null;

  function drop(entry: Entry<View>): void {
    if (entry.isDropped) return;
    entry.isDropped = true;
    if (entry.expiry) clearTimeout(entry.expiry);
    if (resting === entry) resting = null;
    // A build that failed has nothing to clean up, and its user was told.
    void entry.view.then((view) => view.dispose(), () => undefined);
  }

  function rest(entry: Entry<View>): void {
    if (resting) drop(resting);
    resting = entry;
    entry.expiry = setTimeout(() => drop(entry), keepMs);
  }

  function take(key: object, build: () => Promise<View>): Entry<View> {
    if (resting?.key === key) {
      const entry = resting;
      resting = null;
      if (entry.expiry) clearTimeout(entry.expiry);
      entry.expiry = null;
      return entry;
    }
    const entry: Entry<View> = { key, view: build(), isDropped: false, expiry: null };
    entry.view.catch(() => drop(entry));
    return entry;
  }

  return {
    lease(key, build) {
      const entry = take(key, build);
      let isOver = false;
      return {
        view: entry.view,
        release() {
          if (isOver) return;
          isOver = true;
          if (!entry.isDropped) rest(entry);
        },
        discard() {
          isOver = true;
          drop(entry);
        },
      };
    },
  };
}
