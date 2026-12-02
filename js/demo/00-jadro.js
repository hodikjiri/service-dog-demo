/* Demo — core: modules, helpers and a small router.
   The demo has no server. Everything a server would otherwise do runs here
   in the browser over in-memory data (see 10-db.js) and is saved to localStorage.
   The demo files are plain scripts; each registers itself as a module
   and the others request it via require — just like on the real server. */
(function (root) {
  'use strict';
  const DEMO = root.DEMO = root.DEMO || {};

  /* ---------- modules ---------- */
  const tovarny = Object.create(null), hotove = Object.create(null);
  DEMO.modul = function (jmeno, tovarna) { tovarny[jmeno] = tovarna; delete hotove[jmeno]; };
  DEMO.require = function (jmeno) {
    if (hotove[jmeno]) return hotove[jmeno].exports;
    if (!tovarny[jmeno]) throw new Error('Demo: unknown module ' + jmeno);
    const m = hotove[jmeno] = { exports: {} };
    tovarny[jmeno](DEMO.require, m, m.exports);
    return m.exports;
  };

  /* ---------- helpers ---------- */
  const ZNAKY = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  DEMO.nahodne = function (delka, znaky) {
    znaky = znaky || ZNAKY;
    const b = new Uint8Array(delka);
    root.crypto.getRandomValues(b);
    let s = '';
    for (let i = 0; i < delka; i++) s += znaky[b[i] % znaky.length];
    return s;
  };
  DEMO.zBase64 = function (text) {
    const s = root.atob(String(text || '').replace(/\s+/g, ''));
    const b = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return b;
  };
  DEMO.naBase64 = function (bajty) {
    let s = '';
    for (let i = 0; i < bajty.length; i += 0x8000) s += String.fromCharCode.apply(null, bajty.subarray(i, i + 0x8000));
    return root.btoa(s);
  };
  DEMO.textZBajtu = function (bajty) { return new TextDecoder('utf-8').decode(bajty); };

  /* ---------- router ----------
     Written the same way as on the server: app.get('/api/x/:id', check, handler).
     obsluz({method, url, body, cookies}) returns {stav, hlavicky, telo, cookies}. */
  function vzorCesty(cesta) {
    const klice = [];
    const re = new RegExp('^' + cesta.replace(/:([A-Za-z_]+)/g, function (m, k) { klice.push(k); return '([^/]+)'; }) + '/?$', 'i');
    return function (p) {
      const m = re.exec(p);
      if (!m) return null;
      const params = {};
      klice.forEach(function (k, i) { try { params[k] = decodeURIComponent(m[i + 1]); } catch (e) { params[k] = m[i + 1]; } });
      return params;
    };
  }
  function vytvorRouter() {
    const vrstvy = [];
    const app = {};
    ['get', 'post', 'put', 'delete'].forEach(function (metoda) {
      app[metoda] = function (cesta) {
        vrstvy.push({ metoda: metoda.toUpperCase(), shoda: vzorCesty(cesta), fns: Array.prototype.slice.call(arguments, 1) });
      };
    });
    app.use = function (a, b) {
      const predpona = typeof a === 'string' ? a : '';
      const fn = typeof a === 'string' ? b : a;
      vrstvy.push({ metoda: null, fns: [fn],
        shoda: function (p) { return (!predpona || p === predpona || p.indexOf(predpona + '/') === 0) ? {} : null; } });
    };
    app.obsluz = function (z) {
      return new Promise(function (hotovo) {
        const adresa = String(z.url || '/');
        const otaznik = adresa.indexOf('?');
        const query = {};
        if (otaznik > -1) new URLSearchParams(adresa.slice(otaznik + 1)).forEach(function (v, k) { query[k] = v; });
        const req = { method: String(z.method || 'GET').toUpperCase(), path: otaznik > -1 ? adresa.slice(0, otaznik) : adresa,
                      query: query, body: z.body === undefined ? {} : z.body, cookies: Object.assign({}, z.cookies || {}),
                      headers: z.headers || {}, ip: 'demo', params: {} };
        const hlavicky = {}, cookies = {};
        let odeslano = false;
        function konec(telo) {
          if (odeslano) return;
          odeslano = true; res.headersSent = true;
          hotovo({ stav: res.statusCode, hlavicky: hlavicky, telo: telo, cookies: cookies });
        }
        const res = {
          statusCode: 200, headersSent: false,
          status: function (k) { res.statusCode = k; return res; },
          setHeader: function (k, v) { hlavicky[String(k).toLowerCase()] = String(v); return res; },
          getHeader: function (k) { return hlavicky[String(k).toLowerCase()]; },
          cookie: function (j, h) { cookies[j] = h; return res; },
          clearCookie: function (j) { cookies[j] = null; return res; },
          json: function (d) { if (!hlavicky['content-type']) hlavicky['content-type'] = 'application/json'; konec(JSON.stringify(d)); },
          send: function (d) { konec(d); },
          end: function () { konec(''); }
        };
        let iv = 0, ifn = 0, vrstva = null;
        function spust(f, chyba) {
          try {
            const r = chyba ? f(chyba, req, res, dal) : f(req, res, dal);
            if (r && typeof r.then === 'function') r.then(null, function (e) { dal(e || new Error('chyba')); });
          } catch (e) { dal(e || new Error('chyba')); }
        }
        function dal(chyba) {
          for (;;) {
            if (vrstva && ifn < vrstva.fns.length) {
              const f = vrstva.fns[ifn++];
              if (chyba ? f.length === 4 : f.length < 4) return spust(f, chyba);
              continue;
            }
            if (iv >= vrstvy.length) {
              if (chyba && root.console) root.console.error('[demo]', chyba);
              return res.status(chyba ? 500 : 404).json({ chyba: chyba ? 'Something went wrong on the server. Please try again.' : 'That address does not exist.' });
            }
            const v = vrstvy[iv++];
            vrstva = null;
            if (v.metoda && v.metoda !== req.method) continue;
            const params = v.shoda(req.path);
            if (!params) continue;
            if (v.metoda) req.params = params;
            vrstva = v; ifn = 0;
          }
        }
        dal();
      });
    };
    return app;
  }
  DEMO.modul('express', function (require, module) { module.exports = vytvorRouter; });
})(typeof globalThis !== 'undefined' ? globalThis : this);
