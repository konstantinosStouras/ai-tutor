import { prose, escapeText as esc } from "./prose.js?v=20261219f1";

const topics = {answer:"Answer quality",source:"Sources & citations",technical:"Website problem",
  access:"Accessibility",suggestion:"Suggestion",other:"Something else"};
const statuses = {open:"Open",reviewing:"In review",fixed:"Fixed",decided:"Decision made"};
const finished = r => ["fixed","decided"].includes(r.status);
const date = t => new Date(t).toLocaleString("en-GB",{dateStyle:"medium",timeStyle:"short"});
const options = (values,current) => Object.entries(values).map(([v,label])=>
  `<option value="${v}" ${v===current?"selected":""}>${label}</option>`).join("");
const status = r => `<span class="report-status ${finished(r)?"closed":""}">${statuses[r.status]}</span>`;
function context(record) {
  const sources=[...new Set((record.sources||[]).map(s=>[s.filename,s.locator].filter(Boolean).join(" · ")))];
  return `<details class="report-context"><summary>Question and tutor answer</summary>
    <p dir="auto"><strong>${esc(record.question)}</strong></p>${prose(record.answer || record.error?.message)}
    ${sources.map(s=>`<small>${esc(s)}</small>`).join("")}</details>`;
}

export function reportPage({m,preview,record,email,back,submit,shell,run}) {
  const course = preview ? m.draft : m.published;
  const report = record.report;
  const receipt = report ? `<section class="report-box" aria-live="polite">
    <div class="report-line">${status(report)} <small>Reference #${esc(report.reference)}</small></div>
    <h2>${esc(report.title)}</h2><p class="report-text">${esc(report.body)}</p>
    <small>${topics[report.category]} · Submitted ${date(report.created)}</small>
    ${report.reply ? `<div class="report-response"><strong>Response · ${date(report.updated)}</strong><p class="report-text">${esc(report.reply)}</p></div>` :
      "<p>You can check for updates by selecting <strong>View report</strong> under this answer.</p>"}
    ${report.contact ? `<p>You've requested a reply at <strong>${esc(report.contact)}</strong>.</p>` : ""}
    <a class="button primary" href="${back}">Back to conversation</a></section>` : "";
  shell(`<section class="report-page">
    <a class="report-back" href="${back}">← Back to conversation</a>
    <div class="report-kicker">${esc(course.code)} · ${preview?"Instructor preview":"Module Tutor"}</div>
    <h1 tabindex="-1">${report ? "Your report" : "Report an issue"}</h1>
    <p class="muted">${report ? esc(course.title) : "Tell us what went wrong or how the tutor could work better for you."}</p>
    <div class="report-grid">${receipt || `<form id="report-form" class="report-box">
      <label>What is this about?<select name="category" required>
        <option value="">Choose a topic</option>${options(topics)}</select></label>
      <label>Summary<input name="title" maxlength="120" required pattern=".*\\S.*" placeholder="Give the issue a short title"></label>
      <label>Details<textarea name="body" maxlength="2500" required rows="6" placeholder="What happened? What did you expect instead? For a citation issue, include the page or slide if you know it."></textarea></label>
      <div class="report-line"><small>Leave out sensitive information.</small><small id="report-count">0 / 2,500</small></div>
      <label class="report-opt"><input name="contact" type="checkbox"><span>Email me when this is resolved or a decision is made.<small>${esc(email)}</small></span></label>
      <div class="actions"><button type="submit" class="primary">Submit report</button><a class="button" href="${back}">Cancel</a></div>
    </form>`}
    <aside><div class="report-box"><div class="report-kicker">Linked answer</div>
      <p dir="auto">${esc(record.question)}</p>${context(record)}</div>
      <h3>Who sees this?</h3><p>Your module’s instructors and platform administrators can review your report and the linked exchange. It stays private and follows your module’s retention settings.</p>
      <p>Reports go to people for review. They do not change your rating or teach the tutor a new answer.</p></aside>
    </div></section>`,m);
  window.scrollTo(0,0);
  document.querySelector(".report-page h1").focus({preventScroll:true});
  if (report) return;
  const form=document.querySelector("#report-form");
  const {body,title,category,contact}=form.elements;
  body.oninput=()=>{
    body.setCustomValidity(body.value.trim() ? "" : "Please describe the issue.");
    document.querySelector("#report-count").textContent=body.value.length+" / 2,500";
  };
  form.onsubmit=e=>{
    e.preventDefault();
    if (!title.value.trim() || !body.value.trim()) return;
    run(()=>submit({title:title.value.trim(),body:body.value.trim(),category:category.value,contact:contact.checked}),e.submitter);
  };
}

function mail(report) {
  if (!report.contact) return "<small>The reporter chose in-app updates only.</small>";
  if (!report.reply || !finished(report)) return "<small>Email requested. Save a fix or decision to prepare a reply.</small>";
  const to=encodeURIComponent(report.contact).replace("%40","@");
  const subject=encodeURIComponent("Module Tutor · Report #"+report.reference+" · "+statuses[report.status]);
  const body=encodeURIComponent("Thank you for your feedback.\n\n"+report.reply+"\n\nModule Tutor · #"+report.reference);
  return `<section class="report-response"><strong>Reply by email</strong><small>${esc(report.contact)}</small>
    <p>Review and send the saved response in your email app. No chat transcript is included.</p>
    <a class="button primary" href="mailto:${to}?subject=${subject}&amp;body=${body}">Open email draft</a>
    <a class="button" href="https://mail.google.com/mail/?view=cm&amp;fs=1&amp;to=${to}&amp;su=${subject}&amp;body=${body}" target="_blank" rel="noopener noreferrer">Open Gmail draft ↗</a></section>`;
}
export async function inbox(m,{api,run,notify}) {
  const reports = await api("reportInbox",{module:m.id});
  const html=`<section class="report-inbox"><div class="report-line"><h2>Feedback inbox</h2>
    <div id="report-filters" role="group" aria-label="Filter reports"></div></div>
    <p class="muted">Review issues from students and instructor previews. A saved response is visible to the reporter in the conversation.</p>
    <div id="report-list"></div></section>`;
  function bind(){
    const filters=document.querySelector("#report-filters"), list=document.querySelector("#report-list");
    const views={Open:r=>!finished(r),Closed:finished,All:()=>true};
    function draw(view,selected){
      filters.innerHTML=Object.entries(views).map(([v,f])=>
        `<button type="button" aria-pressed="${v===view}" data-view="${v}">${v} · ${reports.filter(x=>f(x.report)).length}</button>`).join("");
      const rows=reports.filter(x=>views[view](x.report));
      list.innerHTML=rows.map(({report:r,preview,...entry},i)=>`<details class="report-box" ${r.reference===selected?"open":""}>
        <summary><span><small>#${esc(r.reference)} · ${preview?"Preview":"Student"} · ${topics[r.category]} · ${date(r.created)}</small>
        <strong>${esc(r.title)}</strong></span>${status(r)}</summary>
        <p class="report-text">${esc(r.body)}</p>${context(entry)}
        <form data-row="${i}"><label>Status<select name="status">${options(statuses,r.status)}</select></label>
        <label>Response to the reporter<textarea name="reply" required rows="4" maxlength="1200" placeholder="Explain what you checked, what changed or why you reached this decision.">${esc(r.reply)}</textarea></label>
        <button class="primary" type="submit">Save response</button></form>
        <div class="report-mail">${mail(r)}</div></details>`).join("") || `<p class="empty">No ${view==="All"?"":view.toLowerCase()+" "}reports.</p>`;
      for(const form of list.querySelectorAll("form")){
        const row=rows[Number(form.dataset.row)];
        form.oninput=()=>{form.nextElementSibling.textContent="Save your changes to update the reply."};
        form.onsubmit=e=>{
          e.preventDefault();
          run(async()=>{
            const saved=await api("respondIssue",{module:m.id,conversation:row.conversation,
              request:row.request,revision:row.report.revision,status:form.elements.status.value,
              reply:form.elements.reply.value.trim()});
            if(!list.isConnected)return;
            row.report=saved;
            draw(view==="All"?view:finished(saved)?"Closed":"Open",saved.reference);
            list.querySelector("details[open] .report-mail")?.scrollIntoView({block:"nearest"});
            notify("Response saved in the conversation.");
          },e.submitter);
        };
      }
    }
    filters.onclick=e=>{if(e.target.dataset.view)draw(e.target.dataset.view)};
    draw(reports.some(x=>!finished(x.report))?"Open":"All");
  }
  return {html,bind};
}
