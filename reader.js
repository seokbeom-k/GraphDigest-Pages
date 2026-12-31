'use strict';
const $=id=>document.getElementById(id);
const {date,kind,papers,topics}=JSON.parse($('data').textContent);
const make=(tag,cls='',text='')=>{const x=document.createElement(tag);x.className=cls;x.textContent=text;return x};
const format=(d)=>new Date(d+'T00:00:00Z').toLocaleDateString('en-US',{month:'long',year:'numeric',day:'numeric',timeZone:'UTC'});
const label=kind==='weekly'?'Weekly':'Daily';
$('date').textContent=format(date);
$('headline').textContent=label+' reading list';
$('stats').textContent=papers.length+' papers   ·   '+topics.length+' topics   ·   Graph theory & combinatorics';
$('archive').add(new Option('Choose an edition',''));
for(const file of window.editions||[]){
 if(/^(daily|weekly)-\d{4}-\d\d-\d\d\.html$/.test(file))
   $('archive').add(new Option(format(file.slice(-15,-5))+' · '+file.split('-')[0],file));
}
$('archive').onchange=e=>{if(e.target.value)location.assign('./'+e.target.value)};
const svg=$('graph'),points=[];
function shape(kind,attr){
 const n=document.createElementNS('http://www.w3.org/2000/svg',kind);
 for(const [k,v] of Object.entries(attr))n.setAttribute(k,v);
 svg.append(n);
}
for(let i=0;i<42;i++){
 const a=2*Math.PI*i/42,r=1+.15*Math.sin(5*a);
 points.push([266+210*r*Math.cos(a),123+110*r*Math.sin(a+.35)]);
}
points.forEach(([x,y],i)=>{
 for(const step of [1,7,13]){
  const [x2,y2]=points[(i+step)%42];
  shape('line',{x1:x,y1:y,x2,y2,stroke:'#88e5cc','stroke-width':step===1?1.5:.85,opacity:step===1?.76:.29});
 }
});
points.forEach(([cx,cy],i)=>shape('circle',{cx,cy,r:i%5===0?5:3,fill:i%5===0?'#ffd79d':'#93e5ca'}));
function math(el,str,p){
 for(const [i,token] of str.split(/((?<!\\)\$\$[\s\S]+?\$\$|(?<!\\)\$(?:\\\$|[^$])+\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])/g).entries()){
  if(i%2===0||!window.katex||token.length>1400){el.append(token);continue}
  const block=token.startsWith('$$')||token.startsWith('\\[');
  const n=block||token.startsWith('\\')?2:1;
  const span=make('span');
  const macros=p.url.endsWith('hexagonmath.org/abs/2612.11022v1')?{'\\rr':'\\overset{\\rightharpoonup}{r}'}:{};
  try{katex.render(token.slice(n,-n),span,{displayMode:block,trust:false,throwOnError:true,maxSize:10,maxExpand:300,macros});el.append(span)}
  catch{el.append(token)}
 }
}
function link(text,url){
 const a=make('a','',text);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a
}
let saved={};
try{saved=JSON.parse(localStorage.getItem('gd.saved.v1')||'{}')}catch{}
function saveCount(){$('saved').querySelector('span').textContent=Object.keys(saved).length}
function card(p,rank){
 const item=make('article'),body=make('div','content'),meta=make('div','meta');
 const mark=make('button','mark');
 function setMark(){
  const active=!!saved[p.url];
  mark.setAttribute('aria-pressed',String(active));
  mark.title=active?'Remove from saved':'Save on this device';
  mark.setAttribute('aria-label',mark.title+' · '+p.title);
  mark.innerHTML='<svg width="18" height="20" viewBox="0 0 18 20" stroke="currentColor" stroke-width="1.6" fill="'+(active?'currentColor':'none')+'"><path d="M3 2H15V18L9 14L3 18Z"/></svg>';
 }
 mark.onclick=()=>{
  if(saved[p.url])delete saved[p.url];else saved[p.url]=p;
  try{localStorage.setItem('gd.saved.v1',JSON.stringify(saved))}catch{mark.title='Saved for this session only'}
  setMark();saveCount();if(location.hash==='#saved')render()
 };
 setMark();
 meta.append(make('b',p.source,p.source),make('span','','v'+p.v),mark);
 const title=make('h3'),a=link('',p.url);math(a,p.title,p);title.append(a);
 const actions=make('div','links'),button=make('button','','Abstract +'),abstract=make('div','abstract');
 abstract.hidden=true;button.setAttribute('aria-expanded','false');
 button.onclick=()=>{
  if(!abstract.childNodes.length)math(abstract,p.abstract||'Abstract unavailable.',p);
  abstract.hidden=!abstract.hidden;
  button.textContent=abstract.hidden?'Abstract +':'Abstract −';
  button.setAttribute('aria-expanded',String(!abstract.hidden))
 };
 actions.append(button,link('PDF ↗',p.url.replace('/abs/','/pdf/')),link('Source ↗',p.url));
 body.append(meta,title,make('div','authors',p.authors.join(', ')),actions,abstract);
 item.append(make('div','rank',String(rank).padStart(2,'0')),body);
 return item
}
const all={id:'all',name:'All papers',order:papers.map((_,i)=>i)};
function render(){
 const id=location.hash.slice(1),bookmarks=id==='saved';
 const topic=topics.find(t=>t.id===id)||all;
 $('saved').setAttribute('aria-pressed',String(bookmarks));
 $('topics').replaceChildren();
 for(const t of [all,...topics]){
  const active=!bookmarks&&t.id===topic.id;
  const a=make('a','row'+(active?' active':''),t.name);
  if(active)a.setAttribute('aria-current','page');
  a.href='#'+t.id;a.append(make('span','',t.order.length));$('topics').append(a);
 }
 $('title').textContent=bookmarks?'Saved on this device':topic.name;
 const list=bookmarks?Object.values(saved).reverse():topic.order.map(i=>papers[i]);
 const term=$('search').value.trim().toLowerCase(),source=$('source').value;
 const results=document.createDocumentFragment();let count=0;
 list.forEach((p,i)=>{
  if(source&&p.source!==source)return;
  if(term&&![p.title,p.abstract,...p.authors].join(' ').toLowerCase().includes(term))return;
  results.append(card(p,i+1));count++;
 });
 $('count').textContent=count+(count===1?' paper':' papers');
 if(!count)results.append(make('p','',bookmarks&&!list.length?'Use the bookmark icon to save papers in this browser.':'No matches. Try a different search or source.'));
 $('papers').replaceChildren(results);
}
$('saved').onclick=()=>location.hash=location.hash==='#saved'?'all':'saved';
window.addEventListener('hashchange',()=>{$('search').value='';$('source').value='';render();window.scrollTo(0,0)});
$('source').onchange=render;
let timer;
$('search').oninput=()=>{clearTimeout(timer);timer=setTimeout(render,150)};
saveCount();render();
