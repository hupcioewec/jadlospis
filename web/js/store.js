// Wspólne dane gospodarstwa: Firebase Realtime Database + lokalna kopia (offline) i kolejka zapisów.
// Bez konfiguracji Firebase działa w trybie lokalnym (tylko to urządzenie).
const V = '12.12.0';
const CDN = `https://www.gstatic.com/firebasejs/${V}`;
const LS_STAN = 't150-stan', LS_HID = 't150-hid', LS_KOLEJKA = 't150-kolejka';
// gałęzie stanu synchronizowane na żywo (bez „pliki”)
const KLUCZE = ['members', 'ust', 'tyg', 'paragony', 'slownik', 'ceny', 'ulubione', 'skarbonka', 'kod', 'zalozono', 'zdj', 'spizarnia', 'oceny', 'wlasne', 'waznosc', 'wlasne_emoji'];
const ALFABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const bezpiecznyKlucz = s => String(s).replace(/[.#$\[\]\/]/g, '_').slice(0, 200);
const losowy = n => Array.from(crypto.getRandomValues(new Uint32Array(n)), x => ALFABET[x % ALFABET.length]).join('');

function ustawSciezke(obj, sciezka, wartosc) {
  const cz = sciezka.split('/');
  let o = obj;
  for (let i = 0; i < cz.length - 1; i++) o = (o[cz[i]] && typeof o[cz[i]] === 'object') ? o[cz[i]] : (o[cz[i]] = {});
  if (wartosc === null || wartosc === undefined) delete o[cz.at(-1)]; else o[cz.at(-1)] = wartosc;
}

export class Store {
  constructor() {
    this.stan = JSON.parse(localStorage.getItem(LS_STAN) || '{}');
    this.kolejka = JSON.parse(localStorage.getItem(LS_KOLEJKA) || '[]');
    this.hid = localStorage.getItem(LS_HID);
    this.tryb = 'lokalny';      // lokalny | laczenie | online | offline
    this.sluchacze = new Set();
    this.fb = null;
    this.pliki = new Map();
  }

  onChange(cb) { this.sluchacze.add(cb); cb(this.stan); return () => this.sluchacze.delete(cb); }
  _emit() { for (const cb of this.sluchacze) cb(this.stan); }
  _zapiszLokalnie() {
    localStorage.setItem(LS_STAN, JSON.stringify(this.stan));
    localStorage.setItem(LS_KOLEJKA, JSON.stringify(this.kolejka));
  }

  async start() {
    let cfg = null;
    try { cfg = await (await fetch('firebase-config.json', { cache: 'no-cache' })).json(); } catch { /* brak = tryb lokalny */ }
    // ?lokalnie = bez Firebase (podgląd, zrzuty ekranu)
    if (!cfg?.databaseURL || new URLSearchParams(location.search).has('lokalnie')) { this.tryb = 'lokalny'; this._emit(); return; }
    this.tryb = 'laczenie'; this._emit();
    try {
      const [{ initializeApp }, auth, db] = await Promise.all([
        import(`${CDN}/firebase-app.js`), import(`${CDN}/firebase-auth.js`), import(`${CDN}/firebase-database.js`)]);
      const app = initializeApp(cfg);
      const a = auth.getAuth(app);
      await auth.setPersistence(a, auth.browserLocalPersistence);
      const user = a.currentUser || (await new Promise(r => { const u = auth.onAuthStateChanged(a, x => { u(); r(x); }); }))
        || (await auth.signInAnonymously(a)).user;
      this.fb = { db, baza: db.getDatabase(app), uid: user.uid };
      db.onValue(db.ref(this.fb.baza, '.info/connected'), s => {
        this.tryb = s.val() ? 'online' : 'offline'; this._emit();
        if (s.val()) this._oproznijKolejke();
      });
      if (!this.hid) await this._zalozGospodarstwo();
      this._subskrybuj();
    } catch (e) {
      console.warn('Firebase niedostępny, tryb lokalny', e);
      this.tryb = navigator.onLine ? 'lokalny' : 'offline'; this.blad = String(e?.message || e); this._emit();
    }
  }

  async _zalozGospodarstwo() {
    const { db, baza, uid } = this.fb;
    const hid = losowy(20);
    const dane = { ...this.stan, members: { [uid]: true }, zalozono: Date.now() };
    delete dane.kod;
    this.hid = hid; localStorage.setItem(LS_HID, hid);
    this.stan = dane; this._zapiszLokalnie();
    // bez await: offline zapis czeka w SDK, a apka działa dalej
    db.set(db.ref(baza, `households/${hid}`), dane).catch(e => { this.blad = String(e?.message || e); this._emit(); });
  }

  // Subskrybujemy gałęzie osobno: duże pliki (zdjęcia, skany paragonów) w „pliki” pobieramy tylko na żądanie.
  _subskrybuj() {
    const { db, baza } = this.fb;
    if (this.odpinanie) this.odpinanie.forEach(f => f());
    this.odpinanie = KLUCZE.map(k => db.onValue(db.ref(baza, `households/${this.hid}/${k}`), s => {
      const v = s.val();
      if (v === null) delete this.stan[k]; else this.stan[k] = v;
      // zapisy, które jeszcze nie doszły do serwera, nakładamy na stan z serwera (nic się samo nie odklikuje)
      for (const { sciezka, wartosc } of this.kolejka) if (sciezka === k || sciezka.startsWith(k + '/')) ustawSciezke(this.stan, sciezka, wartosc);
      this._zapiszLokalnie(); this._emit();
    }, e => { this.blad = String(e?.message || e); this._emit(); }));
  }

  // ---------- pliki (base64 w households/{hid}/pliki/{id}), poza głównym stanem ----------
  async zapiszPlik(id, dane) {
    this.pliki.set(id, dane);
    if (!this.fb) return;
    const { db, baza } = this.fb;
    await db.set(db.ref(baza, `households/${this.hid}/pliki/${id}`), dane);
  }
  async pobierzPlik(id) {
    if (this.pliki.has(id)) return this.pliki.get(id);
    if (!this.fb) return null;
    const { db, baza } = this.fb;
    const v = (await db.get(db.ref(baza, `households/${this.hid}/pliki/${id}`))).val();
    if (v) this.pliki.set(id, v);
    return v;
  }
  usunPlik(id) {
    this.pliki.delete(id);
    if (!this.fb) return;
    const { db, baza } = this.fb;
    db.set(db.ref(baza, `households/${this.hid}/pliki/${id}`), null).catch(e => { this.blad = String(e?.message || e); this._emit(); });
  }

  /** Zapis jednej ścieżki względem gospodarstwa, np. ustaw('tyg/2026-12-18/odh/cebula', true). */
  ustaw(sciezka, wartosc) {
    ustawSciezke(this.stan, sciezka, wartosc);
    if (this.fb) {
      const wpis = { sciezka, wartosc: wartosc ?? null, id: losowy(8) };
      this.kolejka.push(wpis);
      this._wyslij(wpis);
    }
    this._zapiszLokalnie(); this._emit();
  }

  _wyslij(wpis) {
    const { db, baza } = this.fb;
    db.set(db.ref(baza, `households/${this.hid}/${wpis.sciezka}`), wpis.wartosc).then(() => {
      this.kolejka = this.kolejka.filter(w => w.id !== wpis.id); this._zapiszLokalnie();
    }).catch(e => { this.blad = String(e?.message || e); this._emit(); });
  }

  _oproznijKolejke() {
    if (!this.fb || !this.hid) return;
    // SDK sam ponawia zapisy w tej samej sesji; po ponownym uruchomieniu apki wysyłamy zaległe
    if (!this._wyslanoPoStarcie) { this._wyslanoPoStarcie = true; for (const w of [...this.kolejka]) this._wyslij(w); }
  }

  get uid() { return this.fb?.uid; }
  get polaczony() { return !!this.fb; }

  async kodZaproszenia() {
    if (!this.fb) throw new Error('Zaproszenia działają po połączeniu z internetem.');
    if (this.stan.kod) return this.stan.kod;
    const { db, baza } = this.fb;
    const kod = losowy(8);
    await db.set(db.ref(baza, `invites/${kod}`), this.hid);
    this.ustaw('kod', kod);
    return kod;
  }

  async dolacz(kod) {
    if (!this.fb) throw new Error('Dołączanie wymaga internetu.');
    const { db, baza, uid } = this.fb;
    kod = kod.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const s = await db.get(db.ref(baza, `invites/${kod}`));
    if (!s.exists()) throw new Error('Nie ma takiego kodu.');
    const hid = s.val();
    await db.set(db.ref(baza, `households/${hid}/members/${uid}`), kod);
    this.hid = hid; localStorage.setItem(LS_HID, hid);
    this.kolejka = []; this.stan = {}; this._zapiszLokalnie();
    this._subskrybuj();
  }
}
