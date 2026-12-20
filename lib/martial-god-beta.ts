import type { LeadInput } from "@/lib/acquisition/leads";

export const MARTIAL_GOD_BETA_PATH = "/martial-god/beta";
export const MARTIAL_GOD_BETA_SOURCE = "potmg_beta";

export const BETA_PLATFORMS = ["PC (Steam)", "PlayStation", "Either"] as const;
export type BetaPlatform = (typeof BETA_PLATFORMS)[number];

export type BetaSignup = { name: string; email: string; platform: BetaPlatform; games: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function value(form: FormData, key: string) {
  return String(form.get(key) || "").trim();
}

/** Validates the public beta form. Only email and platform are required. */
export function validateBetaSignup(form: FormData): { signup?: BetaSignup; errors?: Record<string, string> } {
  const name = value(form, "name");
  const email = value(form, "email").toLowerCase();
  const platform = value(form, "platform");
  const games = value(form, "games");
  const errors: Record<string, string> = {};
  if (!EMAIL.test(email) || email.length > 254) errors.email = "Enter a valid email address.";
  if (!BETA_PLATFORMS.includes(platform as BetaPlatform)) errors.platform = "Pick where you'd play.";
  if (name.length > 80) errors.name = "Name must be 80 characters or fewer.";
  if (games.length > 300) errors.games = "Keep this under 300 characters.";
  if (Object.keys(errors).length) return { errors };
  return { signup: { name, email, platform: platform as BetaPlatform, games } };
}

/** One sign-up per email: resubmits fold onto the same CRM row. */
export function betaDedupeKey(email: string) {
  return `potmg-beta:${email.trim().toLowerCase()}`;
}

/** Stores a beta sign-up in the existing CRM leads table, tagged by source. */
export function betaLeadInput(signup: BetaSignup): LeadInput {
  return {
    name: signup.name || "Beta tester",
    businessName: "Path of the Martial God beta",
    email: signup.email,
    websiteOrSocial: "Not provided",
    industry: "Gaming",
    serviceInterest: "Path of the Martial God multiplayer beta",
    timeline: "Beta",
    biggestProblem: `Platform: ${signup.platform}`,
    notes: signup.games ? `Fighting games they play: ${signup.games}` : "",
    source: MARTIAL_GOD_BETA_SOURCE,
  };
}

export function betaEmailText(signup: BetaSignup) {
  return [
    "New Path of the Martial God beta sign-up",
    "",
    `Name: ${signup.name || "Not provided"}`,
    `Email: ${signup.email}`,
    `Platform: ${signup.platform}`,
    `Fighting games they play: ${signup.games || "Not provided"}`,
    "",
    `CRM: https://koinophobialabs.com/crm/leads?source=${MARTIAL_GOD_BETA_SOURCE}`,
  ].join("\n");
}
