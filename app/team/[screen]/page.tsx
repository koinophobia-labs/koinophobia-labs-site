import { JobBoard } from "@/components/team/JobBoard";
import {CallPanel} from "@/components/team/CallPanel";
import { workEnabled } from "@/lib/work/web";
import { boardDesk } from "@/lib/work/board";
import { workDesk } from "@/lib/work/store";
import { demoBoardDesk, demoWorkDesk } from "@/lib/work/demo";
import { notFound, redirect } from "next/navigation";
import { currentPartner, currentSnapshot } from "@/lib/team/session";
import { Portal } from "@/components/team/Portal";
import { cookies } from "next/headers";
import { cookieName, passwordState } from "@/lib/team/auth";
import { hostedPreview, teamDatabase } from "@/lib/team/db";
export default async function Screen({
  params,
}: {
  params: Promise<{ screen: string }>;
}) {
  const { screen } = await params;
  if (
    ![
      "leads",
      "way-in",
      "call",
      "check",
      "quote",
      "pipeline",
      "commissions",
      "scripts",
      "admin",
      "account",
    ].includes(screen)
  )
    notFound();
  const partner = await currentPartner();
  if (partner?.role === "affiliate") notFound();
  const data = await currentSnapshot();
  if (!data) redirect("/team");
  if (screen === "admin" && data.me.role !== "owner") notFound();
  if (screen === "way-in" && !workEnabled()) notFound();
  const work = screen !== "way-in" ? undefined : hostedPreview() ? demoWorkDesk(data.me.role === "owner") : await workDesk(teamDatabase(), data.me);
  const board = screen !== "way-in" || data.me.role !== "owner" ? undefined : hostedPreview() ? demoBoardDesk() : await boardDesk(teamDatabase(), data.me);
  if (screen === "call") return <main className="team-workspace call-phone-shell"><CallPanel compact data={JSON.parse(JSON.stringify(data))}/></main>;
  const account = screen === "account" ? hostedPreview()
    ? { hasPassword: false, canReset: false, prompt: false }
    : await passwordState(teamDatabase(), (await cookies()).get(cookieName)!.value)
    : undefined;
  return <Portal screen={screen} initial={JSON.parse(JSON.stringify(data))} account={account} wayIn={workEnabled()} work={work} board={board} jobs={screen === "admin" ? <JobBoard partner={data.me}/> : undefined} />;
}
