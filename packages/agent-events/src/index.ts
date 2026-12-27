export type HookSpeechCategory = "thinking" | "success" | "error" | "permission" | "question";

export const hookSpeechPools: Record<HookSpeechCategory, readonly string[]> = {
  thinking: ["Thinking it through", "Let me check", "On it", "Working it out"],
  success: ["Done", "That worked", "All set", "Nice, finished"],
  error: ["Something failed", "Needs another look", "Hit a snag", "Not quite there"],
  permission: ["Approval needed"],
  question: ["Question for you", "Quick question", "Need your input"],
};

export function pickHookSpeech(category: HookSpeechCategory, random: () => number = Math.random): string {
  const pool = hookSpeechPools[category];
  return pool[Math.max(0, Math.min(pool.length - 1, Math.floor(random() * pool.length)))] ?? pool[0] ?? "Working";
}

export function validateHookSpeech(message: string): string {
  if (typeof message !== "string") throw new Error("Hook speech must be a string.");
  const trimmed = message.trim();
  if (trimmed.length < 1 || trimmed.length > 140) throw new Error("Hook speech length is invalid.");
  if (/[\0\r\n]/.test(trimmed)) throw new Error("Hook speech must be single line.");
  return trimmed;
}
