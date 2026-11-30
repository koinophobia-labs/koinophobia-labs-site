import { IDEAS_TITLE } from "@/lib/its-a-date-ideas";
import { ideasOgImage, OG_SIZE } from "@/lib/its-a-date-ideas/og";

export const alt = `${IDEAS_TITLE} · It's a Date`;
export const size = OG_SIZE;
export const contentType = "image/png";

export default function Image() {
  return ideasOgImage({ title: IDEAS_TITLE, kicker: "It's a Date · Date ideas", art: "/its-a-date/art/hdr-tonight.webp" });
}
