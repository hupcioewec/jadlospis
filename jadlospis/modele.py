"""Wspólne struktury danych aplikacji."""
from __future__ import annotations

from dataclasses import dataclass, field, asdict
from datetime import date
from typing import Optional


@dataclass
class Oferta:
    """Jedna oferta promocyjna ze sklepu, sprowadzona do wspólnego formatu.

    ilosc/jednostka opisują jedno opakowanie: np. 500 g, 1000 ml, 10 szt.
    Gdy na_wage=True, cena dotyczy 1 kg (lub 1 l) i można kupić dowolną ilość.
    """

    sklep: str
    nazwa: str
    cena: float                      # cena za opakowanie (albo za kg, gdy na_wage)
    ilosc: float                     # wielkość opakowania w jednostce bazowej
    jednostka: str                   # "g", "ml" albo "szt"
    cena_regularna: Optional[float] = None
    na_wage: bool = False
    warunek: Optional[str] = None    # np. "z aplikacją", "przy zakupie 2 szt."
    wazna_od: Optional[date] = None
    wazna_do: Optional[date] = None
    opis: str = ""

    @property
    def cena_jednostkowa(self) -> float:
        """Cena za 1 g / 1 ml / 1 szt."""
        return self.cena / self.ilosc if self.ilosc else float("inf")

    def do_slownika(self) -> dict:
        d = asdict(self)
        d["wazna_od"] = self.wazna_od.isoformat() if self.wazna_od else None
        d["wazna_do"] = self.wazna_do.isoformat() if self.wazna_do else None
        return d

    @classmethod
    def ze_slownika(cls, d: dict) -> "Oferta":
        d = dict(d)
        for k in ("wazna_od", "wazna_do"):
            if d.get(k):
                d[k] = date.fromisoformat(d[k])
        return cls(**d)


@dataclass
class Skladnik:
    klucz: str
    nazwa: str
    jednostka: str                   # "g", "ml", "szt"
    cena_bazowa: float               # zł za kg / l / szt. (typowa cena poza promocją)
    opakowanie: float                # typowe opakowanie w jednostce bazowej
    kategoria: str
    slowa: list[str] = field(default_factory=list)
    wyklucz: list[str] = field(default_factory=list)
    na_wage: bool = False            # warzywa/owoce luzem, mięso z lady
    spizarnia: bool = False          # sól, olej itp. – liczone proporcjonalnie
    g_na_szt: Optional[float] = None # przelicznik gdy oferta w g, a składnik w szt.
    max_opakowanie: Optional[float] = None

    @property
    def cena_bazowa_jedn(self) -> float:
        """Cena bazowa za 1 g / 1 ml / 1 szt."""
        return self.cena_bazowa / 1000 if self.jednostka in ("g", "ml") else self.cena_bazowa


@dataclass
class Przepis:
    id: str
    nazwa: str
    posilki: list[str]               # "sniadanie", "obiad", "kolacja"
    ocena: float                     # 1–5, jak bardzo danie smakuje większości ludzi
    czas_min: int
    skladniki: dict[str, float]      # klucz składnika -> ilość na 1 porcję
    kroki: list[str]
    tagi: list[str] = field(default_factory=list)
    bialko: Optional[str] = None     # główne źródło białka, do urozmaicenia
