import "./style.css";
import { aggregate, csvForRows, validateResults } from "./data.js";

const REPO = "https://github.com/CaiqueSBrito/EvalLab";
const app = document.querySelector("#app");
let dataset = null;
let activeFile = false;
let filters = { query: "", category: "all", model: "all", status: "all" };
const escapeHTML = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
const number = (n, digits = 0) =>
  new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(n);
const money = (n) =>
  n === null ? "Unknown" : `$${n < 0.01 ? n.toFixed(4) : n.toFixed(3)}`;
const dateLabel = (value) =>
  new Date(value).toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });

function shell() {
  app.innerHTML = `<header class="topbar"><a class="brand" href="./" aria-label="EvalLab home"><span class="brand-mark" aria-hidden="true">E</span><span>Eval<span class="brand-light">Lab</span></span></a><a class="repo-link" href="${REPO}" target="_blank" rel="noreferrer">Run the benchmark <span aria-hidden="true">↗</span></a></header><main id="main"></main><footer><span>EvalLab / model evaluation journal</span><span>Results are measurements, not guarantees.</span></footer>`;
}
function showLoadError(message) {
  document.querySelector("#main").innerHTML =
    `<section class="load-state"><div class="state-mark" aria-hidden="true">!</div><h1>Results are not available yet.</h1><p>${escapeHTML(message)}</p><p>Place the benchmark output at <code>public/results.json</code>, or import a results file below.</p><label class="button secondary import-label">Import results JSON<input id="import-file" type="file" accept="application/json,.json" /></label><a class="text-link" href="${REPO}" target="_blank" rel="noreferrer">Open the repository to run your own benchmark ↗</a><div class="notice" id="notice" role="status" aria-live="polite"></div></section>`;
  document.querySelector("#import-file").addEventListener("change", importFile);
}
function filteredRows() {
  if (!dataset) return [];
  const q = filters.query.trim().toLowerCase();
  return dataset.rows.filter(
    (row) =>
      (filters.category === "all" || row.category === filters.category) &&
      (filters.model === "all" || row.model === filters.model) &&
      (filters.status === "all" ||
        (filters.status === "error"
          ? Boolean(row.error)
          : filters.status === "pass"
            ? row.passed
            : !row.passed)) &&
      (!q ||
        [
          row.case_id,
          row.prompt,
          row.expected,
          row.answer,
          row.model,
          row.category,
          row.error,
        ].some((value) =>
          String(value ?? "")
            .toLowerCase()
            .includes(q),
        )),
  );
}
function render() {
  if (!dataset) return;
  const rows = filteredRows();
  const stats = aggregate(rows).sort(
    (a, b) => b.meanScore - a.meanScore || a.model.localeCompare(b.model),
  );
  const categories = [...new Set(dataset.rows.map((r) => r.category))].sort();
  const models = [...new Set(dataset.rows.map((r) => r.model))].sort();
  const runDate = dateLabel(dataset.generated_at);
  const knownCosts = rows.filter((row) => row.cost_usd !== null);
  const totalCost = knownCosts.length
    ? knownCosts.reduce((sum, row) => sum + row.cost_usd, 0)
    : null;
  document.querySelector("#main").innerHTML =
    `<section class="masthead"><div><h1>Evaluation, in the open.</h1><p class="lede">A prompt-level record of what each model got right, how long it took, and what it cost.</p></div><div class="run-stamp"><span class="live-dot"></span><span>${activeFile ? "Imported file" : "Latest run"}<br><strong>${escapeHTML(runDate)}</strong></span></div></section>
  <section class="summary-strip" aria-label="Run summary"><div><span class="summary-label">Cases in view</span><strong>${number(rows.length)}</strong><span class="summary-note">of ${number(dataset.rows.length)} total</span></div><div><span class="summary-label">Models</span><strong>${number(new Set(rows.map((r) => r.model)).size)}</strong><span class="summary-note">compared</span></div><div><span class="summary-label">Mean pass rate</span><strong>${rows.length ? `${((rows.filter((r) => r.passed).length / rows.length) * 100).toFixed(1)}%` : "—"}</strong><span class="summary-note">across visible rows</span></div><div><span class="summary-label">Known run cost</span><strong>${money(totalCost)}</strong><span class="summary-note">${knownCosts.length} of ${rows.length} costs reported</span></div></section>
  <section class="section-head"><div><h2>Model overview</h2><p>Ranked by mean score · ties resolved by model name</p></div><button class="button secondary" id="import-trigger">Import JSON</button><input id="import-file" type="file" accept="application/json,.json" hidden /></section>
  <div class="overview-grid"><section class="rank-table" aria-label="Model rankings"><div class="rank-header"><span>Rank / model</span><span>Score</span><span>Pass</span><span>Latency</span><span>Mean cost*</span></div>${stats.length ? stats.map((s, i) => `<div class="rank-row"><div class="model-name"><span class="rank-index">${String(i + 1).padStart(2, "0")}</span><span>${escapeHTML(s.model)}<small>${s.cases} ${s.cases === 1 ? "case" : "cases"}${s.errors ? ` · ${s.errors} error${s.errors === 1 ? "" : "s"}` : ""}</small></span></div><div class="score-cell"><strong>${s.meanScore.toFixed(3)}</strong><span class="meter"><i style="width:${Math.max(0, Math.min(100, s.meanScore * 100))}%"></i></span></div><strong>${(s.passRate * 100).toFixed(1)}%</strong><span>${number(s.meanLatency)} ms</span><strong class="cost-cell">${money(s.meanCost)}</strong></div>`).join("") : '<p class="empty inline-empty">No cases match these filters.</p>'}<div class="table-foot">* Mean across rows with a reported cost. Unknown costs are excluded, not counted as $0.</div></section><section class="chart-panel"><div class="chart-heading"><h3>Score × latency</h3><span>lower latency · higher score</span></div>${scatter(stats)}</section></div>
  <section class="section-head case-heading"><div><h2>Prompt ledger</h2><p>Compare each answer against the expected response; open any row for its full record.</p></div><button class="button primary" id="export">Export CSV <span aria-hidden="true">↓</span></button></section>
  <section class="filters" aria-label="Filter prompt ledger"><label class="search-wrap"><span class="sr-only">Search prompts and answers</span><span aria-hidden="true">⌕</span><input id="query" type="search" placeholder="Find a prompt, answer, or case…" value="${escapeHTML(filters.query)}" /></label><label><span class="sr-only">Category</span><select id="category"><option value="all">All categories</option>${categories.map((v) => `<option ${filters.category === v ? "selected" : ""} value="${escapeHTML(v)}">${escapeHTML(v)}</option>`).join("")}</select></label><label><span class="sr-only">Model</span><select id="model"><option value="all">All models</option>${models.map((v) => `<option ${filters.model === v ? "selected" : ""} value="${escapeHTML(v)}">${escapeHTML(v)}</option>`).join("")}</select></label><label><span class="sr-only">Result status</span><select id="status"><option value="all">All outcomes</option><option value="pass" ${filters.status === "pass" ? "selected" : ""}>Passed</option><option value="fail" ${filters.status === "fail" ? "selected" : ""}>Did not pass</option><option value="error" ${filters.status === "error" ? "selected" : ""}>Errors</option></select></label><span class="result-count">${rows.length} shown</span></section>
  <section class="ledger" aria-label="Prompt results">${ledger(rows)}</section><section class="data-note"><span class="note-glyph" aria-hidden="true">i</span><p><strong>Read the numbers with care.</strong> A passing result reflects this benchmark's evaluation rule, not a general claim about a model. Latency and cost vary by provider, settings, and run conditions. Costs marked Unknown were not supplied by the run.</p></section><p class="source-line">Source: <code>${escapeHTML(dataset.source)}</code> · <a href="${REPO}" target="_blank" rel="noreferrer">Run this benchmark with your own models ↗</a></p><div class="notice" id="notice" role="status" aria-live="polite"></div>`;
  document.querySelector("#query").addEventListener("input", (event) => {
    filters.query = event.target.value;
    preserveQueryRender();
  });
  for (const id of ["category", "model", "status"])
    document.querySelector(`#${id}`).addEventListener("change", (event) => {
      filters[id] = event.target.value;
      render();
    });
  document.querySelector("#export").addEventListener("click", exportCsv);
  document
    .querySelector("#import-trigger")
    .addEventListener("click", () =>
      document.querySelector("#import-file").click(),
    );
  document.querySelector("#import-file").addEventListener("change", importFile);
  document
    .querySelectorAll(".case-row")
    .forEach((row) => row.addEventListener("click", () => toggleDetail(row)));
}
function preserveQueryRender() {
  const input = document.querySelector("#query");
  const pos = input.selectionStart;
  render();
  const next = document.querySelector("#query");
  next.focus();
  next.setSelectionRange(pos, pos);
}
function scatter(stats) {
  if (!stats.length) return '<p class="empty">No model data to plot.</p>';
  const W = 360,
    H = 204,
    left = 42,
    top = 12,
    bottom = 34,
    right = 12;
  const maxLatency = Math.max(1, ...stats.map((s) => s.meanLatency));
  const x = (v) => left + (v / maxLatency) * (W - left - right);
  const y = (v) => H - bottom - v * (H - top - bottom);
  const points = stats
    .map(
      (s, i) =>
        `<g><circle cx="${x(s.meanLatency)}" cy="${y(s.meanScore)}" r="5" fill="${i === 0 ? "#d7a83f" : "#347c77"}" stroke="#fff" stroke-width="2"><title>${escapeHTML(s.model)}: score ${s.meanScore.toFixed(3)}, ${number(s.meanLatency)} ms</title></circle><text x="${Math.min(W - 76, x(s.meanLatency) + 9)}" y="${Math.max(10, y(s.meanScore) - 8)}">${escapeHTML(s.model.length > 10 ? `${s.model.slice(0, 9)}…` : s.model)}</text></g>`,
    )
    .join("");
  return `<svg class="scatter" viewBox="0 0 ${W} ${H}" role="img" aria-label="Scatter chart of mean score and latency by model. Higher score and lower latency are preferable."><line x1="${left}" x2="${W - right}" y1="${H - bottom}" y2="${H - bottom}"/><line x1="${left}" x2="${left}" y1="${top}" y2="${H - bottom}"/><text x="${left}" y="${H - 11}">0 ms</text><text x="${W - right}" y="${H - 11}" text-anchor="end">${number(maxLatency)} ms</text><text transform="translate(12 ${H / 2}) rotate(-90)" text-anchor="middle">mean score</text>${points}</svg>`;
}
function ledger(rows) {
  if (!rows.length)
    return '<div class="empty ledger-empty"><strong>No matching results.</strong><span>Try clearing a filter or searching for a different term.</span></div>';
  const groups = new Map();
  for (const row of rows) {
    const key = row.case_id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return [...groups.entries()]
    .map(([id, group]) => {
      const passed = group.filter((row) => row.passed).length;
      const status =
        passed === group.length
          ? '<span class="pill pass">All pass</span>'
          : group.some((row) => row.error)
            ? '<span class="pill error">Error / review</span>'
            : passed === 0
              ? '<span class="pill fail">No passes</span>'
              : '<span class="pill fail">Mixed result</span>';
      return `<article class="case-block"><button class="case-row" aria-expanded="false"><span class="case-title"><span class="chevron" aria-hidden="true">›</span><span><strong>${escapeHTML(id)}</strong><small>${escapeHTML(group[0].category)} · ${group.length} model${group.length === 1 ? "" : "s"}</small></span></span><span class="case-prompt">${escapeHTML(group[0].prompt)}</span><span class="case-status">${status}</span></button><div class="case-detail" hidden>${group.map((row) => `<div class="answer-card"><div class="answer-meta"><strong>${escapeHTML(row.model)}</strong><span class="pill ${row.error ? "error" : row.passed ? "pass" : "fail"}">${row.error ? "Error" : row.passed ? "Passed" : "Did not pass"}</span><span>${row.score.toFixed(3)} score</span><span>${number(row.latency_ms)} ms</span><span>${money(row.cost_usd)}</span><span>${number(row.input_tokens)} in / ${number(row.output_tokens)} out tokens</span></div>${row.error ? `<div class="error-detail"><strong>Run error</strong><p>${escapeHTML(row.error)}</p></div>` : ""}<div class="comparison"><div><h4>Expected</h4><p>${escapeHTML(row.expected)}</p></div><div><h4>Model answer</h4><p>${escapeHTML(row.answer)}</p></div></div></div>`).join("")}</div></article>`;
    })
    .join("");
}
function toggleDetail(button) {
  const panel = button.nextElementSibling;
  const opening = panel.hidden;
  panel.hidden = !opening;
  button.setAttribute("aria-expanded", String(opening));
  button.querySelector(".chevron").classList.toggle("open", opening);
}
function exportCsv() {
  const blob = new Blob([csvForRows(filteredRows())], {
    type: "text/csv;charset=utf-8",
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "evallab-results.csv";
  link.click();
  URL.revokeObjectURL(link.href);
}
async function importFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const validation = validateResults(parsed);
    if (!validation.ok) {
      showNotice(
        `Could not import file: ${validation.issues.slice(0, 4).join(" ")}`,
      );
      return;
    }
    dataset = parsed;
    activeFile = true;
    filters = { query: "", category: "all", model: "all", status: "all" };
    render();
    showNotice(`Loaded ${parsed.rows.length} result rows from ${file.name}.`);
  } catch {
    showNotice(
      "Could not read this file as JSON. Choose a valid results JSON export.",
    );
  }
  event.target.value = "";
}
function showNotice(message) {
  const target = document.querySelector("#notice");
  if (target) target.textContent = message;
}

shell();
async function loadResults() {
  try {
    const response = await fetch("./results.json");
    if (!response.ok)
      throw new Error(`The results file returned HTTP ${response.status}.`);
    const parsed = await response.json();
    const validation = validateResults(parsed);
    if (!validation.ok)
      throw new Error(
        `The results file did not match the expected format. ${validation.issues.slice(0, 3).join(" ")}`,
      );
    dataset = parsed;
    render();
  } catch (error) {
    showLoadError(
      error instanceof Error
        ? error.message
        : "The results file could not be loaded.",
    );
  }
}
loadResults();
