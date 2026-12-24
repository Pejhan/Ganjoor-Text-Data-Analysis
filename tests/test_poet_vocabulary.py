import json
import tempfile
import unittest
from collections import Counter
from pathlib import Path

from poet_vocabulary import distinctive_words, read_profile, similarity, thematic_scores
from distinctive_vocabulary import distinctive_profile, is_number_word


class ComparisonTests(unittest.TestCase):
    def test_content_words_merge_plurals_and_exclude_grammatical_forms(self):
        counts = Counter({"دوست": 7, "دوستان": 5, "دوستها": 3, "دوستهای": 2,
                          "بندگان": 4, "دانایان": 3, "حقایق": 2, "علوم": 3,
                          "جانان": 8, "جهان": 6, "تنها": 5, "تن": 2, "کوهان": 4,
                          "رو": 2, "کو": 2, "همی": 2, "کن": 2, "نباشد": 2,
                          "نمیشود": 2, "یکی": 2, "دو": 2, "بیستویک": 2, "دوهزاروپنج": 2})
        profile = distinctive_profile({"words": counts}, set(counts), frozenset())
        self.assertEqual(profile["words"]["دوست"], 17)
        self.assertEqual(profile["forms"]["دوست"]["دوستان"], 5)
        self.assertEqual(profile["words"]["بنده"], 4)
        self.assertEqual(profile["words"]["دانا"], 3)
        self.assertEqual(profile["words"]["حقیقت"], 2)
        self.assertEqual(profile["words"]["علم"], 3)
        for word in ("جانان", "جهان", "تنها", "کوهان"):
            self.assertEqual(profile["words"][word], counts[word])
        self.assertFalse(set(profile["words"]) & {"رو", "کو", "همی", "کن", "نباشد", "نمیشود", "یکی", "دو", "بیستویک", "دوهزاروپنج"})
        self.assertTrue(is_number_word("دوهزاروپنج"))
        self.assertFalse(is_number_word("دوستان"))
        excluded = distinctive_profile({"words": counts}, set(counts), frozenset({"دوست"}))
        self.assertNotIn("دوست", excluded["words"])

    def test_stopword_and_prose_exclusion(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            poet = root / 'poets' / 'test'
            poet.mkdir(parents=True)
            records = []
            for index in range(3):
                records.extend([
                    {'Text': 'عشق عشق', 'Position': 'Right', 'CoupletIndex': index},
                    {'Text': 'آتش آتش', 'Position': 'Left', 'CoupletIndex': index},
                ])
            records.extend([
                {'Text': 'عشق آتش', 'Position': 'Comment'},
                {'Text': 'عشق آتش', 'Position': 'Paragraph'},
                {'Text': 'دریا', 'Position': 'Right', 'CoupletIndex': 3},
            ])
            (poet / 'poem.json').write_text(json.dumps({'Verses': records}, ensure_ascii=False))
            profile = read_profile(root, 'test', frozenset({'عشق'}))
            self.assertEqual(profile['source_verses'], 9)
            self.assertEqual(profile['verses'], 7)
            self.assertNotIn('عشق', profile['words'])
            self.assertEqual(profile['words']['آتش'], 6)
            self.assertEqual(profile['tokens'], 7)

    def test_distinctive_rates_and_similarity(self):
        profiles = [{'words': Counter({'گل': 80, 'دل': 20}), 'tokens': 100},
                    {'words': Counter({'گل': 20, 'دل': 80}), 'tokens': 100},
                    {'words': Counter({'گل': 80, 'دل': 20}), 'tokens': 100}]
        combined = sum((p['words'] for p in profiles), Counter())
        result = distinctive_words(profiles[0], combined, 300)
        self.assertEqual(result['over'][0]['word'], 'گل')
        self.assertEqual(result['under'][0]['word'], 'دل')
        self.assertEqual(result['over'][0]['rate'], 8000)
        self.assertEqual(result['over'][0]['other_rate'], 5000)
        result = similarity(profiles)
        self.assertEqual(result['overlap'][0][2], 100)
        self.assertEqual(result['overlap'][0][1], 80)

    def test_thematic_scores_are_balanced_and_respect_stopwords(self):
        profiles = [{'words': Counter({'شاه': 30, 'عشق': 10, 'عقل': 4, 'خدا': 12})},
                    {'words': Counter({'گل': 6, 'عقل': 3})}, {'words': Counter()}]
        result = thematic_scores(profiles, frozenset({'گل'}))
        self.assertEqual(result['scores'][0][0], {'score': -50, 'negative_count': 30, 'positive_count': 10})
        self.assertEqual(result['scores'][0][1]['score'], 50)
        self.assertIsNone(result['scores'][1][0]['score'])
        self.assertEqual(result['scores'][1][1]['score'], -100)
        self.assertIsNone(result['scores'][2][1]['score'])
        self.assertNotIn('گل', result['axes'][0]['positive']['words'])
