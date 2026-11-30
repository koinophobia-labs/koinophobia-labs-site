import atlanta from "./spots/atlanta.json";
import chicago from "./spots/chicago.json";
import dallas from "./spots/dallas.json";
import detroit from "./spots/detroit.json";
import houston from "./spots/houston.json";
import losAngeles from "./spots/los-angeles.json";
import miami from "./spots/miami.json";
import newYorkCity from "./spots/new-york-city.json";
import philadelphia from "./spots/philadelphia.json";
import washingtonDc from "./spots/washington-dc.json";

/**
 * It's a Date city guides (/its-a-date/ideas/<city>). The spot files are copied verbatim from the app's
 * curated list (date-planner/shared/spots/*.json, checked 2026-11-29) and read at build time only, so every
 * page is static. Pages show only our own words (`why`), the neighborhood, the price band and, when one of
 * the spot's sources is the venue's own site, a link to it. No addresses, no review text, no coordinates.
 */

type Price = "free" | "$" | "$$" | "$$$" | "$$$$";
type VibeAxis = "cozy" | "lively" | "culture" | "play" | "music" | "laughs" | "outdoors" | "fancy";

export type Spot = {
  id: string;
  name: string;
  area: string;
  price: string;
  best: string;
  why: string;
  blackOwned: boolean;
  dateWorthy: string;
  vibe: Partial<Record<VibeAxis, number>>;
  sources: string[];
  status: string;
};

type SpotFile = { version: number; city: string; checked: string; spots: Spot[] };

export type GroupId = "cozy" | "lively" | "culture" | "play" | "outdoors" | "free";

export const GROUPS: { id: GroupId; title: string; blurb: string; art: string; alt: string }[] = [
  { id: "cozy", title: "Cozy", blurb: "Low light, small rooms, long talks.", art: "/its-a-date/art/cat-coffee.webp", alt: "A painting of a couple at a café table with cups and a croissant" },
  { id: "lively", title: "Lively", blurb: "Music, a buzz, somewhere to dress up for.", art: "/its-a-date/art/cat-drinks.webp", alt: "A painting of a couple at a busy cocktail bar" },
  { id: "culture", title: "Culture", blurb: "Art, history and something to talk about after.", art: "/its-a-date/art/cat-culture.webp", alt: "A painting of a couple looking at art in a gallery" },
  { id: "play", title: "Play", blurb: "Games, laughs and a little competition.", art: "/its-a-date/art/cat-games.webp", alt: "A painting of a couple playing a board game by lamplight" },
  { id: "outdoors", title: "Outdoors", blurb: "Fresh air, a view and a slow walk.", art: "/its-a-date/art/cat-outdoors.webp", alt: "A painting of a couple on a picnic blanket at sunset" },
  { id: "free", title: "Free and cheap", blurb: "Free or about $ for the two of you.", art: "/its-a-date/art/cat-market.webp", alt: "A painting of a couple at a night market under string lights" },
];

export const CITY_ORDER = [
  "chicago", "new-york-city", "los-angeles", "atlanta", "houston", "dallas", "washington-dc", "philadelphia", "miami", "detroit",
] as const;
export type CitySlug = (typeof CITY_ORDER)[number];

const FILES: Record<CitySlug, SpotFile> = {
  chicago: chicago as SpotFile,
  "new-york-city": newYorkCity as SpotFile,
  "los-angeles": losAngeles as SpotFile,
  atlanta: atlanta as SpotFile,
  houston: houston as SpotFile,
  dallas: dallas as SpotFile,
  "washington-dc": washingtonDc as SpotFile,
  philadelphia: philadelphia as SpotFile,
  miami: miami as SpotFile,
  detroit: detroit as SpotFile,
};

/** Display names and one line of local color for each page, so titles and descriptions stay unique. */
const CITY_COPY: Record<CitySlug, { name: string; locals: string }> = {
  chicago: { name: "Chicago", locals: "locals love" },
  "new-york-city": { name: "New York City", locals: "New Yorkers love" },
  "los-angeles": { name: "Los Angeles", locals: "Angelenos love" },
  atlanta: { name: "Atlanta", locals: "Atlantans love" },
  houston: { name: "Houston", locals: "Houstonians love" },
  dallas: { name: "Dallas", locals: "Dallasites love" },
  "washington-dc": { name: "Washington DC", locals: "Washingtonians love" },
  philadelphia: { name: "Philadelphia", locals: "Philadelphians love" },
  miami: { name: "Miami", locals: "Miamians love" },
  detroit: { name: "Detroit", locals: "Detroiters love" },
};

/** The three neighborhoods with the most picks, so each page's line comes from its own data. */
function topAreas(spots: Spot[]): string[] {
  const counts = new Map<string, number>();
  for (const spot of spots) if (spot.area) counts.set(spot.area, (counts.get(spot.area) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([area]) => area);
}

export type City = {
  slug: CitySlug;
  name: string;
  checked: string;
  count: number;
  countLabel: string;
  title: string;
  description: string;
  line: string;
  path: string;
  groups: { group: (typeof GROUPS)[number]; spots: IdeaSpot[] }[];
};

export type IdeaSpot = {
  id: string;
  name: string;
  area: string;
  price: string;
  priceLabel: string;
  best: string;
  why: string;
  blackOwned: boolean;
  venueUrl: string | null;
};

/** Guides, listings, tourism boards and news: their links never count as the venue's own site. */
const EDITORIAL = [
  "theinfatuation.com", "timeout.com", "resy.com", "visitphilly.com", "visitdetroit.com", "miamiandbeaches.com",
  "washingtonian.com", "ajc.com", "choosechicago.com", "papercitymag.com", "visitdallas.com", "resident.com",
  "phillymag.com", "culturemap.com", "ahealthiermichigan.org", "washington.org", "houstoniamag.com",
  "discoverlosangeles.com", "secretdc.com", "discoveratlanta.com", "secretatlanta.co", "patch.com", "insidehook.com",
  "citycast.fm", "hourdetroit.com", "click2houston.com", "billypenn.com", "phillyvoice.com", "eater.com", "yelp.com",
  "tripadvisor.com", "google.com", "instagram.com", "tiktok.com", "facebook.com", "opentable.com", "sun-times.com",
  "chicagotribune.com", "chicagomag.com", "blockclubchicago.org", "nytimes.com", "latimes.com", "laist.com",
  "wlrn.org", "classpop.com", "classbento.com", "atly.com", "mommypoppins.com", "nbcmiami.com", "metrotimes.com",
  "deadlinedetroit.com", "festivalnet.com", "michigan.org", "bluewaterhealthyliving.com", "houstonchronicle.com",
  "dallasnews.com", "inquirer.com", "washingtonpost.com", "axios.com", "thrillist.com", "eventbrite.com",
];

const STOP_WORDS = new Set([
  "the", "and", "bar", "cafe", "club", "house", "room", "kitchen", "restaurant", "park", "museum", "lounge", "theater",
  "theatre", "market", "gardens", "garden", "art", "arts", "center", "jazz", "wine", "coffee", "comedy", "city", "new",
  "york", "chicago", "detroit", "miami", "dallas", "houston", "atlanta", "philadelphia", "philly", "angeles",
  "washington", "hotel", "rooftop", "holiday", "lights",
]);

const compact = (text: string) => text.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * The spot's own website, when one of its sources is it: the host must not be an editorial site and must
 * carry the venue's name (or a distinctive word of it). Deep links (event pages, articles) fall back to the
 * site's home page.
 */
export function venueSite(name: string, sources: string[]): string | null {
  for (const source of sources) {
    let url: URL;
    try {
      url = new URL(source);
    } catch {
      continue;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") continue;
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (EDITORIAL.some((domain) => host === domain || host.endsWith(`.${domain}`))) continue;
    const labels = host.split(".");
    const hostWords = compact(labels.slice(0, -1).join(""));
    const registrable = compact(labels.at(-2) ?? "");
    const full = compact(name);
    const words = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/['’]/g, "").match(/[a-z0-9]+/g) ?? [];
    const matches =
      (full.length >= 4 && hostWords.includes(full)) ||
      (registrable.length >= 4 && full.includes(registrable)) ||
      words.some((word) => word.length >= 4 && !STOP_WORDS.has(word) && hostWords.includes(word));
    if (!matches) continue;
    const depth = url.pathname.split("/").filter(Boolean).length;
    return depth > 2 ? `${url.protocol}//${url.host}/` : `${url.protocol}//${url.host}${url.pathname}`;
  }
  return null;
}

const PRICE_LABEL: Record<Price, string> = { free: "Free", $: "$", $$: "$$", $$$: "$$$", $$$$: "$$$$" };

/** One group per spot: free and $ spots are "free and cheap"; the rest go to their strongest vibe. */
export function groupFor(spot: Pick<Spot, "price" | "vibe">): GroupId {
  if (spot.price === "free" || spot.price === "$") return "free";
  const v = spot.vibe;
  const score: [GroupId, number][] = [
    ["cozy", v.cozy ?? 0],
    ["lively", Math.max(v.lively ?? 0, v.music ?? 0)],
    ["culture", v.culture ?? 0],
    ["play", Math.max(v.play ?? 0, v.laughs ?? 0)],
    ["outdoors", v.outdoors ?? 0],
  ];
  return score.reduce((best, next) => (next[1] > best[1] ? next : best))[0];
}

function buildCity(slug: CitySlug): City {
  const file = FILES[slug];
  const copy = CITY_COPY[slug];
  const spots = file.spots.filter((spot) => spot.status === "open");
  const count = spots.length;
  const countLabel = `${Math.floor(count / 10) * 10}+`;
  const [a, b, c] = topAreas(spots);
  const line = `Places where two people sit down and stay a while, in ${a}, ${b}, ${c} and beyond.`;
  const groups = GROUPS.map((group) => ({
    group,
    spots: spots
      .filter((spot) => groupFor(spot) === group.id)
      .map((spot): IdeaSpot => ({
        id: spot.id,
        name: spot.name,
        area: spot.area,
        price: spot.price,
        priceLabel: PRICE_LABEL[spot.price as Price] ?? spot.price,
        best: spot.best,
        why: spot.why,
        blackOwned: spot.blackOwned === true,
        venueUrl: venueSite(spot.name, spot.sources),
      })),
  })).filter((entry) => entry.spots.length > 0);
  return {
    slug,
    name: copy.name,
    checked: file.checked,
    count,
    countLabel,
    title: `Date ideas in ${copy.name}: ${countLabel} spots ${copy.locals}`,
    description: `${count} hand-picked date spots in ${copy.name}, grouped by vibe: cozy, lively, culture, play, outdoors, and free and cheap. Most picks are in ${a}, ${b} and ${c}.`,
    line,
    path: `/its-a-date/ideas/${slug}`,
    groups,
  };
}

export const cities: City[] = CITY_ORDER.map(buildCity);

export function cityBySlug(slug: string): City | undefined {
  return cities.find((city) => city.slug === slug);
}

export const IDEAS_PATH = "/its-a-date/ideas";
export const IDEAS_TITLE = "Date ideas in 10 US cities, picked for two";
export const IDEAS_DESCRIPTION =
  "Hand-picked date spots in Chicago, New York, Los Angeles, Atlanta, Houston, Dallas, DC, Philadelphia, Miami and Detroit, grouped by vibe. From the makers of It's a Date.";
/** The date the spot lists were last checked; the sitemap uses it as the honest last-modified signal. */
export const IDEAS_LAST_MODIFIED = cities.map((city) => city.checked).sort().at(-1)!;
