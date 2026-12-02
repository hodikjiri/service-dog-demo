/* Demo — storage. On the real server this is an SQLite database; in the demo
   the data is in the browser's memory and is saved to localStorage after every change.
   The functions have the same names and return the same as the server's database layer,
   so the rest of the server logic runs over them unchanged.
   Table rows are plain objects; the “data” column is JSON as text. */
DEMO.modul('./db.js', function (require, module) {
  'use strict';
  const bcrypt = require('bcryptjs');

  const prazdny = () => ({
    uzivatele: [], relace: [], obnova_hesla: [], objednavky: [], poskytovatele: [], nastaveni: {},
    kandidati: [], podklady: [], zaznamy: [], zaznamySeq: 0, pristroje: [], objednavky_pristroje: [], sklad_dily: []
  });
  let S = prazdny();
  let spinave = false, vTransakci = false;
  const zmena = () => { spinave = true; };
  const podle = (...klice) => (a, b) => {
    for (const k of klice) { if (a[k] < b[k]) return -1; if (a[k] > b[k]) return 1; }
    return 0;
  };
  const kopie = r => (r ? Object.assign({}, r) : r);
  const MAX_ZAZNAMU = 2000;       // the activity log in the demo does not grow indefinitely
  const MAX_SOUBOR_DEMO = 200 * 1024;   // the demo does not keep a larger original file (localStorage is small)

  /* ---------- roles ---------- */
  const ROLE = ['spravce', 'prijem', 'technik', 'kukatko'];
  const FIRMY = ['MEDORYX'];   // the demo has a single company; accounts with the office role (prijem) get it automatically
  const platnaRole  = r => (ROLE.includes(String(r))  ? String(r)  : 'technik');
  const platnaFirma = f => (FIRMY.includes(String(f)) ? String(f) : '');

  /* ---------- helpers ---------- */
  const ted = () => new Date().toISOString();
  const uid = () => DEMO.nahodne(12);

  function zapis(kdo, co, detail) {
    S.zaznamy.push({ id: ++S.zaznamySeq, kdy: ted(), kdo: kdo || '', co: co, detail: detail || '' });
    if (S.zaznamy.length > MAX_ZAZNAMU) S.zaznamy.splice(0, S.zaznamy.length - MAX_ZAZNAMU);
    zmena();
  }

  /* ---------- users ---------- */
  const email_ = e => String(e).toLowerCase().trim();
  function vytvorUzivatele({ email, jmeno, heslo, role, firma, technik }) {
    const id = uid();
    const r = platnaRole(role);
    if (S.uzivatele.some(u => u.email === email_(email))) throw new Error('An account with this e-mail already exists.');
    S.uzivatele.push({ id, email: email_(email), jmeno: jmeno || '', heslo: bcrypt.hashSync(heslo), role: r,
      firma: r === 'prijem' ? FIRMY[0] : '', technik: r === 'technik' ? String(technik || '').trim() : '',
      aktivni: 1, vytvoreno: ted() });
    zmena();
    return id;
  }
  const radekUzivatele = id => S.uzivatele.find(u => u.id === id);
  const zrusRelaceUctu = id => { S.relace = S.relace.filter(r => r.uzivatel !== id); };

  /* Changes the account details. The password is changed separately. */
  function upravUzivatele(id, { jmeno, role, firma, technik, aktivni }) {
    const u = radekUzivatele(id);
    if (!u) return false;
    const puvodniRole = u.role;
    /* the role of the admin account is never changed from here */
    const r = (role === undefined || u.role === 'admin') ? u.role : platnaRole(role);
    const novaFirma = r === 'prijem' ? FIRMY[0] : '';
    const novyTechnik = r === 'technik' ? String((technik === undefined ? u.technik : technik) || '').trim() : '';
    if (jmeno !== undefined) u.jmeno = String(jmeno);
    u.role = r; u.firma = novaFirma; u.technik = novyTechnik;
    if (aktivni !== undefined) u.aktivni = aktivni ? 1 : 0;
    /* when rights are removed or the account is blocked, all its windows are logged out */
    if (r !== puvodniRole || (aktivni !== undefined && !aktivni)) zrusRelaceUctu(id);
    if (aktivni !== undefined && !aktivni) zrusKodObnovy(id);
    zmena();
    return true;
  }
  /* Changing one's own password: the window in which the password is changed stays logged in
     (it only loses the unlocked console), other logins are cancelled. */
  function zmenVlastniHeslo(id, heslo, ponechatToken) {
    const u = radekUzivatele(id); if (!u) return;
    u.heslo = bcrypt.hashSync(heslo);
    S.relace = S.relace.filter(r => r.uzivatel !== id || r.token === ponechatToken);
    S.relace.forEach(r => { if (r.uzivatel === id) { r.konzole_od = null; r.konzole_do = null; } });
    zrusKodObnovy(id);
    zmena();
  }
  /* A new password without knowing the old one: logs out all windows of the account. */
  function nastavHeslo(id, heslo) {
    const u = radekUzivatele(id); if (!u) return;
    u.heslo = bcrypt.hashSync(heslo);
    zrusRelaceUctu(id);
    zrusKodObnovy(id);
    zmena();
  }
  const uzivatelPodleEmailu = e => kopie(S.uzivatele.find(u => u.email === email_(e) && u.aktivni === 1));
  const ucetPodleEmailu = e => kopie(S.uzivatele.find(u => u.email === email_(e)));
  const uzivatelPodleId = id => kopie(radekUzivatele(id));
  const vsichniUzivatele = () => S.uzivatele.slice().sort(podle('jmeno', 'email'))
    .map(u => ({ id: u.id, email: u.email, jmeno: u.jmeno, role: u.role, firma: u.firma, technik: u.technik, aktivni: u.aktivni, vytvoreno: u.vytvoreno }));
  const pocetSpravcu = () => S.uzivatele.filter(u => (u.role === 'spravce' || u.role === 'admin') && u.aktivni === 1).length;
  const pocetUzivatelu = () => S.uzivatele.length;

  /* ---------- admin ----------
     The only account above the managers. On the real server it is set by a command
     in the terminal; in the demo it is given by the default data. */
  const ucetAdmina = () => kopie(S.uzivatele.find(u => u.role === 'admin')) || null;
  function nastavAdmina(email) {
    const novy = S.uzivatele.find(u => u.email === email_(email || ''));
    if (!novy) return { chyba: 'No account with this e-mail exists.' };
    if (!novy.aktivni) return { chyba: 'The account is blocked.' };
    if (novy.role === 'admin') return { beze_zmeny: true, novy: kopie(novy) };
    const puvodni = S.uzivatele.find(u => u.role === 'admin');
    if (puvodni) { puvodni.role = 'spravce'; zrusRelaceUctu(puvodni.id); }
    novy.role = 'admin'; novy.firma = ''; novy.technik = '';
    zrusRelaceUctu(novy.id);
    zapis('server', 'admin set', novy.email + (puvodni ? ' (previously ' + puvodni.email + ')' : ''));
    return { novy: kopie(novy), puvodni: kopie(puvodni) };
  }
  function zrusAdmina() {
    const puvodni = S.uzivatele.find(u => u.role === 'admin');
    if (!puvodni) return { beze_zmeny: true };
    puvodni.role = 'spravce';
    zrusRelaceUctu(puvodni.id);
    zapis('server', 'admin removed', puvodni.email + ' → spravce');
    return { puvodni: kopie(puvodni) };
  }
  const seznamTechniku = () => S.uzivatele.filter(u => u.role === 'technik' && u.aktivni === 1).sort(podle('jmeno', 'email'))
    .map(u => ({ id: u.id, jmeno: u.jmeno || u.email, email: u.email }));

  /* ---------- login ----------
     The demo remembers the login only as a random token in the browser.
     The real server stores a hash of the token and checks validity more strictly. */
  const DELKA_RELACE = 12 * 60 * 60 * 1000;   // 12 hours
  const radekRelace = t => (t ? S.relace.find(r => r.token === t) : null);
  function zalozRelaci(uzivatelId) {
    const token = DEMO.nahodne(32);
    S.relace.push({ token, uzivatel: uzivatelId, vytvoreno: ted(), plati_do: new Date(Date.now() + DELKA_RELACE).toISOString(), konzole_od: null, konzole_do: null });
    zmena();
    return token;
  }
  function relace(token) {
    const r = radekRelace(token);
    if (!r) return null;
    if (new Date(r.plati_do) < new Date()) { zrusRelaci(token); return null; }
    const u = uzivatelPodleId(r.uzivatel);
    if (!u || !u.aktivni) return null;   // the account has been deleted or blocked in the meantime
    /* whoever is working is not logged out by the demo: the validity is extended */
    if (new Date(r.plati_do).getTime() - Date.now() < DELKA_RELACE / 2) { r.plati_do = new Date(Date.now() + DELKA_RELACE).toISOString(); zmena(); }
    return u;
  }
  function zrusRelaci(t) { const n = S.relace.length; S.relace = S.relace.filter(r => r.token !== t); if (S.relace.length !== n) zmena(); }
  function uklidRelace() {
    const t = ted();
    S.obnova_hesla = S.obnova_hesla.filter(r => r.plati_do >= t);
    S.relace = S.relace.filter(r => r.plati_do >= t);
    zmena();
  }

  /* ---------- manager console ----------
     Manager tasks are allowed only for a window that unlocked the console by
     re-entering the password. Valid for 15 minutes of inactivity, at most 60 minutes since entry. */
  const KONZOLE_NECINNOST = 15 * 60000;
  const KONZOLE_NEJVYS = 60 * 60000;
  const KONZOLE_POSUN_PO = 60000;
  const konecKonzole = (od, ted_) => new Date(Math.min(od + KONZOLE_NEJVYS, ted_ + KONZOLE_NECINNOST)).toISOString();
  function otevriKonzoli(token) {
    const r = radekRelace(token);
    if (!r) return null;
    const ted_ = Date.now();
    r.konzole_od = new Date(ted_).toISOString(); r.konzole_do = konecKonzole(ted_, ted_);
    zmena();
    return r.konzole_do;
  }
  /* {od, do} for an open console, {vyprsela: true} when it has just expired, otherwise null. */
  function stavKonzole(token) {
    const r = radekRelace(token);
    if (!r || !r.konzole_do) return null;
    if (new Date(r.konzole_do).getTime() <= Date.now()) { r.konzole_od = null; r.konzole_do = null; zmena(); return { vyprsela: true }; }
    return { od: r.konzole_od, do: r.konzole_do };
  }
  function posunKonzoli(token) {
    const s = stavKonzole(token);
    if (!s || s.vyprsela) return null;
    const ted_ = Date.now();
    if (new Date(s.do).getTime() - ted_ > KONZOLE_NECINNOST - KONZOLE_POSUN_PO) return s.do;
    const r = radekRelace(token);
    r.konzole_do = konecKonzole(new Date(s.od).getTime(), ted_);
    zmena();
    return r.konzole_do;
  }
  function zavriKonzoli(token) {
    const s = stavKonzole(token);
    if (s && !s.vyprsela) { const r = radekRelace(token); r.konzole_od = null; r.konzole_do = null; zmena(); }
    return s;
  }

  /* ---------- recovery of a forgotten password ----------
     A one-time code (8 characters, 15 minutes, 5 attempts). In the demo the code is
     shown on screen instead of being sent by e-mail. */
  const ZNAKY_KODU = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const DELKA_KODU = 8, PLATNOST_KODU_MIN = 15, MAX_POKUSU_KODU = 5;
  const normalizujKod = k => String(k == null ? '' : k).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 64);
  function zalozKodObnovy(uzivatelId) {
    const kod = DEMO.nahodne(DELKA_KODU, ZNAKY_KODU);
    zrusKodObnovy(uzivatelId);
    S.obnova_hesla.push({ uzivatel: uzivatelId, kod, plati_do: new Date(Date.now() + PLATNOST_KODU_MIN * 60000).toISOString(), pokusy: 0, vytvoreno: ted() });
    zmena();
    return kod.slice(0, 4) + '-' + kod.slice(4);
  }
  function overKodObnovy(uzivatelId, kodZadany) {
    const kod = normalizujKod(kodZadany);
    if (!uzivatelId || kod.length !== DELKA_KODU) return false;
    const r = S.obnova_hesla.find(x => x.uzivatel === uzivatelId);
    if (!r) return false;
    if (new Date(r.plati_do) < new Date() || r.pokusy >= MAX_POKUSU_KODU) { zrusKodObnovy(uzivatelId); return false; }
    r.pokusy++; zmena();
    const sedi = r.kod === kod;
    if (!sedi && r.pokusy >= MAX_POKUSU_KODU) zrusKodObnovy(uzivatelId);
    return sedi;
  }
  function zrusKodObnovy(uzivatelId) { S.obnova_hesla = S.obnova_hesla.filter(x => x.uzivatel !== uzivatelId); zmena(); }

  /* ---------- orders ---------- */
  const sVerzi = r => Object.assign(JSON.parse(r.data), { _verze: r.verze });
  /* Without a parameter returns everything. With {dodavatel} only the orders of that company,
     with {technikId, jmena} only the orders assigned to that technician. */
  function vsechnyObjednavky(filtr) {
    let radky = S.objednavky.filter(r => !r.smazano);
    if (filtr && filtr.dodavatel) radky = radky.filter(r => r.dodavatel === filtr.dodavatel);
    if (filtr && filtr.technikId) {
      const jm = (filtr.jmena || []).filter(Boolean);
      radky = radky.filter(r => r.technik_id === filtr.technikId || (r.technik_id === '' && jm.includes(r.technik)));
    }
    return radky.slice().sort((a, b) => (a.zmeneno < b.zmeneno ? 1 : a.zmeneno > b.zmeneno ? -1 : 0)).map(sVerzi);
  }
  const radekObjednavky = id => S.objednavky.find(r => r.id === id);
  const objednavka = id => { const r = radekObjednavky(id); return r && !r.smazano ? sVerzi(r) : null; };
  const objednavkaSmazana = id => { const r = radekObjednavky(String(id || '')); return !!(r && r.smazano); };
  const objednavkaVcetneSmazane = id => {
    const r = radekObjednavky(String(id || ''));
    if (!r) return null;
    let o = {}; try { o = JSON.parse(r.data) || {}; } catch (e) {}
    return { objednavka: Object.assign(o, { _verze: r.verze }), smazana: r.smazano === 1 };
  };
  const cisloObsazene = (cislo, kromeId) => {
    cislo = String(cislo || '');
    return cislo !== '' && S.objednavky.some(r => r.cislo === cislo && !r.smazano && r.id !== String(kromeId || ''));
  };

  /* Saves an order and guards against two people overwriting each other's work.
     Returns {ok:true, verze, nova, predchozi} or {ok:false, konflikt, aktualni}. */
  function ulozObjednavku(o, kdo, volby) {
    const stara = radekObjednavky(o.id);
    /* fields starting with an underscore exist only at runtime — they are not saved */
    const cista = Object.assign({}, o);
    Object.keys(cista).forEach(k => { if (k.charAt(0) === '_') delete cista[k]; });
    const json = JSON.stringify(cista);
    let predchozi = null;
    if (stara) { try { predchozi = JSON.parse(stara.data); } catch (e) {} }
    const sloupce = { cislo: o.cislo || '', dodavatel: o.dodavatel || '', stav: o.stav || 'nova',
      objednatel: (o.objednatel && o.objednatel.nazev) || '', technik: o.technik || '', technik_id: o.technikId || '',
      poskytovatel_id: o.poskytovatelId || '', druh: o.druh === 'skoleni' ? 'skoleni' : 'servis' };

    if (!stara) {
      S.objednavky.push(Object.assign({ id: o.id, verze: 1, data: json, zmenil: kdo || '', zmeneno: ted(), smazano: 0 }, sloupce));
      zapisVazbyPristroju(o);
      zapis(kdo, 'order created', o.cislo || o.id);
      return { ok: true, verze: 1, nova: true, predchozi: null };
    }
    if (stara.data === json && !stara.smazano) return { ok: true, verze: stara.verze, beze_zmeny: true, predchozi: predchozi };

    const meVerze = Number(o._verze || 0);
    const bezVerze = !(meVerze > 0) && !(volby && volby.obnova);
    if (bezVerze || (meVerze && meVerze < stara.verze))
      return { ok: false, konflikt: true, aktualni: Object.assign(JSON.parse(stara.data), { _verze: stara.verze }) };

    const nova = stara.verze + 1;
    Object.assign(stara, sloupce, { verze: nova, data: json, zmenil: kdo || '', zmeneno: ted(), smazano: 0 });
    zapisVazbyPristroju(o);
    zapis(kdo, 'order edited', o.cislo || o.id);
    return { ok: true, verze: nova, nova: false, predchozi: predchozi };
  }
  /* The order ↔ device links are rewritten on every save. */
  function zapisVazbyPristroju(o) {
    S.objednavky_pristroje = S.objednavky_pristroje.filter(v => v.objednavka !== o.id);
    const jsou = new Set();
    (Array.isArray(o.pristroje) ? o.pristroje : []).forEach(p => {
      if (!p || !p.pristrojId || jsou.has(String(p.pristrojId))) return;
      jsou.add(String(p.pristrojId));
      S.objednavky_pristroje.push({ objednavka: o.id, pristroj: String(p.pristrojId) });
    });
    zmena();
  }
  function smazObjednavku(id, kdo) {
    const r = radekObjednavky(id);
    if (r) { r.smazano = 1; r.zmenil = kdo || ''; r.zmeneno = ted(); }
    zapis(kdo, 'order deleted', id);
  }
  const pocetObjednavek = () => S.objednavky.filter(r => !r.smazano).length;

  /* ---------- providers ---------- */
  const vsichniPoskytovatele = () => S.poskytovatele.map(r => JSON.parse(r.data));
  const poskytovatel = id => { const r = S.poskytovatele.find(x => x.id === String(id || '')); return r ? JSON.parse(r.data) : null; };
  const aktivnichPristroju = id => S.pristroje.filter(p => p.poskytovatel_id === id && p.aktivni === 1).length;
  const normPosk = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  /* Provider changes one by one: zmeny = changed and new ones (by id),
     smazat = ids of those deliberately deleted. A provider with active devices is
     not deleted, the same name and city is not created twice. Returns {ok, chyba, zmeneno}. */
  function upravPoskytovatele(zmeny, smazat) {
    const blokuje = [];
    let zmeneno = false;
    const klicPosk = d => normPosk(d && d.nazev) + '|' + normPosk(d && d.mesto);
    (smazat || []).forEach(id => {
      id = String(id || '');
      const r = S.poskytovatele.find(x => x.id === id);
      if (!r) return;
      const n = aktivnichPristroju(id);
      if (n) { let nazev = id; try { nazev = JSON.parse(r.data).nazev || id; } catch (e) {} blokuje.push(nazev + ' (' + n + ')'); return; }
      S.poskytovatele = S.poskytovatele.filter(x => x.id !== id);
      zmeneno = true;
    });
    let vse = null;
    (zmeny || []).forEach(p => {
      if (!p || !p.id || !p.nazev) return;
      const je = S.poskytovatele.find(x => x.id === p.id);
      const json = JSON.stringify(p);
      if (je) { if (je.data !== json) { je.data = json; zmeneno = true; } return; }
      vse = vse || new Set(vsichniPoskytovatele().map(klicPosk));
      if (vse.has(klicPosk(p))) return;
      S.poskytovatele.push({ id: p.id, data: json });
      vse.add(klicPosk(p));
      zmeneno = true;
    });
    if (zmeneno) ulozNastaveni('poskytovateleZmena', ted());
    return { ok: !blokuje.length, zmeneno,
             chyba: blokuje.length ? 'Providers with devices in the registry cannot be deleted: ' + blokuje.join(', ')
                                     + '. First move the devices to another provider or retire them.' : '' };
  }

  /* ---------- device registry ---------- */
  const normalizujSn = sn => String(sn || '').trim().toUpperCase().replace(/\s+/g, '');
  function slozPristroj(r) {
    if (!r) return null;
    let d = {}; try { d = JSON.parse(r.data) || {}; } catch (e) {}
    return {
      id: r.id, poskytovatelId: r.poskytovatel_id || '', sn: r.sn, inv: r.inv || '', nazev: r.nazev || '',
      vyrobce: r.vyrobce || '', typ: r.typ || '', aktivni: r.aktivni !== 0,
      verzeSw: String(d.verzeSw || ''), verzeSwKdy: String(d.verzeSwKdy || ''),
      btk: Object.assign({ intervalMesicu: null, posledni: '', pristi: '' }, d.btk || {}),
      provozniCas: String(d.provozniCas || ''), provozniCasKdy: String(d.provozniCasKdy || ''),
      poznamka: String(d.poznamka || ''),
      verze: r.verze, vytvoreno: r.vytvoreno, zmeneno: r.zmeneno, zmenil: r.zmenil || ''
    };
  }
  const datovaCastPristroje = p => JSON.stringify({
    verzeSw: String(p.verzeSw || '').slice(0, 50), verzeSwKdy: String(p.verzeSwKdy || '').slice(0, 10),
    btk: { intervalMesicu: [6, 12, 24].includes(Number(p.btk && p.btk.intervalMesicu)) ? Number(p.btk.intervalMesicu) : null,
           posledni: String((p.btk && p.btk.posledni) || '').slice(0, 10),
           pristi:   String((p.btk && p.btk.pristi)   || '').slice(0, 10) },
    provozniCas: String(p.provozniCas || '').slice(0, 50), provozniCasKdy: String(p.provozniCasKdy || '').slice(0, 30),
    poznamka: String(p.poznamka || '').slice(0, 2000)
  });
  const sloupcePristroje = p => ({ poskytovatel_id: String(p.poskytovatelId || ''), inv: String(p.inv || '').trim().slice(0, 100),
    nazev: String(p.nazev || '').trim().slice(0, 200), vyrobce: String(p.vyrobce || '').trim().slice(0, 100),
    typ: String(p.typ || '').trim().slice(0, 100), aktivni: p.aktivni === false ? 0 : 1, data: datovaCastPristroje(p) });
  const radekPristroje = id => S.pristroje.find(r => r.id === String(id || ''));
  const pristroj = id => slozPristroj(radekPristroje(id));
  const pristrojPodleSn = sn => slozPristroj(S.pristroje.find(r => r.sn === normalizujSn(sn)));
  const vsechnyPristroje = () => S.pristroje.slice().sort(podle('nazev', 'sn')).map(slozPristroj);
  const pristrojePoskytovatele = poskId => S.pristroje.filter(r => r.poskytovatel_id === String(poskId || '')).sort(podle('nazev', 'sn')).map(slozPristroj);

  function vytvorPristroj(p, kdo) {
    const sn = normalizujSn(p.sn);
    if (!sn) throw new Error('A device must have a serial number.');
    if (pristrojPodleSn(sn)) throw new Error('A device with serial number ' + sn + ' is already in the registry.');
    const id = p.id || uid();
    S.pristroje.push(Object.assign({ id, sn, verze: 1, vytvoreno: ted(), zmeneno: ted(), zmenil: kdo || '' }, sloupcePristroje(p)));
    zapis(kdo, 'device created', sn + ' ' + (p.nazev || ''));
    return pristroj(id);
  }
  /* Returns {ok:true, pristroj} or {ok:false, konflikt:true, aktualni} / {ok:false, chyba}. */
  function ulozPristroj(p, kdo) {
    const stary = radekPristroje(p.id);
    if (!stary) return { ok: false, chyba: 'The device is not in the registry.' };
    const meVerze = Number(p.verze || 0);
    if (meVerze && meVerze < stary.verze) return { ok: false, konflikt: true, aktualni: slozPristroj(stary) };
    const sn = normalizujSn(p.sn);
    if (!sn) return { ok: false, chyba: 'A device must have a serial number.' };
    if (S.pristroje.some(r => r.sn === sn && r.id !== stary.id)) return { ok: false, chyba: 'Another device in the registry already has serial number ' + sn + '.' };
    Object.assign(stary, sloupcePristroje(p), { sn, verze: stary.verze + 1, zmeneno: ted(), zmenil: kdo || '' });
    zapis(kdo, 'device edited', sn + ' ' + (p.nazev || ''));
    return { ok: true, pristroj: pristroj(stary.id) };
  }
  /* Write-back from a closed job (safety inspection, software version, operating hours). */
  function aktualizujDataPristroje(id, zmeny, kdo) {
    const p = pristroj(id);
    if (!p) return null;
    Object.assign(p, zmeny);
    Object.assign(radekPristroje(id), { data: datovaCastPristroje(p), verze: p.verze + 1, zmeneno: ted(), zmenil: kdo || '' });
    zmena();
    return pristroj(id);
  }
  const zive = () => new Set(S.objednavky.filter(r => !r.smazano).map(r => r.id));
  const pocetZakazekPristroje = id => { const z = zive(); return S.objednavky_pristroje.filter(v => v.pristroj === String(id) && z.has(v.objednavka)).length; };
  const pocetZakazekVsech = () => {
    const m = Object.create(null), z = zive();
    S.objednavky_pristroje.forEach(v => { if (z.has(v.objednavka)) m[v.pristroj] = (m[v.pristroj] || 0) + 1; });
    return m;
  };
  const pocetPristrojuPoskytovatelu = () => {
    const m = Object.create(null);
    S.pristroje.forEach(r => { if (r.aktivni === 1 && r.poskytovatel_id) m[r.poskytovatel_id] = (m[r.poskytovatel_id] || 0) + 1; });
    return m;
  };
  /* Jobs that concerned the device (excluding deleted ones), newest first. */
  const objednavkyPristroje = id => {
    const moje = new Set(S.objednavky_pristroje.filter(v => v.pristroj === String(id)).map(v => v.objednavka));
    return S.objednavky.filter(r => !r.smazano && moje.has(r.id))
      .sort((a, b) => (a.zmeneno < b.zmeneno ? 1 : a.zmeneno > b.zmeneno ? -1 : 0)).map(sVerzi);
  };

  /* ---------- spare parts stock ---------- */
  const STAVY_DILU = ['skladem', 'pouzit', 'chybi'];
  function slozDil(r) {
    if (!r) return null;
    let d = {}; try { d = JSON.parse(r.data) || {}; } catch (e) {}
    return { id: r.id, kod: r.kod, nazev: r.nazev, sn: r.sn, cena: r.cena, mnozstvi: r.mnozstvi, stav: r.stav,
             pouzitObjednavka: r.pouzit_objednavka, pouzitPristroj: r.pouzit_pristroj, pouzitKdy: r.pouzit_kdy,
             importKdy: r.import_kdy, data: d, vytvoreno: r.vytvoreno };
  }
  const radekDilu = id => S.sklad_dily.find(r => r.id === String(id || ''));
  const skladDil = id => slozDil(radekDilu(id));
  const skladDilPodleSn = sn => { sn = normalizujSn(sn); return sn ? slozDil(S.sklad_dily.find(r => r.sn === sn)) : null; };
  /* a part without S/N by code (or by name when there is no code) */
  const skladDilBezSn = (kod, nazev) => {
    if (kod) return slozDil(S.sklad_dily.find(r => r.sn === '' && r.kod === String(kod)));
    return slozDil(S.sklad_dily.find(r => r.sn === '' && r.kod === '' && r.nazev === String(nazev || '')));
  };
  const skladVse = () => S.sklad_dily.slice().sort(podle('nazev', 'sn')).map(slozDil);
  function vlozDil(d, kdo) {
    const id = d.id || uid();
    S.sklad_dily.push({ id, kod: String(d.kod || '').trim().slice(0, 100), nazev: String(d.nazev || '').trim().slice(0, 200), sn: normalizujSn(d.sn),
      cena: Math.max(0, Number(d.cena) || 0), mnozstvi: Math.max(0, Number(d.mnozstvi) || 0), stav: STAVY_DILU.includes(d.stav) ? d.stav : 'skladem',
      pouzit_objednavka: d.pouzitObjednavka || '', pouzit_pristroj: d.pouzitPristroj || '', pouzit_kdy: d.pouzitKdy || '',
      import_kdy: d.importKdy || '', data: JSON.stringify(d.data || {}), vytvoreno: ted() });
    zmena();
    return skladDil(id);
  }
  function ulozDil(d, kdo) {
    const stary = skladDil(d.id);
    if (!stary) return null;
    Object.assign(radekDilu(stary.id), {
      kod: String(d.kod || '').trim().slice(0, 100), nazev: String(d.nazev || '').trim().slice(0, 200), sn: normalizujSn(d.sn),
      cena: Math.max(0, Number(d.cena) || 0), mnozstvi: Math.max(0, Number(d.mnozstvi) || 0), stav: STAVY_DILU.includes(d.stav) ? d.stav : stary.stav,
      pouzit_objednavka: d.pouzitObjednavka == null ? stary.pouzitObjednavka : d.pouzitObjednavka,
      pouzit_pristroj: d.pouzitPristroj == null ? stary.pouzitPristroj : d.pouzitPristroj,
      pouzit_kdy: d.pouzitKdy == null ? stary.pouzitKdy : d.pouzitKdy,
      import_kdy: d.importKdy == null ? stary.importKdy : d.importKdy,
      data: JSON.stringify(d.data || stary.data || {}) });
    zmena();
    return skladDil(stary.id);
  }
  /* Everything the function changes is saved at once; if it fails, nothing changes. */
  function transakce(fn) {
    if (vTransakci) return fn();
    const zaloha = JSON.stringify(S);
    vTransakci = true;
    try { return fn(); }
    catch (e) { S = JSON.parse(zaloha); throw e; }
    finally { vTransakci = false; }
  }

  /* ---------- settings ---------- */
  function nastaveniVse() {
    const ven = {};
    Object.keys(S.nastaveni).forEach(k => { try { ven[k] = JSON.parse(S.nastaveni[k]); } catch (e) { ven[k] = S.nastaveni[k]; } });
    return ven;
  }
  const ulozNastaveni = (klic, hodnota) => { S.nastaveni[klic] = JSON.stringify(hodnota); zmena(); };

  /* ---------- order number series ----------
     The series are in the setting “seq”: { 'MDX-2026': 41, … } = the last assigned
     sequence number. The order number is the series key + the sequence number (MDX-2026-0042). */
  const MAX_RADA = 999999;
  const PREDPONY_RAD = { MEDORYX: 'MDX' };
  class ChybaRady extends Error {}
  const hodnotaRady = v => { const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= MAX_RADA ? n : 0; };
  function ulozeneRady() {
    const s = nastaveniVse().seq;
    return (s && typeof s === 'object' && !Array.isArray(s)) ? s : {};
  }
  function klicRady(dodavatel, puvodni) {
    const p = PREDPONY_RAD[dodavatel];
    if (!p) return null;
    const m = /^([A-Z]{3})-(\d{4})-\d+$/.exec(String(puvodni || ''));
    return p + '-' + (m && m[1] === p ? m[2] : String(new Date().getFullYear()));
  }
  /* The next free number in the series. Numbers already held by another order are skipped. */
  function pridelCislo(klic) {
    const seq = ulozeneRady();
    let n = hodnotaRady(seq[klic]), cislo;
    if (!Object.prototype.hasOwnProperty.call(seq, klic)) {
      S.objednavky.forEach(r => {
        if (r.cislo.indexOf(klic + '-') !== 0) return;
        const m = /-(\d{1,6})$/.exec(r.cislo);
        if (m && r.cislo === klic + '-' + m[1]) n = Math.max(n, hodnotaRady(Number(m[1])));
      });
    }
    do {
      n++;
      if (n > MAX_RADA)
        throw new ChybaRady('The number series ' + klic + ' is exhausted (at most ' + MAX_RADA + ' numbers) — a new number cannot be assigned, please contact the manager.');
      cislo = klic + '-' + String(n).padStart(4, '0');
    } while (cisloObsazene(cislo));
    seq[klic] = n;
    ulozNastaveni('seq', seq);
    return { cislo, seq };
  }
  /* Gives the order a new number from its company's series and writes the original into the note. Does not save. */
  function dejNoveCislo(o, duvod) {
    const puvodni = String(o.cislo || '');
    const klic = klicRady(o.dodavatel, puvodni);
    if (!klic) throw new ChybaRady('Order ' + (puvodni || o.id) + ' has no valid company — a number cannot be assigned to it.');
    const nove = pridelCislo(klic).cislo;
    o.cislo = nove;
    if (puvodni) {
      const pozn = String(o.poznamka || '').replace(/\s+$/, '');
      o.poznamka = (pozn ? pozn + '\n' : '') + 'original number ' + puvodni + (duvod ? ' (' + duvod + ')' : '');
    }
    return { id: o.id, puvodni, nove };
  }

  /* ---------- candidates from the inbox ---------- */
  function pridejKandidata(k) {
    const id = k.id || uid();
    S.kandidati.push({ id, prijato: k.prijato || ted(), odesilatel: k.odesilatel || '', predmet: k.predmet || '', soubor: k.soubor || '',
      stav: 'ceka', data: JSON.stringify(k.data || {}), vyridil: '', vyrizeno: '' });
    zmena();
    return id;
  }
  /* With a company returns only the candidates of that company and those whose company could not be recognised. */
  function cekajiciKandidati(firma) {
    const vse = S.kandidati.filter(r => r.stav === 'ceka').sort((a, b) => (a.prijato < b.prijato ? 1 : a.prijato > b.prijato ? -1 : 0))
      .map(r => ({ id: r.id, prijato: r.prijato, odesilatel: r.odesilatel, predmet: r.predmet, soubor: r.soubor, data: JSON.parse(r.data) }));
    if (!firma) return vse;
    return vse.filter(k => { const d = (k.data && k.data.dodavatel) || ''; return !d || d === firma; });
  }
  const kandidat = id => kopie(S.kandidati.find(r => r.id === id));
  const vyridKandidata = (id, stav, kdo) => {
    const r = S.kandidati.find(x => x.id === id);
    if (r) { r.stav = stav; r.vyridil = kdo || ''; r.vyrizeno = ted(); }
    if (stav === 'zahozeno') S.podklady = S.podklady.filter(p => !(p.kandidat === id && p.objednavka === ''));
    zmena();
  };

  /* ---------- source documents (original file / order text) ----------
     The original file is stored as base64; it is returned as a byte array. */
  function pridejPodklad(p) {
    const id = p.id || uid();
    const obsah = (p.obsah && p.obsah.length && p.obsah.length <= MAX_SOUBOR_DEMO) ? DEMO.naBase64(p.obsah) : null;
    S.podklady.push({ id, vytvoreno: ted(), kandidat: p.kandidat || '', objednavka: p.objednavka || '', nazev: p.nazev || '', typ: p.typ || '',
      odesilatel: p.odesilatel || '', predmet: p.predmet || '', text: String(p.text || '').slice(0, 400000),
      velikost: p.obsah ? p.obsah.length : 0, obsah });
    zmena();
    return id;
  }
  const bezSouboru = r => ({ id: r.id, vytvoreno: r.vytvoreno, kandidat: r.kandidat, objednavka: r.objednavka, nazev: r.nazev, typ: r.typ,
    odesilatel: r.odesilatel, predmet: r.predmet, text: r.text, velikost: r.velikost, maSoubor: r.obsah ? 1 : 0 });
  const podklad = id => { const r = S.podklady.find(x => x.id === id); return r ? bezSouboru(r) : undefined; };
  const podkladSeSouborem = id => {
    const r = S.podklady.find(x => x.id === id);
    return r ? Object.assign({}, r, { obsah: r.obsah ? DEMO.zBase64(r.obsah) : null }) : undefined;
  };
  const podkladyObjednavky = objednavkaId => S.podklady.filter(r => r.objednavka === objednavkaId).sort(podle('vytvoreno'))
    .map(r => { const p = bezSouboru(r); delete p.kandidat; delete p.objednavka; delete p.text; return p; });
  /* After an order is created, the source document is attached to it permanently — only an unattached document. */
  const pripojPodklad = (id, objednavkaId) => {
    const r = S.podklady.find(x => x.id === id);
    if (r && (r.objednavka === '' || r.objednavka === objednavkaId)) { r.objednavka = objednavkaId; zmena(); }
  };
  const uklidPodklady = () => {
    const hranice = new Date(Date.now() - 3 * 86400000).toISOString();
    S.podklady = S.podklady.filter(r => !(r.objednavka === '' && r.kandidat === '' && r.vytvoreno < hranice));
    zmena();
  };

  const posledniZaznamy = (n = 200) => S.zaznamy.slice(-n).reverse().map(kopie);

  /* ---------- the state as a whole (saving to the browser, default data) ---------- */
  const stavJson = () => JSON.stringify(S);
  function nactiStav(text) {
    const d = typeof text === 'string' ? JSON.parse(text) : text;
    S = Object.assign(prazdny(), d);
    spinave = false;
  }
  const vyprazdni = () => { S = prazdny(); spinave = false; };
  const jeSpinave = () => spinave;
  const oznacCiste = () => { spinave = false; };

  module.exports = {
    uid, ted, zapis, ROLE, FIRMY, platnaRole, platnaFirma,
    vytvorUzivatele, upravUzivatele, nastavHeslo, zmenVlastniHeslo, pocetSpravcu, pocetUzivatelu, seznamTechniku,
    ucetAdmina, nastavAdmina, zrusAdmina,
    uzivatelPodleEmailu, ucetPodleEmailu, uzivatelPodleId, vsichniUzivatele,
    DELKA_RELACE, zalozRelaci, relace, zrusRelaci, uklidRelace,
    KONZOLE_NECINNOST, KONZOLE_NEJVYS, otevriKonzoli, stavKonzole, posunKonzoli, zavriKonzoli,
    PLATNOST_KODU_MIN, zalozKodObnovy, overKodObnovy, zrusKodObnovy,
    vsechnyObjednavky, objednavka, objednavkaSmazana, objednavkaVcetneSmazane, cisloObsazene, pocetObjednavek,
    MAX_RADA, PREDPONY_RAD, ChybaRady, hodnotaRady, ulozeneRady, klicRady, pridelCislo, dejNoveCislo,
    ulozObjednavku, smazObjednavku,
    vsichniPoskytovatele, upravPoskytovatele, poskytovatel,
    normalizujSn, pristroj, pristrojPodleSn, vsechnyPristroje, pristrojePoskytovatele, vytvorPristroj, ulozPristroj,
    aktualizujDataPristroje, pocetZakazekPristroje, pocetZakazekVsech, pocetPristrojuPoskytovatelu, objednavkyPristroje,
    STAVY_DILU, skladDil, skladDilPodleSn, skladDilBezSn, skladVse, vlozDil, ulozDil, transakce,
    nastaveniVse, ulozNastaveni,
    pridejKandidata, cekajiciKandidati, kandidat, vyridKandidata,
    pridejPodklad, podklad, podkladSeSouborem, podkladyObjednavky, pripojPodklad, uklidPodklady,
    posledniZaznamy,
    stavJson, nactiStav, vyprazdni, jeSpinave, oznacCiste
  };
});
