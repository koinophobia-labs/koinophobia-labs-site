/**
 * The homepage dive: which stops it makes and which real screens it shows.
 * Names, lines, links and prices still come from lib/products.ts.
 */

export const STOPS = [
  { id: "surface", label: "Surface" },
  { id: "shipped", label: "Apps" },
  { id: "manga", label: "Manga" },
  { id: "lab", label: "Lab" },
  { id: "blake", label: "Blake" },
  { id: "work", label: "Work with me" },
  { id: "start", label: "Start" },
] as const;

const many = (base: string, numbers: number[], ext: string) => numbers.map((n) => `${base}${n}.${ext}`);

/** Apps shown on the 3D phone, in order. Every image is an unedited app screen. */
export const PHONE_APPS: { slug: string; accent: string; line?: string; shots: string[] }[] = [
  { slug: "trendi", accent: "#ff5f8f", shots: ["01-say-it-messy", "03-pick-your-hook", "04-own-the-script", "05-press-record"].map((shot) => `/trendi/store/${shot}.jpg`) },
  { slug: "cash-cow", accent: "#7cc65a", line: "Collect cows with personality and run a little dairy.", shots: many("/apps/cash-cow/v1-shot-", [1, 3, 4, 5], "webp") },
  { slug: "its-a-date", accent: "#d8455c", shots: ["/apps/its-a-date/store-1.webp"] },
  { slug: "dreamcatcher", accent: "#8a7dff", shots: many("/apps/dreamcatcher/v2-shot-", [1, 3, 4], "webp") },
  { slug: "forget-about-it", accent: "#e8824a", shots: many("/forget-about-it/store/", [1, 2, 3, 4], "jpg") },
  { slug: "career-forge", accent: "#3fc9a2", shots: many("/way-in/store/", [1, 2, 3], "jpg") },
  { slug: "preaching-to-the-choir", accent: "#c9a36a", shots: many("/dive/ptc-", [1, 2, 3, 4], "webp") },
];

/** Opening pages of Namaru Masakame that turn in the 3D book; all are already free to read. */
export const BOOK_PAGES = 16;
