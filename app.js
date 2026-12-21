import { dailyChart } from "./daily-chart.js?v=1";
import { appearance, exportChat } from "./appearance.js?v=1";
import { prose } from "./prose.js?v=20261219f1";
import { reportPage, inbox } from "./reports.js?v=20261220shots1";
import { groups, place, excerpts, sourcePage } from "./reader.js?v=20261221focus4";
import { workflow, studio, publication, capacity, reminder } from "./studio.js?v=20261219f1";
import { folderFields, bindFolders, sharedFolderFields, bindSharedFolder } from "./folders.js?v=folderfix1";
const $ = (s) => document.querySelector(s);
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const state = {
  user: null,
  modules: [],
  connections: [],
  catalog: {},
  conversations: [],
  topics: [],
  expanded: new Map(),
  messages: [],
  conversation: crypto.randomUUID(),
  pending: null,
};
let auth, authSDK, call;
let authEpoch = 0;
const tutorRoot = "/ai-tutor/";
if (location.hash === "#/") history.replaceState(null, "", tutorRoot);
const studentPath = slug => tutorRoot + encodeURIComponent(slug);
const studentHref = m => m.slug ? studentPath(m.slug) : `#/t/${m.id}`;
const incomingStudent = new URLSearchParams(location.search).get("student");
if (location.pathname === tutorRoot && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(incomingStudent || ""))
  history.replaceState(null, "", studentPath(incomingStudent.toLowerCase()) + location.hash);
function notify(message) {
  $("#notice").textContent = message;
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => ($("#notice").textContent = ""), 10000);
}
async function api(action, data = {}) {
  if (!call) throw Error("Firebase is not configured yet.");
  const epoch = authEpoch;
  const response = await call({ action, data });
  if (epoch !== authEpoch)
    throw Error("The signed-in account changed. Please try again.");
  return response.data;
}
function login(error = "") {
  $("#app").innerHTML =
    `<main class="login"><section class="login-card"><div class="crest" aria-hidden="true">♧</div><h1>Your module. Your tutor.</h1><p>Stouras Module Tutor answers questions with citations from your course. Instructors can import materials from Google Drive and test answers before publication.</p>${location.pathname !== tutorRoot ? '<p>Joining a UCD class? Use your student Google account (@ucdconnect.ie). Signing in may add you to the class roster.</p>' : ""}<button id="google-login" ${auth ? "" : "disabled"}><span class="google" aria-hidden="true">G</span>Continue with Google</button>${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}<p><a href="./about.html">How it works</a> · <a href="./privacy.html">Privacy policy</a></p></section></main>`;
  $("#google-login").onclick = () =>
    run(async () =>
      authSDK.signInWithPopup(auth, new authSDK.GoogleAuthProvider()),
    );
}
async function run(fn, button) {
  if (button) button.disabled = true;
  try {
    await fn();
  } catch (e) {
    notify(e.message || "Something went wrong. Please try again.");
  } finally {
    if (button?.isConnected) {
      button.disabled = false;
      if (button.id === "submit-materials") $("#folder-list")?.onchange?.();
    }
  }
}
const studentViewKey = uid => "moduleTutor.studentView." + uid;
let studentView = false;
let managedModules = new Set();
function switchView(moduleId) {
  const key = studentViewKey(state.user.uid);
  if (studentView) localStorage.removeItem(key);
  else localStorage.setItem(key, "on");
  const route = studentView ? "admin" : "t";
  const destination = moduleId && (!studentView || managedModules.has(moduleId))
    ? tutorRoot + "#/" + route + "/" + moduleId : tutorRoot;
  history.replaceState(null, "", destination);
  // Discard pending work and cached UI from the previous view.
  location.reload();
}
window.addEventListener("storage", event => {
  if (state.user && event.key === studentViewKey(state.user.uid) &&
      (studentView || state.user.instructor)) location.reload();
});
async function refresh() {
  const s = await api("session");
  managedModules = new Set(s.modules.filter(m => m.manage).map(m => m.id));
  studentView = false;
  try {
    studentView = s.user.instructor && localStorage.getItem(studentViewKey(s.user.uid)) === "on";
  } catch { /* Storage may be disabled in a private browser. */ }
  if (studentView) {
    s.modules = s.modules.filter(m => m.published).map(({ id, slug, published, paused, instructor }) =>
      ({ id, slug, published, paused, instructor, manage: false }));
    s.user = { ...s.user, instructor: false, admin: false };
    s.connections = [];
    s.catalog = {};
  }
  Object.assign(state, s);
}
const cfg = (m) => m?.published || m?.draft || {};
const minimumHistoryWidth = 260;
let conversationWidth = 276;
let expandedWidth = conversationWidth;
function bindConversationSidebar() {
  const shell = $(".chat-shell");
  const grip = $("#conversation-divider");
  const restore = $("#restore-history");
  const shortcuts = document.createElement("div");
  shortcuts.className = "student-shortcuts";
  const account = document.createElement("button");
  account.textContent = "Account";
  account.setAttribute("aria-controls", "module-navigation");
  restore.replaceWith(shortcuts);
  shortcuts.append(restore, account);
  const desktop = matchMedia("(min-width: 1051px)");
  const panel = $("#module-navigation");
  const close = $("#collapse-history");
  const drawer = document.createElement("dialog");
  drawer.className = "conversation-drawer";
  drawer.setAttribute("aria-label", "Conversations and modules");
  shell.append(drawer);
  drawer.onclick = event => {
    if (event.target === drawer) drawer.close();
  };
  function placePanel() {
    if (desktop.matches) {
      drawer.close();
      shell.prepend(panel);
      restore.textContent = "Show conversations";
      restore.removeAttribute("aria-haspopup");
      close.textContent = "‹";
      close.title = "Collapse conversations";
      apply(conversationWidth);
    } else {
      drawer.append(panel);
      restore.textContent = "☰  Conversations";
      restore.setAttribute("aria-haspopup", "dialog");
      close.textContent = "×";
      close.title = "Close conversations";
    }
    close.setAttribute("aria-label", close.title);
  }
  const limit = () => Math.min(360, Math.floor(shell.clientWidth / 3));
  function apply(width) {
    conversationWidth = width <= 0 ? 0 : Math.max(minimumHistoryWidth, Math.min(width, limit()));
    shell.style.setProperty("--history-width", conversationWidth + "px");
    shell.classList.toggle("history-closed", conversationWidth === 0);
    grip.setAttribute("aria-valuenow", String(conversationWidth));
    grip.setAttribute("aria-valuemax", String(limit()));
  }
  function collapse() {
    expandedWidth = conversationWidth || expandedWidth;
    apply(0);
    restore.focus();
  }
  function showPanel(openAccount) {
    const profile = panel.querySelector(".account details");
    profile.open = openAccount;
    if (desktop.matches) apply(expandedWidth);
    else drawer.showModal();
    if (openAccount) profile.querySelector("summary").focus();
    else if (desktop.matches) grip.focus();
  }
  restore.onclick = () => showPanel(false);
  account.onclick = () => showPanel(true);
  close.onclick = () => desktop.matches ? collapse() : drawer.close();
  grip.onpointerdown = event => {
    if (event.button !== 0 || !event.isPrimary) return;
    if (conversationWidth) expandedWidth = conversationWidth;
    grip.setPointerCapture(event.pointerId);
    shell.classList.add("resizing");
  };
  grip.onpointermove = event => {
    if (!grip.hasPointerCapture(event.pointerId)) return;
    const width = Math.round(event.clientX - shell.getBoundingClientRect().left);
    apply(width < minimumHistoryWidth / 2 ? 0 : width);
  };
  grip.onlostpointercapture = () => {
    shell.classList.remove("resizing");
    if (!conversationWidth) restore.focus();
  };
  grip.onkeydown = event => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End", "Enter"].includes(event.key)) return;
    event.preventDefault();
    if (event.key === "Home" || event.key === "Enter" || (event.key === "ArrowLeft" && conversationWidth <= minimumHistoryWidth)) return collapse();
    apply(event.key === "End" ? limit() : conversationWidth + (event.key === "ArrowLeft" ? -20 : 20));
  };
  const sync = () => {
    if (!shell.isConnected) return;
    if (desktop.matches) apply(conversationWidth);
  };
  placePanel();
  desktop.addEventListener("change", placePanel, {signal: sidebarEvents.signal});
  window.addEventListener("resize", sync, {signal: sidebarEvents.signal});
}
let sidebarEvents = new AbortController();
const sourceTitle = s => s.filename.replace(/\.(pdf|pptx?|docx?|xlsx?|txt|md)$/i,"").replace(/_/g," ");
const sourceType = s => s.threadRecord ? "Chat" : s.studentUpload ? "Attachment" : /\.pptx?$/i.test(s.filename) ? "PowerPoint" :
  /\.pdf$/i.test(s.filename) ? "PDF" : /\.docx?$/i.test(s.filename) ? "Word" : /\.xlsx?$/i.test(s.filename) ? "Excel" : "Reading";
function citationLabel(s) {
  return esc(place(s).replace(/^Document excerpt$/, "Document").replace(/^Text excerpt$/, "Text"));
}
function quoted(x) {
  const value=x.visual ? x.text.replace(/\*\*([^*]+)\*\*/g,"$1") : x.text;
  return (x.prefix ? "… " : "") + (x.equation ? '<mark class="source-equation">' : "<mark>") + esc(value) + "</mark>" + (x.suffix ? " …" : "");
}
const quoteCount = n => n + (n===1 ? " passage" : " passages");
function sourceChips(r, reviewConversation) {
  const sources = groups(r.sources);
  if (!sources.length) return "";
  return '<div class="citation-row">' + sources.map((group,i) => {
    const s=group[0], ids=esc(JSON.stringify(group.map(x=>x.id)));
    const attrs = reviewConversation
      ? `data-review-source="${ids}" data-conversation="${esc(reviewConversation)}" aria-haspopup="dialog"`
      : `data-source="${ids}"`;
    const label=esc(sourceTitle(s));
    return `<button type="button" class="source-chip" ${attrs} data-request="${esc(r.id)}" title="${esc(s.filename)}"><span class="source-num">${i+1}</span><span class="citation-name">${label}</span><span class="citation-page">${citationLabel(s)}</span></button>`;
  }).join("") + "</div>";
}
function answerSources(answer) {
  if (!answer?.sources?.length) return "";
  const sources=groups(answer.sources);
  return `<aside class="sources" aria-label="Sources for this answer"><h2>Sources <span>${sources.length}</span><button type="button" class="pin-source" aria-label="Pin sources" title="Keep sources open for follow-up questions" aria-pressed="${pinnedSource===answer.id}">${menuIcon("pin")}</button><button type="button" class="close-sources" aria-label="Close sources" title="Close sources">×</button></h2>${sources.map((group,i)=>{
    const s=group[0], best=excerpts(group,answer,1)[0];
    return `<button class="source-card" data-source="${esc(JSON.stringify(group.map(x=>x.id)))}" data-request="${esc(answer.id)}" aria-haspopup="dialog">
      <span class="source-meta"><span class="source-num">${i+1}</span>${sourceType(s)}<span aria-hidden="true">·</span>${citationLabel(s)}</span>
      <strong>${esc(sourceTitle(s))}</strong>
      ${best ? `<span class="extract" dir="auto">${best.visual ? '<small>AI visual description</small>' : ""}${quoted(best)}</span>` : ""}
      <span class="open-reader">Read ${quoteCount(group.length)} <span aria-hidden="true">↗</span></span></button>`;
  }).join("")}</aside>`;
}
function shell(content, selected = null, student = false) {
  if ($("#source").open) $("#source").close();
  sidebarEvents.abort();
  sidebarEvents = new AbortController();
  const visible = student
    ? state.modules.filter((m) => m.published)
    : state.modules;
  $("#app").innerHTML =
    `<div class="shell${student ? " chat-shell" : ""}"><aside class="sidebar" id="module-navigation">${student ? '<button id="collapse-history" class="history-control" aria-label="Collapse conversations" title="Collapse conversations">‹</button>' : ""}<a href="/ai-tutor/" data-dashboard class="brand">${student ? menuIcon("book") : ""}Module Tutor</a>${visible.length ? `<label class="hidden" for="module-switch">Module</label><select id="module-switch"><option value="">Choose a module</option>${visible.map((m) => `<option value="${esc(m.id)}" ${m.id === selected?.id ? "selected" : ""}>${esc(cfg(m).title)}</option>`).join("")}</select>` : ""}${student ? '<button class="gold" id="new-conversation">＋ New conversation</button>' : ""}<nav><a href="/ai-tutor/" data-dashboard>Dashboard</a>${state.user.instructor ? ' · <a href="#/create">Create tutor</a>' : ""}</nav>${student ? `<div class="history">${historyMarkup()}</div>` : ""}<div class="account"><div><strong>${esc(state.user.name)}</strong><br>${state.user.instructor ? "Instructor account" : "Student account"}</div>${studentView ? '<button id="exit-student">Return to instructor view</button>' : state.user.instructor ? '<button id="view-student">View as Student</button>' : ""}<button id="signout">Sign out</button></div></aside>${student ? '<div id="conversation-divider" role="separator" tabindex="0" aria-label="Conversation sidebar width" aria-orientation="vertical" aria-controls="module-navigation" aria-valuemin="0"></div>' : ""}<main class="main">${student ? '<button id="restore-history" class="history-control" aria-controls="module-navigation">Show conversations</button>' : ""}${content}</main></div>`;
  if (student) {
    appearance($(".chat-shell"), state.user.uid, menuIcon, "#/privacy/"+selected.id+(state.preview?"/preview":""));
    bindConversationSidebar();
  }
  if ($("#view-student")) $("#view-student").onclick = () => switchView(selected?.published ? selected.id : null);
  if ($("#exit-student")) $("#exit-student").onclick = () => switchView(selected?.id);
  $("#signout").onclick = () => run(async () => {
    await authSDK.signOut(auth);
  });
  const select = $("#module-switch");
  if (select)
    select.onchange = () => {
      if (!select.value) return;
      const target = visible.find(m => m.id === select.value);
      if (student || !target.manage) openStudent(target);
      else location.hash = `/admin/${select.value}`;
    };
}
function bindActions(root = document) {
  root
    .querySelectorAll("[data-action]")
    .forEach(
      (b) => (b.onclick = () => run(() => actions[b.dataset.action](b), b)),
    );
}
document.addEventListener("click", event => {
  if (!event.target.closest("a[data-dashboard]") || event.defaultPrevented ||
      event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button) return;
  event.preventDefault();
  if (location.pathname !== tutorRoot || location.hash) history.pushState(null, "", tutorRoot);
  run(render);
});

function confirmDeletion(m) {
  const c = cfg(m);
  const dialog = document.createElement("dialog");
  dialog.className = "delete-dialog";
  dialog.setAttribute("aria-labelledby", "delete-title");
  dialog.innerHTML = `<form class="form">
    <h2 id="delete-title">Delete ${esc(c.title)}?</h2>
    <p>Students will lose access immediately. This permanently deletes the tutor, its imported materials, enrolments and conversations. Original files and provider connections are kept.</p>
    <label>Type <strong>${esc(c.code)}</strong> to confirm
      <input autocomplete="off" required autofocus>
    </label>
    <div class="actions"><button type="button">Cancel</button>
      <button class="delete-tutor" disabled>Delete permanently</button></div>
  </form>`;
  const input = dialog.querySelector("input");
  const [cancel, submit] = dialog.querySelectorAll("button");
  input.oninput = () => { submit.disabled = input.value.trim() !== c.code; };
  cancel.onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  dialog.querySelector("form").onsubmit = event => {
    event.preventDefault();
    if (submit.disabled || input.value.trim() !== c.code) return;
    dialog.close();
    const epoch = authEpoch;
    run(async () => {
      await api("deleteTutor", { module: m.id, code: c.code });
      if (epoch !== authEpoch) return;
      state.modules = state.modules.filter(item => item.id !== m.id);
      await render();
      notify(c.title + " deleted.");
    }, document.querySelector('[data-delete-tutor="' + m.id + '"]'));
  };
  $("#app").append(dialog);
  dialog.showModal();
}
const utcDay = (time=Date.now()) => new Date(time).toISOString().slice(0,10);
function showDailyParticipants(m, signal, selectedDay = null, endDay = selectedDay) {
  const range = selectedDay !== endDay;
  const size = m.classSize || m.studentCount;
  const period = range ? {endDay} : {};
  const historical = selectedDay && selectedDay !== utcDay();
  const formatDay = day => new Date(day+"T00:00:00Z").toLocaleDateString("en-GB",
    {day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
  const dayLabel = historical ? formatDay(selectedDay)+(range ? " – "+formatDay(endDay) : "")+" UTC" : "today";
  const dialog = document.createElement("dialog");
  dialog.className = "participant-dialog";
  dialog.setAttribute("aria-labelledby","participants-heading");
  dialog.innerHTML = `<form method="dialog"><button aria-label="Close participation list">×</button></form>
    <h2 id="participants-heading">Student participation ${historical ? "· " : ""}${esc(dayLabel)}</h2>
    <p class="muted"></p><p role="status">Loading participation…</p>
    <div class="zero-activity" hidden>
      <p>Access covers all recorded visits to this tutor. Question counts cover the selected dates.</p>
      <div class="access-groups"></div>
      <small></small>
    </div>
    <button class="primary export-activity" type="button" hidden>Export to Excel</button>
    <small class="export-progress" aria-live="polite"></small>
    <table hidden><thead><tr><th scope="col">Student</th><th scope="col">Questions</th></tr></thead><tbody></tbody></table>
    <small></small>`;
  dialog.querySelector(".muted").textContent = cfg(m).title;
  const status = dialog.querySelector('[role="status"]');
  const table = dialog.querySelector("table");
  const body = table.querySelector("tbody");
  const note = dialog.querySelector(":scope > small:last-child");
  const zero = dialog.querySelector(".zero-activity");
  function showAccessTimes(parent,student) {
    if (student.activity === "noAccess") return;
    const time = stamp => Number.isFinite(stamp)
      ? new Date(stamp).toISOString().slice(0,19).replace("T"," ")+" UTC" : "Not recorded";
    const first = document.createElement("small"), last = document.createElement("small");
    first.textContent = "First access · "+time(student.firstAccessAt);
    last.textContent = "Last access · "+time(student.lastAccessAt);
    parent.append(first,last);
  }
  let timer;
  const review = document.createElement("section");
  review.hidden = true;
  review.innerHTML = `<button type="button" class="participants-back">← Back to students</button>
    <h3 tabindex="-1"></h3><div class="daily-turns"></div>`;
  table.before(review);
  const title = review.querySelector("h3");
  const turns = review.querySelector(".daily-turns");
  let generation = 0;
  const exportButton = dialog.querySelector(".export-activity");
  const progress = dialog.querySelector(".export-progress");
  async function download(students,day) {
    clearTimeout(timer);
    const current = ++generation;
    const valid = () => current === generation && dialog.open && !signal.aborted;
    exportButton.disabled = true;
    table.inert = true;
    progress.textContent = "Preparing Excel file…";
    const end = range ? endDay : day;
    const rows = [];
    try {
      const {activityWorkbook} = await import("./activity-excel.js?v=3");
      for (let i=0;i<students.length;i+=3) {
        if (!valid()) return;
        const batch = await Promise.all(students.slice(i,i+3).map(async student=>{
          const {name,activity,firstAccessAt,lastAccessAt} = student;
          const entry = {name,activity,firstAccessAt,lastAccessAt};
          if (student.questions === 0) return {...entry,exchanges:[]};
          const data = await api("dailyStudentExchanges",{module:m.id,participant:student.participant,day,...period});
          if (data.day !== day || (data.endDay ?? data.day) !== end || data.exchanges.length !== student.questions) {
            throw Error("changed");
          }
          return {...entry,exchanges:data.exchanges};
        }));
        rows.push(...batch);
        progress.textContent = `Preparing Excel file · ${rows.length} of ${students.length} students`;
      }
      if (!valid()) return;
      const bytes = await activityWorkbook(cfg(m).title,day,end,rows);
      if (!valid()) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([bytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
      link.download = "Student-activity-"+day+(range ? "-to-"+end : "")+".xlsx";
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),60000);
      progress.textContent = "Download started. Keep this file private.";
    } catch (error) {
      if (valid()) progress.textContent = error.message === "changed"
        ? "Participation changed. Reopen the report to export the latest results."
        : "Could not export all questions. Please try again.";
    } finally {
      if (valid()) {
        table.inert = false;
        exportButton.disabled = false;
        if (!historical) timer = setTimeout(load,60000);
      }
    }
  }
  function showList(trigger) {
    ++generation;
    clearTimeout(timer);
    review.hidden = true;
    dialog.classList.remove("reviewing-student");
    turns.replaceChildren();
    title.textContent = "";
    table.hidden = false;
    note.hidden = false;
    status.hidden = false;
    trigger.focus();
    load();
  }
  async function showExchanges(student, trigger, day) {
    const current = ++generation;
    clearTimeout(timer);
    review.querySelector("button").onclick = () => showList(trigger);
    zero.hidden = true;
    exportButton.hidden = true;
    progress.textContent = "";
    table.hidden = note.hidden = status.hidden = true;
    review.hidden = false;
    dialog.classList.add("reviewing-student");
    title.textContent = student.name;
    turns.textContent = "Loading questions…";
    title.focus();
    dialog.scrollTop = 0;
    const valid = () => current === generation && dialog.open && !signal.aborted;
    async function read() {
      try {
        const data = await api("dailyStudentExchanges",{module:m.id,participant:student.participant,day,...period});
        if (!valid()) return;
        if (data.day !== day || (range && data.endDay !== endDay)) return showList(trigger);
        const exchanges = data.exchanges;
        const summary = document.createElement("p");
        summary.className = "muted";
        summary.textContent = exchanges.length ? `${exchanges.length} question${exchanges.length === 1 ? "" : "s"} · Oldest first · Times in UTC` : "No retained questions for this date.";
        const cards = exchanges.map((r,i)=>{
          const card = document.createElement("article");
          const pending = r.status === "pending";
          card.innerHTML = `<small>Question ${i+1} · ${esc(new Date(r.at).toLocaleString("en-GB",{timeZone:"UTC",...(range ? {day:"numeric",month:"short",year:"numeric"} : {}),hour:"2-digit",minute:"2-digit"}))}</small>
            <h4 dir="auto">${esc(r.question)}</h4>
            ${r.studentRemoved ? '<p class="muted">Removed or superseded in the student’s chat.</p>' : ""}
            <strong>Tutor answer</strong>
            <div dir="auto">${r.answer ? prose(r.answer) : pending ? "The tutor is preparing an answer." : "No answer was delivered."}</div>
            ${r.example ? "<strong>Practice example</strong>"+prose(r.example) : ""}`;
          return card;
        });
        turns.replaceChildren(summary,...cards);
        if (!historical) timer = setTimeout(read,exchanges.some(r=>r.status==="pending") ? 10000 : 60000);
      } catch {
        if (valid()) turns.textContent = "These questions are unavailable. Go back to refresh the student list.";
      }
    }
    await read();
  }
  function dispose() {
    clearTimeout(timer);
    signal.removeEventListener("abort",dispose);
    dialog.remove();
  }
  signal.addEventListener("abort",dispose,{once:true});
  dialog.addEventListener("close",dispose,{once:true});
  document.body.append(dialog);
  dialog.showModal();
  async function load() {
    const current = ++generation;
    const focused = document.activeElement?.dataset.participant;
    let delay = 60000;
    try {
      const {students,inactive=[],total,day,endDay:returnedEnd} = await api("dailyParticipants",{module:m.id,includeRoster:true,...(historical ? {day:selectedDay,...period} : {})});
      if (historical && (day !== selectedDay || (range && returnedEnd !== endDay))) throw Error("Date mismatch");
      if (!dialog.open || signal.aborted || current !== generation) return;
      const n = students.length;
      const complete = students.reduce((sum,row)=>sum+row.questions,0) === total;
      status.textContent = !complete ? "Some earlier questions have no participation details."
        : range ? `${n}${size ? " of "+size : ""} ${!size && n === 1 ? "student" : "students"} asked at least one question · ${total.toLocaleString("en-IE")} question${total === 1 ? "" : "s"}`
        : !n ? (historical ? "No student questions are retained for this date." : "No students have asked a question today.")
        : `${n} student${n === 1 ? "" : "s"} · ${total.toLocaleString("en-IE")} question${total === 1 ? "" : "s"}`;
      body.replaceChildren();
      for (const student of students) {
        const row = body.insertRow();
        const button = document.createElement("button");
        button.type = "button";
        button.className = "student-link";
        button.textContent = student.name;
        button.dataset.participant = student.participant;
        button.onclick = () => showExchanges(student,button,day);
        const cell = row.insertCell();
        cell.append(button);
        showAccessTimes(cell,student);
        if (focused && focused === student.participant) button.focus({preventScroll:true});
        row.insertCell().textContent = student.questions.toLocaleString("en-IE");
      }
      const coverage = n + inactive.length;
      zero.hidden = !complete;
      const groups = zero.querySelector(".access-groups");
      const labels = [
        ["noAccess","No recorded tutor access"],
        ["visited","Signed in to tutor, no recorded questions"],
        ["outside","Asked questions only outside selected dates"],
        ["unknown","Access status unavailable"]
      ];
      const expanded = new Set([...groups.querySelectorAll("details[open]")].map(el=>el.dataset.group));
      groups.replaceChildren();
      for (const [key,label] of labels) {
        const members = inactive.filter(s=>(s.activity || "unknown") === key);
        if (!coverage || (!members.length && (key==="unknown" || key==="outside"))) continue;
        const section = document.createElement("details");
        section.dataset.group = key;
        section.open = expanded.has(key);
        const heading = document.createElement("summary");
        heading.style.cssText = "cursor:pointer;font-weight:600;margin:10px 0";
        heading.textContent = label+" ("+members.length+")";
        const names = document.createElement("ul");
        for (const person of members) {
          const item = document.createElement("li");
          item.textContent = person.name;
          showAccessTimes(item,person);
          names.append(item);
        }
        section.append(heading,members.length ? names : "None");
        groups.append(section);
      }
      zero.querySelector(":scope > small").textContent = size > coverage
        ? `${coverage} of ${size} students identified. Add missing names under Class list on the dashboard.`
        : "Based on the current class list, enrolments and retained activity.";
      exportButton.hidden = !coverage || !complete;
      exportButton.onclick = () => download([...students,...inactive],day);
      table.hidden = !n;
      note.textContent = historical
        ? "Only retained student exchanges are shown. Select a name to see questions and answers."
        : "Select a name to review today’s questions and answers across all chats. Resets at midnight UTC.";
      if (historical) return;
      delay = Math.min(delay,Math.max(5000,Date.parse(day+"T00:00:00Z")+86400500-Date.now()));
    } catch {
      if (!dialog.open || signal.aborted || current !== generation) return;
      table.hidden = true;
      body.replaceChildren();
      zero.hidden = true;
      exportButton.hidden = true;
      status.textContent = "Could not load student participation. Close and reopen to retry.";
      note.textContent = "";
    }
    timer = setTimeout(load,delay);
  }
  load();
}

function showModuleUsage(m, anchor, signal) {
  const box = document.createElement("section");
  box.className = "module-usage";
  box.setAttribute("aria-label", "Module questions today");
  box.innerHTML = `<strong>Questions today</strong>
    <div class="usage-counts" role="status">Checking usage…</div>
    <progress hidden aria-label="Daily module questions used"></progress>
    <dl class="usage-breakdown" aria-label="Questions by source"></dl>
    <div class="usage-previews" hidden><strong>Instructor questions outside quotas</strong>
      <div class="usage-student-view"></div><div class="usage-draft"></div></div>
    <button type="button" class="daily-participation" aria-haspopup="dialog" title="View student names and question counts" disabled></button>
    <small></small>
    <form class="review-date">
      <strong style="flex-basis:100%">Student activity (UTC)</strong>
      <label>From<input type="date" name="day" required max="${utcDay()}" value="${utcDay(Date.now()-86400000)}"></label>
      <label>To (optional)<input type="date" name="endDay" max="${utcDay()}"></label>
      <button type="submit">Review</button>
      <small style="flex-basis:100%">Both dates are included. Leave To blank to review one day.</small>
    </form>
    <details class="class-list">
      <summary style="cursor:pointer">Class list for participation reports</summary>
      <p>Active enrolments are included automatically. Add students who have never joined by uploading Excel or pasting below.</p>
      <button type="button" class="class-template">Download Excel template</button>
      <p>Enter one student per row below the headings. Leave unused rows blank.</p>
      <label>Upload class list from Excel
        <input type="file" accept=".xlsx" disabled style="width:100%;min-width:0">
      </label>
      <p>Use the first non-empty worksheet with Name and UCD email columns. Review the list before saving. Saving replaces the reporting list for all dates and does not grant access.</p>
      <label>Name and email, one student per line<textarea rows="5" disabled style="width:100%" placeholder="Student name    student@ucdconnect.ie"></textarea></label>
      <button type="button" disabled>Save class list</button>
      <small aria-live="polite"></small>
    </details>`;
  anchor.after(box);
  const reviewDate = box.querySelector(".review-date");
  const list = box.querySelector(".class-list");
  const input = list.querySelector("textarea"), save = list.querySelector("button:not(.class-template)");
  const message = list.querySelector("small");
  const upload = list.querySelector('input[type="file"]');
  const template = list.querySelector(".class-template");
  template.onclick = async () => {
    template.disabled = true;
    try {
      const {downloadClassTemplate} = await import("./class-list.js?v=2");
      await downloadClassTemplate(m.classSize);
    } catch {
      message.textContent = "Could not download the template. Please try again.";
    } finally { template.disabled = false; }
  };
  function busy(value) {
    upload.disabled = input.disabled = save.disabled = value;
  }
  upload.onchange = async () => {
    const file = upload.files[0];
    if (!file) return;
    upload.value = "";
    busy(true);
    message.textContent = "Reading workbook…";
    try {
      const {readRoster} = await import("./class-list.js?v=2");
      const {people,sheet} = await readRoster(file,m.classSize || 500);
      if (signal.aborted) return;
      input.value = people.map(p=>p.name+"\t"+p.email).join("\n");
      input.scrollTop = 0;
      message.textContent = people.length+(people.length===1 ? " student" : " students")+" from "+sheet+". Review and select Save class list to apply.";
    } catch (e) {
      message.textContent = e.message+" The list is unchanged.";
    } finally { busy(false); }
  };
  let loading = false;
  list.ontoggle = async () => {
    if (!list.open || !input.disabled || loading) return;
    loading = true;
    message.textContent = "Loading…";
    try {
      const {people} = await api("reportRoster",{module:m.id});
      input.value = people.map(p=>p.name+"\t"+p.email).join("\n");
      busy(false);
      message.textContent = people.length+(people.length===1 ? " name" : " names")+" saved";
    } catch { message.textContent = "Close and reopen the class list to retry."; }
    finally { loading = false; }
  };
  save.onclick = async () => {
    const people = [];
    for (const line of input.value.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const row = line.trim().match(/^(.+?)[\s,;]+([^\s,;]+@[^\s,;]+)$/);
      if (!row) {
        message.textContent = "Enter a name followed by a Google email on each line. Omit the header.";
        return;
      }
      people.push({name:row[1].trim(),email:row[2]});
    }
    if (!people.length && !confirm("Clear the saved reporting list? Enrolments will stay unchanged.")) return;
    busy(true);
    try {
      await api("reportRoster",{module:m.id,people});
      message.textContent = people.length+(people.length===1 ? " name" : " names")+" saved. Select Review to see the updated report.";
    } catch (e) { message.textContent = e.message || "Could not save this list."; }
    finally { busy(false); }
  };
  const picker = reviewDate.elements.day;
  const until = reviewDate.elements.endDay;
  function updateDates() {
    picker.max = until.max = utcDay();
    until.min = picker.value;
  }
  picker.oninput = picker.onfocus = until.onfocus = updateDates;
  updateDates();
  reviewDate.onsubmit = event => {
    event.preventDefault();
    updateDates();
    if (reviewDate.reportValidity()) showDailyParticipants(m,signal,picker.value,until.value || picker.value);
  };
  const counts = box.querySelector(".usage-counts");
  const bar = box.querySelector("progress");
  const detail = box.querySelector(".usage-breakdown");
  const instructorUsage = box.querySelector(".usage-previews");
  const participation = box.querySelector(".daily-participation");
  participation.onclick = () => showDailyParticipants(m,signal);
  const note = box.querySelector("small");
  const number = new Intl.NumberFormat("en-IE");
  let timer, sequence = 0;
  async function refreshUsage() {
    clearTimeout(timer);
    const turn = ++sequence;
    if (signal.aborted || document.hidden) return;
    let delay = 60000;
    try {
      const {used,limit,remaining,resetsAt,breakdown,uniqueStudents} = await api("moduleQuestionUsage",{module:m.id});
      if (signal.aborted || turn !== sequence) return;
      const label = number.format(used) + " of " + number.format(limit) + " used";
      counts.innerHTML = `<span>${label}</span><strong>${number.format(remaining)} left</strong>`;
      box.classList.toggle("near-limit", used >= limit * 0.8);
      bar.max = limit;
      bar.value = used;
      bar.setAttribute("aria-valuetext", label);
      bar.hidden = false;
      const reset = new Date(resetsAt).toLocaleTimeString(undefined, {
        hour:"2-digit", minute:"2-digit", timeZoneName:"short"
      });
      const parts = [["Students", breakdown.students]];
      instructorUsage.hidden = false;
      instructorUsage.querySelector(".usage-student-view").textContent = "View as Student: " + number.format(breakdown.instructors);
      instructorUsage.querySelector(".usage-draft").textContent = "Draft previews: " + number.format(breakdown.previews);
      if (breakdown.unclassified) parts.push(["Unclassified", breakdown.unclassified]);
      detail.replaceChildren(...parts.map(([name,value]) => {
        const row = document.createElement("div");
        const label = document.createElement("dt");
        const count = document.createElement("dd");
        label.textContent = name;
        count.textContent = number.format(value);
        row.append(label,count);
        return row;
      }));
      participation.disabled = !Number.isInteger(uniqueStudents);
      if (Number.isInteger(uniqueStudents)) {
        const size = m.classSize || m.studentCount;
        const total = size ? " of " + number.format(size) : "";
        const noun = (size || uniqueStudents) === 1 ? "student" : "students";
        participation.textContent = number.format(uniqueStudents) + total + " " + noun + " asked a question today";
      } else {
        participation.textContent = "Student participation unavailable today";
      }
      note.textContent = "Resets at " + reset;
      delay = Math.min(delay, Math.max(5000, resetsAt - Date.now() + 500));
    } catch {
      if (signal.aborted || turn !== sequence) return;
      instructorUsage.hidden = true;
      counts.textContent = "Usage temporarily unavailable";
      bar.hidden = true;
      detail.replaceChildren();
      participation.disabled = true;
      participation.textContent = "";
      note.textContent = "Retrying in one minute";
    }
    timer = setTimeout(refreshUsage, delay);
  }
  signal.addEventListener("abort",()=>clearTimeout(timer),{once:true});
  document.addEventListener("visibilitychange",refreshUsage,{signal});
  window.addEventListener("focus",refreshUsage,{signal});
  refreshUsage();
}

function dashboard() {
  state.expanded.clear();
  shell(
    `<header class="topline"><div><p class="muted">YOUR TEACHING & LEARNING SPACE</p><h1>${state.user.instructor ? "Your module tutors" : "Your modules"}</h1><p class="muted">${state.user.instructor ? "Build, test and improve a tutor grounded in your teaching materials." : "A little support for your next step in learning."}</p></div>${state.user.instructor ? '<a class="button primary" href="#/create">＋ Create tutor</a>' : ""}</header><div class="cards">${
      state.modules
        .map((m) => {
          const c = cfg(m);
          return `<article class="card"><span class="pill">${esc(m.paused ? "Paused" : m.published ? "Published" : "Draft")}</span><p class="muted">${esc(c.code)}</p><h2>${esc(c.title)}</h2><p>${esc(c.name)}</p>${m.manage ? `<small>${esc(c.model || "Model not selected")} · ${m.lastActivity ? `Last activity ${new Date(m.lastActivity).toLocaleDateString("en-GB")}` : "No activity yet"}</small><div class="actions"><a class="button" href="#/admin/${m.id}">Configure</a><a class="button" href="#/preview/${m.id}">Preview</a>${m.published ? '<button data-view-student>View as Student</button>' : ""}<a class="button" href="#/admin/${m.id}/conversations">Conversations</a><a class="button" href="#/admin/${m.id}/analytics">Analytics</a></div>` : `<a class="button primary" data-student-link href="${esc(studentHref(m))}">Open tutor</a>`}</article>`;
        })
        .join("") ||
      `<div class="empty">${state.user.instructor ? "Create your first module tutor to get started." : "No modules are available yet. Ask your instructor to enroll the Google account you used to sign in."}</div>`
    }</div>${state.user.admin ? `<section class="card" style="margin-top:24px"><h2>Platform administration</h2><p>Role grants are recorded in the audit log.</p><form id="roles" class="form"><label>Google account email<input name="email" type="email" required></label><label>Role<select name="role"><option value="instructor">Instructor</option><option value="student">Student (revoke instructor role)</option><option value="admin">Platform administrator</option></select></label><button class="primary">Save role grant</button></form></section>` : ""}`,
  );
  if (state.user.instructor) $(".cards").insertAdjacentHTML("beforebegin", reminder);
  document.querySelectorAll(".cards .card").forEach((card, index) => {
    const m = state.modules[index];
    if (!m.manage) {
      card.querySelector("[data-student-link]").onclick = event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        openStudent(m);
      };
      return;
    }
    if (m.published) card.querySelector("[data-view-student]").onclick = () => switchView(m.id);
    card.querySelector(".pill").textContent =
      m.status || (m.paused ? "Paused" : m.published ? "Published" : "Draft");
    const meta = document.createElement("p");
    meta.className = "muted";
    meta.textContent = `${m.studentCount || 0} enrolled students`;
    card.insertBefore(meta, card.querySelector(".actions"));
    showModuleUsage(m, meta, sidebarEvents.signal);
    if (state.user.admin || m.owner === state.user.uid) {
      const button = document.createElement("button");
      button.className = "delete-tutor";
      button.dataset.deleteTutor = m.id;
      button.textContent = "Delete tutor";
      button.onclick = () => confirmDeletion(m);
      card.querySelector(".actions").append(button);
    }
  });
  if (state.user.admin) {
    const b = document.createElement("button");
    b.textContent = "View administrative audit";
    $("#roles").after(b);
    b.onclick = () =>
      run(async () => {
        const rows = await api("audit");
        $("#source-content").innerHTML = rows
          .map(
            (r) =>
              `<p>${esc(new Date(r.at).toLocaleString("en-GB"))} · ${esc(r.action)} · ${esc(r.actor)} · ${esc(r.target)}</p>`,
          )
          .join("");
        $("#source").showModal();
      });
  }
  if ($("#roles"))
    $("#roles").onsubmit = (e) => {
      e.preventDefault();
      run(async () => {
        await api(
          "grantInstructor",
          Object.fromEntries(new FormData(e.target)),
        );
        notify("Role grant saved and audited.");
      }, e.submitter);
    };
}
const input = (label, name, value = "", type = "text", required = false) =>
  `<label>${label}<input type="${type}" name="${name}" value="${esc(value)}" ${required ? "required" : ""} ${type === "number" ? 'min="1"' : ""}></label>`;
const area = (label, name, value = "") =>
  `<label>${label}<textarea name="${name}">${esc(value)}</textarea></label>`;
function details(c = {}) {
  return `<div class="grid2">${input("Module code", "code", c.code, "text", true)}${input("Module title", "title", c.title, "text", true)}</div>${input("Tutor name", "name", c.name, "text", true)}${area("Description", "description", c.description)}${area("Welcome message", "welcome", c.welcome || "Welcome. What would you like to learn?")}${area("Learning outcomes", "outcomes", c.outcomes)}`;
}
function create() {
  if (!state.user.instructor) throw Error("Instructor invitation required.");
  shell(
    `<h1>Create a module tutor</h1><p class="muted">Start with your module. Your progress is saved as a draft. GPT-6.2 Sol is the recommended default when available on your OpenAI connection; Astra remains available for advanced reasoning.</p><p>Add materials, build the index, test the draft and publish when ready.</p><form id="create" class="form card">${details()}<button class="primary">Save draft & add materials →</button></form>`,
  );
  $("#create").onsubmit = (e) => {
    e.preventDefault();
    run(async () => {
      const result = await api(
        "create",
        Object.fromEntries(new FormData(e.target)),
      );
      await refresh();
      location.hash = `/admin/${result.id}/materials`;
    }, e.submitter);
  };
}
const tabs = [
  ["overview", "Overview"],
  ["behavior", "Tutor behavior"],
  ["provider", "Provider & model"],
  ["access", "Student access"],
  ["conversations", "Conversations"],
  ["analytics", "Analytics"],
  ["feedback", "Feedback"],
  ["privacy", "Privacy & retention"],
];
const reviewGroups = [
  ["students", "Students", "Student questions & conversations"],
  ["instructor", "View as Student", "Instructor questions in View as Student"],
  ["draft", "Draft previews", "Instructor draft previews"],
];
async function admin(m, tab = "overview", reviewGroup, period = "") {
  if (!m.manage) throw Error("You cannot manage this module.");
  const c = m.draft;
  const sequence = renderSequence;
  let panel, review;
  if (tab === "build" || tab === "quality")
    panel = await studio(m, tab, { api, esc, run, render, notify });
  if (tab === "feedback") panel = await inbox(m, { api, run, notify });
  let content = "";
  if (tab === "overview")
    content = `<form id="draft" class="card form">${details(c)}<button class="primary">Save draft</button></form>`;
  if (tab === "behavior")
    content = `<form id="draft" class="card form">${area("Tutoring rules", "rules", c.rules)}${area("Starter questions (one per line)", "starters", c.starters.join("\n"))}<label class="check"><input type="checkbox" name="hints" ${c.hints ? "checked" : ""}> Offer hints before complete solutions</label><label class="check"><input type="checkbox" name="examples" ${c.examples ? "checked" : ""}> Allow clearly labelled, generated practice examples</label><button class="primary">Save draft</button></form>`;
  if (panel) content = panel.html;
  let initialMaterials;
  if (tab === "materials") {
    initialMaterials = await api("materials", { module: m.id });
    content = `${sharedFolderFields}<form id="upload" class="card form"><h2>Add teaching materials</h2>
      <div><label for="material-source">Source</label><select id="material-source" name="mode"><option value="files">Upload files</option><option value="local">Connect a folder on this device</option><option value="picker">Choose from Google Drive</option><option value="dropbox">Dropbox folder</option><option value="links">Dropbox or Google Drive PDF links</option></select></div>
      ${folderFields}
      <div id="file-fields"><label>Files<input name="file" type="file" multiple accept=".pdf,.docx,.pptx,.xlsx,.txt,.md" required></label><small>PDF, DOCX, PPTX, XLSX, TXT or Markdown. Excel indexes visible values only. Remove private data before upload.</small></div>
      <div id="link-fields" hidden><label>PDF sharing links<textarea name="links" rows="3" placeholder="Paste one file link per line"></textarea></label>
      <small>Use links that allow downloads without signing in. The original stays in your drive. The tutor keeps an indexed snapshot. If the PDF or its sharing settings change, remove the material here and add it again as needed.</small></div>
      <p>Up to 20 MiB, 400 pages or slides and 2,400 passages per file. Each module allows 300 materials and 32,000 passages. Stored originals share 1 GiB.</p>
      <label>Audience<select name="audience"><option value="instructors">Private, instructor only (default)</option><option value="students">Student retrieval</option></select></label>
      <label id="replacement">Replace an existing student file<select name="replaces"><option value="">Add as new</option></select></label>
      <label class="check" id="visual-option" hidden><input type="checkbox" name="visual" checked>Read visuals on every PDF page and visible PowerPoint slide. Each image goes to your configured provider and can incur a charge. Large files take longer.</label>
      <label class="check" id="keep-option"><input type="checkbox" name="keepOriginal">Keep a private copy of the original after indexing. Otherwise the tutor deletes its copy after success. Private page, slide or excerpt previews remain with searchable text, AI descriptions and citations. Your source folder is never changed.</label>
      <label class="check"><input type="checkbox" name="authorized" required> I am authorized to use these materials for this module and to send the selected text and page images to the configured providers.</label>
      <button class="primary" id="submit-materials">Upload files</button><p id="upload-progress" role="status"></p><ul id="upload-errors"></ul></form>
      <div class="actions"><a class="button primary" href="#/admin/${m.id}/build">Review & build →</a></div>
      <p>Keep this tab open while importing. Files wait for you to start the build. Replacements take effect on publication. Removing a live file withdraws it immediately.</p>
      <div id="capacity"></div>
      <p id="index-summary" role="status"></p><div class="scroll"><table><thead><tr><th>Material</th><th>Audience</th><th>Status</th><th>Actions</th></tr></thead><tbody id="material-rows"></tbody></table></div>
      <p class="muted">Convert older .ppt files to .pptx or PDF first. Speaker notes and hidden slides are excluded.</p>`;
  }
  if (tab === "provider") {
    const choices = state.connections.filter((x) => !x.revoked);
    const selected = choices.find((x) => x.id === c.connection);
    const live = state.connections.find(x => x.id === m.published?.connection);
    const liveStatus = m.published ? `<h2>Live tutor</h2><p>Current selection: <strong>${esc(live?.name || "Saved connection")} · ${esc(m.published.model)}</strong></p><p>Switch the connection and model for new questions at any time. Students keep their link and conversation history. This selection stays active until you change it.</p>` : "";
    content = `${liveStatus}<div class="warning">Your selected providers bill their respective accounts. If a provider reports exhausted funds or quota, the tutor tries the next backup in order. Students never enter a key or select a model. Application quotas limit request counts; they are not a monetary billing cap.</div><form id="draft" class="form card"><label>Provider connection<select id="connection" name="connection" required><option value="">Choose a connection</option>${choices.map((x) => `<option value="${x.id}" ${x.id === c.connection ? "selected" : ""}>${esc(x.name)} · ${esc(x.provider || "openai")} · ${esc(x.masked)}</option>`).join("")}</select></label><label>Supported model<select name="model" id="model" required>${tutorModelOptions(selected, c.model)}</select></label><h3>Backup connections</h3><div id="backups"></div><button type="button" id="add-backup">Add backup</button><div class="actions"><button>Save draft selection</button>${m.published ? '<button id="switch-live-provider" class="primary">Apply to live tutor</button>' : ""}</div></form><form id="connect" class="card form" style="margin-top:20px"><h2>Add a provider connection</h2><label>API provider<select name="provider" id="api-provider">${Object.entries(state.catalog).filter(([, v]) => v.available).map(([id, v]) => `<option value="${esc(id)}">${esc(v.label || id)}</option>`).join("")}</select></label>${input("Connection name", "name", "", "text", true)}${input("API key", "key", "", "password", true)}<label>Save as<select name="replace"><option value="">New connection</option>${choices.map((x) => `<option value="${x.id}">Replace ${esc(x.name)}</option>`).join("")}</select></label><small>Validated on the server and saved in Google Cloud Secret Manager. A saved key can never be shown again.</small><div class="actions"><button class="primary">Validate & save connection</button></div></form><h3>Your connections</h3>${state.connections.map((x) => `<p>${esc(x.name)} · ${esc(x.masked)} · ${x.revoked ? "Revoked" : `<button data-action="refreshConnection" data-connection="${x.id}">Refresh available models</button> <button data-action="revoke" data-connection="${x.id}">Revoke</button>`}</p>`).join("")}<p class="muted">For an openly licensed model, look for Mistral Small 4 on your Mistral AI connection.</p>${modelGuidance()}`;
  }
  if (tab === "access") {
    const roster = await api("roster", { module: m.id });
    content = `<div class="card form"><h2>Enroll Google accounts</h2><p>${m.ucdAutoEnroll ? `Students who open the current link and sign in with a verified @ucdconnect.ie Google account join automatically until ${esc(m.classSize)} students are enrolled. Removing access prevents automatic re-enrolment. You can also add accounts manually.` : "A tutor link alone does not grant access. Personal and Workspace Google accounts, including UCD accounts, are supported."}</p><form id="enroll">${input("Student Google email", "email", "", "email", true)}<button class="primary">Enroll student</button></form></div><h3>${roster.filter((x) => x.active).length} enrolled students</h3><div class="scroll"><table><tbody>${roster.map((x) => `<tr><td>${esc(x.email)}</td><td>${x.active ? "Enrolled" : "Removed"}</td><td>${x.active ? `<button data-action="unenroll" data-email="${esc(x.email)}">Remove access</button>` : ""}</td></tr>`).join("")}</tbody></table></div><form id="collaborate" class="card form" style="margin-top:20px"><h3>Collaborator access</h3><p>Only the owner can grant a collaborator. Use their Firebase user ID after they sign in.</p>${input("Collaborator user ID", "uid", "", "text", true)}<button>Add collaborator</button></form>`;
  }
  if (tab === "publish") review = await api("quality", { module:m.id });
  if (review)
    content = `${publication(m,review)}
      <form id="student-link" class="card form"><h2>Student link</h2>
      <label>Link ending<input name="ending" value="${esc(m.slug)}" maxlength="64" required aria-describedby="link-help"></label>
      <small id="link-help">Choose a unique ending using letters, numbers, hyphens or underscores. ${m.ucdAutoEnroll ? "Share the current link for automatic UCD student enrolment. Previous links work for enrolled students only." : "Previous links keep working. Students need enrollment and a published tutor."}</small>
      <button class="primary">Save link ending</button>
      <label>Student URL<input readonly value="${esc(new URL(studentPath(m.slug), location.origin).href)}"></label></form>`;
  if (tab === "privacy") {
    const reqs = await api("deletionRequests", { module: m.id });
    content = `<form id="draft" class="card form"><h2>Retention & quotas</h2>${input("Conversation retention (7–365 days)", "retentionDays", c.retentionDays, "number")}${input("Module questions per day (1–5000)", "dailyQuota", c.dailyQuota, "number")}${input("Questions per student per day (1–100)", "studentDailyQuota", c.studentDailyQuota, "number")}<p>Daily maintenance permanently deletes conversations past their last-activity retention window. Publish changes to apply them to students. Audit metadata is kept for 365 days. No institutional approval or legal compliance is claimed.</p><button class="primary">Save draft</button></form><h3>Student erasure requests</h3>${reqs.map((r) => `<p>${esc(r.email)} · ${esc(r.state)} ${r.state === "requested" ? `<button data-action="approveDeletion" data-request="${esc(r.id)}">Approve permanent erasure</button>` : ""}</p>`).join("") || "<p>No requests.</p>"}<p><a href="#/privacy/${m.id}">Read student privacy details</a></p>`;
  }
  if (tab === "conversations") {
    const cs = await api("conversations", { module: m.id, review: true });
    const [group, label, heading] = reviewGroups.find(([key]) => key === reviewGroup) || reviewGroups[0];
    const rows = cs.filter(c => c.reviewGroup === group);
    content = `<nav class="tabs" aria-label="Conversation groups">${reviewGroups.map(([key,name]) =>
      `<a href="#/admin/${m.id}/conversations/${key}" ${key === group ? 'class="active" aria-current="page"' : ""}>${name} (${cs.filter(c => c.reviewGroup === key).length})</a>`
    ).join("")}</nav>
    <div class="topline"><h2>${heading}</h2>${rows.length ? `<button data-action="export" data-group="${group}">Export CSV</button>` : ""}</div>
    ${rows.length ? `<label>Filter conversations<input id="filter" placeholder="Search title or user ID"></label>
    <div class="actions" style="align-items:center">
      <label class="check" style="margin:0"><input type="checkbox" id="review-all">Select all</label>
      <span class="muted" role="status" id="review-status"></span>
      <button class="delete-tutor" id="review-delete" disabled>Delete selected</button>
    </div>
    <dialog class="delete-dialog" id="review-confirm" aria-labelledby="review-confirm-title">
      <h2 id="review-confirm-title"></h2>
      <p style="margin-top:12px"><strong>${esc(c.title)} · ${label}</strong></p>
      <ul style="max-height:30vh;overflow:auto;overflow-wrap:anywhere"></ul>
      <p>This removes the selected conversations and their review records for everyone. This cannot be undone.</p>
      <div class="actions"><button data-cancel autofocus>Cancel</button><button class="delete-tutor" data-confirm>Delete permanently</button></div>
    </dialog>
    <div id="review-list">${rows.map(c => `<article class="card review-row" style="margin:12px 0">
      <label class="check" style="margin:0"><input type="checkbox" value="${esc(c.id)}"><strong>${esc(c.title)}</strong></label><p><small>${esc(c.student)} · ${new Date(c.updatedAt).toLocaleString("en-GB")}</small></p>
      <button data-action="review" data-group="${group}" data-conversation="${c.id}">Inspect questions & evidence</button>
      <button class="delete-tutor" data-action="deleteReview" data-conversation="${c.id}">Delete conversation</button>
      <div id="review-${c.id}"></div></article>`).join("")}</div>` : `<div class="empty">No conversations in ${label} yet.</div>`}`;
  }
  if (tab === "analytics") {
    const [group, label] = reviewGroups.find(([key]) => key === reviewGroup) || reviewGroups[0];
    const students = group === "students";
    const [from, to] = /^(?:\d{4}-\d{2}-\d{2})?_(?:\d{4}-\d{2}-\d{2})?$/.test(period)
      ? period.split("_") : ["", ""];
    const filtered = Boolean(from || to);
    const suffix = filtered ? "/" + from + "_" + to : "";
    const path = "/admin/" + m.id + "/analytics/" + group;
    const a = await api("analytics", { module: m.id, group, from, to });
    if (filtered && (a.from !== from || a.to !== to)) throw Error("Date filter unavailable. Please refresh.");
    if (!students && a.group !== group) throw Error("Instructor analytics are unavailable. Please refresh.");
    const chart = dailyChart(a.days, from, to, utcDay(), label);
    content = `<nav class="tabs" aria-label="Analytics groups">${reviewGroups.map(([key,name]) =>
      `<a href="#/admin/${m.id}/analytics/${key}${suffix}" ${key === group ? 'class="active" aria-current="page"' : ""}>${name}</a>`
    ).join("")}</nav>
    <h2>${students ? "Module usage" : label + " history"}</h2>
    ${students ? "" : `<p>Includes retained ${group === "draft" ? "draft previews" : "View as Student conversations"} in this module. Excluded from student analytics and daily quotas.</p>`}
    <form id="analytics-range" class="actions" style="align-items:end;margin-bottom:16px">
      <label style="margin:0">From (UTC)<input type="date" name="from" max="${utcDay()}" value="${from}"></label>
      <label style="margin:0">To (UTC)<input type="date" name="to" max="${utcDay()}" value="${to}"></label>
      <button class="primary" type="submit">Apply dates</button>
      <a class="button" href="#${path}">All dates</a>
      <button type="button" id="analytics-csv" style="margin-left:auto">Export CSV</button>
    </form>
    <p class="muted" id="analytics-period" role="status">${label} · ${filtered ? (from || "First record") + " to " + (to || "today") + " inclusive (UTC)" : "All dates (UTC)"}</p>
    <div class="metrics">${[
      students ? ["Active students", a.students] : ["Active instructors", a.instructors],
      ["Conversations", a.conversations],
      ["Questions", a.questions],
      ["Questions the materials couldn’t answer", a.insufficient],
      ["Errors / interruptions", a.errors],
      ["Mean latency (ms)", a.meanLatencyMs],
      ["Input tokens", a.inputTokens],
      ["Output tokens", a.outputTokens],
    ]
      .map(([k, v]) => `<div class="metric"><strong>${v}</strong>${k}</div>`)
      .join(
        "",
      )}</div><p class="muted">${esc(a.costNote)} Token totals include only usage returned by successful generation calls. Embedding usage is recorded per request separately.</p>
    ${filtered ? "" : students ? `<h3>Instructor questions today</h3><p>View as Student: <strong>${Number(a.todayInstructorQuestions || 0).toLocaleString("en-IE")}</strong> · Draft previews: <strong>${Number(a.todayPreviews || 0).toLocaleString("en-IE")}</strong></p><p>Both are excluded from daily quotas and student analytics.</p>`
      : `<h3>Questions today (UTC)</h3><p>${group === "draft" ? a.todayPreviews : a.todayInstructorQuestions}</p>`}
    ${chart.html}
    <h3>Questions over time</h3><table><thead><tr><th>Date (UTC)</th><th>Questions</th></tr></thead><tbody>${
      Object.entries(a.days)
        .sort(([a],[b]) => b.localeCompare(a))
        .map(([day, count]) => `<tr><td>${day}</td><td>${count}</td></tr>`)
        .join("") || "<tr><td>No activity yet.</td></tr>"
    }</tbody></table><h3>Feedback & reported issues</h3>${a.feedback.map((f) => `<article class="card"><strong>${esc(f.rating)}</strong><p>${esc(f.question)}</p><p>${esc(f.issue)}</p></article>`).join("") || "<p>No feedback yet.</p>"}`;
    panel = { bind() {
      chart.bind();
      const form = $("#analytics-range"), download = $("#analytics-csv");
      const start = form.elements.from, end = form.elements.to;
      form.oninput = () => {
        end.setCustomValidity(start.value && end.value && start.value > end.value
          ? "Choose an end date on or after the start date." : "");
        download.disabled = start.value !== from || end.value !== to || !form.checkValidity();
      };
      form.onsubmit = event => {
        event.preventDefault();
        location.hash = path + (start.value || end.value ? "/" + start.value + "_" + end.value : "");
      };
      download.onclick = () => {
        const name = {students:"students", instructor:"view-as-student", draft:"draft-previews"}[group];
        const range = filtered ? (from || "first") + "_to_" + (to || "today") : "all-dates";
        const code = String(c.code || m.id).replace(/[^a-z0-9_-]+/gi, "-");
        downloadCsv(a.reportCsv, `${code}-${m.id}-${name}-${range}.csv`);
      };
    }};
    if (!filtered && students && a.todayQuestions >= a.dailyQuota * 0.8)
      content =
        `<div class="warning">Usage warning: ${a.todayQuestions} of ${a.dailyQuota} daily questions used. The server will enforce the daily request quota.</div>` +
        content;
    if (!filtered && students) content +=
      '<section class="card"><h3>Improve your tutor</h3><p>Explicitly send up to 80 module questions without student identifiers to your provider for draft improvement suggestions. This does not train a model or change published instructions.</p><button data-action="suggestImprovements">Suggest tutor improvements</button><div id="improvement-suggestions"></div></section>';
  }
  if (sequence !== renderSequence) return;
  shell(
    `<header class="topline"><div><p class="muted">${esc(c.code)} · INSTRUCTOR ADMINISTRATION</p><h1>${esc(c.title)}</h1><p>${esc(c.name)} · <span class="pill">${m.paused ? "Paused" : m.published ? "Published" : "Draft"}</span></p></div><a class="button" href="#/preview/${m.id}">Preview tutor</a></header><nav class="tabs">${tabs.map(([key, label]) => `<a href="#/admin/${m.id}/${key}" class="${key === tab ? "active" : ""}">${label}</a>`).join("")}</nav>${workflow(m,tab)}${content}`,
    m,
  );
  bindActions();
  if (["materials","build","quality","publish","privacy"].includes(tab))
    $(".workflow").insertAdjacentHTML("afterend", reminder);
  panel?.bind();
  if ($("#approve")) {
    $("#publish-version").dataset.run = review.report.id;
    $("#approve").onchange = e => { $("#publish-version").disabled = !e.target.checked; };
  }
  if ($("#student-link")) $("#student-link").onsubmit = e => {
    e.preventDefault();
    const ending = new FormData(e.target).get("ending");
    run(async () => {
      const result = await api("setStudentLink", { module: m.id, ending });
      m.slug = result.slug;
      await render();
      notify("Student link saved.");
    }, e.submitter);
  };
  if ($("#draft"))
    $("#draft").onsubmit = (e) => {
      e.preventDefault();
      run(async () => {
        const fd = new FormData(e.target);
        const update = Object.fromEntries(fd);
        if (tab === "provider") update.backups = [...document.querySelectorAll("#backups fieldset")].map(row => ({ connection: row.querySelector("select").value, model: row.querySelector(".backup-model").value }));
        if (tab === "behavior") {
          update.starters = String(update.starters).split("\n").filter(Boolean);
          update.hints = fd.has("hints");
          update.examples = fd.has("examples");
        }
        const switchLive = e.submitter?.id === "switch-live-provider";
        if (switchLive) {
          await api("switchProvider", { module: m.id, version: m.version, connection: update.connection, model: update.model, backups: update.backups });
        } else {
          await api("saveDraft", { module: m.id, config: { ...m.draft, ...update } });
        }
        await refresh();
        notify(
          switchLive ? "Live provider updated for new questions." : "Draft saved. Publish it when you are ready for students to use these changes.",
        );
        await render();
      }, e.submitter);
    };
  if ($("#backups")) {
    const choices = state.connections.filter(x => !x.revoked);
    function addBackup(entry = {}) {
      const row = document.createElement("fieldset");
      row.innerHTML = `<label>Backup connection<select required><option value="">Choose a connection</option>${choices.map(x => `<option value="${esc(x.id)}">${esc(x.name)} · ${esc(x.provider)} · ${esc(x.masked)}</option>`).join("")}</select></label><label>Backup model<select required class="backup-model"></select></label><button type="button">Remove backup</button>`;
      const select = row.querySelector("select");
      select.value = entry.connection || "";
      select.onchange = () => {
        row.querySelector(".backup-model").innerHTML = (choices.find(x => x.id === select.value)?.models || []).map(model => `<option>${esc(model)}</option>`).join("");
      };
      select.onchange();
      if (entry.model) row.querySelector(".backup-model").value = entry.model;
      row.querySelector("button").onclick = () => row.remove();
      $("#backups").append(row);
    }
    (c.backups || []).forEach(addBackup);
    $("#add-backup").onclick = () => addBackup();
    const provider = $("#api-provider");
    provider.onchange = () => {
      $("#connect").elements.replace.innerHTML = '<option value="">New connection</option>' + choices.filter(x => (x.provider || "openai") === provider.value).map(x => `<option value="${esc(x.id)}">Replace ${esc(x.name)}</option>`).join("");
    };
    provider.onchange();
  }
  if ($("#connection"))
    $("#connection").onchange = (e) => {
      $("#model").innerHTML = tutorModelOptions(state.connections.find(x => x.id === e.target.value));
    };
  for (const action of ["connect", "enroll", "collaborate"])
    if ($(`#${action}`))
      $(`#${action}`).onsubmit = (e) => {
        e.preventDefault();
        run(async () => {
          const data = Object.fromEntries(new FormData(e.target));
          if (action === "connect") e.target.elements.key.value = "";
          await api(action, { ...data, module: m.id });
          await refresh();
          notify(
            action === "connect"
              ? "Connection validated and saved."
              : "Access updated.",
          );
          await render();
        }, e.submitter);
      };
  if (initialMaterials) bindMaterials(m.id, initialMaterials);
  if ($("#review-list")) bindReviewSelection(m.id, sequence);
}

function bindReviewSelection(module, sequence) {
  const filter = $("#filter"), list = $("#review-list"), all = $("#review-all");
  const remove = $("#review-delete"), status = $("#review-status");
  const boxes = [...list.querySelectorAll("input[type=checkbox]")];
  const visible = () => boxes.filter(box => !box.closest("article").hidden);
  function update() {
    const shown = visible(), count = shown.filter(box => box.checked).length;
    all.disabled = !shown.length;
    all.checked = count > 0 && count === shown.length;
    all.indeterminate = count > 0 && count < shown.length;
    remove.disabled = !count;
    status.textContent = shown.length ? `${count} of ${shown.length} selected` : "No matching conversations";
  }
  filter.oninput = () => {
    const term = filter.value.trim().toLowerCase();
    for (const box of boxes) {
      const row = box.closest("article");
      row.hidden = !row.textContent.toLowerCase().includes(term);
      if (row.hidden) box.checked = false;
    }
    update();
  };
  all.onchange = () => {
    for (const box of visible()) box.checked = all.checked;
    update();
  };
  list.onchange = update;
  update();
  remove.onclick = () => {
    const selected = visible().filter(box => box.checked);
    if (!selected.length) return;
    const dialog = $("#review-confirm"), epoch = authEpoch;
    const count = selected.length;
    dialog.querySelector("h2").textContent = `Permanently delete ${count} conversation${count === 1 ? "" : "s"}?`;
    dialog.querySelector("ul").replaceChildren(...selected.map(box => {
      const item = document.createElement("li");
      item.textContent = box.closest("article").querySelector("strong").textContent;
      return item;
    }));
    dialog.querySelector("[data-cancel]").onclick = () => dialog.close();
    dialog.querySelector("[data-confirm]").onclick = () => {
      dialog.close();
      if (epoch !== authEpoch || sequence !== renderSequence) return;
      remove.disabled = all.disabled = filter.disabled = true;
      for (const control of list.querySelectorAll("input,button")) control.disabled = true;
      run(async () => {
        let completed = 0, deleted = 0;
        const queue = selected.slice();
        async function worker() {
          while (queue.length && epoch === authEpoch) {
            const conversation = queue.shift().value;
            try {
              await api("deleteConversation", {module, conversation, review:true});
              if (state.conversation === conversation) state.chatModule = null;
              deleted++;
            } catch {
              // Refresh from the server before reporting any unconfirmed deletions.
            }
            status.textContent = `Processed ${++completed} of ${count}`;
          }
        }
        await Promise.all(Array.from({length:Math.min(count, 3)}, worker));
        if (epoch !== authEpoch) return;
        if (sequence === renderSequence) await render();
        notify(deleted === count ? `${deleted} conversation${deleted === 1 ? "" : "s"} permanently deleted.`
          : `Confirmed ${deleted} of ${count} deletions. Check the list before retrying.`);
      });
    };
    dialog.showModal();
  };
}

function bindMaterials(moduleId, initial) {
  const form = $("#upload"), table = $("#material-rows"), summary = $("#index-summary");
  const status = $("#upload-progress"), errors = $("#upload-errors");
  bindSharedFolder({moduleId,api,refreshRows});
  const cloud = bindFolders({ form, moduleId, api, esc, run, refreshRows, epoch: () => authEpoch,
    user: state.user });
  function visibility() {
    const student = form.elements.audience.value === "students";
    $("#visual-option").hidden = !student;
    $("#replacement").hidden = !student || ["local","picker","dropbox"].includes(form.elements.mode.value);
  }
  form.elements.audience.onchange = visibility;
  visibility();
  let timer, refreshing = false, refreshAgain = false;
  const known = new Map(initial.map(f=>[f.id,f]));
  const active = row => ["uploaded", "queued", "processing"].includes(row.state);
  function paint(rows) {
    const files = rows.filter(r => r.state !== "removed");
    $("#capacity").innerHTML = capacity(files);
    const menu = form.elements.replaces, selected = menu.value;
    menu.innerHTML = '<option value="">Add as new</option>' + files.filter(f => f.audience === "students" && f.state === "ready" && !f.replaces && !files.some(x => x.replaces === f.id))
      .map(f => '<option value="' + esc(f.id) + '">' + esc(f.filename) + '</option>').join("");
    if ([...menu.options].some(o => o.value === selected)) menu.value = selected;
    summary.textContent = files.length ? `${files.filter(r => r.state === "ready").length} of ${files.length} files ready · ${files.filter(active).length} pending · ${files.filter(r => r.state === "failed").length} failed` : "";
    table.innerHTML = rows.map(r => {
      const progress = r.state === "processing" && r.total ? `<progress aria-label="Passages indexed" value="${Number(r.indexed) || 0}" max="${Number(r.total)}"></progress> ${Number(r.indexed) || 0}/${Number(r.total)}` : "";
      const retry = r.canRetry ?? (r.state === "failed");
      return `<tr><td>${esc(r.filename)}<br><small>${r.sourceProvider ? esc(r.sourceProvider) + " · " : ""}${esc(r.error || r.warning)}</small></td><td>${esc(r.audience)}</td><td>${esc(r.state === "processing" ? r.stage || "Processing" : r.state)} ${progress}</td><td>${r.state !== "removed" ? `<button data-action="removeMaterial" data-material="${esc(r.id)}">Remove</button>` : ""}${retry ? `<button data-action="retryMaterial" data-material="${esc(r.id)}">Retry</button>` : ""}</td></tr>`;
    }).join("") || '<tr><td colspan="4">No materials uploaded.</td></tr>';
    bindActions(table);
    return rows.some(active);
  }
  async function refreshRows(incremental = false) {
    clearTimeout(timer);
    if (!form.isConnected) return;
    if (refreshing) { refreshAgain = true; return; }
    refreshing = true;
    let pending = true;
    try {
      const since = incremental === true ? Math.max(0,...[...known.values()].map(f=>f.updatedAt || 0)) : 0;
      const rows = await api("materials", { module: moduleId, since });
      if (!since) known.clear();
      for (const f of rows) if (f.state === "removed") known.delete(f.id); else known.set(f.id,f);
      if (form.isConnected) pending = paint([...known.values()]);
    } catch (error) {
      summary.textContent = "Progress refresh delayed. " + error.message;
    } finally {
      refreshing = false;
      if (form.isConnected && (pending || refreshAgain)) timer = setTimeout(refreshRows, refreshAgain ? 0 : 5000, !refreshAgain);
      refreshAgain = false;
    }
  }
  form.addEventListener("materials-updated", refreshRows);
  if (paint(initial)) timer = setTimeout(refreshRows, 5000, true);
  form.elements.mode.onchange = () => {
    const links = form.elements.mode.value === "links";
    const files = form.elements.mode.value === "files";
    $("#file-fields").hidden = !files;
    $("#keep-option").hidden = links;
    $("#link-fields").hidden = !links;
    form.elements.file.required = files;
    form.elements.links.required = links;
    $("#submit-materials").textContent = links ? "Add PDF links" : "Upload files";
    cloud.change();
    visibility();
  };
  form.onsubmit = e => {
    e.preventDefault();
    const files = [...form.elements.file.files], audience = form.elements.audience.value;
    const authorized = form.elements.authorized.checked, epoch = authEpoch;
    const route = location.hash;
    const activeForm = () => epoch === authEpoch && form.isConnected && location.hash === route;
    run(async () => {
      errors.replaceChildren();
      let accepted = 0;
      status.textContent = "";
      const options = { staged: true, audience, authorized, visual: audience === "students" && form.elements.visual.checked };
      if (form.elements.mode.value !== "links") options.keepOriginal = form.elements.keepOriginal.checked;
      if (["local","picker","dropbox"].includes(form.elements.mode.value)) return cloud.stage(options,errors);
      if (audience === "students" && form.elements.replaces.value) options.replaces = form.elements.replaces.value;
      if (form.elements.mode.value === "links") {
        const links = [...new Set(form.elements.links.value.split(/\r?\n/).map(url => url.trim()).filter(Boolean))];
        if (!links.length) throw Error("Paste at least one PDF sharing link.");
        if (options.replaces && links.length !== 1) throw Error("Choose one replacement link.");
        const failed = [];
        for (const [i, url] of links.entries()) {
          if (!activeForm()) return;
          status.textContent = `Adding link ${i+1} of ${links.length}…`;
          try {
            await api("addPdfLink", { module:moduleId, url, ...options });
            accepted++;
            if (accepted % 10 === 0) void refreshRows(true);
          } catch (error) {
            failed.push(url);
            const item = document.createElement("li");
            item.textContent = `Link ${i+1} — ${error.message}`;
            errors.append(item);
          }
        }
        form.elements.links.value = failed.join("\n");
        status.textContent = `${accepted} of ${links.length} PDF links staged.`;
        await refreshRows();
        return;
      }
      if (options.replaces && files.length !== 1) throw Error("Choose one replacement file.");
      for (const [i, file] of files.entries()) {
        if (!activeForm()) return;
        status.textContent = `Uploading ${i+1} of ${files.length} · ${file.name}`;
        try {
          if (file.size > 20 * 1024 ** 2) throw Error("Maximum file size is 20 MiB.");
          const base64 = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(",")[1]);
            reader.onerror = () => reject(Error("Could not read the selected file."));
            reader.readAsDataURL(file);
          });
          if (!activeForm()) return;
          await api("upload", { module: moduleId, filename: file.name, base64, ...options });
          accepted++;
          if (accepted % 10 === 0) void refreshRows(true);
        } catch (error) {
          const item = document.createElement("li");
          item.textContent = file.name + " — " + error.message;
          errors.append(item);
        }
      }
      status.textContent = `${accepted} of ${files.length} files uploaded. Start the build when ready.`;
      form.elements.file.value = "";
      await refreshRows();
    }, e.submitter);
  };
}

function tutorModelOptions(connection, current = "") {
  const models = connection?.models || [];
  const recommended = state.catalog.openai?.recommendedModel || "gpt-6.2-sol";
  const choice = models.includes(current) ? current : models.includes(recommended) ? recommended : models[0];
  return [...models].sort((a, b) => Number(b === recommended) - Number(a === recommended)).map(model =>
    `<option value="${esc(model)}" ${model === choice ? "selected" : ""}>${esc(model)}${model === recommended ? " — Recommended default" : model === "gpt-6.2-astra" ? " — Advanced reasoning" : ""}</option>`).join("");
}
function modelGuidance() {
  return `<section class="card"><h2>Choose a tutor model</h2><p><strong>Guidance and standard API prices checked 24 November 2026.</strong> Prices below are USD per one million tokens, with uncached input and standard processing. Check the linked current rates before budgeting.</p><div class="scroll"><table><thead><tr><th>Model</th><th>Suggested use</th><th>Input</th><th>Output</th></tr></thead><tbody><tr><td>GPT-6.2 Sol</td><td>Recommended default for new tutors: everyday course tutoring, hints and multilingual conversations, including Chinese. Validate with representative course questions.</td><td>$2</td><td>$10</td></tr><tr><td>GPT-6.2 Astra</td><td>OpenAI’s most capable model; consider for difficult reasoning, nuanced explanations and demanding courses. Multilingual support alone does not require it.</td><td>$8</td><td>$40</td></tr></tbody></table></div><p>Both models support multilingual text. Voice dictation uses the separate GPT-Transcribe model to recognize the original language; the tutor then replies in that language and adds English translations. No Chinese-specific tutor model is needed.</p><p>Illustration: 3,000 input tokens and 1,000 billed output tokens cost about $0.016 with Sol or $0.064 with Astra per question (about $16 / $64 for 1,000 such questions). This is arithmetic, not a measured average or spending cap. Retrieved documents add input; reasoning tokens and English translations add billed output. Non-English text can use different token counts. Transcription, document embeddings, Firebase, taxes and any regional surcharges are additional. GPT-Transcribe is $0.0045 per audio minute ($0.27 per hour), checked on the same date; this is additional to tutor text costs.</p><p>Our recommendation: start with Sol, test Chinese and your course’s hardest questions, and compare answers before choosing Astra. Existing published selections change only when you save and publish. Older GPT-4.1 options remain for existing modules; this guidance focuses on the current models. Availability depends on your OpenAI project.</p><p><a href="https://developers.openai.com/api/docs/models" target="_blank" rel="noopener">OpenAI model capabilities</a> · <a href="https://developers.openai.com/api/docs/pricing" target="_blank" rel="noopener">Current OpenAI pricing</a> · <a href="https://developers.openai.com/api/docs/models/gpt-transcribe" target="_blank" rel="noopener">Transcription pricing</a> · <a href="https://developers.openai.com/api/docs/guides/speech-to-text" target="_blank" rel="noopener">Multilingual transcription</a></p></section>`;
}
function currentModule() {
  return state.modules.find((m) => m.id === location.hash.split("/")[2]);
}
const actions = {
  async refreshConnection(b) {
    await api("refreshConnection", { connection: b.dataset.connection });
    await refresh(); await render(); notify("Available models refreshed using the saved connection.");
  },
  async suggestImprovements() {
    const r = await api("suggestImprovements", { module: currentModule().id });
    $("#improvement-suggestions").innerHTML =
      `<div class="record">${esc(r.summary)}</div><p>${esc(r.notice)}</p>`;
  },
  async removeMaterial(b) {
    notify(
      (
        await api("removeMaterial", {
          module: currentModule().id,
          material: b.dataset.material,
        })
      ).notice,
    );
    $("#upload")?.dispatchEvent(new Event("materials-updated"));
  },
  async retryMaterial(b) {
    await api("retryMaterial", {
      module: currentModule().id,
      material: b.dataset.material,
    });
    $("#upload")?.dispatchEvent(new Event("materials-updated"));
  },
  async revoke(b) {
    await api("revoke", { connection: b.dataset.connection });
    await refresh();
    await render();
  },
  async unenroll(b) {
    await api("enroll", {
      module: currentModule().id,
      email: b.dataset.email,
      active: false,
    });
    await render();
  },
  async publish(b) {
    const approval = $("#approve");
    if (!approval?.checked) return;
    approval.disabled = true;
    try {
      await api("publish", { module: currentModule().id, run: b.dataset.run, approved: true });
      await refresh();
      notify("New tutor version published.");
    } finally {
      // Reload the report and require fresh approval even after a rejected publication.
      if (b.isConnected) {
        approval.checked = false;
        await render();
      }
    }
  },
  async pause() {
    const m = currentModule();
    await api("pause", { module: m.id, paused: !m.paused });
    await refresh();
    await render();
  },
  async approveDeletion(b) {
    await api("approveDeletion", {
      module: currentModule().id,
      request: b.dataset.request,
    });
    notify("Student conversation records permanently deleted.");
    await render();
  },
  async export(b) {
    await downloadExport(currentModule().id, true, b.dataset.group);
  },
  async deleteReview(b) {
    const title = b.closest("article").querySelector("strong").textContent;
    if (!confirm('Permanently delete “' + title + '” for everyone, including its review record? This cannot be undone.')) return;
    const module = currentModule().id, conversation = b.dataset.conversation;
    await api("deleteConversation", {module, conversation, review:true});
    if (state.conversation === conversation) state.chatModule = null;
    await render();
    notify("Conversation permanently deleted.");
  },
  async review(b) {
    const module = currentModule().id,
      conversation = b.dataset.conversation;
    const rs = await api("messages", { module, conversation, review: true });
    $(`#review-${conversation}`).innerHTML = rs
      .map(
        (r) =>
          `<div class="record"><small>${new Date(r.at).toLocaleString("en-GB")} · ${esc(r.status)} · ${esc(r.model)} · configuration ${esc(r.configVersion)} · index ${esc(r.materialVersion)}</small>${r.studentRemoved ? "<p class=muted>Removed or superseded in the original chat; retained for instructor review.</p>" : ""}<h3>${b.dataset.group === "students" ? "Student" : "Instructor"} question</h3><p>${esc(r.question)}</p>${englishMarkup(r)}<h3>Tutor response</h3>${prose(r.answer || r.error?.message || "Pending")}${sourceChips(r, conversation)}<p><small>${esc(r.feedback?.rating || "No feedback")} ${esc(r.feedback?.issue || "")}</small></p></div>`,
      )
      .join("");
    document
      .querySelectorAll("[data-review-source]")
      .forEach(
        (x) =>
          (x.onclick = () =>
            run(() =>
              showSource(
                module,
                x.dataset.conversation,
                x.dataset.request,
                x.dataset.reviewSource,
                true,
                rs.find(r=>r.id===x.dataset.request),
              ),
            )),
      );
  },
};
async function downloadExport(module, review = false, reviewGroup) {
  const r = await api("export", { module, review, ...(reviewGroup ? {reviewGroup} : {}) });
  downloadCsv(r.csv, `module-${module}${reviewGroup ? "-" + reviewGroup : ""}-questions.csv`);
}
function downloadCsv(data, filename) {
  const url = URL.createObjectURL(
    new Blob(["\uFEFF" + data], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
let sourceSequence=0, pinnedSource=null;
async function showSource(module, conversation, request, source, review = false, reviewMessage = null) {
  const route=renderSequence, view=chatGeneration, turn=++sourceSequence;
  const message=reviewMessage || state.messages.find(r=>r.id===request) || {};
  const records = await Promise.all(JSON.parse(source).map((id,i)=>
    api("source", {module,conversation,request,source:id,review,includeContext:i===0,includeVisual:i===0})
  ));
  if (route!==renderSequence || view!==chatGeneration || turn!==sourceSequence) return;
  const s=records[0], dialog=$("#source"), content=$("#source-content");
  const number=groups(message.sources).findIndex(group=>group.some(x=>x.id===s.id))+1;
  content.innerHTML = `<div class="reader-head"><div class="source-meta">${number?'<span class="source-num">'+number+'</span>':""}${sourceType(s)}<span aria-hidden="true">·</span><strong>${citationLabel(s)}</strong></div>
    <h2 id="reading-title" title="${esc(s.filename)}">${esc(sourceTitle(s))}</h2></div>
    <div class="reader-body">${s.threadRecord ? records.map(r=>prose(r.text)).join("") : sourcePage(records,message,esc)}</div>`;
  dialog.classList.add("reading");
  dialog.setAttribute("aria-labelledby","reading-title");
  dialog.showModal();
  dialog.scrollTop=0;
  const marks=[...content.querySelectorAll("mark")].filter(m=>!m.closest("details:not([open])"));
  const mark=marks.find(m=>m.hasAttribute("data-best")) || marks[0];
  if(mark){
    const header=content.querySelector(".reader-head");
    const inset=getComputedStyle(header).position==="sticky" ? header.offsetHeight : 0;
    const available=dialog.clientHeight-inset;
    const target=mark.getBoundingClientRect();

    const first=marks[0].getBoundingClientRect().top;
    const last=marks[marks.length-1].getBoundingClientRect().bottom;
    // Keep a compact group together below the sticky title. When it cannot
    // fit, leave the strongest passage in view with some context above it.
    const top=last-first<=available-24
      ? first-(available-(last-first))/2
      : target.top-Math.max(0,Math.min(available*.23,available-target.height-12));
    dialog.scrollTop=Math.max(0,top-dialog.getBoundingClientRect().top-inset);
  }
}
$("#source").addEventListener("click",event=>{
  const button=event.target.closest(".clip-zoom");
  if(!button)return;
  const frame=button.closest("figure").querySelector(".clip-frame");
  const zoomed=frame.classList.toggle("zoomed");
  button.setAttribute("aria-pressed",String(zoomed));
  button.textContent=zoomed?"Fit width":"Zoom in";
  if(!zoomed)frame.scrollLeft=frame.scrollTop=0;
});
$("#source").addEventListener("close",()=>{
  if(!$("#source").open)$("#source-content").replaceChildren();
  $("#source").classList.remove("reading");
  $("#source").removeAttribute("aria-labelledby");
});
$("#close-source").onclick = () => $("#source").close();
function composer(paused, preview) {
  const disabled = paused ? "disabled" : "";
  const send = state.editing ? "Save & regenerate" : "Send question";
  return `<div class="composer-dock">
    <button type="button" class="jump-latest" title="Jump to latest answer" aria-label="Jump to latest answer" aria-controls="messages" hidden>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v16m-7-7 7 7 7-7"/></svg>
    </button>
    <form id="ask" class="composer">
    <textarea id="question" rows="2" maxlength="4000" required aria-label="Ask about your module" placeholder="${state.messages.length ? "Ask a follow-up question…" : "Ask about your module…"}" ${disabled}></textarea>
    <div class="composer-tools">
      <button id="add-file" type="button" aria-expanded="false" aria-controls="file-options" aria-label="Add attachment" title="Add attachment" ${disabled}>+</button>
      <div id="file-options" hidden>
        <button type="button" data-picker="student-file">Attach a document or screenshot <small>Up to 4 MB</small></button>
        <button type="button" data-picker="voice-file">Transcribe a recording <small>Up to 2 MB</small></button>
      </div>
      <input id="student-file" hidden type="file" accept=".pdf,.docx,.pptx,.txt,.md,.png,.jpg,.jpeg">
      <input id="voice-file" hidden type="file" accept="audio/webm,audio/mp4,audio/ogg,audio/wav,audio/mpeg">
      <button id="remove-file" type="button" hidden title="Remove attachment"></button>
      <p id="question-balance" role="status" aria-atomic="true">${preview ? "Checking preview count…" : "Checking daily allowance…"}</p>
      <button id="dictate" type="button" aria-label="Speak your question" title="Speak your question" aria-pressed="false" ${disabled}>
        <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3"/></svg>
      </button>
      <button type="submit" class="primary" aria-label="${send}" title="${send} · Enter" ${disabled}>↑</button>
    </div>
  </form><p id="voice-status" role="status"></p></div>`;
}

function bindAttachments() {
  const add = $("#add-file"), options = $("#file-options");
  function toggleOptions(open) {
    options.hidden = !open;
    add.setAttribute("aria-expanded", String(open));
  }
  add.onclick = () => toggleOptions(options.hidden);
  $("#ask").onfocusout = e => {
    if (!options.contains(e.relatedTarget) && e.relatedTarget !== add) toggleOptions(false);
  };
  $("#ask").onkeydown = e => {
    if (e.key === "Escape" && !options.hidden) { toggleOptions(false); add.focus(); }
  };
  options.onclick = e => {
    const item = e.target.closest("[data-picker]");
    if (!item) return;
    toggleOptions(false);
    add.focus();
    document.getElementById(item.dataset.picker).click();
  };
  const fileInput = $("#student-file"), remove = $("#remove-file");
  fileInput.onchange = () => {
    const file = fileInput.files[0];
    remove.hidden = !file;
    remove.textContent = file ? file.name + " ×" : "";
    remove.setAttribute("aria-label", file ? "Remove " + file.name : "Remove attachment");
  };
  remove.onclick = () => { fileInput.value = ""; fileInput.onchange(); add.focus(); };
}

function describeTask(question, hasFile) {
  if (hasFile) return "Considering your attachment…";
  if (/\bhints?\b/i.test(question)) return "Working out a hint…";
  if (/\b(quiz|test) me\b|practice questions?/i.test(question)) return "Preparing practice questions…";
  const pair = question.match(/^(?:please )?(?:compare|contrast|(?:what is|what’s|what's) the difference between) ([\p{L}\d -]{1,28}?) (?:and|with|to) ([\p{L}\d -]{1,28})[?.!]?$/iu);
  if (pair) return "Comparing " + pair[1] + " and " + pair[2] + "…";
  if (/\b(compare|contrast|versus|vs|differences?)\b/i.test(question)) return "Working through the comparison…";
  if (/\b(calculate|compute|solve|equation|formula)\b/i.test(question)) return "Working through the calculation…";
  if (/\b(summari[sz]e|summary|recap)\b/i.test(question)) return "Pulling together the key points…";
  return "Considering your question alongside the module materials…";
}

function showThinking(question, hasFile, signal) {
  const row = document.createElement("div");
  row.id = "thinking";
  row.innerHTML = '<span class="pulse" aria-hidden="true"></span><span role="status">Thinking…</span><span class="elapsed" aria-hidden="true"></span>';
  const label = row.querySelector('[role="status"]');
  const elapsed = row.querySelector(".elapsed");
  $("#messages").append(row);

  // Show elapsed-time cues only until the first answer text arrives.
  const task = describeTask(question, hasFile);
  const start = performance.now();
  const timer = setInterval(() => {
    const seconds = Math.floor((performance.now() - start) / 1000);
    const message = seconds >= 25 ? "Still working on your answer…"
      : seconds >= 10 ? "Preparing a response…"
      : seconds >= 2 ? task : "Thinking…";
    if (label.textContent !== message) label.textContent = message;
    elapsed.textContent = seconds + "s";
  }, 1000);
  function stop() {
    clearInterval(timer);
    signal.removeEventListener("abort", stop);
    row.remove();
  }
  signal.addEventListener("abort", stop);
  return stop;
}

async function askTutor(data, onText) {
  if (!call?.stream || !globalThis.ReadableStream || !AbortSignal.timeout) return api("ask", data);
  const epoch = authEpoch;
  const reply = await call.stream({ action: "ask", data }, { signal: AbortSignal.timeout(125000) });
  let finished = false;
  const result = reply.data.then(value => { finished = true; return value; });
  const consume = async () => {
    for await (const chunk of reply.stream) {
      if (epoch === authEpoch && typeof chunk?.delta === "string") onText(chunk.delta);
    }
    // A disconnected SSE stream can close without a final result.
    if (!finished) throw Error("The answer stream was interrupted.");
  };
  const [answer] = await Promise.all([result, consume()]);
  if (epoch !== authEpoch) throw Error("The signed-in account changed. Please try again.");
  return answer;
}

let chatGeneration = 0;
let preparedChat;
const pinnedFirst = (a,b) => Number(!!b.pinned) - Number(!!a.pinned);
const menuIcons = {
  book:"M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15",
  settings:"M3 6h4m4 0h10M3 18h10m4 0h4M7 4h4v4H7zM13 16h4v4h-4z",
  shield:"M12 2l9 4v6q0 6-9 10-9-4-9-10V6zM8 12l3 3 5-6",
  help:"M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3l-1 1v1m0 3v.2",
  export:"M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  copy:"M8 8h13v13H8zM4 16H3V3h13v1",
  flag:"M5 22V4q4-3 8 0t8 0v10q-4 3-8 0t-8 0",
  like:"M3 10h4v11H3zM7 11l5-9q4 0 2 7h6q2 0 1 4l-2 8H7",
  pin:"M8 3h8l-1 7 4 4v1H5v-1l4-4zM12 15v7",
  rename:"m4 16 13-13 4 4-13 13-5 1zM14 6l4 4",
  read:"M2 12Q12-4 22 12Q12 28 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  move:"M3 19V5h7l2 3h9v4M10 17h11m-4-4 4 4-4 4",
  delete:"M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
};
const menuIcon = key => `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${menuIcons[key]}"/></svg>`;
const workingChats = new Map();
function shortTitle(title) {
  if (title.length <= 36) return title;
  const topic = title.replace(/^(?:please |can you |could you )*(?:explain (?:how |why )?|what (?:is|are) |tell me about |give me an example of )/i,"").replace(/[?!.]+$/,"");
  const text = topic.charAt(0).toUpperCase()+topic.slice(1);
  return text.length > 40 ? text.slice(0,40).replace(/\s+\S*$/,"")+"…" : text;
}
function historyMarkup() {
  const marks = item => (item.pinned ? '<span class="pin-mark" title="Pinned">'+menuIcon("pin")+'</span>' : "") +
    (item.unread ? '<span class="unread-dot" role="img" aria-label="Unread"></span>' : "");
  const options = label => `<button class="history-icon history-options" title="More options" aria-haspopup="menu" aria-label="Options for ${esc(label)}">•••</button>`;
  const row = c => {
    const working = workingChats.has(c.id);
    return `<div class="history-row chat-row">
      ${working || c.temporary ? "" : `<input type="checkbox" data-pick-chat="${esc(c.id)}" aria-label="Select ${esc(c.title)}">`}

      ${working || c.temporary ? "" : '<span class="chat-grip" aria-hidden="true">⠿</span>'}
      <button data-conversation="${esc(c.id)}" draggable="${!working && !c.temporary}" title="${esc(c.title)}" class="${c.id === state.conversation ? "active" : ""}" ${working ? "disabled" : ""}>${marks(c)}${esc(shortTitle(c.title))}</button>
      ${working ? '<span role="status" aria-label="Working" title="Working" class="chat-working"></span>' : ""}
      ${c.temporary ? "" : options(c.title)}
    </div>`;
  };
  const byTopic = new Map(state.topics.map(t => [t.id, []]));
  const other = [], children = new Map();
  const rows = [...state.conversations];
  for (const c of workingChats.values()) {
    if (c.module === state.chatModule && c.preview === state.preview && c.uid === state.user.uid &&
        !rows.some(item => item.id === c.id)) rows.unshift(c);
  }
  for (const c of rows.sort(pinnedFirst)) (byTopic.get(c.topic) || other).push(c);
  for (const t of [...state.topics].sort(pinnedFirst)) {
    const parent = t.parent || null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(t);
  }
  function branch(t) {
    const chats = byTopic.get(t.id), count = state.expanded.get(t.id) || 0;
    const nested = children.get(t.id) || [];
    return `<div class="topic"><div class="history-row" data-drop-topic="${esc(t.id)}">
      <input type="checkbox" data-pick-topic="${esc(t.id)}" aria-label="Select topic ${esc(t.name)}">
      <span class="chat-grip topic-grip" aria-hidden="true">⠿</span>
      <button draggable="true" title="Drag to reorder or nest this topic" data-toggle-topic="${esc(t.id)}" aria-expanded="${!!count}"><span aria-hidden="true">${count ? "▾" : "▸"}</span> ${marks(t)}${esc(t.name)}</button>
      ${options(t.name)}
      <button class="history-icon" data-new-topic-chat="${esc(t.id)}" aria-label="New chat in ${esc(t.name)}" title="New chat in this topic">＋</button></div>
      ${count ? `<div class="topic-chats">${nested.map(branch).join("")}${chats.slice(0,count).map(row).join("") || (nested.length ? "" : "<small>No chats yet</small>")}
      ${chats.length > count ? `<button data-more-topic="${esc(t.id)}">Show more</button>` : ""}</div>` : ""}</div>`;
  }
  return `<div class="history-row" data-topic-root><h3>Topics</h3><button data-select-topics aria-label="Select topics">Select</button><span class="root-hint">Top level</span><button id="create-topic" title="Create topic" aria-label="Create topic" class="history-icon">＋</button></div>
    ${(children.get(null) || []).map(branch).join("")}
    <hr class="history-divider"><h3 data-recent>Recent conversations<button data-select-chats aria-label="Select conversations">Select</button></h3>${other.map(row).join("") || "<small>No conversations yet.</small>"}`;
}

function showHistoryMenu(anchor, point, item, destinations, perform) {
  const menu = document.createElement("div");
  menu.className = "chat-menu";
  menu.popover = "auto";
  menu.setAttribute("role","menu");
  menu.setAttribute("aria-label",item.name || item.title);
  const position = () => {
    const rect = anchor.getBoundingClientRect();
    const x = point?.clientX || rect.left, y = point?.clientY || rect.bottom;
    menu.style.left = Math.max(6, Math.min(x,innerWidth-menu.offsetWidth-6))+"px";
    menu.style.top = Math.max(6, Math.min(y,innerHeight-menu.offsetHeight-6))+"px";
    menu.querySelector("button")?.focus({preventScroll:true});
  };
  function option(label,key,value,icon=key) {
    const button = document.createElement("button");
    button.setAttribute("role","menuitem");
    button.setAttribute("aria-label",label);
    button.dataset.command = key;
    button.innerHTML = menuIcon(icon) + "<span>"+esc(label)+"</span>";
    button.onclick = () => {
      if (key === "move") {
        menu.replaceChildren();
        option("‹ Back","back",null,"move");
        for (const t of destinations) option(t.name,"destination",t.id,"move");
        position();
      } else if (key === "back") main();
      else {
        menu.hidePopover();
        run(() => perform(key,value));
      }
    };
    menu.append(button);
  }
  function main() {
    menu.replaceChildren();
    option(item.pinned ? "Unpin" : "Pin","pin");
    option("Rename","rename");
    menu.append(document.createElement("hr"));
    option(item.unread ? "Mark as read" : "Mark as unread","read");
    option("Move to topic","move");
    menu.append(document.createElement("hr"));
    if (!item.name) option("Export conversation","export");
    option(item.name ? "Delete" : "Remove from history","delete");
    position();
  }
  menu.onkeydown = event => {
    const buttons = [...menu.querySelectorAll("button")];
    const index = buttons.indexOf(document.activeElement);
    if (event.key === "Tab") return menu.hidePopover();
    if (event.key === "Escape") { event.preventDefault(); menu.hidePopover(); anchor.focus(); return; }
    if (!["ArrowDown","ArrowUp","Home","End"].includes(event.key)) return;
    event.preventDefault();
    buttons[event.key === "Home" ? 0 : event.key === "End" ? buttons.length-1 :
      (index + (event.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length].focus();
  };
  anchor.classList.add("menu-target");
  menu.onbeforetoggle = e => {
    if (e.newState === "closed") {
      anchor.classList.remove("menu-target");
      queueMicrotask(() => menu.remove());
    }
  };
  (anchor.closest("dialog") || $(".chat-shell")).append(menu);
  menu.showPopover();
  main();
}
function bindHistoryDrag(history, current, moveChat, moveTopic, groupFor) {
  const { signal } = sidebarEvents;
  let source, target, pointer, ghost, frame, lastY;
  function scroll() {
    const panel = history;
    const rect = panel.getBoundingClientRect();
    const dy = lastY < rect.top + 34 ? -7 : lastY > rect.bottom - 34 ? 7 : 0;
    if (dy && source) {
      panel.scrollTop += dy;
      frame = requestAnimationFrame(scroll);
    } else frame = null;
  }
  let draggingTopic = false, position, group = [];
  function begin(button) {
    if (!current() || !button || source) return false;
    draggingTopic = !!button.dataset.toggleTopic;
    const topicSelection = history.classList.contains("selecting-topics");
    if (history.classList.contains("selecting") && draggingTopic !== topicSelection) return false;
    const item = draggingTopic ? state.topics.find(t => t.id === button.dataset.toggleTopic)
      : state.conversations.find(c => c.id === button.dataset.conversation);
    if (!item || (!draggingTopic && workingChats.has(item.id)) || item.moving) return false;
    group = groupFor(item);
    if (!group.length) return false;
    source = item;
    if (group.length > 1) history.querySelectorAll(".picked").forEach(row=>row.classList.add("drag-source"));
    button.closest(".history-row").classList.add("drag-source");
    history.classList.add(draggingTopic ? "moving-topic" : "moving-chat");
    return true;
  }
  function resetTarget() {
    target?.classList.remove("chat-drop","topic-before","topic-after");
    target = position = null;
  }
  function hover(node, y) {
    let row, zone;
    if (node && history.contains(node)) {
      if (draggingTopic) {
        row = node.closest("[data-drop-topic],[data-topic-root]");
        if (row?.hasAttribute("data-topic-root")) {
          zone = "root";
        } else if (row) {
          const rect = row.getBoundingClientRect();
          const fraction = (y - rect.top) / rect.height;
          zone = fraction < .29 ? "before" : fraction > .71 ? "after" : "inside";
          const destination = state.topics.find(t => t.id === row.dataset.dropTopic);
          if (history.classList.contains("selecting-topics")) zone = "inside";
          const withinGroup = group.some(item=>history.querySelector('[data-drop-topic="'+CSS.escape(item.id)+'"]')?.closest(".topic")?.contains(row));
          if (!destination || withinGroup ||
              (zone !== "inside" && !!destination.pinned !== !!source.pinned)) row = null;
        }
      } else if (node.closest(".chat-row")) {
        row = node.closest(".chat-row");
        const id = row.querySelector("[data-conversation]")?.dataset.conversation;
        const destination = state.conversations.find(c => c.id === id);
        if (!destination || group.includes(destination) || !group.some(chat=>!!destination.pinned === !!chat.pinned)) {
          row = null;
        } else {
          const rect = row.getBoundingClientRect();
          zone = y < rect.top + rect.height / 2 ? "before" : "after";
        }
      } else {
        row = node.closest(".topic")?.querySelector(":scope > .history-row") ||
          (node.closest("[data-recent]") && history.querySelector("[data-recent]"));
        if (group.every(chat=>(row?.dataset.dropTopic || null) === (chat.topic || null))) row = null;
      }
    }
    if (target !== row || position !== zone) {
      resetTarget();
      target = row;
      position = zone;
      target?.classList.add(zone === "before" || zone === "after" ? "topic-"+zone : "chat-drop");
    }
    lastY = y;
    if (!frame) frame = requestAnimationFrame(scroll);
    return !!target;
  }
  function clear() {
    cancelAnimationFrame(frame);
    history.classList.remove("moving-chat","moving-topic");
    history.querySelectorAll(".drag-source").forEach(row=>row.classList.remove("drag-source"));
    resetTarget();
    ghost?.remove();
    source = target = pointer = ghost = frame = null;
  }
  function finish() {
    const chat = source, row = target, zone = position;
    clear();
    if (!chat || !row?.isConnected || !current()) return;
    if (draggingTopic) return run(() => moveTopic(chat,row.dataset.dropTopic || null,zone));
    const anchor = row.querySelector("[data-conversation]")?.dataset.conversation;
    const topic = row.dataset.dropTopic || row.closest(".topic")?.querySelector(":scope > [data-drop-topic]")?.dataset.dropTopic || null;
    run(async () => {
      const handled = await moveChat(chat,topic,anchor ? {target:anchor,position:zone} : {});
      if (handled) return;
      if (!current()) return;
      history.querySelector('[data-conversation="'+CSS.escape(chat.id)+'"]')?.scrollIntoView({block:"nearest"});
      notify(anchor ? "Conversation order saved." : "Moved to " + (state.topics.find(t => t.id === topic)?.name || "Recent conversations") + ".");
    });
  }
  history.ondragstart = e => {
    if (!begin(e.target.closest('button[draggable="true"]'))) return e.preventDefault();
    if (group.length > 1) {
      ghost = document.createElement("span");
      ghost.className = "chat-ghost";
      ghost.style.left = "-1000px";
      ghost.textContent = group.length+(draggingTopic ? " topics" : " conversations");
      history.append(ghost);
      e.dataTransfer.setDragImage(ghost,12,12);
    }
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("application/x-module-tutor-chat","move");
  };
  history.ondragover = e => {
    if (!source || pointer != null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = hover(e.target,e.clientY) ? "move" : "none";
  };
  history.ondragleave = e => {
    if (source && !history.contains(e.relatedTarget)) {
      cancelAnimationFrame(frame);
      frame = null;
      resetTarget();
    }
  };
  history.ondrop = e => {
    if (!source || pointer != null) return;
    e.preventDefault();
    hover(e.target,e.clientY);
    finish();
  };
  history.ondragend = clear;
  // Only the handle captures touch gestures. Swiping the title still scrolls.
  history.onpointerdown = e => {
    const handle = e.target.closest(".chat-grip");
    if (!handle || e.button !== 0 || !begin(handle.closest(".history-row").querySelector("[data-conversation],[data-toggle-topic]"))) return;
    e.preventDefault();
    pointer = e.pointerId;
    handle.setPointerCapture(pointer);
    ghost = document.createElement("span");
    ghost.className = "chat-ghost";
    ghost.textContent = group.length > 1 ? group.length+(draggingTopic ? " topics" : " conversations") : draggingTopic ? source.name : source.title;
    (history.closest("dialog") || history).append(ghost);
    ghost.hidden = true;
  };
  history.onpointermove = e => {
    if (pointer !== e.pointerId) return;
    ghost.hidden = false;
    ghost.style.left = Math.max(6,Math.min(innerWidth - ghost.offsetWidth - 6, e.clientX - 30)) + "px";
    ghost.style.top = Math.max(0,e.clientY - 48) + "px";
    hover(document.elementFromPoint(e.clientX,e.clientY),e.clientY);
  };
  history.onpointerup = e => {
    if (pointer !== e.pointerId) return;
    hover(document.elementFromPoint(e.clientX,e.clientY),e.clientY);
    finish();
  };
  history.onlostpointercapture = history.onpointercancel = e => { if (pointer === e.pointerId) clear(); };
  signal.addEventListener("abort",clear,{once:true});
  window.addEventListener("blur",clear,{signal});
}

function bindHistory(m, preview, current) {
  let historySelection = 0;
  const history = $(".history");
  const chosen = new Set();
  let picking = false, busy = false, pivot;
  const bar = document.createElement("section");
  bar.className = "chat-bulk";
  bar.hidden = true;
  bar.setAttribute("aria-label","Selected conversations");
  bar.innerHTML = `<div><strong aria-live="polite"></strong><button data-cancel>Cancel</button></div>
    <div><select aria-label="Move selected conversations"></select><button data-delete-selected>Delete</button></div>`;
  history.before(bar);
  const destination = bar.querySelector("select");
  const deleteSelected = bar.querySelector("[data-delete-selected]");
  const boxes = () => [...history.querySelectorAll(picking==="topics" ? "[data-pick-topic]" : "[data-pick-chat]")];
  const boxId = box => box.dataset.pickTopic || box.dataset.pickChat;
  const visible = () => boxes().map(boxId);
  function syncSelection() {
    const topics = picking === "topics";
    bar.hidden = !picking;
    bar.setAttribute("aria-label",topics ? "Selected topics" : "Selected conversations");
    history.classList.toggle("selecting",!!picking);
    history.classList.toggle("selecting-topics",topics);
    destination.setAttribute("aria-label",topics ? "Move selected topics" : "Move selected conversations");
    destination.options[1].textContent = topics ? "Top level" : "Recent conversations";
    const parents = new Map(state.topics.map(t=>[t.id,t.parent]));
    for (const option of [...destination.options].slice(2)) {
      option.disabled = false;
      if (topics) for (let id=option.value.slice(6); id; id=parents.get(id)) {
        if (chosen.has(id)) { option.disabled=true; break; }
      }
    }
    bar.querySelector("strong").textContent = chosen.size+" selected";
    destination.disabled = deleteSelected.disabled = busy || !chosen.size;
    bar.querySelector("[data-cancel]").disabled = busy;
    for (const box of history.querySelectorAll("[data-pick-topic],[data-pick-chat]")) {
      box.checked = !!picking && topics===!!box.dataset.pickTopic && chosen.has(boxId(box));
      box.closest(".history-row").classList.toggle("picked",box.checked);
    }
  }
  function selectItem(id,range,kind) {
    if (busy || (picking && picking!==kind)) return;
    picking = kind;
    const ids = visible(), a = ids.indexOf(pivot), b = ids.indexOf(id);
    if (b < 0) return;
    if (range && a >= 0) {
      for (const key of ids.slice(Math.min(a,b),Math.max(a,b)+1)) chosen.add(key);
    } else {
      if (chosen.has(id)) chosen.delete(id); else chosen.add(id);
      pivot = id;
    }
    syncSelection();
  }
  function cancelSelection() {
    chosen.clear();
    picking = false;
    pivot = null;
    syncSelection();
  }
  function paint() {
    history.innerHTML = historyMarkup();
    destination.replaceChildren(new Option("Move to…",""),new Option("Recent conversations","recent"),
      ...state.topics.map(t=>new Option(t.name,"topic:"+t.id)));
    destination.options[0].disabled = true;
    syncSelection();
  }
  paint();
  history.addEventListener("refresh-history",paint);
  bar.querySelector("[data-cancel]").onclick = cancelSelection;
  document.addEventListener("keydown",event=>{
    if (picking && !busy && event.key === "Escape") {
      event.preventDefault();
      cancelSelection();
    }
  },{signal:sidebarEvents.signal});
  function groupFor(chat) {
    if (busy || (chat && picking && !chosen.has(chat.id))) return [];
    if (!picking) return [chat];
    const ids = new Set([...visible().filter(id=>chosen.has(id)),...chosen]);
    const byId = new Map((picking==="topics" ? state.topics : state.conversations).map(c=>[c.id,c]));
    return [...ids].map(id=>byId.get(id)).filter(Boolean);
  }
  async function applyTopicSelection(deleting,parent) {
    const ids = groupFor().map(t=>t.id);
    const label = ids.length+" topic"+(ids.length===1?"":"s");
    if (deleting && !confirm("Delete "+label+"? Their chats will move to Recent conversations. Unselected subtopics directly under them will move to the top level. No chats will be deleted.")) return;
    busy = true;
    syncSelection();
    try {
      const result = await api(deleting ? "deleteTopics" : "moveTopics",
        {...scope,topics:ids,...(deleting ? {} : {parent})});
      if (!current()) return;
      if (deleting) {
        removeTopics(chosen);
      } else {
        for (const id of result.roots) byId(id).parent = result.parent;
        const order = new Map(result.order.map((id,i)=>[id,i]));
        state.topics.sort((a,b)=>(order.get(a.id) ?? -1) - (order.get(b.id) ?? -1));
        expand(result.parent);
      }
      cancelSelection();
      refreshTopicOptions();
      paint();
      if (!deleting) history.querySelector('[data-toggle-topic="'+CSS.escape(result.roots[0])+'"]')?.scrollIntoView({block:"nearest"});
      notify(label + (deleting ? " deleted. All conversations kept." : " moved."));
    } finally {
      busy = false;
      if (current()) syncSelection();
    }
  }
  function removeTopics(ids) {
    state.topics = state.topics.filter(t=>!ids.has(t.id));
    for (const id of ids) state.expanded.delete(id);
    for (const t of state.topics) if (ids.has(t.parent)) t.parent = null;
    for (const c of state.conversations) if (ids.has(c.topic)) c.topic = null;
    if (ids.has(state.topic)) {
      state.topic = null;
      $("#new-topic-label")?.remove();
    }
  }
  function refreshTopicOptions() {
    if (!select) return;
    select.replaceChildren(new Option("No topic",""),...state.topics.map(t=>new Option(t.name,t.id)));
    select.value = state.topic || "";
  }
  async function applySelection(deleting, topic=null, placement={}) {
    if (!current() || busy || !chosen.size) return;
    if (picking==="topics") return applyTopicSelection(deleting,topic);
    if ([...chosen].some(id=>workingChats.has(id))) throw Error("Wait for the selected conversations to finish answering.");
    const ids = groupFor().map(c=>c.id);
    const label = ids.length+" conversation"+(ids.length===1?"":"s");
    if (deleting && !confirm("Delete "+label+" from your history? Instructor review records remain until expiry or erasure.")) return;
    busy = true;
    syncSelection();
    try {
      const result = await api(deleting ? "deleteConversations" : "moveConversations",
        {...scope,conversations:ids,...(deleting ? {} : {topic,...placement})});
      if (!current()) return;
      const active = chosen.has(state.conversation);
      if (deleting) {
        state.conversations = state.conversations.filter(c=>!chosen.has(c.id));
      } else {
        const ranks = new Map();
        for (const order of result.orders) order.forEach((id,index)=>ranks.set(id,index));
        for (const chat of state.conversations) {
          if (chosen.has(chat.id)) chat.topic = topic;
          if (ranks.has(chat.id)) chat.sidebarOrder = ranks.get(chat.id);
        }
        state.conversations.sort((a,b)=>(a.sidebarOrder ?? -1)-(b.sidebarOrder ?? -1));
        if (active) {
          state.topic = topic;
          if (select) select.value = topic || "";
        }
        if (topic) {
          expand(topic);
          const peers = state.conversations.filter(c=>c.topic===topic).sort(pinnedFirst);
          const last = peers.findLastIndex(c=>chosen.has(c.id));
          state.expanded.set(topic,Math.max(state.expanded.get(topic),Math.ceil((last+1)/5)*5));
        }
      }
      cancelSelection();
      if (deleting && active) await start(null);
      else paint();
      if (!deleting) history.querySelector('[data-conversation="'+CSS.escape(ids[0])+'"]')?.scrollIntoView({block:"nearest"});
      notify(label + (deleting ? " removed from your history." : " moved."));
    } finally {
      busy = false;
      if (current()) syncSelection();
    }
  }
  deleteSelected.onclick = () => run(()=>applySelection(true));
  destination.onchange = () => {
    const value = destination.value;
    destination.selectedIndex = 0;
    if (value) run(()=>applySelection(false,value==="recent" ? null : value.slice(6)));
  };

  const start = topic => {
    Object.assign(state, { conversation:crypto.randomUUID(), pending:null, editing:null, messages:[], topic });
    if (topic) state.expanded.set(topic, 5);
    return chat(m, preview, state.conversations);
  };
  $("#new-conversation").onclick = () => run(() => start(null));
  async function remove(id) {
    const c = state.conversations.find(item => item.id === id);
    if (workingChats.has(id) || !c || !confirm('Remove “' + c.title + '” from your history? Instructor review records remain until expiry or erasure.')) return;
    await api("deleteConversation", {module:m.id, conversation:id});
    if (!current()) return;
    state.conversations = state.conversations.filter(item => item.id !== id);
    if (id === state.conversation) await start(null);
    else paint();
  }

  history.onclick = event => {
    if (busy) { event.preventDefault(); return; }
    const box = event.target.closest("[data-pick-chat],[data-pick-topic]");
    if (box) return selectItem(boxId(box),event.shiftKey,box.dataset.pickTopic ? "topics" : "chats");
    const b = event.target.closest("button");
    if (!b || !current()) return;
    const {toggleTopic, moreTopic, newTopicChat, conversation} = b.dataset;
    if (b.matches("[data-select-chats],[data-select-topics]")) {
      picking = b.hasAttribute("data-select-topics") ? "topics" : "chats";
      syncSelection();
      return;
    }
    if (conversation && (picking || event.ctrlKey || event.metaKey || event.shiftKey))
      return selectItem(conversation,event.shiftKey,"chats");
    if (toggleTopic && ((picking==="topics" && !event.target.closest("[aria-hidden=true]")) ||
        (!picking && (event.ctrlKey || event.metaKey || event.shiftKey))))
      return selectItem(toggleTopic,event.shiftKey,"topics");
    if (picking && !toggleTopic && !moreTopic) return;
    run(async () => {
      if (b.matches(".history-options")) return openMenu(b.closest(".history-row"));
      if (b.id === "create-topic") return createTopic();
      if (toggleTopic) {
        const topic = byId(toggleTopic);
        if (topic.unread && !state.expanded.has(toggleTopic)) await update(topic,"unread",false);
        if (!current()) return;
        if (state.expanded.has(toggleTopic)) state.expanded.delete(toggleTopic);
        else state.expanded.set(toggleTopic, 5);
        paint();
      } else if (moreTopic) {
        state.expanded.set(moreTopic, state.expanded.get(moreTopic) + 5);
        paint();
      } else if (newTopicChat) await start(newTopicChat);

      else if (conversation) {
        const selection = ++historySelection;
        const selected = state.conversations.find(c=>c.id === conversation);
        if (selected.unread) await update(selected,"unread",false);
        const messages = await api("messages", {module:m.id, conversation, preview});
        if (!current() || selection !== historySelection) return;
        Object.assign(state, { conversation, pending:null, editing:null, messages });
        await chat(m, preview);
      }
    }, b);
  };
  const select = $("#move-topic");
  const byId = id => state.topics.find(t => t.id === id);
  const scope = {module:m.id,preview};
  function expand(id) {
    while (id) {
      if (!state.expanded.has(id)) state.expanded.set(id,5);
      id = byId(id)?.parent;
    }
  }
  bindHistoryDrag(history,current,async (chat,topic,placement) => {
    if (!picking) return moveChat(chat,topic,placement);
    await applySelection(false,topic,placement);
    return true;
  },(item,target,position)=>picking==="topics" ? applySelection(false,target) : moveTopic(item,target,position),groupFor);
  async function moveTopic(item,target,position) {
    if (state.topics.some(t => t.moving)) throw Error("Wait for the previous topic move to finish.");
    item.moving = true;
    try {
      const result = await api("moveTopic",{...scope,item:item.id,target,position});
      if (!current()) return;
      const order = new Map(result.order.map((id,i)=>[id,i]));
      item.parent = result.parent;
      state.topics.sort((a,b)=>(order.get(a.id) ?? -1) - (order.get(b.id) ?? -1));
      expand(item.parent);
      paint();
      history.querySelector('[data-toggle-topic="'+CSS.escape(item.id)+'"]')?.scrollIntoView({block:"nearest"});
      notify(item.name + (position === "inside" ? " moved under " + byId(target).name : " moved") + ".");
    } finally { delete item.moving; }
  }

  async function moveChat(c,topic,placement={}) {
    if (state.conversations.some(item=>item.moving)) throw Error("A move is already in progress.");
    c.moving = true;
    let result;
    try { result = await api("moveConversation",{...scope,conversation:c.id,topic,...placement}); }
    finally { delete c.moving; }
    if (!current()) return;
    c.topic = topic;
    if (result.order) {
      const order = new Map(result.order.map((id,i)=>[id,i]));
      for (const chat of state.conversations) {
        if (order.has(chat.id)) chat.sidebarOrder = order.get(chat.id);
      }
    } else {
      c.sidebarOrder = null;
    }
    state.conversations.sort((a,b)=>(a.sidebarOrder ?? -1) - (b.sidebarOrder ?? -1));
    if (c.id === state.conversation) {
      state.topic = topic;
      if (select) select.value = topic || "";
    }
    if (topic) {
      expand(topic);
      const index = state.conversations.filter(x => x.topic === topic).sort(pinnedFirst).indexOf(c);
      state.expanded.set(topic,Math.max(state.expanded.get(topic),Math.ceil((index+1)/5)*5));
    }
    paint();
  }
  if (select) select.onchange = () => run(async () => {
    try { await moveChat(state.conversations.find(c => c.id === state.conversation), select.value || null); }
    finally { select.value = state.topic || ""; }
  }, select);
  async function update(item,field,value) {
    const kind = item.name !== undefined ? "topic" : "chat";
    await api("updateHistoryItem",{...scope,kind,item:item.id,field,value});
    if (current() && field !== "delete") item[field] = value;
  }
  async function createTopic() {
    const name = prompt("Name your topic (up to 60 characters)")?.trim();
    if (!name) return;
    const topic = await api("createTopic",{...scope,name});
    if (!current()) return;
    state.topics.unshift(topic);
    if (select) select.add(new Option(topic.name,topic.id));
    paint();
    return topic;
  }
  function openMenu(row,point) {
    const anchor = row.querySelector("[data-toggle-topic],[data-conversation]");
    if (!anchor || !current()) return;
    const isTopic = !!anchor.dataset.toggleTopic;
    const item = isTopic ? byId(anchor.dataset.toggleTopic) : state.conversations.find(c=>c.id === anchor.dataset.conversation);
    if (!item) return;
    const parent = isTopic ? item.parent : item.topic;
    const destinations = state.topics.filter(t => {
      if (t.id === parent) return false;
      if (isTopic) for (let p = t; p; p = byId(p.parent)) if (p === item) return false;
      return true;
    });
    if (parent) destinations.unshift({id:null,name:isTopic ? "Top level" : "No topic"});
    destinations.push({id:"",name:"＋ New topic"});
    showHistoryMenu(anchor,point,item,destinations,async (key,value) => {
      if (!current()) return;
      if (key === "export") {
        const rows = await api("messages", {module:m.id,conversation:item.id,preview});
        if (current()) exportChat(rows,item.id);
        return;
      }
      if (key === "delete") {
        if (!isTopic) return remove(item.id);
        if (!confirm('Delete “'+item.name+'”? Its chats will move to Recent conversations and its subtopics will move to the top level.')) return;
        await update(item,"delete",true);
        if (!current()) return;
        removeTopics(new Set([item.id]));
      } else if (key === "rename") {
        const name = prompt(isTopic ? "Rename topic" : "Rename conversation",item.name || item.title)?.trim();
        if (!name) return;
        if (isTopic) {
          await update(item,"name",name);
          if (current() && state.topic === item.id && $("#new-topic-label strong")) $("#new-topic-label strong").textContent = name;
        } else {
          await api("renameConversation",{...scope,conversation:item.id,title:name});
          if (!current()) return;
          item.title = name;
          if (item.id === state.conversation && $("#conversation-title")) $("#conversation-title").elements.title.value = name;
        }
      } else if (key === "destination") {
        if (value === "") {
          const created = await createTopic();
          if (!created) return;
          value = created.id;
        }
        if (!isTopic) return moveChat(item,value);
        await update(item,"parent",value);
        if (current()) expand(value);
      } else if (key === "pin") await update(item,"pinned",!item.pinned);
      else if (key === "read") await update(item,"unread",!item.unread);
      if (!current()) return;
      if (isTopic) refreshTopicOptions();
      paint();
    });
  }
  history.oncontextmenu = event => {
    const row = event.target.closest(".history-row");
    if (!row?.querySelector("[data-toggle-topic],[data-conversation]")) return;
    event.preventDefault();
    if (!picking) openMenu(row,event);
  };

}

function bindQuestionBalance(module, preview, signal) {
  const line = $("#question-balance");
  let timer, sequence = 0;
  async function refresh() {
    clearTimeout(timer);
    const turn = ++sequence;
    if (signal.aborted || document.hidden) return;
    try {
      const {remaining, personalLimit, shared, resetsAt, previewCount, instructorCount} = await api("questionBalance",{module,preview});
      if (signal.aborted || turn !== sequence) return;
      const reset = new Date(resetsAt).toLocaleTimeString(undefined,{hour:"2-digit",minute:"2-digit",timeZoneName:"short"});
      const exempt = preview || Number.isInteger(instructorCount);
      const form = line.closest("form");
      const exhausted = !exempt && remaining <= 0;
      form.dataset.exhausted = String(exhausted);
      const send = form.querySelector("[type=submit]");
      send.disabled = exhausted || $("#question").disabled || form.dataset.busy === "true";
      if (exempt) {
        const name = preview ? "Your preview questions today" : "Your View as Student questions today";
        line.textContent = name + ": " + (preview ? previewCount : instructorCount).toLocaleString("en-IE") +
          " · Excluded from personal and module quotas";
        line.dataset.level = "normal";
        line.title = "Daily reset at " + reset;
        timer = setTimeout(refresh, Math.max(5000, Math.min(120000, resetsAt - Date.now() + 500)));
        return;
      }
      const label = remaining === 1 ? "question" : "questions";
      line.textContent = shared
        ? `${remaining} ${label} left for the whole module today`
        : `${remaining} of ${personalLimit} questions left today`;
      line.dataset.level = remaining <= 3 ? "critical" : remaining <= 10 ? "low" : "normal";
      if (remaining <= 5 || shared) line.textContent += " · Resets at " + reset;
      line.title = "Daily reset at " + reset;
      timer = setTimeout(refresh, Math.max(5000, Math.min(120000, resetsAt - Date.now() + 500)));
    } catch {
      if (signal.aborted || turn !== sequence) return;
      line.textContent = preview ? "Preview count temporarily unavailable" : "Question balance temporarily unavailable";
      line.removeAttribute("title");
      timer = setTimeout(refresh,60000);
    }
  }
  signal.addEventListener("abort",()=>clearTimeout(timer),{once:true});
  document.addEventListener("visibilitychange",refresh,{signal});
  window.addEventListener("focus",refresh,{signal});
  refresh();
  return refresh;
}

// A pinned sources panel can follow the messages on small screens.
function replyEnd(transcript) {
  const end = transcript.scrollHeight - transcript.clientHeight;
  if (!transcript.querySelector(".sources")) return end;
  const remaining = transcript.querySelector("#messages").getBoundingClientRect().bottom
    - transcript.getBoundingClientRect().bottom;
  return Math.max(0, Math.min(end, transcript.scrollTop + remaining));
}

function trackReply(transcript, signal) {
  let following = true;
  let lastTop = transcript.scrollTop;
  function readScroll() {
    const top = transcript.scrollTop;
    if (top < lastTop && top < replyEnd(transcript) - 1) following = false;
    if (top > lastTop && top >= replyEnd(transcript) - 1) following = true;
    lastTop = top;
  }
  function advance() {
    if (following) transcript.scrollTop = replyEnd(transcript);
    lastTop = transcript.scrollTop;
  }
  transcript.addEventListener("scroll", readScroll, {passive:true, signal});
  advance();
  return {
    render(update) {
      // Check for scrolling before painting even if the scroll event is still queued.
      readScroll();
      update();
      advance();
    },
    position() {
      readScroll();
      if (following) return {following};
      const draft = transcript.querySelector(".streaming .tutor-prose");
      const readingDraft = draft && draft.getBoundingClientRect().top < transcript.getBoundingClientRect().bottom;
      const anchor = readingDraft ? draft : transcript.querySelector(".question");
      return {following, top:transcript.scrollTop, offset:anchor?.getBoundingClientRect().top, readingDraft};
    },
    stop() { transcript.removeEventListener("scroll", readScroll); },
  };
}

async function chat(m, preview = false, recent = null, replyPosition = null) {
  const config = preview ? m.draft : m.published;
  if (!config) throw Error("This tutor is not published.");
  if (state.chatModule !== m.id || state.preview !== preview) {
    state.reportReturn=null;
    state.conversation = crypto.randomUUID();
    state.messages = [];
    state.topic = null;
    state.topics = [];
    state.expanded = new Map();
    pinnedSource=null;
    state.chatModule = m.id;
    state.preview = preview;
    state.pending = null;
    state.editing = null;
  }
  // Responses can arrive after a route change or a new chat in the same module.
  const route = renderSequence, view = ++chatGeneration, conversation = state.conversation;
  const current = () => route === renderSequence && view === chatGeneration && conversation === state.conversation;
  sidebarEvents.abort();
  // A transient history failure must not discard a completed reply or lock the composer.
  if (!recent && !m.paused && (preparedChat?.module !== m.id ||
      preparedChat.preview !== preview || preparedChat.until < Date.now())) {
    const attempt = {module:m.id, preview, until:Date.now()+240000};
    preparedChat = attempt;
    // Let the user type immediately while the server loads course passages.
    api("prepareChat", {module:m.id, preview}).catch(() => {
      if (preparedChat === attempt) preparedChat = null;
    });
  }
  let conversations = [];
  try {
    const result = recent ?? await api("conversations", { module: m.id, preview, includeTopics:true });
    if (!current()) return;
    conversations = Array.isArray(result) ? result : result.conversations;
    if (result.topics) state.topics = result.topics;
  }
  catch (error) {
    if (!current()) return;
    notify("Recent conversations could not be loaded. " + error.message);
  }
  if (!current()) return;
  state.conversations = conversations.filter(c => Boolean(c.preview) === preview);
  const currentConversation = state.conversations.find(c => c.id === state.conversation);
  if (currentConversation) state.topic = currentConversation.topic || null;
  const topicName = state.topics.find(t => t.id === state.topic)?.name;
  shell(
    `<div class="chat-layout"><section class="chat"><header class="topline"><div><h1>${esc(config.title)}</h1><p class="muted">Your course tutor · Instructor: ${esc(m.instructor)}</p></div><span class="pill">Based on module materials</span></header>${preview ? `<div class="warning">Instructor draft preview. Preview questions are tracked separately and may incur provider charges. <a href="#/admin/${m.id}/publish">Return to publication</a></div>` : ""}${m.paused ? '<div class="warning">Your instructor has paused this tutor.</div>' : ""}${currentConversation ? `<details class="chat-details"><summary>Conversation settings</summary><form id="conversation-title" class="conversation-title"><label>Conversation title<input name="title" maxlength="90" required value="${esc(currentConversation.title)}"></label><button type="submit">Save title</button></form><label class="chat-topic">Topic<select id="move-topic"><option value="">No topic</option>${state.topics.map(t => `<option value="${esc(t.id)}" ${t.id === state.topic ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select></label></details>` : topicName ? `<p id="new-topic-label" class="muted">New chat in <strong>${esc(topicName)}</strong></p>` : ""}<div class="starters"><button data-starter="Explain the concept of " data-template>Explain a concept</button><button data-starter="Give me a hint about " data-template>Give me a hint</button><button data-starter="Quiz me on " data-template>Quiz me</button></div><div id="messages" class="messages" aria-live="polite">${state.messages.length ? "" : `<div class="empty"><h2>${esc(config.name)}</h2><p>${esc(config.welcome)}</p>${config.starters.map((q) => `<button data-starter="${esc(q)}">${esc(q)}</button>`).join(" ")}</div>`}${state.messages.map((r) => messageMarkup(r)).join("")}</div>${state.editing ? `<div class="warning" role="status">Editing your question. Save & regenerate replaces its answer and removes later exchanges from your chat. Reattach any document needed for the new answer.<div class="actions"><button id="cancel-edit" type="button">Cancel edit</button></div></div>` : ""}${composer(m.paused, preview)}<p class="ai-note">AI can make mistakes. Check the cited sources.</p></section></div>`,
    m,
    true,
  );
  document.querySelectorAll("[data-starter]").forEach(
    (b) =>
      (b.onclick = () => {
        if (sending || state.pending || m.paused) return;
        const draft = box.value.trim();
        const topic = draft.replace(/^(?:Explain the concept of|Give me a hint about|Quiz me on)(?:\s+|$)/i, "");
        if (!b.hasAttribute("data-template") && topic) return notify("Finish or clear your draft first.");
        box.value = b.dataset.starter + (b.hasAttribute("data-template") ? topic : "");
        fitQuestion();
        $("#question").focus();
      }),
  );
  bindAttachments();
  const { signal } = sidebarEvents;
  const refreshBalance = bindQuestionBalance(m.id, preview, signal);
  const box = $("#question"), status = $("#voice-status"), button = $("#dictate");
  const dock = box.closest(".composer-dock");
  dock.append($(".ai-note"));
  const transcript = document.createElement("div");
  transcript.className = "chat-scroll";
  transcript.tabIndex = 0;
  transcript.setAttribute("role", "region");
  transcript.setAttribute("aria-label", "Conversation");
  const chatPanel = dock.parentElement;
  while (chatPanel.firstChild !== dock) transcript.append(chatPanel.firstChild);
  dock.before(transcript);
  const jump = dock.querySelector(".jump-latest");
  function updateJump() {
    jump.hidden = transcript.scrollTop >= replyEnd(transcript) - 1 ||
      !transcript.querySelector(".answer, #thinking");
  }
  transcript.addEventListener("scroll", updateJump, {passive:true, signal});
  jump.onmousedown = e => e.preventDefault();
  jump.onclick = () => {
    if (document.activeElement !== box) transcript.focus({preventScroll:true});
    transcript.scrollTop = replyEnd(transcript);
    updateJump();
  };
  // Keep the last line in sight as a draft grows, without jumping while reading older replies.
  let previousHeight = transcript.clientHeight;
  const followBottom = new ResizeObserver(() => {
    const height = transcript.clientHeight;
    if (height < previousHeight && transcript.scrollTop + previousHeight >= transcript.scrollHeight - 2)
      transcript.scrollTop = transcript.scrollHeight;
    previousHeight = height;
    updateJump();
  });
  followBottom.observe(transcript);
  followBottom.observe($("#messages"));
  signal.addEventListener("abort", () => followBottom.disconnect(), {once:true});
  // Some mobile keyboards shrink only the visual viewport.
  const viewport = window.visualViewport;
  function positionQuestion() {
    const gap = document.activeElement === box && viewport?.scale === 1
      ? Math.max(0, Math.round(innerHeight - viewport.height - viewport.offsetTop)) : 0;
    dock.style.setProperty("--keyboard-gap", gap + "px");
  }
  viewport?.addEventListener("resize", positionQuestion, {signal});
  viewport?.addEventListener("scroll", positionQuestion, {signal});
  box.addEventListener("focus", positionQuestion);
  box.addEventListener("blur", positionQuestion);
  function fitQuestion() {
    box.style.height = "auto";
    box.style.height = box.scrollHeight + "px";
  }
  box.addEventListener("input", fitQuestion);
  window.addEventListener("resize", fitQuestion, {signal});
  requestAnimationFrame(fitQuestion);
  let recording = null, sending = false;
  box.addEventListener("keydown", e => {
    if (e.key !== "Enter" || e.shiftKey || e.isComposing || e.keyCode === 229 ||
        e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    if (!e.repeat && !sending && !m.paused && !box.readOnly && box.value.trim()) box.form.requestSubmit();
  });
  box.setAttribute("enterkeyhint", "send");
  box.title = "Enter to send · Shift+Enter for a new line";
  function lockComposer(locked) {
    box.readOnly = locked;
    document.querySelectorAll("#add-file, #student-file, #remove-file, #voice-file, #dictate, [data-picker], [data-starter], #cancel-edit, [data-delete-request], [data-edit-request], #conversation-title button").forEach(control => {
      control.disabled = locked || m.paused;
    });
  }
  function showRetry() {
    lockComposer(true);
    box.value = state.pending.question;
    const file = state.pending.attachments[0];
    if (file) {
      $("#remove-file").hidden = false;
      $("#remove-file").textContent = file.filename;
      $("#remove-file").setAttribute("aria-label", "Attached for retry: " + file.filename);
      $("#remove-file").title = "Attached for retry";
    }
    status.textContent = "The request may still complete. Resend the same question to check its status, or start a new conversation.";
  }
  $("#voice-file").onchange = e => run(async () => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) throw Error("Recording exceeds 2 MB.");
    status.textContent = "Transcribing recording…";
    const mime = file.type.split(";")[0].replace("audio/x-wav", "audio/wav");
    try {
      const audio = await blobBase64(file);
      if (!current() || box.readOnly) return;
      const result = await api("transcribe", { module: m.id, preview, mime, audio });
      if (!current() || box.readOnly) return;
      box.value = (box.value + " " + result.text).trim(); fitQuestion(); box.focus();
      status.textContent = "Review or edit your transcript, then send.";
    } catch (error) { if (!current()) return; status.textContent = "Transcription failed. Please try again or type your question."; throw error; }
    finally { e.target.value = ""; }
  });
  $("#dictate").onclick = () => run(async () => {
    if (recording) { recording.stop(); return; }
    if (m.paused) throw Error("Your instructor has paused this tutor.");
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw Error("Voice input is unavailable in this browser. Please type your question.");
    button.disabled = true;
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    finally { if (current() && !box.readOnly) button.disabled = false; }
    const release = () => stream.getTracks().forEach(t => t.stop());
    if (!current() || box.readOnly) return release();
    const mime = ["audio/webm", "audio/mp4", "audio/ogg"].find(t => MediaRecorder.isTypeSupported(t));
    if (!mime) { release(); throw Error("Unsupported recording format. Please type your question."); }
    let recorder;
    try { recorder = new MediaRecorder(stream, { mimeType: mime }); }
    catch (error) { release(); throw error; }
    recording = recorder;
    const parts = []; let bytes = 0;
    recorder.ondataavailable = e => { parts.push(e.data); bytes += e.data.size; if (bytes >= 1900000 && recorder.state === "recording") recorder.stop(); };
    const timer = setTimeout(() => { if (recorder.state === "recording") recorder.stop(); }, 60000);
    const cancelRecording = () => {
      clearTimeout(timer);
      release();
      if (recorder.state === "recording") recorder.stop();
    };
    signal.addEventListener("abort", cancelRecording, { once: true });
    recorder.onstop = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancelRecording);
      recording = null;
      if (signal.aborted) return;
      release();
      if (!current() || box.readOnly) return;
      button.setAttribute("aria-pressed", "false"); button.title = button.ariaLabel = "Speak your question"; button.disabled = true; status.textContent = "Transcribing…";
      run(async () => {
        try {
          const audio = await blobBase64(new Blob(parts, { type: mime }));
          if (!current() || box.readOnly) return;
          const result = await api("transcribe", { module: m.id, preview, mime, audio });
          if (!current() || box.readOnly) return;
          box.value = (box.value + " " + result.text).trim(); fitQuestion(); box.focus();
          status.textContent = "Review or edit your transcript, then send.";
        } catch (error) { if (!current()) return; status.textContent = "Transcription failed. Please try again or type your question."; throw error; }
        finally { if (current() && !box.readOnly) button.disabled = false; }
      });
    };
    try { recorder.start(1000); }
    catch (error) {
      signal.removeEventListener("abort", cancelRecording);
      cancelRecording();
      recording = null;
      throw error;
    }
    button.setAttribute("aria-pressed", "true"); button.title = button.ariaLabel = "Stop recording";
    $("#voice-status").textContent = "Listening… Stop when finished (maximum 60 seconds). Audio will be sent to OpenAI. Your instructor can review the submitted text.";
  });
  bindHistory(m, preview, current);
  $("#ask").onsubmit = (e) => {
    e.preventDefault();
    run(async () => {
      if (!current() || sending || m.paused || box.form.dataset.exhausted === "true") return;
      if (recording) throw Error("Stop recording before sending a question.");
      const question = state.pending?.question || box.value.trim();
      if (/^(?:Explain the concept of|Give me a hint about|Quiz me on|Quiz me|Explain a concept|Give me a hint)[:?!.]*$/i.test(question) && !$("#student-file").files.length && !state.pending) {
        box.focus();
        throw Error("Add a topic or problem before sending.");
      }
      if (!question || question.length > 4000) throw Error("Enter a question of 1 to 4,000 characters.");
      const request = state.pending?.request || crypto.randomUUID();
      let attachments = state.pending?.attachments || [];
      const file = $("#student-file").files[0];
      if (!state.pending && file) {
        if (!file.size) throw Error("Choose a non-empty document or screenshot.");
        if (file.name.length > 150) throw Error("Shorten the attachment filename to 150 characters or fewer.");
        if (!/\.(pdf|docx|pptx|txt|md|png|jpe?g)$/i.test(file.name)) throw Error("Attach a PDF, DOCX, PPTX, TXT, MD, PNG or JPEG file.");
        if (file.size > 4 * 1024 * 1024) throw Error("Attachment exceeds 4 MB.");
      }
      const replaces = state.pending?.replaces || state.editing || null;
      sending = true;
      let accepted = false;
      const messages = $("#messages");
      const welcome = messages.querySelector(".empty");
      welcome?.remove();
      sourceSequence++;
      if (!pinnedSource) clearSources();
      box.value = "";
      fitQuestion();
      const sendButton = $("#ask [type=submit]");
      box.form.dataset.busy = "true";
      sendButton.disabled = true;
      $("#remove-file").hidden = true;
      const submittedAt = Date.now();
      messages.insertAdjacentHTML("beforeend", questionMarkup({id:request, question, at:submittedAt, attachments: file ? [file] : attachments}));
      const pendingQuestion = messages.lastElementChild;
      lockComposer(true);
      status.textContent = "";
      const stopThinking = showThinking(question, Boolean(file || attachments.length), signal);
      const tracking = trackReply(transcript, signal);
      const draft = document.createElement("article");
      draft.className = "answer streaming";
      draft.dir = "auto";
      draft.setAttribute("aria-live", "off");
      draft.setAttribute("aria-busy", "true");
      let partial = "", frame = 0;
      function appendAnswer(delta) {
        if (!current() || signal.aborted || !delta) return;
        partial += delta;
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (!current() || signal.aborted) return;
          tracking.render(() => {
            if (!draft.isConnected) {
              stopThinking();
              messages.append(draft);
            }
            draft.innerHTML = prose(partial);
          });
        });
      }
      workingChats.set(conversation, {id:conversation, module:m.id, uid:state.user.uid, preview,
        topic:state.topic, title:question.slice(0,90), temporary:true});
      const refreshHistory = () => {
        if (route === renderSequence) $(".history")?.dispatchEvent(new Event("refresh-history"));
      };
      try {
        refreshHistory();
        if (!state.pending && file) {
          attachments = [{ filename: file.name, data: await blobBase64(file) }];
          if (!current()) return;
        }
        state.pending = { request, question, attachments, replaces };
        const r = await askTutor({
          ...(state.topic ? {topic:state.topic} : {}),
          module: m.id,
          conversation,
          request,
          question,
          attachments,
          ...(replaces ? { replaces } : {}),
          preview,
        }, appendAnswer);
        if (!current()) return;
        accepted = true;
        if (r.status === "pending") throw Error("The tutor is still preparing the answer.");
        // The server returns the saved answer. Do not fetch the whole history twice
        // before displaying it. Reopening a thread still reads the canonical records.
        const editIndex = replaces ? state.messages.findIndex(x=>x.id===replaces) : -1;
        const immediate = r.status==="completed" && !r.error && (!replaces || editIndex>=0);
        let recent = null;
        if (immediate) {
          const before = editIndex>=0 ? state.messages.slice(0,editIndex) : state.messages;
          state.messages = [...before.filter(x=>x.id!==request), {...r, at:r.at ?? submittedAt, question, id:request}];
          const title = currentConversation?.title || question.slice(0,90);
          recent = currentConversation?.sidebarOrder != null
            ? state.conversations
            : [{...currentConversation, id:conversation,title,preview,topic:state.topic}, ...state.conversations.filter(x=>x.id!==conversation)];
        } else {
          const messages = await api("messages", { module: m.id, conversation, preview });
          if (!current()) return;
          state.messages = messages;
        }
        state.editing = null;
        state.pending = null;
        await chat(m, preview, recent, r.error ? null : tracking.position());
        if (r.error && route === renderSequence && conversation === state.conversation)
          notify(r.error.message + (replaces ? " Your original exchange is unchanged." : ""));
      } catch (error) {
        if (!current()) return;
        sending = false;
        refreshBalance();
        box.value = question;
        fitQuestion();
        if (welcome) messages.prepend(welcome);
        const code = error.code?.replace(/^functions\//, "");
        const rejected = ["invalid-argument", "failed-precondition", "permission-denied", "unauthenticated", "resource-exhausted", "not-found", "aborted"].includes(code);
        if (!state.pending || (!accepted && rejected)) {
          state.pending = null;
          lockComposer(false);
          $("#student-file").onchange();
          throw error;
        }
        showRetry();
        throw Error(
          `${error.message} Your question remains in the box. Submitting it again uses the same request ID.`,
        );
      } finally {
        workingChats.delete(conversation);
        tracking.stop();
        refreshHistory();
        cancelAnimationFrame(frame);
        box.form.dataset.busy = "false";
        sendButton.disabled = m.paused || box.form.dataset.exhausted === "true";
        pendingQuestion.remove();
        draft.remove();
        stopThinking();
      }
    });
  };
  const layout = $(".chat-layout");
  // On smaller screens the sources scroll with the answer, above the form.
  const stackedSources = matchMedia("(max-width:1050px)");
  function placeSources() {
    const panel = layout.querySelector(".sources");
    if (!panel) return;
    if (stackedSources.matches) transcript.append(panel);
    else layout.append(panel);
  }
  stackedSources.addEventListener("change", placeSources, {signal});
  function clearSources() {
    layout.querySelector(".sources")?.remove();
    layout.querySelector(".sources-divider")?.remove();
  }
  function bindSourcesDivider() {
    const divider = document.createElement("div");
    divider.className = "sources-divider";
    divider.tabIndex = 0;
    divider.title = "Drag to resize Sources";
    divider.setAttribute("role","separator");
    divider.setAttribute("aria-label","Resize Sources");
    divider.setAttribute("aria-orientation","vertical");
    const panel = layout.querySelector(".sources");
    panel.before(divider);
    placeSources();
    const resize = width => {
      const percent = Math.max(25,Math.min(55,100 * width / layout.clientWidth));
      layout.style.setProperty("--sources-width", percent + "%");
      divider.setAttribute("aria-valuenow",Math.round(percent));
    };
    divider.setAttribute("aria-valuemin","25");
    divider.setAttribute("aria-valuemax","55");
    divider.setAttribute("aria-valuenow",parseFloat(layout.style.getPropertyValue("--sources-width")) || 32);
    let origin, initial;
    divider.onpointerdown = e => {
      if (e.button !== 0) return;
      e.preventDefault();
      origin = e.clientX;
      initial = panel.offsetWidth;
      divider.setPointerCapture(e.pointerId);
    };
    divider.onpointermove = e => {
      if (divider.hasPointerCapture(e.pointerId)) resize(initial + origin - e.clientX);
    };
    divider.onkeydown = e => {
      if (!["ArrowLeft","ArrowRight"].includes(e.key)) return;
      e.preventDefault();
      resize(panel.offsetWidth + (e.key === "ArrowLeft" ? 24 : -24));
    };
  }
  let sourceTrigger;
  const pinned = state.messages.find(r=>r.id===pinnedSource && r.sources?.length);
  if (pinned) {
    layout.insertAdjacentHTML("beforeend", answerSources(pinned));
    bindSourcesDivider();
    sourceTrigger = [...layout.querySelectorAll(".source-chip")].find(b=>b.dataset.request===pinned.id);
  } else pinnedSource=null;
  layout.addEventListener("click", event => {
    const pin = event.target.closest(".pin-source");
    if (pin) {
      pinnedSource = pinnedSource ? null : layout.querySelector(".source-card").dataset.request;
      pin.setAttribute("aria-pressed",String(!!pinnedSource));
      return;
    }
    if (event.target.closest(".close-sources")) {
      pinnedSource=null;
      sourceSequence++;
      clearSources();
      (sourceTrigger || box).focus({preventScroll:true});
      if (matchMedia("(max-width:1050px)").matches)
        (sourceTrigger || box).scrollIntoView({block:"center"});
      return;
    }
    const button = event.target.closest("[data-source]");
    if (!button) return;
    const {request, source} = button.dataset;
    if (button.matches(".source-card"))
      return run(() => showSource(m.id, conversation, request, source));
    const answer = state.messages.find(r => r.id === request);
    if (!answer) return;
    sourceSequence++;
    sourceTrigger = button;
    if (pinnedSource) pinnedSource = request;
    const top = button.getBoundingClientRect().top;
    clearSources();
    layout.insertAdjacentHTML("beforeend", answerSources(answer));
    bindSourcesDivider();
    const card = [...layout.querySelectorAll(".source-card")].find(b => b.dataset.source === source);
    if (!card) return;
    card.focus({preventScroll:true});
    if (matchMedia("(min-width:1051px)").matches) {
      transcript.scrollBy(0, button.getBoundingClientRect().top - top);
      card.closest(".sources").scrollTop = card.offsetTop - 60;
    } else card.scrollIntoView({block:"center"});
  });
  $("#messages").addEventListener("click", event => {
    const button = event.target.closest("[data-copy-question]");
    if (!button) return;
    const text = button.closest(".question").querySelector(".question-text").textContent;
    run(async () => {
      await navigator.clipboard.writeText(text);
      notify("Question copied.");
    }, button);
  });
  document.querySelectorAll("[data-copy]").forEach(b=>b.onclick=()=>run(async()=>{
    const record = state.messages.find(r=>r.id===b.dataset.copy);
    await navigator.clipboard.writeText([record.answer,record.example].filter(Boolean).join("\n\n"));
    notify("Answer copied.");
  },b));
  document.querySelectorAll("[data-learn]").forEach(b=>b.onclick=()=>{
    if (sending || state.pending || state.editing || m.paused) return;
    if (box.value.trim()) return notify("Finish or clear your draft first.");
    box.value=b.dataset.learn;
    fitQuestion();
    box.focus();
  });
  function displayRatings() {
    const ratings=new Map(state.messages.map(r=>[r.id,r.feedback?.rating]));
    document.querySelectorAll("[data-feedback]").forEach(b=>{
      b.setAttribute("aria-pressed",String(ratings.get(b.dataset.request)===b.dataset.feedback));
      b.title=b.getAttribute("aria-label");
    });
  }
  document.querySelectorAll("[data-report]").forEach(b=>b.onclick=()=>{
    if (!current() || sending) return;
    if (recording) return notify("Please stop recording first.");
    state.reportReturn={conversation,request:b.dataset.report,draft:$("#question").value,file:$("#student-file").files[0]};
    location.hash="/feedback/"+m.id+"/"+(preview?"preview":"t")+"/"+conversation+"/"+b.dataset.report;
  });
  displayRatings();
  document.querySelectorAll("[data-feedback]").forEach(
    (b) =>
      (b.onclick = () =>
        run(async () => {
          const result = await api("feedback", {
            module: m.id,
            conversation,
            request: b.dataset.request,
            rating: b.dataset.feedback,
          });
          if (!current()) return;
          const record=state.messages.find(r=>r.id===b.dataset.request);
          if(record)record.feedback={rating:b.dataset.feedback};
          displayRatings();
          notify(result?.applied
            ? "Rating saved. It will help rank sources for similar questions in this "+(preview?"preview.":"module.")
            : "Rating saved for instructor review.");
        }, b)),
  );
  const titleForm = $("#conversation-title");
  if (titleForm) titleForm.onsubmit = e => {
    e.preventDefault();
    run(async () => {
      if (!current() || sending) return;
      await api("renameConversation", { module: m.id, conversation, title: titleForm.elements.title.value.trim() });
      if (!current() || sending) return;
      await chat(m, preview);
      if (route === renderSequence && conversation === state.conversation) notify("Conversation title saved.");
    }, e.submitter);
  };
  document.querySelectorAll("[data-edit-request]").forEach(b => b.onclick = () => run(async () => {
    if (!current() || sending) return;
    if (state.pending) throw Error("Retry the pending question before editing another exchange.");
    state.editing = b.dataset.editRequest;
    await chat(m, preview);
    if (route === renderSequence && conversation === state.conversation) $("#question")?.focus();
  }));
  document.querySelectorAll("[data-delete-request]").forEach(b => b.onclick = () => run(async () => {
    if (!current() || sending) return;
    await api("deleteExchange", { module: m.id, conversation, request: b.dataset.deleteRequest });
    if (!current() || sending) return;
    const messages = await api("messages", { module: m.id, conversation, preview });
    if (!current() || sending) return;
    state.messages = messages;
    state.editing = null;
    await chat(m, preview);
  }, b));
  if ($("#cancel-edit")) $("#cancel-edit").onclick = () => { state.editing = null; run(() => chat(m, preview)); };

  if (state.pending) showRetry();
  else if (state.editing) $("#question").value = state.messages.find(r => r.id === state.editing)?.question || "";
  if (state.reportReturn?.conversation===conversation) {
    const {draft,request,file}=state.reportReturn;
    state.reportReturn=null;
    if (draft) $("#question").value=draft;
    if (file) {
      const transfer=new DataTransfer();
      transfer.items.add(file);
      $("#student-file").files=transfer.files;
      $("#student-file").onchange();
    }
    const target=[...document.querySelectorAll("[data-report]")].find(b=>b.dataset.report===request);
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:"center"});
  } else if (replyPosition) {
    if (replyPosition.following) transcript.scrollTop = replyEnd(transcript);
    else {
      const anchor = transcript.querySelector(replyPosition.readingDraft
        ? ".answer:last-child .tutor-prose" : ".question");
      transcript.scrollTop = anchor && replyPosition.offset != null
        ? transcript.scrollTop + anchor.getBoundingClientRect().top - replyPosition.offset : replyPosition.top;
    }
  } else if (state.messages.length || state.editing) {
    const target=state.editing ? box : $("#messages .answer:last-child");
    if(target)target.scrollIntoView({block:state.editing?"center":"start"});
  } else if (recent === null) {
    transcript.scrollTop = 0;
  }
}
function englishMarkup(r) {
  if (!r.questionEnglish && !r.answerEnglish) return "";
  // Old records may contain an English paraphrase or spelling correction.
  // The original answer is authoritative when its English copy is identical.
  const normal = s => (s || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu,"");
  if (/^en(?:-|$)/i.test(r.questionLanguage || "")) return "";
  const translatedQ = r.questionEnglish && normal(r.question)!==normal(r.questionEnglish);
  const translatedA = r.answerEnglish && normal(r.answer)!==normal(r.answerEnglish);
  if (r.answerEnglish && !translatedA) return "";
  if (!translatedA && !translatedQ) return "";
  return '<details class="english"><summary>English translation</summary>' +
    (translatedQ ? '<p dir="auto">'+esc(r.questionEnglish)+'</p>' : "") +
    (translatedA ? prose(r.answerEnglish) : "") + '</details>';
}
async function blobBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(Error("Unable to read file or recording."));
    reader.readAsDataURL(blob);
  });
}
const questionTime = new Intl.DateTimeFormat("en-GB", {dateStyle:"medium", timeStyle:"short"});
function questionMarkup(r) {
  const date = new Date(r.at ?? NaN);
  const time = Number.isFinite(date.getTime())
    ? `<time datetime="${date.toISOString()}">${questionTime.format(date)}</time>` : "";
  const files = (r.attachments || []).map(f => `<small> · ${esc(f.filename)} (student upload)</small>`).join("");
  return `<div class="question" dir="auto"><span class="question-text">${esc(r.question)}</span>${files}<div class="question-actions" dir="ltr">
    ${time}
    <button type="button" data-copy-question aria-label="Copy question" title="Copy question">${menuIcon("copy")}</button>
    <button type="button" data-edit-request="${esc(r.id)}" aria-label="Edit question" title="Edit question">${menuIcon("rename")}</button>
    <button type="button" data-delete-request="${esc(r.id)}" aria-label="Delete exchange" title="Delete exchange">${menuIcon("delete")}</button>
  </div></div>`;
}
function messageMarkup(r) {
  return `${questionMarkup(r)}${englishMarkup(r)}<article class="answer" dir="auto"><div class="tutor-label">${menuIcon("book")} Module Tutor</div>${prose(r.answer || r.error?.message || (r.status === "pending" ? "Preparing your answer…" : "No answer was produced."))}${r.example ? `<div class="example"><strong>Generated practice example</strong>${prose(r.example)}</div>` : ""}<div>${sourceChips(r)}</div>${r.status==="completed"?"":`<small>${esc(r.status)}</small>`}
    <div class="feedback">
      ${r.answer ? `<button data-copy="${esc(r.id)}" aria-label="Copy answer" title="Copy answer">${menuIcon("copy")}</button>` : ""}
      <button data-feedback="helpful" data-request="${esc(r.id)}" aria-label="Helpful response">${menuIcon("like")}</button>
      <button data-feedback="unhelpful" data-request="${esc(r.id)}" aria-label="Not helpful">${menuIcon("like")}</button>
      ${r.status==="pending"?"":`<button type="button" data-report="${esc(r.id)}" title="Report an issue" aria-label="${r.report ? "View report" : "Report an issue"}">${r.report ? "View report" : menuIcon("flag")}</button>`}
    </div>
    ${r.answer && r===state.messages.at(-1) && !state.editing ? `<div class="learn">${["Explain more simply","Give me an example","Quiz me on this"].map(label=>`<button data-learn="${label}">${label}</button>`).join("")}</div>` : ""}</article>`;
}
function privacy(m, preview = false) {
  const c = preview ? m.draft : cfg(m);
  shell(
    `<article class="privacy"><a href="#/${preview ? "preview" : "t"}/${m.id}">← Return to tutor</a><h1>Your questions & privacy</h1><h2>What is recorded</h2><p>Your question, tutor response, authenticated student ID, module and conversation identifiers, timestamp, request status, model and configuration versions, retrieved source excerpts, response time, returned token usage and feedback. If you submit a report, the module team can see the linked exchange and respond in your chat. If you request an email reply, your verified address is included in the report. We do not save hidden model reasoning or provider secrets in conversation records.</p><h2>Who can review it</h2><p>Module instructors, authorised collaborators and platform administrators can see whether you have opened this tutor, even if you have not asked a question. Your enrolment records the dates and times of your first and most recent tutor access. Instructors can export these times in participation reports. They can also see your Google display name, daily question counts and the questions and answers associated with your name for each date while those conversations are retained. The list resets at midnight UTC.</p><p>You can see your own history. Your topic names are private to your account within this tutor. The module owner and explicitly authorized collaborators can review module conversations to improve teaching. Platform administrators have explicit audited administrative privileges. Students cannot see one another’s conversations.</p><h2>Retention & deletion</h2><p>This module retains conversation records for ${c.retentionDays || 90} days after last activity; daily maintenance removes expired conversations. Deleting a conversation or an exchange removes it from your chat. Original and superseded exchanges remain in instructor review records until expiry or erasure. Authorized instructors and administrators can permanently delete a conversation for everyone. You can export your questions or request permanent erasure below. Your instructor reviews erasure requests. Minimal audit metadata is retained for 365 days.</p><h2>What goes to the provider</h2><p>Voice recordings are sent to OpenAI for transcription; this app does not save audio. Original submitted text and English translations are retained with the conversation. Student documents are used for the attached question only; cited excerpts are retained and visible to authorized instructors, while the original file is not saved. The configured primary and backup providers may receive student questions, supporting excerpts and tutor instructions. OpenAI connections may also receive extracted text for embeddings. Direct student names and email addresses are not added to model prompts. Do not include unnecessary personal or sensitive data in your question. Provider retention depends on the service and account settings. <a href="https://developers.openai.com/api/docs/guides/your-data" target="_blank" rel="noopener">OpenAI data controls</a> describe applicable abuse monitoring and account-specific controls.</p><h2>How answers work</h2><p>Answers are generated from selected active module excerpts; the full collection is not sent with every question. Sources are checked against retrieved evidence, but citation relevance and factual accuracy are not guaranteed. Generated practice examples, when enabled by your instructor, are labelled separately. No conversations are automatically used for training or fine-tuning and published instructions are never automatically rewritten.</p><div class="actions"><button id="export-private">Download my conversations (CSV)</button><button id="erasure">Request permanent erasure</button></div></article>`,
    m,
  );
  $("#export-private").onclick = () => run(() => downloadExport(m.id));
  $("#erasure").onclick = () =>
    run(async () => {
      await api("requestDeletion", { module: m.id });
      notify("Your erasure request has been recorded for instructor review.");
    });
}
let renderSequence = 0;
function openStudent(m) {
  history.pushState(null, "", studentHref(m));
  run(render);
}
async function render() {
  if (location.hash === "#/") history.replaceState(null, "", tutorRoot);
  if (!state.user) return login();
  const seq = ++renderSequence;
  const [kind, moduleId, tab, chatId, requestId] = location.hash.replace(/^#\//, "").split("/");
  const direct = /^\/ai-tutor\/([a-z0-9][a-z0-9_-]{0,63})\/?$/i.exec(location.pathname);
  if (studentView && kind && (!state.modules.some(m => m.id === moduleId) ||
      !["t", "privacy", "feedback"].includes(kind) || tab === "preview")) {
    history.replaceState(null, "", tutorRoot);
    return dashboard();
  }
  if (direct && !location.hash) {
    const ending = direct[1].toLowerCase();
    let m = state.modules.find(x => x.slug === ending && x.published);
    if (!m) {
      try {
        const link = await api("resolveStudentLink", { ending });
        if (seq !== renderSequence) return;
        // A first visit can grant access after the original session was loaded.
        if (!state.modules.some(x => x.id === link.id && x.published)) await refresh();
        if (seq !== renderSequence) return;
        if (link.joined) notify("You’re enrolled. You can now open this tutor from your dashboard.");
        m = state.modules.find(x => x.id === link.id && x.published);
        if (m) m.slug = link.slug;
      } catch (error) {
        if (seq === renderSequence) {
          shell('<section class="card"><h1>Tutor unavailable</h1><p>' + esc(error.message) + '</p><a href="/ai-tutor/" data-dashboard>Return to dashboard</a></section>');
        }
        return;
      }
    }
    if (seq !== renderSequence) return;
    if (!m) return dashboard();
    history.replaceState(null, "", studentPath(m.slug));
    return chat(m, false);
  }
  if (direct && location.hash) history.replaceState(null, "", tutorRoot + location.hash);
  if (!kind) return dashboard();
  if (kind === "create") return create();
  const m = state.modules.find((x) => x.id === moduleId);
  if (!m)
    throw Error(
      "This module is unavailable to your account. Ask your instructor to enroll you.",
    );
  if (seq !== renderSequence) return;
  if (kind === "admin") await admin(m, tab, chatId, requestId);
  else if (kind === "t" || kind === "preview") {
    if (kind === "t" && m.slug && m.published)
      history.replaceState(null, "", studentPath(m.slug));
    await chat(m, kind === "preview");
  }
  else if (kind === "feedback") {
    $("#notice").textContent="";
    const preview=tab==="preview";
    const back="#/"+(preview?"preview":"t")+"/"+m.id;
    const rows=await api("messages",{module:m.id,conversation:chatId,preview});
    if (seq!==renderSequence) return;
    const record=rows.find(r=>r.id===requestId);
    if (!record) throw Error("This answer is unavailable.");
    if(state.conversation!==chatId || state.chatModule!==m.id || state.preview!==preview){
      state.pending=null;state.editing=null;
      state.reportReturn={conversation:chatId,request:requestId};
    }
    Object.assign(state,{conversation:chatId,chatModule:m.id,preview,messages:rows});
    const show=()=>reportPage({m,preview,record,email:state.user.email,name:state.user.name,back,shell,run,
      loadShots:()=>api("reportScreenshots",{module:m.id,conversation:chatId,request:requestId}),
      submit:async data=>{
        const report=await api("reportIssue",{module:m.id,conversation:chatId,request:requestId,...data});
        if (seq!==renderSequence) return;
        record.report=report;
        show();
        notify("Report submitted. Your reference is #"+report.reference+".");
      }});
    show();
  }
  else if (kind === "privacy") privacy(m, tab === "preview" && m.manage);
  else dashboard();
}
window.addEventListener("popstate", () => run(render));
async function init() {
  const c = window.TUTOR_CONFIG;
  if (c?.backendReady === false)
    return login(
      "Platform setup is in progress. Google sign-in will be available once backend deployment is complete.",
    );
  if (!c?.firebase?.apiKey || !c.firebase.projectId)
    return login("Google sign-in is awaiting platform configuration.");
  const base = "https://www.gstatic.com/firebasejs/12.19.0/";
  const [appSDK, authModule, functionsSDK, appCheckSDK] = await Promise.all(
    [
      "firebase-app.js",
      "firebase-auth.js",
      "firebase-functions.js",
      "firebase-app-check.js",
    ].map((p) => import(base + p)),
  );
  authSDK = authModule;
  const app = appSDK.initializeApp(c.firebase, "module-tutor");
  auth = authSDK.getAuth(app);
  if (c.appCheckSiteKey)
    appCheckSDK.initializeAppCheck(app, {
      provider: new appCheckSDK.ReCaptchaEnterpriseProvider(c.appCheckSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  else if (!c.emulator)
    throw Error("App Check must be configured before sign-in.");
  const functions = functionsSDK.getFunctions(app, c.region);
  if (c.emulator) {
    authSDK.connectAuthEmulator(auth, "http://localhost:9099");
    functionsSDK.connectFunctionsEmulator(functions, "localhost", 5001);
  }
  call = functionsSDK.httpsCallable(functions, "tutorApi", { timeout: 125000 });
  login();
  authSDK.onAuthStateChanged(auth, (user) =>
    run(async () => {
      const epoch = ++authEpoch;
      renderSequence++;
      sidebarEvents.abort();
      $("#source").close();
      $("#source-content").replaceChildren();
      $("#notice").textContent = "";
      $("#app").replaceChildren();
      state.user = null;
      state.reportReturn = null;
      state.modules = [];
      state.connections = [];
      state.catalog = {};
      state.editing = null;
      state.topic = null;
      state.topics = [];
      state.expanded.clear();
      state.chatModule = null;
      state.conversation = crypto.randomUUID();
      state.conversations = [];
      state.messages = [];
      state.pending = null;
      if (!user) return login();
      try {
        await refresh();
        if (epoch !== authEpoch) return;
        await render();
      } catch (e) {
        if (epoch !== authEpoch) return;
        state.user = null;
        login(e.message);
      }
    }),
  );
}
init().catch((e) => login(e.message));
