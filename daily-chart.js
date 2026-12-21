const dayMs = 86400000;
const dateAt = time => new Date(time).toISOString().slice(0, 10);
const tick = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

// Position only active days. Missing dates still occupy their full share of the axis.
export function dailyChart(days, from, to, today, label) {
  const active = Object.keys(days).filter(d => days[d] > 0).sort();
  const first = from || active[0] || to || today;
  const last = to || (from ? today : active.at(-1)) || first;
  const start = Date.parse(first);
  const length = 1 + (Date.parse(last) - start) / dayMs;
  const offset = date => (Date.parse(date) - start) / dayMs;
  const peak = active.reduce((best,d) => days[d] > days[best] ? d : best, active[0] || first);
  const max = days[peak] || 0;
  const step = Math.max(1, Math.ceil(max / 4));
  const lines = Math.max(1, Math.ceil(max / step));
  const scale = lines * step;
  const center = i => (i + 0.5) * 100 / length;
  const date = i => dateAt(start + i * dayMs);
  const describe = i => {
    const count = days[date(i)] || 0;
    return date(i) + " · " + count + (count === 1 ? " question" : " questions");
  };
  const intervals = Math.min(4, length - 1);
  const ticks = Array.from({length: intervals + 1}, (_,i) => {
    const index = Math.round(i * (length - 1) / (intervals || 1));
    const time = start + dayMs * index;
    const text = length > 365 ? date(index) : tick.format(time);
    const x = center(index);
    return `<span style="left:${x}%;transform:translateX(-${x}%)">${text}</span>`;
  });
  const html = `<figure class="daily-chart" aria-labelledby="daily-title">
    <figcaption><strong id="daily-title">Daily questions · ${label}</strong>
      <span>${first === last ? first : first + " – " + last} (UTC)</span></figcaption>
    ${!max && !from && !to ? "<p>No questions recorded yet.</p>" : `
    <div class="daily-plot">
      ${Array.from({length: lines + 1}, (_,i) =>
        `<div class="daily-rule" style="bottom:${100 * i / lines}%"><span>${i * step}</span></div>`).join("")}
      ${active.map(d => `<div class="daily-bar" style="left:${center(offset(d))}%;width:${74 / length}%;height:${100 * days[d] / scale}%">
        ${length <= 6 ? `<strong>${days[d]}</strong>` : ""}</div>`).join("")}
      ${max ? "" : '<span class="daily-empty">No questions in this range</span>'}
      <div class="daily-axis">${ticks.join("")}</div>
    </div>
    ${max ? `<div class="daily-detail"></div>` : ""}`}
  </figure>`;
  return { html, bind() {
    if (!max) return;
    const plot = document.querySelector(".daily-plot");
    const detail = document.querySelector(".daily-detail");
    const show = i => {
      detail.textContent = describe(i);
      plot.style.setProperty("--day", center(i) + "%");
      plot.setAttribute("aria-valuenow", i);
      plot.setAttribute("aria-valuetext", describe(i));
    };
    if (length === 1) {
      detail.textContent = describe(0);
      return;
    }
    plot.tabIndex = 0;
    plot.setAttribute("role", "slider");
    plot.setAttribute("aria-label", "Explore daily questions by date");
    plot.setAttribute("aria-valuemin", 0);
    plot.setAttribute("aria-valuemax", length - 1);
    const select = i => show(Math.max(0, Math.min(length - 1, i)));
    plot.onpointermove = plot.onpointerdown = e => {
      const box = plot.getBoundingClientRect();
      select(Math.floor((e.clientX - box.left) * length / box.width));
    };
    plot.onkeydown = e => {
      const i = Number(plot.getAttribute("aria-valuenow"));
      const next = { ArrowLeft:i-1, ArrowDown:i-1, ArrowRight:i+1, ArrowUp:i+1, Home:0, End:length-1 }[e.key];
      if (next !== undefined) { e.preventDefault(); select(next); }
    };
    show(offset(peak));
  }};
}
