import type { CompanionRecord, CompanionSnapshot } from "../state/companion-state.js";

export interface CompanionCarrierPoolAdapters<Carrier extends object> {
  readonly isEligible: (record: CompanionRecord) => boolean;
  readonly create: (record: CompanionRecord) => Carrier;
  readonly sync: (carrier: Carrier, record: CompanionRecord, away: boolean) => void;
  readonly release: (carrier: Carrier, companionId: string) => void;
  readonly select: (carrier: Carrier | undefined, record: CompanionRecord | undefined) => void;
}

/** Identity ownership only; window and persistence operations belong to the adapter. */
export function createCompanionCarrierPool<Carrier extends object>(adapters: CompanionCarrierPoolAdapters<Carrier>) {
  const carriers = new Map<string, Carrier>();
  let selectedId: string | undefined;
  let disposed = false;
  let reconciling = false;
  let pending: { snapshot: CompanionSnapshot; away: boolean } | undefined;

  function reconcile(snapshot: CompanionSnapshot, away: boolean): void {
    if (disposed) return;
    pending = { snapshot, away };
    if (reconciling) return;

    reconciling = true;
    try {
      while (pending && !disposed) {
        const current = pending;
        pending = undefined;
        const eligible = new Map(
          current.snapshot.companions
            .filter((record) => adapters.isEligible(record))
            .map((record) => [record.id, record] as const),
        );
        if (pending || disposed) continue;

        for (const [id, carrier] of carriers) {
          if (eligible.has(id)) continue;
          carriers.delete(id);
          if (selectedId === id) {
            selectedId = undefined;
            adapters.select(undefined, undefined);
          }
          adapters.release(carrier, id);
          if (pending || disposed) break;
        }
        if (pending || disposed) continue;

        for (const record of eligible.values()) {
          let carrier = carriers.get(record.id);
          if (carrier === undefined) {
            carrier = adapters.create(record);
            if (disposed) {
              adapters.release(carrier, record.id);
              break;
            }
            carriers.set(record.id, carrier);
            if (pending) break;
          }
          adapters.sync(carrier, record, current.away);
          if (pending || disposed) break;
        }
        if (pending || disposed) continue;

        const record = eligible.get(current.snapshot.primaryCompanionId);
        const id = record?.id;
        if (selectedId !== id) {
          selectedId = id;
          adapters.select(id === undefined ? undefined : carriers.get(id), record);
        }
      }
    } finally {
      reconciling = false;
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    pending = undefined;
    const remaining = [...carriers];
    carriers.clear();
    if (selectedId !== undefined) {
      selectedId = undefined;
      adapters.select(undefined, undefined);
    }
    for (const [id, carrier] of remaining) adapters.release(carrier, id);
  }

  return {
    reconcile,
    get: (id: string): Carrier | undefined => carriers.get(id),
    list: (): ReadonlyArray<readonly [string, Carrier]> => [...carriers],
    dispose,
  };
}
