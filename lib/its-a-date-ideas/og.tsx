import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import sharp from "sharp";

export const OG_SIZE = { width: 1200, height: 630 };

/**
 * The It's a Date social card: one of the app's paintings full-bleed, the title set in cream on a wine
 * gradient. Rendered at build time (the routes are static). Satori can't read WebP, so the painting is
 * re-encoded to JPEG in memory first.
 */
export async function ideasOgImage({ title, kicker, art }: { title: string; kicker: string; art: string }) {
  const webp = await readFile(join(process.cwd(), "public", art.replace(/^\//, "")));
  const jpeg = await sharp(webp).resize(OG_SIZE.width, OG_SIZE.height, { fit: "cover" }).jpeg({ quality: 82 }).toBuffer();
  const painting = `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  const size = title.length > 56 ? 58 : title.length > 40 ? 66 : 76;
  return new ImageResponse(
    (
      <div style={{ width: OG_SIZE.width, height: OG_SIZE.height, display: "flex", position: "relative", background: "#5E1B2D", color: "#F6F0E7" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={painting} width={OG_SIZE.width} height={OG_SIZE.height} alt="" style={{ position: "absolute", top: 0, left: 0, objectFit: "cover" }} />
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: OG_SIZE.width,
            height: OG_SIZE.height,
            display: "flex",
            backgroundImage: "linear-gradient(to top, rgba(58,14,26,0.97) 0%, rgba(74,20,36,0.9) 38%, rgba(94,27,45,0.55) 62%, rgba(94,27,45,0) 88%)",
          }}
        />
        <div style={{ position: "absolute", left: 64, right: 64, bottom: 56, display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 26, letterSpacing: 3, textTransform: "uppercase", opacity: 0.92 }}>{kicker}</div>
          <div style={{ fontSize: size, fontWeight: 700, lineHeight: 1.05, letterSpacing: -1.5 }}>{title}</div>
        </div>
      </div>
    ),
    OG_SIZE,
  );
}
