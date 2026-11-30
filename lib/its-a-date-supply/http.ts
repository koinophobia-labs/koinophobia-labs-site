import type { AdapterContext } from "./types";

export class ProviderTimeout extends Error {
  constructor() { super("provider timeout"); }
}
export class ProviderError extends Error {
  constructor(readonly httpStatus: number | null) { super("provider error"); }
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
        throw timedOut ? new ProviderTimeout() : new ProviderError(null);
      }
      if (!response.ok) throw new ProviderError(response.status);
      try {
        return (await response.json()) as unknown;
      } catch {
        throw timedOut ? new ProviderTimeout() : new ProviderError(response.status);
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
