/* 72-konzole.js — Manager console (since 4.8.0): rates, notifications, company header,
   users, mailbox, backups and activity log. Up to 4.7 this was the Settings view.
   Part of the Service records application. All files in the js/ folder
   share one global scope and load in the order of the number in their name. */

/* ---------- entry, countdown and exit ----------
   The console is always entered with the password again (even if another tab has it
   unlocked — the state from the server serves only for verification). The server unlocks it
   for the window's session for 15 minutes of inactivity, at most an hour, and every
   console response carries the time it will lock in the X-Konzole-Do header. The console
   locks when you move to another view (prepni) and when the tab is closed or reloaded (pagehide). */
let KONZOLE_DO=0;           // when the console locks (ms); 0 = locked
let KONZOLE_ODPOCET=null;   // countdown interval in the bar
let KONZOLE_CEKA=null;      // {slib, ok, ne} — while the password dialog is open
let KONZOLE_PING=0;         // when activity in the console was last reported
const KONZOLE_PING_PO=60000;

function vKonzoli(){ const v=document.getElementById('v-konzole'); return !!(v && !v.classList.contains('hidden')); }

function vstupDoKonzole(){
  pockejNaKonzoli().then(function(){ renderKonzole(); prepni('konzole'); }, function(){});
}
/* All requests that hit the locked console wait for a single password entry. */
function pockejNaKonzoli(){
  if(KONZOLE_CEKA) return KONZOLE_CEKA.slib;
  let ok, ne; const slib=new Promise(function(a,b){ ok=a; ne=b; });
  KONZOLE_CEKA={slib:slib, ok:ok, ne:ne};
  document.getElementById('ko-email').value=(JA&&JA.email)||'';
  document.getElementById('ko-heslo').value='';
  document.getElementById('ko-chyba').textContent='';
  document.getElementById('ko-tlacitko').disabled=false;
  otevriDialog(document.getElementById('konzole-okno'),{zavri:zrusVstupDoKonzole, vychozi:'#ko-heslo'});
  return slib;
}
function zrusVstupDoKonzole(){
  const c=KONZOLE_CEKA; KONZOLE_CEKA=null;
  zavriDialog(document.getElementById('konzole-okno'));
  if(c) c.ne(new Error('The Manager console stayed locked.'));
}
async function odemkniKonzoli(){
  const pole=document.getElementById('ko-heslo'), chyba=document.getElementById('ko-chyba'), tl=document.getElementById('ko-tlacitko');
  const heslo=pole.value;
  if(!heslo){ chyba.textContent='Enter your password.'; pole.focus(); return; }
  chyba.textContent=''; tl.disabled=true;
  try{
    const v=await api('/api/konzole/vstup',{method:'POST',body:JSON.stringify({heslo:heslo})});
    pole.value='';
    nastavKonecKonzole(v.do);
    const c=KONZOLE_CEKA; KONZOLE_CEKA=null;
    zavriDialog(document.getElementById('konzole-okno'));
    if(c) c.ok();
  }catch(e){
    pole.value='';
    chyba.textContent=e.message;
    /* after the attempts ran out the server signed the window out — the page reloads */
    if(e.odpoved && e.odpoved.kod==='odhlaseno'){ BEZ_OCHRANY_ODCHODU=true; setTimeout(function(){ location.reload(); },5000); return; }
    pole.focus();
  }
  tl.disabled=false;
}

function nastavKonecKonzole(iso){
  const t=new Date(iso).getTime();
  if(!isFinite(t)) return;
  KONZOLE_DO=t;
  if(!KONZOLE_ODPOCET) KONZOLE_ODPOCET=setInterval(ukazOdpocet,1000);
  ukazOdpocet();
}
function zastavOdpocet(){ if(KONZOLE_ODPOCET){ clearInterval(KONZOLE_ODPOCET); KONZOLE_ODPOCET=null; } }
function ukazOdpocet(){
  const zbyva=KONZOLE_DO-Date.now();
  const pruh=document.getElementById('konzole-pruh');
  if(zbyva<=0){
    KONZOLE_DO=0; zastavOdpocet();
    if(pruh) pruh.classList.add('zamcena');
    return;
  }
  if(pruh) pruh.classList.remove('zamcena');
  const el=document.getElementById('konzole-odpocet');
  const s=Math.ceil(zbyva/1000);
  if(el) el.textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
}
/* Typing or clicking in the console — moves the inactivity timer on the server (at most once a minute).
   Regular background data refresh does not extend the console. */
function konzoleAktivita(){
  if(!KONZOLE_DO || Date.now()-KONZOLE_PING<KONZOLE_PING_PO) return;
  KONZOLE_PING=Date.now();
  api('/api/konzole/ping',{method:'POST'}).catch(function(){});
}
/* Called by prepni() when leaving the console view and by pagehide when the tab is closed. */
function odejdiZKonzole(){
  KONZOLE_DO=0; zastavOdpocet();
  if(KONZOLE_CEKA) zrusVstupDoKonzole();
  fetch('/api/konzole/odchod',{method:'POST',credentials:'same-origin'}).catch(function(){});
}
function odchodPriZavreni(){
  if(vKonzoli() && KONZOLE_DO && navigator.sendBeacon) navigator.sendBeacon('/api/konzole/odchod');
}

/* Rates, notifications and headers are saved directly, not through the uloz() queue — S.nastaveni
   is overwritten only with what the server actually saved. */
async function ulozNastaveniKonzole(zmena){
  try{
    const v=await api('/api/konzole/nastaveni',{method:'POST',body:JSON.stringify({nastaveni:zmena})});
    S.nastaveni=nastaveniSVychozimi(v.nastaveni);
    return true;
  }catch(e){ toast(textChyby('Could not save the settings',e),{chyba:true}); return false; }
}

/* Manager backup from the server: via fetch, not a link — with the console locked the
   browser would otherwise silently save the error response as a backup file. */
async function stahniZalohuServeru(opakovano){
  let r;
  try{ r=await fetch('/api/zaloha',{credentials:'same-origin'}); }
  catch(e){ toast(TEXT_SIT,{chyba:true}); return; }
  if(r.status===403 && !opakovano){
    const z=await r.json().catch(function(){ return {}; });
    if(z.kod==='konzole'){
      try{ await pockejNaKonzoli(); }catch(e){ return; }
      return stahniZalohuServeru(true);
    }
  }
  if(!r.ok){ toast('Could not download the backup (the server responded with error '+r.status+').',{chyba:true}); return; }
  const kd=r.headers.get('X-Konzole-Do'); if(kd) nastavKonecKonzole(kd);
  const a=document.createElement('a');
  a.href=URL.createObjectURL(await r.blob()); a.download='backup-service-'+dnesIso()+'.json';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(function(){ URL.revokeObjectURL(a.href); },10000);
}

/* ---------- activity log (Manager only) ---------- */
let ZURNAL=[];
function napojZurnal(){
  const d=document.querySelector('details[data-sekce="zurnal"]');
  if(!d) return;
  d.addEventListener('toggle',function(){ if(d.open) nactiZurnal(); });
  if(d.open) nactiZurnal();
}
async function nactiZurnal(){
  const box=document.getElementById('zurnal-seznam');
  if(!box) return;
  try{ ZURNAL=await api('/api/zaznamy'); }
  catch(e){ box.innerHTML='<span style="color:var(--red)">'+esc(textChyby('Could not load the activity log',e))+'</span>'; return; }
  box.className='';
  box.innerHTML='<div class="field" style="max-width:360px"><label for="zurnal-hledat">Search the activity log</label>'
    +'<input type="search" id="zurnal-hledat" placeholder="who, what, details…"></div>'
    +'<div id="zurnal-tabulka"></div>';
  document.getElementById('zurnal-hledat').addEventListener('input',vykresliZurnal);
  vykresliZurnal();
}
function vykresliZurnal(){
  const box=document.getElementById('zurnal-tabulka');
  if(!box) return;
  const hledat=((document.getElementById('zurnal-hledat')||{}).value||'').trim().toLowerCase();
  const radky=(ZURNAL||[]).filter(function(z){
    return !hledat || [z.kdo,z.co,z.detail].join(' ').toLowerCase().indexOf(hledat)>-1;
  });
  box.innerHTML=!radky.length ? '<p class="hint">'+(hledat?'Nothing found.':'The activity log is empty.')+'</p>'
    : '<div class="tabulka-obal"><table class="zurnal-tabulka"><thead><tr><th>When</th><th>Who</th><th>What</th><th>Details</th></tr></thead><tbody>'
      +radky.map(function(z){
        return '<tr><td class="zurnal-kdy">'+esc(datumCasZalohy(new Date(z.kdy)))+'</td><td>'+esc(z.kdo||'')+'</td><td>'+esc(z.co||'')+'</td><td>'+esc(z.detail||'')+'</td></tr>';
      }).join('')
      +'</tbody></table></div>';
}

/* ---------- console content ---------- */

/* Company header field; the label is linked to the field (for/id) so a screen reader reads it and a click on the label activates the field. */
function hlavickaPole(firma,klic,popisek,hodnota){
  const id='hl-'+firma+'-'+klic;
  return '<div class="field"><label for="'+id+'">'+popisek+'</label><input type="text" id="'+id+'" data-f="'+firma+'" data-k="'+klic+'" value="'+esc(hodnota)+'"></div>';
}

function renderKonzole(){
  const n=S.nastaveni;
  $('#v-konzole').innerHTML=
   '<div class="konzole-pruh" id="konzole-pruh" role="status">'
    +'<span class="konzole-pruh-otevrena"><b>Manager console</b> · locks in <span id="konzole-odpocet">15:00</span></span>'
    +'<span class="konzole-pruh-zamcena"><b>The console has locked.</b> Unsaved entries are kept — enter your password again to save.</span>'
    +'<span class="konzole-pruh-tlacitka"><button class="btn sm konzole-pruh-odemknout" id="konzole-odemknout" type="button">Unlock</button>'
    +'<button class="btn quiet sm" id="konzole-odejit" type="button">Leave the console</button></span></div>'
  +'<h2>Manager console</h2><p class="sub">Rates, contacts and details printed in the service report header'
    +(jeSpravce()?', users, mailbox, backups and the activity log.':' and backups.')+'</p>'
  +'<div class="card"><h3 style="margin-top:0">Default rates</h3>'
    +'<div class="row">'
      +'<div class="field"><label for="n-hod">Hourly rate excl. VAT</label><input type="number" step="any" id="n-hod" value="'+esc(n.hodinovaSazba)+'"></div>'
      +'<div class="field"><label for="n-km">Rate per km excl. VAT</label><input type="number" step="any" id="n-km" value="'+esc(n.sazbaKm)+'"></div>'
      +'<div class="field"><label for="n-koef">Road route coefficient</label><input type="number" step="any" id="n-koef" value="'+esc(n.koeficient)+'"></div>'
      +'<div class="field"><label for="n-skoleni">Training rate per hour excl. VAT</label><input type="number" step="any" id="n-skoleni" value="'+esc(n.sazbaSkoleni||'')+'" placeholder="empty = same as the hourly rate"></div>'
    +'</div>'
    +'<div class="hint">The coefficient converts the straight-line distance to road distance. The default 1.25 matches typical routes in the Czech Republic; if the km come out too low, raise it (e.g. to 1.3).</div>'
    +'<div class="btns"><button class="btn" id="ulozit-sazby" type="button">Save rates</button></div>'
  +'</div>'
  +'<div class="card"><h3 style="margin-top:0">Email notifications</h3>'
    +'<div class="field"><label for="n-servis">Service lead — email</label>'
      +'<input type="email" id="n-servis" placeholder="vrchni@medoryx.example" value="'+esc(n.emailServis)+'"></div>'
    +'<div class="hint" style="margin-bottom:12px">Also used for the “Email a service colleague” button in the order detail.</div>'
    +'<div class="field"><label><input type="checkbox" id="n-up-vrchni"'+(n.upozornitVrchniho!==false?' checked':'')+'> Send the service lead a message when a new order is created</label></div>'
    +'<div class="field"><label><input type="checkbox" id="n-up-technik"'+(n.upozornitTechnika!==false?' checked':'')+'> Send the technician a message when an order is assigned to them</label></div>'
    +'<div class="field" style="max-width:420px"><label for="n-btk-dnu">Send the service lead a summary of upcoming safety inspections every Monday — look-ahead (days)</label>'
      +'<input type="number" step="1" min="0" id="n-btk-dnu" value="'+(Number(n.btkVyhledDnu)||0)+'"><div class="hint">0 = do not send. E.g. 60 = devices whose safety inspection is due within 60 days (including overdue). If the server is not running on Monday, the summary is sent as soon as it starts.</div>'
      +(jeSpravce()?'<button class="btn quiet sm" id="n-btk-ted" type="button" style="margin-top:6px">Send the safety inspection summary now (test)</button>':'')+'</div>'
    +'<div class="hint">Messages are sent from the mailbox that orders are downloaded from — from the same address '
      +'as the messages you write yourself in the order detail. '
      +(jeSpravce()?'The outgoing mail server is set up below in the <b>Mail download and sending</b> section.'
                   :'Outgoing mail is set up by the Manager.')+'</div>'
    +'<div class="btns"><button class="btn" id="ulozit-upozorneni" type="button">Save notifications</button></div>'
    +'<div id="stav-upozorneni" class="hint" style="margin-top:10px">Checking the sending status…</div>'
  +'</div>'
  +'<div class="card"><h3 style="margin-top:0">Electrical safety test — measured quantities</h3>'
    +'<div class="field"><label for="n-elektro">One quantity per line, put the unit in the name</label>'
      +'<textarea id="n-elektro" style="min-height:110px" placeholder="e.g. Insulation resistance [MΩ]">'+esc(elektroVeliciny(n).join('\n'))+'</textarea></div>'
    +'<div class="hint">These lines are pre-filled for the technician when they tick “Electrical safety test performed”. They can delete them or add their own. The measured values are not printed in the service report.</div>'
    +'<div class="btns"><button class="btn" id="ulozit-elektro" type="button">Save quantities</button></div>'
  +'</div>'
  +sekce('firmy','Company header',
     '<div class="hint" style="margin-top:0;margin-bottom:4px">These details are printed in the service report header.</div>'
    +[FIRMA].map(function(k){
      const f=n.firmy[k]||{};
      return '<div class="row" style="margin-top:14px">'
        +hlavickaPole(k,'nazev','Name',f.nazev)
        +hlavickaPole(k,'adresa','Address',f.adresa)
        +'</div><div class="row">'
        +hlavickaPole(k,'ico','Company ID',f.ico)
        +hlavickaPole(k,'dic','VAT ID',f.dic)
        +hlavickaPole(k,'telefon','Phone',f.telefon)
        +hlavickaPole(k,'email','Email',f.email)
        +'</div>';
    }).join('')
    +'<div class="btns"><button class="btn" data-ulozit-firmy type="button">Save header</button></div>',
    esc((n.firmy[FIRMA]||{}).nazev||''))
  +(jeSpravce()?sekce('uzivatele','Users and permissions',
      '<div id="uzivatele-seznam" class="hint">Loading…</div>'):'')
  +(jeSpravce()?sekce('posta','Mail download and sending',
      '<p class="hint" style="margin-top:0">The server signs in to the mailbox by itself and pulls orders from it. Seznam and Gmail both need a separate <b>app password</b> — the regular mailbox password will not work.</p>'
     +'<div id="posta-formular" class="hint">Loading…</div>'):'')
  +'<div class="card"><h3 style="margin-top:0">Data backup</h3>'
    +'<p class="hint" style="margin-top:0">'+(jeSpravce()
        ? 'The downloaded backup contains orders, providers, devices in the registry, spare parts stock and settings. '
        : 'The downloaded backup contains orders, providers and settings. ')
      +'It does not contain the original order files or accounts — the server backs up the whole database by itself every night.</p>'
    +(jeSpravce()?'<div id="zaloha-posledni" class="zaloha-posledni" role="status">Checking when the last backup was made…</div>':'')
    +'<div class="btns"><button class="btn quiet" id="export" type="button">Download backup</button>'
    +(jeSpravce()?'<button class="btn quiet" id="import-btn" type="button">Restore backup</button>'
                 +'<input type="file" id="import" accept="application/json" class="hidden">':'')+'</div>'
    +(jeSpravce()
      ? '<div class="hint">Restoring a JSON backup restores orders, providers and settings. Devices and stock are restored only from a database copy — the procedure is in the guide (Restoring from a backup).</div>'
        +'<div id="zaloha-stav" class="zaloha-stav" role="status" aria-live="polite" hidden></div>'
      : '<div class="hint">Only the Manager can restore a backup.</div>')
  +'</div>'
  +(jeSpravce()?sekce('zurnal','Activity log',
      '<div id="zurnal-seznam" class="hint">Loading…</div>','last 300 entries'):'');

  napojSekce();
  ukazOdpocet();
  $('#konzole-odejit').onclick=function(){ strazOdchodu(function(){ renderNastaveni(); prepni('nastaveni'); }); };
  $('#konzole-odemknout').onclick=function(){ pockejNaKonzoli().catch(function(){}); };
  if(jeSpravce()){ nactiNastaveniPosty(); nactiUzivatele(); ukazPosledniZalohu(); napojZurnal(); }
  ukazStavUpozorneni();
  vykresliStavZalohy();
  /* Company headers can be saved straight from the expanded card — otherwise
     you would have to scroll all the way down to the data backup for the button. */
  document.querySelectorAll('[data-ulozit-firmy]').forEach(function(b){
    b.onclick=async function(){
      /* only the fields that actually changed are sent (4.5) — a concurrent edit of
         another company's header by a colleague is not overwritten */
      const zmena={};
      document.querySelectorAll('[data-f]').forEach(function(i){
        const f=i.dataset.f, k=i.dataset.k, puv=(S.nastaveni.firmy[f]||{})[k];
        if(i.value!==String(puv==null?'':puv)){ zmena[f]=zmena[f]||{}; zmena[f][k]=i.value; }
      });
      if(!Object.keys(zmena).length){ toast('The header has not changed.'); return; }
      if(!await ulozNastaveniKonzole({firmy:zmena})) return;
      toast('Company header saved.'); renderKonzole();
    };
  });
  const btkTed=$('#n-btk-ted');
  if(btkTed) btkTed.onclick=async function(){
    try{ const v=await api('/api/upozorneni/btk-ted',{method:'POST'}); toast(v.proc?v.proc:('Safety inspection summary sent: '+v.pocet+' '+sklonuj(v.pocet,'device','devices','devices')+'. The sending status is below.')); ukazStavUpozorneni(); }
    catch(e){ toast(e.message,{chyba:true}); }
  };
  $('#ulozit-elektro').onclick=async function(){
    const seznam=$('#n-elektro').value.split('\n').map(function(x){return x.trim();}).filter(Boolean);
    if(!await ulozNastaveniKonzole({elektroVeliciny:seznam})) return;
    $('#n-elektro').value=elektroVeliciny(S.nastaveni).join('\n');
    toast('Measured quantities saved.');
  };
  $('#ulozit-upozorneni').onclick=async function(){
    /* only the items of this card (4.5) — rates and headers are not overwritten */
    if(!await ulozNastaveniKonzole({emailServis:$('#n-servis').value.trim(), upozornitVrchniho:$('#n-up-vrchni').checked,
                   upozornitTechnika:$('#n-up-technik').checked, btkVyhledDnu:Math.max(0,parseInt($('#n-btk-dnu').value)||0)})) return;
    toast('Notifications saved.');
    ukazStavUpozorneni();
  };
  /* Each card has its own button — people overlooked the single shared one at the bottom
     (up to 4.3 in the Data backup card) and rates stayed unsaved. */
  $('#ulozit-sazby').onclick=async function(){
    const koef=num('n-koef')||1.25;
    /* the server accepts only 0.5–3; out of range it would silently save 1.25 */
    if(koef<0.5||koef>3){ toast('The road route coefficient must be between 0.5 and 3 (usually 1.25).'); $('#n-koef').focus(); return; }
    if(!await ulozNastaveniKonzole({hodinovaSazba:num('n-hod'), sazbaKm:num('n-km'), koeficient:koef, sazbaSkoleni:num('n-skoleni')})) return;
    toast('Rates saved. They will be used for newly created orders.');
  };
  $('#export').onclick=function(){
    /* The Manager downloads a full backup from the server — including the device registry
       and stock. Previously only what the browser happened to have loaded was saved (4.5). */
    if(jeSpravce()){ stahniZalohuServeru(); return; }
    const b=new Blob([JSON.stringify(S,null,2)],{type:'application/json'});
    const a=document.createElement('a');a.href=URL.createObjectURL(b);
    a.download='backup-service-'+dnesIso()+'.json';a.click();
  };
  const impBtn=$('#import-btn');
  if(impBtn){
    impBtn.onclick=function(){$('#import').click();};
    $('#import').onchange=async function(e){
      const f=e.target.files[0];if(!f)return;
      e.target.value='';
      if(ZALOHA_BEZI){ toast('A backup is being restored right now — wait until it finishes.'); return; }
      if(!confirm('Restore the backup “'+f.name+'”? Orders, providers and settings from the backup will be written to the server and will overwrite records with the same identifiers. Newer changes in the application may be overwritten.')) return;
      /* a long restore must not be interrupted by the console locking — under 10 minutes left you enter again (a new hour) */
      if(KONZOLE_DO-Date.now()<10*60000){ try{ await pockejNaKonzoli(); }catch(x){ return; } }
      const r=new FileReader();
      r.onload=function(){
        let z;
        try{
          z=JSON.parse(r.result);
          if(!z || !Array.isArray(z.objednavky)) throw new Error('no orders');
        }catch(err){ toastChyba('Could not read the file — it is not a backup in JSON format.'); return; }
        nactiZalohu(z);
      };
      r.readAsText(f);
    };
  }
}

/* ---------- restoring a JSON backup (V6) ----------
   Orders are sent in batches (500) so the server truncates nothing, and at the end
   it is compared how many of them the server really processed from the file. A difference is never passed over silently. */
const DAVKA_ZALOHY=500;
let ZALOHA_BEZI=false;
let ZALOHA_STAV=null;     // {text, trida:'prubeh'|'ok'|'varovani'|'chyba', radky:[]} — survives a redraw of Settings
function vykresliStavZalohy(){
  const box=document.getElementById('zaloha-stav'); if(!box) return;
  if(!ZALOHA_STAV){ box.hidden=true; box.textContent=''; return; }
  box.hidden=false;
  box.className='zaloha-stav '+ZALOHA_STAV.trida;
  box.innerHTML='<b>'+esc(ZALOHA_STAV.text)+'</b>'+(ZALOHA_STAV.radky||[]).map(function(r){ return '<div>'+esc(r)+'</div>'; }).join('');
}
function nastavStavZalohy(text,trida,radky){ ZALOHA_STAV={text:text,trida:trida,radky:radky||[]}; vykresliStavZalohy(); }

async function nactiZalohu(z){
  const vseVSouboru=z.objednavky;
  const celkemVSouboru=vseVSouboru.length;
  /* Duplicate ids in the file: the server would process the batches one after another and a later occurrence would overwrite
     an earlier one, yet both would be counted as “saved”. So each id is sent once
     (the last occurrence wins) and the difference is reported (4.6.0). */
  const poId=new Map(); const bezIdSeznam=[];
  vseVSouboru.forEach(function(o){
    if(o && typeof o==='object' && o.id) poId.set(String(o.id),o);
    else bezIdSeznam.push(o);
  });
  const vse=Array.from(poId.values()).concat(bezIdSeznam);
  const celkem=vse.length;
  const duplicit=celkemVSouboru-celkem;
  const bezId=bezIdSeznam.length;
  const poskytovatele=(Array.isArray(z.poskytovatele)?z.poskytovatele:[]).filter(function(p){ return p && typeof p==='object' && !p._novy; });
  ZALOHA_BEZI=true;
  const tl=$('#import-btn'); if(tl) tl.disabled=true;
  /* What is in progress and waiting in the queue is sent first so the backup does not overwrite it from the other side. */
  try{ if(nekoKUlozeni()) await uloz(); }
  catch(e){
    ZALOHA_BEZI=false; if(tl) tl.disabled=false;
    nastavStavZalohy('The backup was not restored.','chyba',['Changes waiting in the browser should be saved first, but saving failed. Try again once the server is available.']);
    return;
  }
  let ulozeno=0, konfliktu=0, zastaveno='', poskOdmitnuti='', zpracovanoDavek=0;
  const odmitnute=[]; const precislovane=[];
  const davek=Math.max(1,Math.ceil(celkem/DAVKA_ZALOHY));
  let odeslano=0;
  try{
    for(let d=0; d<davek; d++){
      const od=d*DAVKA_ZALOHY;
      nastavStavZalohy('Saving '+cisloTisice(od)+' / '+cisloTisice(celkem)+'…','prubeh');
      const telo={objednavky:vse.slice(od,od+DAVKA_ZALOHY).map(function(o){ return (o&&typeof o==='object'&&o.id)?prevedNaV4(o):o; }),obnovaZalohy:true};
      /* providers, settings and number sequences go with the first batch */
      if(d===0){
        if(poskytovatele.length) telo.poskytovateleZmeny=poskytovatele;
        if(z.nastaveni && typeof z.nastaveni==='object') telo.nastaveni=z.nastaveni;
        if(z.seq && typeof z.seq==='object') telo.seq=z.seq;
      }
      const v=await api('/api/ulozit',{method:'POST',body:JSON.stringify(telo)});
      zpracovanoDavek++;
      odeslano+=telo.objednavky.length;
      ulozeno+=(v.ulozene||[]).length;
      konfliktu+=(v.konflikty||[]).length;
      (v.odmitnute||[]).forEach(function(x){ odmitnute.push(x); });
      if(v.poskytovateleOdmitnuti) poskOdmitnuti=v.poskytovateleOdmitnuti;
      (v.precislovane||[]).forEach(function(x){ precislovane.push(x); });
    }
  }catch(e){
    zastaveno=e.message||'unknown error';
  }
  ZALOHA_BEZI=false; if(tl) tl.disabled=false;

  /* summary: how many saved, how many rejected and why, how many in conflict */
  const pocetOdm=odmitnute.length;
  const zprac=ulozeno+pocetOdm+konfliktu+bezId;
  const radky=[];
  radky.push('In file: '+cisloTisice(celkemVSouboru)+(duplicit?' (after merging duplicates '+cisloTisice(celkem)+')':'')+' · saved: '+cisloTisice(ulozeno)+' · rejected: '+cisloTisice(pocetOdm)+' · in conflict: '+cisloTisice(konfliktu)
    +(bezId?' · without an identifier (skipped): '+cisloTisice(bezId):''));
  if(pocetOdm){
    const duvody={}; odmitnute.forEach(function(x){ const t=x.chyba||'no reason given'; duvody[t]=(duvody[t]||0)+1; });
    Object.keys(duvody).slice(0,6).forEach(function(t){ radky.push('Rejected ('+duvody[t]+'×): '+t); });
    if(Object.keys(duvody).length>6) radky.push('… and other reasons.');
  }
  if(duplicit) radky.push('The file contains '+cisloTisice(duplicit)+' duplicate '+sklonuj(duplicit,'order','orders','orders')
    +' (the same id several times) — each was saved only once, the last occurrence in the file wins.');
  if(precislovane.length){
    radky.push(cisloTisice(precislovane.length)+' '+sklonuj(precislovane.length,'order was','orders were','orders were')+' given a new number because the original already belongs to another order (the original number is in the note):');
    precislovane.slice(0,6).forEach(function(x){ radky.push('original number '+(x.puvodni||'—')+' → new number '+(x.nove||'—')); });
    if(precislovane.length>6) radky.push('… and '+cisloTisice(precislovane.length-6)+' more.');
  }
  if(konfliktu) radky.push('In conflict ('+konfliktu+'): the server has a newer version of the same order, the server version was kept.');
  if(poskOdmitnuti) radky.push('Providers: '+poskOdmitnuti);
  let text, trida;
  if(zastaveno){
    text='Restoring the backup stopped: '+zastaveno;
    radky.unshift('Processed '+zpracovanoDavek+' of '+davek+' '+sklonuj(davek,'batch','batches','batches')+' of '+DAVKA_ZALOHY+' orders, sent '+cisloTisice(odeslano)+' of '+cisloTisice(celkem)+'. Orders already saved on the server were kept; you can restore the backup again.');
    trida='chyba';
  }else if(zprac!==celkem){
    text='WARNING: the server processed only '+cisloTisice(zprac)+' of '+cisloTisice(celkem)+' orders in the file — the backup was NOT restored in full.';
    trida='chyba';
  }else if(pocetOdm||konfliktu||bezId||poskOdmitnuti){
    text='Backup restored, but not everything: '+cisloTisice(ulozeno)+' of '+cisloTisice(celkem)+' orders saved.';
    trida='varovani';
  }else if(duplicit||precislovane.length){
    text='Backup restored: all '+cisloTisice(celkem)+' orders saved'
      +(duplicit?', the file contains '+cisloTisice(duplicit)+' duplicate '+sklonuj(duplicit,'order','orders','orders'):'')
      +(precislovane.length?', '+cisloTisice(precislovane.length)+' '+sklonuj(precislovane.length,'was','were','were')+' given a new number':'')+'.';
    trida='varovani';
  }else{
    text='Backup restored: all '+cisloTisice(celkem)+' orders saved.';
    trida='ok';
  }
  nastavStavZalohy(text,trida,radky);
  /* the application is brought in line with what is really on the server */
  try{ await nacti(); }catch(e){}
  S.objednavky=S.objednavky||[]; S.seq=S.seq||{}; S.poskytovatele=S.poskytovatele||[];
  renderSeznam(); if(vKonzoli()) renderKonzole();
  toast(text,{chyba:trida==='chyba'||trida==='varovani'});
}

/* ---------- last backup on the server (Manager only) ---------- */
function datumCasZalohy(d){
  const dvou=function(n){ return String(n).padStart(2,'0'); };
  return d.getDate()+' '+MESICE[d.getMonth()]+' '+d.getFullYear()+' '+dvou(d.getHours())+':'+dvou(d.getMinutes());
}
async function ukazPosledniZalohu(){
  const box=document.getElementById('zaloha-posledni');
  if(!box || !jeSpravce()) return;
  let z;
  try{ z=await api('/api/zdravi-podrobne'); }
  catch(e){ box.className='zaloha-posledni varovani'; box.textContent='Could not determine the last backup: '+e.message; return; }
  const p=z && z.zalohaPosledni;
  const kdy=p && p.kdy ? new Date(p.kdy) : null;
  let text, varovani=false;
  if(!kdy || isNaN(kdy)){
    text='Last backup: none yet. Check that the nightly backup is being created.';
    varovani=true;
  }else{
    const mb=(p.velikostMb==null||isNaN(Number(p.velikostMb))) ? '' : ', '+Number(p.velikostMb).toLocaleString('en-GB',{maximumFractionDigits:Number(p.velikostMb)<1?2:1})+' MB';
    text='Last backup: '+datumCasZalohy(kdy)+mb;
    if(Date.now()-kdy.getTime()>36*3600*1000){ text+=' — it is older than 36 hours, check the nightly backup.'; varovani=true; }
  }
  box.className='zaloha-posledni '+(varovani?'varovani':'ok');
  /* label separately so the whole line (date, size, warning) stays together in one element */
  box.textContent='';
  const popisek=document.createElement('b'); popisek.textContent='Last backup:';
  box.appendChild(popisek);
  box.appendChild(document.createTextNode(' '+text.replace(/^Last backup:\s*/,'')));
}
/* Shows in one place whether sending notifications really works
   and how the last attempt went. Without it you can only guess why nothing arrives. */
async function ukazStavUpozorneni(){
  const box=document.getElementById('stav-upozorneni');
  if(!box) return;
  let v;
  try{ v=await api('/api/upozorneni/stav'); }
  catch(e){ box.textContent=textChyby('Could not determine the sending status',e); return; }

  let h;
  if(!v.zapnuto){
    h='<b style="color:var(--amber)">Sending is switched off.</b> '
      +(jeSpravce()?'You can switch it on below in the Mail download and sending section.'
                   :'It is switched on by the Manager in the console, in the Mail download and sending section.');
  }else if(!v.funguje){
    h='<b style="color:var(--red)">Notifications are not being sent:</b> '+esc(v.potize.join('; '))+'.';
  }else{
    h='<b style="color:var(--green)">Sending is ready.</b> New orders go to '
      +esc(v.vrchni)+', technicians receive theirs at their account address.';
  }
  const p=v.posledni;
  if(p){
    h+='<br>Last attempt '+kdyText(p.kdy)+' — '+esc(p.akce||'')+': '
      +(p.ok?('<span style="color:var(--green)">sent to '+esc(p.komu)+'</span>')
             :('<span style="color:var(--red)">'+esc(p.popis||'failed')+'</span>'));
  }else if(v.zapnuto){
    h+='<br>No notification has been sent yet.';
  }
  /* failed sends in the last week (counted by the server) */
  const chyb=Number(v.chyby7dni)||0;
  if(chyb>0){
    h+='<br><b style="color:var(--red)" class="chyby7dni">In the last 7 days '+chyb+' '+sklonuj(chyb,'notification','notifications','notifications')+' could not be sent — see the activity log</b>';
  }
  box.innerHTML=h;
}

/* ============================================================
   User management (Manager only)
   ============================================================ */
let UZIVATELE=[];

async function nactiUzivatele(){
  const box=document.getElementById('uzivatele-seznam');
  if(!box) return;
  try{ UZIVATELE=await api('/api/uzivatele'); }
  catch(e){ box.innerHTML='<span style="color:var(--red)">Could not load the user list: '+esc(e.message)+'</span>'; return; }
  renderUzivatele();
}

function renderUzivatele(){
  const box=document.getElementById('uzivatele-seznam');
  if(!box) return;
  box.className='';
  box.innerHTML=
   '<p class="hint" style="margin-top:0">Each account has one role. <b>Office</b> creates and handles orders, '
  +'a <b>technician</b> sees only the jobs assigned to them and can only change their status. '
  +'Every account with the technician role immediately appears in the list when assigning a job — under the name filled in here. '
  +'A <b>Viewer</b> sees everything including the console, but changes nothing. '
  +'There is at most one <b>Admin</b>; only they may change their account and the role is assigned only on the server.</p>'
  +UZIVATELE.map(radekUzivatele).join('')
  +'<div class="card" style="margin:16px 0 0;background:var(--paper)"><h3 style="margin-top:0">New user</h3>'
    +'<div class="row">'
      +'<div class="field"><label for="nu-email">Email</label><input type="email" id="nu-email" autocomplete="off"></div>'
      +'<div class="field"><label for="nu-jmeno">Full name</label><input type="text" id="nu-jmeno"></div>'
    +'</div>'
    +'<div class="row">'
      +'<div class="field"><label for="nu-role">Role</label><select id="nu-role">'
        +ROLE_K_PRIDELENI.map(function(r){return '<option value="'+r+'"'+(r==='prijem'?' selected':'')+'>'+esc(popisRole(r))+'</option>';}).join('')
      +'</select></div>'
      +'<div class="field"><label for="nu-heslo">Password (min. 8 characters)</label><input type="password" id="nu-heslo" autocomplete="new-password"></div>'
    +'</div>'
    +'<div class="btns"><button class="btn" id="nu-zalozit" type="button">Create account</button></div>'
    +'<div id="nu-vysledek" style="font-size:13px;margin-top:8px"></div>'
  +'</div>';

  document.getElementById('nu-zalozit').onclick=zalozUzivatele;

  Array.prototype.forEach.call(box.querySelectorAll('[data-ulozit]'),function(b){
    b.onclick=function(){ulozUzivatele(b.dataset.ulozit,b);};
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-heslo]'),function(b){
    b.onclick=function(){zmenHesloUzivateli(b.dataset.heslo);};
  });
}

/* Roles that can be assigned from the console. Admin is not among them — it is assigned only on the server. */
const ROLE_K_PRIDELENI=['spravce','prijem','technik','kukatko'];
function radekUzivatele(u){
  const jaSam = JA && JA.email===u.email;
  const admin = u.role==='admin';
  /* Others see the admin account read-only (the server would reject a change anyway). */
  if(admin && !jaSam){
    return '<div class="card" data-uziv="'+esc(u.id)+'" style="margin:10px 0">'
      +'<div style="display:flex;gap:10px;align-items:baseline;flex-wrap:wrap">'
        +'<b>'+esc(u.email)+'</b><span class="sub">'+esc(u.jmeno||'no name')+'</span><span class="tag prirazena">Admin</span>'
      +'</div>'
      +'<p class="hint" style="margin:8px 0 0">The admin account may be changed only by the admin.</p>'
    +'</div>';
  }
  return '<div class="card" data-uziv="'+esc(u.id)+'" style="margin:10px 0;'+(u.aktivni?'':'opacity:.6')+'">'
    +'<div style="display:flex;gap:10px;align-items:baseline;flex-wrap:wrap">'
      +'<b>'+esc(u.email)+'</b>'
      +'<span class="sub">'+esc(u.jmeno||'no name')+'</span>'
      +(admin?'<span class="tag prirazena">Admin</span>':'')
      +(u.aktivni?'':'<span class="tag nova">blocked</span>')
      +(jaSam?'<span class="sub">(that is you)</span>':'')
    +'</div>'
    +'<div class="row" style="margin-top:8px">'
      +'<div class="field"><label for="u-'+esc(u.id)+'-jmeno">Name</label><input type="text" class="u-jmeno" id="u-'+esc(u.id)+'-jmeno" value="'+esc(u.jmeno||'')+'"></div>'
      +'<div class="field"><label for="u-'+esc(u.id)+'-role">Role</label><select class="u-role" id="u-'+esc(u.id)+'-role" data-role-select'+(jaSam?' disabled':'')+'>'
        +(admin?['admin']:ROLE_K_PRIDELENI).map(function(r){return '<option value="'+r+'"'+(u.role===r?' selected':'')+'>'+esc(popisRole(r))+'</option>';}).join('')
      +'</select>'+(admin?'<div class="hint">The Admin role can be handed over or removed only on the server.</div>':'')+'</div>'
    +'</div>'
    +'<div class="btns" style="margin-top:4px">'
      +'<button class="btn sm" data-ulozit="'+esc(u.id)+'" type="button">Save</button>'
      +'<button class="btn quiet sm" data-heslo="'+esc(u.id)+'" type="button">Set a new password</button>'
      +(jaSam?'':'<label class="sub" style="display:flex;align-items:center;gap:6px"><input type="checkbox" class="u-aktivni" id="u-'+esc(u.id)+'-aktivni"'+(u.aktivni?' checked':'')+'> account is active</label>')
    +'</div>'
  +'</div>';
}

async function ulozUzivatele(id,tlacitko){
  const r=document.querySelector('[data-uziv="'+id+'"]');
  if(!r) return;
  const role=r.querySelector('.u-role').value;
  const akt=r.querySelector('.u-aktivni');
  const telo={
    jmeno:r.querySelector('.u-jmeno').value.trim(),
    role:role,
    aktivni:akt?akt.checked:true
  };
  if(role==='technik' && !telo.jmeno){
    toast('Fill in the name for a technician — jobs are assigned under it.'); return;
  }
  tlacitko.disabled=true;
  try{
    await api('/api/uzivatele/'+encodeURIComponent(id),{method:'PUT',body:JSON.stringify(telo)});
    toast('Account saved.');
    const d=await api('/api/stav'); TECHNICI=d.technici||[];   // so they are immediately in the list on jobs
    await nactiUzivatele();
  }catch(e){ toast(textChyby('Saving failed',e),{chyba:true}); tlacitko.disabled=false; }
}

/* A password for another user is entered in a dialog of its own: two password fields (the password is not
   shown while typing) and a match check — a typo would otherwise lock a colleague out. Previously prompt(). */
function zmenHesloUzivateli(id){
  const u=UZIVATELE.find(function(x){return x.id===id;});
  const zavri=function(){ zavriDialog(document.getElementById('heslo-uziv-okno')); };
  const okno=ukazDialog({id:'heslo-uziv-okno', predpona:'hu', titulek:'New password for '+(u?u.email:'the user'),
    text:'<div class="okno-popis">The password must be at least 8 characters long. The user must sign in again after the change.</div>'
      +'<div class="field"><label for="hu-nove">New password</label><input type="password" id="hu-nove" autocomplete="new-password"></div>'
      +'<div class="field"><label for="hu-nove2">New password again</label><input type="password" id="hu-nove2" autocomplete="new-password"></div>'
      +'<div id="hu-hlaska" class="okno-chyba" role="alert"></div>',
    zavri:zavri, vychozi:'hu-ulozit',
    tlacitka:[
      {id:'hu-ulozit', text:'Save password', akce:ulozit},
      {id:'hu-zrusit', text:'Cancel', trida:'quiet', akce:zavri}
    ]});
  /* initial focus belongs to the first field */
  const prvni=document.getElementById('hu-nove'); if(prvni) prvni.focus();
  /* Enter saves only in the fields, not on the Cancel button. The window is reused for every
     user, so the listener is OVERWRITTEN (onkeydown), not added — otherwise Enter
     would also trigger saving for users from earlier closed dialogs (4.6.0). */
  okno.onkeydown=function(e){
    if(e.key==='Enter' && e.target && e.target.tagName==='INPUT'){ e.preventDefault(); ulozit(); }
  };
  async function ulozit(){
    const hl=document.getElementById('hu-hlaska');
    const a=document.getElementById('hu-nove').value, b=document.getElementById('hu-nove2').value;
    if(a.length<8){ hl.textContent='The password must be at least 8 characters long.'; return; }
    if(a!==b){ hl.textContent='The passwords do not match — a typo?'; return; }
    const tl=document.getElementById('hu-ulozit'); tl.disabled=true; hl.textContent='';
    try{
      await api('/api/uzivatele/'+encodeURIComponent(id)+'/heslo',{method:'POST',body:JSON.stringify({heslo:a})});
      zavri();
      toast('Password set. The user must sign in again.');
    }catch(e){ hl.textContent=e.message; tl.disabled=false; }
  }
}

async function zalozUzivatele(){
  const v=document.getElementById('nu-vysledek');
  const role=document.getElementById('nu-role').value;
  const telo={
    email:document.getElementById('nu-email').value.trim(),
    jmeno:document.getElementById('nu-jmeno').value.trim(),
    heslo:document.getElementById('nu-heslo').value,
    role:role
  };
  if(role==='technik' && !telo.jmeno){
    v.style.color='var(--red)'; v.textContent='Fill in the name for a technician — jobs are assigned under it.'; return;
  }
  v.style.color='var(--ink-soft)'; v.textContent='Creating…';
  try{
    await api('/api/uzivatele',{method:'POST',body:JSON.stringify(telo)});
    v.style.color='var(--green)'; v.textContent='Account '+telo.email+' created.';
    document.getElementById('nu-email').value='';
    document.getElementById('nu-jmeno').value='';
    document.getElementById('nu-heslo').value='';
    const d=await api('/api/stav'); TECHNICI=d.technici||[];   // so they are immediately in the list on jobs
    await nactiUzivatele();
    toast('User created.');
  }catch(e){ v.style.color='var(--red)'; v.textContent=textChyby('Failed',e); }
}

/* ---- email mailbox settings (Manager only) ---- */
const PREDVOLBY_POSTA={
  'Seznam.cz':{host:'imap.seznam.cz',port:993,smtpHost:'smtp.seznam.cz',smtpPort:465},
  'Gmail':{host:'imap.gmail.com',port:993,smtpHost:'smtp.gmail.com',smtpPort:465},
  'Microsoft 365 / Outlook':{host:'outlook.office365.com',port:993,smtpHost:'smtp.office365.com',smtpPort:587}
};
async function nactiNastaveniPosty(){
  const box=document.getElementById('posta-formular');
  if(!box) return;
  let n;
  try{ n=await api('/api/posta/nastaveni'); }
  catch(e){ box.innerHTML='<span style="color:var(--red)">Could not load the mailbox settings: '+esc(e.message)+'</span>'; return; }

  box.className='';
  box.innerHTML=
   '<div class="field"><label><input type="checkbox" id="ps-zapnuto"'+(n.zapnuto!==false?' checked':'')+'> Download orders from the mailbox automatically</label></div>'
  +'<div class="field"><label for="ps-predvolba">Mailbox provider</label><select id="ps-predvolba">'
    +'<option value="">— choose and the server and port will be filled in —</option>'
    +Object.keys(PREDVOLBY_POSTA).map(function(k){return '<option>'+k+'</option>';}).join('')
  +'</select></div>'
  +'<div class="row">'
    +'<div class="field"><label for="ps-host">Incoming mail server (IMAP)</label><input type="text" id="ps-host" placeholder="imap.seznam.cz" value="'+esc(n.host||'')+'"></div>'
    +'<div class="field" style="flex:0 0 110px"><label for="ps-port">Port</label><input type="number" id="ps-port" value="'+(n.port||993)+'"></div>'
  +'</div>'
  +'<div class="row">'
    +'<div class="field"><label for="ps-user">Login name (email)</label><input type="text" id="ps-user" autocomplete="off" value="'+esc(n.user||'')+'"></div>'
    +'<div class="field"><label for="ps-pass">App password</label><input type="password" id="ps-pass" autocomplete="new-password" value="'+esc(n.pass||'')+'">'
      +(n.hesloChyba?'<div class="hint" style="color:var(--red)">'+esc(n.hesloChyba)+'</div>'
                    :'<div class="hint">The server stores the password encrypted and never sends it back to the browser.</div>')+'</div>'
  +'</div>'
  +'<div class="row">'
    +'<div class="field"><label for="ps-slozka">Mailbox folder</label><input type="text" id="ps-slozka" value="'+esc(n.slozka||'INBOX')+'"></div>'
    +'<div class="field" style="flex:0 0 150px"><label for="ps-interval">Check every (min)</label><input type="number" id="ps-interval" min="2" value="'+(n.intervalMin||10)+'"></div>'
    +'<div class="field" style="flex:0 0 150px"><label for="ps-dnu">Scan messages from the last (days)</label><input type="number" id="ps-dnu" min="1" value="'+(n.dnuZpet||7)+'"></div>'
  +'</div>'
  +'<div class="field"><label for="ps-jenod">Only accept from senders (optional)</label><input type="text" id="ps-jenod" placeholder="fnol.cz, vfn.cz" value="'+esc(n.jenOd||'')+'"></div>'
  +'<div class="hint">If you leave it empty, the server scans all messages. Enter parts of addresses separated by commas to limit it to certain hospitals.</div>'
  +'<div class="field" style="margin-top:10px"><label><input type="checkbox" id="ps-cert"'+(n.overitCertifikat===false?' checked':'')+'> Do not require a verified server certificate</label></div>'
  +'<div class="hint">Tick only for your own (in-house) mail server that uses a self-issued certificate. For Seznam, Gmail and Microsoft leave it unticked — for them such an error means someone is intercepting the connection.</div>'
  +'<div class="btns"><button class="btn" id="ps-ulozit" type="button">Save mailbox settings</button>'
  +'<button class="btn quiet" id="ps-zkusit" type="button">Save and test now</button></div>'
  +'<div id="ps-vysledek" style="margin-top:10px;font-size:13px"></div>'

  +'<h3 style="margin-top:26px;border-top:1px solid var(--line);padding-top:18px">Sending notifications</h3>'
  +'<p class="hint" style="margin-top:0">The application can also write from the same mailbox: to the service lead about a new order and to the technician about an assigned job. The login name and password are taken from above, you only need to fill in the outgoing mail server.</p>'
  +'<p class="hint">Once the outgoing mail server is filled in, a message that someone writes themselves can also be sent from the order detail — signed with their name, but from this company address. The checkbox below controls only the automatic notifications.</p>'
  +'<div class="field"><label><input type="checkbox" id="ps-odeslat"'+(n.odesilatZapnuto?' checked':'')+'> Send notifications by email</label></div>'
  +'<div class="row">'
    +'<div class="field"><label for="ps-smtp">Outgoing mail server (SMTP)</label>'
      +'<input type="text" id="ps-smtp" placeholder="'+esc(n.smtpNavrh||'smtp.seznam.cz')+'" value="'+esc(n.smtpHost||'')+'"></div>'
    +'<div class="field" style="flex:0 0 110px"><label for="ps-smtpport">Port</label>'
      +'<input type="number" id="ps-smtpport" value="'+(n.smtpPort||465)+'"></div>'
  +'</div>'
  +'<div class="hint">Port 465 is encrypted from the start, 587 is encrypted after login. If unsure, leave 465. '
    +(n.smtpNavrh?('If you leave the address empty, <b>'+esc(n.smtpNavrh)+'</b> is used.'):'')+'</div>'
  +'<div class="field" style="margin-top:10px"><label for="ps-od">Sender address (optional)</label>'
    +'<input type="text" id="ps-od" placeholder="'+esc(n.user||'servis@medoryx.example')+'" value="'+esc(n.smtpOd||'')+'"></div>'
  +'<div class="hint">Empty = messages are sent from the same address the application uses to sign in to the mailbox.</div>'
  +'<div class="btns"><button class="btn quiet" id="ps-zkusmail" type="button">Save and send a test message</button></div>'
  +'<div id="ps-vysledek-mail" style="margin-top:10px;font-size:13px"></div>';

  document.getElementById('ps-predvolba').onchange=function(){
    const p=PREDVOLBY_POSTA[this.value];
    if(!p) return;
    document.getElementById('ps-host').value=p.host;
    document.getElementById('ps-port').value=p.port;
    document.getElementById('ps-smtp').value=p.smtpHost;
    document.getElementById('ps-smtpport').value=p.smtpPort;
  };
  document.getElementById('ps-ulozit').onclick=function(){ulozNastaveniPosty(false);};
  document.getElementById('ps-zkusit').onclick=function(){ulozNastaveniPosty(true);};
  document.getElementById('ps-zkusmail').onclick=function(){ulozNastaveniPosty('mail');};
}
async function ulozNastaveniPosty(vyzkouset){
  let v=document.getElementById('ps-vysledek');
  const data={
    zapnuto:document.getElementById('ps-zapnuto').checked,
    host:document.getElementById('ps-host').value.trim(),
    port:Number(document.getElementById('ps-port').value)||993,
    secure:true,
    user:document.getElementById('ps-user').value.trim(),
    pass:document.getElementById('ps-pass').value,
    slozka:document.getElementById('ps-slozka').value.trim()||'INBOX',
    intervalMin:Math.max(2,Number(document.getElementById('ps-interval').value)||10),
    dnuZpet:Math.max(1,Number(document.getElementById('ps-dnu').value)||7),
    jenOd:document.getElementById('ps-jenod').value.trim(),
    overitCertifikat:!document.getElementById('ps-cert').checked,
    odesilatZapnuto:document.getElementById('ps-odeslat').checked,
    smtpHost:document.getElementById('ps-smtp').value.trim(),
    smtpPort:Number(document.getElementById('ps-smtpport').value)||465,
    smtpOd:document.getElementById('ps-od').value.trim()
  };
  if(vyzkouset==='mail') v=document.getElementById('ps-vysledek-mail');
  v.style.color='var(--ink-soft)'; v.textContent='Saving…';
  try{
    await api('/api/posta/nastaveni',{method:'POST',body:JSON.stringify(data)});
  }catch(e){ v.style.color='var(--red)'; v.textContent=textChyby('Saving failed',e); return; }

  /* test message — verifies outgoing mail */
  if(vyzkouset==='mail'){
    if(!data.odesilatZapnuto){
      v.style.color='var(--red)';
      v.textContent='Saved, but sending is switched off — tick “Send notifications by email”.';
      return;
    }
    v.textContent='Sending a test message…';
    try{
      const r=await api('/api/posta/zkouska-odeslani',{method:'POST',body:JSON.stringify({})});
      v.style.color = r.ok ? 'var(--green)' : 'var(--red)';
      v.textContent = r.ok ? r.popis+' Check the mailbox.' : ('Could not send: '+r.popis);
    }catch(e){ v.style.color='var(--red)'; v.textContent='Error while sending: '+e.message; }
    ukazStavUpozorneni();
    return;
  }

  if(!vyzkouset){ v.style.color='var(--green)'; v.textContent='Saved. The server will check the mailbox every '+data.intervalMin+' minutes.'; toast('Mailbox settings saved.'); return; }

  v.textContent='Trying to sign in to the mailbox…';
  try{
    const r=await api('/api/posta/stahnout',{method:'POST'});
    if(r.ok){
      v.style.color='var(--green)';
      v.textContent='The connection works. Messages scanned: '+r.prohlednuto+', new orders: '+r.novych+'.';
      const d=await api('/api/stav');
      KANDIDATI_SERVER=d.kandidati||[]; POSTA_STAV=d.posta||null; ukazPocetKandidatu();
    }else{
      v.style.color='var(--red)';
      v.textContent='Could not open the mailbox: '+(r.popis||'unknown error');
    }
  }catch(e){ v.style.color='var(--red)'; v.textContent='Error during the test: '+e.message; }
}
