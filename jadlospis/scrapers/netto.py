"""Promocje Netto z gazetek publikowanych przez platformę Tjek (z niej korzysta netto.pl)."""
from __future__ import annotations

import re
from datetime import date, datetime
from typing import Optional

import requests

from ..jednostki import parsuj_gramature, z_jednostki_tjek
from ..modele import Oferta

API = "https://squid-api.tjek.com/v2"
NETTO_DEALER = "acc54D"
NAGLOWKI = {"User-Agent": "Mozilla/5.0 (apka-jadlospis)", "Accept": "application/json"}

_WARUNKI = [
    (r"przy zakupie \d+", None),
    (r"\d\s*\+\s*\d\s*gratis", None),
    (r"z aplikacj\w*", "aplikacja Netto"),
]


def _data(s: Optional[str]) -> Optional[date]:
    if not s:
        return None
    try:
        return datetime.fromisoformat(s.replace("+0000", "+00:00")).date()
    except ValueError:
        return None


def _warunek(opis: str) -> Optional[str]:
    low = opis.lower()
    for wzor, etykieta in _WARUNKI:
        m = re.search(wzor, low)
        if m:
            return etykieta or m.group(0)
    return None


def parsuj_oferte(o: dict) -> Optional[Oferta]:
    cena = (o.get("pricing") or {}).get("price")
    if cena is None:
        return None
    q = o.get("quantity") or {}
    unit = ((q.get("unit") or {}).get("symbol"))
    size = (q.get("size") or {}).get("from")
    opis = o.get("description") or ""
    gram = z_jednostki_tjek(unit, size) or parsuj_gramature(opis)
    if not gram:
        return None
    ilosc, jedn = gram
    # w gazetkach Netto "kg" z rozmiarem 1 oznacza cenę za kilogram (towar ważony)
    na_wage = unit == "kg" and float(size or 0) == 1.0
    pre = (o.get("pricing") or {}).get("pre_price")
    warunek = _warunek(opis)
    # „DRUGI PRODUKT ZA 1 ZŁ”: cena w API to cena drugiej sztuki – liczymy średnią z dwóch
    m = re.search(r"drugi\s+produkt\s+za\s+(\d+(?:[,.]\d+)?)\s*z", opis.lower())
    if m:
        mr = re.search(r"cena regularna:\s*(\d+[,.]\d+)", opis.lower())
        regularna = float(pre) if pre else (float(mr.group(1).replace(",", ".")) if mr else None)
        if not regularna:
            return None
        druga = float(m.group(1).replace(",", "."))
        cena = round((regularna + druga) / 2, 2)
        pre = regularna
        warunek = "przy zakupie 2"
    return Oferta(
        sklep="Netto", nazwa=(o.get("heading") or "").strip(), cena=float(cena), ilosc=ilosc,
        jednostka=jedn, cena_regularna=float(pre) if pre else None, na_wage=na_wage,
        warunek=warunek, wazna_od=_data(o.get("run_from")), wazna_do=_data(o.get("run_till")),
        opis=opis.replace("\n", " ")[:200],
    )


def gazetki_spozywcze(sesja: requests.Session) -> list[dict]:
    r = sesja.get(f"{API}/catalogs", params={"dealer_ids": NETTO_DEALER, "limit": 50},
                  headers=NAGLOWKI, timeout=20)
    r.raise_for_status()
    wynik = []
    for k in r.json():
        etykieta = (k.get("label") or "").lower()
        if "nonfood" in etykieta or "zabawk" in etykieta or "wina" in etykieta or "mocne" in etykieta:
            continue
        wynik.append(k)
    return wynik


def pobierz(sesja: Optional[requests.Session] = None) -> list[Oferta]:
    s = sesja or requests.Session()
    oferty: list[Oferta] = []
    for k in gazetki_spozywcze(s):
        offset = 0
        while True:
            r = s.get(f"{API}/offers", params={"catalog_id": k["id"], "limit": 100, "offset": offset},
                      headers=NAGLOWKI, timeout=20)
            r.raise_for_status()
            porcja = r.json()
            if not porcja:
                break
            oferty.extend(o for o in map(parsuj_oferte, porcja) if o)
            offset += len(porcja)
            if len(porcja) < 100:
                break
    # ta sama oferta bywa w dwóch gazetkach – usuń duplikaty
    unik: dict[tuple, Oferta] = {}
    for o in oferty:
        unik.setdefault((o.nazwa, o.cena, o.ilosc), o)
    return list(unik.values())
