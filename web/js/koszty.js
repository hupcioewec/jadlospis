// Liczenie kosztów i listy zakupów (ta sama logika co w Pythonie: ZrodloCeny.koszt, koszt_dania_osobno).

/** Koszt kupienia q jednostek ze źródła z: [zł, kupiona ilość, liczba opakowań|null]. */
export function zrKoszt(z, q) {
  if (z.waga) {
    const b = Math.max(q, Math.min(150, z.opak));
    return [b * z.cena / z.opak, b, null];
  }
  const n = Math.max(Math.ceil(q / z.opak - 1e-9), z.min || 1);
  return [n * z.cena, n * z.opak, n];
}

/** Najtańsze źródło dla ilości q: {z, koszt, kupic, n} albo null. */
export function najtaniej(sk, q, wymusWage = 0) {
  let best = null;
  for (const z of sk.zr) {
    const [koszt, kupic, n] = zrKoszt(z, z.waga ? Math.max(q, wymusWage) : q);
    if (!best || koszt < best.koszt - 1e-9) best = { z, koszt, kupic, n };
  }
  return best;
}

/** Ilość w naturalnych jednostkach: nat = [gramów na sztukę, nazwa]. */
export function naturalna(nat, q) {
  if (!nat) return null;
  const szt = Math.max(1, Math.round(q / nat[0] + 0.25));
  let nazwa = nat[1];
  if (nazwa === 'główka') nazwa = szt === 1 ? 'główka' : (szt % 10 >= 2 && szt % 10 <= 4 && !(szt % 100 >= 12 && szt % 100 <= 14)) ? 'główki' : 'główek';
  return `${szt} ${nazwa}`;
}

export function fmtIlosc(q, j) {
  if (j === 'szt') return `${Math.ceil(q - 1e-9)} szt.`;
  const u = j === 'ml' ? ['ml', 'l'] : ['g', 'kg'];
  return q >= 1000 ? `${(q / 1000).toLocaleString('pl-PL', { maximumFractionDigits: 2 })} ${u[1]}` : `${Math.round(q)} ${u[0]}`;
}

export const zl = v => `${v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zł`;

/** Lista wybranych dań z wyboru tygodnia: [{dzien, id}] */
export function wybraneDania(dane, wybor) {
  const out = [];
  dane.dni.forEach((d, i) => {
    const w = wybor?.[i] || {};
    for (const id of [w.o, w.z, ...(w.x || [])]) if (id && dane.dania[id]) out.push({ dzien: i, id });
  });
  return out;
}

/** Potrzebne ilości składników dla wybranych dań. */
export function potrzeby(dane, dania, osoby, porcje) {
  const q = {};
  for (const { id } of dania) for (const [k, v] of Object.entries(dane.dania[id].skl)) q[k] = (q[k] || 0) + v * osoby * porcje;
  return q;
}

/**
 * Lista zakupów: [{k, nazwa, grupa, j, potrzeba, ilosc (tekst), zrodlo, koszt, bezPromo, dom}]
 * Koszt bez promocji = to samo kupione w „dowolnym sklepie”.
 */
/**
 * Lista zakupów. mam = { klucz: true/false } – co użytkownik ma w domu (nadpisuje domyślne „dom” ze składnika).
 * Produkt, który masz w domu, zostaje w swojej kategorii, ale nie wlicza się do kosztu.
 */
export function listaZakupow(dane, wybor, osoby, porcje, mam = {}, zapas = {}) {
  const q = potrzeby(dane, wybraneDania(dane, wybor), osoby, porcje);
  const lista = [];
  for (const [k, ile] of Object.entries(q)) {
    const sk = dane.skladniki[k];
    if (!sk) continue;
    // zapas[k]: ile było w spiżarni przed tym tygodniem (true = produkt „mam/nie mam” bez ilości)
    const zp = zapas[k] === true ? Infinity : Math.max(0, +zapas[k] || 0);
    const wDomu = !!mam[k] || zp >= ile - 1e-9;   // domyślnie nic nie jest „w domu”
    const grupa = sk.grupa === 'Masz w domu' ? 'Suche produkty' : sk.grupa;
    if (wDomu || !sk.zr.length) {
      lista.push({ k, nazwa: sk.nazwa, grupa, j: sk.j, potrzeba: ile, ilosc: naturalna(sk.naturalne, ile) || fmtIlosc(ile, sk.j), koszt: 0, bezPromo: 0, dom: wDomu, bezCeny: !sk.zr.length, img: sk.img, kupic: 0, zSpiz: wDomu ? Math.min(zp, ile) : 0 });
      continue;
    }
    const ileK = ile - zp;   // część jest w spiżarni: kupujemy tylko resztę
    const b = najtaniej(sk, ileK);
    const baza = sk.zr.filter(z => !z.promo);
    const bezPromo = baza.length ? zrKoszt(baza[0], ileK)[0] : b.koszt;
    const nat = naturalna(sk.naturalne, ileK);
    const ilosc = b.n != null
      ? (nat && b.z.opak >= 1000 && sk.j === 'g' ? nat : `${b.n} opak.${b.z.opak && sk.j !== 'szt' ? ` (${fmtIlosc(b.n * b.z.opak, sk.j)})` : ''}`)
      : (nat || fmtIlosc(b.kupic, sk.j));
    lista.push({ k, nazwa: sk.nazwa, grupa, j: sk.j, potrzeba: ile, ilosc, zrodlo: b.z, koszt: b.koszt,
                 bezPromo: Math.max(bezPromo, b.koszt), dom: false, img: sk.img, kupic: b.kupic, zSpiz: zp });
  }
  return lista.sort((a, b) => a.nazwa.localeCompare(b.nazwa, 'pl'));
}

export const SPIZARNIA = new Set(['olej', 'przyprawy', 'cukier', 'maka', 'sos_sojowy', 'miod', 'bulka_tarta', 'majonez']);
/** Produkty, przy których w spiżarni liczy się tylko „mam / nie mam” (bez ilości). */
export const BEZ_ILOSCI = new Set([...SPIZARNIA, 'sol', 'ocet', 'koncentrat', 'bulion', 'czosnek_granulowany', 'przyprawy']);
/** Najniższa cena za jednostkę (g/ml/szt) składnika. */
export const cenaJedn = sk => Math.min(...(sk?.zr || []).map(z => z.cena / z.opak).concat([Infinity]));
/** Ile mniej trzeba wydać na danie dzięki spiżarni: spiz = { klucz: ilość | true }. */
export function oszczednoscSpizarni(dane, id, osoby, porcje, spiz = {}) {
  let x = 0;
  for (const [k, v] of Object.entries(dane.dania[id].skl)) {
    const s = spiz[k], c = cenaJedn(dane.skladniki[k]);
    if (!s || !Number.isFinite(c)) continue;
    const q = v * osoby * porcje;
    x += (s === true ? q : Math.min(q, +s || 0)) * c;
  }
  return x;
}

/** Cena dania, gdyby robić tylko to danie: całe opakowania, warzywa na wagę min. 500 g. */
export function kosztDaniaOsobno(dane, id, osoby, porcje) {
  let suma = 0, zuzyte = 0;
  for (const [k, v] of Object.entries(dane.dania[id].skl)) {
    const sk = dane.skladniki[k];
    if (!sk || !sk.zr.length) continue;
    const q = v * osoby * porcje;
    // produkty na długo (olej, przyprawy, mąka…): do ceny dania tylko zużyta część, a nie całe opakowanie
    if (SPIZARNIA.has(k)) { const c = Math.min(...sk.zr.map(z => z.cena / z.opak)) * q; suma += c; zuzyte += c; continue; }
    suma += najtaniej(sk, q, sk.j === 'g' ? 500 : 0).koszt;
    zuzyte += q * Math.min(...sk.zr.filter(z => (z.min || 1) === 1).map(z => z.cena / z.opak).concat([Infinity]));
  }
  return { suma, zuzyte: Number.isFinite(zuzyte) ? zuzyte : 0 };
}

/** Koszt napojów dodanych do listy. */
export const kosztNapojow = napoje => Object.values(napoje || {}).reduce((a, n) => a + n.cena * (n.szt || 1), 0);
