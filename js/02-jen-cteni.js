/* ================= read-only mode (4.11.0, the Viewer role) =================
   The Viewer sees the same as the manager but changes nothing. The real boundary is the server:
   it lets the viewer through only for reading and a few exceptions (KUKATKO_SMI in server.js). Here
   the only aim is that the interface does not offer what would be refused anyway:
     - form fields are locked (disabled),
     - buttons that change something are hidden,
     - a request that would change something is not even sent (jenCteniOdmitne in api()).
   The rule is “what is not listed is locked”: a new field or button is closed to the
   viewer by itself. When it should stay usable (filter, search, print,
   closing a window), it is added to the lists JC_POLE / JC_TLACITKA.              */
const TEXT_JEN_CTENI='The Viewer account is read-only — it cannot make changes.';

/* Fields that save nothing: filters, search, appearance and one's own password. */
const JC_POLE=[
  '#hledat','#f-firma','#f-druh',                                     // order list
  '#ph-stav','#ph-firma','#ph-druh','#ph-od','#ph-do','#ph-hledat',   // overview
  '#posta-firma','#p-hledat','#pz-hledat','#pz-vyrazene',             // inbox, providers, devices
  '#bt-hledat','#bt-blizici','#sk-hledat','#sk-stav','#zurnal-hledat',// inspections, stock, activity log
  '.motiv-volba input','#h-stare','#h-nove','#h-nove2','input[autocomplete=username]'   // settings: appearance and my password
].join(',');

/* Buttons that only show, filter, print, download or close. */
const JC_TLACITKA=[
  '#f-stav button','button.order','#seznam-dalsi','#f-zrusit',        // order list
  '#ph-zrusit','#ph-tisk','#ph-csv',                                  // overview
  'button.dl','#ns-btk-vse','.ns-otevri',                             // dashboard
  '[data-kand]','[data-otevri]','.k-original',                        // inbox: open, original email
  '#zpet','#tisk','#podklad-btn','#prace-sbalit','#prace-rozbalit','#prace-dalsi',   // job detail
  '#pz-zpet',                                                         // devices
  '#konzole-vstup','#h-ulozit',                                       // settings: console, my password
  '#konzole-odemknout','#konzole-odejit','#export',                   // console: lock and backup download
  '[id$="-zavrit"]','.sk-zavrit'                                      // closing dialogs
].join(',');

/* Where locking applies: the application views and dialogs. The console dialog and the
   “Sign-in expired” window stay — only one's own password is entered there. */
const JC_KDE='main input,main select,main textarea,main button,.okno input,.okno select,.okno textarea,.okno button';
const JC_MIMO='#konzole-okno,#prihlaseni-okno';

/* Requests the viewer may send (the server guards the same list). */
const JC_SMI_POSLAT=['/api/heslo','/api/konzole/vstup','/api/konzole/odchod','/api/konzole/ping','/api/prihlaseni','/api/odhlaseni'];
function jenCteniOdmitne(cesta, volby){
  if(!jenCteni()) return false;
  const metoda=String((volby&&volby.method)||'GET').toUpperCase();
  if(metoda==='GET' || metoda==='HEAD') return false;
  return JC_SMI_POSLAT.indexOf(String(cesta).split('?')[0])<0;
}

let JC_HLIDAC=null, JC_CEKA=false;
function zamkniProCteni(){
  JC_CEKA=false;
  if(!jenCteni()) return;
  document.querySelectorAll(JC_KDE).forEach(function(el){
    if(el.closest(JC_MIMO)) return;
    if(el.matches(el.tagName==='BUTTON' ? JC_TLACITKA : JC_POLE)) return;
    if(!el.disabled) el.disabled=true;
    if(!el.dataset.jc) el.dataset.jc='1';
  });
}
/* Called after sign-in (nastavPravaUI). The views are redrawn continuously,
   so the lock watches page changes and locks newly rendered elements too —
   even those the application has unlocked again by itself. */
function zapniJenCteni(){
  document.body.classList.toggle('jen-cteni', jenCteni());
  if(!jenCteni()){ if(JC_HLIDAC){ JC_HLIDAC.disconnect(); JC_HLIDAC=null; } return; }
  if(!JC_HLIDAC){
    JC_HLIDAC=new MutationObserver(function(){
      if(JC_CEKA) return;
      JC_CEKA=true;
      setTimeout(zamkniProCteni,0);
    });
    JC_HLIDAC.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled']});
  }
  zamkniProCteni();
}
