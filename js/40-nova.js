/* 40-nova.js — new order form
   Part of the Service records application. All files in the js/ folder
   share one global scope and are loaded in the order of the number in their name. */

/* ---------- new order ---------- */
function renderNova(predvyplneni){
  const pv=predvyplneni||{};
  NOVA_REZERVA=null;   // new form = new order (new number)
  const datalist='<datalist id="mesta">'+MESTA.map(function(m){return '<option value="'+m.nazev+'">';}).join('')+'</datalist>';
  $('#v-nova').innerHTML =
  '<h2>New order</h2><p class="sub">Fill in from the e-mail, attachment or phone call. Fields marked with an asterisk are required.</p>'
  +datalist
  +'<div class="card">'
    +'<h3 style="margin-top:0" id="nz-zdroj">Where the order came from</h3>'
    +'<div class="pick" id="zdroj" role="group" aria-labelledby="nz-zdroj">'
      +radio('zdroj','Email — attachment (Word/PDF)',true)
      +radio('zdroj','Email — message text')
      +radio('zdroj','Phone')
    +'</div>'
    +'<h3 id="nz-druh">Job type</h3>'
    +'<div class="pick" id="druh" role="group" aria-labelledby="nz-druh">'+radio('druh','Service',pv.druh!=='skoleni')+radio('druh','Training',pv.druh==='skoleni')+'</div>'
    +'<div class="hint">Training follows the same path as service (number, assignment, closing, report), only with its own hourly rate and no mandatory devices.</div>'
    +'<input type="radio" name="dodavatel" value="'+FIRMA+'" checked hidden>'
  +'</div>'
  +'<div class="card">'
    +'<h3 style="margin-top:0">Customer</h3>'
    +'<div class="row">'
      +pole('nazev','Customer name *')
      +pole('osoba','Contact person / ordered by *')
    +'</div>'
    +'<div class="row">'
      +pole('email','Customer e-mail','email')
      +pole('telefon','Phone')
    +'</div>'
    +'<div class="row">'
      +pole('adresa','Address (street, no.)')
      +'<div class="field"><label for="f-mesto">City / town <span class="hint">(determines the km)</span></label><input type="text" id="f-mesto" list="mesta" placeholder="e.g. Brno"></div>'
    +'</div>'
    +vazbaPoskytovateleHtml()
  +'</div>'
  +'<div class="card">'
    +'<h3 style="margin-top:0" id="nz-predmet">Order subject *</h3>'
    +'<div id="predmet-box">'+predmetVyberHtml('predmet',pv.druh==='skoleni'?'skoleni':'servis',pv.predmet,'nz-predmet')+'</div>'
    +'<h3 id="nz-pristroje">Devices *</h3>'
    +'<div id="pristroje" role="group" aria-labelledby="nz-pristroje"></div>'
    +'<button class="btn quiet sm" id="pridat-pristroj" type="button">+ Add device</button>'
    +'<div class="row" style="margin-top:18px">'
      +'<div class="field"><label for="f-termin">Requested completion date *</label><input type="date" id="f-termin"></div>'
      +'<div class="field"><label for="f-cislo">Customer order no.</label><input type="text" id="f-cislo"></div>'
    +'</div>'
    +'<div class="field"><label for="f-poznamka">Fault description / note</label><textarea id="f-poznamka"></textarea></div>'
    +'<div class="btns"><button class="btn" id="ulozit-objednavku" type="button">Save order</button></div>'
  +'</div>';
  radekPristroje();
  $('#pridat-pristroj').onclick=radekPristroje;
  $('#ulozit-objednavku').onclick=ulozNovou;
  napojPoskytovatele();
  /* pre-filling (from the inspection calendar) */
  if(pv.poskytovatelId){
    const p=poskytovatelPodleId(pv.poskytovatelId);
    if(p){ $('#f-nazev').value=p.nazev; $('#f-mesto').value=p.mesto||''; VAZBA_NOVA.nastav(p.id); }
  }
  /* subject by job type (4.9.0): the selection is redrawn when the type is switched, ticked items stay */
  napojPredmet($('#predmet'));
  document.querySelectorAll('input[name=druh]').forEach(function(r){
    r.addEventListener('change',function(){
      const druh=r.value==='Training'?'skoleni':'servis';
      $('#predmet-box').innerHTML=predmetVyberHtml('predmet',druh,ctiPredmet($('#predmet')).filter(function(x){return x!=='Training';}),'nz-predmet');
      napojPredmet($('#predmet'));
    });
  });
  /* one device (pv.pristroj) or several at once from the inspection calendar (pv.pristroje, 4.5) */
  const predvyplnene=(pv.pristroje&&pv.pristroje.length) ? pv.pristroje : (pv.pristroj ? [pv.pristroj] : []);
  predvyplnene.forEach(function(x,i){
    if(i>0) radekPristroje();
    const r=document.querySelectorAll('.pristroj')[i];
    r.querySelector('.p-nazev').value=x.nazev||''; r.querySelector('.p-vyrobce').value=x.vyrobce||'';
    r.querySelector('.p-sn').value=x.sn||''; r.querySelector('.p-inv').value=x.inv||'';
  });
  if(pv.poskytovatelId) $('#f-nazev').dispatchEvent(new Event('input'));
  /* snapshot of the values right after the form is built — it is how we tell that someone has typed something in */
  NOVA_OTISK=otiskFormulare($('#v-nova'));
}
/* Snapshot of the form after rendering and its comparison: is anything typed into the New order form? */
let NOVA_OTISK='';
function novaRozepsana(){
  const v=document.getElementById('v-nova');
  return !!(v && document.getElementById('f-nazev') && otiskFormulare(v)!==NOVA_OTISK);
}
/* Link of the new order to a provider in the registry — follows the name
   until the person selects it manually. */
let VAZBA_NOVA=null;
function pole(id,label,typ){
  return '<div class="field"><label for="f-'+id+'">'+label+'</label><input type="'+(typ||'text')+'" id="f-'+id+'"></div>';
}
function radio(name,val,ch){
  return '<label><input type="radio" name="'+name+'" value="'+val+'"'+(ch?' checked':'')+'>'+val+'</label>';
}
let NOVA_RADEK=0;
function radekPristroje(){
  const d=document.createElement('div');
  const n=++NOVA_RADEK;
  d.className='row pristroj';
  d.innerHTML='<div class="field"><label for="p-nazev-'+n+'">Device identification (type, name)</label><input type="text" class="p-nazev" id="p-nazev-'+n+'"></div>'
    +'<div class="field"><label for="p-vyrobce-'+n+'">Manufacturer</label><input type="text" class="p-vyrobce" id="p-vyrobce-'+n+'"></div>'
    +'<div class="field"><label for="p-sn-'+n+'">Serial no.</label><input type="text" class="p-sn" id="p-sn-'+n+'"></div>'
    +'<div class="field"><label for="p-inv-'+n+'">Inventory no.</label><input type="text" class="p-inv" id="p-inv-'+n+'"></div>'
    +'<div class="field" style="flex:0 0 auto"><label>&nbsp;</label><button class="btn danger sm" type="button" aria-label="Remove device">Remove</button></div>';
  d.querySelector('button').onclick=function(){d.remove();};
  $('#pristroje').appendChild(d);
}
let NOVA_UKLADAM=false;
/* Number and id of an order whose saving failed — a repeated click saves
   the same order, not another one (4.5). */
let NOVA_REZERVA=null;
async function ulozNovou(){
  if(NOVA_UKLADAM) return;   // a double-click on Save used to create the order twice
  const zvolenyDod=document.querySelector('input[name=dodavatel]:checked');
  if(!zvolenyDod){ toast('Your account has no company assigned — ask the manager to add one.'); return; }
  const dod=zvolenyDod.value;
  const nazev=$('#f-nazev').value.trim();
  const mesto=$('#f-mesto').value.trim();
  const predmet=ctiPredmet($('#predmet'));
  const pristroje=Array.from(document.querySelectorAll('.pristroj')).map(function(r){
    return {nazev:r.querySelector('.p-nazev').value.trim(),vyrobce:r.querySelector('.p-vyrobce').value.trim(),sn:r.querySelector('.p-sn').value.trim(),inv:r.querySelector('.p-inv').value.trim()};
  }).filter(function(p){return p.nazev||p.sn;});
  const druh=(document.querySelector('input[name=druh]:checked')||{}).value==='Training'?'skoleni':'servis';
  if(!nazev){toast('Enter the customer name.');$('#f-nazev').focus();return;}
  if(!$('#f-osoba').value.trim()){toast('Enter the contact person — who is ordering.');$('#f-osoba').focus();return;}
  const chybaP=chybaPredmetu(druh,predmet);
  if(chybaP){toast(chybaP);return;}
  if(druh==='servis' && !pristroje.length){toast('Add at least one device.');return;}
  if(!$('#f-termin').value && !confirm('The requested date is not filled in. Save the order without it?')){ $('#f-termin').focus(); return; }
  if(!mesto && !confirm('The city is not filled in — the kilometres will not be calculated and you will have to enter them manually in the details. Save anyway?')){ $('#f-mesto').focus(); return; }
  /* an order with the same customer order number already exists — a forwarded e-mail? */
  const dvojnici=objednavkySCislemObjednatele($('#f-cislo').value,NOVA_REZERVA&&NOVA_REZERVA.id);
  if(dvojnici.length && !confirm('An order with customer order no. “'+$('#f-cislo').value.trim()+'” has already been created: '+popisDuplicit(dvojnici)+'.\n\nCreate another one anyway?')){ $('#f-cislo').focus(); return; }
  const tl=$('#ulozit-objednavku'); NOVA_UKLADAM=true; tl.disabled=true; tl.textContent='Saving…';
  try{ await ulozNovouOverenou(zvolenyDod.value,nazev,mesto,predmet,pristroje,druh); }
  finally{ NOVA_UKLADAM=false; tl.disabled=false; tl.textContent='Save order'; }
}
async function ulozNovouOverenou(dod,nazev,mesto,predmet,pristroje,druh){
  const poskId=VAZBA_NOVA?VAZBA_NOVA.id():'';
  const km=kmProObjednavku(dod,nazev,mesto,poskId);
  if(!NOVA_REZERVA || NOVA_REZERVA.dod!==dod) NOVA_REZERVA={dod:dod, id:uid(), cislo:await noveCislo(dod)};
  /* the number is not invented when the connection drops: if empty, the server assigns it on saving (14) */
  else if(!NOVA_REZERVA.cislo) NOVA_REZERVA.cislo=await noveCislo(dod);
  const o=prevedNaV4({
    id:NOVA_REZERVA.id, cislo:NOVA_REZERVA.cislo, stav:'nova', vytvoreno:new Date().toISOString(),
    poskytovatelId:poskId, druh:druh,
    dodavatel:dod, zdroj:document.querySelector('input[name=zdroj]:checked').value,
    objednatel:{nazev:nazev,osoba:$('#f-osoba').value.trim(),email:$('#f-email').value.trim(),
      telefon:$('#f-telefon').value.trim(),adresa:$('#f-adresa').value.trim(),mesto:mesto},
    predmet:druh==='skoleni'?['Training']:predmet, pristroje:pristroje,
    terminPozadovany:$('#f-termin').value, cisloObjednatele:$('#f-cislo').value.trim(),
    poznamka:$('#f-poznamka').value.trim(),
    ceny:{hodinovaSazba:sazbaProDruh(druh), hodiny:0, sazbaKm:S.nastaveni.sazbaKm,
      kmJednosmer:km?km.jednosmer:0, kmCelkem:km?km.celkem:0, vyjezdZ:km?km.vyjezdZ:'Praha', rucne:false},
    polozky:[], technik:'', technikId:'', terminOpravy:'', dokonceno:''
  });
  /* If saving fails, the form stays filled in and it is enough to click
     Save again — the same order with the same number is saved. */
  if(!await ulozNovouObjednavku(o)) return;
  NOVA_REZERVA=null;
  renderNova();          // saved — the form is empty for the next order (and is not guarded as unsaved)
  renderSeznam();
  otevri(o.id);
  toast('Order '+o.cislo+' saved.');     // the number is already the one assigned by the server
}

/* ================= hooking up the new order form ================= */
function napojPoskytovatele(){
  const inN=$('#f-nazev'), inM=$('#f-mesto');
  if(!inN) return;
  inN.setAttribute('list','poskytovatele');
  inN.insertAdjacentHTML('afterend','<div class="hint">Choose from the list of hospitals — the city and kilometres are filled in automatically.</div>');
  const box=document.createElement('div');
  box.className='readout';box.id='km-nahled';box.style.marginTop='10px';
  inM.closest('.row').insertAdjacentElement('afterend',box);
  function osvez(){
    const zvoleny=document.querySelector('input[name=dodavatel]:checked');
    const dod=zvoleny?zvoleny.value:'';
    const p=najdiPoskytovatele(inN.value);
    if(p&&!inM.value) inM.value=p.mesto;
    const km=kmProObjednavku(dod,inN.value,inM.value,VAZBA_NOVA?VAZBA_NOVA.id():'');
    box.innerHTML = km
      ? '<div><span class="lbl">Departure</span><b>'+esc(km.vyjezdZ)+' → '+esc(km.cil)+'</b></div>'
        +'<div><span class="lbl">Distance</span>'+km.jednosmer+' km one way</div>'
        +'<div><span class="lbl">Into the order</span><b class="total">'+km.celkem+' km</b> (there and back)</div>'
      : '<div><span class="lbl">Distance</span>enter a city I recognise, or add the km manually in the details</div>';
  }
  VAZBA_NOVA=napojVazbu(document.querySelector('#v-nova .vazba-posk'),{
    nazev:function(){return inN.value;}, mesto:function(){return inM.value;}, poZmene:function(){ osvez(); }});
  inN.addEventListener('input',function(){const p=najdiPoskytovatele(inN.value);if(p)inM.value=p.mesto;VAZBA_NOVA.auto();osvez();});
  inM.addEventListener('input',osvez);
  document.querySelectorAll('input[name=dodavatel]').forEach(function(r){r.addEventListener('change',osvez);});
  osvez();
}
