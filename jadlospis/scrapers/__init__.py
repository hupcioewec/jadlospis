"""Pobieranie promocji ze wszystkich sklepów naraz, z zapisem do pliku."""
from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from typing import Iterable

import requests

from ..modele import Oferta
from . import biedronka, netto

SKLEPY = {"Netto": netto.pobierz, "Biedronka": biedronka.pobierz}


def pobierz_wszystko(sklepy: Iterable[str] = ("Netto", "Biedronka")) -> tuple[list[Oferta], dict[str, str]]:
    """Zwraca (oferty, błędy per sklep). Błąd w jednym sklepie nie zatrzymuje reszty."""
    sesja = requests.Session()
    oferty: list[Oferta] = []
    bledy: dict[str, str] = {}
    for nazwa in sklepy:
        try:
            oferty.extend(SKLEPY[nazwa](sesja))
        except Exception as e:  # noqa: BLE001 – chcemy pokazać użytkownikowi każdy problem
            bledy[nazwa] = f"{type(e).__name__}: {e}"
    return oferty, bledy


def zapisz(oferty: list[Oferta], plik: Path) -> None:
    plik.parent.mkdir(parents=True, exist_ok=True)
    plik.write_text(json.dumps({"pobrano": date.today().isoformat(),
                                "oferty": [o.do_slownika() for o in oferty]},
                               ensure_ascii=False, indent=1), encoding="utf-8")


def wczytaj(plik: Path) -> list[Oferta]:
    dane = json.loads(plik.read_text(encoding="utf-8"))
    return [Oferta.ze_slownika(o) for o in dane["oferty"]]
