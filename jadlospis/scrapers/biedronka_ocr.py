"""Darmowy odczyt gazetek Biedronki lokalnym OCR (easyocr, na procesorze).

Gazetki Biedronki są tylko obrazkami. Ten moduł pobiera obrazy stron najnowszych
gazetek, czyta z nich tekst lokalnie (bez płatnego API) i składa oferty:
duża cena w kafelku -> nazwa produktu pod nią -> gramatura / cena za 100 g / „/kg”.

Wynik jest przybliżony (OCR myli stylizowane ceny), dlatego cena jest sprawdzana
z ceną jednostkową drukowaną małą czcionką („0,80 zł/100 g”) i oferty, których nie
da się uwiarygodnić, są pomijane. Obrazy i wyniki OCR są w pamięci podręcznej,
więc każda strona jest czytana raz (ok. 1 min na stronę na zwykłym laptopie).
"""
from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Optional

import requests

from ..jednostki import parsuj_gramature
from ..modele import Oferta

CACHE = Path.home() / ".cache" / "apka-jadlospis" / "biedronka_ocr"
NAGLOWKI = {"User-Agent": "apka-jadlospis/0.1"}

_czytnik = None


@dataclass
class Pole:
    """Jedno pole tekstu z OCR: prostokąt + tekst."""
    x0: float
    y0: float
    x1: float
    y1: float
    tekst: str
    pewnosc: float

    @property
    def h(self) -> float:
        return self.y1 - self.y0

    @property
    def xc(self) -> float:
        return (self.x0 + self.x1) / 2


# ---------- OCR + pamięć podręczna ----------

def _czytnik_ocr():
    global _czytnik
    if _czytnik is None:
        try:
            import easyocr
        except ImportError as e:  # pragma: no cover
            raise RuntimeError("Brak easyocr: pip install easyocr (darmowe OCR dla Biedronki)") from e
        _czytnik = easyocr.Reader(["pl"], gpu=False, verbose=False)
    return _czytnik


def ocr_strony(url_obrazu: str, sesja: Optional[requests.Session] = None) -> list[Pole]:
    """Pobiera obraz strony (raz) i zwraca pola tekstu (z pamięci podręcznej, jeśli są)."""
    CACHE.mkdir(parents=True, exist_ok=True)
    klucz = hashlib.sha1(url_obrazu.encode()).hexdigest()
    plik_ocr = CACHE / f"{klucz}.json"
    if plik_ocr.exists():
        return pola_z_json(json.loads(plik_ocr.read_text(encoding="utf-8")))
    plik_obrazu = CACHE / f"{klucz}.png"
    if not plik_obrazu.exists():
        s = sesja or requests.Session()
        r = s.get(url_obrazu, headers=NAGLOWKI, timeout=30)
        r.raise_for_status()
        plik_obrazu.write_bytes(r.content)
    wynik = _czytnik_ocr().readtext(str(plik_obrazu))
    surowe = [[[[float(x), float(y)] for x, y in bb], txt, float(c)] for bb, txt, c in wynik]
    plik_ocr.write_text(json.dumps(surowe, ensure_ascii=False), encoding="utf-8")
    return pola_z_json(surowe)


def pola_z_json(surowe: list) -> list[Pole]:
    pola = []
    for bb, txt, c in surowe:
        xs = [p[0] for p in bb]
        ys = [p[1] for p in bb]
        pola.append(Pole(min(xs), min(ys), max(xs), max(ys), txt.strip(), c))
    return pola


# ---------- rozpoznawanie ofert ----------

_CYFRY = str.maketrans({"O": "0", "o": "0", "D": "0", "l": "1", "I": "1", "|": "1", "S": "5", "B": "8", "Z": "2", "z": "2"})
_RE_CENA_MALA = re.compile(r"(?<!\d)(\d{1,3})[,.](\d{2})(?!\d)")
_RE_JEDNOSTKOWA = re.compile(
    r"(\d{1,3})[,.](\d{2})\s*z\S{0,2}\s*/+\s*(100\s*[g9]|1009|1oo\s*g|kg|szt|l\b|100\s*ml|1\s*l)", re.I)
_RE_GRAMATURA = re.compile(r"(\d+(?:[,.]\d+)?\s*(?:x\s*\d+(?:[,.]\d+)?\s*)?(?:kg|g|ml|l|szt)\b\.?)", re.I)
_SMIECI_NAZWY = re.compile(r"cena|przed obni|poza promoc|limit|grafika|oferta dost|taniej|gratis|"
                           r"z kart|z aplikacj|apk|moja biedronka|supercena|tylko z|mieszaj|dowolnie|"
                           r"z[łl1i]\s*/\s*(kg|szt|l)|/\s*kg|produkt polski|^produkt$|^polski$|nowo[sś][cć]|"
                           r"przed\s*obni|poza\s*promoc|^[lfiIJ1]?opak", re.I)
_UCIECIE_NAZWY = re.compile(r"\b(przed|poza|pozapromoc\w*|cena|limit|łączny|opak)\b.*$", re.I)


def cena_z_duzego_tekstu(tekst: str) -> Optional[float]:
    """'1499' -> 14.99, '7,99' -> 7.99, '299' -> 2.99. Za krótkie / dziwne -> None."""
    if re.search(r"\d\s+[9g]$", tekst.strip()):
        return None  # „500 9” = „500 g”, to gramatura, nie cena
    t = tekst.replace(" ", "").strip("'\"`*.:;")
    m = re.fullmatch(r"(\d{1,3})[,.](\d{2})", t)
    if m:
        return float(f"{m.group(1)}.{m.group(2)}")
    t = t.translate(_CYFRY)
    if re.fullmatch(r"\d{3,4}", t):
        return float(f"{t[:-2]}.{t[-2:]}")
    return None


def _jednostkowa(tekst: str) -> Optional[tuple[float, str]]:
    m = _RE_JEDNOSTKOWA.search(tekst.replace("z1", "zł").replace("zi", "zł"))
    if not m:
        return None
    wartosc = float(f"{m.group(1)}.{m.group(2)}")
    j = m.group(3).lower().replace(" ", "")
    if j in ("100g", "1009", "1oog", "1009"):
        return wartosc, "100g"
    if j == "100ml":
        return wartosc, "100ml"
    if j in ("l", "1l"):
        return wartosc, "l"
    return wartosc, j  # kg / szt


def _w_kafelku(cena: Pole, p: Pole, w_dol: float = 150, w_prawo: float = 250, w_lewo: float = 60) -> bool:
    return (cena.y0 - 5 <= p.y0 <= cena.y1 + w_dol) and (cena.x0 - w_lewo <= p.x0 <= cena.x0 + w_prawo)


def _cena_czesciowa(tekst: str) -> bool:
    """Same grosze ('99', "'99") – OCR zgubił złotówki dużej ceny."""
    return bool(re.fullmatch(r"\d{2}", tekst.replace(" ", "").strip("'\"`*.:;").translate(_CYFRY)))


_NIE_CENA = re.compile(r"taniej|gratis|voucher|zwrot|drugi|limit|(^|\s)-?\d{1,3}\s*%(\s|$)", re.I)


def _ponow_cene(obraz, c: Pole) -> Optional[float]:
    """Drugi odczyt samej dużej ceny: wycinek powiększony 2×, tylko cyfry. Grosze bywają małe u góry („1⁹⁹”)."""
    try:
        from PIL import Image
        import numpy as np
        im = Image.open(obraz).convert("RGB")
        x0, y0 = max(0, int(c.x0) - 110), max(0, int(c.y0) - 12)
        x1, y1 = min(im.width, int(c.x1) + 12), min(im.height, int(c.y1) + 12)
        wyc = im.crop((x0, y0, x1, y1))
        wyc = wyc.resize((wyc.width * 2, wyc.height * 2), Image.LANCZOS)
        wynik = _czytnik_ocr().readtext(np.array(wyc), allowlist="0123456789", detail=1)
    except Exception:  # pragma: no cover - brak obrazu / OCR
        return None
    wynik = [w for w in wynik if w[2] >= 0.5 and (w[0][2][1] - w[0][0][1]) >= 0.35 * 2 * c.h]
    if not wynik:
        return None
    # duże cyfry złotych + grosze; grosze to ostatnie 2 cyfry
    cyfry = "".join(w[1] for w in sorted(wynik, key=lambda w: w[0][0][0]))
    return float(f"{cyfry[:-2]}.{cyfry[-2:]}") if re.fullmatch(r"\d{3,4}", cyfry) and not cyfry.startswith("0" * 2) else None


def oferty_ze_strony(pola: list[Pole], dzis: Optional[date] = None, obraz=None) -> list[Oferta]:
    """Składa oferty z pól OCR jednej strony gazetki."""
    kandydaci = [p for p in pola if p.h >= 28
                 and (cena_z_duzego_tekstu(p.tekst) is not None or _cena_czesciowa(p.tekst))]
    oferty: list[Oferta] = []
    for c in kandydaci:
        # „60%”, „2+1 GRATIS”, „ZWROT 100%” itp. to nie ceny
        obok = " ".join(p.tekst for p in pola if p is not c and abs(p.y0 - c.y1) <= 60
                        and abs(p.x0 - c.x0) <= 80)
        # „-40%” obok ceny to rabat, ale „Mleko 3,2%” to nazwa – stąd % tylko jako osobna liczba
        if _NIE_CENA.search(obok) or "%" in c.tekst or _NIE_CENA.search(c.tekst):
            continue
        cena = cena_z_duzego_tekstu(c.tekst)
        if cena is None and obraz:
            cena = _ponow_cene(obraz, c)

        # nazwa: linie zwykłego tekstu tuż pod ceną, od lewej krawędzi kafelka
        # przy samych groszach („99”) OCR zgubił złotówki, więc lewa krawędź kafelka jest dalej w lewo
        lewo = 140 if cena is None else 60
        linie = [p for p in pola if p is not c and 10 <= p.h <= 46 and p.pewnosc >= 0.45
                 and c.y1 - 5 <= p.y0 <= c.y1 + 120 and c.x0 - lewo <= p.x0 <= c.x0 + 60]
        linie.sort(key=lambda p: (round(p.y0 / 9), p.x0))
        czesci: list[str] = []
        ostatnie_y = None
        for p in linie:
            smiec = _SMIECI_NAZWY.search(p.tekst) or _jednostkowa(p.tekst) or _RE_CENA_MALA.search(p.tekst)
            if smiec:
                if czesci:
                    break
                continue
            if ostatnie_y is not None and p.y0 - ostatnie_y > 30:
                break
            if sum(ch.isalpha() for ch in p.tekst) < 2 and not _RE_GRAMATURA.search(p.tekst):
                continue
            czesci.append(p.tekst)
            ostatnie_y = p.y0
            if len(czesci) >= 7:
                break
        if not czesci:
            # inny układ: nazwa po prawej stronie ceny, na jej wysokości lub trochę wyżej
            prawe = sorted((p for p in pola if p is not c and 14 <= p.h <= 34 and p.pewnosc >= 0.6
                            and c.x1 + 20 <= p.x0 <= c.x1 + 220 and c.y0 - 90 <= p.y0 <= c.y1
                            and not _SMIECI_NAZWY.search(p.tekst) and not _RE_CENA_MALA.search(p.tekst)
                            and sum(ch.isalpha() for ch in p.tekst) >= 3),
                           key=lambda p: (round(p.y0 / 9), p.x0))
            czesci = [p.tekst for p in prawe[:3]]
        if not czesci:
            continue
        nazwa = " ".join(czesci)
        gram_txt = None
        m = _RE_GRAMATURA.search(nazwa)
        if m:
            gram_txt = m.group(1)
            nazwa = nazwa[:m.start()].strip(" ,;")
        nazwa = _UCIECIE_NAZWY.sub("", re.sub(r"\s+", " ", nazwa)).strip(" ,;:")
        if sum(ch.isalpha() for ch in nazwa) < 4:
            continue

        kafelek = [p for p in pola if _w_kafelku(c, p, w_lewo=lewo)]
        tekst_kafelka = " ".join(p.tekst for p in kafelek)
        jedn = next((j for j in (_jednostkowa(p.tekst) for p in kafelek) if j), None)
        prawo = " ".join(p.tekst for p in pola if c.x1 - 10 <= p.x0 <= c.x1 + 60 and c.y0 <= p.y0 <= c.y1 + 10)
        za_kg = bool(re.search(r"/\s*kg|na wag", prawo + " " + " ".join(czesci), re.I))
        if not gram_txt:
            mg = re.search(r"opak\W{0,3}\s*" + _RE_GRAMATURA.pattern, tekst_kafelka, re.I)
            gram_txt = mg.group(1) if mg else None
        gram = parsuj_gramature(gram_txt) if gram_txt else None
        if gram and gram[0] <= 0:
            gram = None  # „0 g” z OCR
        if cena is not None and cena <= 0:
            cena = None
        u100 = jedn[0] if jedn and jedn[1] == "100g" and jedn[0] > 0 else None

        if u100:
            if gram and gram[1] == "g" and not za_kg:
                ilosc, jednostka = gram
                oczek = u100 * ilosc / 100
                if cena is None or not 0.85 <= cena / oczek <= 1.15:
                    cena = round(oczek, 2)
            elif cena is None and not za_kg and not re.search(r"na\s*wag|\d\s*kg\s*na\s*kar", tekst_kafelka, re.I):
                continue
            elif za_kg or cena is None or 0.85 <= cena / (10 * u100) <= 1.15:
                # duża cena zgodna z ceną za 100 g jest dokładniejsza (0,10 zł/100 g ≠ 0,99 zł/kg)
                zgodna = cena is not None and 0.85 <= cena / (10 * u100) <= 1.15
                ilosc, jednostka, za_kg, cena = 1000.0, "g", True, cena if zgodna else round(10 * u100, 2)
            else:
                g = round(cena / u100 * 100 / 10) * 10
                if 30 <= g <= 5000:
                    ilosc, jednostka = float(g), "g"
                else:  # duża cena źle odczytana – zostaje cena za kg z ceny jednostkowej
                    ilosc, jednostka, za_kg, cena = 1000.0, "g", True, round(10 * u100, 2)
        elif jedn and jedn[1] == "kg" and jedn[0] > 0:
            if gram and gram[1] == "g" and not za_kg:
                ilosc, jednostka = gram
                oczek = jedn[0] * ilosc / 1000
                if cena is None or not 0.85 <= cena / oczek <= 1.15:
                    cena = round(oczek, 2)
            elif cena is None and not za_kg and not re.search(r"na\s*wag|\d\s*kg\s*na\s*kar", tekst_kafelka, re.I):
                continue  # nie wiadomo, czy to cena za sztukę opakowania, czy na wagę – pomijamy
            elif za_kg or cena is None or 0.85 <= cena / jedn[0] <= 1.15:
                zgodna = cena is not None and 0.85 <= cena / jedn[0] <= 1.15
                ilosc, jednostka, za_kg, cena = 1000.0, "g", True, cena if zgodna else jedn[0]
            else:
                g = round(cena / jedn[0] * 1000 / 10) * 10
                if 30 <= g <= 5000:
                    ilosc, jednostka = float(g), "g"
                else:
                    ilosc, jednostka, za_kg, cena = 1000.0, "g", True, jedn[0]
        elif cena is None:
            continue
        elif za_kg:
            ilosc, jednostka = 1000.0, "g"
        elif gram:
            ilosc, jednostka = gram
        elif jedn and jedn[1] == "szt" and jedn[0] > 0 and 1 <= round(cena / jedn[0]) <= 60:
            ilosc, jednostka = float(round(cena / jedn[0])), "szt"
        else:
            continue  # bez gramatury nie umiemy porównać ceny – pomijamy

        if za_kg and cena > 150:
            continue  # ponad 150 zł/kg to prawie na pewno źle odczytana cena

        # cena promocyjna nie może być wyższa niż „cena za 1 szt. poza promocją” – wtedy OCR źle przeczytał
        if re.search(r"za\s*[1Il]\s*szt", tekst_kafelka, re.I):
            male = [float(f"{m.group(1)}.{m.group(2)}") for p in kafelek if p.y0 > c.y1
                    for m in [_RE_CENA_MALA.fullmatch(p.tekst.strip())] if m]
            if male and not za_kg and cena > max(male):
                druga = _ponow_cene(obraz, c) if obraz else None
                if druga and druga < max(male) and (not gram or druga != cena):
                    cena = druga
                else:
                    continue

        regularna = None
        for p in kafelek:
            if p.h < 22 and p.y0 > c.y1:
                mm = _RE_CENA_MALA.fullmatch(p.tekst.strip())
                if mm:
                    v = float(f"{mm.group(1)}.{mm.group(2)}")
                    if cena < v < cena * 4:
                        regularna = v
                        break

        warunek = None
        nad = " ".join(p.tekst for p in pola if c.y0 - 130 <= p.y0 <= c.y1
                       and c.x0 - 60 <= p.x0 <= c.x0 + 200).lower()
        if re.search(r"z kart|z aplikacj|apk|moja", nad):
            warunek = "z kartą lub aplikacją Moja Biedronka"
        mz = re.search(r"przy\s*zakupie\s*\d+", (nad + " " + tekst_kafelka).lower())
        if mz:
            zak = re.sub(r"\s+", " ", re.sub(r"przy\s*zakupie", "przy zakupie ", mz.group(0)))
            warunek = zak if not warunek else f"{warunek}, {zak}"

        oferty.append(Oferta(sklep="Biedronka", nazwa=nazwa, cena=round(cena, 2), ilosc=ilosc,
                             jednostka=jednostka, cena_regularna=regularna, na_wage=za_kg,
                             warunek=warunek, wazna_od=dzis or date.today(), opis="odczyt OCR"))
    return oferty


def pobierz(sesja: Optional[requests.Session] = None, max_stron: int = 250) -> list[Oferta]:
    from .biedronka import lista_gazetek, obrazy_gazetki

    s = sesja or requests.Session()
    oferty: list[Oferta] = []
    strony = 0
    for _tytul, url in lista_gazetek(s):
        for obraz in obrazy_gazetki(s, url):
            if strony >= max_stron:
                return oferty
            strony += 1
            pola = ocr_strony(obraz, s)
            plik = CACHE / f"{hashlib.sha1(obraz.encode()).hexdigest()}.png"
            oferty.extend(oferty_ze_strony(pola, obraz=plik if plik.exists() else None))
    return oferty
