import { RateLimiter, SupplyCache } from "@/lib/its-a-date-supply/cache";
import type { PhotoOutcome } from "@/lib/its-a-date-supply/commons";
import { cachedPhotoFinder } from "@/lib/its-a-date-supply/photo";
import { handleSupplyRequest } from "@/lib/its-a-date-supply/supply";
import type { SupplyResponse } from "@/lib/its-a-date-supply/types";

// It's a Date supply proxy (contract: date-planner shared/SUPPLY-API.md v1).
// No analytics, no cookies, no user or device ids. Keys stay on the server.
const cache = new SupplyCache<SupplyResponse>();
const limiter = new RateLimiter();
const upstream = (input: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => fetch(input, { ...init, cache: "no-store" });
// Free place photos from Wikimedia Commons for venues without an image (no key needed).
const photos = cachedPhotoFinder({ fetch: upstream, cache: new SupplyCache<PhotoOutcome>() });

export async function GET(request: Request): Promise<Response> {
  return handleSupplyRequest(request, {
    fetch: upstream,
    env: process.env,
    now: Date.now,
    cache,
    limiter,
    log: (line) => console.info(line),
    photos,
  });
}
