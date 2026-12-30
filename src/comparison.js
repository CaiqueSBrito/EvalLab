import "./comparison.css";
import { aggregate } from "./data.js";

const escapeHTML = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
const fmt = (value, digits = 1) =>
  Number.isFinite(value)
    ? new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(
        value,
      )
    : "—";
const money = (value) =>
  Number.isFinite(value)
    ? `$${value < 0.01 ? value.toFixed(7) : value.toFixed(3)}`
    : "—";
const score = (row) => row.score;
const resultRows = (result) => result?.rows ?? [];
function modelStats(rows) {
  const graded = new Map(
    aggregate(rows.filter((row) => !row.ungraded)).map((item) => [
      item.model,
      item,
    ]),
  );
  return aggregate(rows).map((item) => {
    const metrics = graded.get(item.model);
    return {
      ...item,
      cases: metrics?.cases ?? 0,
      meanScore: metrics?.meanScore,
      passRate: metrics?.passRate,
    };
  });
}

function delta(current, previous, lowerIsBetter = false) {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return "";
  const diff = current - previous;
  if (Math.abs(diff) < 1e-9)
    return '<span class="comparison-delta flat">· 0</span>';
  const regression = lowerIsBetter ? diff > 0 : diff < 0;
  return `<span class="comparison-delta ${regression ? "bad" : "good"}">${diff > 0 ? "+" : "−"}${fmt(Math.abs(diff), 3)}</span>`;
}

export function comparison(run, baseline) {
  const rows = resultRows(run);
  const baseRows = resultRows(baseline);
  const current = modelStats(rows);
  const findMatch = (row) =>
    baseRows.find(
      (old) =>
        old.case_id === row.case_id &&
        old.model === row.model &&
        old.expected === row.expected &&
        (old.metric ?? (old.category === "Extraction" ? "object" : "exact")) ===
          (row.metric ?? (row.category === "Extraction" ? "object" : "exact")),
    );
  const changed = [];
  const regressions = [];
  const matched = new Map();
  for (const row of rows) {
    const old = findMatch(row);
    if (!old) continue;
    if (old.prompt !== row.prompt) changed.push(row);
    if (row.ungraded || old.ungraded) continue;
    const diff = score(row) - score(old);
    const group = matched.get(row.model) ?? { count: 0, sum: 0 };
    group.count++;
    group.sum += diff;
    matched.set(row.model, group);
    if (diff < -1e-9) regressions.push({ row, old, diff });
  }
  const ranked = [...current.values()].sort(
    (a, b) => b.meanScore - a.meanScore,
  );
  const bars = ranked
    .map((item, index) => {
      const pair = matched.get(item.model);
      const pass = Math.round(item.passRate * 100);
      const projected = item.meanCost === null ? null : item.meanCost * 100000;
      const ownRegressions = regressions.filter(
        ({ row }) => row.model === item.model,
      ).length;
      return `<div class="comparison-row">
      <div class="comparison-rank">${String(index + 1).padStart(2, "0")}</div>
      <div class="comparison-model"><strong>${escapeHTML(item.model)}</strong><span>${item.cases} scored ${item.cases === 1 ? "case" : "cases"}${ownRegressions ? ` · <b class="comparison-regression">${ownRegressions} regression${ownRegressions === 1 ? "" : "s"}</b>` : ""}</span></div>
      <div class="comparison-score"><strong>${item.cases ? fmt(item.meanScore * 100, 1) + "<small>%</small>" : "—"}</strong>${pair ? `<small>${delta((100 * pair.sum) / pair.count, 0)} pts · ${pair.count} matched</small>` : ""}</div>
      ${item.cases ? `<div class="comparison-strip" role="img" aria-label="${pass}% pass rate"><span style="--pass:${pass}%"></span><small>${pass}% pass</small></div>` : "<div>Unscored</div>"}
      <div class="comparison-latency"><strong>${fmt(item.meanLatency)}<small> ms</small></strong><span>mean latency</span></div>
      <div class="comparison-cost"><strong>${money(item.meanCost)}</strong><span>mean / case</span><em>${projected === null ? "100k: —" : `100k: ${money(projected)}`}</em></div>
    </div>`;
    })
    .join("");
  const promptDetails = changed.length
    ? `<details class="comparison-detail"><summary>${changed.length} changed prompt${changed.length === 1 ? "" : "s"}</summary><div class="comparison-detail-body">${changed
        .map((row) => {
          const old = findMatch(row);
          return `<section><b>${escapeHTML(row.model)} · ${escapeHTML(row.case_id)}</b><div><label>Baseline</label><p>${escapeHTML(old?.prompt ?? "No matching baseline prompt")}</p></div><div><label>Current</label><p>${escapeHTML(row.prompt)}</p></div></section>`;
        })
        .join("")}</div></details>`
    : "";
  const regressionDetails = regressions.length
    ? `<details class="comparison-detail"><summary class="comparison-regression">${regressions.length} regression${regressions.length === 1 ? "" : "s"} to inspect</summary><div class="comparison-detail-body">${regressions.map(({ row, old, diff }) => `<section><b>${escapeHTML(row.model)} · ${escapeHTML(row.case_id)} <span class="comparison-regression">${fmt(diff * 100, 1)} pts</span></b><div><label>Prompt</label><p>${escapeHTML(row.prompt)}</p></div><div><label>Baseline answer · ${fmt(score(old) * 100, 1)}%</label><p>${escapeHTML(old.answer)}</p></div><div><label>Current answer · ${fmt(score(row) * 100, 1)}%</label><p>${escapeHTML(row.answer)}</p></div><div><label>Judge reason</label><p>${escapeHTML(row.judgment?.reason ?? row.error ?? "No reason provided")}</p></div></section>`).join("")}</div></details>`
    : "";
  return `<section class="comparison" aria-label="Model comparison"><div class="comparison-head"><span>MODEL</span><span>MEAN SCORE</span><span>PASS RATE</span><span>LATENCY</span><span>COST / 100K</span></div><div class="comparison-list">${bars || '<p class="comparison-empty">No graded results to compare.</p>'}</div>${baseline ? `<div class="comparison-foot">Compared with ${escapeHTML(baseline.generated_at ?? "baseline")} · ${regressions.length} score regression${regressions.length === 1 ? "" : "s"}</div>` : ""}${promptDetails}${regressionDetails}</section>`;
}
