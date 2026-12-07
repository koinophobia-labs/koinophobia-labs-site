import Link from "next/link";
import StudioMark from "@/components/brand/StudioMark";

/** The studio logo and name, linking home. For pages without the main masthead. */
export default function StudioLink({ className = "studio-link" }: { className?: string }) {
  return (
    <Link className={className} href="/" aria-label="Koinophobia Labs, home">
      <StudioMark size={36} />
      <span>Koinophobia Labs</span>
    </Link>
  );
}
