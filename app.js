const CFG = window.KUDOS_CONFIG || {};
const SUPABASE_KEY = CFG.SUPABASE_PUBLISHABLE_KEY || CFG.SUPABASE_ANON_KEY || '';
const SUPABASE_READY = !!(CFG.SUPABASE_URL && SUPABASE_KEY && window.supabase);
const supabase = SUPABASE_READY ? window.supabase.createClient(CFG.SUPABASE_URL, SUPABASE_KEY) : null;
window.KUDOS_SUPABASE = supabase;

const PSFS = [
  'Fatigue','Stress','Time Pressure','Cognitive Workload','Physical Conditioning',
  'Environment','Tooling & Equipment','Motivation','Personal Resilience'
];

const state = {
  view: 'home',
  mode: SUPABASE_READY ? 'supabase' : 'demo',
  profileId: localStorage.getItem('kudos_profile') || '',
  teamFilter: '',
  profileFilter: '',
  challengeFilter: 'all',
  progressMode: 'team',
  reportChallengeKey: '',
  reportView: 'dashboard',
  reportDisplay: false,
  lastDataRefreshAt: null,
  data: null,
  notice: '',
  authUser: null,
  appUser: null
};

const uid = (prefix='ID') => `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2,6).toUpperCase()}`;
// Weekly participation is measured on the UK calendar, including across BST transitions.
const today = () => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return `${values.year}-${values.month}-${values.day}`;
};
const esc = (s='') => String(s).replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#039;','"':'&quot;'}[c]));
const fmt = n => Number(n || 0).toLocaleString('en-GB', {maximumFractionDigits:2});
const pct = n => `${(Number(n || 0) * 100).toFixed(Number(n||0) < .01 ? 2 : 1)}%`;
const clamp = (n,min,max) => Math.max(min,Math.min(max,n));

function seedDemo(){
  const end = '2026-12-11', start='2026-09-01';
  return {
    teams: Array.from({length:8},(_,i)=>({id:`team-${i+1}`,name:`Team ${i+1}`})),
    profiles: [
      {id:'PROF-00001',name:'Paul Rendle',team_id:'team-1',role:'user',active:true},
      {id:'PROF-00002',name:'Jay Partington',team_id:'team-5',role:'user',active:true},
      {id:'PROF-00003',name:'Performance Rep',team_id:'team-1',role:'rep',active:true}
    ],
    challenges: [
      {id:'CH-00001',code:'CH-00001',team_id:'team-1',title:'Lift Together',description:'Bench, squat or lift the combined weight as a team.',target:105000,unit:'kg',source_type:'progress',start_date:start,end_date:end,active:true,psfs:['Physical Conditioning','Motivation','Personal Resilience']},
      {id:'CH-00002',code:'CH-00002',team_id:'team-1',title:'Cycle Together',description:'Collectively cycle the length of the equator.',target:40075,unit:'km',source_type:'progress',start_date:start,end_date:end,active:true,psfs:['Physical Conditioning','Stress','Motivation','Personal Resilience']},
      {id:'CH-00003',code:'CH-00003',team_id:'team-1',title:'Recovery Nights',description:'Record nights where you achieved your personal recovery target.',target:900,unit:'nights',source_type:'progress',start_date:start,end_date:end,active:true,psfs:['Fatigue','Cognitive Workload','Personal Resilience']},
      {id:'CH-00004',code:'CH-00004',team_id:'team-1',title:'Pause to Perform',description:'Record deliberate pauses before demanding or safety-critical activity.',target:900,unit:'pauses',source_type:'progress',start_date:start,end_date:end,active:true,psfs:['Time Pressure','Cognitive Workload','Fatigue']},
      {id:'CH-00005',code:'CH-00005',team_id:'team-1',title:'Fix the Friction',description:'Make small improvements that make the workplace or way of working easier.',target:30,unit:'improvements',source_type:'progress',start_date:start,end_date:end,active:true,psfs:['Environment','Tooling & Equipment','Time Pressure']},
      {id:'CH-00006',code:'CH-00006',team_id:'team-1',title:'Recognise Someone',description:'Recognise useful contribution and CHF Performance behaviours.',target:60,unit:'recognitions',source_type:'recognition',start_date:start,end_date:end,active:true,psfs:['Motivation','Personal Resilience']},
      {id:'CH-00007',code:'CH-00007',team_id:'team-1',title:'Innovation',description:'Submit ideas that could make the team safer, simpler or more effective.',target:20,unit:'ideas',source_type:'innovation',start_date:start,end_date:end,active:true,psfs:['Environment','Tooling & Equipment','Motivation']},
      {id:'CH-00008',code:'CH-00008',team_id:'team-1',title:'Flight Safety',description:'Contribute to the safety learning system through valid safety submissions.',target:20,unit:'submissions',source_type:'safety',start_date:start,end_date:end,active:true,psfs:['Time Pressure','Cognitive Workload','Environment']},
      {id:'CH-00009',code:'CH-00009',team_id:'team-5',title:'Learn & Share',description:'Stand up and brief, share knowledge and learn together.',target:30,unit:'shares',source_type:'progress',start_date:start,end_date:end,active:true,psfs:['Cognitive Workload','Motivation','Personal Resilience']}
    ],
    progress: [
      {id:'PU-001',profile_id:'PROF-00001',challenge_id:'CH-00001',value:5,date:'2026-08-26',note:''},
      {id:'PU-002',profile_id:'PROF-00001',challenge_id:'CH-00002',value:5,date:'2026-08-26',note:''},
      {id:'PU-003',profile_id:'PROF-00002',challenge_id:'CH-00009',value:1,date:'2026-08-30',note:''}
    ],
    recognition: [], innovation: [], safety: []
  };
}

function loadDemo(){
  let raw = localStorage.getItem('kudos_demo_data');
  if(!raw){ const d=seedDemo(); localStorage.setItem('kudos_demo_data',JSON.stringify(d)); return d; }
  try{return JSON.parse(raw)}catch{const d=seedDemo(); localStorage.setItem('kudos_demo_data',JSON.stringify(d)); return d;}
}
function saveDemo(){ if(state.mode==='demo') localStorage.setItem('kudos_demo_data',JSON.stringify(state.data)); }

async function loadAllProgressHistory(){
  const rows=[];
  const pageSize=500;
  // A single API response cuts off at 1,000 rows; historical progress currently exceeds that.
  for(let from=0;from<100000;from+=pageSize){
    const {data,error}=await supabase.from('progress_history')
      .select('challenge_id,profile_id,entry_date,daily_value')
      .order('entry_date').order('challenge_id').order('profile_id')
      .range(from,from+pageSize-1);
    if(error)throw error;
    rows.push(...(data||[]));
    if(!data||data.length<pageSize)return {data:rows,error:null};
  }
  throw new Error('Progress history exceeded the supported reporting range.');
}

async function loadAllProgressEntryFeed(){
  const rows=[];
  const pageSize=500;
  // Load all recorded entries in deterministic order. A single Supabase
  // select silently truncates at the project's 1,000-row API response cap.
  for(let from=0;from<100000;from+=pageSize){
    const {data,error}=await supabase.from('progress_entry_feed')
      .select('id,profile_id,challenge_id,value,entry_date,note,created_at')
      .order('entry_date',{ascending:false})
      .order('created_at',{ascending:false})
      .order('id',{ascending:false})
      .range(from,from+pageSize-1);
    if(error)throw error;
    rows.push(...(data||[]));
    if(!data||data.length<pageSize)return {data:rows,error:null};
  }
  throw new Error('Progress entry feed exceeded the supported reporting range.');
}

async function loadPublishedSafetyLog(){
  const rows=[];
  const pageSize=200;
  // The security-invoker view and underlying RLS only expose entries whose
  // manager follow-up status is actioning, resolved or closed.
  for(let from=0;from<40000;from+=pageSize){
    const {data,error}=await supabase.from('kudos_safety_log')
      .select('id,profile_id,contributor_name,contributor_profile_code,team_id,team_name,team_nickname,category,description,external_reference,entry_date,created_at,status,manager_update,manager_updated_at')
      .order('entry_date',{ascending:false})
      .order('created_at',{ascending:false})
      .order('id',{ascending:false})
      .range(from,from+pageSize-1);
    if(error)throw error;
    rows.push(...(data||[]));
    if(!data||data.length<pageSize)return {data:rows,error:null};
  }
  throw new Error('The published Safety Log exceeded its supported range.');
}

async function loadSupabase(){
  const [teams,profiles,challenges,psfs,challengePsfs,challengeProgress,profileTotals,profileScores,teamScores,progressHistory,progressEntryFeed,safetyLog,achievementTotals,weeklyActivity,weeklyPsfEngagement,currentWeekHistory] = await Promise.all([
    supabase.from('teams').select('*').order('name'),
    supabase.from('profiles').select('*').eq('active',true).order('name'),
    supabase.from('challenges').select('*').eq('active',true).order('start_date'),
    supabase.from('psfs').select('*').order('display_order'),
    supabase.from('challenge_psfs').select('*'),
    supabase.from('challenge_progress').select('*'),
    // The view contains one row for every active profile × active challenge. Loading all rows can exceed Supabase's API row cap and silently truncate real contributions. Zero rows are equivalent to no contribution in the UI, so only fetch recorded contributions.
    supabase.from('profile_challenge_totals').select('*').gt('contribution',0).order('challenge_id').order('profile_id'),
    supabase.from('profile_scores').select('*'),
    supabase.from('team_scores').select('*'),
    loadAllProgressHistory(),
    loadAllProgressEntryFeed(),
    loadPublishedSafetyLog(),
    supabase.from('profile_achievement_totals').select('*'),
    supabase.from('profile_weekly_activity').select('*').order('week_start'),
    // These tables grow every week; fetching the whole PSF table exceeded the 1,000-row API cap.
    supabase.from('profile_weekly_psf_engagement').select('*').eq('week_start',weekStartISO()),
    // Load current-week challenge details separately so the PSF source labels cannot be
    // dropped by the historical progress feed's own 1,000-row API cap.
    supabase.from('progress_history').select('challenge_id,profile_id,entry_date,daily_value')
      .gte('entry_date',weekStartISO()).lt('entry_date',shiftWeek(weekStartISO(),1))
  ]);
  const err=[teams,profiles,challenges,psfs,challengePsfs,challengeProgress,profileTotals,profileScores,teamScores,progressHistory,progressEntryFeed,safetyLog,achievementTotals,weeklyActivity,weeklyPsfEngagement,currentWeekHistory].find(x=>x.error);
  if(err?.error) throw err.error;
  const psfMap = Object.fromEntries(psfs.data.map(x=>[x.id,x.name]));
  const cPsfs = {};
  challengePsfs.data.forEach(x => (cPsfs[x.challenge_id] ||= []).push(psfMap[x.psf_id]));
  return {
    teams:(teams.data||[]).map(t=>({
      ...t,
      canonical_name:t.name,
      name:t.nickname && t.nickname!==t.name ? `${t.name} — ${t.nickname}` : t.name
    })), profiles:profiles.data,
    challenges:challenges.data.map(c=>({...c,psfs:cPsfs[c.id]||[]})),
    challengeProgress:challengeProgress.data,
    profileTotals:profileTotals.data,
    profileScores:profileScores.data,
    teamScores:teamScores.data,
    progressHistory:progressHistory.data,
    progressEntryFeed:progressEntryFeed.data||[],
    safetyLog:safetyLog.data||[],
    achievementTotals:achievementTotals.data||[],
    weeklyActivity:weeklyActivity.data||[],
    weeklyPsfEngagement:weeklyPsfEngagement.data||[],
    currentWeekHistory:currentWeekHistory.data||[],
    progress:[], recognition:[], innovation:[], safety:[]
  };
}


async function loadAdminEntries(){
  if(state.mode!=='supabase' || !isFullAdmin()) return {progress:[],recognition:[],innovation:[],safety:[]};
  const [progress,recognition,innovation,safety] = await Promise.all([
    supabase.from('progress_entries').select('*').order('created_at',{ascending:false}).limit(100),
    supabase.from('recognition_entries').select('*').order('created_at',{ascending:false}).limit(100),
    supabase.from('innovation_entries').select('*').order('created_at',{ascending:false}).limit(100),
    supabase.from('safety_entries').select('*').order('created_at',{ascending:false}).limit(100)
  ]);
  const err=[progress,recognition,innovation,safety].find(x=>x.error);
  if(err?.error) throw err.error;
  return {
    progress:progress.data||[],
    recognition:recognition.data||[],
    innovation:innovation.data||[],
    safety:safety.data||[]
  };
}


async function loadAdminSession(){
  if(state.mode!=='supabase' || !supabase) return;
  const {data:{session}} = await supabase.auth.getSession();
  state.authUser = session?.user || null;
  state.appUser = null;
  state.workspaceAccess = [];
  if(state.authUser){
    const [legacyRes, accessRes] = await Promise.all([
      supabase.from('app_users').select('*').eq('auth_user_id',state.authUser.id).maybeSingle(),
      supabase.from('workspace_access').select('*').eq('auth_user_id',state.authUser.id).eq('active',true)
    ]);
    if(!accessRes.error) state.workspaceAccess = accessRes.data || [];
    if(!legacyRes.error && legacyRes.data){
      state.appUser = legacyRes.data;
    }else if(!accessRes.error){
      const workspaceAdmin=state.workspaceAccess.find(a=>a.role==='workspace_admin');
      const orgAdmin=state.workspaceAccess.find(a=>a.role==='organisation_admin');
      const teamRep=state.workspaceAccess.find(a=>a.role==='team_rep');
      const viewer=state.workspaceAccess.find(a=>a.role==='report_viewer');
      const managerAccess=state.workspaceAccess.filter(a=>['safety_manager','innovation_manager','recognition_manager'].includes(a.role));
      const managerTypes=managerAccess.map(a=>a.role.replace('_manager',''));
      if(workspaceAdmin) state.appUser={auth_user_id:state.authUser.id,role:'admin',team_id:null,platform_role:'workspace_admin',workspace_id:workspaceAdmin.workspace_id};
      else if(orgAdmin) state.appUser={auth_user_id:state.authUser.id,role:'org_admin',team_id:null,platform_role:'organisation_admin',organisation_id:orgAdmin.organisation_id,workspace_id:orgAdmin.workspace_id};
      else if(teamRep) state.appUser={auth_user_id:state.authUser.id,role:'rep',team_id:teamRep.team_id,platform_role:'team_rep',workspace_id:teamRep.workspace_id};
      else if(managerAccess.length) state.appUser={auth_user_id:state.authUser.id,role:'manager',team_id:null,platform_role:'contribution_manager',manager_types:managerTypes,workspace_id:managerAccess[0].workspace_id};
      else if(viewer) state.appUser={auth_user_id:state.authUser.id,role:'viewer',team_id:null,platform_role:'report_viewer',organisation_id:viewer.organisation_id,workspace_id:viewer.workspace_id};
    }
  }
}
function isAdmin(){ return ['rep','admin','org_admin'].includes(state.appUser?.role); }
function isFullAdmin(){ return state.appUser?.role==='admin'; }
function adminTeamId(){
  if(state.appUser?.role==='rep') return state.appUser.team_id;
  return state.teamFilter || currentProfile()?.team_id || state.data?.teams?.[0]?.id || '';
}


async function loadContributorFollowups(profileId){
  if(state.mode!=='supabase' || !profileId) return [];
  const {data,error}=await supabase.from('contribution_followups')
    .select('contribution_type,contribution_id,contribution_label,entry_date,status,manager_update,manager_updated_at')
    .eq('contributor_profile_id',profileId)
    .order('entry_date',{ascending:false})
    .order('created_at',{ascending:false});
  if(error) throw error;
  return data||[];
}

async function refresh(){
  try{
    if(state.mode==='supabase') await loadAdminSession();
    state.data = state.mode==='demo' ? loadDemo() : await loadSupabase();
    if(state.mode==='supabase' && isFullAdmin()) state.data.adminEntries = await loadAdminEntries();
    state.lastDataRefreshAt = Date.now();

    // A normal KUDOS profile is deliberately remembered only in this browser/device.
    // Never fall back to the first database profile on a new device.
    if(state.profileId && !state.data.profiles.some(p=>p.id===state.profileId)){
      state.profileId='';
      state.profileFilter='';
      localStorage.removeItem('kudos_profile');
    }

    if(state.profileId){
      state.profileFilter = state.profileId;
      state.teamFilter = currentProfile()?.team_id || state.teamFilter || state.data.teams[0]?.id || '';
    }else{
      state.profileFilter='';
      if(!state.teamFilter) state.teamFilter=state.data.teams[0]?.id || '';
    }

    const owner=state.profileId,snapshot=state.data;
    const followups=owner?await loadContributorFollowups(owner):[];
    if(owner!==state.profileId||snapshot!==state.data)return;
    snapshot.contributionFollowups=followups;
    render();

    // Full-screen reports can keep running if the saved profile is retired.
    if(!currentProfile() && !state.reportDisplay){
      showModal(profileModal(true));
    }
  }catch(e){
    console.error(e); state.notice=`Could not load data: ${e.message||e}`; render();
  }
}

window.KUDOS_REFRESH = refresh;

function currentProfile(){ return state.data?.profiles.find(p=>p.id===state.profileId); }
function teamName(id){return state.data?.teams.find(t=>t.id===id)?.name || 'Team';}
function challengeById(id){return state.data?.challenges.find(c=>c.id===id);}
function profileById(id){return state.data?.profiles.find(p=>p.id===id);}

function demoChallengeStats(challenge){
  const teamProfiles = state.data.profiles.filter(p=>p.team_id===challenge.team_id).map(p=>p.id);
  let entries=[], actual=0;
  if(challenge.source_type==='progress'){
    entries=state.data.progress.filter(x=>x.challenge_id===challenge.id); actual=entries.reduce((a,x)=>a+Number(x.value||0),0);
  } else if(challenge.source_type==='recognition'){
    entries=state.data.recognition.filter(x=>teamProfiles.includes(x.submitter_profile_id)); actual=entries.length;
  } else if(challenge.source_type==='innovation'){
    entries=state.data.innovation.filter(x=>teamProfiles.includes(x.profile_id)); actual=entries.length;
  } else if(challenge.source_type==='safety'){
    entries=state.data.safety.filter(x=>teamProfiles.includes(x.profile_id)); actual=entries.length;
  }
  const contributors=new Set(entries.map(x=>x.profile_id||x.submitter_profile_id)).size;
  return {challenge_id:challenge.id,actual,target:Number(challenge.target),completion:Number(challenge.target)?actual/Number(challenge.target):0,remaining:Math.max(Number(challenge.target)-actual,0),contributors};
}
function challengeStats(challenge){
  if(state.mode==='demo') return demoChallengeStats(challenge);
  const s=state.data.challengeProgress.find(x=>x.challenge_id===challenge.id);
  return s ? {challenge_id:challenge.id,actual:Number(s.actual_progress||0),target:Number(s.target||challenge.target),completion:Number(s.completion||0),remaining:Number(s.remaining||0),contributors:Number(s.contributors||0)} : {actual:0,target:Number(challenge.target),completion:0,remaining:Number(challenge.target),contributors:0};
}
function personalContribution(profileId, challenge){
  if(state.mode==='supabase'){
    const r=state.data.profileTotals.find(x=>x.profile_id===profileId && x.challenge_id===challenge.id); return Number(r?.contribution||0);
  }
  if(challenge.source_type==='progress') return state.data.progress.filter(x=>x.profile_id===profileId&&x.challenge_id===challenge.id).reduce((a,x)=>a+Number(x.value||0),0);
  if(challenge.source_type==='recognition') return state.data.recognition.filter(x=>x.submitter_profile_id===profileId).length;
  if(challenge.source_type==='innovation') return state.data.innovation.filter(x=>x.profile_id===profileId).length;
  if(challenge.source_type==='safety') return state.data.safety.filter(x=>x.profile_id===profileId).length;
  return 0;
}
function demoChallengeKudos(profileId){
  return state.data.challenges
    .filter(c=>c.active!==false && c.source_type==='progress' && Number(c.target||0)>0)
    .reduce((sum,c)=>sum + Math.min((personalContribution(profileId,c) / Number(c.target)) * 1000, 100), 0);
}
function profileScore(profileId){
  if(state.mode==='supabase') return Number(state.data.profileScores.find(x=>x.profile_id===profileId)?.kudos_score||0);
  const progress=demoChallengeKudos(profileId);
  const special=20*(state.data.recognition.filter(x=>x.submitter_profile_id===profileId).length+state.data.innovation.filter(x=>x.profile_id===profileId).length+state.data.safety.filter(x=>x.profile_id===profileId).length);
  return progress+special;
}
function scoreBreakdown(profileId){
  if(state.mode==='supabase'){
    const s=state.data.profileScores.find(x=>x.profile_id===profileId)||{};
    return {progress:Number(s.challenge_points||0),recognition:Number(s.recognition_points||0),innovation:Number(s.innovation_points||0),safety:Number(s.safety_points||0),total:Number(s.kudos_score||0)};
  }
  const progress=demoChallengeKudos(profileId);
  const recognition=state.data.recognition.filter(x=>x.submitter_profile_id===profileId).length*20;
  const innovation=state.data.innovation.filter(x=>x.profile_id===profileId).length*20;
  const safety=state.data.safety.filter(x=>x.profile_id===profileId).length*20;
  return {progress,recognition,innovation,safety,total:progress+recognition+innovation+safety};
}
function teamScore(teamId){
  if(state.mode==='supabase') return Number(state.data.teamScores.find(x=>x.team_id===teamId)?.kudos_score||0);
  return state.data.profiles.filter(p=>p.team_id===teamId).reduce((a,p)=>a+profileScore(p.id),0);
}
function activeTeamChallenges(teamId){return state.data.challenges.filter(c=>c.team_id===teamId&&c.active!==false);}
function teamAverage(teamId){const cs=activeTeamChallenges(teamId); return cs.length?cs.reduce((a,c)=>a+Math.min(challengeStats(c).completion,1),0)/cs.length:0;}
function psfCoverage(teamId){
  const covered=new Set(); activeTeamChallenges(teamId).forEach(c=>(c.psfs||[]).forEach(p=>covered.add(p)));
  return {count:covered.size,covered};
}

function individualPsfEngagement(profileId){
  const currentWeek=weekStartISO();
  const weeklyRows=(state.data?.weeklyPsfEngagement||[])
    .filter(x=>x.profile_id===profileId && x.week_start===currentWeek);
  const byName=new Map(weeklyRows.map(x=>[x.psf_name,x]));

  // Work out which current-week challenge contributions created each PSF.
  const challengeSources={};
  (state.data?.currentWeekHistory||[])
    .filter(x=>x.profile_id===profileId && String(x.entry_date||'')>=currentWeek && Number(x.daily_value||0)>0)
    .forEach(x=>{
      const challenge=challengeById(x.challenge_id);
      if(!challenge) return;
      (challenge.psfs||[]).forEach(psf=>{
        (challengeSources[psf] ||= new Set()).add(challenge.title);
      });
    });

  const factors=PSFS.map(name=>{
    const row=byName.get(name);
    const sources=[...(challengeSources[name]||[])];
    if((row?.source_types||[]).includes('innovation') && !sources.includes('Innovation')) sources.push('Innovation');
    return {
      name,
      engaged:Boolean(row),
      actionCount:Number(row?.action_count||0),
      sourceTypes:row?.source_types||[],
      sources
    };
  });
  const engaged=factors.filter(x=>x.engaged);
  return {count:engaged.length,factors,engaged,weekStart:currentWeek};
}
function psfEngagementCard(profileId,teamId){
  if(!profileId) return '';
  const personal=individualPsfEngagement(profileId);
  const portfolio=psfCoverage(teamId);
  const chips=personal.factors.map(f=>`
    <div class="psf-engagement-item ${f.engaged?'engaged':'not-engaged'}" title="${f.engaged?esc(`${f.actionCount} contribution${f.actionCount===1?'':'s'} this week${f.sourceTypes?.includes('innovation')?' • includes Innovation → Tooling & Equipment':''}`):'Not tackled this week'}">
      <span class="psf-state">${f.engaged?'✓':'○'}</span>
      <span><strong>${esc(f.name)}</strong><small>${f.engaged?`${f.actionCount} contribution${f.actionCount===1?'':'s'} this week`:'Not tackled this week'}</small>${f.name==='Tooling & Equipment'?'<span class="psf-standard-note">Submitting an idea contributes to this PSF.</span>':''}${f.engaged&&f.sources.length?`<span class="psf-source-list">${f.sources.map(s=>`<span class="psf-source-chip">${esc(s)}</span>`).join('')}</span>`:''}</span>
    </div>`
  ).join('');
  return `<details class="card metric psf-metric-dropdown">
    <summary class="psf-metric-summary">
      <div>
        <div class="label">My PSFs this week</div>
        <div class="value">${personal.count}/9</div>
        <div class="sub">Performance Shaping Factors tackled since Monday</div>
      </div>
      <span class="summary-chevron">⌄</span>
    </summary>
    <div class="psf-metric-details">
      <p class="help">Weekly coverage resets each Monday. A linked challenge contribution counts toward its PSFs; an Innovation contribution counts toward Tooling &amp; Equipment.</p>
      <div class="psf-engagement-grid">${chips}</div>
      <div class="psf-portfolio-note">Your team's current challenge portfolio covers <strong>${portfolio.count}/9 PSFs</strong>. Grey factors are opportunities to broaden this week's performance habits.</div>
    </div>
  </details>`;
}

function ordinal(n){
  n=Number(n||0);
  const mod100=n%100;
  if(mod100>=11&&mod100<=13) return `${n}th`;
  return `${n}${n%10===1?'st':n%10===2?'nd':n%10===3?'rd':'th'}`;
}
function kudosRanking(profileId){
  const rows=(state.data?.profiles||[])
    .filter(p=>p.active!==false)
    .map(p=>({profile_id:p.id,score:profileScore(p.id),name:p.name}))
    .sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name));
  let rank=0,lastScore=null,seen=0;
  rows.forEach(r=>{
    seen++;
    if(lastScore===null||r.score!==lastScore) rank=seen;
    r.rank=rank;
    lastScore=r.score;
  });
  const row=rows.find(r=>r.profile_id===profileId);
  const total=rows.length||1;
  const exactRank=row?.rank||total;
  const topPercent=Math.max(1,Math.ceil((exactRank/total)*100));
  const score=Number(row?.score||0);
  let tag='KUDOS Starter',tone='starter';
  if(score>0&&topPercent<=10){tag='KUDOS Elite';tone='elite';}
  else if(score>0&&topPercent<=25){tag='KUDOS Leader';tone='leader';}
  else if(score>0&&topPercent<=50){tag='KUDOS Contributor';tone='contributor';}
  return {rank:exactRank,total,topPercent,score,tag,tone};
}
function kudosRankTag(profileId,compact=false){
  if(!profileId) return '';
  const r=kudosRanking(profileId);
  return `<span class="kudos-rank-tag rank-${r.tone} ${compact?'compact':''}">${esc(r.tag)}</span>`;
}
function achievementSummary(profileId){
  return (state.data?.achievementTotals||[]).find(x=>x.profile_id===profileId)||{
    profile_id:profileId,total_actions:0,progress_entries:0,recognition_entries:0,
    innovation_entries:0,safety_entries:0,distinct_challenges:0,active_weeks:0
  };
}
function weekStartISO(dateString=today()){
  const d=new Date(`${dateString}T12:00:00`);
  const offset=(d.getDay()+6)%7;
  d.setDate(d.getDate()-offset);
  return d.toISOString().slice(0,10);
}
function shiftWeek(weekStart,deltaWeeks){
  const d=new Date(`${weekStart}T12:00:00`);
  d.setDate(d.getDate()+deltaWeeks*7);
  return d.toISOString().slice(0,10);
}
function profileWeeklyRows(profileId){
  return (state.data?.weeklyActivity||[])
    .filter(x=>x.profile_id===profileId)
    .sort((a,b)=>String(a.week_start).localeCompare(String(b.week_start)));
}
function longestWeeklyStreak(profileId){
  const weeks=[...new Set(profileWeeklyRows(profileId).map(x=>x.week_start))].sort();
  let best=0,current=0,previous='';
  weeks.forEach(w=>{
    current=previous&&shiftWeek(previous,1)===w ? current+1 : 1;
    best=Math.max(best,current);
    previous=w;
  });
  return best;
}
function personalCappedChallenges(profileId){
  return Number(achievementSummary(profileId).capped_challenges||0);
}
function tierBadge(count,tiers,baseTitle,icon,description){
  let earned=null;
  tiers.forEach(t=>{if(count>=t.min) earned=t;});
  if(!earned) return null;
  return {title:`${baseTitle} · ${earned.label}`,icon,description:description(earned),kind:'permanent'};
}
function weeklyBadges(profileId){
  const current=weekStartISO();
  const rows=state.data?.weeklyActivity||[];
  const row=rows.find(x=>x.profile_id===profileId&&x.week_start===current);
  if(!row||Number(row.action_count||0)<=0) return [];
  const p=profileById(profileId);
  const teamId=p?.team_id;
  const currentRows=rows.filter(x=>x.week_start===current&&Number(x.kudos_gained||0)>0);
  const teamIds=new Set((state.data?.profiles||[]).filter(x=>x.team_id===teamId).map(x=>x.id));
  const teamRows=currentRows.filter(x=>teamIds.has(x.profile_id));
  const maxGlobal=Math.max(0,...currentRows.map(x=>Number(x.kudos_gained||0)));
  const maxTeam=Math.max(0,...teamRows.map(x=>Number(x.kudos_gained||0)));
  const previousWeek=shiftWeek(current,-1);
  const previous=rows.find(x=>x.profile_id===profileId&&x.week_start===previousWeek);
  const delta=previous?Number(row.kudos_gained||0)-Number(previous.kudos_gained||0):null;
  const improved=currentRows.map(x=>{
    const prev=rows.find(y=>y.profile_id===x.profile_id&&y.week_start===previousWeek);
    return prev?{profile_id:x.profile_id,delta:Number(x.kudos_gained||0)-Number(prev.kudos_gained||0)}:null;
  }).filter(Boolean);
  const maxDelta=Math.max(0,...improved.map(x=>x.delta));
  const previousActive=profileWeeklyRows(profileId).filter(x=>x.week_start<current).at(-1);
  const gapWeeks=previousActive?Math.round((new Date(`${current}T12:00:00`)-new Date(`${previousActive.week_start}T12:00:00`))/(7*86400000)):0;
  const out=[{title:'Showing Up',icon:'✓',description:'Contributed to KUDOS this week.',kind:'weekly'}];
  const psfCount=individualPsfEngagement(profileId).count;
  if(psfCount>=9) out.push({title:'PSF Explorer · Gold',icon:'9',description:'Tackled all 9 Performance Shaping Factors this week.',kind:'weekly'});
  else if(psfCount>=6) out.push({title:'PSF Explorer · Silver',icon:'6',description:'Tackled at least 6 Performance Shaping Factors this week.',kind:'weekly'});
  else if(psfCount>=3) out.push({title:'PSF Explorer · Bronze',icon:'3',description:'Tackled at least 3 Performance Shaping Factors this week.',kind:'weekly'});
  if(maxTeam>0&&Number(row.kudos_gained||0)===maxTeam) out.push({title:'Team MVP This Week',icon:'◆',description:'Highest KUDOS gain in your team this week.',kind:'weekly'});
  if(maxGlobal>0&&Number(row.kudos_gained||0)===maxGlobal) out.push({title:'Top Contributor This Week',icon:'★',description:'Highest KUDOS gain across all teams this week.',kind:'weekly'});
  if(previous&&delta>0) out.push({title:'Momentum',icon:'↗',description:'Improved your KUDOS gain compared with last week.',kind:'weekly'});
  if(previous&&delta===maxDelta&&maxDelta>0) out.push({title:'Most Improved This Week',icon:'↑',description:'Largest week-on-week KUDOS gain.',kind:'weekly'});
  if(gapWeeks>=2) out.push({title:'Comeback',icon:'↻',description:'Back contributing after at least one full week away.',kind:'weekly'});
  return out;
}
function earnedBadges(profileId){
  const a=achievementSummary(profileId);
  const streak=longestWeeklyStreak(profileId);
  const typeCount=[a.progress_entries,a.recognition_entries,a.innovation_entries,a.safety_entries].filter(x=>Number(x||0)>0).length;
  const badges=[];
  if(Number(a.total_actions||0)>=1) badges.push({title:'First Step',icon:'1',description:'Made your first KUDOS contribution.',kind:'permanent'});
  if(Number(a.total_actions||0)>=3) badges.push({title:'Getting Going',icon:'3',description:'Made at least 3 KUDOS contributions.',kind:'permanent'});
  const consistency=tierBadge(streak,[{min:2,label:'Bronze'},{min:4,label:'Silver'},{min:8,label:'Gold'}],'Consistency','∞',t=>`${t.min}+ consecutive active weeks.`);
  if(consistency) badges.push(consistency);
  if(Number(a.distinct_challenges||0)>=3) badges.push({title:'Team Player',icon:'T',description:'Contributed to at least 3 different challenges.',kind:'permanent'});
  if(personalCappedChallenges(profileId)>=1) badges.push({title:'Challenge Finisher',icon:'✓',description:'Reached the 100-KUDOS personal cap on a challenge.',kind:'permanent'});
  const recogniser=tierBadge(Number(a.recognition_entries||0),[{min:1,label:'Bronze'},{min:5,label:'Silver'},{min:10,label:'Gold'}],'Recogniser','★',t=>`${t.min}+ recognition submission${t.min===1?'':'s'}.`);
  if(recogniser) badges.push(recogniser);
  const ideas=tierBadge(Number(a.innovation_entries||0),[{min:1,label:'Bronze'},{min:3,label:'Silver'},{min:5,label:'Gold'}],'Idea Generator','↗',t=>`${t.min}+ innovation submission${t.min===1?'':'s'}.`);
  if(ideas) badges.push(ideas);
  if(Number(a.safety_entries||0)>=1) badges.push({title:'Safety Minded',icon:'!',description:'Made a Flight Safety contribution.',kind:'permanent'});
  if(typeCount>=3) badges.push({title:'All-Rounder',icon:'◎',description:'Contributed across at least 3 KUDOS contribution types.',kind:'permanent'});
  return [...weeklyBadges(profileId),...badges];
}
function nextBadgeGoal(profileId){
  const a=achievementSummary(profileId);
  const streak=longestWeeklyStreak(profileId);
  const psfCount=individualPsfEngagement(profileId).count;
  if(Number(a.total_actions||0)<1) return {title:'First Step',progress:'0 / 1',text:'Make your first KUDOS contribution.'};
  if(psfCount<3) return {title:'PSF Explorer · Bronze',progress:`${psfCount} / 3 PSFs`,text:'Tackle 3 different Performance Shaping Factors this week.'};
  if(psfCount<6) return {title:'PSF Explorer · Silver',progress:`${psfCount} / 6 PSFs`,text:'Broaden your activity to 6 PSFs this week.'};
  if(psfCount<9) return {title:'PSF Explorer · Gold',progress:`${psfCount} / 9 PSFs`,text:'Tackle all 9 Performance Shaping Factors this week.'};
  if(Number(a.total_actions||0)<3) return {title:'Getting Going',progress:`${a.total_actions} / 3`,text:'Reach 3 total contributions.'};
  if(streak<2) return {title:'Consistency · Bronze',progress:`${streak} / 2 weeks`,text:'Contribute in 2 consecutive weeks.'};
  if(Number(a.distinct_challenges||0)<3) return {title:'Team Player',progress:`${a.distinct_challenges} / 3`,text:'Contribute to 3 different challenges.'};
  if(Number(a.recognition_entries||0)<5) return {title:'Recogniser · Silver',progress:`${a.recognition_entries} / 5`,text:'Recognise positive contribution from others.'};
  if(Number(a.innovation_entries||0)<3) return {title:'Idea Generator · Silver',progress:`${a.innovation_entries} / 3`,text:'Keep sharing improvement ideas.'};
  if(streak<4) return {title:'Consistency · Silver',progress:`${streak} / 4 weeks`,text:'Build a 4-week contribution streak.'};
  if(Number(a.recognition_entries||0)<10) return {title:'Recogniser · Gold',progress:`${a.recognition_entries} / 10`,text:'Reach 10 recognition submissions.'};
  if(Number(a.innovation_entries||0)<5) return {title:'Idea Generator · Gold',progress:`${a.innovation_entries} / 5`,text:'Reach 5 innovation submissions.'};
  if(streak<8) return {title:'Consistency · Gold',progress:`${streak} / 8 weeks`,text:'Build an 8-week contribution streak.'};
  return {title:'Keep the momentum',progress:'',text:'Keep contributing and look out for weekly achievement badges.'};
}
function badgeIdentity(b){
  return b.kind==='weekly' ? `weekly:${weekStartISO()}:${b.title}` : `permanent:${b.title}`;
}
function detectNewBadges(profileId,badges){
  if(!profileId) return [];
  const key=`kudos_seen_badges_${profileId}`;
  const current=badges.map(badgeIdentity);
  try{
    const raw=localStorage.getItem(key);
    if(raw===null){
      localStorage.setItem(key,JSON.stringify(current));
      return [];
    }
    const seen=new Set(JSON.parse(raw)||[]);
    const fresh=badges.filter(b=>!seen.has(badgeIdentity(b)));
    const merged=[...new Set([...seen,...current])];
    localStorage.setItem(key,JSON.stringify(merged));
    return fresh;
  }catch{
    return [];
  }
}
function badgeHtml(b,isNew=false){
  return `<div class="achievement-badge ${b.kind==='weekly'?'weekly-badge':''} ${isNew?'newly-earned-badge':''}"><span class="badge-icon">${esc(b.icon)}</span><span><strong>${esc(b.title)}${isNew?' <em class="new-badge-mini">NEW</em>':''}</strong><small>${esc(b.description)}</small></span></div>`;
}
function kudosStatusCard(profileId){
  if(!profileId) return '';
  const r=kudosRanking(profileId);
  const badges=earnedBadges(profileId);
  const newBadges=detectNewBadges(profileId,badges);
  const newTitles=new Set(newBadges.map(b=>b.title));
  const next=nextBadgeGoal(profileId);
  return `<details class="card metric kudos-metric-dropdown ${newBadges.length?'new-badge-alert':''}">
    <summary class="kudos-metric-summary">
      <div>
        <div class="label">My KUDOS score</div>
        <div class="value">${fmt(r.score)}</div>
        <div class="metric-rank">${kudosRankTag(profileId,true)}</div>
        <div class="sub">Challenge score from % of target + 20 KUDOS contributions</div>
      </div>
      ${newBadges.length?`<span class="new-badge-callout">NEW BADGE${newBadges.length>1?'S':''}</span>`:''}
      <span class="summary-chevron">⌄</span>
    </summary>
    <div class="kudos-metric-details">
      <div class="kudos-detail-head">
        <div>
          <div class="eyebrow">MY KUDOS STATUS</div>
          <strong>${esc(r.tag)}</strong>
          <span>${ordinal(r.rank)} of ${r.total} • Top ${r.topPercent}%</span>
        </div>
        <div class="status-score"><b>${fmt(r.score)}</b><span>KUDOS</span></div>
      </div>
      ${newBadges.length?`<div class="badge-celebration"><strong>Badge achieved!</strong><span>${newBadges.map(b=>esc(b.title)).join(' • ')}</span></div>`:''}
      <div class="badge-section-head"><strong>My KUDOS badges</strong><span>${badges.length}</span></div>
      <div class="achievement-grid">${badges.length?badges.map(b=>badgeHtml(b,newTitles.has(b.title))).join(''):'<div class="empty compact-empty">Your first badge is one contribution away.</div>'}</div>
      <div class="next-badge"><div><span>Next badge</span><strong>${esc(next.title)}</strong><small>${esc(next.text)}</small></div>${next.progress?`<b>${esc(next.progress)}</b>`:''}</div>
    </div>
  </details>`;
}

function header(){
  const p=currentProfile();
  const rank=p?kudosRanking(p.id):null;
  return `<header class="topbar"><div class="brand"><img class="kudos-brand-symbol" src="kudos-header.svg?v=brand-colours-1" alt="KUDOS K plus token" width="48" height="48"><div><strong>KUDOS</strong><small>CHF Human Performance</small></div></div>
  <button class="profile-chip" data-action="profile"><div>${esc(p?.name||'Select profile')}</div><span>${esc(p?teamName(p.team_id):'')}${rank?` • ${esc(rank.tag)}`:''}</span></button></header>`;
}
function nav(){
  const items=[['home','⌂','Home'],['challenges','◎','Challenges'],['log','＋','Log'],['progress','↗','Progress'],['reports','▥','Reports'],['safetylog','⚠','Safety Log'],['contribute','★','Contribute'],['rep','⚙','Admin/ Rep']];
  // Workspace Admins get a direct, always-visible route to the Thursday briefing.
  // It is a normal link, so it works in mobile PWAs as well as desktop browsers.
  const weeklyEnabled=state.mode==='supabase' && Boolean(state.authUser)
    && (isFullAdmin() || (state.workspaceAccess||[]).some(a=>a.role==='workspace_admin' && a.active!==false));
  const weeklyLink=weeklyEnabled
    ? '<a class="nav-btn weekly-nav-btn" href="./engagement.html" aria-label="Weekly Engagement report"><b>▤</b>Weekly</a>'
    : '';
  return `<nav class="bottom-nav ${weeklyEnabled?'with-weekly':''}" aria-label="KUDOS main menu">${items.map(([v,i,l])=>`<button class="nav-btn ${state.view===v?'active':''}" data-view="${v}"><b>${i}</b>${l}</button>`).join('')}${weeklyLink}</nav>`;
}
function crests(){return `<div class="crest-row">${[['chf-crest.png','CHF'],['845-crest.png','845 NAS'],['846-crest.png','846 NAS'],['847-crest.png','847 NAS']].map(([f,l])=>`<div><img src="${f}" alt="${l}"><div class="crest-label">${l}</div></div>`).join('')}</div>`}
function progressCard(c,profileId=state.profileId){
  const s=challengeStats(c), mine=personalContribution(profileId,c), pc=clamp(s.completion*100,0,100);
  return `<article class="card challenge-card"><div class="challenge-head"><div><h3>${esc(c.title)}</h3><div class="score-badge">${esc(teamName(c.team_id))}</div></div><span class="unit-badge">${esc(c.unit)}</span></div>
  <div class="challenge-desc">${esc(c.description||'')}</div><div class="progress-track"><div class="progress-fill" style="width:${pc}%"></div></div>
  <div class="progress-line"><span><strong>${fmt(s.actual)}</strong> / ${fmt(s.target)} ${esc(c.unit)}</span><span><strong>${pct(s.completion)}</strong></span></div>
  <div class="progress-line"><span>My contribution: <strong>${fmt(mine)} ${esc(c.unit)}</strong></span><span>${s.contributors} contributor${s.contributors===1?'':'s'}</span></div>
  <div class="tags">${(c.psfs||[]).map(x=>`<span class="tag">${esc(x)}</span>`).join('')}</div>
  <div class="actions"><button class="btn primary small" data-log="${c.id}">Add progress</button><button class="btn ghost small" data-detail="${c.id}">View progress</button></div></article>`;
}


function contributionQuickActions(home=false){
  return `<div class="contribution-actions ${home?'home-contributions':''}">
    <div class="card contribution-card safety-priority">
      <div class="contribution-icon">!</div>
      <div>
        <div class="eyebrow">FLIGHT SAFETY</div>
        <h3>Report a safety issue</h3>
        <p class="challenge-desc">Record a safety concern or good catch with a short description. The submission is attributed to your selected KUDOS profile.</p>
        <div class="score-badge">1 safety contribution • +20 KUDOS</div>
      </div>
      <button class="btn safety-btn" data-special="safety">Report safety issue</button>
    </div>
    <div class="card contribution-card">
      <div class="contribution-icon">★</div>
      <div>
        <div class="eyebrow">RECOGNITION</div>
        <h3>Recognise someone</h3>
        <p class="challenge-desc">Nominate anyone by name — they do not need to have a KUDOS profile.</p>
        <div class="score-badge">1 recognition • +20 KUDOS</div>
      </div>
      <button class="btn primary" data-special="recognition">Submit recognition</button>
    </div>
    <div class="card contribution-card">
      <div class="contribution-icon">↗</div>
      <div>
        <div class="eyebrow">INNOVATION</div>
        <h3>Submit an idea</h3>
        <p class="challenge-desc">Suggest something that makes the team safer, simpler or more effective. Innovation contributions also count toward the <strong>Tooling &amp; Equipment</strong> Performance Shaping Factor.</p>
        <div class="score-badge">1 idea • +20 KUDOS</div>
      </div>
      <button class="btn primary" data-special="innovation">Submit innovation</button>
    </div>
  </div>`;
}

function homeView(){
  const p=currentProfile(), team=p?.team_id || state.teamFilter, challenges=activeTeamChallenges(team), avg=teamAverage(team), cov=psfCoverage(team);
  return `<section class="hero"><div><h1 class="hero-brand"><img src="kudos-hero.svg?v=brand-colours-1" alt="KUDOS — Human Performance Optimisation" width="1700" height="495"></h1><p>Team challenges built around the factors that shape performance.</p><span class="strap">READY TO LEAD • READY TO FIGHT • READY TO WIN</span></div></section>
  <div class="section-title"><h2>${esc(teamName(team))} overview</h2><p>${state.mode==='demo'?'Demo mode – ready for Supabase':'Live shared data'}</p></div>
  <div class="grid four">${kudosStatusCard(p?.id)}
  <div class="card metric"><div class="label">Team KUDOS score</div><div class="value">${fmt(teamScore(team))}</div><div class="sub">Combined individual contribution</div></div>
  <div class="card metric"><div class="label">Challenge completion</div><div class="value">${pct(avg)}</div><div class="sub">Average capped at 100% per challenge</div></div>
  ${psfEngagementCard(p?.id,team)}</div>
  <div class="section-title contribution-title"><h2>Make a contribution</h2><p>Safety • Recognition • Innovation</p></div>
  <div class="card scoring-explainer"><strong>How KUDOS scoring works</strong><div class="help">Challenge progress still tracks the real measure, such as kg or km. Your KUDOS score comes from the share of the team target you contribute: <strong>1% of target = 10 KUDOS</strong>, up to a maximum of <strong>100 KUDOS per person per challenge</strong>. Each <strong>Recognition</strong>, <strong>Innovation</strong> and <strong>Flight Safety</strong> submission is worth <strong>20 KUDOS</strong>.</div></div>
  ${contributionQuickActions(true)}
  <div class="section-title"><h2>Current challenges</h2><p>${challenges.length} active</p></div><div class="grid two">${challenges.slice(0,6).map(c=>progressCard(c)).join('')||'<div class="empty">No active challenges for this team.</div>'}</div>${crests()}`;
}

function challengesView(){
  const p=currentProfile(), team=state.teamFilter||p?.team_id;
  const teamsOpts=state.data.teams.map(t=>`<option value="${t.id}" ${t.id===team?'selected':''}>${esc(t.name)}</option>`).join('');
  const cs=activeTeamChallenges(team), cov=psfCoverage(team);
  return `<div class="section-title"><h2>Team challenges</h2><p>5–7 challenges • all 9 PSFs across the portfolio</p></div>
  <div class="card"><div class="field"><label>Team</label><select id="teamFilter">${teamsOpts}</select></div><div class="coverage"><span style="width:${cov.count/9*100}%"></span></div><div class="help" style="margin-top:7px">${cov.count}/9 Performance Shaping Factors covered</div></div>
  <div class="section-title"><h2>${esc(teamName(team))}</h2><p>${cs.length} active challenges</p></div><div class="grid two">${cs.map(c=>progressCard(c)).join('')||'<div class="empty">No active challenges.</div>'}</div>`;
}

function logView(challengeId=''){
  const p=currentProfile(), cs=activeTeamChallenges(p?.team_id).filter(c=>c.source_type==='progress');
  const selected=challengeId||state.challengeFilter!=='all'?challengeId||state.challengeFilter:'';
  return `<div class="section-title"><h2>Log KUDOS progress</h2><p>One action • one measure • one team target</p></div><div class="card form-card">
  <form id="progressForm"><div class="field"><label>Profile</label><input value="${esc(p?.name||'')}" disabled><div class="help">Profile is remembered on this device.</div></div>
  <div class="field"><label>Challenge</label><select id="progressLogChallenge" name="challenge_id" required><option value="">Choose challenge</option>${cs.map(c=>`<option value="${c.id}" ${c.id===selected?'selected':''}>${esc(c.title)} — ${esc(c.unit)}</option>`).join('')}</select></div>
  <div class="field"><label>Value</label><input id="progressLogValue" name="value" type="number" step="any" min="0" required placeholder="Enter your contribution"><div id="progressLogValueHelp" class="help"></div></div>
  <div class="field"><label>Date</label><input name="date" type="date" value="${today()}" required></div>
  <div class="field"><label>Note <span class="help">optional</span></label><textarea name="note" placeholder="Short context if useful"></textarea></div>
  <button class="btn primary" type="submit">Add to team progress</button></form></div>`;
}

function cumulativePoints(challenge,profileId=null){
  if(state.mode==='supabase'){
    const rows=(state.data.progressHistory||[])
      .filter(x=>x.challenge_id===challenge.id && (!profileId||x.profile_id===profileId))
      .map(x=>({date:x.entry_date,value:Number(x.daily_value||0)}))
      .sort((a,b)=>a.date.localeCompare(b.date));
    const daily=[];
    rows.forEach(r=>{
      const last=daily.at(-1);
      if(last&&last.date===r.date) last.value+=r.value;
      else daily.push({...r});
    });
    let total=0;
    const pts=daily.map(r=>({date:r.date,value:total+=r.value}));
    if(pts.length===1) pts.unshift({date:challenge.start_date||pts[0].date,value:0});
    else if(pts.length && challenge.start_date && challenge.start_date<pts[0].date) pts.unshift({date:challenge.start_date,value:0});
    return pts;
  }
  const teamProfiles = new Set(state.data.profiles.filter(p=>p.team_id===challenge.team_id).map(p=>p.id));
  let rows=[];
  if(challenge.source_type==='progress') rows=state.data.progress.filter(x=>x.challenge_id===challenge.id && (!profileId||x.profile_id===profileId)).map(x=>({date:x.date,value:Number(x.value)}));
  else if(challenge.source_type==='recognition') rows=state.data.recognition.filter(x=>teamProfiles.has(x.submitter_profile_id) && (!profileId||x.submitter_profile_id===profileId)).map(x=>({date:x.date,value:1}));
  else if(challenge.source_type==='innovation') rows=state.data.innovation.filter(x=>teamProfiles.has(x.profile_id) && (!profileId||x.profile_id===profileId)).map(x=>({date:x.date,value:1}));
  else rows=state.data.safety.filter(x=>teamProfiles.has(x.profile_id) && (!profileId||x.profile_id===profileId)).map(x=>({date:x.date,value:1}));
  rows.sort((a,b)=>a.date.localeCompare(b.date));
  let total=0;
  const pts=rows.map(r=>({date:r.date,value:total+=r.value}));
  if(pts.length===1) pts.unshift({date:challenge.start_date||pts[0].date,value:0});
  else if(pts.length && challenge.start_date && challenge.start_date<pts[0].date) pts.unshift({date:challenge.start_date,value:0});
  return pts;
}
function svgChart(challenge,profileId=null){
  const pts=cumulativePoints(challenge,profileId);
  const target=Number(challenge.target||0);
  if(!pts.length) return `<div class="empty">Progress over time will appear after contributions are logged.</div>`;

  // Keep zero in view, but do not force the chart to use the (sometimes enormous)
  // final challenge target. The ceiling moves out automatically as progress grows.
  const observed=Math.max(0,...pts.map(p=>Number(p.value)||0));
  const rawCeiling=Math.max(observed*1.25,1);
  const order=Math.pow(10,Math.floor(Math.log10(rawCeiling)));
  const nice=[1,1.25,1.5,2,2.5,3,4,5,7.5,10];
  const ceiling=(nice.find(n=>n*order>=rawCeiling-1e-9)||10)*order;
  const unit=String(challenge.unit||'units');
  const current=Number(pts.at(-1).value)||0;
  const fraction=target>0?current/target:0;

  const W=700,H=232,L=79,R=24,T=24,B=34;
  const width=W-L-R,height=H-T-B;
  const firstTime=Date.parse(`${pts[0].date}T00:00:00Z`);
  const lastTime=Date.parse(`${pts.at(-1).date}T00:00:00Z`);
  const useDates=Number.isFinite(firstTime)&&Number.isFinite(lastTime)&&lastTime>firstTime;
  const coords=pts.map((p,i)=>{
    const when=Date.parse(`${p.date}T00:00:00Z`);
    const ratio=useDates&&Number.isFinite(when)
      ?(when-firstTime)/(lastTime-firstTime)
      :(pts.length>1?i/(pts.length-1):0);
    return {...p,x:L+Math.max(0,Math.min(1,ratio))*width,
      y:T+height-Math.max(0,Number(p.value)||0)/ceiling*height};
  });
  const linePath=coords.map((p,i)=>`${i?'L':'M'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ');
  const areaPath=`${linePath} L ${coords.at(-1).x.toFixed(2)} ${(T+height).toFixed(2)} L ${coords[0].x.toFixed(2)} ${(T+height).toFixed(2)} Z`;
  const axisNum=n=>{
    if(Math.abs(n)>=1e6)return `${Number((n/1e6).toPrecision(3))}m`;
    if(Math.abs(n)>=1000)return `${Number((n/1000).toPrecision(3))}k`;
    return `${Number(n.toPrecision(3))}`;
  };
  const grid=Array.from({length:5},(_,i)=>{
    const value=ceiling*i/4,y=T+height-(height*i/4);
    return `<line class="chart-grid" x1="${L}" x2="${W-R}" y1="${y}" y2="${y}"/>
      <text class="chart-y-label" text-anchor="end" x="${L-12}" y="${y+4}">${esc(axisNum(value))}</text>`;
  }).join('');
  const targetVisible=target>0&&target<=ceiling;
  const targetY=targetVisible?T+height-(target/ceiling)*height:0;
  const targetLine=targetVisible
    ?`<line class="goal" x1="${L}" x2="${W-R}" y1="${targetY}" y2="${targetY}"><title>Team target: ${esc(fmt(target))} ${esc(unit)}</title></line>`
    :'';
  const stride=Math.max(1,Math.ceil(coords.length/24));
  const dots=coords.filter((p,i)=>i===coords.length-1||i%stride===0)
    .map(p=>`<circle class="chart-dot" cx="${p.x}" cy="${p.y}" r="3.5">
      <title>${esc(p.date)}: ${esc(fmt(p.value))} ${esc(unit)}</title>
    </circle>`).join('');
  const last=coords.at(-1);
  const subtitle=profileId?'Individual contribution':'Team progress';
  return `<div class="adaptive-chart">
    <div class="chart-topline">
      <div><div class="chart-series-label">${subtitle}</div><strong class="chart-current">${fmt(current)} <small>${esc(unit)}</small></strong></div>
      <div class="chart-goal-meta"><strong>${pct(fraction)}</strong> of team target <span>${fmt(target)} ${esc(unit)}</span></div>
    </div>
    <svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img"
      aria-label="${esc(challenge.title)} progress chart. Currently ${esc(fmt(current))} ${esc(unit)}. Auto-scaled vertical axis zero to ${esc(fmt(ceiling))} ${esc(unit)}. Team target ${esc(fmt(target))} ${esc(unit)}.">
      <defs><linearGradient id="kudos-progress-area" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0%" stop-color="#435F46" stop-opacity=".24"/>
        <stop offset="100%" stop-color="#435F46" stop-opacity=".02"/>
      </linearGradient></defs>
      ${grid}
      ${targetLine}
      <path class="chart-area" d="${areaPath}"/>
      <path class="series" d="${linePath}"/>
      ${dots}
      <circle class="chart-last-dot" cx="${last.x}" cy="${last.y}" r="5"/>
      <text class="chart-date-label" x="${L}" y="${H-10}">${esc(pts[0].date)}</text>
      <text class="chart-date-label" text-anchor="end" x="${W-R}" y="${H-10}">${esc(pts.at(-1).date)}</text>
    </svg>
    <div class="chart-scale-note"><strong>Auto zoom</strong> · Vertical scale: 0–${fmt(ceiling)} ${esc(unit)}. It expands as progress increases.
      ${targetVisible?'Dashed line = team target.':'The full team target is shown above, not on this zoomed-in scale.'}
    </div>
  </div>`;
}
function progressCommentsBox(challengeIds, profileId=null) {
  const ids=new Set(Array.isArray(challengeIds)?challengeIds:[challengeIds]);
  const rows=(state.mode==='supabase'
    ? (state.data.progressEntryFeed||[])
    : (state.data.progress||[]).map(x=>({
        id:x.id,
        profile_id:x.profile_id,
        challenge_id:x.challenge_id,
        value:x.value,
        entry_date:x.date,
        note:x.note||''
      })))
    .filter(x=>ids.has(x.challenge_id) && (!profileId || x.profile_id===profileId))
    .sort((a,b)=>String(b.entry_date||'').localeCompare(String(a.entry_date||'')));

  if(!rows.length) {
    return '<div class="card"><h3 style="margin-top:0">Entry comments</h3><div class="empty compact-empty">No progress entries yet.</div></div>';
  }

  const body=rows.map(x=>{
    const challenge=challengeById(x.challenge_id);
    const person=profileById(x.profile_id)?.name || 'Profile';
    const comment=String(x.note||'').trim();
    return `<tr>
      <td>${esc(x.entry_date||'')}</td>
      <td><strong>${esc(person)}</strong></td>
      <td>${esc(challenge?.title||'Challenge')}</td>
      <td class="num">${fmt(Number(x.value||0))} ${esc(challenge?.unit||'')}</td>
      <td class="detail">${comment ? esc(comment) : '<span class="rep-tool-muted">—</span>'}</td>
    </tr>`;
  }).join('');

  return `<div class="card" style="margin-top:14px">
    <h3 style="margin-top:0">Entry comments</h3>
    <div class="help" style="margin-bottom:10px">Comments recorded with each progress entry.</div>
    <div class="table-wrap">
      <table class="rep-tool-table">
        <thead><tr><th>Date</th><th>Person</th><th>Challenge</th><th>Value</th><th>Comment</th></tr></thead>
        <tbody>${body}</tbody>
      </table>
    </div>
  </div>`;
}

function progressView(){
  const p=currentProfile(); const team=state.teamFilter||p?.team_id;
  const profiles=state.data.profiles.filter(x=>x.team_id===team);
  let selectedProfile=state.profileFilter||p?.id||'';
  if(!profiles.some(x=>x.id===selectedProfile)){
    selectedProfile = (p?.team_id===team ? p.id : '') || profiles[0]?.id || '';
    state.profileFilter = selectedProfile;
  }
  const teamOpts=state.data.teams.map(t=>`<option value="${t.id}" ${t.id===team?'selected':''}>${esc(t.name)}</option>`).join('');
  const profileOpts=profiles.map(x=>`<option value="${x.id}" ${x.id===selectedProfile?'selected':''}>${esc(x.name)}</option>`).join('');
  const cs=activeTeamChallenges(team); const selected=state.challengeFilter==='all'?cs[0]:cs.find(c=>c.id===state.challengeFilter)||cs[0];
  const commentsProfile = state.progressMode==='individual' ? selectedProfile : null;
  const commentChallengeIds = state.challengeFilter==='all' ? cs.map(c=>c.id) : (selected ? [selected.id] : []);
  return `<div class="section-title"><h2>Progress</h2><p>Team targets and individual contribution</p></div><div class="card">
  <div class="segmented"><button data-mode="team" class="${state.progressMode==='team'?'active':''}">Team</button><button data-mode="individual" class="${state.progressMode==='individual'?'active':''}">Individual</button></div>
  <div class="grid two" style="margin-top:14px"><div class="field"><label>Team</label><select id="progressTeam">${teamOpts}</select></div>${state.progressMode==='individual'?`<div class="field"><label>Person</label><select id="progressProfile">${profileOpts}</select></div>`:'<div></div>'}</div>
  <div class="field"><label>Challenge</label><select id="progressChallenge"><option value="all">All challenges</option>${cs.map(c=>`<option value="${c.id}" ${state.challengeFilter===c.id?'selected':''}>${esc(c.title)}</option>`).join('')}</select></div></div>
  ${state.challengeFilter==='all'?allChallengesProgress(cs, selectedProfile):singleChallengeProgress(selected, selectedProfile)}
  ${progressCommentsBox(commentChallengeIds, commentsProfile)}`;
}
function allChallengesProgress(cs,profileId){
  return `<div class="section-title"><h2>All challenges</h2><p>Comparable by percentage complete</p></div><div class="grid two">${cs.map(c=>{
    const s=challengeStats(c), mine=personalContribution(profileId,c);return `<div class="card"><div class="challenge-head"><h3>${esc(c.title)}</h3><span class="unit-badge">${pct(s.completion)}</span></div><div class="progress-track" style="margin:14px 0"><div class="progress-fill" style="width:${clamp(s.completion*100,0,100)}%"></div></div><div class="progress-line"><span>Team: <strong>${fmt(s.actual)} / ${fmt(s.target)} ${esc(c.unit)}</strong></span>${state.progressMode==='individual'?`<span>Selected person: <strong>${fmt(mine)}</strong></span>`:''}</div></div>`}).join('')}</div>`;
}
function challengeContributorRows(challenge){
  if(!challenge) return [];
  const rows=(state.data?.profileTotals||[])
    .filter(x=>x.challenge_id===challenge.id && Number(x.contribution||0)>0)
    .map(x=>{
      const p=profileById(x.profile_id);
      return {profile_id:x.profile_id,name:p?.name||'Profile',team_id:p?.team_id||challenge.team_id,contribution:Number(x.contribution||0)};
    })
    .sort((a,b)=>b.contribution-a.contribution||a.name.localeCompare(b.name));
  let rank=0,last=null;
  rows.forEach((r,i)=>{if(last===null||r.contribution!==last) rank=i+1; r.rank=rank; last=r.contribution;});
  return rows;
}
function singleChallengeProgress(c,profileId){
  if(!c) return '<div class="empty">No challenge selected.</div>';
  const s=challengeStats(c), mine=personalContribution(profileId,c);
  const contributors=challengeContributorRows(c);
  const contributorRows=contributors.map(r=>`<tr class="${r.profile_id===state.profileId?'current-profile-row':''}"><td>${rankPill(r.rank)}</td><td><strong>${esc(r.name)}</strong>${r.profile_id===state.profileId?'<div class="help">You</div>':''}</td><td class="num"><strong>${fmt(r.contribution)}</strong> ${esc(c.unit)}</td></tr>`).join('');
  return `<div class="section-title"><h2>${esc(c.title)}</h2><p>${esc(teamName(c.team_id))}</p></div>
  <div class="grid two">
    <div class="card"><div class="kpi-list"><div class="kpi"><b>${fmt(s.actual)}</b><span>Team progress (${esc(c.unit)})</span></div><div class="kpi"><b>${pct(s.completion)}</b><span>Complete</span></div><div class="kpi"><b>${fmt(s.remaining)}</b><span>Remaining</span></div><div class="kpi"><b>${s.contributors}</b><span>Contributors</span></div></div>${state.progressMode==='individual'?`<div class="notice success" style="margin-top:14px">Selected person contribution: <strong>${fmt(mine)} ${esc(c.unit)}</strong>. The target remains collective.</div>`:''}</div>
    <div class="card"><h3 style="margin-top:0">Progress over time</h3>${svgChart(c,state.progressMode==='individual'?profileId:null)}</div>
  </div>
  <div class="card leaderboard-card" style="margin-top:14px">
    <div class="challenge-head"><div><h3>Contributor standings</h3><div class="help">All recorded contributions to this challenge</div></div><span class="unit-badge">${contributors.length} contributors</span></div>
    ${contributors.length?`<div class="mini-table contributor-scroll"><table><thead><tr><th>Rank</th><th>Individual</th><th>Contribution</th></tr></thead><tbody>${contributorRows}</tbody></table></div>`:'<div class="empty compact-empty">No contributions recorded yet.</div>'}
  </div>`;
}


function challengeGroupKey(c){
  // Canonical cross-team challenge IDs take precedence over editable titles.
  // This keeps reports together even if an individual team renames a challenge.
  if(c.challenge_group_id)return 'group:'+String(c.challenge_group_id)+'|'+String(c.source_type||'progress').toLowerCase();
  return [String(c.title||'').trim().toLowerCase(),String(c.unit||'').trim().toLowerCase(),String(c.source_type||'progress').trim().toLowerCase()].join('|');
}
function reportUnitForValue(unit,value){
  const name=String(unit||'').trim();
  if(/^one act$/i.test(name))return Number(value)===1?'act':'acts';
  return name;
}
function challengeGroups(){
  const map=new Map();
  (state.data.challenges||[]).filter(c=>c.active!==false).forEach(c=>{
    const key=challengeGroupKey(c);
    if(!map.has(key)) map.set(key,{key,title:c.title,unit:c.unit,source_type:c.source_type,challenges:[]});
    map.get(key).challenges.push(c);
  });
  return [...map.values()].sort((a,b)=>String(a.title).localeCompare(String(b.title)));
}
function overallTeamReportRows(){
  const rows=(state.data.teams||[]).map(t=>{
    const cs=activeTeamChallenges(t.id);
    const avg=cs.length?cs.reduce((sum,c)=>sum+Math.min(challengeStats(c).completion,1),0)/cs.length:0;
    const completed=cs.filter(c=>challengeStats(c).completion>=1).length;
    const people=(state.data.profiles||[]).filter(p=>p.team_id===t.id&&p.active!==false).length;
    return {team_id:t.id,name:t.name,challengeCount:cs.length,avg,completed,kudos:teamScore(t.id),people};
  });
  rows.sort((a,b)=>{
    if(Boolean(a.challengeCount)!==Boolean(b.challengeCount)) return b.challengeCount-a.challengeCount;
    return b.avg-a.avg || b.kudos-a.kudos || a.name.localeCompare(b.name);
  });
  let rank=0;
  rows.forEach(r=>{r.rank=r.challengeCount?++rank:null});
  return rows;
}
function kudosTeamReportRows(){
  const rows=(state.data.teams||[]).map(t=>({
    team_id:t.id,name:t.name,kudos:teamScore(t.id),
    people:(state.data.profiles||[]).filter(p=>p.team_id===t.id&&p.active!==false).length
  })).sort((a,b)=>b.kudos-a.kudos||a.name.localeCompare(b.name));
  let rank=0, last=null, seen=0;
  rows.forEach(r=>{seen++; if(last===null||r.kudos!==last) rank=seen; r.rank=rank; last=r.kudos;});
  return rows;
}
function groupTeamRows(group){
  const rows=(state.data.teams||[]).map(t=>{
    const matches=group.challenges.filter(c=>c.team_id===t.id);
    if(!matches.length) return {team_id:t.id,name:t.name,has:false,actual:0,target:0,completion:0,contributors:0,rank:null};
    let actual=0,target=0,contributors=0;
    matches.forEach(c=>{
      const s=challengeStats(c); actual+=Number(s.actual||0); target+=Number(s.target||0); contributors+=Number(s.contributors||0);
    });
    return {team_id:t.id,name:t.name,has:true,actual,target,completion:target?Math.min(actual/target,1):0,contributors};
  });
  const ranked=rows.filter(r=>r.has).sort((a,b)=>b.completion-a.completion||b.actual-a.actual||a.name.localeCompare(b.name));
  let lastComp=null, rank=0;
  ranked.forEach((r,i)=>{if(lastComp===null||r.completion!==lastComp)rank=i+1;r.rank=rank;lastComp=r.completion});
  const ranks=Object.fromEntries(ranked.map(r=>[r.team_id,r.rank]));
  rows.forEach(r=>r.rank=ranks[r.team_id]||null);
  return rows.sort((a,b)=>(a.rank??999)-(b.rank??999)||a.name.localeCompare(b.name));
}
function groupTopIndividuals(group,limit=5){
  const ids=new Set(group.challenges.map(c=>c.id));
  const totals=new Map();
  (state.data.profileTotals||[]).filter(x=>ids.has(x.challenge_id)).forEach(x=>{
    const n=Number(x.contribution||0);
    if(n<=0) return;
    totals.set(x.profile_id,(totals.get(x.profile_id)||0)+n);
  });
  if(state.mode==='demo'){
    group.challenges.forEach(c=>{
      (state.data.profiles||[]).filter(p=>p.team_id===c.team_id).forEach(p=>{
        const n=personalContribution(p.id,c);
        if(n>0) totals.set(p.id,(totals.get(p.id)||0)+n);
      });
    });
  }
  return [...totals.entries()].map(([profile_id,contribution])=>{
    const p=profileById(profile_id);
    return {profile_id,name:p?.name||'Profile',team_id:p?.team_id||'',team:teamName(p?.team_id),contribution};
  }).sort((a,b)=>b.contribution-a.contribution||a.name.localeCompare(b.name)).slice(0,limit);
}
function topKudosIndividuals(limit=5){
  if(state.mode==='supabase'){
    return [...(state.data.profileScores||[])].map(x=>({
      profile_id:x.profile_id,name:x.name||profileById(x.profile_id)?.name||'Profile',
      team_id:x.team_id,team:teamName(x.team_id),score:Number(x.kudos_score||0)
    })).sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name)).slice(0,limit);
  }
  return (state.data.profiles||[]).map(p=>({profile_id:p.id,name:p.name,team_id:p.team_id,team:teamName(p.team_id),score:profileScore(p.id)}))
    .sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name)).slice(0,limit);
}
function rankPill(rank){
  if(!rank) return '<span class="rank-pill muted-rank">—</span>';
  return `<span class="rank-pill ${rank===1?'winner':''}">${rank}</span>`;
}
function reportProgressBar(value){
  return `<div class="report-track"><span style="width:${clamp(Number(value||0)*100,0,100)}%"></span></div>`;
}
function reportsView(){
  const dashboard=state.reportView==='dashboard';
  if(state.reportDisplay) return `<div class="dashboard-display-heading">
      <h2>Reports Dashboard</h2>
      <div class="dashboard-display-actions">
        ${fireTvVideo?`<span id="fireTvStatus" class="help" role="status"></span>
          <button class="btn ghost compact" type="button" data-action="retryFireTv" hidden>Play loop</button>`:'<button class="btn ghost compact" type="button" data-action="fireTv">Fire TV mode</button>'}
        <button class="btn ghost compact" type="button" data-action="reportDisplay">Exit full screen</button>
      </div>
    </div>
    ${reportsFreshness()}
    ${reportsDashboard()}`;
  return `<div class="section-title"><h2>Reports</h2><p>Individual contribution and team standings</p></div>
    <div class="report-view-switch" role="group" aria-label="Report view">
      <button class="btn ${dashboard?'navy':'ghost'}" type="button" data-report-view="dashboard" aria-pressed="${dashboard}">Dashboard</button>
      <button class="btn ${dashboard?'ghost':'navy'}" type="button" data-report-view="details" aria-pressed="${!dashboard}">Detailed reports</button>
      ${dashboard?`<button class="btn ghost" type="button" data-action="reportDisplay">Full screen</button>
        <button class="btn ghost" type="button" data-action="fireTv">Fire TV mode</button>`:''}
    </div>
    ${reportsFreshness()}
    ${dashboard?reportsDashboard():detailedReportsView()}`;
}

const dashboardCategories=[
  {name:'Cycle',match:/\b(cycl\w*|bik\w*)\b/i,distance:true},
  {name:'Row',match:/\brow(?:s|ing)?\b/i,distance:true},
  {name:'Run',match:/\b(run(?:s|ning)?|jog\w*)\b/i,distance:true},
  {name:'Walk',match:/\bwalk\w*\b/i,steps:true},
  {name:'Learn',match:/\b(learn\w*|share|brief\w*)\b/i},
  {name:'Sleep',match:/\b(sleep\w*|recovery nights?)\b/i}
];

function dashboardChallengePoints(value,challenge){
  return Number(challenge.target)>0 ? clamp(value/Number(challenge.target)*1000,0,100) : 0;
}

function dashboardPeriodScores(challenges,day){
  const entries=state.mode==='demo'
    ? state.data.progress.map(e=>({...e,entry_date:e.date,daily_value:e.value}))
    : state.data.progressHistory||[];
  const profiles=new Map(state.data.profiles.map(p=>[p.id,p]));
  const totals=new Map();
  const daily=new Map();
  const monthly=new Map();
  const teams=new Map();
  const month=day.slice(0,7);
  const add=(map,id,value)=>map.set(id,(map.get(id)||0)+value);
  for(const entry of [...entries].sort((a,b)=>String(a.entry_date).localeCompare(String(b.entry_date)))){
    const challenge=challenges.get(entry.challenge_id);
    if(!challenge||!profiles.has(entry.profile_id)||!entry.entry_date||entry.entry_date>day) continue;
    if(entry.entry_date<challenge.start_date||entry.entry_date>challenge.end_date) continue;
    const key=JSON.stringify([entry.profile_id,entry.challenge_id]);
    const previous=totals.get(key)||0;
    const current=previous+Number(entry.daily_value||0);
    totals.set(key,current);
    const earned=dashboardChallengePoints(current,challenge)-dashboardChallengePoints(previous,challenge);
    if(entry.entry_date===day) add(daily,entry.profile_id,earned);
    if(entry.entry_date.startsWith(month)){
      add(monthly,entry.profile_id,earned);
      add(teams,challenge.team_id,earned);
    }
  }
  return {daily,monthly,teams};
}

function dashboardChart(title,caption,teams,series){
  const rows=teams.map(t=>{
    const values=series.map(s=>Math.max(0,s.values.get(t.id)||0));
    return {name:t.name,values,total:values.reduce((sum,value)=>sum+value,0)};
  }).sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name));
  const max=Math.max(0,...rows.map(r=>r.total));
  return `<section class="dashboard-panel dashboard-chart">
    <header><h3>${esc(title)}</h3></header>
    <div class="dashboard-chart-body"><p class="help">${esc(caption)}</p>
    ${max>0?`<ul class="dashboard-legend">${series.map((s,i)=>`<li><span class="dashboard-series-${i}"></span>${esc(s.name)}</li>`).join('')}</ul>
    <ul class="dashboard-bars">${rows.map(r=>{
      const description=series.map((s,i)=>`${s.name} ${fmt(r.values[i])}`).join(', ');
      return `<li><span>${esc(r.name)}</span><div class="dashboard-bar" role="img" aria-label="${esc(description)}" title="${esc(description)}">${r.values.map((value,i)=>`<span class="dashboard-series-${i}" style="width:${value/max*100}%"></span>`).join('')}</div><strong>${fmt(r.total)}</strong></li>`;
    }).join('')}</ul>`:'<p class="help dashboard-empty">No activity recorded yet.</p>'}
    </div></section>`;
}

function reportsDashboard(){
  const {teams,profiles}=state.data;
  const challenges=new Map(state.data.challenges.filter(c=>c.active!==false&&c.source_type==='progress').map(c=>[c.id,c]));
  const period=dashboardPeriodScores(challenges,today());
  const overall=new Map(teams.map(t=>[t.id,teamScore(t.id)]));
  const best=(items,values)=>{
    const rows=items.map(x=>({name:x.name,points:values.get(x.id)||0})).filter(x=>x.points>0)
      .sort((a,b)=>b.points-a.points||a.name.localeCompare(b.name));
    return rows.length?{name:rows.filter(x=>x.points===rows[0].points).map(x=>x.name).join(' / '),points:rows[0].points}:null;
  };
  const cards=[
    ['Today’s top contributor',best(profiles,period.daily),'Challenge points'],
    ['This month’s top contributor',best(profiles,period.monthly),'Challenge points'],
    ['This month’s best team',best(teams,period.teams),'Challenge points'],
    ['Overall best team',best(teams,overall),'KUDOS points']
  ];
  const innovations=new Map(teams.map(t=>[t.id,0]));
  const innovationScores=new Map((state.data.profileScores||[]).map(row=>[row.profile_id,Number(row.innovation_points||0)]));
  for(const p of profiles){
    const count=(state.mode==='demo'?scoreBreakdown(p.id).innovation:innovationScores.get(p.id)||0)/20;
    innovations.set(p.team_id,(innovations.get(p.team_id)||0)+count);
  }
  const series=dashboardCategories.map(category=>({...category,values:new Map(),people:new Map(),hasChallenge:false}));
  const profileTotals=new Map((state.data.profileTotals||[]).map(row=>[
    JSON.stringify([row.profile_id,row.challenge_id]), Number(row.contribution||0)
  ]));
  for(const challenge of challenges.values()){
    const category=series.find(c=>c.match.test(challenge.title));
    if(!category) continue;
    const unit=String(challenge.unit).trim();
    const usesRecordedValue=category.distance||category.steps;
    const hasMatchingUnit=category.steps?/^steps?$/i.test(unit):/^(km|kilomet(?:re|er)s?)$/i.test(unit);
    category.hasChallenge ||= !usesRecordedValue||hasMatchingUnit;
    for(const p of profiles){
      if(p.team_id!==challenge.team_id) continue;
      const contribution=state.mode==='demo'?personalContribution(p.id,challenge):
        profileTotals.get(JSON.stringify([p.id,challenge.id]))||0;
      const points=dashboardChallengePoints(contribution,challenge);
      category.values.set(challenge.team_id,(category.values.get(challenge.team_id)||0)+points);
      const value=usesRecordedValue?(hasMatchingUnit?contribution:0):points;
      if(value>0) category.people.set(p,(category.people.get(p)||0)+value);
    }
  }
  const leaderboards=series.map(category=>{
    const unit=category.steps?'steps':category.distance?'km':'pts';
    const label=category.steps?'Steps':category.distance?'Distance (km)':'Score';
    const leaders=[...category.people].sort(([a,x],[b,y])=>y-x||a.name.localeCompare(b.name)).slice(0,5);
    return `<section class="dashboard-panel"><header><h3>${category.name}</h3><span>${label}</span></header>
    ${leaders.length?`<ol class="dashboard-leaders">${leaders.map(([p,value],i)=>`<li>${rankPill(i+1)}<span>${esc(p.name)}</span><strong>${fmt(value)} ${unit}</strong></li>`).join('')}</ol>`
      :`<p class="help dashboard-empty">${category.hasChallenge?'No contributions yet.':category.steps||category.distance?`No active challenge measured in ${unit}.`:'No active challenge in this category.'}</p>`}</section>`;
  });
  return `<section class="reports-dashboard" aria-label="Reports dashboard">
    <div class="dashboard-summary">${cards.map(([label,leader,metric])=>`<section class="card"><h3>${label}</h3>
      <strong>${leader?esc(leader.name):'No leader yet'}</strong>
      <span>${leader?`${fmt(leader.points)} · `:''}${metric}</span></section>`).join('')}</div>
    <div class="dashboard-grid">${leaderboards.slice(0,3).join('')}
      ${dashboardChart('Team points by category','Points from the six dashboard challenge categories.',teams,series)}
      ${leaderboards.slice(3).join('')}
      ${dashboardChart('Innovation ideas by team','Total ideas in the current KUDOS scoring period.',teams,[{name:'Ideas',values:innovations}])}
    </div>
  </section>`;
}

function detailedReportsView(){
  const groups=challengeGroups();
  if(!state.reportChallengeKey && groups.length) state.reportChallengeKey=groups[0].key;
  const selected=groups.find(g=>g.key===state.reportChallengeKey)||groups[0];
  const overall=overallTeamReportRows();
  const kudosTeams=kudosTeamReportRows();
  const challengeRows=selected?groupTeamRows(selected):[];
  const combinedTotal=challengeRows.reduce((sum,r)=>sum+Number(r.actual||0),0);
  const contributingTeamCount=challengeRows.filter(r=>r.has&&Number(r.actual||0)>0).length;
  const selectedIds=new Set((selected?.challenges||[]).map(c=>c.id));
  const recordedRows=selected?.source_type==='progress'
    ? (state.data.progressEntryFeed||[]).filter(x=>selectedIds.has(x.challenge_id))
    : null;
  const recordedEntries=recordedRows?.length??null;
  const recordedValue=recordedRows
    ? recordedRows.reduce((sum,x)=>sum+Number(x.value||0),0)
    : null;
  // Compare two independent read models to avoid silently displaying
  // conflicting figures when a browser is holding a stale report.
  const reportReconciled=recordedValue===null||
    Math.abs(recordedValue-combinedTotal)<0.00001;
  const distinctContributors=selected?groupTopIndividuals(selected,99999).length:0;
  const topOverall=topKudosIndividuals(5);
  const groupOptions=groups.map(g=>`<option value="${esc(g.key)}" ${g.key===selected?.key?'selected':''}>${esc(g.title)} — ${esc(g.unit)}</option>`).join('');

  const overallRows=overall.map(r=>`<tr><td>${rankPill(r.rank)}</td><td><strong>${esc(r.name)}</strong></td><td>${r.challengeCount?pct(r.avg):'—'}${r.challengeCount?reportProgressBar(r.avg):''}</td><td>${r.completed}/${r.challengeCount}</td><td>${fmt(r.kudos)}</td><td>${r.people}</td></tr>`).join('');
  const kudosRows=kudosTeams.map(r=>`<tr><td>${rankPill(r.rank)}</td><td><strong>${esc(r.name)}</strong></td><td><strong>${fmt(r.kudos)}</strong></td><td>${r.people}</td></tr>`).join('');
  const challengeCards=challengeRows.map(r=>`<div class="card team-rank-card ${r.rank===1?'leader-card':''}"><div class="team-rank-head"><div>${rankPill(r.rank)}<strong>${esc(r.name)}</strong></div><span>${r.has?pct(r.completion):'Not set'}</span></div>${r.has?`${reportProgressBar(r.completion)}<div class="progress-line"><span><strong>${fmt(r.actual)}</strong> / ${fmt(r.target)} ${esc(reportUnitForValue(selected.unit,r.actual))}</span><span>${r.contributors} contributor${r.contributors===1?'':'s'}</span></div>`:`<div class="help">This team does not currently have a matching challenge.</div>`}</div>`).join('');

  const topByChallenge=groups.map(g=>{
    const top=groupTopIndividuals(g,9999);
    const rows=top.map((r,i)=>`<tr class="${r.profile_id===state.profileId?'current-profile-row':''}"><td>${rankPill(i+1)}</td><td><strong>${esc(r.name)}</strong><div class="help">${esc(r.team)}${r.profile_id===state.profileId?' • You':''}</div></td><td class="num"><strong>${fmt(r.contribution)}</strong> ${esc(reportUnitForValue(g.unit,r.contribution))}</td></tr>`).join('');
    return `<div class="card leaderboard-card"><div class="challenge-head"><div><h3>${esc(g.title)}</h3><div class="help">${esc(g.unit)} • ${g.challenges.length} team challenge${g.challenges.length===1?'':'s'}</div></div><span class="unit-badge">${top.length} contributors</span></div>${top.length?`<div class="mini-table contributor-scroll"><table><thead><tr><th>Rank</th><th>Individual</th><th>Contribution</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<div class="empty compact-empty">No contributions yet.</div>'}</div>`;
  }).join('');

  const topOverallRows=topOverall.map((r,i)=>`<tr><td>${rankPill(i+1)}</td><td><strong>${esc(r.name)}</strong><div class="help">${esc(r.team)}</div></td><td>${kudosRankTag(r.profile_id,true)}</td><td class="num"><strong>${fmt(r.score)}</strong></td></tr>`).join('');

  return `<div class="report-intro card"><div><strong>How the overall lead is calculated</strong><div class="help">Overall challenge position uses each team's average percentage completion across its active challenges, capped at 100% per challenge. KUDOS points are shown separately.</div></div></div>

  <div class="section-title"><h2>Overall team standings</h2><p>Challenge performance and KUDOS score</p></div>
  <div class="grid two">
    <div class="card"><h3 class="report-card-title">Overall challenge lead</h3><div class="table-wrap report-table"><table><thead><tr><th>Rank</th><th>Team</th><th>Avg completion</th><th>Completed</th><th>KUDOS</th><th>People</th></tr></thead><tbody>${overallRows}</tbody></table></div></div>
    <div class="card"><h3 class="report-card-title">Overall KUDOS score</h3><div class="table-wrap report-table"><table><thead><tr><th>Rank</th><th>Team</th><th>KUDOS score</th><th>People</th></tr></thead><tbody>${kudosRows}</tbody></table></div></div>
  </div>

  <div class="section-title"><h2>Challenge team standings</h2><p>Teams alongside each other</p></div>
  <div class="card"><div class="field" style="margin-bottom:0"><label>Challenge</label><select id="reportChallenge">${groupOptions}</select></div></div>
  ${selected&&!reportReconciled?'<div class="notice" role="alert" style="border:2px solid #a31e27;margin-top:12px"><strong>Report requires reconciliation.</strong> The submitted entries total '+fmt(recordedValue)+' '+esc(reportUnitForValue(selected.unit,recordedValue))+' but the team summaries total '+fmt(combinedTotal)+'. This report may be out of date. Select Refresh live report before using the standings.</div>':''}
  ${selected?'<div class="card" style="margin-top:12px;border-top:4px solid #435f46"><div class="help" style="font-size:12px;letter-spacing:.03em;text-transform:uppercase;font-weight:700">Combined result — all teams</div><div style="font-size:32px;font-weight:850;color:#0c2338;margin-top:5px">'+fmt(combinedTotal)+' '+esc(reportUnitForValue(selected.unit,combinedTotal))+'</div><div class="help" style="margin-top:6px">'+(recordedEntries===null?'':fmt(recordedEntries)+' recorded '+(recordedEntries===1?'entry':'entries')+' • ')+fmt(distinctContributors)+' '+(distinctContributors===1?'contributor':'contributors')+' • '+contributingTeamCount+' of '+challengeRows.filter(r=>r.has).length+' teams have contributed</div><div class="help" style="margin-top:8px">The values in the team cards below are individual team totals, not the total across KUDOS.</div></div>':''}
  ${selected?`<div class="section-title"><h2>${esc(selected.title)}</h2><p>${esc(selected.unit)} • ranked by percentage complete</p></div><div class="grid four report-team-grid">${challengeCards}</div>`:'<div class="empty">No active challenges yet.</div>'}

  <div class="section-title"><h2>Individual challenge leaderboards</h2><p>All contributors ranked by recorded contribution</p></div>
  <div class="grid two">${topByChallenge||'<div class="empty">No challenge contribution data yet.</div>'}</div>

  <div class="section-title"><h2>Top 5 overall KUDOS scores</h2><p>Across challenge activity, recognition, innovation and safety contributions</p></div>
  <div class="card leaderboard-card">${topOverallRows?`<div class="mini-table"><table><thead><tr><th>Rank</th><th>Individual</th><th>Status</th><th>KUDOS score</th></tr></thead><tbody>${topOverallRows}</tbody></table></div>`:'<div class="empty compact-empty">No scores yet.</div>'}</div>
  <div class="notice" style="margin-top:14px">Challenge comparisons use the shared challenge-group ID when available. For older challenges without a group ID, matching name, unit and contribution type are used.</div>`;
}


function reportsFreshness(){
  const lastRefresh=state.lastDataRefreshAt
    ? new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(state.lastDataRefreshAt))
    : 'Not yet refreshed';
  return `<div class="card report-freshness" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:16px"><span class="help">Live database report • Refreshed ${esc(lastRefresh)} (UK time)${state.reportDisplay?' • Auto-refresh about every minute':''}</span><button class="btn ghost compact" type="button" id="refreshReports">Refresh live report</button></div>`;
}

let reportWakeLock=null;
let reportWakeLockPending=false;
let fireTvVideo=null;

function syncFireTvStatus(){
  const video=fireTvVideo;
  const status=document.getElementById('fireTvStatus');
  if(!video||!status) return;
  const playing=!video.paused&&!video.error;
  status.textContent=playing?'Fire TV loop playing':video.error?'Fire TV loop could not load':'Fire TV loop paused';
  document.querySelector('[data-action="retryFireTv"]').hidden=playing;
}

function playFireTvLoop(){
  if(!fireTvVideo) return;
  if(fireTvVideo.error) fireTvVideo.load();
  void fireTvVideo.play().catch(syncFireTvStatus);
}

function startFireTvDisplay(){
  if(fireTvVideo) return;
  const app=document.getElementById('app');
  const content=document.createElement('div');
  content.id='fireTvContent';
  const video=document.createElement('video');
  video.className='fire-tv-loop';
  video.src='./kudos-fire-tv-loop.mp4';
  video.loop=true;
  video.muted=true;
  video.defaultMuted=true;
  video.playsInline=true;
  video.setAttribute('aria-hidden','true');
  for(const event of ['playing','pause','error']) video.addEventListener(event,syncFireTvStatus);
  fireTvVideo=video;
  app.replaceChildren(content,video);
  app.classList.add('fire-tv-display');
  playFireTvLoop();
  if(!state.reportDisplay) void toggleReportDisplay();
  else render();
}

async function keepReportScreenAwake(){
  if(!state.reportDisplay||document.hidden||!navigator.wakeLock||reportWakeLockPending||
      (reportWakeLock&&!reportWakeLock.released)) return;
  reportWakeLockPending=true;
  try{
    const lock=await navigator.wakeLock.request('screen');
    if(!state.reportDisplay||document.hidden) await lock.release();
    else reportWakeLock=lock;
  }catch{
    // Browser or device policy may prevent a wake lock.
  }finally{
    reportWakeLockPending=false;
  }
}

function setReportDisplay(enabled){
  state.reportDisplay=enabled;
  document.getElementById('app').classList.toggle('dashboard-display',enabled);
  if(!enabled){
    void reportWakeLock?.release().catch(()=>{});
    reportWakeLock=null;
    if(fireTvVideo){
      fireTvVideo.pause();
      fireTvVideo.removeAttribute('src');
      fireTvVideo.load();
      fireTvVideo.remove();
      fireTvVideo=null;
      document.getElementById('fireTvContent')?.remove();
      document.getElementById('app').classList.remove('fire-tv-display');
    }
  }
  render();
  document.querySelector('[data-action="reportDisplay"]')?.focus({preventScroll:true});
}

async function toggleReportDisplay(){
  const app=document.getElementById('app');
  if(state.reportDisplay){
    if(document.fullscreenElement===app) await document.exitFullscreen().catch(()=>{});
    if(state.reportDisplay) setReportDisplay(false);
    return;
  }
  // Keep the fullscreen element stable because refresh() replaces its children.
  const fullscreen=app.requestFullscreen?.();
  setReportDisplay(true);
  void keepReportScreenAwake();
  // The app still fills the window when browser fullscreen is unavailable.
  await fullscreen?.catch(()=>{});
}

function contributionStatusLabel(status){
  return ({
    submitted:'Submitted',
    under_review:'Under review',
    actioning:'Actioning',
    resolved:'Resolved',
    closed:'Closed'
  })[status] || 'Submitted';
}
function myContributionUpdates(){
  const rows=[...(state.data?.contributionFollowups||[])];
  const typeLabel=t=>t==='safety'?'Flight Safety':t==='innovation'?'Innovation':'Recognition';
  const cards=rows.map(x=>`
    <div class="card">
      <div class="challenge-head">
        <div><div class="eyebrow">${esc(typeLabel(x.contribution_type).toUpperCase())}</div><h3 style="margin:.25rem 0 0">${esc(x.contribution_label||typeLabel(x.contribution_type))}</h3></div>
        <span class="unit-badge">${esc(contributionStatusLabel(x.status))}</span>
      </div>
      <div class="help" style="margin-top:8px">Submitted ${esc(x.entry_date||'')}</div>
      ${x.manager_update
        ? `<div class="notice success" style="margin-top:12px"><strong>Manager update</strong><div style="margin-top:6px;white-space:pre-wrap">${esc(x.manager_update)}</div>${x.manager_updated_at?`<div class="help" style="margin-top:7px">Updated ${esc(String(x.manager_updated_at).replace('T',' ').slice(0,16))}</div>`:''}</div>`
        : '<div class="notice" style="margin-top:12px">No manager update has been added yet.</div>'}
    </div>`).join('');
  return `<div class="section-title"><h2>My contributions &amp; updates</h2><p>Follow-up from Safety, Innovation and Recognition managers</p></div>
    <div class="grid two">${cards||'<div class="empty">You have no Safety, Innovation or Recognition contributions recorded yet.</div>'}</div>`;
}

function safetyLogView(){
  // Only manager-approved publications arrive in this dataset; no unpublished
  // submissions are loaded or hidden merely by a client-side UI filter.
  const rows=state.mode==='supabase'
    ? (state.data?.safetyLog||[])
    : (state.data?.safety||[]).filter(x=>['actioning','resolved','closed'].includes(x.status));
  const counts={
    actioning:rows.filter(x=>x.status==='actioning').length,
    resolved:rows.filter(x=>x.status==='resolved').length,
    closed:rows.filter(x=>x.status==='closed').length
  };
  const cards=rows.map(x=>{
    const team=x.team_nickname&&x.team_nickname!==x.team_name
      ? x.team_name+' — '+x.team_nickname
      : x.team_name||'Team not recorded';
    const profile=String(x.contributor_name||'Unknown contributor');
    const name=String(x.category||'Flight Safety observation');
    const status=contributionStatusLabel(x.status);
    const date=String(x.entry_date||x.created_at?.slice(0,10)||'Not recorded');
    const desc=String(x.description||'');
    const ref=String(x.external_reference||'').trim();
    const update=String(x.manager_update||'').trim();
    const lastUpdate=x.manager_updated_at
      ? new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'short',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(x.manager_updated_at))
      : '';
    return `<article class="card safety-log-entry">
      <div class="challenge-head safety-log-head">
        <div><div class="eyebrow">FLIGHT SAFETY • ${esc(date)}</div><h3>${esc(name)}</h3></div>
        <span class="unit-badge safety-log-status ${esc(x.status)}">${esc(status)}</span>
      </div>
      <div class="safety-log-meta"><span><strong>Submitted by</strong> ${esc(profile)}</span><span><strong>Team</strong> ${esc(team)}</span>${x.contributor_profile_code?'<span><strong>Profile code</strong> '+esc(x.contributor_profile_code)+'</span>':''}</div>
      <div class="safety-log-section"><strong>Full safety contribution</strong><p class="safety-log-narrative">${esc(desc)}</p></div>
      <div class="safety-log-section"><strong>External reference</strong><p class="safety-log-narrative">${esc(ref||'Not provided')}</p></div>
      <div class="safety-log-section safety-log-manager"><strong>Safety manager update / action taken</strong>
        <p class="safety-log-narrative">${esc(update||'The safety team has selected this item for action. No update has been recorded yet.')}</p>
        ${lastUpdate?'<div class="help">Last updated: '+esc(lastUpdate)+' (UK time)</div>':''}
      </div>
      <div class="help">KUDOS entry reference: ${esc(x.id||'Not available')}</div>
    </article>`;
  }).join('');
  return `<div class="section-title"><div><h2>Safety Log</h2><p>Safety contributions being actioned, resolved or closed across all KUDOS teams</p></div></div>
    <div class="card safety-log-intro">
      <div><strong>Share safety learning across the team</strong><p class="challenge-desc">Entries appear here only once a Safety Manager selects Actioning. Complete submitted details, references and manager updates are then available to everyone using KUDOS. Items remain visible when resolved or closed.</p></div>
      <div class="actions">
        <button class="btn safety-btn" type="button" data-special="safety">Raise a safety log entry</button>
        <button class="btn ghost" type="button" id="refreshSafetyLog">Refresh Safety Log</button>
      </div>
      <div class="help" style="margin-top:12px">This is not a replacement for the authorised Flight Safety reporting system. Do not enter classified, protectively marked or otherwise security-sensitive details.</div>
    </div>
    <div class="safety-log-stats"><span><strong>${rows.length}</strong> published</span><span><strong>${counts.actioning}</strong> actioning</span><span><strong>${counts.resolved}</strong> resolved</span><span><strong>${counts.closed}</strong> closed</span></div>
    <div class="safety-log-list">${cards||'<div class="card empty">No safety entries have been selected for Actioning yet. Submitted and Under Review entries are visible only to authorised managers.</div>'}</div>`;
}

function contributeView(){
  return `<div class="section-title"><h2>Contribute</h2><p>Safety, recognition and innovation</p></div>${contributionQuickActions(false)}
  <div class="notice" style="margin-top:14px">Every submission is recorded in KUDOS and submitted to the verified notification feed. Emails are sent only when approved sender settings are enabled; Flight Safety reports must still follow authorised procedures. Recognition, Innovation and Flight Safety are each worth 20 KUDOS.</div>
  <p class="help">To see recognition you’ve received, open History → Timeline → Recognition received on your linked phone.</p>
  ${myContributionUpdates()}`;
}


function entryCreator(profileId){
  const p=profileById(profileId);
  return p ? `${p.name} • ${teamName(p.team_id)}` : 'Unknown profile';
}
function shortText(value,max=120){
  const s=String(value||'').trim();
  return s.length>max ? `${s.slice(0,max-1)}…` : s;
}
function adminEntryRows(){
  const a=state.data?.adminEntries||{progress:[],recognition:[],innovation:[],safety:[]};
  const rows=[];
  (a.progress||[]).forEach(x=>rows.push({
    id:x.id,type:'progress',label:'Progress',
    creator:entryCreator(x.profile_id),
    date:x.entry_date||x.created_at?.slice(0,10)||'',
    headline:challengeById(x.challenge_id)?.title||'Challenge progress',
    detail:`${fmt(x.value)} ${challengeById(x.challenge_id)?.unit||''}${x.note?` • ${shortText(x.note)}`:''}`
  }));
  (a.recognition||[]).forEach(x=>rows.push({
    id:x.id,type:'recognition',label:'Recognition',
    creator:entryCreator(x.submitter_profile_id),
    date:x.entry_date||x.created_at?.slice(0,10)||'',
    headline:`Nominee: ${x.nominated_person||'Not recorded'}`,
    detail:shortText(x.reason,180)
  }));
  (a.innovation||[]).forEach(x=>rows.push({
    id:x.id,type:'innovation',label:'Innovation',
    creator:entryCreator(x.profile_id),
    date:x.entry_date||x.created_at?.slice(0,10)||'',
    headline:x.title||'Innovation',
    detail:`${x.category ? `[${x.category}] ` : ''}${shortText(x.description,180)}`
  }));
  (a.safety||[]).forEach(x=>rows.push({
    id:x.id,type:'safety',label:'Flight Safety',
    creator:entryCreator(x.profile_id),
    date:x.entry_date||x.created_at?.slice(0,10)||'',
    headline:x.category||'Flight Safety',
    detail:shortText(x.description,180)
  }));
  return rows.sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,200);
}
function adminModerationView(){
  if(!isFullAdmin()) return '';
  const rows=adminEntryRows();
  return `<div class="section-title"><h2>Entry moderation</h2><p>Admin only • remove invalid or erroneous contributions</p></div>
  <div class="notice moderation-note">Removing an entry immediately recalculates challenge progress and KUDOS scores. Any email notification already sent cannot be recalled.</div>
  <div class="table-wrap moderation-table"><table>
    <thead><tr><th>Type</th><th>Submitted by</th><th>Date</th><th>Entry</th><th>Detail</th><th></th></tr></thead>
    <tbody>${rows.map(r=>`<tr>
      <td><span class="entry-type ${r.type}">${esc(r.label)}</span></td>
      <td>${esc(r.creator)}</td>
      <td>${esc(r.date)}</td>
      <td><strong>${esc(r.headline)}</strong></td>
      <td class="moderation-detail">${esc(r.detail)}</td>
      <td><button class="btn danger compact" data-delete-entry="${esc(r.id)}" data-entry-type="${esc(r.type)}">Remove</button></td>
    </tr>`).join('') || '<tr><td colspan="6"><div class="empty compact-empty">No entries to moderate yet.</div></td></tr>'}
    </tbody></table></div>`;
}

function repView(){
  const team=state.mode==='demo' ? (currentProfile()?.team_id||state.teamFilter) : adminTeamId(); const cs=activeTeamChallenges(team); const cov=psfCoverage(team);
  if(state.mode==='supabase' && !state.authUser) return `<div class="section-title"><h2>Performance Representative / Admin</h2></div><div class="card"><h3>Administrator sign in</h3><p class="challenge-desc">Ordinary users do not need an account. Performance Representatives and KUDOS administrators sign in here.</p><button class="btn navy" data-action="adminLogin">Sign in</button></div>`;
  if(state.mode==='supabase' && state.authUser && !state.appUser) return `<div class="section-title"><h2>Performance Representative / Admin</h2></div><div class="notice">You are signed in, but this account has not yet been granted a KUDOS administrator or Performance Representative role.</div><div class="actions"><button class="btn ghost" data-action="adminLogout">Sign out</button></div>`;
  if(state.mode==='demo' && !['rep','admin'].includes(currentProfile()?.role)) return `<div class="section-title"><h2>Performance Representative</h2></div><div class="notice">This screen is reserved for Performance Representatives and KUDOS administrators.</div>`;
  return `<div class="section-title"><h2>Performance Representative / Admin</h2><p>${esc(teamName(team))}${state.mode==='supabase'&&state.appUser?` • ${esc(state.appUser.role.toUpperCase())}`:''}</p></div>${state.mode==='supabase'?`<div class="actions" style="margin-bottom:14px"><button class="btn ghost" data-action="adminLogout">Sign out admin</button></div>`:''}<div class="grid two"><div class="card"><h3 style="margin-top:0">Portfolio health</h3><div class="kpi-list"><div class="kpi"><b>${cs.length}</b><span>Active challenges</span></div><div class="kpi"><b>${cov.count}/9</b><span>PSFs covered</span></div><div class="kpi"><b>${pct(teamAverage(team))}</b><span>Average complete</span></div><div class="kpi"><b>${fmt(teamScore(team))}</b><span>Team KUDOS</span></div></div><div class="coverage" style="margin-top:14px"><span style="width:${cov.count/9*100}%"></span></div></div><div class="card"><h3 style="margin-top:0">Term challenge portfolio</h3><p class="challenge-desc">Create 5–7 simple, measurable challenges. Across the portfolio cover all nine Performance Shaping Factors.</p><button class="btn navy" data-action="newChallenge">Create challenge</button></div></div>
  <div class="section-title"><h2>PSF coverage</h2><p>${cov.count===9?'All nine covered':'Close the remaining gaps before launch'}</p></div><div class="psf-grid">${PSFS.map(x=>`<div class="psf ${cov.covered.has(x)?'on':''}"><span>${cov.covered.has(x)?'✓':'○'}</span>${esc(x)}</div>`).join('')}</div>
  <div class="section-title"><h2>Challenges</h2></div><div class="table-wrap"><table><thead><tr><th>Challenge</th><th>Target</th><th>Actual</th><th>Complete</th><th>PSFs</th></tr></thead><tbody>${cs.map(c=>{const s=challengeStats(c);return `<tr><td>${esc(c.title)}</td><td>${fmt(c.target)} ${esc(c.unit)}</td><td>${fmt(s.actual)}</td><td>${pct(s.completion)}</td><td>${(c.psfs||[]).map(esc).join(', ')}</td></tr>`}).join('')}</tbody></table></div>
  ${adminModerationView()}`;
}

const privacyLink = '<a href="/privacy/" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Privacy policy</a>';

function profileModal(required=false){
  const hasCurrent=!!currentProfile();
  const options=state.data.profiles.map(p=>`<option value="${p.id}" ${hasCurrent&&p.id===state.profileId?'selected':''}>${esc(p.name)} — ${esc(teamName(p.team_id))}</option>`).join('');
  const placeholder=!hasCurrent?'<option value="" selected disabled>Choose your profile…</option>':'';
  return `<div class="modal-backdrop" id="modal"><div class="modal"><h2>${required?'Welcome to KUDOS':'Select your profile'}</h2>
    <p class="challenge-desc">${required?'Choose an existing profile or create yours to continue. ':''}KUDOS remembers the selection only in this browser/device. Ordinary users do not need a password.</p>
    <div class="field"><label>Profile</label><select id="profileSelect">${placeholder}${options}</select></div>
    <div class="actions">
      <button class="btn primary" data-action="saveProfile">Use this profile</button>
      <button class="btn ghost" data-action="newProfile">Create profile</button>
      ${required?'':'<button class="btn ghost" data-action="closeModal">Cancel</button>'}
    </div>
    <div class="notice" style="margin-top:14px">Your selection is stored locally on this device. A new browser or device will ask you to select or create a profile again. ${privacyLink}</div>
  </div></div>`;
}

function newProfileModal(){
  const required=!currentProfile();
  return `<div class="modal-backdrop" id="modal"><div class="modal"><h2>Create your KUDOS profile</h2><form id="profileForm"><div class="field"><label>Name</label><input name="name" required placeholder="Full name"></div><div class="field"><label>Team</label><select name="team_id" required>${state.data.teams.map(t=>`<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></div><div class="notice">Profiles are deliberately simple. Do not put sensitive personal data into KUDOS. ${privacyLink}</div><div class="actions" style="margin-top:14px"><button class="btn primary" type="submit">Create profile</button>${required?'<button class="btn ghost" type="button" data-action="backToProfiles">Back to profile selection</button>':'<button class="btn ghost" type="button" data-action="closeModal">Cancel</button>'}</div></form></div></div>`;
}

function recognitionDirectory(sender){
  const teams=new Map(state.data.teams.filter(t=>t.active!==false).map(t=>[t.id,t]));
  const own=teams.get(sender?.team_id);
  if(!own)return [];
  return state.data.profiles.filter(p=>{
    const team=teams.get(p.team_id);
    return p.active!==false&&p.id!==sender.id&&team&&(own.id===team.id||
      (own.workspace_id===team.workspace_id&&own.organisation_id===team.organisation_id));
  }).map(p=>({id:p.id,name:p.name,team:teams.get(p.team_id).name,code:p.profile_code}))
    .sort((a,b)=>a.name.localeCompare(b.name,'en-GB')||a.team.localeCompare(b.team,'en-GB'));
}
function recipientFields(profiles){
  return `<div class="field"><label for="recipient-search">Find a colleague</label>
    <input type="search" autocomplete="off" id="recipient-search" placeholder="Name, team or profile code"></div>
    <div class="field"><label for="recipient-choice">Who are you recognising?</label>
    <select id="recipient-choice" required name="recognised_profile_id"><option value="">Choose a KUDOS profile</option>
    ${profiles.map(p=>`<option value="${esc(p.id)}">${esc([p.name,p.team,p.code].filter(Boolean).join(' · '))}</option>`).join('')}</select>
    <small class="help" id="recipient-results" role="status">${profiles.length} eligible profiles</small></div>
    <p class="help">Check the team and profile code before sending. The recipient can read your reason in their linked app. Keep sensitive information out.</p>`;
}
function bindRecipient(form){
  const search=form?.querySelector('#recipient-search'),select=form?.elements.namedItem('recognised_profile_id');
  if(!search||!select)return;
  const options=Array.from(select.options).slice(1);
  const result=form.querySelector('#recipient-results');
  const confirmChoice=()=>{if(select.value)result.textContent='Selected · '+select.selectedOptions[0].text};
  select.addEventListener('change',confirmChoice);
  confirmChoice();
  search.addEventListener('input',()=>{
    const terms=search.value.trim().toLowerCase().split(/\s+/);
    const matches=options.filter(o=>terms.every(t=>o.text.toLowerCase().includes(t)));
    select.replaceChildren(select.options[0],...matches);
    select.value='';
    result.textContent=matches.length?matches.length+(matches.length===1?' matching profile':' matching profiles'):'No matching profile. Try a different name or team.';
  });
}

function specialModal(type,directory=null){
  const p=currentProfile();
  const creator=`${esc(p?.name||'No profile selected')} • ${esc(teamName(p?.team_id))}`;
  if(type==='recognition') return `<div class="modal-backdrop" id="modal"><div class="modal"><h2>Recognise someone</h2>
    <div class="creator-strip"><strong>Submitted by:</strong> ${creator}</div>
    <form id="specialForm" data-type="recognition">
      ${recipientFields(directory||recognitionDirectory(p))}
      <div class="field"><label>Why are you recognising them?</label><textarea name="reason" required maxlength="3000" placeholder="Describe what they did and why it deserves recognition"></textarea></div>
      <button class="btn primary" type="submit">Submit recognition (+20 KUDOS)</button>
    </form></div></div>`;
  if(type==='innovation') return `<div class="modal-backdrop" id="modal"><div class="modal"><h2>Submit an innovation</h2>
    <div class="creator-strip"><strong>Submitted by:</strong> ${creator}</div>
    <form id="specialForm" data-type="innovation">
      <div class="field"><label>Category</label><select name="category" required>
        <option value="">Choose category…</option>
        <option value="Process Improvement">Process Improvement</option>
        <option value="Power Platform">Power Platform</option>
        <option value="Tool Improvement (3D Printing)">Tool Improvement (3D Printing)</option>
      </select></div>
      <div class="field"><label>Title</label><input name="title" required maxlength="180" placeholder="Short, clear idea"></div>
      <div class="field"><label>Description</label><textarea name="description" required maxlength="4000" placeholder="What could be better and what do you suggest?"></textarea></div>
      <button class="btn primary" type="submit">Submit idea (+20 KUDOS)</button>
    </form></div></div>`;
  return `<div class="modal-backdrop" id="modal"><div class="modal safety-modal"><h2>Report a Flight Safety issue</h2>
    <div class="creator-strip"><strong>Submitted by:</strong> ${creator}</div>
    <div class="safety-warning">Give enough detail for the issue to be understood, but do not enter classified, protectively marked or otherwise security-sensitive information. Use the authorised Flight Safety reporting system where formal occurrence reporting is required.</div>
    <form id="specialForm" data-type="safety">
      <div class="field" style="margin-top:14px"><label>Category</label><input name="category" required maxlength="160" placeholder="e.g. Hazard / good catch / equipment / process"></div>
      <div class="field"><label>Description of the issue</label><textarea name="description" required maxlength="4000" placeholder="Briefly describe what you observed, why it matters and any immediate action taken"></textarea></div>
      <div class="field"><label>External reference <span class="help">optional</span></label><input name="external_reference" maxlength="200" placeholder="Reference from an authorised reporting system, if available"></div>
      <button class="btn safety-btn" type="submit">Submit Flight Safety report (+20 KUDOS)</button>
    </form></div></div>`;
}

function adminLoginModal(){
  return `<div class="modal-backdrop" id="modal"><div class="modal"><h2>Admin / Performance Rep sign in</h2><form id="adminLoginForm"><div class="field"><label>Email</label><input name="email" type="email" autocomplete="email" required></div><div class="field"><label>Password</label><input name="password" type="password" autocomplete="current-password" required></div><button class="btn primary" type="submit">Sign in</button></form></div></div>`;
}
async function submitAdminLogin(fd){
  const email=String(fd.get('email')||'').trim();
  const password=String(fd.get('password')||'');
  const {error}=await supabase.auth.signInWithPassword({email,password});
  if(error) throw error;
  await loadAdminSession();
  if(!state.appUser){
    state.notice='Signed in, but this account has not yet been granted KUDOS management access.';
  } else {
    state.notice=`Signed in as ${state.appUser.role}.`;
    if(state.appUser.team_id) state.teamFilter=state.appUser.team_id;
  }
  closeModal();
}
async function adminLogout(){
  await supabase.auth.signOut(); state.authUser=null; state.appUser=null; state.notice='Administrator signed out.'; render();
}

function challengeModal(){
  const p=currentProfile(); const teamSelect=(state.mode==='supabase'&&['admin','org_admin'].includes(state.appUser?.role))?`<div class="field"><label>Team</label><select name="team_id" required>${state.data.teams.map(t=>`<option value="${t.id}" ${t.id===adminTeamId()?'selected':''}>${esc(t.name)}</option>`).join('')}</select></div>`:''; return `<div class="modal-backdrop" id="modal"><div class="modal"><h2>Create a team challenge</h2><form id="challengeForm">${teamSelect}<div class="grid two"><div class="field"><label>Challenge name</label><input name="title" required placeholder="e.g. Move Together"></div><div class="field"><label>Measure</label><input name="unit" required placeholder="km, pauses, shares..."></div></div><div class="field"><label>Objective</label><textarea name="description" required placeholder="One sentence. If it cannot be explained in one sentence, simplify it."></textarea></div><div class="grid two"><div class="field"><label>Team target</label><input name="target" type="number" min="0" step="any" required></div><div class="field"><label>Source type</label><select name="source_type"><option value="progress">Normal progress</option><option value="recognition">Recognition count</option><option value="innovation">Innovation count</option><option value="safety">Flight Safety count</option></select></div></div><div class="grid two"><div class="field"><label>Start date</label><input name="start_date" type="date" value="${today()}" required></div><div class="field"><label>End date</label><input name="end_date" type="date" required></div></div><div class="field"><label>Performance Shaping Factors</label><div class="psf-grid">${PSFS.map(x=>`<label class="psf"><input type="checkbox" name="psfs" value="${esc(x)}">${esc(x)}</label>`).join('')}</div></div><button class="btn primary" type="submit">Create challenge</button></form></div></div>`;
}

function animateHomeMetricNumbers(){
  if(state.view!=='home' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const values=[...document.querySelectorAll('.grid.four > .metric .value')];
  const duration=950;
  values.forEach((el,index)=>{
    const original=String(el.textContent||'').trim();
    const slash=original.match(/^([\d,.]+)\s*\/\s*([\d,.]+)$/);
    const percent=original.match(/^([\d,.]+)%$/);
    const plain=original.match(/^([\d,.]+)$/);
    const match=slash||percent||plain;
    if(!match) return;

    const target=Number(String(match[1]).replace(/,/g,''));
    if(!Number.isFinite(target)) return;

    const decimalPart=String(match[1]).replace(/,/g,'').split('.')[1]||'';
    const decimals=Math.min(decimalPart.length,2);
    const denominator=slash?match[2]:null;
    const suffix=percent?'%':'';
    const formatter=new Intl.NumberFormat('en-GB',{
      minimumFractionDigits:decimals,
      maximumFractionDigits:decimals
    });

    el.textContent=slash?`0/${denominator}`:`0${suffix}`;
    const delay=index*85;
    const start=performance.now()+delay;

    const tick=now=>{
      if(now<start){requestAnimationFrame(tick);return;}
      const t=Math.min((now-start)/duration,1);
      const eased=1-Math.pow(1-t,3);
      let current=target*eased;
      if(decimals===0) current=Math.round(current);
      const shown=formatter.format(current);
      el.textContent=slash?`${shown}/${denominator}`:`${shown}${suffix}`;
      if(t<1) requestAnimationFrame(tick);
      else el.textContent=original;
    };
    requestAnimationFrame(tick);
  });
}

function page(){
  const views={home:homeView,challenges:challengesView,log:()=>logView(),progress:progressView,reports:reportsView,safetylog:safetyLogView,contribute:contributeView,rep:repView};
  return `<div class="app-shell">${header()}<main class="${state.view==='reports'&&state.reportView==='dashboard'?'dashboard-main':''}">${state.notice?`<div class="notice ${state.notice.startsWith('Saved')?'success':''}">${esc(state.notice)}</div>`:''}${views[state.view]()}${state.view==='reports'?'':`<div style="padding:16px;text-align:center">${privacyLink}</div>`}</main>${nav()}</div>`;
}
function render(extra=''){
  // Keep the playing video mounted when the live dashboard refreshes.
  const content=document.getElementById('fireTvContent')||document.getElementById('app');
  if(!state.data){ content.innerHTML='<div class="empty">Loading KUDOS…</div>'; return; }
  content.innerHTML=page()+extra;
  bind();
  syncFireTvStatus();
  requestAnimationFrame(animateHomeMetricNumbers);
}
function showModal(html){render(html)}
function closeModal(){render()}


async function submitProfile(fd){
  const name=String(fd.get('name')||'').trim(), team_id=fd.get('team_id');
  if(!name||!team_id) return;
  if(state.mode==='demo'){
    const rec={id:uid('PROF'),name,team_id,role:'user',active:true}; state.data.profiles.push(rec); saveDemo(); state.profileId=rec.id; state.profileFilter=rec.id; state.teamFilter=team_id; localStorage.setItem('kudos_profile',rec.id); state.notice='Saved. Your profile is ready.'; closeModal(); return;
  }
  const {data,error}=await supabase.from('profiles').insert({name,team_id,role:'user',active:true}).select().single(); if(error) throw error; state.profileId=data.id; state.profileFilter=data.id; state.teamFilter=data.team_id; localStorage.setItem('kudos_profile',data.id); state.notice='Saved. Your profile is ready.'; await refresh();
}

async function submitProgress(fd){
  const p=currentProfile(); const record={id:uid('PU'),profile_id:p.id,challenge_id:fd.get('challenge_id'),value:Number(fd.get('value')),date:fd.get('date'),note:String(fd.get('note')||'').trim()};
  const challenge=challengeById(record.challenge_id);
  if((challenge?.origin_group_id||challenge?.challenge_group_id)==='14925ec9-8cda-4371-96a5-7c666439411f' && record.value!==1){
    throw new Error('Recovery Nights can only be logged one night at a time. Enter 1 for each qualifying night.');
  }
  if(state.mode==='demo'){state.data.progress.push(record);saveDemo();state.notice='Saved. Your contribution has been added to the team total.';state.view='progress';state.challengeFilter=record.challenge_id;render();return;}
  const {error}=await supabase.from('progress_entries').insert({profile_id:record.profile_id,challenge_id:record.challenge_id,value:record.value,entry_date:record.date,note:record.note});
  if(error){
    if(error.code==='23505' && String(error.message||'').includes('progress_entries_exact_duplicate_guard')){
      throw new Error('This exact progress entry has already been logged for this person, challenge and date. KUDOS has not added it again.');
    }
    throw error;
  }
  state.notice='Saved. Your contribution has been added to the team total.';
  state.view='progress';
  state.progressMode='individual';
  state.profileFilter=record.profile_id;
  state.teamFilter=p.team_id;
  state.challengeFilter=record.challenge_id;
  await refresh();
}

async function postDetectedNetlifyForm(formName, values){
  const form=document.querySelector(`form[name="${formName}"]`);
  if(!form) throw new Error(`Netlify form ${formName} was not found in the deployed HTML.`);

  const formData=new FormData(form);
  formData.set('form-name',formName);
  formData.set('bot-field','');
  Object.entries(values||{}).forEach(([key,value])=>formData.set(key,String(value??'')));

  const response=await fetch('/',{
    method:'POST',
    headers:{'Content-Type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams(formData).toString()
  });
  if(!response.ok) throw new Error(`${formName} returned HTTP ${response.status}`);
}

async function sendContributionNotification(type,fd,p){
  const common={
    submitted_by:p?.name||'Unknown profile',
    submitter_profile_code:p?.profile_code||'',
    submitter_profile_id:p?.id||'',
    submitter_team:teamName(p?.team_id),
    submission_date:today(),
    site_url:window.location.href
  };

  let specificForm='';
  let specific={...common};
  let subject='';
  let details='';

  if(type==='safety'){
    specificForm='kudos-safety';
    const category=String(fd.get('category')||'');
    const description=String(fd.get('description')||'');
    const ref=String(fd.get('external_reference')||'');
    specific={...specific,category,description,external_reference:ref};
    subject=`Flight Safety — ${category||'Submission'}`;
    details=`Category: ${category}\nDescription: ${description}${ref?`\nExternal reference: ${ref}`:''}`;
  } else if(type==='recognition'){
    specificForm='kudos-recognition';
    const nominee=String(fd.get('nominated_person')||'');
    const reason=String(fd.get('reason')||'');
    specific={...specific,nominated_person:nominee,reason};
    subject=`Recognition — ${nominee||'Nomination'}`;
    details=`Nominated person: ${nominee}\nReason: ${reason}`;
  } else if(type==='innovation'){
    specificForm='kudos-innovation';
    const category=String(fd.get('category')||'');
    const title=String(fd.get('title')||'');
    const description=String(fd.get('description')||'');
    subject=`Innovation — ${category||'Uncategorised'} — ${title||'Idea'}`;
    specific={...specific,category,title,description,subject};
    details=`Category: ${category}\nTitle: ${title}\nDescription: ${description}`;
  } else {
    throw new Error('Unknown contribution type.');
  }

  const results={formFeed:false,emailDelivered:false,emailReason:''};

  // Keep the existing Netlify form feeds as an audit/fallback record. A failure
  // here must not stop the routed email attempt.
  try{
    await postDetectedNetlifyForm(specificForm,specific);
    await postDetectedNetlifyForm('kudos-contributions',{
      ...common,
      report_type:type==='safety'?'Flight Safety':type==='recognition'?'Recognition':'Innovation',
      subject,
      details
    });
    results.formFeed=true;
  }catch(err){
    console.error('Contribution Netlify form feed failed',err);
  }

  // Verified Netlify Form submissions trigger delivery on the server.
  // The browser cannot confirm eventual email delivery, so never claim it was sent.
  return {
    formFeed:results.formFeed,
    emailDelivered:false,
    emailReason:results.formFeed?'queued_for_verification':'form_feed_failed'
  };
}

async function submitSpecial(type,fd){
  const p=currentProfile();
  if(!p) throw new Error('Select your KUDOS profile before submitting.');

  if(type==='recognition'){
    const recipient=recognitionDirectory(p).find(x=>x.id===fd.get('recognised_profile_id'));
    if(!recipient||!String(fd.get('reason')||'').trim())throw Error('Choose a colleague and give a reason.');
    fd.set('nominated_person',recipient.name);
  }
  if(state.mode==='demo'){
    if(type==='recognition') state.data.recognition.push({id:uid('REC'),submitter_profile_id:p.id,recognised_profile_id:fd.get('recognised_profile_id'),nominated_person:fd.get('nominated_person'),reason:fd.get('reason'),date:today(),status:'submitted'});
    if(type==='innovation') state.data.innovation.push({id:uid('INN'),profile_id:p.id,category:fd.get('category'),title:fd.get('title'),description:fd.get('description'),date:today(),status:'submitted'});
    if(type==='safety') state.data.safety.push({id:uid('SAFE'),profile_id:p.id,category:fd.get('category'),description:fd.get('description'),external_reference:fd.get('external_reference'),date:today(),status:'submitted'});
    saveDemo();
    try{
      const delivery=await sendContributionNotification(type,fd,p);
      state.notice='Demo contribution saved locally. No live email notifications were sent.';
    }catch(err){
      console.error(err);
      state.notice='Saved in KUDOS, but contribution notification processing failed. Please tell a KUDOS administrator.';
    }
    closeModal();return;
  }

  let q;
  if(type==='recognition') q=supabase.from('recognition_entries').insert({
    submitter_profile_id:p.id,
    recognised_profile_id:fd.get('recognised_profile_id'),
    nominated_person:String(fd.get('nominated_person')||'').trim(),
    reason:String(fd.get('reason')||'').trim()
  });
  if(type==='innovation') q=supabase.from('innovation_entries').insert({
    profile_id:p.id,
    category:String(fd.get('category')||'').trim(),
    title:String(fd.get('title')||'').trim(),
    description:String(fd.get('description')||'').trim()
  });
  if(type==='safety') q=supabase.from('safety_entries').insert({
    profile_id:p.id,
    category:String(fd.get('category')||'').trim(),
    description:String(fd.get('description')||'').trim(),
    external_reference:String(fd.get('external_reference')||'').trim()
  });

  const {error}=await q;
  if(error) throw error;

  let delivery=null;
  try{
    delivery=await sendContributionNotification(type,fd,p);
  }catch(err){
    console.error('Contribution saved but notification processing failed',err);
  }

  state.notice=delivery?.emailDelivered
    ? 'Saved. This contribution is worth 20 KUDOS points.'
    : delivery?.formFeed
      ? 'Saved in KUDOS (+20 KUDOS). The notification form was submitted for verification. Email delivery depends on the configured sender.'
      : 'Saved in KUDOS (+20 KUDOS), but the notification form could not be submitted. Please notify an administrator.';
  await refresh();
}

async function submitChallenge(fd){
  const p=currentProfile(); const challengeTeam=(state.mode==='supabase'?(['admin','org_admin'].includes(state.appUser?.role)?(fd.get('team_id')||adminTeamId()):state.appUser?.team_id):p.team_id); const rec={id:uid('CH'),code:uid('CH'),team_id:challengeTeam,title:fd.get('title'),description:fd.get('description'),target:Number(fd.get('target')),unit:fd.get('unit'),source_type:fd.get('source_type'),start_date:fd.get('start_date'),end_date:fd.get('end_date'),active:true,psfs:fd.getAll('psfs')};
  if(state.mode==='demo'){state.data.challenges.push(rec);saveDemo();state.notice='Saved. The new challenge is active for your team.';closeModal();return;}
  const {data,error}=await supabase.from('challenges').insert({team_id:rec.team_id,title:rec.title,description:rec.description,target:rec.target,unit:rec.unit,source_type:rec.source_type,start_date:rec.start_date,end_date:rec.end_date,active:true}).select().single(); if(error)throw error;
  if(rec.psfs.length){const {data:psfRows,error:pe}=await supabase.from('psfs').select('id,name').in('name',rec.psfs);if(pe)throw pe;const {error:ce}=await supabase.from('challenge_psfs').insert(psfRows.map(x=>({challenge_id:data.id,psf_id:x.id})));if(ce)throw ce;}
  state.notice='Saved. The new challenge is active for your team.';await refresh();
}


async function deleteAdminEntry(type,id){
  if(state.mode!=='supabase' || !isFullAdmin()) throw new Error('Administrator permission is required.');
  const tables={
    progress:'progress_entries',
    recognition:'recognition_entries',
    innovation:'innovation_entries',
    safety:'safety_entries'
  };
  const table=tables[type];
  if(!table) throw new Error('Unknown entry type.');
  const ok=window.confirm('Remove this entry from KUDOS? This immediately changes challenge totals and scores. Any email already sent cannot be recalled.');
  if(!ok) return;
  const {error}=await supabase.from(table).delete().eq('id',id);
  if(error) throw error;
  state.notice='Entry removed. Challenge progress and KUDOS scores have been recalculated.';
  await refresh();
}

function bind(){
  document.querySelector('[data-action="reportDisplay"]')?.addEventListener('click',toggleReportDisplay);
  document.querySelector('[data-action="fireTv"]')?.addEventListener('click',startFireTvDisplay);
  document.querySelector('[data-action="retryFireTv"]')?.addEventListener('click',playFireTvLoop);
  document.querySelectorAll('[data-report-view]').forEach(button=>button.onclick=()=>{
    state.reportView=button.dataset.reportView;
    render();
    document.querySelector(`[data-report-view="${state.reportView}"]`)?.focus();
  });
  document.querySelectorAll('[data-view]').forEach(b=>b.onclick=async()=>{
    const next=b.dataset.view;
    state.view=next;state.notice='';
    if((next==='reports'||next==='safetylog') && state.mode==='supabase'){
      document.getElementById('app').innerHTML='<div class="empty">Refreshing live KUDOS data…</div>';
      await refresh();
    }else render();
  });
  document.querySelector('[data-action="profile"]')?.addEventListener('click',()=>showModal(profileModal(false)));
  document.querySelector('[data-action="closeModal"]')?.addEventListener('click',()=>{if(currentProfile())closeModal()});
  document.querySelector('[data-action="newProfile"]')?.addEventListener('click',()=>showModal(newProfileModal()));
  document.querySelector('[data-action="backToProfiles"]')?.addEventListener('click',()=>showModal(profileModal(true)));
  document.querySelector('[data-action="saveProfile"]')?.addEventListener('click',()=>{
    const v=document.getElementById('profileSelect')?.value||'';
    if(!v) return;
    state.profileId=v;
    state.profileFilter=v;
    localStorage.setItem('kudos_profile',v);
    state.teamFilter=profileById(v)?.team_id||state.teamFilter;
    state.data.contributionFollowups=[];
    closeModal();
    if(state.mode==='supabase')void refresh();
  });
  document.querySelector('[data-action="adminLogin"]')?.addEventListener('click',()=>showModal(adminLoginModal()));
  document.querySelector('[data-action="adminLogout"]')?.addEventListener('click',()=>adminLogout());
  document.querySelector('[data-action="newChallenge"]')?.addEventListener('click',()=>showModal(challengeModal()));
  document.querySelectorAll('[data-log]').forEach(b=>b.onclick=()=>{state.view='log';state.challengeFilter=b.dataset.log;render()});
  document.querySelectorAll('[data-detail]').forEach(b=>b.onclick=()=>{state.view='progress';state.challengeFilter=b.dataset.detail;render()});
  document.querySelectorAll('[data-special]').forEach(b=>b.onclick=()=>{
    if(!currentProfile()){showModal(profileModal(true));return;}
    showModal(specialModal(b.dataset.special));
  });
  document.getElementById('refreshSafetyLog')?.addEventListener('click',()=>{void refresh();});
  document.querySelectorAll('[data-delete-entry]').forEach(b=>b.onclick=async()=>{try{await deleteAdminEntry(b.dataset.entryType,b.dataset.deleteEntry)}catch(err){state.notice=`Could not remove entry: ${err.message||err}`;render()}});
  document.getElementById('teamFilter')?.addEventListener('change',e=>{state.teamFilter=e.target.value;render()});
  document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{state.progressMode=b.dataset.mode;render()});
  document.getElementById('progressTeam')?.addEventListener('change',e=>{state.teamFilter=e.target.value;const first=state.data.profiles.find(p=>p.team_id===e.target.value);if(first)state.profileFilter=first.id;render()});
  document.getElementById('progressProfile')?.addEventListener('change',e=>{state.profileFilter=e.target.value;render()});
  document.getElementById('progressChallenge')?.addEventListener('change',e=>{state.challengeFilter=e.target.value;render()});
  document.getElementById('reportChallenge')?.addEventListener('change',e=>{state.reportChallengeKey=e.target.value;render()});
  document.getElementById('refreshReports')?.addEventListener('click',async()=>{
    const button=document.getElementById('refreshReports');
    if(button){button.disabled=true;button.textContent='Refreshing…';}
    await refresh();
  });
  document.getElementById('adminLoginForm')?.addEventListener('submit',async e=>{e.preventDefault();try{await submitAdminLogin(new FormData(e.target))}catch(err){state.notice=`Could not sign in: ${err.message||err}`;render()}});
  document.getElementById('profileForm')?.addEventListener('submit',async e=>{e.preventDefault();try{await submitProfile(new FormData(e.target))}catch(err){state.notice=`Could not save: ${err.message||err}`;render()}});
  const syncProgressLogValueRules=()=>{
    const select=document.getElementById('progressLogChallenge');
    const input=document.getElementById('progressLogValue');
    const help=document.getElementById('progressLogValueHelp');
    if(!select||!input) return;
    const challenge=challengeById(select.value);
    const isRecovery=(challenge?.origin_group_id||challenge?.challenge_group_id)==='14925ec9-8cda-4371-96a5-7c666439411f';
    if(isRecovery){
      input.value='1';
      input.min='1';
      input.max='1';
      input.step='1';
      input.readOnly=true;
      if(help) help.textContent='Recovery Nights are logged one night at a time.';
    }else{
      input.removeAttribute('max');
      input.min='0';
      input.step='any';
      input.readOnly=false;
      if(help) help.textContent='';
    }
  };
  document.getElementById('progressLogChallenge')?.addEventListener('change',syncProgressLogValueRules);
  syncProgressLogValueRules();
  document.getElementById('progressForm')?.addEventListener('submit',async e=>{
    e.preventDefault();
    const button=e.target.querySelector('button[type="submit"]');
    try{
      if(button){button.disabled=true;button.textContent='Saving…';}
      await submitProgress(new FormData(e.target));
    }catch(err){
      state.notice=`Could not save: ${err.message||err}`;
      render();
    }finally{
      if(button){button.disabled=false;button.textContent='Add to team progress';}
    }
  });
  bindRecipient(document.getElementById('specialForm'));
  document.getElementById('specialForm')?.addEventListener('submit',async e=>{
    e.preventDefault();
    const form=e.target;
    const button=form.querySelector('button[type="submit"]');
    if(form.dataset.submitting==='true') return;
    form.dataset.submitting='true';
    const originalText=button?.textContent||'Submit';
    try{
      if(button){button.disabled=true;button.textContent='Submitting…';}
      await submitSpecial(form.dataset.type,new FormData(form));
    }catch(err){
      const msg=String(err?.message||err||'');
      const isDuplicate=err?.code==='23505' || /duplicate|unique/i.test(msg);
      state.notice=isDuplicate
        ? 'This exact contribution has already been submitted. KUDOS has not added it again.'
        : `Could not save: ${msg}`;
      render();
    }finally{
      form.dataset.submitting='false';
      if(button){button.disabled=false;button.textContent=originalText;}
    }
  });
  document.getElementById('challengeForm')?.addEventListener('submit',async e=>{e.preventDefault();try{await submitChallenge(new FormData(e.target))}catch(err){state.notice=`Could not save: ${err.message||err}`;render()}});
  document.getElementById('modal')?.addEventListener('click',e=>{if(e.target.id==='modal' && currentProfile())closeModal()});
}

document.addEventListener('fullscreenchange',()=>{
  if(state.reportDisplay&&!document.fullscreenElement) setReportDisplay(false);
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&state.reportDisplay&&!document.fullscreenElement) setReportDisplay(false);
});
let liveReportRefreshPending=false;
async function refreshVisibleReports(){
  if(document.hidden||liveReportRefreshPending||state.mode!=='supabase'||
      !['reports','safetylog'].includes(state.view)||
      Date.now()-Number(state.lastDataRefreshAt||0)<60000) return;
  liveReportRefreshPending=true;
  try{
    await refresh();
  }finally{
    liveReportRefreshPending=false;
  }
}
window.addEventListener('focus',refreshVisibleReports);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden) return;
  void keepReportScreenAwake();
  void refreshVisibleReports();
});
window.setInterval(refreshVisibleReports,15000);
if('serviceWorker' in navigator) navigator.serviceWorker.register('./service-worker.js?v=static-only-v20-20261106', {updateViaCache:'none'}).catch(()=>{});
refresh();
