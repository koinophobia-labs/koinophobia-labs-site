/**
 * Blake's Koinophobia Labs logo: two violet koi circling (Blake, 2026-12-07:
 * "i dont see my logo at all on any of the pages"). Shown in every header and
 * footer. Exported from notes/brand/koinophobia-labs-logo-1120.png.
 */
export default function StudioMark({ size, className = "studio-mark", priority = false }: { size: number; className?: string; priority?: boolean }) {
  const one = size <= 48 ? 96 : size <= 96 ? 192 : 320;
  const two = size <= 48 ? 192 : 320;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={className}
      src={`/brand/koi-logo-${one}.webp`}
      srcSet={`/brand/koi-logo-${one}.webp 1x, /brand/koi-logo-${two}.webp 2x`}
      width={size}
      height={size}
      alt=""
      decoding="async"
      loading={priority ? "eager" : "lazy"}
    />
  );
}
