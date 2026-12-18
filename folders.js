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
    <label>Folder location<input name="location" maxlength="1024"></label>
    <p id="folder-help"></p>
    <p>Selected content can go to Firebase and your configured AI providers for indexing and answers. Material you mark for student retrieval can appear in student answers after publication. <a href="./privacy.html" target="_blank" rel="noopener">Privacy policy</a></p>
    <p>The tutor scans the selected folder and its subfolders. It remembers the location and file list for this module. Reconnect to check for changes.</p>
    <div class="actions"><button type="button" id="scan-folder">Connect &amp; scan folder</button>
    <button type="button" id="forget-folder" hidden>Disconnect</button></div>
    <p id="folder-status" role="status"></p><div id="folder-list"></div>
  </div>`;

export function bindFolders({ form, moduleId, googleToken, api, esc, run, refreshRows, epoch }) {
  const fields = form.elements;
  const box = form.querySelector("#folder-fields"),
    list = box.querySelector("#folder-list");
  const status = box.querySelector("#folder-status"),
    disconnect = box.querySelector("#forget-folder");
  const button = form.querySelector("#submit-materials");
  const mode = () => fields.mode.value;
  let token,
    scan,
    saved,
    sequence = 0;
  function showSaved() {
    disconnect.hidden = saved?.provider !== mode();
    for (const option of fields.mode.options) {
      const label = option.textContent.replace(/ · saved$/, "");
      option.textContent = label + (option.value === saved?.provider ? " · saved" : "");
    }
  }
  function reset() {
    sequence++;
    scan = token = null;
    list.replaceChildren();
    status.textContent = "";
    if (!box.hidden) button.disabled = true;
  }
  function change() {
    const cloud = ["drive", "dropbox"].includes(mode());
    box.hidden = !cloud;
    reset();
    showSaved();
    fields.location.value = saved?.provider === mode() ? saved.location : "";
    fields.location.required = cloud;
    fields.location.placeholder =
      mode() === "drive" ? "https://drive.google.com/drive/folders/…" : "/OIM";
    box.querySelector("#folder-help").textContent =
      mode() === "drive"
        ? "Paste a Google Drive folder link. Google asks for read access across your Drive. Use your tutor Google account. Docs and Slides are exported to PDF."
        : "Use a folder inside Dropbox/Apps/Stouras Module Tutor. Enter / for this folder or /OIM for its OIM subfolder. Dropbox access is read-only and limited to the app folder.";
    button.disabled = cloud;
    if (cloud) button.textContent = "Import selected files";
  }
  fields.location.oninput = reset;
  api("folder", { module: moduleId })
    .then((result) => {
      if (!form.isConnected || saved !== undefined || !result.provider) return;
      saved = result;
      if (mode() === saved.provider && !fields.location.value) change();
      else showSaved();
    })
    .catch(() => {
      status.textContent = "Could not load saved folder. Reconnect to scan.";
    });
  disconnect.onclick = (e) =>
    run(async () => {
      await api("disconnectFolder", { module: moduleId });
      saved = null;
      change();
      status.textContent = "Folder forgotten. Imported snapshots remain until you remove them.";
    }, e.currentTarget);
  box.querySelector("#scan-folder").onclick = (e) =>
    run(async () => {
      if (!fields.location.reportValidity()) return;
      reset();
      const provider = mode(),
        location = fields.location.value,
        current = sequence;
      const valid = () => current === sequence && form.isConnected;
      try {
        status.textContent = "Requesting read access…";
        const credential = provider === "drive" ? await googleToken() : await dropboxToken();
        if (!valid()) return;
        status.textContent = "Scanning the folder and subfolders…";
        const result = await api("scanFolder", { module: moduleId, provider, location, token: credential });
        if (!valid()) return;
        saved = { provider, location };
        token = credential;
        scan = result.scan;
        showSaved();
        const available = result.entries.filter((f) => ["New", "Updated"].includes(f.status));
        const missing = result.missing || [];
        status.textContent =
          available.length +
          " new or updated out of " +
          result.entries.length +
          " files. Review the selection before importing.";
        list.innerHTML =
          (missing.length
            ? '<p class="warning">Missing from folder. Still in the tutor until you remove them. ' +
              esc(missing.join(", ")) +
              "</p>"
            : "") +
          (available.length
            ? '<p>Review the list for private records. Likely sensitive files are unchecked by default.</p><label class="check"><input type="checkbox" id="all-files" checked> Select suggested changes</label><button type="button" id="only-pdfs">Select suggested PDFs only</button>'
            : "") +
          '<div class="folder-files">' +
          result.entries
            .map(
              (f) =>
                '<label class="check"><input type="checkbox" name="entry" value="' +
                Number(f.index) +
                '" ' +
                (available.includes(f)
                  ? f.sensitive
                    ? "data-sensitive"
                    : "checked"
                  : f.status === "Unchanged"
                    ? "data-rebuild"
                    : "disabled") +
                "><span>" +
                esc(f.path || f.filename) +
                "</span><small>" +
                esc(f.status) +
                (f.status === "Unchanged" ? " · Select to rebuild" : "") +
                (f.sensitive ? " · Review" : "") +
                "</small></label>",
            )
            .join("") +
          "</div>";
        const all = list.querySelector("#all-files");
        const suggested = (i) => !i.hasAttribute("data-sensitive") && !i.hasAttribute("data-rebuild");
        const entries = () => [...list.querySelectorAll("input[name=entry]:enabled")];
        function updateSelection() {
          const inputs = entries();
          button.disabled = !inputs.some((i) => i.checked);
          if (!all) return;
          const changes = inputs.filter(suggested);
          all.checked = changes.length > 0 && changes.every((i) => i.checked);
          all.indeterminate = !all.checked && changes.some((i) => i.checked);
        }
        if (all) {
          all.onchange = () => {
            for (const i of entries()) i.checked = all.checked && suggested(i);
          };
          list.querySelector("#only-pdfs").onclick = () => {
            for (const i of entries())
              i.checked = suggested(i) && /\.pdf$/i.test(result.entries[i.value].filename);
            updateSelection();
          };
        }
        list.onchange = updateSelection;
        updateSelection();
      } catch (error) {
        if (valid()) status.textContent = error.message;
      }
    }, e.currentTarget);
  return {
    change,
    async stage(options, errors) {
      const selected = [...list.querySelectorAll("input[name=entry]:checked:enabled")];
      if (!selected.length || !token) throw Error("Connect a folder and select at least one file.");
      const current = sequence,
        user = epoch();
      let done = 0;
      for (const [i, input] of selected.entries()) {
        if (epoch() !== user || sequence !== current || !form.isConnected) return;
        status.textContent = "Importing " + (i + 1) + " of " + selected.length + "…";
        try {
          await api("importFile", {
            ...options,
            module: moduleId,
            scan,
            index: Number(input.value),
            token,
            rebuild: input.hasAttribute("data-rebuild"),
          });
          input.disabled = true;
          input.checked = false;
          input.parentElement.querySelector("small").textContent = "Staged";
          done++;
        } catch (error) {
          const li = document.createElement("li");
          li.textContent = input.parentElement.querySelector("span").textContent + " — " + error.message;
          errors.append(li);
        }
      }
      status.textContent = done + " of " + selected.length + " imported. Review the build next.";
      await refreshRows();
    },
  };
}
