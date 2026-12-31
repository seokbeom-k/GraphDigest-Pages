'use strict';
const paperId=p=>p.url.replace(/v\d+$/,'');
const cacheName='gd.feedback.v2';
function readLocal(){
 try{return JSON.parse(localStorage.getItem(cacheName)||'{}')}catch{return {}}
}
let ratings=readLocal(),client=null,owner=false,activeSync=false;
function feedbackNotice(text){$('feedback-status').textContent=text}
function storeLocal(){
 try{localStorage.setItem(cacheName,JSON.stringify(ratings));return true}
 catch{feedbackNotice('Storage unavailable. Changes only last until you reload.');return false}
}
function row(p){
 return ratings[paperId(p)]||{paper_id:paperId(p),paper:p,vote:0,saved:false}
}
function savedRows(){
 return Object.values(ratings).filter(r=>r.saved).map(r=>r.paper).reverse();
}
function refreshCounts(){
 $('saved').querySelector('span').textContent=savedRows().length;
 $('rated').querySelector('span').textContent=Object.values(ratings).filter(r=>r.vote).length;
}
async function updatePaper(p,change){
 if(activeSync){feedbackNotice('Saving your last choice. Please try again.');return false}
 const id=paperId(p),r={...row(p),paper:p,...change};
 if(owner){
  activeSync=true;
  try{
   const {error}=await client.from('gd_preferences').upsert(r,{onConflict:'paper_id'});
   if(error)throw error
  }catch{feedbackNotice('Not saved. Check your connection and try again.');return false}
  finally{activeSync=false}
 }
 ratings[id]=r;
 const persisted=owner||storeLocal();
 refreshCounts();
 if(persisted)feedbackNotice(owner?'Synced privately. Ratings affect your next digest.':'Saved in this browser only. Email ranking is unchanged.');
 return true;
}
function rateButtons(p){
 const box=make('div','votes');
 for(const [value,label] of [[1,'Interested'],[-1,'Not interested']]){
  const btn=make('button','vote');
  const icon=make('span','',value===1?'↑':'↓');
  icon.setAttribute('aria-hidden','true');btn.append(icon,label);
  const set=()=>{
   const active=row(p).vote===value;
   btn.setAttribute('aria-pressed',String(active));
   btn.title=active?'Click again to undo':label
  };
  set();
  btn.onclick=async()=>{
   btn.disabled=true;
   const ok=await updatePaper(p,{vote:row(p).vote===value?0:value});
   btn.disabled=false;
   if(!ok)return;
   for(const b of box.children){b.setAttribute('aria-pressed','false');b.title=b.lastChild.textContent}
   set();
   if(location.hash==='#rated'&&!row(p).vote)render()
  };
  box.append(btn)
 }
 return box
}
async function loadRemote(){
 const loaded={};
 for(let i=0;;i+=500){
  const {data,error}=await client.from('gd_preferences').select('paper_id,paper,vote,saved').order('paper_id').range(i,i+499);
  if(error)throw error;
  for(const r of data)if(/^https:\/\/(?:www\.)?(arxiv\.org|hexagonmath\.org)\/abs\//.test(r.paper.url))loaded[r.paper_id]=r;
  if(data.length<500)break
 }
 ratings=loaded;owner=true;refreshCounts();render();
 feedbackNotice('Private sync on. Only ratings affect your next digest.');
 $('connect').textContent='Sign out';
 const local=readLocal();
 const pending=Object.values(local).filter(r=>!loaded[r.paper_id]&&(r.vote||r.saved));
 $('merge').hidden=!pending.length;
 $('merge').onclick=async()=>{
  $('merge').disabled=true;
  const {error}=await client.from('gd_preferences').upsert(pending,{onConflict:'paper_id',ignoreDuplicates:true});
  $('merge').disabled=false;
  if(error){feedbackNotice('Import failed. Your browser data is intact.');return}
  for(const r of pending)delete local[r.paper_id];
  try{localStorage.setItem(cacheName,JSON.stringify(local))}catch{}
  await loadRemote()
 }
}
async function initFeedback(){
 try{
  const cfg=await (await fetch('sync.json',{cache:'no-store'})).json();
  if(!cfg.url||!cfg.key)return;
  client=window.supabase.createClient(cfg.url,cfg.key,{auth:{flowType:'pkce',detectSessionInUrl:false,storageKey:'gd.owner.v1'}});
  const button=$('connect');button.hidden=false;
  button.onclick=async()=>{
   if(owner){await client.auth.signOut({scope:'local'});location.replace(location.pathname);return}
   sessionStorage.setItem('gd.back',location.pathname+location.hash);
   const {error}=await client.auth.signInWithOAuth({provider:'github',options:{redirectTo:new URL('./',location.href).href}});
   if(error)feedbackNotice('GitHub sign-in could not start.')
  };
  const code=new URL(location.href).searchParams.get('code');
  if(code){
   history.replaceState({},'',location.pathname);
   const {error}=await client.auth.exchangeCodeForSession(code);
   if(error)throw error;
   const back=sessionStorage.getItem('gd.back');
   sessionStorage.removeItem('gd.back');
   if(back&&back.startsWith('/GraphDigest-Pages/')&&new URL(back,location.origin).origin===location.origin){
    location.replace(back);return
   }
  }
  const {data:{session}}=await client.auth.getSession();
  if(!session)return;
  const {data:allowed,error}=await client.rpc('gd_is_owner');
  if(error)throw error;
  if(allowed!==true){
   await client.auth.signOut({scope:'local'});
   feedbackNotice('Private sync is limited to the owner. This browser stays local.');return
  }
  await loadRemote();
 }catch{feedbackNotice('Private sync unavailable. This browser is in local mode.')}
}
