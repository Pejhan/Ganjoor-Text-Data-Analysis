"""Regression checks for Persian cloud normalization and frequency accounting."""

import json
import tempfile
import unittest
from collections import Counter
from pathlib import Path

from analyze import analyze_scope
from word_analysis import load_stopwords, summarize_words, word_tokens


class PersianWordTests(unittest.TestCase):
    def test_function_words_and_detached_fragments_are_excluded(self):
        counts = Counter(word_tokens("گل را و که می گویند گل ها گل‌های گل‌هایی رها تنها"))
        result = summarize_words(counts, frozenset({"را", "و", "که", "می", "ها"}))
        self.assertEqual(dict(result["top_words"]), {"گل": 4, "گویند": 1, "رها": 1, "تنها": 1})
        self.assertEqual(result["retained_token_count"], 7)
        self.assertEqual(result["token_count"], result["retained_token_count"] + result["excluded_token_count"])

    def test_variants_diacritics_joiners_and_lexical_distinctions(self):
        self.assertEqual(word_tokens("كِتاب کتاب‌ها كتابهاي آب اب مؤمن مؤمنان می‌گویند میگویند"),
                         ["کتاب", "کتاب", "کتابهای", "آب", "اب", "مؤمن", "مؤمنان", "میگویند", "میگویند"])
        self.assertEqual(word_tokens("گل،دل!123 river؛ گُل\nجان"), ["گل", "دل", "گل", "جان"])

    def test_custom_list_is_normalized_and_replaces_defaults(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "stopwords.txt"
            path.write_text("# comment\nكِتاب # another comment\nگل\n", encoding="utf-8")
            stopwords = load_stopwords(path)
            self.assertEqual(stopwords, {"کتاب", "گل"})
            result = summarize_words(Counter(word_tokens("و می گل کتاب دل")), stopwords)
            self.assertEqual(dict(result["top_words"]), {"دل": 1, "می": 1})

    def test_counts_use_only_verses_and_selected_poet(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for slug, text in (("alpha", "دل دل گل را"), ("beta", "جان جان جان")):
                folder = root / "poets" / slug
                folder.mkdir(parents=True)
                (folder / "poem.json").write_text(json.dumps({
                    "Summary": "نبایدشمرد", "Verses": [{"Text": text}],
                }), encoding="utf-8")
            alpha = analyze_scope(root, "alpha")["word_cloud"]
            combined = analyze_scope(root)["word_cloud"]
            self.assertEqual(dict(alpha["top_words"]), {"دل": 2, "گل": 1})
            self.assertEqual(dict(combined["top_words"]), {"جان": 3, "دل": 2, "گل": 1})
            self.assertEqual(combined["retained_token_count"], 6)

    def test_empty_results_and_deterministic_ties(self):
        result = summarize_words(Counter(word_tokens("را و که ها می")), frozenset({"را", "و", "که", "ها", "می"}))
        self.assertEqual(result["top_words"], [])
        self.assertEqual(result["retained_token_count"], 0)
        a = summarize_words(Counter({"گل": 2, "دل": 2}), frozenset())
        b = summarize_words(Counter({"دل": 2, "گل": 2}), frozenset())
        self.assertEqual(a["top_words"], b["top_words"])


if __name__ == "__main__":
    unittest.main()
