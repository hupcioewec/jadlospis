// Tryb gotowania: pomocnicze funkcje (bez DOM-u, łatwe do testów) + minutniki, dźwięk, blokada wygaszania ekranu.

/** Czasy (w minutach) wymienione w kroku przepisu, np. „gotuj 15 min”, „3–4 minuty”, „1 godz.”. */
export function czasyKroku(tekst) {
  const out = [];
  for (const m of String(tekst).matchAll(/(\d+)(?:\s*[–-]\s*(\d+))?\s*(min|godz)/gi)) {
    let v = +(m[2] || m[1]);
    if (/godz/i.test(m[3])) v *= 60;
    if (v > 0 && v <= 240 && !out.includes(v)) out.push(v);
  }
  return out;
}

/** 125 s → „2:05”, 3725 s → „1:02:05”. */
export function fmtCzas(s) {
  s = Math.max(0, Math.round(s));
  const g = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0');
  return g ? `${g}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
}

// ---------- minutniki ----------
export const minutniki = [];          // { id, opis, min, koniec, dzwoni }
let audio = null, tik = null, naZmiane = () => {};

/** Odblokowanie dźwięku: musi się stać przy dotknięciu (iPhone gra dźwięk tylko po geście użytkownika). */
function odblokujDzwiek() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
  } catch { audio = null; }
}

export function dzwonek() {
  try { navigator.vibrate?.([400, 150, 400, 150, 800]); } catch { /* iPhone nie wibruje z przeglądarki */ }
  if (!audio) return;
  const t0 = audio.currentTime;
  for (let i = 0; i < 6; i++) {
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = 'sine'; o.frequency.value = i % 2 ? 660 : 880;
    g.gain.setValueAtTime(0.0001, t0 + i * 0.35);
    g.gain.exponentialRampToValueAtTime(0.35, t0 + i * 0.35 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.35 + 0.3);
    o.connect(g).connect(audio.destination);
    o.start(t0 + i * 0.35); o.stop(t0 + i * 0.35 + 0.32);
  }
}

export function ustawPowiadamianie(fn) { naZmiane = fn; }

export function dodajMinutnik(min, opis) {
  odblokujDzwiek();
  minutniki.push({ id: Math.random().toString(36).slice(2, 8), opis, min, koniec: Date.now() + min * 60000, dzwoni: false });
  if (!tik) tik = setInterval(krok, 1000);
  naZmiane();
}

export function usunMinutnik(id) {
  const i = minutniki.findIndex(m => m.id === id);
  if (i >= 0) minutniki.splice(i, 1);
  if (!minutniki.length) { clearInterval(tik); tik = null; }
  naZmiane();
}

function krok() {
  const teraz = Date.now();
  for (const m of minutniki) if (!m.dzwoni && m.koniec <= teraz) { m.dzwoni = true; dzwonek(); naZmiane(m); }
  // dzwoniący przypominają się co 10 s, aż ktoś je wyłączy
  for (const m of minutniki) if (m.dzwoni && Math.floor((teraz - m.koniec) / 1000) % 10 === 9) dzwonek();
  naZmiane();
}

// ---------- ekran nie gaśnie ----------
let blokada = null, chce = false;
export async function nieGasEkranu(wl) {
  chce = wl;
  try {
    if (wl && !blokada && navigator.wakeLock) { blokada = await navigator.wakeLock.request('screen'); blokada.addEventListener?.('release', () => { blokada = null; }); }
    if (!wl && blokada) { await blokada.release(); blokada = null; }
  } catch { blokada = null; /* brak wsparcia lub oszczędzanie baterii: trudno */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && chce) nieGasEkranu(true); });
