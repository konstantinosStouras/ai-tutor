import {preparePicker,googleAccess,chooseDrive,scanDrive,classify,directoryFiles,fileListEntries,stageData,selectionRecord} from "./sources.js?v=20261218p1";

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
  function reset(){
    seq++; batch=null;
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
        result=await classify(items,type,group,rows,valid);
        if(!valid())return;
        note=await persist(type,record,remember&&!files);
        if(files){fields.remember.checked=false;note+=" Select this folder again to rescan."}
      }
      if(!valid())return;
      batch={...result,token,valid,dropdown:type==="dropbox"};
      render(result);status.textContent+=note;
    } catch(error) {
      if(valid())status.textContent=error.name==="AbortError"?"Selection cancelled. No files imported.":error.message;
    }finally{busy(false)}
  }
  connect.onclick=()=>scan();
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
