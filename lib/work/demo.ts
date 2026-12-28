import { JOBS } from "./catalog";
import type { BoardDesk } from "./board";
import type { WorkDesk } from "./store";
// Fictional people, for previews and screenshots.
export function demoWorkDesk(owner: boolean): WorkDesk {
  const base = { known: false, teamClosed: false, phone: "", timing: "In the next month", crmLead: null, partnerId: null, quotes: [], suggestions: [], paid: 0, owed: 0 };
  const intros: WorkDesk["intros"] = [
    { ...base, id: "d1", job: "website-fix", title: "Website fixes", status: "yes", from: "Sample Person", name: "Casey Example", email: "casey@example.com", phone: "(312) 555-0142", website: "https://bakery.example.com", need: "The order button opens an error page.", saidYesAt: "2026-12-26T17:00:00Z", partner: owner ? null : "Alex", teamClosed: !owner, canGive: owner },
    { ...base, id: "d2", job: "app-build", title: "App builds", status: "quoted", from: "Second Sample", name: "Jordan Example", email: "jordan@example.com", website: "", need: "A booking app for my barbershop. I have the screens drawn.", saidYesAt: "2026-12-22T17:00:00Z", partner: null, canGive: false },
    { ...base, id: "d3", job: "website-fix", title: "Website fixes", status: "paid", from: "Sample Person", name: "Riley Example", email: "riley@example.com", website: "https://shop.example.com", need: "The contact form never sends.", saidYesAt: "2026-12-10T17:00:00Z", partner: null, canGive: false, paid: 75000, owed: 15000 },
  ];
  return {
    owner, leads: owner ? { open: 34, working: 5, interested: 2, done: 9 } : null, intros: owner ? intros : intros.slice(0, 1), jobs: JOBS.map(j => ({ id: j.id, title: j.title, full: j.id === "new-website" })), partners: owner ? [{ id: "demo-a", name: "Alex · fictional partner" }] : [],
    people: owner ? [{ id: "p1", name: "Sample Person", email: "sample@example.com", status: "active", sent: 6, yes: 2, earned: 15000, paid: 0, referred: true }, { id: "p2", name: "Second Sample", email: "second@example.com", status: "active", sent: 3, yes: 1, earned: 0, paid: 0, referred: false }] : [],
  };
}
export const demoBoardDesk = (): BoardDesk => ({
  counts: { open: 3, people: 12, applications: 9, hired: 1 }, reports: [{ id: "r1", reason: "Asked for money", note: "They wanted a deposit before I could start.", about: "Jordan Example", aboutId: "p9", from: "Riley Example", job: "Logo cleanup", messages: [{ by: "Jordan", body: "Send $50 first and the job is yours." }, { by: "Riley", body: "No, I don't pay to work." }] }],
  jobs: [{ id: "b1", business: "Sample Bakery", title: "Menu photos", need: "Twenty photos of our new menu, shot in the shop.", kind: "one-time", payMin: 40000, payMax: 60000, payUnit: "project", remote: false, place: "Chicago, IL", skills: ["Photography", "Food styling"], deadline: null, status: "review", matched: [], application: null, by: "Casey Example", email: "casey@example.com", reports: 0 },
    { id: "b2", business: "Sample Barbershop", title: "Weekly chair photos", need: "Ten photos every Friday for our page.", kind: "ongoing", payMin: 2500, payMax: 2500, payUnit: "hour", remote: false, place: "Chicago, IL", skills: ["Photography"], deadline: null, status: "open", matched: [], application: null, by: "Morgan Example", email: "morgan@example.com", reports: 0 }],
});
