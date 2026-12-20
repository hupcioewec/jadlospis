"""Promocje Biedronki.

Biedronka publikuje gazetki tylko jako obrazki. Domyślnie ceny czyta darmowy lokalny OCR
(biedronka_ocr.py). Z JADLOSPIS_BIEDRONKA=claude czyta je model Claude (płatne konto Anthropic:
`ant auth login` albo ANTHROPIC_API_KEY).
Wyniki są zapisywane w pamięci podręcznej, więc każda strona gazetki jest czytana raz.
"""
from __future__ import annotations

import hashlib
import json
import re
from datetime import date
from pathlib import Path
from typing import Optional

import requests
from pydantic import BaseModel, Field

from ..jednostki import parsuj_gramature
from ..modele import Oferta

STRONA = "https://www.biedronka.pl"
LEAFLET_API = "https://leaflet-api.prod.biedronka.cloud/api/leaflets/{uuid}?ctx=web"
NAGLOWKI = {"User-Agent": "Mozilla/5.0 (apka-jadlospis)"}
MODEL = "claude-opus-5-5"
CACHE = Path.home() / ".cache" / "apka-jadlospis" / "biedronka"

# gazetki niezwiązane z jedzeniem pomijamy po nazwie
_POMIN = ("drogeria", "przemysl", "zabaw", "dom", "ogrod", "moda", "voucher", "piwniczka", "home")


class ProduktZGazetki(BaseModel):
    nazwa: str = Field(description="Nazwa produktu po polsku, z rodzajem, np. 'Filet z piersi kurczaka'")
    cena: float = Field(description="Cena promocyjna w zł za opakowanie lub za kg (gdy cena za kg)")
    cena_regularna: Optional[float] = Field(None, description="Cena przed obniżką, jeśli podana")
    gramatura: Optional[str] = Field(None, description="Np. '500 g', '1 kg', '10 szt.', '1 l'")
    cena_za_kg: bool = Field(False, description="True, gdy cena dotyczy 1 kg towaru ważonego")
    warunek: Optional[str] = Field(None, description="Np. 'z kartą Moja Biedronka', 'przy zakupie 2 szt.'")


class StronaGazetki(BaseModel):
    produkty: list[ProduktZGazetki]


PROMPT = (
    "To strona gazetki promocyjnej Biedronki. Wypisz wszystkie produkty SPOŻYWCZE z ceną "
    "(pomiń chemię, kosmetyki, alkohol i artykuły przemysłowe). Dla każdego podaj nazwę, cenę "
    "promocyjną, cenę regularną (jeśli jest), gramaturę i warunek promocji (karta Moja Biedronka, "
    "aplikacja, wielosztuki). Jeśli cena dotyczy kilograma, ustaw cena_za_kg=true. "
    "Gdy cena zależy od warunku, podaj cenę z warunkiem i wpisz warunek."
)


def lista_gazetek(sesja: requests.Session) -> list[tuple[str, str]]:
    """(tytuł, url) gazetek z /pl/gazetki."""
    html = sesja.get(f"{STRONA}/pl/gazetki", headers=NAGLOWKI, timeout=20).text
    linki = re.findall(r'href="(https://www\.biedronka\.pl/pl/press,id,[^"#]+)', html)
    wynik, widziane = [], set()
    for url in linki:
        tytul = url.split("title,")[-1]
        if url in widziane or any(p in tytul for p in _POMIN):
            continue
        widziane.add(url)
        wynik.append((tytul, url))
    return najnowsze_gazetki(wynik)


def _seria_i_data(tytul: str) -> tuple[str, tuple[int, int]]:
    """'hity-i-inspiracje-od-12-12' -> ('hity-i-inspiracje', (12, 12)) – (miesiąc, dzień)."""
    m = re.search(r"-od-(\d{1,2})-(\d{1,2})$", tytul)
    if not m:
        return tytul, (0, 0)
    return tytul[:m.start()], (int(m.group(2)), int(m.group(1)))


def najnowsze_gazetki(gazetki: list[tuple[str, str]]) -> list[tuple[str, str]]:
    """Z każdej serii zostawia tylko najnowszą gazetkę, najnowsze idą pierwsze.

    Inaczej limit stron (max_stron) zjadałyby stare, już nieaktualne gazetki.
    """
    najlepsze: dict[str, tuple[tuple[int, int], int, tuple[str, str]]] = {}
    for i, (tytul, url) in enumerate(gazetki):
        seria, data = _seria_i_data(tytul)
        if seria not in najlepsze or data > najlepsze[seria][0]:
            najlepsze[seria] = (data, i, (tytul, url))
    return [g for _d, _i, g in sorted(najlepsze.values(), key=lambda x: (x[0], -x[1]), reverse=True)]


def obrazy_gazetki(sesja: requests.Session, url_gazetki: str) -> list[str]:
    html = sesja.get(url_gazetki, headers=NAGLOWKI, timeout=20).text
    m = re.search(r'galleryLeaflet\.init\("([0-9a-f-]{36})"\)', html)
    if not m:
        return []  # starszy format (flexpaper) – na razie pomijany
    dane = sesja.get(LEAFLET_API.format(uuid=m.group(1)), headers=NAGLOWKI, timeout=20).json()
    return [s["image"] for s in dane.get("images_mobile", []) if s.get("image")]


def _odczytaj_strone(klient, url_obrazu: str) -> StronaGazetki:
    CACHE.mkdir(parents=True, exist_ok=True)
    plik = CACHE / (hashlib.sha1(url_obrazu.encode()).hexdigest() + ".json")
    if plik.exists():
        return StronaGazetki.model_validate_json(plik.read_text(encoding="utf-8"))
    odp = klient.beta.messages.parse(
        model=MODEL,
        max_tokens=16000,
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        output_config={"effort": "low"},
        messages=[{"role": "user", "content": [
            {"type": "image", "source": {"type": "url", "url": url_obrazu}},
            {"type": "text", "text": PROMPT},
        ]}],
        output_format=StronaGazetki,
    )
    if odp.stop_reason == "refusal" or odp.parsed_output is None:
        return StronaGazetki(produkty=[])
    plik.write_text(odp.parsed_output.model_dump_json(), encoding="utf-8")
    return odp.parsed_output


def _na_oferte(p: ProduktZGazetki) -> Optional[Oferta]:
    if p.cena_za_kg:
        ilosc, jedn = 1000.0, "g"
    else:
        gram = parsuj_gramature(p.gramatura)
        if not gram:
            return None
        ilosc, jedn = gram
    return Oferta(sklep="Biedronka", nazwa=p.nazwa, cena=p.cena, ilosc=ilosc, jednostka=jedn,
                  cena_regularna=p.cena_regularna, na_wage=p.cena_za_kg, warunek=p.warunek,
                  wazna_od=date.today())


def pobierz(sesja: Optional[requests.Session] = None, max_stron: int = 250) -> list[Oferta]:
    """Domyślnie darmowy lokalny OCR; płatny odczyt modelem Claude tylko z JADLOSPIS_BIEDRONKA=claude."""
    import os

    if os.environ.get("JADLOSPIS_BIEDRONKA", "").lower() != "claude":
        from . import biedronka_ocr
        return biedronka_ocr.pobierz(sesja, max_stron=max_stron)
    return pobierz_claude(sesja, max_stron=max_stron)


def pobierz_claude(sesja: Optional[requests.Session] = None, max_stron: int = 40) -> list[Oferta]:
    import anthropic  # import tutaj: bez klucza Netto działa dalej

    s = sesja or requests.Session()
    klient = anthropic.Anthropic()
    oferty: list[Oferta] = []
    strony = 0
    for _tytul, url in lista_gazetek(s):
        for obraz in obrazy_gazetki(s, url):
            if strony >= max_stron:
                break
            strony += 1
            for p in _odczytaj_strone(klient, obraz).produkty:
                o = _na_oferte(p)
                if o:
                    oferty.append(o)
    return oferty
