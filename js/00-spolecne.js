/* 00-spolecne.js — application state, helper functions, sign-in, loading and saving
   Part of the Service dog application. All files in the js/ folder
   share one global scope and are loaded in the order given by the number in their name. */


/* ---- default data ---- */
function vychoziData(){
  return {
    seq: {},
    objednavky: [],
    nastaveni: {
      hodinovaSazba: 950,
      sazbaKm: 14,
      koeficient: 1.25,          // conversion of straight-line distance to road km
      emailServis: '',           // service lead — receives the notifications
      upozornitVrchniho: true,   // email to the service lead when an order is created
      upozornitTechnika: true,   // email to the technician when a job is assigned
      firmy: {
        MEDORYX: {nazev:'Medoryx s.r.o.', adresa:'', ico:'', dic:'', telefon:'', email:'', vyjezd:'Praha'}
      }
    }
  };
}

/* ---- helpers ---- */
let S = vychoziData();
const $ = function(s){return document.querySelector(s);};
function bez(s){return (s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();}
/* Also escapes the apostrophe (&#39;), so the text can be safely placed into an attribute in single quotes. */
function esc(s){return (s==null?'':String(s)).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
/* Singular or plural by count: sklonuj(1,'order','orders','orders') → "order", anything else → "orders".
   The signature keeps three word forms (the Czech original needed them); English uses the first for
   exactly 1 and the last otherwise. Returns only the word; the caller adds the number (n+' '+sklonuj(n,…)). */
function sklonuj(n,jedna,dve,pet){
  return Math.abs(Number(n))===1 ? jedna : pet;
}
/* Whole number with thousands separated by a comma: 2100 → "2,100". */
function cisloTisice(n){ return String(Math.round(Number(n)||0)).replace(/\B(?=(\d{3})+(?!\d))/g,','); }
/* Date formats used across the app: "30 Nov 2026" and "30 Nov 2026, 14:05". */
const MESICE=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const FORMAT_DATA={day:'numeric',month:'short',year:'numeric'};
const FORMAT_DATA_CASU={day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'};
/* The id is drawn from cryptographic randomness when the browser supports it. The earlier
   7 characters from Math.random() were too short — with several users two
   orders could land on the same id and the server would silently merge them. */
function uid(){
  if(window.crypto&&crypto.randomUUID) return crypto.randomUUID().replace(/-/g,'').slice(0,16);
  return Math.random().toString(36).slice(2,10)+Math.random().toString(36).slice(2,10);
}

/* ---- what is pending and waiting to be saved ----
   Only what has actually changed is sent to the server. Previously the whole
   application state went with every save — anyone could thereby overwrite the settings or
   the provider list by mistake with an old copy they happened to have loaded in the window. */
const ZMENENE=new Set();                                   // ids of changed orders
const ZMENA={seq:false};
function oznacZmenu(o){ if(o&&o.id&&!jenCteni()) ZMENENE.add(o.id); }
/* Providers have been saved one by one since 4.5 — only what has
   changed is sent, and deletion only deliberately. Previously the whole list went and an older copy
   from a colleague's window thereby deleted newly created providers. */
const ZMENENI_POSK=new Set(), SMAZANI_POSK=new Set();
function oznacPoskytovatele(p){ if(p&&p.id&&!jenCteni()){ ZMENENI_POSK.add(p.id); SMAZANI_POSK.delete(p.id); } }
function oznacSmazaniPoskytovatele(id){ if(id&&!jenCteni()){ SMAZANI_POSK.add(id); ZMENENI_POSK.delete(id); } }
/* Settings (rates, notifications, headers) have not been sent through this queue since 4.8.0 —
   they are saved directly in the manager console (ulozNastaveniKonzole in 72-konzole.js). */
/* “Load backup” may make the server return deleted orders too — an ordinary save may not. */
let OBNOVA_ZALOHY=false;
function nekoKUlozeni(){ return !!(ZMENENE.size||ZMENENI_POSK.size||SMAZANI_POSK.size||ZMENA.seq); }
function kc(n){return 'CZK '+(Math.round((n||0)*100)/100).toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2});}
function den(d){if(!d)return '—';const p=String(d).slice(0,10).split('-');if(p.length<3)return String(d);return Number(p[2])+' '+(MESICE[Number(p[1])-1]||p[1])+' '+p[0];}
/* ---- notifications (toast) ----
   A new notification cancels the timer of the previous one (before, the second vanished after a fraction of a second).
   An ordinary one disappears after 2.5 s + 40 ms per character of text; an error stays until the
   person closes it with the cross. An error is whatever the caller flags ({chyba:true})
   and texts that speak of a failure. */
let TOAST_CASOVAC=null;
const TOAST_JE_CHYBA=/could not|couldn.t|failed|unable|refused|unavailable|too large|^error/i;
function zavriToast(){
  const el=document.getElementById('toast'); if(!el) return;
  clearTimeout(TOAST_CASOVAC); TOAST_CASOVAC=null;
  el.classList.remove('on','chyba');
  const zb=el.querySelector('.toast-zavrit'); if(zb) zb.hidden=true;
}
function toast(t,volby){
  const el=document.getElementById('toast'); if(!el) return;
  const text=String(t==null?'':t);
  const chyba=(volby && volby.chyba!==undefined) ? !!volby.chyba : TOAST_JE_CHYBA.test(text);
  clearTimeout(TOAST_CASOVAC); TOAST_CASOVAC=null;
  let zt=el.querySelector('.toast-text'), zb=el.querySelector('.toast-zavrit');
  if(!zt){
    el.textContent='';
    zt=document.createElement('span'); zt.className='toast-text'; el.appendChild(zt);
    zb=document.createElement('button'); zb.type='button'; zb.className='toast-zavrit'; zb.setAttribute('aria-label','Close message'); zb.textContent='×'; zb.hidden=true;
    el.appendChild(zb);
  }
  zt.textContent=text;
  zb.hidden=!chyba;
  el.classList.toggle('chyba',chyba);
  el.setAttribute('role',chyba?'alert':'status');
  el.classList.add('on');
  if(!chyba) TOAST_CASOVAC=setTimeout(zavriToast,2500+text.length*40);
}
function toastChyba(t){ toast(t,{chyba:true}); }
/* Text of a failure message: a connection error is reported on its own (it already contains an explanation),
   other errors get an introduction. */
function textChyby(uvod,e){
  const z=(e&&e.message)||'';
  return (e&&e.sit) ? z : (uvod+': '+z);
}

/* ---- saving (works in the browser and in the preview) ---- */
/* The data lives on the server, not in the browser. The application talks to the server
   through /api/… addresses — that is why several people can work with it at once. */
let JA = null;
let ULOZ_BEZI = false, ULOZ_ZNOVU = false, ULOZ_CEKAJICI = [];

/* ---- role of the signed-in person ----
   spravce … sees and may do everything
   prijem  … orders and registry, without the overall overview
   technik … only their own orders and only switching the status
   admin   … like spravce, only the admin may change their own account (4.11.0)
   kukatko … sees the same as spravce but changes nothing (4.11.0)
   jeSpravce() says WHAT IS SHOWN — so it applies to admin and viewer too.
   What may be changed is guarded by jenCteni() (02-jen-cteni.js) and above all by the server. */
function jeSpravce(){ return !!(JA && (JA.role==='spravce' || JA.role==='admin' || JA.role==='kukatko')); }
function jeAdmin(){   return !!(JA && JA.role==='admin'); }
function jenCteni(){  return !!(JA && JA.role==='kukatko'); }
function jePrijem(){  return !!(JA && JA.role==='prijem'); }
function jeTechnik(){ return !!(JA && JA.role==='technik'); }

/* Service technicians — accounts with the “technik” role. The server sends them together
   with the rest of the data, a separate list in the settings is no longer kept. */
let TECHNICI = [];
function technikPodleId(id){ return TECHNICI.find(function(t){return t.id===id;}) || null; }
/* The name shown on an order: the current account name takes precedence,
   so a rename is reflected immediately; old orders keep the stored one. */
function jmenoTechnika(o){
  const t=o.technikId?technikPodleId(o.technikId):null;
  return t ? t.jmeno : (o.technik||'');
}
function mojeFirma(){ return (JA && JA.firma) || ''; }
const NAZVY_ROLI = {admin:'Admin', spravce:'Manager', prijem:'Office', technik:'Technician', kukatko:'Viewer · read-only'};

/* The demo has a single company (the service supplier). */
const FIRMA='MEDORYX';
/* Which companies the user may set on an order. */
function dostupneFirmy(){
  return [FIRMA];
}

/* Hides the parts of the application the user has no right to. */
function nastavPravaUI(){
  /* Only the manager sees the overall table of all jobs. */
  const povolene = jeTechnik() ? ['seznam','nastaveni']
                 : jeSpravce() ? ['nastenka','seznam','prehled','nova','mail','poskytovatele','pristroje','sklad','btk','nastaveni']
                 : ['nastenka','seznam','nova','mail','poskytovatele','pristroje','sklad','btk','nastaveni'];
  /* the viewer creates nothing */
  if(jenCteni()) povolene.splice(povolene.indexOf('nova'),1);
  if(typeof zapniJenCteni==='function') zapniJenCteni();
  document.querySelectorAll('nav button').forEach(function(b){
    b.style.display = povolene.indexOf(b.dataset.view)>-1 ? '' : 'none';
  });
  /* A group in the side panel with no button left is hidden together with its heading
     (a technician thus sees only “Work”). */
  document.querySelectorAll('nav .nav-blok').forEach(function(bl){
    const vidim=Array.prototype.some.call(bl.querySelectorAll('button'),function(b){return b.style.display!=='none';});
    bl.style.display = vidim ? '' : 'none';
  });
  const s=document.querySelector('nav button[data-view=seznam] .nav-text');
  if(s) s.textContent = jeTechnik() ? 'My jobs' : 'Orders';
}

const TEXT_SIT='Server unavailable — changes stay in the browser and will be saved automatically.';
const MAX_SOUBOR_MB=30;      // at most 30 MB per file (the server refuses more; the browser checks before sending)
async function api(cesta, volby, opakovano){
  /* Another user signed in: the page is just reloading and nothing from the original
     tab may be sent to the server any more. */
  if(JINY_UZIVATEL) return new Promise(function(){});
  /* Viewer (4.11.0): a request that would change something is not even sent — the server would refuse it. */
  if(typeof jenCteniOdmitne==='function' && jenCteniOdmitne(cesta, volby)){
    const e=new Error(TEXT_JEN_CTENI); e.odpoved={kod:'jen_cteni'}; e.stav=403; throw e;
  }
  let r;
  try{
    r = await fetch(cesta, Object.assign({
      headers:{'Content-Type':'application/json'},
      credentials:'same-origin'
    }, volby||{}));
  }catch(x){
    /* connection outage (TypeError from fetch) — never the browser's raw “Failed to fetch” */
    const e=new Error(TEXT_SIT); e.sit=true; throw e;
  }
  /* Every response from the manager console carries the time when the console locks (4.8.0). */
  const konecKonzole=r.headers.get('X-Konzole-Do');
  if(konecKonzole && typeof nastavKonecKonzole==='function') nastavKonecKonzole(konecKonzole);
  if(!r.ok){
    let z; try{ z=await r.json(); }catch(x){ z={}; }
    /* Locked console (4.8.0): a password dialog over the application, work in progress stays;
       after unlocking the request is repeated. Cancelling the dialog leaves the console. */
    if(r.status===403 && z.kod==='konzole' && !opakovano && typeof pockejNaKonzoli==='function'){
      try{ await pockejNaKonzoli(); }
      catch(x){
        if(typeof vKonzoli==='function' && vKonzoli()){ renderNastaveni(); prepni('nastaveni'); }
        const e=new Error(x.message); e.odpoved=z; e.stav=403; throw e;
      }
      return api(cesta, volby, true);
    }
    if(r.status===401 && cesta!=='/api/prihlaseni'){
      if(JA && !opakovano){
        /* The sign-in expired while running: the application stays as it is, a sign-in window appears over it
           and after the same user signs in the request is repeated.
           (If someone else signs in, the page reloads and this never returns.) */
        await pockejNaPrihlaseni();
        return api(cesta, volby, true);
      }
      /* the application has not started yet — the full sign-in screen */
      if(!JA) zobrazPrihlaseni();
    }
    const text = z.chyba || (r.status===413 ? 'The file or data is too large (at most about '+MAX_SOUBOR_MB+' MB).'
                          : r.status===401 ? 'Your sign-in has expired — please sign in again.'
                          : 'The server responded with error '+r.status+'.');
    const e=new Error(text); e.odpoved=z; e.stav=r.status; throw e;
  }
  return r.json();
}

/* ================= sign-in expiry (V5) ================= */
let PRIHLASENI_CEKA=null;     // {slib, ok} — while the sign-in window is open
let JINY_UZIVATEL=false;      // after someone else signs in: the page reloads
let BEZ_OCHRANY_ODCHODU=false;
/* All requests that hit a 401 wait for one shared sign-in. */
function pockejNaPrihlaseni(){
  if(PRIHLASENI_CEKA) return PRIHLASENI_CEKA.slib;
  let ok; const slib=new Promise(function(a){ ok=a; });
  PRIHLASENI_CEKA={slib:slib, ok:ok};
  ukazPrihlaseniOkno();
  return slib;
}
function ukazPrihlaseniOkno(){
  const okno=document.getElementById('prihlaseni-okno'); if(!okno) return;
  document.getElementById('pro-email').value=(JA&&JA.email)||'';
  document.getElementById('pro-heslo').value='';
  document.getElementById('pro-chyba').textContent='';
  ukazSpojeni(false,'sign-in expired');
  otevriDialog(okno,{vychozi:'#pro-heslo'});     // no zavri: Esc does not close the window, the user has to sign in
}
async function prihlasOknem(){
  const okno=document.getElementById('prihlaseni-okno');
  const chyba=document.getElementById('pro-chyba');
  const tl=document.getElementById('pro-tlacitko');
  const email=document.getElementById('pro-email').value.trim();
  const heslo=document.getElementById('pro-heslo').value;
  if(!email||!heslo){ chyba.textContent='Enter both email and password.'; return; }
  chyba.textContent=''; tl.disabled=true; tl.textContent='Signing in…';
  try{
    const d=await api('/api/prihlaseni',{method:'POST',body:JSON.stringify({email:email,heslo:heslo})});
    document.getElementById('pro-heslo').value='';
    if(JA && d && d.id===JA.id){
      /* the same user — pending saves are repeated and the application continues */
      const c=PRIHLASENI_CEKA; PRIHLASENI_CEKA=null;
      zavriDialog(okno);
      ukazSpojeni(true);
      toast('Sign-in restored — continuing.');
      if(c) c.ok();
    }else{
      prepniNaJinehoUzivatele();
    }
  }catch(e){
    chyba.textContent=e.message||'Sign-in failed.';
  }finally{
    tl.disabled=false; tl.textContent='Sign in';
  }
}
/* Someone else signed in in the same tab: nothing the previous user was typing may be sent through their account.
   The queues and drafts are discarded and the page reloads. */
function smazRozepsane(){
  try{
    const klice=[]; for(let i=0;i<sessionStorage.length;i++){ const k=sessionStorage.key(i); if(k && k.indexOf('rozepsano:')===0) klice.push(k); }
    klice.forEach(function(k){ sessionStorage.removeItem(k); });
  }catch(e){}
}
function zahodFronty(){
  ZMENENE.clear(); ZMENENI_POSK.clear(); SMAZANI_POSK.clear();
  ZMENA.seq=false; OBNOVA_ZALOHY=false;
}
function prepniNaJinehoUzivatele(){
  JINY_UZIVATEL=true;
  zahodFronty();
  smazRozepsane();
  if(OBNOVA) clearInterval(OBNOVA);
  try{ sessionStorage.setItem('hlaska-po-nacteni','Another user signed in — the previous user’s unsaved changes were discarded and the page was reloaded.'); }catch(e){}
  BEZ_OCHRANY_ODCHODU=true;
  location.reload();
}
/* Message stored before the page reload (another user, sign-out). */
function ukazHlaskuPoNacteni(){
  let h='';
  try{ h=sessionStorage.getItem('hlaska-po-nacteni')||''; sessionStorage.removeItem('hlaska-po-nacteni'); }catch(e){}
  if(h) toast(h,{chyba:true});
}

async function nacti(){
  const d = await api('/api/stav');
  const v = vychoziData();
  S = {
    seq: d.seq||{},
    objednavky: (d.objednavky||[]).map(prevedNaV4),
    poskytovatele: d.poskytovatele||[],
    poskytovateleZmena: d.poskytovateleZmena||'',
    pocetPristroju: d.pocetPristroju||{},
    nastaveni: nastaveniSVychozimi(d.nastaveni)
  };
  JA = d.ja||null;
  TECHNICI = d.technici||[];
  KANDIDATI_SERVER = d.kandidati||[];
  POSTA_STAV = d.posta||null;
  ODESILANI_STAV = d.odesilani||null;
  ukazKdoJsem();
  prepoctiSkrytCeny();
  if(typeof obnovDatalisty==='function') obnovDatalisty();
}
/* The “no prices in the report” flag is recalculated after every data refresh (C3: prepocitejSkrytCeny).
   It is called defensively — the function may not exist — and only in the office. */
function prepoctiSkrytCeny(){
  if(jeTechnik()) return;
  if(typeof prepocitejSkrytCeny==='function'){ try{ prepocitejSkrytCeny(); }catch(e){} }
}

/* Default settings completed with what came from the server (company headers field by field). */
function nastaveniSVychozimi(n){
  const v=vychoziData().nastaveni; n=n||{};
  const ven=Object.assign({}, v, n);
  ven.firmy={};
  Object.keys(Object.assign({}, v.firmy, n.firmy||{})).forEach(function(f){ ven.firmy[f]=Object.assign({}, v.firmy[f]||{}, (n.firmy||{})[f]||{}); });
  return ven;
}
/* The provider list from the server — local edits in progress that have not been sent yet
   and a new empty row in the Providers tab are kept. */
function prevezmiPoskytovatele(seznam,zmena){
  const mistni={}; (S.poskytovatele||[]).forEach(function(p){ mistni[p.id]=p; });
  const nove=seznam.filter(function(p){ return !SMAZANI_POSK.has(p.id); })
    .map(function(p){ return (ZMENENI_POSK.has(p.id)&&mistni[p.id]) ? mistni[p.id] : p; });
  const ma={}; nove.forEach(function(p){ ma[p.id]=true; });
  (S.poskytovatele||[]).forEach(function(p){
    if(ma[p.id]) return;
    if(p._novy) nove.unshift(p); else if(ZMENENI_POSK.has(p.id)) nove.push(p);
  });
  S.poskytovatele=nove;
  if(zmena!==undefined) S.poskytovateleZmena=zmena||'';
  if(typeof obnovDatalisty==='function') obnovDatalisty();
}

async function uloz(){
  /* While a previous save is running, we wait for the next round and the caller
     gets its result — previously it returned “done” at once, even though the change
     was only being saved (and perhaps failed). */
  if(jenCteni()) return false;   // the viewer saves nothing, their change queue is always empty
  if(ULOZ_BEZI){ ULOZ_ZNOVU=true; return new Promise(function(ok,ne){ ULOZ_CEKAJICI.push({ok:ok,ne:ne}); }); }
  ULOZ_BEZI=true;
  /* A snapshot of what is being sent. The change queue is emptied at once — if
     someone manages another edit during the save, it goes into the next round.
     If the save fails, the snapshot goes back into the queue. */
  const posilamId=Array.from(ZMENENE);
  const posk=Array.from(ZMENENI_POSK), smaz=Array.from(SMAZANI_POSK);
  const seq=ZMENA.seq, obnova=OBNOVA_ZALOHY;
  const objednavky=S.objednavky.filter(function(o){return ZMENENE.has(o.id);});
  ZMENENE.clear(); ZMENENI_POSK.clear(); SMAZANI_POSK.clear();
  ZMENA.seq=false; OBNOVA_ZALOHY=false;
  try{
    const telo={objednavky:objednavky};
    if(posk.length) telo.poskytovateleZmeny=S.poskytovatele.filter(function(p){return posk.indexOf(p.id)>-1 && !p._novy;});   // a row being typed in the Providers tab
    if(smaz.length) telo.poskytovateleSmazat=smaz;
    if(seq) telo.seq=S.seq;
    if(obnova) telo.obnovaZalohy=true;
    const v = await api('/api/ulozit',{method:'POST',body:JSON.stringify(telo)});
    (v.ulozene||[]).forEach(function(u){
      const o=S.objednavky.find(function(x){return x.id===u.id;});
      if(o) prevezmiZeServeru(o,u);
    });
    if(v.odmitnute && v.odmitnute.length){
      /* Someone has deleted the order in the meantime — it disappears from the browser too (4.5). */
      const smazane=v.odmitnute.filter(function(x){return x.smazana;}).map(function(x){return x.id;});
      if(smazane.length) S.objednavky=S.objednavky.filter(function(o){return smazane.indexOf(o.id)<0;});
      toast(v.odmitnute[0].chyba || 'The server refused to save some of the changes.');
    }
    if(Array.isArray(v.poskytovatele)){
      prevezmiPoskytovatele(v.poskytovatele,v.poskytovateleZmena);
      /* a provider change (mainly “no prices in the report”) is reflected in the orders at once */
      prepoctiSkrytCeny();
    }
    if(v.nastaveni) S.nastaveni=nastaveniSVychozimi(v.nastaveni);
    /* The server will not let a provider with devices in the registry be deleted —
       we take its list back, so the browser does not show something different. */
    if(v.poskytovateleOdmitnuti){
      toast(v.poskytovateleOdmitnuti);
      const vp=document.getElementById('v-poskytovatele');
      if(vp && !vp.classList.contains('hidden') && typeof renderPoskytovatele==='function') renderPoskytovatele();
    }
    if(v.konflikty && v.konflikty.length){
      // someone else has changed the same order in the meantime — we take their version
      v.konflikty.forEach(function(cizi){
        const i=S.objednavky.findIndex(function(o){return o.id===cizi.id;});
        if(i>-1) S.objednavky[i]=cizi;
      });
      toast('Note: someone else edited the order in the meantime. Their version has been loaded.');
      renderSeznam();
    }
    ukazSpojeni(true);
    return v;
  }catch(e){
    /* it failed — the changes go back into the queue for the next attempt
       (whatever has changed again in the meantime takes precedence) */
    posilamId.forEach(function(id){ZMENENE.add(id);});
    posk.forEach(function(id){ if(!SMAZANI_POSK.has(id)) ZMENENI_POSK.add(id); });
    smaz.forEach(function(id){ if(!ZMENENI_POSK.has(id)) SMAZANI_POSK.add(id); });
    ZMENA.seq=ZMENA.seq||seq;
    OBNOVA_ZALOHY=OBNOVA_ZALOHY||obnova;
    ukazSpojeni(false, e.message);
    toast(textChyby('Saving to the server failed',e),{chyba:true});
    throw e;
  }finally{
    ULOZ_BEZI=false;
    if(ULOZ_ZNOVU){
      ULOZ_ZNOVU=false;
      const cekajici=ULOZ_CEKAJICI; ULOZ_CEKAJICI=[];
      setTimeout(function(){
        uloz().then(function(v){ cekajici.forEach(function(c){c.ok(v);}); },
                    function(e){ cekajici.forEach(function(c){c.ne(e);}); });
      },150);
    }
  }
}

/* Saves a new order (the New order form, a candidate from the inbox).
   Returns true when the server really accepted it. If not, the order is
   removed from the queue — previously it stayed in it, the form stayed filled in
   and the next click on Save created a second one; after the connection came back there were two.
   The id and number are kept by the caller, so a repeated attempt saves the same order
   (and if the server did save it the first time after all, it just overwrites it). (4.5) */
async function ulozNovouObjednavku(o){
  S.objednavky=S.objednavky.filter(function(x){return x.id!==o.id;});
  S.objednavky.push(o); oznacZmenu(o);
  function vyjmi(){ S.objednavky=S.objednavky.filter(function(x){return x!==o;}); ZMENENE.delete(o.id); }
  let v;
  try{ v=await uloz(); }catch(e){ vyjmi(); return false; }   // the message was already shown by uloz()
  const odm=((v&&v.odmitnute)||[]).find(function(x){return x.id===o.id;});
  if(odm){ vyjmi(); toast('Order not saved: '+odm.chyba); return false; }
  if(!((v&&v.ulozene)||[]).some(function(x){return x.id===o.id;})){ vyjmi(); toast('Order not saved — please try again.'); return false; }
  return true;
}

/* Hourly rate by job type: training has its own (Settings →
   Default rates), empty = the same as service. */
function sazbaProDruh(druh){
  return (druh==='skoleni' && Number(S.nastaveni.sazbaSkoleni)>0) ? Number(S.nastaveni.sazbaSkoleni) : S.nastaveni.hodinovaSazba;
}

/* What the browser takes over from the server after a save: the version, completion time,
   billed hours (calculated from the service time), the link to the provider
   and the devices' links to the registry including the serial number conflict warning.
   The browser calculates none of this itself — the server is the single source of truth. */
function prevezmiZeServeru(o,u){
  if(!o||!u) return;
  /* The server may assign a different number to a new order than the browser sent
     (a colleague took the number in the meantime, or the browser had none) — the server's applies. */
  if(typeof u.cislo==='string' && u.cislo && u.cislo!==o.cislo){
    o.cislo=u.cislo;
    if(typeof NOVA_REZERVA!=='undefined' && NOVA_REZERVA && NOVA_REZERVA.id===o.id) NOVA_REZERVA.cislo=u.cislo;
  }
  if(u.verze) o._verze=u.verze;
  if('dokonceno' in u) o.dokonceno=u.dokonceno;
  if(typeof u.hodiny==='number'){ o.ceny=o.ceny||{}; o.ceny.hodiny=u.hodiny; }
  if(typeof u.poskytovatelId==='string') o.poskytovatelId=u.poskytovatelId;
  if(Array.isArray(u.pristroje)){
    prevedNaV4(o);
    u.pristroje.forEach(function(x,i){
      const p=o.pristroje[i]; if(!p) return;
      p.pristrojId=x.pristrojId||'';
      if(x.kolize) p.kolize=x.kolize; else delete p.kolize;
      if(x.btkPristi!==undefined) p.prace.btk.pristi=x.btkPristi||'';
      if(Array.isArray(x.dily)) p.prace.dily=x.dily.map(function(d){
        const dil={skladId:d.skladId||'',nazev:d.nazev||'',sn:d.sn||'',mnozstvi:d.mnozstvi||1};
        /* A technician does not receive part prices — the “cena” key is not created for them (otherwise printing
           and totals would count from zeros and ignore the total from the server), 4.6.0. */
        if('cena' in d && !jeTechnik()) dil.cena=d.cena||0;
        return dil;
      });
    });
  }
}

/* periodic fetching of colleagues' changes */
let OBNOVA=null, OBNOVA_PROBIHA=null, OBNOVA_NA_POZADI_NAPOJENA=false;
/* May a refresh happen now? (nothing is saving, no sign-in is pending, the detail is not saving) */
function obnovaJeMozna(){
  if(ULOZ_BEZI) return false;
  if(PRIHLASENI_CEKA || JINY_UZIVATEL) return false;     // waiting for a new sign-in
  if(typeof DETAIL!=='undefined' && DETAIL && DETAIL.bezi) return false;
  return true;
}
/* Immediate data refresh — the same as the 20 s refresh. Concurrent calls share one run.
   Returns a promise that resolves on completion (swallows errors, the connection status shows them). */
function obnovDatTed(){
  if(OBNOVA_PROBIHA) return OBNOVA_PROBIHA;
  if(!obnovaJeMozna()) return Promise.resolve(false);
  OBNOVA_PROBIHA=obnovDat().then(function(){ return true; },function(){ return false; }).then(function(v){ OBNOVA_PROBIHA=null; return v; });
  return OBNOVA_PROBIHA;
}
/* Before a service report is printed by the office: fresh data first (the “no prices” flag may have been
   changed by a colleague in another window in the meantime), but at most 3 s — printing is not held up by it (4.6.0). */
function obnovPredTiskem(){
  if(jeTechnik()) return Promise.resolve(false);
  return Promise.race([obnovDatTed(), new Promise(function(ok){ setTimeout(function(){ ok(false); },3000); })]);
}
function spustObnovu(){
  if(OBNOVA) clearInterval(OBNOVA);
  OBNOVA=setInterval(function(){
    if(document.hidden) return;
    if(!obnovaJeMozna()) return;
    obnovDatTed();
  }, 20000);
  /* Returning to the tab (say, after work in a second window): the data refreshes at once, not after 20 s;
     a hidden tab is not refreshed at all. */
  if(!OBNOVA_NA_POZADI_NAPOJENA){
    OBNOVA_NA_POZADI_NAPOJENA=true;
    document.addEventListener('visibilitychange',function(){ if(!document.hidden && JA) obnovDatTed(); });
  }
}
async function obnovDat(){
    try{
      /* A lightweight response: without providers and settings — the refresh reads nothing
         from them anyway, and after a registry import thousands of records would go
         every 20 seconds completely needlessly. */
      const d=await api('/api/stav?castecne=1');
      /* The cookie now belongs to another user (they signed in in another tab): nothing the previous
         user was typing may be sent through their account. */
      if(d.ja && JA && d.ja.id!==JA.id){ prepniNaJinehoUzivatele(); return; }
      /* We merge order by order: what has not changed on the server we leave
         alone (including any edits in progress in the detail); what has
         changed or been added/removed we take from the server. */
      let zmena=false;
      const cerstve=(d.objednavky||[]).map(prevedNaV4);
      const mistni={};
      S.objednavky.forEach(function(o){mistni[o.id]=o;});
      const nove=cerstve.map(function(f){
        const m=mistni[f.id];
        /* The local version is the same or newer (we have just saved it and the response
           of the refresh left before that) — we keep it. */
        if(m && Number(m._verze)>=Number(f._verze)){
          /* the “no prices in the report” flag is taken from the fresh version even for the same version —
             the provider changed, not the order (the version stays) */
          if(f._skrytCeny!==undefined) m._skrytCeny=f._skrytCeny;
          /* total for parts (a technician does not see individual part prices) — with the same version it is the same */
          if(f._cenaDiluCelkem!==undefined && Number(m._verze)===Number(f._verze)) m._cenaDiluCelkem=f._cenaDiluCelkem;
          return m;
        }
        zmena=true; return f;
      });
      /* A new order that has not managed to be saved yet (say, during a connection
         outage) is not on the server yet — it must not be discarded (4.5). */
      S.objednavky.forEach(function(m){
        if(ZMENENE.has(m.id) && !m._verze && !nove.some(function(x){return x.id===m.id;})) nove.push(m);
      });
      if(nove.length!==S.objednavky.length) zmena=true;
      S.objednavky=nove;
      /* the open detail: has someone else changed it in the meantime? */
      if(typeof detailPoObnove==='function') detailPoObnove(cerstve);
      KANDIDATI_SERVER=d.kandidati||[];
      TECHNICI=d.technici||[];
      POSTA_STAV=d.posta||null;
      ODESILANI_STAV=d.odesilani||null;
      ukazSpojeni(true);
      /* Has a colleague changed the provider list in the meantime? Then the “no prices” flag
         is not recalculated from the outdated list (it would override the fresh flag
         from the server) — it is recalculated only after the list is fetched (4.6.0). */
      const poskZastaraly=!jeTechnik() && d.poskytovateleZmena && d.poskytovateleZmena!==S.poskytovateleZmena;
      if(!poskZastaraly) prepoctiSkrytCeny();
      const vidim=document.getElementById('v-seznam');
      /* only the list output is redrawn — the Search field stays, with its focus and cursor */
      if(zmena && vidim && !vidim.classList.contains('hidden')) obnovSeznam();
      if(!jeTechnik()) ukazPocetKandidatu();
      const nast=document.getElementById('v-nastenka');
      if(nast && !nast.classList.contains('hidden')) renderNastenka({tiche:true});
      /* A colleague has changed the provider list in the meantime — we fetch it (4.5). */
      if(poskZastaraly) await obnovPoskytovatele();
      /* What previously failed to save because of an outage is tried again automatically —
         but not under an open detail, that one saves itself. */
      const vDetailu=typeof detailViditelny==='function' && detailViditelny();
      if(!ULOZ_BEZI && !vDetailu && nekoKUlozeni()) uloz().catch(function(){});
    }catch(e){ ukazSpojeni(false, e.message); }
}

/* The current provider list from the server. If someone has a row being typed in the
   Providers tab, we wait for the next refresh — a redraw
   would delete what they are writing. */
async function obnovPoskytovatele(){
  const v=document.getElementById('v-poskytovatele');
  const vidim=v && !v.classList.contains('hidden');
  if(vidim){
    const tab=document.getElementById('p-tabulka');
    const pise=tab && (tab.querySelector('.posk.zmenen') || tab.contains(document.activeElement));
    if(pise || S.poskytovatele.some(function(p){return p._novy;})) return;
  }
  try{
    const d=await api('/api/poskytovatele');
    prevezmiPoskytovatele(d.poskytovatele||[],d.poskytovateleZmena);
    prepoctiSkrytCeny();
    if(d.pocetPristroju) S.pocetPristroju=d.pocetPristroju;
    if(vidim && typeof vypisPoskytovatele==='function'){ const h=document.getElementById('p-hledat'); vypisPoskytovatele(h?h.value:''); }
  }catch(e){}
}

/* The number of a new order is assigned by the server — it serves requests one
   after another, so two colleagues never get the same number. Previously each browser
   calculated the number itself and duplicates arose when they ran at once.
   If the server does not answer, the number is NOT invented here (it used to be calculated from the local
   copy of the series and after the connection returned two equal numbers appeared): an empty string is returned,
   the order is saved without a number and the server assigns it. The number is then shown only from the response. */
async function noveCislo(dod){
  try{
    const v=await api('/api/objednavky-cislo',{method:'POST',body:JSON.stringify({dodavatel:dod})});
    if(v&&v.cislo){ if(v.seq) S.seq=v.seq; return v.cislo; }
  }catch(e){}
  return '';
}
/* Number for the list: an unassigned one (the server assigns it on save) is marked. */
function cisloObjednavky(o){ return (o&&o.cislo) || 'assigned by the server'; }

/* ================= display ================= */
function prepni(v){
  /* Leaving the manager console locks it at once (4.8.0) — wherever you go from here. */
  if(v!=='konzole' && typeof vKonzoli==='function' && vKonzoli()) odejdiZKonzole();
  ['nastenka','seznam','prehled','nova','mail','poskytovatele','pristroje','sklad','btk','detail','nastaveni','konzole'].forEach(function(x){$('#v-'+x).classList.add('hidden');});
  $('#v-'+v).classList.remove('hidden');
  /* The job detail belongs under Orders, the console under Settings — that one stays highlighted in the panel. */
  const vPanelu = v==='detail' ? 'seznam' : v==='konzole' ? 'nastaveni' : v;
  document.querySelectorAll('nav button').forEach(function(b){
    const on=b.dataset.view===vPanelu;
    b.classList.toggle('on',on);
    if(on) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current');
  });
  window.scrollTo(0,0);
}

/* ---------- list ---------- */
/* The chosen filters are remembered so they stay set after returning from the detail. */
let FILTR = {firma:'', stav:'', text:'', druh:'', poskytovatelId:'', poTerminu:false};
const NAZVY_DRUHU = {servis:'Service', skoleni:'Training'};
const NAZVY_STAVU = {nova:'New', prirazena:'Assigned', dokoncena:'Completed'};

/* ================= sign-in and connection handling ================= */
let KANDIDATI_SERVER=[], POSTA_STAV=null;
/* Whether outgoing mail is set up and which address it is sent from — for the
   Send button in the order detail. */
let ODESILANI_STAV=null;

function zobrazPrihlaseni(){
  if(OBNOVA) clearInterval(OBNOVA);
  document.getElementById('aplikace').style.display='none';
  const p=document.getElementById('prihlaseni');
  p.style.display='flex';
  document.getElementById('pr-email').focus({preventScroll:true});  // demo: on a low window the card starts at the top (role buttons), not scrolled to the field
}
function ukazKdoJsem(){
  const el=document.getElementById('kdo-jsem');
  if(!el||!JA) return;
  let popis = NAZVY_ROLI[JA.role]||JA.role;
  const jmeno=JA.jmeno||JA.email||'';
  el.innerHTML='<b>'+esc(jmeno)+'</b>'+esc(popis);
  el.title=jmeno+' · '+popis;
  const ini=document.getElementById('ucet-inicialy');
  if(ini){
    const casti=String(jmeno).replace(/@.*/,'').split(/[\s.]+/).filter(Boolean);
    ini.textContent=((casti[0]||'?').charAt(0)+(casti.length>1?casti[casti.length-1].charAt(0):'')).toUpperCase();
  }
}
function ukazSpojeni(ok,text){
  const el=document.getElementById('spojeni');
  if(!el) return;
  el.textContent = ok?'Connected to server':'No connection to server';
  el.classList.toggle('chyba',!ok);
  el.title = ok?'Data is saved on the server.':('Server not responding: '+(text||''));
}
function ukazPocetKandidatu(){
  const b=document.getElementById('posta-odznak');
  if(!b) return;
  const n=(KANDIDATI_SERVER||[]).length;
  b.textContent = n ? String(n) : '';
  b.hidden = !n;
  b.setAttribute('aria-label', n ? (n+' awaiting review') : '');
}

async function prihlas(){
  const chyba=document.getElementById('pr-chyba');
  const t=document.getElementById('pr-tlacitko');
  chyba.textContent=''; t.disabled=true; t.textContent='Signing in…';
  try{
    await api('/api/prihlaseni',{method:'POST',body:JSON.stringify({
      email:document.getElementById('pr-email').value.trim(),
      heslo:document.getElementById('pr-heslo').value
    })});
    document.getElementById('pr-heslo').value='';
    document.getElementById('pr-info').hidden=true;
    await spustAplikaci();
  }catch(e){
    chyba.textContent=e.message||'Sign-in failed.';
  }finally{ t.disabled=false; t.textContent='Sign in'; }
}

/* ================= forgotten password (4.7.0) =================
   Step 1: email → the server sends a one-time code. Step 2: code + new password.
   The server answers the same whether the account exists or not — which is why the message
   too says only “if the account exists”. */
let OBNOVA_KROK=1;
function ukazObnovuHesla(krok,text){
  OBNOVA_KROK=krok;
  const pr=document.getElementById('pr-panel'), ob=document.getElementById('ob-panel');
  pr.hidden=true; ob.hidden=false;
  const em=document.getElementById('ob-email');
  if(!em.value) em.value=document.getElementById('pr-email').value.trim();
  document.getElementById('pr-heslo').value='';
  document.getElementById('ob-chyba').textContent='';
  document.getElementById('ob-krok2').hidden=krok!==2;
  document.getElementById('ob-mam-kod').hidden=krok===2;
  document.getElementById('ob-znovu').hidden=krok!==2;
  document.getElementById('ob-tlacitko').textContent=krok===2?'Set new password':'Send code';
  document.getElementById('ob-popis').textContent=text||(krok===2
    ? 'Enter the code from the email and a new password.'
    : 'Enter the email you sign in with. We will send a one-time code to it for setting a new password.');
  (krok===2 && em.value ? document.getElementById('ob-kod') : em).focus();
}
function zpetNaPrihlaseni(info){
  ['ob-kod','ob-heslo','ob-heslo2'].forEach(function(id){ document.getElementById(id).value=''; });
  document.getElementById('ob-panel').hidden=true;
  document.getElementById('pr-panel').hidden=false;
  const i=document.getElementById('pr-info');
  i.textContent=info||''; i.hidden=!info;
  document.getElementById('pr-chyba').textContent='';
  const em=document.getElementById('pr-email'), oe=document.getElementById('ob-email').value.trim();
  if(oe) em.value=oe;
  (em.value ? document.getElementById('pr-heslo') : em).focus();
}
async function posliKodObnovy(){
  const chyba=document.getElementById('ob-chyba'), t=document.getElementById('ob-tlacitko');
  const email=document.getElementById('ob-email').value.trim();
  chyba.textContent='';
  if(!email){ chyba.textContent='Enter your email.'; return; }
  t.disabled=true; t.textContent='Sending…';
  try{
    const d=await api('/api/obnova-hesla/zadost',{method:'POST',body:JSON.stringify({email:email})});
    ukazObnovuHesla(2,'If an account exists for '+email+', a code has just been sent to it. It is valid for '+(d.platnostMin||15)
      +' minutes. If it does not arrive within a few minutes, check your spam folder too.');
  }catch(e){
    chyba.textContent=e.message||'The code could not be sent.';
  }finally{ t.disabled=false; if(OBNOVA_KROK===1) t.textContent='Send code'; }
}
async function nastavHesloKodem(){
  const chyba=document.getElementById('ob-chyba'), t=document.getElementById('ob-tlacitko');
  const email=document.getElementById('ob-email').value.trim();
  const kod=document.getElementById('ob-kod').value.trim();
  const h1=document.getElementById('ob-heslo').value, h2=document.getElementById('ob-heslo2').value;
  chyba.textContent='';
  if(!email||!kod){ chyba.textContent='Enter both your email and the code from the email.'; return; }
  if(h1.length<8){ chyba.textContent='The new password must be at least 8 characters long.'; return; }
  if(h1!==h2){ chyba.textContent='The passwords do not match.'; return; }
  t.disabled=true; t.textContent='Saving…';
  try{
    await api('/api/obnova-hesla',{method:'POST',body:JSON.stringify({email:email,kod:kod,heslo:h1})});
    zpetNaPrihlaseni('Password changed. Sign in with your new password.');
  }catch(e){
    chyba.textContent=e.message||'The password could not be changed.';
  }finally{ t.disabled=false; t.textContent='Set new password'; }
}
function potvrdObnovu(){ if(OBNOVA_KROK===2) nastavHesloKodem(); else posliKodObnovy(); }


/* ================= dialogs: focus, Esc, returning focus ================= */
/* A dialog is an element with role="dialog". While it is visible, Tab and Shift+Tab cycle only inside it
   (this applies to all dialogs of the application, including those opened by other files). Dialogs
   opened via otevriDialog() are also closed by Esc and on closing return focus to the element
   that opened them. */
function viditelnyDialog(){
  const vse=document.querySelectorAll('[role=dialog]');
  for(let i=vse.length-1;i>=0;i--){
    const d=vse[i];
    if(d.getClientRects().length && getComputedStyle(d).visibility!=='hidden') return d;
  }
  return null;
}
function zaostritelne(kam){
  return Array.prototype.filter.call(kam.querySelectorAll('a[href],button,input,select,textarea,summary,[tabindex]'),function(el){
    return !el.disabled && !el.hidden && el.tabIndex>=0 && el.getClientRects().length>0 && getComputedStyle(el).visibility!=='hidden'
      && !(el.type==='hidden');
  });
}
/* options: {zavri: function for Esc and a click outside the window (without it the window cannot be closed),
           vychozi: an element or selector that gets focus first} */
function otevriDialog(okno,volby){
  volby=volby||{};
  const ak=document.activeElement;
  /* when opened repeatedly (the window is already visible) the original opener is not overwritten */
  /* when opened repeatedly (the window is already visible) the original opener is not overwritten */
  okno._zavri=volby.zavri||null;
  okno.style.display='flex';
  let cil=volby.vychozi;
  if(typeof cil==='string') cil=okno.querySelector(cil);
  if(!cil) cil=zaostritelne(okno)[0];
  if(cil && cil.focus) cil.focus();
}
function zavriDialog(okno){
  if(!okno) return;
  okno.style.display='none';
  const v=okno._vratit; okno._vratit=null; okno._zavri=null;
  if(v && v.isConnected && typeof v.focus==='function' && v.getClientRects().length) v.focus();
}
/* Common dialog keys — attached once in 99-start.js. */
function klavesyDialogu(e){
  const d=viditelnyDialog(); if(!d) return;
  if(e.key==='Escape'){
    if(d._zavri){ e.preventDefault(); e.stopPropagation(); d._zavri(); }
    return;
  }
  if(e.key!=='Tab') return;
  const pole=zaostritelne(d); if(!pole.length){ e.preventDefault(); return; }
  const prvni=pole[0], posledni=pole[pole.length-1], ak=document.activeElement;
  if(!d.contains(ak)){ e.preventDefault(); (e.shiftKey?posledni:prvni).focus(); }
  else if(e.shiftKey && ak===prvni){ e.preventDefault(); posledni.focus(); }
  else if(!e.shiftKey && ak===posledni){ e.preventDefault(); prvni.focus(); }
}
/* Focus must not escape behind the dialog (e.g. by clicking the background or programmatically). */
function fokusZaDialog(e){
  const d=viditelnyDialog(); if(!d || d.contains(e.target)) return;
  const pole=zaostritelne(d); if(pole.length) pole[0].focus();
}
/* A custom dialog with buttons (instead of confirm/prompt). It is created on first use, then just overwritten.
   options: {id, predpona, titulek, text (HTML, values already escaped), zavri: function (Esc, click outside),
           tlacitka: [{id, text, trida, akce}], vychozi: id of the button with the initial focus} */
function ukazDialog(volby){
  let okno=document.getElementById(volby.id);
  if(!okno){
    okno=document.createElement('div');
    okno.id=volby.id; okno.className='okno'; okno.setAttribute('role','dialog'); okno.setAttribute('aria-modal','true');
    document.body.appendChild(okno);
  }
  const pred=volby.predpona||volby.id;
  okno.setAttribute('aria-labelledby',pred+'-titulek');
  okno.innerHTML='<div class="okno-karta">'
    +'<div id="'+esc(pred)+'-titulek" class="okno-titulek">'+esc(volby.titulek)+'</div>'
    +'<div class="okno-text">'+volby.text+'</div>'
    +'<div class="btns okno-tlacitka">'
    +volby.tlacitka.map(function(t){ return '<button type="button" class="btn'+(t.trida?' '+t.trida:'')+'" id="'+esc(t.id)+'">'+esc(t.text)+'</button>'; }).join('')
    +'</div></div>';
  volby.tlacitka.forEach(function(t){ document.getElementById(t.id).onclick=function(){ t.akce.call(this); }; });
  okno.onclick=function(e){ if(e.target===okno && volby.zavri) volby.zavri(); };
  otevriDialog(okno,{zavri:volby.zavri,vychozi:volby.vychozi?document.getElementById(volby.vychozi):null});
  return okno;
}

/* ================= field labels ================= */
/* A <label> without “for” is paired with the field in the same block, so a click on the label activates
   the field and a screen reader names the field. Most fields have “for”/id right in the markup;
   this fills in the places where the label arises elsewhere (work cards in the report, dialogs). */
let POPISKY_CITAC=0;
function propojPopisky(koren){
  const kde=koren||document;
  Array.prototype.forEach.call(kde.querySelectorAll('label:not([for])'),function(l){
    if(l.querySelector('input,select,textarea')) return;      // the field is inside the label — the link already exists
    let cil=l.nextElementSibling;
    if(!(cil && /^(INPUT|SELECT|TEXTAREA)$/.test(cil.tagName))){
      const rodic=l.parentElement; cil=null;
      if(rodic){
        const pole=Array.prototype.filter.call(rodic.querySelectorAll('input,select,textarea'),function(x){ return x.type!=='radio' && x.type!=='checkbox' && x.type!=='hidden'; });
        cil=pole[0]||null;
        if(!cil){
          /* a group of YES/NO switches: the label names the whole group */
          const radia=rodic.querySelector('input[type=radio]');
          if(radia){
            const skupina=radia.closest('span')||rodic;
            if(!l.id) l.id='pop-'+(++POPISKY_CITAC);
            if(!skupina.getAttribute('role')){ skupina.setAttribute('role','group'); skupina.setAttribute('aria-labelledby',l.id); }
          }
        }
      }
    }
    if(!cil) return;
    if(!cil.id) cil.id='pole-'+(++POPISKY_CITAC);
    l.setAttribute('for',cil.id);
  });
}

/* ================= shared provider autocomplete ================= */
/* Two lists (#posk-seznam “Name — City” for the link, #poskytovatele for the Customer field) live
   once in index.html and are filled here. Previously each view rendered them again and the fields
   referred to the first occurrence — after a new provider was created they were missing from them. */
let DATALISTY_OTISK='';
function obnovDatalisty(){
  const a=document.getElementById('posk-seznam'), b=document.getElementById('poskytovatele');
  if(!a && !b) return;
  const seznam=(S&&S.poskytovatele)||[];
  const otisk=seznam.length+'|'+seznam.map(function(p){ return p.id+'\u0001'+p.nazev+'\u0001'+p.mesto; }).join('\u0002');
  if(otisk===DATALISTY_OTISK) return;
  DATALISTY_OTISK=otisk;
  const prvnich=seznam.slice(0,2000);
  if(a) a.innerHTML=prvnich.map(function(p){ return '<option value="'+esc((p.nazev||'')+(p.mesto?' — '+p.mesto:''))+'">'; }).join('');
  if(b) b.innerHTML=prvnich.map(function(p){ return '<option value="'+esc(p.nazev)+'">'+esc(p.mesto)+'</option>'; }).join('');
}

/* ================= guarding against closing the page and leaving ================= */
/* Is there still something that is not on the server? The change queue, a save in progress, an unsaved detail,
   a filled-in New order form or a half-written inbox candidate card. */
function jeNecoNeulozeno(){
  return !!(nekoKUlozeni() || ULOZ_BEZI
    || (typeof ZALOHA_BEZI!=='undefined' && ZALOHA_BEZI)
    || (typeof detailNeulozeny==='function' && detailNeulozeny())
    || (typeof novaRozepsana==='function' && novaRozepsana())
    || (typeof kandidatRozepsany==='function' && kandidatRozepsany()));
}
function hlidejZavreniStranky(e){
  if(BEZ_OCHRANY_ODCHODU || !jeNecoNeulozeno()) return;
  e.preventDefault(); e.returnValue='';
  return '';
}
/* A fingerprint of the values of all fields in an element — to find out whether someone has typed anything into the form. */
function otiskFormulare(el){
  if(!el) return '';
  const h=[];
  /* Only non-empty fields count (with an identification of where they belong): adding an empty device row
     does not make the form “in progress”, filling in anything does. */
  Array.prototype.forEach.call(el.querySelectorAll('input,select,textarea'),function(p){
    if(p.type==='checkbox'||p.type==='radio'){ h.push((p.name||p.className||p.id||'')+'#'+(p.value||'')+(p.checked?'=1':'=0')); return; }
    if(p.value==='') return;
    h.push((p.name||'')+'.'+(p.className||'')+(p.className?'':p.id||'')+'='+p.value);
  });
  return h.join('\u0001');
}
/* An event that needs to be attached once per page run (called by 99-start.js; this file
   only holds the definition, so it can be loaded even without a document). */
function pripojSpolecnaNaslouchani(){
  document.addEventListener('keydown',klavesyDialogu,true);
  document.addEventListener('focusin',fokusZaDialog);
  window.addEventListener('beforeunload',hlidejZavreniStranky);
  document.addEventListener('click',function(e){
    if(e.target.closest && e.target.closest('.toast-zavrit')) zavriToast();
  });
  const f=document.getElementById('prihlaseni-formular');
  if(f) f.addEventListener('submit',function(e){ e.preventDefault(); prihlasOknem(); });
  /* labels arising later (work cards, dialogs) are linked a moment after rendering */
  const hlavni=document.querySelector('main');
  if(hlavni && window.MutationObserver){
    let c=null;
    new MutationObserver(function(){ clearTimeout(c); c=setTimeout(function(){ propojPopisky(hlavni); },60); })
      .observe(hlavni,{childList:true,subtree:true});
  }
}

/* ---------- order subject selection (4.9.0) ----------
   The same in the new order form, in the inbox card and in editing the details.
   Service: validation / safety inspection / repair, validation only together with
   safety inspection (ticking validation ticks the inspection too, unticking the inspection unticks
   validation). Training: the subject is not chosen, it is always “Training”. A value that can no longer
   be chosen (an older “Service”) stays on the order as a ticked option and can be unticked. */
function predmetVyberHtml(id,druh,vybrane,popisekId){
  vybrane=vybrane||[];
  if(druh==='skoleni')
    return '<div class="predmet-vyber" id="'+id+'" data-druh="skoleni"><div class="hint" style="margin-top:0">Subject: <b>Training</b> (not chosen for training).</div></div>';
  const starsi=vybrane.filter(function(x){ return PREDMETY_SERVISU.indexOf(x)<0 && x!=='Training'; });
  return '<div class="predmet-vyber" id="'+id+'" data-druh="servis">'
    +'<div class="pick" role="group"'+(popisekId?' aria-labelledby="'+popisekId+'"':' aria-label="Order subject"')+'>'
    +PREDMETY_SERVISU.concat(starsi).map(function(x){
      return '<label><input type="checkbox" value="'+esc(x)+'"'+(vybrane.indexOf(x)>=0?' checked':'')+'>'+esc(x)
        +(starsi.indexOf(x)>=0?' <span class="hint" style="margin:0">(older option)</span>':'')+'</label>';
    }).join('')
    +'</div><div class="hint">Validation can only be chosen together with a safety inspection.</div></div>';
}
function napojPredmet(box){
  if(!box) return;
  const ch=function(v){ return box.querySelector('input[value="'+v+'"]'); };
  box.addEventListener('change',function(e){
    const t=e.target; if(!t || t.type!=='checkbox') return;
    if(t.value==='Validation' && t.checked && ch('Safety inspection')) ch('Safety inspection').checked=true;
    if(t.value==='Safety inspection' && !t.checked && ch('Validation')) ch('Validation').checked=false;
  });
}
function ctiPredmet(box){
  if(!box) return [];
  if(box.dataset.druh==='skoleni') return ['Training'];
  return Array.from(box.querySelectorAll('input[type=checkbox]:checked')).map(function(i){ return i.value; });
}
