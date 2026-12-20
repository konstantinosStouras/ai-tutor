# Module Tutor frontend

Static HTML, CSS and JavaScript for the existing GitHub Pages site. Publish this
repository as the `ai-tutor` submodule in `konstantinosStouras.github.io`; do not
enable a second Pages site or change the website CNAME/Jekyll configuration.

The public entry shows only Google sign-in. Module data, dashboards and
conversation history load only after authentication and server authorization.
The chat and instructor preview use an emerald accent by default. Settings saves
the colour and light/dark preference per signed-in account in local browser storage.
The conversation menu exports one chat or removes it from personal history.
Privacy & data provides the module-wide export and erasure request. Removing a
chat from history leaves instructor review records subject to retention.

The chat appearance and single-conversation download live in `appearance.js`.
Load `study.css` after the shared styles. Run the sibling backend's
`node --test functions/test/frontend.test.js` from its repository root to
exercise the UI in Chrome against mocked services.

Routes work without web-server rewrites:

- `/ai-tutor/` — Google sign-in, then the authorized dashboard.
- `/ai-tutor/#/create` — instructor setup.
- `/ai-tutor/#/admin/MODULE_ID` — separate instructor administration.
- Append `/materials`, `/build`, `/quality` or `/publish` to the administration route to open a workflow step. Serve the whole frontend including studio.js, folders.js, studio.css and dropbox.html.
- `/ai-tutor/bmgt41040` — student link, initially derived from the module code. Instructors can edit its ending in **Preview & publication**. Previous endings and legacy `#/t/MODULE_ID` links continue to open the same tutor after authorization. The site's root 404 handler forwards clean paths to the tutor app on GitHub Pages.
- `/ai-tutor/#/preview/MODULE_ID` — authorized instructor draft preview.
- `/ai-tutor/#/privacy/MODULE_ID` — recording, retention, export and erasure details.

`config.js` contains public Firebase identifiers, the Dropbox OAuth app key and an App Check public site key.
For Dropbox, use the app folder under Apps/Stouras Module Tutor. Enter `/` or a path such as `/OIM` inside that folder.
Google Picker uses Google Identity Services with only drive.file and include_granted_scopes disabled. Enable Drive and Picker APIs for the same project as the web client. Configure picker.clientId, picker.appId (project number), and a public picker.developerKey restricted to picker.googleapis.com and the site plus https://docs.google.com/* for the iframe. Never add a client secret. Drive metadata and downloads happen in the browser. OAuth tokens do not go to the tutor API.
The local option scans a read-only File System Access handle or a one-time webkitdirectory selection. Remembering a handle or Picker IDs uses IndexedDB per instructor and module. Users can disconnect and clear these selections. Firebase stores hashes for identifying changes. Each import requires review and explicit authorization.
Never place an AI provider key or service account credential in frontend files.
The backend is maintained separately in `ai-tutor-backend`.

For local development serve this folder over HTTP, authorize localhost in Firebase
Authentication and App Check, and use the backend emulator instructions. No mock
provider or demo account is included in the production frontend. Browser tests
intercept Firebase modules explicitly; their test responses are not live AI.

Local update: student chat now includes microphone dictation, one private document attachment per question, and expandable English translations. The backend update must be deployed alongside this frontend before publishing. Voice input uses stop-and-transcribe; students review the original-language transcript before sending.
