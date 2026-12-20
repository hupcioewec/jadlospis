"""Ikony apki (PWA) w kolorach Deep Red #D62828 / Warm Cream #FFF3E0.
    python narzedzia/ikony_apki.py
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

CZERW, KREM, CIEMNY = (214, 40, 40), (255, 243, 224), (168, 30, 30)
OUT = Path(__file__).resolve().parent.parent / "web" / "img"


def czcionka(rozm, gruba=True):
    for f in (["C:/Windows/Fonts/segoeuib.ttf", "C:/Windows/Fonts/arialbd.ttf"] if gruba else ["C:/Windows/Fonts/segoeui.ttf"]):
        if Path(f).exists():
            return ImageFont.truetype(f, rozm)
    return ImageFont.load_default()


def ikona(n, maskable=False):
    S = 1024
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if maskable:
        d.rectangle((0, 0, S, S), fill=CZERW)
    else:
        d.rounded_rectangle((0, 0, S - 1, S - 1), radius=230, fill=CZERW)
    sk = 0.8 if maskable else 1.0  # bezpieczna strefa
    c, r = S / 2, 330 * sk
    d.ellipse((c - r, c - r - 40 * sk, c + r, c + r - 40 * sk), fill=KREM)
    r2 = r * 0.78
    d.ellipse((c - r2, c - r2 - 40 * sk, c + r2, c + r2 - 40 * sk), outline=(241, 220, 196), width=int(10 * sk))
    f = czcionka(int(250 * sk))
    d.text((c, c - 40 * sk), "150", font=f, fill=CZERW, anchor="mm")
    d.text((c, c + 390 * sk), "TYDZIEŃ", font=czcionka(int(110 * sk)), fill=KREM, anchor="mm")
    return im.resize((n, n), Image.LANCZOS)


for n in (180, 192, 512):
    ikona(n).save(OUT / f"ikona-{n}.png")
ikona(512, maskable=True).save(OUT / "ikona-maskable-512.png")
print("ok")
