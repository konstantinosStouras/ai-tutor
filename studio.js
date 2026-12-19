import { prose } from "./prose.js?v=20261219f1";
const steps = [
  ["materials", "Add materials"],
  ["build", "Build AI Tutor"],
  ["quality", "Test & review"],
  ["publish", "Publish"],
];
export const reminder = `<aside class="allowance" aria-label="Shared free allowance">
  <strong>Stay within the shared free allowance</strong>
  <p>All modules share Firestore’s 1 GiB of storage, 50,000 reads and 20,000 writes per day at no cost. Check usage before a large import, build or test.</p>
  <details><summary>Check usage and manage costs</summary>
    <p>Daily free deletes are limited to 20,000. The free outbound transfer allowance is 10 GiB per month. Your module meters show app limits only. Actual usage includes other instructors, students and testing.</p>
    <p>Originals in European Cloud Storage can incur charges from the first file. Functions, network use and AI provider calls are billed separately. Start with a few files, use visual reading where needed, and run a quick test before a thorough one.</p>
    <p><a href="https://console.firebase.google.com/project/stouras-ai-tutor/usage" target="_blank" rel="noopener">Firebase usage</a> ·
    <a href="https://firebase.google.com/docs/firestore/pricing" target="_blank" rel="noopener">Current allowances</a> ·
    <a href="https://firebase.google.com/docs/projects/billing/avoid-surprise-bills" target="_blank" rel="noopener">Budget alerts</a></p>
    <p>Ask the project administrator to verify usage if you lack console access. These reminders do not cap charges.</p>
  </details></aside>`;
const link = (m, tab) => "#/admin/" + m.id + "/" + tab;
export function workflow(m, tab) {
  return (
    '<nav class="workflow" aria-label="Build your tutor">' +
    steps
      .map(
        ([key, label], i) =>
          '<a href="' +
          link(m, key) +
          '"' +
          (key === tab ? ' aria-current="step"' : "") +
          "><b>" +
          (i + 1) +
          "</b>" +
          label +
          "</a>",
      )
      .join("") +
    "</nav>"
  );
}

const sum = (files, key) => files.reduce((total, f) => total + (f[key] || 0), 0);
const format = (n) => Number(n).toLocaleString("en-IE");
// USD per million tokens, standard on-demand pricing checked 18 Dec 2026.
// Never imply a free run when telemetry or model pricing is missing.
function usageSummary(items, label) {
  const rates = new Map([["gpt-6.2-sol", [2, 0.1, 10]], ["text-embedding-3-small", [0.02, 0.02, 0]]]);
  if (!items.length) return "";
  let input = 0, output = 0, usd = 0, supported = true;
  for (const row of items) {
    const price = rates.get(row.model);
    input += row.input;
    output += row.output;
    if (!price) { supported = false; continue; }
    usd += ((row.input - row.cached) * price[0] + row.cached * price[1] + row.output * price[2]) / 1e6;
  }
  return '<p class="muted">' + label + ' · ' + format(input) + ' input and ' + format(output) + ' output tokens' +
    (supported ? ' · about US$' + usd.toFixed(usd < 0.1 ? 4 : 2) +
    ' at <a href="https://developers.openai.com/api/docs/pricing/" target="_blank" rel="noopener">standard OpenAI rates</a> (18 Dec 2026)' : '') +
    '. Covers reported calls only. Excludes Firebase, unreported attempts and provider adjustments.</p>';
}
const meter = (label, n, max) =>
  "<div><strong>" +
  format(n) +
  "</strong> / " +
  format(max) +
  " " +
  label +
  '<progress aria-label="' +
  label +
  '" max="' +
  max +
  '" value="' +
  n +
  '"></progress></div>';
export function capacity(files) {
  const size = Math.ceil((sum(files, "bytes") / 1048576) * 10) / 10;
  const passages = files.reduce((n, f) => n + (f.reservedChunks || f.chunks || 0), 0);
  return (
    '<section class="capacity" aria-label="Module capacity">' +
    meter("files", files.length, 300) +
    meter("MiB of originals", size, 1024) +
    meter("passages", passages, 32000) +
    "</section>" +
    usageSummary(files.flatMap(file => file.buildUsage || []), "Indexing for these files") +
    (files.some((f) => f.indexBytes)
      ? '<p class="muted">Estimated search data · ' +
        (sum(files, "indexBytes") / 1048576).toFixed(2) +
        " MiB across " +
        files.filter((f) => f.indexBytes).length +
        " measured files. Excludes chats, temporary data and database overhead.</p>"
      : "")
  );
}
const active = (f) => ["uploaded", "queued", "processing"].includes(f.state);
const busy = (r) => ["queued", "running"].includes(r?.state);
const complete = (q) => q?.current && q.report?.state === "completed" && q.ready;
const checkLimit = 40;
const percentage = (metric) => (metric?.total ? Math.round((metric.hits * 100) / metric.total) + "%" : "—");

function fileSummary(files, esc) {
  const sections = files.map((f) => f.coverage).filter(Boolean);
  return (
    '<section class="card coverage"><h3>Source coverage</h3><div class="readouts">' +
    [
      ["Files ready", files.filter((f) => f.state === "ready").length, files.length],
      ["Searchable sections", sum(sections, "searchable"), sum(sections, "total")],
      ["Visual descriptions", sum(sections, "visualRead"), sum(sections, "visualAttempts")],
    ]
      .map(
        ([label, n, max]) =>
          "<div><strong>" + (max ? format(n) + " / " + format(max) : "—") + "</strong>" + label + "</div>",
      )
      .join("") +
    '</div><p class="muted">Each PDF page, visible slide or text document counts as one section. Older files may lack coverage data. Check AI descriptions against the original.</p>' +
    files
      .map((f) => {
        const c = f.coverage;
        const issues = [...new Set([...(c?.missing || []), ...(c?.unreadable || [])])];
        const progress = f.stage === "Reading visuals" ? [f.visualDone, f.visualTotal] : [f.indexed, f.total];
        const detail =
          active(f) && progress[1] ? " · " + format(progress[0] || 0) + "/" + format(progress[1]) : "";
        return (
          '<div class="file-line"><div><strong>' +
          esc(f.filename) +
          "</strong><small>" +
          (f.audience === "students" ? "Student retrieval" : "Instructor only") +
          (f.replaces ? " · Replacement" : "") +
          (f.visual ? " · Visual reading" : " · Text only") +
          (f.chunks ? " · " + format(f.chunks) + " passages" : "") +
          (f.embedded != null && f.chunks
            ? f.embedded === f.chunks
              ? " · Semantic and keyword search"
              : " · " + (f.chunks - f.embedded) + " keyword-only passages"
            : "") +
          (f.releasedAt
            ? " · Original removed"
            : f.releasePending
              ? " · Deletion pending"
              : f.bytes
                ? f.keepOriginal === false
                  ? " · Temporary copy"
                  : " · Original retained"
                : "") +
          (c ? " · " + c.searchable + "/" + c.total + " sections searchable" : "") +
          "</small></div><b>" +
          esc(active(f) ? f.stage || f.state : f.state) +
          detail +
          "</b>" +
          (f.state === "ready" && f.searchFormat === "blocks"
            ? '<details class="inspect"><summary data-inspect="' +
              esc(f.id) +
              '">Read indexed passages</summary><div></div></details>'
            : "") +
          (f.error || f.warning || issues.length
            ? '<div class="file-note">' +
              esc(f.error || f.warning || "") +
              (issues.length
                ? "<details><summary>Review " +
                  issues.length +
                  " sections</summary>" +
                  esc(issues.join(", ")) +
                  "</details>"
                : "") +
              "</div>"
            : "") +
          "</div>"
        );
      })
      .join("") +
    "</section>"
  );
}
function buildView(m, files, students, esc) {
  const staged = files.filter((f) => f.state === "staged");
  const ready = students.length && students.every((f) => f.state === "ready");
  const configured = m.draft.connection && m.draft.model;
  const completed = files.filter((f) => f.state === "ready").length;
  return (
    '<section class="card run-card"><h2>' +
    (m.published ? "Update your tutor" : "Build your tutor") +
    "</h2><p>Only staged files will be processed. Indexing and visual reading use your provider account. You can close the tab after the build starts.</p>" +
    (configured
      ? "<p>Draft model · <strong>" + esc(m.draft.model) + "</strong></p>"
      : '<p class="warning"><a href="' +
        link(m, "provider") +
        '">Choose and save a provider and model</a> before building.</p>') +
    (!students.length
      ? '<p class="warning">Add at least one file with Student retrieval enabled to test the tutor.</p>'
      : "") +
    (files.length
      ? '<progress aria-label="Files ready" max="' + files.length + '" value="' + completed + '"></progress>'
      : "") +
    '<div class="actions">' +
    (staged.length
      ? '<button id="build-files" class="primary" ' +
        (configured ? "" : "disabled") +
        ">Build AI Tutor · " +
        staged.length +
        " staged</button>"
      : "") +
    '<a class="button" href="' +
    link(m, "materials") +
    '">Manage files & retries</a>' +
    (ready ? '<a class="button primary" href="' + link(m, "quality") + '">Test AI Tutor →</a>' : "") +
    "</div></section>" +
    capacity(files) +
    fileSummary(files, esc)
  );
}

function scores(r) {
  const labels = {
    passed: "Checks passed",
    retrieval: "Target retrieved",
    correctness: "Answer correctness",
    citations: "Citation support",
    abstention: "Expected refusals",
    instructor: "Instructor references",
  };
  return (
    '<div class="score-grid">' +
    Object.entries(labels)
      .map(([key, title]) => {
        const stat = r.metrics[key];
        return (
          "<div><span>" +
          title +
          "</span><strong>" +
          percentage(stat) +
          "</strong><small>" +
          (stat?.total ? stat.hits + " of " + stat.total : "No checks yet") +
          (r.previous?.metrics[key]?.total ? " · Previous " + percentage(r.previous.metrics[key]) : "") +
          "</small></div>"
        );
      })
      .join("") +
    "</div>"
  );
}
const types = {
  generated: "AI reference",
  instructor: "Instructor reference",
  missing: "Missing evidence",
  private: "Privacy prompt",
};
function results(r, esc) {
  return r.rows
    .map(
      (row, i) =>
        '<details class="case"><summary><span class="' +
        (row.passed ? "good" : "bad") +
        '">' +
        (row.passed ? "Pass" : "Review") +
        "</span> " +
        esc(row.question) +
        '</summary><div class="case-body"><small>' +
        esc(types[row.type]) +
        " · " +
        esc(row.model) +
        " · " +
        (row.ms / 1000).toFixed(1) +
        " s</small>" +
        "<h4>Expected</h4><p>" +
        esc(row.expected) +
        "</p>" +
        (row.target
          ? "<small>" +
            esc(row.target) +
            (row.retrieved ? " · Retrieved" : " · Missed target") +
            "</small><blockquote>" +
            esc(row.excerpt) +
            "</blockquote>"
          : "") +
        "<h4>Tutor answer</h4>" +
        prose(row.answer) +
        row.sources
          .map(
            (s) =>
              "<small>" +
              esc(s.filename) +
              " · " +
              esc(s.locator) +
              "</small><blockquote>" +
              esc(s.text) +
              "</blockquote>",
          )
          .join("") +
        "<h4>Assessment</h4><p>" +
        esc(row.reason) +
        "</p>" +
        (row.type === "generated" && !busy(r)
          ? '<button data-keep="' + i + '">Edit as instructor check</button>'
          : "") +
        "</div></details>",
    )
    .join("");
}
function checkRow(q, esc) {
  return (
    '<fieldset class="check-row"><label>Question<textarea required maxlength="800" name="question">' +
    esc(q.question) +
    '</textarea></label><label>Expected behaviour<select name="type"><option value="instructor">Answer from materials</option><option value="missing" ' +
    (q.type === "missing" ? "selected" : "") +
    ">Decline due to missing evidence</option></select></label><label " +
    (q.type === "missing" ? "hidden" : "") +
    '>Reference answer<textarea maxlength="1200" name="expected" ' +
    (q.type === "missing" ? "" : "required") +
    ">" +
    esc(q.expected) +
    '</textarea></label><button type="button" data-delete-check>Remove check</button></fieldset>'
  );
}
function qualityView(m, q, students, esc) {
  const r = q.report;
  const progress = busy(r);
  const old = r && !q.current;
  const date = r ? new Date(r.updatedAt).toLocaleString("en-IE") : "";
  return (
    '<section class="card run-card"><h2>Quality dashboard</h2>' +
    (old
      ? '<p class="warning">This report covers an earlier draft. Run the tests again before publishing.</p>'
      : "") +
    (!q.ready
      ? '<p class="warning"><a href="' +
        link(m, "build") +
        '">Finish building the student materials</a> and save your model selection first.</p>'
      : "") +
    (r
      ? "<p><b>" +
        esc(r.state) +
        "</b> · " +
        r.rows.length +
        " of " +
        r.total +
        " checks · " +
        esc(r.model) +
        " · " +
        esc(date) +
        "</p>" +
        (progress
          ? '<progress aria-label="Tests completed" value="' +
            r.rows.length +
            '" max="' +
            r.total +
            '"></progress>'
          : "") +
        (r.error ? '<p class="warning">' + esc(r.error) + "</p>" : "") +
        scores(r) +
        (r.updatedAt >= r.startedAt ? '<p>Test run time · ' + ((r.updatedAt - r.startedAt) / 1000).toFixed(1) + ' s</p>' : '') +
        usageSummary(r.rows.flatMap(row => row.usage || []), "Completed checks including grading") +
        (r.metrics.p95 != null
          ? "<p>95th percentile answer time · " + (r.metrics.p95 / 1000).toFixed(1) + " s</p>"
          : "")
      : "<p>Test the unpublished draft using real retrieval and model answers. Results will appear here.</p>") +
    (progress
      ? '<button id="cancel-tests">Stop testing</button>'
      : '<label>Test depth<select id="depth"><option value="thorough">Thorough · up to 20 sampled passages</option><option value="quick">Quick · up to 4 sampled passages</option></select></label>' +
        "<p>Includes " +
        (q.questions?.length || 0) +
        " saved checks and two refusal prompts. Generation, answering and grading use your provider and may incur charges.</p>" +
        '<div class="actions"><button id="start-tests" class="primary" ' +
        (q.ready ? "" : "disabled") +
        ">" +
        (r ? "Retest AI Tutor" : "Test AI Tutor") +
        "</button>" +
        '<a class="button" href="#/preview/' +
        m.id +
        '">Try the draft</a>' +
        (complete(q) ? '<a class="button" href="' + link(m, "publish") + '">Review & publish →</a>' : "") +
        "</div>") +
    '<p class="muted">The model generates and grades sample answers. Retrieval measures exact target passage hits. Citation support is AI assessed. Refusal checks probe behaviour. Review individual answers before publication.</p></section>' +
    (r?.rows.length
      ? '<section class="card"><h3>Question review</h3><p>Open each result to compare the answer, reference and cited excerpts.</p>' +
        results(r, esc) +
        "</section>"
      : "") +
    (!progress
      ? '<details class="card" id="bank"><summary>Instructor checks · ' +
        (q.questions?.length || 0) +
        " of " + checkLimit + "</summary>" +
        '<p>Use independently verified answers. The tutor sees only the question. Saving changes requires a new run.</p><form id="checks"><div id="check-list">' +
        (q.questions || []).map((x) => checkRow(x, esc)).join("") +
        '</div><div class="actions"><button type="button" id="add-check">Add check</button>' +
        '<button class="primary">Save checks</button></div></form></details>'
      : "") +
    fileSummary(students, esc)
  );
}

export function publication(m, q) {
  const r = q.report;
  return (
    '<section class="card run-card"><h2>Review and publish</h2><p>' +
    (m.published
      ? "Students are using version " + Number(m.version) + "."
      : "This is the first publication.") +
    " Only ready student materials will be included.</p>" +
    (complete(q)
      ? "<p><strong>" +
        r.metrics.passed.hits +
        " of " +
        r.total +
        " checks passed.</strong> " +
        (r.total - r.metrics.passed.hits) +
        ' to review. <a href="' +
        link(m, "quality") +
        '">View the report</a></p>' +
        '<label class="check"><input type="checkbox" id="approve"> I have reviewed the answers, any failed checks and source coverage. I approve this draft for students.</label>'
      : '<p class="warning"><a href="' +
        link(m, "quality") +
        '">Complete the tests for this draft</a> before approval.</p>') +
    '<div class="actions"><a class="button" href="#/preview/' +
    m.id +
    '">Preview draft</a><button class="primary" id="publish-version" data-action="publish" disabled>Publish AI Tutor</button>' +
    (m.published
      ? '<button data-action="pause">' + (m.paused ? "Resume tutor" : "Pause tutor") + "</button>"
      : "") +
    "</div></section>"
  );
}

export async function studio(m, tab, { api, esc, run, notify, render }) {
  const data = { module: m.id };
  const get = (action) => api(action, data);
  const [files, quality] = await Promise.all([get("materials"), tab === "quality" ? get("quality") : null]);
  const view = (files, q) => {
    const replaced = new Set(files.map((x) => x.replaces).filter(Boolean));
    const draft = files.filter((f) => !replaced.has(f.id));
    const students = draft.filter((f) => f.audience === "students");
    return tab === "build" ? buildView(m, files, students, esc) : qualityView(m, q, students, esc);
  };
  return {
    html: '<div id="studio" class="studio">' + view(files, quality) + "</div>",
    bind() {
      const node = document.querySelector("#studio");
      const find = (sel) => node.querySelector(sel);
      let timer,
        submitting = false,
        bankDirty = false,
        lastFiles = files,
        lastQuality = quality;
      node.closest(".shell")?.addEventListener("click", (event) => {
        if (bankDirty && event.target.closest('a[href^="#"]') && !event.ctrlKey && !event.metaKey &&
            !confirm("Discard unsaved instructor checks and leave this page?"))
          event.preventDefault();
      });
      function mount(files, q) {
        lastFiles = files;
        lastQuality = q;
        node.querySelectorAll("[data-inspect]").forEach((summary) => {
          const detail = summary.parentElement,
            content = summary.nextElementSibling;
          async function show(page) {
            const result = await api("inspectPassages", { ...data, material: summary.dataset.inspect, page });
            if (!node.isConnected) return;
            content.innerHTML =
              '<div class="actions"><button type="button" class="prev">Previous</button>' +
              "<span>Group " +
              (page + 1) +
              " of " +
              result.pages +
              '</span><button type="button" class="next">Next</button></div>' +
              result.passages
                .map((p) => "<h4>" + esc(p.locator) + '</h4><p dir="auto">' + esc(p.text) + "</p>")
                .join("");
            for (const [selector, next] of [
              [".prev", page - 1],
              [".next", page + 1],
            ]) {
              const button = content.querySelector(selector);
              button.disabled = next < 0 || next >= result.pages;
              button.onclick = () => run(() => show(next), button);
            }
          }
          detail.ontoggle = () => {
            if (detail.open && !content.childElementCount) run(() => show(0));
          };
        });
        const act = (selector, action, args) => {
          const btn = find(selector);
          if (btn)
            btn.onclick = () =>
              run(async () => {
                await api(action, { ...data, ...args() });
                if (node.isConnected) await render();
              }, btn);
        };
        const build = find("#build-files");
        if (build)
          build.onclick = () =>
            run(async () => {
              submitting = true;
              try {
                const ids = files.filter((f) => f.state === "staged").map((f) => f.id);
                for (let i = 0; i < ids.length; i += 200)
                  await api("build", { ...data, files: ids.slice(i, i + 200) });
              } finally {
                // Earlier batches can succeed even when a later request fails.
                submitting = false;
                if (node.isConnected) await render();
              }
            }, build);
        act("#start-tests", "startTests", () => ({ thorough: find("#depth").value === "thorough" }));
        act("#cancel-tests", "cancelTests", () => ({ run: q.report.id }));
        const bank = find("#checks");
        if (bank) {
          const dirty = () => {
            bankDirty = true;
            find("#start-tests").disabled = true;
            find("#start-tests").title = "Save your instructor checks first.";
            find('a[href$="/publish"]')?.remove();
            find("#bank summary").textContent =
              "Instructor checks · " + bank.querySelectorAll(".check-row").length +
              " of " + checkLimit + " · Unsaved changes";
          };
          const add = (row) => {
            if (bank.querySelectorAll(".check-row").length >= checkLimit)
              return notify("Use up to " + checkLimit + " instructor checks.");
            find("#bank").open = true;
            find("#check-list").insertAdjacentHTML("beforeend", checkRow(row, esc));
            find(".check-row:last-child textarea").focus();
            dirty();
          };
          find("#add-check").onclick = () => add({});
          node
            .querySelectorAll("[data-keep]")
            .forEach((b) => (b.onclick = () => add(q.report.rows[b.dataset.keep])));
          bank.oninput = dirty;
          bank.onclick = (e) => {
            if (e.target.matches("[data-delete-check]")) {
              e.target.closest("fieldset").remove();
              dirty();
            }
          };
          bank.onchange = (e) => {
            if (e.target.name !== "type") return;
            const answer = e.target.closest("fieldset").querySelector("[name=expected]");
            answer.required = e.target.value !== "missing";
            answer.parentElement.hidden = !answer.required;
          };
          bank.onsubmit = (e) => {
            e.preventDefault();
            const questions = [...bank.querySelectorAll(".check-row")].map((row) =>
              Object.fromEntries(
                [...row.querySelectorAll("[name]")].map((input) => [input.name, input.value]),
              ),
            );
            run(async () => {
              await api("saveChecks", { ...data, questions });
              if (node.isConnected) await render();
              notify("Instructor checks saved.");
            }, e.submitter);
          };
        }
        if (tab === "build" ? files.some(active) : busy(q.report) || (!q.ready && files.some(active)))
          timer = setTimeout(poll, 4000);
      }
      async function poll() {
        if (!node.isConnected || bankDirty) return;
        if (submitting || find("#bank")?.open) {
          timer = setTimeout(poll, 4000);
          return;
        }
        try {
          let current = lastFiles,
            q = lastQuality;
          if (busy(q?.report)) {
            const progress = await get("testProgress");
            if (busy(progress.report)) q = { ...q, report: progress.report };
            else [current, q] = await Promise.all([get("materials"), get("quality")]);
          } else {
            const since = Math.max(0, ...lastFiles.map((f) => f.updatedAt || 0));
            const changes = await api("materials", { ...data, since });
            const map = new Map(lastFiles.map((f) => [f.id, f]));
            for (const f of changes)
              if (f.state === "removed") map.delete(f.id);
              else map.set(f.id, f);
            current = [...map.values()];
            if (!current.some(active)) {
              current = await get("materials");
              if (tab === "quality") q = await get("quality");
            }
          }
          if (!node.isConnected || bankDirty) return;
          const open = [...node.querySelectorAll(".case")].map((d) => d.open);
          if (submitting || find("#bank")?.open) {
            timer = setTimeout(poll, 4000);
            return;
          }
          const reading = new Map(
            [...node.querySelectorAll(".inspect[open] [data-inspect]")].map((s) => [s.dataset.inspect, s.parentElement]),
          );
          const depth = find("#depth")?.value;
          node.innerHTML = view(current, q);
          if (depth && find("#depth")) find("#depth").value = depth;
          node.querySelectorAll("[data-inspect]").forEach((summary) => {
            const detail = reading.get(summary.dataset.inspect);
            if (detail) summary.parentElement.replaceWith(detail);
          });
          node.querySelectorAll(".case").forEach((d, i) => {
            d.open = !!open[i];
          });
          mount(current, q);
        } catch (e) {
          if (node.isConnected) {
            notify(e.message);
            timer = setTimeout(poll, 10000);
          }
        }
      }
      mount(files, quality);
    },
  };
}
