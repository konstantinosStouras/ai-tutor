import test from "node:test";
import assert from "node:assert/strict";
import { dailyChart } from "../daily-chart.js";

const today = "2026-12-21";
const draw = (days, from = "", to = "") =>
  dailyChart(days, from, to, today, "Students").html;

test("daily bars include leading, interior and trailing days without activity", () => {
  const html = draw({"2026-12-20":4, "2026-12-18":2}, "2026-12-17");
  assert.match(html, /2026-12-17 – 2026-12-21/);
  assert.match(html, /left:30%;width:14.8%;height:50%/);
  assert.match(html, /left:70%;width:14.8%;height:100%/);
});

test("one active day is centered, including an open start", () => {
  assert.match(draw({[today]:1}, "", today), /left:50%;width:74%;height:100%/);
});

test("empty reports distinguish no history from a quiet range", () => {
  assert.match(draw({}), /No questions recorded yet/);
  assert.match(draw({}, today, today), /No questions in this range/);
});

test("long spans scale with activity rather than the number of dates", () => {
  const html = draw({[today]:2}, "2000-01-01", today);
  assert.equal(html.match(/class="daily-bar"/g).length, 1);
  assert.ok(html.length < 3000);
});
