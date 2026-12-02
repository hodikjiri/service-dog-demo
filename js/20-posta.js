/* 20-posta.js — loading orders from e-mail, candidates, source documents, in-browser parser
   Part of the Service records application. All files in the js/ folder
   share one global scope and are loaded in the order of the number in their name. */

/* ================= loading orders from e-mail ================= */
let KANDIDATI=[];

function renderMail(){
  $('#v-mail').innerHTML=
   '<h2>Inbox</h2>'
  +'<p class="sub">The system picks out the customer, devices, serial numbers and requested date from the order by itself — from an attached PDF as well as from the e-mail text. You only check and confirm.</p>'
  +'<div class="card"><h3 style="margin-top:0">1) Add e-mails</h3>'
    +'<div id="drop" style="border:2px dashed var(--line);border-radius:8px;padding:26px;text-align:center;color:var(--ink-soft)">'
      +'Drag an order here as a <b>PDF</b>, <b>Word</b>, <b>Excel</b>, <b>CSV</b> or text file — or a saved e-mail (<b>.eml</b>, <b>.msg</b>) or <b>ZIP</b><br>'
      +'<button class="btn quiet sm" id="soubor-btn" style="margin-top:10px">Choose files</button>'
      +'<input type="file" id="soubor" multiple accept=".pdf,.docx,.xlsx,.xlsm,.csv,.txt,.rtf,.htm,.html,.eml,.msg,.zip,.json" class="hidden"></div>'
    +'<div class="field" style="margin-top:16px"><label for="vloz-text">…or paste the e-mail text here (Ctrl+V)</label>'
      +'<textarea id="vloz-text" style="min-height:150px" placeholder="Hello, we would like to order a safety inspection of our devices…"></textarea></div>'
    +'<div class="btns"><button class="btn" id="zpracuj">Process</button></div>'
  +'</div>'
  +'<div id="posta-panel"></div>'
  +'<div id="stav-nacitani"></div>'
  +'<div id="kandidati"></div>';

  vykresliPostu();
  /* candidates processed earlier (and perhaps partly edited) show up again on returning to the Inbox */
  if(KANDIDATI.length) renderKandidati();

  $('#soubor-btn').onclick=function(){$('#soubor').click();};
  $('#soubor').onchange=function(e){zpracujSoubory(e.target.files);};
  $('#zpracuj').onclick=async function(){
    const t=$('#vloz-text').value.trim();
    if(!t){toast('Paste some text or add a file.');return;}
    const b=this; b.disabled=true; b.textContent='Processing…';
    try{
      /* We send the text to the server — it picks out the details just as it does for attachments
         and also stores it so it can be viewed from the order. */
      const o=await api('/api/nacist-soubor',{method:'POST',body:JSON.stringify({text:t})});
      KANDIDATI=[naKandidata(o)];
    }catch(e){
      toast(textChyby('Could not process the text',e),{chyba:true});
      KANDIDATI=[naKandidata(parsujObjednavku(t,{predmetMailu:''}))];
    }finally{ b.disabled=false; b.textContent='Process'; }
    renderKandidati();
  };
  const drop=$('#drop');
  ['dragenter','dragover'].forEach(function(ev){drop.addEventListener(ev,function(e){e.preventDefault();drop.style.borderColor='var(--accent)';});});
  ['dragleave','drop'].forEach(function(ev){drop.addEventListener(ev,function(e){e.preventDefault();drop.style.borderColor='var(--line)';});});
  drop.addEventListener('drop',function(e){e.stopPropagation();zpracujSoubory(Array.prototype.slice.call(e.dataTransfer.files||[]));});
}
async function zpracujSoubory(files){
  const soubory=Array.from(files||[]);
  if(!soubory.length) return;
  KANDIDATI=[];
  const stavy=soubory.map(function(f){return {nazev:f.name,stav:'ceka',popis:'waiting'};});
  vypisStav(stavy);

  for(let i=0;i<soubory.length;i++){
    const f=soubory[i];
    if(f.size>30*1024*1024){      // larger than 30 MB (MAX_SOUBOR_MB) is not sent at all
      /* a file that is too large is not sent at all */
      stavy[i].stav='chyba';
      stavy[i].popis='too large ('+Math.round(f.size/1048576)+' MB, maximum '+MAX_SOUBOR_MB+' MB) — not sent';
      toast('File “'+f.name+'” is too large ('+Math.round(f.size/1048576)+' MB, maximum '+MAX_SOUBOR_MB+' MB) — not sent.',{chyba:true});
      vypisStav(stavy); continue;
    }
    stavy[i].popis='sending to server…'; vypisStav(stavy);
    try{
      // everything except JSON is sent as a file — the server recognises the format itself
      let telo;
      if(/\.json$/i.test(f.name)){
        telo={nazev:f.name, text:await f.text()};
      }else{
        const bin=new Uint8Array(await f.arrayBuffer());
        let s=''; const krok=8192;
        for(let j=0;j<bin.length;j+=krok) s+=String.fromCharCode.apply(null,bin.subarray(j,j+krok));
        telo={nazev:f.name, obsahBase64:btoa(s)};
      }
      const o=await api('/api/nacist-soubor',{method:'POST',body:JSON.stringify(telo)});
      KANDIDATI.push(naKandidata(o));
      if(o.upozorneni){ stavy[i].stav='chyba'; stavy[i].popis='warning — see below'; }
      else { stavy[i].stav='hotovo'; stavy[i].popis='loaded — '+o.pristroje.length+' '+sklonuj(o.pristroje.length,'device','devices','devices'); }
    }catch(e){
      stavy[i].stav='chyba'; stavy[i].popis=String(e.message||e).slice(0,120);
    }
    vypisStav(stavy);
  }
  renderKandidati();
}

/* The server returns the details in a simple shape — here they are turned into
   a card the application can work with. */
function naKandidata(o){
  const k=parsujObjednavku('',{});
  k.dodavatel=FIRMA;
  k.objednatel=o.objednatel||'';
  k.mesto=o.mesto||'';
  k.adresa=o.adresa||'';
  k.osoba=o.osoba||'';
  k.email=o.email||'';
  k.telefon=o.telefon||'';
  k.predmet=(o.predmet&&o.predmet.length)?o.predmet:k.predmet;
  k.pristroje=o.pristroje||[];
  k.termin=o.termin||'';
  k.terminPopis=o.terminPopis||'';
  k.cisloObjednatele=o.cisloObjednatele||'';
  k.poznamka=o.poznamka||'';
  k.zdroj=o.zdroj||'email';
  k.druh=o.druh==='skoleni'?'skoleni':'servis';
  k.chybi=(o.chybi||[]).slice();
  if(!k.dodavatel && k.chybi.indexOf('supplier')<0) k.chybi.push('supplier');
  k.upozorneni=o.upozorneni||'';
  k.serverId=o.serverId||'';
  k.podklad=o.podklad||'';        // original file / text stored on the server
  if(k.objednatel){
    const p=najdiPoskytovatele(k.objednatel);
    if(p){ k.poskytovatelId=p.id; if(!k.mesto) k.mesto=p.mesto; }
  }
  return k;
}

/* ---- progress reporting ---- */
function stavNacitani(html){
  const el=document.getElementById('stav-nacitani');
  if(el) el.innerHTML=html||'';
}
function stavRadek(s){
  const barva = s.stav==='chyba' ? 'var(--red)' : (s.stav==='hotovo' ? 'var(--green)' : 'var(--ink-soft)');
  return '<div style="display:flex;gap:12px;padding:5px 0;border-bottom:1px solid var(--line);font-size:13px">'
    +'<div style="flex:1;word-break:break-all">'+esc(s.nazev)+'</div>'
    +'<div style="flex:0 0 auto;color:'+barva+'">'+esc(s.popis)+'</div></div>';
}
function vypisStav(stavy){
  stavNacitani('<div class="card"><h3 style="margin-top:0">Loading files</h3>'
    +stavy.map(stavRadek).join('')+'</div>');
}

/* ---- a file can be dropped anywhere in the window ---- */
function pripojGlobalniDrop(){
  function jsouSoubory(e){
    const t=e.dataTransfer && e.dataTransfer.types;
    return t && Array.prototype.indexOf.call(t,'Files')>-1;
  }
  ['dragenter','dragover'].forEach(function(ev){
    document.addEventListener(ev,function(e){
      if(!jsouSoubory(e)) return;
      e.preventDefault();
      if(document.getElementById('aplikace').style.display!=='none')
        document.body.classList.add('drag-aktivni');
    });
  });
  ['dragleave','dragend'].forEach(function(ev){
    document.addEventListener(ev,function(e){
      if(!e.relatedTarget) document.body.classList.remove('drag-aktivni');
    });
  });
  document.addEventListener('drop',function(e){
    if(!jsouSoubory(e)) return;
    e.preventDefault();
    document.body.classList.remove('drag-aktivni');
    if(document.getElementById('aplikace').style.display==='none') return;
    if(jeTechnik()) return;
    const soubory=Array.prototype.slice.call(e.dataTransfer.files||[]);
    if(!soubory.length) return;
    const v=document.getElementById('v-mail');
    if(!v || v.classList.contains('hidden')){ renderMail(); prepni('mail'); }
    setTimeout(function(){ zpracujSoubory(soubory); },0);
  });
}
/* ================= orders downloaded by the server from the mailbox ================= */
/* Company selected in the downloaded-mail panel. It is kept between redraws,
   so the filter does not vanish after discarding a candidate or checking the mailbox. */
let FILTR_POSTA='';
const FIRMA_NEZNAME='__nezname';

/* The company the order is addressed to. The parser recognises it from the text;
   if not, it stays empty and the candidate is shown to everyone. */
function firmaKandidata(k){ return (k && k.data && k.data.dodavatel) || ''; }
/* the demo has a single company — no company badge or colour is shown */
function tridaFirmy(f){ return ''; }
function znackaFirmy(f){ return ''; }

function vykresliPostu(){
  const el=document.getElementById('posta-panel');
  if(!el) return;
  const n=KANDIDATI_SERVER.length;
  const p=POSTA_STAV&&POSTA_STAV.posledni;
  let stav='';
  if(!POSTA_STAV||!POSTA_STAV.zapnuto) stav='Automatic mail download is switched off.';
  else if(!p) stav='The server has not checked the mailbox yet.';
  else if(p.ok) stav='Last checked '+kdyText(p.kdy)+'.';
  else stav='The last check failed: '+(p.chyba||'');

  /* Which companies actually appear among the waiting orders —
     the drop-down offers only those, plus unrecognised ones. When everything is from one
     company, the filter has nothing to sort and is not shown at all. */
  const firmy=[];
  KANDIDATI_SERVER.forEach(function(k){
    const f=firmaKandidata(k);
    if(firmy.indexOf(f)<0) firmy.push(f);
  });
  firmy.sort();
  const ukazFiltr = firmy.length>1;
  if(!ukazFiltr) FILTR_POSTA='';
  const pocetFirmy=function(f){
    return KANDIDATI_SERVER.filter(function(k){return firmaKandidata(k)===f;}).length;
  };
  const vybrane = KANDIDATI_SERVER.filter(function(k){
    if(!FILTR_POSTA) return true;
    if(FILTR_POSTA===FIRMA_NEZNAME) return !firmaKandidata(k);
    return firmaKandidata(k)===FILTR_POSTA;
  });

  el.innerHTML='<div class="card">'
    +'<div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap">'
    +'<div style="flex:1;min-width:220px"><b>Orders downloaded from e-mail</b>'
    +'<div class="sub" style="margin:2px 0 0">'+esc(stav)+'</div></div>'
    +(ukazFiltr
      ? '<div class="field" style="flex:0 1 210px;margin-bottom:0"><label for="posta-firma">Company</label>'
        +'<select id="posta-firma">'
        +'<option value="">all companies ('+n+')</option>'
        +firmy.map(function(f){
            const hodnota = f || FIRMA_NEZNAME;
            return '<option value="'+esc(hodnota)+'"'+(FILTR_POSTA===hodnota?' selected':'')+'>'
              +esc(f||'company not identified')+' ('+pocetFirmy(f)+')</option>';
          }).join('')
        +'</select></div>'
      : '')
    +'<button class="btn sm" id="posta-ted">Check mailbox now</button>'
    +'<button class="btn sm ghost" id="posta-znovu" title="Also re-checks messages from the last 30 days that the server skipped earlier as “does not look like an order”. Orders it has already found are not created twice.">Re-check skipped too</button>'
    +'</div>'
    +(n
      ? (vybrane.length
          ? '<div style="margin-top:14px">'+vybrane.map(radekPosty).join('')+'</div>'
          : '<div class="sub" style="margin-top:12px">No orders are waiting for this company.</div>')
      : '<div class="sub" style="margin-top:12px">No new orders are waiting.</div>')
    +'</div>';

  const roletka=document.getElementById('posta-firma');
  if(roletka) roletka.onchange=function(){ FILTR_POSTA=this.value; vykresliPostu(); };

  /* Both buttons do the same thing; the second also goes through messages the server
     has already seen and found nothing in (after the order reading was improved). */
  function kontrolaSchranky(b, znovu){
    const puvodni=b.textContent; b.disabled=true; b.textContent='Checking…';
    return (async function(){
      try{
        const v=await api('/api/posta/stahnout',{method:'POST',body:JSON.stringify({znovu:!!znovu})});
        if(v.ok) toast('Checked '+v.prohlednuto+' '+sklonuj(v.prohlednuto,'message','messages','messages')+(znovu?' ('+(v.znovuProhlednuto||0)+' previously skipped re-checked)':'')+', new orders: '+v.novych+'.');
        else toast('Could not check the mailbox: '+(v.popis||''),{chyba:true});
        const d=await api('/api/stav');
        KANDIDATI_SERVER=d.kandidati||[]; POSTA_STAV=d.posta||null;
        vykresliPostu(); ukazPocetKandidatu();
      }catch(e){ toast(textChyby('Mailbox check failed',e),{chyba:true}); }
      finally{ b.disabled=false; b.textContent=puvodni; }
    })();
  }
  document.getElementById('posta-ted').onclick=function(){ kontrolaSchranky(this,false); };
  document.getElementById('posta-znovu').onclick=function(){ kontrolaSchranky(this,true); };
  Array.prototype.forEach.call(el.querySelectorAll('[data-kand]'),function(b){
    b.onclick=function(){ otevriKandidata(b.dataset.kand); };
  });
  Array.prototype.forEach.call(el.querySelectorAll('[data-zahod]'),function(b){
    b.onclick=async function(){
      const k=KANDIDATI_SERVER.find(function(x){return x.id===b.dataset.zahod;});
      if(!confirm('Discard the order “'+((k&&k.data&&k.data.objednatel)||(k&&k.predmet)||'untitled')+'” from the inbox? It will disappear from the application; the e-mail stays in the mailbox.')) return;
      try{ await api('/api/kandidati/'+b.dataset.zahod+'/vyridit',{method:'POST',body:JSON.stringify({stav:'zahozeno'})}); }
      catch(e){ toast(textChyby('Could not discard',e),{chyba:true}); return; }
      KANDIDATI_SERVER=KANDIDATI_SERVER.filter(function(k){return k.id!==b.dataset.zahod;});
      vykresliPostu(); ukazPocetKandidatu(); toast('Discarded.');
    };
  });
}

function radekPosty(k){
  const d=k.data||{};
  const popis=[d.objednatel||'unknown customer',
    (d.pristroje&&d.pristroje.length)?d.pristroje.length+' '+sklonuj(d.pristroje.length,'device','devices','devices'):'no devices',
    d.predmet&&d.predmet.length?d.predmet.join(', '):''].filter(Boolean).join(' · ');
  const firma=firmaKandidata(k);
  const dvojnici=objednavkySCislemObjednatele(d.cisloObjednatele);
  return '<div class="posta-radek '+tridaFirmy(firma)+'" style="display:flex;gap:12px;align-items:center;'
    +'padding:9px 0 9px 10px;border-top:1px solid var(--line);flex-wrap:wrap">'
    +'<div style="flex:1;min-width:200px">'
    +'<div style="font-weight:600">'+esc(d.objednatel||k.predmet||'(untitled)')+' '+znackaFirmy(firma)
      +(dvojnici.length?' <span class="tag upozorneni" title="An order with customer order no. '+esc(d.cisloObjednatele)+' has already been created: '+esc(popisDuplicit(dvojnici))+'">possible duplicate</span>':'')+'</div>'
    +'<div class="sub" style="margin:2px 0 0">'+esc(popis)+'</div>'
    +'<div class="sub" style="margin:2px 0 0;font-size:11px">'+esc(k.odesilatel||'')
      +(k.soubor?' · '+esc(k.soubor):'')+' · '+kdyText(k.prijato)+'</div>'
    +'</div>'
    +'<button class="btn sm" data-kand="'+esc(k.id)+'">Process</button>'
    +'<button class="btn sm ghost" data-zahod="'+esc(k.id)+'">Discard</button>'
    +'</div>';
}

function otevriKandidata(id){
  const k=KANDIDATI_SERVER.find(function(x){return x.id===id;});
  if(!k) return;
  const kan=naKandidata(k.data||{});
  kan.serverId=id;
  KANDIDATI=[kan];
  renderKandidati();
  const el=document.getElementById('kandidati');
  if(el) el.scrollIntoView({behavior:'smooth',block:'start'});
}

function kdyText(iso){
  if(!iso) return '';
  const d=new Date(iso), r=Math.round((Date.now()-d)/60000);
  if(r<1) return 'just now';
  if(r<60) return r+' min ago';
  if(r<1440) return Math.round(r/60)+' h ago';
  return d.toLocaleDateString('en-GB',FORMAT_DATA);
}

/* --- the order parser itself --- */
function parsujObjednavku(text,meta){
  meta=meta||{};
  const t=(text||'').replace(/\u00a0/g,' ');
  const radky=t.split(/\r?\n/);
  function hodnota(klice){
    const re=new RegExp('^\\s*[-•*]?\\s*(?:'+klice+')\\s*[:\\-–]\\s*(.+)$','i');
    for(let i=0;i<radky.length;i++){const m=radky[i].match(re);if(m&&m[1].trim())return m[1].trim();}
    return '';
  }
  const o={};
  o.objednatel=hodnota('customer|ordered by|client|buyer|customer name|organisation|organization|facility|company');
  o.osoba=hodnota('contact person|contact name|contact|requested by|requester|handled by|ordering person');
  o.mesto=hodnota('city|town|municipality');
  o.adresa=hodnota('address|street|place of performance|place of delivery|delivery address');

  /* customer according to the healthcare providers database */
  let p = o.objednatel ? najdiPoskytovatele(o.objednatel) : null;
  if(!p){
    const dole=bez(t);
    const shody=S.poskytovatele.filter(function(x){return x.nazev.length>6 && dole.indexOf(bez(x.nazev))>-1;});
    shody.sort(function(a,b){return b.nazev.length-a.nazev.length;});
    p=shody[0]||null;
  }
  if(p){o.objednatel=o.objednatel||p.nazev;o.poskytovatelId=p.id;if(!o.mesto)o.mesto=p.mesto;}
  if(!o.mesto){
    const mm=MESTA.filter(function(m){return bez(t).indexOf(bez(m.nazev))>-1;});
    mm.sort(function(a,b){return b.nazev.length-a.nazev.length;});
    if(mm[0]) o.mesto=mm[0].nazev;
  }

  o.email=(t.match(/[\w.+-]+@[\w-]+\.[\w.]{2,}/)||[])[0]||(String(meta.odesilatel||'').match(/[\w.+-]+@[\w-]+\.[\w.]{2,}/)||[])[0]||'';
  o.telefon=(t.match(/(?:\+420\s?)?\d{3}\s?\d{3}\s?\d{3}/)||[])[0]||'';
  if(!o.osoba && meta.odesilatel) o.osoba=String(meta.odesilatel).replace(/<[^>]*>/,'').replace(/"/g,'').trim();

  const vse=t+' '+(meta.predmetMailu||'');
  o.dodavatel=FIRMA;
  o.predmet=[];
  if(/validat/i.test(vse)) o.predmet.push('Validation');
  if(/safety inspection|safety check|technical inspection|\bPAT\b/i.test(vse)) o.predmet.push('Safety inspection');
  /* “Service” has not been selectable as a subject since 4.9.0 (it covers safety inspections and repairs); inspection = safety inspection */
  if(/inspection|check-?up/i.test(vse) && o.predmet.indexOf('Safety inspection')<0) o.predmet.push('Safety inspection');
  if(/repair|fault|defect|malfunction|not working|broken/i.test(vse)) o.predmet.push('Repair');
  if(o.predmet.indexOf('Validation')>=0 && o.predmet.indexOf('Safety inspection')<0) o.predmet.push('Safety inspection');

  /* requested date */
  const dt=t.match(/(?:deadline|requested|due|by|on|date)[^\n]{0,25}?(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})/i)
        || t.match(/(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})/);
  if(dt) o.termin=dt[3]+'-'+String(dt[2]).padStart(2,'0')+'-'+String(dt[1]).padStart(2,'0');
  else { const iso=t.match(/(\d{4})-(\d{2})-(\d{2})/); if(iso) o.termin=iso[0]; else o.termin=''; }

  /* devices and serial numbers */
  const snRe=/(serial\s*(?:no\.?|number)?|\bs\/n\b|\bsn\b|inventory\s*(?:no\.?|number)?|inv\.?\s?no\.?)\s*[:.]?\s*([A-Za-z0-9][A-Za-z0-9\-\/\.]{2,})/i;
  o.pristroje=[];
  radky.forEach(function(r,i){
    const m=r.match(snRe);
    if(m && !/\d/.test(m[2])) return;   // a serial number without a digit makes no sense (“incl. VAT” etc.)
    if(m){
      let nazev=r.slice(0,m.index).replace(/^[\s\-•*\d\).]+/,'')
        .replace(/^(device|equipment|instrument|type|identification(\s+of\s+device)?|name)\s*[:\-–]?\s*/i,'')
        .replace(/[,;|]\s*$/,'').trim();
      if(!nazev) for(let j=i-1;j>=0&&j>i-3;j--){
        const pr=radky[j].replace(/^[\s\-•*\d\).]+/,'').trim();
        if(pr.length>2&&!/^(customer|contact|address|deadline|requested)/i.test(pr)){nazev=pr.replace(/^(device|equipment|instrument|type)\s*[:\-–]?\s*/i,'');break;}
      }
      const jeInv=/inv/i.test(m[1]);
      o.pristroje.push({nazev:nazev||'(enter the device type)',vyrobce:'',sn:jeInv?'':m[2],inv:jeInv?m[2]:''});
    }
  });
  if(!o.pristroje.length){
    radky.forEach(function(r){
      const m=r.match(/^\s*[-•*]?\s*(?:device|equipment|instrument|device identification|device type)\s*[:\-–]\s*(.+)$/i);
      if(m) o.pristroje.push({nazev:m[1].trim(),vyrobce:'',sn:''});
    });
  }
  o.poznamka=(meta.predmetMailu?'E-mail subject: '+meta.predmetMailu+'\n':'')
    +((meta.prilohy&&meta.prilohy.length)?'Attachments: '+meta.prilohy.join(', ')+'\n':'')
    +t.slice(0,600);
  o.zdroj=meta.prilohy&&meta.prilohy.length?'Email — attachment (Word/PDF)':'Email — message text';

  /* how certain the result is */
  o.chybi=[];
  if(!o.objednatel) o.chybi.push('customer');
  if(!o.pristroje.length) o.chybi.push('device');
  if(!o.pristroje.some(function(x){return x.sn;})) o.chybi.push('serial number');
  if(!o.termin) o.chybi.push('requested date');
  if(!o.dodavatel) o.chybi.push('supplier');
  return o;
}

/* --- checking and creating orders --- */
let KAND_POC=0;
/* Card fields whose edited state the card keeps in memory (k._pole), so that after navigating
   away and back what the person edited does not vanish. */
const POLE_KARTY=['.k-nazev','.k-mesto','.k-druh','.k-dodavatel','.k-osoba','.k-email','.k-telefon','.k-termin',
  '.k-cislo','.k-pristroje','.k-sazba','.k-hodiny','.k-sazbakm','.k-kmcelkem'];

/* Does any candidate card have edited details that have not been saved as an order yet? (called from the leave guard) */
function kandidatRozepsany(){
  return Array.prototype.some.call(document.querySelectorAll('#kandidati .kand'),function(el){
    return !!el._dotknuto && el._otisk0!==undefined && otiskFormulare(el)!==el._otisk0;
  });
}
/* Discards the unsaved edits of the cards (the card is then redrawn from the original details). */
function zahodRozepsaneKandidaty(){
  KANDIDATI.forEach(function(k){ delete k._pole; delete k._predmet; delete k._vazbaId; k.rucneKm=false; });
}

function renderKandidati(){
  if(!KANDIDATI.length){$('#kandidati').innerHTML='';return;}
  const prijem=jePrijem();
  $('#kandidati').innerHTML='<h3>2) Check and create</h3>'
  +KANDIDATI.map(function(k,i){
    if(!k._uid) k._uid=++KAND_POC;
    const I=function(n){return 'kd'+k._uid+'-'+n;};
    const nevybrano=!prijem && !k.dodavatel;
    return '<div class="card kand '+tridaFirmy(k.dodavatel)+'" data-i="'+i+'">'
    +(k.upozorneni?'<div style="background:var(--red-soft);color:var(--red);padding:8px 12px;border-radius:6px;margin-bottom:12px;font-size:13px">'+esc(k.upozorneni)+'</div>':'')
    +'<div class="k-duplicita"></div>'
    +(k.chybi.length?'<div style="background:var(--amber-soft);color:var(--amber);padding:8px 12px;border-radius:6px;margin-bottom:12px;font-size:13px">Please check: '+esc(k.chybi.join(', '))+'</div>'
                    :'<div style="background:var(--green-soft);color:var(--green);padding:8px 12px;border-radius:6px;margin-bottom:12px;font-size:13px">Loaded in full.</div>')
    +'<div class="row">'
      +'<div class="field"><label for="'+I('nazev')+'">Customer</label><input type="text" id="'+I('nazev')+'" class="k-nazev" list="poskytovatele" value="'+esc(k.objednatel)+'"></div>'
      +'<div class="field"><label for="'+I('mesto')+'">City</label><input type="text" id="'+I('mesto')+'" class="k-mesto" list="mesta" value="'+esc(k.mesto)+'"></div>'
      +'<div class="field"><label for="'+I('druh')+'">Type</label><select id="'+I('druh')+'" class="k-druh"><option value="servis"'+(k.druh!=='skoleni'?' selected':'')+'>Service</option><option value="skoleni"'+(k.druh==='skoleni'?' selected':'')+'>Training</option></select></div>'
      +'<div class="field" style="display:none"><label for="'+I('dodavatel')+'">Supplier</label><select id="'+I('dodavatel')+'" class="k-dodavatel"'+(prijem?' disabled':'')+'>'
        +(nevybrano?'<option value="" selected>— select —</option>':'')
        +dostupneFirmy().map(function(d){return '<option value="'+esc(d)+'"'+((!nevybrano&&(k.dodavatel===d||prijem))?' selected':'')+'>'+esc(d)+'</option>';}).join('')+'</select></div>'
    +'</div>'+vazbaPoskytovateleHtml(I('posk'))+'<div class="row">'
      +'<div class="field"><label for="'+I('osoba')+'">Contact person</label><input type="text" id="'+I('osoba')+'" class="k-osoba" value="'+esc(k.osoba)+'"></div>'
      +'<div class="field"><label for="'+I('email')+'">E-mail</label><input type="text" id="'+I('email')+'" class="k-email" value="'+esc(k.email)+'"></div>'
      +'<div class="field"><label for="'+I('telefon')+'">Phone</label><input type="text" id="'+I('telefon')+'" class="k-telefon" value="'+esc(k.telefon)+'"></div>'
      +'<div class="field"><label for="'+I('termin')+'">Requested date'+(k.terminPopis?' <span style="color:var(--ink-soft);font-weight:400">(customer states '+esc(k.terminPopis)+')</span>':'')+'</label><input type="date" id="'+I('termin')+'" class="k-termin" value="'+esc(k.termin)+'"></div>'
    +'</div>'
      +'<div class="row"><div class="field"><label id="'+I('predmet')+'-l">Subject</label><div class="k-predmet-box">'+predmetVyberHtml(I('predmet'),k.druh,k._predmet||k.predmet,I('predmet')+'-l')+'</div></div>'
      +'<div class="field"><label for="'+I('cislo')+'">Customer order no.</label><input type="text" id="'+I('cislo')+'" class="k-cislo" value="'+esc(k.cisloObjednatele||'')+'"></div></div>'
    +'<div class="field"><label for="'+I('pristroje')+'">Devices — one per line in the form: name | manufacturer | serial no. | inventory no.</label>'
      +'<textarea id="'+I('pristroje')+'" class="k-pristroje">'+esc(k.pristroje.map(function(p){return [p.nazev,p.vyrobce,p.sn,p.inv||''].join(' | ');}).join('\n'))+'</textarea></div>'
    +'<h3 id="'+I('ceny')+'">Prices and travel</h3>'
    +'<div class="row" role="group" aria-labelledby="'+I('ceny')+'">'
      +'<div class="field"><label for="'+I('sazba')+'">Hourly rate excl. VAT</label><input type="number" id="'+I('sazba')+'" class="k-sazba" value="'+(S.nastaveni.hodinovaSazba||0)+'"></div>'
      +'<div class="field"><label for="'+I('hodiny')+'">Number of hours</label><input type="number" id="'+I('hodiny')+'" class="k-hodiny" value="0"></div>'
    +'</div>'
    +'<div class="row" role="group" aria-labelledby="'+I('ceny')+'">'
      +'<div class="field"><label for="'+I('sazbakm')+'">Rate per km excl. VAT</label><input type="number" id="'+I('sazbakm')+'" class="k-sazbakm" value="'+(S.nastaveni.sazbaKm||0)+'"></div>'
      +'<div class="field"><label for="'+I('kmcelkem')+'">Total km (there and back)</label><input type="number" id="'+I('kmcelkem')+'" class="k-kmcelkem" value="0"></div>'
    +'</div>'
    +'<div class="k-trasa hint"></div>'
    +'<div class="k-soucet readout" style="margin-top:12px"></div>'
    +'<div class="btns"><button class="btn k-zalozit" type="button">Create order</button>'
    +'<button class="btn quiet k-original" type="button">Show original text</button>'
    +'<button class="btn quiet k-zahodit" type="button">Discard</button></div>'
    +'<pre class="k-text hidden" style="white-space:pre-wrap;font-size:12px;background:var(--surface-2);padding:12px;border-radius:6px;margin-top:10px">'+esc(k.poznamka)+'</pre>'
    +'</div>';
  }).join('');

  document.querySelectorAll('.kand').forEach(function(el){
    const k=KANDIDATI[+el.dataset.i];
    const pole=function(t){return el.querySelector(t);};
    const I=function(n){return 'kd'+k._uid+'-'+n;};
    const hodnota=function(t){return parseFloat(String(pole(t).value).replace(',','.'))||0;};

    let vazba=null;
    /* The km are calculated from the location; once someone overwrites them by hand, we leave them alone. */
    function osvez(){
      /* the card's colour stripe follows the selected supplier */
      el.className='card kand '+tridaFirmy(pole('.k-dodavatel').value);
      const km=kmProObjednavku(pole('.k-dodavatel').value,pole('.k-nazev').value,pole('.k-mesto').value,vazba?vazba.id():'');
      k._km=km||null;
      if(!k.rucneKm) pole('.k-kmcelkem').value = km?km.celkem:0;
      pole('.k-trasa').innerHTML = km
        ? 'Route '+esc(km.vyjezdZ)+' → '+esc(km.cil)+' and back, '+km.jednosmer+' km one way. You can overwrite the km and the rates.'
        : 'City not recognised — enter the km manually.';
      osvezCeny();
    }
    function osvezCeny(){
      const prace=hodnota('.k-sazba')*hodnota('.k-hodiny');
      const doprava=hodnota('.k-sazbakm')*hodnota('.k-kmcelkem');
      const bez=prace+doprava, dph=bez*DPH;
      pole('.k-soucet').innerHTML=
        '<div><span class="lbl">Labour '+hodnota('.k-hodiny')+' h × '+hodnota('.k-sazba')+'</span><b>'+kc(prace)+'</b></div>'
       +'<div><span class="lbl">Travel '+hodnota('.k-kmcelkem')+' km × '+hodnota('.k-sazbakm')+'</span><b>'+kc(doprava)+'</b></div>'
       +'<div><span class="lbl">Total excl. VAT</span><b class="total">'+kc(bez)+'</b></div>'
       +'<div><span class="lbl">VAT 21% / incl. VAT</span>'+kc(dph)+' / '+kc(bez+dph)+'</div>';
    }
    /* has an order with the same customer order number already been created? (4.5) */
    function osvezDuplicitu(){
      const cis=pole('.k-cislo').value, dv=objednavkySCislemObjednatele(cis,k._rezerva&&k._rezerva.id);
      pole('.k-duplicita').innerHTML = dv.length
        ? '<div style="background:var(--amber-soft);color:var(--amber);padding:8px 12px;border-radius:6px;margin-bottom:12px;font-size:13px">'
          +'<b>Possible duplicate:</b> an order with customer order no. “'+esc(cis.trim())+'” has already been created — '+esc(popisDuplicit(dv))+'. Check whether it is the same e-mail sent again.</div>'
        : '';
    }
    pole('.k-cislo').addEventListener('input',osvezDuplicitu);
    ['.k-sazba','.k-hodiny','.k-sazbakm'].forEach(function(t){pole(t).addEventListener('input',osvezCeny);});
    /* subject by job type (4.9.0) — the selection is redrawn after switching the type */
    const kreslitPredmet=function(vybrane){
      pole('.k-predmet-box').innerHTML=predmetVyberHtml(I('predmet'),pole('.k-druh').value==='skoleni'?'skoleni':'servis',vybrane,I('predmet')+'-l');
      napojPredmet(pole('.predmet-vyber'));
    };
    napojPredmet(pole('.predmet-vyber'));
    pole('.k-druh').addEventListener('change',function(){
      pole('.k-sazba').value=sazbaProDruh(this.value); osvezCeny();
      kreslitPredmet(ctiPredmet(pole('.predmet-vyber')).filter(function(x){return x!=='Training';}));
    });
    if(k.druh==='skoleni') pole('.k-sazba').value=sazbaProDruh('skoleni');
    /* edits made earlier (the card is redrawn on returning to the Inbox) */
    if(k._pole){
      POLE_KARTY.forEach(function(t){ if(k._pole[t]!==undefined && pole(t) && !pole(t).disabled) pole(t).value=k._pole[t]; });
      if(k._predmet) kreslitPredmet(k._predmet);
    }
    osvezDuplicitu();
    pole('.k-kmcelkem').addEventListener('input',function(){k.rucneKm=true;osvezCeny();});
    vazba=napojVazbu(el.querySelector('.vazba-posk'),{
      id:k._vazbaId||'',
      nazev:function(){return pole('.k-nazev').value;}, mesto:function(){return pole('.k-mesto').value;},
      poZmene:function(id){ k._vazbaId=id||''; if(el.isConnected) osvez(); }});
    el.querySelector('.k-nazev').addEventListener('input',function(e){
      const p=najdiPoskytovatele(e.target.value);if(p)el.querySelector('.k-mesto').value=p.mesto;vazba.auto();osvez();});
    el.querySelector('.k-mesto').addEventListener('input',osvez);
    el.querySelector('.k-dodavatel').addEventListener('change',function(){ this.removeAttribute('aria-invalid'); osvez(); });
    el.querySelector('.k-original').onclick=function(){el.querySelector('.k-text').classList.toggle('hidden');};
    el.querySelector('.k-zahodit').onclick=async function(){
      if(k.serverId && !confirm('Discard this order from the inbox? It will disappear from the application; the e-mail stays in the mailbox.')) return;
      KANDIDATI=KANDIDATI.filter(function(x){return x!==k;});
      el.remove();
      if(k.serverId){
        try{ await api('/api/kandidati/'+encodeURIComponent(k.serverId)+'/vyridit',{method:'POST',body:JSON.stringify({stav:'zahozeno'})});
             KANDIDATI_SERVER=KANDIDATI_SERVER.filter(function(x){return x.id!==k.serverId;});
             vykresliPostu(); ukazPocetKandidatu();
        }catch(e){}
      }
    };
    el.querySelector('.k-zalozit').onclick=async function(){
      const nazev=el.querySelector('.k-nazev').value.trim();
      if(!nazev){toast('Enter the customer.');pole('.k-nazev').focus();return;}
      if(!pole('.k-dodavatel').value){
        /* the parser did not recognise the company and nobody selected one — without a company the order is not created */
        const sel=pole('.k-dodavatel');
        sel.setAttribute('aria-invalid','true'); sel.focus();
        toast('Select a supplier — the company could not be recognised for this order.',{chyba:true});
        return;
      }
      const dv=objednavkySCislemObjednatele(pole('.k-cislo').value,k._rezerva&&k._rezerva.id);
      if(dv.length && !confirm('An order with customer order no. “'+pole('.k-cislo').value.trim()+'” has already been created: '+popisDuplicit(dv)+'.\n\nCreate another one anyway?')) return;
      const tl=this; if(tl.disabled) return; tl.disabled=true; tl.textContent='Creating…';
      try{ await zalozKandidata(); }
      finally{ if(el.isConnected){ tl.disabled=false; tl.textContent='Create order'; } }
    };
    async function zalozKandidata(){
      const nazev=el.querySelector('.k-nazev').value.trim();
      const dod=el.querySelector('.k-dodavatel').value, mesto=el.querySelector('.k-mesto').value.trim();
      const poskId=vazba?vazba.id():'';
      const km=k._km||kmProObjednavku(dod,nazev,mesto,poskId);
      const kmCelkem=hodnota('.k-kmcelkem');
      const pristroje=el.querySelector('.k-pristroje').value.split('\n').filter(function(r){return r.trim();})
        .map(function(r){const c=r.split('|');return {nazev:(c[0]||'').trim(),vyrobce:(c[1]||'').trim(),sn:(c[2]||'').trim(),inv:(c[3]||'').trim()};});
      const druh=pole('.k-druh').value==='skoleni'?'skoleni':'servis';
      const chybaP=chybaPredmetu(druh,ctiPredmet(el.querySelector('.predmet-vyber')));
      if(chybaP){ toast(chybaP); return; }
      /* The id and number are kept with the card — if saving fails, a repeated
         click saves the same order, not a second one (4.5). A number that could not be obtained stays
         empty and the server assigns it. */
      if(!k._rezerva || k._rezerva.dod!==dod) k._rezerva={dod:dod, id:uid(), cislo:await noveCislo(dod)};
      /* Empty rate = default; zero is valid (free or warranty service). Previously 0 was overwritten with the default rate. */
      const sazbaText=String(pole('.k-sazba').value).trim();
      const o=prevedNaV4({
        id:k._rezerva.id,cislo:k._rezerva.cislo,stav:'nova',vytvoreno:new Date().toISOString(),
        poskytovatelId:poskId,druh:druh,
        dodavatel:dod,zdroj:k.zdroj||'Email — message text',
        objednatel:{nazev:nazev,osoba:el.querySelector('.k-osoba').value.trim(),email:el.querySelector('.k-email').value.trim(),
          telefon:el.querySelector('.k-telefon').value.trim(),adresa:k.adresa||'',mesto:mesto},
        predmet:druh==='skoleni'?['Training']:ctiPredmet(el.querySelector('.predmet-vyber')),
        pristroje:pristroje,terminPozadovany:el.querySelector('.k-termin').value,
        cisloObjednatele:(el.querySelector('.k-cislo')||{}).value||'',
        poznamka:k.poznamka||'',
        ceny:{hodinovaSazba:sazbaText===''?sazbaProDruh(druh):hodnota('.k-sazba'),hodiny:hodnota('.k-hodiny'),sazbaKm:hodnota('.k-sazbakm'),
          kmJednosmer:k.rucneKm?Math.round(kmCelkem/2):(km?km.jednosmer:0),
          kmCelkem:kmCelkem,vyjezdZ:km?km.vyjezdZ:'Praha',rucne:!!k.rucneKm},
        polozky:[],technik:'',technikId:'',terminOpravy:'',dokonceno:'',
        podklad:k.podklad||''      // the server uses this to attach the original file to the order
      });
      /* ulozNovouObjednavku has already shown the failure message; the card stays so it can be tried again */
      if(!await ulozNovouObjednavku(o)) return;
      KANDIDATI=KANDIDATI.filter(function(x){return x!==k;});   // created — remove from memory
      renderSeznam();
      let zustaloVPoste=false;
      if(k.serverId){
        try{ await api('/api/kandidati/'+k.serverId+'/vyridit',{method:'POST',body:JSON.stringify({stav:'zalozeno'})});
             KANDIDATI_SERVER=KANDIDATI_SERVER.filter(function(x){return x.id!==k.serverId;});
             vykresliPostu(); ukazPocetKandidatu();
        }catch(e){
          /* the order is saved, it just remained in the inbox — so that nobody creates it a second time */
          zustaloVPoste=true;
        }
      }
      /* a confirmation with a link replaces the card — so it is immediately visible what was created */
      if(el.isConnected){
        el.outerHTML='<div class="card" style="border-left:4px solid var(--green)"><b>Order '+esc(cisloObjednavky(o))+' created</b> — '+esc(o.objednatel.nazev)
          +'<div class="btns" style="margin-top:8px"><button class="btn sm" type="button" data-otevri="'+esc(o.id)+'">Open order</button></div></div>';
        document.querySelectorAll('[data-otevri]').forEach(function(b){ b.onclick=function(){ otevri(b.dataset.otevri); }; });
      }
      toast(zustaloVPoste ? 'Order '+cisloObjednavky(o)+' has been created, but it could not be removed from the inbox — discard it there manually.'
                          : 'Order '+cisloObjednavky(o)+' created.',{chyba:zustaloVPoste});
    }
    osvez();
    /* initial state of the card for the leave guard: whatever is here without human intervention does not count as “edited” */
    if(k._otisk0===undefined) k._otisk0=otiskFormulare(el);
    el._otisk0=k._otisk0;
    el._dotknuto=!!k._pole;
    const zaznamenej=function(){
      el._dotknuto=true;
      k._pole={};
      POLE_KARTY.forEach(function(t){ if(pole(t)) k._pole[t]=pole(t).value; });
      k._predmet=ctiPredmet(pole('.predmet-vyber'));
    };
    el.addEventListener('input',zaznamenej);
    el.addEventListener('change',zaznamenej);
  });
}
