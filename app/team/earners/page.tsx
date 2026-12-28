import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { earnEnabled } from "@/lib/earn/web";
import { ownerList } from "@/lib/earn/store";
import { hostedPreview, teamDatabase } from "@/lib/team/db";
import { currentPartner } from "@/lib/team/session";
import { Earners } from "./Earners";
export default async function Page() {
  if (!earnEnabled()) notFound();
  const p = await currentPartner();
  if (!p) redirect("/team");
  if (p.role !== "owner") notFound();
  return <main className="team-workspace" style={{ display: "block", padding: "clamp(20px,5vw,64px)", maxWidth: 1100, margin: "auto" }}><Link href="/team">← Team</Link><h1>Way In sellers</h1>
    <Earners people={hostedPreview() ? [] : await ownerList(teamDatabase(), p)} /></main>;
}
