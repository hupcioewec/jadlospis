"""Generowanie zdjęć dań i ikon produktów lokalnie (SDXL-Turbo na CPU, za darmo, bez internetu po pobraniu modelu).

    python narzedzia/obrazki.py                 # wszystko, czego jeszcze nie ma
    python narzedzia/obrazki.py --tylko pierogi_ruskie tofu --ziarno 7   # ponownie wybrane

Wymaga: pip install -r requirements-obrazki.txt. Model stabilityai/sdxl-turbo (licencja niekomercyjna;
użytek prywatny OK). Wyniki: web/img/dania/<id>.webp (768x576) i web/img/produkty/<klucz>.webp (256x256).
"""
from __future__ import annotations

import argparse
import json
import io
import time
from pathlib import Path

KATALOG = Path(__file__).resolve().parent.parent / "web" / "img"

STYL_DANIA = ("professional food photography of {opis}, vegetarian, no meat, in a speckled ceramic bowl "
              "on light marble table, fresh herbs, soft natural daylight, 45 degree angle, appetizing, high detail")
STYL_IKONY = ("a single {opis}, 3d render icon style, isolated on plain white background, soft shadow, centered, "
              "simple, cute, no text")

DANIA = {
    "ogorkowa": "Polish cucumber soup ogorkowa, pale creamy broth with grated pickled cucumbers, diced potatoes and carrots, dill",
    "pomidorowa_wege": "Polish tomato soup with white rice, orange-red creamy tomato soup, parsley",
    "zupa_soczewica": "red lentil soup, smooth orange soup with coconut milk swirl",
    "barszcz_czerwony": "Polish clear red borscht beetroot soup in a cup, with boiled potatoes and dill on the side",
    "pieczarkowa": "Polish creamy mushroom soup with sliced white button mushrooms, potatoes and parsley",
    "krem_marchew": "smooth carrot cream soup with golden croutons on top",
    "jarzynowa": "Polish vegetable soup jarzynowa with broccoli florets, carrots, peas, potatoes, creamy broth",
    "kapusniak_wege": "Polish sauerkraut soup kapusniak with potatoes and carrots",
    "krem_brokul": "green broccoli cream soup with croutons",
    "pierogi_ruskie": "Polish pierogi ruskie, half-moon shaped boiled dumplings topped with golden fried onions",
    "nalesniki_twarog": "rolled thin crepes filled with sweet white farmer cheese, dusted with powdered sugar",
    "burrito_wege": "vegetarian burrito cut in half showing black beans, rice, corn and melted cheese",
    "dal_soczewica": "red lentil dal curry with basmati rice, yellow-orange thick lentil stew",
    "kopytka_pieczarki": "Polish potato dumplings kopytka with creamy mushroom sauce",
    "makaron_pomidory_mozzarella": "penne pasta in tomato sauce with torn fresh mozzarella and basil",
    "makaron_szpinak_feta": "penne pasta with creamy spinach sauce and crumbled feta cheese",
    "placki_ziemniaczane": "Polish potato pancakes placki ziemniaczane, crispy golden, with a dollop of sour cream",
    "chili_sin_carne": "vegetarian chili sin carne with red kidney beans, corn and peppers, no meat",
    "curry_fasola": "creamy yellow bean curry with coconut milk, white beans, served with rice",
    "falafel_tortilla": "falafel balls wrapped in a tortilla with tomato, cucumber and yogurt sauce",
    "kotlety_jajeczne": "Polish egg cutlets, breaded fried patties, with boiled potatoes and cucumber salad with cream",
    "leniwe": "Polish lazy dumplings leniwe, small white cheese dumplings topped with melted butter and toasted breadcrumbs",
    "zapiekanka_brokul": "baked pasta casserole with broccoli and melted golden cheese crust in a baking dish",
    "zapiekanka_ziemniaczana": "potato gratin with cheese and cream, golden baked crust",
    "golabki_kasza": "Polish cabbage rolls golabki stuffed with buckwheat and mushrooms in tomato sauce",
    "kasza_gryczana": "",
    "kasza_pieczarki": "roasted buckwheat groats with creamy mushroom sauce and sliced pickled cucumber",
    "lazanki_kapusta": "Polish lazanki, square pasta pieces fried with sauerkraut and mushrooms",
    "placki_cukinia": "zucchini fritters with crumbled feta and garlic yogurt sauce",
    "quesadilla": "quesadilla cut in triangles filled with beans, corn and melted cheese",
    "tofu_stirfry": "crispy fried tofu cubes stir-fried with mixed vegetables, served with rice",
    "kotlety_fasola_kasza": "vegetarian bean and buckwheat patties with grated carrot salad",
    "leczo_jajko": "Hungarian lecso stew with zucchini and red peppers topped with a fried egg",
    "risotto_pieczarki": "creamy mushroom risotto with parmesan and parsley",
}
DANIA.pop("kasza_gryczana")
# nowe dania (narzedzia/nowe_dania.py)
_PN = Path(__file__).parent / "prompty_nowych_dan.json"
if _PN.exists():
    DANIA.update(json.loads(_PN.read_text(encoding="utf-8")))

PRODUKTY = {
    "brokul": "broccoli head", "bulka_tarta": "bag of breadcrumbs", "buraki": "red beetroot", "cebula": "yellow onion",
    "chleb": "loaf of bread", "ciecierzyca": "can of chickpeas", "cukier": "bag of white sugar", "cukinia": "zucchini",
    "cytryna": "lemon", "czosnek": "garlic bulb", "fasola": "can of red kidney beans", "feta": "block of feta cheese",
    "jablka": "red apple", "jajka": "carton of eggs", "jogurt": "cup of natural yogurt", "kapusta_biala": "white cabbage",
    "kapusta_kiszona": "jar of sauerkraut", "kasza_gryczana": "bag of buckwheat groats", "koncentrat": "small jar of tomato paste",
    "kukurydza": "can of sweet corn", "maka": "bag of flour", "makaron": "one closed cardboard box package of penne pasta standing upright", "marchew": "one single whole orange carrot with green leafy top, lying diagonally, fully visible",
    "maslo": "block of butter", "miod": "jar of honey", "mleko": "carton of milk", "mleko_kokosowe": "can of coconut milk",
    "mozzarella": "ball of mozzarella cheese", "mrozone_warzywa": "bag of frozen mixed vegetables", "ogorek": "green cucumber",
    "ogorki_kiszone": "jar of pickled cucumbers", "olej": "bottle of rapeseed oil", "papryka": "red bell pepper",
    "pieczarki": "white button mushrooms", "pomidory": "red tomato", "pomidory_puszka": "can of chopped tomatoes",
    "przyprawy": "salt and pepper shakers", "ryz": "bag of white rice", "ser_zolty": "wedge of yellow cheese",
    "smietana": "cup of sour cream", "smietanka": "small carton of cream", "soczewica": "bag of red lentils",
    "sos_sojowy": "bottle of soy sauce", "szpinak": "one small white bowl filled with fresh spinach leaves", "tofu": "block of tofu",
    "tortilla": "stack of tortilla wraps", "twarog": "block of white farmer cheese", "ziemniaki": "potatoes",
    "kalafior": "white cauliflower head", "majonez": "small glass jar of white mayonnaise without label", "salata": "fresh green butterhead lettuce head",
    "bulion": "small white ceramic bowl of clear golden vegetable broth soup with a few carrot slices and parsley, two crumbly yellow stock cubes beside it, no text no logo",
    "por": "one whole leek vegetable, long white stalk with dark green leaves, lying diagonally", "wloszczyzna": "bunch of soup vegetables carrot parsley root celery and leek",
    "kuskus": "bowl of dry couscous grains", "kasza_jaglana": "bowl of yellow millet grains", "kasza_peczak": "small bowl of dry pearl barley groats, light beige round grains",
    "bataty": "two sweet potatoes", "baklazan": "purple eggplant", "groszek": "bowl of green peas",
    "fasolka_szparagowa": "bunch of green beans", "dynia": "one whole orange pumpkin", "pesto": "small jar of green pesto",
    "gnocchi": "bowl of potato gnocchi", "bulki": "two burger buns with sesame", "ciasto_francuskie": "rolled sheet of raw puff pastry dough on baking paper",
    "napoj_cola": "bottle of cola zero", "napoj_energetyk": "can of sugar-free energy drink",
    "napoj_herbata": "bottle of iced tea", "napoj_woda": "bottle of flavored water",
    "napoj_piwo0": "can of non-alcoholic beer", "napoj_napoj": "bottle of sugar-free lemonade",
}


def zapisz_webp(im, plik: Path, cel_kb: int) -> int:
    for q in (82, 76, 70, 64, 58, 50):
        buf = io.BytesIO()
        im.save(buf, "WEBP", quality=q, method=6)
        if buf.tell() <= cel_kb * 1024 or q == 50:
            plik.write_bytes(buf.getvalue())
            return buf.tell()
    return 0


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--tylko", nargs="*", help="id dań lub kluczy produktów do (ponownego) wygenerowania")
    ap.add_argument("--ziarno", type=int, default=1)
    ap.add_argument("--kroki", type=int, default=2)
    ap.add_argument("--dopisek", default="", help="dodatkowe słowa do promptu przy --tylko")
    a = ap.parse_args()

    import torch
    from diffusers import AutoPipelineForText2Image
    torch.set_num_threads(10)
    t0 = time.time()
    pipe = AutoPipelineForText2Image.from_pretrained("stabilityai/sdxl-turbo", dtype=torch.float32, variant="fp16")
    print(f"model wczytany w {time.time() - t0:.0f} s", flush=True)

    zadania = [("dania", k, STYL_DANIA.format(opis=v), (768, 576), 80) for k, v in DANIA.items()]
    zadania += [("produkty", k, STYL_IKONY.format(opis=v), (512, 512), 20) for k, v in PRODUKTY.items()]
    for typ, k, prompt, (w, h), kb in zadania:
        plik = KATALOG / typ / f"{k}.webp"
        if a.tylko is not None:
            if k not in a.tylko:
                continue
            prompt = prompt.replace("{dopisek}", "") + (f", {a.dopisek}" if a.dopisek else "")
        elif plik.exists():
            continue
        plik.parent.mkdir(parents=True, exist_ok=True)
        t = time.time()
        im = pipe(prompt=prompt, num_inference_steps=a.kroki, guidance_scale=0.0, width=w, height=h,
                  generator=torch.Generator().manual_seed(a.ziarno)).images[0]
        if typ == "produkty":
            im = im.resize((256, 256), resample=3)
        rozm = zapisz_webp(im, plik, kb)
        print(f"{typ}/{k}: {time.time() - t:.0f} s, {rozm // 1024} KB", flush=True)
    print(f"gotowe w {(time.time() - t0) / 60:.1f} min", flush=True)


if __name__ == "__main__":
    main()
