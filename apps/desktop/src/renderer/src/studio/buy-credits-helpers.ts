import type { StudioCreditPack } from "../../../studio/studio-billing-contract.js";

/**
 * Picks the smallest pack covering `need - balance`, or the middle pack when
 * opening the dialog for a general top-up.
 */
export function selectDefaultCreditPack(
  packs: readonly StudioCreditPack[],
  balance: number,
  need: number | null | undefined,
): string | null {
  if (packs.length === 0) {
    return null;
  }
  const missing = need !== null && need !== undefined ? Math.max(0, need - balance) : 0;
  if (missing > 0) {
    const covering = packs.find((pack) => pack.credits >= missing);
    if (covering) {
      return covering.id;
    }
  }
  const middleIndex = Math.floor((packs.length - 1) / 2);
  return packs[middleIndex]?.id ?? packs[0]?.id ?? null;
}

/**
 * Returns the pack ID with the lowest price per credit when two or more packs
 * are available.
 */
export function findBestValuePackId(packs: readonly StudioCreditPack[]): string | null {
  if (packs.length < 2) {
    return null;
  }
  let best = packs[0]!;
  for (let i = 1; i < packs.length; i += 1) {
    const candidate = packs[i]!;
    if (candidate.amount / candidate.credits < best.amount / best.credits) {
      best = candidate;
    }
  }
  return best.id;
}

/**
 * Estimates how many complete custom Classic pets a pack can create.
 */
export function estimatePetsForPack(credits: number, fullPetCost: number): number | null {
  if (fullPetCost <= 0 || credits <= 0) {
    return null;
  }
  return Math.max(1, Math.floor(credits / fullPetCost));
}

/**
 * Formats an integer amount in the currency's smallest unit (e.g. cents).
 */
export function formatMinorCurrency(amount: number, currency: string, locale: string): string {
  const code = currency.trim().toUpperCase() || "USD";
  const value = amount / 100;
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ${code}`;
  }
}
