/* Demo — wiring into the page.
   The application page is the same as in the real deployment and calls the server via
   fetch('/api/…'). Here fetch is wrapped: calls to /api/… are handled by the “server”
   in the browser (30-server.js), everything else goes on to the network.
   The data is kept in this browser's localStorage and is never sent anywhere. */
(function () {
  'use strict';
  const KLIC_STAV = 'service-dog-demo:stav', KLIC_REVIZE = 'service-dog-demo:revize', KLIC_RELACE = 'service-dog-demo:relace';

  /* the calculations shared with the page are global functions in the browser */
  DEMO.modul('./public/js/05-vypocty.js', function (require, module) { module.exports = window; });
  const db = DEMO.require('./db.js');
  const server = DEMO.require('./server.js');

  /* ---------- storage ---------- */
  const uloziste = {
    cti: function (k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    zapis: function (k, v) { try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    smaz: function (k) { try { window.localStorage.removeItem(k); } catch (e) {} }
  };
  let mojeRevize = '';
  let varovano = false;
  function ulozStav() {
    mojeRevize = String(Date.now()) + '-' + DEMO.nahodne(4);
    const ok = uloziste.zapis(KLIC_STAV, JSON.stringify({ verzeDat: DEMO.VERZE_DAT, stav: db.stavJson() })) && uloziste.zapis(KLIC_REVIZE, mojeRevize);
    if (!ok && !varovano) { varovano = true; console.warn('[demo] The data could not be saved to the browser — it stays only until the page is closed.'); }
    db.oznacCiste();
  }
  /* Loads the saved state; when there is none (or it is from another data version), sets up the default data. */
  function nactiStav() {
    let ulozeny = null;
    try { ulozeny = JSON.parse(uloziste.cti(KLIC_STAV) || 'null'); } catch (e) {}
    if (ulozeny && ulozeny.verzeDat === DEMO.VERZE_DAT && ulozeny.stav) {
      try { db.nactiStav(ulozeny.stav); mojeRevize = uloziste.cti(KLIC_REVIZE) || ''; return; } catch (e) {}
    }
    db.vyprazdni();
    DEMO.vychoziData(db);
    uloziste.smaz(KLIC_RELACE);
    ulozStav();
  }
  /* Another browser tab has changed the data in the meantime → take over its state. */
  function srovnejSJinouKartou() {
    const r = uloziste.cti(KLIC_REVIZE);
    if (r && r !== mojeRevize) nactiStav();
  }
  DEMO.reset = function () {
    [KLIC_STAV, KLIC_REVIZE, KLIC_RELACE].forEach(uloziste.smaz);
    window.location.reload();
  };

  /* ---------- calls to the “server” ---------- */
  let fronta = Promise.resolve();   // requests are handled one at a time, as on the server
  function zavolej(metoda, url, teloText) {
    const beh = fronta.then(async function () {
      srovnejSJinouKartou();
      let body;
      if (teloText) {
        try { body = JSON.parse(teloText); }
        catch (e) { return { stav: 400, hlavicky: { 'content-type': 'application/json' }, telo: JSON.stringify({ chyba: 'Invalid request data.' }) }; }
      }
      const token = uloziste.cti(KLIC_RELACE);
      const v = await server.app.obsluz({ method: metoda, url: url, body: body, cookies: token ? { relace: token } : {} });
      if ('relace' in v.cookies) { if (v.cookies.relace) uloziste.zapis(KLIC_RELACE, v.cookies.relace); else uloziste.smaz(KLIC_RELACE); }
      if (db.jeSpinave()) ulozStav();
      return v;
    });
    fronta = beh.then(null, function () {});
    return beh;
  }
  const jeApi = function (url) { return typeof url === 'string' && url.indexOf('/api/') === 0; };

  const puvodniFetch = window.fetch.bind(window);
  window.fetch = function (vstup, volby) {
    const url = typeof vstup === 'string' ? vstup : (vstup && vstup.url) || '';
    if (!jeApi(url)) return puvodniFetch(vstup, volby);
    volby = volby || {};
    return zavolej(volby.method || 'GET', url, typeof volby.body === 'string' ? volby.body : '').then(function (v) {
      return new Response(v.telo, { status: v.stav, headers: v.hlavicky });
    });
  };
  if (navigator.sendBeacon) {
    const puvodniBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (url, data) {
      if (!jeApi(url)) return puvodniBeacon(url, data);
      zavolej('POST', url, typeof data === 'string' ? data : '');
      return true;
    };
  }
  /* Links for downloading a file from the server (the original source document of an order). */
  document.addEventListener('click', function (e) {
    const a = e.target && e.target.closest ? e.target.closest('a[href^="/api/"]') : null;
    if (!a) return;
    e.preventDefault();
    window.fetch(a.getAttribute('href')).then(async function (r) {
      if (!r.ok) return;
      const m = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') || '');
      const odkaz = document.createElement('a');
      odkaz.href = URL.createObjectURL(await r.blob());
      odkaz.download = m ? m[1] : 'file';
      document.body.appendChild(odkaz); odkaz.click(); odkaz.remove();
      setTimeout(function () { URL.revokeObjectURL(odkaz.href); }, 10000);
    });
  });

  nactiStav();
  server.poStartu().then(function () { if (db.jeSpinave()) ulozStav(); }, function () {});
})();
