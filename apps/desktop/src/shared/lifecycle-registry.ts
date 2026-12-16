export type LifecycleDisposer = () => void;

export interface EventEmitterLike {
  on(event: never, listener: (...args: unknown[]) => void): unknown;
  off?(event: never, listener: (...args: unknown[]) => void): unknown;
  removeListener?(event: never, listener: (...args: unknown[]) => void): unknown;
}

type RuntimeEmitter = {
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  off?(event: string, listener: (...args: unknown[]) => void): unknown;
  removeListener?(event: string, listener: (...args: unknown[]) => void): unknown;
};

export interface LifecycleScope {
  readonly size: number;
  track(disposer: LifecycleDisposer): LifecycleDisposer;
  addInterval(fn: () => void, ms: number, options?: { readonly unref?: boolean }): NodeJS.Timeout;
  addTimeout(fn: () => void, ms: number, options?: { readonly unref?: boolean }): NodeJS.Timeout;
  addListener<TArgs extends readonly unknown[]>(
    emitter: EventEmitterLike,
    event: string,
    listener: (...args: TArgs) => void,
  ): LifecycleDisposer;
  dispose(): void;
}

/**
 * Owner-scoped resource registry for timers, event listeners, and custom teardown callbacks.
 * Disposers execute in reverse (LIFO) registration order and remain resilient if one throws.
 */
export function createLifecycleScope(options?: { readonly onError?: (error: unknown) => void }): LifecycleScope {
  const disposers = new Set<LifecycleDisposer>();

  const track = (disposer: LifecycleDisposer): LifecycleDisposer => {
    let active = true;
    const release: LifecycleDisposer = () => {
      if (!active) return;
      active = false;
      disposers.delete(release);
      disposer();
    };
    disposers.add(release);
    return release;
  };

  return {
    get size(): number {
      return disposers.size;
    },
    track,
    addInterval(fn, ms, timerOptions) {
      const handle = setInterval(fn, ms);
      if (timerOptions?.unref !== false) handle.unref?.();
      track(() => clearInterval(handle));
      return handle;
    },
    addTimeout(fn, ms, timerOptions) {
      let release: LifecycleDisposer | null = null;
      const handle = setTimeout(() => {
        if (release) disposers.delete(release);
        fn();
      }, ms);
      if (timerOptions?.unref !== false) handle.unref?.();
      release = track(() => clearTimeout(handle));
      return handle;
    },
    addListener<TArgs extends readonly unknown[]>(
      emitter: EventEmitterLike,
      event: string,
      listener: (...args: TArgs) => void,
    ) {
      const runtimeEmitter = emitter as RuntimeEmitter;
      const wrapped = (...args: unknown[]) => {
        listener(...(args as unknown as TArgs));
      };
      runtimeEmitter.on(event, wrapped);
      return track(() => {
        if (typeof runtimeEmitter.off === "function") {
          runtimeEmitter.off(event, wrapped);
        } else {
          runtimeEmitter.removeListener?.(event, wrapped);
        }
      });
    },
    dispose(): void {
      const snapshot = [...disposers].reverse();
      disposers.clear();
      for (const release of snapshot) {
        try {
          release();
        } catch (error) {
          options?.onError?.(error);
        }
      }
    },
  };
}
