import test from "node:test";
import assert from "node:assert/strict";
import {sourcePage, excerpts} from "../reader.js";

function render(text,answer,supportQuote="",pageText=text){
  const record={text,pageText,locator:"Page 2",supportQuote};
  const html=sourcePage([record],{answer},s=>s.replaceAll("&","&amp;").replaceAll("<","&lt;"));
  return {html,marks:[...html.matchAll(/<mark(?: data-best)?>(.*?)<\/mark>/g)].map(m=>m[1]),
    preview:excerpts([record],{answer},1)[0]?.text};
}

test("reference entries include title, author and edition without running headers",()=>{
  const books=["[ABC] Managing the Factory (2021), by J. Wu (3rd edition; previous editions allowed)",
    "[XYZ] The Blue Economy: Decisions for Tomorrow (2023), by Maria Reyes, Atlas Press"];
  const page="2 OPS1234 : Production Decisions 1. Discuss the economy. Materials [ABC] and [XYZ], respectively: "+books.join(" ")+" All readings can be found online.";
  const {marks,html,preview}=render(page,"Managing the Factory by J. Wu (2021, previous editions allowed) and The Blue Economy: Decisions for Tomorrow by Maria Reyes (2023).","previous editions allowed");
  assert.deepEqual(marks,books);
  assert.ok(books.includes(preview));
  assert.equal(html.match(/data-best/g).length,1);
});

test("flattened table highlights each supported label and value once, across source chunks",()=>{
  const rows=["Class participation (20%)","Journal post (25%)","Others’ journal review (15%)","Simulation (10%)","Design Workshop (30%)"];
  const intro="The assessment is as follows:";
  const table=rows.join(" Individual Sunday 12 April at 23:59 ");
  const page="4 OPS1234 : Operations 5 Assessment "+intro+" Assessment components Format Date "+table+" Team During lecture Note: Grades are separate. 5.1 Class participation (20%) • Attendance policy.";
  const answer="Class participation: 20%, Journal post: 25%, Others' journal review: 15%, Simulation: 10%, Design Workshop: 30%.";
  assert.deepEqual(render(intro,answer,intro,page).marks,rows);
  assert.deepEqual(render(page,answer,intro).marks,rows);
  assert.ok(rows.includes(render(page,answer,intro).preview));
  assert.deepEqual(render(page,"The simulation contributes 10%.").marks,["Simulation (10%)"]);
});

test("the strongest passage is targeted even when later, and source HTML stays inert",()=>{
  const quote="Demand can fluctuate.";
  const sentence="A safety buffer absorbs unexpected changes in demand.";
  const {html}=render(quote+" <script> Other details. "+sentence,quote+" "+sentence,quote);
  assert.ok(html.includes("<mark data-best>"+sentence+"</mark>"));
  assert.ok(!html.includes("<script>"));
  assert.ok(!render("2 OTHER123 : Timing 2. Updated: 4 June 2026","A factory is closed.").marks.length);
});
