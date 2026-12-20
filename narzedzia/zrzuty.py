"""Zrzuty ekranu apki w widoku telefonu (Edge przez Playwright, tryb lokalny bez Firebase).
    python narzedzia/zrzuty.py [adres]      # domyślnie http://localhost:8770/
Przechodzi cały scenariusz: wybór 7 obiadów → rozłożenie na tydzień → pozostałe zakładki.
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8770/"
OUT = Path(__file__).resolve().parent.parent / "zrzuty"
OUT.mkdir(exist_ok=True)
for f in OUT.glob("*.png"):
    f.unlink()


def zrzut(s, nazwa, cale=False):
    if cale:  # pasek nawigacji jest przyklejony do dołu: na zrzucie całej strony by zasłaniał środek
        s.add_style_tag(content=".dol{position:static!important;transform:none!important}")
    s.wait_for_timeout(600)
    s.screenshot(path=str(OUT / f"{nazwa}.png"), full_page=cale)
    print(nazwa)


with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge")
    ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="pl-PL")
    s = ctx.new_page()
    s.goto(f"{URL}?lokalnie", wait_until="networkidle")
    s.evaluate("localStorage.clear()")
    s.goto(f"{URL}?lokalnie", wait_until="networkidle")
    zrzut(s, "01_start")
    s.click("[data-wybieraj]")
    zrzut(s, "02_wybierz_7")
    ids = s.eval_on_selector_all("[data-zaznacz]", "e => e.map(x => x.dataset.zaznacz)")
    for i in (0, 2, 3, 5, 6, 9, 12, 20, 22):
        s.click(f'[data-zaznacz="{ids[i]}"]')
    s.click(f'[data-ulub="{ids[1]}"]')
    s.evaluate("scrollTo(0, 0)")
    zrzut(s, "03_wybrano_7")
    s.click("[data-rozloz]")
    zrzut(s, "04_jadlospis")
    s.goto(f"{URL}?lokalnie&tab=jadlospis", wait_until="networkidle")
    zrzut(s, "05_jadlospis_cale", True)
    s.goto(f"{URL}?lokalnie", wait_until="networkidle")
    s.click("[data-przenies]")
    zrzut(s, "06_zamien_dni")
    for nazwa, q, cale in [("07_zakupy", "tab=zakupy", False), ("08_zakupy_cale", "tab=zakupy", True),
                           ("09_napoje", "tab=napoje", False), ("10_przepisy", "tab=przepisy", False),
                           ("11_przepis", "tab=przepisy&przepis=pierogi_ruskie", False), ("12_paragony", "tab=paragony", False)]:
        s.goto(f"{URL}?lokalnie&{q}", wait_until="networkidle")
        zrzut(s, nazwa, cale)
    # skarbonka: cel, wpłata, rozliczenie tygodnia
    s.goto(f"{URL}?lokalnie&tab=skarbonka", wait_until="networkidle")
    s.click('[data-ruch="wplata"]'); s.fill("[data-ruchkwota]", "20"); s.fill("[data-ruchopis]", "Reszta z zakupów"); s.click("[data-zapiszruch]")
    s.goto(f"{URL}?lokalnie", wait_until="networkidle")
    zrzut(s, "14_jadlospis_ze_skarbonka")
    s.click("[data-wybieraj]")
    zrzut(s, "15_rozlicz_tydzien")
    s.click("[data-wrzuc]" if s.locator("[data-wrzuc]").count() else "[data-pomin]")
    s.goto(f"{URL}?lokalnie&tab=skarbonka", wait_until="networkidle")
    if s.locator("[data-zach]").count():
        s.locator("[data-zach]").first.click()
    s.evaluate("scrollTo(0, 0)")
    zrzut(s, "16_skarbonka")
    zrzut(s, "17_skarbonka_cala", True)
    s.goto(f"{URL}?lokalnie", wait_until="networkidle")
    s.click("[data-ustawienia]")
    zrzut(s, "13_ustawienia")
    b.close()
