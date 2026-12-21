import {preparePicker,googleAccess,chooseDrive,scanDrive,classify,directoryFiles,fileListEntries,stageData,selectionRecord} from "./sources.js?v=sync1";

const base64url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

async function dropboxToken() {
  const key = window.TUTOR_CONFIG.dropboxAppKey;
  if (!key)
    throw Error("The site administrator must configure the public Dropbox app key and callback URL first.");
  const popup = window.open("about:blank", "tutor-dropbox", "popup,width=600,height=720");
  if (!popup) throw Error("Allow the Dropbox sign-in popup and try again.");
  const redirect = new URL("./dropbox.html", location.href).href;
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const state = crypto.randomUUID();
  const url = new URL("https://www.dropbox.com/oauth2/authorize");
  url.search = new URLSearchParams({
    client_id: key,
    response_type: "code",
    redirect_uri: redirect,
    state,
    token_access_type: "online",
    scope: "files.metadata.read files.content.read",
    code_challenge_method: "S256",
    code_challenge: challenge,
  });
  const code = await new Promise((resolve, reject) => {
    const finish = (code) => {
      clearTimeout(timer);
      window.removeEventListener("message", receive);
      if (!popup.closed) popup.close();
      if (code) resolve(code);
      else reject(Error("Dropbox access was cancelled or timed out."));
    };
    const receive = (event) => {
      if (
        event.origin === location.origin &&
        event.source === popup &&
        event.data?.type === "tutor-dropbox" &&
        event.data.state === state
      )
        finish(event.data.code);
    };
    const timer = setTimeout(() => finish(), 180000);
    window.addEventListener("message", receive);
    popup.location.href = url.href;
  });
  const response = await fetch("https://api.dropboxapi.com/oauth2/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: key,
      code,
      redirect_uri: redirect,
      code_verifier: verifier,
    }),
  });
  if (!response.ok) throw Error("Could not authorize Dropbox. Check the app key and redirect URL.");
  return (await response.json()).access_token;
}

export const folderFields = `
  <div id="folder-fields" hidden>
    <label id="dropbox-path" hidden>Folder location<input name="location" maxlength="1024" placeholder="/OIM"></label>
    <p id="folder-help"></p>
    <label class="check" id="remember-row" hidden><input type="checkbox" name="remember">Remember this selection on this browser for this module. Use a private device.</label>
    <input id="directory-input" type="file" webkitdirectory multiple hidden>
    <p id="connection-info"></p>
    <div class="actions">
      <button type="button" id="scan-folder">Connect &amp; scan folder</button>
      <button type="button" id="check-changes" hidden>Check for changes</button>
      <button type="button" id="fallback-folder" hidden>Use standard folder picker</button>
      <button type="button" id="forget-folder" hidden>Disconnect</button>
    </div>
    <p id="folder-status" role="status"></p><div id="folder-list"></div>
    <div id="sync-panel" hidden>
      <p>Use a folder dedicated to student materials. Sync checks every two minutes while this page stays open. It builds new and revised files in the draft, skipping flagged files and spreadsheets. Review, test and publish additions for students. Deleted student files stop contributing to new answers immediately after sync. Private imports stay in place.</p>
      <div class="actions"><button type="button" id="start-sync">Start folder sync</button>
      <button type="button" id="sync-now" hidden>Sync now</button>
      <button type="button" id="stop-sync" hidden>Stop sync</button></div>
      <p id="sync-status" role="status"></p>
    </div>
    <p>Only import files you are authorized to use. Selected content can go to Firebase and your configured AI providers. Student retrieval materials may appear in answers after publication. <a href="./privacy.html#drive" target="_blank" rel="noopener">Privacy policy</a></p>
  </div>`;

const help = {
  local: "Choose a course folder from this computer, including Google Drive for desktop, Dropbox or OneDrive. The browser reads files in subfolders to check for changes. Make cloud files available offline first. For native Google Docs, Slides and Sheets, choose Google Drive instead.",
  picker: "Browse Google Drive and select one or more files. Use Ctrl or Shift to select several. File access is limited to items you choose. Google’s permission includes editing, but the tutor only reads. Docs and Slides export as PDF, Sheets as Excel. Choose new files separately.",
  dropbox: "Enter / for Dropbox/Apps/Stouras Module Tutor or /OIM for its OIM subfolder. Read-only access is limited to the app folder. Reconnect to check subfolders for changes.",
};
export function bindFolders({form,moduleId,user,api,esc,run,refreshRows,epoch}) {
  const fields=form.elements, mode=()=>fields.mode.value;
  const get=id=>form.querySelector("#"+id);
  const box=get("folder-fields"), list=get("folder-list"), status=get("folder-status");
  const button=get("submit-materials"), connect=get("scan-folder"), again=get("check-changes");
  const forget=get("forget-folder"),fallback=get("fallback-folder"),directory=get("directory-input");
  const state={}, identity=JSON.stringify([user.uid,moduleId]);
  const key=type=>identity+"/"+type;
  let seq=0, batch, legacy=false, pickerReady=false, working=false, touched=false;
  const hasHandles=typeof window.showDirectoryPicker==="function";
  const panel=get("sync-panel"), start=get("start-sync"), stop=get("stop-sync"), now=get("sync-now"), message=get("sync-status");
  let watch;
  function reset(){
    seq++; batch=null;
    panel.hidden=true;message.textContent="";
    list.replaceChildren();list.onchange=null;status.textContent="";
    if(!box.hidden)button.disabled=true;
  }
  function controls(){
    const type=mode(), saved=state[type];
    const drive=type==="picker",local=type==="local";
    get("remember-row").hidden=!drive && !(local && hasHandles);
    get("dropbox-path").hidden=type!=="dropbox";
    fields.location.required=type==="dropbox";
    get("connection-info").textContent=local && saved ? "Selected folder · "+saved.name :
      drive && saved ? saved.refs.length+" selected Drive files. Choose more files to add to this list." :
      drive && legacy ? "The old Drive connection is retired. Disconnect to forget its saved listing, then choose files." : "";
    again.hidden=!(drive && saved || local && saved?.handle);
    forget.hidden=!saved && !(drive && legacy);
    fallback.hidden=!local || !hasHandles;
    connect.textContent=drive?(saved?"Add from Google Drive":"Choose Google Drive files"):
      local?(saved?"Choose another folder":"Choose folder"):"Connect & scan folder";
    for(const el of [connect,again,forget,fallback])el.disabled=working;
    for(const option of fields.mode.options) {
      option.textContent=option.textContent.replace(/ · saved$/,"")+(state[option.value]?.saved?" · saved":"");
    }
  }
  async function ready(){
    const current=seq;
    try {
      await preparePicker();pickerReady=true;
      if(current===seq && mode()==="picker")status.textContent="";
    }catch(error){if(current===seq)status.textContent=error.message}
    finally{if(current===seq && mode()==="picker")controls()}
  }
  function change(){
    const type=mode();
    box.hidden=!Object.hasOwn(help,type);
    reset();
    fields.location.value=type==="dropbox"?state.dropbox?.location||"":"";
    fields.remember.checked=!!state[type]?.saved;
    get("folder-help").textContent=help[type]||"";
    controls();
    if(!box.hidden)button.textContent="Import selected files";
    if(type==="picker" && !pickerReady){
      status.textContent="Loading Google Picker…";connect.disabled=again.disabled=true;ready();
    }
  }
  fields.location.oninput=()=>{touched=true;reset()};
  fields.remember.onchange=()=>{touched=true};
  for(const type of ["local","picker"])selectionRecord(key(type)).then(record=>{
    if(!record || state[type]!==undefined || !form.isConnected)return;
    state[type]={...record,saved:true};
    if(mode()===type && !touched && !batch && !working)fields.remember.checked=true;
    controls();
  }).catch(()=>{});
  api("folder",{module:moduleId}).then(result=>{
    if(!form.isConnected || state.dropbox!==undefined)return;
    if(result?.provider==="dropbox"){
      state.dropbox={...result,saved:true};
      if(mode()==="dropbox"&&!fields.location.value)fields.location.value=result.location;
    }
    legacy=!!result?.legacyDrive;
    controls();
  }).catch(()=>{});
  function render(result){
    const changes=result.entries.filter(f=>["New","Updated"].includes(f.status));
    const missing=result.missing||[];
    status.textContent=changes.length+" new or updated out of "+result.entries.length+" files. Review the selection before importing.";
    list.innerHTML=(missing.length?'<p class="warning">Missing from this scan. Still available until removed. '+esc(missing.join(", "))+"</p>":"")+
      (changes.length?'<p>Review private records before importing. Spreadsheets and likely sensitive files start unchecked. Excel uses visible cells only. The original workbook is transferred if selected.</p><label class="check"><input type="checkbox" id="all-files"> Select suggested changes</label><div class="actions"><button type="button" id="only-pdfs">Select suggested PDFs only</button><button type="button" id="no-files">Clear selection</button></div>':"")+
      '<div class="folder-files">'+result.entries.map(f=>{
        const rebuild=f.status==="Unchanged"&&!f.locked;
        const prop=changes.includes(f)?(f.sensitive?"data-sensitive":"checked"):rebuild?"data-rebuild":"disabled";
        return '<label class="check"><input type="checkbox" name="entry" value="'+f.index+'" '+prop+
          '><span>'+esc(f.path||f.filename)+'</span><small>'+esc(f.status)+(rebuild?" · Select to rebuild":"")+
          (f.replaces?" · Student revision":"")+(f.sensitive?" · Review":"")+"</small></label>";
      }).join("")+'</div><p id="chosen-count" role="status"></p>';
    const all=get("all-files");
    const inputs=()=>Array.from(list.querySelectorAll("input[name=entry]:enabled"));
    const suggested=i=>!i.hasAttribute("data-sensitive")&&!i.hasAttribute("data-rebuild");
    function update(){
      const items=inputs(),chosen=items.filter(i=>i.checked);
      const invalid=chosen.some(i=>result.entries[i.value].replaces)&&fields.audience.value!=="students";
      get("chosen-count").textContent=chosen.length+" selected"+(invalid?". Choose Student retrieval for student revisions or deselect them.":"");
      button.disabled=!chosen.length||invalid;
      if(!all)return;
      const recommended=items.filter(suggested);
      all.disabled=!recommended.length;
      all.checked=recommended.length>0&&recommended.every(i=>i.checked);
      all.indeterminate=!all.checked&&recommended.some(i=>i.checked);
    }
    if(all) {
      all.onchange=()=>{for(const i of inputs())i.checked=all.checked&&suggested(i);update()};
      get("only-pdfs").onclick=()=>{for(const i of inputs())i.checked=suggested(i)&&/\.pdf$/i.test(result.entries[i.value].filename);update()};
      get("no-files").onclick=()=>{for(const i of inputs())i.checked=false;update()};
    }
    list.onchange=update;update();
  }
  fields.audience.addEventListener("change",()=>list.onchange?.());
  function busy(value){
    working=value;
    fields.mode.disabled=fields.location.disabled=fields.remember.disabled=value;
    controls();
  }
  async function persist(type,record,remember){
    const previous=state[type];
    state[type]={...record,saved:false};
    if(!remember&&!previous?.saved)return "";
    try {
      await selectionRecord(key(type),remember?record:null);
      state[type].saved=remember;
      return "";
    } catch {return " Browser storage unavailable. Check saved connections before leaving this device."}
  }
  forget.onclick=()=>run(async()=>{
    const type=mode();busy(true);reset();
    try{
      if(type==="dropbox" || type==="picker"&&legacy){
        await api("disconnectFolder",{module:moduleId,provider:type==="picker"?"drive":"dropbox"});
        legacy=false;
      }
      if(type!=="dropbox" && state[type]?.saved)await selectionRecord(key(type),null);
      state[type]=null;change();
      status.textContent="Selection forgotten. Imported snapshots remain until you remove them.";
    }finally{busy(false)}
  });
  async function scan(reuse=false,files=null){
    if(working || !fields.location.reportValidity())return;
    const type=mode(), saved=state[type],remember=fields.remember.checked;
    if(type==="local" && !hasHandles && !files){directory.click();return}
    if(type==="picker" && !pickerReady){await ready();if(pickerReady)status.textContent="Google Picker ready. Choose files to continue.";return}
    reset();busy(true);
    const current=seq,owner=epoch(),route=location.hash;
    const valid=()=>current===seq&&owner===epoch()&&form.isConnected&&location.hash===route;
    try{
      let note="",result,token;
      status.textContent="Requesting access…";
      if(type==="dropbox"){
        token=await dropboxToken();
        if(!valid())return;
        const location=fields.location.value;
        status.textContent="Scanning Dropbox…";
        result=await api("scanFolder",{module:moduleId,provider:type,location,token});
        if(!valid())return;
        state.dropbox={location,saved:true};legacy=false;
      }else{
        let items,group,record;
        if(type==="picker"){
          const access=await googleAccess(user.email);
          if(!valid())return;
          const refs=new Map((saved?.refs||[]).map(r=>[r.id,r]));
          if(!reuse)for(const r of await chooseDrive(access))refs.set(r.id,r);
          if(refs.size>300)throw Error("Select at most 300 files. Disconnect to start a new list.");
          record={refs:[...refs.values()]};group="Drive";
          status.textContent="Checking selected Drive files…";
          items=await scanDrive(access,record.refs,valid);
        }else{
          if(files){
            items=fileListEntries(files);group=files[0].webkitRelativePath.split("/")[0];record={name:group};
          }else{
            const handle=reuse?saved.handle:await window.showDirectoryPicker({mode:"read"});
            if(reuse && await handle.requestPermission({mode:"read"})!=="granted")throw Error("Allow read access or choose the folder again.");
            if(!valid())return;
            status.textContent="Reading file names and subfolders…";
            group=handle.name;record={name:group,handle};
            items=await directoryFiles(handle,valid);
          }
        }
        if(!valid())return;
        status.textContent="Comparing "+items.length+" files with the module…";
        const rows=await api("materials",{module:moduleId});
        result=await classify(items,type,group,rows,valid,user.uid);
        if(!valid())return;
        note=await persist(type,record,remember&&!files);
        if(files){fields.remember.checked=false;note+=" Select this folder again to rescan."}
      }
      if(!valid())return;
      batch={...result,token,valid,dropdown:type==="dropbox",handle:type==="local"?state.local?.handle:null};
      panel.hidden=!(batch.dropdown || type==="local");
      start.textContent=batch.dropdown||batch.handle?"Start folder sync":"Sync this selection once";
      render(result);status.textContent+=note;
    } catch(error) {
      if(valid())status.textContent=error.name==="AbortError"?"Selection cancelled. No files imported.":error.message;
    }finally{busy(false)}
  }
  connect.onclick=()=>scan();
  function lockSync(on){
    busy(on);
    list.inert=on;
    for(const field of [fields.audience,fields.authorized,fields.visual,fields.keepOriginal])field.disabled=on;
    start.hidden=on;
    stop.hidden=now.hidden=!on;
    button.disabled=on;
    if(!on)list.onchange?.();
  }
  function finish(note){
    clearTimeout(watch?.timer);
    watch=null;
    lockSync(false);
    reset();
    status.textContent=note+" Scan again to reconnect.";
  }
  stop.onclick=()=>finish("Sync stopped. Work already submitted will finish.");
  now.onclick=()=>sync(watch);
  start.onclick=()=>{
    if(working || !batch?.valid())return;
    if(fields.audience.value!=="students" || !fields.authorized.checked){
      message.textContent="Choose Student retrieval and confirm your authorization below first.";return;
    }
    const removed=(batch.removals||[]).map(f=>f.filename);
    const repeat=batch.dropdown||!!batch.handle;
    const excluded=new Set([...list.querySelectorAll("input[name=entry]:enabled:not(:checked):not([data-rebuild])")].map(i=>batch.entries[i.value].path));
    if(!confirm("Sync this student folder and its subfolders? "+(repeat?"Future eligible files will be sent for indexing automatically while this page stays open. ":"")+
      "Provider charges may apply. Missing student imports will be removed, including from the live tutor. Check that this is the original folder, especially if folders share a name."+
      (removed.length?"\nRemove now: "+removed.join(", "):"")))return;
    watch={job:batch,repeat,excluded,options:{module:moduleId,staged:true,audience:"students",authorized:true,
      visual:fields.visual.checked,keepOriginal:fields.keepOriginal.checked}};
    lockSync(true);
    sync(watch);
  };
  async function sync(session){
    if(!session || session.running)return;
    const {job,options,excluded,repeat}=session;
    const valid=()=>session===watch&&job.valid();
    clearTimeout(session.timer);
    if(!valid())return;
    session.running=now.disabled=true;
    message.textContent="Checking folder…";
    let removed=0,added=0;
    try{
      let result=job;
      if(repeat && job.dropdown){
        result=await api("scanFolder",{module:moduleId,provider:"dropbox",location:fields.location.value,token:job.token});
      }else if(job.handle){
        const items=await directoryFiles(job.handle,valid);
        const rows=await api("materials",{module:moduleId});
        result=await classify(items,"local",job.handle.name,rows,valid,user.uid);
        // A rename can look like a duplicate until the old path is retired.
        if(result.removals.length){
          const gone=new Set(result.removals.map(f=>f.id));
          const next=await classify(items,"local",job.handle.name,rows.filter(f=>!gone.has(f.id)),valid,user.uid);
          result.entries=next.entries;
        }
      }
      if(!valid())return;
      if(result.entries.some(f=>f.reason==="Could not read file" || f.status.startsWith("Cannot read")))
        throw Error("Some files are offline or unreadable. Restore access before syncing.");
      const changes=result.entries.filter(f=>["New","Updated"].includes(f.status));
      const eligible=changes.filter(f=>!f.sensitive&&!excluded.has(f.path));
      list.replaceChildren();list.onchange=null;
      status.textContent="";
      for(const file of result.removals||[]){
        if(!valid())return;
        await api("removeMaterial",{module:moduleId,material:file.id});
        removed++;
      }
      const ids=[];
      for(const entry of eligible){
        if(!valid())return;
        message.textContent="Importing "+entry.filename+"…";
        const data=job.dropdown?{scan:result.scan,index:entry.index,token:job.token}:await stageData(entry);
        if(!valid())return;
        const staged=await api(job.dropdown?"importFile":"upload",{...options,...data});
        ids.push(staged.id);
        added++;
      }
      while(ids.length && valid())await api("build",{module:moduleId,files:ids.splice(0,200)});
      if(!valid())return;
      const skipped=changes.filter(f=>!eligible.includes(f));
      const note="Checked "+new Date().toLocaleTimeString()+". "+added+" queued for indexing, "+removed+" removed, "+skipped.length+" skipped for review."+
        (skipped.length?" "+skipped.slice(0,5).map(f=>f.filename).join(", ")+(skipped.length>5?"…":""):"");
      if(!repeat)return finish(note);
      message.textContent=note+" Sync active.";
      session.timer=setTimeout(()=>sync(session),120000);
    }catch(error){
      if(valid())finish("Sync paused. "+error.message+" Check staged files under Review & build.");
    }finally{
      session.running=now.disabled=false;
      if(added||removed)await refreshRows();
    }
  }
  again.onclick=()=>scan(true);
  fallback.onclick=()=>directory.click();
  directory.onchange=()=>{const files=Array.from(directory.files);directory.value="";if(files.length)scan(false,files)};
  return {change,async stage(options,errors){
    const job=batch, selected=[...list.querySelectorAll("input[name=entry]:checked:enabled")];
    if(working || !job?.valid() || !selected.length)throw Error("Scan and select at least one file.");
    busy(true);list.inert=true;
    let done=0;
    try {
      for(const [i,input] of selected.entries()){
        if(!job.valid())return;
        const f=job.entries[input.value];
        status.textContent="Importing "+(i+1)+" of "+selected.length+" · "+f.filename;
        try{
          if(job.dropdown)await api("importFile",{...options,module:moduleId,scan:job.scan,index:f.index,token:job.token,rebuild:input.hasAttribute("data-rebuild")});
          else{
            if(f.replaces && options.audience!=="students")throw Error("Student revisions require student retrieval.");
            const data=await stageData(f);
            if(!job.valid())return;
            await api("upload",{...options,...data,module:moduleId});
          }
          input.disabled=true;input.checked=false;
          input.parentElement.querySelector("small").textContent="Staged";
          done++;
        }catch(error){
          const li=document.createElement("li");li.textContent=(f.path||f.filename)+" — "+error.message;errors.append(li);
        }
      }
      if(!job.valid())return;
      status.textContent=done+" of "+selected.length+" imported. Review the build next.";
      await refreshRows();
    } finally {busy(false);list.inert=false;list.onchange?.()}
  }};
}

export const sharedFolderFields = `
<section class="card form" id="shared-folder">
  <h2>Background folder sync</h2>
  <p id="shared-summary" role="status">Checking for a connected folder…</p>
  <button type="button" id="shared-cancel" hidden>Cancel authorization</button>
  <details id="shared-setup" hidden>
    <summary>Connect a Dropbox or Google Drive folder</summary>
    <p>Use a dedicated folder of student materials. Every five minutes the tutor checks it and its subfolders, even when your computer is off.</p>
    <label>Folder access<select id="shared-access">
      <option id="shared-google-option" value="google" hidden disabled>Private Google Drive folder link</option>
      <option value="drive">Google Drive via tutor viewer</option>
      <option id="shared-existing" value="existing" hidden disabled>Private Dropbox folder link</option>
      <option value="dropbox">Dropbox app folder</option>
      <option value="public">Public Dropbox or Google Drive link</option>
    </select></label>
    <div id="shared-google" hidden>
      <p>Preview pending Google approval. Your organization may block authorization. Paste a Google Drive folder link and choose an account that can read the folder. Keep your sharing settings unchanged.</p>
      <label>Private Google Drive folder link<input id="shared-google-url" type="url" autocomplete="off" placeholder="https://drive.google.com/drive/folders/…" required></label>
      <p><small>Google asks for read-only access to all files you can access. The tutor checks only this folder and its subfolders. It stores a renewable credential for background checks. To limit access to one folder, choose the tutor viewer option instead.</small></p>
      <button type="button" id="shared-google-connect">Connect Google Drive &amp; check folder</button>
    </div>
    <div id="shared-drive">
      <p>Choose a My Drive folder owned by your tutor sign-in account. Keep General access set to Restricted. In Share, add the following address as a Viewer, then copy the folder link.</p>
      <label>Tutor viewer address<input id="shared-reader" readonly value="tutor-folder-reader@stouras-ai-tutor.iam.gserviceaccount.com"></label>
      <button id="shared-copy" type="button">Copy viewer address</button>
      <p><small>Your organization must allow sharing with this viewer. Shared drives are not supported. To revoke access, remove the viewer in Google Drive.</small></p>
    </div>
    <div id="shared-linked" hidden>
      <p>Paste a link from Dropbox’s Copy link menu or the folder address from dropbox.com/home. Keep your existing sharing settings. Use a folder containing only materials for your students.</p>
      <label>Private Dropbox folder link<input id="shared-source" type="url" autocomplete="off" placeholder="https://www.dropbox.com/scl/fo/…" required></label>
      <p><small>Dropbox asks for read access across your account to support existing folders. The tutor checks only the folder you select and its subfolders. It cannot edit or delete your Dropbox files.</small></p>
      <button type="button" id="shared-connect">Connect Dropbox &amp; check folder</button>
    </div>
    <div id="shared-dropbox" hidden>
      <p>Authorize read-only access to the tutor’s Dropbox app folder. Inside Dropbox → Apps → Stouras Module Tutor, create a dedicated subfolder and add the student files. Enter its path below, starting with a slash.</p>
      <label>Dropbox subfolder<input id="shared-path" autocomplete="off" placeholder="/Operations" required></label>
      <button type="button" id="shared-authorize">Get Dropbox authorization link</button>
      <div id="shared-exchange" hidden>
        <p><a id="shared-login" target="_blank" rel="noopener noreferrer">Authorize on Dropbox ↗</a> and paste the one-time code here within 15 minutes. Only use a code from the link you just opened.</p>
        <label>Dropbox authorization code<input id="shared-code" type="password" autocomplete="off" required></label>
      </div>
    </div>
    <p id="shared-public" hidden>Only choose this option for folders already available to anyone with the link. Private access is available above.</p>
    <label id="shared-link">Folder link<input id="shared-url" type="url" autocomplete="off" placeholder="Paste the folder URL" required></label>
    <small>Up to 100 MiB per folder and 20 MiB per file. PDF, DOCX, PPTX, TXT, Markdown, Google Docs and Slides are supported. Spreadsheets and files with potentially sensitive names are skipped.</small>
    <div class="actions"><button type="button" id="shared-preview">Check folder</button></div>
    <div id="shared-review" hidden>
      <p id="shared-count"></p><ul class="folder-files" id="shared-files"></ul>
      <label class="check"><input type="checkbox" id="shared-visual">Read page and slide images. This may incur additional provider charges.</label>
      <label class="check"><input type="checkbox" id="shared-consent">I authorize indexing current and future eligible files with my providers and making them available to students automatically after indexing. I have checked this folder for private material.</label>
      <button class="primary" type="button" id="shared-start" disabled>Enable background sync</button>
    </div>
  </details>
  <div class="actions"><button type="button" id="shared-refresh">Refresh status</button>
    <button type="button" id="shared-stop" hidden>Disconnect folder</button></div>
  <small>Publish a new tutor once. After that, synced files go live without republishing. Two complete checks must confirm a deletion. Only files imported through this link are withdrawn. Earlier answers remain in chat history.</small>
</section>`;

// Keep restricted OAuth consent off the normal entry path until Google approves the scope.
const drivePreview=typeof location!=="undefined"&&new URLSearchParams(location.search).get("drivePreview")==="1";

export function bindSharedFolder({moduleId,api,refreshRows}){
  const root=document.getElementById("shared-folder");
  const el=id=>root.querySelector("#shared-"+id);
  const summary=el("summary"),input=el("url"),review=el("review"),consent=el("consent");
  const access=el("access"),path=el("path"),code=el("code");
  let preview,working=false,session,cancelPopup;
  const google=()=>access.value==="google";
  const linked=()=>access.value==="existing"||google();
  function changeAccess(){
    cancelPopup?.();reset();session=null;code.value="";input.value="";
    el("exchange").hidden=true;el("login").removeAttribute("href");
    for(const mode of ["google","drive","dropbox","public"])el(mode).hidden=access.value!==mode;
    el("linked").hidden=access.value!=="existing";
    el("link").hidden=el("preview").hidden=access.value==="dropbox"||linked();
  }
  access.onchange=path.oninput=changeAccess;
  el("google-url").oninput=el("source").oninput=changeAccess;
  el("google-connect").onclick=el("connect").onclick=async()=>{
    const drive=google(),provider=drive?"Google Drive":"Dropbox";
    const source=el(drive?"google-url":"source");
    if(working||!source.reportValidity())return;
    changeAccess();
    const popup=window.open("about:blank","_blank","popup,width=620,height=760");
    if(!popup){summary.textContent="Allow pop-ups to connect "+provider+".";return}
    working=el("setup").inert=true;
    el("cancel").onclick=()=>cancelPopup?.();
    summary.textContent="Waiting for "+provider+" authorization…";
    let value;
    try{
      const data=await api(drive?"authorizePrivateDrive":"authorizePrivateDropbox",{module:moduleId,url:source.value});
      const url=new URL(data.url);
      const endpoint=drive?"https://accounts.google.com/o/oauth2/v2/auth":"https://www.dropbox.com/oauth2/authorize";
      if(!root.isConnected||url.origin+url.pathname!==endpoint||
        !data.session||url.searchParams.get("state")!==data.session)throw Error("Invalid authorization request.");
      session=data.session;
      value=await new Promise((resolve,reject)=>{
        const type=drive?"tutor-drive":"tutor-dropbox";
        const channel=drive&&window.BroadcastChannel?new BroadcastChannel(type+"-"+session):null;
        const finish=code=>{
          channel?.close();
          clearInterval(timer);window.removeEventListener("message",receive);cancelPopup=null;
          if(code)resolve(code);else reject(Error(provider+" authorization was cancelled or expired. Try connecting again."));
        };
        const receive=event=>{
          if(event.source===popup&&event.origin===location.origin&&event.data?.type===type&&event.data.state===session)
            finish(event.data.code);
        };
        if(channel)channel.onmessage=({data})=>{
          if(data?.type===type&&data.state===session)finish(data.code);
        };
        const end=Date.now()+15*60000;
        const timer=setInterval(()=>{if(!root.isConnected||(!channel&&popup.closed)||Date.now()>end)finish()},1000);
        cancelPopup=()=>finish();
        el("cancel").hidden=false;
        window.addEventListener("message",receive);
        popup.location.href=url.href;
      });
    }catch(error){summary.textContent=error.message}
    finally{el("cancel").hidden=true;if(!popup.closed)popup.close();working=el("setup").inert=false}
    if(value&&root.isConnected)await submit("previewFolderLink",{...sourceOptions(),code:value});
  };
  code.oninput=reset;
  el("copy").onclick=async()=>{
    const reader=el("reader");
    try{await navigator.clipboard.writeText(reader.value);summary.textContent="Viewer address copied."}
    catch{reader.select();summary.textContent="Copy the selected viewer address."}
  };
  el("authorize").onclick=()=>{
    if(!path.reportValidity())return;
    changeAccess();
    submit("authorizePrivateDropbox",{path:path.value});
  };
  function reset(){
    preview=null;review.hidden=true;consent.checked=false;el("files").replaceChildren();
    el("start").disabled=true;
  }
  function show({owner=true,sync,dropboxLinks,driveLinks}){
    if(drivePreview&&driveLinks&&location.origin==="https://ucd-ai-tutor.web.app"&&el("google-option").disabled){
      el("google-option").hidden=el("google-option").disabled=false;
      access.value="google";
    }
    if(dropboxLinks!==undefined)el("existing").hidden=el("existing").disabled=!dropboxLinks||location.origin!=="https://ucd-ai-tutor.web.app";
    changeAccess();
    el("setup").hidden=!owner||!!sync;
    el("stop").hidden=!owner||!sync;
    if(sync){
      input.value="";el("google-url").value="";el("source").value="";el("setup").open=false;
      summary.textContent=(sync.private?"Private ":"Public ")+sync.provider+" connected · "+(sync.at?"Last check "+new Date(sync.at).toLocaleString()+". ":"")+sync.message;
    }else summary.textContent=owner?"Connect a private cloud folder to add and remove student materials automatically.":"Only the tutor owner can connect a folder.";
  }
  async function submit(action,options={}){
    if(working||!root.isConnected)return;
    working=root.inert=true;
    summary.textContent=action==="previewFolderLink"?"Reading the folder and subfolders…":"Checking background sync…";
    try{
      const data=await api(action,{module:moduleId,...options});
      if(!root.isConnected)return;
      if(action==="authorizePrivateDropbox"){
        const url=new URL(data.url);
        if(url.origin!=="https://www.dropbox.com"||url.pathname!=="/oauth2/authorize")throw Error("Invalid authorization link.");
        session=data.session;el("login").href=url.href;
        el("exchange").hidden=el("preview").hidden=false;
        summary.textContent="Open the Dropbox authorization link below.";
      }else if(action==="previewFolderLink"){
        reset();preview=data.preview;
        summary.textContent=data.provider+" folder checked. "+(data.folder?data.folder+" · ":"")+"Review the files below.";
        el("count").textContent=data.files.length+" eligible files · "+data.skipped+" skipped";
        for(const name of data.files){
          const li=document.createElement("li");li.textContent=name;el("files").append(li);
        }
        review.hidden=false;
      }else show(data);
    }catch(error){reset();summary.textContent=error.message}
    finally{working=root.inert=false}
  }
  input.oninput=reset;
  const sourceOptions=()=>google()?{access:"google",session}:access.value==="dropbox"||linked()?{access:"dropbox",session}:{access:access.value,url:input.value};
  el("preview").onclick=()=>{
    if(access.value==="dropbox"){
      if(!session||!code.reportValidity())return;
      const value=code.value;code.value="";
      submit("previewFolderLink",{...sourceOptions(),code:value});
    }else if(input.reportValidity())submit("previewFolderLink",sourceOptions());
  };
  consent.onchange=()=>{el("start").disabled=!consent.checked};
  el("start").onclick=()=>{
    if(preview&&consent.checked)submit("startFolderSync",{preview,...sourceOptions(),authorized:true,visual:el("visual").checked});
  };
  el("stop").onclick=()=>{
    if(confirm("Stop background checks? Already imported materials remain available until removed. If you shared with the tutor viewer, remove it in Drive. You can also revoke access in Google or Dropbox account settings."))submit("stopFolderSync");
  };
  el("refresh").onclick=async()=>{await submit("folderStatus");await refreshRows()};
  submit("folderStatus");
}
