"""Conservative Persian token counting for the Ganjoor word cloud."""

from __future__ import annotations

import re
import unicodedata
from collections import Counter
from pathlib import Path


DEFAULT_STOPWORDS_FILE = Path(__file__).with_name("stopwords.fa.txt")
TRANSLATION = str.maketrans({
    "ي": "ی", "ى": "ی", "ك": "ک", "ۀ": "ه", "ة": "ه",
    "أ": "ا", "إ": "ا", "ٱ": "ا", "ـ": "", "\u200d": "",
})
DIACRITICS = re.compile("[\u064b-\u065f\u0670\u06d6-\u06ed]")
LETTERS = "آابپتثجچحخدذرزژسشصضطظعغفقکگلمنوهیءؤئ"
WORD = re.compile(f"[{LETTERS}]+(?:\u200c[{LETTERS}]+)*")
PLURAL = re.compile("\u200c(?:ها|های|هایی)$")
TOP_WORD_LIMIT = 500


def word_tokens(text: str) -> list[str]:
    """Keep lexical distinctions; remove only explicitly separated plural suffixes."""
    normalized = unicodedata.normalize("NFC", text).translate(TRANSLATION)
    normalized = DIACRITICS.sub("", normalized)
    return [PLURAL.sub("", word).replace("\u200c", "") for word in WORD.findall(normalized)]


def load_stopwords(path: Path = DEFAULT_STOPWORDS_FILE) -> frozenset[str]:
    """Read an editable UTF-8 list, with whitespace and # comments allowed."""
    return frozenset(
        word for line in path.read_text(encoding="utf-8").splitlines()
        for word in word_tokens(line.partition("#")[0])
    )


def summarize_words(counts: Counter[str], stopwords: frozenset[str]) -> dict:
    retained = Counter({word: count for word, count in counts.items() if len(word) > 1 and word not in stopwords})
    ranked = sorted(retained.items(), key=lambda item: (-item[1], item[0]))
    return {
        "token_count": sum(counts.values()),
        "retained_token_count": sum(retained.values()),
        "excluded_token_count": sum(counts.values()) - sum(retained.values()),
        "distinct_word_count": len(retained),
        "top_words": ranked[:TOP_WORD_LIMIT],
        "top_word_limit": TOP_WORD_LIMIT,
        "stopwords": sorted(stopwords),
        "method": "Raw token frequency after Persian normalization, stop-word and single-letter filtering. Only ZWNJ-separated ها/های/هایی suffixes are stripped. No general stemming or lemmatization; آ and ا remain distinct.",
    }
