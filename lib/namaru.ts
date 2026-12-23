/**
 * Namaru Masakame, Vol. 1: Blake's manga. The site shows chapters 1-3 free;
 * the rest is sold in the stores below. Set a store's `url` when its listing
 * goes live and the button turns on; until then it shows `status`.
 */

export const NAMARU_PATH = "/namaru-masakame";

export type NamaruChapter = { number: number; pages: number };

export const NAMARU_FREE_CHAPTERS: NamaruChapter[] = [
  { number: 1, pages: 24 },
  { number: 2, pages: 20 },
  { number: 3, pages: 16 },
];

export type NamaruPage = { chapter: number; page: number; src: string };

export const NAMARU_PAGES: NamaruPage[] = NAMARU_FREE_CHAPTERS.flatMap(({ number, pages }) =>
  Array.from({ length: pages }, (_, i) => ({
    chapter: number,
    page: i + 1,
    src: `/namaru/ch${number}-${String(i + 1).padStart(2, "0")}.webp`,
  })),
);

export type NamaruStore = { name: string; format: string; url: string | null; status: string };

export const NAMARU_STORES: NamaruStore[] = [
  { name: "Amazon Kindle", format: "eBook · $4.99", url: "https://www.amazon.com/dp/B0HTKBY9PG", status: "Available" },
  { name: "Amazon", format: "Paperback · $12.99", url: "https://www.amazon.com/dp/B0HVBQH1MN", status: "Available" },
  { name: "Google Play Books", format: "eBook · $4.99", url: null, status: "Coming soon" },
  { name: "Apple Books", format: "eBook · $4.99", url: "https://books.apple.com/us/book/id6843218298", status: "Available" },
];

/** Vol. 2 (chapters 11-20). Kindle and the paperback are both live. */
export const NAMARU_VOL2_STORES: NamaruStore[] = [
  { name: "Amazon Kindle", format: "eBook · $4.99", url: "https://www.amazon.com/dp/B0HVVX95CB", status: "Available" },
  { name: "Amazon", format: "Full-color paperback · $16.99", url: "https://www.amazon.com/dp/B0HWZJMBLC", status: "Available" },
];

export const NAMARU_DESCRIPTION = [
  "He wakes up on a dirt path with bloody feet, no name he trusts, and no memory of how he got there.",
  "The only other person on that path is Toto: a small old painter in a straw hat whose face no one can see. Toto doesn't explain much. He hands Namaru a brush, then a flute, then a drum, and then he starts throwing things at him until he learns to move.",
  "Every lesson drags something back up. A war. A clan that looks just like him. A name he isn't sure he wants. And the more Namaru remembers, the less sure he is that Toto is on his side.",
];
