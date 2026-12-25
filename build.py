#!/usr/bin/env python3
"""Build Ganjoor Text Data Analysis: python3 build.py --output-dir dist."""

from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path

from analyze import DEFAULT_RESULTS_DIR, FEATURED_POETS, FONT_FILES, POET_NAMES, catalog_entry, render_analysis
from poet_vocabulary import RESULT_FILENAME

PROJECT_DIR = Path(__file__).resolve().parent
CLOUD_ASSETS = ("Estedad-Variable.woff2", "Estedad-OFL.txt", "Mikhak-Variable.woff2", "Mikhak-OFL.txt", "MarkaziText-Variable.ttf", "MarkaziText-OFL.txt")
SHOWCASE_ASSETS = ("NotoNastaliqUrdu-Variable.ttf", "NotoNastaliqUrdu-OFL.txt", "CormorantGaramond-Italic-Variable.ttf", "CormorantGaramond-OFL.txt", "showcase_couplet.json")
SITE_ASSETS = (*FONT_FILES, *CLOUD_ASSETS, *SHOWCASE_ASSETS, "OFL.txt", "Sora-OFL.txt", "Ubuntu-UFL.txt", "theme.css", "localization.js", "word-cloud.js", "word-translations.en.json", "pejhan-favicon.svg", "github-favicon.svg", "linkedin-favicon.ico", "beit-favicon.png", "poet-vocabulary.js", "poet-vocabulary.css")


def featured_catalog(catalog: dict) -> dict:
    """Offer the whole corpus and ten poets with Latin display names."""
    available = {scope["poet_slug"]: scope for scope in catalog["scopes"]}
    scopes = [{**available[None], "scope_name": "All"}] if None in available else []
    scopes.extend({**available[slug], "scope_name": POET_NAMES[slug]} for slug in FEATURED_POETS if slug in available)
    return {**catalog, "scopes": scopes}


def build_site(results_dir: Path = DEFAULT_RESULTS_DIR, output_dir: Path = PROJECT_DIR / "dist") -> Path:
    if output_dir.is_symlink():
        raise ValueError("The build destination must not be a symlink")
    results_dir = results_dir.resolve()
    output_dir = output_dir.resolve()
    if output_dir == PROJECT_DIR or output_dir in PROJECT_DIR.parents or output_dir == results_dir or output_dir in results_dir.parents or results_dir in output_dir.parents:
        raise ValueError("The build destination must be separate from the project root and source results")
    if output_dir.exists() and (not output_dir.is_dir() or output_dir.is_symlink()):
        raise ValueError("The build destination must be a directory, not a file or symlink")
    if output_dir.exists() and any(output_dir.iterdir()) and not (output_dir / ".nojekyll").is_file():
        raise ValueError("Choose an empty destination or a previous site build")

    analyses: dict[str | None, dict] = {}
    for slug in (None, *FEATURED_POETS):
        path = results_dir / "analysis.json" if slug is None else results_dir / "poets" / slug / "analysis.json"
        analysis = json.loads(path.read_text(encoding="utf-8"))
        if analysis["summary"]["poet_slug"] != slug:
            raise ValueError(f"Incorrect poet scope in {path}")
        if "word_cloud" not in analysis:
            raise ValueError(f"Missing word frequencies in {path}; regenerate with analyze.py")
        analyses[slug] = analysis
    comparison_path = results_dir / RESULT_FILENAME
    if not comparison_path.is_file():
        comparison_path = results_dir / "comparisons.json"
    comparison_available = False
    similarity_available = False
    if comparison_path.is_file():
        comparison = json.loads(comparison_path.read_text(encoding="utf-8"))
        comparison_available = ([poet["slug"] for poet in comparison["poets"]] == list(FEATURED_POETS)
                                and comparison["snapshot_date"] == analyses[None]["summary"].get("manifest_generated_at_utc")
                                and all(poet["source_verses"] == analyses[poet["slug"]]["summary"]["verses_read"] for poet in comparison["poets"])
                                and all(comparison["stopwords"] == analysis["word_cloud"]["stopwords"] for analysis in analyses.values()))
        similarity_available = comparison_available and "thematic" in comparison
    translations = json.loads((PROJECT_DIR / "assets/word-translations.en.json").read_text(encoding="utf-8"))
    displayed_words = {word for analysis in analyses.values() for word, _ in analysis["word_cloud"]["top_words"][:180]}
    if comparison_available:
        for profile in comparison["poets"]:
            for rows in profile["distinctive"].values():
                for row in rows[:5]:
                    displayed_words.add(row["word"])
                    displayed_words.update(form for form, _ in row.get("forms", []))
    if similarity_available:
        displayed_words.update(word for axis in comparison["thematic"]["axes"] for pole in axis.values() for word in pole["words"])
    missing = {word for word in displayed_words if not isinstance(translations.get(word), str) or not translations[word].strip()}
    if missing:
        raise ValueError(f"Missing English word translations: {', '.join(sorted(missing))}")
    assets = [PROJECT_DIR / "assets" / name for name in SITE_ASSETS]
    for asset in assets:
        if not asset.is_file():
            raise FileNotFoundError(f"Missing required asset: {asset}")
    if output_dir.exists():
        shutil.rmtree(output_dir)
    (output_dir / "graphs").mkdir(parents=True)
    (output_dir / "data").mkdir()
    (output_dir / "assets").mkdir()
    (output_dir / ".nojekyll").touch()
    shutil.copyfile(PROJECT_DIR / "index.html", output_dir / "index.html")
    for asset in assets:
        shutil.copyfile(asset, output_dir / "assets" / asset.name)
    if comparison_available:
        shutil.copyfile(comparison_path, output_dir / "data" / RESULT_FILENAME)
    for slug, analysis in analyses.items():
        (output_dir / "data" / f"{slug or 'all'}-words.json").write_text(json.dumps(analysis["word_cloud"], ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        render_analysis(analysis, output_dir / "graphs" / f"{slug or 'all'}.svg", compact=True, font_url_prefix="../assets/")
        render_analysis(analysis, output_dir / "graphs" / f"{slug or 'all'}-absolute.svg", compact=True, font_url_prefix="../assets/", metric="absolute")
    catalog = featured_catalog({
        "schema_version": 1,
        "snapshot_date": analyses[None]["summary"].get("manifest_generated_at_utc"),
        "comparison_available": comparison_available,
        "similarity_available": similarity_available,
        "scopes": [catalog_entry(analysis) for analysis in analyses.values()],
    })
    (output_dir / "data" / "catalog.json").write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return output_dir


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--results-dir", type=Path, default=DEFAULT_RESULTS_DIR)
    parser.add_argument("--output-dir", type=Path, default=PROJECT_DIR / "dist")
    args = parser.parse_args()
    try:
        destination = build_site(args.results_dir, args.output_dir)
    except (OSError, ValueError, KeyError) as error:
        parser.error(str(error))
    print(f"Built All and ten poet graphs in {destination}")
    print(f"Preview: python3 -m http.server 8000 --directory {destination}")


if __name__ == "__main__":
    main()
