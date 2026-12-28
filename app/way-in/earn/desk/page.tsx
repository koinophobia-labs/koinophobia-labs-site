import { redirect } from "next/navigation";
import { desk } from "@/lib/earn/store";
import { teamDatabase } from "@/lib/team/db";
import { currentMember, demoAllowed, demoDesk } from "@/lib/earn/web";
import { Shell } from "../Shell";
import { Desk } from "./Desk";
import { SignOut } from "./SignOut";
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const demo = (await searchParams).demo;
  if (demoAllowed() && demo) return <Shell><Desk data={demoDesk(demo !== "new")} /></Shell>;
  const me = await currentMember();
  if (!me) redirect("/way-in/earn/sign-in");
  return <Shell right={<SignOut />}><Desk data={await desk(teamDatabase(), me)} /></Shell>;
}
