/* 65-pristroje.js — device registry at customers (since 4.0)
   Part of the Service records application. All files in the js/ folder
   share one global scope and load in the order of the number in their name.

   The “Devices” view is visible to the Manager and Office (devices are shared across
   companies, just like providers). Data comes from the server:
   GET /api/pristroje?q=, GET /api/pristroje/:id (with job history),
   POST /api/pristroje, PUT /api/pristroje/:id. */

let FILTR_PRISTROJE={text:'',poskytovatel:'',vyrazene:false};

/* Today and “in 30 days” in local time — toISOString is UTC and after 10 pm
   it would return tomorrow. */
function zaDnu(n){ const d=new Date(Date.now()+n*86400000); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function btkBarva(pristi){
  if(!pristi) return '';
  const dnes=dnesIso();
  if(pristi<dnes) return 'color:var(--red);font-weight:600';
  const za30=zaDnu(30);
  if(pristi<=za30) return 'color:var(--amber);font-weight:600';
  return '';
}

async function renderPristroje(volby){
  if(jeTechnik()){ $('#v-pristroje').innerHTML='<h2>Devices</h2><div class="empty">The device registry is visible to the office.</div>'; return; }
  if(volby&&volby.poskytovatel!==undefined) FILTR_PRISTROJE.poskytovatel=volby.poskytovatel;
  const posk=poskytovatelPodleId(FILTR_PRISTROJE.poskytovatel);
  $('#v-pristroje').innerHTML=
   '<h2>Devices in the registry</h2>'
  +'<p class="sub">Every device at a customer with a serial number — with job history, safety inspection date, software version and operating hours. Devices are created automatically from orders; you can add them manually with the button.</p>'
  +'<div class="card"><div class="row" style="align-items:flex-end">'
    +'<div class="field" style="flex:2 1 260px"><label for="pz-hledat">Search</label><input type="text" id="pz-hledat" placeholder="serial no., inventory no., name, provider…" value="'+esc(FILTR_PRISTROJE.text)+'"></div>'
    +'<div class="field" style="flex:0 0 auto"><label><input type="checkbox" id="pz-vyrazene"'+(FILTR_PRISTROJE.vyrazene?' checked':'')+'> include retired</label></div>'
    +'<div class="field" style="flex:0 0 auto"><label>&nbsp;</label><button class="btn" id="pz-pridat" type="button">+ Add device</button></div>'
  +'</div>'
  +(posk?'<div class="hint">Only devices of provider <b>'+esc(posk.nazev)+'</b> · <a href="#" id="pz-zrusit-posk">show all</a></div>':'')
  +'</div>'
  +'<div id="pz-novy"></div>'
  +'<div class="sub" id="pz-pocet" style="margin-bottom:10px"></div>'
  +'<div class="card" style="padding-top:6px"><div id="pz-tabulka" style="overflow-x:auto"><div class="hint">Loading…</div></div></div>';

  let casovac=null;
  $('#pz-hledat').oninput=function(){ FILTR_PRISTROJE.text=this.value; clearTimeout(casovac); casovac=setTimeout(vypisPristroje,250); };
  $('#pz-vyrazene').onchange=function(){ FILTR_PRISTROJE.vyrazene=this.checked; vypisPristroje(); };
  $('#pz-pridat').onclick=function(){ formularNovehoPristroje(FILTR_PRISTROJE.poskytovatel); };
  const zr=$('#pz-zrusit-posk'); if(zr) zr.onclick=function(e){ e.preventDefault(); renderPristroje({poskytovatel:''}); };
  await vypisPristroje();
}

async function vypisPristroje(){
  const box=$('#pz-tabulka'); if(!box) return;
  let d;
  try{
    d=await api('/api/pristroje?q='+encodeURIComponent(FILTR_PRISTROJE.text)
      +'&poskytovatel='+encodeURIComponent(FILTR_PRISTROJE.poskytovatel)+(FILTR_PRISTROJE.vyrazene?'&vyrazene=1':''));
  }catch(e){ box.innerHTML='<div class="hint" style="color:var(--red)">Could not load: '+esc(e.message)+'</div>'; return; }
  const p=d.pristroje||[];
  $('#pz-pocet').textContent = d.celkem ? (d.celkem+' '+sklonuj(d.celkem,'device','devices','devices')+(d.celkem>p.length?' (showing the first '+p.length+' — narrow your search)':'')) : 'No device matches.';
  box.innerHTML = p.length
    ? '<table style="min-width:640px"><tr><th>Device</th><th>Serial no.</th><th>Inv. no.</th><th>Provider</th><th>Last inspection</th><th>Next inspection due</th><th>Software version</th><th class="num">Jobs</th></tr>'
      +p.map(function(x){
        return '<tr class="pz-radek" data-id="'+esc(x.id)+'" style="cursor:pointer'+(x.aktivni?'':';opacity:.55')+'">'
          +'<td>'+esc(x.nazev||'—')+(x.typ?'<div class="hint" style="margin:0">'+esc(x.typ)+'</div>':'')+(x.aktivni?'':' <span class="pill">retired</span>')+'</td>'
          +'<td class="num">'+esc(x.sn)+'</td><td class="num">'+esc(x.inv||'')+'</td>'
          +'<td>'+esc(x.poskytovatel||'—')+(x.mesto?'<div class="hint" style="margin:0">'+esc(x.mesto)+'</div>':'')+'</td>'
          +'<td>'+esc(den(x.btk&&x.btk.posledni))+'</td>'
          +'<td style="'+btkBarva(x.btk&&x.btk.pristi)+'">'+esc(den(x.btk&&x.btk.pristi))+'</td>'
          +'<td>'+esc(x.verzeSw||'—')+'</td>'
          +'<td class="num">'+(x.pocetZakazek||0)+'</td></tr>';
      }).join('')+'</table>'
    : '<div class="empty">'+(FILTR_PRISTROJE.text||FILTR_PRISTROJE.poskytovatel?'Nothing found.':'The registry is empty so far — devices will appear from orders with a serial number, or add them manually.')+'</div>';
  box.querySelectorAll('.pz-radek').forEach(function(r){ r.onclick=function(){ otevriPristroj(r.dataset.id); }; });
}

function formularNovehoPristroje(poskId){
  $('#pz-novy').innerHTML='<div class="card" style="border-color:var(--accent)"><h3 style="margin-top:0">New device</h3>'
    +datalistPoskytovateluHtml()
    +vazbaPoskytovateleHtml().replace('Create new from order details','Create new provider')
    +'<div class="row">'
      +'<div class="field"><label>Name *</label><input type="text" id="pn-nazev"></div>'
      +'<div class="field"><label>Manufacturer</label><input type="text" id="pn-vyrobce"></div>'
      +'<div class="field"><label>Type</label><input type="text" id="pn-typ"></div>'
    +'</div><div class="row">'
      +'<div class="field"><label>Serial no. *</label><input type="text" id="pn-sn"></div>'
      +'<div class="field"><label>Inventory no.</label><input type="text" id="pn-inv"></div>'
      +'<div class="field"><label>Software version</label><input type="text" id="pn-sw"></div>'
    +'</div>'
    +'<div class="btns"><button class="btn" id="pn-ulozit" type="button">Create device</button><button class="btn quiet" id="pn-zavrit" type="button">Close</button></div></div>';
  const vazba=napojVazbu($('#pz-novy .vazba-posk'),{id:poskId||'',nazev:function(){return '';},mesto:function(){return '';}});
  $('#pn-zavrit').onclick=function(){ $('#pz-novy').innerHTML=''; };
  $('#pn-ulozit').onclick=async function(){
    const t={poskytovatelId:vazba.id(),nazev:$('#pn-nazev').value.trim(),vyrobce:$('#pn-vyrobce').value.trim(),typ:$('#pn-typ').value.trim(),
             sn:$('#pn-sn').value.trim(),inv:$('#pn-inv').value.trim(),verzeSw:$('#pn-sw').value.trim()};
    if(!t.sn){ toast('The serial number is required — it is how the device is recognised in orders.'); return; }
    if(!t.nazev){ toast('Enter the device name.'); return; }
    if(!t.poskytovatelId){ toast('Select the provider where the device is located.'); return; }
    try{
      const p=await api('/api/pristroje',{method:'POST',body:JSON.stringify(t)});
      S.pocetPristroju[t.poskytovatelId]=(S.pocetPristroju[t.poskytovatelId]||0)+1;
      toast('Device '+p.sn+' created.'); $('#pz-novy').innerHTML=''; vypisPristroje();
    }catch(e){ toast(e.message); }
  };
}

/* ---- device card ----
   zpet = {text, akce}: where the Back button leads (from an order detail back to
   it, from the inspection calendar back to the calendar…). Without it, to the device list. */
async function otevriPristroj(id,zpet){
  let p;
  try{ p=await api('/api/pristroje/'+encodeURIComponent(id)); }
  catch(e){ toast('Could not load the device: '+e.message); return; }
  zpet=zpet||{text:'device list',akce:function(){ renderPristroje(); }};
  prepni('pristroje');
  const h=p.historie||[];
  $('#v-pristroje').innerHTML=
   '<button class="btn quiet sm" id="pz-zpet">← Back to '+esc(zpet.text)+'</button>'
  +'<h2 style="margin-top:14px">'+esc(p.nazev||'(device)')+' <span class="pill">SN '+esc(p.sn)+'</span>'+(p.aktivni?'':' <span class="tag">retired</span>')+'</h2>'
  +'<p class="sub">'+esc(p.poskytovatel||'no provider')+(p.mesto?' · '+esc(p.mesto):'')+' · '+(p.pocetZakazek||0)+' jobs</p>'
  +datalistPoskytovateluHtml()
  +'<div class="grid2">'
    +'<div class="card"><h3 style="margin-top:0">Device details</h3>'
      +'<div class="row"><div class="field"><label>Name</label><input type="text" id="pk-nazev" value="'+esc(p.nazev)+'"></div>'
        +'<div class="field"><label>Manufacturer</label><input type="text" id="pk-vyrobce" value="'+esc(p.vyrobce)+'"></div></div>'
      +'<div class="row"><div class="field"><label>Type</label><input type="text" id="pk-typ" value="'+esc(p.typ)+'"></div>'
        +'<div class="field"><label>Serial no.</label><input type="text" id="pk-sn" value="'+esc(p.sn)+'"></div>'
        +'<div class="field"><label>Inventory no.</label><input type="text" id="pk-inv" value="'+esc(p.inv)+'"></div></div>'
      +vazbaPoskytovateleHtml().replace('Create new from order details','Create new provider')
      +'<div class="field"><label><input type="checkbox" id="pk-aktivni"'+(p.aktivni?' checked':'')+'> Active (a retired device is not offered in orders)</label></div>'
      +'<div class="field"><label>Note</label><textarea id="pk-poznamka">'+esc(p.poznamka)+'</textarea></div>'
    +'</div>'
    +'<div class="card"><h3 style="margin-top:0">Status and intervals</h3>'
      +'<div class="row"><div class="field"><label>Software version</label><input type="text" id="pk-sw" value="'+esc(p.verzeSw)+'"></div>'
        +'<div class="field"><label>Operating hours (last recorded)</label><input type="text" id="pk-provoz" value="'+esc(p.provozniCas)+'">'
          +'<div class="hint">'+(p.provozniCasKdy?'recorded '+esc(den(p.provozniCasKdy)):'')+'</div></div></div>'
      +'<div class="row"><div class="field"><label>Inspection interval</label><select id="pk-btk-int"><option value="">—</option>'
          +LHUTY_BTK.map(function(m){return '<option value="'+m+'"'+(Number(p.btk.intervalMesicu)===m?' selected':'')+'>'+m+' months</option>';}).join('')+'</select></div>'
        +'<div class="field"><label>Last inspection</label><input type="date" id="pk-btk-posl" value="'+esc(p.btk.posledni)+'"></div>'
        +'<div class="field"><label>Next inspection due</label><input type="date" id="pk-btk-pristi" value="'+esc(p.btk.pristi)+'" style="'+btkBarva(p.btk.pristi)+'"></div></div>'
      +'<div class="hint">The interval and next due date are entered by the technician at each safety inspection; this is only for corrections.</div>'
      +'<div class="btns"><button class="btn" id="pk-ulozit" type="button">Save</button></div>'
    +'</div>'
  +'</div>'
  +'<div class="card"><h3 style="margin-top:0">Job history</h3>'
    +(h.length
      ? '<div class="tabulka-obal"><table><tr><th>No.</th><th>Date</th><th>Technician</th><th>Status</th><th>Operating hours</th><th>Fault description</th><th>Work performed</th><th>Parts</th><th>Safety inspection</th></tr>'
        +h.map(function(z){
          const pr=z.prace||{};
          const dily=(pr.dily||[]).filter(function(d){return d.nazev||d.sn;}).map(function(d){return (d.nazev||'part')+(d.sn?' (s/n '+d.sn+')':'');})
            .concat((z.nahradniDily||[]).map(function(d){return (d.nazev||'part')+(d.sn?' (s/n '+d.sn+')':'');}));
          return '<tr class="pz-zak" data-id="'+esc(z.id)+'" style="cursor:pointer">'
            +'<td class="num">'+esc(z.cislo)+(z.bezObjednavky?'<div class="hint" style="margin:0">no order</div>':'')+'</td>'
            +'<td>'+esc(den((z.dokonceno||z.vytvoreno||'').slice(0,10)))+'</td>'
            +'<td>'+esc(z.technik||'—')+'</td>'
            +'<td><span class="tag '+esc(z.stav)+'">'+esc(NAZVY_STAVU[z.stav]||z.stav)+'</span></td>'
            +'<td>'+esc(pr.provozniCas||'—')+'</td>'
            +'<td>'+esc(pr.popisZavady||'—')+'</td>'
            +'<td>'+esc(pr.servisniCinnost||z.popisPrace||'—')+'</td>'
            +'<td>'+esc(dily.join(', ')||(pr.bezDilu?'no parts':'—'))+'</td>'
            +'<td>'+(pr.btk&&pr.btk.provedena?'yes'+(pr.btk.pristi?', next due '+esc(den(pr.btk.pristi)):''):'—')+'</td></tr>';
        }).join('')+'</table></div>'
      : '<div class="hint">No jobs yet.</div>')
  +'</div>';

  const vazba=napojVazbu($('#v-pristroje .vazba-posk'),{id:p.poskytovatelId,nazev:function(){return '';},mesto:function(){return '';}});
  $('#pz-zpet').onclick=function(){ zpet.akce(); };
  document.querySelectorAll('.pz-zak').forEach(function(r){ r.onclick=function(){ otevri(r.dataset.id); }; });
  $('#pk-ulozit').onclick=async function(){
    const t=Object.assign({},p,{
      nazev:$('#pk-nazev').value.trim(),vyrobce:$('#pk-vyrobce').value.trim(),typ:$('#pk-typ').value.trim(),
      sn:$('#pk-sn').value.trim(),inv:$('#pk-inv').value.trim(),poskytovatelId:vazba.id(),
      aktivni:$('#pk-aktivni').checked,poznamka:$('#pk-poznamka').value.trim(),
      verzeSw:$('#pk-sw').value.trim(),provozniCas:$('#pk-provoz').value.trim(),
      btk:{intervalMesicu:$('#pk-btk-int').value?+$('#pk-btk-int').value:null,posledni:$('#pk-btk-posl').value,pristi:$('#pk-btk-pristi').value}
    });
    if(!t.sn){ toast('The serial number cannot be empty.'); return; }
    try{
      const n=await api('/api/pristroje/'+encodeURIComponent(p.id),{method:'PUT',body:JSON.stringify(t)});
      if(n.poskytovatelId!==p.poskytovatelId){
        if(p.poskytovatelId) S.pocetPristroju[p.poskytovatelId]=Math.max(0,(S.pocetPristroju[p.poskytovatelId]||1)-1);
        if(n.poskytovatelId) S.pocetPristroju[n.poskytovatelId]=(S.pocetPristroju[n.poskytovatelId]||0)+1;
      }
      toast('Device saved.'); otevriPristroj(p.id,zpet);
    }catch(e){ toast(e.message); if(e.stav===409) otevriPristroj(p.id,zpet); }
  };
}
