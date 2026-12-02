/* 05-vypocty.js — calculations and data shape that must be identical in the
   browser and on the server: billed hours, order price totals and bringing
   an order up to the version 4 shape (prevedNaV4).
   The file is written so that it can be loaded both ways:
   - browser: <script src="js/05-vypocty.js"> — the functions become globals,
   - server:  const vypocty = require('./public/js/05-vypocty.js');
   Nothing here may touch the document, the window or the application state (S). */
(function (root, tovarna) {
  if (typeof module === 'object' && module.exports) module.exports = tovarna();
  else Object.assign(root, tovarna());
})(this, function () {
  const DPH = 0.21;

  /* Billed hours from worked minutes: the first hour is always charged
     in full, after that it is rounded up to half hours.
     0→1, 28→1, 60→1, 61→1.5, 75→1.5, 90→1.5, 91→2, 95→2, 120→2, 121→2.5 */
  function uctovaneHodiny(minuty) {
    const m = Number(minuty);
    if (!isFinite(m) || m <= 60) return 1;
    return 1 + Math.ceil((m - 60) / 30) * 0.5;
  }

  /* Minutes between the service start and end; null when either time is
     missing or cannot be parsed. Both times have the same shape
     (datetime-local), so the difference does not depend on the time zone. */
  function minutyZCasu(cas) {
    if (!cas) return null;
    const a = Date.parse(cas.zahajeni || ''), b = Date.parse(cas.ukonceni || '');
    if (!isFinite(a) || !isFinite(b)) return null;
    return Math.round((b - a) / 60000);
  }

  /* Next safety inspection date: adds months to a date (YYYY-MM-DD). */
  function pristiBtk(datum, mesicu) {
    const m = Number(mesicu);
    if (!datum || !m) return '';
    const p = String(datum).slice(0, 10).split('-').map(Number);
    if (p.length < 3 || !p[0] || !p[1] || !p[2]) return '';
    const d = new Date(Date.UTC(p[0], p[1] - 1 + m, p[2]));
    /* month-end overflow (31 Jan + 1 month) is pulled back to the last day */
    if (d.getUTCDate() !== p[2]) d.setUTCDate(0);
    return d.toISOString().slice(0, 10);
  }

  /* Rounding to hellers (2 decimal places). The intermediate result is first
     trimmed to 15 significant digits so that values like 1.005 (in binary
     1.00499999…) round the way a person with a calculator expects. */
  function zaokrouhliKc(x) {
    const n = Number(x);
    if (!isFinite(n)) return 0;
    return Math.round(Number((n * 100).toPrecision(15))) / 100;
  }

  /* Material and parts: items from the office + parts entered by the technician
     on the devices. Each item is rounded to hellers separately (as the print sees it). */
  function cenaDilu(o) {
    let maCeny = false;
    const soucet = zaokrouhliKc((o.pristroje || []).reduce(function (s, p) {
      const dily = (p && p.prace && p.prace.dily) || [];
      return s + dily.reduce(function (t, d) { if (d && d.cena !== undefined) maCeny = true; return t + zaokrouhliKc((Number(d.mnozstvi) || 0) * (Number(d.cena) || 0)); }, 0);
    }, 0));
    /* The technician does not receive the prices of individual parts, only their total from the server. */
    if (!maCeny && typeof o._cenaDiluCelkem === 'number') return zaokrouhliKc(o._cenaDiluCelkem);
    return soucet;
  }

  /* ---- prices ----
     Everything is calculated in hellers: each item is rounded separately,
     VAT is rounded from the total base and “incl. VAT” is always exactly
     base + VAT, so “excl. VAT + VAT = incl. VAT” holds without exception. */
  function soucty(o){
    const c=o.ceny||{};
    const prace=zaokrouhliKc((c.hodiny||0)*(c.hodinovaSazba||0));
    const doprava=zaokrouhliKc((c.kmCelkem||0)*(c.sazbaKm||0));
    const material=zaokrouhliKc((o.polozky||[]).reduce(function(s,p){return s+zaokrouhliKc((p.mnozstvi||0)*(p.cena||0));},0)+cenaDilu(o));
    const bezDph=zaokrouhliKc(prace+doprava+material);
    const dph=zaokrouhliKc(bezDph*DPH);
    return {prace:prace,doprava:doprava,material:material,bezDph:bezDph,dph:dph,sDph:zaokrouhliKc(bezDph+dph)};
  }

  /* Billed hours of an order the way the server calculates them: manually
     entered hours are left alone, otherwise they are derived from the service
     time. When the time is missing, the stored value stays (the server does
     nothing with it anyway). The print and the technician card both use this
     single function so the numbers can never drift apart. */
  function hodinyObjednavky(o) {
    const c = (o && o.ceny) || {};
    if (c.hodinyRucne === true) return Number(c.hodiny) || 0;
    const min = minutyZCasu(o && o.cas);
    if (min === null || min < 0) return Number(c.hodiny) || 0;
    return uctovaneHodiny(min);
  }

  /* ---- company names and hiding prices ----
     The same functions are used by the browser (print) and the server (flag _skrytCeny)
     so that both sides reach the same result. */
  /* Legal forms are searched, after conversion to “words” (punctuation → space),
     as whole sequences of words: “s.r.o.” → “s r o”, “spol. s r. o.” → “spol s r o”. */
  const PRAVNI_FORMY = /\s(?:spol s r o|s r o|v o s|o p s|a s|k s|p o|z u|s p)(?=\s)/g;
  function normNazevFirmy(s) {
    let t = ' ' + String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';
    let pred;
    do { pred = t; t = t.replace(PRAVNI_FORMY, ''); } while (t !== pred);
    return t.replace(/\s+/g, ' ').trim();
  }
  /* Is it the same company? After normalisation the names are equal, or one name is
     the beginning of the other at a word boundary (“unica plasma” ~ “unica plasma brno”);
     the shorter one must have at least 4 characters so that “as” does not match everything. */
  function stejnaFirmaNorm(na, nb) {
    if (!na || !nb) return false;
    if (na === nb) return true;
    const kratsi = na.length <= nb.length ? na : nb, delsi = kratsi === na ? nb : na;
    return kratsi.length >= 4 && delsi.indexOf(kratsi) === 0 && delsi.charAt(kratsi.length) === ' ';
  }
  function stejnaFirma(a, b) { return stejnaFirmaNorm(normNazevFirmy(a), normNazevFirmy(b)); }
  /* Builds (once) a lookup “should the price be hidden for this order?”
     over the list of providers. The rule:
       1) the order is linked (poskytovatelId) to an existing provider
          → its flag skrytCenyVeZprave decides;
       2) the link points to a deleted provider → prices are HIDDEN (it is
          impossible to tell whether it had the “no prices” option; better to hide);
       3) without a link, providers are searched by the customer name (stejnaFirma)
          and prices are hidden when ANY provider found has the flag.
     The search by name is fast even with thousands of providers: from those with
     the flag a set of whole normalised names and a set of their word prefixes
     are built once, so an order needs only a few set lookups (by the number of
     words in the name), not a pass through the whole list. */
  function skryvaniCen(poskytovatele) {
    const podleId = new Map(), plne = new Set(), predpony = new Set(), cache = new Map();
    (poskytovatele || []).forEach(function (p) {
      if (!p || typeof p !== 'object') return;
      podleId.set(String(p.id), p);
      if (p.skrytCenyVeZprave !== true) return;
      const norm = normNazevFirmy(p.nazev);
      if (!norm) return;
      plne.add(norm);
      for (let i = norm.indexOf(' '); i > -1; i = norm.indexOf(' ', i + 1)) predpony.add(norm.slice(0, i));
    });
    function podleNazvu(nazev) {
      const n = normNazevFirmy(nazev);
      if (!n) return false;
      if (cache.has(n)) return cache.get(n);
      /* exact match; the customer name is the beginning of the provider name;
         the provider name is the beginning of the customer name (always at a word boundary, ≥ 4 characters) */
      let v = plne.has(n) || (n.length >= 4 && predpony.has(n));
      for (let i = n.indexOf(' '); !v && i > -1; i = n.indexOf(' ', i + 1))
        if (i >= 4 && plne.has(n.slice(0, i))) v = true;
      cache.set(n, v);
      return v;
    }
    return function (o) {
      if (!o) return false;
      const p = o.poskytovatelId ? podleId.get(String(o.poskytovatelId)) : null;
      if (p) return p.skrytCenyVeZprave === true;
      /* The link points to a provider that no longer exists: it is impossible to tell whether it had
         the “no prices” option — prices are hidden to be safe (4.6.0). Without a link the name match decides. */
      if (o.poskytovatelId) return true;
      return podleNazvu(o.objednatel && o.objednatel.nazev);
    };
  }

  /* ---- order shape in version 4 ----
     What the technician fills in for one device. The electrical table is internal
     only (not printed in the report); the safety/function test and fitness for use
     are three-state: null = not filled in yet. Since 4.9.0 “Safety and function
     tested” (key prezkousena) is filled in instead of “Disinfection performed”.
     An earlier answer in the key dezinfekce stays and for older jobs it is still
     printed under the original name so the meaning of an old report does not change. */
  function vychoziPrace() {
    return {
      popisZavady: '', servisniCinnost: '', provozniCas: '',
      elektro: { provedena: false, radky: [], poznamka: '' },
      prezkousena: null, dezinfekce: null, provozuschopny: null,
      btk: { provedena: false, intervalMesicu: null, pristi: '' },
      verzeSw: '', dily: [], bezDilu: false
    };
  }
  function doplnPraci(prace) {
    const v = vychoziPrace();
    const p = Object.assign(v, prace || {});
    p.elektro = Object.assign(v.elektro, (prace && prace.elektro) || {});
    if (!Array.isArray(p.elektro.radky)) p.elektro.radky = [];
    p.btk = Object.assign(v.btk, (prace && prace.btk) || {});
    if (!Array.isArray(p.dily)) p.dily = [];
    if (p.prezkousena !== true && p.prezkousena !== false) p.prezkousena = null;
    if (p.dezinfekce !== true && p.dezinfekce !== false) p.dezinfekce = null;
    if (p.provozuschopny !== true && p.provozuschopny !== false) p.provozuschopny = null;
    return p;
  }
  /* Fills in the version 4 fields missing from an order. Deletes nothing — the old fields
     popisPrace / nahradniDily / bezNahradnichDilu stay so that older jobs can
     still be read and printed. Called on every read from the server and
     before saving, so the client never has to test whether
     o.pristroje[0].prace exists. */
  function prevedNaV4(o) {
    if (!o || typeof o !== 'object') return o;
    if (typeof o.poskytovatelId !== 'string') o.poskytovatelId = o.poskytovatelId ? String(o.poskytovatelId) : '';
    if (!o.cas || typeof o.cas !== 'object') o.cas = {};
    o.cas = { zahajeni: String(o.cas.zahajeni || ''), ukonceni: String(o.cas.ukonceni || '') };
    if (!o.ceny || typeof o.ceny !== 'object') o.ceny = {};
    /* Jobs from before 4.0 had no service time; the office entered the hours
       by hand — so for them the flag is set according to whether
       there are any hours. */
    if (typeof o.ceny.hodinyRucne !== 'boolean') o.ceny.hodinyRucne = (Number(o.ceny.hodiny) || 0) > 0;
    o.pristroje = (Array.isArray(o.pristroje) ? o.pristroje : []).map(function (p) {
      p = Object.assign({ pristrojId: '', nazev: '', vyrobce: '', sn: '', inv: '', bezObjednavky: false }, p || {});
      p.pristrojId = p.pristrojId ? String(p.pristrojId) : '';
      p.bezObjednavky = p.bezObjednavky === true;
      p.prace = doplnPraci(p.prace);
      return p;
    });
    /* 4.2: job type and training details */
    o.druh = o.druh === 'skoleni' ? 'skoleni' : 'servis';
    if (!o.skoleni || typeof o.skoleni !== 'object') o.skoleni = {};
    o.skoleni = { datum: String(o.skoleni.datum || ''), predmet: String(o.skoleni.predmet || ''),
                  ucastnici: String(o.skoleni.ucastnici || ''), popis: String(o.skoleni.popis || '') };
    if (!o.podpisy || typeof o.podpisy !== 'object') o.podpisy = {};
    o.podpisy = { technik: o.podpisy.technik || null, zakaznik: o.podpisy.zakaznik || null };
    return o;
  }
  /* What must be filled in before a job can be closed (state “dokoncena”).
     Returns the error text, or null. The server enforces closing with it, the
     technician's browser just anticipates it with the same message. Expects the V4 shape. */
  function chybaUzavreni(o) {
    const t = function (v) { return String(v == null ? '' : v).trim(); };
    const cas = o.cas || {};
    if (!(cas.zahajeni && cas.ukonceni) && !(o.ceny && o.ceny.hodinyRucne))
      return 'Before closing the job, fill in the ' + (o.druh === 'skoleni' ? 'training' : 'service') + ' start and end times.';
    const pristroje = o.pristroje || [];
    if (o.druh === 'skoleni') {
      /* training: the training details are mandatory, devices only if there are any */
      const sk = o.skoleni || {};
      /* since 4.9.0 the training date is taken from the start (formerly a separate field) */
      if (!t(sk.datum) && !t(cas.zahajeni)) return 'For training, fill in the training start time.';
      if (!t(sk.predmet)) return 'For training, fill in the training topic.';
      if (!t(sk.ucastnici)) return 'For training, fill in the participants (who it concerned).';
      if (t(sk.popis).length < 3) return 'For training, fill in the description of how it went.';
    } else if (!pristroje.length) return 'The job has no device — it cannot be closed without one.';
    for (let i = 0; i < pristroje.length; i++) {
      const p = pristroje[i];
      const n = 'For the device “' + (p.nazev || p.sn || '?') + '”: ';
      const pr = doplnPraci(p.prace);
      const dily = pr.dily.filter(function (d) { return t(d.nazev) || t(d.sn) || t(d.skladId); });
      if (t(pr.servisniCinnost).length < 3) return n + 'fill in the work performed.';
      if (pr.prezkousena === null && pr.dezinfekce === null) return n + 'state whether safety and function were tested (Yes/No).';
      if (pr.provozuschopny === null) return n + 'state whether it is fit for use without restrictions (Yes/No).';
      if (pr.btk.provedena && [6, 12, 24].indexOf(Number(pr.btk.intervalMesicu)) < 0) return n + 'choose the inspection interval (6, 12 or 24 months).';
      if (pr.elektro.provedena && !pr.elektro.radky.some(function (r) { return t(r && r.hodnota); })) return n + 'fill in the measured values of the electrical safety test.';
      if (!dily.length && !pr.bezDilu) return n + 'list the spare parts used, or tick that none were used.';
      if (dily.some(function (d) { return !t(d.skladId) && (!t(d.nazev) || !t(d.sn)); })) return n + 'fill in both the name and the serial number of every spare part.';
    }
    return null;
  }
  /* State of the work on one device for the collapsed cards (4.4.2): done /
     missing (and what) / not started. The rules are the same as in chybaUzavreni. */
  function stavPristroje(p) {
    const t = function (v) { return String(v == null ? '' : v).trim(); };
    const pr = doplnPraci(p && p.prace);
    const dily = pr.dily.filter(function (d) { return t(d.nazev) || t(d.sn) || t(d.skladId); });
    const chybi = [];
    if (t(pr.servisniCinnost).length < 3) chybi.push('work performed');
    if (pr.prezkousena === null && pr.dezinfekce === null) chybi.push('safety and function test');
    if (pr.provozuschopny === null) chybi.push('fitness for use');
    if (pr.btk.provedena && [6, 12, 24].indexOf(Number(pr.btk.intervalMesicu)) < 0) chybi.push('inspection interval');
    if (pr.elektro.provedena && !pr.elektro.radky.some(function (r) { return t(r && r.hodnota); })) chybi.push('electrical safety test values');
    if (!dily.length && !pr.bezDilu) chybi.push('spare parts');
    if (dily.some(function (d) { return !t(d.skladId) && (!t(d.nazev) || !t(d.sn)); })) chybi.push('part name and S/N');
    const zacato = !!(t(pr.servisniCinnost) || t(pr.popisZavady) || t(pr.provozniCas) || t(pr.verzeSw)
      || pr.prezkousena !== null || pr.dezinfekce !== null || pr.provozuschopny !== null || pr.btk.provedena || pr.elektro.provedena || dily.length || pr.bezDilu);
    return { stav: !chybi.length ? 'hotovo' : (zacato ? 'chybi' : 'nezacato'), chybi: chybi };
  }
  /* ---- order subject (4.9.0) ----
     Service includes safety inspections and repairs (Act No. 375/2022 Coll.), so it is
     not chosen separately as a subject. Validation goes only together with a safety
     inspection. Training always has just “Training” as its subject. Older orders with the
     subject “servis” are not rewritten — the value just cannot be newly chosen. */
  const PREDMETY_SERVISU = ['Validation', 'Safety inspection', 'Repair'];
  function chybaPredmetu(druh, predmet) {
    if (druh === 'skoleni') return null;
    predmet = predmet || [];
    if (!predmet.length) return 'Choose the order subject.';
    if (predmet.indexOf('Validation') >= 0 && predmet.indexOf('Safety inspection') < 0) return 'Validation can only be chosen together with a safety inspection.';
    return null;
  }
  /* Legal sentences under the devices in the Service report (4.9.0), once per report
     according to the order subject. Act No. 375/2022 Coll.: Section 45 safety
     inspection, Section 46 repair (verified 18 Nov 2026). The Act does not
     know validation — it is in the sentence only when it really is the order subject. */
  function zakonneVety(o) {
    if (!o || o.druh === 'skoleni') return [];
    const p = o.predmet || [];
    const vety = [];
    if (p.indexOf('Safety inspection') >= 0)
      vety.push((p.indexOf('Validation') >= 0 ? 'Validation and safety inspection performed' : 'Safety inspection performed')
        + ' in accordance with Section 45 of Act No. 375/2022 Coll. and the manufacturer\'s requirements.');
    if (p.indexOf('Repair') >= 0) vety.push('Repair performed in accordance with Section 46 of Act No. 375/2022 Coll. and the manufacturer\'s requirements.');
    return vety;
  }
  /* ---- electrical safety test (4.9.0) ----
     Measured quantities with the unit in the name. The list is edited by the office in the
     manager console (setting elektroVeliciny); until someone saves it, the default applies. */
  const ELEKTRO_VELICINY = ['Protective earth resistance [mΩ]', 'Insulation resistance [MΩ]',
    'Equipment leakage current [µA]', 'Applied part leakage current [µA]'];
  function elektroVeliciny(nastaveni) {
    const v = nastaveni && nastaveni.elektroVeliciny;
    return Array.isArray(v) ? v.slice() : ELEKTRO_VELICINY.slice();
  }
  /* A job from before 4.0: has the work description the old way and nothing on the devices. */
  function jeStarsiZaznam(o) {
    if (!o) return false;
    const maNove = (o.pristroje || []).some(function (p) {
      const pr = p && p.prace; if (!pr) return false;
      return !!(pr.servisniCinnost || pr.popisZavady || (pr.dily && pr.dily.length) || pr.bezDilu || pr.btk && pr.btk.provedena);
    });
    return !maNove && !!(o.popisPrace || (o.nahradniDily && o.nahradniDily.length) || o.bezNahradnichDilu);
  }

  return { DPH: DPH, chybaUzavreni: chybaUzavreni, uctovaneHodiny: uctovaneHodiny, minutyZCasu: minutyZCasu, pristiBtk: pristiBtk,
           cenaDilu: cenaDilu, soucty: soucty, zaokrouhliKc: zaokrouhliKc, hodinyObjednavky: hodinyObjednavky,
           normNazevFirmy: normNazevFirmy, stejnaFirma: stejnaFirma, skryvaniCen: skryvaniCen, vychoziPrace: vychoziPrace, doplnPraci: doplnPraci,
           prevedNaV4: prevedNaV4, jeStarsiZaznam: jeStarsiZaznam, stavPristroje: stavPristroje,
           PREDMETY_SERVISU: PREDMETY_SERVISU, chybaPredmetu: chybaPredmetu, zakonneVety: zakonneVety,
           ELEKTRO_VELICINY: ELEKTRO_VELICINY, elektroVeliciny: elektroVeliciny };
});
