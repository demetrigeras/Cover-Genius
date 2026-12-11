// Server-only XCover client. Every call to XCover goes through xcoverRequest(),
// which signs the request and records what was sent and received.
import { createHmac } from "node:crypto";

/** Raw record of one upstream call, shown in the frontend API inspector. */
export type XCoverDebug = {
  method: string;
  url: string;
  requestHeaders: Record<string, string>;
  requestBody: unknown;
  status: number; // 0 when XCover could not be reached (timeout, network)
  responseBody: unknown;
  latencyMs: number;
};

export type XCoverResult = { ok: boolean; data: unknown; debug: XCoverDebug };

const DEFAULT_TIMEOUT_MS = 8000;

export type XCoverOptions = {
  headers?: Record<string, string>;
  /** Give up after this long. The time spent in delayMs counts towards it. */
  timeoutMs?: number;
  /** Demo only: wait this long before sending, to imitate a slow response. */
  delayMs?: number;
};

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name} (see .env.example)`);
  return value;
}

/** Path prefix for this partner, e.g. "/partners/ABC12". */
export function partnerPath(): string {
  return `/partners/${env("XCOVER_PARTNER_CODE")}`;
}

export function offerSchema(): string {
  return env("XCOVER_SCHEMA");
}

/** IDs go into the URL path, so only allow UUID-like characters. */
export function isSafeId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9-]{1,64}$/.test(value);
}

export async function xcoverRequest(
  method: "POST" | "PATCH" | "GET",
  path: string,
  body?: unknown,
  options: XCoverOptions = {}
): Promise<XCoverResult> {
  const apiKey = env("XCOVER_API_KEY");
  const url = env("XCOVER_BASE_URL") + path;

  // XCover auth: HMAC-SHA512 over "date: <Date header>", base64, then URL-encoded.
  const date = new Date().toUTCString();
  const signature = encodeURIComponent(
    createHmac("sha512", env("XCOVER_API_SECRET")).update(`date: ${date}`).digest("base64")
  );

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-API-Error-Version": "v2",
    Date: date,
    "X-Api-Key": apiKey,
    Authorization: `Signature keyId="${apiKey}",algorithm="hmac-sha512",signature="${signature}"`,
    ...options.headers,
  };

  // What the browser is allowed to see: same headers with the credentials masked.
  const maskedKey = `${apiKey.slice(0, 4)}…${apiKey.slice(-4)}`;
  const requestHeaders = {
    ...headers,
    "X-Api-Key": maskedKey,
    Authorization: `Signature keyId="${maskedKey}",algorithm="hmac-sha512",signature="…"`,
  };

  const started = performance.now();
  let status = 0;
  let responseBody: unknown = null;
  try {
    const signal = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    if (options.delayMs) await delay(options.delayMs, signal);
    const res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
      cache: "no-store",
    });
    status = res.status;
    const text = await res.text();
    try {
      responseBody = text ? JSON.parse(text) : null;
    } catch {
      responseBody = text.slice(0, 2000);
    }
  } catch (error) {
    responseBody = { error: error instanceof Error ? error.name : "request_failed" };
  }
  const latencyMs = Math.round(performance.now() - started);

  return {
    ok: status >= 200 && status < 300,
    data: responseBody,
    debug: { method, url, requestHeaders, requestBody: body ?? null, status, responseBody, latencyMs },
  };
}

/** Wait, but stop early with the signal's error if the timeout fires first. */
function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });
}

/** Turn an XCover result into the { data, debug } response every route returns. */
export function toResponse(result: XCoverResult): Response {
  const status = result.ok ? 200 : result.debug.status === 0 ? 504 : result.debug.status;
  return Response.json({ ok: result.ok, data: result.data, debug: result.debug }, { status });
}

export function badRequest(message: string): Response {
  return Response.json({ ok: false, error: message }, { status: 400 });
}
