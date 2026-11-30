import type { ProviderAdapter } from "./types.js";

/**
 * The brand logo for a provider profile, when it points at a known service.
 * Logos are bundled under renderer/public/provider-logos (dashboard-icons,
 * Apache-2.0, and theSVG, MIT; logos are their owners' trademarks).
 * Monochrome logos are black and get inverted in the dark theme.
 */
export type ProviderBrand = {
  readonly logo: string;
  readonly monochrome: boolean;
};

const brands = {
  openai: { logo: "provider-logos/openai.svg", monochrome: true },
  anthropic: { logo: "provider-logos/anthropic.svg", monochrome: false },
  elevenlabs: { logo: "provider-logos/elevenlabs.svg", monochrome: true },
  openrouter: { logo: "provider-logos/openrouter.svg", monochrome: true },
  ollama: { logo: "provider-logos/ollama.svg", monochrome: true },
  minimax: { logo: "provider-logos/minimax.svg", monochrome: false },
  vllm: { logo: "provider-logos/vllm.svg", monochrome: false },
} as const satisfies Record<string, ProviderBrand>;

function parseUrl(baseUrl: string | undefined): URL | null {
  if (!baseUrl) return null;
  try {
    return new URL(baseUrl);
  } catch {
    return null;
  }
}

export function providerBrand(profile: {
  readonly id: string;
  readonly adapter: ProviderAdapter;
  readonly baseUrl?: string;
}): ProviderBrand | null {
  const url = parseUrl(profile.baseUrl);
  const host = url?.hostname.toLowerCase() ?? "";
  const id = profile.id.toLowerCase();

  if (host.endsWith("openrouter.ai") || id.includes("openrouter")) return brands.openrouter;
  if (host.endsWith("openai.com") || profile.adapter === "openai-realtime") return brands.openai;
  if (host.endsWith("anthropic.com") || profile.adapter === "anthropic-text") return brands.anthropic;
  if (host.endsWith("elevenlabs.io") || profile.adapter.startsWith("elevenlabs")) return brands.elevenlabs;
  if (host.endsWith("minimax.io") || host.endsWith("minimaxi.com") || profile.adapter === "minimax-tts") return brands.minimax;
  if (id.includes("ollama") || url?.port === "11434") return brands.ollama;
  if (id.includes("vllm")) return brands.vllm;
  return null;
}
