"""Interfejs webowy: streamlit run app.py"""
from __future__ import annotations

from datetime import date

import pandas as pd
import streamlit as st

from jadlospis.__main__ import PLIK_PROMOCJI, wczytaj_promocje
from jadlospis.dane import wczytaj_skladniki
from jadlospis.planer import NAZWY_POSILKOW, Planer, Ustawienia
from jadlospis.scrapers import pobierz_wszystko, zapisz

st.set_page_config(page_title="Jadłospis z promocji", page_icon="🛒", layout="wide")
st.title("🛒 Tygodniowy jadłospis z promocji")
st.caption("Pobiera promocje z Netto i Biedronki i układa smaczny jadłospis, który mieści się w budżecie.")

SKLADNIKI = wczytaj_skladniki()
MIESO = {"piers_kurczaka", "udka_kurczaka", "mielone", "karkowka", "schab", "boczek", "kielbasa", "parowki", "szynka"}
WIEPRZOWINA = {"mielone", "karkowka", "schab", "boczek", "kielbasa", "parowki", "szynka"}
RYBY = {"losos", "ryba_biala", "tunczyk"}

# ---------- ustawienia ----------
with st.sidebar:
    st.header("Ustawienia")
    budzet = st.number_input("Budżet na tydzień (zł)", 50, 3000, 250, step=10)
    osoby = st.number_input("Liczba osób", 1, 10, 2)
    dni = st.slider("Liczba dni", 1, 7, 7)
    posilki = st.multiselect("Posiłki", list(NAZWY_POSILKOW), default=["sniadanie", "obiad", "kolacja"],
                             format_func=NAZWY_POSILKOW.get)
    sklepy = st.multiselect("Sklepy", ["Netto", "Biedronka"], default=["Netto", "Biedronka"])
    z_aplikacja = st.checkbox("Mam Moja Biedronka (licz ceny z aplikacji)", True)
    oszczednosc = st.slider("Co ważniejsze?", 0.0, 1.0, 0.5, 0.1,
                            help="0 = najsmaczniej w ramach budżetu, 1 = jak najtaniej")
    st.caption("← smak · oszczędność →")
    wege = st.checkbox("Bez mięsa i ryb", False)
    dieta = st.multiselect("Wykluczenia", ["bez ryb", "bez wieprzowiny"])
    w_domu = st.multiselect("Mam w domu (nie kupuję)", list(SKLADNIKI),
                            default=["olej", "cukier", "przyprawy"],
                            format_func=lambda k: SKLADNIKI[k].nazwa)

bez: set[str] = set()
if "bez ryb" in dieta:
    bez |= RYBY
if "bez wieprzowiny" in dieta:
    bez |= WIEPRZOWINA

# ---------- promocje ----------
c1, c2 = st.columns([1, 3])
with c1:
    if st.button("🔄 Pobierz aktualne promocje", width="stretch"):
        with st.spinner("Pobieram promocje (Biedronka czyta gazetkę lokalnym OCR, za pierwszym razem to potrwa kilkanaście minut)…"):
            oferty, bledy = pobierz_wszystko(sklepy)
            zapisz(oferty, PLIK_PROMOCJI)
        for s, b in bledy.items():
            st.warning(f"{s}: nie udało się pobrać ({b})")
oferty, zrodlo = wczytaj_promocje()
with c2:
    st.info(f"Promocje: {len(oferty)} ofert · źródło: {zrodlo}")

with st.expander("Zobacz promocje"):
    st.dataframe(pd.DataFrame([{
        "sklep": o.sklep, "produkt": o.nazwa, "cena": o.cena,
        "przed obniżką": o.cena_regularna, "ilość": f"{o.ilosc:g} {o.jednostka}" + (" (za kg)" if o.na_wage else ""),
        "warunek": o.warunek, "do": o.wazna_do,
    } for o in oferty if o.sklep in sklepy]), width="stretch", hide_index=True)

# ---------- układanie ----------
if "ziarno" not in st.session_state:
    st.session_state.ziarno = 0
b1, b2 = st.columns(2)
uloz = b1.button("🍽️ Ułóż jadłospis", type="primary", width="stretch")
if b2.button("🎲 Inny wariant", width="stretch"):
    st.session_state.ziarno += 1
    uloz = True

if uloz:
    if not posilki or not sklepy:
        st.error("Wybierz co najmniej jeden posiłek i jeden sklep.")
        st.stop()
    ust = Ustawienia(budzet=float(budzet), osoby=int(osoby), dni=int(dni), posilki=tuple(posilki),
                     sklepy=tuple(sklepy), z_aplikacja=z_aplikacja, oszczednosc=oszczednosc,
                     mam_w_domu=frozenset(w_domu), bez_skladnikow=frozenset(bez), wegetarianskie=wege,
                     data_startu=date.today(), ziarno=st.session_state.ziarno)
    with st.spinner("Układam jadłospis…"):
        st.session_state.wynik = Planer(oferty, ust).ukladaj()

w = st.session_state.get("wynik")
if w:
    m = st.columns(5)
    m[0].metric("Koszt zakupów", f"{w.koszt:.2f} zł", f"{w.koszt - w.ustawienia.budzet:+.2f} zł vs budżet",
                delta_color="inverse")
    m[1].metric("Bez promocji", f"{w.koszt_bez_promocji:.2f} zł")
    m[2].metric("Oszczędzasz", f"{w.oszczednosc:.2f} zł")
    m[3].metric("Na osobę dziennie", f"{w.koszt_osoba_dzien:.2f} zł")
    m[4].metric("Średnia ocena dań", f"{w.srednia_ocena:.1f} / 5")
    for u in w.uwagi:
        if "budżet" in u:
            st.warning(u)
        else:
            st.caption(u)

    tab_plan, tab_zakupy = st.tabs(["📅 Jadłospis", "🧾 Lista zakupów"])
    with tab_plan:
        for dzien, pos in w.dni:
            st.subheader(dzien)
            kol = st.columns(len(pos))
            for k, (posilek, p) in zip(kol, pos.items()):
                with k:
                    st.markdown(f"**{NAZWY_POSILKOW[posilek]}**  \n{p.nazwa}")
                    st.caption(f"⏱ {p.czas_min} min · ⭐ {p.ocena}")
                    with st.expander("Przepis"):
                        st.markdown("**Składniki (na całą rodzinę):**")
                        for sk, ile in p.skladniki.items():
                            s = SKLADNIKI[sk]
                            ile_all = ile * w.ustawienia.osoby
                            st.markdown(f"- {s.nazwa}: {ile_all:g} {s.jednostka}")
                        st.markdown("**Przygotowanie:**")
                        for i, krok in enumerate(p.kroki, 1):
                            st.markdown(f"{i}. {krok}")
    with tab_zakupy:
        tekst = []
        for sklep in sorted({z.sklep for z in w.zakupy}, key=lambda s: (s in ("masz w domu", "spiżarnia"), s)):
            poz = [z for z in w.zakupy if z.sklep == sklep]
            st.markdown(f"### {sklep} — {sum(z.koszt for z in poz):.2f} zł")
            tekst.append(f"{sklep}:")
            for z in poz:
                ile = f"{z.opakowania} opak." if z.opakowania else f"{z.kupic:.0f} {z.jednostka}"
                if z.z_domu:
                    ile = f"{z.potrzeba:.0f} {z.jednostka}"
                opis = f"{z.produkt} — {ile} — {z.koszt:.2f} zł"
                if z.promocja:
                    opis += f" 🏷️ (taniej o {z.koszt_bez_promocji - z.koszt:.2f} zł)"
                if z.warunek:
                    opis += f" · {z.warunek}"
                st.checkbox(opis, key=f"zak_{z.skladnik}")
                tekst.append(f"  [ ] {z.produkt} — {ile} — {z.koszt:.2f} zł")
        st.download_button("Pobierz listę zakupów (.txt)", "\n".join(tekst), "lista_zakupow.txt")
