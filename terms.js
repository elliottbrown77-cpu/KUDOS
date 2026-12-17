const esc=value=>String(value??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const fmt=n=>Number(n).toLocaleString('en-GB',{maximumFractionDigits:3});
const date=d=>new Date(d+'T12:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const range=(a,b)=>date(a)+' – '+date(b);
const nextDay=d=>new Date(Date.parse(d)+86400000).toISOString().slice(0,10);
const rule=c=>fmt(c.target)+' '+esc(c.unit)+' · '+(c.mobile_metric?esc(c.mobile_metric)+(c.mobile_min?' ('+c.mobile_min+(c.mobile_max?'–'+c.mobile_max:'+')+(c.mobile_metric==='sleep'?' min':' kcal')+')':''):'Manual');
function grouped(items){
  const map=new Map();
  for(const c of items){
    if(!map.has(c.challenge_group_id))map.set(c.challenge_group_id,[]);
    map.get(c.challenge_group_id).push(c);
  }
  return [...map.values()];
}
function groupRows(items){
  return grouped(items).map((rows,i)=>`
    <div class="tm-group">
      <input type="checkbox" data-group="${i}" aria-label="All teams for ${esc(rows[0].title)}">
      <details><summary><strong>${esc(rows[0].title)}</strong> <span class="tm-meta" data-count></span></summary>
      ${rows.map(c=>`<label class="tm-item"><input type="checkbox" name="copy" value="${esc(c.id)}"><span>${esc(c.team)} · ${esc(c.title)}<br><span class="tm-meta">${rule(c)}</span></span></label>`).join('')}</details>
    </div>`).join('');
}
function summary(items){
  return grouped(items).map(rows=>`<details class="tm-group-summary"><summary>${esc(rows[0].title)} · ${rows.length} team copies</summary>
    ${rows.map(c=>`<div class="tm-meta">${esc(c.team)} · ${esc(c.title)} · ${rule(c)}</div>`).join('')}</details>`).join('')||'<p>No challenges selected. Add new ones in Challenges after activation.</p>';
}
function editor(s){
  return `<form class="card" data-editor>
    <h3>Plan the next term</h3>
    <p>All teams share one scoring window. Both dates count, using London time.</p>
    <div class="field"><label for="tm-name">Term name</label><input id="tm-name" name="name" required maxlength="100" placeholder="e.g. Spring 2027"></div>
    <div class="tm-dates">
      <div class="field"><label for="tm-start">First day</label><input type="date" id="tm-start" name="start" min="${nextDay(s.current.end_date)}" required></div>
      <div class="field"><label for="tm-end">Last day</label><input type="date" id="tm-end" name="end" min="${s.today}" required></div>
    </div>
    <h4>Carry challenges forward</h4>
    <p>Tick a challenge for all its teams, or expand it to choose individual teams. Copies keep targets, performance factors and phone rules. Each runs for the full new term. Use Challenges after activation to adjust dates or enable phone contributions.</p>
    <div class="tm-actions"><button type="button" class="tm-link" data-all>Select all</button><button type="button" class="tm-link" data-none>Clear selection</button></div>
    ${groupRows(s.choices)}
    <div class="tm-actions"><button class="btn primary" type="submit">Review term</button><span class="tm-meta" aria-live="polite" data-total></span></div>
    </form><section class="card" hidden data-review></section>`;
}
function planned(s){
  const p=s.plan, due=p.starts<=s.today,changed=p.revision!==s.revision;
  return `<div class="card"><h3>${due?'Activation due':'Scheduled term'}</h3>
    <strong>${esc(p.label)}</strong><p>${range(p.starts,p.ends)}</p>
    ${changed||p.ends<s.today?'<p class="tm-note">The selection changed or the dates passed. Cancel this plan and review it again.</p>':
      summary(s.choices.filter(c=>p.selected.includes(c.id)))}
    <p>The previous standings will be archived at activation. Changes to the original challenges will pause this plan. Cancel and reschedule to change the dates or selection.</p>
    <div class="tm-actions">${due&&!changed&&p.ends>=s.today?'<button class="btn primary" data-activate>Activate now</button>':''}
    <button class="btn ghost" data-cancel>Cancel plan</button></div></div>`;
}
function table(headers,rows){
  return `<div class="table-wrap"><table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row=>`<tr>${row.map(cell=>`<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function archiveView(a){
  const teams=a.teams||[],people=a.people||[];
  const names=new Map(teams.map(t=>[t.team_id,t.name]));
  return `<button class="tm-link" data-back>← All terms</button>
    <div class="tm-head"><div><small>ARCHIVED STANDINGS</small><h2>${esc(a.term.name)}</h2>${range(a.term.start_date,a.term.end_date)}</div>
      <span class="tm-state">Read only</span></div>
    <div class="card"><h3>Teams</h3>${table(['Rank','Team','Members','Points'],teams.map(t=>[t.place,t.name,t.profiles,fmt(t.kudos_score)]))}</div>
    <div class="card"><h3>Individual standings</h3>
    <div class="field"><label for="tm-filter">Find a member or team</label><input type="search" id="tm-filter"></div>
    <div data-members>${table(['Rank','Member','Team','Points'],people.map(p=>[p.place,p.name,names.get(p.team_id),fmt(p.kudos_score)]))}</div></div>
    <div class="card"><h3>Challenges</h3>${summary(a.challenges)}</div>`;
}
export async function mountTerms(host,rpc,refresh){
  const find=selector=>host.querySelector(selector);
  let busy=false;
  const focus=el=>el?.scrollIntoView({block:'center'});
  async function perform(action='list',payload={}){
    if(busy)return;
    busy=true;
    host.setAttribute('aria-busy','true');
    const error=find('.tm-error');
    if(error)error.textContent='';
    try{
      const result=await rpc(action,payload);
      if(action==='archive'){
        host.innerHTML=archiveView(result)+'<div role="alert" class="tm-error"></div>';
        find('[data-back]').onclick=()=>perform();
        find('#tm-filter').oninput=e=>{
          const query=e.target.value.toLowerCase().trim();
          host.querySelectorAll('[data-members] tbody tr').forEach(row=>{
            row.hidden=![row.cells[1],row.cells[2]].some(cell=>cell.textContent.toLowerCase().includes(query));
          });
        };
        focus(find('[data-back]'));
      }else if(result.activated){
        host.innerHTML=`<div class="card" role="status"><h3>${esc(result.current.name)} is active</h3>
          <p>Previous standings archived. Refresh the portal to see the new challenges and scores.</p>
          <button class="btn primary" data-refresh>Refresh portal</button></div>`;
        find('[data-refresh]').onclick=refresh;
        focus(find('[data-refresh]'));
      }else draw(result);
    }catch(e){
      if(!error)host.innerHTML='<div class="card"><p class="tm-error" role="alert"></p><button class="btn ghost" data-retry>Retry</button></div>';
      if(find('[data-retry]'))find('[data-retry]').onclick=()=>perform();
      const message=find('.tm-error');
      message.textContent=e.message||'Could not confirm the change. Reload to check the term.';
      focus(message);
    }finally{busy=false;host.removeAttribute('aria-busy')}
  }
  function draw(s){
    const c=s.current;
    host.innerHTML=`<div class="tm-head"><div><small>SCORING TERM</small><h2>${esc(c.name)}</h2>${range(c.start_date,c.end_date)}</div>
      <span class="tm-state">${s.today>c.end_date?'Ended':s.today<c.start_date?'Upcoming':'In progress'}</span></div>
      <div class="tm-grid"><div>${s.plan?planned(s):editor(s)}<div class="tm-error" role="alert"></div></div>
      <aside><div class="card"><h3>Archived standings</h3>
        ${s.archives.map(a=>`<button class="tm-archive" data-history="${esc(a.id)}"><strong>${esc(a.name)} →</strong><span class="tm-meta">${range(a.start_date,a.end_date)}</span></button>`).join('')||'<p>The first archive will appear when the next term starts.</p>'}
        </div><div class="card"><h3>What changes?</h3><p>At activation, KUDOS saves the final team and individual standings, including phone points and adjustments.</p>
        <p>Old challenge entries stay in history. New copies start empty. Recognition, safety and innovation entries dated within the new term count automatically.</p>
        <p>Members keep their phone links and opt in again for new challenges.</p></div></aside></div>`;
    host.querySelectorAll('[data-history]').forEach(b=>b.onclick=()=>perform('archive',{id:b.dataset.history}));
    if(s.plan){
      find('[data-cancel]').onclick=()=>{if(confirm('Cancel the scheduled term? Current scores and challenges will stay unchanged.'))perform('cancel',{id:s.plan.id})};
      if(find('[data-activate]'))find('[data-activate]').onclick=()=>{if(confirm('Archive the current standings and start the scheduled term now?'))perform('activate',{id:s.plan.id})};
      return;
    }
    const form=find('[data-editor]'),review=find('[data-review]');
    const boxes=()=>[...form.querySelectorAll('[name=copy]')];
    function update(){
      for(const group of form.querySelectorAll('.tm-group')){
        const b=group.querySelector('[data-group]'),n=group.querySelectorAll('[name=copy]:checked').length,total=group.querySelectorAll('[name=copy]').length;
        b.indeterminate=n>0&&n<total;b.checked=n===total;
        group.querySelector('[data-count]').textContent=n+' of '+total+' selected';
      }
      find('[data-total]').textContent=boxes().filter(b=>b.checked).length+' team copies selected';
      find('#tm-end').min=[s.today,find('#tm-start').value].sort().pop();
    }
    form.onchange=e=>{
      if(e.target.matches('[data-group]'))e.target.closest('.tm-group').querySelectorAll('[name=copy]').forEach(b=>b.checked=e.target.checked);
      update();
    };
    for(const option of ['all','none'])find('[data-'+option+']').onclick=()=>{boxes().forEach(b=>b.checked=option==='all');update()};
    update();
    form.onsubmit=e=>{
      e.preventDefault();
      const fd=new FormData(form),name=fd.get('name').trim(),start=fd.get('start'),end=fd.get('end'),selected=fd.getAll('copy');
      if(!name){find('#tm-name').focus();return}
      const now=start<=s.today,items=s.choices.filter(c=>selected.includes(c.id));
      form.hidden=true;review.hidden=false;
      review.innerHTML=`<h3>Review ${esc(name)}</h3><p>${range(start,end)}</p>
        <p class="tm-note">${now?'Confirmation immediately archives':'On the first day, KUDOS will archive'} <strong>${esc(c.name)}</strong> and retire all its challenges. Archived standings are read only.</p>
        <h4>${selected.length} team copies · ${new Set(items.map(c=>c.team_id)).size} teams</h4>
        ${summary(items)}
        <div class="tm-actions"><button class="btn ghost" data-edit>Back to edit</button>
        <button class="btn primary" data-confirm>${now?'Archive and start term':'Schedule term'}</button></div>`;
      focus(review.querySelector('h3'));
      find('[data-edit]').onclick=()=>{if(!busy){review.hidden=true;form.hidden=false;find('.tm-error').textContent='';focus(form.querySelector('h3'))}};
      find('[data-confirm]').onclick=()=>perform('plan',{name,start,end,selected,reviewed_on:s.today,revision:s.revision,previous:c.id});
    };
  }
  await perform();
}
