/* 30-seznam.js — order list and the summary overview for the manager
   Part of the Service records application. All files in the js/ folder
   share one global scope and are loaded in the order of the number in their name. */

/* Newest orders at the top (by date received, then by number). Up to 4.4
   the list was simply reversed — so after the page loaded the jobs
   nobody had touched for a long time were at the top and a newly created one ended up at the bottom (4.5). */
function novejsiNahore(a,b){
  return String(b.vytvoreno||'').localeCompare(String(a.vytvoreno||''))
      || String(b.cislo||'').localeCompare(String(a.cislo||''));
}
/* Customer order number for comparison — ignoring spaces and letter case. */
function normCisloObj(c){ return bez(String(c==null?'':c)).replace(/\s+/g,''); }
/* Orders with the same customer order number — a duplicate warning,
   typically a forwarded e-mail with the same order (4.5). */
function objednavkySCislemObjednatele(c,krome){
  const q=normCisloObj(c); if(!q) return [];
  return S.objednavky.filter(function(o){ return o.id!==krome && normCisloObj(o.cisloObjednatele)===q; });
}
function popisDuplicit(seznam){
  return seznam.slice(0,3).map(function(o){ return o.cislo+' ('+((o.objednatel&&o.objednatel.nazev)||'untitled')+', '+(NAZVY_STAVU[o.stav]||o.stav)+')'; }).join(', ')
    +(seznam.length>3?' and others':'');
}

/* ---------- order list ----------
   The list shell (filters, counts, empty listing) is built once in renderSeznam().
   On every later change (search, filter, background data refresh) only the listing
   #seznam-vypis and the counts are redrawn — the Search field is not redrawn, so it keeps its cursor and focus.
   The search waits 150 ms after the last keystroke, the first 200 rows are rendered and the rest on a button. */
const SEZNAM_KROK=200;
const SEZNAM={objs:[], limit:SEZNAM_KROK, casovac:null, prazdny:null, firmy:''};
/* the search text is built once per job; it is recalculated only when the job changes */
let SEZNAM_TEXTY=new WeakMap();
function textProHledani(o){
  const klic=(o._verze||'')+'|'+jmenoTechnika(o)+'|'+((o.objednatel&&o.objednatel.nazev)||'')+'|'+(o.pristroje||[]).length+'|'+(o.cisloObjednatele||'');
  const c=SEZNAM_TEXTY.get(o);
  if(c && c.k===klic) return c.t;
  const ob=o.objednatel||{};
  const t=bez([o.cislo,o.cisloObjednatele,ob.nazev,ob.osoba,ob.mesto,jmenoTechnika(o),
    (o.pristroje||[]).map(function(p){return p.nazev+' '+p.sn+' '+(p.inv||'');}).join(' ')].join(' '));
  SEZNAM_TEXTY.set(o,{k:klic,t:t});
  return t;
}
/* bezStavu: for the counts in the state switcher — all other filters apply (4.9.0) */
function seznamPodleFiltru(bezStavu){
  const q=bez(FILTR.text), dnes=dnesIso();
  return SEZNAM.objs.filter(function(o){
    if(FILTR.firma && (o.dodavatel||'')!==FILTR.firma) return false;
    if(!bezStavu && FILTR.stav && (o.stav||'')!==FILTR.stav) return false;
    if(FILTR.druh  && (o.druh||'servis')!==FILTR.druh) return false;
    if(FILTR.poskytovatelId && (o.poskytovatelId||'')!==FILTR.poskytovatelId) return false;
    if(FILTR.poTerminu && !jePoTerminu(o,dnes)) return false;
    if(!q) return true;
    return textProHledani(o).indexOf(q)>-1;
  });
}
function firmyVSeznamu(objs){
  const firmy=[];
  objs.forEach(function(o){ if(o.dodavatel && firmy.indexOf(o.dodavatel)<0) firmy.push(o.dodavatel); });
  return firmy.sort();
}
/* Redraws only the listing and the count line. */
function prekresliVypis(){
  const vypis=$('#seznam-vypis'); if(!vypis) return;
  const objs=SEZNAM.objs, f=seznamPodleFiltru(), dnes=dnesIso();
  const zobraz=f.slice(0,SEZNAM.limit);
  const zbyva=f.length-zobraz.length;
  vypis.innerHTML = f.length
    ? '<div class="obj-tabulka"><div class="obj-hlava" aria-hidden="true"><span>No.</span><span>Customer / technician</span>'
      +'<span class="o-pristroje o-r">Devices</span><span>Requested date</span><span>State</span><span class="o-cena o-r">Excl. VAT</span></div>'
      +zobraz.map(function(o){return kartaObjednavky(o,dnes);}).join('')+'</div>'
      +(zbyva>0?'<div class="seznam-dalsi"><button type="button" class="btn quiet" id="seznam-dalsi">'
        +(zbyva>SEZNAM_KROK?'Show 200 more':'Show the remaining '+zbyva)+'</button>'
        +'<span class="hint">Showing '+zobraz.length+' of '+f.length+'.</span></div>':'')
    : '<div class="empty">No order matches the filter.</div>';
  const dalsi=$('#seznam-dalsi');
  if(dalsi) dalsi.onclick=function(){
    const stary=SEZNAM.limit;
    SEZNAM.limit+=SEZNAM_KROK; prekresliVypis();
    const prvni=document.querySelectorAll('#seznam-vypis .order')[stary];    // focus on the first newly shown row
    if(prvni) prvni.focus();
  };
  const filtrujeme = FILTR.firma||FILTR.stav||FILTR.text||FILTR.druh||FILTR.poskytovatelId||FILTR.poTerminu;
  $('#seznam-pocet').textContent = filtrujeme
    ? ('Showing '+f.length+' of '+objs.length+' '+sklonuj(objs.length,'order','orders','orders')+'.')
    : (objs.length+' '+sklonuj(objs.length,'order','orders','orders')+' in total.');
  aktualizujPoctyStavu();   // the filter changed → so did the counts per state (4.9.0)
}
/* Counts in the state switcher — according to the other filters (company, type, search…),
   so they match the listing. Up to 4.8 they were counted from the whole list, so
   “Completed 1” was shown even beside an empty listing of another company. */
function poctyStavu(){
  const f=seznamPodleFiltru(true);
  const pocty={'':f.length,nova:0,prirazena:0,dokoncena:0};
  f.forEach(function(o){ if(pocty[o.stav]!=null) pocty[o.stav]++; });
  return pocty;
}
function aktualizujPoctyStavu(){
  const pocty=poctyStavu();
  document.querySelectorAll('#f-stav button').forEach(function(b){
    const sp=b.querySelector('span'); if(sp) sp.textContent=pocty[b.dataset.stav];
  });
}
function renderSeznam(){
  clearTimeout(SEZNAM.casovac); SEZNAM.casovac=null;
  const objs=S.objednavky.slice().sort(novejsiNahore);     // sorted once per redraw, not on every keystroke
  SEZNAM.objs=objs; SEZNAM.limit=SEZNAM_KROK; SEZNAM.prazdny=!objs.length;
  const uvod = jeTechnik() ? 'Jobs assigned to you. Tap one to open the details and mark finished work.'
             : 'Overview of all received requests for validation, safety inspection, service and repair.';
  let h='<h2>'+(jeTechnik()?'My jobs':'Orders')+'</h2><p class="sub">'+uvod+'</p>';
  if(!objs.length){
    h+= jeTechnik()
      ? '<div class="empty">No job has been assigned to you yet.</div>'
      : '<div class="empty">Nothing here yet. Start with the <b>New order</b> tab — you can record an order from an e-mail, an attachment or a phone call.</div>';
    $('#v-seznam').innerHTML=h;
    return;
  }

  /* Companies for the drop-down: only those that actually appear in the list.
     The office has a single company and the technician does not deal with companies — so we do not show it to them. */
  const firmy=firmyVSeznamu(objs);
  const ukazFirmu = !jeTechnik() && firmy.length>1;
  SEZNAM.firmy=(ukazFirmu?'1':'0')+'|'+firmy.join(',');
  if(!ukazFirmu) FILTR.firma='';

  const pocty=poctyStavu();
  function segBtn(stav,text,n){
    return '<button type="button" data-stav="'+stav+'"'+(FILTR.stav===stav?' class="on" aria-pressed="true"':' aria-pressed="false"')+'>'+text+'<span>'+n+'</span></button>';
  }
  h+='<div class="filtry">'
    +'<div class="segment" role="group" aria-label="Order state" id="f-stav">'
      +segBtn('','All',pocty[''])+segBtn('nova','New',pocty.nova)+segBtn('prirazena','Assigned',pocty.prirazena)+segBtn('dokoncena','Completed',pocty.dokoncena)
    +'</div>'
    +'<div class="field" style="flex:2 1 260px"><label for="hledat">Search</label>'
      +'<input type="text" id="hledat" placeholder="Customer, our number or customer order no., serial or inventory number…" value="'+esc(FILTR.text)+'"></div>'
    +(ukazFirmu?('<div class="field" style="flex:0 1 170px"><label for="f-firma">Company</label><select id="f-firma">'
      +'<option value="">All companies</option>'
      +firmy.map(function(d){return '<option value="'+esc(d)+'"'+(FILTR.firma===d?' selected':'')+'>'+esc(d)+'</option>';}).join('')
      +'</select></div>'):'')
    +'<div class="field" style="flex:0 1 160px"><label for="f-druh">Type</label><select id="f-druh">'
      +'<option value="">Service and training</option><option value="servis"'+(FILTR.druh==='servis'?' selected':'')+'>Service only</option><option value="skoleni"'+(FILTR.druh==='skoleni'?' selected':'')+'>Training only</option></select></div>'
    +'<button class="btn quiet" id="f-zrusit" type="button">Clear filters</button>'
  +'</div>'
  +(FILTR.poskytovatelId?'<div class="stitek-filtru">Only jobs of provider <b>'+esc((poskytovatelPodleId(FILTR.poskytovatelId)||{}).nazev||'?')+'</b></div> ':'')
  +(FILTR.poTerminu?'<div class="stitek-filtru">Only unfinished jobs past the requested date</div>':'')
  +'<div class="sub" id="seznam-pocet" style="margin-bottom:10px" role="status"></div>'
  +'<div id="seznam-vypis"></div>';
  $('#v-seznam').innerHTML=h;

  /* a filter change starts again from the first 200 rows */
  function zmenaFiltru(){ SEZNAM.limit=SEZNAM_KROK; prekresliVypis(); }
  const hl=$('#hledat');
  if(hl) hl.oninput=function(){
    FILTR.text=hl.value;
    clearTimeout(SEZNAM.casovac);
    SEZNAM.casovac=setTimeout(function(){ SEZNAM.casovac=null; zmenaFiltru(); },150);
  };
  const ff=$('#f-firma');
  if(ff) ff.onchange=function(){ FILTR.firma=ff.value; zmenaFiltru(); };
  document.querySelectorAll('#f-stav button').forEach(function(b){
    b.onclick=function(){
      FILTR.stav=b.dataset.stav;
      document.querySelectorAll('#f-stav button').forEach(function(x){
        const on=x===b; x.classList.toggle('on',on); x.setAttribute('aria-pressed',on?'true':'false');
      });
      zmenaFiltru();
    };
  });
  const fd=$('#f-druh');
  if(fd) fd.onchange=function(){ FILTR.druh=fd.value; zmenaFiltru(); };
  $('#f-zrusit').onclick=function(){ FILTR={firma:'',stav:'',text:'',druh:'',poskytovatelId:'',poTerminu:false}; renderSeznam(); };
  prekresliVypis();
}
/* Background data refresh (every 20 s, or after a colleague's change): redraws only the listing and the counts,
   the Search field stays untouched with its focus and cursor. The whole shell is rebuilt only
   when the list went from empty to non-empty (or vice versa) or the list of companies changed. */
function obnovSeznam(){
  const v=document.getElementById('v-seznam');
  if(!v) return;
  const objs=S.objednavky.slice().sort(novejsiNahore);
  const firmy=firmyVSeznamu(objs);
  const klicFirem=((!jeTechnik()&&firmy.length>1)?'1':'0')+'|'+firmy.join(',');
  if(!document.getElementById('seznam-vypis') || (!objs.length)!==!!SEZNAM.prazdny || klicFirem!==SEZNAM.firmy){
    const ae=document.activeElement;
    const bylHledat=!!(ae && ae.id==='hledat');
    const sel=bylHledat?[ae.selectionStart,ae.selectionEnd]:null;
    renderSeznam();
    if(bylHledat){
      const h=document.getElementById('hledat');
      if(h){ h.focus(); try{ h.setSelectionRange(sel[0],sel[1]); }catch(e){} }
    }
    return;
  }
  SEZNAM.objs=objs;
  aktualizujPoctyStavu();
  prekresliVypis();
}

/* Today's date in the form YYYY-MM-DD in local time (the requested date
   is stored from a date-type field in the same form). */
function dnesIso(){
  const d=new Date();
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
/* An unfinished job whose requested date has already passed. */
function jePoTerminu(o,dnes){
  return o.stav!=='dokoncena' && !!o.terminPozadovany && String(o.terminPozadovany).slice(0,10)<(dnes||dnesIso());
}

/* One row of the order table. On a narrow screen it is rearranged into
   a card (CSS), so a technician in the field sees the same as the office. */
function kartaObjednavky(o,dnes){
  const s=soucty(o);
  const n=(o.pristroje||[]).length;
  const po=jePoTerminu(o,dnes);
  const technik=jmenoTechnika(o);
  const nazvyStavu={nova:'New',prirazena:'Assigned',dokoncena:'Completed'};
  const druhy=(o.predmet||[]).join(', ');
  const ob=o.objednatel||{};
  return '<button type="button" class="order" data-id="'+esc(o.id)+'">'
    +'<span class="o-cislo"><b>'+esc(cisloObjednavky(o))+'</b></span>'
    /* second line: city and subject (truncated), tags outside the truncated text; third: technician */
    +'<span class="o-kdo"><b title="'+esc(ob.nazev||'')+'">'+esc(ob.nazev||'(untitled)')+'</b>'
      +'<span class="o-mala o-radek2"><span class="o-text">'+esc([ob.mesto,druhy].filter(Boolean).join(' · ')||'—')+'</span>'
      +(o.druh==='skoleni'?'<span class="tag skoleni o-stitek">Training</span>':'')
      +(!jeTechnik()&&!o.poskytovatelId?'<span class="tag upozorneni o-stitek" title="The customer is not linked to a provider in the registry — add the link in the details">not linked</span>':'')
      +'</span>'
      +'<span class="o-mala o-tech'+(technik?'':' o-nikdo')+'">'+esc(technik?('technician: '+technik):'unassigned')+'</span></span>'
    +'<span class="o-pristroje o-r">'+(n||'—')+'</span>'
    +'<span class="o-termin'+(po?' po':'')+'">'+(o.terminPozadovany?esc(den(o.terminPozadovany)):'—')+(po?'<span class="o-mala" style="color:var(--red);display:block">overdue</span>':'')+'</span>'
    +'<span class="o-stav"><span class="tag '+esc(o.stav)+'">'+(nazvyStavu[o.stav]||esc(o.stav))+'</span></span>'
    +'<span class="o-cena o-r num">'+kc(s.bezDph)+'</span>'
    +'</button>';
}

/* ---------- summary overview (manager only) ----------
   One table across all jobs: who ordered, what state the job is in,
   when it arrived and when it was finished, who did it and what spare parts
   were fitted to the device. The data is the same that the application has already loaded —
   nothing more is fetched from the server. */
let PREHLED = {stav:'', text:'', od:'', do:'', druh:''};

/* Pluralisation of the count — “1 job”, “2 jobs”, “5 jobs”. */
function pocetZakazek(n){
  return n+' '+sklonuj(n,'job','jobs','jobs');
}

/* Date from the ISO form (“2026-06-01T08:12:00.000Z”) to the displayed notation. */
function denCas(iso){
  if(!iso) return '—';
  const d=new Date(iso);
  if(isNaN(d)) return '—';
  return d.toLocaleDateString('en-GB',FORMAT_DATA);
}
function denCasCsv(iso){
  if(!iso) return '';
  const d=new Date(iso);
  return isNaN(d) ? '' : d.toLocaleDateString('en-GB',FORMAT_DATA);
}
/* Date for comparison with the filter — only year-month-day in local time. */
function jenDatum(iso){
  if(!iso) return '';
  const d=new Date(iso);
  if(isNaN(d)) return '';
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}

function prehledRadky(){
  return S.objednavky.slice().sort(function(a,b){
    return String(b.vytvoreno||'').localeCompare(String(a.vytvoreno||''));
  }).filter(function(o){
    if(PREHLED.stav  && (o.stav||'')!==PREHLED.stav) return false;
    if(PREHLED.druh  && (o.druh||'servis')!==PREHLED.druh) return false;
    const d=jenDatum(o.vytvoreno);
    if(PREHLED.od && (!d || d<PREHLED.od)) return false;
    if(PREHLED.do && (!d || d>PREHLED.do)) return false;
    const q=bez(PREHLED.text);
    if(!q) return true;
    const txt=bez([o.cislo,o.cisloObjednatele,o.objednatel&&o.objednatel.nazev,o.objednatel&&o.objednatel.osoba,
      o.objednatel&&o.objednatel.mesto,jmenoTechnika(o),dilyText(o),
      (o.pristroje||[]).map(function(p){return p.nazev+' '+p.sn+' '+(p.inv||'');}).join(' ')].join(' '));
    return txt.indexOf(q)>-1;
  });
}
/* Number of devices in the job (including those added on site). */
function pocetPristroju(o){ return (o.pristroje||[]).length; }
function hodinyPrehled(o){ return hodinyText((o.ceny&&o.ceny.hodiny)||0); }

/* The overview elements have the prefix “ph-”, not “p-” — that one belongs to the Providers tab
   (#p-hledat, #p-tabulka, #p-csv). Up to 3.11.0 the two tabs fought over these ids:
   after opening the Overview the list of providers was rendered
   into the hidden Overview table and the Providers tab stayed empty. */
function renderPrehled(){
  if(!jeSpravce()){
    $('#v-prehled').innerHTML='<h2>Overview</h2><div class="empty">Only the manager can see the summary table.</div>';
    return;
  }
  $('#v-prehled').innerHTML=
   '<h2>Jobs overview</h2>'
  +'<p class="sub">All orders in one table — from receipt to completion, including the spare parts used.</p>'
  +'<div class="card">'
    +'<div class="row" style="align-items:flex-end">'
      +'<div class="field" style="flex:2 1 240px"><label for="ph-hledat">Search</label>'
        +'<input type="text" id="ph-hledat" placeholder="customer, number or customer order no., technician, part…" value="'+esc(PREHLED.text)+'"></div>'
      +'<div class="field" style="flex:0 1 170px"><label for="ph-stav">State</label><select id="ph-stav">'
        +'<option value="">all states</option>'
        +['nova','prirazena','dokoncena'].map(function(x){return '<option value="'+x+'"'+(PREHLED.stav===x?' selected':'')+'>'+NAZVY_STAVU[x]+'</option>';}).join('')
      +'</select></div>'
    +'</div>'
    +'<div class="row" style="align-items:flex-end">'
      +'<div class="field" style="flex:0 1 170px"><label for="ph-druh">Type</label><select id="ph-druh"><option value="">service and training</option><option value="servis"'+(PREHLED.druh==='servis'?' selected':'')+'>service only</option><option value="skoleni"'+(PREHLED.druh==='skoleni'?' selected':'')+'>training only</option></select></div>'
      +'<div class="field" style="flex:0 1 190px"><label for="ph-od">Received from</label><input type="date" id="ph-od" value="'+esc(PREHLED.od)+'"></div>'
      +'<div class="field" style="flex:0 1 190px"><label for="ph-do">Received to</label><input type="date" id="ph-do" value="'+esc(PREHLED.do)+'"></div>'
      +'<div class="field" style="flex:0 0 auto"><label>&nbsp;</label><button class="btn quiet" id="ph-zrusit" type="button">Clear filters</button></div>'
    +'</div>'
    +'<div class="btns">'
      +'<button class="btn ghost" id="ph-csv" type="button">Download table (CSV for Excel)</button>'
      +'<button class="btn quiet" id="ph-tisk" type="button">Print overview</button>'
    +'</div>'
  +'</div>'
  +'<div class="sub" id="ph-pocet" style="margin-bottom:10px"></div>'
  +'<div id="ph-tabulka" style="overflow-x:auto"></div>';

  function prekresli(){
    const f=prehledRadky();
    const celkem=f.reduce(function(s,o){return s+soucty(o).bezDph;},0);
    $('#ph-tabulka').innerHTML = f.length
      ? '<table style="min-width:960px"><tr>'
        +'<th>No.</th><th>Customer</th><th>State</th><th>Received</th><th>Completed</th>'
        +'<th>Serviced by</th><th class="num">Hours</th><th class="num">Devices</th><th>Spare parts</th><th class="num">Price excl. VAT</th></tr>'
        +f.map(function(o){
          return '<tr class="ph-radek" data-id="'+esc(o.id)+'" style="cursor:pointer">'
            +'<td class="num">'+esc(o.cislo)+(o.cisloObjednatele?'<div class="hint" style="margin:0">order '+esc(o.cisloObjednatele)+'</div>':'')+(o.druh==='skoleni'?'<div class="hint" style="margin:0">training</div>':'')+'</td>'
            +'<td>'+esc((o.objednatel&&o.objednatel.nazev)||'—')
              +((o.objednatel&&o.objednatel.mesto)?'<div class="hint" style="margin:0">'+esc(o.objednatel.mesto)+'</div>':'')+'</td>'
            +'<td><span class="tag '+esc(o.stav)+'">'+esc(NAZVY_STAVU[o.stav]||o.stav)+'</span></td>'
            +'<td>'+denCas(o.vytvoreno)+'</td>'
            +'<td>'+denCas(o.dokonceno)+'</td>'
            +'<td>'+esc(jmenoTechnika(o)||'—')+'</td>'
            +'<td class="num">'+hodinyPrehled(o)+'</td>'
            +'<td class="num">'+pocetPristroju(o)+'</td>'
            +'<td>'+esc(dilyText(o)|| (o.bezNahradnichDilu?'No parts used':'—'))+'</td>'
            +'<td class="num">'+kc(soucty(o).bezDph)+'</td>'
          +'</tr>';
        }).join('')
        +'</table>'
      : '<div class="empty">No order matches the filter.</div>';
    $('#ph-pocet').textContent = f.length
      ? (pocetZakazek(f.length)+' · completed '+f.filter(function(o){return o.stav==='dokoncena';}).length
         +' · total '+kc(celkem)+' excl. VAT')
      : 'Nothing to show.';
    document.querySelectorAll('.ph-radek').forEach(function(r){
      r.onclick=function(){ otevri(r.dataset.id); };
    });
  }

  $('#ph-hledat').oninput =function(){ PREHLED.text=this.value; prekresli(); };
  $('#ph-stav').onchange  =function(){ PREHLED.stav=this.value; prekresli(); };
  $('#ph-druh').onchange  =function(){ PREHLED.druh=this.value; prekresli(); };
  $('#ph-od').onchange    =function(){ PREHLED.od=this.value; prekresli(); };
  $('#ph-do').onchange    =function(){ PREHLED.do=this.value; prekresli(); };
  $('#ph-zrusit').onclick =function(){ PREHLED={stav:'',text:'',od:'',do:'',druh:''}; renderPrehled(); };
  $('#ph-csv').onclick    =function(){ stahniPrehledCsv(); };
  $('#ph-tisk').onclick   =function(){ tiskPrehledu(); };
  prekresli();
}

/* Table for Excel. Fields are separated by a semicolon and the start of the file needs
   an encoding mark (BOM) — otherwise Excel may display non-ASCII characters
   as garbage. */
function stahniPrehledCsv(){
  const f=prehledRadky();
  const hlavicka=['No.','Customer order no.','Type','Customer','City','State','Received','Completed',
                  'Serviced by','Billed hours','Number of devices','Spare parts','Subject','Price excl. VAT'];
  /* Text starting with “=”, “+”, “-” or “@” would be run by Excel on opening
     as a formula — and the customer's details come from external e-mails. An
     apostrophe is put before such text; Excel then shows it as plain text (4.5). */
  const bunka=function(h){
    let s=String(h==null?'':h);
    if(/^[=+\-@\t\r]/.test(s)) s="'"+s;
    return '"'+s.replace(/"/g,'""')+'"';
  };
  const radky=f.map(function(o){
    return [o.cislo, o.cisloObjednatele||'', NAZVY_DRUHU[o.druh||'servis']||o.druh, (o.objednatel&&o.objednatel.nazev)||'', (o.objednatel&&o.objednatel.mesto)||'',
      NAZVY_STAVU[o.stav]||o.stav||'',
      denCasCsv(o.vytvoreno), denCasCsv(o.dokonceno),
      jmenoTechnika(o)||'', hodinyPrehled(o), pocetPristroju(o), dilyText(o)||(o.bezNahradnichDilu?'No parts used':''),
      (o.predmet||[]).join(', '),
      String(Math.round(soucty(o).bezDph*100)/100).replace('.',',')
    ].map(bunka).join(';');
  });
  const text='\ufeff'+[hlavicka.map(bunka).join(';')].concat(radky).join('\r\n')+'\r\n';
  const odkaz=document.createElement('a');
  const url=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));
  odkaz.href=url;
  odkaz.download='jobs-overview-'+dnesIso()+'.csv';
  document.body.appendChild(odkaz); odkaz.click(); document.body.removeChild(odkaz);
  setTimeout(function(){URL.revokeObjectURL(url);},2000);
  toast('Table downloaded. Open it in Excel.');
}

function tiskPrehledu(){
  const f=prehledRadky();
  const popisFiltru=[PREHLED.stav?'state '+NAZVY_STAVU[PREHLED.stav]:'',
    PREHLED.od?'from '+den(PREHLED.od):'', PREHLED.do?'to '+den(PREHLED.do):'',
    PREHLED.text?'searched “'+PREHLED.text+'”':''].filter(Boolean).join(', ');
  $('#print').innerHTML=
   '<h1>Jobs overview</h1>'
  +'<div style="margin-bottom:10px">Printed '+new Date().toLocaleString('en-GB',FORMAT_DATA_CASU)
    +(popisFiltru?' · selection: '+esc(popisFiltru):'')+' · '+pocetZakazek(f.length)+'</div>'
  +'<table><tr><th>No.</th><th>Customer</th><th>State</th><th>Received</th>'
    +'<th>Completed</th><th>Serviced by</th><th class="r">Hours</th><th class="r">Devices</th><th>Spare parts</th><th class="r">Price excl. VAT</th></tr>'
  +f.map(function(o){
    return '<tr><td>'+esc(o.cislo)+'</td><td>'+esc((o.objednatel&&o.objednatel.nazev)||'')+'</td>'
      +'<td>'+esc(NAZVY_STAVU[o.stav]||o.stav||'')+'</td>'
      +'<td>'+denCas(o.vytvoreno)+'</td><td>'+denCas(o.dokonceno)+'</td>'
      +'<td>'+esc(jmenoTechnika(o)||'')+'</td>'
      +'<td class="r">'+hodinyPrehled(o)+'</td><td class="r">'+pocetPristroju(o)+'</td>'
      +'<td>'+esc(dilyText(o)||(o.bezNahradnichDilu?'No parts used':''))+'</td>'
      +'<td class="r">'+kc(soucty(o).bezDph)+'</td></tr>';
  }).join('')
  +'</table>';
  window.print();
}
