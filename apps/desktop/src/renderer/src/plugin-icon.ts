/** Plugin icons reach the renderer as base64 SVG, PNG, or WebP data URLs. */
export function isPluginIconDataUrl(value: string | undefined): value is string {
  return typeof value === "string" && /^data:image\/(?:svg\+xml|png|webp);base64,[a-z0-9+/=]+$/iu.test(value);
}
