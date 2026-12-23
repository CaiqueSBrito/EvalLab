# EvalLab

[Open the benchmark dashboard](https://caiquesbrito.github.io/EvalLab/) · [Inspect the measured responses](public/results.json) · [Read the test cases](cases.json)

Compare two language models on the same prompts, inspect individual failures and bring your own run. The Python runner measures completions; the static dashboard never needs an API key. Uploaded result files stay in the browser.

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
- `exact` (default) normalizes whitespace and case but does not strip explanations or punctuation. `object` compares a flat JSON object to the reference, ignoring key order. Score = correctly typed and equal fields divided by the union of keys. Missing and extra fields both count against the score. A pass requires 1.0.
- The browser validates the run, groups rows by model and computes comparative metrics. Use the filters to inspect categories and individual errors before interpreting rankings. This is deterministic evaluation, not an LLM judge.

## Develop

```sh
python -m unittest discover -s tests_py
npm ci                 # Node.js 22
npm test
npm run dev
npm run build
```

GitHub Actions runs both test suites, builds with Vite and deploys `dist/` to GitHub Pages on `main`. CI does not spend inference credits.
