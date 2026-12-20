"""Wczytywanie bazy składników i przepisów z plików JSON."""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

from ..modele import Przepis, Skladnik

_KATALOG = Path(__file__).parent


@lru_cache(maxsize=None)
def wczytaj_skladniki() -> dict[str, Skladnik]:
    dane = json.loads((_KATALOG / "skladniki.json").read_text(encoding="utf-8"))
    return {s["klucz"]: Skladnik(**s) for s in dane["skladniki"]}


@lru_cache(maxsize=None)
def wczytaj_przepisy() -> tuple[Przepis, ...]:
    dane = json.loads((_KATALOG / "przepisy.json").read_text(encoding="utf-8"))
    przepisy = tuple(Przepis(**p) for p in dane["przepisy"])
    skladniki = wczytaj_skladniki()
    for p in przepisy:
        brak = set(p.skladniki) - set(skladniki)
        if brak:
            raise ValueError(f"Przepis {p.id} używa nieznanych składników: {sorted(brak)}")
    return przepisy
