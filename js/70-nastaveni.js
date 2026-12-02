/* 70-nastaveni.js — the user's own settings (since 4.8.0): my account, password change,
   entry to the Manager console. Manager-only things are in 72-konzole.js.
   Part of the Service records application. All files in the js/ folder
   share one global scope and load in the order of the number in their name. */

/* ---------- collapsible sections (also for the console) ---------- */
/* The console has long cards that are visited only now and then.
   That is why they are collapsed and expand on click. We remember
   which ones were expanded so they do not close again after saving and redrawing. */
const OTEVRENE_SEKCE={};
function sekce(id,titulek,obsah,poznamka){
  return '<details class="card sekce" data-sekce="'+esc(id)+'"'+(OTEVRENE_SEKCE[id]?' open':'')+'>'
    +'<summary>'+esc(titulek)
      +(poznamka?'<span class="sekce-poznamka">'+esc(poznamka)+'</span>':'')
    +'</summary>'
    +'<div class="sekce-telo">'+obsah+'</div></details>';
}
function napojSekce(){
  document.querySelectorAll('details[data-sekce]').forEach(function(d){
    d.addEventListener('toggle',function(){OTEVRENE_SEKCE[d.dataset.sekce]=d.open;});
  });
}

function popisRole(r){
  return {admin:'Admin — highest permissions, only one',
          kukatko:'Viewer — sees everything, changes nothing',
          spravce:'Manager — sees and may do everything',
          prijem:'Office — orders and registry',
          technik:'Technician — only their own jobs'}[r]||r;
}

/* ---------- appearance: light / dark (4.10.0, choice stored in this browser, js/motiv.js) ---------- */
const MOTIVY=[['system','Match device'],['svetly','Light'],['tmavy','Dark']];
function motivKartaHtml(){
  const v=(typeof motivVolba==='function')?motivVolba():'system';
  const podpora=(typeof motivPodporovan==='function')&&motivPodporovan();
  return '<div class="card"><h3 style="margin-top:0" id="motiv-nadpis">Appearance</h3>'
    +'<div class="pick motiv-volba" role="radiogroup" aria-labelledby="motiv-nadpis">'
    +MOTIVY.map(m=>'<label><input type="radio" name="motiv" value="'+m[0]+'"'+(m[0]===v?' checked':'')+(podpora?'':' disabled')+'> '+m[1]+'</label>').join('')
    +'</div>'
    +'<div class="hint">'+(podpora
      ? '“Match device” switches between light and dark appearance according to your phone or computer settings. The choice applies only in this browser.'
      : 'This browser does not support the dark appearance, so the app stays light. Updating the browser may help.')+'</div>'
  +'</div>';
}
function napojMotiv(){
  document.querySelectorAll('input[name="motiv"]').forEach(r=>{ r.onchange=()=>{ if(r.checked) nastavMotiv(r.value); }; });
}

/* ---------- settings ---------- */
function renderNastaveni(){
  $('#v-nastaveni').innerHTML=
   '<h2>Settings</h2><p class="sub">Your account and password.'
    +(jeTechnik()?'':' Rates, the company header and other shared settings are in the Manager console.')+'</p>'
  +'<div class="card"><h3 style="margin-top:0">My account</h3>'
    +'<dl class="ucet-udaje"><dt>Name</dt><dd>'+esc(JA.jmeno||'—')+'</dd>'
      +'<dt>Email</dt><dd>'+esc(JA.email)+'</dd>'
      +'<dt>Role</dt><dd>'+esc(popisRole(JA.role))+'</dd>'
      +'</dl>'
    +'<div class="hint">Name and role are changed by the Manager.</div>'
  +'</div>'
  +motivKartaHtml()
  +'<div class="card"><h3 style="margin-top:0">Change password</h3>'
    +'<form id="heslo-formular" novalidate>'
      /* hidden account name — the browser's password manager recognises which account the password belongs to */
      +'<input type="email" autocomplete="username" value="'+esc(JA.email)+'" hidden>'
      +'<div class="row"><div class="field"><label for="h-stare">Current password</label><input type="password" id="h-stare" autocomplete="current-password"></div></div>'
      +'<div class="row"><div class="field"><label for="h-nove">New password</label><input type="password" id="h-nove" autocomplete="new-password"></div>'
        +'<div class="field"><label for="h-nove2">New password again</label><input type="password" id="h-nove2" autocomplete="new-password"></div></div>'
      +'<div class="hint">The new password must be at least 8 characters long. You will then have to sign in again on your other devices.</div>'
      +'<div id="h-hlaska" class="heslo-hlaska" role="alert"></div>'
      +'<div class="btns"><button class="btn" id="h-ulozit" type="submit">Save password</button></div>'
    +'</form>'
  +'</div>'
  +(jeTechnik()?'':'<div class="card karta-konzole"><h3 style="margin-top:0">Manager console</h3>'
    +'<p class="hint" style="margin-top:0">'+(jeSpravce()
        ? 'Rates, notifications, company header, users, mailbox, backups and the activity log.'
        : 'Rates, notifications, company header and backup download.')
      +' On entry you enter your password again. The console locks after 15 minutes of inactivity, after an hour at the latest, and also when you leave it.</p>'
    +'<div class="btns"><button class="btn" id="konzole-vstup" type="button">Enter the Manager console</button></div>'
  +'</div>');
  napojMotiv();
  $('#heslo-formular').onsubmit=function(e){ e.preventDefault(); ulozNoveHeslo(); };
  const kv=$('#konzole-vstup');
  if(kv) kv.onclick=vstupDoKonzole;
}

/* ---------- changing your own password ---------- */
async function ulozNoveHeslo(){
  const hl=document.getElementById('h-hlaska');
  const stare=document.getElementById('h-stare').value;
  const nove=document.getElementById('h-nove').value;
  const nove2=document.getElementById('h-nove2').value;
  hl.style.color='var(--red)';
  if(!stare){ hl.textContent='Enter your current password.'; return; }
  if(nove.length<8){ hl.textContent='The new password must be at least 8 characters long.'; return; }
  if(nove!==nove2){ hl.textContent='The new passwords do not match — a typo?'; return; }
  const tl=document.getElementById('h-ulozit');
  tl.disabled=true; hl.style.color='var(--ink-soft)'; hl.textContent='Saving…';
  try{
    await api('/api/heslo',{method:'POST',body:JSON.stringify({stare:stare,nove:nove})});
    ['h-stare','h-nove','h-nove2'].forEach(function(i){ document.getElementById(i).value=''; });
    KONZOLE_DO=0; zastavOdpocet();   // the server locked the console on the password change
    hl.style.color='var(--green)'; hl.textContent='Password changed.';
    toast('Password changed. You will have to sign in again on your other devices.');
  }catch(e){ hl.style.color='var(--red)'; hl.textContent=e.message; }
  tl.disabled=false;
}
