/* motiv.js — light / dark appearance (4.10.0).
   Loaded in <head> before the page is rendered, so the light version does not flash.
   The choice is remembered in this browser (localStorage): 'system' (default), 'svetly', 'tmavy'.
   The colours themselves are in styl.css (light-dark() according to color-scheme). */
(function () {
  'use strict';
  var KLIC = 'servis-motiv';
  var BARVA = { svetly: '#F4F6F7', tmavy: '#12191F' };

  function platna(v) { return v === 'svetly' || v === 'tmavy' ? v : 'system'; }
  function cti() { try { return platna(localStorage.getItem(KLIC)); } catch (e) { return 'system'; } }

  /* Colour of the browser bar on a phone: according to the choice, otherwise according to the system (media in <meta>). */
  function lista(v) {
    var meta = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < meta.length; i++) {
      var m = meta[i];
      if (!m.hasAttribute('data-puvodni')) m.setAttribute('data-puvodni', m.getAttribute('content'));
      m.setAttribute('content', v === 'system' ? m.getAttribute('data-puvodni') : BARVA[v]);
    }
  }
  function pouzij(v) {
    var r = document.documentElement;
    if (v === 'system') r.removeAttribute('data-motiv'); else r.setAttribute('data-motiv', v);
    lista(v);
  }

  window.motivVolba = cti;
  window.motivPodporovan = function () {
    return !!(window.CSS && CSS.supports && CSS.supports('color', 'light-dark(#000,#fff)'));
  };
  window.nastavMotiv = function (v) {
    v = platna(v);
    try { if (v === 'system') localStorage.removeItem(KLIC); else localStorage.setItem(KLIC, v); } catch (e) {}
    pouzij(v);
  };

  pouzij(cti());
  /* A change in another tab of the same browser takes effect here at once too. */
  window.addEventListener('storage', function (e) { if (e.key === KLIC) pouzij(cti()); });
})();
