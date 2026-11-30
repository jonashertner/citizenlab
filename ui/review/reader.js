(()=>{
'use strict';
const all=__LABELS__;
const $=id=>document.getElementById(id);
const el=(tag,cls='',value='')=>{const n=document.createElement(tag);if(cls)n.className=cls;if(value)n.textContent=value;return n;};
let lang=reviewEntry.lang;
if(!Object.hasOwn(all,lang)){const nav=(navigator.language||'de').split('-')[0].toLowerCase();lang=Object.hasOwn(all,nav)?nav:'de';}
let day=Number.isInteger(reviewEntry.day)&&reviewEntry.day>=1&&reviewEntry.day<=24?reviewEntry.day:0;
let data=null,mode='checking',epoch=0,timer=0,inFlight=null,deadline=0;
const t=k=>all[lang][k];
function setURL(push){
 const u=new URL(location.pathname,location.origin);
 u.searchParams.set('lang',lang);if(day)u.searchParams.set('day',String(day));
 history[push?'pushState':'replaceState'](null,'',u);
}
const paintings = {'04':'schulzeitung','05':'velokamera','10':'schulzirkus','15':'sankt-galler-globus',
 '16':'spielstrasse','17':'biberweg','20':'torentscheid'};
function imageURL(raw) {
 const url = new URL(raw, location.origin);
 if(url.username || url.password || url.search || url.hash) throw Error('invalid artwork');
 const numbered = /^\/review\/art\/(\d{2})\.webp$/.exec(url.pathname);
 if(url.origin === location.origin && numbered && Object.hasOwn(paintings, numbered[1]))
  return '/illustrations/' + paintings[numbered[1]] + '.webp';
 if((url.origin === location.origin || url.origin === 'https://citizenlab.ch') &&
     /^\/illustrations\/[a-z0-9-]+\.webp$/.test(url.pathname)) return url.pathname;
 throw Error('invalid artwork');
}
function hideLightbox(){
 if($('lightbox').open)$('lightbox').close();
 $('large').removeAttribute('src');$('large').alt='';
}
function texts(){
 document.documentElement.lang=lang; document.title='Citizenlab · '+t('private');
 $('language').value=lang;$('language-label').textContent=t('language');$('language').setAttribute('aria-label',t('language'));
 $('private-mark').textContent=t('private');$('gate-title').textContent=t('private');$('logout').textContent=t('logout');$('retry').textContent=t('retry');$('dismiss').textContent=t('close');
 $('lightbox').setAttribute('aria-label',t('enlarge'));$('book').setAttribute('aria-label',t('overview'));$('status').textContent=t(mode==='ready'?'checking':mode);
}
function gate(newMode){
 mode=newMode;$('book').hidden=true;$('gate').hidden=false;$('logout').hidden=true;$('retry').hidden=newMode!=='network';texts();
}
function purge(newMode){
 if(['expired','locked','closed'].includes(newMode)) reviewAccess.clear();
 epoch++;clearTimeout(timer);deadline=0;data=null;hideLightbox();
 $('book').replaceChildren();gate(newMode);
}
function arm(response){
 const expires=Date.parse(response.headers.get('X-Review-Expires')||'');
 const server=Date.parse(response.headers.get('Date')||'');
 if(!Number.isFinite(expires))return false;
 const remaining=expires-(Number.isFinite(server)?server+1000:Date.now());
 if(remaining<=0)return false;
 clearTimeout(timer);deadline=performance.now()+remaining;
 const tick=()=>{const left=deadline-performance.now();if(left<=0){purge('expired');}else{timer=setTimeout(tick,Math.min(left,2147483000));}};
 tick();return true;
}
function link(item){
 const url=new URL(item.url);
 if(url.protocol!=='https:'||url.username||url.password)throw Error('invalid source');
 const a=el('a','',item.label);a.href=url.href;a.referrerPolicy='no-referrer';a.rel='noopener noreferrer';a.target='_blank';return a;
}
function button(cls,title,callback){
 const b=el('button',cls,title);b.type='button';b.addEventListener('click',callback);return b;
}
function art(entry,cover=false){
 const img=el('img');img.src=imageURL(entry.art.url);img.alt=entry.art.alt;img.referrerPolicy='no-referrer';img.decoding='async';img.loading=cover?'eager':'lazy';return img;
}
function board(edition,fragment){
 const hero=el('header','overview');const h=el('h1','',edition.title);h.tabIndex=-1;hero.append(h,el('p','',edition.intro));fragment.append(hero);
 const grid=el('div','board');
 for(const entry of edition.doors){
  const b=button('card','',()=>go(entry.day));const img=art(entry,entry.day<=4);
  const label=el('span','eyebrow',t('door')+' '+String(entry.day).padStart(2,'0'));const title=el('span','ct',entry.title);
  b.dataset.day=String(entry.day);b.setAttribute('aria-label',label.textContent+' · '+entry.title);b.append(img,label,title);grid.append(b);
 }
 fragment.append(grid);
}
function disclosure(label,content,cls=''){
 const item=el('details',cls);item.append(el('summary','',label),content);return item;
}
function story(edition,entry,fragment){
 const route=el('nav','route');route.setAttribute('aria-label',t('overview'));
 route.append(button('back','← '+t('all'),()=>go(0)));
 route.append(el('span','counter',t('door')+' '+String(day).padStart(2,'0')+' / 24'));fragment.append(route);
 const opening=el('header','opening');const copy=el('div'),h=el('h1','',entry.title);h.tabIndex=-1;copy.append(h,el('p','scene',entry.scene));
 const enlarge=button('art','',()=>{
  if(mode!=='ready')return;
  $('large').src=imageURL(entry.art.url);$('large').alt=entry.art.alt;$('lightbox').showModal();
 });enlarge.setAttribute('aria-label',t('enlarge')+' · '+entry.art.alt);enlarge.append(art(entry,true));opening.append(copy,enlarge);fragment.append(opening);
 const reading=el('article','reading');reading.append(el('h2','',t('voices')));
 const voices=el('dl','voices');for(const v of entry.voices){const block=el('div','voice');block.append(el('dt','',v.name),el('dd','',v.line));voices.append(block);}reading.append(voices);
 reading.append(disclosure(t('reveal'),el('p','',entry.reveal)));
 const reflect=el('section','reflect');reflect.append(el('p','eyebrow',t('reflect')),el('p','response',entry.reflect));reading.append(reflect);
 if(entry.young)reading.append(disclosure(t('young'),el('p','',entry.young)));
 const refs=el('div','sources');refs.append(el('p','',entry.law));
 if(entry.ruling && entry.ruling!==entry.law)refs.append(el('p','',entry.ruling));
 const used=new Set();
 function uniqueLink(item) {
  if(!item || used.has(item.url))return null;
  used.add(item.url);return link(item);
 }
 if(entry.sourceTrail){
  const trail=entry.sourceTrail,section=el('section','source-trail'),heading=el('h3');
  heading.append(uniqueLink(trail.source));
  section.append(heading,el('p','trail-detail',trail.detail),el('p','trail-question',trail.question));refs.append(section);
 }
 const originals=el('ul');
 for(const item of entry.sources){const a=uniqueLink(item);if(a){const li=el('li');li.append(a);originals.append(li);}}
 if(originals.children.length)refs.append(originals);
 if(entry.explore){
  const ex=entry.explore,activity=el('div');
  activity.append(el('p','',ex.action));
  for(const item of [{label:ex.publisher||ex.label,url:ex.url},ex.collection]){
   const a=uniqueLink(item);if(a){const p=el('p');p.append(a);activity.append(p);}
  }
  refs.append(disclosure(ex.label,activity,'source-activity'));
 }
 reading.append(disclosure(t('sources'),refs,'source-panel'));
 const footer=el('div','pager');footer.append(button('navbtn board-return','← '+t('all'),()=>go(0)));
 reading.append(footer);fragment.append(reading);
}
function paint(focus=false,returnDay=0){
 if(!data||document.hidden)return;
 if(performance.now()>=deadline){purge('expired');return;}
 mode='ready';texts();hideLightbox();const ed=data.editions[lang];const fragment=document.createDocumentFragment();
 if(day)story(ed,ed.doors[day-1],fragment);else board(ed,fragment);
 $('book').replaceChildren(fragment);$('book').hidden=false;$('gate').hidden=true;$('logout').hidden=false;
 if(focus){
  const previous=!day&&returnDay&&$('book').querySelector('.card[data-day="'+returnDay+'"]');
  if(previous){previous.focus();previous.scrollIntoView({block:'nearest'});}
  else{$('book').querySelector('h1').focus({preventScroll:true});window.scrollTo(0,0);}
 }
}
function go(next){
 if(!data||mode!=='ready')return;
 const prior=day;day=next;setURL(true);paint(true,prior);
}
let printDetails=[];
window.addEventListener('beforeprint',()=>{
 if(mode!=='ready'||!day||performance.now()>=deadline)return;
 printDetails=[...$('book').querySelectorAll('details:not([open])')];
 for(const item of printDetails)item.open=true;
});
window.addEventListener('afterprint',()=>{for(const item of printDetails)item.open=false;printDetails=[];});
function valid(payload){
 return payload?.version===1 && Object.keys(all).every(l=>{
  const e=payload.editions?.[l];return e?.doors?.length===24 && e.doors.every((d,i)=>d.day===i+1&&typeof d.title==='string'&&d.art?.url&&Array.isArray(d.voices)&&d.voices.length===3&&d.sources?.length);
 });
}
async function fetchContent(resume=false){
 const old=epoch;if(inFlight&&inFlight.old===old)return inFlight.value;
 const useHead=resume&&Boolean(data), returning=reviewAccess.hasSession();
 gate('checking');hideLightbox();
 const request=(async()=>{
  try{
   const response=await reviewAccess.content(useHead?'HEAD':'GET');
   if(epoch!==old)return;
   if(!response.ok){purge([401,403,410].includes(response.status)?(returning||useHead||reviewEntry.attempted?'expired':'locked'):'network');return;}
   if(!arm(response)){purge('expired');return;}
   if(!useHead){const payload=await response.json();if(epoch!==old)return;if(!valid(payload))throw Error('incomplete response');data=payload;}
   if(!document.hidden)paint();
  }catch{if(epoch===old)purge('network');}
  finally{if(inFlight?.old===old)inFlight=null;}
 })();
 inFlight={old,value:request};return request;
}
$('language').addEventListener('change',()=>{lang=$('language').value;setURL(false);texts();if(data&&mode==='ready')paint();});
$('dismiss').addEventListener('click',hideLightbox);
$('lightbox').addEventListener('close',()=>{$('large').removeAttribute('src');$('large').alt='';});
$('lightbox').addEventListener('click',event=>{if(event.target===$('lightbox'))hideLightbox();});
$('retry').addEventListener('click',()=>fetchContent());
function signOut(){
 const request=reviewAccess.logout();
 purge('closed');
 // The local session is already gone even when the connection drops.
 request.catch(()=>{});
}
$('logout').addEventListener('click',signOut);
window.addEventListener('popstate',()=>{
 const prior=day;const u=new URL(location.href);const l=u.searchParams.get('lang');if(Object.hasOwn(all,l))lang=l;
 const v=Number(u.searchParams.get('day'));day=Number.isInteger(v)&&v>=1&&v<=24?v:0;
 if(data&&mode==='ready')paint(true,prior);else texts();
});
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){if(data){gate('checking');hideLightbox();$('book').replaceChildren();}}else if(data)fetchContent(true);
});
window.addEventListener('pagehide',()=>{purge('checking');});
window.addEventListener('pageshow',event=>{if(event.persisted)fetchContent();});
gate('checking');
function redeem(entry){
 const stamp=epoch;
 entry.exchange.then(status=>{
 if(stamp!==epoch)return;
 if(status!==null && !(status>=200&&status<300)){purge(status===0||status>=500?'network':'expired');return;}
 fetchContent();
 });
}
window.addEventListener('hashchange',()=>{
 if(!location.hash)return;
 const fresh=consumeReviewInvite();
 purge('checking');redeem(fresh);
});
redeem(reviewEntry);
})();
