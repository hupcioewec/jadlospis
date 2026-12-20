"""Parser tekstu paragonu (np. e-paragon Biedronki po OCR).

Wiersz pozycji: "<nazwa> <kod PTU> <ilość> x <cena> <wartość>", np.
    "SoczewicaPloNa500g C 1.000 x 5,99 5,99"
Po nim może wystąpić "Rabat -1,00" (odejmowany od wartości pozycji).
Kaucja (PTU "brak", słowo "kaucja") i "zwrot opak" są pomijane.
Ten sam algorytm jest w web/js/paragon.js; trzymaj je w zgodzie.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Optional

WIERSZ = re.compile(r"^(.+?)\s+(\S+)\s+(\d+[.,]\d{3})\s*[xX×]\s*(\d+[,.\-]\d{2})\s+(-?\d+,\d{2})$")
RABAT = re.compile(r"^rabat\s+(-?\d+[,.]\d{2})", re.I)
SUMA = re.compile(r"suma\s+pln\s+(\d+[,.]\d{2})", re.I)
POMIN = re.compile(r"kaucj|zwrot\s+opak", re.I)

# Skróty z paragonów -> klucz składnika (dopasowanie po początku, bez spacji i wielkości liter)
SKROTY = {
    "soczewica": "soczewica", "fasola": "fasola", "passata": "pomidory_puszka", "pomidkrojone": "pomidory_puszka",
    "smiet18": "smietana", "śmiet18": "smietana", "smietana": "smietana", "mleczkokos": "mleko_kokosowe",
    "mlekokokos": "mleko_kokosowe", "ziemniaki": "ziemniaki", "mlekouht": "mleko", "mleko": "mleko",
    "cebula": "cebula", "marchew": "marchew", "czosnek": "czosnek", "pieczarki": "pieczarki", "jaja": "jajka",
    "maslo": "maslo", "masło": "maslo", "twarog": "twarog", "twaróg": "twarog", "makaron": "makaron",
    "ryz": "ryz", "ryż": "ryz", "maka": "maka", "mąka": "maka", "nap": "napoje", "cola": "napoje",
    "pepsi": "napoje", "kapkisz": "kapusta_kiszona", "ogkisz": "ogorki_kiszone", "ciecierzyca": "ciecierzyca",
    "tofu": "tofu", "buraki": "buraki", "mozzarella": "mozzarella", "kukurydza": "kukurydza",
    # zachcianki (słodycze, przekąski) – idą ze skarbonki, nie z budżetu jedzenia
    "czek": "zachcianki", "cuk": "zachcianki", "krowk": "zachcianki", "krówk": "zachcianki", "baton": "zachcianki", "chips": "zachcianki", "chrup": "zachcianki", "ciast": "zachcianki", "wafl": "zachcianki", "wafel": "zachcianki", "lody": "zachcianki", "lod": "zachcianki", "zelk": "zachcianki", "żelk": "zachcianki", "prali": "zachcianki", "cukierk": "zachcianki", "herbatn": "zachcianki", "paluszk": "zachcianki", "delic": "zachcianki", "pierni": "zachcianki", "sernik": "zachcianki", "drażet": "zachcianki", "draz": "zachcianki", "michał": "zachcianki", "michal": "zachcianki", "prince": "zachcianki", "snick": "zachcianki", "mars": "zachcianki", "twix": "zachcianki", "kinder": "zachcianki", "milka": "zachcianki", "wedel": "zachcianki", "lizak": "zachcianki", "orzesz": "zachcianki",
    "cukinia": "cukinia",
}


def _liczba(s: str) -> float:
    s = re.sub(r"(?<=\d)-(?=\d{2}$)", ".", s.strip())   # "5-99" (błąd OCR) -> 5.99, "-1,00" zostaje ujemne
    return float(s.replace(",", "."))


def dopasuj_skrot(nazwa: str, wlasne: Optional[dict] = None) -> Optional[str]:
    n = re.sub(r"[\s.]+", "", nazwa.lower())
    for slownik in (wlasne or {}, SKROTY):
        for skrot, klucz in sorted(slownik.items(), key=lambda x: -len(x[0])):
            if n.startswith(re.sub(r"[\s.]+", "", skrot.lower())):
                return klucz
    return None


@dataclass
class Pozycja:
    nazwa: str
    ilosc: float
    cena: float
    wartosc: float
    rabat: float = 0.0
    skladnik: Optional[str] = None

    @property
    def do_zaplaty(self) -> float:
        return round(self.wartosc - self.rabat, 2)


@dataclass
class Paragon:
    pozycje: list[Pozycja] = field(default_factory=list)
    suma_pln: Optional[float] = None

    @property
    def suma(self) -> float:
        return round(sum(p.do_zaplaty for p in self.pozycje), 2)

    @property
    def zgodna(self) -> bool:
        return self.suma_pln is not None and abs(self.suma - self.suma_pln) < 0.015


def parsuj(tekst: str, wlasne: Optional[dict] = None) -> Paragon:
    par = Paragon()
    for surowy in tekst.splitlines():
        linia = re.sub(r"\s+", " ", surowy).strip()
        if not linia:
            continue
        if m := SUMA.search(linia):
            par.suma_pln = _liczba(m.group(1))
            continue
        if (m := RABAT.match(linia)) and par.pozycje:
            par.pozycje[-1].rabat += abs(_liczba(m.group(1)))
            continue
        m = WIERSZ.match(linia)
        if not m:
            continue
        nazwa, ptu = m.group(1).strip(), m.group(2)
        if POMIN.search(nazwa) or ptu.lower() == "brak":
            continue
        par.pozycje.append(Pozycja(nazwa=nazwa, ilosc=_liczba(m.group(3)), cena=_liczba(m.group(4)),
                                   wartosc=_liczba(m.group(5)), skladnik=dopasuj_skrot(nazwa, wlasne)))
    return par
