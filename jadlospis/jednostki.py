"""Parsowanie gramatur w stylu sklepowym: "1,5 kg", "2 x 100 g", "6 x 1,5 L", "10 szt."."""
from __future__ import annotations

import re
import unicodedata
from typing import Optional

_MNOZNIKI = {
    "kg": ("g", 1000.0),
    "g": ("g", 1.0),
    "dag": ("g", 10.0),
    "l": ("ml", 1000.0),
    "ml": ("ml", 1.0),
    "cl": ("ml", 10.0),
    "szt": ("szt", 1.0),
    "pcs": ("szt", 1.0),
    "opak": ("szt", 1.0),
    "tb": ("szt", 1.0),
}

_LICZBA = r"(\d+(?:[.,]\d+)?)"
_JEDN = r"(kg|dag|g|ml|cl|l|szt|pcs|opak|tb)\b"


def normalizuj(tekst: str) -> str:
    """Małe litery, bez polskich znaków i interpunkcji – do dopasowywania słów."""
    t = unicodedata.normalize("NFKD", tekst.lower()).replace("ł", "l")
    t = "".join(c for c in t if not unicodedata.combining(c))
    t = re.sub(r"[^a-z0-9%]+", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def _f(s: str) -> float:
    return float(s.replace(",", "."))


def parsuj_gramature(tekst: Optional[str]) -> Optional[tuple[float, str]]:
    """Zwraca (ilość, jednostka bazowa) dla pierwszej rozpoznanej gramatury.

    >>> parsuj_gramature("1,5 kg")
    (1500.0, 'g')
    >>> parsuj_gramature("Sześciosztuk, 6 x 1,5 L")
    (9000.0, 'ml')
    """
    if not tekst:
        return None
    t = tekst.lower().replace("×", "x")
    # wariant "6 x 1,5 l" / "2 x 100 g"
    m = re.search(rf"(\d+)\s*x\s*{_LICZBA}\s*{_JEDN}", t)
    if m:
        n, wart, j = int(m.group(1)), _f(m.group(2)), m.group(3)
        baza, mn = _MNOZNIKI[j]
        return n * wart * mn, baza
    # "800 g/480 g" – masa po odsączeniu: bierzemy pierwszą wartość
    m = re.search(rf"{_LICZBA}\s*{_JEDN}", t)
    if m:
        wart, j = _f(m.group(1)), m.group(2)
        baza, mn = _MNOZNIKI[j]
        return wart * mn, baza
    return None


def z_jednostki_tjek(symbol: Optional[str], rozmiar: Optional[float]) -> Optional[tuple[float, str]]:
    """Gramatura z API Tjek (Netto): unit.symbol + size.from."""
    if not symbol or not rozmiar:
        return None
    s = symbol.lower()
    if s not in _MNOZNIKI:
        return None
    baza, mn = _MNOZNIKI[s]
    return float(rozmiar) * mn, baza
