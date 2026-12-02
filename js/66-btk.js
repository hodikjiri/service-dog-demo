/* 66-btk.js — inspection calendar (since 4.2)
   Part of the Service records application. All files in the js/ folder
   share one global scope and load in the order of the number in their name.

   Devices with a next safety inspection date filled in (from the registry), grouped by
   month: overdue in red, within 30 days in orange. The button creates a safety
   inspection order with the provider and device pre-filled. */

let FILTR_BTK={text:'',jenBlizici:false};
/* Devices selected by ticking — one safety inspection order for several devices
   of the same provider, i.e. one trip (4.5). */
const BTK_VYBRANE=new Set();
const MESICE_CELE=['January','February','March','April','May','June','July','August','September','October','November','December'];

async function renderBtk(){
  if(jeTechnik()){ $('#v-btk').innerHTML='<h2>Inspection calendar</h2><div class="empty">The calendar is visible to the office.</div>'; return; }
  $('#v-btk').innerHTML=
   '<h2>Inspection calendar</h2>'
  +'<p class="sub">Devices whose safety inspection is due soon or overdue. The date is entered by the technician at each safety inspection; it can be corrected on the device card.</p>'
  +'<div class="card"><div class="row" style="align-items:flex-end">'
    +'<div class="field" style="flex:2 1 260px"><label for="bt-hledat">Search</label><input type="text" id="bt-hledat" placeholder="provider, device, serial no.…" value="'+esc(FILTR_BTK.text)+'"></div>'
    +'<div class="field" style="flex:0 0 auto"><label><input type="checkbox" id="bt-blizici"'+(FILTR_BTK.jenBlizici?' checked':'')+'> overdue and due within 30 days only</label></div>'
  +'</div>'
  +'<div class="btns" style="margin-top:4px;align-items:center"><button class="btn" id="bt-zalozit-vybrane" type="button" disabled>Create one safety inspection order for selected</button>'
    +'<button class="btn quiet sm" id="bt-zrusit-vyber" type="button">Clear selection</button>'
    +'<span class="hint" id="bt-vyber-info" style="margin:0">Tick devices of one provider — the order will then cover all of them at once.</span></div>'
  +'</div>'
  +'<div class="sub" id="bt-pocet" style="margin-bottom:10px"></div>'
  +'<div id="bt-seznam"><div class="hint">Loading…</div></div>';
  $('#bt-hledat').oninput=function(){ FILTR_BTK.text=this.value; vypisBtk(); };
  $('#bt-blizici').onchange=function(){ FILTR_BTK.jenBlizici=this.checked; vypisBtk(); };
  $('#bt-zrusit-vyber').onclick=function(){ BTK_VYBRANE.clear(); vypisBtk(); };
  $('#bt-zalozit-vybrane').onclick=function(){
    const vybrane=BTK_DATA.filter(function(p){return BTK_VYBRANE.has(p.id);});
    if(!vybrane.length) return;
    const posk=vybrane[0].poskytovatelId||'';
    if(vybrane.some(function(p){return (p.poskytovatelId||'')!==posk;})){
      toast('The selected devices belong to different providers — one order can only be for one provider.'); return;
    }
    BTK_VYBRANE.clear();
    renderNova({poskytovatelId:posk,predmet:['Safety inspection'],pristroje:vybrane.map(function(p){return {nazev:p.nazev,vyrobce:p.vyrobce,sn:p.sn,inv:p.inv};})});
    prepni('nova');
    toast('Safety inspection order for '+vybrane.length+' '+sklonuj(vybrane.length,'device','devices','devices')+' pre-filled — add the contact.');
  };
  let d;
  try{ d=await api('/api/pristroje?btk=1'); }
  catch(e){ $('#bt-seznam').innerHTML='<div class="hint" style="color:var(--red)">'+esc(e.message)+'</div>'; return; }
  BTK_DATA=(d.pristroje||[]).sort(function(a,b){return a.btk.pristi.localeCompare(b.btk.pristi);});
  BTK_CELKEM=d.celkem||BTK_DATA.length;
  vypisBtk();
}
let BTK_CELKEM=0;
/* The “for selected” button: count and whether it is a single provider. */
function osvezVyberBtk(){
  const tl=$('#bt-zalozit-vybrane'), info=$('#bt-vyber-info'); if(!tl) return;
  const vybrane=BTK_DATA.filter(function(p){return BTK_VYBRANE.has(p.id);});
  const posk={}; vybrane.forEach(function(p){ posk[p.poskytovatelId||'']=p.poskytovatel||'no provider'; });
  const pocetPosk=Object.keys(posk).length;
  tl.disabled=!vybrane.length;
  tl.textContent=vybrane.length ? 'Create one safety inspection order for selected ('+vybrane.length+')' : 'Create one safety inspection order for selected';
  info.style.color = pocetPosk>1 ? 'var(--red)' : '';
  info.textContent = !vybrane.length ? 'Tick devices of one provider — the order will then cover all of them at once.'
    : pocetPosk>1 ? 'The selected devices belong to different providers — keep only one.'
    : 'Selected at: '+posk[Object.keys(posk)[0]];
}
let BTK_DATA=[];

function vypisBtk(){
  const box=$('#bt-seznam'); if(!box) return;
  const dnes=dnesIso(), za30=zaDnu(30);
  const q=bez(FILTR_BTK.text);
  const f=BTK_DATA.filter(function(p){
    if(FILTR_BTK.jenBlizici && p.btk.pristi>za30) return false;
    return !q || bez([p.nazev,p.sn,p.inv,p.typ,p.poskytovatel,p.mesto].join(' ')).indexOf(q)>-1;
  });
  const prosle=f.filter(function(p){return p.btk.pristi<dnes;}).length;
  const blizici=f.filter(function(p){return p.btk.pristi>=dnes&&p.btk.pristi<=za30;}).length;
  $('#bt-pocet').textContent = f.length ? (f.length+' '+sklonuj(f.length,'device','devices','devices')+' with a due date · overdue '+prosle+' · within 30 days '+blizici
    +(BTK_CELKEM>BTK_DATA.length?' · showing the first '+BTK_DATA.length+' of '+BTK_CELKEM:'')) : 'No device with a safety inspection date.';
  if(!f.length){ osvezVyberBtk(); box.innerHTML='<div class="empty">'+(BTK_DATA.length?'Nothing matches the filter.':'No device has a safety inspection date recorded yet — it will be filled in once a technician closes a job with a safety inspection performed.')+'</div>'; return; }
  const mesice={};
  f.forEach(function(p){ const k=p.btk.pristi.slice(0,7); (mesice[k]=mesice[k]||[]).push(p); });
  box.innerHTML=Object.keys(mesice).sort().map(function(k){
    const r=k.split('-');
    return '<div class="card"><h3 style="margin-top:0">'+MESICE_CELE[+r[1]-1]+' '+r[0]+'</h3>'
      +'<div class="tabulka-obal"><table><tr><th class="c" title="Select for a joint order">Select</th><th>Due date</th><th>Device</th><th>Serial no.</th><th>Provider</th><th>Last inspection</th><th></th></tr>'
      +mesice[k].map(function(p){
        const stav=p.btk.pristi<dnes?'overdue':(p.btk.pristi<=za30?'within 30 days':'');
        return '<tr><td class="c"><input type="checkbox" class="bt-vyber" data-id="'+esc(p.id)+'"'+(BTK_VYBRANE.has(p.id)?' checked':'')+' aria-label="Select '+esc(p.nazev||p.sn)+'"></td>'
          +'<td style="'+btkBarva(p.btk.pristi)+'">'+esc(den(p.btk.pristi))+(stav?' <span class="hint" style="margin:0">'+stav+'</span>':'')+'</td>'
          +'<td><a href="#" class="bt-pristroj" data-id="'+esc(p.id)+'">'+esc(p.nazev||'—')+'</a>'+(p.typ?'<div class="hint" style="margin:0">'+esc(p.typ)+'</div>':'')+'</td>'
          +'<td class="num">'+esc(p.sn)+(p.inv?'<div class="hint" style="margin:0">inv. no. '+esc(p.inv)+'</div>':'')+'</td>'
          +'<td>'+esc(p.poskytovatel||'—')+(p.mesto?'<div class="hint" style="margin:0">'+esc(p.mesto)+'</div>':'')+'</td>'
          +'<td>'+esc(den(p.btk.posledni))+'</td>'
          +'<td class="r"><button class="btn sm bt-zalozit" data-id="'+esc(p.id)+'" type="button">Create safety inspection order</button></td></tr>';
      }).join('')+'</table></div></div>';
  }).join('');
  box.querySelectorAll('.bt-vyber').forEach(function(ch){
    ch.onchange=function(){ if(ch.checked) BTK_VYBRANE.add(ch.dataset.id); else BTK_VYBRANE.delete(ch.dataset.id); osvezVyberBtk(); };
  });
  osvezVyberBtk();
  box.querySelectorAll('.bt-pristroj').forEach(function(a){ a.onclick=function(e){ e.preventDefault(); otevriPristroj(a.dataset.id,{text:'inspection calendar',akce:function(){ renderBtk(); prepni('btk'); }}); }; });
  box.querySelectorAll('.bt-zalozit').forEach(function(b){
    b.onclick=function(){
      const p=BTK_DATA.find(function(x){return x.id===b.dataset.id;}); if(!p) return;
      renderNova({poskytovatelId:p.poskytovatelId,predmet:['Safety inspection'],pristroj:{nazev:p.nazev,vyrobce:p.vyrobce,sn:p.sn,inv:p.inv}});
      prepni('nova');
      toast('Safety inspection order pre-filled — add the contact.');
    };
  });
}
