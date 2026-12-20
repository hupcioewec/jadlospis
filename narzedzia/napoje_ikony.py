"""Ikony napojów rysowane ręcznie (SVG -> webp 256 px): rodzajowe opakowania bez marek i napisów."""
from pathlib import Path
import io

def walec(id_, kolory):
    """Gradient poziomy dający efekt walca."""
    k = kolory
    return (f'<linearGradient id="{id_}" x1="0" x2="1" y1="0" y2="0">'
            f'<stop offset="0" stop-color="{k[0]}"/><stop offset=".28" stop-color="{k[1]}"/>'
            f'<stop offset=".42" stop-color="{k[2]}"/><stop offset=".75" stop-color="{k[1]}"/><stop offset="1" stop-color="{k[0]}"/></linearGradient>')

METAL = ("#9aa3ab", "#dfe4e8", "#ffffff")

def puszka(kolor, wzor=""):
    c0, c1, c2 = kolor
    return f'''<defs>{walec("m", METAL)}{walec("c", (c0, c1, c2))}</defs>
  <ellipse cx="128" cy="232" rx="58" ry="9" fill="#000" opacity=".12"/>
  <path d="M78 52 Q78 40 92 38 L164 38 Q178 40 178 52 L182 66 L182 206 L176 222 Q128 232 80 222 L74 206 L74 66 Z" fill="url(#c)"/>
  <clipPath id="k"><path d="M74 66 L182 66 L182 206 L74 206 Z"/></clipPath>
  <g clip-path="url(#k)">{wzor}</g>
  <path d="M78 52 Q78 40 92 38 L164 38 Q178 40 178 52 L182 66 L74 66 Z" fill="url(#m)"/>
  <path d="M74 206 L182 206 L176 222 Q128 232 80 222 Z" fill="url(#m)"/>
  <ellipse cx="128" cy="40" rx="36" ry="5" fill="#c9cfd4"/>
  <rect x="112" y="36" width="26" height="7" rx="3.5" fill="#aab2b9"/>
  <rect x="88" y="66" width="10" height="140" fill="#fff" opacity=".22"/>'''

def butelka(plyn, nakretka, etykieta=None, wypelnienie=0.78, szklo="#e8f3f8", owoc=""):
    p0, p1, p2 = plyn
    gora = 230 - 160 * wypelnienie
    et = ""
    if etykieta:
        e0, e1, e2 = etykieta
        et = f'<defs>{walec("e", (e0, e1, e2))}</defs><rect x="82" y="138" width="92" height="52" fill="url(#e)"/>'
    return f'''<defs>{walec("p", (p0, p1, p2))}{walec("s", ("#b9d3de", szklo, "#ffffff"))}
    <clipPath id="b"><path d="M108 26 L148 26 L148 52 Q148 62 160 72 Q176 86 176 108 L176 218 Q176 232 160 232 L96 232 Q80 232 80 218 L80 108 Q80 86 96 72 Q108 62 108 52 Z"/></clipPath></defs>
  <ellipse cx="128" cy="236" rx="56" ry="8" fill="#000" opacity=".12"/>
  <path d="M108 26 L148 26 L148 52 Q148 62 160 72 Q176 86 176 108 L176 218 Q176 232 160 232 L96 232 Q80 232 80 218 L80 108 Q80 86 96 72 Q108 62 108 52 Z" fill="url(#s)" opacity=".55"/>
  <g clip-path="url(#b)"><rect x="70" y="{gora}" width="120" height="240" fill="url(#p)"/>
    <ellipse cx="128" cy="{gora}" rx="50" ry="4" fill="#fff" opacity=".35"/>{et}{owoc}</g>
  <path d="M108 26 L148 26 L148 52 Q148 62 160 72 Q176 86 176 108 L176 218 Q176 232 160 232 L96 232 Q80 232 80 218 L80 108 Q80 86 96 72 Q108 62 108 52 Z" fill="none" stroke="#9fbccb" stroke-width="2.5" opacity=".7"/>
  <rect x="92" y="96" width="9" height="118" rx="4.5" fill="#fff" opacity=".45"/>
  <rect x="104" y="10" width="48" height="22" rx="5" fill="{nakretka}"/>
  <path d="M104 22 h48" stroke="#000" stroke-opacity=".15" stroke-width="2"/>'''

def karton(kolor, owoc):
    c0, c1, c2 = kolor
    return f'''<defs>{walec("c", (c0, c1, c2))}</defs>
  <ellipse cx="128" cy="234" rx="54" ry="8" fill="#000" opacity=".12"/>
  <path d="M84 70 L128 38 L172 70 Z" fill="{c0}"/><path d="M84 70 L128 38 L128 70 Z" fill="{c1}"/>
  <rect x="120" y="22" width="16" height="22" rx="4" fill="#f4f4f4" stroke="#ccc"/>
  <rect x="84" y="70" width="88" height="160" rx="6" fill="url(#c)"/>
  <rect x="84" y="70" width="88" height="10" fill="#fff" opacity=".35"/>
  {owoc}'''

POM = '<circle cx="128" cy="150" r="30" fill="#ff9f1a"/><circle cx="128" cy="150" r="22" fill="#ffc04d"/><path d="M128 128 V172 M106 150 H150 M112 134 L144 166 M144 134 L112 166" stroke="#ff9f1a" stroke-width="3"/><path d="M128 120 q10 -14 22 -12 q-6 12 -22 12z" fill="#4caf50"/>'
JAB = '<circle cx="128" cy="154" r="28" fill="#e53935"/><path d="M128 128 q-2 -10 4 -16" stroke="#6d4c41" stroke-width="4" fill="none"/><path d="M132 124 q14 -10 22 -2 q-10 8 -22 2z" fill="#4caf50"/><ellipse cx="118" cy="146" rx="6" ry="9" fill="#fff" opacity=".35"/>'
CYTR = '<circle cx="152" cy="176" r="20" fill="#ffe066" stroke="#f4c430" stroke-width="4"/><path d="M152 158 V194 M134 176 H170 M139 163 L165 189 M165 163 L139 189" stroke="#f4c430" stroke-width="2.5"/>'

IKONY = {
    # cola: czerwono-czarna puszka, bez napisów
    "napoj_cola": puszka(("#1a1a1a", "#3a3a3a", "#5a5a5a"),
        '<path d="M74 120 C 110 96 140 150 182 116 L182 160 C 140 190 110 138 74 164 Z" fill="#d62828"/><path d="M74 132 C 110 110 140 162 182 128" stroke="#fff" stroke-width="4" fill="none" opacity=".85"/>'),
    "napoj_energetyk": puszka(("#0d1b2a", "#1b3a5c", "#2a5a8c"),
        '<path d="M136 80 L104 142 L128 142 L114 196 L154 124 L130 124 L146 80 Z" fill="#7cfc00"/><path d="M74 186 H182 V206 H74Z" fill="#7cfc00" opacity=".55"/>'),
    "napoj_piwo0": puszka(("#b8860b", "#f0c040", "#ffe08a"),
        '<rect x="74" y="112" width="108" height="46" fill="#1e5aa8"/><rect x="74" y="116" width="108" height="4" fill="#fff" opacity=".8"/><rect x="74" y="150" width="108" height="4" fill="#fff" opacity=".8"/><path d="M104 100 q8 -14 16 0 q8 -14 16 0 q8 -14 16 0" stroke="#fff" stroke-width="5" fill="none" opacity=".9"/>'),
    "napoj_herbata": butelka(("#a0521a", "#d9822b", "#f0a44a"), "#e0b040", owoc=CYTR),
    "napoj_woda": butelka(("#6fb8e6", "#a9dbf5", "#e3f5fd"), "#2f8fd8", wypelnienie=0.86, owoc='<circle cx="116" cy="170" r="4" fill="#fff" opacity=".7"/><circle cx="140" cy="196" r="3" fill="#fff" opacity=".7"/><circle cx="130" cy="140" r="2.5" fill="#fff" opacity=".7"/><circle cx="148" cy="160" r="3.5" fill="#fff" opacity=".6"/>'),
    "napoj_napoj": butelka(("#e9c100", "#ffe04d", "#fff3a6"), "#43a047", owoc=CYTR),
    "napoj_pomaranczowy": puszka(("#e65c00", "#ff8a1f", "#ffb15c"), POM.replace("150", "140").replace("120", "110").replace("128 128", "128 118")),
    "napoj_sok": karton(("#e06c00", "#ff9b2e", "#ffc069"), POM),
    "napoj_sok_jablko": karton(("#2e7d32", "#43a047", "#66bb6a"), JAB),
}

def svg(tresc):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256"><rect width="256" height="256" fill="#fff"/>{tresc}</svg>'

if __name__ == "__main__":
    from playwright.sync_api import sync_playwright
    from PIL import Image
    kat = Path(__file__).resolve().parents[1] / "web" / "img" / "produkty"
    obrazy = []
    with sync_playwright() as p:
        b = p.chromium.launch(channel="msedge"); s = b.new_page(viewport={"width": 256, "height": 256})
        for k, t in IKONY.items():
            s.set_content(f'<html><body style="margin:0">{svg(t)}</body></html>')
            im = Image.open(io.BytesIO(s.screenshot())).convert("RGB")
            im.save(kat / f"{k}.webp", quality=88); obrazy.append(im)
        b.close()
    W = Image.new("RGB", (256 * len(obrazy), 256), "white")
    for i, im in enumerate(obrazy): W.paste(im, (256 * i, 0))
    W.save(Path(__file__).resolve().parents[1] / "zrzuty" / "napoje_nowe.png")
