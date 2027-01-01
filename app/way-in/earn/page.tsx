import Link from "next/link";
import { Shell } from "./Shell";
import { ApplyForm } from "./ApplyForm";
// Team only since 2027-01-01. Everyone else sells in the app, so this page shows no rate.
export default async function Earn({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const from = (await searchParams).from === "messiah" ? "messiah" : "";
  return <Shell right={<Link href="/way-in/earn/sign-in">Sign in</Link>}>
    <section className="earn-narrow"><h1>Team sign-up</h1>
      <p>For people with a Koinophobia Labs email. Not on the team? <Link href="/way-in/work">Sell with the Way In app</Link>.</p>
      <div id="apply"><ApplyForm from={from} /></div></section>
  </Shell>;
}
