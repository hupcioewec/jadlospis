# FoodBalance — tygodniowy jadłospis bez mięsa z promocji

Aplikacja pobiera aktualne promocje z **Netto i Biedronki**, a potem układa
**jadłospis na cały tydzień** (śniadanie, obiad, kolacja) dla wybranej liczby osób tak,
żeby zmieścić się w budżecie i jeść smacznie. Na koniec daje **listę zakupów z podziałem na sklepy**
i pokazuje, ile oszczędzasz dzięki promocjom.

## Uruchomienie

```bash
python -m venv .venv
.venv\Scripts\activate            # Windows  (Linux/Mac: source .venv/bin/activate)
pip install -r requirements.txt

streamlit run app.py              # interfejs w przeglądarce
```

albo z wiersza poleceń:

```bash
python -m jadlospis pobierz                       # pobiera promocje (zapis w ~/.cache/apka-jadlospis)
python -m jadlospis uloz --budzet 250 --osoby 2   # układa jadłospis i listę zakupów
python -m jadlospis uloz --budzet 250 --osoby 2 --ziarno 3   # inny wariant
```

Bez pobierania aplikacja działa na **przykładowych, prawdziwych promocjach z 18.12.2026**
(`jadlospis/dane/przykladowe_promocje.json`).

### Biedronka (za darmo, lokalne OCR)

Biedronka publikuje gazetki wyłącznie jako obrazki. Domyślnie ceny czyta z nich darmowy
lokalny OCR (`easyocr`, na procesorze, ok. 1 min na stronę; pierwsze uruchomienie pobiera modele).
Brane są tylko najnowsze gazetki, maksymalnie 40 stron. Obrazy i wyniki OCR są zapamiętywane
w `~/.cache/apka-jadlospis/biedronka_ocr`, więc drugi raz ta sama strona nie jest czytana.
OCR czasem myli ceny, dlatego cena jest sprawdzana z ceną za 100 g z gazetki, a oferty
bez gramatury są pomijane.

Płatna, dokładniejsza alternatywa: `set JADLOSPIS_BIEDRONKA=claude` (odczyt modelem Claude,
wymaga konta w Claude Console: `ant auth login` albo `ANTHROPIC_API_KEY`).

## Skąd są dane

| Sklep | Źródło | Uwagi |
|---|---|---|
| Netto | API platformy Tjek, z której korzysta `netto.pl/gazetka-netto` | wszystkie gazetki spożywcze |
| Biedronka | obrazy gazetek z `biedronka.pl/pl/gazetki` → lokalne OCR (easyocr) | za darmo, ok. 1 min/stronę |

## Jak działa układanie jadłospisu

1. **Dopasowanie promocji do składników** (`dopasowanie.py`): każdy z 60 składników ma wzorce słów
   (np. „kurczak pierś”) i słowa wykluczające (np. „gotowany”, „dla psa”). Oferta zamieniana jest na
   cenę za gram/ml/sztukę; towar ważony (np. „1 kg luzem”) można kupić w dowolnej ilości,
   paczkowany tylko w pełnych opakowaniach.
2. **Koszt planu = koszt listy zakupów**: ilości z wszystkich dań są sumowane i zaokrąglane w górę
   do opakowań. Dzięki temu plan, który zużywa resztę opakowania w innym daniu, jest tańszy.
   Dla każdego składnika wybierane jest najtańsze źródło (promocja w którymś sklepie albo zwykła cena).
3. **Funkcja celu**: suma ocen smaku dań − waga oszczędności × koszt na osobę − kary
   (przekroczenie budżetu, powtarzanie dań, to samo mięso dzień po dniu, za dużo obiadów bez mięsa).
4. **Optymalizacja**: wyżarzanie symulowane (simulated annealing) z kilku losowych startów;
   ruch = podmiana dania w jednym posiłku, koszt przeliczany przyrostowo. Ok. 1 s na plan.

## Pliki

- `jadlospis/dane/przepisy.json` – 42 przepisy (ilości na porcję, ocena 1–5, kroki). Łatwo dopisać własne.
- `jadlospis/dane/skladniki.json` – składniki, typowe ceny poza promocją, wzorce dopasowania.
- `jadlospis/scrapers/` – pobieranie promocji z każdego sklepu.
- `jadlospis/planer.py` – algorytm układania jadłospisu.
- `app.py` – interfejs Streamlit, `tests/` – testy (`python -m pytest`).

## Ograniczenia prototypu

- Ceny „poza promocją” w `skladniki.json` są szacunkowe (grudzień 2026) – warto je poprawić.
- Limity promocji (np. „max 3 opak. na kupon”, „przy zakupie 3 szt.”) są pokazywane, ale nie liczone.
- Starsze gazetki Biedronki w formacie flexpaper są pomijane.

## Apka na telefon: FoodBalance (PWA)

Folder `web/` to apka webowa (bez sklepu z aplikacjami), hostowana za darmo na GitHub Pages.
Dwie osoby w jednym domu widzą te same dania, listę zakupów, budżety i paragony (Firebase Realtime Database,
plan darmowy, logowanie anonimowe). Bez internetu apka działa na ostatniej kopii i wysyła zmiany po połączeniu.

- **Jadłospis**: na każdy dzień drugie danie (🔄 przełącza 5 propozycji) i zupa (3 propozycje, można usunąć),
  budżet tygodniowy i osobny budżet na napoje zero, „Dopełnij do 150 zł”, wielkość porcji.
- **Zakupy**: lista po kategoriach do odhaczania, najtańszy sklep, ilości w naturalnych jednostkach, udostępnianie.
  Napoje zero z gazetek można dodać przyciskiem „Dodaj”.
- **Przepisy**: wszystkie dania ze zdjęciami (wygenerowane przez AI) i filtr zupy/drugie dania.
- **Paragony**: zdjęcie albo e-paragon PDF, odczyt w przeglądarce (Tesseract.js), sprawdzenie sumy z „Suma PLN”,
  zapis wydatków, automatyczne odhaczenie kupionych pozycji i zapamiętanie skrótów z paragonu.
- **Ustawienia (⚙️)**: budżety, liczba osób, zaproszenie drugiej osoby (link lub kod).

Co tydzień: dwuklik na `aktualizuj.bat` (pobiera promocje, tworzy `web/dane/tydzien.json`, wysyła na GitHub).

Instalacja na telefonie:
- **Android (Chrome)**: otwórz adres apki → menu ⋮ → „Zainstaluj aplikację” (albo „Dodaj do ekranu głównego”).
- **iPhone (Safari)**: otwórz adres apki → przycisk Udostępnij → „Do ekranu początkowego” → Dodaj.
- Druga osoba: w apce pierwszej osoby ⚙️ → „Zaproś drugą osobę” → wyślij link; po otwarciu linku potwierdź dołączenie.

Pliki: `firebase-config.json` (publiczny config web, nie sekret; dostęp chronią reguły `database.rules.json`),
`narzedzia/obrazki.py` (zdjęcia dań i ikony lokalnie przez SDXL-Turbo na CPU, `requirements-obrazki.txt`),
`web/tests/index.html` (testy JS parsera i kosztów: otwórz w przeglądarce przez lokalny serwer).

### Zdjęcia dań i skany paragonów (darmowy plan Firebase Spark)

Firebase Storage wymaga płatnego planu, więc obrazy trzymamy w Realtime Database, w osobnej gałęzi
`households/{hid}/pliki/{id}` (base64). Apka subskrybuje tylko gałęzie z danymi (`tyg`, `paragony`, `ust`…),
a obrazy pobiera dopiero, gdy są na ekranie.

- zdjęcie dania: zmniejszone w przeglądarce do maks. 1000 px, JPEG ok. 100–140 KB (bez EXIF/GPS);
- skan paragonu: szarość, szerokość maks. 900 px, ok. 80–160 KB na stronę.

Szacunek: 3 paragony i 2 zdjęcia tygodniowo to ok. 0,7 MB/tydz., ok. 35 MB rocznie: daleko od limitu
1 GB miejsca. Pobrania (limit 10 GB/mies.) rosną tylko przy oglądaniu obrazów: każde otwarcie to ok. 0,1–0,2 MB.
