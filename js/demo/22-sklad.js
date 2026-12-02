/* Demo — module taken over from the server unchanged (only a wrapper for the browser). */
DEMO.modul('./sklad.js', function (require, module) {
'use strict';
/* ============================================================
   Spare parts stock (since 4.1).

   - nahledSouboru(buffer, nazev): the header and the first few rows from Excel/CSV,
     so that the user can say in the interface which column is which.
   - importuj(buffer, nazev, mapovani, kdo): merges the file with the stock,
     returns {vysledek, hlavicka} (the file is read only once — 4.5.1)
     (one transaction).
   - uplatniDily(o, stara, cenyOd): when an order is saved, deducts the newly
     used parts from the stock and returns the removed ones; the part price comes from the stock.
     When a part with an S/N has already been used elsewhere, it throws an error (→ 409).
   - vratDilyObjednavky(o): when an order is deleted, returns its parts.
   ============================================================ */
const db = require('./db.js');
const prilohy = require('./prilohy.js');

const MAX_RADKU = 20000;

/* Reading a file into rows is in prilohy.radkyTabulky (4.9.1). The server calls it
   in a reader thread and passes the finished rows here; reading directly from a buffer
   remains for tests and tools. */
const radkySouboru = (zdroj, nazev) => (Array.isArray(zdroj) ? zdroj : prilohy.radkyTabulky(zdroj, nazev));

/* The header (first row) completed with names for empty columns. The server
   remembers the column mapping for the next import by it. */
function hlavickaRadku(radky) {
  const sirka = radky.length ? Math.max.apply(null, radky.map(r => r.length)) : 0;
  const hlavicka = [];
  for (let i = 0; i < sirka; i++) hlavicka.push(String(radky[0][i] || ('column ' + (i + 1))));
  return hlavicka;
}

function nahledSouboru(buffer, nazev) {
  const radky = radkySouboru(buffer, nazev);
  if (radky.length < 2) throw new Error('The file contains no rows with parts (only a header, or nothing).');
  if (radky.length > MAX_RADKU + 1) throw new Error('The file has over ' + MAX_RADKU + ' rows — split it.');
  return { hlavicka: hlavickaRadku(radky), ukazka: radky.slice(1, 6), pocet: radky.length - 1 };
}

/* A guess of the mapping by column names — only pre-fills the dropdowns. */
function odhadniMapovani(hlavicka) {
  const m = { kod: -1, nazev: -1, sn: -1, cena: -1, mnozstvi: -1 };
  const bez = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  hlavicka.forEach((h, i) => {
    const t = bez(h);
    if (m.sn < 0 && /(serial|s[\/.]?\s?n\b|sn\b)/.test(t)) m.sn = i;
    else if (m.kod < 0 && /(code|sku|catalog|part\s?no|item\s?no|stock\s?no|article)/.test(t)) m.kod = i;
    else if (m.nazev < 0 && /(name|description|part\b)/.test(t)) m.nazev = i;
    else if (m.cena < 0 && /(price|cost|czk)/.test(t)) m.cena = i;
    else if (m.mnozstvi < 0 && /(quantity|qty|pieces|pcs|units)/.test(t)) m.mnozstvi = i;
  });
  return m;
}

/* A number from a cell: “1 234,50 CZK”, “1.234,50”, “1,234.50”, “1234.5”. It used to be that
   “1.234,50” was read as 1.23 (4.5). Of the separators the last one is the
   decimal; when there is only one kind and it repeats, they are thousands. */
const cislo = s => {
  let t = String(s == null ? '' : s).replace(/[\s\u00a0]/g, '').replace(/[^0-9,.\-]/g, '');
  const c = t.lastIndexOf(','), d = t.lastIndexOf('.');
  if (c > -1 && d > -1) t = c > d ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (c > -1) t = (t.split(',').length > 2) ? t.replace(/,/g, '') : t.replace(',', '.');
  else if (d > -1 && t.split('.').length > 2) t = t.replace(/\./g, '');
  const n = parseFloat(t);
  return isFinite(n) ? n : 0;
};

/* ---- import ----
   mapovani = {kod, nazev, sn, cena, mnozstvi} — column index, -1 = none.
   A part with an S/N: the key is the S/N. New → skladem; skladem/chybi → update, skladem;
   pouzit → leave alone; skladem in the DB and missing from the file → chybi.
   A part without an S/N: the key is the code (or the name); the quantity in the file is the truth;
   if it is not in the file → quantity 0.
   Returns {vysledek, hlavicka} — the header comes from the same read of the file. Until 4.5
   the server re-read the whole file after the import just for the header (for a large
   Excel file double the work and memory). */
function importuj(buffer, nazev, mapovani, kdo) {
  const vsechny = radkySouboru(buffer, nazev);
  const hlavicka = hlavickaRadku(vsechny);
  const radky = vsechny.slice(1);
  if (!radky.length) throw new Error('The file contains no rows with parts.');
  if (radky.length > MAX_RADKU) throw new Error('The file has over ' + MAX_RADKU + ' rows — split it.');
  const m = Object.assign({ kod: -1, nazev: -1, sn: -1, cena: -1, mnozstvi: -1 }, mapovani || {});
  Object.keys(m).forEach(k => { m[k] = Number.isInteger(Number(m[k])) ? Number(m[k]) : -1; });
  if (m.nazev < 0) throw new Error('Choose the column with the part name.');
  const bunka = (r, i) => (i >= 0 && i < r.length) ? String(r[i]).trim() : '';
  const kdy = new Date().toISOString();
  const vysledek = { pridano: 0, aktualizovano: 0, chybi: 0, preskocenoPouzitych: 0, bezNazvu: 0 };

  db.transakce(() => {
    const videnoSn = new Set(), videnoBezSn = new Set();
    radky.forEach(r => {
      const d = { kod: bunka(r, m.kod), nazev: bunka(r, m.nazev), sn: db.normalizujSn(bunka(r, m.sn)),
                  cena: m.cena >= 0 ? cislo(bunka(r, m.cena)) : null,
                  mnozstvi: m.mnozstvi >= 0 ? cislo(bunka(r, m.mnozstvi)) : 1 };
      if (!d.nazev && !d.kod && !d.sn) return;
      if (!d.nazev) { d.nazev = d.kod || d.sn; vysledek.bezNazvu++; }
      const ostatni = {}; r.forEach((b, i) => { if (![m.kod, m.nazev, m.sn, m.cena, m.mnozstvi].includes(i) && b !== '') ostatni['s' + (i + 1)] = String(b); });
      if (d.sn) {
        if (videnoSn.has(d.sn)) return;      // duplicate S/N in the file — the first one is used
        videnoSn.add(d.sn);
        const e = db.skladDilPodleSn(d.sn);
        if (!e) { db.vlozDil({ kod: d.kod, nazev: d.nazev, sn: d.sn, cena: d.cena || 0, mnozstvi: 1, stav: 'skladem', importKdy: kdy, data: ostatni }, kdo); vysledek.pridano++; }
        else if (e.stav === 'pouzit') vysledek.preskocenoPouzitych++;
        else { db.ulozDil({ id: e.id, kod: d.kod || e.kod, nazev: d.nazev, sn: d.sn, cena: d.cena == null ? e.cena : d.cena, mnozstvi: 1, stav: 'skladem', importKdy: kdy, data: Object.assign({}, e.data, ostatni) }, kdo); vysledek.aktualizovano++; }
      } else {
        const klic = d.kod ? 'k:' + d.kod : 'n:' + d.nazev;
        if (videnoBezSn.has(klic)) return;
        videnoBezSn.add(klic);
        const e = db.skladDilBezSn(d.kod, d.nazev);
        if (!e) { db.vlozDil({ kod: d.kod, nazev: d.nazev, sn: '', cena: d.cena || 0, mnozstvi: d.mnozstvi, stav: 'skladem', importKdy: kdy, data: ostatni }, kdo); vysledek.pridano++; }
        else { db.ulozDil({ id: e.id, kod: d.kod, nazev: d.nazev, sn: '', cena: d.cena == null ? e.cena : d.cena, mnozstvi: d.mnozstvi, stav: 'skladem', importKdy: kdy, data: Object.assign({}, e.data, ostatni) }, kdo); vysledek.aktualizovano++; }
      }
    });
    /* what is not in the file: parts with an S/N → missing (chybi); parts without an S/N → quantity 0 */
    db.skladVse().forEach(e => {
      if (e.importKdy === kdy) return;
      if (e.sn) {
        if (e.stav === 'skladem') { db.ulozDil({ id: e.id, kod: e.kod, nazev: e.nazev, sn: e.sn, cena: e.cena, mnozstvi: e.mnozstvi, stav: 'chybi' }, kdo); vysledek.chybi++; }
      } else if (e.mnozstvi > 0) {
        db.ulozDil({ id: e.id, kod: e.kod, nazev: e.nazev, sn: '', cena: e.cena, mnozstvi: 0, stav: 'skladem' }, kdo);
      }
    });
  });
  db.zapis(kdo, 'stock import', 'file ' + nazev + ': added ' + vysledek.pridano + ', updated ' + vysledek.aktualizovano
    + ', marked as missing ' + vysledek.chybi + ', skipped used ' + vysledek.preskocenoPouzitych);
  return { vysledek, hlavicka };
}

/* ---- parts in an order ↔ stock ----
   Compares the parts (by skladId) in the new and previous form of the order.
   Must run inside a transaction together with the save. Throws an Error with a
   user-visible text — the server returns it as 409. */
class ChybaSkladu extends Error {}

function dilyObjednavky(o) {
  const ven = [];
  ((o && o.pristroje) || []).forEach(p => {
    ((p.prace && p.prace.dily) || []).forEach(d => { if (d.skladId) ven.push({ d, pristrojId: p.pristrojId || '' }); });
  });
  return ven;
}
function uplatniDily(o, stara, cenyOd, kdo) {
  const nove = dilyObjednavky(o), drive = dilyObjednavky(stara);
  /* Tables by part id are a Map: the id comes from data and as a key of a plain
     object (“constructor”, “__proto__”…) it would spoil the counting. */
  const sectiPodleId = seznam => {
    const m = new Map();
    seznam.forEach(x => m.set(x.d.skladId, (m.get(x.d.skladId) || 0) + (Number(x.d.mnozstvi) || 1)));
    return m;
  };
  const driveMapa = sectiPodleId(drive), noveMapa = sectiPodleId(nove);
  const kdy = new Date().toISOString();

  /* returning removed parts / a reduced quantity */
  driveMapa.forEach((bylo, id) => {
    const rozdil = bylo - (noveMapa.get(id) || 0);
    if (rozdil <= 0) return;
    const e = db.skladDil(id);
    if (!e) return;
    /* A piece with a serial number is returned only when THIS order is recorded as using it.
       The manager may have returned it to stock in the meantime and another job used it —
       removing it from this one would otherwise “snatch” it from someone else's job and
       one piece could be used twice. */
    if (e.sn) { if (e.pouzitObjednavka === o.id) db.ulozDil({ id: e.id, kod: e.kod, nazev: e.nazev, sn: e.sn, cena: e.cena, mnozstvi: 1, stav: 'skladem', pouzitObjednavka: '', pouzitPristroj: '', pouzitKdy: '' }, kdo); }
    else db.ulozDil({ id: e.id, kod: e.kod, nazev: e.nazev, sn: '', cena: e.cena, mnozstvi: e.mnozstvi + rozdil, stav: 'skladem' }, kdo);
  });
  /* deducting the newly used ones */
  noveMapa.forEach((pocet, id) => {
    const rozdil = pocet - (driveMapa.get(id) || 0);
    const e = db.skladDil(id);
    if (!e) throw new ChybaSkladu('The part no longer exists in stock — choose it again.');
    if (rozdil <= 0) return;
    if (e.sn) {
      if (pocet > 1) throw new ChybaSkladu('Part ' + e.nazev + ' S/N ' + e.sn + ' is a single piece — it cannot be used more than once.');
      if (e.stav !== 'skladem') {
        const kde = e.pouzitObjednavka ? (db.objednavka(e.pouzitObjednavka) || {}).cislo || e.pouzitObjednavka : '';
        throw new ChybaSkladu('Part ' + e.nazev + ' S/N ' + e.sn + (e.stav === 'pouzit' ? ' has already been used in job ' + (kde || '?') + '.' : ' is not in stock.'));
      }
      const pristroj = (nove.find(x => x.d.skladId === id) || {}).pristrojId || '';
      db.ulozDil({ id: e.id, kod: e.kod, nazev: e.nazev, sn: e.sn, cena: e.cena, mnozstvi: 1, stav: 'pouzit', pouzitObjednavka: o.id, pouzitPristroj: pristroj, pouzitKdy: kdy }, kdo);
    } else {
      if (e.mnozstvi < rozdil) throw new ChybaSkladu('Only ' + e.mnozstvi + ' pcs of part ' + e.nazev + ' in stock.');
      db.ulozDil({ id: e.id, kod: e.kod, nazev: e.nazev, sn: '', cena: e.cena, mnozstvi: e.mnozstvi - rozdil, stav: 'skladem' }, kdo);
    }
  });
  /* part details and price from the stock into the order; a price overridden by the office
     on a part that was already in the order is kept */
  nove.forEach(x => {
    const e = db.skladDil(x.d.skladId);
    if (!e) return;
    x.d.nazev = e.nazev; x.d.sn = e.sn;
    const byl = drive.find(y => y.d.skladId === x.d.skladId);
    if (!byl || !cenyOd) x.d.cena = byl && !cenyOd ? byl.d.cena : e.cena;
  });
  return o;
}
function vratDilyObjednavky(o, kdo) {
  dilyObjednavky(o).forEach(x => {
    const e = db.skladDil(x.d.skladId);
    if (!e) return;
    if (e.sn) { if (e.pouzitObjednavka === o.id) db.ulozDil({ id: e.id, kod: e.kod, nazev: e.nazev, sn: e.sn, cena: e.cena, mnozstvi: 1, stav: 'skladem', pouzitObjednavka: '', pouzitPristroj: '', pouzitKdy: '' }, kdo); }
    else db.ulozDil({ id: e.id, kod: e.kod, nazev: e.nazev, sn: '', cena: e.cena, mnozstvi: e.mnozstvi + (Number(x.d.mnozstvi) || 1), stav: 'skladem' }, kdo);
  });
}

module.exports = { nahledSouboru, odhadniMapovani, importuj, uplatniDily, vratDilyObjednavky, ChybaSkladu, cislo, MAX_RADKU };
});
