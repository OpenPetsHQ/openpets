type PluginLog<Level extends string> = (level: Level, message: string, fields?: Record<string, unknown>) => void;
type LogFields = Record<string, unknown>;

interface FailureRecord {
  readonly pluginId: unknown;
  readonly host: unknown;
  readonly loggedAt: number;
  readonly skipped: number;
}

const repeatWindowMs = 10 * 60_000;
const maxTrackedFailures = 200;

/**
 * Collapses a plugin's repeated identical network failures to one line per
 * window. Only network calls are covered: they alone report recoveries, which
 * make the next failure visible again. Everything else passes through.
 */
export function throttleRepeatedPluginFailures<Level extends string>(
  log: PluginLog<Level>,
  now: () => number = () => performance.now(),
): PluginLog<Level> {
  const failures = new Map<string, FailureRecord>();

  return (level, message, fields) => {
    if (!fields) {
      log(level, message, fields);
      return;
    }

    if (message === "plugin js host start") {
      forgetFailures(failures, (failure) => failure.pluginId === fields.pluginId);
      log(level, message, fields);
      return;
    }

    if (message === "plugin network request" && fields.phase === "success") {
      const skipped = forgetFailures(failures, (failure) => failure.pluginId === fields.pluginId && failure.host === fields.host);
      log(level, message, withSkipped(fields, skipped));
      return;
    }

    if (!isNetworkFailure(message, fields)) {
      log(level, message, fields);
      return;
    }

    const key = JSON.stringify([message, fields.pluginId, fields.route, fields.method, fields.host, fields.phase, fields.reason]);
    const previous = failures.get(key);
    const time = now();
    if (previous && time - previous.loggedAt < repeatWindowMs) {
      failures.set(key, { ...previous, skipped: previous.skipped + 1 });
      return;
    }

    failures.delete(key);
    evictOldestFailure(failures);
    failures.set(key, { pluginId: fields.pluginId, host: fields.host, loggedAt: time, skipped: 0 });
    log(level, message, withSkipped(fields, previous?.skipped ?? 0));
  };
}

function isNetworkFailure(message: string, fields: LogFields): boolean {
  if (message === "plugin network request") return fields.phase === "fail" || fields.phase === "denied";
  return message === "plugin sdk dispatch failed" && (fields.route === "net.fetch" || fields.route === "net.stream");
}

function withSkipped(fields: LogFields, skipped: number): LogFields {
  return skipped > 0 ? { ...fields, skipped } : fields;
}

function forgetFailures(failures: Map<string, FailureRecord>, matches: (failure: FailureRecord) => boolean): number {
  let skipped = 0;
  for (const [key, failure] of failures) {
    if (!matches(failure)) continue;
    skipped += failure.skipped;
    failures.delete(key);
  }
  return skipped;
}

function evictOldestFailure(failures: Map<string, FailureRecord>): void {
  if (failures.size < maxTrackedFailures) return;
  const oldest = failures.keys().next().value;
  if (oldest !== undefined) failures.delete(oldest);
}
