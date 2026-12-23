import { Store, bezpiecznyKlucz } from './store.js';
import { listaZakupow, kosztDaniaOsobno, kosztNapojow, zl, fmtIlosc, naturalna, najtaniej, BEZ_ILOSCI, cenaJedn, oszczednoscSpizarni } from './koszty.js';
import { zgadnijWlasny, domyslneDniWaznosci, dniMiedzy, ikonaNapoju, podobneNazwy, pierwszeEmoji, dodajDoListyEmoji, RODZAJE_NAPOJOW, POJEMNOSCI, rodzajNapoju, rodzajWpisanego, nazwaBezPojemnosci, pojemnoscZNazwy, fmtPoj, metkaNapoju, sztukNapoju } from './spizarnia.js';
import { czasyKroku, fmtCzas, minutniki, dodajMinutnik, usunMinutnik, ustawPowiadamianie, nieGasEkranu } from './gotowanie.js';
import { parsuj, normalizuj } from './paragon.js';
import { tekstZPdf, ocr } from './ocr.js';
import { zmniejsz } from './obrazy.js';
import { ulozPule, rozloz } from './plan.js';
import { resztaTygodnia, saldo, doRozliczenia, paragonyTygodnia, plusDni } from './skarbonka.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SKROTY_DNI = ['Nd', 'Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'Sb'];
const DNI_TYG = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];
const CEL = 7;

const store = new Store();
let D0 = null;                    // dane tygodnia (tydzien.json)
let D = null;                     // dane z filtrem sklepów włączonych w ustawieniach
let S = {};                       // stan wspólny gospodarstwa
let tab = 'jadlospis', dzien = 0, filtr = 'wszystkie', wer = null, wybieranie = false;

// ---------- stan pomocniczy ----------
const ust = () => ({ budzet: D0?.budzet ?? 150, budzetNapoje: 30, napojeBudzetWl: false, osoby: D0?.osoby ?? 2, porcje: 1, dzienWyborow: 6,
  sklepy: Object.fromEntries((D0?.sklepy || []).map(s => [s, (D0?.sklepy_domyslne || []).includes(s)])), ...(S.ust || {}),
  ...(S.ust?.sklepy ? {} : {}) });
const sklepyWl = () => { const u = ust(); return (D0.sklepy || []).filter(s => u.sklepy?.[s] ?? (D0.sklepy_domyslne || []).includes(s)); };
const tyg = () => S.tyg?.[D0.start] || {};
const P = sciezka => `tyg/${D0.start}/${sciezka}`;
const ulub = id => !!S.ulubione?.[id];
const DOP = { Biedronka: 'Biedronki', Netto: 'Netto' };
const zSklepow = () => 'z ' + (sklepyWl().map(s => DOP[s] || s).join(' i ') || 'sklepów');

function przeliczDane() {
  const wl = new Set(sklepyWl());
  const skl = {};
  for (const [k, s] of Object.entries(D0.skladniki)) skl[k] = { ...s, zr: s.zr.filter(z => !z.promo || wl.has(z.sklep)) };
  D = { ...D0, skladniki: skl, napoje: (D0.napoje || []).filter(n => wl.has(n.sklep)) };
}

function wybor() {
  const w = tyg().wybor || {};
  return D.dni.map((_, i) => ({ o: w[i]?.o || null, z: w[i]?.z || null, x: w[i]?.x || [] }));
}
const zaplanowany = () => wybor().some(w => w.o);
const zazn = () => ({ o: Object.keys(tyg().zazn?.o || {}), z: Object.keys(tyg().zazn?.z || {}) });
function pula() {
  const p = tyg().pula;
  if (p?.obiady?.length) return p;
  const u = ust();
  return ulozPule(D, u.osoby, u.porcje, S.ulubione || {}, 20, 10, spizDoPuli(), pilneDoPuli());
}
const ustawWybor = (i, pole, wart) => store.ustaw(P(`wybor/${i}/${pole}`), wart);
const zakupy = (w = wybor()) => { const u = ust(); return listaZakupow(D, w, u.osoby, u.porcje, tyg().mam || {}, zapas()); };
// ---------- spiżarnia ----------
const SPIZ = () => S.spizarnia || {};
// ---------- daty ważności ----------
const WAZN = () => S.waznosc || {};
const dzisISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const zaDni = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** Ile dni zostało do daty ważności produktu (null = bez daty; ujemne = po terminie). */
const dniDo = k => { const w = WAZN()[k]; return w ? dniMiedzy(dzisISO(), w) : null; };
/** Zapis do spiżarni: usunięcie czyści datę, nowy świeży produkt dostaje domyślny termin. */
function spizUstaw(k, v) {
  const byl = !!SPIZ()[k];
  store.ustaw(`spizarnia/${k}`, v);
  if (v && k.startsWith('w_') && S.wlasne?.[k]) store.ustaw(`wlasne/${k}/uzyto`, Date.now());
  if (!v) { if (WAZN()[k]) store.ustaw(`waznosc/${k}`, null); return; }
  if (!byl) { const dni = domyslneDniWaznosci(k.startsWith('w_') ? { polka: S.wlasne?.[k]?.polka, nazwa: S.wlasne?.[k]?.nazwa } : { k, grupa: D.skladniki[k]?.grupa }); store.ustaw(`waznosc/${k}`, dni == null ? null : zaDni(dni)); }
}
/** Produkty, które kończą się w ciągu `dni` dni (bez przeterminowanych), najpilniejsze pierwsze. */
const konczaceSie = (dni = 3) => Object.keys(SPIZ()).filter(k => SPIZ()[k] && prod(k)).map(k => [k, dniDo(k)]).filter(([, d]) => d != null && d >= 0 && d <= dni).sort((a, b) => a[1] - b[1]);
const pilneDoPuli = () => Object.fromEntries(konczaceSie(5).filter(([k]) => D.skladniki[k]).map(([k, d]) => [k, d]));
const etykietaDni = d => d < 0 ? 'po terminie' : d === 0 ? 'dziś' : d === 1 ? 'jutro' : `${d} dni`;
const zaokr = v => Math.round(v * 10) / 10;
/** Co było w spiżarni przed tym tygodniem: obecny stan + zużyte w tym tygodniu − dołożone z zakupów tego tygodnia. */
function zapas() {
  const s = SPIZ(), zu = tyg().zuzyto || {}, dod = tyg().dodano || {}, out = {};
  for (const k of new Set([...Object.keys(s), ...Object.keys(zu)])) {
    if (s[k] === true) { out[k] = true; continue; }
    const v = (+s[k] || 0) + (+zu[k] || 0) - (+dod[k] || 0);
    if (v > 0) out[k] = v;
  }
  return out;
}
// ---------- napoje w spiżarni (jako produkty „w_n_…” z ikonką napoju) ----------
/** Rodzaj napoju → klucz w spiżarni; nieznany rodzaj: po nazwie bez pojemności. */
function rodzajDla(nazwa, wpisany = false) {
  // najpierw wasz własny rodzaj, którego nazwa jest w całości w tej nazwie (np. „DZIK POMARANCZA 0,5L” → „Dzik pomarańcza”)
  const nn = normTxt(nazwa), wl = Object.entries(S.wlasne || {}).filter(([k, w]) => w.polka === 'napoje' && !RODZAJE_NAPOJOW.some(r => 'w_n_' + r[0] === k))
    .map(([k, w]) => [k, w, normTxt(nazwaBezPojemnosci(w.nazwa))]).filter(([, , c]) => c.length >= 3 && nn.includes(c)).sort((a, b) => b[2].length - a[2].length)[0];
  if (wl) return { k: wl[0], nazwa: wl[1].nazwa, img: wl[1].img };
  const r = wpisany ? rodzajWpisanego(nazwa) : rodzajNapoju(nazwa); if (r) return { k: 'w_n_' + r.id, nazwa: r.nazwa, img: r.img };
  const czysta = String(nazwa).replace(/(\d+(?:[.,]\d+)?)\s*(ml|l)\b/ig, '').replace(/\s+/g, ' ').trim();
  return { k: 'w_n_' + bezpiecznyKlucz(normalizuj(czysta)).slice(0, 50), nazwa: czysta, img: ikonaNapoju(czysta) };
}
/** Dokłada (szt < 0: zdejmuje) napój na półkę „Napoje”: rodzaj z nazwy, pojemność z oferty albo nazwy. Zwraca klucz. */
function napojDoSpiz(n, szt, mlWym) {
  const r = n.k ? { k: n.k, ...prod(n.k) } : rodzajDla(n.nazwa), ml = mlWym || n.ml || pojemnoscZNazwy(n.nazwa) || 500;
  if (!S.wlasne?.[r.k]) store.ustaw(`wlasne/${r.k}`, { nazwa: r.nazwa, polka: 'napoje', emoji: '🥤', img: r.img, j: 'poj', dodano: Date.now() });
  const cur = SPIZ()[r.k], obj = cur && typeof cur === 'object' ? { ...cur } : {};
  obj[Math.round(ml)] = Math.max(0, (+obj[Math.round(ml)] || 0) + szt);
  for (const x of Object.keys(obj)) if (!(obj[x] > 0)) delete obj[x];
  spizUstaw(r.k, Object.keys(obj).length ? obj : null);
  return r.k;
}
/** Ile sztuk tego rodzaju napoju macie na półce (wszystkie pojemności). */
const napojWDomu = n => sztukNapoju(SPIZ()[rodzajDla(n.nazwa).k]);
/** Stare wpisy napojów (jeden produkt = jedna pojemność) → rodzaj + pojemności. */
let migracjaNapojow = false;
function migrujNapoje() {
  if (migracjaNapojow || !S.wlasne) return; migracjaNapojow = true;
  for (const [k, w] of Object.entries(S.wlasne)) {
    if (w.polka !== 'napoje' || w.j === 'poj') continue;
    const v = SPIZ()[k], szt = typeof v === 'number' ? Math.round(v) : v ? 1 : 0, wz = WAZN()[k];
    store.ustaw(`spizarnia/${k}`, null); store.ustaw(`wlasne/${k}`, null); if (wz) store.ustaw(`waznosc/${k}`, null);
    if (szt > 0) { const nk = napojDoSpiz({ nazwa: w.nazwa }, szt); if (wz && !WAZN()[nk]) store.ustaw(`waznosc/${nk}`, wz); }
  }
}
function arkuszNapoj(k) {
  const sk = prod(k); if (!sk) return;
  const v = SPIZ()[k] && typeof SPIZ()[k] === 'object' ? SPIZ()[k] : {};
  const poj = [...new Set([...POJEMNOSCI, ...Object.keys(v).map(Number)])].sort((a, b) => a - b);
  pokazArkusz(`<div class="panel" role="dialog" aria-label="Spiżarnia: ${esc(sk.nazwa)}"><button class="ikbtn zamknij" data-zamknij aria-label="Zamknij">✕</button><div class="wn spiz-ark">
    <div class="spiz-gl">${ikonaProd(sk)}<div><h2>${esc(sk.nazwa)}</h2><p class="drobne">${sztukNapoju(v) ? esc(metkaNapoju(v)) : 'Wybierz pojemność i ile sztuk'}</p></div></div>
    <div class="poj-lista">${poj.map(ml => `<div class="poj${v[ml] ? ' on' : ''}"><b>${fmtPoj(ml)}</b>
      <button class="okr" data-npoj="${esc(k)}" data-ml="${ml}" data-zm="-1" aria-label="Mniej butelek ${fmtPoj(ml)}" ${v[ml] ? '' : 'disabled'}>−</button>
      <span>${v[ml] || 0}</span><button class="okr plus" data-npoj="${esc(k)}" data-ml="${ml}" data-zm="1" aria-label="Więcej butelek ${fmtPoj(ml)}">+</button></div>`).join('')}</div>
    <label class="drobne" for="poj-inna">Inna pojemność</label>
    <div class="spiz-il"><input id="poj-inna" type="text" inputmode="decimal" placeholder="np. 0,75 l albo 250 ml" data-pojinna>
      <button class="btn" data-pojdodaj="${esc(k)}">Dodaj</button></div>
    ${sztukNapoju(v) ? sekcjaWaznosci(k) + `<div class="przyciski"><button class="btn uwaga" data-spizustaw="${esc(k)}" data-wart="null">🗑️ Usuń z półki</button></div>` : ''}
    <div class="przyciski"><button class="btn" data-wlasnyedytuj="${esc(k)}">✏️ Zmień nazwę lub ikonkę</button></div>
    <div class="przyciski"><button class="btn" data-wlusun="${esc(k)}">Usuń z naszych produktów</button></div>
  </div></div>`);
}
/** Odhaczenie napoju na liście zakupów: kupione sztuki na półkę, odznaczenie zdejmuje. */
function odhaczNapoj(k, on) {
  const id = k.slice(2), x = tyg().napoje?.[id]; if (!x) return;
  const n = { ...x, ml: D0.napoje?.find(o => o.id === id)?.ml || pojemnoscZNazwy(x.nazwa) };
  const dod = +tyg().dodano?.[k] || 0;
  if (on && !dod) { napojDoSpiz(n, x.szt || 1); store.ustaw(P(`dodano/${k}`), x.szt || 1); }
  if (!on && dod) { napojDoSpiz(n, -dod); store.ustaw(P(`dodano/${k}`), null); }
}
/** Odhaczenie zakupu (ręcznie albo z paragonu): kupione ląduje w spiżarni, odznaczenie cofa. */
function odhacz(k, on) {
  if (k.startsWith('n_')) { store.ustaw(P(`odh/${k}`), on || null); odhaczNapoj(k, on); return; }
  const p = zakupy().find(x => x.k === k);
  store.ustaw(P(`odh/${k}`), on || null);
  if (on && tyg().mam?.[k]) store.ustaw(P(`mam/${k}`), null);
  if (!D.skladniki[k]) return;
  if (BEZ_ILOSCI.has(k)) { if (on) spizUstaw(k, true); return; }
  const cur = SPIZ()[k] === true ? 0 : +SPIZ()[k] || 0, dod = +tyg().dodano?.[k] || 0;
  if (on && p?.kupic > 0) { spizUstaw(k, zaokr(cur + p.kupic)); store.ustaw(P(`dodano/${k}`), zaokr(dod + p.kupic)); }
  if (!on && dod > 0) { const v = zaokr(cur - dod); spizUstaw(k, v > 0 ? v : null); store.ustaw(P(`dodano/${k}`), null); }
}
/** 🏠 na liście zakupów: „mam w domu” = do spiżarni tyle, ile trzeba na ten tydzień. */
function przelaczMam(k) {
  const p = zakupy().find(x => x.k === k); if (!p) return;
  if (!p.dom) {
    if (tyg().odh?.[k]) odhacz(k, false);
    if (BEZ_ILOSCI.has(k) || !D.skladniki[k]) spizUstaw(k, true);
    else {
      const cur = SPIZ()[k] === true ? 0 : +SPIZ()[k] || 0, zu = +tyg().zuzyto?.[k] || 0, dod = +tyg().dodano?.[k] || 0;
      spizUstaw(k, zaokr(Math.max(cur, p.potrzeba - zu + dod)));
    }
  } else {
    store.ustaw(P(`mam/${k}`), null); spizUstaw(k, null);
    store.ustaw(P(`zuzyto/${k}`), null); store.ustaw(P(`dodano/${k}`), null);
  }
}
const POLKI = [['lodowka', '🧊 Lodówka'], ['warzywa', '🥕 Warzywa i owoce'], ['suche', '🌾 Suche i sypkie'], ['przyprawy', '🧂 Przyprawy, oleje, dodatki'], ['napoje', '🥤 Napoje']];
function polkaDla(k) {
  if (k.startsWith('w_')) return S.wlasne?.[k]?.polka || 'suche';
  const g = D.skladniki[k]?.grupa;
  if (BEZ_ILOSCI.has(k) || k === 'bulion') return 'przyprawy';
  if (g === 'Owoce i warzywa') return 'warzywa';
  if (g === 'Nabiał i jajka' || g === 'Mrożonki') return 'lodowka';
  return 'suche';
}
/** Produkt spiżarni: składnik z listy albo własny (klucz „w_…”). */
function prod(k) {
  if (k.startsWith('w_')) { const w = S.wlasne?.[k]; return w ? { nazwa: w.nazwa, j: w.j || null, emoji: w.emoji || '🫙', img: w.img || null, wlasny: true, napoj: w.polka === 'napoje', zr: [] } : null; }
  const sk = D.skladniki[k]; return sk ? { ...sk, wlasny: false } : null;
}
const ikonaProd = (p, emo = '🥫') => p.img ? img(p.img, p.nazwa, 'ikp', emo) : `<div class="zast ikp emo" aria-hidden="true">${esc(p.emoji || emo)}</div>`;
const bezIlosci = k => k.startsWith('w_') ? !S.wlasne?.[k]?.j : BEZ_ILOSCI.has(k);
function iloscSpiz(k, v) {
  const sk = prod(k);
  if (sk?.napoj) { const e = v && typeof v === 'object' ? Object.values(v).filter(n => n > 0).length : 0; return e > 2 ? `${sztukNapoju(v)} szt. (${e} pojemności)` : metkaNapoju(v); }
  if (v === true || !sk || !sk.j) return 'jest';
  if (sk.j === 'g' && sk.naturalne && v >= sk.naturalne[0] * 0.75 && sk.naturalne[0] >= 30) return naturalna(sk.naturalne, v);
  return fmtIlosc(v, sk.j);
}
const krotkaNazwa = n => n.replace(/ (naturaln[ay]|konserwow[ay]|rzepakowy|pszenna|biały|biała|świeży|świeże)\b.*$/i, '').replace(/,(?!\d).*$/, '').replace(/^nap[oó]j( (gazowany|niegazowany|energetyczny|izotoniczny))?( w (puszce|butelce))? /i, '');
function renderSpizarnia() {
  const s = SPIZ(), wpisy = Object.entries(s).filter(([k, v]) => prod(k) && v);
  const wartosc = wpisy.reduce((a, [k, v]) => a + (typeof v !== 'number' ? 0 : v * (Number.isFinite(cenaJedn(D.skladniki[k])) ? cenaJedn(D.skladniki[k]) : 0)), 0);
  const polki = POLKI.map(([id, tytul]) => {
    const tu = wpisy.filter(([k]) => polkaDla(k) === id).sort((a, b) => prod(a[0]).nazwa.localeCompare(prod(b[0]).nazwa, 'pl'));
    return `<section class="polka polka-${id}" aria-label="${esc(tytul)}"><h2 class="tabliczka">${tytul}</h2>
      <div class="deski">${tu.map(([k, v]) => { const sk = prod(k), d = dniDo(k), cls = d == null ? '' : d < 0 ? ' wazn-po' : d <= 2 ? ' wazn-kon' : d <= 5 ? ' wazn-pom' : '';
        return `<button class="sloik${cls}" data-spiz="${esc(k)}" aria-label="${esc(sk.nazwa)}: ${esc(iloscSpiz(k, v))}${d != null ? `, ważne: ${etykietaDni(d)}` : ''}">
        ${ikonaProd(sk)}${cls ? `<span class="wazn-plak">${d < 0 ? 'po terminie' : d <= 2 ? `! ${etykietaDni(d)}` : etykietaDni(d)}</span>` : ''}<span class="metka"><span class="mn">${esc(krotkaNazwa(sk.nazwa))}</span><b>${esc(iloscSpiz(k, v))}</b></span></button>`; }).join('')
        || '<p class="pusta-polka">Pusto na tej półce</p>'}</div></section>`;
  }).join('');
  return `<header class="gora"><div><h1>Spiżarnia</h1><p>Co macie w domu. Apka nie każe tego kupować i liczy budżet bez tego.</p></div>
    <button class="ikbtn" data-spizdodaj aria-label="Dodaj produkt do spiżarni">＋</button></header>
  ${wpisy.length ? `<p class="drobne spiz-wartosc">${wpisy.length} ${wpisy.length === 1 ? 'produkt' : wpisy.length % 10 >= 2 && wpisy.length % 10 <= 4 && !(wpisy.length % 100 >= 12 && wpisy.length % 100 <= 14) ? 'produkty' : 'produktów'}${wartosc >= 1 ? ` · zapasy warte ok. ${zl(wartosc)}` : ''}</p>` : ''}
  ${(() => { const kon = konczaceSie(3); if (!kon.length) return '';
    return `<div class="zuzyj"><div><b>⚠ Zużyj wkrótce:</b> ${kon.map(([k, d]) => `${esc(krotkaNazwa(prod(k).nazwa).toLowerCase())} <small>(${etykietaDni(d)})</small>`).join(', ')}</div>
      ${kon.some(([k]) => D.skladniki[k]) ? '<button class="btn glowny maly" data-cougotowac>Co z tego ugotować?</button>' : ''}</div>`; })()}
  <div class="regal">${polki}</div>
  <button class="btn glowny" data-spizdodaj style="width:100%;margin-top:16px">+ Dodaj produkt</button>
  <p class="drobne" style="margin-top:12px">Kupione na liście zakupów i z paragonu trafiają tu same, 🏠 na liście też. Po ugotowaniu dania w trybie gotowania zużyte ilości znikają z półek. Możesz też dodać własny produkt spoza listy.</p>`;
}
function arkuszSpiz(k) {
  const sk = prod(k), v = SPIZ()[k]; if (!sk) return;
  if (sk.napoj) { arkuszNapoj(k); return; }
  const bez = bezIlosci(k), j = sk.j === 'szt' ? 'szt.' : sk.j;
  const krok = sk.j === 'szt' ? 1 : sk.naturalne?.[0] >= 30 ? sk.naturalne[0] : sk.j === 'ml' ? 250 : 100;
  const opak = sk.zr.length ? Math.min(...sk.zr.map(z => z.opak)) : 0;
  pokazArkusz(`<div class="panel" role="dialog" aria-label="Spiżarnia: ${esc(sk.nazwa)}"><button class="ikbtn zamknij" data-zamknij aria-label="Zamknij">✕</button><div class="wn spiz-ark">
    <div class="spiz-gl">${ikonaProd(sk)}<div><h2>${esc(sk.nazwa)}</h2><p class="drobne">${esc(POLKI.find(p => p[0] === polkaDla(k))[1])}${sk.wlasny ? ' · własny produkt' : ''}</p></div></div>
    ${bez ? `<p>${sk.wlasny ? 'Bez ilości, liczymy tylko' : 'Ten produkt starcza na długo, więc liczymy tylko'}: <b>${v ? 'jest w domu ✓' : 'nie ma'}</b>.</p>
      <div class="przyciski">${v ? '' : `<button class="btn glowny" data-spizustaw="${esc(k)}" data-wart="true">Mam w domu</button>`}</div>`
    : `<label class="drobne" for="spizq">Ile macie (${esc(j)})</label>
      <div class="spiz-il"><button class="btn" data-spizzm="${-krok}" aria-label="Mniej o ${krok}">−${krok}</button>
        <input id="spizq" type="number" inputmode="decimal" min="0" step="any" data-spizq value="${typeof v === 'number' ? zaokr(v) : ''}">
        <button class="btn" data-spizzm="${krok}" aria-label="Więcej o ${krok}">+${krok}</button></div>
      ${opak ? `<div class="przyciski"><button class="btn" data-spizzm="${opak}">+ całe opakowanie (${esc(fmtIlosc(opak, sk.j))})</button></div>` : ''}
      <div class="przyciski"><button class="btn glowny" data-spizzapisz="${esc(k)}">Zapisz</button></div>`}
    ${v ? `<div class="przyciski"><button class="btn uwaga" data-spizustaw="${esc(k)}" data-wart="null">🗑️ Usuń ze spiżarni</button></div>` : ''}
    ${v ? sekcjaWaznosci(k) : ''}
    ${sk.wlasny ? `<div class="przyciski"><button class="btn" data-wlasnyedytuj="${esc(k)}">✏️ Zmień nazwę, półkę lub ikonkę</button></div>
      <div class="przyciski"><button class="btn uwaga" data-wlusun="${esc(k)}">🗑️ Usuń z naszych produktów</button></div>` : ''}
  </div></div>`);
}
function sekcjaWaznosci(k) {
  const w = WAZN()[k], d = dniDo(k);
  return `<h3 style="margin-bottom:4px">Ważne do</h3>
    <p class="drobne" style="margin-top:0">${w ? `${new Date(w + 'T12:00').toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' })} · <b class="${d < 0 ? 'czerw' : ''}">${d < 0 ? 'po terminie' : `zostało: ${etykietaDni(d)}`}</b>` : (prod(k)?.napoj ? 'Bez daty (soki tłoczone warto oznaczyć).' : 'Bez daty (np. kasze, makarony, konserwy).')}</p>
    <div class="chipsy zawijaj">${[[1, 'jutro'], [3, '3 dni'], [7, 'tydzień'], [14, '2 tyg.'], [30, 'miesiąc']].map(([n, tx]) => `<button class="chip${w === zaDni(n) ? ' on' : ''}" data-wazn="${esc(k)}" data-dni="${n}">${tx}</button>`).join('')}
      <button class="chip${!w ? ' on' : ''}" data-wazn="${esc(k)}" data-dni="brak">bez daty</button></div>
    <label class="drobne" for="wazn-data">albo wybierz datę</label>
    <input id="wazn-data" type="date" class="pole-szukaj" data-wazndata="${esc(k)}" value="${esc(w || '')}" min="${zaDni(-30)}">`;
}
/** Dania, które zużyją kończące się produkty: najwięcej takich składników, potem najtańsze. */
function arkuszCoUgotowac() {
  const kon = new Set(konczaceSie(3).map(([k]) => k)), u = ust();
  const l = Object.keys(D.dania).map(id => [id, Object.keys(D.dania[id].skl).filter(k => kon.has(k))]).filter(([, x]) => x.length)
    .map(([id, x]) => [id, x, kosztDaniaOsobno(D, id, u.osoby, u.porcje).suma]).sort((a, b) => b[1].length - a[1].length || a[2] - b[2]).slice(0, 30);
  pokazArkusz(`<div class="panel" role="dialog" aria-label="Co ugotować z kończących się produktów"><button class="ikbtn zamknij" data-zamknij aria-label="Zamknij">✕</button><div class="wn">
    <h2>Co z tego ugotować?</h2><p class="drobne">Dania, które zużyją: ${[...kon].map(k => esc(krotkaNazwa(prod(k).nazwa).toLowerCase())).join(', ')}.</p>
    <div class="siatka">${l.map(([id, x, c]) => { const r = D.dania[id]; return `<div class="kafel"><button class="kafel-klik" data-przepis="${esc(id)}">${imgDania(id)}<span class="spiz-plak">♻ ${esc(x.map(k => krotkaNazwa(D.skladniki[k].nazwa).toLowerCase()).join(', '))}</span><div><b>${esc(r.nazwa)}</b><small>${r.czas} min · ok. ${zl(c)}</small></div></button>${serce(id)}</div>`; }).join('') || '<p class="puste">Żadne danie z przepisów nie używa tych produktów.</p>'}</div>
  </div></div>`);
}
/** Nasze (własne) produkty: ostatnio używane pierwsze. */
const naszeProdukty = () => Object.entries(S.wlasne || {}).sort((a, b) => (b[1].uzyto || b[1].dodano || 0) - (a[1].uzyto || a[1].dodano || 0));
function kafelNaszego(k, w) {
  const v = SPIZ()[k];
  return `<button class="nasz" data-naszprod="${esc(k)}" aria-label="${esc(w.nazwa)}${v ? ', jest na półce' : ''}">${ikonaProd(prod(k))}<span>${esc(krotkaNazwa(w.nazwa))}</span>${v ? `<small>na półce: ${esc(iloscSpiz(k, v))}</small>` : ''}</button>`;
}
function listaDoDodania(q = '') {
  const s = SPIZ(), n = normTxt(q.trim());
  const pas = nazwa => !n || normTxt(nazwa).includes(n);
  const nasze = naszeProdukty();
  if (!n) {
    return (nasze.length ? `<h3 class="nasze-tyt">⭐ Nasze produkty</h3><div class="nasze-siatka">${nasze.map(([k, w]) => kafelNaszego(k, w)).join('')}</div>
      <p class="drobne" style="margin:4px 0 10px">Raz dodany produkt zostaje tutaj, także gdy zniknie z półki. Usunąć go możesz w jego okienku (🗑️).</p>` : '')
      + `<button class="wiersz-skl wlasny" data-wlasnynowy=""><div class="zast ikp emo" aria-hidden="true">➕</div><span>Dodaj własny produkt spoza listy</span><b>›</b></button>
      <h3 class="nasze-tyt">Wszystkie składniki i napoje</h3>` + listaPodstawowa(s, pas, n, q);
  }
  const wl = nasze.filter(([, w]) => pas(w.nazwa)).map(([k, w]) => `<button class="wiersz-skl" data-naszprod="${esc(k)}">${ikonaProd(prod(k))}<span>${esc(w.nazwa)} <small class="drobne">⭐ nasz${s[k] ? ` · na półce: ${esc(iloscSpiz(k, s[k]))}` : ''}</small></span><b>${s[k] ? '›' : '+'}</b></button>`);
  const reszta = listaPodstawowa(s, pas, n, q, new Set(nasze.map(([k]) => k)));
  const wlasny = `<button class="wiersz-skl wlasny" data-wlasnynowy="${esc(q.trim())}"><div class="zast ikp emo" aria-hidden="true">➕</div><span>Dodaj własny: „${esc(q.trim())}”</span><b>›</b></button>`;
  return (!wl.length && !reszta ? '<p class="drobne">Nie ma tego na liście składników ani w waszych produktach.</p>' : '') + wl.join('') + reszta + wlasny;
}
function listaPodstawowa(s, pas, n, q, pomin = new Set()) {
  const od = nz => n && !normTxt(nz).split(/[^a-z0-9]+/).some(w => w.startsWith(n)) ? 1 : 0;   // najpierw słowa zaczynające się od wpisanego
  const l = Object.entries(D.skladniki).filter(([k, sk]) => !s[k] && pas(sk.nazwa)).sort((a, b) => od(a[1].nazwa) - od(b[1].nazwa) || a[1].nazwa.localeCompare(b[1].nazwa, 'pl'))
    .map(([k, sk]) => `<button class="wiersz-skl" data-spiznowy="${esc(k)}">${img(sk.img, sk.nazwa, 'ikp', '🥫')}<span>${esc(sk.nazwa)}</span><b>+</b></button>`);
  const nap = RODZAJE_NAPOJOW.map(([id, nz, , ik]) => ['w_n_' + id, nz, `img/produkty/napoj_${ik}.webp`]).filter(([k]) => !pomin.has(k))
    .filter(([k, nz]) => pas(nz) || (n && ('napoje'.includes(n) || n.startsWith('napoj'))) || (n.length >= 3 && rodzajNapoju(q)?.id === k.slice(4)))
    .map(([k, nz, im]) => `<button class="wiersz-skl" data-napojnowy="${esc(k)}">${img(im, nz, 'ikp', '🥤')}<span>${esc(nz)} <small class="drobne">napój${s[k] ? ` · macie ${esc(metkaNapoju(s[k]))}` : ''}</small></span><b>${s[k] ? '›' : '+'}</b></button>`);
  return [...l, ...nap].join('');
}
const EMOJI_WL = ['🫙', '🥫', '📦', '🧀', '🥛', '🍎', '🥕', '🥬', '🍞', '🍝', '🌾', '🧂', '🫒', '🍯', '🍫', '🍪', '🥜', '🧈', '🍅', '🥚'];
const wlasneEmoji = () => Array.isArray(S.wlasne_emoji) ? S.wlasne_emoji : Object.values(S.wlasne_emoji || {});
let wlFoto = null, wlWybrano = false;   // zdjęcie jako ikonka (data URL) i czy ikonkę wybrano ręcznie
function siatkaEmoji(wybrane, foto) {
  const moje = wlasneEmoji(), lista = [...moje, ...EMOJI_WL.filter(e => !moje.includes(e))];
  const fotoOn = foto && foto.startsWith('data:');
  return (fotoOn ? `<button class="on foto" data-wlfotowyb aria-label="Wasze zdjęcie"><img src="${esc(foto)}" alt=""></button>` : '')
    + lista.map(e => `<button class="${!fotoOn && e === wybrane ? 'on' : ''}${moje.includes(e) ? ' moja' : ''}" data-wlemoji="${esc(e)}" aria-label="Ikonka ${esc(e)}${moje.includes(e) ? ' (wasza; przytrzymaj, żeby usunąć)' : ''}">${esc(e)}</button>`).join('')
    + `<button class="dod" data-wlemojinowa aria-label="Własna emotka z klawiatury">＋🙂</button>`
    + `<label class="dod" aria-label="Zdjęcie jako ikonka">📷<input type="file" accept="image/*" data-wlfoto hidden></label>`;
}
/** Zdjęcie → kwadratowa miniatura 160 px (JPEG ~10 KB) na ikonkę produktu. */
async function ikonaZeZdjecia(plik) {
  const bmp = await createImageBitmap(plik, { imageOrientation: 'from-image' }), b = Math.min(bmp.width, bmp.height), N = 160;
  const c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, N, N); x.drawImage(bmp, (bmp.width - b) / 2, (bmp.height - b) / 2, b, b, 0, 0, N, N); bmp.close?.();
  let q = 0.8, url = c.toDataURL('image/jpeg', q); while (url.length > 16000 && q > 0.4) { q -= 0.1; url = c.toDataURL('image/jpeg', q); }
  return url;
}
function wybierzEmoji(e) {
  store.ustaw('wlasne_emoji', dodajDoListyEmoji(wlasneEmoji(), e));
  wlFoto = null; wlWybrano = true;
  const s = $('[data-emojisiatka]'); if (s) s.innerHTML = siatkaEmoji(e);
}
function arkuszWlasny(k, nazwa = '') {
  wlFoto = null; wlWybrano = false;
  const w = k ? S.wlasne?.[k] : null, z = zgadnijWlasny(nazwa);
  const st = w ? { nazwa: w.nazwa, polka: w.polka, emoji: w.emoji, j: w.j || '' } : { nazwa, polka: z.polka, emoji: z.emoji, j: 'szt' };
  const v = k ? SPIZ()[k] : null, n = normTxt(st.nazwa);
  const pasuje = n.length >= 3 ? Object.entries(D.skladniki).filter(([, sk]) => normTxt(sk.nazwa).includes(n) || n.includes(normTxt(krotkaNazwa(sk.nazwa)))).slice(0, 3) : [];
  const jedn = [['szt', 'szt.'], ['g', 'g'], ['kg', 'kg'], ['ml', 'ml'], ['l', 'l'], ['', 'jest / nie ma']];
  pokazArkusz(`<div class="panel" role="dialog" aria-label="Własny produkt"><button class="ikbtn zamknij" data-zamknij aria-label="Zamknij">✕</button><div class="wn wlasny-form">
    <h2>${w ? 'Własny produkt' : 'Dodaj własny produkt'}</h2>
    ${!w && pasuje.length ? `<div class="kontrola">Jest podobny składnik na liście. Jeśli to on, lepiej użyć go: wtedy liczy się w cenach dań i liście zakupów.
      <div class="lista-skl" style="margin-top:8px">${pasuje.map(([kk, sk]) => `<button class="wiersz-skl" data-spiznowy="${esc(kk)}">${img(sk.img, sk.nazwa, 'ikp', '🥫')}<span>Użyj: ${esc(sk.nazwa)}</span><b>+</b></button>`).join('')}</div></div>` : ''}
    <label class="drobne" for="wl-nazwa">Nazwa</label>
    <input id="wl-nazwa" class="pole-szukaj" data-wlnazwa value="${esc(st.nazwa)}" maxlength="40" placeholder="np. Hummus, Pesto czerwone, Mus jabłkowy">
    ${k ? '' : `<label class="drobne" for="wl-il">Ile macie</label>
    <div class="spiz-il"><input id="wl-il" type="number" inputmode="decimal" min="0" step="any" data-wlilosc value="1">
      <select data-wljedn aria-label="Jednostka" class="pole-jedn">${jedn.map(([x, tx]) => `<option value="${x}"${x === st.j ? ' selected' : ''}>${tx}</option>`).join('')}</select></div>`}
    <label class="drobne">Półka</label>
    <div class="chipsy zawijaj" role="radiogroup">${POLKI.map(([id, tx]) => `<button class="chip${st.polka === id ? ' on' : ''}" data-wlpolka="${id}" aria-pressed="${st.polka === id}">${tx}</button>`).join('')}</div>
    <label class="drobne">Ikonka</label>
    <div class="emoji-wyb" data-emojisiatka>${siatkaEmoji(st.emoji, w?.img)}</div>
    <div class="emoji-wlasna" data-emojipole hidden><input type="text" inputmode="text" enterkeyhint="done" autocomplete="off" data-wlemojiinput aria-label="Wpisz emoji z klawiatury" placeholder="Wpisz emoji z klawiatury 😀">
      <p class="drobne">Przełącz klawiaturę na emotki (🙂) i stuknij jedną. Zostanie w propozycjach na obu telefonach; przytrzymaj ją, żeby usunąć.</p></div>
    <div class="przyciski"><button class="btn glowny" data-wlzapisz="${esc(k || '')}">${w ? 'Zapisz' : 'Postaw na półce'}</button></div>
    ${w ? `<div class="przyciski"><button class="btn uwaga" data-wlusun="${esc(k)}">🗑️ Usuń ten produkt całkiem</button></div>` : ''}
  </div></div>`);
  if (!w) setTimeout(() => { const i = $('[data-wlnazwa]'); if (i && !i.value) i.focus(); }, 50);
}
function zapiszWlasny(k) {
  const nazwa = ($('[data-wlnazwa]').value || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!nazwa) { toast('Wpisz nazwę produktu'); $('[data-wlnazwa]').focus(); return; }
  const polka = $('[data-wlpolka].on')?.dataset.wlpolka || 'suche', emoji = $('[data-wlemoji].on')?.dataset.wlemoji || '🫙';
  const ik = wlWybrano ? { emoji, img: wlFoto || null } : { emoji };   // ręcznie wybrana ikonka zastępuje domyślny obrazek
  if (k) { store.ustaw(`wlasne/${k}`, { ...S.wlasne[k], nazwa, polka, ...ik }); arkuszSpiz(k); return; }
  // ten sam własny produkt już był: nie dublujemy
  const juz = Object.entries(S.wlasne || {}).find(([, w]) => normTxt(w.nazwa) === normTxt(nazwa));
  const jd = $('[data-wljedn]').value, il = parseFloat(($('[data-wlilosc]').value || '').replace(',', '.')) || 0;
  const j = { szt: 'szt', g: 'g', kg: 'g', ml: 'ml', l: 'ml' }[jd] || null, mn = jd === 'kg' || jd === 'l' ? 1000 : 1;
  if (polka === 'napoje' && !juz) { const r = rodzajDla(nazwa, true), mlF = pojemnoscZNazwy(nazwa);
    r.nazwa = r.k.startsWith('w_n_') && !rodzajWpisanego(nazwa) ? nazwaBezPojemnosci(nazwa) : r.nazwa;
    if (!S.wlasne?.[r.k]) store.ustaw(`wlasne/${r.k}`, { nazwa: r.nazwa, polka, emoji, img: r.img, j: 'poj', dodano: Date.now(), ...(wlWybrano ? ik : {}) });
    else if (wlWybrano) store.ustaw(`wlasne/${r.k}`, { ...S.wlasne[r.k], ...ik });
    if (mlF) napojDoSpiz({ nazwa, k: r.k }, Math.max(1, Math.round(il) || 1), mlF);
    arkuszNapoj(r.k); return; }
  const nk = juz?.[0] || `w_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  store.ustaw(`wlasne/${nk}`, { ...(juz ? juz[1] : {}), nazwa, polka, emoji, j, dodano: juz?.[1].dodano || Date.now(), ...(polka === 'napoje' && !juz ? { img: ikonaNapoju(nazwa) } : {}), ...(wlWybrano ? ik : {}) });
  spizUstaw(nk, j ? (il > 0 ? zaokr(il * mn) : null) || true : true);
  zamknijArkusz(); toast(`${nazwa}: na półce`);
}
function arkuszDodajSpiz() {
  pokazArkusz(`<div class="panel" role="dialog" aria-label="Dodaj do spiżarni"><button class="ikbtn zamknij" data-zamknij aria-label="Zamknij">✕</button><div class="wn">
    <h2>Dodaj do spiżarni</h2>
    <input type="search" class="pole-szukaj" data-spizszukaj placeholder="🔍 Szukaj albo wpisz nowy produkt" aria-label="Szukaj produktu">
    <div id="spiz-lista" class="lista-skl">${listaDoDodania()}</div></div></div>`);
}
function domyslnaIlosc(k) {
  if (k.startsWith('w_')) return S.wlasne?.[k]?.j ? (S.wlasne[k].j === 'szt' ? 1 : 500) : true;
  const sk = D.skladniki[k];
  if (BEZ_ILOSCI.has(k)) return true;
  return sk.zr.length ? Math.min(...sk.zr.map(z => z.opak)) : (sk.naturalne?.[0] || (sk.j === 'szt' ? 1 : 500));
}
/** Danie oznaczone jako ugotowane: zużyte ilości schodzą ze spiżarni. Zwraca nazwy zdjętych produktów. */
function zuzyjZeSpizarni(id) {
  const r = D.dania[id], u = ust(), s = SPIZ(), out = [];
  const wPlanie = wybor().some(w => w.o === id || w.z === id || w.x.includes(id)) && !tyg().ugot?.[id];
  for (const [k, v] of Object.entries(r.skl)) {
    const cur = s[k]; if (typeof cur !== 'number' || cur <= 0) continue;
    const ile = Math.min(cur, v * u.osoby * u.porcje), zost = zaokr(cur - ile);
    spizUstaw(k, zost > 0 ? zost : null);
    if (wPlanie) store.ustaw(P(`zuzyto/${k}`), zaokr((+tyg().zuzyto?.[k] || 0) + ile));
    out.push(`${krotkaNazwa(D.skladniki[k].nazwa)} ${fmtIlosc(ile, D.skladniki[k].j)}`);
  }
  if (wPlanie) store.ustaw(P(`ugot/${id}`), Date.now());
  return out;
}
/** Spiżarnia do układania propozycji: tylko produkty z ilością, bez przypraw i oleju (są prawie w każdym daniu). */
const spizDoPuli = () => Object.fromEntries(Object.entries(SPIZ()).filter(([k, v]) => typeof v === 'number' && v > 0 && !BEZ_ILOSCI.has(k)).sort());
const uzywaSpizarni = id => Object.keys(D.dania[id].skl).some(k => typeof SPIZ()[k] === 'number' && SPIZ()[k] > 0 && !BEZ_ILOSCI.has(k));
/** Ile złotych mniej na danie dzięki spiżarni (bez przypraw i oleju, które ma prawie każdy). */
const oszczSpiz = id => { const u = ust(); return oszczednoscSpizarni(D, id, u.osoby, u.porcje, spizDoPuli()); };
/** „Z tego, co mam”: spiżarnia pokrywa co najmniej 1/5 ceny dania. */
const zTegoCoMam = id => { const u = ust(), x = oszczSpiz(id); return x >= 1 && x >= 0.2 * kosztDaniaOsobno(D, id, u.osoby, u.porcje).suma; };

// ---------- tryb gotowania ----------
let gt = null;
function otworzGotowanie(id) {
  gt = { id, krok: 0, skl: new Set(), ocena: S.oceny?.[id]?.o || 0, zuzyte: null };
  zamknijArkusz();
  const el = $('#gotuj'); el.hidden = false; document.body.classList.add('gotuje');
  nieGasEkranu(true); renderGotuj();
}
function zamknijGotowanie() {
  gt = null; const el = $('#gotuj'); el.hidden = true; el.innerHTML = ''; document.body.classList.remove('gotuje');
  nieGasEkranu(false);
}
const minutnikiHtml = () => minutniki.map(m => {
  const zost = (m.koniec - Date.now()) / 1000;
  return `<div class="g-min${m.dzwoni ? ' dzwoni' : ''}"><span>⏱ ${esc(m.opis)}</span><b>${m.dzwoni ? 'Koniec!' : fmtCzas(zost)}</b><button class="ikbtn maly" data-minusun="${m.id}" aria-label="${m.dzwoni ? 'Wyłącz minutnik' : 'Usuń minutnik'}">${m.dzwoni ? '🔕' : '✕'}</button></div>`;
}).join('');
ustawPowiadamianie(zadzwonil => {
  const el = $('#g-minutniki'); if (el) el.innerHTML = minutnikiHtml();
  if (zadzwonil) toast(`⏰ ${zadzwonil.opis}: ${zadzwonil.min} min minęło!`);
});
function renderGotuj() {
  if (!gt) return;
  const r = D.dania[gt.id], u = ust(), n = r.kroki.length, el = $('#gotuj');
  let srodek;
  if (gt.krok === 0) {
    srodek = `<h2 class="g-tytul">Składniki</h2><p class="g-pod">${porcjeTxt(u)} · stuknij, co już masz przygotowane</p>
      <ul class="g-skl">${Object.entries(r.skl).map(([k, v]) => {
        const sk = D.skladniki[k], q = v * u.osoby * u.porcje, on = gt.skl.has(k);
        const nat = sk?.j === 'g' && sk?.naturalne && q >= sk.naturalne[0] * 0.75 ? ` (${naturalna(sk.naturalne, q)})` : '';
        return `<li><button class="${on ? 'on' : ''}" data-gskl="${esc(k)}" aria-pressed="${on}"><span class="g-ok">${on ? '✓' : ''}</span>${sk ? img(sk.img, sk.nazwa, 'ikp', '🥫') : ''}<span class="g-nz">${esc(sk?.nazwa || k)}</span><b>${fmtIlosc(q, sk?.j || 'g')}${nat}</b></button></li>`;
      }).join('')}</ul>`;
  } else if (gt.krok <= n) {
    const tx = r.kroki[gt.krok - 1];
    srodek = `<div class="g-nr">Krok ${gt.krok} z ${n}</div><p class="g-krok">${esc(tx)}</p>
      ${czasyKroku(tx).map(m => `<button class="btn g-start" data-minutnik="${m}" data-opis="Krok ${gt.krok}">⏱ Włącz minutnik ${m} min</button>`).join('')}`;
  } else {
    if (!gt.zuzyte) gt.zuzyte = zuzyjZeSpizarni(gt.id);
    srodek = `<div class="g-koniec"><div class="g-emoji">🎉</div><h2 class="g-tytul">Smacznego!</h2>
      <p class="g-pod">Jak wyszło?</p>
      <div class="g-ocena"><button class="${gt.ocena === 1 ? 'on' : ''}" data-gocena="1" aria-pressed="${gt.ocena === 1}" aria-label="Dobre">👍</button><button class="${gt.ocena === -1 ? 'on' : ''}" data-gocena="-1" aria-pressed="${gt.ocena === -1}" aria-label="Słabe">👎</button></div>
      ${gt.ocena === 1 ? `<p class="drobne">${ulub(gt.id) ? '♥ Jest w ulubionych.' : ''}</p>` : ''}
      <label class="btn g-foto">📷 Dodaj nasze zdjęcie<input type="file" accept="image/*" capture="environment" data-zdjdania="${esc(gt.id)}" hidden></label>
      ${naszeZdjecia(gt.id).length ? `<p class="drobne">Macie już ${naszeZdjecia(gt.id).length} ${naszeZdjecia(gt.id).length === 1 ? 'zdjęcie' : 'zdjęcia'} tego dania.</p>` : ''}
      <p class="drobne">${gt.zuzyte.length ? `Zdjęte ze spiżarni: ${esc(gt.zuzyte.join(', '))}.` : 'Nic z tego dania nie było w spiżarni.'}</p></div>`;
  }
  const ost = gt.krok > n;
  el.innerHTML = `<div class="g-gora"><button class="ikbtn" data-gzamknij aria-label="Zamknij tryb gotowania">✕</button><b>${esc(r.nazwa)}</b><span>${Math.min(gt.krok, n)}/${n}</span></div>
    <div class="g-pasek"><i style="width:${Math.min(1, gt.krok / n) * 100}%"></i></div>
    <div id="g-minutniki" class="g-minutniki">${minutnikiHtml()}</div>
    <div class="g-srodek">${srodek}</div>
    <div class="g-dol"><button class="g-strz" data-gkrok="-1" ${gt.krok === 0 ? 'disabled' : ''} aria-label="Poprzedni krok">‹</button>
      ${ost ? '<button class="g-strz glowny" data-gzamknij>Zakończ</button>' : `<button class="g-strz glowny" data-gkrok="1">${gt.krok === 0 ? 'Zaczynamy' : gt.krok === n ? 'Gotowe' : 'Dalej'} ›</button>`}</div>`;
  el.querySelector('.g-srodek').scrollTop = 0;
}
function krokGotowania(o) { if (!gt) return; const n = D.dania[gt.id].kroki.length; gt.krok = Math.max(0, Math.min(n + 1, gt.krok + o)); renderGotuj(); }
{
  let x0 = null, y0 = null;
  document.addEventListener('touchstart', e => { if (!gt || !e.target.closest('#gotuj')) return; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  document.addEventListener('touchend', e => {
    if (!gt || x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) krokGotowania(dx < 0 ? 1 : -1);
  }, { passive: true });
}
// produkty długoterminowe: jeśli w zeszłym tygodniu były w domu, podpowiadamy (nie zaznaczamy same)
const DLUGIE = new Set(['olej', 'cukier', 'przyprawy', 'sol', 'maka', 'ryz', 'makaron', 'kasza', 'kasza_gryczana', 'kasza_jaglana', 'sos_sojowy', 'koncentrat', 'miod', 'ocet', 'bulion']);
function podpowiedzMam() {
  const poprz = Object.keys(S.tyg || {}).filter(s => s < D0.start).sort().at(-1);
  const m = poprz ? S.tyg[poprz].mam || {} : {};
  return new Set(Object.keys(m).filter(k => m[k] && DLUGIE.has(k)));
}
const sumaJedzenia = l => l.reduce((a, p) => a + p.koszt, 0);
const dataPl = iso => new Date(iso + 'T12:00').toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' });
const dataKr = iso => new Date(iso + 'T12:00').toLocaleDateString('pl-PL', { day: 'numeric', month: 'numeric' });
// nasze zdjęcia dań: zdj/{fid} = {danie, autor, data}; obraz w pliki/zd_{fid}; ust/zdjAi/{danie} = pokazuj AI
const naszeZdjecia = id => Object.entries(S.zdj || {}).filter(([, z]) => z.danie === id).sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0));
const pokazNasze = id => naszeZdjecia(id).length && !ust().zdjAi?.[id];
const imgDania = (id, cls = '') => {
  const r = D.dania[id], n = pokazNasze(id) ? naszeZdjecia(id)[0][0] : null;
  return n ? `<img data-zplik="zd_${esc(n)}" alt="${esc(r.nazwa)} – nasze zdjęcie" class="${cls} nasze">` : img(r.img, r.nazwa, cls, r.typ === 'zupa' ? '🥣' : '🍽️');
};
const img = (src, alt, cls = '', emoji = '🍲') => `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" class="${cls}" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'zast ${cls}',textContent:'${emoji}',title:this.alt}))">`;
const serce = id => `<button class="serce${ulub(id) ? ' on' : ''}" data-ulub="${esc(id)}" aria-pressed="${ulub(id)}" aria-label="${ulub(id) ? 'Usuń z ulubionych' : 'Dodaj do ulubionych'}">${ulub(id) ? '♥' : '♡'}</button>`;
const ocena = r => r.ocena.toFixed(1).replace('.', ',');
const dzisDzienWyborow = () => new Date().getDay() === +ust().dzienWyborow;

function toast(t) {
  const el = $('#toast'); el.textContent = t; el.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 2600);
}

// ---------- Jadłospis ----------
function kartaBudzetu(l) {
  const u = ust(), jedz = sumaJedzenia(l), bez = l.reduce((a, p) => a + p.bezPromo, 0), nap = kosztNapojow(tyg().napoje), par = wydaneWTygodniu();
  // zapamiętaj koszt planu tygodnia: przy rozliczeniu do skarbonki, gdy brak paragonów
  const k = { j: Math.round(jedz * 100) / 100, n: Math.round(nap * 100) / 100 };
  if (zaplanowany() && (tyg().koszt?.j !== k.j || tyg().koszt?.n !== k.n)) queueMicrotask(() => store.ustaw(P('koszt'), k));
  return `<section class="budzet" aria-label="Budżet tygodniowy">
    <div class="et">Budżet tygodniowy</div>
    <div class="kw"><b>${zl(jedz)}</b><span>z ${zl(u.budzet)}</span></div>
    <div class="pasek${jedz > u.budzet ? ' ponad' : ''}" role="progressbar" aria-valuenow="${Math.round(jedz)}" aria-valuemax="${u.budzet}"><i style="width:${Math.min(100, jedz / u.budzet * 100)}%"></i></div>
    ${oszczednosci(l, bez - jedz)}
    <div class="drobne">${jedz <= u.budzet ? `Zostaje ${zl(u.budzet - jedz)}.` : `Ponad budżet o ${zl(jedz - u.budzet)}.`}${par.jedzenie || par.napoje ? ` Wg paragonów wydane: jedzenie ${zl(par.jedzenie)}, napoje ${zl(par.napoje)}.` : ''}</div>
  </section>
  ${kartaSkarbonki()}
  <button class="napbud" data-tab="napoje" aria-label="Napoje">
    ${u.napojeBudzetWl ? `<div class="wiersz"><span>🥤 Napoje</span><span>${zl(wydaneNapoje().razem)} z ${zl(u.budzetNapoje)}</span></div>
    <div class="pasek cienki${wydaneNapoje().razem > u.budzetNapoje ? ' ponad' : ''}"><i style="width:${Math.min(100, wydaneNapoje().razem / (u.budzetNapoje || 1) * 100)}%"></i></div>`
    : `<div class="wiersz" style="margin:0"><span>🥤 Wydane na napoje w tym tygodniu</span><span>${zl(wydaneNapoje().razem)}</span></div>`}
  </button>`;
}

function oszczednosci(l, suma) {
  const poz = l.filter(p => !p.dom && p.bezPromo - p.koszt >= 0.005).sort((a, b) => (b.bezPromo - b.koszt) - (a.bezPromo - a.koszt));
  if (!poz.length) return `<div class="oszcz">Brak promocji na produkty z tego tygodnia</div>`;
  return `<details class="oszcz"><summary>✓ ${zl(Math.max(0, suma))} zaoszczędzone dzięki promocjom <span class="str">⌄</span></summary>
    <p class="drobne">Porównanie z ceną bez promocji, za tę samą ilość:</p>
    ${poz.map(p => `<div class="osz-poz"><span>${esc(p.nazwa)} <small>${esc(p.zrodlo.sklep)}${p.zrodlo.war ? `, ${esc(p.zrodlo.war)}` : ''}</small></span>
      <span><s>${zl(p.bezPromo)}</s> → ${zl(p.koszt)} <b>−${zl(p.bezPromo - p.koszt)}</b></span></div>`).join('')}
  </details>`;
}

function renderJadlospis() {
  if (wybieranie) return renderWybor();
  const u = ust(), w = wybor(), l = zakupy(w);
  const naglowek = `<header class="gora"><div><div class="marka"><img src="img/logo.svg" alt="" width="30" height="30"><span><b>Food</b>Balance</span></div><h1>Twój tydzień</h1><p>${dataPl(D.dni[0].data)} – ${dataPl(D.dni.at(-1).data)} · ${syncTxt()}</p></div>
    <button class="ikbtn" data-ustawienia aria-label="Ustawienia">⚙️</button></header>`;

  if (!zaplanowany()) {
    return `${naglowek}
    <section class="cta">
      <div class="cta-ik">🗓️</div>
      <h2>${dzisDzienWyborow() ? 'Dziś dzień wyborów!' : 'Zaplanuj ten tydzień'}</h2>
      <p>Wybierz 7 obiadów z ok. 20 propozycji (na górze ulubione i dania z promocjami ${esc(zSklepow())}). Apka sama rozłoży je na dni tygodnia.</p>
      <button class="btn glowny" data-wybieraj>Wybierz 7 obiadów</button>
      ${zazn().o.length ? `<p class="drobne">Zaczęte: wybrano ${zazn().o.length} z ${CEL}.</p>` : ''}
    </section>`;
  }
  const d = D.dni[dzien], wd = w[dzien];
  const karta = (id, rodzaj, i) => {
    const r = D.dania[id], k = kosztDaniaOsobno(D, id, u.osoby, u.porcje), maly = rodzaj !== 'obiad';
    return `<article class="danie${maly ? ' maly' : ''}">
      <div class="foto" data-przepis="${esc(id)}">${imgDania(id)}<span class="plakietka">ok. ${zl(k.suma)}</span></div>
      <div class="akcje">
        ${rodzaj !== 'extra' ? `<button data-zamien="${rodzaj}" aria-label="Inna propozycja z puli tygodnia">🔄</button><button data-przenies="${rodzaj}" aria-label="Zamień z innym dniem">⇄</button>` : ''}
        ${rodzaj !== 'obiad' ? `<button data-usun="${rodzaj}" data-i="${i ?? ''}" aria-label="Usuń">✕</button>` : ''}
      </div>
      <div class="tresc" data-przepis="${esc(id)}">
        <div class="typ">${rodzaj === 'zupa' ? 'Zupa' : rodzaj === 'extra' ? 'Dodatkowe danie' : 'Drugie danie'} ${serce(id)}</div>
        <h3>${esc(r.nazwa)}</h3>
        <div class="meta">${r.czas} min · ${porcjeTxt(u)} · ★ ${ocena(r)}</div>
      </div></article>`;
  };
  return `${naglowek}
  ${dzisDzienWyborow() ? `<button class="baner" data-wybieraj>🗓️ Dziś dzień wyborów: zaplanuj nowy tydzień →</button>` : ''}
  ${kartaBudzetu(l)}
  <div class="dni" role="tablist">${D.dni.map((x, i) => {
    const dt = new Date(x.data + 'T12:00');
    return `<button class="dzien${i === dzien ? ' on' : ''}" data-dzien="${i}" role="tab" aria-selected="${i === dzien}" aria-label="${esc(x.dzien)}">
      ${SKROTY_DNI[dt.getDay()]}<b>${dt.getDate()}</b>${w[i].o ? '' : '<span class="kropka pusty"></span>'}</button>`;
  }).join('')}</div>
  ${wd.o ? karta(wd.o, 'obiad') : `<button class="dodaj duzy" data-wybierzna="o">+ Wybierz drugie danie na ${esc(d.dzien.toLowerCase())}</button>`}
  ${wd.z ? karta(wd.z, 'zupa') : `<button class="dodaj" data-wybierzna="z">+ Dodaj zupę</button>`}
  ${wd.x.map((id, i) => karta(id, 'extra', i)).join('')}
  <div class="przyciski"><button class="btn glowny" data-dopelnij>Dopełnij do ${zl(u.budzet)}</button><button class="btn" data-wybieraj>Zaplanuj nowy tydzień</button></div>
  <div class="etykieta">Wielkość porcji</div>${segPorcje(u)}
  <p class="drobne">Cena „ok. X zł” na zdjęciu to zakupy, gdybyś robił tylko to danie (całe opakowania). Budżet na górze liczy cały tydzień: wspólne produkty kupujesz raz. 🔄 podmienia danie na inne z propozycji tego tygodnia, ⇄ zamienia dni. ${gazetkiTxt()}</p>`;
}

const segPorcje = u => `<div class="seg" role="radiogroup" aria-label="Wielkość porcji">${[[1, 'Zwykłe'], [1.5, 'Większe ×1,5'], [2, 'Podwójne ×2']].map(([v, t]) =>
  `<button role="radio" aria-checked="${u.porcje === v}" class="${u.porcje === v ? 'on' : ''}" data-porcje="${v}">${t}</button>`).join('')}</div>`;
const porcjeTxt = u => { const n = u.osoby * u.porcje; return `${String(n).replace('.', ',')} ${n === 1 ? 'porcja' : n < 5 ? 'porcje' : 'porcji'}`; };
const syncTxt = () => ({ online: 'zsynchronizowane', offline: 'offline, zapiszę później', laczenie: 'łączę…', lokalny: 'tylko na tym urządzeniu' }[store.tryb]);
function gazetkiTxt() {
  const g = sklepyWl().map(s => [s, D0.gazetki?.[s]]).filter(([, x]) => x);
  return g.length ? `Ceny z gazetek: ${g.map(([s, x]) => `${s}${x.do ? ` (do ${dataKr(x.do)})` : ''}`).join(', ')}; produkty bez promocji liczone zwykłą ceną.` : 'Brak gazetek, liczone zwykłe ceny.';
}
function wydaneWTygodniu() {
  const out = { jedzenie: 0, napoje: 0 };
  for (const p of Object.values(S.paragony || {})) if ((p.data || '') >= D0.start) { out.jedzenie += p.jedzenie || 0; out.napoje += p.napoje || 0; }
  return out;
}

// ---------- Wybór 7 obiadów ----------
function renderWybor() {
  const u = ust(), p = pula(), z = zazn();
  const sel = new Set(z.o), selZ = new Set(z.z);
  // budżet na żywo: wybrane dania rozłożone byle jak (koszt nie zależy od dni)
  const w = D.dni.map((_, i) => ({ o: z.o[i] || null, z: z.z[i] || null, x: i === 6 ? z.o.slice(7).concat(z.z.slice(7)) : [] }));
  const l = zakupy(w), jedz = sumaJedzenia(l);
  return `<header class="gora"><div><h1>Wybierz ${CEL} obiadów</h1><p>Tydzień ${dataPl(D.dni[0].data)} – ${dataPl(D.dni.at(-1).data)}. Zaznaczać możecie oboje.</p></div>
    <button class="ikbtn" data-zamknijwybor aria-label="Wróć">✕</button></header>
  <section class="budzet licznikwyb">
    <div class="kw"><b>${z.o.length} z ${CEL}</b><span>drugich dań${z.z.length ? ` + ${z.z.length} zup` : ''}</span></div>
    <div class="pasek"><i style="width:${Math.min(100, z.o.length / CEL * 100)}%"></i></div>
    <div class="drobne">Zakupy na wybrane dania: <b>${zl(jedz)}</b> z ${zl(u.budzet)}${jedz > u.budzet ? ' (ponad budżet)' : ''}</div>
  </section>
  <div class="szukajka">
    <input type="search" data-szukaj placeholder="🔍 Szukaj dania lub składnika (np. dynia, pierogi)" value="${esc(wyb.q)}" aria-label="Szukaj dania">
    <div class="chipsy">${FILTRY_WYB.map(([k, t]) => `<button class="chip${wyb.f.has(k) ? ' on' : ''}" data-fwyb="${k}">${t}</button>`).join('')}</div>
  </div>
  <div id="wyb-listy">${listyWyboru()}</div>
  <div class="dolwyb"><button class="btn glowny" data-rozloz ${z.o.length ? '' : 'disabled'}>Rozłóż na tydzień (${z.o.length}${z.z.length ? ` + ${z.z.length} zup` : ''})</button></div>
  <p class="drobne">Kolejność propozycji: ulubione ♥, dania z promocjami, ocena i różnorodność. Apka rozłoży dania tak, żeby te ze świeżymi warzywami i nabiałem były na początku tygodnia, a dłuższe (60 min i więcej) w weekend.</p>`;
}
// ---------- wybór: wyszukiwarka, filtry i „pokaż więcej” ----------
const wyb = { q: '', f: new Set(), ileO: 20, ileZ: 10 };
const FILTRY_WYB = [['ulub', '♥ Ulubione'], ['szybkie', '⏱ do 30 min'], ['tanie', '💰 do 20 zł'], ['promo', '🏷 promocje'],
  ['spiz', '🥫 Z tego, co mam'], ['strączki', 'Strączki'], ['nabiał', 'Nabiał'], ['jajka', 'Jajka'], ['warzywa', 'Warzywa']];
const normTxt = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');
let rankingCache = null;
function ranking() {   // wszystkie dania w kolejności jak pula propozycji (ulubione, promocje, ocena, różnorodność)
  const u = ust(), klucz = JSON.stringify([D.start, u.osoby, u.porcje, Object.keys(S.ulubione || {}).sort(), sklepyWl(), spizDoPuli(), pilneDoPuli()]);
  if (rankingCache?.klucz !== klucz) rankingCache = { klucz, ...ulozPule(D, u.osoby, u.porcje, S.ulubione || {}, 999, 999, spizDoPuli(), pilneDoPuli()) };
  return rankingCache;
}
function pasujeWyb(id) {
  const r = D.dania[id], u = ust();
  if (wyb.q) {
    const q = normTxt(wyb.q.trim());
    const tekst = normTxt(r.nazwa + ' ' + Object.keys(r.skl).map(k => D.skladniki[k]?.nazwa || k).join(' '));
    if (!q.split(/\s+/).every(s => tekst.includes(s))) return false;
  }
  const bialka = ['strączki', 'nabiał', 'jajka', 'warzywa'].filter(b => wyb.f.has(b));
  if (bialka.length && !bialka.includes(r.bialko)) return false;
  if (wyb.f.has('ulub') && !ulub(id)) return false;
  if (wyb.f.has('szybkie') && r.czas > 30) return false;
  if (wyb.f.has('promo') && !maPromo(id)) return false;
  if (wyb.f.has('spiz') && !zTegoCoMam(id)) return false;
  if (wyb.f.has('tanie') && kosztDaniaOsobno(D, id, u.osoby, u.porcje).suma > 20) return false;
  return true;
}
function listyWyboru() {
  const p = pula(), z = zazn(), sel = new Set(z.o), selZ = new Set(z.z), rk = ranking();
  const szuka = wyb.q.trim() || wyb.f.size;
  const lista = (pulaIds, wszystkie, wybrane, ile) => {
    if (szuka) { const l = wszystkie.filter(pasujeWyb); return wyb.f.has('spiz') ? l.sort((a, b) => oszczSpiz(b) - oszczSpiz(a)) : l; }
    // najpierw propozycje z puli, potem kolejne z rankingu; wybrane spoza listy zawsze widać
    const kolej = [...new Set([...pulaIds, ...wszystkie])];
    const ids = kolej.slice(0, ile);
    for (const id of wybrane) if (!ids.includes(id)) ids.push(id);
    return ids;
  };
  const ob = lista(p.obiady, rk.obiady, z.o, wyb.ileO), zu = lista(p.zupy, rk.zupy, z.z, wyb.ileZ);
  const nO = rk.obiady.length, nZ = rk.zupy.length;
  return `<h2 class="sekcja">Drugie dania <small>(${szuka ? `znaleziono ${ob.length}` : `${Math.min(wyb.ileO, nO)} z ${nO}`})</small></h2>
  ${ob.length ? `<div class="siatka">${ob.map(id => kafelWyboru(id, sel)).join('')}</div>` : '<p class="puste">Nic nie pasuje. Zmień wyszukiwanie albo filtry.</p>'}
  ${!szuka && wyb.ileO < nO ? `<div class="przyciski"><button class="btn" data-wiecej="o">Pokaż więcej propozycji (+20)</button></div>` : ''}
  <h2 class="sekcja">Zupy <small>(opcjonalnie, 0–${CEL}${szuka ? ` · znaleziono ${zu.length}` : ''})</small></h2>
  ${zu.length ? `<div class="siatka">${zu.map(id => kafelWyboru(id, selZ)).join('')}</div>` : '<p class="puste">Brak zup dla tych filtrów.</p>'}
  ${!szuka && wyb.ileZ < nZ ? `<div class="przyciski"><button class="btn" data-wiecej="z">Pokaż więcej zup</button></div>` : ''}`;
}
function kafelWyboru(id, zbior) {
  const u = ust(), r = D.dania[id], k = kosztDaniaOsobno(D, id, u.osoby, u.porcje), on = zbior.has(id), promo = maPromo(id);
  return `<div class="kafel wyb${on ? ' on' : ''}">
      <button class="kafel-klik" data-zaznacz="${esc(id)}" aria-pressed="${on}" aria-label="${on ? 'Odznacz' : 'Wybierz'} ${esc(r.nazwa)}">
        ${imgDania(id)}<span class="ptaszek">${on ? '✓' : ''}</span>${promo ? '<span class="promo">promocja</span>' : ''}${(() => { const pil = Object.keys(D.dania[id].skl).filter(k => k in pilneDoPuli()); if (pil.length) return `<span class="spiz-plak zuzyje">♻ zużyje: ${esc(pil.map(k => krotkaNazwa(D.skladniki[k].nazwa).toLowerCase()).join(', '))}</span>`;
          const x = oszczSpiz(id); return x >= 1 ? `<span class="spiz-plak">🥫 −${zl(x)}</span>` : ''; })()}
        <div><b>${esc(r.nazwa)}</b><small>${r.czas} min · ★ ${ocena(r)} · ok. ${zl(k.suma)}</small></div></button>
      ${serce(id)}<button class="info" data-przepis="${esc(id)}" aria-label="Przepis">ⓘ</button></div>`;
}
function odswiezListyWyboru() { const el = $('#wyb-listy'); if (el) { el.innerHTML = listyWyboru(); zaladujPliki(el); } }

function maPromo(id) {
  const u = ust();
  return Object.entries(D.dania[id].skl).some(([k, v]) => { const s = D.skladniki[k]; return s && !s.dom && s.zr.length && najtaniej(s, v * u.osoby * u.porcje)?.z.promo; });
}

function zacznijWybor(bezRozliczenia = false) {
  if (!bezRozliczenia && zaplanowany() && !SK().rozliczone?.[D0.start] && !wybieranie) { arkuszRozliczenia(D0.start, 'wybor'); return; }
  const u = ust();
  // pulę układamy od nowa, gdy jej nie ma albo zmieniła się spiżarnia (zaznaczone dania zostają, widać je zawsze)
  const kluczSpiz = JSON.stringify(spizDoPuli()) + (Object.keys(pilneDoPuli()).length ? JSON.stringify(Object.keys(pilneDoPuli()).sort()) : '');
  if (!tyg().pula?.obiady?.length || (tyg().pula.spiz ?? '{}') !== kluczSpiz)
    store.ustaw(P('pula'), { ...ulozPule(D, u.osoby, u.porcje, S.ulubione || {}, 20, 10, spizDoPuli(), pilneDoPuli()), spiz: kluczSpiz });
  wybieranie = true; tab = 'jadlospis'; render(); scrollTo(0, 0);
}
function rozlozTydzien() {
  const z = zazn(), u = ust();
  const plan = rozloz(D, z.o, z.z, pilneDoPuli());
  plan.forEach((x, i) => store.ustaw(P(`wybor/${i}`), { o: x.o || null, z: x.z || null, x: x.x?.length ? x.x : null }));
  wybieranie = false; dzien = 0; render(); scrollTo(0, 0);
  toast(`Rozłożono ${z.o.length} obiadów na tydzień`);
}

// ---------- Zakupy ----------
function renderZakupy() {
  const l = zakupy(), odh = tyg().odh || {}, napoje = tyg().napoje || {}, hint = podpowiedzMam();
  const napL = Object.entries(napoje);
  const n = l.length + napL.length;
  const gotowe = l.filter(p => odh[p.k] || p.dom).length + napL.filter(([id]) => odh['n_' + id]).length;
  const razem = sumaJedzenia(l) + kosztNapojow(napoje);
  const zachL = Object.entries(tyg().zach || {});
  const grupy = D.grupy.map(g => {
    const poz = (g === 'Napoje' || g === 'Napoje zero') ? napL.map(([id, x]) => ({ napoj: true, id, ...x })) : l.filter(p => p.grupa === g);
    if (!poz.length) return '';
    return `<details class="grupa" open><summary>${esc(g)} <span class="pig">${poz.length}</span><span class="str">⌄</span></summary>
      ${poz.map(p => p.napoj ? wierszNapoju(p, odh) : wierszProduktu(p, odh, hint)).join('')}</details>`;
  }).join('') + (zachL.length ? `<details class="grupa" open><summary>Zachcianki 💰 <span class="pig">${zachL.length}</span><span class="str">⌄</span></summary>
      <p class="drobne">Płacisz ze skarbonki, nie z budżetu na jedzenie: ${zl(planZach())}.</p>
      ${zachL.map(([id, x]) => wierszNapoju({ id: 'z_' + id, ...x, img: 'img/brak.webp' }, odh)).join('')}</details>` : '');
  return `<header class="gora"><div><h1>Zakupy</h1><p>Wszystko, czego potrzebujesz na posiłki w tym tygodniu.</p></div>
    <button class="ikbtn" data-udostepnij aria-label="Udostępnij listę">📤</button></header>
  <section class="postep"><div class="wiersz">${gotowe} z ${n} gotowe<span>Razem ok. ${zl(razem)}</span></div>
    <div class="pasek"><i style="width:${n ? gotowe / n * 100 : 0}%"></i></div></section>
  ${grupy || `<p class="puste">Lista jest pusta. ${zaplanowany() ? '' : 'Najpierw wybierz obiady na tydzień w zakładce Jadłospis.'}</p>`}
  <button class="btn" style="width:100%;margin-top:16px" data-tab="paragony">🧾 Skanuj paragon</button>`;
}
function wierszProduktu(p, odh, hint = new Set()) {
  const z = p.zrodlo, cena = S.ceny?.[p.k], podp = !p.dom && !odh[p.k] && hint.has(p.k);
  const zr = p.dom ? (p.zSpiz > 0 && !tyg().mam?.[p.k] ? '🥫 jest w spiżarni' : '🏠 mam w domu') : p.zSpiz > 0 && !odh[p.k] ? `🥫 w spiżarni ${fmtIlosc(p.zSpiz, p.j)}, dokup resztę${z?.promo ? ` · ${esc(z.sklep)}` : ''}` : podp ? '🏠 w zeszłym tygodniu było w domu, potwierdź' : !z ? 'brak ceny' : z.promo
    ? `${esc(z.sklep)}${z.produkt && z.produkt !== p.nazwa ? ` · ${esc(z.produkt)}` : ''}${z.war ? ` · <span class="war">${esc(z.war)}</span>` : ''}`
    : 'zwykła cena';
  return `<div class="poz${odh[p.k] ? ' zrobione' : ''}${p.dom ? ' wdomu' : ''}">
    <button class="ok" data-odh="${esc(p.k)}" aria-pressed="${!!odh[p.k]}" aria-label="Kupione: ${esc(p.nazwa)}">${odh[p.k] ? '✓' : ''}</button>
    ${img(p.img, p.nazwa, 'ikp')}
    <div class="srodek"><div class="nz">${esc(p.nazwa)}</div><div class="sk">${zr}${cena && !p.dom ? ` · ostatnio na paragonie ${zl(cena.cena)}` : ''}</div></div>
    <div class="il">${esc(p.ilosc).replace(' (', '<br>(').replace(/(\d) (g|ml|kg|l)\)/, '$1&nbsp;$2)')}${p.dom || p.bezCeny ? '' : `<small>${zl(p.koszt)}</small>`}</div>
    <button class="dom${p.dom ? ' on' : podp ? ' hint' : ''}" data-mam="${esc(p.k)}" aria-pressed="${p.dom}" aria-label="${p.dom ? 'Nie mam w domu' : 'Mam w domu'}: ${esc(p.nazwa)}">🏠</button></div>`;
}
function wierszNapoju(p, odh) {
  const k = 'n_' + p.id;
  return `<div class="poz${odh[k] ? ' zrobione' : ''}">
    <button class="ok" data-odh="${esc(k)}" aria-pressed="${!!odh[k]}" aria-label="Odhacz ${esc(p.nazwa)}">${odh[k] ? '✓' : ''}</button>
    ${img(p.img, p.nazwa, 'ikp')}
    <div class="srodek"><div class="nz">${esc(p.nazwa)}</div><div class="sk">${esc(p.sklep)}${p.war ? ` · <span class="war">${esc(p.war)}</span>` : ''}</div></div>
    <div class="il">${p.szt} szt.<small>${zl(p.cena * p.szt)}</small></div></div>`;
}

// ---------- Napoje ----------
function ostatnioKupowane() {
  const m = new Map();
  for (const p of Object.values(S.paragony || {}).sort((a, b) => (a.data || '').localeCompare(b.data || '')))
    for (const x of p.pozycje || []) if (x.skladnik === 'napoje') m.set(normalizuj(x.nazwa), { nazwa: x.nazwa, cena: Math.round(x.kwota / (x.ilosc || 1) * 100) / 100, data: p.data, sklep: p.sklep });
  return [...m.values()].reverse().slice(0, 8);
}
function wydaneNapoje(start = D0.start) {
  const par = paragonyTygodnia(S.paragony, start).reduce((a, p) => a + (+p.napoje || 0), 0);
  const odh = S.tyg?.[start]?.odh || {};
  // z listy liczymy to, co jeszcze nie kupione (kupione przyjdzie z paragonu)
  const lista = Object.entries(S.tyg?.[start]?.napoje || {}).filter(([id]) => !odh['n_' + id]).reduce((a, [, n]) => a + n.cena * n.szt, 0);
  return { paragony: Math.round(par * 100) / 100, lista: Math.round(lista * 100) / 100, razem: Math.round((par + lista) * 100) / 100 };
}
function historiaNapojow(ile = 4) {
  const out = [];
  for (let i = 1; i <= ile; i++) {
    const st = plusDni(D0.start, -7 * i), p = paragonyTygodnia(S.paragony, st);
    if (p.length) out.push({ start: st, kwota: Math.round(p.reduce((a, x) => a + (+x.napoje || 0), 0) * 100) / 100 });
  }
  return out;
}
function renderNapoje() {
  const u = ust(), napoje = tyg().napoje || {}, wn = wydaneNapoje(), hn = historiaNapojow();
  const licznik = id => napoje[id]?.szt || 0;
  const wiersz = (id, n, opis) => `<div class="oferta">${img(n.img || 'img/produkty/napoj_napoj.webp', n.nazwa, 'ikp')}
    <div class="srodek" style="flex:1;min-width:0"><div class="nz"><b>${esc(n.nazwa)}</b></div><div class="sk">${opis}</div>${napojWDomu(n) ? `<div class="masz-dom">🥫 masz w domu: ${napojWDomu(n)}</div>` : ''}</div>
    <div class="ilosc">${licznik(id) ? `<button class="okr" data-napoj="${esc(id)}" data-zm="-1" aria-label="Mniej">−</button><b>${licznik(id)}</b>` : ''}
      <button class="okr plus" data-napoj="${esc(id)}" data-zm="1" aria-label="Dodaj do listy">+</button></div></div>`;
  const oferty = D.napoje.map(o => wiersz(o.id, o, `${esc(o.sklep)} · ${fmtIlosc(o.ml, 'ml')} · <b>${zl(o.cena)}</b>${o.cena_reg ? ` <s>${zl(o.cena_reg)}</s>` : ''}${o.war ? ` · <span class="war">${esc(o.war)}</span>` : ''}${o.do ? ` · do ${dataKr(o.do)}` : ''}`)).join('');
  const ost = ostatnioKupowane();
  const dodane = Object.entries(napoje);
  return `<header class="gora"><div><h1>Napoje</h1><p>Promocje na napoje i ile na nie wydajecie.</p></div>
    <button class="ikbtn" data-ustawienia aria-label="Ustawienia">⚙️</button></header>
  <section class="budzet"><div class="et">Wydane na napoje w tym tygodniu</div>
    <div class="kw"><b>${zl(wn.razem)}</b>${u.napojeBudzetWl ? `<span>z ${zl(u.budzetNapoje)}</span>` : ''}</div>
    ${u.napojeBudzetWl ? `<div class="pasek${wn.razem > u.budzetNapoje ? ' ponad' : ''}"><i style="width:${Math.min(100, wn.razem / (u.budzetNapoje || 1) * 100)}%"></i></div>` : ''}
    <div class="drobne">Z paragonów: ${zl(wn.paragony)} · na liście zakupów: ${zl(wn.lista)}${dodane.length ? ` (${dodane.map(([, n]) => `${esc(n.nazwa)} ×${n.szt}`).join(', ')})` : ''}</div>
    ${hn.length ? `<div class="hist-nap">${hn.map(h => `<div><span>${dataKr(h.start)}</span><b>${zl(h.kwota)}</b></div>`).join('')}</div>
    <div class="drobne">Średnio ${zl(hn.reduce((a, h) => a + h.kwota, 0) / hn.length)} na tydzień (ostatnie ${hn.length} tyg., z paragonów)</div>` : ''}</section>
  <h2 class="sekcja">W promocji w tym tygodniu</h2>
  ${oferty || `<p class="puste">W tym tygodniu w gazetce ${esc(zSklepow().replace(/^z /, ''))} nie znalazłem promocji na napoje.${ost.length ? ' Poniżej napoje, które ostatnio kupowaliście (ceny z paragonów).' : ' Gdy zeskanujesz paragon z napojami, pokażą się tu jako „ostatnio kupowane”.'}</p>`}
  ${ost.length ? `<h2 class="sekcja">Ostatnio kupowane</h2>${ost.map(n => wiersz('p_' + bezpiecznyKlucz(normalizuj(n.nazwa)), n, `${esc(n.sklep || '')} · ${zl(n.cena)} z paragonu ${esc(n.data || '')}`)).join('')}` : ''}`;
}

// ---------- Skarbonka ----------
const SK = () => S.skarbonka || {};
function tygodnieDoRozliczenia() {
  const lista = doRozliczenia(S.tyg, SK().rozliczone, D0.start);
  const dzis = new Date().toISOString().slice(0, 10), u = ust();
  const koniec = D0.dni.at(-1).data, przedWyborami = new Date().getDay() === (+u.dzienWyborow + 6) % 7;
  if (zaplanowany() && !SK().rozliczone?.[D0.start] && (dzis >= koniec || przedWyborami)) lista.push(D0.start);
  return lista;
}
function rozliczenie(start) {
  const u = ust(), t = S.tyg?.[start] || {};
  return resztaTygodnia({ budzet: u.budzet, budzetNapoje: u.napojeBudzetWl ? u.budzetNapoje : 0, liczNapoje: !!u.napojeBudzetWl,
    paragony: paragonyTygodnia(S.paragony, start), planJedzenie: t.koszt?.j || 0, planNapoje: t.koszt?.n || 0 });
}
function kartaSkarbonki() {
  const s = saldo(SK().wpisy), dr = tygodnieDoRozliczenia();
  const r = dr.length ? rozliczenie(dr[0]) : null;
  return `<button class="skarb-karta" data-tab="skarbonka" aria-label="Skarbonka">
    <span class="swinka-mala">💰</span><span class="srodek"><b>Skarbonka na zachcianki: ${zl(s)}</b>
    <small>${s < 0 ? `Brakuje ${zl(-s)}` : 'Słodycze, przekąski, coś extra'}</small></span>
    ${r ? `<span class="pill">${r.doWrzucenia > 0 ? `Wrzuć ${zl(r.doWrzucenia)}` : 'Rozlicz tydzień'}</span>` : '<span class="str">›</span>'}</button>`;
}
const zachWl = () => (D.zachcianki || []).filter(z => sklepyWl().includes(z.sklep));
const planZach = () => Object.values(tyg().zach || {}).reduce((a, z) => a + z.cena * z.szt, 0);
function renderSkarbonka() {
  const sk = SK(), s = saldo(sk.wpisy), dr = tygodnieDoRozliczenia(), plan = planZach(), po = Math.round((s - plan) * 100) / 100;
  const zach = tyg().zach || {};
  const hist = Object.entries(sk.wpisy || {}).sort((a, b) => (b[1].data || '').localeCompare(a[1].data || '') || b[0].localeCompare(a[0]));
  const oferta = z => { const n = zach[z.id]?.szt || 0, brak = Math.round((z.cena - Math.max(0, po + (n ? z.cena * n : 0) - (n ? z.cena * (n - 1) : 0))) * 100) / 100;
    return `<div class="oferta"><span class="ik-zach">🍫</span>
    <div class="srodek" style="flex:1;min-width:0"><div class="nz"><b>${esc(z.nazwa)}</b></div>
      <div class="sk">${esc(z.sklep)} · <b>${zl(z.cena)}</b>${z.cena_reg ? ` <s>${zl(z.cena_reg)}</s>` : ''}${z.war ? ` · <span class="war">${esc(z.war)}</span>` : ''}${z.do ? ` · do ${dataKr(z.do)}` : ''}</div>
      <div class="sk">${n ? `na liście: ${n} szt.` : po >= z.cena ? '<span class="starcza">✓ starcza ze skarbonki</span>' : `<span class="brakuje">brakuje ${zl(z.cena - Math.max(0, po))}</span>`}</div></div>
    <div class="ilosc">${n ? `<button class="okr" data-zach="${esc(z.id)}" data-zm="-1" aria-label="Mniej">−</button><b>${n}</b>` : ''}
      <button class="okr plus" data-zach="${esc(z.id)}" data-zm="1" aria-label="Dodaj do listy">+</button></div></div>`; };
  return `<header class="gora"><div><h1>Skarbonka na zachcianki 💰</h1><p>Co zostanie z budżetu na jedzenie i napoje, wydajecie na słodycze, przekąski i coś extra.</p></div>
    <button class="ikbtn" data-tab="jadlospis" aria-label="Wróć">✕</button></header>
  <section class="skarb">
    <div class="swinka zast" aria-hidden="true">💰</div>
    <div class="saldo${s < 0 ? ' ujemne' : ''}">${s < 0 ? `Brakuje ${zl(-s)}` : `Masz ${zl(s)}`}</div><div class="et">na zachcianki</div>
    ${plan ? `<p class="drobne">Zachcianki na liście zakupów: ${zl(plan)}. ${po >= 0 ? `Po zakupach zostanie ${zl(po)}.` : `<span class="brakuje">Brakuje ${zl(-po)}.</span>`}</p>` : ''}
    <div class="przyciski"><button class="btn glowny" data-ruch="wyplata">🍫 Wydaj na zachciankę</button><button class="btn" data-ruch="wplata">+ Dorzuć</button></div>
  </section>
  ${dr.map(st => { const r = rozliczenie(st); return `<button class="baner" data-rozlicz="${st}">🗓️ Tydzień od ${dataKr(st)}: ${r.przekroczono ? `przekroczono o ${zl(r.przekroczono)}` : `zostało ${zl(r.doWrzucenia)}${r.szac ? ' (szacunkowo)' : ''}`}. Rozlicz →</button>`; }).join('')}
  <h2 class="sekcja">Zachcianki w promocji</h2>
  ${zachWl().length ? zachWl().map(oferta).join('') : `<p class="puste">W gazetce ${esc(zSklepow().replace(/^z /, ''))} nie znalazłem w tym tygodniu promocji na słodycze i przekąski.</p>`}
  <h2 class="sekcja">Historia</h2>
  ${hist.length ? hist.map(([id, w]) => `<div class="paragon"><div class="srodek"><b class="${w.typ === 'wyplata' ? 'minus' : 'plus'}">${w.typ === 'wyplata' ? '−' : '+'}${zl(w.kwota)}</b> · ${esc(w.opis || '')}
      <div class="drobne">${esc(w.data || '')}${w.typ === 'tydzien' ? ` · budżet ${zl(w.budzet || 0)}, wydane ${zl(w.wydane || 0)}${w.szac ? ' (szacunkowo)' : ''}` : ''}</div></div>
      ${id.startsWith('p_') ? '' : `<button class="ikbtn" data-usunwpis="${esc(id)}" aria-label="Usuń wpis">🗑️</button>`}</div>`).join('')
    : '<p class="puste">Jeszcze pusto. Na koniec tygodnia apka zaproponuje wrzucenie tego, co zostało z budżetu na jedzenie i napoje. Zachcianki z paragonów (słodycze, chipsy, lody…) same zmniejszą saldo.</p>'}`;
}
function arkuszRozliczenia(start, potem) {
  const u = ust(), r = rozliczenie(start);
  pokazArkusz(`<div class="panel" role="dialog" aria-label="Rozlicz tydzień"><button class="ikbtn zamknij" data-zamknij aria-label="Zamknij">✕</button><div class="wn">
    <h2>💰 Tydzień od ${dataKr(start)}</h2>
    <div class="osz-poz"><span>Jedzenie: budżet ${zl(u.budzet)}</span><span>wydane ${zl(r.wydJ)}</span></div>
    ${u.napojeBudzetWl ? `<div class="osz-poz"><span>Napoje: budżet ${zl(u.budzetNapoje)}</span><span>wydane ${zl(r.wydN)}</span></div>` : '<p class="drobne">Napoje nie wliczają się do skarbonki (bez budżetu na napoje).</p>'}
    <p class="drobne">${r.szac ? 'Brak paragonów z tego tygodnia, więc „wydane” to koszt z planu (szacunkowo).' : `Wydane według ${paragonyTygodnia(S.paragony, start).length} paragonów.`}</p>
    ${r.przekroczono ? `<div class="kontrola zle">Przekroczono budżet o ${zl(r.przekroczono)}. Do skarbonki nic nie trafia.</div>`
      : `<div class="kontrola ok">Zostało ${zl(r.doWrzucenia)}</div>
      <label class="pole"><span>Ile wrzucić do skarbonki (zł)</span><input type="number" min="0" step="0.01" inputmode="decimal" data-kwotawrzuc value="${r.doWrzucenia.toFixed(2)}"></label>`}
    <div class="przyciski"><button class="btn" data-pomin="${start}" data-potem="${potem || ''}">${r.przekroczono ? 'OK, zamknij tydzień' : 'Pomiń'}</button>
      ${r.przekroczono ? '' : `<button class="btn glowny" data-wrzuc="${start}" data-potem="${potem || ''}">Wrzuć do skarbonki</button>`}</div>
  </div></div>`);
}
function zamknijTydzien(start, kwota) {
  const u = ust(), r = rozliczenie(start);
  if (kwota > 0) store.ustaw(`skarbonka/wpisy/t_${start}`, { typ: 'tydzien', data: plusDni(start, 6) <= new Date().toISOString().slice(0, 10) ? plusDni(start, 6) : new Date().toISOString().slice(0, 10),
    kwota: Math.round(kwota * 100) / 100, opis: `Reszta z tygodnia od ${dataKr(start)}`, budzet: u.budzet + (u.napojeBudzetWl ? u.budzetNapoje : 0), wydane: Math.round((r.wydJ + r.wydN) * 100) / 100, szac: r.szac });
  store.ustaw(`skarbonka/rozliczone/${start}`, true);
}
function arkuszRuchu(typ) {
  pokazArkusz(`<div class="panel" role="dialog" aria-label="${typ === 'wplata' ? 'Wpłać' : 'Wypłać'}"><button class="ikbtn zamknij" data-zamknij aria-label="Zamknij">✕</button><div class="wn">
    <h2>${typ === 'wplata' ? 'Dorzuć do skarbonki' : '🍫 Wydaj na zachciankę'}</h2>
    ${typ === 'wyplata' ? `<p class="drobne">W skarbonce: ${zl(saldo(SK().wpisy))}</p>` : ''}
    <label class="pole"><span>Kwota (zł)</span><input type="number" min="0.01" step="0.01" inputmode="decimal" data-ruchkwota autofocus></label>
    <label class="pole"><span>Opis</span><input data-ruchopis placeholder="${typ === 'wplata' ? 'np. reszta z zakupów' : 'np. czekolada, lody, chipsy'}"></label>
    <div class="przyciski"><button class="btn glowny" data-zapiszruch="${typ}">Zapisz</button></div></div></div>`);
}
// ---------- Przepisy ----------
function renderPrzepisy() {
  const lista = Object.entries(D.dania).filter(([id, r]) => filtr === 'wszystkie' || (filtr === 'ulubione' ? ulub(id) : r.typ === filtr))
    .sort((a, b) => (ulub(b[0]) - ulub(a[0])) || b[1].ocena - a[1].ocena);
  const nUl = Object.keys(D.dania).filter(ulub).length;
  return `<header class="gora"><div><h1>Przepisy</h1><p>${Object.keys(D.dania).length} dań bez mięsa i ryb</p></div></header>
  ${galeriaNaszych()}
  <div class="chipsy">${[['wszystkie', 'Wszystkie'], ['ulubione', `♥ Ulubione${nUl ? ` (${nUl})` : ''}`], ['obiad', 'Drugie dania'], ['zupa', 'Zupy']].map(([k, t]) =>
    `<button class="chip${filtr === k ? ' on' : ''}" data-filtr="${k}">${t}</button>`).join('')}</div>
  ${lista.length ? `<div class="siatka">${lista.map(([id, r]) => `<div class="kafel"><button class="kafel-klik" data-przepis="${esc(id)}">${imgDania(id)}
    <div><b>${esc(r.nazwa)}</b><small>${r.typ === 'zupa' ? '🥣' : '🍽️'} ${r.czas} min · ★ ${ocena(r)}</small></div></button>${serce(id)}</div>`).join('')}</div>`
    : '<p class="puste">Nie masz jeszcze ulubionych. Kliknij ♡ przy przepisie.</p>'}
  <p class="ai">Zdjęcia dań i ikony produktów wygenerowane przez AI.</p>`;
}

// ---------- Paragony ----------
function renderParagony() {
  if (wer) return renderWeryfikacja();
  const lista = Object.entries(S.paragony || {}).sort((a, b) => (b[1].data || '').localeCompare(a[1].data || ''));
  return `<header class="gora"><div><h1>Paragony</h1><p>Zdjęcie albo PDF paragonu: apka odczyta pozycje i porówna z budżetem.</p></div></header>
  <label class="btn glowny" style="display:block;text-align:center">📷 Dodaj paragon<input type="file" accept="image/*,application/pdf" data-plik hidden></label>
  <div id="ocr"></div>
  <h2 class="sekcja">Zapisane</h2>
  ${lista.length ? lista.map(([id, p]) => `<div class="paragon" data-paragon="${esc(id)}" role="button" tabindex="0"><span class="ik-par">🧾</span><div class="srodek"><b>${zl(p.suma || 0)}</b> · ${esc(p.sklep || 'sklep')}
      <div class="drobne">${esc(p.data || '')} · jedzenie ${zl(p.jedzenie || 0)} · napoje ${zl(p.napoje || 0)}${p.zachcianki ? ` · zachcianki ${zl(p.zachcianki)}` : ''} · ${p.pozycje?.length || 0} pozycji</div></div>
      <span class="str">›</span></div>`).join('') : '<p class="puste">Jeszcze nie ma paragonów.</p>'}
  <p class="drobne">Odczyt działa w przeglądarce (Tesseract.js). Zmniejszony, czarno-biały skan paragonu zapisuje się w Waszej bazie, żebyście mogli go potem obejrzeć. Najlepiej działa e-paragon (PDF) albo równe, ostre zdjęcie.</p>`;
}

const OPCJE_SKL = () => [['', '— wybierz —'], ...Object.entries(D.skladniki).map(([k, s]) => [k, s.nazwa]).sort((a, b) => a[1].localeCompare(b[1], 'pl')), ['napoje', 'Napoje'], ['zachcianki', 'Zachcianka (słodycze, przekąski)'], ['inne', 'Inne (nie z listy)']];
function renderWeryfikacja() {
  const suma = Math.round(wer.pozycje.reduce((a, p) => a + (+p.doZaplaty || 0), 0) * 100) / 100;
  const zgodna = wer.sumaPln != null && Math.abs(suma - wer.sumaPln) < 0.015;
  const opcje = OPCJE_SKL();
  return `<header class="gora"><div><h1>${wer.edytuj ? 'Popraw paragon' : 'Sprawdź paragon'}</h1><p>Popraw nazwy, kwoty i przypisz pozycje. Nowe skróty apka zapamięta.</p></div></header>
  ${podgladSkanu(wer.obrazy, wer.edytuj, wer.strony, true)}
  <div class="kontrola ${zgodna ? 'ok' : 'zle'}">${wer.sumaPln == null ? `Suma pozycji ${zl(suma)}. Nie znalazłem „Suma PLN”, wpisz ją niżej.` :
    zgodna ? `✓ Suma się zgadza: ${zl(suma)}` : `Suma pozycji ${zl(suma)} ≠ Suma PLN ${zl(wer.sumaPln)} (różnica ${zl(Math.abs(suma - wer.sumaPln))})`}</div>
  <label class="pole"><span>Suma PLN z paragonu</span><input type="number" step="0.01" inputmode="decimal" data-wer="sumaPln" value="${wer.sumaPln ?? ''}"></label>
  <div style="display:flex;gap:10px"><label class="pole" style="flex:1"><span>Sklep</span><select data-wer="sklep">${['Biedronka', 'Netto', 'Lidl', 'Inny'].map(s => `<option${wer.sklep === s ? ' selected' : ''}>${s}</option>`).join('')}</select></label>
  <label class="pole" style="flex:1"><span>Data</span><input type="date" data-wer="data" value="${esc(wer.data)}"></label></div>
  <div class="wer">${wer.pozycje.map((p, i) => `<div class="rz${p.znany ? '' : ' nowy'}">
    <input value="${esc(p.nazwa)}" data-poz="${i}" data-pole="nazwa" aria-label="Nazwa">
    <input type="number" step="0.01" inputmode="decimal" value="${p.doZaplaty}" data-poz="${i}" data-pole="doZaplaty" aria-label="Kwota">
    <button class="x" data-usunpoz="${i}" aria-label="Usuń pozycję">✕</button>
    <select data-poz="${i}" data-pole="skladnik" aria-label="Co to jest">${opcje.map(([k, t]) => `<option value="${k}"${(p.skladnik || '') === k ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>
    </div>`).join('')}</div>
  <div class="przyciski"><button class="btn maly" data-dodajpoz>+ Pozycja</button></div>
  <div class="przyciski"><button class="btn" data-anuluj>Anuluj</button><button class="btn glowny" data-zapiszparagon>Zapisz paragon</button></div>`;
}

// ---------- arkusze ----------
function renderUstawienia() {
  const u = ust();
  return `<div class="panel" role="dialog" aria-label="Ustawienia"><button class="ikbtn zamknij" data-zamknij aria-label="Zamknij">✕</button><div class="wn">
    <h2>Ustawienia</h2>
    <label class="pole"><span>Budżet na jedzenie na tydzień (zł)</span><input type="number" min="20" step="5" inputmode="numeric" data-ust="budzet" value="${u.budzet}"></label>
    <label class="przelacznik"><input type="checkbox" data-ustbool="napojeBudzetWl"${u.napojeBudzetWl ? ' checked' : ''}> Budżet na napoje</label>
    ${u.napojeBudzetWl ? `<label class="pole"><span>Budżet na napoje na tydzień (zł)</span><input type="number" min="0" step="5" inputmode="numeric" data-ust="budzetNapoje" value="${u.budzetNapoje}"></label>` : '<p class="drobne" style="margin-top:0">Wyłączony: napoje są tylko zliczane.</p>'}
    <label class="pole"><span>Liczba osób</span><select data-ust="osoby">${[1, 2, 3, 4, 5, 6].map(n => `<option${u.osoby === n ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="pole"><span>Dzień wyborów (tego dnia apka przypomni o wyborze 7 obiadów)</span><select data-ust="dzienWyborow">${[1, 2, 3, 4, 5, 6, 0].map(n => `<option value="${n}"${+u.dzienWyborow === n ? ' selected' : ''}>${DNI_TYG[n]}</option>`).join('')}</select></label>
    <div class="pole"><span>Sklepy z promocjami</span>${(D0.sklepy || []).map(s => `<label class="przelacznik"><input type="checkbox" data-sklep="${esc(s)}"${sklepyWl().includes(s) ? ' checked' : ''}> ${esc(s)}</label>`).join('')}
      <p class="drobne">Produkty bez promocji w wybranych sklepach liczone są zwykłą ceną.</p></div>
    <h2 class="sekcja">Wspólne gospodarstwo</h2>
    <p class="drobne">Stan: ${syncTxt()}${store.blad ? ` · ${esc(store.blad)}` : ''}. Osoby w gospodarstwie: ${Object.keys(S.members || {}).length || 1}.</p>
    <div class="przyciski"><button class="btn glowny" data-zapros>Zaproś drugą osobę</button></div>
    <div id="zaproszenie"></div>
    <label class="pole"><span>Masz kod od drugiej osoby? Wpisz go tutaj</span><input data-kod placeholder="np. K7M2PX9Q" autocapitalize="characters"></label>
    <div class="przyciski"><button class="btn" data-dolacz>Dołącz do gospodarstwa</button></div>
    <h2 class="sekcja">Dane</h2>
    <p class="drobne">Działa dla obu osób w gospodarstwie.</p>
    <div class="przyciski"><button class="btn" data-czysc="tydzien">Wyczyść dane tygodnia</button></div>
    <div class="przyciski"><button class="btn uwaga" data-czysc="wszystko">Wyczyść wszystko</button></div>
    <p class="ai">Zdjęcia wygenerowane przez AI. Ceny z gazetek odczytane automatycznie: sprawdzaj je na półce.</p>
  </div></div>`;
}

// czyszczenie danych: tydzień albo wszystko (członkowie, ustawienia i kod zaproszenia zostają)
const CZYSC_WSZYSTKO = ['tyg', 'paragony', 'slownik', 'ceny', 'ulubione', 'skarbonka', 'zdj', 'pliki', 'spizarnia', 'oceny', 'wlasne', 'waznosc', 'wlasne_emoji'];
function wyczysc(co) {
  if (co === 'tydzien') store.ustaw(`tyg/${D0.start}`, null);
  else for (const k of CZYSC_WSZYSTKO) store.ustaw(k, null);
  wybieranie = false; render();
}
function arkuszCzyszczenia(co) {
  const wszystko = co === 'wszystko';
  pokazArkusz(`<div class="panel" role="dialog" aria-label="Wyczyść dane"><button class="ikbtn zamknij" data-zamknij aria-label="Zamknij">✕</button><div class="wn">
    <h2>${wszystko ? 'Wyczyścić wszystko?' : 'Wyczyścić dane tygodnia?'}</h2>
    ${wszystko
      ? `<p>Usunę dla was obojga: plany wszystkich tygodni, paragony, historię napojów, skarbonkę, ulubione, zapamiętane skróty z paragonów i wasze zdjęcia dań. Zostają ustawienia i połączenie z drugą osobą. <b>Tego nie da się cofnąć.</b></p>
         <label class="pole"><span>Wpisz USUŃ, żeby potwierdzić</span><input data-potw autocapitalize="characters" autocomplete="off"></label>
         <p class="drobne" id="czysc-blad" hidden style="color:var(--zielony)">Wpisz słowo USUŃ.</p>`
      : `<p>Usunę wybrane dania, propozycje, odhaczenia, „mam w domu” oraz napoje i zachcianki dodane do listy w tym tygodniu. Paragony, skarbonka, ulubione i zdjęcia zostają.</p>`}
    <div class="przyciski"><button class="btn" data-zamknij>Anuluj</button><button class="btn glowny" data-czyscok="${co}">${wszystko ? 'Usuń wszystko' : 'Wyczyść tydzień'}</button></div>
  </div></div>`);
}

// ---------- nasze zdjęcia dań ----------
function sekcjaZdjec(id) {
  const z = naszeZdjecia(id), ai = !!ust().zdjAi?.[id];
  return `<h3>Nasze zdjęcia</h3>
    ${z.length ? `<div class="przelacznik-zdj" role="group" aria-label="Które zdjęcie pokazywać"><button class="chip${ai ? '' : ' on'}" data-zdjpokaz="${esc(id)}" data-co="nasze">Nasze</button><button class="chip${ai ? ' on' : ''}" data-zdjpokaz="${esc(id)}" data-co="ai">AI</button></div>
      <div class="nasze-zdj">${z.map(([fid, x]) => `<figure><img data-zplik="zd_${esc(fid)}" alt="Nasze zdjęcie" data-powieksz class="skan"><figcaption>${esc(x.data || '')}<button class="ikbtn maly" data-usunzdj="${esc(fid)}" aria-label="Usuń zdjęcie">🗑️</button></figcaption></figure>`).join('')}</div>`
      : '<p class="drobne">Zrobiliście to danie? Dodajcie swoje zdjęcie: pokaże się zamiast zdjęcia AI.</p>'}
    <label class="btn glowny" style="display:block;text-align:center;margin-top:10px">📷 Dodaj nasze zdjęcie<input type="file" accept="image/*" data-zdjdania="${esc(id)}" hidden></label>`;
}
function galeriaNaszych() {
  const z = Object.entries(S.zdj || {}).filter(([, x]) => D.dania[x.danie]).sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0));
  if (!z.length) return '';
  return `<h2 class="sekcja">Nasze zdjęcia</h2><div class="galeria">${z.map(([fid, x]) => `<button class="gal" data-przepis="${esc(x.danie)}"><img data-zplik="zd_${esc(fid)}" alt="${esc(D.dania[x.danie].nazwa)}"><span>${esc(D.dania[x.danie].nazwa)}</span></button>`).join('')}</div>`;
}
async function dodajZdjecie(id, plik) {
  toast('Zapisuję zdjęcie…');
  try {
    const url = await zmniejsz(plik, { maxW: 1000, maxH: 1000, celKB: 140 });
    const fid = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    await store.zapiszPlik(`zd_${fid}`, url);
    store.ustaw(`zdj/${fid}`, { danie: id, autor: store.uid || 'lokalnie', data: new Date().toISOString().slice(0, 10), ts: Date.now() });
    if (ust().zdjAi?.[id]) store.ustaw(`ust/zdjAi/${id}`, null);
    toast('Dodano zdjęcie'); if (!$('#arkusz').hidden) otworzPrzepis(id); renderGotuj();
  } catch (e) { console.error(e); toast('Nie udało się zapisać zdjęcia: ' + (e.message || e)); }
}

// ---------- podgląd paragonu ----------
function podgladSkanu(obrazy, id, strony, zwiniety) {
  const imgs = obrazy?.length ? obrazy.map((u, i) => `<img src="${u}" alt="Strona ${i + 1} paragonu" class="skan" data-powieksz>`)
    : id && strony ? [...Array(strony).keys()].map(i => `<img data-zplik="par_${esc(id)}_${i}" alt="Strona ${i + 1} paragonu" class="skan" data-powieksz>`) : [];
  if (!imgs.length) return '';
  return `<details class="podglad-par"${zwiniety ? '' : ' open'}><summary>🧾 Skan paragonu${imgs.length > 1 ? ` (${imgs.length} str.)` : ''} <span class="drobne">· stuknij, żeby powiększyć</span></summary><div class="skany">${imgs.join('')}</div></details>`;
}
function otworzParagon(id) {
  const p = S.paragony?.[id]; if (!p) return;
  pokazArkusz(`<div class="panel" role="dialog" aria-label="Paragon"><button class="ikbtn zamknij" data-zamknij aria-label="Zamknij">✕</button><div class="wn">
    <h2>${esc(p.sklep || 'Paragon')} · ${zl(p.suma || 0)}</h2>
    <p class="drobne">${esc(p.data || '')} · jedzenie ${zl(p.jedzenie || 0)} · napoje ${zl(p.napoje || 0)}${p.zachcianki ? ` · zachcianki ${zl(p.zachcianki)}` : ''}</p>
    ${podgladSkanu(null, id, p.strony, false) || '<p class="drobne">Ten paragon zapisano bez skanu (przed tą zmianą w apce).</p>'}
    <h3>Pozycje (${p.pozycje?.length || 0})</h3>
    <div class="poz-par">${(p.pozycje || []).map(x => `<div><span>${esc(x.nazwa)}<small>${x.skladnik ? esc(x.skladnik === 'napoje' ? 'napoje' : x.skladnik === 'zachcianki' ? 'zachcianka' : x.skladnik === 'inne' ? 'inne' : D.skladniki[x.skladnik]?.nazwa || x.skladnik) : '—'}</small></span><b>${zl(x.kwota || 0)}</b></div>`).join('')}</div>
    <div class="przyciski"><button class="btn" data-edytujpar="${esc(id)}">✏️ Popraw pozycje</button><button class="btn uwaga" data-usunparagon="${esc(id)}">🗑️ Usuń</button></div>
  </div></div>`);
}
function arkuszUsunParagon(id) {
  const p = S.paragony?.[id]; if (!p) return;
  pokazArkusz(`<div class="panel" role="dialog" aria-label="Usuń paragon"><button class="ikbtn zamknij" data-zamknij aria-label="Zamknij">✕</button><div class="wn">
    <h2>Usunąć paragon ${zl(p.suma || 0)}?</h2>
    <p>Usunę go dla was obojga razem ze skanem. Wydatki z niego znikną z budżetu i napojów${p.zachcianki ? `, ${zl(p.zachcianki)} wróci do skarbonki` : ''}${p.odh?.length ? `, a ${p.odh.length} pozycji odhaczonych przez ten paragon wróci na listę zakupów` : ''}.</p>
    <div class="przyciski"><button class="btn" data-zamknij>Anuluj</button><button class="btn glowny" data-usunparagonok="${esc(id)}">Usuń paragon</button></div>
  </div></div>`);
}
function usunParagon(id) {
  const p = S.paragony?.[id]; if (!p) return;
  for (const k of p.odh || []) if (S.tyg?.[p.tydz || D0.start]?.odh?.[k]) { if ((p.tydz || D0.start) === D0.start) odhacz(k, false); else store.ustaw(`tyg/${p.tydz}/odh/${k}`, null); }
  for (let i = 0; i < (p.strony || 0); i++) store.usunPlik(`par_${id}_${i}`);
  store.ustaw(`skarbonka/wpisy/p_${id}`, null);
  store.ustaw(`paragony/${id}`, null);
}

function otworzPrzepis(id) {
  const r = D.dania[id], u = ust(), k = kosztDaniaOsobno(D, id, u.osoby, u.porcje);
  const pole = r.typ === 'zupa' ? 'z' : 'o', wd = zaplanowany() ? wybor()[dzien] : null;
  pokazArkusz(`<div class="panel" role="dialog" aria-label="${esc(r.nazwa)}"><button class="ikbtn zamknij" data-zamknij aria-label="Zamknij">✕</button>
    ${imgDania(id, 'zdj')}<div class="wn">
    <div class="typ" style="color:var(--zielony2);font-weight:700;font-size:12px;letter-spacing:.06em;text-transform:uppercase">${r.typ === 'zupa' ? 'Zupa' : 'Drugie danie'}</div>
    <h2>${esc(r.nazwa)} ${serce(id)}</h2>
    <div class="drobne">${r.czas} min · ${porcjeTxt(u)} · ★ ${ocena(r)} · ok. ${zl(k.suma)} (zużyjesz ok. ${zl(k.zuzyte)})${S.oceny?.[id] ? ` · ${S.oceny[id].o > 0 ? '👍 smakowało' : '👎 nie smakowało'}` : ''}</div>
    <button class="btn glowny g-wejdz" data-gotuj="${esc(id)}">👩‍🍳 Gotuj krok po kroku</button>
    <h3>Składniki</h3><ul>${Object.entries(r.skl).map(([s, v]) => {
      const sk = D.skladniki[s], q = v * u.osoby * u.porcje, nat = sk?.j === 'g' && sk?.naturalne && q >= sk.naturalne[0] * 0.75 ? ` (${naturalna(sk.naturalne, q)})` : '';
      return `<li>${esc(sk?.nazwa || s)}: ${fmtIlosc(q, sk?.j || 'g')}${nat}</li>`;
    }).join('')}</ul>
    <h3>Przygotowanie</h3><ol>${r.kroki.map(x => `<li>${esc(x)}</li>`).join('')}</ol>
    ${sekcjaZdjec(id)}
    ${wd && wd[pole] !== id ? `<div class="przyciski"><button class="btn glowny" data-nadzien="${esc(id)}">Ustaw na ${esc(D.dni[dzien].dzien.toLowerCase())}</button></div>` : ''}
  </div></div>`);
}

function arkuszPrzenies(pole) {
  const w = wybor();
  pokazArkusz(`<div class="panel" role="dialog" aria-label="Zamień z dniem"><button class="ikbtn zamknij" data-zamknij aria-label="Zamknij">✕</button><div class="wn">
    <h2>Zamień ${pole === 'z' ? 'zupę' : 'danie'} z dniem…</h2>
    <p class="drobne">${esc(D.dni[dzien].dzien)}: ${esc(D.dania[w[dzien][pole]]?.nazwa || 'brak')}</p>
    ${D.dni.map((d, i) => i === dzien ? '' : `<button class="wiersz-dnia" data-zamienzdniem="${i}" data-pole="${pole}"><b>${esc(d.dzien)} ${dataKr(d.data)}</b><span>${esc(D.dania[w[i][pole]]?.nazwa || '— brak —')}</span></button>`).join('')}
  </div></div>`);
}

function arkuszWybierzNa(pole) {
  const p = pula(), w = wybor(), uzyte = new Set(w.flatMap(x => [x.o, x.z, ...x.x]));
  const lista = (pole === 'z' ? p.zupy : p.obiady).filter(id => !uzyte.has(id));
  pokazArkusz(`<div class="panel" role="dialog" aria-label="Wybierz danie"><button class="ikbtn zamknij" data-zamknij aria-label="Zamknij">✕</button><div class="wn">
    <h2>${pole === 'z' ? 'Zupa' : 'Drugie danie'} na ${esc(D.dni[dzien].dzien.toLowerCase())}</h2>
    <div class="siatka">${lista.map(id => { const r = D.dania[id]; return `<div class="kafel"><button class="kafel-klik" data-nadzien="${esc(id)}">${imgDania(id)}<div><b>${esc(r.nazwa)}</b><small>${r.czas} min · ★ ${ocena(r)}</small></div></button>${serce(id)}</div>`; }).join('') || '<p class="puste">Wszystkie propozycje są już w tygodniu.</p>'}</div>
  </div></div>`);
}

function pokazArkusz(html) {
  const a = $('#arkusz'); a.innerHTML = html; a.hidden = false;
  a.classList.toggle('u-gory', !!a.querySelector('[data-spizszukaj]'));   // okno z wyszukiwarką: od góry, wyniki nad klawiaturą
  dopasujDoKlawiatury();
  a.querySelector('.zamknij')?.focus({ preventScroll: true }); zaladujPliki(a);
}
function zamknijArkusz() { const a = $('#arkusz'); a.hidden = true; a.innerHTML = ''; a.classList.remove('u-gory'); a.style.removeProperty('--vvh'); a.style.removeProperty('--vvtop'); }
// ---------- klawiatura na telefonie: okno przy polu tekstowym przenosimy do góry i mieścimy nad klawiaturą ----------
const POLE_TEKSTOWE = 'input:not([type=file]):not([type=checkbox]):not([type=radio]):not([type=date]), textarea';
function dopasujDoKlawiatury() {
  const a = $('#arkusz'), vv = window.visualViewport; if (!a || a.hidden || !vv) return;
  a.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
  a.style.setProperty('--vvtop', `${Math.round(vv.offsetTop)}px`);
}
document.addEventListener('focusin', e => {
  const a = $('#arkusz'); if (a.hidden || !a.contains(e.target) || !e.target.matches(POLE_TEKSTOWE)) return;
  a.classList.add('u-gory'); dopasujDoKlawiatury();
  setTimeout(() => e.target.scrollIntoView({ block: 'nearest' }), 250);
});
window.visualViewport?.addEventListener('resize', dopasujDoKlawiatury);
window.visualViewport?.addEventListener('scroll', dopasujDoKlawiatury);
// stuknięcie w wynik nie zabiera fokusu z pola, więc klawiatura zostaje i nic nie skacze pod palcem
document.addEventListener('pointerdown', e => {
  if (e.target.closest('#arkusz .wiersz-skl, #arkusz .nasz, #arkusz [data-spizzm], #arkusz [data-npoj]') && document.activeElement?.matches?.(POLE_TEKSTOWE)) e.preventDefault();
});
const odswiezArkusz = () => { const p = $('#arkusz .panel'); if (p && p.getAttribute('aria-label') === 'Ustawienia') { const y = $('#arkusz .panel').scrollTop; pokazArkusz(renderUstawienia()); $('#arkusz .panel').scrollTop = y; } };

function render() {
  if (!D) return;
  const y = scrollY;
  $('#ekran').innerHTML = { jadlospis: renderJadlospis, zakupy: renderZakupy, napoje: renderNapoje, skarbonka: renderSkarbonka, spizarnia: renderSpizarnia, przepisy: renderPrzepisy, paragony: renderParagony }[tab]();
  document.querySelectorAll('.dol button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  scrollTo(0, y);
  zaladujPliki();
}
// obrazy z bazy (skany paragonów, nasze zdjęcia) dociągamy dopiero, gdy są na ekranie
function zaladujPliki(root = document) {
  root.querySelectorAll('img[data-zplik]:not([src])').forEach(im => {
    store.pobierzPlik(im.dataset.zplik).then(u => { if (u) im.src = u; else im.replaceWith(Object.assign(document.createElement('p'), { className: 'drobne', textContent: 'Brak obrazu (zapisany na innym urządzeniu bez internetu?).' })); })
      .catch(() => {});
  });
}

// ---------- akcje ----------
function dopelnij() {
  const u = ust(), w = wybor(), p = pula();
  const koszt = ww => sumaJedzenia(listaZakupow(D, ww, u.osoby, u.porcje, tyg().mam || {}));
  const uzyte = () => new Set(w.flatMap(x => [x.o, x.z, ...x.x]));
  for (let i = 0; i < 7; i++) if (!w[i].z) {
    const id = p.zupy.find(s => !uzyte().has(s)); if (!id) break;
    const t = structuredClone(w); t[i].z = id; if (koszt(t) <= u.budzet) w[i] = t[i];
  }
  let dodano = true;
  while (dodano) {
    dodano = false; let best = null;
    for (const id of p.obiady) {
      if (uzyte().has(id)) continue;
      for (let i = 0; i < 7; i++) {
        if (w[i].x.length >= 1) continue;
        const t = structuredClone(w); t[i].x = [...t[i].x, id];
        const c = koszt(t), s = D.dania[id].ocena + (ulub(id) ? 0.5 : 0) - c / 100;
        if (c <= u.budzet && (!best || s > best.s)) best = { i, s, t };
      }
    }
    if (best) { w[best.i] = best.t[best.i]; dodano = true; }
  }
  w.forEach((x, i) => store.ustaw(P(`wybor/${i}`), { o: x.o, z: x.z || null, x: x.x.length ? x.x : null }));
  toast(`Wybrane dania: ${zl(koszt(w))} z ${zl(u.budzet)}`);
}

async function udostepnij() {
  const l = zakupy().filter(p => !p.dom), odh = tyg().odh || {};
  const napoje = Object.values(tyg().napoje || {});
  const t = ['Zakupy na tydzień', ...D.grupy.flatMap(g => {
    const p = (g === 'Napoje' || g === 'Napoje zero') ? napoje.map(n => `${n.nazwa} – ${n.szt} szt. (${n.sklep})`) : l.filter(x => x.grupa === g && !odh[x.k]).map(x => `${x.nazwa} – ${x.ilosc} (${x.zrodlo.promo ? x.zrodlo.sklep : 'zwykła cena'}, ${zl(x.koszt)})`);
    return p.length ? ['', g.toUpperCase(), ...p.map(x => '☐ ' + x)] : [];
  })].join('\n');
  try {
    if (navigator.share) await navigator.share({ title: 'Zakupy na tydzień', text: t });
    else { await navigator.clipboard.writeText(t); toast('Skopiowano listę'); }
  } catch { /* anulowano */ }
}

async function wczytajParagon(plik) {
  const el = $('#ocr');
  const postep = p => { el.innerHTML = `<p class="drobne">Odczytuję paragon… ${Math.round(p * 100)}%</p><div class="postepOcr"><i style="width:${p * 100}%"></i></div>`; };
  postep(0.02);
  try {
    let tekst = '', zrodla = [plik];
    if (plik.type === 'application/pdf') {
      const r = await tekstZPdf(plik, postep);
      tekst = r.tekst; zrodla = r.strony;
      if (!parsuj(tekst).pozycje.length && r.obrazy.length) tekst = await ocr(r.obrazy, postep);
    } else tekst = await ocr([plik], postep);
    const p = parsuj(tekst, S.slownik || {});
    if (!p.pozycje.length) { el.innerHTML = `<p class="puste">Nie znalazłem pozycji na paragonie. Spróbuj ostrzejszego zdjęcia (paragon na ciemnym tle, cały w kadrze) albo e-paragonu PDF.</p>`; return; }
    const data = (tekst.match(/(\d{4})-(\d{2})-(\d{2})/) || tekst.match(/(\d{2})[.-](\d{2})[.-](\d{4})/));
    const obrazy = [];
    for (const z of zrodla.slice(0, 6)) { try { obrazy.push(await zmniejsz(z, { maxW: 900, maxH: 2400, szarosc: true, celKB: 160 })); } catch (e) { console.warn('podgląd', e); } }
    wer = {
      obrazy, pozycje: p.pozycje.map(x => ({ ...x, znany: !!x.skladnik })), sumaPln: p.sumaPln,
      sklep: /biedronk|jeronimo/i.test(tekst) ? 'Biedronka' : /netto/i.test(tekst) ? 'Netto' : /lidl/i.test(tekst) ? 'Lidl' : 'Inny',
      data: data ? (data[1].length === 4 ? `${data[1]}-${data[2]}-${data[3]}` : `${data[3]}-${data[2]}-${data[1]}`) : new Date().toISOString().slice(0, 10),
    };
    render(); scrollTo(0, 0);
  } catch (e) {
    console.error(e);
    el.innerHTML = `<p class="puste">Nie udało się odczytać paragonu (${esc(e.message || e)}). Odczyt potrzebuje internetu przy pierwszym użyciu.</p>`;
  }
}

function zapiszParagon() {
  const poz = wer.pozycje.filter(p => p.nazwa.trim());
  const suma = Math.round(poz.reduce((a, p) => a + (+p.doZaplaty || 0), 0) * 100) / 100;
  const napoje = Math.round(poz.filter(p => p.skladnik === 'napoje').reduce((a, p) => a + (+p.doZaplaty || 0), 0) * 100) / 100;
  const zachP = poz.filter(p => p.skladnik === 'zachcianki' || p.skladnik === 'slodycze');
  const zach = Math.round(zachP.reduce((a, p) => a + (+p.doZaplaty || 0), 0) * 100) / 100;
  const id = wer.edytuj || `${wer.data}_${Date.now().toString(36)}`, stary = wer.edytuj ? S.paragony?.[id] || {} : {};
  const salPrzed = saldo(SK().wpisy) + (wer.edytuj ? (+stary.zachcianki || 0) : 0);
  store.ustaw(`skarbonka/wpisy/p_${id}`, zach > 0 ? { typ: 'wyplata', kwota: zach, data: wer.data,
    opis: `Zachcianki z paragonu: ${zachP.map(p => p.nazwa).join(', ').slice(0, 80)}` } : null);
  let strony = stary.strony || 0;
  if (!wer.edytuj && wer.obrazy?.length) {
    strony = wer.obrazy.length;
    wer.obrazy.forEach((u, i) => store.zapiszPlik(`par_${id}_${i}`, u).catch(e => toast('Nie zapisałem skanu paragonu: ' + (e.message || e))));
  }
  const odhP = new Set(stary.odh || []);
  store.ustaw(`paragony/${id}`, {
    data: wer.data, sklep: wer.sklep, suma, sumaPln: wer.sumaPln ?? null, napoje, zachcianki: zach, jedzenie: Math.round((suma - napoje - zach) * 100) / 100,
    pozycje: poz.map(p => ({ nazwa: p.nazwa, ilosc: +p.ilosc || 1, kwota: +p.doZaplaty || 0, skladnik: p.skladnik || null })),
    strony, tydz: stary.tydz || D0.start, zapisano: stary.zapisano || Date.now(),
  });
  const naLiscie = new Set(zakupy().map(p => p.k));
  let odh = 0;
  for (const p of poz) {
    if (p.skladnik && !p.znany) store.ustaw(`slownik/${bezpiecznyKlucz(normalizuj(p.nazwa))}`, p.skladnik);
    if (p.skladnik && D.skladniki[p.skladnik]) {
      store.ustaw(`ceny/${p.skladnik}`, { cena: +p.doZaplaty || 0, ilosc: +p.ilosc || 1, nazwa: p.nazwa, data: wer.data, sklep: wer.sklep });
      if (naLiscie.has(p.skladnik) && !tyg().odh?.[p.skladnik]) { odhacz(p.skladnik, true); odh++; odhP.add(p.skladnik); }
      else if (!naLiscie.has(p.skladnik) && !BEZ_ILOSCI.has(p.skladnik)) {   // spoza listy: też do spiżarni (ilość z opakowania)
        const sk = D.skladniki[p.skladnik], op = sk.zr.length ? Math.min(...sk.zr.map(z => z.opak)) : 0, cur = SPIZ()[p.skladnik];
        if (op && cur !== true) spizUstaw(p.skladnik, zaokr((+cur || 0) + op * (+p.ilosc >= 1 && +p.ilosc < 20 ? Math.round(+p.ilosc) : 1)));
      } else if (!naLiscie.has(p.skladnik)) spizUstaw(p.skladnik, true);
    }
  }
  // napoje z paragonu na półkę: najpierw próbujemy dopasować do napojów z listy (odhaczamy), resztę dodajemy jako nowe
  if (!wer.edytuj) for (const p of poz.filter(x => x.skladnik === 'napoje')) {
    const lista = Object.entries(tyg().napoje || {}), traf = lista.find(([, n]) => podobneNazwy(n.nazwa, p.nazwa));
    if (traf) { const k = 'n_' + traf[0]; if (!tyg().odh?.[k]) { odhacz(k, true); odhP.add(k); } continue; }
    const szt = +p.ilosc >= 1 && +p.ilosc < 50 ? Math.round(+p.ilosc) : 1;
    napojDoSpiz({ nazwa: p.nazwa.replace(/\s+/g, ' ').trim(), img: ikonaNapoju(p.nazwa) }, szt);
  }
  if (odhP.size) store.ustaw(`paragony/${id}/odh`, [...odhP]);
  wer = null; render();
  toast(`Zapisano paragon ${zl(suma)}${odh ? `, odhaczono ${odh} pozycji` : ''}${zach ? `. Zachcianki ${zl(zach)} ze skarbonki${zach > salPrzed ? ` (brakuje ${zl(zach - Math.max(0, salPrzed))})` : ''}` : ''}`);
}

function zmienNapoj(id, zm) {
  const cur = tyg().napoje?.[id];
  let baza = cur;
  if (!baza) {
    const o = D.napoje.find(x => x.id === id);
    if (o) baza = { nazwa: o.nazwa, sklep: o.sklep, cena: o.cena, war: o.war || null, img: o.img };
    else { const n = ostatnioKupowane().find(x => 'p_' + bezpiecznyKlucz(normalizuj(x.nazwa)) === id); if (n) baza = { nazwa: n.nazwa, sklep: n.sklep || '', cena: n.cena, war: null, img: 'img/produkty/napoj_napoj.webp' }; }
  }
  if (!baza) return;
  const szt = (cur?.szt || 0) + zm;
  store.ustaw(P(`napoje/${id}`), szt > 0 ? { ...baza, szt } : null);
}

// ---------- zdarzenia ----------
document.addEventListener('click', async e => {
  const t = e.target.closest('button, [data-przepis], [data-paragon], [data-powieksz]');
  if (!t) { if (e.target.id === 'arkusz') zamknijArkusz(); return; }
  const d = t.dataset;
  if (d.tab) { tab = d.tab; if (tab !== 'jadlospis') wybieranie = false; render(); scrollTo(0, 0); return; }
  if (d.ulub) { store.ustaw(`ulubione/${d.ulub}`, ulub(d.ulub) ? null : true); if (!$('#arkusz').hidden) { const b = $(`#arkusz [data-ulub="${CSS.escape(d.ulub)}"]`); if (b) b.outerHTML = serce(d.ulub); } return; }
  if (d.dzien) { dzien = +d.dzien; render(); return; }
  if (d.rozlicz) { arkuszRozliczenia(d.rozlicz); return; }
  if (d.wrzuc || d.pomin) {
    const st = d.wrzuc || d.pomin, kw = d.wrzuc ? parseFloat(($('[data-kwotawrzuc]')?.value || '0').replace(',', '.')) || 0 : 0;
    zamknijTydzien(st, kw); zamknijArkusz();
    if (kw > 0) toast(`💰 +${zl(kw)} w skarbonce`);
    if (d.potem === 'wybor') zacznijWybor(true); else render();
    return;
  }
  if (d.ruch) { arkuszRuchu(d.ruch); return; }
  if (d.zapiszruch) {
    const kw = parseFloat(($('[data-ruchkwota]').value || '').replace(',', '.'));
    if (!(kw > 0)) { toast('Wpisz kwotę'); return; }
    const sal = saldo(SK().wpisy);
    if (d.zapiszruch === 'wyplata' && kw > sal && !confirm(`W skarbonce jest ${zl(sal)}, brakuje ${zl(kw - sal)}. Zapisać mimo to?`)) return;
    store.ustaw(`skarbonka/wpisy/r_${Date.now().toString(36)}`, { typ: d.zapiszruch, kwota: Math.round(kw * 100) / 100, data: new Date().toISOString().slice(0, 10),
      opis: $('[data-ruchopis]').value.trim() || (d.zapiszruch === 'wplata' ? 'Dorzucone' : 'Zachcianka') });
    zamknijArkusz(); return;
  }
  if (d.usunwpis) { if (confirm('Usunąć ten wpis ze skarbonki?')) { store.ustaw(`skarbonka/wpisy/${d.usunwpis}`, null); if (d.usunwpis.startsWith('t_')) store.ustaw(`skarbonka/rozliczone/${d.usunwpis.slice(2)}`, null); } return; }
  if (d.przepis && !e.target.closest('.akcje')) { otworzPrzepis(d.przepis); return; }
  if ('wybieraj' in d) { zacznijWybor(); return; }
  if (d.fwyb) { wyb.f.has(d.fwyb) ? wyb.f.delete(d.fwyb) : wyb.f.add(d.fwyb); t.classList.toggle('on'); odswiezListyWyboru(); return; }
  if (d.wiecej) { if (d.wiecej === 'o') wyb.ileO += 20; else wyb.ileZ += 20; odswiezListyWyboru(); return; }
  if (d.czysc) { arkuszCzyszczenia(d.czysc); return; }
  if (d.czyscok) {
    if (d.czyscok === 'wszystko' && $('[data-potw]')?.value.trim().toUpperCase() !== 'USUŃ') { $('[data-potw]').focus(); $('#czysc-blad').hidden = false; return; }
    wyczysc(d.czyscok); zamknijArkusz(); return;
  }
  if ('zamknijwybor' in d) { wybieranie = false; render(); return; }
  if (d.zaznacz) {
    const pole = D.dania[d.zaznacz].typ === 'zupa' ? 'z' : 'o', on = !!tyg().zazn?.[pole]?.[d.zaznacz];
    if (!on && pole === 'o' && zazn().o.length >= CEL) { toast(`Wybrano już ${CEL}. Odznacz któreś danie.`); return; }
    if (!on && pole === 'z' && zazn().z.length >= CEL) { toast(`Maksymalnie ${CEL} zup.`); return; }
    store.ustaw(P(`zazn/${pole}/${d.zaznacz}`), on ? null : Date.now()); return;
  }
  if ('rozloz' in d) { rozlozTydzien(); return; }
  if (d.zamien) {
    const pole = d.zamien === 'zupa' ? 'z' : 'o', p = pula(), w = wybor(), uzyte = new Set(w.flatMap(x => [x.o, x.z, ...x.x]));
    const lista = pole === 'z' ? p.zupy : p.obiady, start = Math.max(0, lista.indexOf(w[dzien][pole]));
    const nast = [...lista.slice(start + 1), ...lista.slice(0, start)].find(id => !uzyte.has(id));
    if (nast) ustawWybor(dzien, pole, nast); else toast('Wszystkie propozycje z puli są już w tygodniu.');
    return;
  }
  if (d.przenies) { arkuszPrzenies(d.przenies === 'zupa' ? 'z' : 'o'); return; }
  if (d.zamienzdniem) {
    const i = +d.zamienzdniem, pole = d.pole, w = wybor(), a = w[dzien][pole], b = w[i][pole];
    ustawWybor(dzien, pole, b || null); ustawWybor(i, pole, a || null);
    zamknijArkusz(); toast(`Zamieniono: ${D.dni[dzien].dzien.toLowerCase()} ⇄ ${D.dni[i].dzien.toLowerCase()}`); return;
  }
  if (d.wybierzna) { arkuszWybierzNa(d.wybierzna); return; }
  if (d.usun === 'zupa') { ustawWybor(dzien, 'z', null); return; }
  if (d.usun === 'extra') { const x = wybor()[dzien].x.filter((_, i) => i !== +d.i); ustawWybor(dzien, 'x', x.length ? x : null); return; }
  if ('dopelnij' in d) { dopelnij(); return; }
  if (d.porcje) { store.ustaw('ust/porcje', +d.porcje); return; }
  if (d.odh) { odhacz(d.odh, !tyg().odh?.[d.odh]); return; }
  if (d.mam) { przelaczMam(d.mam); return; }
  if (d.spiz) { arkuszSpiz(d.spiz); return; }
  if ('spizdodaj' in d) { arkuszDodajSpiz(); return; }
  if (d.spiznowy) { const v = domyslnaIlosc(d.spiznowy); spizUstaw(d.spiznowy, v); toast(`${prod(d.spiznowy).nazwa}: na półce`); arkuszSpiz(d.spiznowy); return; }
  if (d.naszprod) {
    const k = d.naszprod, w = S.wlasne?.[k]; if (!w) return;
    if (w.polka === 'napoje') { arkuszNapoj(k); return; }
    if (!SPIZ()[k]) spizUstaw(k, w.j ? (w.ostatnio || (w.j === 'szt' ? 1 : 500)) : true);
    arkuszSpiz(k); setTimeout(() => { const i = $('[data-spizq]'); if (i) { i.focus(); i.select(); } }, 60); return;
  }
  if (d.napojnowy) {
    const k = d.napojnowy, r = RODZAJE_NAPOJOW.find(x => 'w_n_' + x[0] === k);
    if (!S.wlasne?.[k]) store.ustaw(`wlasne/${k}`, { nazwa: r ? r[1] : prod(k)?.nazwa || 'Napój', polka: 'napoje', emoji: '🥤', img: r ? `img/produkty/napoj_${r[3]}.webp` : 'img/produkty/napoj_napoj.webp', j: 'poj', dodano: Date.now() });
    arkuszNapoj(k); return;
  }
  if (d.npoj) { const n = prod(d.npoj); napojDoSpiz({ nazwa: n.nazwa, k: d.npoj }, +d.zm, +d.ml); arkuszNapoj(d.npoj); return; }
  if (d.pojdodaj) {
    const tx = ($('[data-pojinna]').value || '').trim(), ml = pojemnoscZNazwy(/[a-z]/i.test(tx) ? tx : `${tx} ${parseFloat(tx.replace(',', '.')) >= 50 ? 'ml' : 'l'}`);
    if (!ml) { toast('Wpisz pojemność, np. 0,75 l albo 250 ml'); return; }
    napojDoSpiz({ nazwa: prod(d.pojdodaj).nazwa, k: d.pojdodaj }, 1, ml); arkuszNapoj(d.pojdodaj); return;
  }
  if ('wlasnynowy' in d) { arkuszWlasny(null, d.wlasnynowy); return; }
  if (d.wlasnyedytuj) { arkuszWlasny(d.wlasnyedytuj); return; }
  if (d.wlpolka) { t.parentElement.querySelectorAll('[data-wlpolka]').forEach(b => { b.classList.toggle('on', b === t); b.setAttribute('aria-pressed', b === t); }); return; }
  if (d.wlemoji) { if (dlugieWcisniecie) { dlugieWcisniecie = false; return; } t.parentElement.querySelectorAll('[data-wlemoji], [data-wlfotowyb]').forEach(b => b.classList.toggle('on', b === t)); wlFoto = null; wlWybrano = true; return; }
  if ('wlemojinowa' in d) { const p = $('[data-emojipole]'); p.hidden = false; const i = p.querySelector('input'); i.value = ''; i.focus(); return; }
  if ('wlzapisz' in d) { zapiszWlasny(d.wlzapisz); return; }
  if (d.wlusun) { if (confirm(`Usunąć „${S.wlasne?.[d.wlusun]?.nazwa}” z naszych produktów? Zniknie też z półki.`)) { if (WAZN()[d.wlusun]) store.ustaw(`waznosc/${d.wlusun}`, null); spizUstaw(d.wlusun, null); store.ustaw(`wlasne/${d.wlusun}`, null); zamknijArkusz(); } return; }
  if (d.spizzm) { const i = $('[data-spizq]'); i.value = zaokr(Math.max(0, (parseFloat(i.value) || 0) + +d.spizzm)); return; }
  if (d.spizzapisz) { const v = parseFloat(($('[data-spizq]').value || '').replace(',', '.')) || 0; spizUstaw(d.spizzapisz, v > 0 ? zaokr(v) : null);
    if (v > 0 && S.wlasne?.[d.spizzapisz]) store.ustaw(`wlasne/${d.spizzapisz}/ostatnio`, zaokr(v)); zamknijArkusz(); return; }
  if (d.wazn) { store.ustaw(`waznosc/${d.wazn}`, d.dni === 'brak' ? null : zaDni(+d.dni)); arkuszSpiz(d.wazn); return; }
  if ('cougotowac' in d) { arkuszCoUgotowac(); return; }
  if (d.spizustaw) { spizUstaw(d.spizustaw, d.wart === 'true' ? true : null); zamknijArkusz(); return; }
  if (d.gotuj) { otworzGotowanie(d.gotuj); return; }
  if ('gzamknij' in d) { zamknijGotowanie(); return; }
  if (d.gkrok) { krokGotowania(+d.gkrok); return; }
  if (d.gskl) { gt.skl.has(d.gskl) ? gt.skl.delete(d.gskl) : gt.skl.add(d.gskl); renderGotuj(); return; }
  if (d.minutnik) { dodajMinutnik(+d.minutnik, d.opis); toast(`Minutnik ${d.minutnik} min włączony`); return; }
  if (d.minusun) { usunMinutnik(d.minusun); return; }
  if (d.gocena) {
    const o = +d.gocena; gt.ocena = gt.ocena === o ? 0 : o;
    store.ustaw(`oceny/${gt.id}`, gt.ocena ? { o: gt.ocena, ts: Date.now() } : null);
    if (gt.ocena === 1 && !ulub(gt.id)) { store.ustaw(`ulubione/${gt.id}`, true); toast('♥ Dodano do ulubionych'); }
    renderGotuj(); return;
  }
  if (d.napoj) { zmienNapoj(d.napoj, +d.zm); return; }
  if (d.zach) {
    const z = D.zachcianki.find(x => x.id === d.zach); if (!z) return;
    const szt = (tyg().zach?.[d.zach]?.szt || 0) + +d.zm;
    if (+d.zm > 0 && planZach() + z.cena > saldo(SK().wpisy)) toast(`Uwaga: w skarbonce brakuje ${zl(planZach() + z.cena - Math.max(0, saldo(SK().wpisy)))}`);
    store.ustaw(P(`zach/${d.zach}`), szt > 0 ? { nazwa: z.nazwa, sklep: z.sklep, cena: z.cena, war: z.war || null, szt } : null);
    return;
  }
  if ('udostepnij' in d) { udostepnij(); return; }
  if (d.filtr) { filtr = d.filtr; render(); return; }
  if ('ustawienia' in d) { pokazArkusz(renderUstawienia()); return; }
  if ('zamknij' in d) { zamknijArkusz(); return; }
  if (d.nadzien) {
    const r = D.dania[d.nadzien], w = wybor(), pole = r.typ === 'zupa' ? 'z' : 'o';
    const gdzie = w.findIndex(x => x[pole] === d.nadzien);
    if (gdzie >= 0 && gdzie !== dzien) ustawWybor(gdzie, pole, w[dzien][pole] || null);   // było na innym dniu: zamiana
    ustawWybor(dzien, pole, d.nadzien);
    zamknijArkusz(); tab = 'jadlospis'; wybieranie = false; render(); toast(`${r.nazwa}: ${D.dni[dzien].dzien.toLowerCase()}`); return;
  }
  if ('zapros' in d) {
    const el = $('#zaproszenie');
    try {
      const kod = await store.kodZaproszenia(), link = `${location.origin}${location.pathname}?dolacz=${kod}`;
      el.innerHTML = `<div class="kontrola ok">Kod: <b style="font-size:20px;letter-spacing:.1em">${kod}</b><br><span class="drobne">Druga osoba otwiera link albo wpisuje kod w Ustawieniach.</span></div>`;
      const tekst = `Dołącz do naszego jadłospisu w FoodBalance: ${link} (kod ${kod})`;
      if (navigator.share) navigator.share({ title: 'FoodBalance', text: tekst }).catch(() => {});
      else { navigator.clipboard?.writeText(tekst); toast('Skopiowano link zaproszenia'); }
    } catch (er) { el.innerHTML = `<p class="puste">${esc(er.message)}</p>`; }
    return;
  }
  if ('dolacz' in d) {
    const kod = document.querySelector('[data-kod]').value;
    try { await store.dolacz(kod); zamknijArkusz(); toast('Dołączono do gospodarstwa'); } catch (er) { toast(er.message); }
    return;
  }
  if (d.usunparagon) { arkuszUsunParagon(d.usunparagon); return; }
  if (d.usunparagonok) { usunParagon(d.usunparagonok); zamknijArkusz(); toast('Usunięto paragon'); return; }
  if (d.edytujpar) { const p = S.paragony?.[d.edytujpar]; if (!p) return; zamknijArkusz();
    wer = { edytuj: d.edytujpar, strony: p.strony || 0, sklep: p.sklep, data: p.data, sumaPln: p.sumaPln ?? null,
      pozycje: (p.pozycje || []).map(x => ({ nazwa: x.nazwa, ilosc: x.ilosc, doZaplaty: x.kwota, skladnik: x.skladnik || '', znany: true })) };
    tab = 'paragony'; render(); scrollTo(0, 0); return; }
  if (d.paragon) { otworzParagon(d.paragon); return; }
  if ('powieksz' in d) { t.classList.toggle('duzy'); return; }
  if (d.zdjpokaz) { store.ustaw(`ust/zdjAi/${d.zdjpokaz}`, d.co === 'ai' || null); otworzPrzepis(d.zdjpokaz); return; }
  if (d.usunzdj) { const z = S.zdj?.[d.usunzdj]; if (z && confirm('Usunąć to zdjęcie dla was obojga?')) { store.ustaw(`zdj/${d.usunzdj}`, null); store.usunPlik(`zd_${d.usunzdj}`); otworzPrzepis(z.danie); } return; }
  if ('anuluj' in d) { wer = null; render(); return; }
  if ('dodajpoz' in d) { wer.pozycje.push({ nazwa: '', doZaplaty: 0, ilosc: 1, skladnik: '', znany: false }); render(); return; }
  if (d.usunpoz) { wer.pozycje.splice(+d.usunpoz, 1); render(); return; }
  if ('zapiszparagon' in d) { zapiszParagon(); return; }
});

let szukajTimer;
document.addEventListener('input', e => {
  if ('spizszukaj' in e.target.dataset) { $('#spiz-lista').innerHTML = listaDoDodania(e.target.value); return; }
  if (!('szukaj' in e.target.dataset)) return;
  wyb.q = e.target.value; clearTimeout(szukajTimer); szukajTimer = setTimeout(odswiezListyWyboru, 150);
});
document.addEventListener('change', e => {
  const t = e.target, d = t.dataset;
  if ('plik' in d && t.files[0]) { wczytajParagon(t.files[0]); t.value = ''; return; }
  if (d.zdjdania && t.files[0]) { dodajZdjecie(d.zdjdania, t.files[0]); t.value = ''; return; }
  if (d.wazndata) { store.ustaw(`waznosc/${d.wazndata}`, t.value || null); arkuszSpiz(d.wazndata); return; }
  if (d.ust) { const v = +t.value; if (v >= 0) store.ustaw(`ust/${d.ust}`, v); return; }
  if (d.sklep) { store.ustaw(`ust/sklepy/${d.sklep}`, t.checked); return; }
  if (d.ustbool) { store.ustaw(`ust/${d.ustbool}`, t.checked); return; }
  if (d.poz) { const p = wer.pozycje[+d.poz]; p[d.pole] = d.pole === 'doZaplaty' ? parseFloat(t.value.replace(',', '.')) || 0 : t.value; render(); return; }
  if (d.wer) { wer[d.wer] = d.wer === 'sumaPln' ? (t.value === '' ? null : parseFloat(t.value)) : t.value; render(); }
});
document.addEventListener('keydown', e => {
  if (gt && $('#arkusz').hidden) { if (e.key === 'ArrowRight') krokGotowania(1); else if (e.key === 'ArrowLeft') krokGotowania(-1); else if (e.key === 'Escape') zamknijGotowanie(); return; }
  if (e.key === 'Escape' && !$('#arkusz').hidden) zamknijArkusz();
});

// ---------- start ----------
let ostatnieSklepy = '';
async function start() {
  try {
    D0 = await (await fetch('dane/tydzien.json', { cache: 'no-cache' })).json();
  } catch {
    $('#ekran').innerHTML = '<p class="puste">Nie udało się wczytać danych tygodnia. Sprawdź internet i odśwież.</p>'; return;
  }
  przeliczDane();
  const dzis = new Date().toISOString().slice(0, 10);
  dzien = Math.max(0, D0.dni.findIndex(x => x.data === dzis));
  store.onChange(s => {
    S = s || {};
    const sk = JSON.stringify(sklepyWl());
    if (sk !== ostatnieSklepy) { ostatnieSklepy = sk; przeliczDane(); }
    migrujNapoje();
    render(); odswiezArkusz();
  });
  await store.start();
  const q = new URLSearchParams(location.search);
  if (['jadlospis', 'zakupy', 'spizarnia', 'napoje', 'skarbonka', 'przepisy', 'paragony'].includes(q.get('tab'))) { tab = q.get('tab'); render(); }
  if (q.has('wybor')) zacznijWybor();
  if (q.get('przepis') && D.dania[q.get('przepis')]) otworzPrzepis(q.get('przepis'));
  if (q.get('gotuj') && D.dania[q.get('gotuj')]) otworzGotowanie(q.get('gotuj'));
  const kod = q.get('dolacz');
  if (kod && store.polaczony && confirm(`Dołączyć do wspólnego jadłospisu (kod ${kod})? Twoje obecne dane na tym urządzeniu zostaną zastąpione wspólnymi.`)) {
    try { await store.dolacz(kod); toast('Dołączono do gospodarstwa'); } catch (er) { toast(er.message); }
    history.replaceState(null, '', location.pathname);
  }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    const mialKontroler = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').then(reg => {
      // sprawdzaj nowe wersje przy powrocie do apki i co 30 min
      const sprawdz = () => reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (!document.hidden) sprawdz(); });
      setInterval(sprawdz, 30 * 60 * 1000);
    }).catch(() => {});
    // nowy service worker przejął stronę: pasek „Jest nowa wersja – Odśwież”
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!mialKontroler || $('#nowa-wersja')) return;
      const b = document.createElement('div');
      b.id = 'nowa-wersja'; b.className = 'nowa-wersja';
      b.innerHTML = '<span>Jest nowa wersja apki</span><button class="btn glowny maly">Odśwież</button>';
      b.querySelector('button').onclick = () => location.reload();
      document.body.append(b);
    });
  }
}
start();

// ---------- własne emoji i zdjęcie jako ikonka produktu ----------
document.addEventListener('input', e => {
  if (!e.target.matches?.('[data-wlemojiinput]')) return;
  const em = pierwszeEmoji(e.target.value);
  if (em) { e.target.value = ''; $('[data-emojipole]').hidden = true; wybierzEmoji(em); toast(`${em} dodana do propozycji`); }
  else if (/[\p{L}\p{N}]/u.test(e.target.value)) { e.target.value = ''; toast('Tu wpisz emotkę z klawiatury (🙂), nie litery'); }
});
document.addEventListener('change', async e => {
  if (!e.target.matches?.('[data-wlfoto]') || !e.target.files?.[0]) return;
  try { wlFoto = await ikonaZeZdjecia(e.target.files[0]); wlWybrano = true; const s = $('[data-emojisiatka]'); if (s) s.innerHTML = siatkaEmoji(null, wlFoto); }
  catch { toast('Nie udało się wczytać zdjęcia'); }
});
let dlugieWcisniecie = false, timerWcisniecia = 0;
function usunMojaEmoji(b) {
  const e = b.dataset.wlemoji; dlugieWcisniecie = true;
  if (confirm(`Usunąć ${e} z proponowanych ikonek?`)) { store.ustaw('wlasne_emoji', wlasneEmoji().filter(x => x !== e)); const s = $('[data-emojisiatka]'); if (s) s.innerHTML = siatkaEmoji($('[data-wlemoji].on')?.dataset.wlemoji); }
}
document.addEventListener('pointerdown', e => { const b = e.target.closest?.('.emoji-wyb .moja'); if (!b) return; dlugieWcisniecie = false; clearTimeout(timerWcisniecia); timerWcisniecia = setTimeout(() => usunMojaEmoji(b), 600); });
['pointerup', 'pointercancel', 'pointerleave', 'scroll'].forEach(ev => document.addEventListener(ev, () => clearTimeout(timerWcisniecia), true));
document.addEventListener('contextmenu', e => { const b = e.target.closest?.('.emoji-wyb .moja'); if (b) { e.preventDefault(); clearTimeout(timerWcisniecia); if (!dlugieWcisniecie) usunMojaEmoji(b); } });
