/* Demo — “server” in the browser.
   Serves the same /api/… addresses as the real application server and enforces
   the same rules: who sees what, what they may change and how an order is checked
   before saving. This business logic is taken over from the real server.
   The simplified parts are those that have nothing to protect or nobody to talk to in the demo:
   sign-in (no brake on password guessing), the inbox and file reading. */
DEMO.modul('./server.js', function (require, module) {
'use strict';
const bcrypt = require('bcryptjs');
const db = require('./db.js');
const posta = require('./posta.js');
const cteni = require('./cteni.js');
const odesilani = require('./odesilani.js');
/* Calculations shared with the page (billed hours, price total) — one
   file for both sides, so the server never has to trust a number
   calculated by the browser. */
const vypocty = require('./public/js/05-vypocty.js');
const pristroje = require('./pristroje.js');
const sklad = require('./sklad.js');

const app = require('express')();
const VERZE = '4.11.0';
const SPUSTENO = Date.now();
/* The real server limits request sizes here — no reason to in the demo. */
const bezLimitu = (req, res, dal) => dal();
const telo5MB = bezLimitu, telo45MB = bezLimitu, teloSklad = bezLimitu;

/* ---------- sign-in ---------- */
function nastavCookieRelace(res, token) { res.cookie('relace', token); }
/* Account for the session — read only once per request. */
function nactiRelaci(req, res) {
  if (req._relaceNactena) return req._ucet;
  req._relaceNactena = true;
  const token = req.cookies && req.cookies.relace;
  req._ucet = (token ? db.relace(token) : null) || null;
  return req._ucet;
}
/* Roles (4.11.0):
     admin   … like manager, plus the only one and untouchable by managers
     kukatko … sees the same as a manager, but changes nothing
   We ask “is this a manager?” only through these functions, not by comparing the role. */
const jeSpravce = u => !!u && (u.role === 'spravce' || u.role === 'admin');
const jeKukatko = u => !!u && u.role === 'kukatko';
const vidiVse   = u => jeSpravce(u) || jeKukatko(u);

/* The Viewer is read-only. This is enforced here, in one place for all
   routes: only reads (GET/HEAD) and a few listed exceptions that concern only
   the Viewer’s own sign-in get through. A new route is therefore closed to the Viewer
   automatically, even if nobody thinks of it. The list is compared with the exact address —
   a different spelling of the same address (capitals, extra slash) does not get through. */
const TEXT_JEN_CTENI = 'The Viewer account is read-only — it cannot make changes.';
const KUKATKO_SMI = new Set(['/api/heslo', '/api/konzole/vstup', '/api/konzole/odchod', '/api/konzole/ping']);
function prihlasen(req, res, dal) {
  const u = nactiRelaci(req, res);
  if (!u) return res.status(401).json({ chyba: 'not signed in' });
  req.uzivatel = u;
  if (jeKukatko(u) && req.method !== 'GET' && req.method !== 'HEAD' && !KUKATKO_SMI.has(req.path))
    return res.status(403).json({ chyba: TEXT_JEN_CTENI, kod: 'jen_cteni' });
  dal();
}
/* Manager routes: manager and admin everything, Viewer read-only. */
function spravce(req, res, dal) {
  const u = req.uzivatel;
  if (!jeSpravce(u) && !(jeKukatko(u) && (req.method === 'GET' || req.method === 'HEAD')))
    return res.status(403).json({ chyba: 'managers only' });
  dal();
}
/* A technician may only access the list of their own jobs — everything else is closed to them. */
function neTechnik(req, res, dal) {
  if (req.uzivatel.role === 'technik')
    return res.status(403).json({ chyba: 'Technicians can only access their own jobs.' });
  dal();
}
/* Manager console (4.8.0): manager-only actions are allowed only to a window that
   unlocked the console by re-entering the password (POST /api/konzole/vstup). It comes after the
   role check — Office on a manager-only route gets “managers only”, not a prompt
   for the password. Based on the “konzole” code the browser offers a password dialog (hence 403,
   not 401 — 401 opens the “Sign-in expired” window). Inactivity is extended
   only here: the regular data refresh (/api/stav) must not extend the console. */
const TEXT_KONZOLE = 'The Manager console is locked. Enter your password again.';
const TEXT_NASTAVENI_V_KONZOLI = 'Settings are now saved only in the Manager console. Refresh the page (F5) and open the console in Settings.';
function konzoleOtevrena(req) {
  const s = db.stavKonzole(req.cookies && req.cookies.relace);
  if (s && s.vyprsela) db.zapis(req.uzivatel.email, 'console expired', '');
  return !!(s && !s.vyprsela);
}
function konzole(req, res, dal) {
  if (!konzoleOtevrena(req)) return res.status(403).json({ chyba: TEXT_KONZOLE, kod: 'konzole' });
  const konec = db.posunKonzoli(req.cookies.relace);
  if (konec) res.setHeader('X-Konzole-Do', konec);
  dal();
}

/* ============================================================
   Who may do what:
     admin    … everything, only they may change their own account
     spravce  … everything
     kukatko  … sees everything, changes nothing
     prijem   … everything, but only orders of their own company
     technik  … only their own orders and only switching the status
   ============================================================ */

/* Orders are linked to a technician through their account. For older orders
   that predate accounts, the assignment is recognised by the stored name. */
function jmenaTechnika(u) {
  const jmena = [u.technik, u.jmeno, u.email];
  return jmena.filter((x, i) => x && jmena.indexOf(x) === i);
}

/* Is this order assigned to this technician? */
function jeMoje(u, o) {
  if (!o) return false;
  if (o.technikId) return o.technikId === u.id;
  return jmenaTechnika(u).includes(o.technik || '');
}

/* The account of the technician the order is assigned to — for their e-mail.
   For older orders where only a name is stored, we search by it. */
function ucetTechnika(o) {
  if (!o) return null;
  if (o.technikId) {
    const u = db.uzivatelPodleId(o.technikId);
    if (u && u.aktivni) return u;
  }
  if (o.technik) {
    const shoda = db.seznamTechniku().find(t => t.jmeno === o.technik);
    if (shoda) return db.uzivatelPodleId(shoda.id);
  }
  return null;
}

/* What should be sent to whom after saving.
   Runs only after a successful write and never fails by itself — if
   mail does not work, the order is still saved correctly. */
function upozorniPoUlozeni(vysledek, o, kdo) {
  try {
    if (!vysledek || !vysledek.ok || vysledek.beze_zmeny) return;
    const pred = vysledek.predchozi;

    /* new order → to the service lead */
    if (!pred) {
      odesilani.oznamNovouObjednavku(o, kdo);
      /* the source document the order came from is attached to it permanently */
      if (o.podklad) { try { db.pripojPodklad(String(o.podklad), o.id); } catch (e) {} }
    }

    /* newly assigned technician → to them */
    const drivId = pred ? (pred.technikId || '') : '';
    const drivJmeno = pred ? (pred.technik || '') : '';
    const zmena = (o.technikId || '') !== drivId || (o.technik || '') !== drivJmeno;
    if (zmena && (o.technikId || o.technik)) {
      /* A notification to a technician is never lost silently: when it cannot go to them
         (the account is blocked, does not exist or has no e-mail), the reason is written
         to the activity log — otherwise the job would be assigned and nobody would find out. */
      let t = null, proc = '';
      if (o.technikId) {
        const ucet = db.uzivatelPodleId(o.technikId);
        if (!ucet) proc = 'technician account does not exist';
        else if (!ucet.aktivni) proc = 'technician account is blocked';
        else t = ucet;
      } else {
        t = ucetTechnika(o);   // older job assigned by name only
        if (!t) proc = 'technician has no account in the app (assigned by name only)';
      }
      if (t && !String(t.email || '').trim()) { proc = 'technician account has no e-mail address'; t = null; }
      if (t) odesilani.oznamPrideleni(o, t);
      else if (odesilani.nastaveniOdesilani().upozornitTechnika)
        db.zapis('server', 'technician not notified',
          'job ' + (o.cislo || o.id) + ' (' + (o.technik || o.technikId || '?') + '): ' + proc);
    }
    /* original technician → message that the job was taken away from them (4.9.0) */
    if (zmena && (drivId || drivJmeno)) {
      const puvodni = ucetTechnika(pred);
      const novy = o.technikId ? db.uzivatelPodleId(o.technikId) : ucetTechnika(o);
      if (puvodni && !(novy && novy.id === puvodni.id)) {
        if (String(puvodni.email || '').trim()) odesilani.oznamOdebrani(o, puvodni, !!(o.technikId || o.technik));
        else if (odesilani.nastaveniOdesilani().upozornitTechnika)
          db.zapis('server', 'technician not notified',
            'removal of job ' + (o.cislo || o.id) + ' (' + (drivJmeno || drivId) + '): technician account has no e-mail address');
      }
    }
  } catch (e) {
    console.error('[notification]', e && e.message);
  }
}

/* Filter limiting the list of orders for a given user. */
function filtrObjednavek(u) {
  if (vidiVse(u)) return null;
  if (u.role === 'prijem')  return { dodavatel: u.firma || '\u0000' };   // without a company they see nothing
  return { technikId: u.id, jmena: jmenaTechnika(u) };
}

/* Spare parts used in a repair — name and serial number.
   The data is written by the technician, so, like everything else, it is trimmed:
   limited number of rows and text length, empty rows dropped.
   (The nahradniDily field at order level dates from before 4.0 — for new
   jobs the parts are on each device, see ocistiPraci.) */
const MAX_DILU = 50;
function ocistiDily(seznam) {
  if (!Array.isArray(seznam)) return [];
  return seznam.slice(0, MAX_DILU).map(d => ({
    nazev: String((d && d.nazev) || '').trim().slice(0, 200),
    sn:    String((d && d.sn)    || '').trim().slice(0, 100)
  })).filter(d => d.nazev || d.sn);
}

/* ---- technician’s work per device (since 4.0) ----
   Length caps apply to all roles: data from the form is data
   from the form, whoever sends it. */
const MAX_PRISTROJU = 30, MAX_ELEKTRO = 30;
const text = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const trojstav = v => (v === true ? true : v === false ? false : null);
/* Key of a manual part for matching with the old form: name and SN regardless of
   case, diacritics and spaces. */
const klicDilu = d => ((pristroje.bez(d && d.nazev)) + '|' + db.normalizujSn(d && d.sn)).replace(/\s+/g, '');
/* cenyOd = may send the part price (office yes, technician no). The technician
   does not send a price, but a manually entered part (without skladId) MUST NOT lose its price: the price is
   taken from the stored form of the work (stareDily) — first by matching on
   name + SN, then by position in the array, but only when at least the
   name OR SN matches (the technician corrected one of them). A different part in the same place
   (Valve → Seal) is a new part with price 0 — previously it took over the price of the
   replaced one (4.6.0). A new manual part from a technician has price 0 (the
   office fills it in). Parts from stock have the price from stock (sklad.js). */
function ocistiDilyPristroje(seznam, cenyOd, stareDily) {
  if (!Array.isArray(seznam)) return [];
  const nove = seznam.slice(0, MAX_DILU).map(d => {
    const mn = Number(d && d.mnozstvi);
    return {
      skladId: text(d && d.skladId, 50),
      nazev: text(d && d.nazev, 200),
      sn: text(d && d.sn, 100),
      mnozstvi: isFinite(mn) && mn > 0 ? Math.round(mn * 100) / 100 : 1,
      cena: cenyOd ? Math.max(0, Number(d && d.cena) || 0) : 0
    };
  }).filter(d => d.nazev || d.sn || d.skladId);
  if (!cenyOd && Array.isArray(stareDily) && stareDily.length) {
    /* manual parts stored earlier (with a price), each can be assigned only once */
    const stare = stareDily.slice(0, MAX_DILU).map(d => (d && typeof d === 'object') ? d : {});
    const pouzite = new Set();
    const cena = d => Math.max(0, Number(d.cena) || 0);
    const jeRucni = d => !text(d.skladId, 50);
    const sparovane = new Set();   // indexes of new parts that already got a price
    /* 1) match by name and SN */
    nove.forEach((d, j) => {
      if (d.skladId) return;
      const k = klicDilu(d);
      const i = stare.findIndex((x, i2) => !pouzite.has(i2) && jeRucni(x) && klicDilu(x) === k);
      if (i > -1) { pouzite.add(i); sparovane.add(j); d.cena = cena(stare[i]); }
    });
    /* 2) the rest by position in the array, only when name or SN matches
       (the technician corrected one of them); otherwise price 0 */
    const nazevDilu = d => pristroje.bez(d && d.nazev).replace(/\s+/g, '');
    const snDilu = d => db.normalizujSn(d && d.sn);
    const podobny = (a, b) => (!!nazevDilu(a) && nazevDilu(a) === nazevDilu(b)) || (!!snDilu(a) && snDilu(a) === snDilu(b));
    nove.forEach((d, j) => {
      if (d.skladId || sparovane.has(j)) return;
      if (j < stare.length && !pouzite.has(j) && jeRucni(stare[j]) && podobny(d, stare[j])) { pouzite.add(j); d.cena = cena(stare[j]); }
    });
  }
  return nove;
}
function ocistiPraci(pr, cenyOd, stare) {
  const p = vypocty.doplnPraci(pr);
  const interval = Number(p.btk.intervalMesicu);
  return {
    popisZavady: text(p.popisZavady, 20000),
    servisniCinnost: text(p.servisniCinnost, 20000),
    provozniCas: text(p.provozniCas, 50),
    elektro: {
      provedena: p.elektro.provedena === true,
      radky: (p.elektro.radky || []).slice(0, MAX_ELEKTRO)
        .map(r => ({ popis: text(r && r.popis, 200), hodnota: text(r && r.hodnota, 200) }))
        .filter(r => r.popis || r.hodnota),
      poznamka: text(p.elektro.poznamka, 2000)
    },
    prezkousena: trojstav(p.prezkousena),
    dezinfekce: trojstav(p.dezinfekce),
    provozuschopny: trojstav(p.provozuschopny),
    btk: { provedena: p.btk.provedena === true,
           intervalMesicu: [6, 12, 24].includes(interval) ? interval : null,
           pristi: text(p.btk.pristi, 10) },
    verzeSw: text(p.verzeSw, 50),
    dily: ocistiDilyPristroje(p.dily, cenyOd, stare && stare.dily),
    bezDilu: p.bezDilu === true
  };
}
/* A device from an order. The collision warning (p.kolize) is not taken from the client
   — it is set again by the registration according to the serial number. */
function ocistiPristroj(p, cenyOd) {
  p = p || {};
  return {
    pristrojId: text(p.pristrojId, 64), nazev: text(p.nazev, 200), vyrobce: text(p.vyrobce, 100),
    sn: text(p.sn, 100), inv: text(p.inv, 100), bezObjednavky: p.bezObjednavky === true,
    prace: ocistiPraci(p.prace, cenyOd)
  };
}
function ocistiSkoleni(sk) {
  sk = sk || {};
  return { datum: text(sk.datum, 10), predmet: text(sk.predmet, 500), ucastnici: text(sk.ucastnici, 2000), popis: text(sk.popis, 20000) };
}
const CAS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;
/* Fields an order may have (data model, section 5 in KONTEXT). Up to 4.4 the office
   could save anything the browser sent — even megabytes of
   made-up fields. A field that the stored order already has (older versions)
   is kept so that nothing is lost. */
const POLE_OBJEDNAVKY = ['id', 'cislo', 'stav', 'dodavatel', 'vytvoreno', 'zdroj', 'objednatel', 'predmet', 'pristroje',
  'terminPozadovany', 'terminOpravy', 'cisloObjednatele', 'poznamka', 'ceny', 'polozky', 'technik', 'technikId',
  'dokonceno', 'podklad', 'poskytovatelId', 'cas', 'podpisy', 'druh', 'skoleni', 'popisPrace', 'nahradniDily',
  'bezNahradnichDilu', '_verze'];
function jenZnamaPole(prichozi, stara) {
  const o = {};
  Object.keys(prichozi).forEach(k => {
    if (POLE_OBJEDNAVKY.indexOf(k) > -1 || (stara && k.charAt(0) !== '_' && Object.prototype.hasOwnProperty.call(stara, k))) o[k] = prichozi[k];
  });
  return o;
}
/* signature (not used yet, a reserve for the tablet) — reasonable size, otherwise nothing */
const podpisOk = v => { if (v == null) return null; try { return JSON.stringify(v).length <= 500000 ? v : null; } catch (e) { return null; } };
const DODAVATELE = db.FIRMY;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
/* Names of Object.prototype properties (“constructor”, “__proto__”,
   “toString”…) pass ID_RE, but as a key of a lookup table with a frozen
   prototype they would crash the server (4.6.0). We do not accept them as a new id. */
const ZAKAZANA_ID = new Set(Object.getOwnPropertyNames(Object.prototype));
const platneId = s => ID_RE.test(String(s)) && !ZAKAZANA_ID.has(String(s));
/* A number within reasonable limits: non-number and negative value → 0, cap by
   kind (rate, hours, km, price). Up to 4.3 anything was saved into the order
   — “abc” as km and a billion hours. */
function cislo(v, max) {
  const n = Number(v);
  if (!isFinite(n) || n < 0) return 0;
  return Math.min(n, max);
}
function ocistiCeny(c) {
  c = (c && typeof c === 'object') ? c : {};
  return {
    hodinovaSazba: cislo(c.hodinovaSazba, 1e6), hodiny: cislo(c.hodiny, 1000), hodinyRucne: c.hodinyRucne === true,
    sazbaKm: cislo(c.sazbaKm, 1e5), kmCelkem: cislo(c.kmCelkem, 20000), kmJednosmer: cislo(c.kmJednosmer, 10000),
    vyjezdZ: text(c.vyjezdZ, 60), rucne: c.rucne === true
  };
}
function ocistiPolozky(seznam) {
  if (!Array.isArray(seznam)) return [];
  return seznam.slice(0, 100).map(p => ({ nazev: text(p && p.nazev, 200), mnozstvi: cislo(p && p.mnozstvi, 1e6), cena: cislo(p && p.cena, 1e8) }))
    .filter(p => p.nazev || p.mnozstvi || p.cena);
}
function ocistiObjednatele(ob) {
  ob = (ob && typeof ob === 'object') ? ob : {};
  return { nazev: text(ob.nazev, 300), osoba: text(ob.osoba, 200), email: text(ob.email, 200),
           telefon: text(ob.telefon, 60), adresa: text(ob.adresa, 300), mesto: text(ob.mesto, 120) };
}
/* Application settings: only known keys and correct types — a foreign or broken
   client must not set the hourly rate to “x” or delete company headers. */
function ocistiNastaveni(n, stavajici) {
  n = (n && typeof n === 'object') ? n : {};
  const v = Object.assign({}, stavajici || {});
  /* empty = default, non-number = keep the current value */
  const num = (k, max, vychozi) => { if (!(k in n)) return; if (n[k] === '' || n[k] == null) v[k] = vychozi; else if (isFinite(Number(n[k]))) v[k] = cislo(n[k], max); };
  num('hodinovaSazba', 1e6, 0); num('sazbaKm', 1e5, 0); num('sazbaSkoleni', 1e6, 0);
  if ('koeficient' in n) { const k = Number(n.koeficient); v.koeficient = (isFinite(k) && k >= 0.5 && k <= 3) ? k : 1.25; }
  if ('btkVyhledDnu' in n) v.btkVyhledDnu = Math.min(3650, Math.max(0, parseInt(n.btkVyhledDnu, 10) || 0));
  if ('emailServis' in n) v.emailServis = text(n.emailServis, 200);
  ['upozornitVrchniho', 'upozornitTechnika'].forEach(k => { if (k in n) v[k] = n[k] !== false; });
  /* measured quantities of the electrical test (4.9.0): list of texts, no duplicates */
  if ('elektroVeliciny' in n) {
    const seznam = Array.isArray(n.elektroVeliciny) ? n.elektroVeliciny : [];
    v.elektroVeliciny = seznam.map(x => text(x, 100)).filter((x, i, a) => x && a.indexOf(x) === i).slice(0, 30);
  }
  if ('firmy' in n && n.firmy && typeof n.firmy === 'object') {
    v.firmy = Object.assign({}, v.firmy || {});
    DODAVATELE.forEach(f => {
      const z = n.firmy[f]; if (!z || typeof z !== 'object') return;
      const c = Object.assign({}, v.firmy[f] || {});
      ['nazev', 'adresa', 'ico', 'dic', 'telefon', 'email', 'vyjezd'].forEach(k => { if (k in z) c[k] = text(z[k], 300); });
      v.firmy[f] = c;
    });
  }
  return v;
}
/* Service time and billed hours. Returns the error text, or null. */
function dopocitejHodiny(o) {
  const c = o.cas;
  c.zahajeni = text(c.zahajeni, 25); c.ukonceni = text(c.ukonceni, 25);
  if ((c.zahajeni && !CAS_RE.test(c.zahajeni)) || (c.ukonceni && !CAS_RE.test(c.ukonceni)))
    return 'Service time cannot be read — enter the date and time of both start and end.';
  if (!c.zahajeni || !c.ukonceni) return null;
  const min = vypocty.minutyZCasu(c);
  if (min === null) return 'Service time cannot be read — enter the date and time of both start and end.';
  if (min < 0) return 'Service end is earlier than start — check the time entered.';
  if (min > 24 * 60) return 'Service longer than 24 hours — check the time entered.';
  if (!o.ceny.hodinyRucne) o.ceny.hodiny = vypocty.uctovaneHodiny(min);
  return null;
}
/* The closing conditions are in the shared module (vypocty.chybaUzavreni) —
   the technician gets the same message text in the browser as from the server. */
const chybaUzavreni = vypocty.chybaUzavreni;

class ChybaTechnika extends Error {}
/* A technician may change only their own work on devices; they may add and remove only a
   device they added themselves on site (bezObjednavky). The identity of devices
   from the order (name, SN, inv) stays as the office saved it. */
function slucPristrojeTechnika(stare, prichozi, poskytovatelId, staryKlient) {
  const nove = [];
  const pouzite = new Set();
  const sn = x => db.normalizujSn(x && x.sn);
  stare.forEach((s, i) => {
    let idx = -1;
    if (s.pristrojId) idx = prichozi.findIndex((p, j) => !pouzite.has(j) && text(p.pristrojId, 64) === s.pristrojId);
    if (idx < 0) idx = prichozi.findIndex((p, j) => !pouzite.has(j) && j === i && sn(p) === sn(s));
    if (idx < 0 && sn(s)) idx = prichozi.findIndex((p, j) => !pouzite.has(j) && sn(p) === sn(s));
    /* prices of manual parts are carried over from the stored form (s.prace) — the technician does not send them */
    if (idx > -1) { pouzite.add(idx); nove.push(Object.assign({}, s, { prace: ocistiPraci(prichozi[idx].prace, false, s.prace) })); }
    else if (!s.bezObjednavky) {
      /* A technician with the current form of the order may not remove a device. But if
         they have an older form (the office added a device in the meantime), the device
         simply stays in the order with what it had — a message
         about removal would only confuse the technician. */
      if (!staryKlient) throw new ChybaTechnika('Device “' + (s.nazev || s.sn || '?') + '” is in the order — a technician cannot remove it; contact the office.');
      nove.push(Object.assign({}, s));
    }
    /* a device added by the technician that is missing from the new list → they removed it */
  });
  prichozi.forEach((p, j) => {
    if (pouzite.has(j) || !p || p.bezObjednavky !== true) return;
    const c = ocistiPristroj(p, false);
    if (c.pristrojId) {
      const e = db.pristroj(c.pristrojId);
      if (!e || e.poskytovatelId !== poskytovatelId) c.pristrojId = '';
      else { c.nazev = c.nazev || e.nazev; c.sn = c.sn || e.sn; c.inv = c.inv || e.inv; c.vyrobce = c.vyrobce || e.vyrobce; }
    }
    nove.push(c);
  });
  return nove.slice(0, MAX_PRISTROJU);
}

/* When the job was completed. The server records the time itself — the manager
   overview should show the real moment, not what the browser sends.
   Returning the job to in-progress deletes the date again. */
function doplnDokonceno(nova, stara, obnova) {
  const o = Object.assign({}, nova);
  /* Loading a backup: the completion time (and status) stays as the backup carries it —
     “now” would overwrite all old jobs with the day of the restore. */
  if (obnova) return o;
  const bylo = stara && stara.stav === 'dokoncena';
  if (o.stav === 'dokoncena') {
    o.dokonceno = (bylo && stara.dokonceno) ? stara.dokonceno : new Date().toISOString();
  } else {
    o.dokonceno = '';
  }
  return o;
}

/* Judges whether the user may save this order.
   Returns { ok:true, objednavka } — for a technician already with trimmed changes —
   or { chyba:'…' }. */
function overObjednavku(u, prichozi, volby) {
  if (!prichozi || typeof prichozi !== 'object' || !prichozi.id) return { chyba: 'order without id' };
  /* Deleted rows are loaded too (4.6.0) — who it belongs to is checked for them as well. */
  const radek = db.objednavkaVcetneSmazane(prichozi.id);
  const stara = radek && !radek.smazana ? radek.objednavka : null;
  if (stara) vypocty.prevedNaV4(stara);
  const obnova = !!(volby && volby.obnova) && jeSpravce(u);
  /* Office must not touch an order of another company — not even a deleted one.
     The response carries nothing from the foreign order, only what they sent themselves. */
  if (u.role === 'prijem' && radek && (radek.objednavka.dodavatel || '') !== (u.firma || '\u0000'))
    return { chyba: 'Order ' + (text(prichozi.cislo, 40) || text(prichozi.id, 64)) + ' belongs to another company.' };
  /* An ordinary save does not restore a deleted order (4.5) — previously it was resurrected
     by a colleague who had it open. Only loading a backup may restore it. */
  if (radek && radek.smazana && !obnova)
    return { chyba: 'Order ' + text(prichozi.cislo, 40) + ' has been deleted in the meantime — it can no longer be saved.', smazana: true };
  let o;

  if (jeSpravce(u) || u.role === 'prijem') {
    if (u.role === 'prijem') {
      if (!u.firma)
        return { chyba: 'Your account has no company assigned. Ask a manager to add one.' };
      if ((prichozi.dodavatel || '') !== u.firma)
        return { chyba: 'You can only create and edit orders of the company ' + u.firma + '.' };
    }
    if (!radek && !platneId(prichozi.id)) return { chyba: 'The order has an invalid id.' };
    if (DODAVATELE.indexOf(prichozi.dodavatel) < 0) return { chyba: 'Unknown supplier.' };
    if (['nova', 'prirazena', 'dokoncena'].indexOf(prichozi.stav || 'nova') < 0) return { chyba: 'Unknown order status.' };
    /* The devices array is trimmed BEFORE conversion to the V4 form (4.6.0) —
       the conversion makes new objects for each device, and a body with a million
       empty devices used to inflate server memory to gigabytes. */
    const vstup = Object.assign({}, jenZnamaPole(prichozi, stara), { stav: prichozi.stav || 'nova', nahradniDily: ocistiDily(prichozi.nahradniDily) });
    if (Array.isArray(vstup.pristroje)) vstup.pristroje = vstup.pristroje.slice(0, MAX_PRISTROJU);
    o = vypocty.prevedNaV4(vstup);
    o.podklad = text(o.podklad, 64); o.popisPrace = text(o.popisPrace, 20000);
    /* A new order may attach only a source document that is free and that
       the user could open (4.9.1) — previously a foreign id could be used to take over
       another order’s source document or another company’s candidate. Otherwise the link
       is dropped and the order is created without it. Loading a backup takes the link as it is. */
    if (!radek && o.podklad && !obnova) {
      const pk = db.podklad(o.podklad);
      const volny = pk && (!pk.objednavka || pk.objednavka === o.id);
      if (!volny || (!pk.objednavka && !smiPodklad(u, pk))) o.podklad = '';
    }
    if ('bezNahradnichDilu' in o) o.bezNahradnichDilu = o.bezNahradnichDilu === true;
    o.podpisy = { technik: podpisOk(o.podpisy.technik), zakaznik: podpisOk(o.podpisy.zakaznik) };
    o.poskytovatelId = text(o.poskytovatelId, 64);
    /* a cancelled link to a healthcare provider is remembered by the server (pristroje.js) — not taken from the client */
    if (stara && stara.vazbaZrusena) o.vazbaZrusena = String(stara.vazbaZrusena); else delete o.vazbaZrusena;
    o.pristroje = o.pristroje.slice(0, MAX_PRISTROJU).map(p => ocistiPristroj(p, true));
    o.skoleni = ocistiSkoleni(o.skoleni);
    o.ceny = ocistiCeny(o.ceny);
    o.polozky = ocistiPolozky(o.polozky);
    o.objednatel = ocistiObjednatele(o.objednatel);
    o.predmet = (Array.isArray(o.predmet) ? o.predmet : []).slice(0, 20).map(x => text(x, 60)).filter(Boolean);
    o.poznamka = text(o.poznamka, 20000); o.cisloObjednatele = text(o.cisloObjednatele, 100); o.zdroj = text(o.zdroj, 100);
    o.terminPozadovany = text(o.terminPozadovany, 10); o.terminOpravy = text(o.terminOpravy, 10);
    /* The number and creation date are fixed at creation — for an existing order
       they are not taken from the browser. */
    o.cislo = stara ? stara.cislo : text(o.cislo, 40);
    o.vytvoreno = stara ? stara.vytvoreno : (text(o.vytvoreno, 40) || new Date().toISOString());
    /* Assignment: the technician must be a real account with the technician role. The name
       is taken from the account, not from the browser. Orders from before may have only a
       name without an account — that stays. */
    o.technikId = text(o.technikId, 64); o.technik = text(o.technik, 200);
    /* 4.6.0: an assignment already present in the stored order stays valid,
       even if the technician has meanwhile changed role or been blocked — otherwise their
       jobs (even completed ones) could not be saved at all. A NEW assignment must go to an
       active account with the technician role; a name alone without an account is no longer enough (names
       are not unique). Loading a backup takes the assignment as it is. */
    const ucet = o.technikId ? db.uzivatelPodleId(o.technikId) : null;
    const stejnyTechnik = !!stara && (stara.technikId || '') === o.technikId
                        && (o.technikId || (stara.technik || '') === o.technik);
    if (o.technikId) {
      if (ucet && ucet.role === 'technik' && ucet.aktivni) o.technik = ucet.jmeno || ucet.email;
      else if (stejnyTechnik) o.technik = ucet ? (ucet.jmeno || ucet.email) : (stara.technik || o.technik);
      else if (!obnova) return { chyba: 'The selected technician does not exist — refresh the page and select again.' };
    } else if (o.technik && !stejnyTechnik && !obnova) {
      return { chyba: 'Select the technician from the list — assigning by name alone is no longer possible.' };
    }
    if (o.stav !== 'dokoncena') o.stav = (o.technikId || o.technik) ? 'prirazena' : 'nova';
    /* the completion time is sent by the server itself (doplnDokonceno) — not taken from the client.
       The exception is loading a backup: there the stored completion time is taken over. */
    if (obnova) {
      const dokonceno = text(prichozi.dokonceno, 40);
      o.dokonceno = (o.stav === 'dokoncena' && /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(dokonceno)) ? dokonceno : '';
    } else o.dokonceno = stara ? stara.dokonceno : '';
  } else {
    /* technician */
    if (!stara) return { chyba: 'A technician cannot create new orders.' };
    if (!jeMoje(u, stara))
      return { chyba: 'Order ' + (stara.cislo || '') + ' is not assigned to you.' };
    const stav = prichozi.stav === 'dokoncena' ? 'dokoncena'
               : prichozi.stav === 'prirazena' ? 'prirazena' : null;
    if (!stav)
      return { chyba: 'A technician can only set the status “assigned” or “completed”.' };

    /* From the data sent we take only what the technician really fills in:
       status, service time and work on individual devices. Everything else
       (prices, customer, assignment, items…) stays as stored
       on the server — other data cannot be slipped in. Jobs from before 4.0
       may still carry a description in the old way; the technician no longer changes it. */
    const vstup = Object.assign({}, prichozi);
    if (Array.isArray(vstup.pristroje)) vstup.pristroje = vstup.pristroje.slice(0, MAX_PRISTROJU);   // before conversion (4.6.0)
    const prichoziV4 = vypocty.prevedNaV4(vstup);
    let pristrojeTechnika;
    const staryKlient = !!(Number(prichozi._verze) && Number(prichozi._verze) < Number(stara._verze));
    try { pristrojeTechnika = slucPristrojeTechnika(stara.pristroje, prichoziV4.pristroje, stara.poskytovatelId, staryKlient); }
    catch (e) { if (e instanceof ChybaTechnika) return { chyba: e.message }; throw e; }
    o = Object.assign({}, stara, {
      /* An edit without _verze is a conflict for a technician too (Z16, 4.6.0) — previously the
         version was taken from the stored form and the concurrency check was thus bypassed.
         An older (lower) version from a technician is merged by the server with the current form
         (staryKlient above), so the stored version is taken then. */
      _verze: Number(prichozi._verze) > 0 ? stara._verze : undefined,
      stav: stav,
      cas: { zahajeni: String(prichoziV4.cas.zahajeni || ''), ukonceni: String(prichoziV4.cas.ukonceni || '') },
      pristroje: pristrojeTechnika,
      skoleni: stara.druh === 'skoleni' ? ocistiSkoleni(prichoziV4.skoleni) : stara.skoleni   // 4.2
    });
    o.ceny = Object.assign({}, stara.ceny);            // the technician does not set hodinyRucne
  }

  const chybaCasu = dopocitejHodiny(o);
  if (chybaCasu && !obnova) return { chyba: chybaCasu };   // the backup is loaded as it is
  /* Closing conditions apply to all roles, but only on the transition to the
     “completed” status — the office can keep editing an already closed job
     (e.g. the price) without it being returned. */
  if (o.stav === 'dokoncena' && !(stara && stara.stav === 'dokoncena') && !obnova) {
    /* (loading a backup does not check closing conditions — the job was already closed once) */
    const ch = chybaUzavreni(o);
    if (ch) return { chyba: ch };
  }
  /* id of a device or part that would crash the server as a table key (4.6.0) */
  const zakazane = (o.pristroje || []).some(p => ZAKAZANA_ID.has(String(p.pristrojId || ''))
    || ((p.prace && p.prace.dily) || []).some(d => ZAKAZANA_ID.has(String(d.skladId || ''))));
  if (zakazane) return { chyba: 'The order contains an invalid device or part id.' };
  return { ok: true, objednavka: doplnDokonceno(o, stara, obnova), nova: !radek, obnova };
}

/* ---------- order numbering ----------
   The number of a new order is assigned by the server. A number from the browser
   (emergency series when the server was not responding) is accepted only if it belongs to the
   company’s series and this year and no other undeleted order has it yet —
   otherwise the server assigns the next free number from the series (4.6.0). */
const PREDPONY = db.PREDPONY_RAD;
const MAX_RADA = db.MAX_RADA;
const KLIC_RADY_RE = new RegExp('^(' + Object.keys(PREDPONY).map(k => PREDPONY[k]).join('|') + ')-\\d{4}$');
/* Series value: only a finite integer 0–999 999, anything else = 0. */
const hodnotaRady = db.hodnotaRady;
const ulozeneRady = db.ulozeneRady;
/* Next number of this year’s series of the company; above 999 999 db.ChybaRady throws. */
const pridelCislo = dodavatel => db.pridelCislo(db.klicRady(dodavatel));
/* Runs in a transaction with the save — if the order is not saved, the series does not move.
   A number from the browser is accepted only if the server has already assigned it (sequence
   at most the current series value, 4.6.0) and it is free. Previously
   even MDX-2026-999999 was accepted and the series then overflowed. */
function cisloNoveObjednavky(o) {
  const klic = db.klicRady(o.dodavatel);
  const m = /^([A-Z]{3}-\d{4})-(\d{4,6})$/.exec(String(o.cislo || ''));
  const poradi = m ? Number(m[2]) : 0;
  if (m && m[1] === klic && poradi >= 1 && String(poradi).padStart(4, '0') === m[2]
      && poradi <= hodnotaRady(ulozeneRady()[klic]) && !db.cisloObsazene(o.cislo)) return o.cislo;
  o.cislo = pridelCislo(o.dodavatel).cislo;
  return o.cislo;
}

/* A technician does not see part prices at all (KONTEXT 2) — from every order they
   receive, the “cena” key of parts is left out entirely (4.6.0). */
function bezCen(o) {
  if (!o || typeof o !== 'object') return o;
  /* The technician does print the service report with the billing, though — so they get only
     the total for spare parts (without prices of individual parts), so that the printed total
     matches (4.6.0). */
  o._cenaDiluCelkem = vypocty.cenaDilu(vypocty.prevedNaV4(o));
  (Array.isArray(o.pristroje) ? o.pristroje : []).forEach(p => {
    if (!p || typeof p !== 'object') return;
    [p.prace && p.prace.dily, p.dily].forEach(dily => {
      if (Array.isArray(dily)) dily.forEach(d => { if (d && typeof d === 'object') delete d.cena; });
    });
  });
  if (Array.isArray(o.nahradniDily)) o.nahradniDily.forEach(d => { if (d && typeof d === 'object') delete d.cena; });
  return o;
}
const proUzivatele = (u, o) => (u.role === 'technik' ? bezCen(o) : o);

/* Healthcare provider by name — the same exact match as
   pristroje.poskytovatelPodleJmena, but through a single table (Map) built
   once per request. Previously the whole list was normalised again for each order
   (10,000 orders × 3,000 providers = 23 s).
   This is an exact name match (for the link to the provider); hiding prices
   uses a looser company match (vypocty.skryvaniCen, see sPriznaky). */
function tabulkyPoskytovatelu(seznam) {
  const podleId = new Map(), podleJmena = new Map();
  (seznam || db.vsichniPoskytovatele()).forEach(p => {
    podleId.set(p.id, p);
    const k = pristroje.bez(p.nazev);
    if (k && !podleJmena.has(k)) podleJmena.set(k, p);
  });
  return { podleId, podleJmena, podleNazvu: nazev => podleJmena.get(pristroje.bez(nazev)) || null };
}

/* Common procedure for saving an order (PUT and bulk /api/ulozit):
   link to provider → registration of devices by SN → next inspection →
   write → notification → write to the registry. Returns the result of db.ulozObjednavku
   extended by what the browser should take over. */
function ulozOverenou(smi, u, volby) {
  const o = smi.objednavka;
  const obnova = !!smi.obnova;
  /* table of providers by name — for bulk saving one for the whole request */
  const podleNazvu = (volby && volby.poskytovatelPodleNazvu)
    || (nazev => pristroje.poskytovatelPodleJmena(nazev));
  /* Link to the provider, device registration, stock and the order write
     run in ONE transaction (4.6.0) — if the order hits a version conflict
     or a stock error, no devices created for the sake of
     the save that did not happen remain in the registry. */
  let v, precislovano = null;
  try {
    v = db.transakce(() => {
      const radek = db.objednavkaVcetneSmazane(o.id);
      const stara = radek && !radek.smazana ? vypocty.prevedNaV4(radek.objednavka) : null;
      if (!radek && !obnova) cisloNoveObjednavky(o);
      /* Loading a backup: another order already has the number (duplicate numbers from 4.5.1).
         The order is not discarded — it gets a new number from the series and the original
         is written into the note (4.6.0). */
      else if ((!radek || radek.smazana) && o.cislo && db.cisloObsazene(o.cislo, o.id))
        precislovano = db.dejNoveCislo(o, 'renumbered when restoring a backup — the number was already used by another order');
      const hledat = !o.poskytovatelId || !db.poskytovatel(o.poskytovatelId);
      const kandidat = hledat ? podleNazvu(o.objednatel && o.objednatel.nazev) : null;
      pristroje.doplnPoskytovatele(o, kandidat ? [kandidat] : []);
      pristroje.zaregistrujPristroje(o, u.email, stara);
      pristroje.pripravDokonceni(o);
      /* Parts from stock are deducted/returned in the same transaction. When loading a backup
         the parts are taken as they are — stock is neither checked nor debited. */
      if (!obnova) sklad.uplatniDily(o, stara, u.role !== 'technik', u.email);
      const r = db.ulozObjednavku(o, u.email, { obnova });
      if (!r.ok) throw Object.assign(new Error('konflikt'), { konflikt: r });
      return r;
    });
  } catch (e) {
    if (e.konflikt) return e.konflikt;
    if (e.chybaUlozeni) return { ok: false, chyba: e.chybaUlozeni };
    if (e instanceof sklad.ChybaSkladu || e instanceof db.ChybaRady) return { ok: false, chyba: e.message };
    if (e && e.code === 'SQLITE_CONSTRAINT_UNIQUE' && /objednavky/.test(String(e.message)))
      return { ok: false, chyba: 'Order number ' + (o.cislo || '') + ' is already used by another order.' };
    throw e;
  }
  if (precislovano) v.precislovano = precislovano;
  /* loading a backup sends nothing to anybody (4.6.0) */
  if (!obnova) upozorniPoUlozeni(v, o, u.email);
  if (o.stav === 'dokoncena' && !v.beze_zmeny) {
    try { pristroje.zapisDoEvidence(o, u.email); } catch (e) { console.error('[registry]', e && e.message); }
  }
  v.prevzit = {
    id: o.id, cislo: o.cislo || '', verze: v.verze, dokonceno: o.dokonceno || '', hodiny: o.ceny.hodiny,
    poskytovatelId: o.poskytovatelId || '',
    pristroje: o.pristroje.map(p => ({ pristrojId: p.pristrojId || '', kolize: p.kolize || null,
                                        btkPristi: (p.prace && p.prace.btk && p.prace.btk.pristi) || '',
                                        /* parts from stock got the name, SN and price from stock */
                                        dily: ((p.prace && p.prace.dily) || []).map(d => ({ skladId: d.skladId || '', nazev: d.nazev, sn: d.sn, mnozstvi: d.mnozstvi, cena: d.cena })) }))
  };
  return v;
}

/* ---------- sign-in and sign-out ----------
   Simplified: the real server also throttles password guessing and verifies the password
   so that the speed of the response does not reveal which accounts exist. */
app.post('/api/prihlaseni', async (req, res) => {
  const b = req.body || {};
  const email = String(b.email == null ? '' : b.email).slice(0, 254);
  const u = db.uzivatelPodleEmailu(email);
  if (!u || !await bcrypt.compare(String(b.heslo == null ? '' : b.heslo), u.heslo)) {
    db.zapis(email, 'failed sign-in', '');
    return res.status(401).json({ chyba: 'Incorrect e-mail or password.' });
  }
  nastavCookieRelace(res, db.zalozRelaci(u.id));
  db.zapis(u.email, 'sign-in', '');
  res.json({ id: u.id, email: u.email, jmeno: u.jmeno, role: u.role, firma: u.firma || '' });
});

app.post('/api/odhlaseni', (req, res) => {
  if (req.cookies.relace) {
    /* leaving the unlocked console is also logged on sign-out */
    const u = db.relace(req.cookies.relace);
    const k = db.zavriKonzoli(req.cookies.relace);
    if (u && k && !k.vyprsela) db.zapis(u.email, 'left console (sign-out)', '');
    db.zrusRelaci(req.cookies.relace);
  }
  res.clearCookie('relace');
  res.json({ ok: true });
});

/* ---------- forgotten password ----------
   1) POST /api/obnova-hesla/zadost {email} — creates a one-time code.
      The real server sends it by e-mail; the demo returns it in the response (demoKod)
      and the page shows it on screen.
   2) POST /api/obnova-hesla {email, kod, heslo} — code + new password. */
const emailZTela = b => String((b || {}).email == null ? '' : b.email).trim().toLowerCase().slice(0, 254);

app.post('/api/obnova-hesla/zadost', (req, res) => {
  const email = emailZTela(req.body);
  if (!email || email.indexOf('@') < 1)
    return res.status(400).json({ chyba: 'Enter the e-mail you sign in with.' });
  const odpoved = { ok: true, platnostMin: db.PLATNOST_KODU_MIN };
  const u = db.uzivatelPodleEmailu(email);
  if (u) {
    odpoved.demoKod = db.zalozKodObnovy(u.id);
    odesilani.posliKodObnovyHesla(u.email, odpoved.demoKod, db.PLATNOST_KODU_MIN);
    db.zapis(u.email, 'password reset requested', '');
  }
  res.json(odpoved);
});

app.post('/api/obnova-hesla', (req, res) => {
  const b = req.body || {};
  const email = emailZTela(b);
  const ch = chybaHesla(b.heslo);
  if (ch) return res.status(400).json({ chyba: 'New ' + ch + '.' });
  const u = email ? db.uzivatelPodleEmailu(email) : null;
  if (!db.overKodObnovy(u ? u.id : null, b.kod)) {
    if (u) db.zapis(u.email, 'failed password reset', '');
    return res.status(400).json({ chyba: 'The code is invalid or has expired. Check it, or request a new one.' });
  }
  db.nastavHeslo(u.id, b.heslo);   // signs out all windows and consumes the code
  db.zapis(u.email, 'password reset with a code from e-mail', '');
  odesilani.oznamZmenuHesla(u.email);
  res.json({ ok: true });
});

app.get('/api/ja', prihlasen, (req, res) =>
  res.json({ id: req.uzivatel.id, email: req.uzivatel.email, jmeno: req.uzivatel.jmeno,
             role: req.uzivatel.role, firma: req.uzivatel.firma || '' }));

/* Flags for the browser only (start with an underscore, are not stored in the
   database): _skrytCeny says that the order’s healthcare provider does not want prices in the
   service report (B8). It is computed here because the technician does not
   receive the list of providers and prints the report too. */
function sPriznaky(objednavky) {
  /* One preparation per request (a Map of providers by id and providers
     with the flag by the first word of the name), not a list search for each
     order (4.6.0). The rule is shared with printing in the browser
     (vypocty.skryvaniCen): a link to an existing provider, otherwise —
     the link missing or pointing to a deleted one — a match of the customer name with the provider
     name (without “s.r.o.”, with a branch suffix…). Prices are hidden when
     ANY found provider has the flag. */
  const skryt = vypocty.skryvaniCen(db.vsichniPoskytovatele());
  return objednavky.map(o => {
    vypocty.prevedNaV4(o);
    o._skrytCeny = skryt(o);
    return o;
  });
}

/* ---------- all data for the application ---------- */
app.get('/api/stav', prihlasen, (req, res) => {
  const n = db.nastaveniVse();
  const u = req.uzivatel;
  const jeTechnik = u.role === 'technik';
  /* The regular refresh every 20 s needs only orders, candidates
     and statuses — it does not read providers and settings. Sending them every time
     (after a registry import easily thousands of records) would only burden the network,
     so the refresh asks for a lightweight response. */
  const castecne = req.query.castecne === '1';
  res.json({
    objednavky: sPriznaky(db.vsechnyObjednavky(filtrObjednavek(u))).map(o => proUzivatele(u, o)),
    poskytovatele: (jeTechnik || castecne) ? [] : db.vsichniPoskytovatele(),
    pocetPristroju: (jeTechnik || castecne) ? {} : db.pocetPristrojuPoskytovatelu(),
    nastaveni: castecne ? {} : (n.aplikace || {}),
    seq: castecne ? {} : (n.seq || {}),
    /* when the list of providers last changed — the background refresh
       uses it to ask for a new list (4.5) */
    poskytovateleZmena: jeTechnik ? '' : (n.poskytovateleZmena || ''),
    kandidati: jeTechnik ? [] : db.cekajiciKandidati(u.role === 'prijem' ? (u.firma || '\u0000') : null),
    posta: {
      /* the technician does not need the inbox — they do not get the mailbox error text (4.8.0) */
      posledni: !n.postaPosledni ? null
              : jeTechnik ? { kdy: n.postaPosledni.kdy, ok: !!n.postaPosledni.ok } : n.postaPosledni,
      zapnuto: (n.posta || {}).zapnuto !== false,
      nenastaveno: !posta.nastaveniPosty().host || !posta.nastaveniPosty().user
    },
    technici: jeTechnik ? [] : db.seznamTechniku(),
    odesilani: odesilani.stavRucnihoOdesilani(),
    ja: { id: u.id, email: u.email, jmeno: u.jmeno, role: u.role, firma: u.firma || '' }
  });
});

/* ---------- orders ---------- */
/* The number of a new order is assigned by the server. Previously each
   browser computed it itself from its own copy of the series — when two colleagues created
   an order at the same moment, both got the same number. The server handles
   requests one at a time, so numbers never collide. A number that
   another order already has (e.g. from older data) is skipped (4.6.0). */
app.post('/api/objednavky-cislo', prihlasen, neTechnik, (req, res) => {
  const dod = String((req.body || {}).dodavatel || '');
  if (!Object.prototype.hasOwnProperty.call(PREDPONY, dod)) return res.status(400).json({ chyba: 'unknown supplier' });
  if (req.uzivatel.role === 'prijem' && dod !== req.uzivatel.firma)
    return res.status(403).json({ chyba: 'You can only create orders of the company ' + req.uzivatel.firma + '.' });
  let v;
  try { v = db.transakce(() => pridelCislo(dod)); }
  catch (e) { if (e instanceof db.ChybaRady) return res.status(409).json({ chyba: e.message }); throw e; }
  res.json({ cislo: v.cislo, seq: v.seq });
});

app.put('/api/objednavky/:id', prihlasen, telo5MB, (req, res) => {
  const o = req.body || {};
  if (o.id !== req.params.id) return res.status(400).json({ chyba: 'id mismatch' });
  const u = req.uzivatel;
  const smi = overObjednavku(u, o);
  if (!smi.ok) return res.status(403).json({ chyba: smi.chyba, smazana: !!smi.smazana });
  const v = ulozOverenou(smi, u);
  if (!v.ok) {
    if (v.chyba) return res.status(409).json({ chyba: v.chyba });
    /* version conflict (also an edit without _verze, 4.6.0) — the current form is returned */
    if (v.aktualni) proUzivatele(u, vypocty.prevedNaV4(v.aktualni));
    return res.status(409).json(v);
  }
  /* The completion time, hours and links to the registry are written by the server — the browser
     takes them over from the response. */
  const ven = proUzivatele(u, Object.assign({ ok: true, verze: v.verze, dokonceno: smi.objednavka.dokonceno || '' }, v.prevzit));
  /* The technician sends only their own fields and the server merges them with what it has — so it returns
     the whole stored form to them, so that no stale copy stays in the browser. */
  if (u.role === 'technik') {
    const cela = db.objednavka(smi.objednavka.id);
    if (cela) ven.objednavka = bezCen(sPriznaky([cela])[0]);
  }
  res.json(ven);
});

/* What the registry knows about the order’s devices — in the device card the technician
   sees the last registered operating hours, software version and inspection date. */
app.get('/api/objednavky/:id/evidence', prihlasen, (req, res) => {
  const o = db.objednavka(req.params.id);
  if (!o) return res.status(404).json({ chyba: 'order does not exist' });
  if (!smiVidetObjednavku(req.uzivatel, o)) return res.status(403).json({ chyba: 'You cannot view this order.' });
  vypocty.prevedNaV4(o);
  const ven = Object.create(null);   // the key is the device id from data (4.6.0)
  o.pristroje.forEach(p => {
    if (!p.pristrojId) return;
    const e = db.pristroj(p.pristrojId);
    if (e) ven[p.pristrojId] = { verzeSw: e.verzeSw, provozniCas: e.provozniCas, provozniCasKdy: e.provozniCasKdy, btk: e.btk, typ: e.typ };
  });
  res.json(ven);
});

/* Resolving a serial number conflict (same SN at another provider):
   action “presunout” = it is the same device, “novy” = create as another. */
app.post('/api/objednavky/:id/pristroje/:i/kolize', prihlasen, neTechnik, (req, res) => {
  const o = db.objednavka(req.params.id);
  if (!o) return res.status(404).json({ chyba: 'order does not exist' });
  if (!smiVidetObjednavku(req.uzivatel, o)) return res.status(403).json({ chyba: 'You cannot edit this order.' });
  vypocty.prevedNaV4(o);
  if (!o.poskytovatelId) return res.status(400).json({ chyba: 'The order is not linked to a healthcare provider.' });
  const i = parseInt(req.params.i, 10);
  const v = pristroje.vyresKolizi(o, i, String((req.body || {}).akce || ''), req.uzivatel.email);
  if (!v.ok) return res.status(400).json({ chyba: v.chyba });
  const u = db.ulozObjednavku(o, req.uzivatel.email);
  if (!u.ok) return res.status(409).json(u);
  res.json({ ok: true, verze: u.verze, pristrojId: o.pristroje[i].pristrojId });
});

app.delete('/api/objednavky/:id', prihlasen, neTechnik, (req, res) => {
  const stara = db.objednavka(req.params.id);
  if (!stara) return res.json({ ok: true });
  if (req.uzivatel.role === 'prijem' && (stara.dodavatel || '') !== req.uzivatel.firma)
    return res.status(403).json({ chyba: 'The order belongs to another company.' });
  db.transakce(() => {
    sklad.vratDilyObjednavky(vypocty.prevedNaV4(stara), req.uzivatel.email);   // parts from stock are returned
    db.smazObjednavku(req.params.id, req.uzivatel.email);
  });
  res.json({ ok: true });
});

/* Saves everything that changed in the app at once.
   Each order is checked so that it does not overwrite a newer foreign edit. */
const MAX_OBJEDNAVEK_NAJEDNOU = 2000;
/* Body of the bulk save: 45 MB only for a manager (loading a backup — and only
   they may do that), Office and technician at most 5 MB. Previously Office had 45 MB too: 41 MB
   of empty objects stopped the server for everybody for 11 s (4.6.0). The client sends
   changes and the backup in batches, 5 MB is enough for a normal save. The parser is chosen
   only according to the signed-in role. */
const LIMIT_ULOZIT_MB = 5;
function teloUlozit(req, res, dal) {
  /* 45 MB only with an unlocked console — without it a manager may not load a backup (4.8.0) */
  const spravce = jeSpravce(req.uzivatel) && konzoleOtevrena(req);
  const technik = req.uzivatel && req.uzivatel.role === 'technik';
  (spravce ? telo45MB : telo5MB)(req, res, err => {
    if (err && !spravce && (err.type === 'entity.too.large' || err.status === 413 || err.statusCode === 413))
      return res.status(413).json({ chyba: (technik ? 'A technician can' : 'You can') + ' save at most ' + LIMIT_ULOZIT_MB + ' MB of data at once — save the changes in parts.', limit: LIMIT_ULOZIT_MB });
    dal(err);
  });
}
app.post('/api/ulozit', prihlasen, teloUlozit, (req, res) => {
  const { objednavky, poskytovatele, poskytovateleZmeny, poskytovateleSmazat, nastaveni, seq } = req.body || {};
  const u = req.uzivatel;
  const jeTechnik = u.role === 'technik';
  /* “Load backup” may also restore deleted orders — and only a manager may do it (4.6.0). */
  const obnova = (req.body || {}).obnovaZalohy === true;
  if (obnova && !jeSpravce(u))
    return res.status(403).json({ chyba: 'Only a manager can load a backup.' });
  /* …and only in an unlocked console (4.8.0); a long restore keeps it open meanwhile */
  if (obnova) {
    if (!konzoleOtevrena(req)) return res.status(403).json({ chyba: TEXT_KONZOLE, kod: 'konzole' });
    const konec = db.posunKonzoli(req.cookies.relace);
    if (konec) res.setHeader('X-Konzole-Do', konec);
  }
  /* Over the limit an error, not silent truncation (4.6.0) — previously only the
     first 2,000 orders were saved and the browser reported success. */
  if (Array.isArray(objednavky) && objednavky.length > MAX_OBJEDNAVEK_NAJEDNOU)
    return res.status(413).json({ chyba: 'You can send at most ' + MAX_OBJEDNAVEK_NAJEDNOU + ' orders at once — send them in batches.', limit: MAX_OBJEDNAVEK_NAJEDNOU });
  const prichoziPosk = [].concat(Array.isArray(poskytovateleZmeny) ? poskytovateleZmeny : [], Array.isArray(poskytovatele) ? poskytovatele : [])
    .slice(0, 20000).filter(p => p && typeof p === 'object');
  /* A provider id “constructor”, “__proto__” and similar is rejected by the server
     entirely (4.6.0) — previously such a record permanently crashed loading of the app. */
  if (!jeTechnik && prichoziPosk.some(p => ZAKAZANA_ID.has(String(p.id))))
    return res.status(400).json({ chyba: 'Invalid provider id.' });
  const konflikty = [];
  const ulozene = [];
  const odmitnute = [];
  const precislovane = [];   // loading a backup: orders that got a new number

  if (Array.isArray(objednavky)) {
    let tabulky = null;   // providers by name — built once, only when needed
    const volby = { poskytovatelPodleNazvu: nazev => (tabulky = tabulky || tabulkyPoskytovatelu()).podleNazvu(nazev) };
    for (const o of objednavky) {
      if (!o || typeof o !== 'object' || !o.id) continue;
      const smi = overObjednavku(u, o, { obnova });
      if (!smi.ok) { odmitnute.push({ id: o.id, cislo: o.cislo || '', chyba: smi.chyba, smazana: !!smi.smazana }); continue; }
      const v = ulozOverenou(smi, u, volby);
      if (!v.ok) {
        if (v.chyba) odmitnute.push({ id: o.id, cislo: o.cislo || '', chyba: v.chyba });
        else konflikty.push(proUzivatele(u, vypocty.prevedNaV4(v.aktualni)));
        continue;
      }
      ulozene.push(proUzivatele(u, v.prevzit));
      if (v.precislovano) precislovane.push(v.precislovano);
    }
  }
  /* A technician cannot change providers, rates or number series. */
  let poskytovateleOdmitnuti = '', poskytovateleSahnuto = false, nastaveniSahnuto = false;
  if (!jeTechnik) {
    /* Providers one by one (4.5): changed and new by id, deleted only
       deliberately by the list of ids. An older browser (a page still open
       from before the update) sends the whole list — that too is taken only
       as changes, it deletes nobody. */
    const ocistiPosk = p => ({
      id: platneId(p.id || '') ? String(p.id) : db.uid(),
      nazev: text(p.nazev, 300), mesto: text(p.mesto, 120), oblast: p.oblast === 'M' ? 'M' : p.oblast === 'C' ? 'C' : '',
      kmPraha: cislo(p.kmPraha, 10000), rucne: p.rucne === true,
      skrytCenyVeZprave: p.skrytCenyVeZprave === true   // B8 — prices are not shown in the report
    });
    const zmeny = prichoziPosk.map(ocistiPosk)
      .filter(p => p.nazev);   // an empty (half-typed) provider is not saved
    const smazat = (Array.isArray(poskytovateleSmazat) ? poskytovateleSmazat : []).slice(0, 20000).map(x => String(x || '')).filter(x => ID_RE.test(x));
    if (zmeny.length || smazat.length) {
      poskytovateleSahnuto = true;
      const vp = db.upravPoskytovatele(zmeny, smazat);
      if (!vp.ok) poskytovateleOdmitnuti = vp.chyba;
    }
    /* Since 4.8.0 settings are saved in the console (POST /api/konzole/nastaveni);
       here they belong only with loading a backup. A window opened from an older version
       still sends them with the orders — those are saved, the settings are rejected
       with an understandable message and the browser gets the valid values back. */
    if (nastaveni && typeof nastaveni === 'object') {
      if (obnova) db.ulozNastaveni('aplikace', ocistiNastaveni(nastaveni, db.nastaveniVse().aplikace || {}));
      else odmitnute.push({ id: '', chyba: TEXT_NASTAVENI_V_KONZOLI });
      nastaveniSahnuto = true;
    }
    /* Number series are never overwritten whole — for each series the higher
       value is kept. If the browser sent an older (remembered) series, numbering
       would go back and further orders would get already used numbers. */
    /* 4.6.0: only series of the form “MDX-2026” and only finite integers
       0–999 999 (“1e400” used to zero the series); Office only series of its company,
       other keys are silently ignored. */
    /* 4.6.0 (2nd round): series may be moved only by a manager — the browser no longer sends them
       and Office could exhaust a series with one request (999 999). A series can be fixed
       with the command  node nastroje.js rada <key> <value>. */
    /* 4.8.0: and only with loading a backup (that is, in an unlocked console) */
    if (seq && typeof seq === 'object' && !Array.isArray(seq) && jeSpravce(u) && obnova) {
      const soucasne = ulozeneRady();
      const jenPredpona = u.role === 'prijem' ? (PREDPONY[u.firma] || '\u0000') : null;
      let zmena = false;
      Object.keys(seq).forEach(k => {
        const m = KLIC_RADY_RE.exec(k);
        if (!m || (jenPredpona && m[1] !== jenPredpona)) return;
        const c = seq[k];   // only a real number — not text, an array (“[5000]”) or true
        if (typeof c !== 'number' || !Number.isInteger(c) || c < 0 || c > MAX_RADA) return;
        if (c > hodnotaRady(soucasne[k])) { soucasne[k] = c; zmena = true; }
      });
      if (zmena) db.ulozNastaveni('seq', soucasne);
    }
  }

  /* Whoever touched providers or settings gets back the current form
     from the server — including what a colleague changed in the meantime. */
  const nv = (poskytovateleSahnuto || nastaveniSahnuto) ? db.nastaveniVse() : null;
  res.json({ ok: konflikty.length === 0 && odmitnute.length === 0 && !poskytovateleOdmitnuti,
             konflikty, ulozene, odmitnute, poskytovateleOdmitnuti, precislovane,
             poskytovatele: poskytovateleSahnuto ? db.vsichniPoskytovatele() : undefined,
             poskytovateleZmena: poskytovateleSahnuto ? (nv.poskytovateleZmena || '') : undefined,
             nastaveni: nastaveniSahnuto ? (nv.aplikace || {}) : undefined });
});

/* ---------- spare parts stock (since 4.1) ---------- */
const MAX_SKLAD_SOUBOR = 15 * 1024 * 1024;
function souborZeZadosti(req) {
  const b = req.body || {};
  const nazev = String(b.nazev || 'stock.xlsx').slice(0, 200);
  const obsah = DEMO.zBase64(b.obsahBase64);
  if (!obsah.length) throw new Error('The file is empty.');
  if (obsah.length > MAX_SKLAD_SOUBOR) throw new Error('The file is larger than 15 MB.');
  return { nazev, obsah };
}
/* Preview: header + first 5 rows, so the person can choose columns.
   The mapping from last time (nastaveni.skladImport) is prefilled, otherwise a guess. */
/* Stock import (preview and save) is for managers only (4.6.0) — the import changes
   quantities of all parts, and manual stock edits are also for managers only. */
/* The stock file is read in a reading thread with a time and memory limit (4.9.1) —
   up to 4.9.0 the server read it itself and a tricky Excel would stop the app for everybody. */
const radkySkladu = (obsah, nazev) => cteni.nactiTabulku({ nazev, buffer: obsah, maxRadku: sklad.MAX_RADKU });
function chybaSkladu(res, e) {
  if (e && e.kod === 'CAS') return res.status(422).json({ chyba: 'The file could not be read within the time limit — it is too complex or damaged.' });
  res.status(400).json({ chyba: String((e && e.message) || e) });
}
app.post('/api/sklad/nahled', prihlasen, spravce, teloSklad, async (req, res) => {
  try {
    const { nazev, obsah } = souborZeZadosti(req);
    const n = sklad.nahledSouboru(await radkySkladu(obsah, nazev), nazev);
    const ulozene = db.nastaveniVse().skladImport;
    const sedi = ulozene && Array.isArray(ulozene.hlavicka) && ulozene.hlavicka.join('|') === n.hlavicka.join('|');
    n.mapovani = sedi ? ulozene.mapovani : sklad.odhadniMapovani(n.hlavicka);
    n.zMinula = !!sedi;
    res.json(n);
  } catch (e) { chybaSkladu(res, e); }
});
app.post('/api/sklad/import', prihlasen, spravce, teloSklad, async (req, res) => {
  try {
    const { nazev, obsah } = souborZeZadosti(req);
    const mapovani = (req.body || {}).mapovani || {};
    /* the file is read only once — the header is returned by the import itself (4.5.1) */
    const { vysledek, hlavicka } = sklad.importuj(await radkySkladu(obsah, nazev), nazev, mapovani, req.uzivatel.email);
    db.ulozNastaveni('skladImport', { hlavicka, mapovani });
    res.json(vysledek);
  } catch (e) { chybaSkladu(res, e); }
});
/* List of parts. A technician gets only parts in stock (with quantity) and without prices. */
app.get('/api/sklad', prihlasen, (req, res) => {
  const q = pristroje.bez(req.query.q || '');
  const stav = String(req.query.stav || '');
  const technik = req.uzivatel.role === 'technik';
  let seznam = db.skladVse();
  if (technik) seznam = seznam.filter(d => d.stav === 'skladem' && d.mnozstvi > 0);
  else if (stav) seznam = seznam.filter(d => d.stav === stav);
  if (q) seznam = seznam.filter(d => pristroje.bez([d.kod, d.nazev, d.sn].join(' ')).indexOf(q) > -1);
  const celkem = seznam.length;
  /* Where the part was used. Tables keyed by data are Map (4.6.0). Office
     does not get a link to an order of another company (nor to a nonexistent one) — the keys
     pouzitObjednavka and pouzitCislo are left out for such a part. */
  const objednavky = new Map(), pristrojeTxt = new Map();
  const zakazka = id => {
    if (!objednavky.has(id)) { const o = db.objednavka(id); objednavky.set(id, o ? { cislo: o.cislo || '', dodavatel: o.dodavatel || '' } : null); }
    return objednavky.get(id);
  };
  const textPristroje = id => {
    if (!pristrojeTxt.has(id)) { const p = db.pristroj(id); pristrojeTxt.set(id, p ? (p.nazev || '') + ' SN ' + p.sn : ''); }
    return pristrojeTxt.get(id);
  };
  const jePrijem = req.uzivatel.role === 'prijem';
  seznam = seznam.slice(0, 300).map(d => {
    if (technik) return { id: d.id, kod: d.kod, nazev: d.nazev, sn: d.sn, mnozstvi: d.mnozstvi };
    const z = d.pouzitObjednavka ? zakazka(d.pouzitObjednavka) : null;
    const ven = Object.assign({}, d, { pouzitCislo: z ? z.cislo : '', pouzitPristrojText: d.pouzitPristroj ? textPristroje(d.pouzitPristroj) : '' });
    if (jePrijem && d.pouzitObjednavka && !(z && z.dodavatel === req.uzivatel.firma)) { delete ven.pouzitObjednavka; delete ven.pouzitCislo; }
    return ven;
  });
  res.json({ celkem, dily: seznam });
});
app.post('/api/sklad', prihlasen, spravce, (req, res) => {
  const b = req.body || {};
  if (!String(b.nazev || '').trim()) return res.status(400).json({ chyba: 'A part must have a name.' });
  if (b.sn && db.skladDilPodleSn(b.sn)) return res.status(409).json({ chyba: 'A part with this serial number is already in stock.' });
  const d = db.vlozDil({ kod: b.kod, nazev: b.nazev, sn: b.sn, cena: b.cena, mnozstvi: b.sn ? 1 : b.mnozstvi, stav: 'skladem' }, req.uzivatel.email);
  db.zapis(req.uzivatel.email, 'part added to stock', d.nazev + (d.sn ? ' SN ' + d.sn : ''));
  res.json(d);
});
app.put('/api/sklad/:id', prihlasen, spravce, (req, res) => {
  const b = req.body || {};
  const e = db.skladDil(req.params.id);
  if (!e) return res.status(404).json({ chyba: 'The part is not in stock.' });
  /* Concurrency check (4.6.0): the browser sends the quantity it started from.
     If a job or an import changed it in the meantime, the edit would silently
     overwrite the deducted pieces. */
  if (b.puvodniMnozstvi !== undefined && Number(b.puvodniMnozstvi) !== e.mnozstvi)
    return res.status(409).json({ chyba: 'The quantity has changed in the meantime — reload the stock.' });
  if (b.sn && db.normalizujSn(b.sn) !== e.sn && db.skladDilPodleSn(b.sn)) return res.status(409).json({ chyba: 'Another part already has this serial number.' });
  const d = db.ulozDil({ id: e.id, kod: b.kod, nazev: b.nazev, sn: b.sn, cena: b.cena, mnozstvi: b.sn ? (e.stav === 'pouzit' ? 1 : b.mnozstvi) : b.mnozstvi, stav: e.stav }, req.uzivatel.email);
  db.zapis(req.uzivatel.email, 'part in stock edited', d.nazev + (d.sn ? ' SN ' + d.sn : ''));
  res.json(d);
});
/* Return a used part to stock (recorded by mistake). It does not affect the job —
   the discrepancy is visible in the activity log. */
app.post('/api/sklad/:id/vratit', prihlasen, spravce, (req, res) => {
  const e = db.skladDil(req.params.id);
  if (!e) return res.status(404).json({ chyba: 'The part is not in stock.' });
  const d = db.ulozDil({ id: e.id, kod: e.kod, nazev: e.nazev, sn: e.sn, cena: e.cena, mnozstvi: e.sn ? 1 : e.mnozstvi, stav: 'skladem', pouzitObjednavka: '', pouzitPristroj: '', pouzitKdy: '' }, req.uzivatel.email);
  db.zapis(req.uzivatel.email, 'part returned to stock', d.nazev + (d.sn ? ' SN ' + d.sn : '') + (e.pouzitObjednavka ? ' (was used in ' + e.pouzitObjednavka + ')' : ''));
  res.json(d);
});

/* ---------- device registry (since 4.0) ---------- */
/* List with search. Devices are shared across companies (like
   providers), so managers and Office see them. */
function pristrojProSeznam(p, posk, pocty) {
  const pk = posk.get(p.poskytovatelId);
  return Object.assign({}, p, { poskytovatel: pk ? pk.nazev : '', mesto: pk ? pk.mesto : '',
                                pocetZakazek: pocty[p.id] || 0 });
}
app.get('/api/pristroje', prihlasen, neTechnik, (req, res) => {
  const q = pristroje.bez(req.query.q || '');
  const jenPosk = String(req.query.poskytovatel || '');
  const jenBtk = req.query.btk === '1';
  const iVyrazene = req.query.vyrazene === '1';
  const posk = tabulkyPoskytovatelu().podleId;   // Map — id from data (4.6.0)
  const pocty = db.pocetZakazekVsech();
  let seznam = db.vsechnyPristroje().filter(p => iVyrazene || p.aktivni);
  if (jenPosk) seznam = seznam.filter(p => p.poskytovatelId === jenPosk);
  if (jenBtk) seznam = seznam.filter(p => p.btk && p.btk.pristi);
  seznam = seznam.map(p => pristrojProSeznam(p, posk, pocty));
  if (q) seznam = seznam.filter(p => pristroje.bez([p.sn, p.inv, p.nazev, p.vyrobce, p.typ, p.poskytovatel, p.mesto].join(' ')).indexOf(q) > -1);
  /* The inspection calendar and Dashboard need devices sorted by date and
     all of them — up to 4.4 only 200 alphabetically were returned and the most urgent
     (overdue) dates could be missing. */
  if (jenBtk) seznam.sort((a, b) => String(a.btk.pristi).localeCompare(String(b.btk.pristi)));
  const celkem = seznam.length;
  res.json({ celkem, pristroje: seznam.slice(0, jenBtk ? 20000 : 200) });
});
app.get('/api/pristroje/:id', prihlasen, neTechnik, (req, res) => {
  const p = db.pristroj(req.params.id);
  if (!p) return res.status(404).json({ chyba: 'The device is not in the registry.' });
  const posk = tabulkyPoskytovatelu().podleId;
  const pocty = db.pocetZakazekVsech();
  /* History: jobs that concerned the device. Office sees only jobs
     of its company — the same rule as in the order list. */
  const f = filtrObjednavek(req.uzivatel);
  const historie = db.objednavkyPristroje(p.id)
    .filter(o => !f || !f.dodavatel || (o.dodavatel || '') === f.dodavatel)
    .map(o => {
      vypocty.prevedNaV4(o);
      const moje = o.pristroje.find(x => x.pristrojId === p.id) || { prace: vypocty.vychoziPrace() };
      return { id: o.id, cislo: o.cislo, vytvoreno: o.vytvoreno, dokonceno: o.dokonceno || '', dodavatel: o.dodavatel,
               stav: o.stav, technik: o.technik || '', technikId: o.technikId || '', cas: o.cas,
               prace: moje.prace, bezObjednavky: moje.bezObjednavky === true,
               /* a job from before 4.0 — description in the old way */
               popisPrace: (o.popisPrace && vypocty.jeStarsiZaznam(o)) ? o.popisPrace : '',
               nahradniDily: vypocty.jeStarsiZaznam(o) ? (o.nahradniDily || []) : [] };
    });
  res.json(Object.assign(pristrojProSeznam(p, posk, pocty), { historie }));
});
const CHYBA_DVOJI_PRISTROJ = 'A device with this serial number or id already exists.';
app.post('/api/pristroje', prihlasen, neTechnik, (req, res) => {
  const b = Object.assign({}, req.body || {});
  if (typeof b.sn !== 'string' && typeof b.sn !== 'number') return res.status(400).json({ chyba: 'A device must have a serial number.' });
  if (!db.normalizujSn(b.sn)) return res.status(400).json({ chyba: 'A device must have a serial number.' });
  if (b.poskytovatelId && !db.poskytovatel(b.poskytovatelId)) return res.status(400).json({ chyba: 'No such healthcare provider.' });
  /* id from the browser only in a safe form, otherwise the server generates it (4.6.0) */
  b.id = platneId(b.id || '') ? String(b.id) : '';
  if (db.pristrojPodleSn(b.sn) || (b.id && db.pristroj(b.id))) return res.status(409).json({ chyba: CHYBA_DVOJI_PRISTROJ });
  try {
    const p = db.vytvorPristroj(b, req.uzivatel.email);
    res.json(p);
  } catch (e) {
    /* the database error text is not let out (4.6.0) */
    if (e && /^SQLITE_CONSTRAINT/.test(String(e.code || ''))) return res.status(409).json({ chyba: CHYBA_DVOJI_PRISTROJ });
    throw e;
  }
});
app.put('/api/pristroje/:id', prihlasen, neTechnik, (req, res) => {
  const b = Object.assign({}, req.body || {}, { id: req.params.id });
  /* Without a version the edit would overwrite what a colleague or a closed
     job changed in the meantime (inspection, manufacturer…) — the version is mandatory (4.6.0). */
  if (typeof b.verze !== 'number' || !isFinite(b.verze)) {
    const aktualni = db.pristroj(req.params.id);
    if (!aktualni) return res.status(404).json({ chyba: 'The device is not in the registry.' });
    return res.status(409).json({ chyba: 'The device was edited by someone else in the meantime — reload it.', aktualni });
  }
  if (b.poskytovatelId && !db.poskytovatel(b.poskytovatelId)) return res.status(400).json({ chyba: 'No such healthcare provider.' });
  const v = db.ulozPristroj(b, req.uzivatel.email);
  if (!v.ok) return res.status(v.konflikt ? 409 : 400).json(v.konflikt ? { chyba: 'The device was edited by someone else in the meantime — reload it.', aktualni: v.aktualni } : { chyba: v.chyba });
  res.json(v.pristroj);
});
/* Current list of providers — the background refresh fetches it when
   someone has changed it in the meantime (4.5). */
app.get('/api/poskytovatele', prihlasen, neTechnik, (req, res) => res.json({
  poskytovatele: db.vsichniPoskytovatele(), pocetPristroju: db.pocetPristrojuPoskytovatelu(),
  poskytovateleZmena: db.nastaveniVse().poskytovateleZmena || ''
}));
/* Counts of active devices at providers — the Providers card fetches them
   separately so that it need not wait for a refresh after creating an order. */
app.get('/api/poskytovatele/pocty-pristroju', prihlasen, neTechnik, (req, res) => res.json(db.pocetPristrojuPoskytovatelu()));
/* Devices of one provider. A technician may too, but only when they have an unfinished
   job at that provider (adds a device on site). */
app.get('/api/poskytovatele/:id/pristroje', prihlasen, (req, res) => {
  const id = req.params.id;
  if (req.uzivatel.role === 'technik') {
    const ma = db.vsechnyObjednavky(filtrObjednavek(req.uzivatel))
      .some(o => (o.poskytovatelId || '') === id && o.stav !== 'dokoncena');
    if (!ma) return res.status(403).json({ chyba: 'You have no job in progress at this healthcare provider.' });
  }
  res.json(db.pristrojePoskytovatele(id).filter(p => p.aktivni));
});

/* ---------- candidates from the inbox ---------- */
app.get('/api/kandidati', prihlasen, neTechnik, (req, res) =>
  res.json(db.cekajiciKandidati(req.uzivatel.role === 'prijem' ? (req.uzivatel.firma || '\u0000') : null)));

app.post('/api/kandidati/:id/vyridit', prihlasen, neTechnik, (req, res) => {
  if (req.uzivatel.role === 'prijem') {
    const k = db.kandidat(req.params.id);
    let d = {}; try { d = JSON.parse(k ? k.data : '{}'); } catch (e) {}
    if (k && d.dodavatel && d.dodavatel !== req.uzivatel.firma)
      return res.status(403).json({ chyba: 'This order belongs to another company.' });
  }
  const stav = req.body && req.body.stav === 'zalozeno' ? 'zalozeno' : 'zahozeno';
  db.vyridKandidata(req.params.id, stav, req.uzivatel.email);
  db.zapis(req.uzivatel.email, 'candidate ' + stav, req.params.id);
  res.json({ ok: true });
});

/* Response with a recognised order. We also set aside the original file and text
   as a “source document” — after the order is created it is attached to it and
   can be looked at any time. Only its number is sent to the browser. */
function odpovezSPodkladem(res, o, podklad) {
  const plny = o.plnyText || '';
  delete o.plnyText;
  try {
    o.podklad = db.pridejPodklad({
      nazev: podklad.nazev || '', typ: podklad.typ || '',
      odesilatel: podklad.odesilatel || '', predmet: podklad.predmet || '',
      text: plny || podklad.text || '', obsah: podklad.obsah || null
    });
  } catch (e) { console.error('[source document]', e && e.message); }
  return res.json(o);
}

/* manual upload of a file from the computer — when the order did not arrive by e-mail */
app.post('/api/nacist-soubor', prihlasen, neTechnik, telo45MB, async (req, res) => {
  const { nazev, obsahBase64, text } = req.body || {};
  try {
    if (!obsahBase64 && !text) return res.status(400).json({ chyba: 'nothing to load' });
    const buffer = obsahBase64 ? DEMO.zBase64(obsahBase64) : null;
    const v = await cteni.nactiSoubor({ nazev: String(nazev || 'file'), buffer, text: buffer ? null : String(text) });
    odpovezSPodkladem(res, v.objednavka, v.podklad);
  } catch (e) {
    if (e && e.kod === 'CAS') return res.status(422).json({ chyba: 'The file could not be read within the time limit — it is too complex or damaged.' });
    res.status(400).json({ chyba: String((e && e.message) || e) });
  }
});

/* ---------- order source document (original file / text) ---------- */
/* List of source documents of one order. Whoever may see the order itself
   sees it — so a technician for their jobs too. */
app.get('/api/objednavky/:id/podklady', prihlasen, (req, res) => {
  const o = db.objednavka(req.params.id);
  if (!o) return res.status(404).json({ chyba: 'order does not exist' });
  if (!smiVidetObjednavku(req.uzivatel, o))
    return res.status(403).json({ chyba: 'You cannot view this order.' });
  res.json(db.podkladyObjednavky(o.id));
});

function smiVidetObjednavku(u, o) {
  if (vidiVse(u)) return true;
  if (u.role === 'prijem') return (o.dodavatel || '') === u.firma;
  return jeMoje(u, o);
}

/* May this person see this source document? */
function smiPodklad(u, p) {
  if (!p) return false;
  if (p.objednavka) {
    const o = db.objednavka(p.objednavka);
    return o ? smiVidetObjednavku(u, o) : vidiVse(u);
  }
  if (u.role === 'technik') return false;   // a technician cannot see in-progress ones
  /* The source document of a waiting candidate may be opened by Office only if
     it would also see the candidate itself — that is for its own company, or when
     the company could not be recognised. The same rule as for the list. */
  if (u.role === 'prijem' && p.kandidat) {
    const k = db.kandidat(p.kandidat);
    let d = {}; try { d = JSON.parse(k ? k.data : '{}'); } catch (e) {}
    return !d.dodavatel || d.dodavatel === u.firma;
  }
  /* a source document not yet attached to anything — handled by whoever uploaded it */
  return true;
}

app.get('/api/podklad/:id', prihlasen, (req, res) => {
  const p = db.podklad(req.params.id);
  if (!p) return res.status(404).json({ chyba: 'source document does not exist' });
  if (!smiPodklad(req.uzivatel, p)) return res.status(403).json({ chyba: 'no permission' });
  res.json(p);
});

/* Download of the original file. It is always sent as a download, never for display
   in a browser window — the file came from a stranger and opening it directly
   in the app page would be an unnecessary risk. */
app.get('/api/podklad/:id/soubor', prihlasen, (req, res) => {
  const p = db.podkladSeSouborem(req.params.id);
  if (!p) return res.status(404).json({ chyba: 'source document does not exist' });
  if (!smiPodklad(req.uzivatel, p)) return res.status(403).json({ chyba: 'no permission' });
  if (!p.obsah) return res.status(404).json({ chyba: 'no file is stored for this source document' });
  const jmeno = String(p.nazev || 'source-document').replace(/[^\w.\- ()]/g, '_').slice(0, 100) || 'source-document';
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', 'attachment; filename="' + jmeno + '"');
  res.setHeader('Content-Length', p.obsah.length);
  res.send(p.obsah);
});

/* ---------- manual e-mail from the order detail ----------
   The message is written by a person, but leaves from the company mailbox — i.e. from the address
   set for outgoing mail, not a personal one. Who sent it is visible
   in the sender name, in the signature under the text and in the activity log. */

/* There can be more addresses, separated by a comma or semicolon. */
function adresyPlatne(s) {
  const c = String(s).split(/[,;]/).map(x => x.trim()).filter(Boolean);
  return c.length > 0 && c.length <= 10
      && c.every(a => /^[^\s@,;]+@[^\s@,;.]+\.[^\s@,;]+$/.test(a));
}

/* The company mailbox must not become a spammer. More than this per hour
   nobody really needs for one order. */
const odeslaneZpravy = new Map();
function prilisMnohoZprav(email) {
  const ted = Date.now();
  const casy = (odeslaneZpravy.get(email) || []).filter(k => ted - k < 3600000);
  if (casy.length >= 40) { odeslaneZpravy.set(email, casy); return true; }
  casy.push(ted);
  odeslaneZpravy.set(email, casy);
  return false;
}

app.post('/api/objednavky/:id/email', prihlasen, async (req, res) => {
  const o = db.objednavka(req.params.id);
  if (!o) return res.status(404).json({ chyba: 'order does not exist' });
  if (!smiVidetObjednavku(req.uzivatel, o))
    return res.status(403).json({ chyba: 'You cannot view this order.' });

  const z = req.body || {};
  const komu = String(z.komu || '').trim();
  const predmet = String(z.predmet || '').trim().slice(0, 200);
  const text = String(z.text || '').slice(0, 20000);

  if (!adresyPlatne(komu))
    return res.status(400).json({ chyba: 'The recipient address does not look like an e-mail.' });
  if (!predmet) return res.status(400).json({ chyba: 'The message must have a subject.' });
  if (!text.trim()) return res.status(400).json({ chyba: 'The message is empty.' });
  if (prilisMnohoZprav(req.uzivatel.email))
    return res.status(429).json({ chyba: 'Too many messages were sent from your account in the last hour. Try again later.' });

  const v = await odesilani.posliRucne({
    komu: komu, predmet: predmet, text: text, uzivatel: req.uzivatel
  });
  db.zapis(req.uzivatel.email,
    v.ok ? 'e-mail sent' : 'e-mail could not be sent',
    (o.cislo || o.id) + ' → ' + komu + (v.ok ? '' : ': ' + v.popis));
  res.json(v);
});


/* ---------- inbox ----------
   In the demo nothing is downloaded or sent (see 25-nahrady.js). The mailbox
   settings can be edited as in the real application, but the mailbox password
   is not stored — only the fact that one was entered is remembered. */
app.post('/api/posta/stahnout', prihlasen, neTechnik, async (req, res) => {
  /* {znovu:true} = go through even messages the server has already seen and found nothing in */
  const v = await posta.stahni({ znovu: !!(req.body && req.body.znovu) });
  res.json(v);
});

app.get('/api/posta/nastaveni', prihlasen, spravce, konzole, (req, res) => {
  const n = posta.nastaveniPosty();
  const o = db.nastaveniVse().posta || {};
  res.json(Object.assign({}, n, {
    pass: n.pass ? '••••••••' : '',   // the password never leaves the server
    /* outgoing mail (sending notifications) */
    odesilatZapnuto: o.odesilatZapnuto === true,
    smtpHost: o.smtpHost || '',
    smtpPort: Number(o.smtpPort || 465),
    smtpOd: o.smtpOd || '',
    /* what we would use if the manager had not filled in the outgoing mail server */
    smtpNavrh: odesilani.odvodSmtp(n.host),
    odesilaniPripraveno: odesilani.pripraveno().ok,
    odesilaniProc: odesilani.pripraveno().proc || ''
  }));
});

/* Inbox settings fields that may come from the screen. */
const POLE_POSTY = {
  zapnuto: 'ano/ne', host: 'text', port: 'cislo', secure: 'ano/ne', user: 'text', slozka: 'text',
  intervalMin: 'cislo', dnuZpet: 'cislo', jenOd: 'text', overitCertifikat: 'ano/ne',
  odesilatZapnuto: 'ano/ne', smtpHost: 'text', smtpPort: 'cislo', smtpOd: 'text'
};
app.post('/api/posta/nastaveni', prihlasen, spravce, konzole, (req, res) => {
  const stare = db.nastaveniVse().posta || {};
  const b = (req.body && typeof req.body === 'object') ? req.body : {};
  const n = Object.assign({}, stare);
  Object.keys(POLE_POSTY).forEach(k => {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return;
    const druh = POLE_POSTY[k], v = b[k];
    if (druh === 'ano/ne') n[k] = v === true;
    else if (druh === 'cislo') { const c = Number(v); if (Number.isInteger(c) && c >= 0 && c <= 65535) n[k] = c; }
    else n[k] = text(v, 300);
  });
  /* the entered password is discarded in the demo — only a mark that it is filled in is stored */
  const noveHeslo = typeof b.pass === 'string' && b.pass !== '' && b.pass !== '••••••••';
  n.pass = (noveHeslo || stare.pass) ? 'demo' : '';
  db.ulozNastaveni('posta', n);
  db.zapis(req.uzivatel.email, 'inbox settings changed', n.host + ' / ' + n.user);
  res.json({ ok: true });
});

/* Test message — the manager verifies at once that sending works. */
app.post('/api/posta/zkouska-odeslani', prihlasen, spravce, konzole, async (req, res) => {
  const vrchni = String((db.nastaveniVse().aplikace || {}).emailServis || '').trim();
  const komu = String((req.body || {}).komu || '').trim() || vrchni || req.uzivatel.email;
  const v = await odesilani.zkouska(komu);
  /* If the test message went to the fallback address, it must be visible —
     otherwise it would seem everything is fine, and notifications would still
     go nowhere because the service lead’s address is not stored. */
  if (v.ok && !vrchni)
    v.popis += ' WARNING: the service lead’s address is not stored, the message went to your own address. '
      + 'Fill it in under Settings → E-mail notifications and save with the button in that card — '
      + 'otherwise notifications about new orders will not go anywhere.';
  db.zapis(req.uzivatel.email, 'test e-mail', komu + ' — ' + (v.ok ? 'sent' : v.popis));
  res.json(v);
});


/* Sending status for the Settings screen — also visible to Office,
   because it also sets the service lead’s address. */
/* Manual sending of the inspection overview (test from Settings) — regardless of the day. */
app.post('/api/upozorneni/btk-ted', prihlasen, spravce, konzole, async (req, res, dal) => {
  try { res.json(await zkontrolujBtkUpozorneni(true) || { pocet: 0, proc: '' }); }
  catch (e) { dal(e); }
});
app.get('/api/upozorneni/stav', prihlasen, neTechnik, konzole, (req, res) =>
  res.json(odesilani.stavOdesilani()));

/* ---------- users ---------- */
app.get('/api/uzivatele', prihlasen, spravce, konzole, (req, res) => res.json(db.vsichniUzivatele()));

/* Account data check (4.6.0): previously an e-mail of spaces, a name of
   1 MB or a password sent as an array passed (it ended in a 500 error). Returns the error
   text, or null. */
const MAX_JMENO = 200;
function chybaJmena(jmeno) {
  if (jmeno === undefined || jmeno === null) return null;
  if (typeof jmeno !== 'string') return 'name must be text';
  if (jmeno.trim().length > MAX_JMENO) return 'name can have at most ' + MAX_JMENO + ' characters';
  return null;
}
function chybaHesla(heslo) {
  if (typeof heslo !== 'string' || heslo.length < 8) return 'password must have at least 8 characters';
  return null;
}
/* Admin (4.11.0): nobody assigns or removes the role from the web, only a command on the
   server. Nobody except the admin themselves may touch the admin account. */
const TEXT_ADMIN_JEN_SERVER = 'The Admin role can be assigned or removed only on the server (nastroje.js admin).';
const TEXT_UCET_ADMINA = 'An admin account may be changed only by the admin themselves.';
const ciziAdmin = (req, u) => u.role === 'admin' && u.id !== req.uzivatel.id;
app.post('/api/uzivatele', prihlasen, spravce, konzole, (req, res) => {
  const { jmeno, heslo, role, firma, technik } = req.body || {};
  const email = typeof (req.body || {}).email === 'string' ? req.body.email.trim() : '';
  if (!email || email.indexOf('@') < 1 || email.length > 254 || /\s/.test(email))
    return res.status(400).json({ chyba: 'enter a valid e-mail' });
  const ch = chybaHesla(heslo) || chybaJmena(jmeno)
          || (technik !== undefined && technik !== null && (typeof technik !== 'string' || technik.length > MAX_JMENO) ? 'invalid technician name' : null);
  if (ch) return res.status(400).json({ chyba: ch });
  const existuje = db.ucetPodleEmailu(email);
  if (existuje && existuje.aktivni) return res.status(400).json({ chyba: 'such a user already exists' });
  if (existuje) return res.status(409).json({ chyba: 'An account with this e-mail already exists and is blocked — unblock it.' });
  if (role === 'admin') return res.status(400).json({ chyba: TEXT_ADMIN_JEN_SERVER });
  if (db.platnaRole(role) === 'technik' && !String(jmeno || '').trim())
    return res.status(400).json({ chyba: 'enter a name for the technician — jobs are assigned under it' });
  const id = db.vytvorUzivatele({ email, jmeno: jmeno == null ? '' : jmeno.trim(), heslo, role, firma, technik });
  db.zapis(req.uzivatel.email, 'user created', email + ' (' + db.platnaRole(role) + ')');
  res.json({ id });
});

/* change of role, company, assigned technician or blocking of the account */
app.put('/api/uzivatele/:id', prihlasen, spravce, konzole, (req, res) => {
  const u = db.uzivatelPodleId(req.params.id);
  if (!u) return res.status(404).json({ chyba: 'user does not exist' });
  const b = req.body || {};
  const { jmeno, firma, technik } = b;
  /* Converted to a boolean BEFORE the last manager is checked
     (4.6.0) — {"aktivni":0} used to bypass the check and block the account. */
  const aktivni = b.aktivni === undefined ? undefined : !!b.aktivni;
  if (ciziAdmin(req, u)) return res.status(403).json({ chyba: TEXT_UCET_ADMINA });
  /* nobody sends the admin role here, except an admin for themselves, unchanged */
  if (b.role !== undefined && (b.role === 'admin') !== (u.role === 'admin'))
    return res.status(400).json({ chyba: TEXT_ADMIN_JEN_SERVER });
  const role = (b.role === undefined || u.role === 'admin') ? undefined : db.platnaRole(b.role);
  const novaRole = role === undefined ? u.role : role;
  const chJ = chybaJmena(jmeno)
           || (technik !== undefined && technik !== null && (typeof technik !== 'string' || technik.length > MAX_JMENO) ? 'invalid technician name' : null);
  if (chJ) return res.status(400).json({ chyba: chJ });

  if (novaRole === 'technik' && !String((jmeno === undefined ? u.jmeno : jmeno) || '').trim())
    return res.status(400).json({ chyba: 'enter a name for the technician — jobs are assigned under it' });

  /* the last manager must remain — otherwise nobody could get into the settings */
  const rusimSpravce = jeSpravce(u) && (!jeSpravce({ role: novaRole }) || aktivni === false);
  if (rusimSpravce && db.pocetSpravcu() <= 1)
    return res.status(400).json({ chyba: 'This is the last manager — create another one first.' });
  if (u.id === req.uzivatel.id && (novaRole !== u.role || aktivni === false))
    return res.status(400).json({ chyba: 'You cannot remove your own rights.' });

  db.upravUzivatele(u.id, { jmeno, role, firma, technik, aktivni });
  db.zapis(req.uzivatel.email, 'account changed', u.email + ' → ' + novaRole);
  res.json({ ok: true });
});

/* setting a new password by a manager (e.g. when the user forgot it) */
app.post('/api/uzivatele/:id/heslo', prihlasen, spravce, konzole, (req, res) => {
  const u = db.uzivatelPodleId(req.params.id);
  if (!u) return res.status(404).json({ chyba: 'user does not exist' });
  if (ciziAdmin(req, u)) return res.status(403).json({ chyba: TEXT_UCET_ADMINA });
  const heslo = (req.body || {}).heslo;
  if (chybaHesla(heslo)) return res.status(400).json({ chyba: chybaHesla(heslo) });
  db.nastavHeslo(u.id, heslo);
  db.zapis(req.uzivatel.email, 'password set for user', u.email);
  res.json({ ok: true });
});


/* Changing one’s own password — any signed-in user may, whatever the role.
   Simplified: the real server also throttles guessing of the current password here. */
app.post('/api/heslo', prihlasen, async (req, res) => {
  const { stare, nove } = req.body || {};
  /* 400, not 401 — on 401 the browser opens the “Sign-in expired” window */
  if (!await bcrypt.compare(String(stare == null ? '' : stare), req.uzivatel.heslo)) {
    db.zapis(req.uzivatel.email, 'failed password change', '');
    return res.status(400).json({ chyba: 'The current password is incorrect.', kod: 'spatne_heslo' });
  }
  if (typeof nove !== 'string' || nove.length < 8)
    return res.status(400).json({ chyba: 'The new password must have at least 8 characters.' });
  if (nove === String(stare))
    return res.status(400).json({ chyba: 'The new password must differ from the current one.' });
  const k = db.stavKonzole(req.cookies.relace);
  db.zmenVlastniHeslo(req.uzivatel.id, nove, req.cookies.relace);   // locks the console too
  db.zapis(req.uzivatel.email, 'password changed', '');
  if (k && !k.vyprsela) db.zapis(req.uzivatel.email, 'left console (password change)', '');
  res.json({ ok: true });
});

/* ---------- Manager console ----------
   Entry by re-entering the password of the signed-in account. Simplified: the real
   server signs the window out after five wrong passwords and locks the console for a while. */
app.post('/api/konzole/vstup', prihlasen, neTechnik, async (req, res) => {
  const u = req.uzivatel;
  const b = req.body || {};
  if (!await bcrypt.compare(String(b.heslo == null ? '' : b.heslo), u.heslo)) {
    db.zapis(u.email, 'failed console entry', '');
    return res.status(403).json({ chyba: 'Incorrect password.', kod: 'spatne_heslo' });
  }
  const konec = db.otevriKonzoli(req.cookies.relace);
  db.zapis(u.email, 'console entry', '');
  res.setHeader('X-Konzole-Do', konec);
  res.json({ ok: true, do: konec });
});
/* Leaving the console — also called by navigator.sendBeacon when the tab is closed. */
app.post('/api/konzole/odchod', prihlasen, (req, res) => {
  const k = db.zavriKonzoli(req.cookies.relace);
  if (k) db.zapis(req.uzivatel.email, k.vyprsela ? 'console expired' : 'left console', '');
  res.json({ ok: true });
});
/* The user works in the console (types into a form) — extends the inactivity timeout. */
app.post('/api/konzole/ping', prihlasen, neTechnik, konzole, (req, res) =>
  res.json({ ok: true, do: res.getHeader('X-Konzole-Do') || '' }));
/* Rates, notifications and supplier headers — only changed items (like 4.5). */
app.post('/api/konzole/nastaveni', prihlasen, neTechnik, konzole, (req, res) => {
  const zmena = (req.body || {}).nastaveni;
  if (!zmena || typeof zmena !== 'object' || Array.isArray(zmena))
    return res.status(400).json({ chyba: 'Changes to settings are missing.' });
  db.ulozNastaveni('aplikace', ocistiNastaveni(zmena, db.nastaveniVse().aplikace || {}));
  db.zapis(req.uzivatel.email, 'settings changed',
    Object.keys(zmena).filter(k => /^[A-Za-z]{1,40}$/.test(k)).slice(0, 20).join(', '));
  res.json({ ok: true, nastaveni: db.nastaveniVse().aplikace || {} });
});

/* ---------- activity log ---------- */
app.get('/api/zaznamy', prihlasen, spravce, konzole, (req, res) => res.json(db.posledniZaznamy(300)));

/* ---------- backup ---------- */
app.get('/api/zaloha', prihlasen, spravce, konzole, (req, res) => {
  const n = db.nastaveniVse();
  res.setHeader('Content-Disposition',
    'attachment; filename="backup-' + new Date().toISOString().slice(0, 10) + '.json"');
  res.json({
    vytvoreno: db.ted(),
    objednavky: db.vsechnyObjednavky(),
    poskytovatele: db.vsichniPoskytovatele(),
    pristroje: db.vsechnyPristroje(),
    sklad: db.skladVse(),
    nastaveni: n.aplikace || {},
    seq: n.seq || {}
  });
});

/* ---------- health check ---------- */
app.get('/api/zdravi', (req, res) => res.json({ stav: 'bezi' }));

function demoNocniZaloha() {
  const d = new Date(); if (d.getHours() < 2) d.setDate(d.getDate() - 1);
  d.setHours(2, 0, 0, 0);
  return { kdy: d.toISOString(), velikostMb: 0.4 };
}
app.get('/api/zdravi-podrobne', prihlasen, spravce, konzole, (req, res) => {
  const n = db.nastaveniVse();
  res.json({
    stav: 'bezi',
    verze: VERZE,
    objednavek: db.pocetObjednavek(),
    cekaZPosty: db.cekajiciKandidati().length,
    postaPosledni: n.postaPosledni ? { kdy: n.postaPosledni.kdy, ok: !!n.postaPosledni.ok } : null,
    /* demo: there is no nightly backup job — the console shows one as if it had run at 02:00 last night */
    zalohaPosledni: n.zalohaPosledni === undefined ? demoNocniZaloha() : n.zalohaPosledni,
    behZa: Math.round((Date.now() - SPUSTENO) / 1000) + ' s'
  });
});

/* An unknown API address must return an understandable error. */
app.use('/api', (req, res) => res.status(404).json({ chyba: 'No such API address exists.' }));

/* Unhandled error: only a generic message goes out. */
app.use((err, req, res, dal) => {
  console.error('[error]', req.method, req.path, err && err.stack ? err.stack : err);
  res.status(500).json({ chyba: 'Something went wrong on the server. Please try again.' });
});

/* ---------- weekly inspection overview ---------- */
let btkPosledniNeuspech = 0;
const BTK_ODKLAD_PO_NEUSPECHU_MS = 6 * 3600 * 1000;
async function zkontrolujBtkUpozorneni(vynutit) {
  try {
    const n = db.nastaveniVse();
    const vyhled = Number((n.aplikace || {}).btkVyhledDnu) || 0;
    if (vyhled <= 0) return { pocet: 0, proc: 'inspection outlook is 0 — sending is switched off' };
    const ted = new Date();
    const dnes = pristroje.mistniDen(ted);
    if (!vynutit && !pristroje.btkPrehledNaRade(dnes, n.btkPosledniUpozorneni)) return;
    if (!vynutit && Date.now() - btkPosledniNeuspech < BTK_ODKLAD_PO_NEUSPECHU_MS) return;
    const dohnano = !vynutit && ted.getDay() !== 1;
    const hranice = new Date(ted.getTime() + vyhled * 86400000 - ted.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const posk = tabulkyPoskytovatelu().podleId;   // Map — id z dat (4.6.0)
    const seznam = db.vsechnyPristroje()
      .filter(p => p.aktivni && p.btk && p.btk.pristi && p.btk.pristi <= hranice)
      .map(p => Object.assign({}, p, { poskytovatel: (posk.get(p.poskytovatelId) || {}).nazev || '', mesto: (posk.get(p.poskytovatelId) || {}).mesto || '' }))
      .sort((a, b) => a.btk.pristi.localeCompare(b.btk.pristi));
    const v = await odesilani.oznamBliziciSeBtk(seznam, vyhled, dnes, { dohnano });
    if (!v || v.ok !== true) {
      btkPosledniNeuspech = Date.now();
      return { pocet: seznam.length, proc: (v && v.proc) || 'the overview could not be sent' };
    }
    btkPosledniNeuspech = 0;
    db.ulozNastaveni('btkPosledniUpozorneni', dnes);
    if (dohnano) console.log('[inspection] weekly overview caught up — the server was not running on Monday');
    return { pocet: seznam.length, proc: '' };
  } catch (e) { console.error('[inspection] weekly overview failed:', e && e.message); return { pocet: 0, proc: e && e.message }; }
}

/* ---------- start ----------
   Cleanup and the weekly inspection overview, which the real server does at start
   and then every hour. The demo runs them when the page loads. */
function poStartu() {
  db.uklidRelace();
  db.uklidPodklady();
  return zkontrolujBtkUpozorneni();
}

module.exports = { app, poStartu, zkontrolujBtkUpozorneni, VERZE };
});
