/* 50-tisk.js — emails from the order detail and the service report (print)
   Part of the Service dog application. All files in the js/ folder
   share one global scope and load in the order given by the number in the name. */

/* ---------- emails ---------- */
function souhrn(o){
  const s=soucty(o);
  return 'Order: '+o.cislo+'\n'
  +'Supplier: '+((S.nastaveni.firmy[o.dodavatel]||{}).nazev||o.dodavatel)+'\n'
  +'Customer: '+o.objednatel.nazev+'\n'
  +'Contact person: '+(o.objednatel.osoba||'—')+' ('+[o.objednatel.email,o.objednatel.telefon].filter(Boolean).join(', ')+')\n'
  +'Location: '+[o.objednatel.adresa,o.objednatel.mesto].filter(Boolean).join(', ')+'\n'
  +'Subject: '+(o.predmet||[]).join(', ')+'\n'
  +'Devices:\n'+(o.pristroje||[]).map(function(p){return '  - '+p.nazev+(p.vyrobce?' ('+p.vyrobce+')':'')+', s/n '+(p.sn||'—')+(p.inv?', inv. no. '+p.inv:'')+(p.bezObjednavky?' (added on site)':'')
      +((p.prace&&p.prace.servisniCinnost)?'\n      '+p.prace.servisniCinnost.replace(/\s+/g,' ').slice(0,200):'');}).join('\n')+'\n'
  +'Requested date: '+den(o.terminPozadovany)+'\n'
  +(o.cas&&o.cas.zahajeni?'Service time: '+denCasKratce(o.cas.zahajeni)+' – '+denCasKratce(o.cas.ukonceni)+'\n':'')
  +(o.poznamka?'Note: '+o.poznamka+'\n':'')
  +'\nCalculation:\n'
  +'  Labour: '+hodinyText(o.ceny.hodiny)+' h × CZK '+o.ceny.hodinovaSazba+' = '+kc(s.prace)+' excl. VAT\n'
  +'  Travel: '+o.ceny.kmCelkem+' km (round trip, departure from '+o.ceny.vyjezdZ+') × CZK '+o.ceny.sazbaKm+' = '+kc(s.doprava)+' excl. VAT\n'
  +(s.material?'  Material and parts: '+kc(s.material)+' excl. VAT\n':'')
  +'  Total: '+kc(s.bezDph)+' excl. VAT\n';
}
/* Signature under the message — only the name of whoever is signed in.
   The address and phone do not belong here: the message leaves from the company
   mailbox, so the contact is already visible in the email header, and the reply
   goes to the sender anyway. The signature is shown in the preview and can be edited. */
function podpis(){
  const ja=JA||{};
  return '\n\nKind regards\n\n'+(ja.jmeno||ja.email||'')+'\n';
}
function mailServis(o){
  return {komu:S.nastaveni.emailServis,
    predmet:'New service request — '+o.cislo+' — '+o.objednatel.nazev,
    text:'Hi,\na new service request has arrived.\n\n'+souhrn(o)+'\nThank you.'+podpis()};
}
/* Confirmation for the customer (4.5): with their order number, our number,
   the subject and the devices — earlier a generic sentence was sent, from which a hospital
   with several orders could not tell which one we were confirming. */
function mailPotvrzeni(o){
  const jejich=(o.cisloObjednatele||'').trim();
  const pristroje=(o.pristroje||[]).map(function(p){
    return '  - '+(p.nazev||'device')+(p.vyrobce?' ('+p.vyrobce+')':'')
      +(p.sn?', s/n '+p.sn:'')+(p.inv?', inv. no. '+p.inv:'');
  });
  const predmet=(o.predmet||[]).join(', ');
  return {komu:o.objednatel.email,
    predmet:'Order confirmation'+(jejich?' — your no. '+jejich:'')+' — our no. '+o.cislo,
    text:'Dear Sir or Madam,\n\n'
      +'We confirm receipt of your order'+(jejich?' no. '+jejich:'')+'. '
      +'We have registered it under our number '+o.cislo+' — please quote it in further correspondence.\n'
      +(predmet?'\nSubject: '+predmet:'')
      +(pristroje.length?'\nDevices:\n'+pristroje.join('\n'):'')
      +(o.terminPozadovany?'\nRequested date: '+den(o.terminPozadovany):'')
      +(o.terminOpravy?'\nScheduled date: '+den(o.terminOpravy):'')
      +'\n\nWe will contact you with further details.'+podpis()};
}
function mailTechnik(o){
  const t=technikPodleId(o.technikId);
  return {komu:t?t.email:'',
    predmet:'Assigned job — '+o.cislo+' — '+o.objednatel.nazev,
    text:'Hi '+(jmenoTechnika(o)||'')+',\nI am assigning this job to you.\n\n'+souhrn(o)
      +'\nScheduled date: '+den(o.terminOpravy)+podpis()};
}
/* Message preview. The server sends it from the company mailbox — from the address
   set for outgoing mail. Nothing is sent from a personal mail program:
   the customer must see the company address, whoever wrote the message.
   The reply, however, goes to the person who wrote it. */
function zobrazMail(m,o){
  const st=ODESILANI_STAV||{};
  const lze=!!st.pripraveno;
  $('#nahled-mailu').innerHTML=
   '<div style="margin-top:16px;border:1px solid var(--line);border-radius:8px;overflow:hidden">'
   +'<div style="background:var(--surface-2);padding:12px 14px;border-bottom:1px solid var(--line)">'
     +'<div class="field" style="margin-bottom:8px"><label for="mail-komu">To</label>'
       +'<input type="text" id="mail-komu" placeholder="name@hospital.example" value="'+esc(m.komu||'')+'"></div>'
     +'<div class="field" style="margin-bottom:0"><label for="mail-predmet">Subject</label>'
       +'<input type="text" id="mail-predmet" value="'+esc(m.predmet||'')+'"></div>'
   +'</div>'
   +'<textarea id="mail-text" style="border:0;border-radius:0;min-height:260px;font-family:var(--mono);font-size:13px">'+esc(m.text)+'</textarea>'
   +'<div style="padding:2px 14px 14px">'
     +'<div class="hint" style="margin-top:0">'
       +(lze
         ? 'Sent from <b>'+esc(st.adresa||'')+'</b>, signed by you. The reply will go to '
           +esc((JA&&JA.email)||'your address')+'.'
         : '<b style="color:var(--amber)">Sending is not available yet</b> — '+esc(st.proc||'outgoing mail is not set up')
           +'. A manager sets it up in Settings → Mail download and sending. Until then, copy the text.')
     +'</div>'
     +'<div class="btns">'
       +(lze?'<button class="btn" id="odeslat-mail" type="button">Send email</button>':'')
       +'<button class="btn quiet" id="kopirovat" type="button">Copy text</button>'
     +'</div>'
     +'<div id="mail-vysledek" style="margin-top:10px;font-size:13px"></div>'
   +'</div></div>';

  $('#kopirovat').onclick=function(){
    const t=$('#mail-text');t.select();
    try{document.execCommand('copy');}catch(e){}
    if(navigator.clipboard){navigator.clipboard.writeText(t.value).catch(function(){});}
    toast('Text copied to the clipboard.');
  };

  const tl=$('#odeslat-mail');
  if(tl) tl.onclick=async function(){
    const v=$('#mail-vysledek');
    const komu=$('#mail-komu').value.trim();
    const predmet=$('#mail-predmet').value.trim();
    if(!komu){ v.style.color='var(--red)'; v.textContent='Enter the recipient’s address.'; $('#mail-komu').focus(); return; }
    if(!predmet){ v.style.color='var(--red)'; v.textContent='Enter the message subject.'; $('#mail-predmet').focus(); return; }
    if(!confirm('Send the message to '+komu+'?')) return;
    tl.disabled=true; v.style.color='var(--ink-soft)'; v.textContent='Sending…';
    try{
      const r=await api('/api/objednavky/'+encodeURIComponent(o.id)+'/email',{method:'POST',
        body:JSON.stringify({komu:komu,predmet:predmet,text:$('#mail-text').value})});
      v.style.color = r.ok ? 'var(--green)' : 'var(--red)';
      v.textContent = r.popis || (r.ok?'Sent.':'The message could not be sent.');
      if(r.ok) toast('Email sent.');
    }catch(e){
      v.style.color='var(--red)'; v.textContent='Sending failed: '+e.message;
    }
    tl.disabled=false;
  };
}

/* ---------- service report ---------- */
/* Should prices be hidden in the report? The office ALWAYS works it out from current data
   (the list of providers may have changed since the order was last loaded,
   a provider may have been deleted), using the rule in the shared module
   (skryvaniCen in 05-vypocty.js): the link to a provider, otherwise a match of
   the customer name with a provider name (without “s.r.o.”, with a branch
   suffix…). The technician does not receive the list of providers and uses the flag
   _skrytCeny, which the server sends with every load. */
function skrytCenyVeZprave(o){
  if(!o) return false;
  if(typeof jeTechnik==='function' && jeTechnik()) return o._skrytCeny===true;
  return skryvaniCen(S.poskytovatele||[])(o)===true;
}
/* Recalculates the _skrytCeny flag of all loaded orders from the current
   list of providers. Called after a data refresh and after a provider changes,
   so that no open window prints prices by an outdated flag.
   Does nothing for a technician — their flag comes from the server. */
function prepocitejSkrytCeny(){
  if(typeof jeTechnik==='function' && jeTechnik()) return;
  const zjisti=skryvaniCen(S.poskytovatele||[]);
  (S.objednavky||[]).forEach(function(o){ o._skrytCeny=zjisti(o); });
}
function anoNeText(v){ return v===true?'Yes':v===false?'No':'—'; }
/* Table header row that print repeats on every page
   (<thead>): the job number, so that even a separated page can be matched. */
function zahlaviZakazky(cislo,sloupcu){
  return '<tr class="tisk-zahlavi"><th colspan="'+sloupcu+'" style="border:0;text-align:right;font-size:10px;font-weight:400;color:#555;padding-bottom:2px">'
    +'Job no. '+esc(cislo)+'</th></tr>';
}
/* Number in print: decimal point, thousands separated by a comma. */
function csCislo(n){ return (Number(n)||0).toLocaleString('en-GB',{maximumFractionDigits:2}); }
function tiskZpravy(o){
  prevedNaV4(o);
  /* Hours the same way as on the server: hours entered by hand do not change, otherwise they are
     calculated from the service time — the technician prints even before saving, when the saved hours are 0. */
  const hod=hodinyObjednavky(o);
  const ucet=Object.assign({},o,{ceny:Object.assign({},o.ceny,{hodiny:hod})});
  const f=S.nastaveni.firmy[o.dodavatel]||{}, s=soucty(ucet);
  const stary=jeStarsiZaznam(o);
  const bezCen=skrytCenyVeZprave(o);
  const dilyStare=(o.nahradniDily||[]).filter(function(d){return d.nazev||d.sn;});
  const radky=[]
    .concat(hod?[[(o.druh==='skoleni'?'Training':'Service work')+' ('+(o.predmet||[]).join(', ')+')',csCislo(hod)+' h',o.ceny.hodinovaSazba,s.prace]]:[])
    .concat(o.ceny.kmCelkem?[['Travel — '+o.ceny.vyjezdZ+' → '+(o.objednatel.mesto||'')+' and back',csCislo(o.ceny.kmCelkem)+' km',o.ceny.sazbaKm,s.doprava]]:[])
    .concat((o.polozky||[]).map(function(p){return [p.nazev,csCislo(p.mnozstvi)+' pcs',p.cena,zaokrouhliKc(p.mnozstvi*p.cena)];}));
  o.pristroje.forEach(function(p){
    (p.prace.dily||[]).forEach(function(d){ if(d.cena) radky.push(['Spare part: '+(d.nazev||d.sn)+(p.nazev?' ('+p.nazev+')':''),csCislo(d.mnozstvi||1)+' pcs',d.cena,zaokrouhliKc((d.mnozstvi||1)*d.cena)]); });
  });
  /* The technician gets only the total for parts from the server (does not see individual prices). */
  const dilyBezCen=o.pristroje.every(function(p){return (p.prace.dily||[]).every(function(d){return d.cena===undefined;});});
  if(dilyBezCen && typeof o._cenaDiluCelkem==='number' && o._cenaDiluCelkem>0)
    radky.push(['Spare parts (total)','','',zaokrouhliKc(o._cenaDiluCelkem)]);

  function oddilPristroje(p,i){
    const pr=p.prace;
    const dily=(pr.dily||[]).filter(function(d){return d.nazev||d.sn;});
    return '<div class="box" style="margin-top:10px;page-break-inside:avoid;break-inside:avoid">'
      +'<div><b>'+(i+1)+'. '+esc(p.nazev||'(device)')+'</b>'+(p.vyrobce?' · '+esc(p.vyrobce):'')
        +' · Serial no.: '+esc(p.sn||'—')+' · Inventory no.: '+esc(p.inv||'—')
        +(p.bezObjednavky&&o.druh!=='skoleni'?' <i>(done without a separate order)</i>':'')+'</div>'
      +'<div style="margin-top:4px">'
        +(pr.provozniCas?'Operating hours: <b>'+esc(pr.provozniCas)+'</b> &nbsp; ':'')
        +(pr.verzeSw?'Software version: <b>'+esc(pr.verzeSw)+'</b> &nbsp; ':'')
        +(pr.btk.provedena?'Safety inspection performed'+(pr.btk.pristi?', next inspection due <b>'+esc(den(pr.btk.pristi))+'</b>':(pr.btk.intervalMesicu?' (interval '+pr.btk.intervalMesicu+' months)':''))+' &nbsp; ':'')
      +'</div>'
      +'<div style="margin-top:6px"><b>Fault description:</b><div style="white-space:pre-wrap">'+esc(pr.popisZavady||'—')+'</div></div>'
      +'<div style="margin-top:6px"><b>Work performed:</b><div style="white-space:pre-wrap">'+esc(pr.servisniCinnost||'—')+'</div></div>'
      +'<div style="margin-top:6px"><b>Spare parts used:</b> '
        +(dily.length
          ? '<table style="margin-top:4px"><tr><th>Spare part</th><th>Serial number</th><th>Qty</th></tr>'
            +dily.map(function(d){return '<tr><td>'+esc(d.nazev||'')+'</td><td>'+esc(d.sn||'')+'</td><td>'+esc(csCislo(d.mnozstvi||1))+'</td></tr>';}).join('')+'</table>'
          : 'no spare parts were used')+'</div>'
      /* 4.9.0: “Safety and function tested” instead of disinfection. An older
         job, where the technician answered only the disinfection question, prints the old way,
         so that the meaning of the old answer does not change. */
      +'<div style="margin-top:6px">'
        +((pr.prezkousena===true||pr.prezkousena===false||!(pr.dezinfekce===true||pr.dezinfekce===false))
          ? 'Safety and function tested: <b>'+anoNeText(pr.prezkousena)+'</b>'
          : 'Disinfection performed: <b>'+anoNeText(pr.dezinfekce)+'</b>')
        +' &nbsp;&nbsp; Fit for use without restrictions: <b>'+anoNeText(pr.provozuschopny)+'</b>'
        +(pr.elektro&&pr.elektro.provedena?' &nbsp;&nbsp; Electrical safety test performed: <b>Yes</b>':'')+'</div>'
      +'</div>';
  }

  const skoleni=o.druh==='skoleni';
  $('#print').innerHTML=
   '<h1>'+(skoleni?'Training record':'Service report')+'</h1>'
  +'<div style="font-family:monospace;margin-bottom:14px">No. '+esc(o.cislo)+(o.cisloObjednatele?' · for order '+esc(o.cisloObjednatele):'')+'</div>'
  +'<table style="border:0;margin-bottom:14px"><tr style="vertical-align:top">'
    +'<td style="border:0;width:50%"><div class="box"><b>Supplier</b><br>'+esc(f.nazev||o.dodavatel)+'<br>'
      +esc(f.adresa)+'<br>Company ID: '+esc(f.ico)+' · VAT ID: '+esc(f.dic)+'<br>'+esc(f.telefon)+' · '+esc(f.email)+'</div></td>'
    +'<td style="border:0"><div class="box"><b>Customer</b><br>'+esc(o.objednatel.nazev)+'<br>'
      +esc([o.objednatel.adresa,o.objednatel.mesto].filter(Boolean).join(', '))+'<br>'
      +'Contact: '+esc(o.objednatel.osoba)+'<br>'+esc(o.objednatel.email)+' · '+esc(o.objednatel.telefon)+'</div></td>'
  +'</tr></table>'
  +'<p><b>Subject:</b> '+esc((o.predmet||[]).join(', '))
    +' &nbsp;&nbsp;<b>Technician:</b> '+esc(jmenoTechnika(o)||'—')
    +' &nbsp;&nbsp;<b>Date:</b> '+esc(den(o.terminOpravy||o.terminPozadovany))+'</p>'
  +(skoleni
    ? '<h3 style="margin:14px 0 4px;break-after:avoid;page-break-after:avoid">Training</h3><div class="box">'
      +'<div>Training date: <b>'+esc(den(o.skoleni.datum||String(o.cas.zahajeni||'').slice(0,10)))+'</b> &nbsp;&nbsp; Topic: <b>'+esc(o.skoleni.predmet||'—')+'</b></div>'
      +'<div style="margin-top:6px"><b>Participants:</b><div style="white-space:pre-wrap">'+esc(o.skoleni.ucastnici||'—')+'</div></div>'
      +'<div style="margin-top:6px"><b>Course of the training:</b><div style="white-space:pre-wrap">'+esc(o.skoleni.popis||'—')+'</div></div></div>' : '')
  +((o.cas.zahajeni||o.cas.ukonceni||hod)
    ? '<h3 style="margin:14px 0 4px;break-after:avoid;page-break-after:avoid">'+(skoleni?'Training time':'Service time')+'</h3><div class="box">Start: <b>'+esc(denCasKratce(o.cas.zahajeni))+'</b> &nbsp;&nbsp; End: <b>'+esc(denCasKratce(o.cas.ukonceni))+'</b>'
      +' &nbsp;&nbsp; Billed hours: <b>'+esc(csCislo(hod))+' h</b></div>' : '')
  +(stary
    ? '<h3 style="margin:14px 0 4px;break-after:avoid;page-break-after:avoid">Device identification</h3>'
      +'<table><thead>'+zahlaviZakazky(o.cislo,4)+'<tr><th>Device</th><th>Manufacturer</th><th>Serial number</th><th>Inventory number</th></tr></thead><tbody>'
      +o.pristroje.map(function(p){return '<tr><td>'+esc(p.nazev)+'</td><td>'+esc(p.vyrobce)+'</td><td>'+esc(p.sn)+'</td><td>'+esc(p.inv||'')+'</td></tr>';}).join('')
      +'</tbody></table>'
      +'<h3 style="margin:14px 0 4px;break-after:avoid;page-break-after:avoid">Work performed</h3>'
      +'<div class="box" style="min-height:60px;white-space:pre-wrap">'+esc(o.popisPrace||o.poznamka||'')+'</div>'
      +'<h3 style="margin:14px 0 4px;break-after:avoid;page-break-after:avoid">Spare parts used</h3>'
      +(dilyStare.length
        ? '<table><tr><th>Spare part</th><th>Serial number</th></tr>'
          +dilyStare.map(function(d){return '<tr><td>'+esc(d.nazev||'')+'</td><td>'+esc(d.sn||'')+'</td></tr>';}).join('')+'</table>'
        : '<div class="box">No spare parts were used.</div>')
    : (skoleni&&!o.pristroje.length ? ''
      : '<h3 style="margin:14px 0 4px;break-after:avoid;page-break-after:avoid">'+(skoleni?'Devices covered by the training':'Devices and work performed')+'</h3>'
      +(o.pristroje.length
        /* a table because of the header (thead), which repeats on every following page with the job number */
        ? '<table style="border:0"><thead>'+zahlaviZakazky(o.cislo,1)+'</thead><tbody>'
          +o.pristroje.map(function(p,i){return '<tr><td style="border:0;padding:0">'+oddilPristroje(p,i)+'</td></tr>';}).join('')
          +'</tbody></table>'
        : '<div class="box">No device.</div>')))
  /* legal sentences according to the order subject (4.9.0) */
  +(zakonneVety(o).length
    ? '<div class="box" style="margin-top:10px;break-inside:avoid;page-break-inside:avoid">'+zakonneVety(o).map(function(v){return '<div>'+esc(v)+'</div>';}).join('')+'</div>' : '')
  +(bezCen ? '' :
    '<h3 style="margin:14px 0 4px;break-after:avoid;page-break-after:avoid">Billing</h3>'
    +'<table><thead>'+zahlaviZakazky(o.cislo,4)+'<tr><th>Item</th><th>Quantity</th><th class="r">Unit price excl. VAT</th><th class="r">Total excl. VAT</th></tr></thead><tbody>'
      +radky.map(function(r){return '<tr style="break-inside:avoid"><td>'+esc(r[0])+'</td><td>'+esc(r[1])+'</td><td class="r">'+(r[2]===''?'':kc(r[2]))+'</td><td class="r">'+kc(r[3])+'</td></tr>';}).join('')
    +'</tbody></table>')
  /* The total and the signatures are one indivisible block: the signatures never stay
     alone on the last page without the total they belong to. */
  +'<div class="tisk-podpisy" style="break-inside:avoid;page-break-inside:avoid">'
  /* the job number on the last page too (by the total and signatures), so the page cannot be matched elsewhere */
  +'<div class="tisk-cislo-zakazky" style="text-align:right;font-size:10px;color:#555">Job no. '+esc(o.cislo)+'</div>'
  +(bezCen ? '' :
    '<table style="width:62%;margin:6px 0 0 auto">'
      +'<tr><td><b>Total excl. VAT</b></td><td class="r"><b>'+kc(s.bezDph)+'</b></td></tr>'
      +'<tr><td>VAT 21%</td><td class="r">'+kc(s.dph)+'</td></tr>'
      +'<tr><td><b>Total incl. VAT</b></td><td class="r"><b>'+kc(s.sDph)+'</b></td></tr>'
    +'</table>')
  /* Signatures: on paper for now. The boxes are also ready for a future signature
     drawn on a tablet or an image of a signature with a stamp (o.podpisy.technik /
     zakaznik → image). 4.9.0: more room for the signature, the service end date
     by the technician. */
  +'<table style="border:0;margin-top:30px"><tr style="vertical-align:top">'
    +'<td style="border:0;width:50%;padding-right:10px"><div class="box" style="min-height:130px;line-height:1.8">For the supplier (technician): <b>'+esc(jmenoTechnika(o)||'')+'</b><br>'
      +'Date: '+(o.cas.ukonceni?'<b>'+esc(den(String(o.cas.ukonceni).slice(0,10)))+'</b>':'......................')+'<br><br><br>Signature: ..............................</div></td>'
    +'<td style="border:0"><div class="box" style="min-height:130px;line-height:1.8">For the customer: ..............................<br>Date: ......................<br><br><br>Signature: ..............................</div></td>'
  +'</tr></table></div>';
  window.print();
}
