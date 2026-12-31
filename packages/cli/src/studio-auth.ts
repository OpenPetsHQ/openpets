import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, hostname } from "node:os";
import { dirname, join } from "node:path";

export const DEFAULT_STUDIO_API_URL = "https://studio-api.openpets.dev";
export const DEFAULT_STUDIO_SITE_URL = "https://openpets.dev";
const LOGIN_TIMEOUT_MS = 180_000;
const MAX_CALLBACK_BYTES = 16 * 1024;

export type StoredStudioCredential = {
  readonly token: string;
  readonly username?: string;
  readonly email?: string;
  readonly scopes?: readonly string[];
  readonly updatedAt: string;
};

type CredentialsFile = {
  readonly version: 1;
  readonly studio: Record<string, StoredStudioCredential>;
};

export type VerifiedStudioAccount = {
  readonly id: string;
  readonly username: string;
  readonly email: string;
  readonly admin: boolean;
};

export type StudioLoginOptions = {
  readonly apiUrl?: string;
  readonly siteUrl?: string;
  readonly token?: string;
  readonly admin?: boolean;
  readonly noBrowser?: boolean;
  readonly label?: string;
  readonly timeoutMs?: number;
  readonly credentialsPath?: string;
  readonly fetchImpl?: typeof fetch;
  readonly openBrowser?: (url: string) => void;
  readonly onAuthUrl?: (url: string) => void;
};

export function normalizeOrigin(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

export function resolveCredentialsPath(overridePath?: string): string {
  if (overridePath) return overridePath;
  const envPath = process.env.OPENPETS_CREDENTIALS_PATH?.trim();
  if (envPath) return envPath;
  const xdgConfig = process.env.XDG_CONFIG_HOME?.trim();
  const baseDir = xdgConfig || join(homedir(), ".config");
  return join(baseDir, "openpets", "credentials.json");
}

function readCredentialsFile(filePath: string): CredentialsFile {
  if (!existsSync(filePath)) {
    return { version: 1, studio: {} };
  }
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as Partial<CredentialsFile>;
    if (parsed && typeof parsed === "object" && parsed.studio && typeof parsed.studio === "object") {
      return { version: 1, studio: { ...parsed.studio } };
    }
  } catch {
    // Ignore corrupt credentials file and treat as signed out.
  }
  return { version: 1, studio: {} };
}

function writeCredentialsFile(filePath: string, data: CredentialsFile): void {
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tempPath = `${filePath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  writeFileSync(tempPath, `${JSON.stringify(data, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  try {
    chmodSync(tempPath, 0o600);
  } catch {
    // Best-effort on platforms that ignore POSIX modes (Windows).
  }
  renameSync(tempPath, filePath);
}

export function readStoredStudioCredential(
  apiUrl: string = DEFAULT_STUDIO_API_URL,
  overridePath?: string,
): StoredStudioCredential | null {
  const filePath = resolveCredentialsPath(overridePath);
  const data = readCredentialsFile(filePath);
  const entry = data.studio[normalizeOrigin(apiUrl)];
  if (!entry || typeof entry.token !== "string" || !entry.token.trim()) {
    return null;
  }
  return entry;
}

export function saveStoredStudioCredential(
  apiUrl: string,
  credential: Omit<StoredStudioCredential, "updatedAt">,
  overridePath?: string,
): string {
  const filePath = resolveCredentialsPath(overridePath);
  const data = readCredentialsFile(filePath);
  data.studio[normalizeOrigin(apiUrl)] = {
    ...credential,
    updatedAt: new Date().toISOString(),
  };
  writeCredentialsFile(filePath, data);
  return filePath;
}

export function clearStoredStudioCredential(
  apiUrl: string = DEFAULT_STUDIO_API_URL,
  overridePath?: string,
): boolean {
  const filePath = resolveCredentialsPath(overridePath);
  if (!existsSync(filePath)) return false;
  const data = readCredentialsFile(filePath);
  const key = normalizeOrigin(apiUrl);
  if (!(key in data.studio)) return false;
  delete data.studio[key];
  if (Object.keys(data.studio).length === 0) {
    try {
      unlinkSync(filePath);
    } catch {
      writeCredentialsFile(filePath, data);
    }
  } else {
    writeCredentialsFile(filePath, data);
  }
  return true;
}

export function resolveStudioToken(options: {
  readonly token?: string;
  readonly apiUrl?: string;
  readonly credentialsPath?: string;
} = {}): { readonly token: string; readonly source: "flag" | "env" | "credentials" } | null {
  const flagToken = options.token?.trim();
  if (flagToken) return { token: flagToken, source: "flag" };
  const envToken = process.env.OPENPETS_STUDIO_TOKEN?.trim();
  if (envToken) return { token: envToken, source: "env" };
  const apiUrl = options.apiUrl ?? process.env.OPENPETS_STUDIO_API_URL ?? DEFAULT_STUDIO_API_URL;
  const stored = readStoredStudioCredential(apiUrl, options.credentialsPath);
  if (stored?.token) return { token: stored.token, source: "credentials" };
  return null;
}

export async function verifyStudioToken(
  apiUrl: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<VerifiedStudioAccount> {
  const normalizedApi = normalizeOrigin(apiUrl);
  const response = await fetchImpl(`${normalizedApi}/api/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
  const text = await response.text();
  let body: { readonly user?: { readonly id?: string; readonly username?: string; readonly email?: string; readonly admin?: boolean }; readonly detail?: string } = {};
  try {
    body = text ? (JSON.parse(text) as typeof body) : {};
  } catch {
    // Non-JSON response handled below.
  }
  if (!response.ok || !body.user?.id) {
    throw new Error(body.detail || `Studio token verification failed (HTTP ${response.status}).`);
  }
  return {
    id: body.user.id,
    username: body.user.username || "",
    email: body.user.email || "",
    admin: body.user.admin === true,
  };
}

export function parseStudioSiteUrl(siteUrl: string): URL {
  const parsedSite = new URL(siteUrl);
  const isHttps = parsedSite.protocol === "https:";
  const isLoopbackHttp =
    parsedSite.protocol === "http:"
    && (parsedSite.hostname === "localhost" || parsedSite.hostname === "127.0.0.1");
  if (!isHttps && !isLoopbackHttp) {
    throw new Error(
      `Studio site URL must use https: (or http: on localhost/127.0.0.1), received "${parsedSite.protocol}".`,
    );
  }
  return parsedSite;
}

export function buildStudioAuthUrl(siteUrl: string, query: URLSearchParams): string {
  const parsedSite = parseStudioSiteUrl(siteUrl);
  const authUrl = new URL("/studio/cli-auth", parsedSite.origin);
  authUrl.search = query.toString();
  return authUrl.href;
}

export function resolveBrowserOpenCommand(
  url: string,
  platform: NodeJS.Platform = process.platform,
): { readonly command: string; readonly args: readonly string[] } {
  const validatedUrl = parseStudioSiteUrl(url).href;
  if (platform === "darwin") {
    return { command: "open", args: [validatedUrl] };
  }
  if (platform === "win32") {
    return {
      command: "rundll32.exe",
      args: ["url.dll,FileProtocolHandler", validatedUrl],
    };
  }
  return { command: "xdg-open", args: [validatedUrl] };
}

export function openBrowserUrl(
  url: string,
  options: {
    readonly platform?: NodeJS.Platform;
    readonly spawnImpl?: typeof spawn;
  } = {},
): void {
  const { command, args } = resolveBrowserOpenCommand(url, options.platform);
  const spawnFn = options.spawnImpl ?? spawn;
  try {
    const child = spawnFn(command, [...args], {
      stdio: "ignore",
      detached: true,
      shell: false,
    });
    child.unref();
  } catch {
    // User can always open the printed URL manually.
  }
}

function defaultOpenBrowser(url: string): void {
  openBrowserUrl(url);
}

export async function loginStudio(options: StudioLoginOptions = {}): Promise<{
  readonly account: VerifiedStudioAccount;
  readonly credentialsPath: string;
  readonly apiUrl: string;
}> {
  const apiUrl = normalizeOrigin(options.apiUrl ?? process.env.OPENPETS_STUDIO_API_URL ?? DEFAULT_STUDIO_API_URL);
  const siteUrl = normalizeOrigin(options.siteUrl ?? process.env.OPENPETS_STUDIO_SITE_URL ?? DEFAULT_STUDIO_SITE_URL);
  const fetchImpl = options.fetchImpl ?? fetch;

  const directToken = options.token?.trim();
  if (directToken) {
    const account = await verifyStudioToken(apiUrl, directToken, fetchImpl);
    const credentialsPath = saveStoredStudioCredential(
      apiUrl,
      { token: directToken, username: account.username, email: account.email },
      options.credentialsPath,
    );
    return { account, credentialsPath, apiUrl };
  }

  const parsedSite = parseStudioSiteUrl(siteUrl);
  const allowedOrigin = parsedSite.origin;
  const state = randomBytes(16).toString("base64url");
  const label = (options.label || `CLI (${hostname()})`).slice(0, 60);
  const timeoutMs = options.timeoutMs ?? LOGIN_TIMEOUT_MS;

  const callbackResult = await new Promise<{ readonly token: string; readonly scopes?: readonly string[] }>((resolveAuth, rejectAuth) => {
    let settled = false;
    const server = createServer((req, res) => {
      const origin = req.headers.origin;
      const corsOrigin = origin === allowedOrigin ? allowedOrigin : "";
      const setCors = (): void => {
        if (corsOrigin) {
          res.setHeader("Access-Control-Allow-Origin", corsOrigin);
          res.setHeader("Vary", "Origin");
        }
        res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "content-type");
      };

      if (req.method === "OPTIONS" && req.url === "/callback") {
        setCors();
        res.writeHead(204);
        res.end();
        return;
      }
      if (req.method !== "POST" || req.url !== "/callback") {
        setCors();
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "not_found" }));
        return;
      }

      const chunks: Buffer[] = [];
      let total = 0;
      req.on("data", (chunk: Buffer) => {
        total += chunk.length;
        if (total <= MAX_CALLBACK_BYTES) chunks.push(chunk);
      });
      req.on("end", () => {
        setCors();
        if (total > MAX_CALLBACK_BYTES) {
          res.writeHead(413, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "payload_too_large" }));
          return;
        }
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
            readonly state?: string;
            readonly token?: string;
            readonly scopes?: readonly string[];
          };
          if (parsed.state !== state || typeof parsed.token !== "string" || !parsed.token.trim()) {
            res.writeHead(400, { "content-type": "application/json" });
            res.end(JSON.stringify({ error: "invalid_callback" }));
            return;
          }
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            server.close(() => resolveAuth({ token: parsed.token!.trim(), scopes: parsed.scopes }));
          }
        } catch {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "invalid_json" }));
        }
      });
    });

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        server.close(() =>
          rejectAuth(
            new Error(
              "Timed out waiting for browser authorization. You can also generate a token at https://openpets.dev/plugins/publish#tokens and run: npx @open-pets/cli plugin login --token <token>",
            ),
          ),
        );
      }
    }, timeoutMs);
    timer.unref();

    server.on("error", (error) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        rejectAuth(error);
      }
    });

    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          server.close(() => rejectAuth(new Error("Could not bind local callback server.")));
        }
        return;
      }
      const query = new URLSearchParams({
        port: String(address.port),
        state,
        label,
      });
      if (options.admin) query.set("scope", "admin");
      const authUrl = buildStudioAuthUrl(parsedSite.origin, query);
      options.onAuthUrl?.(authUrl);
      if (!options.noBrowser) {
        (options.openBrowser ?? defaultOpenBrowser)(authUrl);
      }
    });
  });

  const account = await verifyStudioToken(apiUrl, callbackResult.token, fetchImpl);
  const credentialsPath = saveStoredStudioCredential(
    apiUrl,
    {
      token: callbackResult.token,
      username: account.username,
      email: account.email,
      scopes: callbackResult.scopes,
    },
    options.credentialsPath,
  );
  return { account, credentialsPath, apiUrl };
}
