/* 42-prace.js — technician's work per device (since 4.0)
   Part of the Service dog application. All files in the js/ folder
   share one global scope and are loaded in the order of the number in their name.

   One set of cards serves both the technician and the office: renderPrace(o, kam, volby)
   renders the service time and a card for each device, ctiPraci(o) reads
   the screen back into the order. The office (volby.kancelar) additionally sees
   the part prices and the buttons for resolving a serial number conflict. */

const LHUTY_BTK=[6,12,24];
let EVIDENCE_DETAILU={};   // what the registry knows about the devices of the open order (id → data)

function casNaVstup(iso){ return (iso||'').slice(0,16); }
/* serial number for comparison — same as on the server (db.normalizujSn) */
function normSn(s){ return String(s||'').trim().toUpperCase().replace(/\s+/g,''); }
function denCasKratce(iso){
  if(!iso) return '—';
  const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  return m ? (Number(m[3])+' '+(MESICE[Number(m[2])-1]||m[2])+' '+m[1]+' '+m[4]+':'+m[5]) : iso;
}
/* “1 h 35 min → billed 2 h”. The technician sees the same number that the report
   will then print (hodinyObjednavky in 05-vypocty.js): when the office entered
   the hours manually, that value is shown, not the figure calculated from the time. */
function nahledHodin(cas,ceny){
  if(ceny && ceny.hodinyRucne===true)
    return 'Billed hours were entered manually by the office: <b>'+hodinyText(ceny.hodiny)+' h</b> — the service time is for information only.';
  const min=minutyZCasu(cas);
  if(min===null) return 'Enter both the start and the end — the hours are calculated automatically (first hour in full, then in half-hour steps).';
  if(min<0) return '<span style="color:var(--red)">The end is earlier than the start.</span>';
  if(min>24*60) return '<span style="color:var(--red)">Service longer than 24 hours — check the time.</span>';
  const h=Math.floor(min/60), m=min%60;
  return 'Worked '+(h?h+' h ':'')+m+' min → <b>billed '+String(uctovaneHodiny(min))+' h</b>';
}
function hodinyText(h){ return String(h||0); }

function anoNe(name,hodnota){
  return '<span class="pick" style="display:inline-flex;gap:14px">'
    +'<label><input type="radio" name="'+name+'" value="1"'+(hodnota===true?' checked':'')+'> Yes</label>'
    +'<label><input type="radio" name="'+name+'" value="0"'+(hodnota===false?' checked':'')+'> No</label></span>';
}
function ctiAnoNe(box,name){
  const r=box.querySelector('input[name="'+name+'"]:checked');
  return r ? r.value==='1' : null;
}

/* ---- one device card ---- */
function kartaPraceHtml(p,i,volby){
  const pr=p.prace, ev=EVIDENCE_DETAILU[p.pristrojId]||null, k=volby.kancelar;
  const titulek=esc(p.nazev||'(unnamed device)')+(p.sn?' · SN '+esc(p.sn):'')+(p.inv?' · inv. '+esc(p.inv):'');
  const kolize = (k && p.kolize)
    ? '<div style="background:var(--red-soft);color:var(--red);padding:8px 12px;border-radius:6px;margin:8px 0 12px;font-size:13px">'
      +'Serial number '+esc(p.sn)+' is in the registry under <b>'+esc(p.kolize.poskytovatel)+'</b>. Is it the same device?'
      +'<div class="btns" style="margin-top:8px"><button class="btn sm pr-kolize-presun" type="button">Yes, move to this provider</button>'
      +'<button class="btn quiet sm pr-kolize-novy" type="button">No, create as a new device</button></div></div>'
    : '';
  const bezVazby = (k && !p.kolize && p.sn && !p.pristrojId && (volby.o&&volby.o.poskytovatelId))
    ? '<div class="hint" style="margin:6px 0 10px">The device is not in the registry yet — it will be registered on saving.</div>' : '';
  /* The cards are collapsed — with an order of fourteen devices the page
     would otherwise be endless. Open are the only card, a new card and those
     the person expanded (kartaOtevrena remembers them). */
  const otevrena = volby.pocet===1 || volby.otevritIndex===i || kartaOtevrena(volby.o,i);
  return '<details class="card pristroj-prace" data-i="'+i+'"'+(k?' data-kancelar="1"':'')+(otevrena?' open':'')+'>'
    +'<summary class="pr-hlava"><span class="pr-titulek">'+titulek+'</span>'
      +(p.bezObjednavky?' <span class="pill" style="font-weight:400">added on site</span>':'')
      +' <span class="pr-stav"></span>'
      +(p.bezObjednavky||k?' <button class="btn danger sm pr-odebrat" type="button">Remove</button>':'')
    +'</summary>'
    +kolize+bezVazby
    /* The office also corrects the device details (typo in the SN from the order) — 4.5 */
    +(k?'<div class="row pr-identita" style="margin-top:10px">'
      +'<div class="field"><label>Device name</label><input type="text" class="pr-id-nazev" value="'+esc(p.nazev)+'"></div>'
      +'<div class="field"><label>Manufacturer</label><input type="text" class="pr-id-vyrobce" value="'+esc(p.vyrobce)+'"></div>'
      +'<div class="field"><label>Serial number</label><input type="text" class="pr-id-sn" value="'+esc(p.sn)+'"></div>'
      +'<div class="field"><label>Inventory number</label><input type="text" class="pr-id-inv" value="'+esc(p.inv)+'"></div>'
    +'</div>':'')
    +'<div class="row" style="margin-top:10px">'
      +'<div class="field"><label>Operating hours</label><input type="text" class="pr-provoz" placeholder="e.g. 1234 h" value="'+esc(pr.provozniCas)+'">'
        +'<div class="hint">'+(ev&&ev.provozniCas?'last recorded: '+esc(ev.provozniCas)+(ev.provozniCasKdy?' ('+esc(den(ev.provozniCasKdy))+')':''):'not in the registry yet')+'</div></div>'
      +'<div class="field"><label>Software version</label><input type="text" class="pr-sw" placeholder="leave blank if unchanged" value="'+esc(pr.verzeSw)+'">'
        +'<div class="hint">'+(ev&&ev.verzeSw?'recorded: '+esc(ev.verzeSw):'recorded version unknown')+'</div></div>'
    +'</div>'
    +'<div class="field"><label>Fault description</label><textarea class="pr-zavada">'+esc(pr.popisZavady)+'</textarea></div>'
    +'<div class="field"><label>Work performed *</label><textarea class="pr-cinnost" placeholder="What you did on the device…">'+esc(pr.servisniCinnost)+'</textarea></div>'
    +'<div class="field"><label style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><input type="checkbox" class="pr-btk"'+(pr.btk.provedena?' checked':'')+'> Safety inspection performed'
      +'<span class="pr-btk-lhuta" style="'+(pr.btk.provedena?'':'display:none')+'"> — next in: '
        +LHUTY_BTK.map(function(m){return '<label style="margin-left:6px"><input type="radio" name="btkint-'+i+'" value="'+m+'"'+(Number(pr.btk.intervalMesicu)===m?' checked':'')+'> '+m+' months</label>';}).join('')
        +' <span class="hint pr-btk-pristi" style="margin-left:6px"></span></span></label>'
      +'<div class="hint">'+(ev&&ev.btk&&ev.btk.pristi?'In the registry: last safety inspection '+esc(den(ev.btk.posledni))+', next '+esc(den(ev.btk.pristi)):'No safety inspection date in the registry yet.')+'</div></div>'
    +'<div class="field"><label><input type="checkbox" class="pr-el"'+(pr.elektro.provedena?' checked':'')+'> Electrical safety test performed</label>'
      +'<div class="pr-el-box" style="'+(pr.elektro.provedena?'':'display:none')+'margin-top:6px">'
        +'<div class="hint" style="margin-top:0">Measured values are internal only — the service report prints just “Electrical safety test performed: Yes”.</div>'
        +'<div class="pr-el-radky"></div>'
        +'<button class="btn quiet sm pr-el-pridat" type="button">+ Add row</button>'
        +'<div class="field" style="margin-top:8px"><label>Measurement note</label><textarea class="pr-el-pozn" style="min-height:50px">'+esc(pr.elektro.poznamka)+'</textarea></div>'
      +'</div></div>'
    +'<div class="row">'
      +'<div class="field"><label>Safety and function tested *</label>'+anoNe('prez-'+i,pr.prezkousena)
        +(pr.prezkousena===null&&pr.dezinfekce!==null?'<div class="hint">Filled in before version 4.9.0: disinfection performed — '+(pr.dezinfekce?'Yes':'No')+'. It stays in the report until you choose an answer above.</div>':'')+'</div>'
      +'<div class="field"><label>Fit for use without restrictions *</label>'+anoNe('prov-'+i,pr.provozuschopny)+'</div>'
    +'</div>'
    +'<h4 style="margin:12px 0 4px">Spare parts used</h4>'
    +'<div class="pr-dily"></div>'
    +'<button class="btn quiet sm pr-dil-sklad" type="button">From stock</button> '
    +'<button class="btn quiet sm pr-dil-pridat" type="button">Not from stock</button>'
    +'<div class="pr-sklad-dialog"></div>'
    +'<div class="field" style="margin-top:8px"><label><input type="checkbox" class="pr-bezdilu"'+(pr.bezDilu&&!pr.dily.length?' checked':'')+'> No parts used on this device</label></div>'
  +'</details>';
}

function radkyDiluHtml(dily,kancelar){
  if(!dily.length) return '<div class="hint" style="margin-top:0">No parts yet.</div>';
  return dily.map(function(d,j){
    const ze=!!d.skladId;   // part from stock: name and SN are fixed; a part with an SN also has a fixed quantity
    /* Labels above the fields: placeholders alone vanish once filled in, and with
       numbers it was not clear which is the quantity and which the price. */
    const lb=function(t){ return '<label class="dil-popisek">'+t+'</label>'; };
    return '<div class="row dil'+(ze?' ze-skladu':'')+'" data-j="'+j+'" data-sklad="'+esc(d.skladId||'')+'" style="align-items:flex-end">'
      +'<div class="field" style="flex:3 1 200px">'+lb('Spare part'+(ze?' <span class="pill">stock</span>':''))+'<input type="text" class="dil-nazev" placeholder="Part name" value="'+esc(d.nazev||'')+'"'+(ze?' readonly title="part from stock"':'')+'></div>'
      +'<div class="field" style="flex:2 1 140px">'+lb('Part serial number')+'<input type="text" class="dil-sn" placeholder="Part SN" value="'+esc(d.sn||'')+'"'+(ze?' readonly':'')+'></div>'
      +'<div class="field" style="flex:0 1 80px">'+lb('Qty')+'<input type="number" class="dil-ks" min="0" step="1" title="quantity" value="'+esc(d.mnozstvi||1)+'"'+(ze&&d.sn?' readonly':'')+'></div>'
      +(kancelar?'<div class="field" style="flex:0 1 120px">'+lb('Price each excl. VAT')+'<input type="number" class="dil-cena" min="0" step="1" title="price excl. VAT" placeholder="price" value="'+esc(d.cena||0)+'"></div>':'')
      +'<div class="field" style="flex:0 0 auto"><button class="btn danger sm dil-del" type="button" title="Remove part">×</button></div></div>';
  }).join('');
}
function radkyElektroHtml(radky){
  if(!radky.length) return '<div class="hint" style="margin-top:0">No rows yet — add a measured quantity and value.</div>';
  return radky.map(function(r,j){
    return '<div class="row el-radek" data-j="'+j+'">'
      +'<div class="field"><input type="text" class="el-popis" list="el-veliciny" placeholder="quantity [unit] — choose or type" value="'+esc(r.popis||'')+'"></div>'
      +'<div class="field"><input type="text" class="el-hodnota" placeholder="measured value" value="'+esc(r.hodnota||'')+'"></div>'
      +'<div class="field" style="flex:0 0 auto"><button class="btn danger sm el-del" type="button">×</button></div></div>';
  }).join('');
}

/* ---- the whole section: service time + cards ---- */
function renderPrace(o,kam,volby){
  volby=volby||{}; volby.o=o; volby.kam=kam;
  prevedNaV4(o);
  const box=document.querySelector(kam); if(!box) return;
  const k=volby.kancelar;
  box.innerHTML=
    '<datalist id="el-veliciny">'+elektroVeliciny(S.nastaveni).map(function(v){return '<option value="'+esc(v)+'">';}).join('')+'</datalist>'
    +'<div class="card"><h3 style="margin-top:0">'+(o.druh==='skoleni'?'Training time':'Service time')+'</h3>'
    +'<div class="row">'
      +'<div class="field"><label for="cas-zahajeni">Start</label><input type="datetime-local" id="cas-zahajeni" value="'+esc(casNaVstup(o.cas.zahajeni))+'"></div>'
      +'<div class="field"><label for="cas-ukonceni">End</label><input type="datetime-local" id="cas-ukonceni" value="'+esc(casNaVstup(o.cas.ukonceni))+'"></div>'
    +'</div>'
    +'<div class="hint" id="cas-nahled"></div>'
    +(k && o.ceny.hodinyRucne ? '<div class="hint">Billed hours were entered manually by the office ('+hodinyText(o.ceny.hodiny)+' h) — the service time is therefore for information only.</div>':'')
    +'</div>'
    +(o.druh==='skoleni'
      ? '<div class="card" id="karta-skoleni"><h3 style="margin-top:0">Training</h3>'
        +'<div class="field"><label for="sk-predmet">Training topic *</label><input type="text" id="sk-predmet" value="'+esc(o.skoleni.predmet)+'" placeholder="e.g. operating the NEX SYS separator"></div>'
        +'<div class="hint" style="margin-top:-6px;margin-bottom:10px">The training date is taken from the start in the Training time section.</div>'
        +'<div class="field"><label for="sk-ucastnici">Participants — who the training was for *</label><textarea id="sk-ucastnici" style="min-height:60px">'+esc(o.skoleni.ucastnici)+'</textarea></div>'
        +'<div class="field"><label for="sk-popis">Description of the session *</label><textarea id="sk-popis">'+esc(o.skoleni.popis)+'</textarea></div>'
        +'<div class="hint">Devices are optional for training — add those the training concerned.</div></div>'
      : '')
    +(jeStarsiZaznam(o)
      ? '<div class="card"><h3 style="margin-top:0">Older record (before 4.0)</h3><div class="hint" style="margin-top:0">Description of work written the old way; it is printed in the report. New work is entered per device below.</div>'
        +'<div style="white-space:pre-wrap;margin:8px 0">'+esc(o.popisPrace||'')+'</div>'
        +((o.nahradniDily||[]).length?'<div>Parts: '+esc(o.nahradniDily.map(function(d){return (d.nazev||'part')+(d.sn?' (s/n '+d.sn+')':'');}).join(', '))+'</div>':'')
        +'</div>' : '')
    +(o.pristroje.length>1
      ? '<div class="prace-lista" id="prace-lista"><div><b>Devices</b> <span id="prace-souhrn"></span></div>'
        +'<div class="prace-lista-tl"><button class="btn sm" id="prace-dalsi" type="button">Next incomplete</button>'
        +'<button class="btn quiet sm" id="prace-rozbalit" type="button">Expand all</button>'
        +'<button class="btn quiet sm" id="prace-sbalit" type="button">Collapse all</button></div></div>'
      : '')
    +'<div id="karty-prace">'+o.pristroje.map(function(p,i){return kartaPraceHtml(p,i,Object.assign({},volby,{pocet:o.pristroje.length}));}).join('')+'</div>'
    +(o.pristroje.length||o.druh==='skoleni'?'':'<div class="empty">The order has no devices yet.</div>')
    +'<div class="btns"><button class="btn quiet" id="pridat-pristroj-prace" type="button">+ Add device</button></div>'
    +'<div id="dialog-pristroj"></div>';

  function osvezNahled(){
    const cas={zahajeni:$('#cas-zahajeni').value,ukonceni:$('#cas-ukonceni').value};
    $('#cas-nahled').innerHTML=nahledHodin(cas,k?null:o.ceny);
    if(volby.poZmeneCasu) volby.poZmeneCasu(cas);
  }
  $('#cas-zahajeni').addEventListener('input',osvezNahled);
  $('#cas-ukonceni').addEventListener('input',osvezNahled);
  osvezNahled();

  box.querySelectorAll('.pristroj-prace').forEach(function(el){
    napojKartu(o,el,volby);
    el.addEventListener('toggle',function(){ zapamatujKartu(o,+el.dataset.i,el.open); });
  });
  $('#pridat-pristroj-prace').onclick=function(){ dialogPridatPristroj(o,kam,volby); };
  if($('#prace-lista')){
    $('#prace-rozbalit').onclick=function(){ box.querySelectorAll('.pristroj-prace').forEach(function(d){ d.open=true; }); };
    $('#prace-sbalit').onclick=function(){ box.querySelectorAll('.pristroj-prace').forEach(function(d){ d.open=false; }); };
    $('#prace-dalsi').onclick=function(){ ukazDalsiNevyplneny(); };
  }
  /* the status in the card headers is recalculated while typing. Listeners are
     attached to the container only once — previously another trio was added each
     time a device was added or removed and the detail gradually slowed down (4.5). */
  let casovac=null;
  box._prepocti=function(){ clearTimeout(casovac); casovac=setTimeout(function(){ osvezStavKaret(o); },150); };
  if(!box._naslouchaStavu){
    box._naslouchaStavu=true;
    box.addEventListener('input',function(){ if(box._prepocti) box._prepocti(); });
    box.addEventListener('change',function(){ if(box._prepocti) box._prepocti(); });
    box.addEventListener('click',function(){ setTimeout(function(){ if(box._prepocti) box._prepocti(); },0); });
  }
  osvezStavKaret(o);
}

/* ---- collapsed cards: what is open, status and moving on to the next ---- */
const KARTY_OTEVRENE={};   // order id → Set of indexes of expanded cards
function kartaOtevrena(o,i){ return !!(o && KARTY_OTEVRENE[o.id] && KARTY_OTEVRENE[o.id].has(i)); }
function zapamatujKartu(o,i,otevrena){
  if(!o) return;
  const m=KARTY_OTEVRENE[o.id]||(KARTY_OTEVRENE[o.id]=new Set());
  if(otevrena) m.add(i); else m.delete(i);
}
const POPIS_STAVU_KARTY={hotovo:'✓ complete',nezacato:'not started'};
function osvezStavKaret(o){
  const karty=document.querySelectorAll('.pristroj-prace'); if(!karty.length) return;
  const k=ctiPraci(klon(o));
  let hotovo=0;
  karty.forEach(function(el){
    const p=k.pristroje[+el.dataset.i]; if(!p) return;
    const s=stavPristroje(p);
    if(s.stav==='hotovo') hotovo++;
    el.dataset.stav=s.stav;
    const st=el.querySelector('.pr-stav');
    st.className='pr-stav '+s.stav;
    st.textContent = s.stav==='chybi' ? 'missing: '+s.chybi.join(', ') : POPIS_STAVU_KARTY[s.stav];
    st.title = s.chybi.length ? 'Missing before the job can be closed: '+s.chybi.join(', ') : '';
  });
  const sh=$('#prace-souhrn');
  if(sh) sh.innerHTML='· complete <b>'+hotovo+'</b> of '+karty.length+(hotovo===karty.length?' <span class="pr-stav hotovo">all done</span>':'');
  const dalsi=$('#prace-dalsi'); if(dalsi) dalsi.disabled = hotovo===karty.length;
}
/* Expands the first incomplete card (after the one the person is on) and scrolls to it. */
function ukazDalsiNevyplneny(){
  const karty=Array.prototype.slice.call(document.querySelectorAll('.pristroj-prace'));
  const nehotove=karty.filter(function(el){ return el.dataset.stav!=='hotovo'; });
  if(!nehotove.length){ toast('All devices are complete.'); return false; }
  const aktivni=document.activeElement && document.activeElement.closest ? document.activeElement.closest('.pristroj-prace') : null;
  const od=aktivni?karty.indexOf(aktivni):-1;
  const cil=nehotove.find(function(el){ return karty.indexOf(el)>od; })||nehotove[0];
  ukazKartuPrace(+cil.dataset.i);
  return true;
}
function ukazKartuPrace(i){
  const el=document.querySelector('.pristroj-prace[data-i="'+i+'"]'); if(!el) return;
  el.open=true;
  el.scrollIntoView({behavior:'smooth',block:'start'});
  const pole=el.querySelector('.pr-cinnost'); if(pole) setTimeout(function(){ try{ pole.focus({preventScroll:true}); }catch(e){} },300);
}

function napojKartu(o,el,volby){
  const i=+el.dataset.i, p=o.pristroje[i], pr=p.prace, k=volby.kancelar;
  const q=function(t){return el.querySelector(t);};

  function prekresliDily(){
    q('.pr-dily').innerHTML=radkyDiluHtml(pr.dily,k);
    q('.pr-dily').querySelectorAll('.dil-del').forEach(function(b){
      b.onclick=function(){ ctiDilyKarty(el,pr,k); pr.dily.splice(+b.closest('.dil').dataset.j,1); prekresliDily(); };
    });
    srovnejBezDiluKarty(el,pr);
  }
  function prekresliElektro(){
    q('.pr-el-radky').innerHTML=radkyElektroHtml(pr.elektro.radky);
    q('.pr-el-radky').querySelectorAll('.el-del').forEach(function(b){
      b.onclick=function(){ ctiElektroKarty(el,pr); pr.elektro.radky.splice(+b.closest('.el-radek').dataset.j,1); prekresliElektro(); };
    });
  }
  function osvezBtk(){
    const zap=q('.pr-btk').checked;
    q('.pr-btk-lhuta').style.display=zap?'':'none';
    const r=el.querySelector('input[name="btkint-'+i+'"]:checked');
    const zaklad=($('#cas-ukonceni')&&$('#cas-ukonceni').value||'').slice(0,10)||dnesIso();   // local date, not UTC (4.5)
    q('.pr-btk-pristi').textContent = (zap&&r) ? '→ next due: '+den(pristiBtk(zaklad,+r.value)) : (zap?'→ choose an interval':'');
  }
  prekresliDily(); prekresliElektro(); osvezBtk();
  q('.pr-dil-pridat').onclick=function(){ ctiDilyKarty(el,pr,k); pr.dily.push(k?{skladId:'',nazev:'',sn:'',mnozstvi:1,cena:0}:{skladId:'',nazev:'',sn:'',mnozstvi:1}); prekresliDily(); };
  q('.pr-dil-sklad').onclick=function(){ dialogDilZeSkladu(el,pr,k,prekresliDily); };
  q('.pr-el-pridat').onclick=function(){ ctiElektroKarty(el,pr); pr.elektro.radky.push({popis:'',hodnota:''}); prekresliElektro(); };
  q('.pr-el').onchange=function(){
    q('.pr-el-box').style.display=this.checked?'':'none';
    /* 4.9.0: the first tick pre-fills the rows of measured quantities from the manager console */
    ctiElektroKarty(el,pr);
    if(this.checked && !pr.elektro.radky.length){
      pr.elektro.radky=elektroVeliciny(S.nastaveni).map(function(v){return {popis:v,hodnota:''};});
      prekresliElektro();
    }
  };
  q('.pr-btk').onchange=osvezBtk;
  el.querySelectorAll('input[name="btkint-'+i+'"]').forEach(function(r){ r.onchange=osvezBtk; });
  const uk=$('#cas-ukonceni'); if(uk) uk.addEventListener('input',osvezBtk);
  const odeber=q('.pr-odebrat');
  if(odeber) odeber.onclick=function(e){
    e.preventDefault(); e.stopPropagation();
    if(!confirm('Remove device “'+(p.nazev||p.sn)+'” from this job?')) return;
    ctiPraci(o); o.pristroje.splice(i,1);
    const m=KARTY_OTEVRENE[o.id];
    if(m) KARTY_OTEVRENE[o.id]=new Set(Array.from(m).filter(function(x){return x!==i;}).map(function(x){return x>i?x-1:x;}));
    renderPrace(o,volby.kam,volby);
  };
  const presun=q('.pr-kolize-presun'), novy=q('.pr-kolize-novy');
  if(presun) presun.onclick=function(){ vyresKolizi(o,i,'presunout',volby); };
  if(novy)   novy.onclick=function(){ vyresKolizi(o,i,'novy',volby); };
}
function srovnejBezDiluKarty(el,pr){
  const bez=el.querySelector('.pr-bezdilu');
  const jsou=el.querySelectorAll('.dil').length>0;
  if(jsou){ bez.checked=false; bez.disabled=true; } else bez.disabled=false;
}
function ctiDilyKarty(el,pr,k){
  const nove=[];
  el.querySelectorAll('.dil').forEach(function(r,j){
    const puv=pr.dily[j]||{};
    const dil={skladId:r.dataset.sklad||puv.skladId||'',nazev:r.querySelector('.dil-nazev').value.trim(),sn:r.querySelector('.dil-sn').value.trim(),
      mnozstvi:parseFloat(r.querySelector('.dil-ks').value)||1};
    /* The technician does not receive part prices from the server: the “cena” key is not created for them, so
       that printing and totals recognise “no prices” and take the total from the server (4.6.0). */
    if(k) dil.cena=parseFloat(r.querySelector('.dil-cena').value)||0;
    else if(!jeTechnik() || ('cena' in puv)) dil.cena=puv.cena||0;
    nove.push(dil);
  });
  pr.dily=nove;
}
function ctiElektroKarty(el,pr){
  const nove=[];
  el.querySelectorAll('.el-radek').forEach(function(r){
    nove.push({popis:r.querySelector('.el-popis').value.trim(),hodnota:r.querySelector('.el-hodnota').value.trim()});
  });
  pr.elektro.radky=nove;
}
/* Reads the service time and the work on all devices from the screen. */
function ctiPraci(o){
  prevedNaV4(o);
  const z=$('#cas-zahajeni'), u=$('#cas-ukonceni');
  if(z&&u) o.cas={zahajeni:z.value,ukonceni:u.value};
  /* training date = day of the start (4.9.0); without a start the previously saved one stays */
  if($('#sk-predmet')) o.skoleni={datum:(z&&z.value?z.value.slice(0,10):(o.skoleni.datum||'')),predmet:$('#sk-predmet').value.trim(),ucastnici:$('#sk-ucastnici').value.trim(),popis:$('#sk-popis').value.trim()};
  document.querySelectorAll('.pristroj-prace').forEach(function(el){
    const i=+el.dataset.i, p=o.pristroje[i]; if(!p) return;
    const pr=p.prace, q=function(t){return el.querySelector(t);};
    const k=el.dataset.kancelar==='1';
    if(k && q('.pr-id-nazev')){
      p.nazev=q('.pr-id-nazev').value.trim(); p.vyrobce=q('.pr-id-vyrobce').value.trim(); p.inv=q('.pr-id-inv').value.trim();
      const sn=q('.pr-id-sn').value.trim();
      /* a different serial number = a different device in the registry; the server finds or creates it */
      if(normSn(sn)!==normSn(p.sn)){ p.pristrojId=''; delete p.kolize; }
      p.sn=sn;
    }
    pr.provozniCas=q('.pr-provoz').value.trim();
    pr.verzeSw=q('.pr-sw').value.trim();
    pr.popisZavady=q('.pr-zavada').value.trim();
    pr.servisniCinnost=q('.pr-cinnost').value.trim();
    pr.btk.provedena=q('.pr-btk').checked;
    const r=el.querySelector('input[name="btkint-'+i+'"]:checked');
    pr.btk.intervalMesicu=r?+r.value:null;
    pr.elektro.provedena=q('.pr-el').checked;
    pr.elektro.poznamka=q('.pr-el-pozn').value.trim();
    ctiElektroKarty(el,pr);
    pr.prezkousena=ctiAnoNe(el,'prez-'+i);   // disinfection (before 4.9.0) is no longer filled in, the saved value stays
    pr.provozuschopny=ctiAnoNe(el,'prov-'+i);
    ctiDilyKarty(el,pr,k);
    pr.dily=pr.dily.filter(function(d){return d.nazev||d.sn||d.skladId;});
    pr.bezDilu=q('.pr-bezdilu').checked&&!pr.dily.length;
  });
  return o;
}

/* ---- part from stock (4.1) ----
   The technician sees only parts in stock, without prices; the server fills in the price from stock.
   A part with a serial number is a single piece; for a part without an SN the quantity is entered. */
function dialogDilZeSkladu(el,pr,k,prekresli){
  const box=el.querySelector('.pr-sklad-dialog');
  box.innerHTML='<div class="card" style="border-color:var(--accent);margin-top:8px"><h4 style="margin:0 0 6px">Part from stock</h4>'
    +'<div class="field"><input type="text" class="sk-hledat" placeholder="search by name, code or serial number" autocomplete="off"></div>'
    +'<div class="sk-seznam"><div class="hint">Loading…</div></div>'
    +'<div class="btns" style="margin-top:6px"><button class="btn quiet sm sk-zavrit" type="button">Close</button></div></div>';
  let casovac=null;
  async function vypis(){
    const q=box.querySelector('.sk-hledat').value;
    let d; try{ d=await api('/api/sklad?q='+encodeURIComponent(q)); }catch(e){ box.querySelector('.sk-seznam').innerHTML='<div class="hint" style="color:var(--red)">'+esc(e.message)+'</div>'; return; }
    const uz=new Set(); (pr.dily||[]).forEach(function(x){ if(x.skladId) uz.add(x.skladId); });   // Set: ids from data must not collide with object properties
    const dily=(d.dily||[]).filter(function(x){return !(x.sn&&uz.has(x.id));}).slice(0,60);
    box.querySelector('.sk-seznam').innerHTML = dily.length
      ? '<div class="tabulka-obal"><table><tr><th>Part</th><th>Code</th><th>SN</th><th class="num">In stock</th><th></th></tr>'+dily.map(function(x,i){
          return '<tr><td>'+esc(x.nazev)+'</td><td class="num">'+esc(x.kod||'')+'</td><td class="num">'+esc(x.sn||'—')+'</td><td class="num">'+(x.sn?'1':x.mnozstvi)+'</td>'
            +'<td>'+(x.sn?'':'<input type="number" class="sk-ks" min="1" step="1" value="1" style="width:60px"> ')+'<button class="btn sm sk-vyber" data-i="'+i+'" type="button">Use</button></td></tr>';}).join('')+'</table></div>'
        +(d.celkem>dily.length?'<div class="hint">Showing '+dily.length+' of '+d.celkem+' — narrow your search.</div>':'')
      : '<div class="hint">'+(q?'No match.':'The stock is empty or nothing is in stock.')+'</div>';
    box.querySelectorAll('.sk-vyber').forEach(function(b){
      b.onclick=function(){
        const x=dily[+b.dataset.i];
        const ks=x.sn?1:Math.max(1,parseInt((b.parentNode.querySelector('.sk-ks')||{}).value)||1);
        ctiDilyKarty(el,pr,k);
        pr.dily.push(k?{skladId:x.id,nazev:x.nazev,sn:x.sn||'',mnozstvi:ks,cena:0}:{skladId:x.id,nazev:x.nazev,sn:x.sn||'',mnozstvi:ks});
        box.innerHTML=''; prekresli();
      };
    });
  }
  box.querySelector('.sk-hledat').oninput=function(){ clearTimeout(casovac); casovac=setTimeout(vypis,250); };
  box.querySelector('.sk-zavrit').onclick=function(){ box.innerHTML=''; };
  vypis();
}

/* ---- adding a device on site (B1) ---- */
async function dialogPridatPristroj(o,kam,volby){
  ctiPraci(o);
  const box=$('#dialog-pristroj');
  let evidovane=[];
  if(o.poskytovatelId){
    try{ evidovane=await api('/api/poskytovatele/'+encodeURIComponent(o.poskytovatelId)+'/pristroje'); }catch(e){ evidovane=[]; }
  }
  const uzJsou=new Set(); o.pristroje.forEach(function(p){ if(p.pristrojId) uzJsou.add(p.pristrojId); });
  evidovane=evidovane.filter(function(e){return !uzJsou.has(e.id);});
  box.innerHTML='<div class="card" style="border-color:var(--accent)"><h3 style="margin-top:0">Add device to job</h3>'
    +(o.poskytovatelId
      ? '<div class="field"><label for="dp-hledat">Provider’s devices in the registry</label><input type="text" id="dp-hledat" placeholder="search by name or serial number"></div><div id="dp-seznam"></div>'
      : '<div class="hint">The order is not linked to a provider in the registry, so only entering a new device is offered.</div>')
    +'<h4>New device</h4><div class="row">'
      +'<div class="field"><label>Name</label><input type="text" id="dp-nazev"></div>'
      +'<div class="field"><label>Manufacturer</label><input type="text" id="dp-vyrobce"></div>'
      +'<div class="field"><label>Serial number</label><input type="text" id="dp-sn"></div>'
      +'<div class="field"><label>Inventory number</label><input type="text" id="dp-inv"></div>'
    +'</div><div class="btns"><button class="btn" id="dp-pridat" type="button">Add new device</button><button class="btn quiet" id="dp-zavrit" type="button">Close</button></div></div>';
  function pridej(p){
    /* a device added by the technician on site gets a flag (only such a device may be
       removed by them); a device added by the office is a regular part of the job */
    o.pristroje.push({pristrojId:p.pristrojId||'',nazev:p.nazev||'',vyrobce:p.vyrobce||'',sn:p.sn||'',inv:p.inv||'',bezObjednavky:!volby.kancelar,prace:vychoziPrace()});
    zapamatujKartu(o,o.pristroje.length-1,true);
    renderPrace(o,kam,volby);
    ukazKartuPrace(o.pristroje.length-1);
    toast('Device added to the job — remember to save.');
  }
  function vypis(){
    const q=bez(($('#dp-hledat')||{}).value||'');
    const f=evidovane.filter(function(e){return !q||bez(e.nazev+' '+e.sn+' '+e.inv+' '+e.typ).indexOf(q)>-1;}).slice(0,50);
    $('#dp-seznam').innerHTML = f.length
      ? '<div class="tabulka-obal"><table><tr><th>Device</th><th>SN</th><th>Inv.</th><th></th></tr>'+f.map(function(e,j){
          return '<tr><td>'+esc(e.nazev)+(e.typ?' ('+esc(e.typ)+')':'')+'</td><td class="num">'+esc(e.sn)+'</td><td class="num">'+esc(e.inv)+'</td><td><button class="btn sm dp-vyber" data-j="'+j+'" type="button">Add</button></td></tr>';}).join('')+'</table></div>'
      : '<div class="hint">'+(evidovane.length?'Nothing matches the search.':'This provider has no other device in the registry.')+'</div>';
    $('#dp-seznam').querySelectorAll('.dp-vyber').forEach(function(b){
      b.onclick=function(){ const e=f[+b.dataset.j]; pridej({pristrojId:e.id,nazev:e.nazev,vyrobce:e.vyrobce,sn:e.sn,inv:e.inv}); };
    });
  }
  if(o.poskytovatelId){ vypis(); $('#dp-hledat').oninput=vypis; }
  $('#dp-zavrit').onclick=function(){ box.innerHTML=''; };
  $('#dp-pridat').onclick=function(){
    const nazev=$('#dp-nazev').value.trim(), sn=$('#dp-sn').value.trim();
    if(!nazev&&!sn){ toast('Enter at least the device name or serial number.'); return; }
    pridej({nazev:nazev,vyrobce:$('#dp-vyrobce').value.trim(),sn:sn,inv:$('#dp-inv').value.trim()});
  };
}

/* ---- serial number conflict (office only) ---- */
async function vyresKolizi(o,i,akce,volby){
  try{
    const v=await api('/api/objednavky/'+encodeURIComponent(o.id)+'/pristroje/'+i+'/kolize',{method:'POST',body:JSON.stringify({akce:akce})});
    o.pristroje[i].pristrojId=v.pristrojId; delete o.pristroje[i].kolize; o._verze=v.verze;
    if(typeof detailPoKolizi==='function') detailPoKolizi(o,i,v);
    toast(akce==='presunout'?'Device moved to this provider.':'Created as a new device.');
    ctiPraci(o); renderPrace(o,volby.kam,volby);
  }catch(e){ toast('Failed: '+e.message); }
}

/* Loads what the registry knows about the order's devices and redraws the cards. */
async function nactiEvidenciDetailu(o,kam,volby){
  EVIDENCE_DETAILU={};
  if(!(o.pristroje||[]).some(function(p){return p.pristrojId;})) return;
  try{ EVIDENCE_DETAILU=await api('/api/objednavky/'+encodeURIComponent(o.id)+'/evidence'); }
  catch(e){ return; }
  /* only the hints are redrawn so that what the technician typed meanwhile is not wiped */
  document.querySelectorAll('.pristroj-prace').forEach(function(el){
    const p=o.pristroje[+el.dataset.i]; const ev=p&&EVIDENCE_DETAILU[p.pristrojId]; if(!ev) return;
    const h=el.querySelectorAll('.hint');
    const provoz=el.querySelector('.pr-provoz').closest('.field').querySelector('.hint');
    const sw=el.querySelector('.pr-sw').closest('.field').querySelector('.hint');
    if(provoz) provoz.textContent = ev.provozniCas ? 'last recorded: '+ev.provozniCas+(ev.provozniCasKdy?' ('+den(ev.provozniCasKdy)+')':'') : 'not in the registry yet';
    if(sw) sw.textContent = ev.verzeSw ? 'recorded: '+ev.verzeSw : 'recorded version unknown';
    const btkHint=el.querySelector('.pr-btk').closest('.field').querySelector('.hint:not(.pr-btk-pristi)');
    if(btkHint) btkHint.textContent = (ev.btk&&ev.btk.pristi) ? 'In the registry: last safety inspection '+den(ev.btk.posledni)+', next '+den(ev.btk.pristi) : 'No safety inspection date in the registry yet.';
    void h;
  });
}

/* Summary of parts from all devices (including old ones) on one line — for the overview,
   e-mail and CSV. */
function dilyText(o){
  const v=[];
  (o.pristroje||[]).forEach(function(p){
    ((p.prace&&p.prace.dily)||[]).forEach(function(d){
      if(!(d.nazev||d.sn)) return;
      v.push((d.nazev||'part')+(d.sn?' (s/n '+d.sn+')':'')+((d.mnozstvi||1)!==1?' ×'+d.mnozstvi:''));
    });
  });
  (o.nahradniDily||[]).forEach(function(d){ if(d.nazev||d.sn) v.push((d.nazev||'part')+(d.sn?' (s/n '+d.sn+')':'')); });
  return v.join(', ');
}
