/* Demo — stand-ins for whatever talks to the outside world on the real server:
   passwords, the mailbox, outgoing e-mail and reading of uploaded files.
   Nothing is sent or downloaded in the demo. Messages the server would send
   are just written to a list of “sent” ones, and the mailbox delivers prepared
   sample e-mails. The module interfaces are the same as on the server. */
(function () {
  'use strict';

  /* ---------- passwords ----------
     The real server stores passwords as a bcrypt hash. The demo uses only
     a simple hash — the passwords of the demo accounts are public anyway. */
  DEMO.modul('bcryptjs', function (require, module) {
    function otisk(heslo) {
      let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
      const s = String(heslo);
      for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677);
      }
      h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
      h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
      return 'demo$' + (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
    }
    module.exports = {
      hashSync: otisk,
      compareSync: (heslo, ulozene) => otisk(heslo) === ulozene,
      compare: async (heslo, ulozene) => otisk(heslo) === ulozene
    };
  });

  /* ---------- outgoing e-mail ---------- */
  DEMO.modul('./odesilani.js', function (require, module) {
    const db = require('./db.js');
    const MAX_ODESLANYCH = 50;

    function odvodSmtp(imapHost) {
      const h = String(imapHost || '').trim().toLowerCase();
      if (!h) return '';
      if (/^imap\./.test(h)) return h.replace(/^imap\./, 'smtp.');
      return h;
    }
    function nastaveniOdesilani() {
      const vse = db.nastaveniVse();
      const n = vse.posta || {};
      const a = vse.aplikace || {};
      const port = Number(n.smtpPort || 465);
      return {
        zapnuto: n.odesilatZapnuto === true,
        host: (n.smtpHost || odvodSmtp(n.host)).trim(),
        port: port, secure: port === 465,
        user: n.user || '', pass: n.pass || '', hesloChyba: '',
        odesilatel: (n.smtpOd || n.user || '').trim(),
        overitCertifikat: n.overitCertifikat !== false,
        /* who receives the notifications */
        vrchni: String(a.emailServis || '').trim(),
        upozornitVrchniho: a.upozornitVrchniho !== false,
        upozornitTechnika: a.upozornitTechnika !== false
      };
    }
    /* Is there any way to send at all? */
    function pripravenoSpojeni(n) {
      n = n || nastaveniOdesilani();
      if (!n.host) return { ok: false, proc: 'the outgoing mail server (SMTP) is not filled in' };
      if (!n.user || !n.pass) return { ok: false, proc: 'the mailbox has no user name or password filled in' };
      return { ok: true };
    }
    /* Can notification sending be used? */
    function pripraveno(n) {
      n = n || nastaveniOdesilani();
      if (!n.zapnuto) return { ok: false, proc: 'sending of notifications is switched off' };
      return pripravenoSpojeni(n);
    }
    /* “Sending” in the demo: the message is just stored among the sent ones. */
    function posli(z) {
      const seznam = db.nastaveniVse().demoOdeslane;
      const nove = (Array.isArray(seznam) ? seznam : []).concat({
        kdy: db.ted(), komu: z.komu, predmet: z.predmet, text: z.text, od: z.jmenoOdesilatele || '' }).slice(-MAX_ODESLANYCH);
      db.ulozNastaveni('demoOdeslane', nove);
    }
    const zapamatuj = zaznam => db.ulozNastaveni('odesilaniPosledni', Object.assign({ kdy: db.ted() }, zaznam));
    function preskoc(popisAkce, proc) {
      db.zapis('server', 'notification not sent', popisAkce + ': ' + proc);
      zapamatuj({ ok: false, komu: '', akce: popisAkce, popis: proc });
    }
    function posliUpozorneni(komu, predmet, text, popisAkce) {
      posli({ komu, predmet, text });
      db.zapis('server', 'notification sent', popisAkce + ' → ' + komu);
      zapamatuj({ ok: true, komu: komu, akce: popisAkce, popis: '' });
    }

    /* ---------- message layout ---------- */
    const den = d => {
      if (!d) return 'not specified';
      const c = String(d).split('-');
      const MES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return c.length === 3 && MES[Number(c[1]) - 1] ? Number(c[2]) + ' ' + MES[Number(c[1]) - 1] + ' ' + c[0] : String(d);
    };
    const PATICKA = '\n--\nThis message was sent by the Service dog application. Please do not reply to it.';
    function shrnutiObjednavky(o) {
      const pristroje = (o.pristroje || [])
        .map(p => '  · ' + [p.nazev, p.vyrobce, p.sn ? 'S/N ' + p.sn : '', p.inv ? 'inv. no. ' + p.inv : ''].filter(Boolean).join(', '))
        .join('\n');
      const ob = o.objednatel || {};
      const bezDiakr = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      const misto = (ob.adresa && ob.mesto && bezDiakr(ob.adresa).indexOf(bezDiakr(ob.mesto)) > -1)
        ? ob.adresa : [ob.adresa, ob.mesto].filter(Boolean).join(', ');
      return [
        'Order no.:        ' + (o.cislo || ''),
        'Supplier:         ' + (o.dodavatel || ''),
        'Customer:         ' + (ob.nazev || ''),
        misto ? 'Location:         ' + misto : '',
        ob.osoba ? 'Contact person:   ' + ob.osoba : '',
        (ob.email || ob.telefon) ? 'Contact:          ' + [ob.email, ob.telefon].filter(Boolean).join(' · ') : '',
        'Subject:          ' + ((o.predmet || []).join(', ') || 'Service'),
        'Requested date:   ' + den(o.terminPozadovany),
        o.cisloObjednatele ? 'Customer order no.: ' + o.cisloObjednatele : '',
        pristroje ? '\nDevices:\n' + pristroje : '\nDevices: none listed'
      ].filter(Boolean).join('\n');
    }
    const nazevObjednatele = o => (o.objednatel || {}).nazev || 'no name';

    /* New order → the service lead */
    function oznamNovouObjednavku(o, kdo) {
      const n = nastaveniOdesilani();
      const akce = 'new order ' + (o.cislo || o.id);
      if (!n.upozornitVrchniho) return;
      const p = pripraveno(n);
      if (!p.ok) return preskoc(akce, p.proc);
      if (!n.vrchni) return preskoc(akce, 'the service lead\'s address is not filled in (Settings → E-mail notifications)');
      posliUpozorneni(n.vrchni, 'New order ' + (o.cislo || '') + ' — ' + nazevObjednatele(o),
        'A new order has been added to the system.\n\n' + shrnutiObjednavky(o) + '\n\n'
        + 'Source: ' + (o.zdroj || 'not specified') + '\n' + (kdo ? 'Created by: ' + kdo + '\n' : '')
        + '\nNo technician has been assigned to this job yet.\n' + PATICKA, akce);
    }
    /* Weekly list of upcoming and overdue safety inspections → the service lead. Returns { ok, proc? }. */
    async function oznamBliziciSeBtk(seznam, vyhledDnu, dnes) {
      const n = nastaveniOdesilani();
      const akce = 'weekly safety inspection list';
      const p = pripraveno(n);
      if (!p.ok) { preskoc(akce, p.proc); return { ok: false, proc: p.proc }; }
      if (!n.vrchni) {
        const proc = 'the service lead\'s address is not filled in (Settings → E-mail notifications)';
        preskoc(akce, proc);
        return { ok: false, proc };
      }
      if (!seznam.length) {
        db.zapis('server', 'inspection list not sent', 'no device with a safety inspection due within ' + vyhledDnu + ' days');
        return { ok: true };
      }
      const prosle = seznam.filter(x => x.btk.pristi < dnes);
      const radek = x => '  ' + den(x.btk.pristi) + (x.btk.pristi < dnes ? ' (OVERDUE)' : '') + ' — ' + (x.nazev || '?')
        + ' S/N ' + x.sn + (x.inv ? ', inv. no. ' + x.inv : '') + ' — ' + (x.poskytovatel || 'no provider') + (x.mesto ? ', ' + x.mesto : '');
      posliUpozorneni(n.vrchni,
        'Safety inspections due: ' + seznam.length + ' ' + (seznam.length === 1 ? 'device' : 'devices') + ' within ' + vyhledDnu + ' days' + (prosle.length ? ', ' + prosle.length + ' overdue' : ''),
        'Devices whose safety inspection interval ends within the next ' + vyhledDnu + ' days'
        + (prosle.length ? ' (including ' + prosle.length + ' already overdue)' : '') + ':\n\n' + seznam.map(radek).join('\n')
        + '\n\nYou can create a safety inspection order in the application on the Inspection calendar tab.\n' + PATICKA, akce);
      return { ok: true };
    }
    /* Technician assignment → the technician */
    function oznamPrideleni(o, technik) {
      const n = nastaveniOdesilani();
      const akce = 'assignment of job ' + (o.cislo || o.id);
      if (!n.upozornitTechnika) return;
      const p = pripraveno(n);
      if (!p.ok) return preskoc(akce, p.proc);
      if (!technik || !technik.email) return preskoc(akce, 'the assigned technician has no e-mail address on the account');
      posliUpozorneni(technik.email, 'Job assigned ' + (o.cislo || '') + ' — ' + nazevObjednatele(o),
        'Hello,\n\na service job has been assigned to you.\n\n' + shrnutiObjednavky(o) + '\n'
        + (o.terminOpravy ? '\nScheduled date: ' + den(o.terminOpravy) + '\n' : '')
        + (o.poznamka ? '\nNote:\n' + String(o.poznamka).slice(0, 800) + '\n' : '')
        + '\nYou will find the details in the Service dog application.\n' + PATICKA, akce);
    }
    /* Job removed from the original technician */
    function oznamOdebrani(o, technik, preradena) {
      const n = nastaveniOdesilani();
      const akce = 'removal of job ' + (o.cislo || o.id);
      if (!n.upozornitTechnika) return;
      const p = pripraveno(n);
      if (!p.ok) return preskoc(akce, p.proc);
      if (!technik || !technik.email) return preskoc(akce, 'the original technician has no e-mail address on the account');
      posliUpozorneni(technik.email, 'Job ' + (o.cislo || '') + ' has been unassigned from you — ' + nazevObjednatele(o),
        'Hello,\n\nservice job ' + (o.cislo || '') + ' has been taken away from you'
        + (preradena ? ' and assigned to another technician.' : ' (the assignment was cancelled).')
        + ' You no longer need to handle it and it will not appear among your jobs in the application.\n\n' + shrnutiObjednavky(o) + '\n' + PATICKA, akce);
    }
    /* A manual message from the order detail */
    async function posliRucne({ komu, predmet, text, uzivatel }) {
      const n = nastaveniOdesilani();
      const p = pripravenoSpojeni(n);
      if (!p.ok) return { ok: false, popis: 'Cannot send yet: ' + p.proc + '.' };
      const u = uzivatel || {};
      posli({ komu, predmet, text, jmenoOdesilatele: u.jmeno || u.email || '' });
      return { ok: true, popis: 'Message sent to ' + komu + '.', odeslanoZ: n.odesilatel || n.user };
    }
    function posliKodObnovyHesla(komu, kod, platnostMin) {
      posli({ komu, predmet: 'Password reset code — Service dog',
        text: 'Password reset code:  ' + kod + '\n\nThe code is valid for ' + platnostMin + ' minutes and can be used only once.\n' + PATICKA });
      db.zapis('server', 'sent', 'password reset code → ' + komu);
    }
    function oznamZmenuHesla(komu) {
      posli({ komu, predmet: 'Password changed — Service dog',
        text: 'The password for your account ' + komu + ' in the Service dog application has just been changed using the code from the e-mail.\n' + PATICKA });
      db.zapis('server', 'sent', 'password change notice → ' + komu);
    }
    function stavRucnihoOdesilani() {
      const n = nastaveniOdesilani();
      const p = pripravenoSpojeni(n);
      return { pripraveno: p.ok, proc: p.proc || '', adresa: n.odesilatel || n.user || '' };
    }
    async function zkouska(komu) {
      const p = pripraveno();
      if (!p.ok) return { ok: false, popis: 'Sending cannot be used yet: ' + p.proc + '.' };
      posli({ komu, predmet: 'Test message from Service dog', text: 'This is a test message from the Service dog application.\n' + PATICKA });
      return { ok: true, popis: 'Test message sent to ' + komu + '.' };
    }
    /* Summary for the console: whether sending is ready, who is written to and how the last attempt went. */
    function stavOdesilani() {
      const n = nastaveniOdesilani();
      const p = pripraveno(n);
      const potize = [];
      if (!p.ok) potize.push(p.proc);
      if (n.upozornitVrchniho && !n.vrchni) potize.push('the service lead\'s address is not filled in');
      return { zapnuto: n.zapnuto, vrchni: n.vrchni, upozornitVrchniho: n.upozornitVrchniho, upozornitTechnika: n.upozornitTechnika,
               funguje: p.ok && potize.length === 0, potize: potize,
               posledni: db.nastaveniVse().odesilaniPosledni || null, chyby7dni: 0 };
    }
    module.exports = { oznamBliziciSeBtk, nastaveniOdesilani, pripraveno, pripravenoSpojeni, odvodSmtp, stavOdesilani, stavRucnihoOdesilani,
      oznamNovouObjednavku, oznamPrideleni, oznamOdebrani, posliRucne, zkouska, posliKodObnovyHesla, oznamZmenuHesla };
  });

  /* ---------- mailbox ----------
     The “mailbox download” in the demo delivers the next of the prepared e-mails
     (DEMO.ukazkovaPosta) as an order waiting for confirmation. */
  DEMO.modul('./posta.js', function (require, module) {
    const db = require('./db.js');
    const NAJEDNOU = 2;
    function nastaveniPosty() {
      const n = db.nastaveniVse().posta || {};
      return { zapnuto: n.zapnuto !== false, host: n.host || '', port: Number(n.port || 993), secure: n.secure !== false,
               user: n.user || '', pass: n.pass || '', hesloChyba: '', slozka: n.slozka || 'INBOX',
               intervalMin: Number(n.intervalMin || 10), jenOd: n.jenOd || '', dnuZpet: Number(n.dnuZpet || 7),
               overitCertifikat: n.overitCertifikat !== false };
    }
    async function stahni(volby) {
      volby = volby || {};
      const n = nastaveniPosty();
      if (!n.zapnuto) return { ok: false, popis: 'downloading is switched off' };
      if (!n.host || !n.user || !n.pass) return { ok: false, popis: 'the mailbox is not set up' };
      const fronta = DEMO.ukazkovaPosta || [];
      const od = Number(db.nastaveniVse().demoPostaDalsi) || 0;
      const davka = volby.znovu ? [] : fronta.slice(od, od + NAJEDNOU);
      davka.forEach(z => {
        const kandidatId = db.uid();
        const data = JSON.parse(JSON.stringify(z.data || {}));
        data.podklad = db.pridejPodklad({ kandidat: kandidatId, nazev: z.soubor || 'e-mail text', typ: 'text/plain',
          odesilatel: z.odesilatel || '', predmet: z.predmet || '', text: z.text || z.predmet || '', obsah: null });
        db.pridejKandidata({ id: kandidatId, odesilatel: z.odesilatel || '', predmet: z.predmet || '', soubor: z.soubor || '', data });
      });
      if (davka.length) db.ulozNastaveni('demoPostaDalsi', od + davka.length);
      db.ulozNastaveni('postaPosledni', { kdy: db.ted(), ok: true, novych: davka.length, prohlednuto: davka.length, znovu: !!volby.znovu });
      return { ok: true, novych: davka.length, prohlednuto: davka.length, znovuProhlednuto: 0 };
    }
    module.exports = { stahni, spustPravidelne: function () {}, nastaveniPosty };
  });

  /* ---------- reading uploaded files ----------
     The real server reads orders from PDF, Word, Excel and e-mails. The demo
     recognises only the prepared sample orders (DEMO.ukazkoveObjednavky)
     and loads the stock from a CSV file. */
  DEMO.modul('./cteni.js', function (require, module) {
    const TEXT_JEN_UKAZKY = 'The demo reads only the prepared sample orders — it does not recognise your own files. Use a sample, or fill in the order by hand.';
    async function nactiSoubor({ nazev, buffer, text }) {
      let obsah = '';
      try { obsah = buffer ? DEMO.textZBajtu(buffer) : String(text || ''); } catch (e) {}
      const u = (DEMO.ukazkoveObjednavky || []).find(x => x.znacka && obsah.indexOf(x.znacka) > -1);
      if (!u) throw new Error(TEXT_JEN_UKAZKY);
      const objednavka = JSON.parse(JSON.stringify(u.objednavka));
      objednavka.plnyText = obsah;
      return { objednavka, podklad: { nazev: buffer ? nazev : 'pasted text', typ: 'text/plain', text: obsah, obsah: buffer || null } };
    }
    /* CSV → rows. The delimiter is a semicolon, comma or tab; quotes follow Excel conventions. */
    function radkyCsv(obsah, maxRadku) {
      const prvni = obsah.split(/\r?\n/, 1)[0] || '';
      const odd = [';', '\t', ','].sort((a, b) => prvni.split(b).length - prvni.split(a).length)[0];
      const radky = [];
      let radek = [], bunka = '', vUvozovkach = false;
      for (let i = 0; i < obsah.length; i++) {
        const c = obsah[i];
        if (vUvozovkach) {
          if (c === '"' && obsah[i + 1] === '"') { bunka += '"'; i++; }
          else if (c === '"') vUvozovkach = false;
          else bunka += c;
        } else if (c === '"') vUvozovkach = true;
        else if (c === odd) { radek.push(bunka); bunka = ''; }
        else if (c === '\n' || c === '\r') {
          if (c === '\r' && obsah[i + 1] === '\n') i++;
          radek.push(bunka); bunka = '';
          if (radek.some(x => x !== '')) radky.push(radek);
          radek = [];
          if (maxRadku && radky.length > maxRadku) break;
        } else bunka += c;
      }
      radek.push(bunka);
      if (radek.some(x => x !== '')) radky.push(radek);
      return radky;
    }
    async function nactiTabulku({ nazev, buffer, maxRadku }) {
      if (!/\.csv$/i.test(String(nazev || '')))
        throw new Error('The demo imports stock only from CSV files — use the sample stock file.');
      return radkyCsv(DEMO.textZBajtu(buffer).replace(/^﻿/, ''), maxRadku);
    }
    module.exports = { nactiSoubor, nactiTabulku };
  });

  /* sklad.js reads the file through this module only when it does not receive finished rows — in the demo it always receives them */
  DEMO.modul('./prilohy.js', function (require, module) {
    module.exports = { radkyTabulky: function () { throw new Error('The demo imports stock only from CSV files.'); } };
  });
})();
