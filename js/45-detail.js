/* 45-detail.js — order detail for the office and the technician, material items
   Part of the Service dog application. All files in the js/ folder
   share one global scope and are loaded in the order of the number in their name. */

/* ---------- detail ---------- */
/* ---------- source document of the order ----------
   The text and file the order was created from. Loaded only on request,
   so that the detail opens quickly.                                     */
function kartaPodkladu(){
  return '<div class="card"><h3 style="margin-top:0">Original order</h3>'
    +'<p class="hint" style="margin-top:0">The file or email text this order was created from — exactly as it came from the customer.</p>'
    +'<div class="btns"><button class="btn quiet" id="podklad-btn" type="button">Show original order</button></div>'
    +'<div id="podklad-obsah"></div></div>';
}
function velikostText(b){
  if(!b) return '';
  if(b<1024) return b+' B';
  if(b<1024*1024) return Math.round(b/1024)+' kB';
  return (Math.round(b/104857.6)/10).toLocaleString('en-GB')+' MB';
}
function napojPodklad(o){
  const tl=document.getElementById('podklad-btn');
  if(!tl) return;
  tl.onclick=async function(){
    const box=document.getElementById('podklad-obsah');
    if(box.innerHTML){ box.innerHTML=''; tl.textContent='Show original order'; return; }
    box.innerHTML='<div class="hint">Loading…</div>';
    let seznam;
    try{ seznam=await api('/api/objednavky/'+encodeURIComponent(o.id)+'/podklady'); }
    catch(e){ box.innerHTML='<div class="hint" style="color:var(--red)">'+esc(textChyby('Could not load the source document',e))+'</div>'; return; }
    if(!seznam.length){
      box.innerHTML='<div class="hint">This order has no stored source document. '
        +'They are stored only for orders created since version 3.7.0 — for older ones the original file was not kept.</div>';
      tl.textContent='Hide';
      return;
    }
    box.innerHTML=seznam.map(function(p){
      return '<div style="border-top:1px solid var(--line);margin-top:12px;padding-top:12px">'
        +'<div style="font-weight:600">'+esc(p.nazev||'source document')+'</div>'
        +'<div class="hint" style="margin-top:2px">'
          +[p.odesilatel?'from '+esc(p.odesilatel):'', p.predmet?'subject: '+esc(p.predmet):'',
             p.velikost?velikostText(p.velikost):'', kdyText(p.vytvoreno)].filter(Boolean).join(' · ')
        +'</div>'
        +(p.maSoubor?('<div class="btns"><a class="btn quiet sm" href="/api/podklad/'+encodeURIComponent(p.id)+'/soubor">Download original file</a></div>'):'')
        +'<div class="hint" style="margin-top:8px" data-text="'+esc(p.id)+'">Loading text…</div>'
        +'</div>';
    }).join('');
    tl.textContent='Hide';
    /* the texts of the source documents are fetched one by one so the list shows at once */
    for(const p of seznam){
      const misto=box.querySelector('[data-text="'+p.id+'"]');
      if(!misto) continue;
      try{
        const plny=await api('/api/podklad/'+encodeURIComponent(p.id));
        misto.outerHTML = plny.text
          ? '<pre style="white-space:pre-wrap;font-size:12px;background:var(--surface-2);padding:12px;border-radius:6px;margin-top:8px;max-height:420px;overflow:auto">'+esc(plny.text)+'</pre>'
          : '<div class="hint">No text could be extracted from this file — download it and open it.</div>';
      }catch(e){ misto.textContent=textChyby('Could not load the text',e); }
    }
  };
}

/* ---------- work in progress in the detail (since 4.4.0) ----------
   The detail is no longer saved by a single button at the bottom. Each part knows
   whether it holds anything unsaved and saves itself:
     technician assignment and date … straight after selecting (no button)
     prices and travel              … by its own Save prices button
     everything else                … by the “Unsaved changes” bar, which stays
                                      at the bottom edge of the screen for as long
                                      as there is anything to save
   When leaving the detail with unsaved changes the application asks.

   DETAIL holds what is open:
     o        … working form of the order (changed by forms and buttons)
     ulozeno  … the form confirmed by the server. Partial saves are built from it —
                so what is typed elsewhere does not leave together with the prices.
     zaklad   … fingerprints of the form parts after the last save; what differs
                from its fingerprint is unsaved                               */
let DETAIL=null;
let DETAIL_POSLUCHACE=false;
const NAZVY_CASTI={prideleni:'technician assignment',ceny:'prices and travel',prace:'report of work performed',vazba:'provider in the registry',udaje:'order details'};
function klon(x){ return JSON.parse(JSON.stringify(x)); }
function detailViditelny(){ const v=document.getElementById('v-detail'); return !!(DETAIL && v && !v.classList.contains('hidden')); }
function zajistiVSeznamu(o){
  const i=S.objednavky.findIndex(function(x){return x.id===o.id;});
  if(i>-1) S.objednavky[i]=o; else S.objednavky.push(o);
}

/* ---- what is on the screen right now ---- */
function polozkyZFormulare(){
  return Array.prototype.map.call(document.querySelectorAll('#polozky .pol'),function(r){
    return {nazev:r.querySelector('.pol-nazev').value,mnozstvi:parseFloat(r.querySelector('.pol-mn').value)||0,cena:parseFloat(r.querySelector('.pol-cena').value)||0};
  });
}
function hodnotyCen(){
  return {hodinovaSazba:num('c-hodinovaSazba'),hodiny:num('c-hodiny'),hodinyRucne:!!DETAIL.hodinyRucne,
          sazbaKm:num('c-sazbaKm'),kmCelkem:num('c-kmCelkem'),polozky:polozkyZFormulare()};
}
function aplikujCeny(cil,h){
  cil.ceny=cil.ceny||{};
  cil.ceny.hodinovaSazba=h.hodinovaSazba;
  cil.ceny.sazbaKm=h.sazbaKm;
  /* Hours overwritten by a person are manual; otherwise the server calculates them from the service time. */
  cil.ceny.hodinyRucne=h.hodinyRucne;
  cil.ceny.hodiny=h.hodiny;
  if(h.kmCelkem!==cil.ceny.kmCelkem){
    const k=DETAIL&&DETAIL.km;
    if(k && k.celkem===h.kmCelkem){
      /* km recalculated by the button from the location */
      cil.ceny.kmCelkem=k.celkem; cil.ceny.kmJednosmer=k.jednosmer; cil.ceny.vyjezdZ=k.vyjezdZ; cil.ceny.rucne=false;
    }else{
      /* manually overwritten km — half of the route is recalculated too, otherwise the data
         would keep the old value from the original calculation */
      cil.ceny.kmCelkem=h.kmCelkem; cil.ceny.kmJednosmer=Math.round(h.kmCelkem/2); cil.ceny.rucne=true;
    }
  }
  cil.polozky=klon(h.polozky);
}
/* ---- order details (4.5) ----
   Customer, contact, address, subject, requested date, customer order
   number and note. Up to 4.4 they could not be corrected at all after creation —
   the only way was to delete the order and create it again (with a new number). */
function textUdaje(v){ return String(v==null?'':v).replace(/\r\n/g,'\n').trim(); }
function udajeZObjednavky(o){
  const ob=o.objednatel||{};
  return {nazev:textUdaje(ob.nazev),osoba:textUdaje(ob.osoba),email:textUdaje(ob.email),telefon:textUdaje(ob.telefon),
          adresa:textUdaje(ob.adresa),mesto:textUdaje(ob.mesto),predmet:(o.predmet||[]).map(textUdaje).filter(Boolean),
          terminPozadovany:textUdaje(o.terminPozadovany),cisloObjednatele:textUdaje(o.cisloObjednatele),poznamka:textUdaje(o.poznamka)};
}
function hodnotyUdaju(){
  if(!$('#u-nazev')) return udajeZObjednavky(DETAIL.o);
  const g=function(id){ return textUdaje($('#'+id).value); };
  return {nazev:g('u-nazev'),osoba:g('u-osoba'),email:g('u-email'),telefon:g('u-telefon'),adresa:g('u-adresa'),mesto:g('u-mesto'),
          /* subject (4.9.0): not chosen for training, the saved one stays */
          predmet:DETAIL.o.druh==='skoleni'?(DETAIL.o.predmet||[]).map(textUdaje).filter(Boolean):ctiPredmet($('#u-predmet')),terminPozadovany:g('u-termin'),
          cisloObjednatele:g('u-cislo'),poznamka:g('u-poznamka')};
}
function aplikujUdaje(cil,h){
  cil.objednatel=Object.assign({},cil.objednatel||{},{nazev:h.nazev,osoba:h.osoba,email:h.email,telefon:h.telefon,adresa:h.adresa,mesto:h.mesto});
  cil.predmet=h.predmet.slice();
  cil.terminPozadovany=h.terminPozadovany;
  cil.cisloObjednatele=h.cisloObjednatele;
  cil.poznamka=h.poznamka;
}
function udajeCteniHtml(o){
  return radek('Contact person',o.objednatel.osoba)
    +radek('Email / phone',[o.objednatel.email,o.objednatel.telefon].filter(Boolean).join(' · '))
    +radek('Location',[o.objednatel.adresa,o.objednatel.mesto].filter(Boolean).join(', '))
    +radek('Subject',(o.predmet||[]).join(', '))
    +radek('Requested date',den(o.terminPozadovany))
    +radek('Customer order no.',o.cisloObjednatele)
    +radek('Note',o.poznamka);
}
function udajeFormularHtml(o){
  const h=udajeZObjednavky(o);
  const p=function(id,popis,hodnota,typ,navic){ return '<div class="field"><label for="'+id+'">'+popis+'</label><input type="'+(typ||'text')+'" id="'+id+'" value="'+esc(hodnota)+'"'+(navic||'')+'></div>'; };
  return '<div class="udaje-formular">'
    +'<div class="row">'+p('u-nazev','Customer name *',h.nazev)+p('u-osoba','Contact person',h.osoba)+'</div>'
    +'<div class="row">'+p('u-email','Email',h.email,'email')+p('u-telefon','Phone',h.telefon)+'</div>'
    +'<div class="row">'+p('u-adresa','Address (street, no.)',h.adresa)+p('u-mesto','Town / city',h.mesto,'text',' list="mesta"')+'</div>'
    +'<div class="field"><label id="u-predmet-l">Subject</label>'+predmetVyberHtml('u-predmet',o.druh,h.predmet,'u-predmet-l')+'</div>'
    +'<div class="row">'+p('u-termin','Requested date',h.terminPozadovany,'date')
      +p('u-cislo','Customer order no.',h.cisloObjednatele)+'</div>'
    +'<div class="field"><label for="u-poznamka">Note</label><textarea id="u-poznamka">'+esc(h.poznamka)+'</textarea></div>'
    +'<div class="hint">To apply a change of town to the kilometres, use the <b>Recalculate km from location</b> button in the Prices and travel card.</div>'
    +'<div class="btns"><button class="btn" id="udaje-ulozit" type="button">Save details</button>'
      +'<button class="btn quiet" id="udaje-zrusit" type="button">Cancel changes</button></div>'
  +'</div>';
}
/* Switches the Order card between reading and editing. */
function vykresliUdaje(upravy){
  const d=DETAIL, box=$('#det-udaje'); if(!d||!box) return;
  box.innerHTML = upravy ? udajeFormularHtml(d.o) : udajeCteniHtml(d.o)
    +'<div class="btns" style="margin-top:8px"><button class="btn quiet sm" id="udaje-upravit" type="button">Edit order details</button></div>';
  if(!upravy){ $('#udaje-upravit').onclick=function(){ vykresliUdaje(true); const n=$('#u-nazev'); if(n) n.focus(); }; zkontrolujDetail(); return; }
  napojPredmet($('#u-predmet'));
  $('#udaje-zrusit').onclick=function(){ vykresliUdaje(false); };
  $('#udaje-ulozit').onclick=async function(){
    const h=hodnotyUdaju();
    if(!h.nazev){ toast('Enter the customer name.'); $('#u-nazev').focus(); return; }
    const chybaP=chybaPredmetu(d.o.druh,h.predmet);
    if(chybaP){ toast(chybaP); return; }
    if(!neulozeneCasti().includes('udaje')){ vykresliUdaje(false); toast('The details are unchanged.'); return; }
    const dv=h.cisloObjednatele!==textUdaje(d.ulozeno.cisloObjednatele) ? objednavkySCislemObjednatele(h.cisloObjednatele,d.o.id) : [];
    if(dv.length && !confirm('An order with customer order number “'+h.cisloObjednatele+'” already exists: '+popisDuplicit(dv)+'.\n\nSave anyway?')) return;
    const tl=this; tl.disabled=true;
    const ok=await ulozCastDetailu('udaje',function(c){ aplikujUdaje(c,h); });
    if(DETAIL!==d) return;
    tl.disabled=false;
    if(ok){
      vykresliUdaje(false);
      const t=$('#det-nazev'); if(t) t.textContent=d.o.objednatel.nazev;
      renderSeznam();
      toast('Order details saved.');
    }
  };
}
/* Working form of the whole detail — what is on the screen right now, including unsaved
   (for printing the report and pre-filling emails). The working copy is not changed. */
function pracovniPodoba(){
  const k=ctiPraci(klon(DETAIL.o));
  aplikujCeny(k,hodnotyCen()); aplikujPrideleni(k,hodnotyPrideleni()); aplikujUdaje(k,hodnotyUdaju());
  return k;
}
function hodnotyPrideleni(){
  return {technik:$('#d-technik').value,termin:$('#d-termin').value,stav:$('#d-stav').value};
}
function aplikujPrideleni(cil,h){
  const t=technikPodleId(h.technik);
  if(t){ cil.technikId=t.id; cil.technik=t.jmeno; }
  else if(h.technik==='__ponechat'){ /* the old assignment by name stays */ }
  else if(!h.technik){ cil.technikId=''; cil.technik=''; }
  cil.terminOpravy=h.termin;
  cil.stav=h.stav;
  /* safeguard in case the state and the assignment diverge */
  if(cil.stav!=='dokoncena') cil.stav = cil.technikId||cil.technik ? 'prirazena' : 'nova';
}
/* Fingerprint of one form part — only what a person can change on the screen. */
function otiskCasti(cast){
  const d=DETAIL;
  if(cast==='prideleni'){ const h=hodnotyPrideleni(); return JSON.stringify([h.technik,h.termin,h.stav]); }
  if(cast==='vazba') return d.vazba ? d.vazba.id() : '';
  if(cast==='udaje') return JSON.stringify(hodnotyUdaju());
  if(cast==='ceny'){
    const h=hodnotyCen();
    /* Hours that are merely calculated from the service time are not a price change. */
    return JSON.stringify([h.hodinovaSazba,h.hodinyRucne?h.hodiny:null,h.hodinyRucne,h.sazbaKm,h.kmCelkem,h.polozky]);
  }
  if(cast==='prace'){
    const k=ctiPraci(klon(d.o));
    /* Links to the registry and serial number conflicts are changed by the server, not by a person. */
    const pristroje=(k.pristroje||[]).map(function(p){ const x=Object.assign({},p); delete x.pristrojId; delete x.kolize; return x; });
    return JSON.stringify([k.cas,k.skoleni||null,pristroje]);
  }
  return '';
}
function neulozeneCasti(){
  const d=DETAIL; if(!d||!d.zaklad) return [];
  return d.casti.filter(function(c){ return c in d.zaklad && otiskCasti(c)!==d.zaklad[c]; });
}
function obnovZaklad(casti){
  const d=DETAIL; if(!d) return;
  d.zaklad=d.zaklad||{};
  (casti||d.casti).forEach(function(c){ d.zaklad[c]=otiskCasti(c); });
}

/* ---- indicators: labels on cards, price summary and the bar at the bottom ---- */
let DETAIL_KONTROLA=null;
function naplanujKontrolu(){ clearTimeout(DETAIL_KONTROLA); DETAIL_KONTROLA=setTimeout(zkontrolujDetail,120); }
function zkontrolujDetail(){
  const d=DETAIL; if(!detailViditelny()||!d.zaklad) return;
  const casti=neulozeneCasti();
  document.querySelectorAll('#v-detail .stav-casti').forEach(function(el){
    const c=el.dataset.cast;
    if(casti.indexOf(c)>-1){ el.className='stav-casti neulozeno'; el.textContent='unsaved'; }
    else if(d.prave[c] && Date.now()-d.prave[c]<4000){ el.className='stav-casti ulozeno'; el.textContent='✓ saved'; }
    else { el.className='stav-casti'; el.textContent=''; }
  });
  const lista=$('#det-lista');
  if(lista){
    lista.hidden=!casti.length;
    document.body.classList.toggle('ma-listu',!!casti.length);
    const co=$('#det-lista-co');
    if(co) co.textContent=casti.map(function(c){return NAZVY_CASTI[c];}).join(', ');
  }
  if(!d.technik) obnovSouhrnCen();
  odlozRozepsane();
}

/* The order is linked to a provider that no longer exists (it was deleted). */
function poskytovatelSmazan(o){
  if(!o || !o.poskytovatelId) return false;
  return !(S.poskytovatele||[]).some(function(p){ return String(p.id)===String(o.poskytovatelId); });
}

/* ---- work in progress in the detail is stashed in sessionStorage (V5) ----
   Key “rozepsano:<order id>”. It survives a page reload and an expired login
   (sessionStorage belongs to the tab), but NOT closing the tab or the browser window — that ends it.
   After a complete save the key is deleted.
   Only what is unsaved is stored, together with the part fingerprints — after opening they tell
   whether the stashed form happens to be the same as the saved one. */
function klicRozepsano(id){ return 'rozepsano:'+id; }
function hodnotaCasti(c){
  const d=DETAIL;
  if(c==='prideleni') return hodnotyPrideleni();
  if(c==='udaje') return hodnotyUdaju();
  if(c==='ceny') return hodnotyCen();
  if(c==='vazba') return d.vazba ? d.vazba.id() : '';
  if(c==='prace'){ const k=ctiPraci(klon(d.o)); return {cas:k.cas,skoleni:k.skoleni||null,pristroje:k.pristroje}; }
  return null;
}
function odlozRozepsane(){
  const d=DETAIL;
  if(!d || !d.zaklad || d.nabidka) return;       // until the offered restore is decided, the stashed form is not overwritten
  const klic=klicRozepsano(d.o.id);
  try{
    const casti=neulozeneCasti();
    if(!casti.length){ sessionStorage.removeItem(klic); return; }
    const data={kdy:Date.now(), verze:d.o._verze||0, technik:!!d.technik, casti:casti, otisky:{}, hodnoty:{}};
    casti.forEach(function(c){ data.otisky[c]=otiskCasti(c); data.hodnoty[c]=hodnotaCasti(c); });
    sessionStorage.setItem(klic,JSON.stringify(data));
  }catch(e){ /* storage may be unavailable (private window, full) — the detail works without it */ }
}
function smazOdlozene(id){ try{ sessionStorage.removeItem(klicRozepsano(id)); }catch(e){} }
/* Does the detail have unsaved changes? (for guarding page close) */
function detailNeulozeny(){ return !!(DETAIL && detailViditelny() && DETAIL.zaklad && neulozeneCasti().length); }
function casHodin(ms){
  const d=new Date(ms), dvou=function(n){ return String(n).padStart(2,'0'); };
  return dvou(d.getHours())+':'+dvou(d.getMinutes());
}
/* After opening the detail: is there a different form in sessionStorage than the saved one? Then offer it. */
function nabidniObnovu(){
  const d=DETAIL; if(!d||!d.zaklad) return;
  const klic=klicRozepsano(d.o.id);
  let data=null;
  try{ const t=sessionStorage.getItem(klic); if(t) data=JSON.parse(t); }catch(e){ data=null; }
  if(!data || !Array.isArray(data.casti) || !data.otisky || !data.hodnoty) return;
  const casti=data.casti.filter(function(c){ return d.casti.indexOf(c)>-1 && (c in d.zaklad) && data.otisky[c]!==d.zaklad[c]; });
  if(!casti.length){ smazOdlozene(d.o.id); return; }
  d.nabidka={data:data, casti:casti};
  const box=$('#det-koncept'); if(!box) return;
  const zmenaMezitim = Number(data.verze)!==Number(d.o._verze||0);
  box.innerHTML='<div class="hlaska upozorneni-cizi" role="status"><b>Unsaved changes from '+esc(casHodin(data.kdy))+' were found</b> ('
    +esc(casti.map(function(c){return NAZVY_CASTI[c];}).join(', '))+'), which were not saved.'
    +(zmenaMezitim?' Someone has saved the order in the meantime — after restoring, check that you do not overwrite their changes.':'')
    +'<div class="btns" style="margin-top:8px"><button class="btn sm" id="koncept-obnovit" type="button">Restore unsaved changes</button>'
    +'<button class="btn quiet sm" id="koncept-zahodit" type="button">Discard</button></div></div>';
  $('#koncept-obnovit').onclick=function(){ obnovKoncept(); };
  $('#koncept-zahodit').onclick=function(){
    d.nabidka=null; box.innerHTML=''; smazOdlozene(d.o.id); odlozRozepsane(); toast('Stashed changes discarded.');
  };
}
/* Puts the stashed form back on the screen — not into the saved data: it stays “unsaved”
   until the person saves it. */
function obnovKoncept(){
  const d=DETAIL; if(!d||!d.nabidka) return;
  const n=d.nabidka, h=n.data.hodnoty, o=d.o;
  const nastav=function(id,v){ const el=document.getElementById(id); if(el && v!==undefined && v!==null) el.value=v; };
  d.nabidka=null;
  const box=$('#det-koncept'); if(box) box.innerHTML='';
  n.casti.forEach(function(c){
    const v=h[c];
    if(c==='prideleni' && v){ nastav('d-technik',v.technik); nastav('d-termin',v.termin); nastav('d-stav',v.stav); }
    else if(c==='udaje' && v){
      vykresliUdaje(true);
      nastav('u-nazev',v.nazev); nastav('u-osoba',v.osoba); nastav('u-email',v.email); nastav('u-telefon',v.telefon);
      nastav('u-adresa',v.adresa); nastav('u-mesto',v.mesto);
      const pb=$('#u-predmet');
      if(pb && v.predmet){ pb.outerHTML=predmetVyberHtml('u-predmet',d.o.druh,v.predmet,'u-predmet-l'); napojPredmet($('#u-predmet')); }
      nastav('u-termin',v.terminPozadovany); nastav('u-cislo',v.cisloObjednatele); nastav('u-poznamka',v.poznamka);
    }
    else if(c==='ceny' && v){
      nastav('c-hodinovaSazba',v.hodinovaSazba); nastav('c-hodiny',v.hodiny); nastav('c-sazbaKm',v.sazbaKm); nastav('c-kmCelkem',v.kmCelkem);
      d.hodinyRucne=!!v.hodinyRucne;
      const pozn=$('#hodiny-pozn');
      if(pozn) pozn.textContent = d.hodinyRucne ? 'Entered manually — the service time is not used.' : 'Calculated from the service time (first hour in full, then in half-hour steps). Overwriting makes them manual.';
      o.polozky=klon(v.polozky||[]); renderPolozky(o);
    }
    else if(c==='vazba' && d.vazba && d.vazba.nastav){ d.vazba.nastav(v); }
    else if(c==='prace' && v){
      if(v.cas) o.cas=klon(v.cas);
      if(v.skoleni) o.skoleni=klon(v.skoleni);
      if(Array.isArray(v.pristroje)) o.pristroje=klon(v.pristroje);
      vykresliPraciDetailu();
    }
  });
  zkontrolujDetail();
  toast('Your unsaved changes are back — remember to save them.');
}
/* Report of work performed (service time + device cards) — rendered when the detail opens
   and again when stashed changes are restored. */
function vykresliPraciDetailu(){
  const d=DETAIL, o=d.o, kam=d.technik?'#prace-technik':'#prace-kancelar';
  if(d.technik) renderPrace(o,kam,{kancelar:false});
  else renderPrace(o,kam,{kancelar:true,poZmeneCasu:function(cas){
    /* preview of the hours in the prices card — only when not entered manually */
    if(!DETAIL||DETAIL.hodinyRucne) return;
    const m=minutyZCasu(cas); if(m!==null&&m>=0) $('#c-hodiny').value=uctovaneHodiny(m);
  }});
  nactiEvidenciDetailu(o,kam,{kancelar:!d.technik});
  propojPopisky($(kam));
}
function souhrnCenHtml(o){
  const s=soucty(o), c=o.ceny;
  return '<div><span class="lbl">Labour '+hodinyText(c.hodiny)+' h × '+(c.hodinovaSazba||0)+'</span><b>'+kc(s.prace)+'</b></div>'
    +'<div><span class="lbl">Travel '+(c.kmCelkem||0)+' km × '+(c.sazbaKm||0)+'</span><b>'+kc(s.doprava)+'</b></div>'
    +(s.material?'<div><span class="lbl">Material and parts</span><b>'+kc(s.material)+'</b></div>':'')
    +'<div><span class="lbl">Total excl. VAT</span><b class="total">'+kc(s.bezDph)+'</b></div>'
    +'<div><span class="lbl">VAT 21% / incl. VAT</span>'+kc(s.dph)+' / '+kc(s.sDph)+'</div>';
}
/* The summary is recalculated while typing — it shows what will be saved. */
function obnovSouhrnCen(){
  const box=$('#c-souhrn'); if(!box||!DETAIL) return;
  const k=ctiPraci(klon(DETAIL.o));
  aplikujCeny(k,hodnotyCen());
  box.innerHTML=souhrnCenHtml(k);
  const v=$('#c-dily-bez-ceny'); if(v) v.innerHTML=dilyBezCenyHtml(k);
}
/* Spare parts with a zero price (4.9.0): they would be missing from the billing in the
   service report and the total would not match the invoice. A free part (warranty) is
   fine — hence only a warning, not a ban. */
function dilyBezCeny(o){
  const nazvy=[];
  (o.pristroje||[]).forEach(function(p){
    ((p.prace&&p.prace.dily)||[]).forEach(function(d){
      if(!(d.nazev||d.sn||d.skladId)) return;
      if(!(Number(d.cena)>0)) nazvy.push(d.nazev||d.sn||'part from stock');
    });
  });
  return nazvy;
}
function dilyBezCenyHtml(o){
  const n=dilyBezCeny(o);
  return n.length
    ? '<div class="hint" style="color:var(--amber)">'+(n.length>1?'Spare parts without a price: ':'Spare part without a price: ')+'<b>'+esc(n.join(', '))+'</b>. '
      +(n.length>1?'If they are not free, add the prices':'If it is not free, add the price')+' below under the device — otherwise it is missing from the billing in the service report and the total will not match the invoice.</div>'
    : '';
}
function oznacUlozeno(casti){
  const d=DETAIL; if(!d) return;
  casti.forEach(function(c){ d.prave[c]=Date.now(); });
  zkontrolujDetail();
  setTimeout(zkontrolujDetail,4100);
}

/* ---- saving ---- */
/* Sends the form of the order to the server. Returns the response, or null (the user
   has already received a message). On a concurrent edit it shows a warning and overwrites nothing. */
async function odesliDetail(odeslat){
  const d=DETAIL;
  d.bezi=true;
  try{
    const v=await api('/api/objednavky/'+encodeURIComponent(odeslat.id),{method:'PUT',body:JSON.stringify(odeslat)});
    ukazSpojeni(true);
    return v;
  }catch(e){
    if(e.odpoved && e.odpoved.konflikt && e.odpoved.aktualni){ cizaZmenaDetailu(prevedNaV4(e.odpoved.aktualni),true); return null; }
    if(e.odpoved && e.odpoved.smazana){ detailSmazan(); toast(e.message); return null; }
    if(!e.stav) ukazSpojeni(false,e.message);
    toast(textChyby('Saving failed',e),{chyba:true});
    return null;
  }finally{ d.bezi=false; }
}
/* Saves one part: takes the saved form, changes only this part in it
   and sends it. Other unsaved changes stay on the screen unsaved. */
async function ulozCastDetailu(cast,aplikuj){
  const d=DETAIL; if(!d) return false;
  if(d.cizi){ toast('Someone else has saved the order in the meantime — load its new version first.'); return false; }
  if(d.bezi){ toast('The previous change is still being saved, try again in a moment.'); return false; }
  /* fingerprint of what is being sent — what the person changes during saving stays unsaved */
  const otisk=otiskCasti(cast);
  const kopie=klon(d.ulozeno);
  aplikuj(kopie);
  kopie._verze=d.o._verze;
  const v=await odesliDetail(kopie);
  if(!v || DETAIL!==d) return false;
  prevezmiZeServeru(kopie,v);
  d.ulozeno=kopie;
  aplikuj(d.o);
  /* we keep the device links — the working form may have extra devices */
  prevezmiZeServeru(d.o,Object.assign({},v,{pristroje:undefined}));
  zajistiVSeznamu(d.o);
  d.zaklad[cast]=otisk;
  oznacUlozeno([cast]);
  return true;
}
/* Saves the whole detail at once (bar at the bottom, Ctrl+S, closing the job). */
async function ulozCelyDetail(){
  const d=DETAIL; if(!d) return false;
  if(d.technik) return ulozDetailTechnika();
  if(d.cizi){ toast('Someone else has saved the order in the meantime — load its new version first.'); return false; }
  if(d.bezi){ toast('The previous change is still being saved, try again in a moment.'); return false; }
  const o=d.o;
  const udaje=hodnotyUdaju();
  if(!udaje.nazev){ toast('Enter the customer name.'); const n=$('#u-nazev'); if(n) n.focus(); return false; }
  const zaloha=klon(o);
  ctiPraci(o);
  aplikujCeny(o,hodnotyCen());
  aplikujPrideleni(o,hodnotyPrideleni());
  aplikujUdaje(o,udaje);
  o.poskytovatelId=d.vazba.id();
  /* The closing conditions are checked only on the transition to the completed state —
     the office keeps editing a finished job (prices) without them. The server does the same. */
  if(o.stav==='dokoncena' && d.ulozeno.stav!=='dokoncena'){
    const ch=chybaUzavreni(o);
    if(ch){ Object.keys(o).forEach(function(k){delete o[k];}); Object.assign(o,zaloha); toast(ch); if(/^For the device/.test(ch)) ukazDalsiNevyplneny(); return false; }
  }
  const v=await odesliDetail(o);
  if(!v || DETAIL!==d){ if(DETAIL===d){ Object.keys(o).forEach(function(k){delete o[k];}); Object.assign(o,zaloha); } return false; }
  prevezmiZeServeru(o,v);
  ZMENENE.delete(o.id);
  zajistiVSeznamu(o);
  smazOdlozene(o.id);          // saved in full — the stashed form is no longer needed
  const y=window.scrollY;
  otevri(o.id);
  window.scrollTo(0,y);
  oznacUlozeno(DETAIL.casti);
  renderSeznam();
  toast('Changes saved.');
  return true;
}
async function ulozDetailTechnika(){
  const d=DETAIL, tl=$('#t-ulozit');
  return zmenStavTechnika(d.o, d.o.stav==='dokoncena'?'dokoncena':'prirazena', tl||document.createElement('button'));
}

/* Discards unsaved changes: puts the server version back into the list. */
function vratUlozenouPodobu(){
  const d=DETAIL; if(!d) return;
  const i=S.objednavky.findIndex(function(x){return x.id===d.o.id;});
  if(i>-1 && S.objednavky[i]===d.o) S.objednavky[i]=klon(d.ulozeno);
}
/* Leaving the detail. The stashed work is deleted only when the person knowingly discarded or saved the changes;
   on a concurrent edit (someone else saved the order and our changes cannot be saved) it stays in sessionStorage. */
function opustDetail(){
  if(DETAIL && !DETAIL.cizi) smazOdlozene(DETAIL.o.id);
  vratUlozenouPodobu(); DETAIL=null; document.body.classList.remove('ma-listu');
}

/* ---- someone else has saved the order in the meantime ---- */
function cizaZmenaDetailu(aktualni,priUkladani){
  const d=DETAIL; if(!d) return;
  const i=S.objednavky.findIndex(function(x){return x.id===aktualni.id;});
  if(i>-1) S.objednavky[i]=aktualni; else S.objednavky.push(aktualni);
  /* Nothing unsaved — we simply show the new version. */
  if(!priUkladani && !neulozeneCasti().length){
    const y=window.scrollY;
    DETAIL=null;
    otevri(aktualni.id);
    window.scrollTo(0,y);
    toast('A colleague has edited the order in the meantime — showing the current version.');
    return;
  }
  d.cizi=aktualni;
  const box=$('#det-cizi');
  if(box){
    box.innerHTML='<div class="hlaska upozorneni-cizi"><b>Someone else has saved the order in the meantime.</b> '
      +'Your unsaved changes are still on the screen, but they cannot be saved — they would overwrite that person’s work. '
      +'Note down what you need and load the current version.'
      +'<div class="btns" style="margin-top:8px"><button class="btn sm" id="det-nacist-cizi" type="button">Load current version</button></div></div>';
    $('#det-nacist-cizi').onclick=function(){ DETAIL=null; otevri(aktualni.id); };
  }
  if(priUkladani) toast('Someone else has saved the order in the meantime — nothing was overwritten.');
}
/* Someone has deleted the order in the meantime (or the user may no longer see it). */
function detailSmazan(){
  const d=DETAIL; if(!d) return;
  d.cizi={smazano:true};
  S.objednavky=S.objednavky.filter(function(x){return x.id!==d.o.id;});
  const box=$('#det-cizi');
  if(box) box.innerHTML='<div class="hlaska upozorneni-cizi"><b>The order has been deleted in the meantime or is no longer yours.</b> Changes to it can no longer be saved.</div>';
}
/* Called by the periodic refresh (00-spolecne.js) with fresh data from the server. */
function detailPoObnove(cerstve){
  const d=DETAIL; if(!detailViditelny()||d.bezi||d.cizi) return;
  const f=cerstve.find(function(x){return x.id===d.o.id;});
  if(!f){ detailSmazan(); return; }
  if(Number(f._verze)>Number(d.o._verze)) cizaZmenaDetailu(f,false);
}
/* The server resolves a serial number conflict straight away (42-prace.js) — we align the saved form. */
function detailPoKolizi(o,i,v){
  const d=DETAIL; if(!d||d.o!==o) return;
  const p=d.ulozeno.pristroje&&d.ulozeno.pristroje[i];
  if(p){ p.pristrojId=v.pristrojId; delete p.kolize; }
  d.ulozeno._verze=v.verze;
}

/* ---- leaving the detail ---- */
/* Before the user leaves (Back, another part of the application, device card,
   logout), it asks about unsaved changes. `pokracuj` is called once it is
   settled — immediately if there is nothing unsaved. */
function strazOdchodu(pokracuj){
  if(detailViditelny()){
    const casti=DETAIL.cizi ? [] : neulozeneCasti();
    if(!casti.length){ opustDetail(); pokracuj(); return; }
    dialogOdchodu({
      text:'This order has unsaved changes: <b>'+esc(casti.map(function(c){return NAZVY_CASTI[c];}).join(', '))+'</b>. What would you like to do with them?',
      zustat:'Stay in the order',
      ulozit:async function(){
        const tl=this; tl.disabled=true;
        const ok=await ulozCelyDetail();
        zavriDialog(document.getElementById('odchod-okno'));
        if(ok){ opustDetail(); pokracuj(); }
      },
      zahodit:function(){ zavriDialog(document.getElementById('odchod-okno')); opustDetail(); pokracuj(); }
    });
    return;
  }
  /* The New order form and a half-edited candidate card from the inbox: the same dialog, just without “Save”
     (an order in progress is saved by the Save/Create button right in the form). */
  const co=rozepsanyFormular();
  if(!co){ pokracuj(); return; }
  dialogOdchodu({
    text: co==='nova'
      ? 'The New order form has details that are not saved yet. If you leave, they will be discarded.'
      : 'The inbox order card has edited details that have not been created yet. If you leave, the edited values will be discarded.',
    zustat:'Stay here',
    zahodit:function(){
      zavriDialog(document.getElementById('odchod-okno'));
      if(co==='nova' && typeof renderNova==='function') renderNova();
      else{
        if(typeof zahodRozepsaneKandidaty==='function') zahodRozepsaneKandidaty();   // edited values gone
        if(typeof renderKandidati==='function') renderKandidati();                    // the cards are redrawn from the original data
      }
      pokracuj();
    }
  });
}
/* The “Unsaved changes” dialog — shared by the detail, the New order form and the candidate card.
   volby: {text (HTML), zustat (button text), ulozit (function, optional), zahodit (function)} */
function dialogOdchodu(volby){
  const zavri=function(){ zavriDialog(document.getElementById('odchod-okno')); };
  const tl=[];
  if(volby.ulozit) tl.push({id:'odchod-ulozit', text:'Save and continue', akce:volby.ulozit});
  tl.push({id:'odchod-zahodit', text:'Discard changes', trida:'danger', akce:volby.zahodit});
  tl.push({id:'odchod-zustat', text:volby.zustat||'Stay', trida:'quiet', akce:zavri});
  ukazDialog({id:'odchod-okno', predpona:'odchod', titulek:'Unsaved changes',
    text:'<div class="okno-popis">'+volby.text+'</div>',
    zavri:zavri, vychozi: volby.ulozit?'odchod-ulozit':'odchod-zustat', tlacitka:tl});
}
/* Is the New order form, or a candidate card from the inbox, being edited (and visible)? */
function rozepsanyFormular(){
  const vn=document.getElementById('v-nova'), vm=document.getElementById('v-mail');
  if(vn && !vn.classList.contains('hidden') && typeof novaRozepsana==='function' && novaRozepsana()) return 'nova';
  if(vm && !vm.classList.contains('hidden') && typeof kandidatRozepsany==='function' && kandidatRozepsany()) return 'kandidat';
  return '';
}

/* Listeners that need to be attached only once per page run. */
function pripojPosluchaceDetailu(){
  if(DETAIL_POSLUCHACE) return;
  DETAIL_POSLUCHACE=true;
  const v=document.getElementById('v-detail');
  ['input','change'].forEach(function(t){ v.addEventListener(t,naplanujKontrolu); });
  /* adding/removing an item, part or device happens by clicking */
  v.addEventListener('click',function(){ setTimeout(naplanujKontrolu,0); });
  /* Ctrl+S / Cmd+S in the detail saves everything */
  document.addEventListener('keydown',function(e){
    if(!detailViditelny()) return;
    if((e.ctrlKey||e.metaKey) && !e.altKey && (e.key==='s'||e.key==='S')){
      e.preventDefault();
      ulozCelyDetail();
    }
  });
  /* Closing the tab or reloading the page is guarded by the common handler in 00-spolecne.js (hlidejZavreniStranky):
     an unsaved detail (detailNeulozeny) as well as the change queue, New order and a candidate in progress. */
}
function listaDetailuHtml(technik){
  return '<div class="ulozit-lista" id="det-lista" hidden role="region" aria-label="Unsaved changes">'
    +'<div class="ul-text"><b>Unsaved changes</b><span id="det-lista-co"></span></div>'
    +'<div class="ul-tlacitka"><button class="btn quiet" id="det-zahodit" type="button">Discard</button>'
    +'<button class="btn" id="det-ulozit-vse" type="button">'+(technik?'Save changes':'Save all')+'</button></div>'
  +'</div>';
}
function napojListuDetailu(){
  $('#det-ulozit-vse').onclick=function(){ ulozCelyDetail(); };
  $('#det-zahodit').onclick=function(){
    if(!confirm('Discard all unsaved changes in this order?')) return;
    const id=DETAIL.o.id, y=window.scrollY;
    smazOdlozene(id);            // the person discarded the changes knowingly — the stashed form does not stay even on a concurrent edit
    opustDetail();
    otevri(id);
    window.scrollTo(0,y);
    toast('Unsaved changes discarded.');
  };
}
/* List of devices in the Order card. The same devices are below
   in the work cards, so with more than three devices it is collapsed; clicking a name
   expands it and shows the work card of that device. */
function tabulkaPristrojuHtml(o,sEvidenci){
  const ps=o.pristroje||[];
  if(!ps.length) return '<h3>Devices</h3><div class="hint">The order has no devices.</div>';
  return '<details class="pristroje-souhrn"'+(ps.length<=3?' open':'')+'>'
    +'<summary><span class="ps-nadpis">Devices in the order</span> <span class="pill">'+ps.length+'</span>'
      +(ps.length>3?' <span class="hint ps-napoveda">expand list</span>':'')+'</summary>'
    +'<div class="tabulka-obal"><table><tr><th>Device</th><th>Manufacturer</th><th>Serial number</th><th>Inventory number</th>'+(sEvidenci?'<th>Registry</th>':'')+'</tr>'
    +ps.map(function(p,i){
      return '<tr><td><a href="#" class="det-na-praci" data-i="'+i+'" title="Show the work on this device">'+esc(p.nazev||'(no name)')+'</a>'+(p.bezObjednavky?' <span class="pill">added on site</span>':'')+'</td>'
        +'<td>'+esc(p.vyrobce)+'</td><td class="num">'+esc(p.sn)+'</td><td class="num">'+esc(p.inv||'')+'</td>'
        +(sEvidenci?'<td>'+(p.pristrojId?'<a href="#" class="det-pristroj" data-id="'+esc(p.pristrojId)+'">device card</a>':(p.kolize?'<span style="color:var(--red)">SN conflict</span>':(p.sn?'<span class="hint">not yet</span>':'<span class="hint">no SN</span>')))+'</td>':'')
        +'</tr>';
    }).join('')
    +'</table></div></details>';
}
function napojTabulkuPristroju(){
  document.querySelectorAll('.det-na-praci').forEach(function(a){
    a.onclick=function(e){ e.preventDefault(); ukazKartuPrace(+a.dataset.i); };
  });
}
function stitekCasti(cast){ return ' <span class="stav-casti" data-cast="'+cast+'" aria-live="polite"></span>'; }

function otevri(id){
  const o=S.objednavky.find(function(x){return x.id===id;});
  if(!o) return;
  if(jeTechnik()) return otevriProTechnika(o);
  prevedNaV4(o);
  const tech=TECHNICI;
  /* Older orders store only the name — we try to find an account for it. */
  const prideleny = o.technikId ? technikPodleId(o.technikId)
                  : (o.technik ? tech.find(function(t){return t.jmeno===o.technik;}) : null) || null;
  const km=o.ceny;
  DETAIL={o:o, ulozeno:klon(o), casti:['prideleni','udaje','ceny','vazba','prace'], zaklad:null, prave:{},
          hodinyRucne:!!o.ceny.hodinyRucne, km:null, vazba:null, bezi:false, cizi:null, technik:false};
  $('#v-detail').innerHTML=
   '<button class="btn quiet sm" id="zpet">← Back to list</button>'
  +'<h2 style="margin-top:14px"><span id="det-nazev">'+esc(o.objednatel.nazev)+'</span> <span class="tag '+o.stav+'" id="det-stav-tag">'+NAZVY_STAVU[o.stav]+'</span></h2>'
  +'<p class="sub"><span class="pill">'+esc(o.cislo)+'</span>'+(o.druh==='skoleni'?' <span class="pill">training</span>':'')+' · received: '+esc(o.zdroj)+'</p>'
  +'<div id="det-cizi"></div>'
  +'<div id="det-koncept"></div>'

  /* Assignment is at the top — it is the first thing the office does with a new job. */
  +'<div class="card"><h3 style="margin-top:0">Technician assignment'+stitekCasti('prideleni')+'</h3>'
    +'<div class="row">'
      +'<div class="field"><label for="d-technik">Service technician</label><select id="d-technik">'
        +'<option value="">— unassigned —</option>'
        +tech.map(function(t){return '<option value="'+esc(t.id)+'"'+(prideleny&&prideleny.id===t.id?' selected':'')+'>'+esc(t.jmeno)+'</option>';}).join('')
        /* A cancelled account or a name with no account any more. The option has
           its own value “__ponechat” — with an empty value saving the
           detail would silently delete the assignment and the job would fall back among the new ones. */
        +((o.technik && !prideleny)
          ?'<option value="__ponechat" selected>'+esc(o.technik)+' (account no longer exists)</option>':'')
      +'</select>'+(tech.length?'':'<div class="hint">No account with the Technician role exists yet.</div>')+'</div>'
      +'<div class="field"><label for="d-termin">Scheduled date</label><input type="date" id="d-termin" value="'+esc(o.terminOpravy||'')+'"></div>'
      +'<div class="field"><label for="d-stav">Status</label><select id="d-stav">'
        +['nova','prirazena','dokoncena'].map(function(x){return '<option value="'+x+'"'+(o.stav===x?' selected':'')+'>'+NAZVY_STAVU[x]+'</option>';}).join('')
      +'</select></div>'
    +'</div>'
    +'<div class="hint">The technician, date and status are saved straight after selecting. The status switches by itself depending on whether a technician is assigned.</div>'
  +'</div>'

  +'<div class="grid2">'
    +'<div class="card"><h3 style="margin-top:0">Order'+stitekCasti('udaje')+'</h3>'
      +'<div id="det-udaje"></div>'
      +'<div style="margin-top:12px">'+vazbaPoskytovateleHtml()+'</div>'
      +'<div class="hint" style="margin-top:4px">A change of provider is saved with the <b>Save all</b> button.'+stitekCasti('vazba')+'</div>'
      +tabulkaPristrojuHtml(o,true)
    +'</div>'

    +'<div class="card" id="karta-ceny"><h3 style="margin-top:0">Prices and travel'+stitekCasti('ceny')+'</h3>'
      +'<div class="row">'
        +cislo('hodinovaSazba','Hourly rate excl. VAT',km.hodinovaSazba)
        +'<div class="field"><label for="c-hodiny">Billed hours</label><input type="number" step="any" id="c-hodiny" value="'+esc(km.hodiny||0)+'">'
          +'<div class="hint" id="hodiny-pozn"></div>'
          +'<button class="btn quiet sm" id="hodiny-dopocitat" type="button">Calculate from service time</button></div>'
      +'</div>'
      +'<div class="row">'
        +cislo('sazbaKm','Rate per km excl. VAT',km.sazbaKm)
        +cislo('kmCelkem','Total km (there and back)',km.kmCelkem)
      +'</div>'
      +'<div class="btns" style="margin-top:0"><button class="btn quiet sm" id="prepocitat" type="button">Recalculate km from location</button></div>'
      +'<div class="hint" id="c-trasa">Route '+esc(km.vyjezdZ)+' → '+esc(o.objednatel.mesto||'?')+' and back. The km are an estimate based on the distance between towns; you can overwrite them manually at any time.</div>'
      +'<h3>Other items (material)</h3>'
      +'<div id="polozky"></div>'
      +'<button class="btn quiet sm" id="pridat-polozku" type="button">+ Item</button>'
      +'<div class="hint">Spare parts entered by the technician under the devices are counted into the material automatically; you add their price below under the device.</div>'
      +'<div class="readout" id="c-souhrn" style="margin-top:16px">'+souhrnCenHtml(o)+'</div>'
      +'<div id="c-dily-bez-ceny">'+dilyBezCenyHtml(o)+'</div>'
      +(o._skrytCeny?'<div class="hint" style="color:var(--amber)">'+(poskytovatelSmazan(o)
          ?'The provider of this order has been deleted — prices are not shown in the report, to be safe.'
          :'This provider is set not to show prices in the service report.')+'</div>':'')
      +'<div class="btns"><button class="btn" id="ulozit-ceny" type="button">Save prices and travel</button></div>'
    +'</div>'
  +'</div>'

  +kartaPodkladu()

  +'<h3 style="margin:18px 0 6px">Report of work performed'+stitekCasti('prace')+'</h3>'
  +'<div class="hint" style="margin-top:0;margin-bottom:8px">Filled in by the technician when closing the job. The office can add or correct anything here — including spare part prices.</div>'
  +'<div id="prace-kancelar"></div>'
  +'<div class="btns"><button class="btn" id="ulozit-detail" type="button">Save all</button></div>'

  +'<div class="card"><h3 style="margin-top:0">Emails and outputs</h3>'
    +'<div class="btns">'
      +'<button class="btn" id="mail-servis">Email to a service colleague</button>'
      +'<button class="btn ghost" id="mail-potvrzeni">Confirmation to the customer</button>'
      +'<button class="btn ghost" id="mail-technik">Email to the assigned technician</button>'
      +'<button class="btn quiet" id="tisk">Service report (print / PDF)</button>'
      +'<button class="btn danger" id="smazat">Delete order</button>'
    +'</div>'
    +'<div id="nahled-mailu"></div>'
  +'</div>'
  +listaDetailuHtml(false);

  prepni('detail');
  pripojPosluchaceDetailu();
  vykresliUdaje(false);
  renderPolozky(o);
  napojPodklad(o);
  DETAIL.vazba=napojVazbu($('#v-detail .vazba-posk'),{id:o.poskytovatelId,
    nazev:function(){return hodnotyUdaju().nazev;},mesto:function(){return hodnotyUdaju().mesto;},
    poZmene:function(){ naplanujKontrolu(); }});
  vykresliPraciDetailu();
  obnovZaklad();
  napojListuDetailu();
  napojTabulkuPristroju();
  document.querySelectorAll('.det-pristroj').forEach(function(a){
    a.onclick=function(e){ e.preventDefault(); strazOdchodu(function(){ otevriPristroj(a.dataset.id,{text:'order '+o.cislo,akce:function(){ otevri(o.id); }}); }); };
  });

  function hodinyPoznamka(){
    $('#hodiny-pozn').textContent = DETAIL.hodinyRucne
      ? 'Entered manually — the service time is not used.'
      : 'Calculated from the service time (first hour in full, then in half-hour steps). Overwriting makes them manual.';
  }
  hodinyPoznamka();
  /* Hours that a person overwrites are manual; the button returns them to the service time. */
  $('#c-hodiny').addEventListener('input',function(){ if(!DETAIL.hodinyRucne){ DETAIL.hodinyRucne=true; hodinyPoznamka(); } });
  $('#hodiny-dopocitat').onclick=function(){
    const m=minutyZCasu({zahajeni:$('#cas-zahajeni').value,ukonceni:$('#cas-ukonceni').value});
    if(m===null||m<0){ toast('First fill in the service start and end times.'); return; }
    DETAIL.hodinyRucne=false;
    $('#c-hodiny').value=uctovaneHodiny(m); hodinyPoznamka(); naplanujKontrolu();
  };

  $('#zpet').onclick=function(){ strazOdchodu(function(){ renderSeznam(); prepni('seznam'); }); };
  /* Recalculating km only fills in the field — it is saved with the other prices. */
  $('#prepocitat').onclick=function(){
    const u=hodnotyUdaju();   // including a town typed while editing the details
    const k=kmProObjednavku(o.dodavatel,u.nazev,u.mesto,DETAIL.vazba.id()||o.poskytovatelId);
    if(!k){toast('Unknown town “'+u.mesto+'” — enter the km manually.');return;}
    DETAIL.km={celkem:k.celkem,jednosmer:k.jednosmer,vyjezdZ:k.vyjezdZ};
    $('#c-kmCelkem').value=k.celkem;
    $('#c-trasa').textContent='Route '+k.vyjezdZ+' → '+(u.mesto||'?')+' and back (recalculated, not saved yet).';
    naplanujKontrolu();
    toast(k.vyjezdZ+' → '+k.cil+': '+k.jednosmer+' km, there and back '+k.celkem+' km. Save with the Save prices button.');
  };
  $('#ulozit-ceny').onclick=async function(){
    if(!neulozeneCasti().includes('ceny')){ toast('Prices are saved, nothing has changed.'); return; }
    const tl=this; tl.disabled=true;
    const h=hodnotyCen();
    const ok=await ulozCastDetailu('ceny',function(c){ aplikujCeny(c,h); });
    tl.disabled=false;
    if(ok){
      DETAIL.km=null;
      $('#c-trasa').textContent='Route '+(o.ceny.vyjezdZ||'')+' → '+(o.objednatel.mesto||'?')+' and back. The km are an estimate based on the distance between towns; you can overwrite them manually at any time.';
      renderSeznam();
      toast('Prices and travel saved.');
    }
  };

  /* ---- assignment: saved straight after selecting ---- */
  function ukazUlozenePrideleni(){
    const u=DETAIL.ulozeno;
    const t=u.technikId?technikPodleId(u.technikId):null;
    const sel=$('#d-technik');
    if(t) sel.value=t.id;
    else if(u.technik && sel.querySelector('option[value="__ponechat"]')) sel.value='__ponechat';
    else sel.value='';
    $('#d-termin').value=u.terminOpravy||'';
    $('#d-stav').value=u.stav;
    const tag=$('#det-stav-tag'); tag.className='tag '+u.stav; tag.textContent=NAZVY_STAVU[u.stav];
  }
  async function ulozPrideleni(hlaska){
    const d=DETAIL; if(!d) return;
    if(d.bezi){ setTimeout(function(){ if(DETAIL===d) ulozPrideleni(hlaska); },300); return; }
    const roletky=['#d-technik','#d-stav'];
    roletky.forEach(function(s){ $(s).disabled=true; });
    const h=hodnotyPrideleni();
    const ok=await ulozCastDetailu('prideleni',function(c){ aplikujPrideleni(c,h); });
    if(DETAIL!==d) return;
    roletky.forEach(function(s){ $(s).disabled=false; });
    if(ok){
      /* the status may have been aligned by the safeguard in aplikujPrideleni */
      const u=d.ulozeno, tag=$('#det-stav-tag');
      $('#d-stav').value=u.stav; tag.className='tag '+u.stav; tag.textContent=NAZVY_STAVU[u.stav];
      obnovZaklad(['prideleni']); zkontrolujDetail();
      renderSeznam(); toast(typeof hlaska==='function'?hlaska(u):hlaska);
    }else if(!d.cizi){
      ukazUlozenePrideleni(); zkontrolujDetail();
    }
  }
  /* Selecting a technician makes the job assigned straight away, removing them returns it
     among the new ones. Completed jobs are left alone. */
  $('#d-technik').addEventListener('change',function(){
    const stav=$('#d-stav');
    if(stav.value!=='dokoncena') stav.value = this.value ? 'prirazena' : 'nova';
    ulozPrideleni(function(u){
      const jm=jmenoTechnika(u);
      return jm ? 'Job assigned: '+jm+'. Saved.' : 'Technician removed, the job is back among the new ones. Saved.';
    });
  });
  /* When typed from the keyboard the date changes digit by digit (0002, 0020, 2026…) —
     it is saved only a moment after the last change and only with a sensible year. */
  let casovacTerminu=null;
  $('#d-termin').addEventListener('change',function(){
    const pole=this;
    clearTimeout(casovacTerminu);
    casovacTerminu=setTimeout(function(){
      if(!DETAIL||!document.body.contains(pole)) return;
      const hodnota=pole.value;
      if(hodnota && Number(hodnota.slice(0,4))<2000) return;
      if(hodnota===(DETAIL.ulozeno.terminOpravy||'')) { zkontrolujDetail(); return; }
      ulozPrideleni(hodnota?'Scheduled date '+den(hodnota)+' saved.':'Scheduled date cleared.');
    },900);
  });
  $('#d-stav').addEventListener('change',async function(){
    if(this.value==='dokoncena'){
      /* Closing also needs the report of work — so the whole detail is saved. */
      if(!confirm('Mark the job as completed? This also saves all other unsaved changes in this order.')){ ukazUlozenePrideleni(); return; }
      const ok=await ulozCelyDetail();
      if(!ok && DETAIL){ ukazUlozenePrideleni(); obnovZaklad(['prideleni']); zkontrolujDetail(); }
      return;
    }
    ulozPrideleni(function(u){ return 'Status changed to “'+NAZVY_STAVU[u.stav]+'”. Saved.'; });
  });

  $('#pridat-polozku').onclick=function(){ctiPolozky(o);o.polozky.push({nazev:'',mnozstvi:1,cena:0});renderPolozky(o);};
  $('#ulozit-detail').onclick=function(){ ulozCelyDetail(); };
  /* emails and printing take what is on the screen (even unsaved) — the working copy is not changed */
  $('#mail-servis').onclick=function(){zobrazMail(mailServis(pracovniPodoba()),o);};
  $('#mail-potvrzeni').onclick=function(){zobrazMail(mailPotvrzeni(pracovniPodoba()),o);};
  $('#mail-technik').onclick=function(){zobrazMail(mailTechnik(pracovniPodoba()),o);};
  /* office: fresh data before printing (the “no prices” flag from another window), 3 s at most */
  $('#tisk').onclick=async function(){
    const d=DETAIL;
    await obnovPredTiskem();
    if(!DETAIL || DETAIL!==d) return;
    tiskZpravy(pracovniPodoba());
  };
  $('#smazat').onclick=async function(){
    if(!confirm('Really delete order '+o.cislo+'?'))return;
    try{ await api('/api/objednavky/'+encodeURIComponent(o.id),{method:'DELETE'}); }
    catch(e){ toast(textChyby('Deleting failed',e),{chyba:true}); return; }
    DETAIL=null; document.body.classList.remove('ma-listu');
    S.objednavky=S.objednavky.filter(function(x){return x.id!==o.id;});
    renderSeznam();prepni('seznam');toast('Order deleted.');
  };
  nabidniObnovu();
}

/* ---------- detail for the technician ----------
   The technician fills in the service time and, for each device, their work; they can
   add a device that was not on the order. Prices and assignment are read-only. */
function otevriProTechnika(o){
  prevedNaV4(o);
  const s=soucty(o);
  const c=o.ceny||{};
  const nazvyStavu={nova:'new',prirazena:'assigned',dokoncena:'completed'};
  const hotovo=o.stav==='dokoncena';
  DETAIL={o:o, ulozeno:klon(o), casti:['prace'], zaklad:null, prave:{}, bezi:false, cizi:null, technik:true};
  $('#v-detail').innerHTML=
   '<button class="btn quiet sm" id="zpet">← Back to list</button>'
  +'<h2 style="margin-top:14px">'+esc(o.objednatel.nazev)+' <span class="tag '+o.stav+'">'+nazvyStavu[o.stav]+'</span></h2>'
  +'<p class="sub"><span class="pill">'+esc(o.cislo)+'</span>'+(o.druh==='skoleni'?' <span class="pill">training</span>':'')+'</p>'
  +'<div id="det-cizi"></div>'
  +'<div id="det-koncept"></div>'

  +'<div class="card"><h3 style="margin-top:0">'+(o.druh==='skoleni'?'Training record':'Report of work performed')+stitekCasti('prace')+'</h3>'
    +'<p class="hint" style="margin-top:0">'+(hotovo
       ? 'You have marked this job as completed. If you need to add something or marked it by mistake, you can go back.'
       : o.druh==='skoleni'
         ? 'Enter the training time, topic, participants and a description of the session. For devices you add, also fill in the work performed.'
         : 'Enter the service time and, for each device, what you did. The job cannot be closed without the work performed, the safety and function test, fitness for use and a statement about parts.')+'</p>'
  +'</div>'
  +'<div id="prace-technik"></div>'
  +'<div class="btns">'
    +'<button class="btn ghost" id="t-ulozit">Save changes</button>'
    +(hotovo
      ? '<button class="btn quiet" id="stav-zpet">Return to “assigned”</button>'
      : '<button class="btn" id="stav-hotovo">Mark as completed</button>')
    +'<button class="btn quiet" id="t-tisk">Service report (print / PDF)</button>'
  +'</div>'

  +'<div class="grid2">'
    +'<div class="card"><h3 style="margin-top:0">Order</h3>'
      +radek('Contact person',o.objednatel.osoba)
      +radek('Email / phone',[o.objednatel.email,o.objednatel.telefon].filter(Boolean).join(' · '))
      +radek('Location',[o.objednatel.adresa,o.objednatel.mesto].filter(Boolean).join(', '))
      +radek('Subject',(o.predmet||[]).join(', '))
      +radek('Requested date',den(o.terminPozadovany))
      +radek('Scheduled date',den(o.terminOpravy))
      +radek('Customer order no.',o.cisloObjednatele)
      +radek('Note',o.poznamka)
      +tabulkaPristrojuHtml(o,false)
    +'</div>'

    +'<div class="card"><h3 style="margin-top:0">Prices and travel</h3>'
      +'<div class="readout">'
        +'<div><span class="lbl">Labour '+hodinyText(c.hodiny)+' h × '+(c.hodinovaSazba||0)+'</span><b>'+kc(s.prace)+'</b></div>'
        +'<div><span class="lbl">Travel '+(c.kmCelkem||0)+' km × '+(c.sazbaKm||0)+'</span><b>'+kc(s.doprava)+'</b></div>'
        +(s.material?'<div><span class="lbl">Material and parts</span><b>'+kc(s.material)+'</b></div>':'')
        +'<div><span class="lbl">Total excl. VAT</span><b class="total">'+kc(s.bezDph)+'</b></div>'
        +'<div><span class="lbl">VAT 21% / incl. VAT</span>'+kc(s.dph)+' / '+kc(s.sDph)+'</div>'
      +'</div>'
      +'<div class="hint">Route '+esc(c.vyjezdZ||'—')+' → '+esc(o.objednatel.mesto||'?')+' and back. Billed hours are calculated from the '+(o.druh==='skoleni'?'training':'service')+' time after saving.</div>'
      /* 4.9.0: the technician must know that prices will not be printed in the report (the office sees this by its prices) */
      +(o._skrytCeny?'<div class="hint" style="color:var(--amber)">This provider is set not to show prices in the service report.</div>':'')
      +((o.polozky||[]).length
        ? '<h3>Material and parts</h3><div class="tabulka-obal"><table><tr><th>Item</th><th>Quantity</th><th>Price</th></tr>'
          +o.polozky.map(function(p){return '<tr><td>'+esc(p.nazev)+'</td><td class="num">'+(p.mnozstvi||0)+'</td><td class="num">'+kc(p.cena||0)+'</td></tr>';}).join('')
          +'</table></div>' : '')
    +'</div>'
  +'</div>'
  +kartaPodkladu()
  +listaDetailuHtml(true);

  prepni('detail');
  pripojPosluchaceDetailu();
  napojPodklad(o);
  vykresliPraciDetailu();
  obnovZaklad();
  napojListuDetailu();
  napojTabulkuPristroju();
  $('#zpet').onclick=function(){ strazOdchodu(function(){ renderSeznam(); prepni('seznam'); }); };
  /* The technician gets only the total for parts from the server. If they changed parts and did not save,
     the total would not add up — so the job is saved before printing (4.6.0). */
  $('#t-tisk').onclick=async function(){
    posbirejPraci(o);
    if(dilyTechnikaZmeneny(o)){
      const ok=await zmenStavTechnika(o,o.stav,this);
      if(!ok){ toast('The changed parts could not be saved, so the total in the report would not add up. Save the job and print it again.',{chyba:true}); return; }
    }
    tiskZpravy(o);
  };
  $('#t-ulozit').onclick=function(){ zmenStavTechnika(o, hotovo?'dokoncena':'prirazena', this); };
  const hot=$('#stav-hotovo'), zpet=$('#stav-zpet');
  if(hot)  hot.onclick =function(){zmenStavTechnika(o,'dokoncena',this);};
  if(zpet) zpet.onclick=function(){zmenStavTechnika(o,'prirazena',this);};
  nabidniObnovu();
}

/* Copies into the order what the technician has typed on the screen —
   so that printing the service report also shows text that has not been saved yet. */
function posbirejPraci(o){ ctiPraci(o); return o; }
/* Do the parts on the screen differ from the last saved form? (name, SN, quantity, stock) */
function dilyTechnikaZmeneny(o){
  const podpis=function(x){ return JSON.stringify(((x&&x.pristroje)||[]).map(function(p){
    return ((p.prace&&p.prace.dily)||[]).map(function(d){ return [d.skladId||'',d.nazev||'',d.sn||'',Number(d.mnozstvi)||1]; }); })); };
  const ulozeno=(typeof DETAIL!=='undefined'&&DETAIL&&DETAIL.o===o&&DETAIL.ulozeno)||null;
  return !ulozeno || podpis(o)!==podpis(ulozeno);
}

/* The technician saves the status, service time and the work on devices. The server takes
   only these fields anyway — everything else it keeps as it is. The completeness
   check is done by the server again; here the point is only that the technician gets
   a clear message before sending. */
async function zmenStavTechnika(o,stav,tlacitko){
  posbirejPraci(o);
  if(stav==='dokoncena'){
    const ch=chybaUzavreni(o);
    if(ch){ toast(ch); if(/^For the device/.test(ch)) ukazDalsiNevyplneny(); return false; }
  }
  tlacitko.disabled=true;
  const puvodni=o.stav;
  try{
    const v=await api('/api/objednavky/'+encodeURIComponent(o.id),
      {method:'PUT',body:JSON.stringify(Object.assign({},o,{stav:stav}))});
    o.stav=stav;
    /* The server merged only the technician's fields and returns the whole saved form —
       we take it over so that the browser does not keep, for example, a device that the office
       has meanwhile added. */
    if(v.objednavka){ const cela=prevedNaV4(v.objednavka); Object.keys(o).forEach(function(k){ delete o[k]; }); Object.assign(o,cela); }
    prevezmiZeServeru(o,v);
    if(DETAIL&&DETAIL.o===o) DETAIL.ulozeno=klon(o);
    ukazSpojeni(true);
    smazOdlozene(o.id);          // saved — the stashed form is no longer needed
    const y=window.scrollY;
    otevriProTechnika(o); window.scrollTo(0,y); renderSeznam();
    oznacUlozeno(['prace']);
    toast(stav==='dokoncena'?'Job marked as completed.'
         :(puvodni==='dokoncena'?'Job returned to in progress.':'Saved.'));
    return true;
  }catch(e){
    o.stav=puvodni;
    if(e.odpoved && e.odpoved.konflikt && e.odpoved.aktualni){
      /* the unsaved text stays on the screen, a warning is shown at the top */
      tlacitko.disabled=false;
      cizaZmenaDetailu(prevedNaV4(e.odpoved.aktualni),true);
      renderSeznam();
      return false;
    }
    tlacitko.disabled=false;
    if(!e.stav) ukazSpojeni(false,e.message);     // no server response = no connection
    toast(textChyby('The change could not be saved',e),{chyba:true});
    return false;
  }
}


function radek(l,v){return '<div style="display:flex;gap:10px;padding:5px 0;border-bottom:1px solid var(--line)"><div style="flex:0 0 170px;color:var(--ink-soft);font-size:13px">'+l+'</div><div style="min-width:0;overflow-wrap:anywhere">'+esc(v||'—')+'</div></div>';}
function cislo(id,label,val){return '<div class="field"><label for="c-'+id+'">'+label+'</label><input type="number" step="any" id="c-'+id+'" value="'+esc(val||0)+'"></div>';}
function num(id){return parseFloat($('#'+id).value)||0;}
function renderPolozky(o){
  const box=$('#polozky');if(!box)return;
  box.innerHTML=(o.polozky||[]).map(function(p,i){
    return '<div class="row pol" data-i="'+i+'">'
      +'<div class="field"><input type="text" class="pol-nazev" aria-label="Item name" placeholder="Item name" value="'+esc(p.nazev)+'"></div>'
      +'<div class="field" style="flex:0 0 90px"><input type="number" step="any" class="pol-mn" aria-label="Quantity" placeholder="Quantity" value="'+esc(p.mnozstvi)+'"></div>'
      +'<div class="field" style="flex:0 0 120px"><input type="number" step="any" class="pol-cena" aria-label="Price excl. VAT" placeholder="Price" value="'+esc(p.cena)+'"></div>'
      +'<div class="field" style="flex:0 0 auto"><button class="btn danger sm pol-del" type="button" aria-label="Remove item">×</button></div></div>';
  }).join('');
  box.querySelectorAll('.pol-del').forEach(function(b){
    b.onclick=function(){ctiPolozky(o);o.polozky.splice(+b.closest('.pol').dataset.i,1);renderPolozky(o);};
  });
}
function ctiPolozky(o){
  document.querySelectorAll('.pol').forEach(function(r){
    const i=+r.dataset.i;if(!o.polozky[i])return;
    o.polozky[i]={nazev:r.querySelector('.pol-nazev').value,mnozstvi:parseFloat(r.querySelector('.pol-mn').value)||0,cena:parseFloat(r.querySelector('.pol-cena').value)||0};
  });
}
