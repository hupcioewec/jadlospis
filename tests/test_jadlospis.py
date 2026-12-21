import json
from datetime import date
from pathlib import Path

import pytest

from jadlospis.dane import wczytaj_przepisy, wczytaj_skladniki
from jadlospis.dopasowanie import pasuje, zrodla_z_ofert
from jadlospis.jednostki import normalizuj, parsuj_gramature
from jadlospis.planer import Planer, Ustawienia
from jadlospis.scrapers import biedronka, netto

FIX = Path(__file__).parent / "fixtures"
SK = wczytaj_skladniki()


@pytest.fixture(scope="module")
def oferty():
    of = [o for o in map(netto.parsuj_oferte, json.loads((FIX / "netto_offers.json").read_text(encoding="utf-8"))) if o]
    return of


@pytest.mark.parametrize("tekst,oczekiwane", [
    ("1,5 kg", (1500.0, "g")), ("500 g", (500.0, "g")), ("2 x 100 g", (200.0, "g")),
    ("Sześciosztuk, 6 x 1,5 L", (9000.0, "ml")), ("10 szt.", (10.0, "szt")),
    ("800 g/480 g; 33,31/1 kg", (800.0, "g")), ("bez gramatury", None),
])
def test_gramatury(tekst, oczekiwane):
    assert parsuj_gramature(tekst) == oczekiwane


def test_normalizuj():
    assert normalizuj("Łosoś atlantycki, filet ze skórą") == "losos atlantycki filet ze skora"


@pytest.mark.parametrize("nazwa,klucz,ok", [
    ("Polski kurczak – filety z piersi, XXL", "piers_kurczaka", True),
    ("Filet ze skórą z piersi kaczki", "piers_kurczaka", False),
    ("Kurczak gotowany Pekpol", "piers_kurczaka", False),
    ("Makaron krajanka 5-jajeczny Tradycyjny Smak", "jajka", False),
    ("Mąka pszenna tortowa extra Basia", "maka", True),
    ("Ziemniaki jadalne sałatkowe", "ziemniaki", True),
    ("Fasolka w sosie pomidorowym Heinz Beanz", "pomidory", False),
    ("Karma mokra dla psa, pâté", "mielone", False),
    ("Szynka wieprzowa Sztuka Mięsa Mega Paka", "szynka", False),
    ("Pilos Masło ekstra 82%", "maslo", True),
    ("Masło klarowane Miletto", "maslo", False),
])
def test_dopasowanie(nazwa, klucz, ok):
    assert pasuje(nazwa, SK[klucz]) is ok


def test_netto_parser(oferty):
    net = {o.nazwa: o for o in oferty if o.sklep == "Netto"}
    assert net["Ziemniak jadalny"].na_wage and net["Ziemniak jadalny"].cena == 1.29
    assert net["Makaron Goliard"].warunek == "2+1 gratis"
    assert net["Cytryna"].ilosc == 500 and net["Cytryna"].jednostka == "g"


def test_przepisy_poprawne():
    przepisy = wczytaj_przepisy()
    assert len(przepisy) >= 40
    assert len({p.id for p in przepisy}) == len(przepisy)
    for p in przepisy:
        assert p.kroki and 1 <= p.ocena <= 5


def test_zrodla_wybieraja_promocje(oferty):
    zr = zrodla_z_ofert(oferty, SK)
    assert any(z.sklep == "Netto" for z in zr["ziemniaki"])
    assert zr["cytryna"][0].opak == pytest.approx(500 / 120)


@pytest.mark.parametrize("budzet,osoby", [(250, 2), (400, 4), (120, 1)])
def test_plan_miesci_sie_w_budzecie(oferty, budzet, osoby):
    w = Planer(oferty, Ustawienia(budzet=budzet, osoby=osoby, data_startu=date(2026, 12, 18),
                                  iteracje=6000, starty=2)).ukladaj()
    assert w.koszt <= budzet
    assert len(w.dni) == 7 and all(len(p) == 3 for _, p in w.dni)
    assert w.koszt <= w.koszt_bez_promocji
    obiady = [p["obiad"].id for _, p in w.dni]
    assert len(set(obiady)) >= 5, "obiady powinny być urozmaicone"
    assert sum(z.koszt for z in w.zakupy) == pytest.approx(w.koszt, abs=0.05)


def test_za_maly_budzet_daje_uwage(oferty):
    w = Planer(oferty, Ustawienia(budzet=40, osoby=2, data_startu=date(2026, 12, 18),
                                  iteracje=3000, starty=1)).ukladaj()
    assert not w.miesci_sie and any("budżet" in u for u in w.uwagi)


def test_wegetarianski(oferty):
    mieso = {"piers_kurczaka", "udka_kurczaka", "mielone", "karkowka", "schab", "boczek",
             "kielbasa", "parowki", "szynka", "losos", "ryba_biala", "tunczyk"}
    w = Planer(oferty, Ustawienia(budzet=250, osoby=2, bez_skladnikow=frozenset(mieso),
                                  data_startu=date(2026, 12, 18), iteracje=3000, starty=1)).ukladaj()
    assert not {z.skladnik for z in w.zakupy} & mieso


def test_stare_promocje_sa_pomijane(oferty):
    w = Planer(oferty, Ustawienia(budzet=250, osoby=2, data_startu=date(2027, 1, 10),
                                  iteracje=2000, starty=1)).ukladaj()
    assert not any(z.promocja for z in w.zakupy)


def test_biedronka_konwersja():
    p = biedronka.ProduktZGazetki(nazwa="Filet z piersi kurczaka", cena=15.99, cena_za_kg=True,
                                  warunek="z kartą Moja Biedronka")
    o = biedronka._na_oferte(p)
    assert o.na_wage and o.ilosc == 1000 and o.sklep == "Biedronka"
    assert biedronka._na_oferte(biedronka.ProduktZGazetki(nazwa="Jogurt", cena=2.49)) is None


def test_biedronka_najnowsze_gazetki():
    g = [("hity-i-inspiracje-od-05-12", "a"), ("tani-weekend-od-18-12", "b"),
         ("codziennie-niskie-ceny-p-oferta-od-16-12", "c"), ("codziennie-niskie-ceny-p-oferta-od-14-12", "d"),
         ("hity-i-inspiracje-od-12-12", "e"), ("moje-dania-gotowe-z-biedronki", "f")]
    wynik = [u for _t, u in biedronka.najnowsze_gazetki(g)]
    assert wynik[:3] == ["b", "c", "e"]
    assert "a" not in wynik and "d" not in wynik and "f" in wynik


def test_biedronka_ocr_ceny():
    from jadlospis.scrapers import biedronka_ocr as bo
    assert bo.cena_z_duzego_tekstu("1499") == 14.99
    assert bo.cena_z_duzego_tekstu("7,99") == 7.99
    assert bo.cena_z_duzego_tekstu("299") == 2.99
    assert bo.cena_z_duzego_tekstu("99") is None
    assert bo._jednostkowa("0,80 z//1009") == (0.8, "100g")
    assert bo._jednostkowa("1,20 z1/100g") == (1.2, "100g")


def test_biedronka_ocr_strona():
    from jadlospis.scrapers import biedronka_ocr as bo
    surowe = json.loads((Path(__file__).parent / "fixtures" / "biedronka_ocr_strona.json").read_text(encoding="utf-8"))
    oferty = {o.nazwa.split()[0]: o for o in bo.oferty_ze_strony(bo.pola_z_json(surowe), dzis=date(2026, 12, 18))}
    assert oferty["Banany"].cena == 2.99 and oferty["Banany"].na_wage
    assert oferty["Pomidory"].cena == 7.99 and oferty["Pomidory"].cena_regularna == 12.99
    assert oferty["Jaja"].cena == 14.99 and (oferty["Jaja"].ilosc, oferty["Jaja"].jednostka) == (30, "szt")
    # duża cena „'99” bez złotówek – cena brana z ceny za 100 g (0,80 zł/100 g)
    assert abs(oferty["Łopatka"].cena - 7.99) < 0.05 and oferty["Łopatka"].na_wage
    assert all(o.sklep == "Biedronka" for o in oferty.values())
    assert len(oferty) == 5


def test_netto_drugi_produkt_za_1_zl():
    o = netto.parsuj_oferte({"heading": "Ser Gouda", "pricing": {"price": 1.0, "pre_price": None},
                             "quantity": {"unit": {"symbol": "g"}, "size": {"from": 300}},
                             "description": "DRUGI PRODUKT ZA 1 ZŁ plastry 300 g Cena regularna: 12,99 za 1 szt."})
    assert o.cena == 7.0 and o.cena_regularna == 12.99 and o.warunek == "przy zakupie 2"


def test_wege_tylko_obiady(oferty):
    from jadlospis.planer import KATEGORIE_MIESNE
    sk = wczytaj_skladniki()
    w = Planer(oferty, Ustawienia(budzet=150, osoby=2, posilki=("obiad",), wegetarianskie=True,
                                  data_startu=date(2026, 12, 18), iteracje=3000, starty=1)).ukladaj()
    assert sum(len(p) for _d, p in w.dni) == 7
    assert all(sk[z.skladnik].kategoria not in KATEGORIE_MIESNE for z in w.zakupy)


def test_promocja_przy_zakupie_n_i_cena_za_kg_paczkowane():
    from jadlospis.modele import Oferta
    sk = wczytaj_skladniki()
    of = [Oferta(sklep="Netto", nazwa="Masło ekstra", cena=4.0, ilosc=200, jednostka="g", warunek="przy zakupie 3"),
          Oferta(sklep="Netto", nazwa="Mąka pszenna tortowa", cena=3.0, ilosc=1000, jednostka="g", na_wage=True)]
    z = zrodla_z_ofert(of, sk)
    maslo, = z["maslo"]
    assert maslo.koszt(50) == (12.0, 600)          # trzeba kupić 3 kostki
    maka, = z["maka"]
    assert not maka.na_wage and maka.koszt(300) == (3.0, 1000)   # cała paczka 1 kg, nie 300 g


def test_koszt_dania_osobno_cale_opakowania(oferty):
    pl = Planer(oferty, Ustawienia(budzet=150, osoby=2, data_startu=date(2026, 12, 18)))
    pierogi = next(p for p in wczytaj_przepisy() if p.id == "pierogi_ruskie")
    k = pl.koszt_dania_osobno(pierogi)
    assert k["olej"][0] == 0 and k["przyprawy"][0] == 0          # z domu
    assert k["maslo"][2] >= 200                                   # cała kostka, nie 20 g
    assert k["ziemniaki"][2] >= 500                               # na wagę min. 0,5 kg
    assert sum(c for c, _, _ in k.values()) > 15


def test_eksport_tydzien(oferty, tmp_path):
    import json
    from jadlospis.eksport import eksportuj, naturalna_ilosc, czy_napoj_zero
    from jadlospis.modele import Oferta
    plik = tmp_path / "tydzien.json"
    d = eksportuj(oferty + [Oferta(sklep="Netto", nazwa="Coca-Cola Zero", cena=4.99, ilosc=1500, jednostka="ml")],
                  plik, data_startu=date(2026, 12, 18), sklepy=("Netto", "Biedronka"))
    assert json.loads(plik.read_text(encoding="utf-8"))["wersja"] == 2
    assert len(d["dni"]) == 7 and d["sklepy_domyslne"] == ["Biedronka"]
    assert sum(1 for v in d["dania"].values() if v["typ"] == "obiad") >= 20
    assert "pieczarki" in d["dania"]["pieczarkowa"]["psujace"] and d["dania"]["tofu_stirfry"]["bialko"]
    assert {v["typ"] for v in d["dania"].values()} == {"obiad", "zupa"}
    assert not d["skladniki"]["olej"]["dom"] and d["skladniki"]["olej"]["zr"], "domyślnie nic nie jest w domu"
    assert all(s["grupa"] != "Masz w domu" for s in d["skladniki"].values())
    assert any(n["nazwa"] == "Coca-Cola Zero" and n["rodzaj"] == "cola" for n in d["napoje"])
    assert naturalna_ilosc("cebula", 560, "g") == "5 szt." and naturalna_ilosc("czosnek", 80, "g") == "2 główki"
    assert not czy_napoj_zero(Oferta(sklep="N", nazwa="Jogurt light", cena=2, ilosc=400, jednostka="ml"))


def test_paragon_parser():
    from jadlospis.paragon import parsuj
    p = parsuj((FIX / "paragon_przyklad.txt").read_text(encoding="utf-8"), wlasne={"czekolada": "slodycze"})
    assert len(p.pozycje) == 9                          # bez kaucji i zwrotu opakowania
    assert p.pozycje[1].rabat == 1.0 and p.pozycje[1].do_zaplaty == 5.98
    assert p.suma_pln == 54.49 and p.suma == 54.49 and p.zgodna
    assert [x.skladnik for x in p.pozycje] == ["soczewica", "fasola", "pomidory_puszka", "smietana",
                                                "mleko_kokosowe", "ziemniaki", "mleko", "napoje", "slodycze"]
    assert p.pozycje[5].ilosc == 2.345


def test_dane_apki_kompletne():
    """Każde danie w apce ma zdjęcie, każdy składnik ikonę; żadne danie nie zawiera mięsa ani ryb."""
    root = Path(__file__).parent.parent
    d = json.loads((root / "web" / "dane" / "tydzien.json").read_text(encoding="utf-8"))
    assert sum(1 for v in d["dania"].values() if v["typ"] == "obiad") >= 80
    assert sum(1 for v in d["dania"].values() if v["typ"] == "zupa") >= 20
    braki = [v["img"] for v in list(d["dania"].values()) + list(d["skladniki"].values()) if not (root / "web" / v["img"]).exists()]
    assert not braki, braki
    miesne = {"piers_kurczaka", "udka_kurczaka", "mielone", "karkowka", "schab", "boczek", "kielbasa", "parowki", "szynka", "losos", "ryba_biala", "tunczyk"}
    assert not [k for k, v in d["dania"].items() if set(v["skl"]) & miesne]


def test_kroki_przepisow_maja_skladniki():
    """Każdy produkt wspomniany w krokach (bulion, śmietana, cytryna…) jest w składnikach dania."""
    import importlib.util
    sciezka = Path(__file__).resolve().parents[1] / "narzedzia" / "audyt_przepisow.py"
    spec = importlib.util.spec_from_file_location("audyt_przepisow", sciezka); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    dane = json.loads((Path(__file__).resolve().parents[1] / "web" / "dane" / "tydzien.json").read_text(encoding="utf-8"))
    braki = {i: m.braki(d["skl"], d["kroki"]) for i, d in dane["dania"].items()}
    assert not {i: b for i, b in braki.items() if b}
