const colours = { Emerald:"#105644", Ocean:"#185b93", Iris:"#6245a0", Rose:"#943963", Clay:"#99462c", Slate:"#394b5e" };
const hex = /^#[0-9a-f]{6}$/i;

// Keep the selected fill intact. Use a contrasting ink on buttons and
// a darker/lighter shade of the same colour for text on neutral surfaces.
function luminance(hexColour) {
  const values = hexColour.slice(1).match(/../g).map(pair => {
    const n = parseInt(pair,16)/255;
    return n <= .04045 ? n/12.92 : ((n+.055)/1.055)**2.4;
  });
  return values[0]*.2126 + values[1]*.7152 + values[2]*.0722;
}
export function appearance(shell, uid, icon, privacy) {
  const key = "moduleTutor.appearance."+uid;
  let colour = colours.Emerald, mode = "system";
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (hex.test(saved?.colour)) colour = saved.colour;
    if (["light","dark"].includes(saved?.mode)) mode = saved.mode;
  } catch { /* Optional local preference. */ }
  const account = shell.querySelector(".account");
  const name = account.firstElementChild;
  const initials = name.querySelector("strong").textContent.trim().split(/\s+/).slice(0,2).map(s=>s[0]).join("");
  const profile = document.createElement("details");
  profile.innerHTML = '<summary><span class="avatar"></span></summary>';
  profile.querySelector(".avatar").textContent = initials;
  profile.querySelector("summary").append(name);
  profile.append(shell.querySelector("nav"), ...account.children);
  account.innerHTML = `
    <button id="preferences">${icon("settings")}Settings</button>
    <a class="data-link" href="${privacy}">${icon("shield")}Privacy &amp; data</a>
    <button id="help-chat">${icon("help")}Help &amp; feedback</button>`;
  account.append(profile);
  profile.ontoggle = () => { if (profile.open) profile.scrollIntoView({block:"nearest"}); };
  const dialog = document.createElement("dialog");
  dialog.className = "preferences";
  dialog.setAttribute("aria-labelledby","preference-title");
  dialog.innerHTML = `<form method="dialog"><button class="dismiss" aria-label="Close">×</button>
    <h2 id="preference-title"></h2>
    <section><label>Appearance<select><option value="system">Match device</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
    <h3>Accent colour</h3>
    <div class="swatches">${Object.entries(colours).map(([name,value])=>`<button type="button" aria-label="${name}" title="${name}" data-colour="${value}" style="background:${value}"></button>`).join("")}</div>
    <label class="custom">Custom colour <output></output><input type="color" aria-label="Custom colour"></label>
    <p>Emerald is the recommended default. Your preferences are saved for this account on this device.</p>
    <button type="button" class="reset">Restore defaults</button></section>
    <section hidden><h3>Ask a question</h3><p>Press Enter to send or Shift + Enter for a new line. Use + to attach a document or a recording.</p>
    <h3>Check an answer</h3><p>Select a citation to see the relevant passages. Use the thumbs to rate an answer or the flag to report an issue to your module team.</p>
    <h3>Manage your history</h3><p>Use ••• beside a conversation to organise or download it. Open Privacy &amp; data to export all visible conversations or request erasure.</p></section>
    <button class="done">Done</button></form>`;
  shell.append(dialog);
  const get = selector => dialog.querySelector(selector);
  function open(help) {
    get("h2").textContent = help ? "Help & feedback" : "Settings";
    get("section").hidden = help;
    get("section:last-of-type").hidden = !help;
    dialog.showModal();
  }
  account.querySelector("#preferences").onclick = () => open(false);
  account.querySelector("#help-chat").onclick = () => open(true);
  function paint(save = true) {
    shell.dataset.mode = mode;
    shell.style.setProperty("--accent",colour);
    const lum = luminance(colour);
    shell.style.setProperty("--on-accent",lum > .179 ? "#000" : "#fff");
    shell.style.setProperty("--link-light",lum < .11 ? colour : "color-mix(in srgb,var(--accent) 38%,black)");
    shell.style.setProperty("--link-dark",lum > .55 ? colour : "color-mix(in srgb,var(--accent) 32%,white)");
    get("select").value = mode;
    get("input").value = colour;
    get("output").value = colour.toUpperCase();
    dialog.querySelectorAll("[data-colour]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.colour===colour)));
    if (save) {
      try { localStorage.setItem(key,JSON.stringify({colour,mode})); }
      catch { get("p").textContent="Storage unavailable. Changes apply to the current view only."; }
    }
  }
  get("select").onchange = e=>{ mode=e.target.value; paint(); };
  get("input").oninput = e=>{ colour=e.target.value; paint(); };
  dialog.querySelectorAll("[data-colour]").forEach(b=>b.onclick=()=>{ colour=b.dataset.colour; paint(); });
  get(".reset").onclick=()=>{ colour=colours.Emerald; mode="system"; paint(); };
  paint(false);
}

export function exportChat(messages, id) {
  const quote = value => {
    const raw = String(value ?? "");
    const safe = /^[\s]*[=+@-]/.test(raw) ? "'"+raw : raw;
    return '"'+safe.replaceAll('"','""')+'"';
  };
  const rows = [["Question","Answer","Sources"], ...messages.map(m=>[m.question,m.answer,
    (m.sources||[]).map(s=>[s.filename,s.locator].filter(Boolean).join(" · ")).join("\n")])];
  const csv = rows.map(row=>row.map(quote).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"}));
  a.download = "conversation-"+id+".csv";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
