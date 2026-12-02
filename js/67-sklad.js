/* 67-sklad.js — spare parts stock (since 4.1)
   Part of the Service records application. All files in the js/ folder
   share one global scope and load in the order of the number in their name.

   The “Spare parts” view is visible to the Manager and Office. Stock is uploaded from Excel
   or CSV: after a file is chosen the server returns the header and the first 5 rows,
   the user uses the dropdowns to say which column is what (code, name, serial
   number, price, quantity), and only then is the import performed. The mapping is
   remembered by the server for next time. Manual management (adding, editing, returning
   a used part to stock) is for the Manager only. */

let FILTR_SKLAD={text:'',stav:''};
const NAZVY_STAVU_DILU={skladem:'in stock',pouzit:'used',chybi:'missing'};
const POLE_MAPOVANI=[['nazev','Part name *'],['kod','Code / stock number'],['sn','Serial no.'],['cena','Price excl. VAT'],['mnozstvi','Quantity']];

function renderSklad(){
  if(jeTechnik()){ $('#v-sklad').innerHTML='<h2>Stock</h2><div class="empty">Stock is managed by the office.</div>'; return; }
  $('#v-sklad').innerHTML=
   '<h2>Spare parts stock</h2>'
  +'<p class="sub">Parts that a technician picks on a job. A part with a serial number is a single piece and is no longer offered once used; for parts without a serial number, pieces are deducted. Stock is uploaded from Excel roughly once a month — the import reconciles the state.</p>'
  +'<div class="card"><div class="btns" style="margin-top:0">'
    +'<button class="btn" id="sk-nahrat" type="button">Upload stock from Excel</button>'
    +'<input type="file" id="sk-soubor" accept=".xlsx,.xls,.csv" class="hidden">'
    +(jeSpravce()?'<button class="btn quiet" id="sk-pridat" type="button">+ Add part manually</button>':'')
  +'</div><div id="sk-import"></div><div id="sk-novy"></div></div>'
  +'<div class="row" style="align-items:flex-end;margin-bottom:6px">'
    +'<div class="field" style="flex:2 1 260px"><label for="sk-hledat">Search</label><input type="text" id="sk-hledat" placeholder="name, code, serial no.…" value="'+esc(FILTR_SKLAD.text)+'"></div>'
    +'<div class="field" style="flex:0 1 180px"><label for="sk-stav">Status</label><select id="sk-stav"><option value="">all</option>'
      +Object.keys(NAZVY_STAVU_DILU).map(function(k){return '<option value="'+k+'"'+(FILTR_SKLAD.stav===k?' selected':'')+'>'+NAZVY_STAVU_DILU[k]+'</option>';}).join('')+'</select></div>'
  +'</div>'
  +'<div class="sub" id="sk-pocet" style="margin-bottom:10px"></div>'
  +'<div class="card" style="padding-top:6px"><div id="sk-tabulka" style="overflow-x:auto"><div class="hint">Loading…</div></div></div>';

  let casovac=null;
  $('#sk-hledat').oninput=function(){ FILTR_SKLAD.text=this.value; clearTimeout(casovac); casovac=setTimeout(vypisSklad,250); };
  $('#sk-stav').onchange=function(){ FILTR_SKLAD.stav=this.value; vypisSklad(); };
  $('#sk-nahrat').onclick=function(){ $('#sk-soubor').click(); };
  $('#sk-soubor').onchange=function(e){ const f=e.target.files[0]; if(f) nahledImportu(f); e.target.value=''; };
  const pridat=$('#sk-pridat'); if(pridat) pridat.onclick=formularNovehoDilu;
  vypisSklad();
}

function souborBase64(file){
  return new Promise(function(res,rej){
    const r=new FileReader();
    r.onload=function(){ res(String(r.result).split(',')[1]||''); };
    r.onerror=function(){ rej(new Error('Could not read the file.')); };
    r.readAsDataURL(file);
  });
}

/* Step 1: preview and column mapping; step 2: import. */
async function nahledImportu(file){
  const box=$('#sk-import');
  box.innerHTML='<div class="hint">Reading file '+esc(file.name)+'…</div>';
  let obsah, n;
  try{
    obsah=await souborBase64(file);
    n=await api('/api/sklad/nahled',{method:'POST',body:JSON.stringify({nazev:file.name,obsahBase64:obsah})});
  }catch(e){ box.innerHTML='<div class="hint" style="color:var(--red)">'+esc(e.message)+'</div>'; return; }
  const volby=function(vybrany){
    return '<option value="-1">— none —</option>'+n.hlavicka.map(function(h,i){return '<option value="'+i+'"'+(vybrany===i?' selected':'')+'>'+esc(h)+'</option>';}).join('');
  };
  box.innerHTML='<div style="border-top:1px solid var(--line);margin-top:12px;padding-top:12px">'
    +'<h3 style="margin-top:0">File '+esc(file.name)+' — '+n.pocet+' '+sklonuj(n.pocet,'row','rows','rows')+'</h3>'
    +'<div class="hint" style="margin-top:0">Say which column is what. '+(n.zMinula?'Pre-filled from the previous import.':'Pre-filled by guessing from the column names — please check.')+'</div>'
    +'<div class="row">'+POLE_MAPOVANI.map(function(p){return '<div class="field"><label>'+p[1]+'</label><select class="sk-map" data-pole="'+p[0]+'">'+volby(n.mapovani[p[0]])+'</select></div>';}).join('')+'</div>'
    +'<div style="overflow-x:auto"><table><tr>'+n.hlavicka.map(function(h){return '<th>'+esc(h)+'</th>';}).join('')+'</tr>'
      +n.ukazka.map(function(r){return '<tr>'+n.hlavicka.map(function(h,i){return '<td>'+esc(r[i]||'')+'</td>';}).join('')+'</tr>';}).join('')+'</table></div>'
    +'<div class="hint">Rules: a part with a serial number is identified by it (used parts are left unchanged, parts in stock that are missing from the file are marked as missing). For a part without a serial number the quantity in the file is authoritative; a part not in the file gets quantity 0.</div>'
    +'<div class="btns"><button class="btn" id="sk-provest" type="button">Run import</button><button class="btn quiet" id="sk-zrusit" type="button">Cancel</button></div>'
    +'<div id="sk-vysledek"></div></div>';
  $('#sk-zrusit').onclick=function(){ box.innerHTML=''; };
  $('#sk-provest').onclick=async function(){
    const mapovani={};
    box.querySelectorAll('.sk-map').forEach(function(s){ mapovani[s.dataset.pole]=parseInt(s.value); });
    if(mapovani.nazev<0){ toast('Choose the column with the part name.'); return; }
    const tl=this; tl.disabled=true; tl.textContent='Importing…';
    try{
      const v=await api('/api/sklad/import',{method:'POST',body:JSON.stringify({nazev:file.name,obsahBase64:obsah,mapovani:mapovani})});
      $('#sk-vysledek').innerHTML='<div style="background:var(--green-soft);color:var(--green);padding:8px 12px;border-radius:6px;margin-top:10px">'
        +'Done: added '+v.pridano+', updated '+v.aktualizovano+', marked as missing '+v.chybi+', used parts skipped '+v.preskocenoPouzitych+'.'
        +(v.bezNazvu?' Rows without a name (given the code or serial no.): '+v.bezNazvu+'.':'')+'</div>';
      toast('Stock imported.'); vypisSklad();
    }catch(e){ $('#sk-vysledek').innerHTML='<div class="hint" style="color:var(--red)">Import failed: '+esc(e.message)+'</div>'; }
    tl.disabled=false; tl.textContent='Run import';
  };
}

async function vypisSklad(){
  const box=$('#sk-tabulka'); if(!box) return;
  let d;
  try{ d=await api('/api/sklad?q='+encodeURIComponent(FILTR_SKLAD.text)+'&stav='+encodeURIComponent(FILTR_SKLAD.stav)); }
  catch(e){ box.innerHTML='<div class="hint" style="color:var(--red)">'+esc(e.message)+'</div>'; return; }
  const dily=d.dily||[];
  $('#sk-pocet').textContent = d.celkem ? (d.celkem+' '+sklonuj(d.celkem,'part','parts','parts')+(d.celkem>dily.length?' (showing the first '+dily.length+' — narrow your search)':'')) : 'Stock is empty or nothing matches.';
  const spravce=jeSpravce();
  box.innerHTML = dily.length
    ? '<table style="min-width:860px"><tr><th>Part</th><th>Code</th><th>Serial no.</th><th class="num">Price excl. VAT</th><th class="num">Quantity</th><th>Status</th><th>Used in</th>'+(spravce?'<th></th>':'')+'</tr>'
      +dily.map(function(x,i){
        return '<tr class="sk-radek" data-i="'+i+'"'+(x.stav==='chybi'?' style="opacity:.6"':'')+'>'
          +'<td>'+esc(x.nazev)+'</td><td class="num">'+esc(x.kod||'')+'</td><td class="num">'+esc(x.sn||'—')+'</td>'
          +'<td class="num">'+kc(x.cena)+'</td><td class="num">'+(x.sn?(x.stav==='skladem'?'1':'0'):x.mnozstvi)+'</td>'
          +'<td><span class="tag '+(x.stav==='skladem'?'dokoncena':x.stav==='pouzit'?'prirazena':'nova')+'">'+NAZVY_STAVU_DILU[x.stav]+'</span></td>'
          +'<td>'+(x.pouzitObjednavka?'<a href="#" class="sk-zakazka" data-id="'+esc(x.pouzitObjednavka)+'">'+esc(x.pouzitCislo||'job')+'</a>'
            +(x.pouzitPristroj?'<div class="hint" style="margin:0"><a href="#" class="sk-pristroj" data-id="'+esc(x.pouzitPristroj)+'">'+esc(x.pouzitPristrojText||'device')+'</a></div>':'')
            +(x.pouzitKdy?'<div class="hint" style="margin:0">'+esc(kdyText(x.pouzitKdy))+'</div>':''):'—')+'</td>'
          +(spravce?'<td class="r"><button class="btn quiet sm sk-upravit" type="button">Edit</button>'+(x.stav==='pouzit'?' <button class="btn quiet sm sk-vratit" type="button">Return to stock</button>':'')+'</td>':'')
          +'</tr>';
      }).join('')+'</table>'
    : '<div class="empty">'+(FILTR_SKLAD.text||FILTR_SKLAD.stav?'Nothing found.':'Stock is empty — upload an Excel file.')+'</div>';
  box.querySelectorAll('.sk-zakazka').forEach(function(a){ a.onclick=function(e){ e.preventDefault(); if(S.objednavky.some(function(o){return o.id===a.dataset.id;})) otevri(a.dataset.id); else toast('The job is not in your list (another company or deleted).'); }; });
  box.querySelectorAll('.sk-pristroj').forEach(function(a){ a.onclick=function(e){ e.preventDefault(); otevriPristroj(a.dataset.id,{text:'stock',akce:function(){ renderSklad(); prepni('sklad'); }}); }; });
  box.querySelectorAll('.sk-upravit').forEach(function(b){ b.onclick=function(){ formularDilu(dily[+b.closest('.sk-radek').dataset.i]); }; });
  box.querySelectorAll('.sk-vratit').forEach(function(b){
    b.onclick=async function(){
      const x=dily[+b.closest('.sk-radek').dataset.i];
      if(!confirm('Return the part “'+x.nazev+'” to stock? Job '+(x.pouzitCislo||'')+' will still list it — the discrepancy will remain visible in the activity log.')) return;
      try{ await api('/api/sklad/'+encodeURIComponent(x.id)+'/vratit',{method:'POST'}); toast('The part is back in stock.'); vypisSklad(); }
      catch(e){ toast(e.message); }
    };
  });
}

function formularDilu(x){
  const novy=!x; x=x||{kod:'',nazev:'',sn:'',cena:0,mnozstvi:1};
  /* The quantity the edit is based on — the server uses it to detect that it has
     changed in the meantime (a job deducted pieces, an import ran) and the edit
     would silently overwrite it. */
  const puvodniMnozstvi=x.mnozstvi;
  $('#sk-novy').innerHTML='<div class="card" style="border-color:var(--accent)"><h3 style="margin-top:0">'+(novy?'New part':'Edit part')+'</h3>'
    +'<div class="row">'
      +'<div class="field"><label>Name *</label><input type="text" id="sd-nazev" value="'+esc(x.nazev)+'"></div>'
      +'<div class="field"><label>Code</label><input type="text" id="sd-kod" value="'+esc(x.kod)+'"></div>'
      +'<div class="field"><label>Serial no.</label><input type="text" id="sd-sn" value="'+esc(x.sn)+'"></div>'
    +'</div><div class="row">'
      +'<div class="field"><label>Price excl. VAT</label><input type="number" step="any" id="sd-cena" value="'+esc(x.cena)+'"></div>'
      +'<div class="field"><label>Quantity (parts without a serial no. only)</label><input type="number" step="1" id="sd-mnozstvi" value="'+esc(x.mnozstvi)+'"></div>'
    +'</div>'
    +'<div id="sd-chyba" role="alert"></div>'
    +'<div class="btns"><button class="btn" id="sd-ulozit" type="button">'+(novy?'Add to stock':'Save')+'</button><button class="btn quiet" id="sd-zavrit" type="button">Close</button></div></div>';
  $('#sd-zavrit').onclick=function(){ $('#sk-novy').innerHTML=''; };
  $('#sd-ulozit').onclick=async function(){
    const t={nazev:$('#sd-nazev').value.trim(),kod:$('#sd-kod').value.trim(),sn:$('#sd-sn').value.trim(),
             cena:parseFloat($('#sd-cena').value)||0,mnozstvi:parseFloat($('#sd-mnozstvi').value)||0};
    if(!t.nazev){ toast('Enter the part name.'); return; }
    if(!novy) t.puvodniMnozstvi=puvodniMnozstvi;
    try{
      await api(novy?'/api/sklad':'/api/sklad/'+encodeURIComponent(x.id),{method:novy?'POST':'PUT',body:JSON.stringify(t)});
      toast(novy?'Part added to stock.':'Part saved.'); $('#sk-novy').innerHTML=''; vypisSklad();
    }catch(e){
      if(e.stav===409){
        /* concurrent change: the edit was not saved so it would not overwrite another change — offer to reload the current state */
        $('#sd-chyba').innerHTML='<div class="hint" style="color:var(--red);margin:10px 0 0">'
          +esc(e.message||'The part has changed in the meantime.')+' Your edit was not saved.</div>'
          +'<div class="btns" style="margin-top:6px"><button class="btn sm" id="sd-znovu" type="button">Reload stock</button></div>';
        $('#sd-znovu').onclick=function(){ $('#sk-novy').innerHTML=''; vypisSklad(); toast('Stock reloaded — repeat your edit.'); };
      } else toast(e.message);
    }
  };
}
function formularNovehoDilu(){ formularDilu(null); }
