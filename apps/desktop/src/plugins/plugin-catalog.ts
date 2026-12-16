import { fetchBoundedResponse } from "../shared/bounded-http.js";
import { validatePluginCatalog, type PluginCatalog, type PluginCatalogEntry, type PluginCatalogEntryV2 } from "./plugin-catalog-validation.js";
import { marketplaceOrigin } from "./plugin-marketplace.js";

export const pluginCatalogUrl = "https://studio-api.openpets.dev/api/marketplace/catalog.v2.json";
export const pluginCatalogV2Url = pluginCatalogUrl;
const maxCatalogBytes = 2 * 1024 * 1024;
const catalogTimeoutMs = 15_000;
const cached = new Map<string, PluginCatalog>();

export type PluginCatalogOptions = {
  readonly refresh?: boolean;
  readonly fetchImpl?: typeof fetch;
  readonly url?: string;
  readonly sdkMajor?: number;
  readonly appVersion?: string;
};

function resolveCatalogUrl(options: PluginCatalogOptions): string {
  if (options.url) return options.url;
  const target = new URL("/api/marketplace/catalog.v2.json", marketplaceOrigin());
  if (options.sdkMajor !== undefined) {
    if (!Number.isSafeInteger(options.sdkMajor) || options.sdkMajor < 1 || options.sdkMajor > 99) {
      throw new Error("Invalid plugin catalog SDK major filter.");
    }
    target.searchParams.set("sdkMajor", String(options.sdkMajor));
  }
  if (options.appVersion !== undefined) {
    target.searchParams.set("appVersion", options.appVersion);
  }
  return target.href;
}

export async function getPluginCatalog(options: PluginCatalogOptions = {}): Promise<PluginCatalog> {
  const url = resolveCatalogUrl(options);
  const cacheKey = url;
  const cachedCatalog = cached.get(cacheKey);
  if (cachedCatalog && !options.refresh) return cachedCatalog;
  const lease = await fetchBoundedResponse(url, {
    fetchImpl: options.fetchImpl,
    timeoutMs: catalogTimeoutMs,
    maxBytes: maxCatalogBytes,
    redirect: "error",
    credentials: "omit",
    requireBody: true,
    missingBodyMessage: "Plugin catalog response body is unavailable.",
    oversizedMessage: "Plugin catalog response is too large.",
  });
  try {
    if (!lease.response.ok) throw new Error(`Plugin catalog fetch failed with HTTP ${lease.response.status}.`);
    const catalog = validatePluginCatalog(await lease.readJson());
    if (catalog.version !== 2) throw new Error("Marketplace catalog must use version 2.");
    cached.set(cacheKey, catalog);
    return catalog;
  } finally {
    await lease.release();
  }
}

export async function getCatalogPlugin(id: string, options: PluginCatalogOptions = {}): Promise<PluginCatalogEntry | PluginCatalogEntryV2> {
  const catalog = await getPluginCatalog(options);
  const plugin = catalog.plugins.find((entry) => entry.id === id);
  if (!plugin) throw new Error("Plugin is not in the catalog.");
  return plugin;
}
