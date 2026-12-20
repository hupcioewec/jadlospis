"""Wiersz poleceń:

    python -m jadlospis pobierz                 # pobiera promocje i zapisuje do pamięci podręcznej
    python -m jadlospis uloz --budzet 250 --osoby 2
    python -m jadlospis eksport                 # dane tygodnia dla apki mobilnej (web/dane/tydzien.json)
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from .planer import NAZWY_POSILKOW, Planer, Ustawienia
from .scrapers import pobierz_wszystko, wczytaj, zapisz

PLIK_PROMOCJI = Path.home() / ".cache" / "apka-jadlospis" / "promocje.json"
PRZYKLAD = Path(__file__).parent / "dane" / "przykladowe_promocje.json"


def wczytaj_promocje() -> tuple[list, str]:
    if PLIK_PROMOCJI.exists():
        return wczytaj(PLIK_PROMOCJI), str(PLIK_PROMOCJI)
    return wczytaj(PRZYKLAD), "przykładowe promocje z 18.12.2026 (uruchom 'pobierz', żeby mieć aktualne)"


def drukuj_wynik(w) -> None:
    u = w.ustawienia
    print(f"\nJadłospis dla {u.osoby} os. na {u.dni} dni, budżet {u.budzet:.0f} zł\n")
    for dzien, posilki in w.dni:
        print(dzien)
        for m, p in posilki.items():
            print(f"  {NAZWY_POSILKOW[m]:10} {p.nazwa}  ({p.czas_min} min)")
    print("\nLista zakupów:")
    for sklep in sorted({z.sklep for z in w.zakupy}):
        pozycje = [z for z in w.zakupy if z.sklep == sklep]
        print(f"\n[{sklep}]  {sum(z.koszt for z in pozycje):.2f} zł")
        for z in pozycje:
            if z.z_domu:
                print(f"  - {z.nazwa}: {z.potrzeba:.0f} {z.jednostka} (z domu)")
                continue
            ile = f"{z.opakowania} opak." if z.opakowania else f"{z.kupic:.0f} {z.jednostka}"
            extra = f" | {z.warunek}" if z.warunek else ""
            print(f"  - {z.produkt}: {ile} → {z.koszt:.2f} zł{' (promocja)' if z.promocja else ''}{extra}")
    print(f"\nRazem: {w.koszt:.2f} zł (bez promocji {w.koszt_bez_promocji:.2f} zł, "
          f"oszczędzasz {w.oszczednosc:.2f} zł). {w.koszt_osoba_dzien:.2f} zł na osobę dziennie.")
    for uw in w.uwagi:
        print("Uwaga:", uw)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="jadlospis")
    sub = ap.add_subparsers(dest="cmd", required=True)
    pb = sub.add_parser("pobierz", help="pobierz aktualne promocje")
    pb.add_argument("--sklepy", nargs="+", default=["Netto", "Biedronka"])
    ul = sub.add_parser("uloz", help="ułóż jadłospis")
    ul.add_argument("--budzet", type=float, default=250)
    ul.add_argument("--osoby", type=int, default=2)
    ul.add_argument("--dni", type=int, default=7)
    ul.add_argument("--posilki", nargs="+", default=["sniadanie", "obiad", "kolacja"])
    ul.add_argument("--sklepy", nargs="+", default=["Netto", "Biedronka"])
    ul.add_argument("--oszczednosc", type=float, default=0.5, help="0 = smak, 1 = jak najtaniej")
    ul.add_argument("--bez-aplikacji", action="store_true", help="nie licz cen z aplikacji Moja Biedronka")
    ul.add_argument("--ziarno", type=int, default=0, help="zmień, żeby dostać inny wariant")
    ul.add_argument("--wege", "--bez-miesa", dest="wege", action="store_true", help="dania bez mięsa, wędlin i ryb")
    ek = sub.add_parser("eksport", help="zapisz dane tygodnia dla apki mobilnej")
    ek.add_argument("--plik", type=Path, default=Path(__file__).resolve().parent.parent / "web" / "dane" / "tydzien.json")
    ek.add_argument("--budzet", type=float, default=150)
    ek.add_argument("--osoby", type=int, default=2)
    ek.add_argument("--sklepy", nargs="+", default=["Netto", "Biedronka"])
    a = ap.parse_args(argv)

    if a.cmd == "pobierz":
        oferty, bledy = pobierz_wszystko(a.sklepy)
        zapisz(oferty, PLIK_PROMOCJI)
        for sklep in a.sklepy:
            n = sum(1 for o in oferty if o.sklep == sklep)
            print(f"{sklep}: {n} ofert" + (f"  BŁĄD: {bledy[sklep]}" if sklep in bledy else ""))
        print(f"Zapisano w {PLIK_PROMOCJI}")
        return 0

    oferty, zrodlo = wczytaj_promocje()
    print(f"Promocje: {zrodlo}")
    if a.cmd == "eksport":
        from .eksport import eksportuj
        d = eksportuj(oferty, a.plik, budzet=a.budzet, osoby=a.osoby, sklepy=tuple(a.sklepy))
        print(f"Zapisano {a.plik}: {len(d['dania'])} dań, {len(d['skladniki'])} składników, "
              f"{len(d['napoje'])} napojów zero")
        kup = [s for s in d["skladniki"].values() if not s["dom"]]
        for sk in d["sklepy"]:
            n = sum(1 for s in kup if any(z["promo"] and z["sklep"] == sk for z in s["zr"]))
            print(f"  {sk}: promocja na {n} z {len(kup)} składników (reszta zwykłą ceną)")
        return 0
    posilki = tuple(p for x in a.posilki for p in x.split(",") if p)
    ust = Ustawienia(budzet=a.budzet, osoby=a.osoby, dni=a.dni, posilki=posilki,
                     sklepy=tuple(a.sklepy), oszczednosc=a.oszczednosc,
                     z_aplikacja=not a.bez_aplikacji, ziarno=a.ziarno, wegetarianskie=a.wege)
    drukuj_wynik(Planer(oferty, ust).ukladaj())
    return 0


if __name__ == "__main__":
    sys.exit(main())
