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

async function compressShot(file) {
  if (!["image/png","image/jpeg"].includes(file.type) || file.size>15*1024*1024)
    throw Error("Choose a PNG or JPG up to 15 MB.");
  const bitmap=await createImageBitmap(file).catch(()=>null);
  if (!bitmap) throw Error("Couldn’t read this image. Try another PNG or JPG.");
  try {
    const canvas=document.createElement("canvas");
    const ctx=canvas.getContext("2d");
    for (const limit of [2048,1600,1280,960,720]) {
      const scale=Math.min(1,limit/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));
      canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      ctx.fillStyle="#fff";
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const data=canvas.toDataURL("image/jpeg",.86).split(",")[1];
      if (data && data.length<=800000) return data;
    }
    throw Error("Crop this screenshot and try again.");
  } finally { bitmap.close(); }
}

function screenshotPicker(form) {
  const files=form.elements.shots, drop=form.querySelector(".shot-drop");
  const list=form.querySelector(".shot-list"), note=form.querySelector(".shot-note");
  const send=form.querySelector("[type=submit]");
  const images=[];
  function draw() {
    list.innerHTML=images.map((data,i)=>`<div><img src="data:image/jpeg;base64,${data}" alt="Screenshot ${i+1}">
      <button type="button" aria-label="Remove screenshot ${i+1}">Remove</button></div>`).join("");
    list.querySelectorAll("button").forEach((button,i)=>button.onclick=()=>{
      images.splice(i,1);
      draw();
      drop.focus();
    });
    drop.disabled=images.length===5;
    note.textContent=images.length ? images.length+" of 5 screenshots added" : "";
  }
  async function add(selected) {
    if (send.disabled || !selected.length) return;
    if (selected.length+images.length>5) {
      note.textContent="You can add up to five screenshots. No new files were added.";
      return;
    }
    send.disabled=drop.disabled=true;
    note.textContent="Preparing screenshots…";
    list.inert=true;
    const errors=[];
    for (const file of selected) {
      try { images.push(await compressShot(file)); }
      catch (error) { errors.push(file.name+" — "+error.message); }
    }
    draw();
    if (errors.length) note.textContent=errors.join(" ");
    list.inert=send.disabled=false;
  }
  drop.onclick=()=>files.click();
  files.onchange=()=>{ add([...files.files]); files.value=""; };
  drop.ondragover=e=>{ e.preventDefault(); drop.classList.add("dragging"); };
  drop.ondragleave=()=>drop.classList.remove("dragging");
  drop.ondrop=e=>{
    e.preventDefault();
    drop.classList.remove("dragging");
    add([...e.dataTransfer.files]);
  };
  return images;
}

function extras(report) {
  const n=report.screenshotCount;
  return (report.reporterName ? `<p>Submitted as <strong>${esc(report.reporterName)}</strong></p>` : "") +
    (n ? `<div class="report-shots"><button type="button">View ${n} screenshot${n===1?"":"s"}</button></div>` : "");
}
function bindShots(root,load,run) {
  const button=root.querySelector(".report-shots button");
  if (!button) return;
  button.onclick=()=>run(async()=>{
    const images=await load();
    const gallery=document.createElement("div");
    images.forEach((data,i)=>{
      const img=new Image();
      img.src="data:image/jpeg;base64,"+data;
      img.alt="Screenshot "+(i+1);
      const zoom=document.createElement("button");
      zoom.type="button";
      zoom.className="shot-zoom";
      zoom.setAttribute("aria-label","Enlarge screenshot "+(i+1));
      zoom.append(img);
      zoom.onclick=()=>{
        const dialog=document.createElement("dialog");
        dialog.className="shot-dialog";
        dialog.setAttribute("aria-label",img.alt);
        dialog.innerHTML='<button type="button">Close</button><div></div>';
        dialog.querySelector("div").append(img.cloneNode());
        dialog.querySelector("button").onclick=()=>dialog.close();
        dialog.onclose=()=>dialog.remove();
        gallery.append(dialog);
        dialog.showModal();
      };
      gallery.append(zoom);
    });
    button.after(gallery);
    const toggle=()=>{
      button.textContent=gallery.hidden ? "Show screenshots" : "Hide screenshots";
      button.setAttribute("aria-expanded",String(!gallery.hidden));
    };
    toggle();
    button.onclick=()=>{ gallery.hidden=!gallery.hidden; toggle(); };
  },button);
}

export function reportPage({m,preview,record,email,name,loadShots,back,submit,shell,run}) {
  const course = preview ? m.draft : m.published;
  const report = record.report;
  const receipt = report ? `<section class="report-box" aria-live="polite">
    <div class="report-line">${status(report)} <small>Reference #${esc(report.reference)}</small></div>
    <h2>${esc(report.title)}</h2><p class="report-text">${esc(report.body)}</p>${extras(report)}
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
      <div class="shot-heading"><strong>Screenshots</strong> <span>Optional · Up to 5 images</span></div>
      <input hidden type="file" name="shots" multiple accept="image/png,image/jpeg">
      <button type="button" class="shot-drop">
        <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="2" y="3" width="20" height="18" rx="3"/><circle cx="8" cy="9" r="2"/><path d="m3 18 5-5 3 3 5-6 6 7"/></svg>
        <strong>Add screenshots</strong>
        <small>Drop PNG or JPG files here or click to browse · 15 MB each</small>
      </button>
      <div class="shot-list"></div>
      <small class="shot-note" role="status"></small>
      <small>Images are compressed in your browser. Hide any sensitive details first.</small>
      <div class="report-fields">
        <label>Your name <span>Optional</span><input name="reporterName" autocomplete="name" maxlength="100" value="${esc(name)}"></label>
        <label>Your email <span>Signed in</span><input type="email" readonly value="${esc(email)}"></label>
      </div>
      <label class="report-opt"><input name="contact" type="checkbox"><span>Email me when this is resolved or a decision is made.<small>Your sign-in email is included in this report only if you tick this box.</small></span></label>
      <div class="actions"><button type="submit" class="primary">Submit report</button><a class="button" href="${back}">Cancel</a></div>
    </form>`}
    <aside><div class="report-box"><div class="report-kicker">Linked answer</div>
      <p dir="auto">${esc(record.question)}</p>${context(record)}</div>
      <h3>Who sees this?</h3><p>Your module’s instructors and platform administrators can review your report, any screenshots and the linked exchange. It stays private and follows your module’s retention settings.</p>
      <p>Reports go to people for review. They do not change your rating or teach the tutor a new answer.</p></aside>
    </div></section>`,m);
  window.scrollTo(0,0);
  document.querySelector(".report-page h1").focus({preventScroll:true});
  if (report) return bindShots(document.querySelector(".report-page"),loadShots,run);
  const form=document.querySelector("#report-form");
  const screenshots=screenshotPicker(form);
  const {body,title,category,contact,reporterName}=form.elements;
  body.oninput=()=>{
    body.setCustomValidity(body.value.trim() ? "" : "Please describe the issue.");
    document.querySelector("#report-count").textContent=body.value.length+" / 2,500";
  };
  form.onsubmit=e=>{
    e.preventDefault();
    if (form.querySelector("[type=submit]").disabled || !title.value.trim() || !body.value.trim()) return;
    run(()=>submit({title:title.value.trim(),body:body.value.trim(),category:category.value,contact:contact.checked,reporterName:reporterName.value.trim(),screenshots:[...screenshots]}),e.submitter);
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
        <p class="report-text">${esc(r.body)}</p>${extras(r)}${context(entry)}
        <form data-row="${i}"><label>Status<select name="status">${options(statuses,r.status)}</select></label>
        <label>Response to the reporter<textarea name="reply" required rows="4" maxlength="1200" placeholder="Explain what you checked, what changed or why you reached this decision.">${esc(r.reply)}</textarea></label>
        <button class="primary" type="submit">Save response</button></form>
        <div class="report-mail">${mail(r)}</div></details>`).join("") || `<p class="empty">No ${view==="All"?"":view.toLowerCase()+" "}reports.</p>`;
      for(const form of list.querySelectorAll("form")){
        const row=rows[Number(form.dataset.row)];
        bindShots(form.parentElement,()=>api("reportScreenshots",{module:m.id,conversation:row.conversation,request:row.request,review:true}),run);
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
