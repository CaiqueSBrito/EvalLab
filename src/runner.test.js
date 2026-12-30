import test from "node:test";
import assert from "node:assert/strict";
import { parseCases, run } from "./runner.js";

const cases = [
  {
    case_id: "e",
    category: "x",
    prompt: "p",
    expected: " A  B ",
    metric: "exact",
  },
  {
    case_id: "o",
    category: "x",
    prompt: "extract",
    expected: '{"a":1,"b":true}',
    metric: "object",
  },
];

test("parseCases validates bounds, uniqueness, required fields, and object references", () => {
  assert.equal(parseCases(JSON.stringify(cases)).length, 2);
  for (const bad of [
    "{",
    [],
    Array(51).fill(cases[0]),
    [{ ...cases[0] }, { ...cases[0] }],
    [{ ...cases[0], metric: "unknown" }],
    [{ ...cases[1], expected: "[]" }],
  ])
    assert.throws(() => parseCases(bad));
});

test("run scores exact/object rows, retains metric, and reports every completed candidate", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async (_url, options) => {
    const prompt = JSON.parse(options.body).messages[0].content;
    return {
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: prompt === "p" ? "a b" : '{"a":1,"b":true,"extra":2}',
            },
          },
        ],
        usage: { prompt_tokens: 2, completion_tokens: 3, cost: 0 },
      }),
    };
  };
  const updates = [];
  const result = await run({
    cases,
    models: ["m"],
    progress: (...args) => updates.push(args),
  });
  assert.equal(result.rows[0].score, 1);
  assert.equal(result.rows[1].score, 2 / 3);
  assert.equal(result.rows[1].metric, "object");
  assert.deepEqual(updates, [
    [1, 2],
    [2, 2],
  ]);
});

test("run isolates request errors and marks blank expected values ungraded", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async () => {
    throw new Error("offline");
  };
  const result = await run({
    cases: [{ ...cases[0], expected: "" }],
    models: ["m"],
  });
  assert.equal(result.rows[0].error, "offline");
  assert.equal(result.rows[0].passed, false);
});

test("judge evaluates each candidate answer without replacing the strict score", async (t) => {
  t.mock.method(globalThis, "fetch", async (_, options) => {
    const { model, messages } = JSON.parse(options.body);
    const content =
      model === "judge"
        ? JSON.stringify({
            score: 0.8,
            reason: messages[0].content.includes("candidate answer")
              ? "close"
              : "missing",
          })
        : "candidate answer";
    return Response.json({
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 1, completion_tokens: 2, cost: 0.001 },
    });
  });
  const result = await run({
    cases: [cases[0]],
    models: ["m"],
    judge: "judge",
  });
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].score, 0);
  assert.equal(result.rows[0].judgment.reason, "close");
  assert.equal(result.rows[0].judgment.score, 0.8);
});
