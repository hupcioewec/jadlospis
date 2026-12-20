// Skarbonka na czarną godzinę: tylko licznik, żadnych prawdziwych pieniędzy.
const r2 = v => Math.round(v * 100) / 100;

/** Dzień ISO + n dni. */
export const plusDni = (iso, n) => { const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

/** Paragony z tygodnia [start, start+7). */
export const paragonyTygodnia = (paragony, start) =>
  Object.values(paragony || {}).filter(p => p.data && p.data >= start && p.data < plusDni(start, 7));

/**
 * Reszta z tygodnia: (budżet jedzenia − wydane na jedzenie) [+ (budżet napojów − wydane na napoje), jeśli włączony].
 * Wydane z paragonów tygodnia; bez paragonów – z planu (szacunkowo).
 */
export function resztaTygodnia({ budzet, budzetNapoje = 0, paragony = [], planJedzenie = 0, planNapoje = 0, liczNapoje = true }) {
  const szac = paragony.length === 0;
  const wydJ = szac ? planJedzenie : paragony.reduce((a, p) => a + (+p.jedzenie || 0), 0);
  // bez budżetu na napoje (liczNapoje = false) napoje są tylko zliczane i nie wpływają na skarbonkę
  const wydN = !liczNapoje ? 0 : szac ? planNapoje : paragony.reduce((a, p) => a + (+p.napoje || 0), 0);
  if (!liczNapoje) budzetNapoje = 0;
  const roznica = r2((budzet - wydJ) + (budzetNapoje - wydN));
  return { wydJ: r2(wydJ), wydN: r2(wydN), szac, roznica, doWrzucenia: Math.max(0, roznica), przekroczono: Math.max(0, r2(-roznica)) };
}

/** Saldo: wpłaty i reszty tygodni na plus, wypłaty na minus. */
export const saldo = wpisy => r2(Object.values(wpisy || {}).reduce((a, w) => a + (w.typ === 'wyplata' ? -1 : 1) * (+w.kwota || 0), 0));

/**
 * Za ile tygodni cel będzie osiągnięty przy obecnym tempie (średnia wpłat netto na tydzień
 * od pierwszego wpisu). null, gdy brak tempa; 0, gdy cel już osiągnięty.
 */
export function prognoza(wpisy, cel, dzis = new Date().toISOString().slice(0, 10)) {
  const s = saldo(wpisy);
  if (!cel?.kwota) return null;
  if (s >= cel.kwota) return 0;
  const lista = Object.values(wpisy || {});
  if (!lista.length) return null;
  const pierwszy = lista.map(w => w.data).sort()[0];
  const tygodnie = Math.max(1, (new Date(dzis + 'T12:00') - new Date(pierwszy + 'T12:00')) / (7 * 864e5));
  const tempo = s / tygodnie;
  return tempo > 0 ? Math.ceil((cel.kwota - s) / tempo) : null;
}

/** Tygodnie do rozliczenia: wcześniejsze niż bieżący, zaplanowane i jeszcze nierozliczone (najstarsze pierwsze). */
export function doRozliczenia(tyg, rozliczone, biezacyStart) {
  return Object.keys(tyg || {}).filter(s => !rozliczone?.[s] && tyg[s]?.koszt && s < biezacyStart).sort();
}
