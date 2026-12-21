// Pula propozycji na tydzień i rozkładanie wybranych dań na dni.
import { najtaniej, kosztDaniaOsobno, oszczednoscSpizarni } from './koszty.js';

/** Jaka część kupowanych składników dania jest w promocji (0–1). */
export function udzialPromo(D, id, osoby = 2, porcje = 1) {
  const skl = Object.entries(D.dania[id].skl).filter(([k]) => D.skladniki[k] && !D.skladniki[k].dom && D.skladniki[k].zr.length);
  if (!skl.length) return 0;
  return skl.filter(([k, v]) => najtaniej(D.skladniki[k], v * osoby * porcje)?.z.promo).length / skl.length;
}

/** Premia za dania ze spiżarni: 6 zł oszczędności = +1 pkt (więcej niż ♥ ulubione), najwyżej +1,5. */
export const premiaSpizarni = zl => Math.min(1.5, zl / 6);

/** ok. 20 drugich dań + 10 zup: ulubione, promocje, ocena, cena, spiżarnia, różnorodność (białko).
 *  spiz = { składnik: ilość } – co macie w domu (bez przypraw i oleju); obniża cenę i daje premię. */
/** pilne = { składnik: dni do końca ważności }: danie, które je zużyje, dostaje premię (+0,6 za produkt, najwyżej +1,5). */
export const premiaPilnych = (D, id, pilne = {}) => Math.min(1.5, 0.6 * Object.keys(D.dania[id].skl).filter(k => k in pilne).length);
export function ulozPule(D, osoby = 2, porcje = 1, ulubione = {}, ileObiadow = 20, ileZup = 10, spiz = {}, pilne = {}) {
  const wybierz = (ids, ile) => {
    const ocen = Object.fromEntries(ids.map(id => {
      const zSpiz = oszczednoscSpizarni(D, id, osoby, porcje, spiz);
      return [id, D.dania[id].ocena + (ulubione[id] ? 0.8 : 0) + udzialPromo(D, id, osoby, porcje)
        - Math.max(0, kosztDaniaOsobno(D, id, osoby, porcje).suma - zSpiz) / 40 + premiaSpizarni(zSpiz) + premiaPilnych(D, id, pilne)];
    }));
    const out = [], ileB = {};
    const reszta = new Set(ids);
    while (out.length < ile && reszta.size) {
      let best = null, bs = -Infinity;
      for (const id of reszta) {
        const s = ocen[id] - 0.35 * (ileB[D.dania[id].bialko] || 0);
        if (s > bs || (s === bs && id < best)) { bs = s; best = id; }
      }
      out.push(best); reszta.delete(best);
      const b = D.dania[best].bialko; ileB[b] = (ileB[b] || 0) + 1;
    }
    return out;
  };
  const ids = Object.keys(D.dania);
  return { obiady: wybierz(ids.filter(id => D.dania[id].typ === 'obiad'), ileObiadow), zupy: wybierz(ids.filter(id => D.dania[id].typ === 'zupa'), ileZup) };
}

/** Kara za ułożenie: psujące się później, długie dania w tygodniu, to samo białko dzień po dniu; premia za wspólne świeże składniki obok siebie. */
export function karaUlozenia(D, kolejnosc, pilne = {}) {
  let k = 0;
  kolejnosc.forEach((id, i) => {
    if (!id) return;
    const r = D.dania[id];
    k += (r.psujace?.length || 0) * i;
    // produkty ze spiżarni z kończącą się datą: danie jak najwcześniej (tym mocniej, im krótszy termin)
    for (const s of Object.keys(r.skl)) if (s in pilne) k += i * (8 - Math.min(5, pilne[s]));
    if (r.czas >= 60 && !D.dni[i]?.weekend) k += 6;
    const nast = kolejnosc[i + 1];
    if (nast) {
      const r2 = D.dania[nast];
      if (r.bialko && r.bialko === r2.bialko) k += 5;
      k -= 0.75 * (r.psujace || []).filter(x => (r2.psujace || []).includes(x)).length;
    }
  });
  return k;
}

function* permutacje(a, n = a.length) {
  if (n <= 1) { yield a.slice(); return; }
  for (let i = 0; i < n; i++) {
    yield* permutacje(a, n - 1);
    const j = n % 2 ? 0 : i;
    [a[n - 1], a[j]] = [a[j], a[n - 1]];
  }
}

/** Rozkłada do 7 drugich dań i do 7 zup na dni tygodnia. Zwraca [{o, z, x}] dla każdego dnia. */
export function rozloz(D, obiady, zupy = [], pilne = {}) {
  const n = D.dni.length;
  const sloty = [...obiady.slice(0, n), ...Array(Math.max(0, n - obiady.length)).fill(null)];
  let best = sloty.slice(), bk = Infinity;
  for (const p of permutacje(sloty.slice())) {
    const k = karaUlozenia(D, p, pilne) + p.reduce((a, id, i) => a + (id ? 0 : (n - i) * 0.01), 0);   // puste dni na koniec
    if (k < bk - 1e-9) { bk = k; best = p; }
  }
  // zupy: te ze świeżymi składnikami wcześniej; najpierw dni, w które jest już drugie danie
  const ileP = id => Object.keys(D.dania[id].skl).filter(s => s in pilne).length;
  const z = zupy.slice(0, n).sort((a, b) => ileP(b) - ileP(a) || (D.dania[b].psujace?.length || 0) - (D.dania[a].psujace?.length || 0) || a.localeCompare(b));
  const dniZ = [...Array(n).keys()].sort((a, b) => (!best[a]) - (!best[b]) || a - b);
  const plan = best.map(o => ({ o, z: null, x: [] }));
  z.forEach((id, i) => { plan[dniZ.slice(0, z.length).sort((a, b) => a - b)[i]].z = id; });
  return plan;
}
