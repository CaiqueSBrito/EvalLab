import unittest
import json
from pathlib import Path
from urllib.error import HTTPError

from benchmark import Case, measure


class EvaluationTests(unittest.TestCase):
    def test_shared_scoring_fixtures(self):
        fixtures = json.loads(Path(__file__).resolve().parents[1].joinpath('scoring-fixtures.json').read_text())
        for fixture in fixtures:
            with self.subTest(fixture=fixture['name']):
                case = Case('fixture', 'fixture', '', fixture['expected'], fixture['metric'])
                self.assertEqual(case.evaluate(fixture['answer']), fixture['score'])

    def test_exact_preserves_unrequested_explanation_as_failure(self):
        case = Case('1', 'QA', 'Name the city', 'New York')
        self.assertEqual(case.evaluate(' NEW\nYork '), 1)
        self.assertEqual(case.evaluate('The answer is New York'), 0)

    def test_partial_json_credit_uses_types_and_penalizes_extra_keys(self):
        case = Case('2', 'Extraction', 'Extract', '{"paid":true,"total":9}', 'object')
        self.assertEqual(case.evaluate('{"paid":1,"total":9}'), .5)
        self.assertEqual(case.evaluate('{"total":9,"paid":true,"extra":0}'), 2/3)
        self.assertEqual(case.evaluate('{"total":9,"paid":true}'), 1)
        self.assertEqual(case.evaluate('not JSON'), 0)
        self.assertEqual(case.evaluate('[]'), 0)

    def test_published_scores_are_unchanged(self):
        root = Path(__file__).resolve().parents[1]
        results = json.loads(root.joinpath('public/results.json').read_text())
        cases = json.loads(root.joinpath('cases.json').read_text())
        by_id = {case['case_id']: case for case in cases}
        for row in results['rows']:
            with self.subTest(model=row['model'], case_id=row['case_id']):
                original = Case(row['case_id'], row['category'], row['prompt'], by_id[row['case_id']]['expected'],
                                by_id[row['case_id']].get('metric', 'exact'))
                self.assertEqual(original.evaluate(row['answer']), row['score'])

    def test_missing_price_is_not_free(self):
        case = Case('3', 'Math', '2+2', '4')
        def complete(model, prompt):
            return '4', (4, 2), None
        self.assertIsNone(measure(case, 'a', {}, complete)['cost_usd'])
        row = measure(case, 'a', {'a': [1, 3]}, complete)
        self.assertAlmostEqual(row['cost_usd'], 0.00001)
        self.assertTrue(row['passed'])

    def test_billed_cost_overrides_rate_estimate_including_zero(self):
        for cost in (0, 0.000023):
            row = measure(Case('3', 'Math', '2+2', '4'), 'a', {'a': [1, 3]},
                          lambda model, prompt: ('4', (4, 2), cost))
            self.assertEqual(row['cost_usd'], cost)

    def test_error_preserves_case_without_echoing_private_provider_message(self):
        def limited(model, prompt):
            raise HTTPError('https://example.org', 429, 'private', None, None)
        row = measure(Case('4', 'Math', '2+2', '4'), 'b', {}, limited)
        self.assertEqual(row['error'], 'HTTP 429')
        self.assertEqual(row['case_id'], '4')
        self.assertFalse(row['passed'])
        self.assertIsNone(row['cost_usd'])
