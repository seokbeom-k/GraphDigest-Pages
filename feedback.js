'use strict';
const paperId=p=>p.url.replace(/v\d+$/,'');
const cacheName='gd.feedback.v2';
function readLocal(){
 try{
  const rows=JSON.parse(localStorage.getItem(cacheName)||'{}');
  for(const row of Object.values(rows))cleanPaper(row.paper);
  return rows
 }catch{return {}}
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
  for(const r of data)if(/^https:\/\/(?:www\.)?(arxiv\.org|hexagonmath\.org)\/abs\//.test(r.paper.url)){cleanPaper(r.paper);loaded[r.paper_id]=r;}
  if(data.length<500)break
 }
 ratings=loaded;owner=true;await fetchReferences();refreshCounts();render();void fetchAINotes();
 feedbackNotice('Private sync on. Ratings and references guide your next digest.');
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
   localStorage.removeItem('research.active.v1');history.replaceState({},'',location.pathname);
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
  if(!protectSession(client,()=>location.replace(location.pathname))())return;
  await loadRemote();
 }catch{feedbackNotice('Private sync unavailable. This browser is in local mode.')}
}

// References are owner-only. Never store reference records in public assets or browser storage.
let references=[],referenceBusy=false,referenceError=false;
let refButton,refPanel,editor,refForm;
function initReferences(){
refButton=make('button','','References');
refButton.id='references';
refButton.onclick=()=>location.hash=location.hash==='#references'?'all':'references';
$('rated').after(refButton);
refPanel=make('div','refpanel');
refPanel.hidden=true;
$('papers').before(refPanel);
 initEditor();
}
async function fetchReferences(){
 const {data,error}=await client.from('gd_references').select('id,paper').order('added_at',{ascending:false}).order('id');
 if(error){referenceError=true;return}
 referenceError=false;
 for(const row of data)cleanPaper(row.paper);
 references=data;
 refButton.textContent='References '+references.length
}
const refKey=url=>url.replace(/v\d+$/,'');
function matchingRef(p){return references.find(r=>refKey(r.paper.url)===refKey(p.url))}
function signals(){
 return [...Object.values(ratings),...references.map(r=>({paper:r.paper,vote:0,reference:true}))]
}
async function writeReference(p,id=null){
 if(!owner||referenceBusy)return false;
 referenceBusy=true;
 try{
  const db=client.from('gd_references');
  const op=!p?db.delete().eq('id',id):id?db.update({paper:p}).eq('id',id):db.insert({paper:p});
  const {error}=await op.select('id').single();
  if(error)throw error;
  await fetchReferences();
  feedbackNotice(referenceError?'Saved. Reload to refresh the list.':'Private references updated. Your next digest will use this list.');
  return true
 }catch(err){
  alert(err.code==='23505'?'This paper is already in References.':'Could not save this change. Please sign in again or try later.');
  return false
 }finally{referenceBusy=false}
}
function refControl(p){
 const btn=make('button','vote reference-button');
 function sync(){
  btn.textContent=matchingRef(p)?'In references ✓':'+ Reference';
 }
 sync();
 btn.onclick=async()=>{
  if(matchingRef(p)){location.hash='references';return}
  btn.disabled=true;
  await writeReference(p);btn.disabled=false;sync()
 };
 return btn
}
function initEditor(){
editor=make('dialog','refeditor');
editor.innerHTML='<form><h2>Reference paper</h2><label>Title<input name="title" required maxlength="1500"></label><label>Authors (optional, separate with semicolons)<input name="authors" maxlength="2000"></label><label>arXiv ID, DOI or HTTPS link (optional)<input name="url" maxlength="1000" placeholder="2606.29336"></label><label>Abstract (optional)<textarea name="abstract" rows="6" maxlength="30000"></textarea></label><small>Title and abstract guide recommendations. References sync to your owner account. Cloud email settings in MathShelf control related titles. Use the local workspace for confidential material.</small><div class="links"><button type="button">Cancel</button><button class="primary" type="submit">Save reference</button></div></form>';
document.body.append(editor);
refForm=editor.querySelector('form');
editor.querySelector('button').onclick=()=>editor.close();
}
function editReference(r){
 const old=r?.paper;
 const fields=refForm.elements;
 fields.namedItem('title').value=old?.title||'';
 fields.namedItem('authors').value=old?.authors.join('; ')||'';
 fields.namedItem('abstract').value=old?.abstract||'';
 fields.namedItem('url').value=old?.url.startsWith('https:')?old.url:'';
 refForm.onsubmit=async event=>{
  event.preventDefault();
  const p=Object.fromEntries(new FormData(refForm));
  for(const k in p)p[k]=p[k].trim();
  if(!p.title)return alert('Please enter the paper title.');
  p.authors=p.authors.split(';').map(a=>a.trim()).filter(Boolean);
  cleanPaper(p);
  if(/^(?:arxiv:)?\d{4}\.\d{4,5}(?:v\d+)?$/i.test(p.url))p.url='https://arxiv.org/abs/'+p.url.replace(/^arxiv:/i,'');
  if(/^10\.\d{4,9}\//.test(p.url))p.url='https://doi.org/'+p.url;
  if(p.url){
   let u;
   try{u=new URL(p.url)}catch{return alert('Enter a valid HTTPS URL, DOI or arXiv ID.')}
   if(u.protocol!=='https:'||u.username||u.password)return alert('Only HTTPS links without credentials are allowed.');
   if(/^(www\.)?(arxiv\.org|hexagonmath\.org)$/.test(u.hostname)){
    u.hostname=u.hostname.replace(/^www\./,'');u.pathname=u.pathname.replace(/^\/pdf\//,'/abs/').replace(/\.pdf$/,'');u.search='';u.hash=''
   }
   p.source=u.hostname;p.url=u.href
  }else{p.url=old?.url.startsWith('urn:')?old.url:'urn:uuid:'+crypto.randomUUID();p.source='Manual entry'}
  if(await writeReference(p,r?.id)){editor.close();$('search').value='';render()}
 };
 editor.showModal()
}
function referenceView(){
 refPanel.replaceChildren();$('papers').replaceChildren();
 $('title').textContent='Reference papers';$('count').textContent='';
 if(!owner||referenceError){
  refPanel.append(make('p','',referenceError?'Could not load your list. Reload to retry.':'Sign in with the owner’s GitHub account to manage this private list.'));
  return
 }
 refPanel.append(importPanel());
 const term=searchKey($('search').value.trim());
 const rows=references.filter(({paper:p})=>matchesPaper(p,term));
 $('count').textContent=rows.length+' '+(rows.length===1?'paper':'papers');
 for(const r of rows){
  const p=r.paper,item=make('article'),body=make('div','content'),h=make('h3');
  math(h,p.title,p);body.append(h,make('div','authors',p.authors.join(', ')));
  const actions=make('div','links'),edit=make('button','','Edit'),remove=make('button','','Remove');
  edit.onclick=()=>editReference(r);
  remove.onclick=async()=>{
   if(confirm('Remove this paper from your recommendations? Your ratings and bookmarks will stay unchanged.')&&await writeReference(null,r.id))render()
  };
  if(p.abstract){
   const abs=make('div','abstract'),toggle=make('button','','Abstract +');abs.hidden=true;
   toggle.onclick=()=>{if(!abs.childNodes.length)math(abs,p.abstract,p);abs.hidden=!abs.hidden;toggle.textContent=abs.hidden?'Abstract +':'Abstract −'};
   actions.append(toggle);body.append(abs)
  }
  if(p.url.startsWith('https://'))actions.append(link('Source ↗',p.url));
  actions.append(edit,remove);body.append(actions);item.append(body);$('papers').append(item)
 }
}

function importPanel(){
 const form=make('form','import-paper');
 form.innerHTML='<label for="paper-link">Add a reference from a link</label><div class="import-line"><input type="text" inputmode="url" autocomplete="off" spellcheck="false" required maxlength="1500" id="paper-link" placeholder="arXiv or journal URL, arXiv ID or DOI"><button type="submit" class="primary">Import paper</button></div><div class="import-note" role="status"></div><div class="import-help">We’ll look up the title, authors and abstract, then save the paper privately. <button type="button">Add manually</button></div>';
 const input=form.querySelector('input'),submit=form.querySelector('[type=submit]'),note=form.querySelector('.import-note');
 const manual=form.querySelector('[type=button]');
 manual.onclick=()=>{editReference();refForm.elements.namedItem('url').value=input.value.trim()};
 form.onsubmit=async event=>{
  event.preventDefault();
  const raw=input.value.trim();if(!raw||submit.disabled)return;
  submit.disabled=true;manual.disabled=true;input.readOnly=true;
  submit.textContent='Looking up…';note.textContent='Retrieving publication details…';
  function show(text,p){
   const panel=$('import-result')||note;
   panel.textContent=text+' ';
   if(p){
    const edit=make('button','','Edit reference');
    edit.type='button';edit.onclick=()=>editReference(p);panel.append(edit)
   }
  }
  try{
   const {data,error}=await client.functions.invoke('reference-lookup',{body:{link:raw}});
   if(error){
    const denied=[401,403].includes(error.context?.status);
    show(denied?'Please sign in again with your GitHub account.':'Lookup failed. Try again or add the paper manually.');return
   }
   if(!data?.paper){
    show(data?.error==='invalid'?'Check the link or paste the DOI.':'Could not identify the paper. Paste its DOI or add it manually.');return
   }
   const p=cleanPaper(data.paper);
   const norm=s=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
   const duplicate=matchingRef(p)||references.find(r=>norm(r.paper.title)===norm(p.title));
   if(duplicate){show('Already in References: '+duplicate.paper.title,duplicate);return}
   submit.textContent='Saving…';
   if(!await writeReference(p)){show('Not saved. Check the list before retrying.');return}
   $('search').value='';render();
   const missing=[!p.authors.length?'authors':'',!p.abstract?'abstract':''].filter(Boolean);
   show('Added “'+p.title+'”.'+(missing.length?' The source did not supply the '+missing.join(' or ')+'. You can fill this in manually.':''),matchingRef(p))
  }catch{show('Lookup failed. Try a DOI or add the paper manually.')}
  finally{input.readOnly=false;submit.disabled=false;manual.disabled=false;submit.textContent='Import paper'}
 };
 note.id='import-result';
 return form
}

// Shared across the three owner tools. No tokens or manuscript text in the activity record.
function protectSession(client,exit){
 const name='research.active.v1',limit=30*60000;
 let closing=false;
 function check(touch=false){
  if(closing)return;
  const now=Date.now();
  let last;
  try{last=Number(localStorage.getItem(name))}catch{return}
  if(last&&now-last>=limit){
   closing=true;
   document.documentElement.style.visibility='hidden';
   client.auth.signOut({scope:'local'}).catch(()=>{}).finally(()=>{
    localStorage.removeItem('gd.owner.v1');localStorage.removeItem(name);exit();
   });
  }else if(!last||touch&&now-last>5000)localStorage.setItem(name,String(now));
 }
 client.auth.onAuthStateChange((event)=>{
  if(event==='SIGNED_OUT'&&!closing){closing=true;localStorage.removeItem(name);exit()}
 });
 for(const evt of ['pointerdown','keydown','wheel','touchstart'])addEventListener(evt,e=>{if(e.isTrusted)check(true)},{passive:true});
 addEventListener('storage',e=>{if(e.key==='gd.owner.v1'&&!e.newValue&&!closing){closing=true;exit()}});
 addEventListener('pageshow',e=>{if(e.persisted)exit();else check()});
 document.addEventListener('visibilitychange',()=>check());
 setInterval(()=>check(),15000);
 check(true);
 return ()=>{check();return !closing};
}
