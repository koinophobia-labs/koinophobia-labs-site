import { cities, cityBySlug, GROUPS } from "@/lib/its-a-date-ideas";
import { ideasOgImage, OG_SIZE } from "@/lib/its-a-date-ideas/og";

export const alt = "Date ideas · It's a Date";
export const size = OG_SIZE;
export const contentType = "image/png";
export const dynamicParams = false;

export function generateStaticParams() {
  return cities.map((city) => ({ city: city.slug }));
}

export default async function Image({ params }: { params: Promise<{ city: string }> }) {
  const city = cityBySlug((await params).city) ?? cities[0];
  // Each city gets its own painting, rotating through the vibe art.
  const art = GROUPS[cities.indexOf(city) % GROUPS.length].art;
  return ideasOgImage({ title: city.title, kicker: "It's a Date · Date ideas", art });
}
