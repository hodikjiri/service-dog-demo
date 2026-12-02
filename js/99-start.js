/* 99-start.js — wiring up events and starting the application
   Part of the Service dog application. All files in the js/ folder
   share one global scope and are loaded in the order given by the number in their name. */

/* ---------- start ---------- */
document.addEventListener('click',function(e){
  const b=e.target.closest('.order');
  if(b) otevri(b.dataset.id);
});
document.getElementById('pr-tlacitko').onclick=prihlas;
['pr-email','pr-heslo'].forEach(function(id){
  document.getElementById(id).addEventListener('keydown',function(e){ if(e.key==='Enter') prihlas(); });
});
document.getElementById('pr-zapomenute').onclick=function(){ ukazObnovuHesla(1); };
document.getElementById('ob-tlacitko').onclick=potvrdObnovu;
document.getElementById('ob-mam-kod').onclick=function(){ ukazObnovuHesla(2); };
document.getElementById('ob-znovu').onclick=function(){ ukazObnovuHesla(1); };
document.getElementById('ob-zpet').onclick=function(){ zpetNaPrihlaseni(); };
['ob-email','ob-kod','ob-heslo','ob-heslo2'].forEach(function(id){
  document.getElementById(id).addEventListener('keydown',function(e){ if(e.key==='Enter') potvrdObnovu(); });
});
if(document.body) pripojGlobalniDrop();
else document.addEventListener('DOMContentLoaded',pripojGlobalniDrop);

/* Manager console (4.8.0): a password dialog, reporting work in the console, locking when the tab is closed.
   Esc and Tab in the dialog are handled by the shared code (00-spolecne.js), Enter in the field submits the form. */
document.getElementById('konzole-formular').addEventListener('submit',function(e){ e.preventDefault(); odemkniKonzoli(); });
document.getElementById('ko-zrusit').onclick=zrusVstupDoKonzole;
document.getElementById('konzole-okno').addEventListener('click',function(e){
  if(e.target===this) zrusVstupDoKonzole();
});
['input','click'].forEach(function(u){ document.getElementById('v-konzole').addEventListener(u,konzoleAktivita); });
window.addEventListener('pagehide',odchodPriZavreni);
pripojSpolecnaNaslouchani();

/* Sign-out: first unsaved changes in the detail and forms are guarded, then also the change queue
   that has not reached the server because of a connection outage. */
async function odhlasSe(){
  BEZ_OCHRANY_ODCHODU=true;
  smazRozepsane();
  try{ await fetch('/api/odhlaseni',{method:'POST',credentials:'same-origin'}); }catch(e){}
  location.reload();
}
function ptejSeNaOdhlaseni(){
  function zavri(){ zavriDialog(document.getElementById('odhlasit-okno')); }
  ukazDialog({id:'odhlasit-okno', predpona:'odhlasit', titulek:'Unsaved changes',
    text:'<p>Some changes are not on the server yet. Do you really want to sign out?</p>',
    zavri:zavri, vychozi:'odhlasit-zustat',
    tlacitka:[
      {id:'odhlasit-ulozit', text:'Try saving first', akce:async function(){
        this.disabled=true;
        try{ await uloz(); }catch(e){ this.disabled=false; return; }   // the failure message was already shown by uloz()
        zavri(); odhlasSe();
      }},
      {id:'odhlasit-ano', text:'Sign out anyway', trida:'danger', akce:function(){ zavri(); odhlasSe(); }},
      {id:'odhlasit-zustat', text:'Stay signed in', trida:'quiet', akce:zavri}
    ]});
}
document.getElementById('odhlasit').onclick=function(){
  strazOdchodu(function(){
    if(nekoKUlozeni() || ULOZ_BEZI) ptejSeNaOdhlaseni(); else odhlasSe();
  });
};
document.querySelectorAll('nav button').forEach(function(b){
  b.onclick=function(){ strazOdchodu(function(){ prejdiNa(b); }); };
});
function prejdiNa(b){
  {
    const v=b.dataset.view;
    if(v==='nastenka')renderNastenka();
    if(v==='seznam')renderSeznam();
    if(v==='prehled')renderPrehled();
    if(v==='nova')renderNova();
    if(v==='mail')renderMail();
    if(v==='poskytovatele')renderPoskytovatele();
    if(v==='pristroje')renderPristroje();
    if(v==='sklad')renderSklad();
    if(v==='btk')renderBtk();
    if(v==='nastaveni')renderNastaveni();
    prepni(v);
  }
}
async function spustAplikaci(){
  await nacti();
  S.objednavky=S.objednavky||[];S.seq=S.seq||{};S.poskytovatele=S.poskytovatele||[];
  nastavPravaUI();
  document.getElementById('prihlaseni').style.display='none';
  document.getElementById('aplikace').style.display='';
  obnovDatalisty();

  if(jeTechnik()){
    /* A technician has only the list of their own jobs — nothing else is prepared. */
    renderSeznam(); prepni('seznam');
    spustObnovu();
    ukazHlaskuPoNacteni();
    return;
  }

  /* The very first run: the default list of hospitals. If two people
     signed in at once, the server will not create the same hospital twice (4.5). */
  if(!S.poskytovatele.length && !jenCteni()){
    nactiVychoziPoskytovatele(false).forEach(oznacPoskytovatele); doplnKmVsem(false);
    try{ await uloz(); }catch(e){}
  }
  pripravRozsireni();
  /* Settings are only my account and password; the console is drawn only after unlocking with the password (4.8.0). */
  renderSeznam();renderNova();renderNastaveni();
  renderNastenka(); prepni('nastenka');
  ukazPocetKandidatu();
  spustObnovu();
  ukazHlaskuPoNacteni();
}

/* at the start we find out whether the user is signed in */
(async function(){
  try{ await api('/api/ja'); await spustAplikaci(); }
  catch(e){
    zobrazPrihlaseni();
    /* the server is not responding — so that the person does not look for an error in the password */
    if(e && e.sit) document.getElementById('pr-chyba').textContent=e.message;
  }
})();
