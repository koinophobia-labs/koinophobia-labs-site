import { split, type DeskData } from "./rules";
// Fictional people and 555 numbers, for previews and screenshots.
export function demoDesk(trained = true): DeskData {
  const fix = split(29900, false, "").member, tune = split(75000, false, "").member;
  return {
    name: "Sample Seller", pct: 20, code: "wi-sample22", trained, paused: false, demo: true, mailingAddress: "123 Example Street, Example City",
    earned: trained ? fix + tune : 0, paid: trained ? fix : 0, owed: trained ? tune : 0, owedBack: 0,
    sales: trained ? [
      { date: "2026-12-20T18:00:00Z", offer: "tune-up", business: "Example Plumbing", cents: 75000, refunded: false },
      { date: "2026-12-12T18:00:00Z", offer: "fix", business: "Example Barber", cents: 29900, refunded: false },
      { date: "2026-12-09T18:00:00Z", offer: "fix", business: "Example Diner", cents: 29900, refunded: true },
    ] : [],
    businesses: trained ? [
      { id: "d1", name: "Example Bakery", website: "https://bakery.example.com", phone: "3125550142", email: "owner@example.com", zone: "America/Chicago", problem: "The Order Online button opens an error page", mayText: true, mayEmail: false, status: "interested" },
      { id: "d2", name: "Example Nails", website: "https://nails.example.com", phone: "2125550117", email: "", zone: "America/New_York", problem: "The booking calendar doesn't load on a phone", mayText: false, mayEmail: false, status: "new" },
      { id: "d3", name: "Example Plumbing", website: "https://plumbing.example.com", phone: "3125550163", email: "", zone: "America/Chicago", problem: "The contact form never sends", mayText: false, mayEmail: false, status: "sold" },
    ] : [],
  };
}
