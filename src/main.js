import "./style.css";
import examples from "../cases.json";
import { validateResults, csvForRows } from "./data.js";
import { comparison } from "./comparison.js";
import { parseCases, run } from "./runner.js";

const $ = (id) => document.getElementById(id);
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const date = (r) =>
  new Date(r.generated_at).toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });
const money = (n) => (Number.isFinite(n) ? "$" + n.toFixed(7) : "Unknown cost");
const outcome = (r) =>
  r.error ? "Error" : r.ungraded ? "Unscored" : r.passed ? "Pass" : "Fail";
const store = "evallab.runs.v1";
const models = [
  "google/gemini-2.5-flash-lite",
  "openai/gpt-4.1-nano",
  "openai/gpt-4.1-mini",
];
let runs = [],
  current,
  baseline,
  selected,
  batch = false,
  controller;
function notify(message = "") {
  $("message").textContent = message;
}
function view(id) {
  notify();
  for (const el of document.querySelectorAll("nav button")) {
    const on = el.dataset.view === id;
    el.setAttribute("aria-pressed", on);
    $(el.dataset.view).hidden = !on;
  }
  if (id === "archive") historyList();
  if (id === "report" && current)
    $("metrics").innerHTML = comparison(
      current,
      baseline === current ? null : baseline,
    );
  window.scrollTo(0, 0);
}
for (const el of document.querySelectorAll("nav button"))
  el.onclick = () => view(el.dataset.view);
$("new").onclick = () => view("studio");
function save() {
  try {
    localStorage.setItem(store, JSON.stringify(runs.filter((r) => !r.sample)));
  } catch {
    notify(
      "Storage full or unavailable. This change only applies to the current tab. Export your run as JSON.",
    );
  }
}
function add(data, name) {
  const { ok, issues } = validateResults(data);
  if (!ok || !data.rows.length)
    throw new Error(issues[0] || "No results in this file.");
  const entry = {
    name,
    source: data.source,
    generated_at: data.generated_at,
    rows: data.rows,
  };
  runs.unshift(entry);
  baseline ??= current;
  openRun(entry);
  save();
}
function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function historyList() {
  $("history").innerHTML = runs
    .map(
      (r, i) =>
        `<div class="row record"><div><h3>${esc(r.name)}</h3><small>${date(r)} · ${r.rows.length} responses</small></div><div class="row actions"><button data-base="${i}" aria-pressed="${baseline === r}">${r === baseline ? "Baseline" : "Set baseline"}</button><button data-json="${i}">JSON ↓</button><button data-open="${i}">Open</button></div></div>`,
    )
    .join("");
}
$("history").onclick = (e) => {
  const { base, json, open } = e.target.dataset;
  if (base !== undefined) {
    baseline = runs[base] === baseline ? null : runs[base];
    historyList();
  }
  if (json !== undefined)
    download(
      "run.json",
      JSON.stringify(runs[json], null, 2),
      "application/json",
    );
  if (open !== undefined) openRun(runs[open]);
};
$("clear").onclick = () => {
  if (confirm("Remove all saved runs from this browser?")) {
    runs = runs.filter((r) => r.sample);
    baseline = null;
    current = runs[0];
    if (current) openRun(current);
    else location.reload();
    save();
  }
};
function openRun(r) {
  current = r;
  selected =
    r.rows.find(
      (row) =>
        !row.passed &&
        r.rows.some((other) => other.case_id === row.case_id && other.passed),
    )?.case_id ?? r.rows[0].case_id;
  $("name").textContent = r.name;
  $("meta").textContent =
    `${date(r)}  ·  ${r.rows.length} responses  ·  ${r.source}`;
  for (const key of ["category", "model"]) {
    const values = [...new Set(r.rows.map((row) => row[key]))];
    $(key).replaceChildren(
      new Option(key === "model" ? "All models" : "All categories", ""),
      ...values.map((v) => new Option(v, v)),
    );
  }
  $("search").value = $("status").value = "";
  view("report");
  filter();
}
function filtered() {
  const q = $("search").value.toLowerCase();
  return (current?.rows || []).filter(
    (r) =>
      ["category", "model"].every((k) => !$(k).value || $(k).value === r[k]) &&
      (!$("status").value || outcome(r) === $("status").value) &&
      [r.prompt, r.case_id, r.answer, r.expected, r.model].some((v) =>
        v.toLowerCase().includes(q),
      ),
  );
}
$("csv").onclick = () =>
  download("results.csv", csvForRows(filtered()), "text/csv");
for (const key of ["category", "model", "status", "search"])
  $(key).oninput = filter;
function filter() {
  const groups = Map.groupBy(filtered(), (r) => r.case_id);
  $("csv").disabled = !groups.size;
  if (!groups.has(selected)) selected = groups.keys().next().value;
  $("cases").innerHTML =
    Array.from(
      groups,
      ([id, rows]) =>
        `<button aria-pressed="${selected === id}"><span>${esc(id)}<small>${esc(rows[0].category)}</small></span><span>${rows.map((r) => `<i class="${outcome(r)}" title="${esc(r.model)}: ${outcome(r)}"></i>`).join("")}</span></button>`,
    ).join("") || "<p>No matching cases.</p>";
  const keys = [...groups.keys()];
  Array.from($("cases").children).forEach(
    (b, i) =>
      (b.onclick = () => {
        selected = keys[i];
        filter();
        $("cases").children[i].focus({ preventScroll: true });
      }),
  );
  const active = $("cases").querySelector("[aria-pressed=true]");
  if (active && $("cases").scrollWidth > $("cases").clientWidth)
    $("cases").scrollLeft = active.offsetLeft - $("cases").offsetLeft;
  inspect(groups.get(selected)?.[0]);
}
function inspect(r) {
  if (!r) {
    $("inspect").replaceChildren();
    return;
  }
  const rows = current.rows.filter((x) => x.case_id === selected);
  $("inspect").innerHTML =
    `<div class="row"><h2>${esc(selected)}</h2><button id="fork">Edit & rerun</button></div><p class="prompt">${esc(r.prompt)}</p><div class="ref">Expected <code>${esc(r.expected || "No reference")}</code></div><div class="answers">${rows
      .map((x) => {
        const j = x.judgment;
        return `<div><div class="row"><h3>${esc(x.model)}</h3><b class="${outcome(x)}">${outcome(x)}</b></div><pre>${esc(x.error || x.answer).replace(/```(?:json)?/g, "<mark>$&</mark>")}</pre><small>${Math.round(x.latency_ms)} ms · ${x.input_tokens} in / ${x.output_tokens} out · ${money(x.cost_usd)}${x.ungraded ? "" : " · Score " + x.score.toFixed(2)}</small>${j ? `<p>Judge · ${esc(j.model)}<br>${j.error ? esc(j.error) : `${esc(j.score)} / 1 · ${esc(j.reason)} · ${money(j.cost_usd)}`}</p>` : ""}</div>`;
      })
      .join("")}</div>`;
  $("fork").onclick = () => {
    baseline = current;
    setPrompt(r);
    $("version").value = `${selected} · ${runs.length + 1}`;
    view("studio");
  };
}
function readFile(button, input, handle) {
  $(button).onclick = () => $(input).click();
  $(input).onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      notify();
      if (file.size > 4000000)
        throw new Error("Choose a JSON file under 4 MB.");
      handle(JSON.parse(await file.text()), file.name);
    } catch (err) {
      notify(`Import failed: ${err.message}`);
    } finally {
      e.target.value = "";
    }
  };
}
readFile("import", "resultsFile", (data, name) => add(data, name));
readFile("upload", "casesFile", (data) => {
  parseCases(data);
  $("dataset").value = JSON.stringify(data, null, 2);
  estimate();
});
$("models").innerHTML = models
  .map(
    (m, i) =>
      `<label><input type="checkbox" value="${m}" ${i < 2 ? "checked" : ""}>${m}</label>`,
  )
  .join("");
const chosen = () =>
  Array.from(document.querySelectorAll("#models :checked"), (el) => el.value);
let promptId, category;
function setPrompt(row) {
  promptId = row.case_id;
  category = row.category;
  $("prompt").value = row.prompt;
  $("expected").value = row.expected;
  $("metric").value =
    row.metric ||
    examples.find((x) => x.case_id === promptId)?.metric ||
    "exact";
  mode(false);
}
function mode(many) {
  batch = many;
  $("one").hidden = many;
  $("prompt").required = !many;
  $("many").hidden = !many;
  $("single").setAttribute("aria-pressed", !many);
  $("batch").setAttribute("aria-pressed", many);
  estimate();
}
function estimate() {
  let count = 1;
  try {
    if (batch) count = parseCases(JSON.parse($("dataset").value)).length;
  } catch {
    $("estimate").textContent = "Check dataset JSON";
    return;
  }
  const n = count * chosen().length;
  $("estimate").textContent =
    `${n} model calls` + ($("judge").value ? ` + up to ${n} judge calls` : "");
}
$("single").onclick = () => mode(false);
$("batch").onclick = () => mode(true);
$("sample").onclick = () => {
  $("dataset").value = JSON.stringify(examples, null, 2);
  estimate();
};
$("sample").click();
setPrompt(examples[5]);
$("setup").oninput = estimate;
$("stop").onclick = () => controller?.abort();
$("experiment").onsubmit = async (e) => {
  e.preventDefault();
  notify();
  const models = chosen(),
    judge = $("judge").value;
  if (models.length < 2 || models.includes(judge))
    return notify(
      "Choose at least two models and a separate judge, or turn judging off.",
    );
  try {
    const cases = batch
      ? parseCases(JSON.parse($("dataset").value))
      : [
          {
            case_id: promptId,
            category,
            prompt: $("prompt").value.trim(),
            expected: $("expected").value.trim(),
            metric: $("metric").value,
          },
        ];
    if (!batch && !cases[0].expected) cases[0].metric = "exact";
    controller = new AbortController();
    $("setup").disabled = true;
    $("stop").hidden = false;
    const progress = (n, total) =>
      ($("progress").textContent = `Completed ${n} of ${total} responses`);
    progress(0, cases.length * models.length);
    const result = await run({
      cases,
      models,
      judge,
      key: $("key").value.trim(),
      signal: controller.signal,
      progress,
    });
    if (!controller.signal.aborted) add(result, $("version").value);
  } catch (err) {
    notify(controller?.signal.aborted ? "Run stopped." : err.message);
  } finally {
    controller = null;
    $("setup").disabled = false;
    $("stop").hidden = true;
    $("progress").textContent = "";
  }
};
view("report");
try {
  runs = JSON.parse(localStorage.getItem(store) || "[]").filter(
    (r) => validateResults(r).ok && r.rows.length,
  );
} catch {
  notify("Saved runs unavailable.");
}
async function loadSample() {
  try {
    const sample = await (await fetch("./results.json")).json();
    if (!validateResults(sample).ok || !sample.rows.length) throw Error();
    runs.push({ ...sample, name: "Instruction following", sample: true });
    if (!current) openRun(runs[0]);
  } catch {
    if (runs.length) openRun(runs[0]);
    else $("name").textContent = "Import results or start a new run";
  }
}
loadSample();
