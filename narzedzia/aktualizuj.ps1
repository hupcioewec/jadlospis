# Cotygodniowa aktualizacja promocji: odczyt gazetek Biedronki + Netto, eksport, testy, push danych.
# Uruchamiane z Harmonogramu zadań („Tydzień za 150 – aktualizacja gazetek”). -BezPusha = próba na sucho.
param([switch]$BezPusha)
$ErrorActionPreference = 'Continue'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
New-Item -ItemType Directory -Force logi | Out-Null
$log = Join-Path $root ("logi\aktualizacja_{0:yyyy-MM-dd}.log" -f (Get-Date))
function Zapisz($t) { $l = "$(Get-Date -Format HH:mm:ss) $t"; Write-Host $l; Add-Content -Path $log -Value $l -Encoding utf8 }
$env:PYTHONIOENCODING = 'utf-8'
$py = Join-Path $root '.venv\Scripts\python.exe'
Zapisz "=== start (BezPusha=$BezPusha) ==="

$wyj = & $py -m jadlospis pobierz --sklepy Netto Biedronka 2>&1 | ForEach-Object { "$_" }
$wyj | Out-File -Append -Encoding utf8 $log
$m = $wyj | Select-String 'Biedronka:\s*(\d+)\s*ofert' | Select-Object -Last 1
$n = if ($m) { [int]$m.Matches[0].Groups[1].Value } else { 0 }
Zapisz "Biedronka: $n ofert"
if ($n -lt 60) { Zapisz "STOP: podejrzanie mało ofert (< 60), nie wysyłam."; exit 1 }

& $py -m jadlospis eksport 2>&1 | ForEach-Object { "$_" } | Out-File -Append -Encoding utf8 $log
& $py -m pytest -q 2>&1 | Select-Object -Last 3 | ForEach-Object { "$_" } | Out-File -Append -Encoding utf8 $log
if ($LASTEXITCODE -ne 0) { Zapisz "STOP: testy nie przeszły, nie wysyłam."; exit 1 }

git diff --quiet -- web/dane/tydzien.json
if ($LASTEXITCODE -eq 0) { Zapisz "Dane bez zmian, nic do wysłania."; exit 0 }
if ($BezPusha) { Zapisz "Na sucho: dane się zmieniły, ale nie wysyłam."; git checkout -- web/dane/tydzien.json; exit 0 }

$sw = Join-Path $root 'web\sw.js'
(Get-Content $sw -Raw) -replace "const WERSJA = '[^']*';", ("const WERSJA = 't150-d{0:yyyyMMdd}';" -f (Get-Date)) | Set-Content -NoNewline -Encoding utf8 $sw
git add web/dane/tydzien.json web/sw.js
git commit -q -m ("Promocje na tydzień od {0:d.MM.yyyy} (Biedronka: $n ofert)" -f (Get-Date))
for ($i = 1; $i -le 4; $i++) { git push -q origin main 2>&1 | Out-File -Append -Encoding utf8 $log; if ($LASTEXITCODE -eq 0) { break }; Start-Sleep ($i * 10) }
if ($LASTEXITCODE -ne 0) { Zapisz "BŁĄD: push się nie udał."; exit 1 }
Zapisz "Wysłano. Strona odświeży się za ok. 1 min."
