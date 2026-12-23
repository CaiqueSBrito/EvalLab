"""Run an identical, versioned suite against OpenAI-compatible chat endpoints."""

import argparse
import json
import math
import os
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


@dataclass(frozen=True)
class Case:
    case_id: str
    category: str
    prompt: str
    expected: str
    metric: str = 'exact'

    def evaluate(self, answer):
        if self.metric == 'exact':
            return float(' '.join(answer.casefold().split()) == ' '.join(self.expected.casefold().split()))
        if self.metric != 'object':
            raise ValueError(f'Unknown metric: {self.metric}')
        target = json.loads(self.expected)
        try:
            actual = json.loads(answer)
        except (ValueError, RecursionError):
            return 0.0
        if not isinstance(actual, dict):
            return 0.0
        # Extra fields reduce precision. Treat true and 1 as different JSON values.
        matches = sum(type(actual.get(k)) is type(v) and actual.get(k) == v
                      for k, v in target.items() if k in actual)
        return matches / len(target.keys() | actual.keys())


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


client = build_opener(NoRedirect)


def ask(base_url, key, model, prompt):
    payload = {'model': model, 'temperature': 0, 'max_tokens': 96,
               'messages': [{'role': 'user', 'content': prompt}]}
    headers = {'Content-Type': 'application/json'}
    if key:
        headers['Authorization'] = f'Bearer {key}'
    request = Request(base_url.rstrip('/') + '/chat/completions',
                      data=json.dumps(payload).encode(), headers=headers)
    with client.open(request, timeout=60) as response:
        result = json.load(response)
    answer = result['choices'][0]['message']['content']
    tokens = result['usage']['prompt_tokens'], result['usage']['completion_tokens']
    if not isinstance(answer, str) or not all(type(n) is int and n >= 0 for n in tokens):
        raise ValueError('Invalid completion')
    cost = result['usage'].get('cost')
    if type(cost) not in (int, float) or not math.isfinite(cost) or cost < 0:
        cost = None
    return answer, tokens, cost


def measure(case, model, rates, complete):
    row = dict(model=model, case_id=case.case_id, category=case.category, prompt=case.prompt,
               expected=case.expected, answer='', input_tokens=0, output_tokens=0,
               cost_usd=None, passed=False, score=0.0, error=None)
    start = time.perf_counter_ns()
    try:
        answer, (sent, received), billed = complete(model, case.prompt)
    except HTTPError as exc:
        row['error'] = f'HTTP {exc.code}'
    except (URLError, TimeoutError, ConnectionError, OSError):
        row['error'] = 'Endpoint unavailable or timed out'
    except (KeyError, TypeError, IndexError, ValueError):
        row['error'] = 'Invalid completion or missing token usage'
    finally:
        row['latency_ms'] = round((time.perf_counter_ns() - start) / 1e6, 2)
    if not row['error']:
        score = case.evaluate(answer)
        row.update(answer=answer, input_tokens=sent, output_tokens=received,
                   score=score, passed=score == 1)
        if billed is not None:
            row['cost_usd'] = billed
        elif model in rates:
            price_in, price_out = rates[model]
            row['cost_usd'] = (sent * price_in + received * price_out) / 1_000_000
    return row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--models', nargs='+', default=['smollm2:135m', 'qwen2.5:0.5b'])
    parser.add_argument('--base-url', default='http://127.0.0.1:11434/v1')
    parser.add_argument('--cases', type=Path, default=Path(__file__).with_name('cases.json'))
    parser.add_argument('--rates', type=Path, help='JSON map of model to [input, output] USD per million tokens')
    parser.add_argument('--output', type=Path, default=Path('results.json'))
    parser.add_argument('--source', help='Public description of the measurement environment')
    parser.add_argument('--warmup', action='store_true', help='One additional unscored call per model')
    args = parser.parse_args()
    url = urlsplit(args.base_url)
    local = url.hostname in {'localhost', '127.0.0.1', '::1'}
    if not (url.scheme == 'https' or (local and url.scheme == 'http')) or not url.hostname or url.username or url.query or url.fragment:
        parser.error('Use an HTTPS endpoint or a loopback HTTP server without credentials or query parameters.')
    if len(set(args.models)) != len(args.models):
        parser.error('Model names must be unique.')
    cases = [Case(**entry) for entry in json.loads(args.cases.read_text(encoding='utf-8'))]
    if not cases or len({item.case_id for item in cases}) != len(cases):
        parser.error('Supply at least one case with unique IDs.')
    rates = json.loads(args.rates.read_text()) if args.rates else {}
    for name, pair in rates.items():
        if len(pair) != 2 or any(not math.isfinite(n) or n < 0 for n in pair):
            parser.error(f'Invalid rates for {name}')
    key = os.getenv('EVALLAB_API_KEY')
    if args.base_url.rstrip('/') == 'https://openrouter.ai/api/v1':
        key = os.getenv('OPENROUTER_API_KEY') or key
        if not key:
            parser.error('Set OPENROUTER_API_KEY for OpenRouter.')

    def complete(model, prompt):
        return ask(args.base_url, key, model, prompt)

    rows = []
    for model in args.models:
        if args.warmup:
            complete(model, 'Return only the number 1.')
        for case in cases:
            row = measure(case, model, rates, complete)
            rows.append(row)
            print(model, case.case_id, row['error'] or f"{row['score']:.2f}", flush=True)
    run = dict(generated_at=datetime.now(timezone.utc).isoformat(),
               source=args.source or ('Local chat API' if local else url.hostname), rows=rows)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(run, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    if any(r['error'] for r in rows):
        raise SystemExit('Run saved with provider errors. Inspect the error field before comparing models.')


if __name__ == '__main__':
    main()
