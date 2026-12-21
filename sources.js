// File handles and Picker IDs stay in this browser, scoped to one instructor and module.
// No Google credential is stored or included in a tutor API call.
export const maxBytes = 20 * 1024 ** 2;
const scope = "https://www.googleapis.com/auth/drive.file";
const nativeTypes = new Map([
  ["application/vnd.google-apps.document", "pdf"],
  ["application/vnd.google-apps.presentation", "pdf"],
  ["application/vnd.google-apps.spreadsheet", "xlsx"],
]);
const sheetsMime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const digest = async data => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",
  typeof data === "string" ? new TextEncoder().encode(data) : data)),n=>n.toString(16).padStart(2,"0")).join("");
const cancelled = () => Object.assign(Error("Selection cancelled. No files imported."),{name:"AbortError"});
const loaded = new Map();
function library(url) {
  if (!loaded.has(url)) {
    const p = new Promise((ok,fail) => {
      const tag = document.createElement("script");
      const timer = setTimeout(()=>fail(Error("Google did not load. Check your connection and retry.")),20000);
      tag.src = url;
      tag.onload = () => {clearTimeout(timer);ok()};
      tag.onerror = () => {clearTimeout(timer);fail(Error("Allow Google Picker scripts and retry."))};
      document.head.append(tag);
    });
    loaded.set(url,p);
    p.catch(()=>loaded.delete(url));
  }
  return loaded.get(url);
}
export async function preparePicker() {
  const config = window.TUTOR_CONFIG.picker;
  if (!config?.clientId || !config.developerKey || !config.appId) throw Error("Google Picker configuration is missing.");
  // Firebase Auth may already have loaded gapi.
  await Promise.all([
    window.google?.accounts?.oauth2 || library("https://accounts.google.com/gsi/client"),
    window.gapi?.load || library("https://apis.google.com/js/api.js"),
  ]);
  if (!window.google?.picker?.PickerBuilder) await new Promise((resolve,reject)=>{
    const error=()=>reject(Error("Google Picker could not load. Please try again."));
    window.gapi.load("picker",{callback:resolve,onerror:error,timeout:15000,ontimeout:error});
  });
}
export function googleAccess(email) {
  return new Promise((resolve,reject) => {
    const fail = () => reject(Error("Drive was not connected. Allow the Google popup and grant access to selected files."));
    const oauth=window.google.accounts.oauth2;
    const client=oauth.initTokenClient({
      client_id:window.TUTOR_CONFIG.picker.clientId, scope, include_granted_scopes:false,
      ...(email ? {login_hint:email}:{}),
      callback: result => {
        if(result.error || !result.access_token || !oauth.hasGrantedAllScopes(result,scope)) return fail();
        const grants=String(result.scope || "").split(/\s+/);
        if(grants.some(s=>s.includes("/auth/drive") && s!==scope)) {
          reject(Error("Unexpected Drive permissions. Remove the old tutor grant in Google Account connections and reconnect."));
          return;
        }
        resolve(result.access_token);
      },
      error_callback:fail,
    });
    client.requestAccessToken({prompt:"",include_granted_scopes:false});
  });
}
export function chooseDrive(token) {
  const picker = window.google.picker, config=window.TUTOR_CONFIG.picker;
  return new Promise((resolve,reject)=>{
    const view=new picker.DocsView(picker.ViewId.DOCS).setIncludeFolders(true).setSelectFolderEnabled(false);
    const dialog=new picker.PickerBuilder().setAppId(config.appId).setDeveloperKey(config.developerKey)
      .setOrigin(location.origin).setOAuthToken(token).addView(view)
      .setTitle("Choose teaching files").enableFeature(picker.Feature.MULTISELECT_ENABLED)
      .setMaxItems(300).setCallback(data=>{
        if(data.action===picker.Action.CANCEL) reject(cancelled());
        if(data.action===picker.Action.PICKED) {
          const picked=data.docs.map(d=>({id:d.id,...(d.resourceKey?{resourceKey:d.resourceKey}:{})}));
          if(!picked.length)reject(cancelled());else resolve(picked);
        }
      }).build();
    dialog.setVisible(true);
  });
}
const fileId = /^[a-zA-Z0-9_-]{1,256}$/;
async function driveRead(token,ref,tail) {
  if (!fileId.test(ref.id) || (ref.resourceKey && !fileId.test(ref.resourceKey))) throw Error("Please choose this file again.");
  const headers={Authorization:"Bearer "+token};
  if(ref.resourceKey)headers["X-Goog-Drive-Resource-Keys"]=ref.id+"/"+ref.resourceKey;
  const response=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(ref.id)+tail,
    {headers,credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(60000)});
  if(!response.ok) throw Error(response.status===401?"Drive access expired. Check for changes again.":
    [403,404].includes(response.status)?"Unavailable. Check file access, size or select it again.":"Drive is unavailable. Try again.");
  return response;
}
async function metadata(token,ref) {
  const data=await (await driveRead(token,ref,"?supportsAllDrives=true&fields=id,name,mimeType,version,modifiedTime,size,trashed,capabilities(canDownload)")).json();
  if(data.trashed || data.id!==ref.id || !data.version)throw Error("Unavailable or in Trash");
  return data;
}
export async function driveEntry(token,ref) {
  const meta=await metadata(token,ref);
  const ext=nativeTypes.get(meta.mimeType);
  const name=meta.name.replace(/[\\/\x00-\x1f]/g,"_")+(ext?"."+ext:"");
  const kind=meta.mimeType.startsWith("application/vnd.google-apps.");
  const entry={id:ref.id,filename:name,path:name,size:Number(meta.size || 0),
    revision:await digest(JSON.stringify([name,ext && meta.modifiedTime || meta.version])),
    reason:kind&&!ext?"Unsupported Google file":meta.capabilities?.canDownload===false?"Download disabled":""};
  if(ext)entry.size=undefined;
  entry.read=async()=>{
    const tail=ext?"/export?mimeType="+encodeURIComponent(ext==="pdf"?"application/pdf":sheetsMime):"?alt=media&supportsAllDrives=true";
    const response=await driveRead(token,ref,tail);
    const parts=[];let total=0;
    for await(const part of response.body) {
      total+=part.byteLength;
      if(total>maxBytes)throw Error("Over 20 MiB.");
      parts.push(part);
    }
    const check=await metadata(token,ref);
    if(check.version!==meta.version || check.name!==meta.name) throw Error("Drive file changed during import. Rescan.");
    return new Blob(parts);
  };
  return entry;
}
export async function mapLimited(values,limit,fn) {
  const output=[];let i=0;
  await Promise.all(Array.from({length:Math.min(limit,values.length)},async()=>{
    while(i<values.length){const n=i++;output[n]=await fn(values[n],n)}
  }));
  return output;
}
export async function scanDrive(token,refs,valid) {
  return mapLimited(refs,5,async (ref,i)=>{
    if(!valid())throw cancelled();
    try {return await driveEntry(token,ref)}
    catch(e){return {id:ref.id,filename:"Selection "+(i+1),reason:e.message}}
  });
}
export function localFile(file,path,handle) {
  return {filename:file.name,path,id:path,size:file.size,read:async()=>handle?handle.getFile():file};
}
export async function directoryFiles(root,valid) {
  const result=[], dirs=[[root,""]];let count=0;
  for (const [dir,parent] of dirs) {
    for await(const handle of dir.values()) {
      if(!valid())throw cancelled();
      if(++count>1500)throw Error("Choose a smaller folder with at most 1,500 files and directories.");
      if(handle.name.startsWith(".") || handle.name.startsWith("~$"))continue;
      const path=parent+handle.name;
      if(handle.kind==="directory")dirs.push([handle,path+"/"]);
      else {
        try{result.push(localFile(await handle.getFile(),path,handle))}
        catch{result.push({filename:handle.name,path,id:path,reason:"Could not read file"})}
      }
    }
  }
  return result.sort((a,b)=>a.path.localeCompare(b.path));
}
export function fileListEntries(files) {
  const entries=Array.from(files,file=>localFile(file,file.webkitRelativePath.split("/").slice(1).join("/")||file.name));
  return entries.filter(f=>!f.path.split("/").some(part=>part.startsWith(".")||part.startsWith("~$")));
}
const sensitive = /grading|gradebook|admin|reimbursement|student|submission|taxidia|exam|answer.key|solutions?|marks|confidential|private|roster|assessment|(?:^|[\W_])(?:tn|sol|\d{8,10})(?:[\W_]|$)|(?:with|teaching)[\s_-]+notes|teacher|instructor|assignment|feedback|script\b|teaching with|\.xlsx$/i;
export async function classify(items,mode,collectionId,materials,valid=()=>true,owner) {
  if(items.length>1000)throw Error("Choose a smaller folder with at most 1,000 files.");
  const collection=await digest(JSON.stringify([mode,collectionId]));
  const active=materials.filter(m=>m.state!=="removed");
  const replaced=new Set(active.map(m=>m.replaces).filter(Boolean));
  const rows=active.filter(m=>!replaced.has(m.id));
  const entries=await mapLimited(items,2,async(item,index)=>{
    if(!valid())throw cancelled();
    const {filename,size}=item;
    const key=await digest(JSON.stringify([collection,item.id]));
    const out={...item,index,sensitive:sensitive.test(item.path||filename),key};
    const reason=item.reason || (!/\.(pdf|docx|pptx|xlsx|txt|md)$/i.test(filename)?"Unsupported file":
      size===0?"Empty file":size>maxBytes?"Over 20 MiB":filename.length>180?"Name too long":"");
    if(reason)return {...out,status:reason};
    let revision=item.revision;
    if(mode==="local"){
      try{revision=await digest(await (await item.read()).arrayBuffer())}
      catch{return {...out,status:"Cannot read. Make available offline and retry."}}
    }
    const source={type:mode,key,revision,collection};
    const prior=rows.find(f=>f.importKey===key);
    const duplicate=mode==="local" && rows.find(f=>f.version===revision);
    const same=prior || duplicate;
    if(!same)return {...out,source,status:"New"};
    const equal=mode==="local"?same.version===revision:same.importRevision===revision;
    const replaceable=prior && !prior.replaces && prior.state==="ready" && prior.audience==="students";
    return {...out,source,status:equal?"Unchanged":replaceable?"Updated":"Review existing import",
      locked:!replaceable,replaces:replaceable?prior.id:undefined};
  });
  const keys=new Set(entries.map(f=>f.key));
  const absent=active.filter(m=>m.importCollection===collection&&m.importKey&&!keys.has(m.importKey)&&(!owner||m.authorizedBy===owner));
  const missing=absent.map(m=>m.filename);
  const removals=mode==="local"?absent.filter(m=>m.audience==="students").map(({id,filename})=>({id,filename})):[];
  return {entries,missing,removals};
}
export async function stageData(entry) {
  const blob=await entry.read();
  if(!blob.size || blob.size>maxBytes)throw Error("The file is empty or over 20 MiB.");
  if(entry.source.type==="local"&&await digest(await blob.arrayBuffer())!==entry.source.revision)
    throw Error("File changed after review. Rescan before importing.");
  const base64=await new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(",")[1]);
    reader.onerror=()=>reject(Error("Unable to read this file. Rescan the folder."));
    reader.readAsDataURL(blob);
  });
  return {filename:entry.filename,base64,source:entry.source,...(entry.replaces?{replaces:entry.replaces}:{})};
}

// Only remember a connection on explicit request. No tokens or file contents.
export async function selectionRecord(key, value) {
  const db=await new Promise((ok,fail)=>{
    const req=indexedDB.open("stouras.tutor.selections",1);
    req.onupgradeneeded=()=>req.result.createObjectStore("sources");
    req.onsuccess=()=>ok(req.result);
    req.onerror=()=>fail(req.error);
  });
  try {
    return await new Promise((ok,fail)=>{
      const tx=db.transaction("sources",value===undefined?"readonly":"readwrite");
      const store=tx.objectStore("sources");
      const request=value===undefined?store.get(key):value===null?store.delete(key):store.put(value,key);
      tx.oncomplete=()=>ok(request.result);
      tx.onabort=()=>fail(tx.error);
    });
  }finally{db.close()}
}
