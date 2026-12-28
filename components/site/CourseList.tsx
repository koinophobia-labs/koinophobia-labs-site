"use client";

import { track } from "@vercel/analytics";
import { type FormEvent, useState } from "react";
import { COURSE_OFFER, courseName, courses } from "@/lib/courses";

/** "Tell me when it opens." Uses the existing /api/intake pipeline. */
export default function CourseList({ only }: { only?: string }) {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state !== "idle") return;
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError("That doesn’t look like an email address.");
    const picked = only ? [only] : data.getAll("course").map(String);
    if (!picked.length) return setError("Pick at least one course.");
    setError("");
    setState("sending");
    const body = new FormData();
    body.set("variant", "start");
    body.set("offer", COURSE_OFFER);
    body.set("src", only ? `learn-${only}` : "learn");
    body.set("desiredOutcome", `Courses: ${picked.map(courseName).filter(Boolean).join(", ")}`);
    body.set("audience", "founder");
    body.set("name", "Not given");
    body.set("email", email);
    body.set("biggestProblem", String(data.get("story") || "").trim() || "Wants to know when a course opens.");
    body.set("companyWebsite", String(data.get("companyWebsite") || ""));
    const response = await fetch("/api/intake", { method: "POST", body }).catch(() => null);
    if (!response?.ok) {
      setState("idle");
      return setError(response?.status === 429 ? "Too many tries. Wait 10 minutes and try again." : "That didn’t send. Please try again.");
    }
    track("course_list_join", { course: picked.join(",") });
    setState("sent");
  }

  if (state === "sent") return <p className="mc-sent" role="status">You’re on the list. Blake will email you when it opens.</p>;
  return (
    <form className="mc-form" onSubmit={submit} noValidate>
      {only ? null : (
        <fieldset className="mc-picks">
          <legend>Which ones do you want?</legend>
          {courses.map((course) => <label key={course.id}><input type="checkbox" name="course" value={course.id} tabIndex={0} /> {course.name}</label>)}
        </fieldset>
      )}
      <label htmlFor="course-email">Your email</label>
      <input id="course-email" name="email" type="email" autoComplete="email" required placeholder="you@email.com" aria-invalid={Boolean(error)} aria-describedby={error ? "course-error" : undefined} />
      <label htmlFor="course-story">{only === "manga" ? "What’s your story about?" : "What do you want to make?"} <span>Optional</span></label>
      <textarea id="course-story" name="story" maxLength={1000} rows={3} />
      <div style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }} aria-hidden="true">
        <label htmlFor="course-website">Company website</label><input id="course-website" name="companyWebsite" tabIndex={-1} autoComplete="off" />
      </div>
      {error ? <p id="course-error" className="mc-error" role="alert">{error}</p> : null}
      <button className="btn btn--primary ai" type="submit" disabled={state === "sending"}>{state === "sending" ? "Sending…" : "Tell me when it opens"}</button>
      <p className="mc-small">No payment now. Your email is only used for these courses.</p>
    </form>
  );
}
