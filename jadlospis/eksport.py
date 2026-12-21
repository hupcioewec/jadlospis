"""Eksport danych tygodnia dla apki mobilnej (web/dane/tydzien.json).

    python -m jadlospis eksport [--plik web/dane/tydzien.json]

Zawiera dania wege (drugie dania i zupy), składniki ze źródłami cen (promocje + cena bazowa),
domyślny wybór planera na 7 dni z propozycjami, napoje zero w promocji i daty ważności gazetek.
"""
from __future__ import annotations

import json
import re
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Iterable, Optional

from .modele import Oferta
from .planer import DNI_TYGODNIA, Planer, Ustawienia

# Grupy na liście zakupów w apce (kolejność = kolejność wyświetlania)
GRUPY = ["Owoce i warzywa", "Nabiał i jajka", "Suche produkty", "Pieczywo", "Mrożonki", "Napoje", "Masz w domu"]
KATEGORIA_NA_GRUPE = {
    "warzywa": "Owoce i warzywa", "owoce": "Owoce i warzywa",
    "nabiał": "Nabiał i jajka", "roślinne": "Nabiał i jajka",
    "sucha spiżarnia": "Suche produkty", "spiżarnia": "Suche produkty",
    "pieczywo": "Pieczywo", "mrożonki": "Mrożonki",
}

# Naturalne jednostki do listy zakupów: gramy -> sztuki/główki/pęczki (przybliżenie)
NATURALNE = {
    "cebula": (110, "szt."), "czosnek": (50, "główka", "główki", "główek"), "marchew": (90, "szt."),
    "papryka": (180, "szt."), "cukinia": (300, "szt."), "ogorek": (180, "szt."),
    "pomidory": (120, "szt."), "brokul": (450, "szt."), "kapusta_biala": (1500, "główka", "główki", "główek"),
    "buraki": (200, "szt."), "jablka": (180, "szt."), "banany": (130, "szt."),
    "kalafior": (800, "szt."), "por": (250, "szt."), "baklazan": (300, "szt."), "bataty": (300, "szt."),
    "dynia": (1200, "szt."),
}

# Napoje zero: słowa kluczowe + dodatkowo musi to być napój w ml i nie nabiał
_ZERO = re.compile(r"\b(zero|max|bez cukr\w*|zero cukru|0 ?kcal|light|lekki|0[,.]0 ?%|0 ?%)(?!\w)", re.I)
_NIE_NAPOJ = re.compile(r"mleko|jogurt|kefir|maślank|maslank|śmietan|smietan|majonez|sos|ketchup|syrop|olej", re.I)
_RODZAJ_NAPOJU = [
    ("sok_jablko", re.compile(r"(sok|nektar)\w*\s.*jabł|jabłk\w*\s.*(sok|nektar)", re.I)),
    ("sok", re.compile(r"\bsok|nektar|smoothie", re.I)),
    ("pomaranczowy", re.compile(r"fanta|mirinda|oranż|pomarańcz|orange", re.I)),
    ("cola", re.compile(r"cola|pepsi", re.I)),
    ("energetyk", re.compile(r"energ|tiger|monster|red ?bull|black", re.I)),
    ("herbata", re.compile(r"ice ?tea|herbat|lipton|nestea", re.I)),
    ("woda", re.compile(r"woda|wody", re.I)),
    ("piwo0", re.compile(r"piw|lager|radler", re.I)),
]


# Zachcianki: słodycze i przekąski z gazetek (do skarbonki)
_ZACHCIANKA = re.compile(r"czekolad|cukierk|krówk|baton|chips|chrup|ciastk|ciasto|wafl|wafel|lody|żelk|praliny|pierni|"
                         r"sernik|makowiec|tort\b|drażet|delicje|michałk|raffaello|merci|milka|wedel|kinder|"
                         r"paluszk|precl|orzeszk|popcorn|deser|pianki|lizak|bombonier|słodycz", re.I)


_NIE_ZACHCIANKA = re.compile(r"francusk|drożdż|surimi|krab|rybn|tortellini|pierog", re.I)


def _czysc_nazwe(n: str) -> str:
    """Resztki gramatury z OCR na końcu nazwy: „Ciasto, 3809” (380 g), „Mini serniki; szt”."""
    n = re.sub(r"\*+", "", n)   # przypisy z gazetki („zero cukru**”)
    return re.sub(r"[,;]?\s*(\d{2,4}\s*[gG9]|\d{2,4}9|szt\.?)\s*$", "", n).strip(" ,;")


def czy_napoj_zero(o: Oferta) -> bool:
    return o.jednostka == "ml" and bool(_ZERO.search(o.nazwa)) and not _NIE_NAPOJ.search(o.nazwa)


def rodzaj_napoju(nazwa: str) -> str:
    for r, rx in _RODZAJ_NAPOJU:
        if rx.search(nazwa):
            return r
    return "napoj"


def naturalna_ilosc(klucz: str, ilosc: float, jednostka: str) -> Optional[str]:
    """Np. 560 g cebuli -> '5 szt.'; None gdy brak przelicznika."""
    if jednostka != "g" or klucz not in NATURALNE:
        return None
    n = NATURALNE[klucz]
    szt = max(1, round(ilosc / n[0] + 0.25))
    if len(n) == 2:
        return f"{szt} {n[1]}"
    forma = n[1] if szt == 1 else (n[2] if 2 <= szt % 10 <= 4 and not 12 <= szt % 100 <= 14 else n[3])
    return f"{szt} {forma}"


# Składniki, które szybko się psują: dania z nimi apka stawia wcześniej w tygodniu
PSUJACE = {"kalafior", "por", "baklazan", "pomidory", "ogorek", "cukinia", "papryka", "pieczarki", "mozzarella", "twarog", "szpinak", "brokul",
           "jogurt", "feta", "tofu", "smietanka"}


def _zrodla(pl: Planer, klucz: str, n_promo: int = 3) -> list[dict]:
    """Do n_promo najtańszych promocji z każdego sklepu + cena bazowa („dowolny sklep”)."""
    zr = sorted(pl.zrodla[klucz], key=lambda z: z.cena_jedn)
    promo, ile = [], {}
    for z in zr:
        if z.promocja and ile.get(z.sklep, 0) < n_promo:
            promo.append(z); ile[z.sklep] = ile.get(z.sklep, 0) + 1
    wynik = []
    for z in promo + [z for z in zr if not z.promocja][:1]:
        wynik.append({
            "sklep": z.sklep if z.promocja else "dowolny sklep",
            "produkt": z.nazwa if z.promocja else pl.skladniki[klucz].nazwa,
            "opak": round(z.opak, 3), "cena": round(z.cena_opak, 2),
            "cena_reg": round(z.cena_regularna_opak, 2) if z.cena_regularna_opak else None,
            "waga": z.na_wage, "promo": z.promocja, "war": z.warunek, "min": z.min_opak,
        })
    return wynik


def gazetki(oferty: Iterable[Oferta]) -> dict[str, dict]:
    wynik: dict[str, dict] = {}
    for o in oferty:
        g = wynik.setdefault(o.sklep, {"od": None, "do": None, "ofert": 0})
        g["ofert"] += 1
        if o.wazna_od and (g["od"] is None or o.wazna_od.isoformat() < g["od"]):
            g["od"] = o.wazna_od.isoformat()
        if o.wazna_do and (g["do"] is None or o.wazna_do.isoformat() > g["do"]):
            g["do"] = o.wazna_do.isoformat()
    return wynik


def zbuduj(oferty: list[Oferta], budzet: float = 150, osoby: int = 2, data_startu: Optional[date] = None,
           sklepy: tuple[str, ...] = ("Netto", "Biedronka"),
           sklepy_domyslne: tuple[str, ...] = ("Biedronka",)) -> dict:
    """sklepy = z jakich sklepów zapisać oferty; sklepy_domyslne = włączone w apce na start."""
    ust = Ustawienia(budzet=budzet, osoby=osoby, dni=7, posilki=("zupa", "obiad"), sklepy=sklepy,
                     wegetarianskie=True, oszczednosc=0.0, data_startu=data_startu,
                     mam_w_domu=frozenset())  # w apce nic nie jest z góry „w domu”: użytkownik zaznacza sam
    pl = Planer(oferty, ust)
    zupy = sorted([p for p in pl.przepisy if "zupa" in p.posilki], key=lambda p: (-p.ocena, p.id))
    obiady = sorted([p for p in pl.przepisy if "obiad" in p.posilki and "zupa" not in p.posilki],
                    key=lambda p: (-p.ocena, p.id))

    dania = {}
    for p in zupy + obiady:
        dania[p.id] = {
            "nazwa": p.nazwa, "typ": "zupa" if p in zupy else "obiad", "ocena": p.ocena, "czas": p.czas_min,
            "bialko": p.bialko, "psujace": sorted(k for k in p.skladniki if k in PSUJACE),
            "skl": p.skladniki, "kroki": p.kroki, "img": f"img/dania/{p.id}.webp",
        }

    skladniki = {}
    for k in sorted({k for p in zupy + obiady for k in p.skladniki}):
        s = pl.skladniki[k]
        dom = k in ust.mam_w_domu
        skladniki[k] = {
            "nazwa": s.nazwa, "j": s.jednostka, "dom": dom,
            "grupa": KATEGORIA_NA_GRUPE.get(s.kategoria, "Suche produkty"),
            "naturalne": list(NATURALNE[k][:2]) if k in NATURALNE else None,
            "img": f"img/produkty/{k}.webp",
            "zr": _zrodla(pl, k) if pl.zrodla.get(k) else [],
        }

    dni = []
    for d in range(7):
        data = pl.start + timedelta(days=d)
        dni.append({"dzien": DNI_TYGODNIA[data.weekday()], "data": data.isoformat(), "weekend": data.weekday() >= 5})

    napoje = []
    for o in oferty:
        if o.sklep in sklepy and czy_napoj_zero(o):
            napoje.append({"id": re.sub(r"\W+", "_", f"{o.sklep}_{o.nazwa}_{o.ilosc:g}".lower()).strip("_"),
                           "sklep": o.sklep, "nazwa": _czysc_nazwe(o.nazwa), "cena": o.cena, "cena_reg": o.cena_regularna,
                           "ml": o.ilosc, "war": o.warunek, "rodzaj": rodzaj_napoju(o.nazwa),
                           "img": f"img/produkty/napoj_{rodzaj_napoju(o.nazwa)}.webp",
                           "od": o.wazna_od.isoformat() if o.wazna_od else None,
                           "do": o.wazna_do.isoformat() if o.wazna_do else None})
    napoje.sort(key=lambda n: n["cena"] / max(n["ml"], 1))

    zachcianki = []
    for o in oferty:
        if o.sklep in sklepy and _ZACHCIANKA.search(o.nazwa) and not _NIE_ZACHCIANKA.search(o.nazwa) and not o.na_wage:
            zachcianki.append({"id": re.sub(r"\W+", "_", f"{o.sklep}_{o.nazwa}_{o.ilosc:g}".lower()).strip("_"),
                               "sklep": o.sklep, "nazwa": _czysc_nazwe(o.nazwa), "cena": o.cena, "cena_reg": o.cena_regularna,
                               "ilosc": o.ilosc, "j": o.jednostka, "war": o.warunek,
                               "do": o.wazna_do.isoformat() if o.wazna_do else None})
    zachcianki.sort(key=lambda z: z["cena"])

    return {
        "wersja": 2, "wygenerowano": datetime.now().isoformat(timespec="minutes"),
        "start": pl.start.isoformat(), "osoby": osoby, "budzet": budzet,
        "sklepy": list(sklepy), "sklepy_domyslne": list(sklepy_domyslne),
        "gazetki": gazetki(o for o in oferty if o.sklep in sklepy),
        "grupy": GRUPY, "dni": dni, "dania": dania, "skladniki": skladniki, "napoje": napoje,
        "zachcianki": zachcianki,
    }


def eksportuj(oferty: list[Oferta], plik: Path, **kw) -> dict:
    dane = zbuduj(oferty, **kw)
    plik.parent.mkdir(parents=True, exist_ok=True)
    plik.write_text(json.dumps(dane, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return dane
