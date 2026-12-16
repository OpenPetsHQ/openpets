/** One admission owner for the shared generated-audio and system-speech output. */
type VoiceOutputLease = { cancel(): void; done: Promise<void>; released: boolean; drained: boolean };
let current: VoiceOutputLease | null = null;

export function acquireVoiceOutput(priority: "host" | "plugin", cancel: () => void): { ready: Promise<void>; isCurrent(): boolean; release(): void } {
  if (priority === "plugin" && current) throw new Error("Voice output is busy. Try again when the current speech finishes.");
  const previous = current;
  let resolveDone!: () => void;
  const released = new Promise<void>((resolve) => { resolveDone = resolve; });
  const done = previous ? Promise.all([previous.done, released]).then(() => undefined) : released;
  const lease: VoiceOutputLease = { cancel, done, released: false, drained: false };
  current = lease;
  void done.then(() => {
    lease.drained = true;
    if (current === lease) current = null;
  });
  if (previous) {
    cancelLeaseBestEffort(previous);
  }
  return {
    ready: previous?.done ?? Promise.resolve(),
    isCurrent: () => current === lease && !lease.released,
    release: () => {
      if (lease.released) return;
      lease.released = true;
      if (!previous || previous.drained) {
        lease.drained = true;
        if (current === lease) current = null;
      }
      resolveDone();
    },
  };
}

function cancelLeaseBestEffort(lease: VoiceOutputLease): void {
  try {
    lease.cancel();
  } catch {
    return;
  }
}
