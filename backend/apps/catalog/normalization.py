import re
import unicodedata

_PERSIAN_VARIANT_TRANSLATION = str.maketrans(
    {
        "ي": "ی",
        "ى": "ی",
        "ك": "ک",
        "ۀ": "ه",
    }
)
_ZWNJ_RE = re.compile(r"\u200c")
_IGNORED_MARKS_RE = re.compile(r"[\u200d\u0640\u064b-\u065f\u0670]")
_WHITESPACE_RE = re.compile(r"\s+")


def normalize_category_name(value: str) -> str:
    """Normalize Arabic/Persian glyph variants and spacing for uniqueness checks only."""

    if not isinstance(value, str):
        return ""
    normalized = unicodedata.normalize("NFC", value)
    normalized = normalized.translate(_PERSIAN_VARIANT_TRANSLATION)
    normalized = _ZWNJ_RE.sub(" ", normalized)
    normalized = _IGNORED_MARKS_RE.sub("", normalized)
    normalized = _WHITESPACE_RE.sub(" ", normalized).strip().casefold()
    return normalized
