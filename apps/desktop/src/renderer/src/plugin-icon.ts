/** Plugin icons reach the renderer as main-validated `data:image/` URLs. */
export function isPluginIconDataUrl(value: string | undefined): value is string {
  return typeof value === "string" && /^data:image\//i.test(value);
}
