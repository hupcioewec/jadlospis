"""Dopasowanie ofert sklepowych do składników z przepisów."""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Iterable, Optional

from .jednostki import normalizuj
from .modele import Oferta, Skladnik

# Słowa, które zawsze dyskwalifikują ofertę jako składnik do gotowania.
WYKLUCZ_ZAWSZE = [
    "karma", "dla psa", "dla kota", "dla psow", "dla kotow", "snack dla", "przysmak",
    "chipsy", "chrupki", "baton", "cukierki", "zelki", "lody", "piwo", "wino", "wodka",
    "czekoladki", "praliny", "panettone", "pierniki",
]


def _pasuje_wzorzec(slowa_nazwy: list[str], wzorzec: str) -> bool:
    """Każde słowo wzorca musi być początkiem jakiegoś słowa w nazwie oferty."""
    return all(any(s.startswith(w) for s in slowa_nazwy) for w in wzorzec.split())


def _zawiera(tekst_norm: str, slowa_nazwy: list[str], fraza: str) -> bool:
    fraza = normalizuj(fraza)
    if " " in fraza:
        return fraza in tekst_norm
    return any(s.startswith(fraza) for s in slowa_nazwy)


def pasuje(oferta_nazwa: str, sk: Skladnik) -> bool:
    if not sk.slowa:
        return False
    norm = normalizuj(oferta_nazwa)
    slowa = norm.split()
    if any(_zawiera(norm, slowa, w) for w in WYKLUCZ_ZAWSZE + sk.wyklucz):
        return False
    return any(_pasuje_wzorzec(slowa, normalizuj(w)) for w in sk.slowa)


@dataclass
class ZrodloCeny:
    """Skąd można kupić dany składnik i w jakiej cenie."""

    skladnik: str
    sklep: str
    nazwa: str
    cena_opak: float          # cena za opakowanie (gdy na_wage: za 1000 jednostek)
    opak: float               # wielkość opakowania w jednostce składnika
    na_wage: bool
    promocja: bool
    cena_regularna_opak: Optional[float] = None
    warunek: Optional[str] = None
    min_opak: int = 1           # „przy zakupie 3” = trzeba kupić co najmniej 3 opakowania

    @property
    def cena_jedn(self) -> float:
        return self.cena_opak / self.opak

    def koszt(self, ilosc: float) -> tuple[float, float]:
        """(koszt, kupiona ilość) potrzebnej ilości składnika."""
        if ilosc <= 0:
            return 0.0, 0.0
        if self.na_wage:
            # luzem: kupujemy tyle, ile trzeba, ale minimum ~150 g
            kupione = max(ilosc, min(150.0, self.opak))
            return kupione * self.cena_jedn, kupione
        n = max(-(-ilosc // self.opak), self.min_opak)  # sufit, ale nie mniej niż wymaga promocja
        return n * self.cena_opak, n * self.opak


def _przelicz_ilosc(oferta: Oferta, sk: Skladnik) -> Optional[float]:
    """Wielkość opakowania oferty w jednostce składnika (albo None, gdy nie da się przeliczyć)."""
    if oferta.jednostka == sk.jednostka:
        return oferta.ilosc
    if {oferta.jednostka, sk.jednostka} == {"g", "ml"}:
        return oferta.ilosc  # gęstość ~1, wystarczy do kosztorysu
    if sk.jednostka == "szt" and oferta.jednostka in ("g", "ml") and sk.g_na_szt:
        return oferta.ilosc / sk.g_na_szt
    if sk.jednostka in ("g", "ml") and oferta.jednostka == "szt" and sk.g_na_szt:
        return oferta.ilosc * sk.g_na_szt
    return None


def _min_opak(warunek: Optional[str]) -> int:
    m = re.search(r"przy zakupie (\d+)", (warunek or "").lower())
    return int(m.group(1)) if m and int(m.group(1)) > 1 else 1


def zrodla_z_ofert(oferty: Iterable[Oferta], skladniki: dict[str, Skladnik],
                   z_aplikacja: bool = True) -> dict[str, list[ZrodloCeny]]:
    """Dla każdego składnika lista ofert, które do niego pasują."""
    wynik: dict[str, list[ZrodloCeny]] = {k: [] for k in skladniki}
    for o in oferty:
        if not z_aplikacja and o.warunek and ("plus" in o.warunek.lower() or "karta" in o.warunek.lower()
                                             or "aplikac" in o.warunek.lower()):
            continue
        for sk in skladniki.values():
            if sk.spizarnia and not sk.slowa:
                continue
            if not pasuje(o.nazwa, sk):
                continue
            opak = _przelicz_ilosc(o, sk)
            if not opak or opak <= 0:
                continue
            if sk.max_opakowanie and not o.na_wage and opak > sk.max_opakowanie:
                continue
            # cena „za kg” przy produkcie paczkowanym (mąka, twaróg) = opakowanie 1 kg, nie luz
            na_wage = o.na_wage and sk.na_wage
            cena_opak = o.cena
            if o.na_wage:
                # oferta "za 1 kg": przeliczamy na 1000 jednostek składnika
                cena_opak = o.cena * (1000.0 / opak) if opak else o.cena
                opak = 1000.0 if sk.jednostka in ("g", "ml") else opak
            zr = ZrodloCeny(
                skladnik=sk.klucz, sklep=o.sklep, nazwa=o.nazwa, cena_opak=cena_opak, opak=opak,
                na_wage=na_wage, promocja=True, warunek=o.warunek,
                cena_regularna_opak=o.cena_regularna, min_opak=_min_opak(o.warunek),
            )
            # odrzuć oczywiste pomyłki: ponad 3x drożej niż cena bazowa
            if zr.cena_jedn > 3 * sk.cena_bazowa_jedn:
                continue
            wynik[sk.klucz].append(zr)
    return wynik


def zrodlo_bazowe(sk: Skladnik) -> ZrodloCeny:
    """Cena „w dowolnym sklepie” poza promocją."""
    opak = sk.opakowanie
    return ZrodloCeny(
        skladnik=sk.klucz, sklep="dowolny sklep", nazwa=sk.nazwa,
        cena_opak=sk.cena_bazowa_jedn * opak, opak=opak, na_wage=sk.na_wage, promocja=False,
    )
