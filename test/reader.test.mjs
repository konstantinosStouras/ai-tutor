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

test("percentage in prose retains its condition and consequence",()=>{
  const line="As utilization approaches 100 % , performance deteriorates at an increasing rate.";
  assert.deepEqual(render(line,"Waiting grows as utilization approaches 100%.","approaches 100 %").marks,[line]);
});
test("slide notices and titles stay outside formula evidence and cards",()=>{
  const formula="Inventory = Flow rate × Flow time L = λ × W";
  const page="© K ONSTANTINOS S TOURAS V ARIABILITY & Q UEUEING ‐15 L ITTLE ’ S L AW "+formula+". Copyright 2025 Course Press. All rights reserved.";
  const {html,marks,preview}=render(page,formula,formula);
  assert.doesNotMatch(html+preview,/©|Copyright|reserved|OURAS/);
  assert.equal(marks[0],formula+".");
});
test("limits can be recovered from authorized page context outside the cited chunk",()=>{
  const text="Upload your file to the correct submission area.";
  const rule="Your post should be at least 900 words and no more than 1,100 words.";
  const html=sourcePage([{text,locator:"Page 1",pageText:rule+" "+text,supportQuote:text}],
    {question:"What is the post word limit and how do I submit?",answer:text},x=>x);
  assert.ok(html.includes(">"+rule+"</mark>"));
  assert.ok(html.includes(">"+text+"</mark>"));
});
test("a definition does not light up unrelated slide bullets",()=>{
  const text="B OTTLENECK DRIVES S YSTEM C APACITY Find the bottleneck • The resource with minimum capacity • The resource with longest wait • Improve all investments in bottleneck capacity";
  const {marks}=render(text,"The bottleneck is the resource with minimum capacity.","The resource with minimum capacity");
  assert.deepEqual(marks,["The resource with minimum capacity"]);
});

test("do not highlight background and figure captions alongside a cited rate",()=>{
  const claim="As utilization approaches 100 % , performance deteriorates at an increasing rate.";
  const page="Waiting time depends on utilization and service variability. "+claim+" Impact of service variability on waiting time .";
  assert.deepEqual(render(page,"With service variability waiting time rises at an increasing rate as utilization approaches 100%.","approaches 100 %").marks,[claim]);
});

test("table dates stay paired with the requested rows and scores are not weights",()=>{
 const page="Blog post (25%) Individual Sunday, 12 April at 23:59 Peer review (15%) Individual Sunday, 26 April at 23:59 Simulation (10%) Individual During lecture";
 const html=sourcePage([{locator:"Page 4",text:page,pageText:page,clips:[{label:"Assessment table",alt:"Components",data:"YQ=="}]}],
   {question:"When are both due in the table?",answer:"Blog post (25%) score 80%. Peer review (15%) score 60%."},x=>x);
 const key=html.split("</section>")[0];
 assert.match(key,/25%\) Individual Sunday, 12 April at 23:59<\/mark>/);
 assert.match(key,/15%\) Individual Sunday, 26 April at 23:59<\/mark>/);
 assert.doesNotMatch(key,/Simulation/);
});
test("each named figure has a zoomable clip and an accessible label",()=>{
 const clips=[3,4,5].map(n=>({label:"Figure "+n,alt:"Axes "+n,data:"YQ=="}));
 const html=sourcePage([{locator:"Page 5",text:"Chart.",clips}],{question:"Compare Figures 3 and 4."},x=>x);
 const key=html.split("<details")[0];
 assert.equal(key.match(/<img /g).length,2);
 assert.match(key,/Axes 4/);
 assert.doesNotMatch(key,/Axes 5/);
});
test("a broken symbol font yields the original formula and readable notation",()=>{
 const text="Symbols \uf0f1 \uf0f2";
 const html=sourcePage([{locator:"Page 13",text,clips:[{label:"Waiting",alt:"W = τ × ρ",data:"YQ=="}]}],{question:"Calculate waiting time."},x=>x);
 assert.match(html,/W = τ × ρ/);assert.doesNotMatch(html,/\uf0f1/);
});

test("automatic previews use clear labels and open for visual questions",()=>{
  for(const [label,action] of [["Page 3","View PDF image"],["Slide 2","View slide"],["Formatted excerpt","View formatted excerpt"]]){
    const records=[{locator:label,text:"Review the trade-offs here.",clips:[{label,alt:"Course source",data:"YQ=="}]}];
    const html=q=>sourcePage(records,{question:q,answer:"Review the trade-offs here."},s=>s);
    assert.ok(html("Explain these trade-offs").includes("<summary>"+action+"</summary>"));
    assert.ok(html("Explain this chart").startsWith('<figure class="pdf-clip">'));
  }
});

test("extracted text and quotes use the same PDF repairs",()=>{
  const text="If nothing comes to mind j ust leave the space blank. What d id you learn this week end ’s class?";
  const html=sourcePage([{locator:"Page 1",text,supportQuote:"j ust leave the space blank"}],{answer:"Just leave the space blank."},s=>s);
  assert.match(html,/just leave the space blank/);
  assert.match(html,/did you learn this weekend’s/);
});
test("formula highlights retain the denominator and exclude background",()=>{
  const text="Critical ratio CR := C u C u + C o. Unit costs C u = r − c and C o = c − s. Extra inventory.";
  const html=sourcePage([{locator:"Page 1",text}],{question:"Calculate critical ratio."},s=>s);
  assert.match(html,/CR = Cᵤ \/ \(Cᵤ \+ Cₒ\)<\/mark>/);
  assert.equal(html.match(/<mark/g).length,3);
});
test("visual labels and time are highlighted without markdown or unrelated controls",()=>{
  const text="**Clock:** **07:16**. Fields: “Product name” and “One Long description (*)”. Save note.";
  const html=sourcePage([{locator:"Slide 9 · AI visual description",text}],{answer:"07:16 with “Product name” and “One Long description (*)”."},s=>s);
  assert.doesNotMatch(html,/\*\*/);
  assert.match(html,/<mark>Product name<\/mark>/);
  assert.equal(html.match(/<mark/g).length,3);
});
test("Word reflows with safe text and a retained image",()=>{
  const html=sourcePage([{locator:"Document",text:"Title: Link: Username: <img>",clips:[{label:"Formatted excerpt",alt:"Document",data:"YQ=="}]}],{},s=>s.replaceAll("<","&lt;"));
  assert.match(html,/word-preview/);assert.match(html,/Title:<\/p><p>Link:/);
  assert.match(html,/View saved image/);assert.doesNotMatch(html,/<img>/);
});
test("formula evidence takes priority even on a bullet page",()=>{
 const text="• Demand Q = μ + z · σ • Expected leftover inventory is the average leftover inventory.";
 const html=sourcePage([{locator:"Page 2",text}],{question:"Calculate the optimal order",answer:text},s=>s);
 assert.deepEqual([...html.matchAll(/<mark[^>]*>(.*?)<\/mark>/g)].map(m=>m[1]),["Q = μ + z · σ"]);
});
test("slide highlights separate the audience from adjacent presenter credentials",()=>{
 const bio="Alex Brown Professor of Management Business School";
 const target="leaders ready to transform GenAI disruption into strategic advantage";
 const text=bio+" A hands-on workshop for "+target+".";
 const slide={locator:"Slide 1",text,supportQuote:text};
 for(const answer of ["It is intended for "+target+".","It targets leaders who see opportunity in GenAI disruption."]){
   const msg={question:"Who is the intended audience?",answer};
   const html=sourcePage([slide],msg,s=>s);
   assert.ok(html.includes(bio));
   assert.ok(!html.includes("<mark>"+bio));
   assert.ok(html.includes(target+"</mark>"));
   assert.ok(!excerpts([slide],msg,1)[0].text.includes(bio));
 }
});
test("formula chips and full reader mark equations as unbroken units",()=>{
 const text="Critical ratio CR := C u C u + C o. C o = c − s.";
 const source={text,locator:"Page 1"}, msg={question:"Calculate critical ratio."};
 assert.equal(excerpts([source],msg,1)[0].equation,true);
 const html=sourcePage([source],msg,s=>s);
 assert.equal(html.match(/class="source-equation"/g).length,2);
});
