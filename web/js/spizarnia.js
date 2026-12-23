// Spiżarnia: pomocnicze funkcje bez DOM-u (łatwe do testów).
const normTxt = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');

/** Zgadywanie półki i ikonki po nazwie własnego produktu. */
export function zgadnijWlasny(nazwa) {
  const n = normTxt(nazwa);
  const reg = [[/^(cola|pepsi|woda|sok|napoj|piwo|lemoniad|energet|oranzad|fanta|sprite|tymbark|kubus|herbata mrozona|ice tea|kompot)|\b(cola|pepsi|woda|sok|napoj|piwo|lemoniada|energetyk|oranzada|dzik|tiger|oshee|4move|black|hellena|frugo|kinley|mirinda|7up|lipton|nestea|cisowianka|muszynianka|kropla|zywiec zdroj|red ?bull|monster|powerade|izotonik)\b/, 'napoje', '🥤'], [/ser|mozzar|feta|parmez/, 'lodowka', '🧀'], [/mlek|jogurt|kefir|smietan|maslank/, 'lodowka', '🥛'], [/masl/, 'lodowka', '🧈'], [/jaj/, 'lodowka', '🥚'],
    [/jabl|grusz|banan|owoc|cytry|pomarancz|winogr|sliw/, 'warzywa', '🍎'], [/pomidor/, 'warzywa', '🍅'], [/marchew|warzyw|burak|seler|pietrusz/, 'warzywa', '🥕'], [/salat|szpinak|kapust|natk|koper/, 'warzywa', '🥬'],
    [/chleb|bulk|bagiet|tortill/, 'suche', '🍞'], [/makaron|spaghet|penne/, 'suche', '🍝'], [/kasz|maka|platk|ryz|musli|otrebi/, 'suche', '🌾'], [/orzech|migdal|nasion|pestk/, 'suche', '🥜'],
    [/czekol|baton|cukierk/, 'suche', '🍫'], [/ciast|herbatnik|wafl/, 'suche', '🍪'], [/miod|dzem|konfitur|syrop/, 'przyprawy', '🍯'], [/oliw|olej|ocet/, 'przyprawy', '🫒'],
    [/przypraw|sol|pieprz|curry|papryk|ziol|oregano|bazyli|cynamon/, 'przyprawy', '🧂'], [/puszk|konserw|sos|ketchup|musztard|koncentr/, 'suche', '🥫']];
  for (const [r, polka, emoji] of reg) if (r.test(n)) return { polka, emoji };
  return { polka: 'suche', emoji: '🫙' };
}

/** Domyślny termin ważności świeżego produktu w dniach (null = produkt suchy, bez daty).
 *  {k, grupa} dla składnika z listy albo {polka} dla własnego produktu. */
const DNI_SKL = { pieczarki: 4, salata: 4, szpinak: 4, natka: 5, koperek: 5, ogorek: 6, pomidory: 6, cukinia: 7, papryka: 7, brokul: 5, kalafior: 6,
  ziemniaki: 21, cebula: 30, czosnek: 30, marchew: 21, buraki: 21, kapusta: 14, kapusta_kiszona: 14, ogorki_kiszone: 14, dynia: 30, bataty: 14, jablka: 21,
  jajka: 21, mleko: 6, smietana: 10, jogurt: 10, twarog: 7, mozzarella: 5, feta: 14, ser_zolty: 21, maslo: 30, tofu: 10, chleb: 3, bulki: 3, tortille: 14 };
export function domyslneDniWaznosci({ k, grupa, polka, nazwa } = {}) {
  if (k && k in DNI_SKL) return DNI_SKL[k];
  if (polka === 'napoje') return nazwa && /tlocz|swiez|wyciskan|smoothie/.test(normTxt(nazwa)) ? 5 : null;
  if (polka) return polka === 'lodowka' || polka === 'warzywa' ? 7 : null;
  if (grupa === 'Pieczywo') return 3;
  if (grupa === 'Nabiał i jajka' || grupa === 'Owoce i warzywa') return 7;
  if (grupa === 'Mrożonki') return 90;
  return null;
}
/** Liczba dni od daty a do b (YYYY-MM-DD). */
export function dniMiedzy(a, b) {
  return Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
}

/** Ikonka napoju (bez logo marek) po nazwie z gazetki albo paragonu. */
export function ikonaNapoju(nazwa) {
  const n = normTxt(nazwa);
  const r = [[/energ|\bpower\b|monster|red ?bull|\bburn\b|tauryn|taurin/, 'energetyk'], [/piwo|radler|lager/, 'piwo0'], [/cola|pepsi/, 'cola'], [/herbat|ice ?tea|lipton/, 'herbata'],
    [/woda|cisowian|zywiec zdr|muszyn|nalecz/, 'woda'], [/pomarancz|orange/, 'pomaranczowy'], [/jabl/, 'sok_jablko'], [/sok|nektar|tymbark|kubus/, 'sok']];
  for (const [re, x] of r) if (re.test(n)) return `img/produkty/napoj_${x}.webp`;
  return 'img/produkty/napoj_napoj.webp';
}
/** Czy dwie nazwy napoju (z listy i z paragonu) to ten sam produkt: wspólne słowo ≥ 4 litery, nie ogólne. */
export function podobneNazwy(a, b) {
  const OGOLNE = new Set(['napoj', 'gazowany', 'niegazowany', 'zero', 'cukru', 'butelka', 'puszka', 'woda', 'mineralna', 'smakowy', 'owocowy', 'lub']);
  const slowa = s => new Set(normTxt(s).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length >= 4 && !OGOLNE.has(w)));
  const A = slowa(a); for (const w of slowa(b)) if (A.has(w)) return true;
  return false;
}

// ---------- napoje: rodzaj + pojemność ----------
/** Rodzaje napojów do spiżarni (jedna pozycja na rodzaj; pojemności osobno). Kolejność = pierwszeństwo dopasowania. */
export const RODZAJE_NAPOJOW = [
  ['cola_zero', 'Cola zero', /(coca|cola)\b.*\bzero|zero.*\bcola/, 'cola'],
  ['pepsi_zero', 'Pepsi zero', /pepsi.*(zero|max)/, 'cola'],
  ['cola', 'Cola', /coca|\bcola\b/, 'cola'],
  ['pepsi', 'Pepsi', /pepsi/, 'cola'],
  ['energetyk', 'Energetyk', /energ|\bpower\b|monster|red ?bull|\bburn\b|tauryn|taurin/, 'energetyk'],
  ['piwo0', 'Piwo 0%', /piwo|radler|lager/, 'piwo0'],
  ['herbata', 'Herbata mrożona', /herbat|ice ?tea|lipton/, 'herbata'],
  ['woda_gaz', 'Woda gazowana', /^(?!.*niegaz).*woda.*(gazowan|musuj|\bgaz\b)/, 'woda'],
  ['woda', 'Woda niegazowana', /woda|cisowian|zywiec zdr|muszyn|nalecz/, 'woda'],
  ['sok_pomaranczowy', 'Sok pomarańczowy', /(sok|nektar)\b.*(pomarancz|orange)|(pomarancz|orange)\w* (sok|nektar)\b/, 'pomaranczowy'],
  ['sok_jablkowy', 'Sok jabłkowy', /(sok|nektar)\b.*jabl|jabl\w* (sok|nektar)\b/, 'sok_jablko'],
  ['sok', 'Sok / nektar', /sok|nektar|tymbark|kubus|smoothie/, 'sok'],
  ['izotonik', 'Napój izotoniczny', /izoton|isoton|powerade/, 'napoj'],
  ['gazowany', 'Napój gazowany', /oranzad|fanta|sprite|mirinda|7up|lemoniad|gazowan|tonik|tonic/, 'napoj'],
];
export const POJEMNOSCI = [330, 500, 850, 1000, 1500, 2000, 2250];
/** Rodzaj napoju po nazwie: {id, nazwa, img} albo null (nieznany). */
export function rodzajNapoju(nazwa) {
  const n = normTxt(nazwa);
  for (const [id, nz, re, ik] of RODZAJE_NAPOJOW) if (re.test(n)) return { id, nazwa: nz, img: `img/produkty/napoj_${ik}.webp` };
  return null;
}
/** Pojemność w ml z nazwy, np. „1,5L”, „0.33 l”, „500ml” (null, gdy brak). */
export function pojemnoscZNazwy(nazwa) {
  const m = String(nazwa).match(/(\d+(?:[.,]\d+)?)\s*(ml|l)\b/i);
  if (!m) return null;
  const v = parseFloat(m[1].replace(',', '.')) * (/^ml$/i.test(m[2]) ? 1 : 1000);
  return v >= 100 && v <= 10000 ? Math.round(v) : null;
}
/** 330 → „0,33 l”, 1500 → „1,5 l”. */
export const fmtPoj = ml => `${(ml / 1000).toLocaleString('pl-PL', { maximumFractionDigits: 2 })} l`;
/** {"330": 4, "1500": 2} → „2×1,5 l + 4×0,33 l” (większe najpierw). */
export function metkaNapoju(v) {
  if (!v || typeof v !== 'object') return typeof v === 'number' ? `${v} szt.` : 'jest';
  const e = Object.entries(v).filter(([, n]) => n > 0).sort((a, b) => b[0] - a[0]);
  return e.length ? e.map(([ml, n]) => `${n}×${fmtPoj(+ml)}`).join(' + ') : 'brak';
}
/** Ile sztuk napoju łącznie. */
export const sztukNapoju = v => !v ? 0 : v === true ? 1 : typeof v === 'number' ? v : Object.values(v).reduce((a, n) => a + (+n || 0), 0);

// ---------- własne emoji ----------
const RE_EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;
/** Pierwsze emoji z wpisanego tekstu (cały grafem: z ZWJ, odcieniem skóry, flagą), albo null. */
export function pierwszeEmoji(tekst) {
  const s = String(tekst || '').trim(); if (!s) return null;
  const grafemy = typeof Intl !== 'undefined' && Intl.Segmenter
    ? [...new Intl.Segmenter('pl', { granularity: 'grapheme' }).segment(s)].map(x => x.segment)
    : s.match(/(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*|.)/gu) || [];
  return grafemy.find(g => RE_EMOJI.test(g)) || null;
}
/** Lista proponowanych własnych emoji: nowe na początek, bez powtórek, najwyżej 24. */
export const dodajDoListyEmoji = (lista, e) => [e, ...(Array.isArray(lista) ? lista : Object.values(lista || {})).filter(x => x && x !== e)].slice(0, 24);
/** Nazwa napoju bez pojemności, np. „Dzik pomarańcza 0,5 l” → „Dzik pomarańcza”. */
export const nazwaBezPojemnosci = nazwa => String(nazwa).replace(/(\d+(?:[.,]\d+)?)\s*(ml|l)\b/ig, '').replace(/\s+/g, ' ').trim();
/** Wpisany ręcznie napój: rodzaj z listy tylko, gdy nazwa to dokładnie ten rodzaj (np. „Cola zero”); inaczej null = własny rodzaj. */
export function rodzajWpisanego(nazwa) {
  const r = rodzajNapoju(nazwa), czysta = normTxt(nazwaBezPojemnosci(nazwa));
  return r && normTxt(r.nazwa) === czysta ? r : null;
}
