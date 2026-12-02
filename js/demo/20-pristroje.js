/* Demo — module taken over from the server unchanged (only a wrapper for the browser). */
DEMO.modul('./pristroje.js', function (require, module) {
'use strict';
/* ============================================================
   Registry of devices at customers (since 4.0).

   - zaregistrujPristroje(o, kdo): before an order is saved, creates or
     looks up the devices by serial number and fills in their pristrojId.
   - pripravDokonceni(o): for a job that is being closed, calculates the
     next safety inspection date (it is also written into the order so that it is in the report).
   - zapisDoEvidence(o, kdo): after a completed job is saved, writes the
     safety inspection, software version and operating hours into the registry.
   - sparujVse(): one-off migration of older orders (run at the 4.0 start
     and by the command “node nastroje.js sparovat”).
   ============================================================ */
const db = require('./db.js');
const vypocty = require('./public/js/05-vypocty.js');

/* The same normalisation as bez() in the browser — no diacritics, lower case. */
const bez = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/* Provider by exact name match (after normalisation). Nothing more — the parser
   returns hospital names in many forms and a looser match would assign
   orders to the wrong place. */
function poskytovatelPodleJmena(nazev, seznam) {
  const q = bez(nazev);
  if (!q) return null;
  return (seznam || db.vsichniPoskytovatele()).find(p => bez(p.nazev) === q) || null;
}

/* Fills in poskytovatelId on the order when it is missing and the name matches exactly. */
function doplnPoskytovatele(o, seznam) {
  if (o.poskytovatelId) {
    /* a link to a provider that no longer exists is cleared */
    if (!db.poskytovatel(o.poskytovatelId)) o.poskytovatelId = '';
    else return o;
  }
  const p = poskytovatelPodleJmena(o.objednatel && o.objednatel.nazev, seznam);
  if (p) o.poskytovatelId = p.id;
  return o;
}

/* For every device of the order that has a serial number: find or create it
   in the registry. A device belonging to another provider is NOT linked — the order
   keeps a warning (p.kolize) that the office resolves with a button.
   “stara” is the stored form of the order — a conflict the activity log already knows about
   is not written again on the next save.
   Returns the order with pristrojId filled in. */
function zaregistrujPristroje(o, kdo, stara) {
  o = vypocty.prevedNaV4(o);
  if (!o.poskytovatelId) {
    /* A job without a link to a provider (4.6.0): the links to devices
       in the registry are cleared. They used to survive a cleared link (the office changed
       the customer) and the safety inspection was then written to the device of the original hospital.
       The inspection is written only by the rule “the only active device with this S/N”
       (zapisDoEvidence) — and never to a device of the provider whose
       link was cleared (vazbaZrusena is kept by the server, not taken from the client). */
    if (stara && stara.poskytovatelId) o.vazbaZrusena = String(stara.poskytovatelId);
    o.pristroje.forEach(p => { p.pristrojId = ''; delete p.kolize; });
    return o;
  }
  delete o.vazbaZrusena;
  const znameKolize = new Set(((stara && stara.pristroje) || [])
    .filter(p => p && p.kolize).map(p => db.normalizujSn(p.sn) + '|' + p.kolize.pristrojId));
  /* Writes a conflict warning into the order's device (the registry device
     belongs to another provider) and into the activity log whatever the log does not know yet. */
  function hlasKolizi(p, e, snKolize) {
    const cizi = db.poskytovatel(e.poskytovatelId);
    p.pristrojId = '';
    p.kolize = { pristrojId: e.id, poskytovatelId: e.poskytovatelId, poskytovatel: (cizi && cizi.nazev) || '(unknown provider)' };
    if (!znameKolize.has(snKolize + '|' + e.id))
      db.zapis(kdo, 'serial number conflict',
        'order ' + (o.cislo || o.id) + ': S/N ' + snKolize + ' is in the registry under ' + p.kolize.poskytovatel);
  }
  o.pristroje.forEach(p => {
    const sn = db.normalizujSn(p.sn);
    if (p.pristrojId) {
      const e = db.pristroj(p.pristrojId);
      if (!e) p.pristrojId = '';                 // the device has disappeared from the registry in the meantime
      /* The office corrected the serial number in the order (4.5) — the link to the device
         with the old number is no longer valid, the device is looked up (or created) by the new one.
         A device created on a conflict has an S/N with the suffix “#2” in the registry. */
      else if (sn && e.sn !== sn && e.sn.indexOf(sn + '#') !== 0) p.pristrojId = '';
      /* The office changed the provider in the order, but the device in the registry belongs
         to the original one — it must not be silently written under another provider nor
         have an inspection written to it. It is handled like the same S/N at another provider:
         a warning in the order (p.kolize) that the office resolves with a button. */
      else if (e.poskytovatelId !== o.poskytovatelId) {
        hlasKolizi(p, e, sn || e.sn);
        return;
      }
      else { delete p.kolize; return; }
    }
    if (!sn) { delete p.kolize; return; }        // a device without a serial number is not registered
    const e = db.pristrojPodleSn(sn);
    if (!e) {
      const novy = db.vytvorPristroj({ poskytovatelId: o.poskytovatelId, sn: sn, inv: p.inv, nazev: p.nazev, vyrobce: p.vyrobce }, kdo);
      p.pristrojId = novy.id;
      delete p.kolize;
      return;
    }
    if (e.poskytovatelId === o.poskytovatelId) {
      p.pristrojId = e.id;
      delete p.kolize;
      /* empty fields in the registry are filled in from the order */
      const zmeny = {};
      if (!e.inv && p.inv) zmeny.inv = p.inv;
      if (!e.nazev && p.nazev) zmeny.nazev = p.nazev;
      if (!e.vyrobce && p.vyrobce) zmeny.vyrobce = p.vyrobce;
      if (Object.keys(zmeny).length) db.ulozPristroj(Object.assign({}, e, zmeny), kdo);
      return;
    }
    /* conflict: the same S/N at another provider */
    hlasKolizi(p, e, sn);
  });
  return o;
}

/* Resolving a conflict: “presunout” = the device belongs here (the provider
   in the registry is changed), “novy” = create as another device with the suffix #2. */
function vyresKolizi(o, index, akce, kdo) {
  const p = o.pristroje[index];
  if (!p || !p.kolize) return { chyba: 'This device has no conflict.' };
  const e = db.pristroj(p.kolize.pristrojId);
  if (akce === 'presunout') {
    if (!e) return { chyba: 'The device has disappeared from the registry in the meantime.' };
    const v = db.ulozPristroj(Object.assign({}, e, { poskytovatelId: o.poskytovatelId, poznamka: (e.poznamka ? e.poznamka + '\n' : '') + 'Moved from: ' + p.kolize.poskytovatel + ' (' + new Date().toISOString().slice(0, 10) + ')' }), kdo);
    if (!v.ok) return { chyba: v.chyba || 'The move failed.' };
    p.pristrojId = e.id;
    delete p.kolize;
    db.zapis(kdo, 'device moved', e.sn + ' → provider ' + o.poskytovatelId);
    return { ok: true };
  }
  if (akce === 'novy') {
    const zaklad = db.normalizujSn(p.sn) || (e && e.sn) || '';
    let sn = zaklad, n = 2;
    while (db.pristrojPodleSn(sn)) { sn = zaklad + '#' + n; n++; }
    const novy = db.vytvorPristroj({ poskytovatelId: o.poskytovatelId, sn: sn, inv: p.inv, nazev: p.nazev, vyrobce: p.vyrobce,
      poznamka: 'Created as a new device: another device at ' + p.kolize.poskytovatel + ' already has the same serial number ' + zaklad + '.' }, kdo);
    p.pristrojId = novy.id;
    delete p.kolize;
    return { ok: true };
  }
  return { chyba: 'Unknown action.' };
}

/* The day in the server's local time (in Docker TZ=Europe/Prague). toISOString is
   UTC — between midnight and 2 a.m. it would return yesterday. */
function mistniDen(d) {
  const x = d ? new Date(d) : new Date();
  if (isNaN(x)) return '';
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
}
/* The Monday of the week the day belongs to (YYYY-MM-DD → YYYY-MM-DD). */
function pondeliTydne(den) {
  const [r, m, d] = String(den || '').slice(0, 10).split('-').map(Number);
  const x = new Date(Date.UTC(r, m - 1, d));
  x.setUTCDate(x.getUTCDate() - (x.getUTCDay() + 6) % 7);   // Mon = 0 … Sun = 6
  return x.toISOString().slice(0, 10);
}
/* Is the weekly safety inspection list due? It is sent once a week, on Monday.
   When the server was not running on Monday (outage, restart, PC switched off over the weekend
   and Monday), it catches up on the nearest day it runs (4.5.1). It used to be that the list
   for the whole week simply was not sent. */
function btkPrehledNaRade(dnes, posledni) {
  return !posledni || String(posledni).slice(0, 10) < pondeliTydne(dnes);
}

/* The date the inspection is calculated from: the service end day, otherwise the completion day, otherwise today. */
function datumNavstevy(o) {
  const u = o.cas && o.cas.ukonceni;
  if (u && /^\d{4}-\d{2}-\d{2}/.test(u)) return u.slice(0, 10);
  return (o.dokonceno && mistniDen(o.dokonceno)) || mistniDen();
}

/* Before a job being closed is saved: the next inspection date into the order (into the report). */
function pripravDokonceni(o) {
  if (!o || o.stav !== 'dokoncena') return o;
  const datum = datumNavstevy(o);
  (o.pristroje || []).forEach(p => {
    const b = p.prace && p.prace.btk;
    if (!b) return;
    b.pristi = b.provedena ? vypocty.pristiBtk(datum, b.intervalMesicu) : '';
  });
  return o;
}

/* After a completed job is saved: write to the registry. Only data
   from a visit that is as old as or newer than what the registry already has
   is written (4.5). It used to be enough to correct the price of last year's job and the device
   got last year's inspection date back. Closing the same visit again repeats the write. */
function zapisDoEvidence(o, kdo) {
  if (!o || o.stav !== 'dokoncena') return;
  const datum = datumNavstevy(o);
  const neniStarsi = kdy => !kdy || datum >= String(kdy).slice(0, 10);
  /* A job without a link to a provider (the name could not be matched) has no
     devices registered, and the inspection would not be written to the registry — the device would
     stay “EXPIRED” in the overview. The device is therefore looked up by serial
     number, but only when unambiguous: the registry has exactly one ACTIVE
     device with this S/N (including copies created on a conflict, S/N#2…). No new
     device is created here. A device of the provider whose link
     was cleared (o.vazbaZrusena) is left unchanged (4.6.0). */
  const bezVazby = !o.poskytovatelId;
  let aktivni = null;
  const jednoznacny = p => {
    const sn = db.normalizujSn(p.sn);
    if (!sn) return null;
    if (!aktivni) aktivni = db.vsechnyPristroje().filter(x => x.aktivni);
    const shoda = aktivni.filter(x => x.sn === sn || String(x.sn).indexOf(sn + '#') === 0);
    if (shoda.length !== 1) return null;
    return (o.vazbaZrusena && shoda[0].poskytovatelId === o.vazbaZrusena) ? null : shoda[0];
  };
  (o.pristroje || []).forEach(p => {
    if (!p.prace) return;
    if (!p.pristrojId && !bezVazby) return;
    const e = p.pristrojId ? db.pristroj(p.pristrojId) : jednoznacny(p);
    if (!e) return;
    const zmeny = {};
    if (p.prace.btk && p.prace.btk.provedena && p.prace.btk.intervalMesicu && neniStarsi(e.btk && e.btk.posledni)) {
      zmeny.btk = { intervalMesicu: Number(p.prace.btk.intervalMesicu), posledni: datum,
                    pristi: vypocty.pristiBtk(datum, p.prace.btk.intervalMesicu) };
    }
    /* the software version date used not to be tracked — so it is aligned with the newest known entry */
    const swKdy = e.verzeSwKdy || [e.provozniCasKdy, e.btk && e.btk.posledni].filter(Boolean).sort().pop() || '';
    if (p.prace.verzeSw && neniStarsi(swKdy)) { zmeny.verzeSw = String(p.prace.verzeSw).slice(0, 50); zmeny.verzeSwKdy = datum; }
    if (p.prace.provozniCas && neniStarsi(e.provozniCasKdy)) { zmeny.provozniCas = String(p.prace.provozniCas).slice(0, 50); zmeny.provozniCasKdy = datum; }
    if (Object.keys(zmeny).length) db.aktualizujDataPristroje(e.id, zmeny, kdo);
  });
}

/* One-off matching of all orders with the registry. Safe to repeat. */
function sparujVse(kdo) {
  const seznam = db.vsichniPoskytovatele();
  let sparovano = 0, bezVazby = 0, zalozeno = 0, kolize = 0;
  const pred = db.vsechnyPristroje().length;
  db.vsechnyObjednavky().forEach(o => {
    const melo = !!o.poskytovatelId;
    o = vypocty.prevedNaV4(o);
    doplnPoskytovatele(o, seznam);
    if (!o.poskytovatelId) { bezVazby++; return; }
    if (!melo) sparovano++;
    zaregistrujPristroje(o, kdo);
    if (o.pristroje.some(p => p.kolize)) kolize++;
    const cista = Object.assign({}, o, { _verze: o._verze });
    db.ulozObjednavku(cista, kdo);
    if (o.stav === 'dokoncena') zapisDoEvidence(o, kdo);
  });
  zalozeno = db.vsechnyPristroje().length - pred;
  const vysledek = { sparovano, zalozeno, bezVazby, kolize };
  db.zapis(kdo, 'matching with the device registry', JSON.stringify(vysledek));
  return vysledek;
}

module.exports = { bez, poskytovatelPodleJmena, doplnPoskytovatele, zaregistrujPristroje, vyresKolizi,
                   pripravDokonceni, zapisDoEvidence, sparujVse, datumNavstevy, mistniDen,
                   pondeliTydne, btkPrehledNaRade };
});
