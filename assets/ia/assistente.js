/* Assistente IA locale di SecretVolution.
   Il modello gira nel browser del visitatore (WebGPU), si scarica solo su richiesta
   e le domande non lasciano il dispositivo. Senza WebGPU restano le risposte guidate. */
(function(){
'use strict';
var WA='https://wa.me/393714556057?text=';
var LS='sv-ia-modello';
var MODELLI={
  grande:{nome:'Qwen3.5 2B',id:'Qwen3.5-2B',peso:'circa 1,3 GB',vram:2300},
  piccolo:{nome:'Qwen3.5 0.8B',id:'Qwen3.5-0.8B',peso:'circa 550 MB',vram:1700}
};
var box=document.querySelector('.diag');
if(!box)return;
var msgs=document.getElementById('msgs'),ta=document.getElementById('q'),bar,panel;
var worker=null,stato='spento',scelto=null,kb=null,inCorso=null;

function esc(s){var d=document.createElement('div');d.textContent=s;return d.innerHTML}
function el(tag,cls,html){var e=document.createElement(tag);if(cls)e.className=cls;if(html!=null)e.innerHTML=html;return e}
function mobile(){return matchMedia('(pointer:coarse)').matches&&Math.min(screen.width,screen.height)<820}

/* ---------- interfaccia ---------- */
bar=el('div','ia-bar');
box.insertBefore(bar,box.querySelector('.diag-h').nextSibling);
panel=el('div','ia-panel');panel.hidden=true;
box.insertBefore(panel,bar.nextSibling);

function disegnaBarra(){
  if(stato==='pronto'){
    bar.innerHTML='<span class="ia-dot on"></span><span><b>Assistente IA locale attivo</b> · '+esc(scelto.nome)+' sul tuo dispositivo</span><button type="button" class="ia-link" data-a="off">Torna alle risposte guidate</button>';
  }else{
    var gia=localStorage.getItem(LS);
    bar.innerHTML='<span class="ia-dot"></span><span>Risposte guidate</span><button type="button" class="ia-link" data-a="apri">'+(gia?'Riattiva l\u2019assistente IA locale':'Prova l\u2019assistente IA locale')+'</button>';
  }
}
bar.addEventListener('click',function(e){
  var a=e.target.closest('[data-a]');if(!a)return;
  if(a.dataset.a==='apri')apri();
  if(a.dataset.a==='off')spegni();
});
panel.addEventListener('click',function(e){
  var a=e.target.closest('[data-a]');if(!a)return;
  if(a.dataset.a==='carica')carica();
  if(a.dataset.a==='chiudi'){panel.hidden=true}
  if(a.dataset.a==='ferma')ferma();
});

async function scegli(){
  if(!('gpu' in navigator))return {errore:'nogpu'};
  var ad=null;try{ad=await navigator.gpu.requestAdapter({powerPreference:'high-performance'})}catch(e){}
  if(!ad)return {errore:'nogpu'};
  var f16=ad.features&&ad.features.has('shader-f16');
  var mem=navigator.deviceMemory||8;
  var base=(mobile()||mem<=4)?MODELLI.piccolo:MODELLI.grande;
  return Object.assign({},base,{model:base.id+(f16?'-q4f16_1-MLC':'-q4f32_1-MLC'),f16:f16});
}

async function apri(){
  if(stato==='carico'){panel.hidden=false;return}
  panel.hidden=false;
  panel.innerHTML='<p class="ia-t">Controllo il tuo browser…</p>';
  scelto=await scegli();
  if(scelto.errore){
    panel.innerHTML='<p class="ia-t"><b>Il tuo browser non può far girare il modello</b></p><p>Serve WebGPU, disponibile nelle versioni recenti di Chrome ed Edge su computer, di Safari su Mac e iPhone aggiornati e di Chrome su Android. Le risposte guidate funzionano comunque.</p><div class="ia-act"><button type="button" class="btn sm ghost" data-a="chiudi">Ho capito</button></div>';
    return;
  }
  var gia=localStorage.getItem(LS)===scelto.model;
  panel.innerHTML=
    '<p class="ia-t"><b>Assistente IA locale</b> <span class="ia-tag">beta</span></p>'+
    '<p>Un modello open source ('+esc(scelto.nome)+') gira <b>dentro il tuo browser</b>: le domande non vengono inviate a nessun server, nemmeno a me.</p>'+
    '<ul class="ia-l">'+
      (gia?'<li>Il modello è già sul tuo dispositivo: si avvia senza riscaricarlo.</li>'
          :'<li>Al primo avvio scarica <b>'+scelto.peso+'</b> una sola volta, poi resta nella cache del browser.</li>')+
      (mobile()?'<li>Sei da telefono: meglio con il Wi-Fi, e il telefono può scaldarsi.</li>':'<li>Serve una scheda grafica recente; sui computer più vecchi può essere lento.</li>')+
      '<li>Risponde solo sui temi del sito e può sbagliare: per decisioni importanti scrivimi.</li>'+
    '</ul>'+
    '<div class="ia-act"><button type="button" class="btn sm" data-a="carica">'+(gia?'Avvia l\u2019assistente':'Scarica e avvia ('+scelto.peso+')')+'</button><button type="button" class="btn sm ghost" data-a="chiudi">Non ora</button></div>'+
    '<p class="note">I file del modello arrivano da Hugging Face e GitHub, come qualsiasi download. Dettagli nella <a href="/privacy/">privacy</a>.</p>';
}

function carica(){
  if(stato==='carico')return;
  stato='carico';
  panel.innerHTML='<p class="ia-t"><b>Preparo l\u2019assistente</b></p><div class="ia-prog"><i style="width:0%"></i></div><p class="ia-st">Avvio…</p><div class="ia-act"><button type="button" class="btn sm ghost" data-a="ferma">Interrompi</button></div>';
  try{worker=new Worker('/assets/ia/motore.js')}catch(e){errore('Il browser ha bloccato l\u2019avvio del modello.');return}
  worker.onmessage=ricevi;
  worker.onerror=function(){errore('Il modello non si è avviato.')};
  worker.postMessage({type:'load',model:scelto.model});
  caricaConoscenza();
}
function ferma(){
  if(worker){worker.terminate();worker=null}
  stato='spento';panel.hidden=true;disegnaBarra();
}
function spegni(){
  if(worker){worker.terminate();worker=null}
  stato='spento';disegnaBarra();
  ta.placeholder='Scrivi il problema della tua azienda…';
}
function errore(m){
  if(worker){worker.terminate();worker=null}
  stato='spento';disegnaBarra();
  panel.hidden=false;
  panel.innerHTML='<p class="ia-t"><b>Non sono riuscito ad avviare il modello</b></p><p>'+esc(m)+' Le risposte guidate funzionano comunque.</p><div class="ia-act"><button type="button" class="btn sm ghost" data-a="chiudi">Chiudi</button></div>';
}

function ricevi(e){
  var m=e.data||{};
  if(m.type==='progress'){
    var p=Math.round((m.progress||0)*100);
    var i=panel.querySelector('.ia-prog i'),s=panel.querySelector('.ia-st');
    if(i)i.style.width=p+'%';
    if(s)s.textContent=testoProgresso(m.text,p);
  }else if(m.type==='ready'){
    stato='pronto';localStorage.setItem(LS,scelto.model);
    panel.hidden=true;disegnaBarra();
    ta.placeholder='Chiedi all\u2019assistente (gira sul tuo dispositivo)…';
    ta.focus();
  }else if(m.type==='token'){
    if(inCorso)inCorso.corpo.innerHTML=formatta(m.text);
    msgs.scrollTop=msgs.scrollHeight;
  }else if(m.type==='done'){
    if(inCorso){if(m.text.trim())inCorso.corpo.innerHTML=formatta(m.text);chiudiRisposta(m.text);inCorso=null}
  }else if(m.type==='error'){
    if(stato==='carico'){errore(spiega(m.message))}
    else if(inCorso){inCorso.corpo.innerHTML='<p>'+esc('Qualcosa è andato storto nella risposta. Riprova o scrivimi su WhatsApp.')+'</p>';chiudiRisposta('');inCorso=null}
  }
}
function testoProgresso(t,p){
  t=t||'';
  var mb=t.match(/(\d+)MB fetched/);
  if(/Fetching|fetched|Loading model from cache/i.test(t))return (mb?'Scaricati '+mb[1]+' MB · ':'Scarico il modello · ')+p+'%';
  if(/shader|GPU|Loading GPU/i.test(t))return 'Preparo la scheda grafica… '+p+'%';
  return 'Avvio… '+p+'%';
}
function spiega(m){
  if(/shader-f16/i.test(m))return 'Il browser non supporta i calcoli a 16 bit.';
  if(/memory|OOM|allocation|device lost/i.test(m))return 'La memoria della scheda grafica non basta per questo modello.';
  if(/fetch|network|Failed to fetch/i.test(m))return 'Il download si è interrotto: controlla la connessione.';
  if(/quota|storage/i.test(m))return 'Non c\u2019è abbastanza spazio libero per salvare il modello.';
  return 'Errore tecnico ('+m.slice(0,140)+').';
}

/* ---------- conoscenza dal sito ---------- */
function caricaConoscenza(){
  if(kb)return;
  kb=[];
  Promise.all(['/llms-full.txt','/assets/ia/conoscenza.txt'].map(function(u){return fetch(u).then(function(r){return r.ok?r.text():''}).catch(function(){return ''})}))
  .then(function(t){
    t.join('\n').split(/\n(?=## )/).forEach(function(s){
      s=s.trim();if(s.indexOf('## ')!==0)return;
      var tit=s.split('\n')[0].slice(3),url=(s.match(/URL: (\S+)/)||[])[1]||'';
      kb.push({t:tit,u:url,x:s.replace(/^##.*\n/,'').replace(/URL: \S+\n?/,'').trim(),k:parole(s)});
    });
  });
}
var STOP='il lo la i gli le un una uno di da in con su per tra fra e o ma che chi non è sono come cosa mi ti si ci vi del della dei delle al alla ai alle nel nella nei sul sulla posso devo può fare mio mia miei nostra nostro ho hai ha abbiamo quali quale quanto dove quando anche più se'.split(' ');
function parole(s){
  return (s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').match(/[a-z0-9]{3,}/g)||[])
    .filter(function(w){return STOP.indexOf(w)<0}).map(function(w){return w.slice(0,6)});
}
function contesto(q){
  var qk=parole(q);
  var sc=kb.map(function(d,i){
    var s=0,tk=parole(d.t);
    qk.forEach(function(w){if(d.k.indexOf(w)>=0)s+=1;if(tk.indexOf(w)>=0)s+=2});
    return {d:d,s:s,i:i};
  }).sort(function(a,b){return b.s-a.s});
  var top=sc.length?sc[0].s:0;
  var scelti=sc.filter(function(x){return x.s>0&&x.s>=top*0.6}).slice(0,2);
  var chi=kb.filter(function(d){return /Chi è Francesco/.test(d.t)})[0];
  var out=[],len=0;
  if(chi&&scelti.every(function(x){return x.d!==chi}))scelti.push({d:chi});
  scelti.forEach(function(x){
    var t='### '+x.d.t+'\nPagina: '+x.d.u+'\n'+x.d.x;
    if(len+t.length>4200)t=t.slice(0,Math.max(0,4200-len));
    if(t){out.push(t);len+=t.length}
  });
  return {testo:out.join('\n\n'),fonti:scelti.map(function(x){return x.d}).filter(function(d){return d.u})};
}

var SISTEMA='Sei l\u2019assistente del sito SecretVolution di Francesco Gasparinetti, consulente AI per PMI italiane. '+
 'Rispondi sempre in italiano, dando del tu, in modo concreto e breve: al massimo 120 parole, frasi semplici, eventualmente un elenco puntato. '+
 'Usa solo le informazioni del CONTESTO. Se la risposta non c\u2019è, dillo con onestà e suggerisci di scrivere a Francesco. '+
 'Non inventare prezzi, clienti, numeri, scadenze di legge o servizi. Non dare consulenza legale: per GDPR e AI Act ricorda che la verifica va fatta con un avvocato o un DPO. '+
 'Non chiedere dati personali. Se la domanda non riguarda l\u2019AI in azienda o SecretVolution, rispondi gentilmente che puoi aiutare solo su questi temi.';

/* ---------- domanda e risposta ---------- */
function chiedi(txt){
  if(stato!=='pronto'||inCorso)return false;
  var w=document.getElementById('welcome');if(w)w.style.display='none';
  var u=el('div','b u');u.textContent=txt;msgs.appendChild(u);
  var a=el('div','b a ia-r');
  var corpo=el('div','ia-c','<p class="ia-wait">Sto pensando sul tuo dispositivo…</p>');
  var stop=el('button','ia-stop','Ferma');stop.type='button';
  stop.onclick=function(){if(worker)worker.postMessage({type:'stop'})};
  a.appendChild(corpo);a.appendChild(stop);msgs.appendChild(a);msgs.scrollTop=msgs.scrollHeight;
  ta.value='';
  var c=contesto(txt);
  inCorso={a:a,corpo:corpo,stop:stop,q:txt,fonti:c.fonti};
  worker.postMessage({type:'ask',messages:[
    {role:'system',content:SISTEMA+'\n\nCONTESTO:\n'+(c.testo||'(nessuna informazione specifica trovata)')},
    {role:'user',content:txt.slice(0,800)}
  ]});
  return true;
}
function chiudiRisposta(testo){
  var r=inCorso;r.stop.remove();
  if(!testo.trim())r.corpo.innerHTML='<p>Non ho una risposta utile su questo. Scrivimi due righe su WhatsApp e ti rispondo io.</p>';
  var wa=WA+encodeURIComponent('Ciao Francesco, ho chiesto all\u2019assistente del sito: '+r.q.slice(0,400));
  var f=el('div','cta');
  var vista={};
  r.fonti.slice(0,1).forEach(function(d){
    var p=d.u.replace('https://secretvolution.com','')||'/';
    if(vista[p]||p==='/'||p==='/privacy/')return;vista[p]=1;
    f.insertAdjacentHTML('beforeend','<a class="btn sm ghost" href="'+esc(p)+'">'+esc(d.t.length>34?'Leggi la guida':d.t)+'</a>');
  });
  f.insertAdjacentHTML('beforeend','<a class="btn sm" target="_blank" rel="noopener" href="'+wa+'">Parlane con Francesco</a>');
  r.a.appendChild(f);
  r.a.appendChild(el('p','ia-disc','Risposta generata da un modello IA sul tuo dispositivo: può contenere errori.'));
  msgs.scrollTop=msgs.scrollHeight;
}
function formatta(t){
  t=t.replace(/<think>[\s\S]*?(<\/think>|$)/g,'').trim();
  var righe=esc(t).split('\n'),out='',lista=false;
  righe.forEach(function(r){
    r=r.replace(/\*\*(.+?)\*\*/g,'<b>$1</b>')
       .replace(/https:\/\/secretvolution\.com(\/[\w\-\/#]*)?/g,function(m,p){return '<a href="'+(p||'/')+'">'+m.replace('https://','')+'</a>'});
    var li=r.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)/);
    if(li){if(!lista){out+='<ul>';lista=true}out+='<li>'+li[1]+'</li>';return}
    if(lista){out+='</ul>';lista=false}
    if(r.trim())out+='<p>'+r.replace(/^#+\s*/,'')+'</p>';
  });
  if(lista)out+='</ul>';
  return out||'<p class="ia-wait">Sto pensando sul tuo dispositivo…</p>';
}

window.SVIA={attivo:function(){return stato==='pronto'},occupato:function(){return !!inCorso},chiedi:chiedi};
disegnaBarra();
})();
