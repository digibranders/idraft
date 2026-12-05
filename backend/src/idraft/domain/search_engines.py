"""The search engines a keyword rank is checked on (glossary P6; Bing design, phase 2)."""

from __future__ import annotations

from typing import Literal

SearchEngine = Literal["google", "bing"]


def collected(bing_enabled: bool) -> tuple[SearchEngine, ...]:
    """The search engines collection and the API take: Bing only once it is switched on."""
    return ("google", "bing") if bing_enabled else ("google",)
