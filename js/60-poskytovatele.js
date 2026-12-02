/* 60-poskytovatele.js — healthcare providers — default list, tab, CSV import
   Part of the Service dog application. All files in the js/ folder
   share one global scope and load in the order given by the number in the name. */


/* --- inpatient healthcare facilities (the default list of customers; fictional in the demo) --- */
const NEMOCNICE = [
["Nemocnice Bílý Kámen","Jihlava"],["Poliklinika Lipový dvůr","Brno"],["Nemocnice Tři Javory","Olomouc"],
["Klinika Severka","Liberec"],["Nemocnice Zlatý potok","Písek"],["Sanatorium Jasanka","Hradec Králové"],
["Nemocnice U Dvou věží","Pardubice"],["Kardiocentrum Havranov","Ostrava"],["Dětská nemocnice Sluněnka","Zlín"],
["Rehabilitační ústav Borová stráň","Karlovy Vary"],["Nemocnice Starý mlýn","Tábor"],["Poliklinika Kaštanka","České Budějovice"],
["Nemocnice Stříbrný vrch","Kolín"],["Oční klinika Jiskřivka","Praha"],["Nemocnice Kamenný most","Ústí nad Labem"],
["Léčebna Tichý háj","Opava"]
];
/* Adds the default hospitals missing from the list. Returns the newly added ones —
   they are marked for saving (4.5: providers are saved one by one). */
function nactiVychoziPoskytovatele(prepsat){
  if(prepsat) S.poskytovatele=[];
  const pridane=[];
  NEMOCNICE.forEach(function(n){
    if(S.poskytovatele.some(function(p){return bez(p.nazev)===bez(n[0]);})) return;
    const p={id:uid(),nazev:n[0],mesto:n[1],oblast:'',kmPraha:0,rucne:false};
    S.poskytovatele.push(p); pridane.push(p);
  });
  return pridane;
}
function poskytovatelRadku(r){ return S.poskytovatele.find(function(p){return p.id===r.dataset.id;}); }
/* ================= Providers tab ================= */
function renderPoskytovatele(){
  const c=S.poskytovatele.length;
  $('#v-poskytovatele').innerHTML=
   '<h2>Healthcare providers</h2>'
  +'<p class="sub">The list of customers. Each one has pre-calculated kilometres from Praha, where the technicians set out from.</p>'
  +'<div class="card"><div class="btns" style="margin-top:0">'
    +'<button class="btn" id="p-pridat">+ Add provider</button>'
    +'<button class="btn ghost" id="p-csv-btn">Load list from CSV (NRPZS)</button>'
    +'<button class="btn quiet" id="p-prepocitat">Recalculate km for all</button>'
    +'<button class="btn quiet" id="p-vychozi">Add default hospitals</button>'
    +'<input type="file" id="p-csv" accept=".csv,text/csv" class="hidden">'
  +'</div>'
  +'<div class="hint">The full Czech register of healthcare providers can be downloaded at <b>nrpzs.uzis.cz</b> → Open data (CSV). Only inpatient facilities are loaded from it and the km are calculated automatically.</div></div>'
  +'<div class="field" style="max-width:340px"><input type="text" id="p-hledat" aria-label="Search providers" placeholder="Search hospital or city…"></div>'
  +'<div class="card" style="padding-top:6px"><div id="p-tabulka"></div></div>'
  +'<p class="hint">Total in the list: <b>'+c+'</b> '+sklonuj(c,'provider','providers','providers')+'.</p>';

  vypisPoskytovatele('');
  /* device counts are fetched fresh — new ones may have been added when an order was created */
  api('/api/poskytovatele/pocty-pristroju').then(function(m){
    if(JSON.stringify(m)!==JSON.stringify(S.pocetPristroju||{})){ S.pocetPristroju=m; if($('#p-hledat')) vypisPoskytovatele($('#p-hledat').value); }
  }).catch(function(){});
  $('#p-hledat').oninput=function(){vypisPoskytovatele($('#p-hledat').value);};
  /* A new row is only added at the top; it goes to the server with the Save button
     once the name is filled in — earlier an empty provider was saved straight away. */
  $('#p-pridat').onclick=function(){
    if(S.poskytovatele[0] && !S.poskytovatele[0].nazev && S.poskytovatele[0]._novy){ $('#p-tabulka .pp-nazev').focus(); return; }
    S.poskytovatele.unshift({id:uid(),nazev:'',mesto:'',oblast:'',kmPraha:0,rucne:false,_novy:true});
    $('#p-hledat').value=''; vypisPoskytovatele('');
    const prvni=$('#p-tabulka .pp-nazev'); if(prvni) prvni.focus();
  };
  $('#p-prepocitat').onclick=async function(){
    if(!confirm('Recalculate kilometres for all providers by city? Kilometres entered by hand will be overwritten with an estimate.')) return;
    doplnKmVsem(true); S.poskytovatele.forEach(function(p){ if(!p._novy) oznacPoskytovatele(p); });
    try{ await uloz(); }catch(e){ return; }
    renderPoskytovatele(); toast('Kilometres recalculated.');
  };
  $('#p-vychozi').onclick=async function(){
    const pridane=nactiVychoziPoskytovatele(false); doplnKmVsem(false); pridane.forEach(oznacPoskytovatele);
    try{ await uloz(); }catch(e){ return; }
    renderPoskytovatele(); toast(pridane.length?'Added '+pridane.length+' default '+sklonuj(pridane.length,'hospital','hospitals','hospitals')+'.':'All default hospitals are already in the list.');
  };
  $('#p-csv-btn').onclick=function(){$('#p-csv').click();};
  $('#p-csv').onchange=function(e){const f=e.target.files[0];if(f) nactiCsv(f);};
}
function vypisPoskytovatele(q){
  const n=bez(q);
  const list=S.poskytovatele.filter(function(p){return !n || bez(p.nazev+' '+p.mesto).indexOf(n)>-1;});
  const zobraz=list.slice(0,400);
  $('#p-tabulka').innerHTML=
   '<div class="tabulka-obal"><table class="posk-tabulka"><tr><th>Provider</th><th>City</th><th class="r" title="Kilometres one way; the order uses double this">Km from Praha</th><th class="c" title="Prices are not shown in the service report">No prices</th><th></th></tr>'
  +zobraz.map(function(p){
    const i=S.poskytovatele.indexOf(p);
    const n=(S.pocetPristroju||{})[p.id]||0;
    const sk=S.objednavky.filter(function(o){return o.druh==='skoleni'&&o.poskytovatelId===p.id;}).length;
    return '<tr class="posk'+(p._novy?' posk-novy':'')+'" data-i="'+i+'" data-id="'+esc(p.id)+'">'
    +'<td class="pp-nazev-bunka"><input type="text" class="pp-nazev" aria-label="Provider name" value="'+esc(p.nazev)+'" placeholder="provider name">'
      +'<div class="pp-odkazy"><a href="#" class="pp-pristroje" data-id="'+esc(p.id)+'">Devices ('+n+')</a>'
      +(sk?' · <a href="#" class="pp-skoleni" data-id="'+esc(p.id)+'" data-nazev="'+esc(p.nazev)+'">Training ('+sk+')</a>':'')+'</div></td>'
    +'<td class="pp-mesto-bunka"><input type="text" class="pp-mesto" aria-label="Provider city" list="mesta" value="'+esc(p.mesto)+'" placeholder="city">'
      +'</td>'
    +'<td class="r"><input type="number" class="pp-km-praha num" aria-label="Kilometres from Praha one way" min="0" step="1" value="'+esc(p.kmPraha||0)+'" title="'+(p.rucne?'entered by hand':'estimate from the distance between cities')+'"></td>'
    +'<td class="c"><input type="checkbox" class="pp-skryt" aria-label="Do not show prices in the report" title="Do not show prices in the service report"'+(p.skrytCenyVeZprave?' checked':'')+'></td>'
    +'<td class="r pp-akce"><button class="btn quiet sm pp-ulozit" type="button" aria-label="Save provider">Save</button><button class="btn danger sm pp-smazat" type="button" title="Delete provider" aria-label="Delete provider">×</button></td></tr>';
  }).join('')
  +'</table></div>'
  +(list.length>zobraz.length?'<p class="hint">Showing the first 400 of '+list.length+' — narrow the search.</p>':'')
  +'<p class="hint">Kilometres are one way (the order uses the round trip). Overwritten kilometres are kept as entered by hand until you recalculate them with the <b>Recalculate km for all</b> button.</p>';

  obnovDatalisty();
  /* A row being edited: the Save button is highlighted, Enter saves. */
  document.querySelectorAll('.posk').forEach(function(r){
    r.querySelectorAll('input[type=text],input[type=number]').forEach(function(inp){
      inp.addEventListener('input',function(){ r.classList.add('zmenen'); const b=r.querySelector('.pp-ulozit'); b.classList.remove('quiet'); b.textContent='Save changes'; });
      inp.addEventListener('keydown',function(e){ if(e.key==='Enter'){ e.preventDefault(); r.querySelector('.pp-ulozit').click(); } });
    });
  });
  document.querySelectorAll('.pp-ulozit').forEach(function(b){
    b.onclick=async function(){
      const r=b.closest('.posk'),p=poskytovatelRadku(r);
      if(!p){ toast('The provider has disappeared from the list in the meantime — refresh the page.'); return; }
      const nazev=r.querySelector('.pp-nazev').value.trim();
      if(!nazev){ toast('Enter the provider name.'); r.querySelector('.pp-nazev').focus(); return; }
      const kmP=Math.max(0,Math.round(parseFloat(r.querySelector('.pp-km-praha').value)||0));
      const mestoZmeneno = p.mesto!==r.querySelector('.pp-mesto').value.trim();
      p.nazev=nazev;
      p.mesto=r.querySelector('.pp-mesto').value.trim();
      p.skrytCenyVeZprave=r.querySelector('.pp-skryt').checked;
      /* Overwritten km = entered by hand; otherwise (or after the city changes) they are calculated. */
      if(kmP!==(p.kmPraha||0)){ p.kmPraha=kmP; p.rucne=true; }
      else if(mestoZmeneno || !p.rucne){
        p.rucne=false;
        /* Unknown new city: the km and region of the old city no longer apply (4.5) —
           earlier they stayed and orders calculated travel to the original place. */
        if(mestoZmeneno && !najdiMesto(p.mesto)){ p.oblast=''; p.kmPraha=0; }
        doplnKm(p);
      }
      if(!p.oblast){ const c=najdiMesto(p.mesto); if(c) p.oblast=c.oblast; }
      delete p._novy;
      oznacPoskytovatele(p);
      b.disabled=true;
      try{ await uloz(); }catch(e){ b.disabled=false; return; }
      if(typeof prepocitejSkrytCeny==='function') prepocitejSkrytCeny();      // a change of “no prices” shows in the reports at once
      if(mestoZmeneno && !najdiMesto(p.mesto) && !p.kmPraha)
        toast('I do not know the city “'+p.mesto+'” — enter the kilometres by hand.');
      vypisPoskytovatele($('#p-hledat').value);toast('Provider saved.');
    };
  });
  /* The “no prices” checkbox is saved at once — no need to press Save. */
  document.querySelectorAll('.pp-skryt').forEach(function(ch){
    ch.onchange=async function(){
      const r=ch.closest('.posk'),p=poskytovatelRadku(r);
      if(!p) return;
      /* a new row being edited is saved with its name by the Save button */
      p.skrytCenyVeZprave=ch.checked;
      if(p._novy) return;
      oznacPoskytovatele(p);
      try{ await uloz(); }catch(e){ ch.checked=!ch.checked; p.skrytCenyVeZprave=ch.checked; return; }
      if(typeof prepocitejSkrytCeny==='function') prepocitejSkrytCeny();
      toast(ch.checked?'Prices will not be shown in the report for this provider.':'Prices will be shown in the report.');
    };
  });
  document.querySelectorAll('.pp-skoleni').forEach(function(a){
    a.onclick=function(e){ e.preventDefault(); FILTR={firma:'',stav:'',text:'',druh:'skoleni',poskytovatelId:a.dataset.id,poTerminu:false}; renderSeznam(); prepni('seznam'); };
  });
  document.querySelectorAll('.pp-pristroje').forEach(function(a){
    a.onclick=function(e){ e.preventDefault(); renderPristroje({poskytovatel:a.dataset.id}); prepni('pristroje'); };
  });
  document.querySelectorAll('.pp-smazat').forEach(function(b){
    b.onclick=async function(){
      const r=b.closest('.posk'),p=poskytovatelRadku(r);
      if(!p) return;
      const n=(S.pocetPristroju||{})[p.id]||0;
      if(n){ toast('The provider has '+n+' '+sklonuj(n,'device','devices','devices')+' in the registry — move or retire '+(n===1?'it':'them')+' first.',{chyba:true}); return; }
      const zak=S.objednavky.filter(function(o){return o.poskytovatelId===p.id;}).length;
      const odeber=function(){ S.poskytovatele=S.poskytovatele.filter(function(x){return x!==p;}); };
      if(p._novy){ odeber(); vypisPoskytovatele($('#p-hledat').value); return; }
      if(!confirm('Really delete the provider “'+(p.nazev||'unnamed')+'”?'+(zak?' It has '+zak+' '+sklonuj(zak,'job','jobs','jobs')+' — '+(zak===1?'it will stay but lose its':'they will stay but lose their')+' link to the registry.':''))) return;
      odeber();
      oznacSmazaniPoskytovatele(p.id);
      try{ await uloz(); }catch(e){ return; }
      vypisPoskytovatele($('#p-hledat').value); toast('Provider deleted.');
    };
  });
}

/* ---------- linking an order to a provider in the registry (since 4.0) ----------
   An order used to be tied to a provider by name only. Now it carries the provider's id
   (poskytovatelId) — devices are registered and km calculated by it.
   A field with suggestions: type a name or city, pick from the “Name — City” options. */
function popisPoskytovatele(p){ return (p.nazev||'')+(p.mesto?' — '+p.mesto:''); }
/* The provider suggestion lists exist once in index.html and are filled by obnovDatalisty() (00-spolecne.js).
   These two functions remain for older calls and return nothing, so that ids are not repeated. */
function datalistPoskytovateluHtml(){ return ''; }
function poskytovatelPodleId(id){ return id ? (S.poskytovatele.find(function(p){return p.id===id;})||null) : null; }
function najdiPoskytovatelePodlePopisu(text){
  const q=bez(text); if(!q) return null;
  return S.poskytovatele.find(function(p){return bez(popisPoskytovatele(p))===q;})
      || S.poskytovatele.find(function(p){return bez(p.nazev)===q;})
      || najdiPoskytovatele(text);
}
let VAZBA_POC=0;
function vazbaPoskytovateleHtml(predpona){
  const id=(predpona||('vazba'+(++VAZBA_POC)));
  return '<div class="field vazba-posk"><label for="'+esc(id)+'">Provider in the registry</label>'
    +'<input type="text" class="vz-posk" id="'+esc(id)+'" list="posk-seznam" placeholder="start typing a name or city" autocomplete="off">'
    +'<div class="hint vz-stav" aria-live="polite"></div>'
    +'<button class="btn quiet sm vz-novy" type="button" style="margin-top:6px">Create new from order details</button></div>';
}
/* kontejner = the .vazba-posk element; volby: {id, nazev(), mesto(), poZmene(id)}
   Returns {id(), auto()} — auto() looks the provider up by name again until the user
   has chosen by hand. */
function napojVazbu(kontejner,volby){
  const inp=kontejner.querySelector('.vz-posk'), stav=kontejner.querySelector('.vz-stav'), novy=kontejner.querySelector('.vz-novy');
  let id='', rucne=false;
  function ukaz(){
    const p=poskytovatelPodleId(id);
    stav.innerHTML = p ? '✓ linked: <b>'+esc(p.nazev)+'</b>'+(p.mesto?' ('+esc(p.mesto)+')':'')+(p.skrytCenyVeZprave?' · no prices in the report':'')
                       : '<span style="color:var(--amber)">not linked to the registry</span> — devices will not be registered until you choose or create a provider';
    novy.style.display = p ? 'none' : '';
    if(volby.poZmene) volby.poZmene(id);
  }
  function nastav(p){ id=p?p.id:''; inp.value=p?popisPoskytovatele(p):inp.value; ukaz(); }
  function auto(){ if(rucne) return; const p=poskytovatelPodleId(volby.id)||najdiPoskytovatele(volby.nazev()); if(p){ nastav(p); } else { id=''; ukaz(); } }
  inp.addEventListener('input',function(){
    rucne=true;
    const p=najdiPoskytovatelePodlePopisu(inp.value);
    id=p?p.id:''; ukaz();
  });
  inp.addEventListener('change',function(){ const p=poskytovatelPodleId(id); if(p) inp.value=popisPoskytovatele(p); });
  novy.onclick=async function(){
    const nazev=(volby.nazev()||'').trim(), mesto=(volby.mesto()||'').trim();
    if(!nazev){ toast('Enter the customer name first.'); return; }
    let p={id:uid(),nazev:nazev,mesto:mesto,oblast:'',kmPraha:0,rucne:false,skrytCenyVeZprave:false};
    doplnKm(p); S.poskytovatele.push(p); oznacPoskytovatele(p);
    try{ await uloz(); }catch(e){ return; }
    /* a colleague may have created the same hospital in the meantime — the server does not create it twice */
    if(!poskytovatelPodleId(p.id)){
      const jiny=S.poskytovatele.find(function(x){return bez(x.nazev)===bez(nazev)&&bez(x.mesto)===bez(mesto);});
      if(jiny){ p=jiny; }
    }
    obnovDatalisty();
    rucne=true; nastav(p); toast('Provider “'+nazev+'” created.');
  };
  volby.id ? nastav(poskytovatelPodleId(volby.id)) : auto();
  if(!id && !volby.id) auto();
  return { id:function(){return id;}, auto:auto, nastav:function(pid){ rucne=true; nastav(poskytovatelPodleId(pid)); } };
}

/* --- CSV import --- */
function rozdelCsv(text){
  const oddel=(text.split('\n')[0].split(';').length>text.split('\n')[0].split(',').length)?';':',';
  const radky=[];let pole=[],bunka='',uvoz=false;
  for(let i=0;i<text.length;i++){
    const z=text[i];
    if(uvoz){ if(z==='"'&&text[i+1]==='"'){bunka+='"';i++;} else if(z==='"'){uvoz=false;} else bunka+=z; }
    else if(z==='"') uvoz=true;
    else if(z===oddel){pole.push(bunka);bunka='';}
    else if(z==='\n'){pole.push(bunka);radky.push(pole);pole=[];bunka='';}
    else if(z!=='\r') bunka+=z;
  }
  if(bunka||pole.length){pole.push(bunka);radky.push(pole);}
  return radky;
}
/* The register is a Czech file, so besides English column names (name, city, type) the header
   detection keeps the Czech ones (compared without diacritics, see bez()); the same goes for
   the words that mark an inpatient facility. */
function nactiCsv(file){
  const r=new FileReader();
  r.onload=async function(){
    const radky=rozdelCsv(String(r.result));
    if(radky.length<2){toast('The file is empty.');return;}
    const hlav=radky[0].map(bez);
    const iNazev=hlav.findIndex(function(h){return /zarizeninazev|nazevzarizeni|nazev zarizeni|obchodnijmeno|nazevposkytovatele|nazev|name|facility|provider/.test(h);});
    const iMesto=hlav.findIndex(function(h){return /^obec$|mesto|obeczarizeni|obec |city|town/.test(h);});
    const iDruh=hlav.findIndex(function(h){return /druh|typ|forma|kind|category/.test(h);});
    if(iNazev<0||iMesto<0){toast('I cannot find the name and city columns in the CSV.',{chyba:true});return;}
    let pridano=0;
    radky.slice(1).forEach(function(r2){
      const nazev=(r2[iNazev]||'').trim(), mesto=(r2[iMesto]||'').trim();
      if(!nazev||!mesto) return;
      const druh=iDruh>-1?(r2[iDruh]||''):'';
      const luzkove=/nemocnic|luzk|lecebn|hospic|ozdravovn|ustav|hospital|inpatient|sanatori/.test(bez(druh+' '+nazev));
      if(!luzkove) return;
      if(S.poskytovatele.some(function(p){return bez(p.nazev)===bez(nazev)&&bez(p.mesto)===bez(mesto);})) return;
      const p={id:uid(),nazev:nazev,mesto:mesto,oblast:'',kmPraha:0,rucne:false};
      doplnKm(p);S.poskytovatele.push(p);oznacPoskytovatele(p);pridano++;
    });
    try{ await uloz(); }catch(e){ return; }
    renderPoskytovatele();
    toast('Loaded '+pridano+' '+sklonuj(pridano,'facility','facilities','facilities')+', km calculated.');
  };
  r.readAsText(file,'utf-8');
}

function seznamPoskytovateluHtml(){ return ''; }
