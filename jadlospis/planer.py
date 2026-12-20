"""Układanie tygodniowego jadłospisu pod budżet, z wykorzystaniem promocji.

Model:
  * każdy posiłek w tygodniu (dzień × rodzaj posiłku) to "slot", do którego wybieramy przepis,
  * koszt planu to koszt LISTY ZAKUPÓW: ilości z wszystkich przepisów są sumowane i zaokrąglane
    w górę do pełnych opakowań, więc plan, który zużywa całe opakowania w kilku daniach,
    jest naturalnie tańszy,
  * dla każdego składnika wybieramy najtańsze źródło: ofertę promocyjną albo cenę zwykłą,
  * funkcja celu = smak (oceny dań) − waga_oszczędności × koszt na osobę − kary
    (przekroczenie budżetu, powtarzanie dań, to samo mięso dzień po dniu),
  * optymalizujemy wyżarzaniem symulowanym (simulated annealing) z kilku startów.
"""
from __future__ import annotations

import math
import random
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Iterable, Optional, Sequence

from .dane import wczytaj_przepisy, wczytaj_skladniki
from .dopasowanie import ZrodloCeny, zrodla_z_ofert, zrodlo_bazowe
from .modele import Oferta, Przepis, Skladnik

KATEGORIE_MIESNE = ("mięso", "wędliny", "ryby")
BIALKO_MIESNE = {"kurczak", "wieprzowina", "wołowina", "ryba"}
DNI_TYGODNIA = ["Poniedziałek", "Wtorek", "Środa", "Czwartek", "Piątek", "Sobota", "Niedziela"]
NAZWY_POSILKOW = {"sniadanie": "Śniadanie", "zupa": "Zupa", "obiad": "Obiad", "kolacja": "Kolacja"}


@dataclass
class Ustawienia:
    budzet: float = 300.0
    osoby: int = 2
    dni: int = 7
    posilki: tuple[str, ...] = ("sniadanie", "obiad", "kolacja")
    sklepy: tuple[str, ...] = ("Netto", "Biedronka")
    z_aplikacja: bool = True            # czy liczyć ceny z aplikacji Moja Biedronka
    oszczednosc: float = 0.5            # 0 = liczy się tylko smak, 1 = jak najtaniej
    mam_w_domu: frozenset[str] = frozenset({"olej", "cukier", "przyprawy"})
    bez_skladnikow: frozenset[str] = frozenset()   # np. {"ryba_biala", "losos"} dla niejedzących ryb
    wegetarianskie: bool = False        # bez mięsa, wędlin i ryb
    data_startu: Optional[date] = None
    ziarno: int = 0
    iteracje: int = 15000
    starty: int = 4


@dataclass
class PozycjaZakupow:
    skladnik: str
    nazwa: str
    kategoria: str
    potrzeba: float
    jednostka: str
    kupic: float
    opakowania: Optional[int]
    sklep: str
    produkt: str
    koszt: float
    koszt_bez_promocji: float
    promocja: bool
    warunek: Optional[str]
    z_domu: bool = False


@dataclass
class Wynik:
    ustawienia: Ustawienia
    dni: list[tuple[str, dict[str, Przepis]]]
    zakupy: list[PozycjaZakupow]
    koszt: float
    koszt_bez_promocji: float
    srednia_ocena: float
    uwagi: list[str] = field(default_factory=list)

    @property
    def miesci_sie(self) -> bool:
        return self.koszt <= self.ustawienia.budzet + 1e-6

    @property
    def oszczednosc(self) -> float:
        return self.koszt_bez_promocji - self.koszt

    @property
    def koszt_osoba_dzien(self) -> float:
        return self.koszt / max(1, self.ustawienia.osoby * self.ustawienia.dni)


def _oferta_aktualna(o: Oferta, start: date) -> bool:
    """Zakupy robimy w ciągu pierwszych 3 dni planu – oferta musi wtedy obowiązywać."""
    okno_do = start + timedelta(days=2)
    if o.wazna_do and o.wazna_do < start:
        return False
    if o.wazna_od and o.wazna_od > okno_do:
        return False
    return True


class Planer:
    def __init__(self, oferty: Iterable[Oferta], ust: Ustawienia,
                 przepisy: Optional[Sequence[Przepis]] = None,
                 skladniki: Optional[dict[str, Skladnik]] = None):
        self.ust = ust
        self.skladniki = skladniki or wczytaj_skladniki()
        self.start = ust.data_startu or date.today()
        przepisy = list(przepisy or wczytaj_przepisy())
        self.przepisy = [p for p in przepisy if not (set(p.skladniki) & ust.bez_skladnikow)]
        if ust.wegetarianskie:
            miesne = {k for k, s in self.skladniki.items() if s.kategoria in KATEGORIE_MIESNE}
            self.przepisy = [p for p in self.przepisy
                             if not (set(p.skladniki) & miesne) and p.bialko not in BIALKO_MIESNE]

        oferty = [o for o in oferty if o.sklep in ust.sklepy and _oferta_aktualna(o, self.start)]
        self.zrodla: dict[str, list[ZrodloCeny]] = zrodla_z_ofert(oferty, self.skladniki, ust.z_aplikacja)
        for k, sk in self.skladniki.items():
            self.zrodla[k].append(zrodlo_bazowe(sk))

        self.sloty: list[tuple[int, str]] = [(d, m) for d in range(ust.dni) for m in ust.posilki]
        self.kandydaci: dict[str, list[int]] = {
            m: [i for i, p in enumerate(self.przepisy) if m in p.posilki] for m in ust.posilki
        }
        for m, lst in self.kandydaci.items():
            if not lst:
                raise ValueError(f"Brak przepisów dla posiłku: {m}")
        self._cache_kosztu: dict[tuple[str, float], tuple[float, ZrodloCeny, float]] = {}
        # waga kosztu: ile punktów smaku "wart" jest 1 zł na osobę
        o = min(1.0, max(0.0, ust.oszczednosc))
        self.alfa = 0.02 + 0.5 * o * o

    # ---------- koszt ----------
    def koszt_skladnika(self, klucz: str, ilosc: float) -> tuple[float, Optional[ZrodloCeny], float]:
        """(koszt, wybrane źródło, kupiona ilość) dla łącznej ilości składnika."""
        if ilosc <= 1e-9:
            return 0.0, None, 0.0
        sk = self.skladniki[klucz]
        if klucz in self.ust.mam_w_domu:
            return 0.0, None, 0.0
        if sk.spizarnia:
            return ilosc * sk.cena_bazowa_jedn, None, ilosc
        q = round(ilosc, 3)
        hit = self._cache_kosztu.get((klucz, q))
        if hit:
            return hit
        najlepszy: Optional[tuple[float, ZrodloCeny, float]] = None
        for zr in self.zrodla[klucz]:
            k, kupione = zr.koszt(q)
            if najlepszy is None or k < najlepszy[0] - 1e-9:
                najlepszy = (k, zr, kupione)
        assert najlepszy is not None
        self._cache_kosztu[(klucz, q)] = najlepszy
        return najlepszy

    def koszt_dania_osobno(self, przepis: Przepis, porcje: float = 1.0) -> dict[str, tuple[float, str, float]]:
        """Zakupy, gdyby robić tylko to jedno danie: całe opakowania, warzywa na wagę min. 500 g.

        Zwraca {klucz składnika: (koszt, nazwa produktu/sklep, kupiona ilość)}; suma = cena dania.
        """
        wynik = {}
        for k, v in przepis.skladniki.items():
            q = v * self.ust.osoby * porcje
            sk = self.skladniki[k]
            if k in self.ust.mam_w_domu:
                wynik[k] = (0.0, "masz w domu", q)
                continue
            if sk.spizarnia:
                wynik[k] = (q * sk.cena_bazowa_jedn, "spiżarnia", q)
                continue
            najl = None
            for zr in self.zrodla[k]:
                c, kup = zr.koszt(max(q, 500.0) if zr.na_wage and sk.jednostka == "g" else q)
                if najl is None or c < najl[0] - 1e-9:
                    najl = (round(c, 2), f"{zr.sklep}: {zr.nazwa}", kup)
            wynik[k] = najl
        return wynik

    def _potrzeby(self, przypisanie: Sequence[int]) -> dict[str, float]:
        potrz: dict[str, float] = defaultdict(float)
        for idx in przypisanie:
            for k, v in self.przepisy[idx].skladniki.items():
                potrz[k] += v * self.ust.osoby
        return potrz

    # ---------- ocena planu ----------
    def _kary(self, przypisanie: Sequence[int]) -> float:
        kara = 0.0
        po_posilku: dict[str, list[int]] = defaultdict(list)
        for (d, m), idx in zip(self.sloty, przypisanie):
            po_posilku[m].append(idx)
        # to samo danie kilka razy w tygodniu (liczone łącznie dla wszystkich posiłków)
        for idx, n in Counter(przypisanie).items():
            if n > 1:
                waga = 3.0 if "obiad" in self.przepisy[idx].posilki else 1.2
                kara += waga * (n - 1) ** 1.5
        for m, lista in po_posilku.items():
            for a, b in zip(lista, lista[1:]):
                if a == b:
                    kara += 1.5
                elif m == "obiad" and self.przepisy[a].bialko == self.przepisy[b].bialko:
                    kara += 0.7
        # obiad powinien być sycący: najwyżej 2 obiady w tygodniu bez mięsa/ryby
        obiady = po_posilku.get("obiad", [])
        bezmiesne = sum(1 for i in obiady if self.przepisy[i].bialko in ("nabiał", "jajka", "strączki"))
        limit = max(2, round(len(obiady) * 2 / 7))
        if bezmiesne > limit and not self.ust.wegetarianskie:
            kara += 1.5 * (bezmiesne - limit)
        # to samo danie dwa razy jednego dnia
        dzien: dict[int, list[int]] = defaultdict(list)
        for (d, _), idx in zip(self.sloty, przypisanie):
            dzien[d].append(idx)
        for lista in dzien.values():
            kara += 3.0 * (len(lista) - len(set(lista)))
        return kara

    def _smak(self, przypisanie: Sequence[int]) -> float:
        return sum(self.przepisy[i].ocena for i in przypisanie)

    def _cel(self, smak: float, koszt: float, kary: float) -> float:
        nadwyzka = max(0.0, koszt - self.ust.budzet)
        kara_budzet = (10.0 + 2.0 * nadwyzka) if nadwyzka > 0 else 0.0
        return smak - self.alfa * koszt / self.ust.osoby - kary - kara_budzet

    # ---------- optymalizacja ----------
    def _losowy_start(self, rng: random.Random) -> list[int]:
        return [rng.choice(self.kandydaci[m]) for _, m in self.sloty]

    def _wyzarzanie(self, rng: random.Random) -> tuple[float, list[int]]:
        przyp = self._losowy_start(rng)
        potrz = self._potrzeby(przyp)
        koszty = {k: self.koszt_skladnika(k, v)[0] for k, v in potrz.items()}
        koszt = sum(koszty.values())
        smak = self._smak(przyp)
        kary = self._kary(przyp)
        cel = self._cel(smak, koszt, kary)
        najlepszy = (cel, list(przyp))

        T0, T1 = 3.0, 0.02
        n = self.ust.iteracje
        for it in range(n):
            T = T0 * (T1 / T0) ** (it / n)
            s = rng.randrange(len(self.sloty))
            stary = przyp[s]
            nowy = rng.choice(self.kandydaci[self.sloty[s][1]])
            if nowy == stary:
                continue
            zmienione = set(self.przepisy[stary].skladniki) | set(self.przepisy[nowy].skladniki)
            stare_koszty = {k: koszty.get(k, 0.0) for k in zmienione}
            for k, v in self.przepisy[stary].skladniki.items():
                potrz[k] -= v * self.ust.osoby
            for k, v in self.przepisy[nowy].skladniki.items():
                potrz[k] += v * self.ust.osoby
            nowy_koszt = koszt
            for k in zmienione:
                koszty[k] = self.koszt_skladnika(k, max(0.0, potrz[k]))[0]
                nowy_koszt += koszty[k] - stare_koszty[k]
            przyp[s] = nowy
            nowy_smak = smak - self.przepisy[stary].ocena + self.przepisy[nowy].ocena
            nowe_kary = self._kary(przyp)
            nowy_cel = self._cel(nowy_smak, nowy_koszt, nowe_kary)
            if nowy_cel >= cel or rng.random() < math.exp((nowy_cel - cel) / T):
                cel, koszt, smak, kary = nowy_cel, nowy_koszt, nowy_smak, nowe_kary
                if cel > najlepszy[0]:
                    najlepszy = (cel, list(przyp))
            else:  # cofnij ruch
                przyp[s] = stary
                for k, v in self.przepisy[nowy].skladniki.items():
                    potrz[k] -= v * self.ust.osoby
                for k, v in self.przepisy[stary].skladniki.items():
                    potrz[k] += v * self.ust.osoby
                koszty.update(stare_koszty)
        return najlepszy

    def ukladaj(self) -> Wynik:
        rng = random.Random(self.ust.ziarno)
        najlepszy = max((self._wyzarzanie(rng) for _ in range(self.ust.starty)), key=lambda x: x[0])
        return self._zbuduj_wynik(najlepszy[1])

    # ---------- wynik ----------
    def _zbuduj_wynik(self, przyp: list[int]) -> Wynik:
        dni: list[tuple[str, dict[str, Przepis]]] = []
        for d in range(self.ust.dni):
            dzien = self.start + timedelta(days=d)
            etykieta = f"{DNI_TYGODNIA[dzien.weekday()]} {dzien.strftime('%d.%m')}"
            dni.append((etykieta, {}))
        for (d, m), idx in zip(self.sloty, przyp):
            dni[d][1][m] = self.przepisy[idx]

        zakupy: list[PozycjaZakupow] = []
        for k, ilosc in sorted(self._potrzeby(przyp).items()):
            if ilosc <= 1e-9:
                continue
            sk = self.skladniki[k]
            koszt, zr, kupione = self.koszt_skladnika(k, ilosc)
            bazowy = (0.0 if k in self.ust.mam_w_domu
                      else ilosc * sk.cena_bazowa_jedn if sk.spizarnia
                      else zrodlo_bazowe(sk).koszt(ilosc)[0])
            z_domu = k in self.ust.mam_w_domu
            zakupy.append(PozycjaZakupow(
                skladnik=k, nazwa=sk.nazwa, kategoria=sk.kategoria, potrzeba=ilosc, jednostka=sk.jednostka,
                kupic=kupione, opakowania=(int(round(kupione / zr.opak)) if zr and not zr.na_wage else None),
                sklep=("masz w domu" if z_domu else zr.sklep if zr else "spiżarnia"),
                produkt=(zr.nazwa if zr else sk.nazwa), koszt=round(koszt, 2),
                koszt_bez_promocji=round(max(bazowy, koszt), 2),
                promocja=bool(zr and zr.promocja), warunek=(zr.warunek if zr else None), z_domu=z_domu,
            ))
        koszt = round(sum(z.koszt for z in zakupy), 2)
        bez = round(sum(z.koszt_bez_promocji for z in zakupy), 2)
        uwagi = []
        if koszt > self.ust.budzet:
            uwagi.append(f"Nie udało się zmieścić w budżecie {self.ust.budzet:.0f} zł – najtańszy dobry plan "
                         f"kosztuje {koszt:.2f} zł. Zwiększ budżet albo zmniejsz liczbę posiłków.")
        if self.ust.mam_w_domu:
            nazwy = ", ".join(self.skladniki[k].nazwa for k in sorted(self.ust.mam_w_domu) if k in self.skladniki)
            uwagi.append(f"Zakładam, że masz w domu: {nazwy}.")
        srednia = sum(self.przepisy[i].ocena for i in przyp) / len(przyp)
        return Wynik(self.ust, dni, zakupy, koszt, bez, round(srednia, 2), uwagi)


def uloz_jadlospis(oferty: Iterable[Oferta], **kwargs) -> Wynik:
    return Planer(list(oferty), Ustawienia(**kwargs)).ukladaj()
