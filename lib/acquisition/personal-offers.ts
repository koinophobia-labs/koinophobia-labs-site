/** Small, fixed-scope offers for people without a business or a spec. DRAFT prices: Blake sets them. */
export const personalOffers = {
  lesson: {
    name: "Learn to build it yourself", short: "1:1 lesson", price: "$75", unit: "one hour, on video",
    line: "Bring your idea. We start building it together with AI, on your computer.",
    gets: ["Your first working piece", "A plan for what to do next"],
    cta: "Ask a question first", ask: "What do you want to make?",
  },
  "personal-site": {
    name: "A page of your own", short: "One-page website", price: "$249", unit: "one time",
    line: "For your wedding, your art, your side hustle, or just your name.",
    gets: ["One page that works on phones", "One round of changes", "You own it"],
    cta: "Ask for a page", ask: "What is the page for?",
  },
  "personal-app": {
    name: "A small app, made for you", short: "Personal web app", price: "From $499", unit: "one time",
    line: "One job, done well: a family chore board, a workout log, a club sign-up.",
    gets: ["Opens from a link on any phone", "One main feature, agreed in writing", "One round of changes"],
    cta: "Tell me your idea", ask: "What should it do for you?",
  },
} as const;
export const LESSON_REFUND = "Full refund up to 24 hours before your lesson, or if we can’t find a time.";
export type PersonalOffer = keyof typeof personalOffers;
export const isPersonalOffer = (value: string): value is PersonalOffer => Object.hasOwn(personalOffers, value);
export const personalBudgets = ["Under $100", "$100–$300", "$300–$1,000", "Not sure yet"];
