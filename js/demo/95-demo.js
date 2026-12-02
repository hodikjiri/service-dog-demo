/* Demo — elements that exist only in the demo:
   role buttons on the sign-in screen, the floating "Demo" panel with the reset button
   and the author link. The application itself is not changed; everything here is added
   to the page at run time. */
(function () {
  'use strict';
  const AUTOR = { jmeno: 'Jiří Hodík', odkaz: 'https://www.linkedin.com/in/jiri-hodik' };
  /* demo accounts: [e-mail, role name, what the role can do] */
  const UCTY = [
    ['spravce@demo.example', 'Manager', 'Everything, including the Manager console'],
    ['prijem@demo.example', 'Office', 'Orders, inbox, registry, stock'],
    ['technik@demo.example', 'Technician', 'Own jobs and service reports'],
    ['kukatko@demo.example', 'Viewer', 'Sees everything, changes nothing'],
    ['admin@demo.example', 'Admin', 'Manager with a protected account']
  ];
  const esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  const prvek = function (html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };
  const odkazAutora = '<a href="' + AUTOR.odkaz + '" target="_blank" rel="noopener">' + esc(AUTOR.jmeno) + '</a>';

  /* ---------- sign-in screen: one click per role ---------- */
  const panel = document.getElementById('pr-panel');
  if (panel) {
    const blok = prvek(
      '<div class="demo-vstup">'
      + '<div class="demo-vstup-titulek">Try the demo — choose a role</div>'
      + '<div class="demo-role">'
      + UCTY.map(function (u) { return '<button type="button" class="demo-rola" data-ucet="' + u[0] + '"><b>' + u[1] + '</b><span>' + esc(u[2]) + '</span></button>'; }).join('')
      + '</div>'
      + '<p class="demo-poznamka">Or sign in below. Every demo account uses the password <code>' + esc(DEMO.HESLO) + '</code> — you will need it again to open the Manager console.</p>'
      + '</div>');
    panel.insertBefore(blok, panel.firstChild);
    blok.addEventListener('click', function (e) {
      const b = e.target.closest ? e.target.closest('.demo-rola') : null;
      if (!b) return;
      const email = document.getElementById('pr-email'), heslo = document.getElementById('pr-heslo');
      email.value = b.dataset.ucet; heslo.value = DEMO.HESLO;
      [email, heslo].forEach(function (i) { i.dispatchEvent(new Event('input', { bubbles: true })); });
      document.getElementById('pr-tlacitko').click();
    });
    const karta = panel.closest('.vstup-karta');
    if (karta) karta.appendChild(prvek('<p class="demo-vstup-pata">A portfolio demo by ' + odkazAutora + '. All data are fictional and stay in your browser.</p>'));
  }

  /* ---------- forgotten password: the code appears on screen ----------
     The real server e-mails the one-time code. The fake server returns it in the response (demoKod);
     here the response is read on its way to the application and the code is shown above the form. */
  const fetchServeru = window.fetch;
  window.fetch = function (vstup) {
    const odpoved = fetchServeru.apply(this, arguments);
    const adresa = typeof vstup === 'string' ? vstup : (vstup && vstup.url) || '';
    if (adresa.indexOf('/api/obnova-hesla/zadost') > -1)
      odpoved.then(function (r) { return r.clone().json(); }).then(function (d) { ukazKod(d && d.ok, d && d.demoKod); }).catch(function () {});
    return odpoved;
  };
  function ukazKod(ok, kod) {
    const krok2 = document.getElementById('ob-krok2');
    if (!ok || !krok2) return;
    let el = document.getElementById('demo-kod');
    if (!el) { el = prvek('<p class="demo-poznamka" id="demo-kod" role="status"></p>'); krok2.parentNode.insertBefore(el, krok2); }
    el.innerHTML = kod ? 'Demo: no e-mail is sent. Your code is <code>' + esc(kod) + '</code>'
      : 'Demo: no e-mail is sent, and no demo account uses this address.';
  }

  /* ---------- floating "Demo" panel ---------- */
  const stitek = prvek(
    '<div class="demo-stitek" id="demo-stitek">'
    + '<div class="demo-panel" id="demo-panel" hidden>'
    + '<p><b>This is a demo.</b> Customers, devices and orders are fictional. There is no server: the whole application runs in your browser and your changes are saved only here.</p>'
    + '<p>Password for every demo account and for the Manager console: <code>' + esc(DEMO.HESLO) + '</code></p>'
    + '<p>E-mails are not really sent, and files are read only from the prepared samples.</p>'
    + '<div class="demo-akce"><button type="button" class="btn quiet sm" id="demo-reset">Reset demo data</button></div>'
    + '<p class="demo-autor">Built by ' + odkazAutora + '</p>'
    + '</div>'
    + '<button type="button" class="demo-stitek-tl" id="demo-stitek-tl" aria-expanded="false" aria-controls="demo-panel"><span class="demo-tecka" aria-hidden="true"></span>Demo</button>'
    + '</div>');
  document.body.appendChild(stitek);
  const tl = document.getElementById('demo-stitek-tl'), okno = document.getElementById('demo-panel');
  const prepni = function (otevrit) { okno.hidden = !otevrit; tl.setAttribute('aria-expanded', otevrit ? 'true' : 'false'); };
  tl.addEventListener('click', function () { prepni(okno.hidden); });
  document.addEventListener('click', function (e) { if (!okno.hidden && !stitek.contains(e.target)) prepni(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !okno.hidden) { prepni(false); tl.focus(); } });
  document.getElementById('demo-reset').addEventListener('click', function () {
    if (window.confirm('Reset the demo? Everything you changed will be discarded and the sample data will be restored.')) DEMO.reset();
  });

  /* ---------- prepared samples ----------
     The real server reads orders from PDF, Word or e-mail files and the stock from Excel. The demo has
     no such readers, so it offers prepared samples that go through the same screens and the same
     requests as a real file would. The buttons are added whenever the application draws the screen. */
  const ukazky = DEMO.ukazkoveObjednavky || [];
  function ukazkyObjednavek() {
    const drop = document.getElementById('drop');
    if (!drop || !ukazky.length || drop.parentNode.querySelector('.demo-ukazky')) return;
    const blok = prvek('<div class="demo-ukazky"><span>No order file at hand?</span>'
      + ukazky.map(function (u, i) { return '<button type="button" class="btn quiet sm" data-i="' + i + '">Load sample order ' + (i + 1) + '</button>'; }).join('')
      + '</div>');
    drop.parentNode.insertBefore(blok, drop.nextSibling);
    blok.addEventListener('click', function (e) {
      const b = e.target.closest ? e.target.closest('button[data-i]') : null;
      if (!b) return;
      document.getElementById('vloz-text').value = ukazky[Number(b.dataset.i)].text;
      document.getElementById('zpracuj').click();
    });
  }
  /* A sample stock file is built from the current stock: every part that is in stock (a part with
     a serial number missing from the file would be marked as missing), a larger quantity for the
     first few parts and three new parts — as if a delivery had arrived. */
  const NOVE_DILY = [['ND-3001', 'Battery pack 12 V 2.3 Ah', '', 1450, 4], ['ND-3002', 'Display module 5.7"', 'DM-48213', 8900, 1], ['ND-3003', 'Pressure sensor kit', '', 2350, 3]];
  async function ukazkovySklad() {
    const d = await window.api('/api/sklad?q=&stav=');
    const bunka = function (x) { const s = String(x == null ? '' : x); return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    let navyseno = 0;
    const radky = (d.dily || []).filter(function (x) { return x.stav === 'skladem'; }).map(function (x) {
      const vic = !x.sn && navyseno < 3 ? (navyseno++, 5) : 0;
      return [x.kod, x.nazev, x.sn, x.cena, x.sn ? 1 : Number(x.mnozstvi || 0) + vic];
    }).concat(NOVE_DILY);
    const csv = [['Code', 'Part name', 'Serial number', 'Price excl. VAT (CZK)', 'Quantity']].concat(radky)
      .map(function (r) { return r.map(bunka).join(';'); }).join('\r\n');
    window.nahledImportu(new File([csv], 'stock-sample.csv', { type: 'text/csv' }));
  }
  function ukazkaSkladu() {
    const nahrat = document.getElementById('sk-nahrat');
    if (!nahrat || document.getElementById('demo-sklad')) return;
    const b = prvek('<button type="button" class="btn quiet" id="demo-sklad">Load sample file</button>');
    nahrat.parentNode.insertBefore(b, nahrat.nextSibling);
    b.addEventListener('click', function () { ukazkovySklad().catch(function (e) { window.toast(String(e.message || e), { chyba: true }); }); });
  }
  new MutationObserver(function () { ukazkyObjednavek(); ukazkaSkladu(); }).observe(document.body, { childList: true, subtree: true });
})();
