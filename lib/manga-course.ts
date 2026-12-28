/** The manga course. DRAFT: title, price and lessons are Blake's to change. */
export const mangaCourse = {
  title: "Make your own manga",
  line: "Your story. Your words. AI helps with the drawing.",
  plannedPrice: "$49",
  lessons: [
    { name: "Find your story", finish: "A one-page story you wrote yourself" },
    { name: "Build your main character", finish: "A character sheet: front, side, back and faces" },
    { name: "Turn it into pages", finish: "A plan for all 8 pages, panel by panel" },
    { name: "Draw your first page", finish: "Page 1, in the style you picked" },
    { name: "Keep everybody the same", finish: "Pages 2 to 5, with characters that still match" },
    { name: "Catch it and fix it", finish: "A check for every page before your name goes on it" },
    { name: "Add the words", finish: "All 8 pages, with speech bubbles people can follow" },
    { name: "Publish it", finish: "A cover, a finished file and your listing on Amazon" },
  ],
} as const;
