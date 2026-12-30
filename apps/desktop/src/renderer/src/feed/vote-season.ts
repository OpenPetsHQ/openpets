export type VoteSeason = "autumn" | "halloween" | "love" | "new-year" | "spring" | "summer" | "winter";

/** Short celebrations, as [first day, last day] in month * 100 + day; checked before the seasons. */
const CELEBRATIONS: readonly (readonly [VoteSeason, number, number])[] = [
  ["new-year", 1226, 1231],
  ["new-year", 101, 107],
  ["love", 207, 214],
  ["halloween", 1018, 1031],
];

/** The decoration for a vote, from the day it opened. */
export function voteSeason(unixSeconds: number): VoteSeason {
  const date = new Date(unixSeconds * 1000);
  const month = date.getUTCMonth() + 1;
  const day = month * 100 + date.getUTCDate();
  const celebration = CELEBRATIONS.find(([, first, last]) => day >= first && day <= last);
  if (celebration) {
    return celebration[0];
  }
  if (month === 12 || month <= 2) return "winter";
  if (month <= 5) return "spring";
  if (month <= 8) return "summer";
  return "autumn";
}
