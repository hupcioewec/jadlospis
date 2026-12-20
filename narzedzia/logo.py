"""Logo FoodBalance rysowane ręcznie w SVG (3 warianty) + eksport ikon przez przeglądarkę."""
from pathlib import Path

R, C = "#D62828", "#FFF3E0"

def waga(fg=R, bg=C):
    # waga szalkowa w równowadze: listek (jedzenie) na lewej szalce, moneta (budżet) na prawej
    return f'''
  <g fill="{fg}">
    <rect x="243" y="160" width="26" height="236" rx="13"/>
    <rect x="166" y="380" width="180" height="32" rx="16"/>
    <circle cx="256" cy="150" r="26"/>
    <rect x="96" y="172" width="320" height="26" rx="13"/>
  </g>
  <path d="M120 186 L46 318 M120 186 L194 318 M392 186 L318 318 M392 186 L466 318"
        stroke="{fg}" stroke-width="12" stroke-linecap="round" fill="none"/>
  <g fill="{fg}">
    <path d="M36 314 h168 a84 52 0 0 1 -168 0z"/>
    <path d="M308 314 h168 a84 52 0 0 1 -168 0z"/>
    <path d="M108 306 C 70 296 70 244 146 230 C 162 270 150 302 108 306 Z"/>
    <circle cx="392" cy="276" r="36"/>
  </g>
  <path d="M110 302 C 120 280 130 260 144 236" stroke="{bg}" stroke-width="7" stroke-linecap="round" fill="none"/>
  <circle cx="392" cy="276" r="21" fill="none" stroke="{bg}" stroke-width="8"/>'''

def talerz(fg=R, bg=C):
    # talerz, a w nim listek i moneta po równo
    return f'''
  <circle cx="256" cy="266" r="168" fill="none" stroke="{fg}" stroke-width="26"/>
  <circle cx="256" cy="266" r="120" fill="none" stroke="{fg}" stroke-width="8" opacity=".45"/>
  <path d="M232 340 C 150 330 140 230 236 190 C 262 250 258 318 232 340 Z" fill="{fg}"/>
  <path d="M232 334 C 236 290 236 240 236 198" stroke="{bg}" stroke-width="7" stroke-linecap="round" fill="none"/>
  <circle cx="318" cy="292" r="46" fill="{fg}"/>
  <circle cx="318" cy="292" r="29" fill="none" stroke="{bg}" stroke-width="7"/>'''

def jablko(fg=R, bg=C):
    # jabłko, którego prawa połowa jest monetą
    return f'''
  <path d="M256 168 C 214 136 112 140 112 262 C 112 360 182 432 226 432 C 244 432 248 422 256 422 C 264 422 268 432 286 432 C 330 432 400 360 400 262 C 400 140 298 136 256 168 Z" fill="{fg}"/>
  <path d="M256 170 C 252 136 262 110 282 92" stroke="{fg}" stroke-width="16" stroke-linecap="round" fill="none"/>
  <path d="M276 120 C 300 76 352 74 372 86 C 356 124 316 136 276 120 Z" fill="{fg}"/>
  <circle cx="300" cy="298" r="62" fill="{bg}"/>
  <circle cx="300" cy="298" r="40" fill="none" stroke="{fg}" stroke-width="10"/>
  <path d="M164 250 C 170 214 190 196 214 188" stroke="{bg}" stroke-width="12" stroke-linecap="round" fill="none" opacity=".8"/>'''

WARIANTY = {"waga": waga, "talerz": talerz, "jablko": jablko}

def svg(nazwa="waga", fg=R, bg=C, zaokr=112, skala=1.0):
    t = (512 - 512 * skala) / 2
    tlo = f'<rect width="512" height="512" rx="{zaokr}" fill="{bg}"/>' if bg else ""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">{tlo}'
            f'<g transform="translate({t} {t}) scale({skala})">{WARIANTY[nazwa](fg, bg or C)}</g></svg>')

if __name__ == "__main__":
    import sys
    from playwright.sync_api import sync_playwright
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    rows = ""
    for n in WARIANTY:
        rows += f'<div class=w><b>{n}</b>' + "".join(
            f'<div style="width:{s}px;height:{s}px">{svg(n, *k)}</div>' for s in (160, 48) for k in ((R, C), (C, R))) + '</div>'
    html = f'<html><body style="margin:0;padding:24px;background:#eee;font:16px sans-serif"><style>.w{{display:flex;gap:18px;align-items:center;margin:14px 0}} .w b{{width:70px}} svg{{width:100%;height:100%}}</style>{rows}</body></html>'
    with sync_playwright() as p:
        b = p.chromium.launch(channel="msedge"); s = b.new_page(viewport={"width": 900, "height": 680}, device_scale_factor=2)
        s.set_content(html); s.screenshot(path=str(out / "porownanie_logo.png")); b.close()


def eksportuj_ikony(web: Path):
    """Ikony apki z wariantu „waga”: 180/192/512, maskable 512, favicon."""
    from playwright.sync_api import sync_playwright
    img = web / "img"
    pliki = {  # nazwa: (rozmiar, svg)
        "ikona-180.png": (180, svg("waga", zaokr=0)),
        "ikona-192.png": (192, svg("waga", zaokr=0)),
        "ikona-512.png": (512, svg("waga", zaokr=0)),
        "ikona-maskable-512.png": (512, svg("waga", zaokr=0, skala=0.78)),
        "favicon-32.png": (32, svg("waga", zaokr=96)),
    }
    (img / "logo.svg").write_text(svg("waga", bg=None), encoding="utf-8")
    (web / "favicon.svg").write_text(svg("waga", zaokr=96), encoding="utf-8")
    with sync_playwright() as p:
        b = p.chromium.launch(channel="msedge")
        for nazwa, (n, s) in pliki.items():
            st = b.new_page(viewport={"width": n, "height": n})
            st.set_content(f'<html><body style="margin:0;background:transparent">{s.replace("<svg ", f"<svg width={n} height={n} ", 1)}</body></html>')
            st.screenshot(path=str(img / nazwa), omit_background=True)
        b.close()
