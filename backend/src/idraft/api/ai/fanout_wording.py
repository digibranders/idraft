"""What the wording of a fan-out query says, read by rule from its text: the words it adds to the
prompt it was issued for, and the brands it names. Pure: no database and no I/O.

shortcut: English stop words only, a query in another language keeps its function words; give
`added_words` a per-language list when prompts in other languages are tracked.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Collection, Iterable, Mapping, Sequence
from typing import Final

# A word: letters and digits, with an apostrophe kept inside it ("don't"). A hyphen splits, so
# "managed-security" and "managed security" are the same two words.
_WORD: Final = re.compile(r"[^\W_]+(?:['\u2019][^\W_]+)*")
# Words shorter than this say too little to list.
MIN_WORD_CHARS: Final = 3
STOP_WORDS: Final = frozenset(
    [
        "about",
        "above",
        "after",
        "all",
        "also",
        "and",
        "any",
        "are",
        "because",
        "been",
        "before",
        "being",
        "below",
        "between",
        "both",
        "but",
        "can",
        "could",
        "did",
        "does",
        "doing",
        "down",
        "during",
        "each",
        "few",
        "for",
        "from",
        "further",
        "had",
        "has",
        "have",
        "having",
        "her",
        "here",
        "hers",
        "him",
        "his",
        "how",
        "into",
        "its",
        "just",
        "more",
        "most",
        "nor",
        "not",
        "now",
        "off",
        "once",
        "only",
        "other",
        "our",
        "ours",
        "out",
        "over",
        "own",
        "same",
        "she",
        "should",
        "some",
        "such",
        "than",
        "that",
        "the",
        "their",
        "theirs",
        "them",
        "then",
        "there",
        "these",
        "they",
        "this",
        "those",
        "through",
        "too",
        "under",
        "until",
        "very",
        "was",
        "were",
        "what",
        "when",
        "where",
        "which",
        "while",
        "who",
        "whom",
        "why",
        "will",
        "with",
        "would",
        "you",
        "your",
        "yours",
    ]
)


def words(text: str) -> list[str]:
    """The word tokens of a text, case folded, in order."""
    return [match.group().casefold() for match in _WORD.finditer(text)]


def added_words(query: str, prompt_texts: Collection[str]) -> list[str]:
    """The words of the query that none of the prompts contain, in order, each once. Stop words
    and words shorter than `MIN_WORD_CHARS` are left out."""
    known = {word for text in prompt_texts for word in words(text)}
    added: dict[str, None] = {}
    for word in words(query):
        if len(word) >= MIN_WORD_CHARS and word not in STOP_WORDS and word not in known:
            added[word] = None
    return list(added)


def _names(query_words: Sequence[str], name: str) -> int | None:
    """Where the name starts in the query, as whole words in a row; None when it is not there."""
    wanted = words(name)
    if not wanted:
        return None
    for start in range(len(query_words) - len(wanted) + 1):
        if list(query_words[start : start + len(wanted)]) == wanted:
            return start
    return None


def brands_named[K](query: str, names: Mapping[K, Sequence[str]]) -> list[K]:
    """The keys of `names` (a brand to the names it goes by) that the query names as whole
    words, case folded, in the order they appear in the query."""
    query_words = words(query)
    found: list[tuple[int, int, K]] = []
    for order, (key, spellings) in enumerate(names.items()):
        starts = [start for name in spellings if (start := _names(query_words, name)) is not None]
        if starts:
            found.append((min(starts), order, key))
    return [key for _, _, key in sorted(found, key=lambda entry: entry[:2])]


def added_word_counts(
    rows: Iterable[tuple[str, int, Collection[str]]], *, top: int
) -> list[tuple[str, int, int]]:
    """Over fan-out queries given as (text, answers that issued it, the texts of its prompts):
    each added word with how many queries add it and how many answers issued one of those, the
    most queries first, then the most answers, then the word; at most `top`."""
    queries: Counter[str] = Counter()
    answers: Counter[str] = Counter()
    for text, observations, prompt_texts in rows:
        for word in added_words(text, prompt_texts):
            queries[word] += 1
            answers[word] += observations
    ranked = sorted(queries, key=lambda word: (-queries[word], -answers[word], word))
    return [(word, queries[word], answers[word]) for word in ranked[:top]]


def brand_counts[K](
    texts: Iterable[str], names: Mapping[K, Sequence[str]], *, top: int
) -> list[tuple[K, int]]:
    """How many of the fan-out queries name each brand, a query once for a brand, the most
    queries first, then the order of `names`; brands no query names are left out; at most `top`."""
    counts: Counter[K] = Counter()
    for text in texts:
        counts.update(brands_named(text, names))
    order = {key: index for index, key in enumerate(names)}
    ranked = sorted(counts, key=lambda key: (-counts[key], order[key]))
    return [(key, counts[key]) for key in ranked[:top]]
