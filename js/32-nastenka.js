/* 32-nastenka.js — Dashboard (since 4.3)
   Part of the Service dog application. All files in the js/ folder
   share one global scope and are loaded in the order of the number in their name.

   The office's default screen: shows in one place what needs doing
   (orders in the inbox, unassigned jobs, overdue jobs, upcoming
   safety inspections). It needs nothing new from the server — it is computed from data the application
   already has; only the inspection due dates are fetched from /api/pristroje?btk=1 and kept
   for 5 minutes so that the refresh every 20 s does not load the server needlessly. */

let NASTENKA_BTK = null, NASTENKA_BTK_KDY = 0, NASTENKA_BTK_CHYBA = '';

const IKONY_NASTENKY = {
  posta:'<path d="M3 13l3-8h12l3 8v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 13h5l1.5 3h5L16 13h5"/>',
  osoba:'<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4.5-6 8-6s7 2 8 6"/>',
  hodiny:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  kalendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'
};

async function nactiBtkNastenky(){
  if(NASTENKA_BTK && Date.now()-NASTENKA_BTK_KDY < 5*60*1000) return;
  try{
    const d=await api('/api/pristroje?btk=1');
    NASTENKA_BTK=(d.pristroje||[]).filter(function(p){return p.btk&&p.btk.pristi;})
      .sort(function(a,b){return a.btk.pristi.localeCompare(b.btk.pristi);});
    NASTENKA_BTK_KDY=Date.now(); NASTENKA_BTK_CHYBA='';
  }catch(e){ NASTENKA_BTK_CHYBA=e.message||'failed to load'; if(!NASTENKA_BTK) NASTENKA_BTK=[]; }
}

function dlazdice(id,trida,ikona,nazev,cislo,popis,odkaz){
  return '<button type="button" class="dl '+trida+(cislo===0?' nula':'')+'" id="'+id+'">'
    +'<span class="dl-nazev"><span class="dl-ikona"><svg viewBox="0 0 24 24" aria-hidden="true">'+IKONY_NASTENKY[ikona]+'</svg></span>'+nazev+'</span>'
    +'<span class="dl-cislo">'+(cislo==null?'…':cislo)+'</span>'
    +'<span class="dl-popis">'+popis+'</span>'
    +'<span class="dl-odkaz">'+odkaz+'</span>'
    +'</button>';
}

async function renderNastenka(volby){
  volby=volby||{};
  const box=$('#v-nastenka'); if(!box) return;
  if(jeTechnik()){ box.innerHTML=''; return; }
  const dnes=dnesIso();
  const za30=(function(){ const d=new Date(Date.now()+30*86400000);
    return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); })();

  const objs=S.objednavky||[];
  const kandidati=(KANDIDATI_SERVER||[]).length;
  const nove=objs.filter(function(o){return o.stav==='nova';});
  const poTerminu=objs.filter(function(o){return jePoTerminu(o,dnes);});
  const kolize=objs.filter(function(o){return o.stav!=='dokoncena' && (o.pristroje||[]).some(function(p){return p.kolize;});});

  function vykresli(){
    const btk=NASTENKA_BTK;
    const btkBlizko = btk ? btk.filter(function(p){return p.btk.pristi<=za30;}) : null;
    const btkProsle = btk ? btk.filter(function(p){return p.btk.pristi<dnes;}).length : 0;
    const datum=new Date().toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'});

    let h='<div class="ns-hlava"><div><h2>Dashboard</h2><p class="sub" style="margin:0">'
      +esc(datum.charAt(0).toUpperCase()+datum.slice(1))+' · what needs doing</p></div></div>';

    h+='<div class="ns-dlazdice">'
      +dlazdice('ns-posta','',"posta",'Waiting in the inbox',kandidati,
          sklonuj(kandidati,'order','orders','orders')+' to check','Open inbox')
      +dlazdice('ns-nove',nove.length?'jantar':'',"osoba",'Unassigned jobs',nove.length,'waiting for a technician','Show new')
      +dlazdice('ns-termin',poTerminu.length?'cervena':'',"hodiny",'Past requested date',poTerminu.length,'unfinished jobs','Show')
      +dlazdice('ns-btk',btkBlizko&&btkBlizko.length?'jantar':'',"kalendar",'Inspections due in 30 days',btkBlizko?btkBlizko.length:null,
          btkBlizko?(sklonuj(btkBlizko.length,'device','devices','devices')+(btkProsle?', of which <b style="color:var(--red)">'+btkProsle+' overdue</b>':'')):(NASTENKA_BTK_CHYBA?'failed to load':'loading…'),'Inspection calendar')
    +'</div>';

    /* The “Needs attention” list: first overdue, then serial number conflicts,
       then unassigned (oldest at the top). */
    const polozky=[];
    poTerminu.slice().sort(function(a,b){return String(a.terminPozadovany).localeCompare(String(b.terminPozadovany));})
      .forEach(function(o){ polozky.push({o:o,znak:'cervena',duvodTrida:'cervena',duvod:'Overdue since '+den(o.terminPozadovany)+' · '+(o.stav==='nova'?'unassigned':'technician '+(jmenoTechnika(o)||'—')),akce:'Open'}); });
    kolize.forEach(function(o){ if(polozky.some(function(x){return x.o===o;})) return;
      polozky.push({o:o,znak:'jantar',duvod:'The device serial number belongs to another provider',akce:'Resolve'}); });
    nove.slice().sort(function(a,b){return String(a.vytvoreno||'').localeCompare(String(b.vytvoreno||''));})
      .forEach(function(o){ if(polozky.some(function(x){return x.o===o;})) return;
        polozky.push({o:o,znak:'jantar',duvod:'Unassigned · received '+(o.vytvoreno?new Date(o.vytvoreno).toLocaleDateString('en-GB',FORMAT_DATA):'—'),akce:'Assign'}); });
    const ukaz=polozky.slice(0,8);

    h+='<div class="ns-sloupce">'
      +'<section class="panel"><div class="panel-hlava"><h3>Needs attention</h3><span>'+(polozky.length?polozky.length+(polozky.length>ukaz.length?' (showing '+ukaz.length+')':''):'')+'</span></div>'
      +(ukaz.length ? ukaz.map(function(x){
          const o=x.o;
          return '<div class="ns-radek"><span class="ns-znak '+x.znak+'" aria-hidden="true">!</span>'
            +'<span class="ns-text"><b><span class="kod">'+esc(cisloObjednavky(o))+'</span>'+esc(o.objednatel.nazev||'(untitled)')+'</b>'
            +'<span class="ns-duvod '+(x.duvodTrida||'')+'">'+esc(x.duvod)+'</span></span>'
            +'<button type="button" class="btn quiet sm ns-otevri" data-id="'+esc(o.id)+'">'+x.akce+'</button></div>';
        }).join('')
        : '<div class="ns-prazdno">Nothing is waiting. All jobs are assigned and on schedule.</div>')
      +'</section>'
      +'<section class="panel"><div class="panel-hlava"><h3>Next inspections</h3><button type="button" class="btn quiet sm" id="ns-btk-vse">Full calendar</button></div>'
      +(btk==null ? '<div class="ns-prazdno">Loading…</div>'
        : (NASTENKA_BTK_CHYBA&&!btk.length) ? '<div class="ns-prazdno" style="color:var(--red)">'+esc(NASTENKA_BTK_CHYBA)+'</div>'
        : !btk.length ? '<div class="ns-prazdno">No device has an inspection date recorded yet.</div>'
        : btk.slice(0,6).map(function(p){
            const prosla=p.btk.pristi<dnes;
            return '<div class="ns-radek"><span class="ns-text"><b>'+esc(p.nazev||'—')+'</b>'
              +'<span class="ns-duvod">'+esc(p.poskytovatel||'no provider')+(p.sn?' · <span class="num" style="font-size:12px">SN '+esc(p.sn)+'</span>':'')+'</span></span>'
              +'<span class="ns-btk-kdy'+(prosla?' prosla':'')+'">'+(prosla?'overdue ':'')+esc(den(p.btk.pristi))+'</span></div>';
          }).join(''))
      +'</section>'
    +'</div>';

    box.innerHTML=h;
    $('#ns-posta').onclick=function(){ renderMail(); prepni('mail'); };
    $('#ns-nove').onclick=function(){ FILTR={firma:'',stav:'nova',text:'',druh:'',poskytovatelId:'',poTerminu:false}; renderSeznam(); prepni('seznam'); };
    $('#ns-termin').onclick=function(){ FILTR={firma:'',stav:'',text:'',druh:'',poskytovatelId:'',poTerminu:true}; renderSeznam(); prepni('seznam'); };
    function doKalendare(jenBlizici){ FILTR_BTK.jenBlizici=jenBlizici; renderBtk(); prepni('btk'); }
    $('#ns-btk').onclick=function(){ doKalendare(true); };
    $('#ns-btk-vse').onclick=function(){ doKalendare(false); };
    box.querySelectorAll('.ns-otevri').forEach(function(b){ b.onclick=function(){ otevri(b.dataset.id); }; });
  }

  vykresli();
  const mel=NASTENKA_BTK_KDY;
  await nactiBtkNastenky();
  /* The user may have gone elsewhere in the meantime — then nothing is redrawn. */
  if(NASTENKA_BTK_KDY!==mel || NASTENKA_BTK_CHYBA){ if(!box.classList.contains('hidden') || !volby.tiche) vykresli(); }
}
