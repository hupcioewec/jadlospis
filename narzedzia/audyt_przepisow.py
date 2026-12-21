"""Szuka w krokach przepisów produktów, których brakuje w składnikach dania.

Użycie: python narzedzia/audyt_przepisow.py   (wypisuje braki; kod 1, gdy są)
"""
import json, re, sys
from pathlib import Path

# wzorzec w tekście kroków → klucz składnika (krotki: wszystkie akceptowane klucze)
WZORCE = [
    (r'\bbulion\w*|\bkost\w+ (?:bulion|rosoł)\w*|\bwywar\w*', ('bulion',)),
    (r'\bśmietan(?!k)\w*', ('smietana', 'smietanka', 'jogurt')),
    (r'\bśmietank\w*', ('smietanka', 'smietana')),
    (r'\bmle(?:ko|kiem|ka)\b(?!\s+kokos)', ('mleko', 'mleko_kokosowe')),
    (r'\bmleki?\w* kokos\w*', ('mleko_kokosowe',)),
    (r'\bmąk\w*', ('maka',)),
    (r'\bjaj(?:ko|ka|kiem|ek|ami)\b|\bżółtk\w*|\bbiałk(?:a|o) jaj', ('jajka',)),
    (r'\bkoncentrat\w*', ('koncentrat', 'pomidory_puszka')),
    (r'\bpassat\w*|\bprzecier\w*|\bpomidor\w* z puszki|\bpomidor\w* krojon\w*', ('pomidory_puszka', 'koncentrat')),
    (r'\bcytryn\w*', ('cytryna',)),
    (r'\bcukr\w*|\bcukier\b', ('cukier', 'miod')),
    (r'\bsos\w* sojow\w*', ('sos_sojowy',)),
    (r'\bmajonez\w*', ('majonez',)),
    (r'\bbułk\w* tart\w*|\bpanier\w*', ('bulka_tarta',)),
    (r'\bgrzank\w*|\bchleb\w*|\bpieczyw\w*|\bgrzan\w*', ('chleb', 'bulki')),
    (r'\bmasł\w*|\bmaśl\w*', ('maslo',)),
    (r'\bolej\w*|\boliw\w*|\bsmaż\w*|\bpodsmaż\w*|\bzeszkl\w*|\bobsmaż\w*|\brumień\w*|\bzrumień\w*', ('olej', 'maslo')),
    (r'\bser\w* żółt\w*|\bstart\w* ser\w*|\bparmezan\w*|\bgoud\w*', ('ser_zolty', 'mozzarella', 'feta')),
    (r'\bfet\w*\b(?<!fetor)', ('feta',)),
    (r'\bmozzarell\w*', ('mozzarella',)),
    (r'\btwar[oó]g\w*|\btwarożk\w*', ('twarog',)),
    (r'\bjogurt\w*', ('jogurt',)),
    (r'\bmi[oó]d\w*', ('miod',)),
    (r'\bczosn\w*', ('czosnek',)),
    (r'\bcebul\w*', ('cebula', 'por')),
    (r'\bmarch\w*', ('marchew', 'wloszczyzna', 'mrozone_warzywa')),
    (r'\bziemniak\w*', ('ziemniaki',)),
    (r'\bpieczark\w*', ('pieczarki',)),
    (r'\bpapryk\w*(?! słodk| ostr| wędzon| mielon)', ('papryka', 'mrozone_warzywa', 'przyprawy')),
    (r'\bszpinak\w*', ('szpinak',)),
    (r'\bpomidor\w*', ('pomidory', 'pomidory_puszka', 'koncentrat')),
    (r'\bogór\w*|\bogórk\w*', ('ogorek', 'ogorki_kiszone')),
    (r'\bryż\w*', ('ryz',)),
    (r'\bmakaron\w*', ('makaron', 'gnocchi')),
    (r'\bkasz\w*', ('kasza_gryczana', 'kasza_jaglana', 'kasza_peczak', 'kuskus')),
    (r'\bkapust\w*', ('kapusta_biala', 'kapusta_kiszona')),
    (r'\bsałat\w*', ('salata', 'ogorek', 'pomidory')),
]
# zdania, których nie traktujemy jako użycia produktu (np. „pokrój w kostkę”, bulion gotowany w przepisie z warzyw)
WYJATKI = [r'czosn\w* granul\w*', r'smaż na suchej patelni', r'ugotuj bulion z marchew', r'zahartuj śmietanę wywarem', r'wywar z (?:warzyw|pieczarek|grzybów)', r'jak (?:na|do) ', r'zamiast ']

def braki(przepis_skl: dict, kroki: list[str]) -> list[tuple[str, tuple]]:
    tekst = ' '.join(kroki).lower()
    for w in WYJATKI: tekst = re.sub(w + r'[^.;]*', ' ', tekst)
    out = []
    for wz, klucze in WZORCE:
        m = re.search(wz, tekst)
        if m and not any(k in przepis_skl for k in klucze):
            out.append((m.group(0), klucze))
    return out

if __name__ == '__main__':
    D = json.loads(Path(__file__).resolve().parents[1].joinpath('web/dane/tydzien.json').read_text(encoding='utf-8'))
    n = 0
    for id_, d in D['dania'].items():
        b = braki(d['skl'], d['kroki'])
        if b: n += 1; print(id_, '|', '; '.join(f'{t} → {k[0]}' for t, k in b))
    print('przepisów z brakami:', n); sys.exit(1 if n else 0)
