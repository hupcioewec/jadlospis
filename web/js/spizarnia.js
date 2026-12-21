// Spiżarnia: pomocnicze funkcje bez DOM-u (łatwe do testów).
const normTxt = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');

/** Zgadywanie półki i ikonki po nazwie własnego produktu. */
export function zgadnijWlasny(nazwa) {
  const n = normTxt(nazwa);
  const reg = [[/^(cola|pepsi|woda|sok|napoj|piwo|lemoniad|energet|oranzad|fanta|sprite|tymbark|kubus|herbata mrozona|ice tea|kompot)|\b(cola|pepsi|woda|sok|napoj|piwo|lemoniada|energetyk|oranzada)\b/, 'napoje', '🥤'], [/ser|mozzar|feta|parmez/, 'lodowka', '🧀'], [/mlek|jogurt|kefir|smietan|maslank/, 'lodowka', '🥛'], [/masl/, 'lodowka', '🧈'], [/jaj/, 'lodowka', '🥚'],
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
  const r = [[/energ|tiger|monster|red ?bull|black/, 'energetyk'], [/piwo|radler|lager/, 'piwo0'], [/cola|pepsi/, 'cola'], [/herbat|ice ?tea|lipton/, 'herbata'],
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
