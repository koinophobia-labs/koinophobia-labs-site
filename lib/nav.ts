/**
 * Four words and one button, shared by the masthead and the footer
 * (Blake, 2026-12-07: "same look, rebuilt flow": Apps, Manga, Work with me, About).
 */
export const NAV = [
  { href: "/shipped", label: "Apps" },
  { href: "/manga", label: "Manga" },
  { href: "/work-with-me", label: "Work with me" },
  { href: "/blake", label: "About" },
] as const;

/** Everything else stays one click away in the footer. */
export const MORE_NAV = [
  { href: "/learn", label: "Courses" },
  { href: "/for-you", label: "For you" },
  { href: "/services", label: "Services" },
  { href: "/work-with-us", label: "For businesses" },
  { href: "/audit", label: "Audit" },
  { href: "/lab", label: "Lab" },
  { href: "/log", label: "Log" },
] as const;
