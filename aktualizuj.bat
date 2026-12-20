@echo off
rem Cotygodniowa aktualizacja apki "Tydzien za 150": promocje -> dane -> GitHub Pages.
rem Uruchom dwuklikiem albo z terminala w folderze projektu.
cd /d "%~dp0"
echo [1/4] Pobieram promocje Netto i Biedronki (odczyt gazetki Biedronki trwa kilkanascie minut)...
".venv\Scripts\python.exe" -m jadlospis pobierz --sklepy Netto Biedronka || goto blad
echo [2/4] Zapisuje dane tygodnia dla apki...
".venv\Scripts\python.exe" -m jadlospis eksport || goto blad
echo [3/4] Odswiezam wersje apki (telefony pobiora nowe dane)...
".venv\Scripts\python.exe" -c "import re,datetime,pathlib;p=pathlib.Path('web/sw.js');t=p.read_text(encoding='utf-8');p.write_text(re.sub(r\"const WERSJA = '[^']*'\",\"const WERSJA = 't150-\"+datetime.datetime.now().strftime('%%Y%%m%%d%%H%%M')+\"'\",t),encoding='utf-8')" || goto blad
echo [4/4] Wysylam na GitHub...
git add web
git commit -m "Dane tygodnia %date%" || echo Brak zmian do wyslania.
git push || goto blad
echo Gotowe. Apka zaktualizuje sie na telefonach przy nastepnym otwarciu.
pause
exit /b 0
:blad
echo Cos poszlo nie tak - przeczytaj komunikat powyzej.
pause
exit /b 1
