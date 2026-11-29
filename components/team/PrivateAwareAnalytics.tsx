"use client";
import { Analytics } from "@vercel/analytics/next";
export default function PrivateAwareAnalytics() {
  return (
    <Analytics
      beforeSend={(event) => {
        const path = new URL(event.url).pathname;
        return path === "/team" || path.startsWith("/team/") || path.startsWith("/go/") || path.startsWith("/pay/") || path.startsWith("/start/") || path.startsWith("/payment/") || path === "/its-a-date/p" || path.startsWith("/its-a-date/p/") || path === "/its-a-date/r" || path.startsWith("/its-a-date/r/") || path.startsWith("/ptc/") ? null : event;
      }}
    />
  );
}
