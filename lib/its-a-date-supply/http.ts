import type { AdapterContext } from "./types";

export class ProviderTimeout extends Error {
  constructor() { super("provider timeout"); }
}
export class ProviderError extends Error {
  /**
   * `providerCode` is the provider's own short error code or message (from its JSON error body),
   * cleaned by `safeCode`, or "network" / "invalid_json". It never holds a key or the request URL.
   */
  constructor(readonly httpStatus: number | null, readonly providerCode: string | null = null) { super("provider error"); }
}

const MAX_CODE = 80;

/**
 * A short, log-safe provider error code. Long token-like runs (anything that could be a key or an
 * id) are replaced, and so is any exact secret passed in.
 */
export function safeCode(value: unknown, secrets: string[] = []): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  let text = String(value);
  for (const secret of secrets) if (secret && secret.length >= 8) text = text.split(secret).join("[redacted]");
  text = text
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[A-Za-z0-9_\-+/=.]{24,}/g, "[redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_CODE);
  return text || null;
}

/** The provider's error code from a JSON error body: `code`, `error`, `error.code`, `message` or `meta.errorType`. */
export function providerCodeOf(body: unknown, secrets: string[] = []): string | null {
  const o = obj(body);
  if (!o) return null;
  const nested = obj(o.error);
  const meta = obj(o.meta);
  const parts = [o.code ?? nested?.code ?? meta?.errorType, typeof o.error === "string" ? o.error : null, o.message ?? nested?.message ?? meta?.errorDetail]
    .map((v) => safeCode(v, secrets))
    .filter((v): v is string => !!v);
  return parts.length ? safeCode([...new Set(parts)].join(": "), secrets) : null;
}

/** What went wrong, for logs: the HTTP status and the provider's code. Never the key or the URL. */
export function errorDetail(error: unknown): { httpStatus: number | null; providerCode: string | null } {
  if (error instanceof ProviderTimeout) return { httpStatus: null, providerCode: "timeout" };
  if (error instanceof ProviderError) return { httpStatus: error.httpStatus, providerCode: error.providerCode };
  return { httpStatus: null, providerCode: "unknown" };
}

/**
 * GETs JSON with a hard timeout. Errors never carry the request URL (it holds the key and
 * the coordinates), so callers can map them to a status without leaking anything.
 */
export function getJson(ctx: AdapterContext, url: string, headers: Record<string, string> = {}): Promise<unknown> {
  return requestJson(ctx, url, { headers });
}

/** POSTs a JSON body with the same timeout and error rules as getJson. */
export function postJson(ctx: AdapterContext, url: string, body: unknown, headers: Record<string, string> = {}): Promise<unknown> {
  return requestJson(ctx, url, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
}

async function requestJson(
  ctx: AdapterContext,
  url: string,
  init: { method?: string; body?: string; headers: Record<string, string> },
): Promise<unknown> {
  const headers = init.headers;
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new ProviderTimeout());
    }, ctx.timeoutMs);
  });
  try {
    const run = (async () => {
      let response: Response;
      try {
        response = await ctx.fetch(url, {
          ...(init.method ? { method: init.method } : {}),
          ...(init.body !== undefined ? { body: init.body } : {}),
          headers: { accept: "application/json", ...headers },
          signal: controller.signal,
        });
      } catch {
        throw timedOut ? new ProviderTimeout() : new ProviderError(null, "network");
      }
      if (!response.ok) {
        // Keep the provider's own reason (401 invalid key, 402/429 quota, 400 bad field) for the logs.
        const secrets = Object.values(headers).map((v) => v.replace(/^Bearer\s+/i, ""));
        let code: string | null = null;
        try {
          const text = (await response.text()).slice(0, 4000);
          try {
            code = providerCodeOf(JSON.parse(text), secrets);
          } catch {
            code = safeCode(text, secrets);
          }
        } catch { /* no body */ }
        throw new ProviderError(response.status, code);
      }
      try {
        return (await response.json()) as unknown;
      } catch {
        throw timedOut ? new ProviderTimeout() : new ProviderError(response.status, "invalid_json");
      }
    })();
    return await Promise.race([run, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function statusOf(error: unknown): "timeout" | "error" {
  return error instanceof ProviderTimeout ? "timeout" : "error";
}

// Small, defensive readers for untrusted provider JSON.
export type Json = Record<string, unknown>;
export const obj = (value: unknown): Json | null => (value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null);
export const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const str = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);
export function num(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}
export function httpsUrl(value: unknown): string | null {
  const s = str(value);
  if (!s) return null;
  try {
    return new URL(s).protocol === "https:" ? s : null;
  } catch {
    return null;
  }
}
/** Venue coordinates are public; 4 decimals (about 11 m) is plenty for a map pin. */
export const round4 = (value: number | null): number | null => (value === null ? null : Math.round(value * 10_000) / 10_000);
