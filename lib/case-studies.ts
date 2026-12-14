import { appHomes } from "@/lib/app-homes";
import type { AppSlug } from "@/lib/app-prices";

// Case studies: one page per shipped app.
//
// Rules for this file:
//  - "inMyWords" is Blake's own speech from his first YouTube video
//    (https://youtu.be/6yF8YUboMds, 2026-12-11), transcribed. Only transcription
//    slips and app names are fixed. Nothing is added in his voice.
//  - Store facts (first release, version, ratings) come from the public Apple
//    lookup API, checked on `storeCheckedAt`. Update them from the API, never by hand.
//  - "whatItDoes" comes from the app's published page (lib/app-homes.ts) or its
//    own App Store description.

export const CASE_STUDY_VIDEO_URL = "https://youtu.be/6yF8YUboMds";
export const storeCheckedAt = "2026-12-13";

export type Feature = { title: string; body: string };

export type CaseStudy = {
  slug: string;
  name: string;
  category: string;
  platforms: string;
  appStoreUrl: string;
  /** First public release on the App Store (Apple lookup releaseDate). */
  firstReleased: string;
  /** Current App Store version on storeCheckedAt. */
  version: string;
  /** Only shown when the listing has at least 5 ratings. */
  rating?: { average: number; count: number };
  /** Existing product page on this site, if there is one. */
  pageHref?: string;
  /** Built for a client rather than for the studio. */
  client?: string;
  inMyWords: string[];
  /** Which inMyWords line the index card shows. Defaults to the first. */
  teaser?: number;
  whatItDoes: Feature[];
};

const features = (slug: AppSlug): Feature[] => appHomes[slug].features;

export const caseStudies: CaseStudy[] = [
  {
    slug: "trendi",
    name: "Trendi: Content Coach",
    category: appHomes.trendi.category,
    platforms: appHomes.trendi.platforms,
    appStoreUrl: "https://apps.apple.com/us/app/trendi-content-coach/id6776299336",
    firstReleased: "2026-08-28",
    version: "2.8",
    rating: { average: 5, count: 6 },
    pageHref: "/trendi",
    inMyWords: [
      "The idea behind Trendi was turning a messy thought into an actual script that you could use.",
      "Trendi is a tendency changer, to change the tendency from not posting to posting in a heartbeat.",
    ],
    whatItDoes: features("trendi"),
  },
  {
    slug: "forget-about-it",
    name: "Forget About It",
    category: appHomes["forget-about-it"].category,
    platforms: appHomes["forget-about-it"].platforms,
    appStoreUrl: "https://apps.apple.com/us/app/forgetaboutit/id6804360983",
    firstReleased: "2026-09-08",
    version: "2.9.1",
    pageHref: "/forget-about-it",
    inMyWords: [
      "Forget About It is built around helping you to take the messy things that you forget about and start to actually build a plan around not forgetting them.",
      "A journal and a story based around the things you forget about most, and something that actually logs it and reminds you at the times that you often do forget.",
      "It is a tendency changer for people that are often too busy to remember what they forget about, too busy to even check the notes or the reminders app.",
      "Forget About It catches everything, and in return it gives you very valuable context from it, with the summary that's built around it.",
    ],
    whatItDoes: features("forget-about-it"),
  },
  {
    slug: "way-in",
    name: "Way In: Resume & Job Search",
    category: appHomes["way-in"].category,
    platforms: appHomes["way-in"].platforms,
    appStoreUrl: "https://apps.apple.com/us/app/way-in-resume-job-search/id6807942376",
    firstReleased: "2026-09-09",
    version: "2.6.1",
    pageHref: "/way-in",
    inMyWords: [
      "I built Way In with the idea of being able to do quick job applications.",
      "A lot of people will be asking, why would you pick this over ChatGPT? ChatGPT has a memory to a certain extent. It does not understand every single part of your job history unless you explicitly tell it everything.",
      "Way In builds a career profile and gives you a mapping of careers that actually fit your skills.",
      "It also helps you to articulate small things, the gigs that you do, because a lot of people leave experience on the board, not understanding how professional a small thing truly can be.",
    ],
    whatItDoes: features("way-in"),
  },
  {
    slug: "preaching-to-the-choir",
    name: "Preaching to the Choir",
    category: appHomes["preaching-to-the-choir"].category,
    platforms: appHomes["preaching-to-the-choir"].platforms,
    appStoreUrl: "https://apps.apple.com/us/app/preaching-to-the-choir/id6808442357",
    firstReleased: "2026-09-21",
    version: "2.3.1",
    pageHref: "/preaching-to-the-choir",
    teaser: 2,
    inMyWords: [
      "I was a person that was immersed in various different religious worlds. I learned most of my scripture in Christianity.",
      "This allowed me to understand that even though you're able to read scripture, one of the most important things to do as a human being is to pray for yourself or meditate for others.",
      "Preaching to the Choir is built to give you a journal where you can log your prayers, no matter how long they are, and it actually organizes them into subsections based on what you pray about.",
      "I imagine that if somebody says that they're praying for me, I would want them to be able to send the prayer to me. Preaching to the Choir makes this possible, and lets you build prayer groups across platforms, so you can send prayers to anybody that you have love for.",
    ],
    whatItDoes: features("preaching-to-the-choir"),
  },
  {
    slug: "old-dog",
    name: "Old Dog",
    category: appHomes["old-dog"].category,
    platforms: appHomes["old-dog"].platforms,
    appStoreUrl: "https://apps.apple.com/us/app/old-dog/id6813966822",
    firstReleased: "2026-10-07",
    version: "2.3",
    pageHref: "/old-dog",
    inMyWords: [
      "Old Dog is an adult education platform built around teaching you intangible skills that should be tangible through education.",
      "Life does not allow everybody to pursue higher education. So small things like learning about technology, finances, and even career building are important things that people don't often have.",
      "Old Dog is a platform that places all these things together, and hopefully one day it is able to give you full certifications.",
    ],
    whatItDoes: features("old-dog"),
  },
  {
    slug: "dreamcatcher",
    name: "Dreamcatcher: Lucid Dreams",
    category: appHomes.dreamcatcher.category,
    platforms: appHomes.dreamcatcher.platforms,
    appStoreUrl: "https://apps.apple.com/us/app/dreamcatcher-lucid-dreams/id6821750717",
    firstReleased: "2026-10-21",
    version: "2.4",
    pageHref: "/dreamcatcher",
    inMyWords: [
      "Dreamcatcher is the app that I built around taking your sleep performance and the things that you've seen in your dreams, and finding the correlation between the two.",
      "When you do have a dream, it's very important to log it, and sleep is always the most important thing.",
      "Being able to keep track of that, and possibly seeing some hidden messages in them, slowly gives you a reward for something that's so basic to human nature.",
    ],
    whatItDoes: features("dreamcatcher"),
  },
  {
    slug: "teachers-pet",
    name: "Teacher's Pet Personal School",
    category: appHomes["teachers-pet"].category,
    platforms: appHomes["teachers-pet"].platforms,
    appStoreUrl: "https://apps.apple.com/us/app/teachers-pet-personal-school/id6808981717",
    firstReleased: "2026-10-31",
    version: "1.2.1",
    pageHref: "/teachers-pet",
    inMyWords: [
      "Teacher's Pet Personal School is my K-12 version of what I have with Old Dog. It is built with its own built-in curriculum.",
      "It can adjust based on the academic abilities of your child, and the design adjusts as your child grows.",
      "No student should have the same exact linear path of education, and I think more and more society is growing out of that.",
      "For parents that still want to keep their kids in school, you can add the syllabus, curriculum and grading rubric that your school follows, to make sure your student is still getting the proper preparation outside of the classroom.",
    ],
    whatItDoes: features("teachers-pet"),
  },
  {
    slug: "saiikhotic-network",
    name: "Saiikhotic Network",
    category: "A companion app for a streamer's live game-show nights",
    platforms: "iPhone",
    appStoreUrl: "https://apps.apple.com/us/app/saiikhotic-network/id6832131528",
    firstReleased: "2026-11-25",
    version: "1.0.2",
    client: "Built for the streamer Saiikhotic",
    inMyWords: [
      "This was built for one of my favorite streamers, who has built a full gaming platform where he plays some of the most recognizable games that we all know and love from our childhood.",
      "The nostalgic feel that he brings is building a bigger community, and he made me responsible for building a companion app to interact with his community and get straight to his live streams.",
    ],
    whatItDoes: [
      { title: "Tonight at a glance", body: "The next show, the start time in your time zone, and whether the line is open." },
      { title: "Get in line", body: "Join the live line from your phone and see your place as the host calls players up." },
      { title: "Skip Bank", body: "See your Skips and use one when you're up." },
      { title: "For the mod team", body: "Check in for the night, pick your tasks, and chat with the team and the host." },
    ],
  },
  {
    slug: "cash-cow",
    name: "Cash Cow: Dairy Empire",
    category: "A farm game about collecting cows",
    platforms: "iPhone",
    appStoreUrl: "https://apps.apple.com/us/app/cash-cow-dairy-empire/id6833694330",
    firstReleased: "2026-12-03",
    version: "1.0",
    pageHref: "/cash-cow",
    inMyWords: [
      "Cash Cow: Dairy Empire is an idle tap game based on one of my favorite games growing up.",
      "It is an homage to what that game did for me in terms of learning about game development. It's built around you pulling packs to get different rarities of cows, earning cash on your farm, and building it up into a complete farming empire.",
    ],
    whatItDoes: [
      { title: "A herd of your own", body: "Discover 34 special cows through four permanent collections and six breeding families." },
      { title: "The Clover County Fair", body: "Bring your best cow to the local fair. No online competition or login required." },
      { title: "A little dairy", body: "Upgrade your dairy and dress your cows. It earns farm cash while you are away, for up to 8 hours." },
      { title: "Odds up front", body: "The shop shows pack odds before you buy." },
    ],
  },
  {
    slug: "its-a-date",
    name: "It's a Date: Date Night Ideas",
    category: "A date planner",
    platforms: "iPhone",
    appStoreUrl: "https://apps.apple.com/us/app/id6840362515",
    firstReleased: "2026-12-10",
    version: "1.0",
    pageHref: "/its-a-date",
    inMyWords: [
      "This is for all my guys out here that have a problem picking the perfect date.",
      "A lot of times I end up picking the best place to eat or a good bar that I like, but I don't understand the perfect pairing.",
      "Now I've created a tool not just for me, but for you as well. Someone who wants to cater to their date's interests before they even pick a date.",
      "It comes off very nice to the person that you're dating when you have everything planned. Think of this as your wingman.",
    ],
    whatItDoes: [
      { title: "A real plan for tonight", body: "Your vibe, your city and tonight's clock become actual places near you, in order, with times." },
      { title: "Book the whole night", body: "Reserve dinner, book the activity, send the plan to your date, and get a ride home from the last stop." },
      { title: "Find your vibe", body: "Eight quick picture rounds teach the app what a good night looks like for you." },
      { title: "Plan by talking", body: "Say what you want, like dinner and drinks Saturday, nothing loud, and get a plan that fits." },
    ],
  },
];

export const teaserOf = (study: CaseStudy) => study.inMyWords[study.teaser ?? 0];

export const getCaseStudy = (slug: string) => caseStudies.find((c) => c.slug === slug);

export const formatDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
