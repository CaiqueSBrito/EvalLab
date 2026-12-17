import test from "node:test";
import assert from "node:assert/strict";
import { aggregate, csvForRows, rankings, validateResults } from "./data.js";

const row = (model, overrides = {}) => ({
  model,
  case_id: "case-1",
  category: "reasoning",
  prompt: "Question",
  expected: "Target",
  answer: "Answer",
  latency_ms: 100,
  input_tokens: 10,
  output_tokens: 5,
  cost_usd: 0.01,
  passed: true,
  score: 0.8,
  error: null,
  ...overrides,
});
const report = (rows) => ({
  generated_at: "2026-01-01T12:00:00Z",
  source: "unit-test",
  rows,
});

test("validates the documented result shape and reports malformed rows", () => {
  assert.deepEqual(validateResults(report([row("model-a")])), {
    ok: true,
    issues: [],
  });
  const bad = report([
    row("model-a", { score: 1.1, cost_usd: -0.1, passed: "yes" }),
  ]);
  const result = validateResults(bad);
  assert.equal(result.ok, false);
  assert.ok(
    result.issues.some((issue) =>
      issue.includes("score must be between 0 and 1"),
    ),
  );
  assert.ok(
    result.issues.some((issue) => issue.includes("cost_usd must be null")),
  );
  assert.ok(
    result.issues.some((issue) => issue.includes("passed must be a boolean")),
  );
});

test("aggregates weighted pass rate, means, errors, and unknown costs without treating null as zero", () => {
  const result = aggregate([
    row("A", { passed: true, score: 1, latency_ms: 80, cost_usd: 0.02 }),
    row("A", {
      passed: false,
      score: 0.5,
      latency_ms: 120,
      cost_usd: null,
      error: "timeout",
    }),
    row("B", { passed: true, score: 0.75, latency_ms: 300, cost_usd: null }),
  ]);
  assert.deepEqual(
    result.map((x) => x.model),
    ["A", "B"],
  );
  assert.equal(result[0].passRate, 0.5);
  assert.equal(result[0].meanScore, 0.75);
  assert.equal(result[0].meanLatency, 100);
  assert.equal(result[0].meanCost, 0.02);
  assert.equal(result[0].totalKnownCost, 0.02);
  assert.equal(result[0].costCount, 1);
  assert.equal(result[0].errors, 1);
  assert.equal(result[1].meanCost, null);
  assert.equal(result[1].totalKnownCost, null);
  assert.equal(aggregate([]).length, 0);
});

test("rankings sort by requested metric, keep unknown costs last, and break ties by name", () => {
  const rows = [
    row("Zulu", { score: 0.5, cost_usd: null }),
    row("Alpha", { score: 0.5, cost_usd: 0.01 }),
    row("Fast", { score: 0.2, latency_ms: 20, cost_usd: 0.03 }),
  ];
  assert.deepEqual(
    rankings(rows).map((x) => x.model),
    ["Alpha", "Zulu", "Fast"],
  );
  assert.deepEqual(
    rankings(rows, "meanLatency").map((x) => x.model),
    ["Fast", "Alpha", "Zulu"],
  );
  assert.deepEqual(
    rankings(
      [row("Unknown", { cost_usd: null }), row("Known", { cost_usd: 0 })],
      "meanCost",
    ).map((x) => x.model),
    ["Known", "Unknown"],
  );
});

test("CSV preserves null costs as empty, quotes cells, escapes quotes, and neutralizes spreadsheet formulas", () => {
  const csv = csvForRows([
    row('A,"B', {
      prompt: 'Say "hello"',
      answer: '=HYPERLINK("https://unsafe.invalid")',
      expected: "  +1+1",
      error: "@SUM(A1:A2)",
      cost_usd: null,
    }),
  ]);
  assert.match(csv, /"A,""B"/);
  assert.match(csv, /"Say ""hello"""/);
  assert.match(csv, /,"",/);
  assert.match(csv, /"'=HYPERLINK/);
  assert.match(csv, /"'  \+1\+1"/);
  assert.match(csv, /"'@SUM/);
});
