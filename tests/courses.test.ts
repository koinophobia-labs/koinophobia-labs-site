import assert from "node:assert/strict";
import test from "node:test";
import { validateIntake } from "@/lib/acquisition/intake";
import { COURSE_OFFER, courses } from "@/lib/courses";
import { mangaCourse } from "@/lib/manga-course";
import { existsSync } from "node:fs";

const form = (email: string) => {
  const data = new FormData();
  for (const [key, value] of Object.entries({ variant: "start", offer: COURSE_OFFER, desiredOutcome: "Courses: Make a game", src: "learn-manga", audience: "founder", name: "Not given", email, biggestProblem: "Wants to know when the manga course opens." })) data.set(key, value);
  return data;
};

test("a course sign-up is saved under its own label", () => {
  const { input, errors } = validateIntake(form("reader@example.com"));
  assert.equal(errors, undefined);
  assert.equal(input?.serviceInterest, "Course list");
  assert.match(input?.notes ?? "", /Courses: Make a game/);
  assert.equal(input?.source, "learn-manga");
});
test("a bad email is refused", () => assert.ok(validateIntake(form("nope")).errors?.email));
test("the course has eight lessons and promises no income", () => {
  assert.equal(mangaCourse.lessons.length, 8);
  assert.doesNotMatch(JSON.stringify([mangaCourse, courses]), /\bincome|\bearn|profit|\bsales|make money/i);
});
test("every course picture exists", () => { for (const course of courses) for (const image of course.images) assert.ok(existsSync(`public${image.src}`), image.src); });
