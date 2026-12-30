# EvalLab

[Open the benchmark dashboard](https://caiquesbrito.github.io/EvalLab/) · [Inspect the measured responses](public/results.json) · [Read the test cases](cases.json)

Inspect measured responses without a key, or use **Playground** with your own OpenRouter API key. Run a single prompt or import up to 50 cases in the `cases.json` format. Models run concurrently per case, with temperature 0 and a 96-token output limit. An optional third model grades each answer separately. Judge scores do not replace deterministic checks. Projections for 100,000 requests use each candidate's mean known cost, excluding the judge.
 
**Edit & rerun** keeps the case ID for prompt comparisons. In **History**, select a baseline and open another run. Only the same model, case ID and reference are comparable. Export JSON before clearing local history. Runs including prompts and answers are stored in this browser. The key is never saved by EvalLab. Live requests send prompts to OpenRouter; judging also sends answers and references. Avoid sensitive data. Each request can incur charges.

![Demo](demo.png)

## What the demonstration measures

One run of **12 synthetic English tasks per model**, in four groups: support routing, typed JSON extraction, arithmetic and grounded QA. The linked JSON contains the full prompts, references, unedited OpenRouter responses and per-request measurements.

| Model | Passes | Mean request latency | Total cost (USD) |
|---|---:|---:|---:|
| `openai/gpt-4.1-nano` | 10/12 | 1,075.27 ms | $0.0000729 |
| `google/gemini-2.5-flash-lite` | 9/12 | 532.60 ms | $0.0000678 |

The 24 requests cost **$0.0001407** according to `usage.cost`. All five failed responses contained Markdown fences around an otherwise correct JSON object. A consumer expecting raw JSON cannot parse that output directly. The runner does not strip fences or force structured output. This small sample illustrates contract failures, not general model quality. Latency includes HTTP transport and generation; no warm-up calls were made.

## Reproduce or extend

Set `OPENROUTER_API_KEY` in your environment, then run:

```sh
python benchmark.py --base-url https://openrouter.ai/api/v1 \
  --models google/gemini-2.5-flash-lite openai/gpt-4.1-nano \
  --output results.json
```

Python 3.12+, no Python dependencies. Alternatively, start Ollama locally and run:

```sh
ollama pull smollm2:135m
ollama pull qwen2.5:0.5b
python benchmark.py --warmup --output results.json
```

Import `results.json` in the dashboard. To serve a new default dataset locally, write to `public/results.json` instead. Files under `public/` are published on deploy. Never commit sensitive prompts or responses.

For another OpenAI-compatible endpoint, set `EVALLAB_API_KEY` in your shell if needed, then use `--base-url` with the provider's HTTPS API root (including `/v1` if required), `--models` followed by model IDs, and optionally `--rates prices.json`. The runner appends `/chat/completions`, requests temperature 0 and up to 96 completion tokens, and expects text plus `usage.prompt_tokens` and `usage.completion_tokens`. Use only trusted endpoints. Hosted calls, including warm-ups, may incur charges.

The runner prefers `usage.cost` in USD, including zero. Otherwise, `prices.json` maps each model ID to `[input_USD_per_million, output_USD_per_million]` to estimate cost from token counts without discounts. If a request fails, the runner records the case as failed with an error category, writes the run and exits nonzero. Errors count in the pass-rate denominator; unknown costs are excluded from cost averages.

## Evaluation contract

- `--cases` accepts a JSON array like `cases.json`. Each `case_id` is unique. All models receive the same ordered prompts in separate requests, without conversation history.
- `exact` (default) trims, lowercases, then collapses whitespace; it does not strip explanations or punctuation. `object` parses strict JSON objects and compares top-level fields with JSON value semantics: numbers compare by value, booleans remain distinct from numbers at any depth, objects compare deeply regardless of key order, and arrays are ordered. Non-finite constants are rejected. Score = matching top-level keys divided by the union of keys; missing and extra fields count against the score. A pass requires 1.0.
- The published run used a 96-token output limit, which is also the current Python and browser limit. Both implementations are checked against `scoring-fixtures.json`, and every published row is re-scored in both test suites with its stored score unchanged.
- The browser validates the run and groups rows by model. Use filters to locate cases; the inspector always shows all responses to the selected case. Leave the reference blank to skip deterministic scoring.

## Develop

```sh
python -m unittest discover -s tests_py
npm ci                 # Node.js 22
npm test
npm run dev
npm run build
```

GitHub Actions runs both test suites, builds with Vite and deploys `dist/` to GitHub Pages on `main`. CI does not spend inference credits.
