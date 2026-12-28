"use client";
import { post } from "../post";
export function SignOut() { return <button className="earn-link" onClick={async () => { await post("/way-in/earn/api/sign-out", {}).catch(() => {}); window.location.replace("/way-in/earn"); }}>Sign out</button>; }
