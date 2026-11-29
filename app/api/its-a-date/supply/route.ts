import { after } from "next/server";
import { RateLimiter, SupplyCache } from "@/lib/its-a-date-supply/cache";
import type { PhotoOutcome } from "@/lib/its-a-date-supply/commons";
import { createPhotoService } from "@/lib/its-a-date-supply/photo";
import { handleSupplyRequest } from "@/lib/its-a-date-supply/supply";
import type { SupplyResponse } from "@/lib/its-a-date-supply/types";

// It's a Date supply proxy (contract: date-planner shared/SUPPLY-API.md v1).
// No analytics, no cookies, no user or device ids. Keys stay on the server.
// The photo fill runs after the response (after(), i.e. waitUntil) inside this same invocation:
// at most 25 s of new lookups plus 6 s for the last one. 60 s keeps that clear of the limit
// without relying on the project default.
export const maxDuration = 60;

const cache = new SupplyCache<SupplyResponse>();
const limiter = new RateLimiter();
const upstream = (input: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => fetch(input, { ...init, cache: "no-store" });
// Free place photos from Wikimedia Commons (no key). Responses carry cached photos only; misses
// are filled after the response is sent.
const photos = createPhotoService({ fetch: upstream, cache: new SupplyCache<PhotoOutcome>() });

export async function GET(request: Request): Promise<Response> {
  return handleSupplyRequest(request, {
    fetch: upstream,
    env: process.env,
    now: Date.now,
    cache,
    limiter,
    log: (line) => console.info(line),
    photos,
    defer: (task) => after(task),
  });
}
