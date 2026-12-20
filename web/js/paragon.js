// Parser tekstu paragonu — ten sam algorytm co jadlospis/paragon.py (trzymaj je w zgodzie).
const WIERSZ = /^(.+?)\s+(\S+)\s+(\d+[.,]\d{3})\s*[xX×]\s*(\d+[,.\-]\d{2})\s+(-?\d+,\d{2})$/;
const RABAT = /^rabat\s+(-?\d+[,.]\d{2})/i;
const SUMA = /suma\s+pln\s+(\d+[,.]\d{2})/i;
const POMIN = /kaucj|zwrot\s+opak/i;

export const SKROTY = {
  soczewica: 'soczewica', fasola: 'fasola', passata: 'pomidory_puszka', pomidkrojone: 'pomidory_puszka',
  smiet18: 'smietana', 'śmiet18': 'smietana', smietana: 'smietana', mleczkokos: 'mleko_kokosowe',
  mlekokokos: 'mleko_kokosowe', ziemniaki: 'ziemniaki', mlekouht: 'mleko', mleko: 'mleko',
  cebula: 'cebula', marchew: 'marchew', czosnek: 'czosnek', pieczarki: 'pieczarki', jaja: 'jajka',
  maslo: 'maslo', 'masło': 'maslo', twarog: 'twarog', 'twaróg': 'twarog', makaron: 'makaron',
  ryz: 'ryz', 'ryż': 'ryz', maka: 'maka', 'mąka': 'maka', nap: 'napoje', cola: 'napoje',
  pepsi: 'napoje', kapkisz: 'kapusta_kiszona', ogkisz: 'ogorki_kiszone', ciecierzyca: 'ciecierzyca',
  tofu: 'tofu', buraki: 'buraki', mozzarella: 'mozzarella', kukurydza: 'kukurydza',
  // zachcianki (słodycze, przekąski) – idą ze skarbonki, nie z budżetu jedzenia
  czek: 'zachcianki', cuk: 'zachcianki', krowk: 'zachcianki', 'krówk': 'zachcianki', baton: 'zachcianki', chips: 'zachcianki', chrup: 'zachcianki', ciast: 'zachcianki', wafl: 'zachcianki', wafel: 'zachcianki', lod: 'zachcianki', zelk: 'zachcianki', 'żelk': 'zachcianki', prali: 'zachcianki', cukierk: 'zachcianki', herbatn: 'zachcianki', paluszk: 'zachcianki', delic: 'zachcianki', pierni: 'zachcianki', sernik: 'zachcianki', 'drażet': 'zachcianki', draz: 'zachcianki', 'michał': 'zachcianki', michal: 'zachcianki', prince: 'zachcianki', snick: 'zachcianki', mars: 'zachcianki', twix: 'zachcianki', kinder: 'zachcianki', milka: 'zachcianki', wedel: 'zachcianki', lizak: 'zachcianki', orzesz: 'zachcianki',
  cukinia: 'cukinia',
};

const liczba = s => parseFloat(s.trim().replace(/(?<=\d)-(?=\d{2}$)/, '.').replace(',', '.'));
export const normalizuj = nazwa => nazwa.toLowerCase().replace(/[\s.]+/g, '');

export function dopasujSkrot(nazwa, wlasne = {}) {
  const n = normalizuj(nazwa);
  for (const slownik of [wlasne, SKROTY]) {
    const klucze = Object.keys(slownik).sort((a, b) => b.length - a.length);
    for (const s of klucze) if (n.startsWith(normalizuj(s))) return slownik[s];
  }
  return null;
}

export function parsuj(tekst, wlasne = {}) {
  const pozycje = []; let sumaPln = null;
  for (const surowy of tekst.split(/\r?\n/)) {
    const linia = surowy.replace(/\s+/g, ' ').trim();
    if (!linia) continue;
    let m;
    if ((m = linia.match(SUMA))) { sumaPln = liczba(m[1]); continue; }
    if ((m = linia.match(RABAT)) && pozycje.length) { pozycje.at(-1).rabat += Math.abs(liczba(m[1])); continue; }
    if (!(m = linia.match(WIERSZ))) continue;
    const nazwa = m[1].trim();
    if (POMIN.test(nazwa) || m[2].toLowerCase() === 'brak') continue;
    pozycje.push({ nazwa, ilosc: liczba(m[3]), cena: liczba(m[4]), wartosc: liczba(m[5]), rabat: 0,
                   skladnik: dopasujSkrot(nazwa, wlasne) });
  }
  for (const p of pozycje) p.doZaplaty = Math.round((p.wartosc - p.rabat) * 100) / 100;
  const suma = Math.round(pozycje.reduce((a, p) => a + p.doZaplaty, 0) * 100) / 100;
  return { pozycje, sumaPln, suma, zgodna: sumaPln != null && Math.abs(suma - sumaPln) < 0.015 };
}
