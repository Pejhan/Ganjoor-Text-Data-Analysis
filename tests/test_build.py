"""Checks for the static GitHub Pages artifact and its source data."""

import hashlib
import json
import shutil
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

from analyze import ALPHABET_INDEX, DEFAULT_RESULTS_DIR, FEATURED_POETS, FONT_FILES, EDGE_WIDTHS, strength_band
from build import CLOUD_ASSETS, SITE_ASSETS, PROJECT_DIR, build_site
from word_analysis import load_stopwords


class StaticBuildTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="ganjoor-build-tests-")
        self.addCleanup(self.temp.cleanup)
        self.output = Path(self.temp.name) / "site"

    def test_artifact_has_all_eleven_graphs_and_shared_licensed_fonts(self):
        inputs = sorted(DEFAULT_RESULTS_DIR.rglob("analysis.json"))
        hashes = {path: hashlib.sha256(path.read_bytes()).hexdigest() for path in inputs}
        build_site(output_dir=self.output)
        expected = {"index.html", ".nojekyll", "data/catalog.json", "data/poet-vocabulary.json"}
        expected.update(f"graphs/{slug}.svg" for slug in ("all", *FEATURED_POETS))
        expected.update(f"graphs/{slug}-absolute.svg" for slug in ("all", *FEATURED_POETS))
        expected.update(f"data/{slug}-words.json" for slug in ("all", *FEATURED_POETS))
        expected.update(f"assets/{name}" for name in SITE_ASSETS)
        self.assertEqual({path.relative_to(self.output).as_posix() for path in self.output.rglob("*") if path.is_file()}, expected)
        catalog = json.loads((self.output / "data" / "catalog.json").read_text())
        self.assertEqual([scope["poet_slug"] for scope in catalog["scopes"]], [None, *FEATURED_POETS])
        self.assertTrue(catalog["comparison_available"])
        self.assertTrue(catalog["similarity_available"])
        stopwords = load_stopwords()
        comparison = json.loads((self.output / "data" / "poet-vocabulary.json").read_text())
        self.assertEqual(set(comparison["stopwords"]), stopwords)
        self.assertNotIn("concepts", comparison)
        self.assertTrue({"رو", "کو", "همی", "کن", "نباشد", "یکی", "دو"} <= set(comparison["distinctive_exclusions"]))
        for axis in comparison["thematic"]["axes"]:
            self.assertFalse(stopwords & set(axis["negative"]["words"] + axis["positive"]["words"]))
            self.assertFalse(set(axis["negative"]["words"]) & set(axis["positive"]["words"]))
        self.assertEqual(len(comparison["thematic"]["scores"]), 10)
        self.assertTrue(all(-100 <= score["score"] <= 100 for scores in comparison["thematic"]["scores"] for score in scores))
        for profile in comparison["poets"]:
            excluded = stopwords | set(comparison["distinctive_exclusions"])
            self.assertFalse(excluded & {row["word"] for rows in profile["distinctive"].values() for row in rows})
            self.assertLessEqual(profile["distinctive_tokens"], profile["tokens"])
            for rows in profile["distinctive"].values():
                for row in rows:
                    self.assertEqual(sum(count for _, count in row["forms"]), row["count"])
        self.assertTrue(all(scope["scope_name"].isascii() for scope in catalog["scopes"]))
        translations = json.loads((self.output / "assets/word-translations.en.json").read_text())
        self.assertEqual(translations['دل'], 'heart')
        self.assertEqual(translations['عشق'], 'love')
        self.assertTrue(all(meaning.strip() and meaning.isascii() for meaning in translations.values()))
        ns = {"s": "http://www.w3.org/2000/svg"}
        for slug in (None, *FEATURED_POETS):
            path = DEFAULT_RESULTS_DIR / "analysis.json" if slug is None else DEFAULT_RESULTS_DIR / "poets" / slug / "analysis.json"
            analysis = json.loads(path.read_text())
            words = json.loads((self.output / "data" / f"{slug or 'all'}-words.json").read_text())
            self.assertEqual(words, analysis["word_cloud"])
            self.assertEqual(set(words["stopwords"]), stopwords)
            self.assertTrue(words["top_words"])
            self.assertTrue(all(word in translations for word, _ in words["top_words"][:180]))
            self.assertEqual(words["token_count"], words["retained_token_count"] + words["excluded_token_count"])
            self.assertFalse(set(words["stopwords"]) & {word for word, _ in words["top_words"]})
            svg = (self.output / "graphs" / f"{slug or 'all'}.svg").read_text()
            self.assertNotIn("data:font/ttf;base64", svg)
            self.assertIn("../assets/theme.css", svg)
            root = ET.fromstring(svg)
            edges = root.findall('.//s:g[@class="edge"]', ns)
            self.assertEqual(len(edges), len(analysis["edges"]))
            for edge in edges:
                source = edge.get("data-source")
                self.assertEqual(edge.get("data-target"), analysis["edges"][source])
                self.assertAlmostEqual(float(edge.get("data-probability")), analysis["summary"]["most_likely_next"][source]["probability"])
                card = root.find(f's:g[@id="{edge.get("data-tooltip")}"]', ns)
                self.assertEqual([word.text for word in card.findall('s:text[@class="tooltip-word"]', ns)], [word for word, count in analysis["top_words"][source]])
            absolute = ET.fromstring((self.output / "graphs" / f"{slug or 'all'}-absolute.svg").read_text())
            self.assertEqual(absolute.get("data-metric"), "absolute")
            counts = {source: analysis["counts"][ALPHABET_INDEX[source]][ALPHABET_INDEX[target]] for source, target in analysis["edges"].items()}
            legend = absolute.find('s:g[@id="frequency-legend"]', ns)
            self.assertEqual([e.text for e in legend.findall('s:text', ns)], [f"{min(counts.values()):,}", f"{max(counts.values()):,}"])
            for edge in absolute.findall('.//s:g[@class="edge"]', ns):
                source = edge.get("data-source")
                self.assertEqual(edge.get("data-target"), analysis["edges"][source])
                self.assertEqual(int(edge.get("data-count")), counts[source])
                band = strength_band(counts[source], min(counts.values()), max(counts.values()))
                line = edge.find('s:path[@class="edge-line"]', ns)
                self.assertEqual(int(line.get("stroke-width")), EDGE_WIDTHS[band])
                marker = absolute.find(f's:defs/s:marker[@id="edge-arrow-{ALPHABET_INDEX[source]}"]', ns)
                self.assertEqual(int(marker.get("markerWidth")), 2 * EDGE_WIDTHS[band] + 4)
                heading = absolute.find(f's:g[@id="{edge.get("data-tooltip")}"]/s:text[@class="tooltip-heading"]', ns).text
                self.assertIn(f"{counts[source]:,}", heading)
                self.assertNotIn("%", heading)
        for path, digest in hashes.items():
            self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(), digest)

    def test_rebuild_removes_stale_artifacts(self):
        build_site(output_dir=self.output)
        obsolete = self.output / "graphs" / "unused-poet.svg"
        obsolete.write_text("obsolete")
        build_site(output_dir=self.output)
        self.assertFalse(obsolete.exists())

    def test_older_results_still_build_without_comparisons(self):
        source = Path(self.temp.name) / "results"
        shutil.copytree(DEFAULT_RESULTS_DIR, source, ignore=shutil.ignore_patterns("poet-vocabulary.json"))
        build_site(source, self.output)
        catalog = json.loads((self.output / "data" / "catalog.json").read_text())
        self.assertFalse(catalog["comparison_available"])
        self.assertFalse((self.output / "data" / "poet-vocabulary.json").exists())

    def test_legacy_vocabulary_filename_builds_under_new_name(self):
        source = Path(self.temp.name) / "results"
        shutil.copytree(DEFAULT_RESULTS_DIR, source)
        (source / "poet-vocabulary.json").rename(source / "comparisons.json")
        build_site(source, self.output)
        self.assertEqual((self.output / "data" / "poet-vocabulary.json").read_bytes(), (source / "comparisons.json").read_bytes())
        self.assertFalse((self.output / "data" / "comparisons.json").exists())

    def test_build_cannot_overwrite_source_or_unrelated_files(self):
        for destination in (PROJECT_DIR, DEFAULT_RESULTS_DIR, DEFAULT_RESULTS_DIR.parent):
            with self.subTest(destination=destination), self.assertRaises(ValueError):
                build_site(output_dir=destination)
        self.output.mkdir()
        keep = self.output / "keep.txt"
        keep.write_text("keep")
        with self.assertRaises(ValueError):
            build_site(output_dir=self.output)
        self.assertEqual(keep.read_text(), "keep")


if __name__ == "__main__":
    unittest.main()
