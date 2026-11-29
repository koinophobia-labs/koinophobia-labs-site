import { RateLimiter, SupplyCache } from "@/lib/its-a-date-supply/cache";
import type { PhotoOutcome } from "@/lib/its-a-date-supply/commons";
import { createPhotoService, handlePhotoRequest } from "@/lib/its-a-date-supply/photo";

// It's a Date place photos for plan stops (contract: date-planner shared/SUPPLY-API.md,
// "Place photos: free sources only"). Free Wikimedia Commons files only; no key, no cookies,
// nothing about the user. The point is the venue's own public location. 6 s per lookup.
const limiter = new RateLimiter();
const photos = createPhotoService({
  fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
  cache: new SupplyCache<PhotoOutcome>(),
});

export async function GET(request: Request): Promise<Response> {
  return handlePhotoRequest(request, { find: photos.find, limiter, log: (line) => console.info(line) });
}
