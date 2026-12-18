/* Assistente IA di SecretVolution.
   Le domande vanno al server di SecretVolution (modello open source con Ollama, in UE),
   non a servizi di terzi. Se il server non risponde, il box torna alle risposte guidate. */
(function(){
'use strict';
var me=document.currentScript;
var API=(me&&me.dataset.api)||'https://ia.secretvolution.com';
var WA='https://wa.me/393714556057?text=';
var box=document.querySelector('.diag');
if(!box)return;
var msgs=document.getElementById('msgs'),ta=document.getElementById('q');
var modo=sessionStorage.getItem('sv-ia-modo')||'ia';  // 'ia' | 'guidate'
var giu=false;          // server non raggiungibile in questa visita
var storia=[];          // ultimi scambi, solo in memoria
var inCorso=null;

function esc(s){var d=document.createElement('div');d.textContent=s;return d.innerHTML}
function el(tag,cls,html){var e=document.createElement(tag);if(cls)e.className=cls;if(html!=null)e.innerHTML=html;return e}

var bar=el('div','ia-bar');
box.insertBefore(bar,box.querySelector('.diag-h').nextSibling);
function disegna(){
  if(modo==='ia'&&!giu){
    bar.innerHTML='<span class="ia-dot on"></span><span><b>Assistente IA</b> · modello open source sul server di SecretVolution</span><button type="button" class="ia-link" data-a="guidate">Usa le risposte guidate</button>';
    ta.placeholder='Chiedi all\u2019assistente, per esempio: come velocizzo i preventivi?';
  }else{
    bar.innerHTML='<span class="ia-dot"></span><span>Risposte guidate'+(giu?' · assistente IA non disponibile ora':'')+'</span>'+(giu?'':'<button type="button" class="ia-link" data-a="ia">Usa l\u2019assistente IA</button>');
    ta.placeholder='Scrivi il problema della tua azienda…';
  }
}
bar.addEventListener('click',function(e){
  var a=e.target.closest('[data-a]');if(!a)return;
  modo=a.dataset.a;sessionStorage.setItem('sv-ia-modo',modo);disegna();ta.focus();
});

function chiedi(txt){
  if(inCorso)return;
  var w=document.getElementById('welcome');if(w)w.style.display='none';
  var u=el('div','b u');u.textContent=txt;msgs.appendChild(u);
  var a=el('div','b a ia-r'),corpo=el('div','ia-c','<p class="ia-wait">Sto scrivendo la risposta…</p>');
  var stop=el('button','ia-stop','Ferma');stop.type='button';
  a.appendChild(corpo);a.appendChild(stop);msgs.appendChild(a);msgs.scrollTop=msgs.scrollHeight;
  ta.value='';
  var ctrl=new AbortController();
  stop.onclick=function(){ctrl.abort()};
  inCorso={a:a,corpo:corpo,stop:stop,q:txt};
  var invio=storia.concat([{role:'user',content:txt.slice(0,800)}]).slice(-5);
  var testo='',fonti=[];
  var lento=setTimeout(function(){if(!testo)corpo.innerHTML='<p class="ia-wait">Ci vuole qualche secondo: il modello gira su un server nostro, senza servizi esterni…</p>'},6000);
  fetch(API+'/chiedi',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messaggi:invio}),signal:ctrl.signal,credentials:'omit',referrerPolicy:'no-referrer'})
  .then(function(r){
    if(!r.ok)return r.json().catch(function(){return {}}).then(function(j){var e=new Error(j.errore||'');e.stato=r.status;throw e});
    try{fonti=JSON.parse(decodeURIComponent(r.headers.get('X-Fonti')||'[]'))}catch(e){}
    var rd=r.body.getReader(),dec=new TextDecoder();
    function passo(){return rd.read().then(function(x){
      if(x.done)return;
      testo+=dec.decode(x.value,{stream:true});
      corpo.innerHTML=formatta(testo);msgs.scrollTop=msgs.scrollHeight;
      return passo();
    })}
    return passo();
  })
  .then(function(){
    clearTimeout(lento);
    if(!testo.trim())corpo.innerHTML='<p>Non ho una risposta utile su questo. Scrivimi due righe su WhatsApp e ti rispondo io.</p>';
    else storia=invio.concat([{role:'assistant',content:testo.slice(0,1200)}]).slice(-4);
    chiudi(fonti);
  })
  .catch(function(e){
    clearTimeout(lento);
    if(e.name==='AbortError'){if(testo.trim())storia=invio.concat([{role:'assistant',content:testo.slice(0,1200)}]).slice(-4);chiudi(fonti);return}
    if(e.stato===429||e.stato===503){corpo.innerHTML='<p>'+esc(e.message)+'</p>';chiudi([]);return}
    // server non raggiungibile: risposta guidata al posto dell'IA
    a.remove();u.remove();inCorso=null;giu=true;disegna();
    if(window.SVGuidate)window.SVGuidate(txt);
  });
}
function chiudi(fonti){
  var r=inCorso;if(!r)return;inCorso=null;r.stop.remove();
  var f=el('div','cta'),d=(fonti||[])[0];
  if(d&&d.u){var p=d.u.replace('https://secretvolution.com','')||'/';if(p!=='/'&&p.charAt(0)==='/')f.insertAdjacentHTML('beforeend','<a class="btn sm ghost" href="'+esc(p)+'">Leggi la guida</a>')}
  f.insertAdjacentHTML('beforeend','<a class="btn sm" target="_blank" rel="noopener" href="'+WA+encodeURIComponent('Ciao Francesco, ho chiesto all\u2019assistente del sito: '+r.q.slice(0,400))+'">Parlane con Francesco</a>');
  r.a.appendChild(f);
  r.a.appendChild(el('p','ia-disc','Risposta generata da un modello IA: può contenere errori.'));
  msgs.scrollTop=msgs.scrollHeight;
}
function formatta(t){
  t=t.replace(/<think>[\s\S]*?(<\/think>|$)/g,'').trim();
  var out='',lista=false;
  esc(t).split('\n').forEach(function(r){
    r=r.replace(/\*\*(.+?)\*\*/g,'<b>$1</b>')
       .replace(/https:\/\/secretvolution\.com(\/[\w\-\/#]*)?/g,function(m,p){return '<a href="'+(p||'/')+'">'+m.replace('https://','')+'</a>'});
    var li=r.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)/);
    if(li){if(!lista){out+='<ul>';lista=true}out+='<li>'+li[1]+'</li>';return}
    if(lista){out+='</ul>';lista=false}
    if(r.trim())out+='<p>'+r.replace(/^#+\s*/,'')+'</p>';
  });
  if(lista)out+='</ul>';
  return out||'<p class="ia-wait">Sto scrivendo la risposta…</p>';
}

window.SVIA={attivo:function(){return modo==='ia'&&!giu},occupato:function(){return !!inCorso},chiedi:chiedi};
disegna();
})();
