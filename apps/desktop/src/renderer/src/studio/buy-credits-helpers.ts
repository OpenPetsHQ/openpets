import type { StudioCreditPack } from "../../../studio/studio-billing-contract.js";

/**
 * The pack picked at first: the smallest that covers what the user is short of,
 * the best value when none does, and a middle one when they are just topping up.
 */
export function recommendCreditPack(
  packs: readonly StudioCreditPack[],
  balance: number,
  need: number | null,
): string | null {
  const missing = need === null ? 0 : need - balance;
  if (missing > 0) {
    const covering = packs.find((pack) => pack.credits >= missing);
    return covering?.id ?? findBestValuePackId(packs) ?? packs[0]?.id ?? null;
  }
  return packs[Math.floor(packs.length / 2)]?.id ?? null;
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
 * How much cheaper a pack's credits are than in the dearest pack, in whole
 * percent rounded down.
 */
export function packSavingPercent(pack: StudioCreditPack, packs: readonly StudioCreditPack[]): number {
  const dearest = Math.max(...packs.map((item) => item.amount / item.credits));
  const saving = 1 - pack.amount / pack.credits / dearest;
  // The nudge keeps an exact 40% from turning into 39% through rounding.
  return Math.floor(saving * 100 + 1e-6);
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
 * Whole amounts go without cents: $20, but $1.50.
 */
export function formatMinorCurrency(amount: number, currency: string, locale: string): string {
  const code = currency.trim().toUpperCase() || "USD";
  const value = amount / 100;
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      ...(Number.isInteger(value) && { maximumFractionDigits: 0, minimumFractionDigits: 0 }),
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ${code}`;
  }
}
