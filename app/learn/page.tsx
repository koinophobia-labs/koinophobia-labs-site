import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import Dive from "@/components/dive/Dive";
import CourseList from "@/components/site/CourseList";
import Masthead from "@/components/site/Masthead";
import SiteFooter from "@/components/site/SiteFooter";
import { courses } from "@/lib/courses";
import { STUDIO_URL } from "@/lib/seo";
import "./learn.css";

export const metadata: Metadata = {
  title: "Courses",
  description: "Learn to make what Blake makes: manga, apps, websites, videos and games.",
  alternates: { canonical: `${STUDIO_URL}/learn` },
};

/* eslint-disable @next/next/no-img-element */
export default function LearnPage() {
  return (
    <div className="site dv dv--tab mc">
      <Dive />
      <Masthead />
      <main className="shell page">
        <header className="lc-head">
          <p className="k"><b>Courses</b> · not open yet</p>
          <h1>Learn to make what I make</h1>
          <p className="lede">Pick one. Finish with something real.</p>
        </header>
        <ul className="lc-grid" aria-label="Courses">
          {courses.map((course) => (
            <li key={course.id}>
              <div className={`lc-art lc-art--${course.id}`}>{course.images.map((image) => <img key={image.src} src={image.src} alt={image.alt} decoding="async" />)}</div>
              <h2>{course.name}</h2>
              <p>You finish with: {course.finish.charAt(0).toLowerCase() + course.finish.slice(1)}.</p>
              <p className="lc-proof">{course.proof}</p>
              {course.later ? <p className="lc-later">{course.later}</p> : null}
              {course.href ? <Link className="lc-more" href={course.href}>See the lessons <ArrowRight size={15} aria-hidden="true" /></Link> : null}
            </li>
          ))}
        </ul>
        <section className="mc-sec mc-join" id="list" aria-labelledby="list-title">
          <div>
            <h2 id="list-title">Which one should I open first?</h2>
            <p>The one people want most comes first.</p>
            <ul><li>You need a computer. Some tools cost extra.</li><li>These teach you to make things. They don’t promise sales.</li></ul>
          </div>
          <CourseList />
        </section>
        <SiteFooter />
      </main>
    </div>
  );
}
