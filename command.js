'use strict';
const {labels,goals}={"labels":[["Physical","readiness"],["Increasing","resolve","(motivation)"],["Coping with","stress"],["Resilience","to fatigue"],["Improving","environment","& equipment"],["Coping with","time pressure"],["Managing","cognitive","workload"]],"goals":[{"title":"Walk Together","links":[0,2,3,5]},{"title":"Run Together","links":[0,2,3,5]},{"title":"Cycle Together","links":[0,2,3,5]},{"title":"Row Together","links":[0,2,3,5]},{"title":"Burn Together","links":[0,1]},{"title":"Recovery Nights","links":[3]},{"title":"Reset together","links":[2,3,5,6]},{"title":"Learn & Share","links":[1,6]},{"title":"Plan ahead","links":[5]},{"title":"Better workspace","links":[4]},{"title":"Ready to work","links":[4]}]};
'use strict';
const $=id=>document.getElementById(id), names=labels.map(a=>a.join(' '));
const esc=v=>String(v).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const unknown='Insufficient data';
const pct=x=>x==null?unknown:x>0&&x<.01?'<1%':x<1&&x>.99?'99%':Math.round(x*100)+'%';
const bar=x=>Math.max(0,Math.min(100,(x??0)*100))+'%';
const sum=a=>a.length&&a.every(Number.isFinite)?a.reduce((x,y)=>x+y,0):null;
const mean=a=>sum(a)==null?null:sum(a)/a.length;
const day=d=>Date.parse(d+'T00:00:00Z')/86400000;
const format=n=>new Date(n*86400000).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
let snapshot,selected=-1,w=1,term=false,f=6,all=[],weeks=[],first,last,asOf;
const period=(i,n=w,t=term)=>(i<0?snapshot.unit:snapshot.teams[i].periods)?.[n+(t?'t':'w')];
const team=i=>i<0?'All teams':esc(snapshot.teams[i].name);
const scope=()=>selected<0?all:[selected];
const end=n=>Math.min(first+n*7-1,asOf);
const range=n=>(term?'Term':'Week '+n)+' · '+format(term?first:first+(n-1)*7)+' – '+format(end(n));
const pace=()=>term?(end(w)-first+1)/(last-first+1):(end(w)-first-7*(w-1)+1)/Math.min(7,last-first+1-7*(w-1));
const linked=k=>goals.flatMap((g,j)=>g.links.includes(k)?[j]:[]);
function completion(i,j,n=w,t=term){
 const val=period(i,n,t)?.ratios?.[goals[j].title];
 return Number.isFinite(val)&&val>=0&&val<=100?val/100:null;
}
const score=(i,k,n=w,t=term)=>mean(linked(k).map(j=>completion(i,j,n,t)));
const fromUnit=(key,n=w,t=term)=>{
 const v=period(-1,n,t)?.ratios?.[key];
 return Number.isFinite(v)&&v>=0&&v<=100?v/100:null;
};
const factor=(k,n=w,t=term)=>selected<0?fromUnit(k,n,t):score(selected,k,n,t);
function card(label,value,detail){
 return '<div class="card"><div class="tag">'+label+'</div><div class="num'+(value==null||value===unknown?' missing':'')+'">'+(value??unknown)+'</div><div class="sub">'+detail+'</div></div>';
}
function draw(){
 if(!snapshot)return;
 const unit=selected<0,row=period(selected),members=row?.size,active=row?.active;
 const values=goals.map((g,j)=>unit?fromUnit(g.title):completion(selected,j));
 const progress=unit?fromUnit('total'):mean(values);
 const targets=unit?row?.targets:values.length;
 const met=unit?row?.met:progress==null?null:values.filter(v=>v===1).length;
 $('week').value=w;$('scope').value=selected;
 $('term').setAttribute('aria-pressed',term);$('weekly').setAttribute('aria-pressed',!term);
 $('range').textContent=range(w)+'  /  '+(snapshot.dated?'Dated team membership':'Current team membership');
 $('kpi').innerHTML=card('Participation',members&&active!=null?pct(active/members):null,active==null?'Five contributors required':active+' of '+members+' enrolled')+
 card('Target progress',pct(progress),progress==null?'Protected or incomplete results':(unit?'Whole unit':'Selected team')+' · '+targets+' targets')+
 card('Targets met',met==null?null:met+' / '+targets,'Across the selected period')+
 card('Recognition',row?.recognition,'Messages given');
 radar();
 const list=linked(f).map(j=>({j,v:values[j]})).sort((a,b)=>(a.v??2)-(b.v??2));
 const v=factor(f),low=list[0].j;
 const prompt=low===7?advice[6]:low===6?advice[7]:low>=8?advice[low]:low===5?advice[3]:low===4?'Offer a team activity that works for different abilities.':advice[0];
 $('insight').innerHTML='<div class="tag">'+team(selected)+' · '+(term?'Term to date':'Week '+w)+'</div><div class="pair"><h2>'+names[f]+'</h2><span class="big'+(v==null?' missing':'')+'">'+pct(v)+'</span></div><p class="sub">'+(v==null?'Fewer than five contributors or unavailable results.':'Elapsed time '+pct(pace())+' · Challenge progress')+'</p>'+
 '<div class="tag" style="margin-top:14px">Weekly trend</div><div class="history">'+weeks.slice(Math.max(0,w-6),w).map(m=>'<button data-w="'+m+'" aria-pressed="'+(m===w)+'"><b title="'+pct(factor(f,m,false))+'">'+(factor(f,m,false)==null?'—':pct(factor(f,m,false)))+'</b><span><i style="height:'+bar(factor(f,m,false))+'"></i></span>W'+m+'</button>').join('')+'</div>'+
 '<div class="tag">Linked challenges</div>'+list.map(({j,v})=>'<div class="metric"><div class="pair"><span>'+goals[j].title+'</span><b>'+pct(v)+'</b></div><div class="track"><i style="width:'+bar(v)+'"></i></div></div>').join('')+
 '<div class="advice"><b>At the next brief</b>'+(v==null||list.some(x=>x.v==null)?'Ask which activities people can fit into their shift. Protected results are excluded from coaching.':list[0].v>=pace()?'Ask which practice helped and whether another shift could use it.':prompt)+'</div>';
 $('explain').textContent='Select a factor to explore its challenges. Amber marks less than half the expected pace. A dash means insufficient data.';
 $('matrix').innerHTML='<table><thead><tr><th>Team</th><th>Participation</th>'+names.map(l=>'<th>'+l+'</th>').join('')+'</tr></thead><tbody>'+all.map(i=>{
 const r=period(i);
 return '<tr><td><button data-t="'+i+'" aria-pressed="'+(i===selected)+'">'+team(i)+'</button></td><td>'+(r?.active==null?'—':pct(r.active/r.size))+'</td>'+names.map((name,j)=>{
 const s=score(i,j);
 return '<td><button aria-label="'+team(i)+' · '+name+' '+pct(s)+'" data-t="'+i+'" data-f="'+j+'" aria-pressed="'+(selected===i&&f===j)+'" style="background:'+(s==null?'#edf2f6':s<.5*pace()?'#ffebcf':'rgba(31,163,137,'+(.05+.34*s)+')')+'">'+(s==null?'—':pct(s))+'</button></td>'
 }).join('')+'</tr>'}).join('')+'</tbody></table>';
 $('actions').innerHTML='<article><h3>'+Number(snapshot.pending)+' awaiting feedback</h3><p>Improvement ideas submitted this term without a recorded manager update. Check who will respond.</p></article><article><h3>Safety follow-up</h3><p>Review outstanding actions with the safety lead through the authorised reporting process.</p></article><article><h3>At the next review</h3><p>Ask what changed after the brief. Logged activity alone cannot establish operational readiness.</p></article>';
}
function install(data){
 if(data.state==='between_terms'){clearScreen('No scoring term is active today.');return}
 if(data.state!=='ready'||!data.teams?.length)throw Error();
 const previous=snapshot,follow=w===weeks.length;
 first=day(data.start);last=day(data.end);asOf=day(data.asOf);
 if(!(first<=asOf&&asOf<=last&&last-first<=365))throw Error();
 snapshot=data;all=data.teams.map((_,i)=>i);
 weeks=Array.from({length:1+Math.floor((asOf-first)/7)},(_,i)=>i+1);
 if(!previous||previous.start!==data.start||follow)w=weeks.length;
 if(!previous||previous.start!==data.start||previous.teams[selected]?.name!==data.teams[selected]?.name)selected=-1;
 $('scope').innerHTML=[-1,...all].map(i=>'<option value="'+i+'">'+team(i)+'</option>').join('');
 $('week').innerHTML=weeks.map(n=>'<option value="'+n+'">W'+n+' · '+format(end(n))+'</option>').join('');
 const checked=new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/London'});
 for(const badge of document.querySelectorAll('.preview'))badge.textContent='Checked '+checked+' UK';
 draw();$('gate').hidden=true;$('dashboard').hidden=false;
 if(brief.open)showBrief();
}
function radar(){
 const xy=(i,v)=>[260+v*122*Math.sin(i*2*Math.PI/7),198-v*122*Math.cos(i*2*Math.PI/7)];
 const points=fn=>names.map((_,i)=>xy(i,fn(i)).join(',')).join(' ');
 const coords=[[260,32],[423,80],[450,232],[359,351],[161,351],[70,232],[97,80]];
 const ref=true;
 $('plot').innerHTML='<svg viewBox="0 0 520 393" aria-label="Challenge progress by factor">'+[1,.75,.5,.25].map(r=>'<polygon points="'+points(()=>r)+'" fill="#a2c2d30a" stroke="#507184"/>').join('')+
 names.map((_,i)=>'<line x1="260" y1="198" x2="'+xy(i,1)[0]+'" y2="'+xy(i,1)[1]+'" stroke="#66889c"/>').join('')+
 (ref?'<polygon points="'+points(i=>pace())+'" fill="none" stroke="#c6d2da" stroke-width="2" stroke-dasharray="5 5"/>':'')+
 (names.every((_,i)=>factor(i)!=null)?'<polygon points="'+points(i=>factor(i))+'" stroke="#7fe4c7" stroke-width="3" fill="#52d6b538"/>':'')+
 labels.map((lines,i)=>{
 const [x,y]=coords[i],[ax,ay]=xy(i,1),[px,py]=xy(i,factor(i)),on=f===i;
 return '<g role="button" tabindex="0" data-f="'+i+'" aria-pressed="'+on+'" aria-label="'+names[i]+' '+pct(factor(i))+'"><path d="M260 198 L'+ax+' '+ay+'" stroke="transparent" stroke-width="18"/>'+
 (on?'<path d="M260 198 L'+ax+' '+ay+'" stroke="#ffe1a5" stroke-width="3" stroke-dasharray="5 4"/><path d="M260 198 L'+px+' '+py+'" stroke="#ffe1a5" stroke-width="4"/>':'')+
 (factor(i)==null?'':'<line x1="260" y1="198" x2="'+px+'" y2="'+py+'" stroke="#7fe4c7" stroke-width="2"/><circle cx="'+px+'" cy="'+py+'" r="5" fill="#8aeacc" stroke="#14354a" stroke-width="2"/>')+'<rect x="'+(x-65)+'" y="'+(y-31)+'" width="130" height="68" rx="12" stroke="'+(on?'#fff4db':'#568096')+'" fill="'+(on?'#ffe1a5':'#1b4159')+'"/><text text-anchor="middle" fill="'+(on?'#122e45':'white')+'" font-size="15" font-weight="650">'+
 lines.map((line,j)=>'<tspan x="'+x+'" y="'+(y-5-(lines.length-2)*8+15*j)+'">'+line+'</tspan>').join('')+'<tspan x="'+x+'" dy="18" font-weight="800" font-size="'+(factor(i)==null?12:16)+'" fill="'+(on?'#122e45':'#87efd1')+'">'+pct(factor(i))+'</tspan></text></g>';
 }).join('')+'</svg>';
 $('key').innerHTML='<span><i class="line"></i>'+(term?'Term progress':'Week '+w)+'</span>'+(ref?'<span><i class="line prior"></i>'+('Elapsed '+pct(pace()))+'</span>':'');
}
const advice=[
'Offer a walking option at the next team activity. Check that shift patterns allow everyone to join.',
'Ask a volunteer to teach a teammate one skill that would give the team more cover.',
'Protect a short pause between demanding tasks and check whether the timing works for each shift.',
'Ask team leads what gets in the way of taking breaks. Keep the discussion about work arrangements.',
'Walk through a shared workspace with the team. Agree who will resolve one equipment or workspace issue and by when.',
'Use the next brief to agree priorities and identify a task that could be deferred.',
'Offer a ten-minute skills exchange at handover. Ask which task more people would like to learn so the workload can be shared.',
'Ask whether the team has time for a short pause between tasks. Keep mindfulness optional.',
'Invite each shift to identify one task that could be planned earlier.',
'Ask for one practical improvement to a shared work area. Give the team a date for feedback.',
'Check that each shift can access the equipment it needs and knows how to flag a problem.'
];
$('scope').onchange=e=>{selected=Number(e.target.value);draw()};
$('week').onchange=e=>{w=Number(e.target.value);draw()};
$('term').onclick=()=>{term=true;draw()};$('weekly').onclick=()=>{term=false;draw()};
$('reset').onclick=()=>{selected=-1;draw();$('profile').scrollIntoView()};
$('print').onclick=()=>window.print();
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-t],[data-f],[data-w]');if(!b)return;
 const d=b.dataset;
 if(d.t!=null)selected=+d.t;
 if(d.f!=null)f=+d.f;
 if(d.w!=null){w=+d.w;term=false}
 draw();
 if(d.t!=null)$('profile').scrollIntoView();
 else if(d.f!=null&&innerWidth<901)$('insight').scrollIntoView();
 if(!e.detail)document.querySelector(d.w?'[data-w="'+d.w+'"]':'#plot [data-f="'+f+'"]')?.focus({preventScroll:true})
});
document.addEventListener('keydown',e=>{if(e.target.matches('g[data-f]')&&['Enter',' '].includes(e.key)){e.preventDefault();e.target.dispatchEvent(new MouseEvent('click',{bubbles:true}))}});
const brief=$('brief'),deck=$('deck'),slide=$('slide');
let page=0,loopTimer=null,ownsFullscreen=false;
function fit(){deck.style.setProperty('--fit',Math.min((brief.clientWidth-8)/1440,(brief.clientHeight-8)/810))}
function showBrief(){
 const chosen=page===0?team(selected):'All teams';
 $('when').textContent=(page===0&&selected>=0?snapshot.teams[selected].name:'All teams')+' · '+range(w);
 deck.querySelectorAll('[data-slide]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.slide===page));
 if(page===0){
  const detail=$('insight').cloneNode(true);
  detail.querySelector('.history')?.remove();
  detail.querySelectorAll('.tag')[1]?.remove();
  const group=document.createElement('div');
  group.className='brief-metrics';
  const rows=detail.querySelectorAll('.metric');
  if(rows.length>3)group.classList.add('many');
  rows[0].before(group);
  group.append(...rows);
  detail.querySelector('.tag').textContent='Challenge progress';
  slide.innerHTML='<div class="cards">'+$('kpi').innerHTML+'</div><div class="columns"><div class="card dark">'+$('plot').innerHTML+'<div class="flex key">'+$('key').innerHTML+'</div></div><div class="card briefing">'+detail.innerHTML+'</div></div>';
 }else if(page===1){
  slide.innerHTML='<div class="card fullcard"><h2>Team comparison</h2><p class="sub">Select a percentage to explore its challenges. A dash means insufficient data. Amber marks less than half the expected pace.</p>'+$('matrix').innerHTML+'</div>';
 }else{
  slide.innerHTML='<div class="card fullcard"><h2>Briefing actions</h2><p class="sub">Discussion prompts for the next brief</p><div class="follow">'+$('actions').innerHTML+'</div><h3>Questions for team leads</h3><p class="sub">What made it easier to take part? Where did work get in the way? What one change will we try before the next review?</p></div>';
 }
 fit();
}
function turn(step){page=(page+step+3)%3;showBrief()}
function rotate(on){
 clearInterval(loopTimer);loopTimer=on?setInterval(()=>turn(1),20000):null;
 $('auto').textContent=on?'Pause rotation':'Auto · 20s';$('auto').setAttribute('aria-pressed',on);
}
function finish(){
 rotate(false);
 if(brief.open)brief.close();
 if(ownsFullscreen&&document.fullscreenElement)document.exitFullscreen().catch(()=>{});
 ownsFullscreen=false;
}
$('present').onclick=()=>{
 page=0;brief.showModal();showBrief();$('exit').focus();
 if(!document.fullscreenElement&&document.documentElement.requestFullscreen){
  ownsFullscreen=true;
  document.documentElement.requestFullscreen().catch(()=>{ownsFullscreen=false;fit()});
 }
};
window.addEventListener('resize',()=>{if(brief.open)fit()});
document.addEventListener('fullscreenchange',()=>{
 if(ownsFullscreen&&!document.fullscreenElement)finish();
 else if(brief.open)fit();
});
brief.oncancel=e=>{e.preventDefault();finish()};
document.addEventListener("keydown",e=>{
 if(!brief.open)return;
 if(e.key==='Escape'){e.preventDefault();finish();return}
 if(['ArrowRight','ArrowLeft','PageDown','PageUp'].includes(e.key)){
  e.preventDefault();rotate(false);turn(['ArrowRight','PageDown'].includes(e.key)?1:-1)
 }
});
brief.onclick=e=>{
 e.stopPropagation();
 const b=e.target.closest('button,[data-f]');if(!b)return;
 if(b.id==='exit'){finish();return}
 if(b.id==='auto'){rotate(!loopTimer);return}
 rotate(false);
 const d=b.dataset;
 if(d.slide!=null){page=+d.slide;showBrief();return}
 if(d.t!=null)selected=+d.t;
 if(d.f!=null)f=+d.f;
 page=0;draw();showBrief();
 if(!e.detail)slide.querySelector('[data-f="'+f+'"]')?.focus();
};

let owner,revision=0,client,pending,checkedAt=0;
function clearScreen(message){
 ++revision;pending?.abort();pending=null;
 snapshot=null;selected=-1;weeks=[];all=[];checkedAt=0;
 finish();$('dashboard').hidden=true;$('gate').hidden=false;$('status').textContent=message;
 for(const id of ['plot','key','kpi','insight','actions','matrix','slide','scope','week','when','range'])$(id).replaceChildren();
 for(const badge of document.querySelectorAll('.preview'))badge.textContent='Restricted';
}
async function refreshCommand(){
 if(!client||document.hidden||pending)return;
 const ticket=++revision;
 const request=pending=new AbortController();
 const timeout=setTimeout(()=>{if(ticket===revision)clearScreen('Check timed out. Reconnect and retry.')},18000);
 try{
  const {data:{session}}=await client.auth.getSession();
  if(ticket!==revision)return;
  if(!session){clearScreen('Sign in to KUDOS with your authorised staff account.');return}
  owner=session.user?.id;
  const {data,error}=await client.rpc('kudos_command_dashboard').abortSignal(request.signal);
  if(ticket!==revision)return;
  if(error){clearScreen(error.code==='42501'?'Dashboard access requires an active workspace admin session.':'Unable to verify the dashboard. Check your connection and retry.');return}
  install(data);checkedAt=Date.now();
 }catch{if(ticket===revision)clearScreen('Live data unavailable. Check your connection and retry.')}
 finally{clearTimeout(timeout);if(pending===request)pending=null}
}
$('retry').onclick=$('check').onclick=refreshCommand;
window.addEventListener('offline',()=>clearScreen('Offline. The dashboard will recheck access when connected.'));
window.addEventListener('online',refreshCommand);
window.addEventListener('pagehide',()=>clearScreen('Rechecking access…'));
window.addEventListener('pageshow',e=>{if(e.persisted)refreshCommand()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(Date.now()-checkedAt>=300000)clearScreen('Rechecking access…');refreshCommand()}});
setInterval(()=>{if(!document.hidden)refreshCommand()},300000);
try{
 const cfg=window.KUDOS_CONFIG;
 client=window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_PUBLISHABLE_KEY||cfg.SUPABASE_ANON_KEY,{auth:{detectSessionInUrl:false}});
 client.auth.onAuthStateChange((event,session)=>{
  if(event==='SIGNED_IN'&&owner!==session?.user?.id)clearScreen('Rechecking access…');
  if(event==='SIGNED_OUT'||event==='USER_DELETED')clearScreen('Signed out. Return to KUDOS to sign in.');
  if(event==='SIGNED_IN'&&!snapshot)setTimeout(refreshCommand,0);
 });
 refreshCommand();
}catch{clearScreen('Cannot connect. Return to KUDOS and reopen the dashboard.')}
