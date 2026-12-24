/**
 * Blake's manga, one entry per book. The /manga hub lists them like the
 * Shipped page lists apps, and each book has its own page. Store copy is the
 * book's own published description; Claude never writes the books' prose.
 */
import { NAMARU_DESCRIPTION, NAMARU_PATH, NAMARU_STORES, type NamaruStore } from "@/lib/namaru";

export const MANGA_PATH = "/manga";
export const SHINKA_PATH = "/shinka";

export type MangaStore = NamaruStore;

export type Manga = {
  slug: "namaru" | "shinka";
  title: string;
  volume: string;
  href: string;
  cover: string;
  coverAlt: string;
  genre: string;
  hook: string;
  extra: string | null;
  stores: MangaStore[];
};

export const SHINKA_STORES: MangaStore[] = [
  { name: "Amazon Kindle", format: "eBook · $4.99", url: "https://www.amazon.com/dp/B0HTW1MRLN", status: "Available" },
  { name: "Amazon", format: "Full-color paperback · $29.99", url: "https://www.amazon.com/dp/B0HV7PVMQL", status: "Available" },
  { name: "Apple Books", format: "eBook · $4.99", url: "https://books.apple.com/us/book/shinka/id6843741866", status: "Available" },
];

/** Vol. 2, live on Amazon in both formats. */
export const SHINKA_VOL2_STORES: MangaStore[] = [
  { name: "Amazon Kindle", format: "eBook · $4.99", url: "https://www.amazon.com/dp/B0HX69RFWZ", status: "Available" },
  { name: "Amazon", format: "Full-color paperback · $29.99", url: "https://www.amazon.com/dp/B0HX8R91XV", status: "Available" },
  { name: "Apple Books", format: "eBook · $4.99", url: "https://books.apple.com/us/book/shinka/id6850401719", status: "Available" },
  { name: "Google Play Books", format: "eBook · $4.99", url: "https://play.google.com/store/books/details?id=x3RDEgAAQBAJ", status: "Available" },
];

/** Closing line of Vol. 2's Amazon description; the rest gives away Vol. 1. */
export const SHINKA_VOL2_DESCRIPTION =
  "SHINKA, Vol. 2 continues the full-color manga mystery about ambition, loyalty, and what it costs to climb.";

/** Both volumes as the printed paperbacks: front, back and spine. */
export const SHINKA_BOOKS = [
  { name: "Vol. 1", front: "/shinka/cover.webp", back: "/shinka/back.webp", spine: "/shinka/spine.webp" },
  { name: "Vol. 2", front: "/shinka/vol2-cover.webp", back: "/shinka/vol2-back.webp", spine: "/shinka/vol2-spine.webp" },
];
export const NAMARU_BOOKS = [
  { name: "Vol. 1", front: "/namaru/cover.webp", back: "/namaru/back.webp", spine: "/namaru/spine.webp" },
  { name: "Vol. 2", front: "/namaru/vol2-cover.webp", back: "/namaru/vol2-back.webp", spine: "/namaru/vol2-spine.webp" },
];

/** SHINKA's Amazon description, as published. */
export const SHINKA_DESCRIPTION = [
  "At Shinka, the most expensive school in the world, one board ranks every student, and everyone steers by number one. For as long as anyone can remember, that's been Li Azaname: kind, brilliant, untouchable.",
  "On the first day of the new year, Li is found dead.",
  "Six names are left at the top of the board, and every one of them just moved up. Kim, the quiet Medicine genius who was always number two. Asahi, who found the body. Akira, who trusts no one. Yuna, Jun and Bo, who all swear they're only trying to help.",
  "The school wants it kept quiet. A powerful alumnus wants it solved, and whoever names the killer gets the work-study everyone wants. On a campus where everyone was raised to be first, nobody is sure who would kill for it.",
  "SHINKA: Number One Is Dead, Vol. 1 is a full-color manga mystery about ambition, friendship, and what people will do to finally be number one.",
];

export const MANGA: Manga[] = [
  {
    slug: "shinka",
    title: "SHINKA: Number One Is Dead",
    volume: "Vols. 1-2",
    href: SHINKA_PATH,
    cover: "/shinka/cover.webp",
    coverAlt: "SHINKA: Number One Is Dead, Vol. 1 cover",
    genre: "Full-color mystery",
    hook: SHINKA_DESCRIPTION[1],
    extra: null,
    stores: SHINKA_STORES,
  },
  {
    slug: "namaru",
    title: "Namaru Masakame",
    volume: "Vols. 1-2",
    href: NAMARU_PATH,
    cover: "/namaru/cover.webp",
    coverAlt: "Namaru Masakame, Vol. 1 cover",
    genre: "Action",
    hook: NAMARU_DESCRIPTION[0],
    extra: "Read chapters 1 to 3 free",
    stores: NAMARU_STORES,
  },
];
