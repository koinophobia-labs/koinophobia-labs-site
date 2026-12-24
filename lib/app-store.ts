import type { SiteProduct } from "@/lib/products";

// Refresh the public version for badges and the product status heading.
// Other feature claims retain their independent verification dates.
// Offline builds fall back to the last verified release record.

const LOOKUP = "https://itunes.apple.com/lookup";
const TIMEOUT_MS = 5000;
const REVALIDATE_SECONDS = 86_400;

export type Listing = {
  id: string;
  version: string;
  price: string;
  rating?: string;
  releasedAt?: string;
  minimumOs?: string;
};

type LookupResult = {
  trackId: number;
  version: string;
  formattedPrice?: string;
  averageUserRating?: number;
  userRatingCount?: number;
  currentVersionReleaseDate?: string;
  minimumOsVersion?: string;
};

export function appStoreId(url: string): string | undefined {
  return url.match(/\/id(\d+)/)?.[1];
}

/** "5.0 ★ · 6 ratings", or nothing until five people have rated it. */
export function ratingLine(average?: number, count?: number): string | undefined {
  return average && count && count >= 5 ? `${average.toFixed(1)} ★ · ${count} ratings on the App Store` : undefined;
}

async function lookup(ids: string[]): Promise<Map<string, Listing>> {
  const map = new Map<string, Listing>();
  if (!ids.length) return map;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${LOOKUP}?id=${ids.join(",")}&country=us`, {
      signal: controller.signal,
      next: { revalidate: REVALIDATE_SECONDS },
    });
    if (!response.ok) return map;
    const data = (await response.json()) as { results?: LookupResult[] };
    for (const result of data.results ?? []) {
      map.set(String(result.trackId), {
        id: String(result.trackId),
        version: result.version,
        price: result.formattedPrice ?? "",
        rating: ratingLine(result.averageUserRating, result.userRatingCount),
        releasedAt: result.currentVersionReleaseDate,
        minimumOs: result.minimumOsVersion,
      });
    }
  } catch {
    // Offline build, blocked network, or Apple down: the registry stands.
  } finally {
    clearTimeout(timer);
  }
  return map;
}

/** Fetch every shipped product's listing once per build. */
export function liveListings(products: SiteProduct[]): Promise<Map<string, Listing>> {
  const ids = products.map((p) => p.appStore && appStoreId(p.appStore.url)).filter((id): id is string => Boolean(id));
  return lookup(ids);
}

/** The same products, with the store's current version where it answered. */
export async function withLiveListings<T extends SiteProduct>(products: T[]): Promise<T[]> {
  const listings = await liveListings(products);
  return products.map((product) => {
    if (!product.appStore) return product;
    const id = appStoreId(product.appStore.url);
    const live = id ? listings.get(id) : undefined;
    if (!live?.version) return product;
    return { ...product, appStore: { ...product.appStore, version: live.version, rating: live.rating } };
  });
}

export async function withLiveListing<T extends SiteProduct>(product: T): Promise<T> {
  const [patched] = await withLiveListings([product]);
  return patched;
}
