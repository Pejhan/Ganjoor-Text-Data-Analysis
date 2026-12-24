"""Prepare distinctive vocabulary and similarity data from Ganjoor verses."""

from __future__ import annotations

import argparse
import json
import math
from collections import Counter
from pathlib import Path

from analyze import DEFAULT_RESULTS_DIR, FEATURED_POETS, POET_NAMES, poem_files, read_manifest, verse_records
from distinctive_vocabulary import DISTINCTIVE_EXCLUSIONS, distinctive_profile, is_number_word
from word_analysis import DEFAULT_STOPWORDS_FILE, load_stopwords, word_tokens


RESULT_FILENAME = "poet-vocabulary.json"

# Equal-sized, disjoint word lists define interpretable lexical contrasts.
THEMATIC_AXES = (
    {
        "negative": {
            "name": "Epic",
            "words": ("شاه پادشاه لشکر لشگر سپاه جنگ رزم نبرد شمشیر تیغ خنجر گرز زره کمان نیزه "
                      "پهلوان دلاور دلیر سردار سوار اسب تخت تاج دژ قلعه میدان پیروزی دشمن رزمگاه پیکار").split(),
        },
        "positive": {
            "name": "Lyrical",
            "words": ("عشق عاشق عاشقان معشوق معشوقه یار دلبر جانان دوست محبوب شراب وصال فراق هجر هجران "
                      "دلتنگی غم اندوه اشک گریه شوق آرزو لب زلف رخ گل بلبل بهار باده ساقی").split(),
        },
    },
    {
        "negative": {
            "name": "Reason & inquiry",
            "words": ("عقل خرد اندیشه فکر تفکر فلسفه فیلسوف حکمت حکیم علم دانش دانایی دانا دلیل برهان "
                      "استدلال منطق قیاس استنتاج تحقیق فهم ادراک تدبیر رای دانشمند آگاهی آموختن تعلیم پرسش سوال").split(),
        },
        "positive": {
            "name": "Mysticism",
            "words": ("خدا خداوند حق الهی توحید عرفان عارف معرفت طریقت حقیقت مرشد مرید سالک سلوک صوفی "
                      "درویش فنا بقا شهود تجلی ذکر عبادت زهد اخلاص روح باطن اسرار راز نور یقین").split(),
        },
    },
)


def read_profile(data_dir: Path, slug: str, stopwords: frozenset[str]) -> dict:
    words = Counter()
    verses = 0
    source_verses = 0
    for path in poem_files(data_dir, slug):
        for verse in verse_records(path):
            source_verses += 1
            if verse.get("Position") in {"Comment", "Paragraph"}:
                continue
            tokens = [word for word in word_tokens(verse["Text"]) if len(word) > 1 and word not in stopwords]
            words.update(tokens)
            verses += 1
    return {"words": words, "verses": verses, "source_verses": source_verses, "tokens": sum(words.values())}


def distinctive_words(profile: dict, combined: Counter, combined_tokens: int) -> dict:
    tokens = profile["tokens"]
    other_tokens = combined_tokens - tokens
    if not tokens or not other_tokens:
        return {"over": [], "under": []}
    ranked = []
    for word, total_count in combined.items():
        own = profile["words"][word]
        other = total_count - own
        expected = other * tokens / other_tokens
        if max(own, expected) < 10:
            continue
        # Half-count smoothing keeps the log rate ratio finite for absent words.
        effect = math.log2(((own + 0.5) / (tokens + 1)) / ((other + 0.5) / (other_tokens + 1)))
        # Standardized log odds favors well-supported differences over rare spellings.
        log_odds = math.log((own + 0.5) / (tokens - own + 0.5)) - math.log((other + 0.5) / (other_tokens - other + 0.5))
        variance = 1 / (own + 0.5) + 1 / (other + 0.5) + 1 / (tokens - own + 0.5) + 1 / (other_tokens - other + 0.5)
        score = log_odds / math.sqrt(variance)
        forms = profile.get("forms", {}).get(word, Counter())
        ranked.append((score, {"word": word, "count": own, "other_count": other,
                               "rate": round(10000 * own / tokens, 3), "other_rate": round(10000 * other / other_tokens, 3),
                               "log_ratio": round(effect, 4), "forms": sorted(forms.items(), key=lambda item: (-item[1], item[0]))}))
    ranked.sort(key=lambda item: (-item[0], item[1]["word"]))
    return {"over": [row for score, row in ranked if score > 0][:15],
            "under": [row for score, row in reversed(ranked) if score < 0][:15]}


def similarity(profiles: list[dict]) -> dict:
    combined = sum((profile["words"] for profile in profiles), Counter())
    # Shared, reasonably frequent vocabulary reduces sparsity and one-off spellings.
    terms = sorted(word for word, count in combined.items()
                   if count >= 20 and sum(word in profile["words"] for profile in profiles) >= 3)
    vectors = []
    for profile in profiles:
        counts = [profile["words"][word] for word in terms]
        total = sum(counts)
        vectors.append([math.sqrt(count / total) for count in counts] if total else [0.0] * len(terms))
    gram = [[max(0, min(1, sum(a * b for a, b in zip(first, second)))) for second in vectors] for first in vectors]
    return {"terms": len(terms), "overlap": [[round(100 * value, 2) for value in row] for row in gram]}


def thematic_scores(profiles: list[dict], stopwords: frozenset[str]) -> dict:
    """Score each axis from -100 to +100 by the balance of its two word lists."""
    axes = [{pole: {"name": side["name"], "words": [word for word in side["words"] if word not in stopwords]}
             for pole, side in axis.items()} for axis in THEMATIC_AXES]
    scores = []
    for profile in profiles:
        poet_scores = []
        for axis in axes:
            negative = sum(profile["words"][word] for word in axis["negative"]["words"])
            positive = sum(profile["words"][word] for word in axis["positive"]["words"])
            total = negative + positive
            score = round(100 * (positive - negative) / total, 2) if total else None
            poet_scores.append({"score": score, "negative_count": negative, "positive_count": positive})
        scores.append(poet_scores)
    return {"axes": axes, "scores": scores}


def analyze_comparisons(data_dir: Path, stopwords: frozenset[str], progress: bool = False) -> dict:
    profiles = []
    for slug in FEATURED_POETS:
        profile = read_profile(data_dir, slug, stopwords)
        profiles.append(profile)
        if progress:
            print(f"Read {POET_NAMES[slug]}: {profile['verses']:,} verse lines", flush=True)
    vocabulary = set().union(*(profile["words"] for profile in profiles))
    content_profiles = [distinctive_profile(profile, vocabulary, stopwords) for profile in profiles]
    combined = sum((profile["words"] for profile in content_profiles), Counter())
    combined_tokens = sum(combined.values())
    return {"schema_version": 1, "snapshot_date": read_manifest(data_dir).get("GeneratedAtUtc"),
            "stopwords": sorted(stopwords),
            "distinctive_exclusions": sorted(DISTINCTIVE_EXCLUSIONS | {word for word in vocabulary if is_number_word(word)}),
            "poets": [{"slug": slug, "name": POET_NAMES[slug], "verses": profile["verses"], "source_verses": profile["source_verses"],
                       "tokens": profile["tokens"],
                       "distinctive_tokens": content["tokens"],
                       "distinctive": distinctive_words(content, combined, combined_tokens)}
                      for slug, profile, content in zip(FEATURED_POETS, profiles, content_profiles)],
            "similarity": similarity(profiles), "thematic": thematic_scores(profiles, stopwords)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_RESULTS_DIR)
    parser.add_argument("--stopwords-file", type=Path, default=DEFAULT_STOPWORDS_FILE)
    args = parser.parse_args()
    try:
        data = analyze_comparisons(args.data_dir, load_stopwords(args.stopwords_file), progress=True)
        args.output_dir.mkdir(parents=True, exist_ok=True)
        path = args.output_dir / RESULT_FILENAME
        path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except (OSError, ValueError) as error:
        parser.error(str(error))
    print(f"Wrote {path}")


if __name__ == "__main__":
    main()
