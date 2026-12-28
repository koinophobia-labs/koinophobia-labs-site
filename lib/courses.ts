/** Every course Blake could teach, each from something he has made. */
export const COURSE_OFFER = "course-list";
export type Course = { id: string; name: string; finish: string; proof: string; images: { src: string; alt: string }[]; href?: string; later?: string };

export const courses: Course[] = [
  { id: "manga", name: "Make your own manga", finish: "An 8-page manga you wrote", proof: "Four volumes on Amazon", href: "/learn/manga",
    images: [{ src: "/course/me-manga.webp", alt: "Blake at his desk with a SHINKA page on his monitor" }] },
  { id: "app", name: "Build and release an app", finish: "Your own app, sent to the App Store", proof: "9 apps on the App Store",
    images: [{ src: "/course/me-app.webp", alt: "Blake holding up a phone with his app Forget About It" }] },
  { id: "website", name: "Build your own website", finish: "Your own page, live online", proof: "You’re on one right now",
    images: [{ src: "/course/me-website.webp", alt: "Blake holding his laptop open to his own website" }] },
  { id: "videos", name: "Make videos that teach", finish: "One finished video, with a thumbnail", proof: "Like the ones on my YouTube",
    images: [{ src: "/course/me-videos.webp", alt: "Blake talking into a microphone beside a screen full of his videos" }] },
  { id: "game", name: "Make a game", finish: "One small game people can play", proof: "Cash Cow is on the App Store",
    images: [{ src: "/course/me-game.webp", alt: "Blake holding a game controller beside his game Path of the Martial God" }] },
  { id: "own-ai", name: "Train an AI on your art", finish: "an AI that draws in your style", proof: "Left on the screen is my book. Right is my AI, working from a rough sketch.", later: "I’m still building this one",
    images: [{ src: "/course/me-own-ai.webp", alt: "Blake beside a SHINKA panel and the same panel redrawn by his own AI" }] },
];
export const courseName = (id: string) => courses.find((course) => course.id === id)?.name;
