// Spiżarnia: pomocnicze funkcje bez DOM-u (łatwe do testów).
const normTxt = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');

/** Zgadywanie półki i ikonki po nazwie własnego produktu. */
export function zgadnijWlasny(nazwa) {
  const n = normTxt(nazwa);
  const reg = [[/ser|mozzar|feta|parmez/, 'lodowka', '🧀'], [/mlek|jogurt|kefir|smietan|maslank/, 'lodowka', '🥛'], [/masl/, 'lodowka', '🧈'], [/jaj/, 'lodowka', '🥚'],
    [/jabl|grusz|banan|owoc|cytry|pomarancz|winogr|sliw/, 'warzywa', '🍎'], [/pomidor/, 'warzywa', '🍅'], [/marchew|warzyw|burak|seler|pietrusz/, 'warzywa', '🥕'], [/salat|szpinak|kapust|natk|koper/, 'warzywa', '🥬'],
    [/chleb|bulk|bagiet|tortill/, 'suche', '🍞'], [/makaron|spaghet|penne/, 'suche', '🍝'], [/kasz|maka|platk|ryz|musli|otrebi/, 'suche', '🌾'], [/orzech|migdal|nasion|pestk/, 'suche', '🥜'],
    [/czekol|baton|cukierk/, 'suche', '🍫'], [/ciast|herbatnik|wafl/, 'suche', '🍪'], [/miod|dzem|konfitur|syrop/, 'przyprawy', '🍯'], [/oliw|olej|ocet/, 'przyprawy', '🫒'],
    [/przypraw|sol|pieprz|curry|papryk|ziol|oregano|bazyli|cynamon/, 'przyprawy', '🧂'], [/puszk|konserw|sos|ketchup|musztard|koncentr/, 'suche', '🥫']];
  for (const [r, polka, emoji] of reg) if (r.test(n)) return { polka, emoji };
  return { polka: 'suche', emoji: '🫙' };
}
