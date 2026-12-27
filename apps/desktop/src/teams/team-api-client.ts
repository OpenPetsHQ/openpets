import { BoundedHttpError, fetchBoundedResponse } from "../shared/bounded-http.js";
import {
  validateTeamPack,
  type TeamPack,
} from "./team-protocol.js";
import {
  isRecord,
  isValidManagerCheckInCursor,
  isValidManagerCheckInReceipt,
  managerCheckInFeelingCodes,
  validateManagerCheckInSubmission,
  validateManagerCheckInSubmissionInput,
  validateManagerCheckInSync,
  type ManagerCheckInFeelingCode,
  type ManagerCheckInSchedule,
  type ManagerCheckInScheduleSnapshot,
  type ManagerCheckInSubmission,
  type ManagerCheckInSubmissionInput,
  type ManagerCheckInSubmissionReceipt,
  type ManagerCheckInSyncResponse,
} from "./manager-check-in-contract.js";

export {
  managerCheckInFeelingCodes,
  type ManagerCheckInFeelingCode,
  type ManagerCheckInSchedule,
  type ManagerCheckInScheduleSnapshot,
  type ManagerCheckInSubmission,
  type ManagerCheckInSubmissionInput,
  type ManagerCheckInSubmissionReceipt,
  type ManagerCheckInSyncResponse,
};

export const defaultTeamsApiBaseUrl = "https://openpets-teams-api.tokozedg793.workers.dev";
const maxResponseBytes = 512 * 1024;
const maxArtifactBytes = 50 * 1024 * 1024;
const enrollmentPollIntervalMs = 1_000;
export const teamDisplayNameMaxLength = 80;

export class TeamApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "TeamApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export type TeamApiClientOptions = {
  readonly baseUrl?: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
  readonly production?: boolean;
};
export type TeamEnrollmentResult = {
  readonly deviceId: string;
  readonly organization: {
    readonly id: string;
    readonly name: string;
  };
  readonly deviceCredential: string;
  readonly packRevision: number;
};
export type TeamEnrollmentPreview = {
  readonly intentId: string;
  readonly status: "started" | "accepted" | "completed";
  readonly organization: {
    readonly id: string;
    readonly name: string;
  };
  readonly displayName?: string;
  readonly expiresAt: string;
};

export class TeamApiClient {
  readonly baseUrl: URL;
  readonly #fetch: typeof fetch;
  readonly #timeoutMs: number;
  constructor(options: TeamApiClientOptions = {}) {
    const raw = options.baseUrl ?? process.env.OPENPETS_TEAMS_API_URL ?? defaultTeamsApiBaseUrl;
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new Error("Teams API URL is invalid.");
    }
    if (
      url.username
      || url.password
      || url.search
      || url.hash
      || (url.pathname !== "/" && url.pathname !== "")
    ) throw new Error("Teams API URL must be an origin.");
    if (
      options.production !== false
      && url.protocol !== "https:"
    ) throw new Error("Teams API must use HTTPS in production.");
    this.baseUrl = new URL(url.origin);
    this.#fetch = options.fetchImpl ?? fetch;
    this.#timeoutMs = Math.max(1_000, Math.min(options.timeoutMs ?? 15_000, 60_000));
  }

  async getTeamPack(
    credential: string,
    etag?: string,
    signal?: AbortSignal,
  ): Promise<{
    readonly pack: TeamPack;
    readonly etag?: string;
    readonly notModified: boolean;
  }> {
    const response = await this.request("/v1/device/team-pack", {
      credential,
      headers: etag ? { "If-None-Match": etag } : undefined,
      allowNotModified: true,
      signal,
    });
    if (response.status === 304) {
      return {
        pack: validateTeamPack({ version: 1, revision: 0, items: [] }),
        etag,
        notModified: true,
      };
    }
    const pack = validateTeamPack(response.body);
    return {
      pack,
      etag: header(response.headers, "etag"),
      notModified: false,
    };
  }

  async downloadArtifact(
    credential: string,
    versionId: string,
    expectedSize: number,
    expectedSha256: string,
    signal?: AbortSignal,
  ): Promise<Buffer> {
    if (
      !/^[A-Za-z0-9_-]{1,160}$/.test(versionId)
      || !Number.isSafeInteger(expectedSize)
      || expectedSize < 1
      || expectedSize > maxArtifactBytes
      || !/^[a-f0-9]{64}$/.test(expectedSha256)
    ) throw new Error("Team artifact request is invalid.");
    const capabilityResponse = await this.request(
      `/v1/device/artifacts/${encodeURIComponent(versionId)}/capability`,
      { credential, method: "POST", signal },
    );
    const capability = requireString(capabilityResponse.body, "capability", 512);
    const artifact = await this.request(
      `/v1/device/artifacts/${encodeURIComponent(versionId)}`
        + `?capability=${encodeURIComponent(capability)}`,
      {
        credential,
        maxBytes: Math.min(maxArtifactBytes, expectedSize + 1),
        signal,
      },
    );
    if (
      !(artifact.raw instanceof Uint8Array)
      || artifact.raw.byteLength !== expectedSize
    ) throw new Error("Team artifact size does not match the Team Pack.");
    const digest = await sha256(artifact.raw);
    if (digest !== expectedSha256) {
      throw new Error("Team artifact checksum does not match the Team Pack.");
    }
    return Buffer.from(artifact.raw);
  }

  async getEnrollmentPreview(
    intentId: string,
    signal?: AbortSignal,
  ): Promise<TeamEnrollmentPreview> {
    validateEnrollmentIntentId(intentId);
    const response = await this.request(
      `/v1/enrollment/intents/${encodeURIComponent(intentId)}/preview`,
      { signal },
    );
    return validateEnrollmentPreview(response.body, intentId);
  }
  async completeEnrollment(
    intentId: string,
    desktopProof: string,
    installationId: string,
    displayName: string,
    expiresAt: string,
    signal?: AbortSignal,
  ): Promise<TeamEnrollmentResult> {
    validateEnrollmentValues(intentId, desktopProof, installationId, displayName);
    const deadline = parseEnrollmentDeadline(expiresAt);
    for (;;) {
      try {
        const response = await this.request(
          `/v1/enrollment/intents/${encodeURIComponent(intentId)}/complete`,
          {
            method: "POST",
            body: {
              desktopProof,
              deviceInstallationId: installationId,
              displayName: displayName.trim(),
            },
            signal,
          },
        );
        return parseEnrollmentResult(response.body);
      } catch (error) {
        if (
          !isRetryableEnrollmentCompletionError(error)
          || Date.now() >= deadline
        ) throw enrollmentDeadlineError(error);
        await waitForEnrollmentRetry(deadline, signal);
        if (Date.now() >= deadline) throw new Error("Teams enrollment completion timed out.");
      }
    }
  }
  async reportDeployment(
    credential: string,
    revision: number,
    result: "current" | "out_of_date" | "error",
  ): Promise<void> {
    if (!Number.isSafeInteger(revision) || revision < 0) {
      throw new Error("Team deployment revision is invalid.");
    }
    await this.request(
      "/v1/device/deployment",
      {
        credential,
        method: "POST",
        body: { revision, result },
      },
    );
  }

  async getManagerCheckInSync(
    credential: string,
    cursor?: string,
    limit = 100,
    signal?: AbortSignal,
  ): Promise<ManagerCheckInSyncResponse> {
    if (cursor !== undefined && !isValidManagerCheckInCursor(cursor)) {
      throw new Error("Manager check-in cursor is invalid.");
    }
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      throw new Error("Manager check-in limit is invalid.");
    }
    const query = new URLSearchParams({ limit: String(limit) });
    if (cursor !== undefined) query.set("cursor", cursor);
    const response = await this.request(
      `/v1/device/manager-check-ins/sync?${query.toString()}`,
      { credential, signal },
    );
    return validateManagerCheckInSync(response.body);
  }

  async submitManagerCheckIn(
    credential: string,
    input: ManagerCheckInSubmissionInput,
    signal?: AbortSignal,
  ): Promise<ManagerCheckInSubmission> {
    validateManagerCheckInSubmissionInput(input);
    const response = await this.request(
      "/v1/device/manager-check-ins/submissions",
      { credential, method: "POST", body: input, signal },
    );
    if (!isRecord(response.body) || !("submission" in response.body)) {
      throw new Error("Manager check-in submission response is invalid.");
    }
    return validateManagerCheckInSubmission(response.body.submission);
  }

  async createManagerCheckInSubmissionReceipt(
    credential: string,
    input: Omit<ManagerCheckInSubmissionInput, "receipt">,
    signal?: AbortSignal,
  ): Promise<ManagerCheckInSubmissionReceipt> {
    validateManagerCheckInSubmissionInput(input);
    const response = await this.request(
      "/v1/device/manager-check-ins/submission-receipts",
      { credential, method: "POST", body: input, signal },
    );
    if (
      !isRecord(response.body)
      || !isValidManagerCheckInReceipt(response.body.receipt)
      || typeof response.body.expiresAt !== "string"
    ) {
      throw new Error("Manager check-in submission receipt response is invalid.");
    }
    return {
      receipt: response.body.receipt,
      expiresAt: response.body.expiresAt,
    };
  }

  async leaveOrganization(credential: string): Promise<void> {
    await this.request("/v1/device", { credential, method: "DELETE" });
  }

  private async request(
    path: string,
    options: {
      readonly credential?: string;
      readonly method?: string;
      readonly body?: unknown;
      readonly headers?: Record<string, string>;
      readonly maxBytes?: number;
      readonly allowNotModified?: boolean;
      readonly signal?: AbortSignal;
    } = {},
  ): Promise<{
    readonly status: number;
    readonly headers: Headers;
    readonly body: unknown;
    readonly raw?: Uint8Array;
  }> {
    const url = new URL(path, this.baseUrl);
    if (url.origin !== this.baseUrl.origin) {
      throw new Error("Teams API request escaped the configured origin.");
    }
    let lease: Awaited<ReturnType<typeof fetchBoundedResponse>> | null = null;
    try {
      const headers = new Headers(options.headers);
      if (options.credential) headers.set("Authorization", `Bearer ${options.credential}`);
      if (options.body !== undefined) {
        headers.set("Content-Type", "application/json");
      }
      lease = await fetchBoundedResponse(url, {
        fetchImpl: this.#fetch,
        method: options.method ?? "GET",
        headers,
        body: options.body === undefined
          ? undefined
          : JSON.stringify(options.body),
        timeoutMs: this.#timeoutMs,
        maxBytes: options.maxBytes ?? maxResponseBytes,
        redirect: "error",
        credentials: "omit",
        unrefTimeout: true,
        signal: options.signal,
        requireBody: true,
        missingBodyMessage: "Teams API response body is unavailable.",
        oversizedMessage: "Teams API response is too large.",
      });
      const response = lease.response;
      if (options.allowNotModified && response.status === 304) {
        return {
          status: response.status,
          headers: response.headers,
          body: null,
        };
      }
      if (!response.ok) {
        const errorBody = await readErrorBody(lease);
        throw new TeamApiError(
          response.status,
          boundedApiErrorCode(errorBody?.error?.code) ?? `http_${response.status}`,
          `Teams API request failed with HTTP ${response.status}.`,
          errorBody?.error?.details,
        );
      }
      const bytes = await lease.readBytes(options.maxBytes ?? maxResponseBytes);
      if (
        url.pathname.includes("/artifacts/")
        && !url.pathname.endsWith("/capability")
      ) {
        return {
          status: response.status,
          headers: response.headers,
          body: null,
          raw: bytes,
        };
      }
      let body: unknown;
      try {
        body = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(bytes),
        );
      } catch {
        throw new Error("Teams API returned invalid JSON.");
      }
      return { status: response.status, headers: response.headers, body };
    } catch (error) {
      if (options.signal?.aborted || (error instanceof BoundedHttpError && error.kind === "aborted")) {
        throw new Error("Teams enrollment was cancelled.");
      }
      if (error instanceof BoundedHttpError && error.kind === "timeout") {
        throw new Error("Teams API request timed out.");
      }
      if (error instanceof Error && error.name === "AbortError") {
        throw new Error("Teams API request timed out.");
      }
      throw error;
    } finally {
      await lease?.release();
    }
  }
}

function validateEnrollmentPreview(
  body: unknown,
  intentId: string,
): TeamEnrollmentPreview {
  if (
    !isRecord(body)
    || (body.status !== "started" && body.status !== "accepted" && body.status !== "completed")
    || body.intentId !== intentId
    || typeof body.intentId !== "string"
    || !/^[A-Za-z0-9_-]{1,128}$/.test(body.intentId)
    || !isRecord(body.organization)
    || typeof body.organization.id !== "string"
    || body.organization.id.length === 0
    || body.organization.id.length > 160
    || typeof body.organization.name !== "string"
    || body.organization.name.length === 0
    || body.organization.name.length > 200
    || body.status !== "started"
      && (
        typeof body.displayName !== "string"
        || body.displayName.length === 0
        || body.displayName.length > teamDisplayNameMaxLength
      )
    || body.status === "started"
      && body.displayName !== undefined
      && (
        typeof body.displayName !== "string"
        || body.displayName.length === 0
        || body.displayName.length > teamDisplayNameMaxLength
      )
    || typeof body.expiresAt !== "string"
  ) throw new Error("Teams enrollment response is invalid.");
  parseEnrollmentDeadline(body.expiresAt);
  return {
    intentId,
    status: body.status,
    organization: {
      id: body.organization.id,
      name: body.organization.name,
    },
    ...(typeof body.displayName === "string" ? { displayName: body.displayName } : {}),
    expiresAt: body.expiresAt,
  };
}

function parseEnrollmentResult(body: unknown): TeamEnrollmentResult {
  if (
    !isRecord(body)
    || typeof body.deviceId !== "string"
    || body.deviceId.length > 160
    || !isRecord(body.organization)
    || typeof body.organization.id !== "string"
    || body.organization.id.length > 160
    || typeof body.organization.name !== "string"
    || body.organization.name.length === 0
    || body.organization.name.length > 200
    || !isValidDeviceCredential(body.deviceCredential)
    || !Number.isSafeInteger(body.packRevision)
    || (body.packRevision as number) < 0
  ) throw new Error("Teams enrollment response is invalid.");
  return {
    deviceId: body.deviceId,
    organization: {
      id: body.organization.id,
      name: body.organization.name,
    },
    deviceCredential: body.deviceCredential,
    packRevision: body.packRevision as number,
  };
}

function isValidDeviceCredential(value: unknown): value is string {
  return typeof value === "string"
    && value.length > 0
    && value.length <= 1024
    && !/[\r\n\u0000-\u001f\u007f]/.test(value);
}

function validateEnrollmentValues(
  intentId: string,
  desktopProof: string,
  installationId: string,
  displayName: string,
): void {
  validateEnrollmentIntentId(intentId);
  validateEnrollmentProofValue(desktopProof);
  if (
    !/^[A-Za-z0-9._:-]{1,160}$/.test(installationId)
    || displayName.trim().length === 0
    || displayName.length > teamDisplayNameMaxLength
  ) throw new Error("Teams enrollment input is invalid.");
}

function validateEnrollmentIntentId(intentId: string): void {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(intentId)) {
    throw new Error("Teams enrollment intent is invalid.");
  }
}

function validateEnrollmentProofValue(desktopProof: string): void {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(desktopProof)) {
    throw new Error("Teams enrollment proof is invalid.");
  }
}

function requireString(body: unknown, key: string, max: number): string {
  if (
    !isRecord(body)
    || typeof body[key] !== "string"
    || body[key].length === 0
    || body[key].length > max
  ) throw new Error("Teams API response is invalid.");
  return body[key] as string;
}

function header(headers: Headers, name: string): string | undefined {
  const value = headers.get(name);
  return value && value.length <= 256 ? value : undefined;
}

function parseEnrollmentDeadline(expiresAt: string): number {
  const deadline = Date.parse(expiresAt);
  if (!Number.isFinite(deadline) || deadline <= Date.now()) {
    throw new Error("Teams enrollment window has expired.");
  }
  return deadline;
}

function isRetryableEnrollmentTransportError(error: unknown): boolean {
  return error instanceof TypeError
    || (error instanceof BoundedHttpError && (error.kind === "network" || error.kind === "timeout"))
    || (error instanceof Error && (
      /Teams API request timed out\./.test(error.message)
      || /HTTP 5\d\d\./.test(error.message)
      || /Teams API returned invalid JSON\./.test(error.message)
    ));
}

function isRetryableEnrollmentCompletionError(error: unknown): boolean {
  return isRetryableEnrollmentTransportError(error)
    || error instanceof TeamApiError
      && error.status === 409
      && error.code === "enrollment_completion_in_progress";
}

async function waitForEnrollmentRetry(
  deadline: number,
  signal?: AbortSignal,
): Promise<void> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) {
    throw new Error("Teams enrollment completion timed out.");
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, Math.min(enrollmentPollIntervalMs, remaining));
    const abort = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      reject(new Error("Teams enrollment was cancelled."));
    };
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
  });
}

function enrollmentDeadlineError(error: unknown): Error {
  if (
    error instanceof Error
    && /Teams enrollment was cancelled\./.test(error.message)
  ) return error;
  if (
    error instanceof Error
    && /HTTP (400|401|403|404)\./.test(error.message)
  ) return error;
  if (error instanceof TeamApiError) return error;
  return error instanceof Error
    && /Teams enrollment window has expired\./.test(error.message)
    ? error
    : new Error("Teams enrollment completion timed out.");
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", Buffer.from(bytes));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function boundedApiErrorCode(value: unknown): string | undefined {
  return typeof value === "string" && /^[a-z0-9_.-]{1,64}$/.test(value) ? value : undefined;
}

async function readErrorBody(lease: Awaited<ReturnType<typeof fetchBoundedResponse>>): Promise<{
  readonly error?: { readonly code?: string; readonly details?: unknown };
}> {
  try {
    const text = await lease.readText(maxResponseBytes, { fatalUtf8: true });
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed) || !isRecord(parsed.error)) return {};
    return {
      error: {
        ...(typeof parsed.error.code === "string" && parsed.error.code.length <= 128 ? { code: parsed.error.code } : {}),
        ...(parsed.error.details !== undefined ? { details: parsed.error.details } : {}),
      },
    };
  } catch {
    return {};
  }
}
