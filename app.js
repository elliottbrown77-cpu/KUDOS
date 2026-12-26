const CFG = window.KUDOS_CONFIG || {};
const SUPABASE_KEY = CFG.SUPABASE_PUBLISHABLE_KEY || CFG.SUPABASE_ANON_KEY || '';
const SUPABASE_READY = !!(CFG.SUPABASE_URL && SUPABASE_KEY && window.supabase);
const supabase = SUPABASE_READY ? window.supabase.createClient(CFG.SUPABASE_URL, SUPABASE_KEY) : null;
window.KUDOS_SUPABASE = supabase;

const PSFS = [
  'Fatigue','Stress','Time Pressure','Cognitive Workload','Physical Conditioning',
  'Environment','Tooling & Equipment','Motivation','Personal Resilience'
];

// Unauthenticated browser choices only. Never update another member's server permissions by profile ID.
const privacyVersion='2026-12-17';
const browserReceipt='kudos.participation';
function rememberParticipation(profile){
  if(localStorage.getItem('kudos_profile')!==profile)localStorage.removeItem('kudos.manual.choice');
  localStorage.setItem(browserReceipt,JSON.stringify({notice:privacyVersion,profile,allowed:true,at:new Date().toISOString()}));
  localStorage.setItem('kudos_profile',profile);
}
function rememberedParticipant(){
  const id=localStorage.getItem('kudos_profile');
  if(!id)return '';
  try{
    const choice=JSON.parse(localStorage.getItem(browserReceipt));
    if(choice?.profile===id&&choice.notice===privacyVersion&&choice.allowed===true)return id;
  }catch{}
  localStorage.removeItem('kudos_profile');
  return '';
}
function participationField(){
  return `<div class="notice"><p>Joining is voluntary. You can decline or leave without disadvantage. Names, contributions, notes and scores may be visible without signing in and on shared displays. This browser remembers your choice. No wearable access is required.</p>
  <label><input style="width:auto" type="checkbox" id="participate" required> I consent to taking part in KUDOS, including individual and team standings.</label></div>`;
}
function bindParticipation(){
  document.getElementById('leaveBrowser')?.addEventListener('click',()=>{
    localStorage.removeItem('kudos_profile');
    localStorage.setItem(browserReceipt,JSON.stringify({notice:privacyVersion,allowed:false,at:new Date().toISOString()}));
    localStorage.removeItem('kudos.manual.choice');
    location.reload();
  });
  document.querySelector('#profileSelect')?.addEventListener('change',()=>{
    const box=document.getElementById('participate');if(box)box.checked=false;
  });
}

const state = {
  view: 'home',
  mode: SUPABASE_READY ? 'supabase' : 'demo',
  profileId: rememberedParticipant(),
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
      {id:'PROF-00003',name:'Team leader',team_id:'team-1',role:'rep',active:true}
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

async function readPages(make){
 const data=[];
 for(let start=0;start<100000;start+=500){
  const result=await make().range(start,start+499);
  if(result.error)return result;
  data.push(...result.data);
  if(result.data.length<500)return {data};
 }
 throw Error('Too many reporting rows. Narrow the period.');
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
    readPages(()=>supabase.from('profile_challenge_totals').select('*').gt('contribution',0).order('challenge_id').order('profile_id')),
    supabase.from('profile_scores').select('*'),
    supabase.from('team_scores').select('*'),
    loadAllProgressHistory(),
    loadAllProgressEntryFeed(),
    loadPublishedSafetyLog(),
    supabase.from('profile_achievement_totals').select('*'),
    readPages(()=>supabase.from('profile_weekly_activity').select('*').order('week_start').order('profile_id')),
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
    snapshot.contributionFollowups=followups;snapshot.psfOwner=owner;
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
      <p class="help">Weekly coverage resets each Monday. A linked challenge contribution counts toward its PSFs; an Innovation contribution counts toward Environment &amp; Equipment.</p>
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
  if(personalCappedChallenges(profileId)>=1) badges.push({title:'Challenge Finisher',icon:'✓',description:'Reached a personal challenge target.',kind:'permanent'});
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
  return `<details open class="card metric kudos-metric-dropdown ${newBadges.length?'new-badge-alert':''}">
    <summary class="kudos-metric-summary">
      <div>
        <div class="label">My KUDOS score</div>
        <div class="value">${fmt(r.score)}</div>
        <div class="metric-rank">${kudosRankTag(profileId,true)}</div>
        <div class="sub">${badges.length} badges · View achievements</div>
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
  ${staffAvailable()?staffButton():''}<button class="profile-chip" data-action="profile"><div>${esc(p?.name||'Select profile')}</div><span>${esc(p?teamName(p.team_id):'')}${rank?` • ${esc(rank.tag)}`:''}</span></button></header>`;
}
function nav(){
  const items=[['home','⌂','Home'],['challenges','◎','Challenges'],['log','＋','Log'],['progress','↗','Progress'],['reports','▥','Reports'],['safetylog','⚠','Safety Log'],['contribute','★','Contribute'],['rep','⚙','Leader / Admin']];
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
  ${portalMeasure(c)}<div class="challenge-desc">${esc(c.description||'')}</div><div class="progress-track"><div class="progress-fill" style="width:${pc}%"></div></div>
  <div class="progress-line"><span><strong>${fmt(s.actual)}</strong> / ${fmt(s.target)} ${esc(c.unit)}</span><span><strong>${pct(s.completion)}</strong></span></div>
  <div class="progress-line"><span>Manual contribution: <strong>${fmt(mine)} ${esc(c.unit)}</strong></span><span>${s.contributors} contributor${s.contributors===1?'':'s'}</span></div>
  <div class="tags">${connectedMeasure({...c,factors:c.psfs}).factors.filter(name=>visibleFactor({name})).map(x=>`<span class="tag">${esc(factorCaption(x))}</span>`).join('')}</div>
  <div class="actions"><button class="btn primary small" data-log="${c.id}">Add progress</button><button class="btn ghost small" data-detail="${c.id}">View progress</button></div></article>`;
}


function contributionQuickActions(home=false){
  return `<div class="contribution-actions ${home?'home-contributions':''}">
    <div class="card contribution-card safety-priority">
      <div class="contribution-icon">!</div>
      <div>
        <div class="eyebrow">FLIGHT SAFETY</div>
        <h3>Log safety issue</h3>
        <p class="challenge-desc">Record a safety concern or good catch with a short description. The submission is attributed to your selected KUDOS profile.</p>
        <div class="score-badge">1 safety contribution • +20 KUDOS</div>
      </div>
      <button class="btn safety-btn" data-special="safety">Log safety issue</button>
    </div>
    <div class="card contribution-card">
      <div class="contribution-icon">★</div>
      <div>
        <div class="eyebrow">RECOGNITION</div>
        <h3>Give recognition</h3>
        <p class="challenge-desc">Choose a KUDOS profile to recognise a teammate.</p>
        <div class="score-badge">1 recognition • +20 KUDOS</div>
      </div>
      <button class="btn primary" data-special="recognition">Give recognition</button>
    </div>
    <div class="card contribution-card">
      <div class="contribution-icon">↗</div>
      <div>
        <div class="eyebrow">INNOVATION</div>
        <h3>Suggest improvement</h3>
        <p class="challenge-desc">Suggest something that makes the team safer, simpler or more effective. Innovation contributions also count toward the <strong>Environment &amp; Equipment</strong> Performance Shaping Factor.</p>
        <div class="score-badge">1 idea • +20 KUDOS</div>
      </div>
      <button class="btn primary" data-special="innovation">Suggest improvement</button>
    </div>
  </div>`;
}

function homeView(){
  const p=currentProfile(), team=p?.team_id || state.teamFilter, challenges=activeTeamChallenges(team), avg=teamAverage(team), cov=psfCoverage(team);
  return `<section class="hero"><div><h1 class="hero-brand"><img src="kudos-hero.svg?v=brand-colours-1" alt="KUDOS — Human Performance Optimisation" width="1700" height="495"></h1><p>Team challenges built around the factors that shape performance.</p><span class="strap">READY TO LEAD • READY TO FIGHT • READY TO WIN</span></div></section>
  ${p?weeklyCard(p):''}
  <div class="section-title"><h2>${esc(teamName(team))}</h2><span>${pct(avg)} complete</span></div>
  ${standings(team)}
  <button class="btn primary" data-view="log">＋ Log a contribution</button>
  ${p?'<section class="factor-map" id="member-map" aria-label="Performance shaping factors"></section>'+kudosStatusCard(p.id):''}
  ${contributionQuickActions(true)}
  <div class="card website-help"><b>Using the website</b><p>Manual activity earns the same credit as synced activity. For the same challenge and date, manual entries replace the synced amount. Log the whole day once.</p>
  ${headspaceLinks({unit:'pauses'})}</div>
  ${scoringGuide(challenges)}
  <div class="section-title"><h2>Team challenges</h2><p>${challenges.length} active</p></div><div class="grid two">${challenges.map(c=>progressCard(c)).join('')||'<div class="empty">No active challenges for this team.</div>'}</div>${crests()}`;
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
  return `<div class="section-title">${history.state?.chartLog?'<button class="btn ghost" data-chart-back>← Back to PSFs</button>':''}<h2>Log KUDOS progress</h2><p>One action • one measure • one team target</p></div><div class="card form-card">
  <form id="progressForm"><div class="field"><label>Profile</label><input value="${esc(p?.name||'')}" disabled><div class="help">Enter your full activity for the day. A manual entry takes priority over a synced reading for the same challenge and date.</div></div>
  <div class="field"><label>Challenge</label><select id="progressLogChallenge" name="challenge_id" required><option value="">Choose challenge</option>${cs.map(c=>`<option value="${c.id}" ${c.id===selected?'selected':''}>${esc(c.title)} — ${esc(c.unit)}</option>`).join('')}</select></div>
  <div class="field"><label>Value</label><input id="progressLogValue" name="value" type="number" step="any" min="0" required placeholder="Enter your contribution"><div id="progressLogValueHelp" class="help"></div></div>
  <div class="field"><label>Date</label><input name="date" type="date" value="${today()}" required></div>
  <div class="field"><label>Note <span class="help">optional</span></label><textarea name="note" placeholder="Short context if useful"></textarea></div>
  ${browserActivityAllowed()?'<button type="button" class="btn ghost" data-stop-manual>Withdraw manual activity consent</button>':'<label><input type="checkbox" style="width:auto" required id="manualConsent"> I consent to KUDOS using my manual activity and health entries from this browser for challenge progress, scores and public reporting until I withdraw.</label>'}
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
    ${state.authUser&&state.workspaceAccess?.some(a=>a.active&&a.role==='workspace_admin')?'<p><a class="btn navy" href="./command.html">Personnel Warfighting Readiness Dashboard</a></p>':''}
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
  const actions=new Map(),monthly=new Map(),daily=new Map();
  for(const e of state.data.progressHistory||[]){
    const c=challenges.get(e.challenge_id);
    if(!c||e.entry_date<c.start_date||e.entry_date>c.end_date||e.entry_date>today())continue;
    if(e.entry_date===today())daily.set(e.profile_id,(daily.get(e.profile_id)||0)+1);
    if(e.entry_date.slice(0,7)===today().slice(0,7))monthly.set(e.profile_id,(monthly.get(e.profile_id)||0)+1);
  }
  for(const p of profiles)actions.set(p.id,profileScore(p.id));
  const overall=new Map(teams.map(t=>[t.id,teamScore(t.id)]));
  const best=(items,values)=>{
    const rows=items.map(x=>({name:x.name,points:values.get(x.id)||0})).filter(x=>x.points>0)
      .sort((a,b)=>b.points-a.points||a.name.localeCompare(b.name));
    return rows.length?{name:rows.filter(x=>x.points===rows[0].points).map(x=>x.name).join(' / '),points:rows[0].points}:null;
  };
  const cards=[
    ['Today’s top contributor',best(profiles,daily),'Manual challenge days'],
    ['This month’s top contributor',best(profiles,monthly),'Manual challenge days'],
    ['Overall top contributor',best(profiles,actions),'KUDOS points'],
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
      const value=usesRecordedValue?(hasMatchingUnit?contribution:0):contribution;
      if(value>0) category.people.set(p,(category.people.get(p)||0)+value);
    }
  }
  const leaderboards=series.map(category=>{
    const unit=category.steps?'steps':category.distance?'km':category.name==='Sleep'?'nights':'activities';
    const label=category.steps?'Steps':category.distance?'Distance (km)':'Count';
    const leaders=[...category.people].sort(([a,x],[b,y])=>y-x||a.name.localeCompare(b.name)).slice(0,5);
    return `<section class="dashboard-panel"><header><h3>${category.name} · manual</h3><span>${label}</span></header>
    ${leaders.length?`<ol class="dashboard-leaders">${leaders.map(([p,value],i)=>`<li>${rankPill(i+1)}<span>${esc(p.name)}</span><strong>${fmt(value)} ${unit}</strong></li>`).join('')}</ol>`
      :`<p class="help dashboard-empty">${category.hasChallenge?'No contributions yet.':category.steps||category.distance?`No active challenge measured in ${unit}.`:'No active challenge in this category.'}</p>`}</section>`;
  });
  return `<section class="reports-dashboard" aria-label="Reports dashboard">
    <div class="dashboard-summary">${cards.map(([label,leader,metric])=>`<section class="card"><h3>${label}</h3>
      <strong>${leader?esc(leader.name):'No leader yet'}</strong>
      <span>${leader?`${fmt(leader.points)} · `:''}${metric}</span></section>`).join('')}</div>
    <div class="dashboard-grid">${leaderboards.slice(0,3).join('')}
      ${portalStandings(teams,null)}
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
  if(state.mode==='supabase' && !state.authUser) return `<div class="section-title"><h2>Team leader / Admin</h2></div><div class="card"><h3>Administrator sign in</h3><p class="challenge-desc">Ordinary users do not need an account. Team leaders and KUDOS administrators sign in here.</p><button class="btn navy" data-action="adminLogin">Sign in</button></div>`;
  if(state.mode==='supabase' && state.authUser && !state.appUser) return `<div class="section-title"><h2>Team leader / Admin</h2></div><div class="notice">You are signed in, but this account has not yet been granted a KUDOS administrator or Team leader role.</div><div class="actions"><button class="btn ghost" data-action="adminLogout">Sign out</button></div>`;
  if(state.mode==='demo' && !['rep','admin'].includes(currentProfile()?.role)) return `<div class="section-title"><h2>Team leader</h2></div><div class="notice">This screen is reserved for Team leaders and KUDOS administrators.</div>`;
  return `<div class="section-title"><h2>Team leader / Admin</h2><p>${esc(teamName(team))}${state.mode==='supabase'&&state.appUser?` • ${esc(state.appUser.role.toUpperCase())}`:''}</p></div>${state.mode==='supabase'?`<div class="actions" style="margin-bottom:14px"><button class="btn ghost" data-action="adminLogout">Sign out admin</button></div>`:''}<div class="grid two"><div class="card"><h3 style="margin-top:0">Portfolio health</h3><div class="kpi-list"><div class="kpi"><b>${cs.length}</b><span>Active challenges</span></div><div class="kpi"><b>${cov.count}/9</b><span>PSFs covered</span></div><div class="kpi"><b>${pct(teamAverage(team))}</b><span>Average complete</span></div><div class="kpi"><b>${fmt(teamScore(team))}</b><span>Team KUDOS</span></div></div><div class="coverage" style="margin-top:14px"><span style="width:${cov.count/9*100}%"></span></div></div><div class="card"><h3 style="margin-top:0">Term challenge portfolio</h3><p class="challenge-desc">Create 5–7 simple, measurable challenges. Across the portfolio cover all nine Performance Shaping Factors.</p><button class="btn navy" data-action="newChallenge">Create challenge</button></div></div>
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
    ${participationField()}
    <div class="actions">
      <button class="btn primary" data-action="saveProfile">Use this profile</button>
      <button class="btn ghost" data-action="newProfile">Create profile</button>
      ${required?'':'<button class="btn ghost" data-action="closeModal">Cancel</button>'}
    </div>
    ${hasCurrent?'<button type="button" class="btn ghost" id="leaveBrowser">Withdraw on this browser</button>':''}
    <p class="help">To decline, close this page. To leave across devices or request erasure, email Ell_brown@outlook.com. Turning off this browser does not remove previous records or stop phone sharing.</p>
    <div class="notice" style="margin-top:14px">Your selection is stored locally on this device. A new browser or device will ask you to select or create a profile again. ${privacyLink}</div>
  </div></div>`;
}

function newProfileModal(){
  const required=!currentProfile();
  return `<div class="modal-backdrop" id="modal"><div class="modal"><h2>Create your KUDOS profile</h2><form id="profileForm"><div class="field"><label>Name</label><input name="name" required placeholder="Full name"></div><div class="field"><label>Team</label><select name="team_id" required>${state.data.teams.map(t=>`<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></div><div class="notice">Profiles are deliberately simple. Do not put sensitive personal data into KUDOS. ${privacyLink}</div>${participationField()}<div class="actions" style="margin-top:14px"><button class="btn primary" type="submit">Create profile</button>${required?'<button class="btn ghost" type="button" data-action="backToProfiles">Back to profile selection</button>':'<button class="btn ghost" type="button" data-action="closeModal">Cancel</button>'}</div></form></div></div>`;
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
  if(type==='recognition') return `<div class="modal-backdrop" id="modal"><div class="modal"><h2>Give recognition</h2>
    <div class="creator-strip"><strong>Submitted by:</strong> ${creator}</div>
    <form id="specialForm" data-type="recognition">
      ${recipientFields(directory||recognitionDirectory(p))}
      <div class="field"><label>Why are you recognising them?</label><textarea name="reason" required maxlength="3000" placeholder="Describe what they did and why it deserves recognition"></textarea></div>
      <button class="btn primary" type="submit">Give recognition (+20 KUDOS)</button>
    <button type="button" class="btn ghost" data-action="closeModal">Cancel</button></form></div></div>`;
  if(type==='innovation') return `<div class="modal-backdrop" id="modal"><div class="modal"><h2>Suggest improvement</h2>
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
      <button class="btn primary" type="submit">Suggest improvement (+20 KUDOS)</button>
    <button type="button" class="btn ghost" data-action="closeModal">Cancel</button></form></div></div>`;
  return `<div class="modal-backdrop" id="modal"><div class="modal safety-modal"><h2>Log safety issue</h2>
    <div class="creator-strip"><strong>Submitted by:</strong> ${creator}</div>
    <div class="safety-warning">Give enough detail for the issue to be understood, but do not enter classified, protectively marked or otherwise security-sensitive information. Use the authorised Flight Safety reporting system where formal occurrence reporting is required.</div>
    <form id="specialForm" data-type="safety">
      <div class="field" style="margin-top:14px"><label>Category</label><input name="category" required maxlength="160" placeholder="e.g. Hazard / good catch / equipment / process"></div>
      <div class="field"><label>Description of the issue</label><textarea name="description" required maxlength="4000" placeholder="Briefly describe what you observed, why it matters and any immediate action taken"></textarea></div>
      <div class="field"><label>External reference <span class="help">optional</span></label><input name="external_reference" maxlength="200" placeholder="Reference from an authorised reporting system, if available"></div>
      <button class="btn safety-btn" type="submit">Log safety issue (+20 KUDOS)</button>
    <button type="button" class="btn ghost" data-action="closeModal">Cancel</button></form></div></div>`;
}

function adminLoginModal(){
  return `<div class="modal-backdrop" id="modal"><div class="modal"><h2>Admin / Team leader sign in</h2><form id="adminLoginForm"><div class="field"><label>Email</label><input name="email" type="email" autocomplete="email" required></div><div class="field"><label>Password</label><input name="password" type="password" autocomplete="current-password" required></div><button class="btn primary" type="submit">Sign in</button></form></div></div>`;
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
  bindPortal();
  syncFireTvStatus();
  requestAnimationFrame(animateHomeMetricNumbers);
}
function showModal(html){render(html)}
function closeModal(){render()}


async function submitProfile(fd){
  const name=String(fd.get('name')||'').trim(), team_id=fd.get('team_id');
  if(!name||!team_id) return;
  if(state.mode==='demo'){
    const rec={id:uid('PROF'),name,team_id,role:'user',active:true}; state.data.profiles.push(rec); saveDemo(); state.profileId=rec.id; state.profileFilter=rec.id; state.teamFilter=team_id; rememberParticipation(rec.id); state.notice='Saved. Your profile is ready.'; closeModal(); return;
  }
  const {data,error}=await supabase.from('profiles').insert({name,team_id,role:'user',active:true}).select().single(); if(error) throw error; state.profileId=data.id; state.profileFilter=data.id; state.teamFilter=data.team_id; rememberParticipation(data.id); state.notice='Saved. Your profile is ready.'; await refresh();
}

async function submitProgress(fd){
  if((!browserActivityAllowed()&&!document.getElementById('manualConsent')?.checked)||rememberedParticipant()!==state.profileId)throw Error('Review your profile and activity choices first.');
  if(!browserActivityAllowed())localStorage.setItem('kudos.manual.choice',JSON.stringify({scope:'manual-v2',notice:privacyVersion,profile:state.profileId,at:new Date().toISOString()}));
  const p=currentProfile(); const record={id:uid('PU'),profile_id:p.id,challenge_id:fd.get('challenge_id'),value:Number(fd.get('value')),date:fd.get('date'),note:String(fd.get('note')||'').trim()};
  const challenge=challengeById(record.challenge_id);
  if(!challenge||challenge.team_id!==p.team_id||!Number.isFinite(record.value)||record.value<=0)throw Error('Choose an active team challenge and a positive value.');
  if(record.date<challenge.start_date||record.date>challenge.end_date||record.date>today())throw Error('Choose a date within the challenge, up to today.');
  if((challenge?.origin_group_id||challenge?.challenge_group_id)==='14925ec9-8cda-4371-96a5-7c666439411f' && record.value!==1){
    throw new Error('Recovery Nights can only be logged one night at a time. Enter 1 for each qualifying night.');
  }
  if(state.mode==='demo'){state.data.progress.push(record);saveDemo();state.notice='Saved. Your team progress has been updated.';state.view='progress';state.challengeFilter=record.challenge_id;render();return;}
  const {error}=await supabase.from('progress_entries').insert({profile_id:record.profile_id,challenge_id:record.challenge_id,value:record.value,entry_date:record.date,note:record.note});
  if(error){
    if(error.code==='23505' && String(error.message||'').includes('progress_entries_exact_duplicate_guard')){
      throw new Error('This exact progress entry has already been logged for this person, challenge and date. KUDOS has not added it again.');
    }
    throw error;
  }
  state.notice='Saved. Your team progress has been updated.';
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
  bindParticipation();
  document.querySelector('[data-action="reportDisplay"]')?.addEventListener('click',toggleReportDisplay);
  document.querySelector('[data-action="fireTv"]')?.addEventListener('click',startFireTvDisplay);
  document.querySelector('[data-action="retryFireTv"]')?.addEventListener('click',playFireTvLoop);
  document.querySelectorAll('[data-report-view]').forEach(button=>button.onclick=()=>{
    state.reportView=button.dataset.reportView;
    render();
    document.querySelector(`[data-report-view="${state.reportView}"]`)?.focus();
  });
  document.querySelectorAll('[data-view]').forEach(b=>b.onclick=async()=>{
    const next=b.dataset.view;if(history.state?.chartLog)history.replaceState(null,'');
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
    if(!v||!document.getElementById('participate')?.reportValidity()) return;
    mapMode=mapSpoke=0;state.challengeFilter="all";state.profileId=v;
    state.profileFilter=v;
    rememberParticipation(v);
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
    const challenge=challengeById(select.value);input.value='';input.oninput=null;
    const isRecovery=(challenge?.origin_group_id||challenge?.challenge_group_id)==='14925ec9-8cda-4371-96a5-7c666439411f';
    if(help)help.closest('.field').querySelector('label').textContent=challenge?.unit==='burn points'?'Value in Burn points':'Value';
    if(isRecovery||['nights','pauses','reviews','shares'].includes(challenge?.unit)){
      input.value='1';
      input.min='1';
      input.max='1';
      input.step='1';
      input.readOnly=true;
      if(help)help.innerHTML=portalMeasure(challenge)+(challenge.title==='Learn & Share'?'Learn a skill or share one. Either counts.':'One per day.');
    }else{
      input.removeAttribute('max');
      input.min='0';
      input.step='any';
      input.readOnly=false;
      if(help)help.innerHTML='';
    }
    manualHelp(challenge,input,help);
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
const kudosPsf=(()=>{
// A qualifying night adds 4% to Physical and Stress, up to five nights a week.
// It tops up the other measures without lowering any of them. Fatigue keeps its larger share.
const nights={name:'Recovery Nights',share:20,measures:{sleep:[5,1]}};
// Inputs are reconciled daily amounts, after source overlap removal.
// Weekly targets and the daily ceilings can differ between measures.
const readiness=[
 {name:'Steps',share:20,measures:{steps:[35000,7000]}},
 {name:'Calories',share:10,measures:{energy_points:[49,10]}},
 nights,
 {name:'Exercise',share:50,flexible:true,measures:{run:[5,5/3],cycle:[20,20/3],row:[2,2/3],strength:[30000,10000],workouts:[150,50]}}
];
const exercise=readiness.find(g=>g.name==='Exercise').measures;
// Given is the net daily count of unique recipients after undo.
const motivation=[
 {name:'Give recognition',share:40,maximum:60,measures:{recognition:[2,1]}},
 {name:'Learn or share',share:40,maximum:60,measures:{shares:[2,1]}},
 {name:'Give KUDOS',share:20,measures:{sent:[10,5]}}
];
// Pauses and exercise can each earn up to 60. Steps and nights add up to 20 each.
const stress=[
 {name:'Reset Together',share:30,maximum:60,atTarget:60,measures:{pauses:[3,1]}},
 {name:'Exercise',share:30,maximum:60,atTarget:60,measures:{workouts:[150,50],...exercise}},
 readiness[0],
 nights
];
// Sleep is counted in qualifying nights, not hours.
const fatigue=[
 {name:'Recovery Nights',share:50,maximum:80,atTarget:80,measures:{sleep:[5,1]}},
 {name:'Reset Together',share:20,maximum:30,atTarget:30,measures:stress[0].measures},
 readiness[0],
 {name:'Exercise',share:10,maximum:20,atTarget:20,measures:stress[1].measures}
];
function spokeWeek(days,groups=readiness){
 if(!Array.isArray(days)||days.length!==7||Math.abs(groups.reduce((s,g)=>s+g.share,0)-100)>1e-8)throw Error('Expected one week and 100% of allocations');
 const parts=groups.map(({name,share,maximum=share,atTarget=share,measures})=>{
  if(!Object.keys(measures).length||share<=0)throw Error('Missing challenge or allocation');
  const daily=days.map(day=>Math.max(...Object.entries(measures).map(([key,[target,limit]])=>{
   const v=day[key]??0;
   if(![target,limit,v].every(Number.isFinite)||v<0||target<=0||limit<=0||limit*7<target)throw Error('Check targets and amounts');
   return Math.min(v,limit)/target;
  })));
  // Use the strongest measure each day so distance and duration cannot credit the same workout twice.
  const progress=daily.reduce((s,n)=>s+n,0);
  return {name,share:maximum,daily,value:Math.min(maximum,progress*atTarget)};
 });
 const flex=groups.findIndex(g=>g.flexible);
 if(flex!==-1){
  const exercise=parts[flex];
  const remaining=100-parts.reduce((sum,p,i)=>sum+(i===flex?0:p.value),0);
  exercise.share=remaining;
  exercise.value=Math.min(remaining,100*exercise.daily.reduce((a,b)=>a+b,0));
 }
 return {parts,value:Math.min(100,parts.reduce((s,p)=>s+p.value,0))};
}
// One reconciled entry per UK calendar day. Never modify submission counts.
function environmentProgress(weeks){
 let days=0,reports=0;
 for(const week of weeks){
  if(!Array.isArray(week)||week.length!==7)throw Error('Expected seven calendar days');
  for(const day of week){
   const counts=[day.innovation??0,day.safety??0];
   if(counts.some(n=>!Number.isSafeInteger(n)||n<0))throw Error('Invalid contribution count');
   reports+=counts[0]+counts[1];
   if(counts.some(n=>n>0))days++;
  }
 }
 const credited=Math.min(3,days);
 return {reports,days,credited,value:100*credited/3};
}
function spokeTerm(weeks,plan=readiness){
 if(!weeks.length)throw Error('Missing weeks');
 if(plan.period==='term')return environmentProgress(weeks).value;
 return weeks.reduce((s,week)=>s+spokeWeek(week,plan).value,0)/weeks.length;
}
const cognitive=[
 {name:'Learn or share',share:60,maximum:100,atTarget:100,measures:{shares:[3,1]}},
 {name:'Reset Together',share:40,maximum:60,atTarget:60,measures:{pauses:[3,1]}}
];
function personalSpokes(){
 return {'Physical Conditioning':readiness,Motivation:motivation,Stress:stress,Fatigue:fatigue,
  'Environment & Equipment':{period:'term'},'Cognitive Workload':cognitive};
}
function scorePersonalWeek(days,plan,previousWeeks=[]){
 return Object.fromEntries(Object.entries(plan).map(([name,groups])=>[
  name,groups.period==='term'?spokeTerm([...previousWeeks,days],groups):spokeWeek(days,groups).value
 ]));
}

// Bundled with scoring/spoke-limits.mjs in both clients. Dates are UK date keys.
const stamp=k=>/^\d{4}-\d\d-\d\d$/.test(k)?Date.parse(k+'T00:00:00Z'):NaN;
function compute({start,end,day,days={},giving,energy}){
 const first=stamp(start),last=stamp(end),now=stamp(day),ms=86400000;
 if(!(first<=now&&first<=last&&last-first<730*ms))return null;
 // Match the server's seven-day windows, including the Saturday-start Winter Pilot.
 const weeks=Array.from({length:1+Math.floor((last-first)/(7*ms))},(_,i)=>
  Array.from({length:7},(_,j)=>{
   const t=first+(7*i+j)*ms;
   return t<first||t>last||t>now?{}:days[new Date(t).toISOString().slice(0,10)]||{};
  }));
 const index=Math.floor((Math.min(now,last)-first)/(7*ms));
 const result={week:{},term:{}};
 for(const [name,groups] of Object.entries(personalSpokes())){
  if(groups.period==='term'){
   const {value,credited}=environmentProgress(weeks);
   result.week[name]=result.term[name]={value:value/100,detail:credited+' / 3 days this term · Improvement or safety issue'};
   continue;
  }
  const scores=weeks.map(w=>spokeWeek(w,groups));
  for(const period of ['week','term']){
   const list=period==='week'?[scores[index]]:scores;
   const mean=f=>list.reduce((n,x)=>n+f(x),0)/list.length;
   const detail=(mean(x=>x.parts.reduce((n,p)=>n+p.value,0))>100.000001?'Before cap · ':'')+groups.map((g,i)=>g.name+' '+Number(mean(x=>x.parts[i].value).toFixed(1))+'%').join(' · ');
   const value=mean(x=>x.value)/100;
   result[period][name]={value:value>=1-1e-10?1:value,detail,giving,energy};
  }
 }
 return result;
}
function attach(data,local=null){
 const p=data?.performance;
 if(!p?.psfInput)return;
 const source=p.psfInput;
 const scores=compute(local?{...source,days:local.days,energy:'private'}:source);
 if(!scores)return;
 for(const k of ['week','term']){
  const physical=scores[k]['Physical Conditioning'];
  if(local)physical.privateHint=local.hint;
 }
 p.contributions??={};
 p.contributions.personalPSF=scores.term;
 for(const k of ['week','term']){
  const view=p.dailyPlan?.[k];
  if(view){
   view.contributions??={recognition:0,innovation:0,safety:0};
   view.contributions.personalPSF=scores[k];
  }
 }
}
// Only personal progress uses these daily and weekly limits.
function rules(name,{giving,energy,privateHint}={}){
 const groups=personalSpokes()[name];
 if(!groups)return '';
 const term=groups.period==='term';
 const row=(label,text,limit)=>`<div class="psf-rule"><span><b>${label}</b>${text}</span><strong>${limit}</strong></div>`;
 const pct=n=>Math.abs(n-100/3)<1e-6?'33⅓%':Math.abs(n-20/3)<1e-6?'6⅔%':Number(n.toFixed(2))+'%';
 const lines=term?row('Suggest an improvement or log a safety issue','Either counts once a day. Three separate days complete this factor.','33⅓% / day'):
 groups.map(g=>{
  const [key,[target,limit]]=Object.entries(g.measures)[0];
  const max=g.flexible?100:g.maximum??g.share;
  const daily=pct((g.flexible?100:g.atTarget??g.share)*limit/target);
  const text={
   steps:'Up to 7,000 steps a day · 35,000 a week',
   energy_points:energy==='private'?privateHint:energy===false?'Unavailable this term. Active calories still count for Burn Together.':'10 Burn points a day max · 49 a week. One point is 240 total kcal for women or 300 for men.',
   recognition:daily+' once a day for recognising someone',
   shares:daily+' once a day for learning or sharing a skill',
   sent:giving===false?'Unavailable here. Recognition and learning can still complete this factor.':'2% per different person each day · up to 5 people a day. Undo removes credit.',
   pauses:daily+' once a day for a qualifying Pause of at least 3 minutes',
   sleep:daily+' per night of at least 7 hours · up to 5 nights'
  }[key]||'Up to '+daily+' a day. Only your strongest exercise measure counts each day.';
  const unavailable=key==='sent'&&giving===false||key==='energy_points'&&energy===false;
  return row(key==='energy_points'&&energy==='private'?'Total calories':g.name,text,unavailable?'—':pct(max));
 }).join('');
 const exercise=!term&&groups.some(g=>g.measures.workouts);
 return `<div class="psf-rules"><div class="psf-rule-title">${term?'How to reach 100% this term':'Weekly limits · 100% combined'}</div>${lines}
 ${exercise?'<p>Full exercise credit for the week takes 5 km running, 20 km cycling, 2 km rowing, '+readiness.find(g=>g.flexible).measures.strength[0].toLocaleString('en-GB')+' kg lifted or 150 workout minutes. Up to '+readiness.find(g=>g.flexible).measures.strength[1].toLocaleString('en-GB')+' kg a day towards this factor.</p>':''}
 ${term?'<p>Keep reporting every issue. Only progress is capped.</p>':'<p>Term progress averages all weeks. These limits only affect My PSF.</p>'}</div>`;
}
return {compute,attach,rules};

})();

const reviewCatalogue={"activities": [{"title": "Walk Together", "activity": "steps", "unit": "steps", "factors": ["Physical Conditioning", "Fatigue", "Stress"]}, {"title": "Run Together", "activity": "run", "unit": "km", "factors": ["Physical Conditioning", "Fatigue", "Stress"]}, {"title": "Cycle Together", "activity": "cycle", "unit": "km", "factors": ["Physical Conditioning", "Fatigue", "Stress"]}, {"title": "Row Together", "activity": "row", "unit": "km", "factors": ["Physical Conditioning", "Fatigue", "Stress"]}, {"title": "Lift Together", "activity": "strength", "unit": "kg", "factors": ["Physical Conditioning", "Fatigue", "Stress"]}, {"title": "Reset together", "activity": "pauses", "unit": "pauses", "factors": ["Stress", "Fatigue", "Cognitive Workload"]}, {"title": "Learn & Share", "activity": "shares", "unit": "shares", "factors": ["Cognitive Workload", "Motivation"]}, {"title": "Recovery Nights", "activity": "sleep", "unit": "nights", "factors": ["Fatigue", "Physical Conditioning", "Stress"]}, {"title": "Burn Together", "activity": "burn", "factors": ["Physical Conditioning"]}, {"title": "Workout Minutes", "activity": "workouts", "unit": "minutes", "factors": ["Physical Conditioning", "Fatigue", "Stress"], "includes": ["Team sports", "Strength training", "Other recorded exercise"]}], "connected": true, "combinedEnvironment": true};
const contributionFactors=[
 {"key":"recognition","title":"Recognition given","factors":["Motivation","Personal Resilience"]},
 {"key":"innovation","title":"Innovation","factors":["Environment","Tooling & Equipment","Motivation"]},
 {"key":"safety","title":"Flight Safety","factors":["Time Pressure","Cognitive Workload","Environment"]}
]
;
// The catalogue supplies draft wording only. Staff still review and save through the normal editor.
const factorIdeas=new Map([
 ['Cognitive Workload',['Learn & Share','Learn a new skill or share a skill with others. Either counts.','shares']],
 ['Stress',['Reset together','Take a deliberate pause to reset or check in with a teammate. Log one pause per day, without personal details.','pauses']],
 ['Motivation',['Learn & Share','Learn a new skill or share a skill with others. Either counts.','shares']],
 ['Personal Resilience',['Learn and adapt','Reflect on one thing to repeat or change next time. Count one reflection per day.','reflections']],
 ['Physical Conditioning',['Move together','Take a movement break that works for you. Count one break per day.','breaks']],
 ['Fatigue',['Plan a break','Plan a rest break into the working day. Count one plan per day.','plans']]
]);
function factorCoverage(data){
 if(!data.factors?.length||!data.term)return '';
 const ids=new Set(data.goals.filter(c=>c.active&&c.end>=data.day&&c.start<=data.term.end).flatMap(c=>[c.psf,...(c.extras||[])]));
 // Workplace coverage comes from contributions, not standalone targets.
 const visible=data.factors.filter(f=>visibleFactor(f)&&!['Environment','Tooling & Equipment','Equipment','Environment & Equipment'].includes(f.name));
 const gaps=visible.filter(f=>!ids.has(f.id));
 const ready=data.term.end>=data.day&&data.members>0;
 return `<details class="my-box factor-coverage"><summary>Factor coverage · ${visible.length-gaps.length}/${visible.length}</summary>
 ${gaps.length?'<small>Gaps in active and upcoming challenges</small>':'<p>All factors covered ✓</p>'}
 ${gaps.map(f=>{
  const idea=factorIdeas.get(f.name);
  return `<div class="my-row"><span>${esc(factorCaption(f.name))}${idea?'<small>'+esc(idea[0])+'</small>':''}</span>
  ${ready&&idea?`<button type="button" class="btn ghost" data-lead="factor-${data.factors.indexOf(f)}">Draft</button>`:''}</div>`;
 }).join('')}</details>`;
}
function factorDraft(data,i){
 const f=data.factors[i],idea=factorIdeas.get(f?.name);
 if(!idea||!data.term||data.day>data.term.end||!data.members)return null;
 const [title,description,unit]=idea;
 const start=data.day>data.term.start?data.day:data.term.start;
 // At the existing 10% personal cap a one-day draft should still be achievable.
 const days=goalDays(start,data.term.end);
 return {title,description,unit,psf:f.id,extras:unit==='shares'?data.factors.filter(x=>x.id!==f.id&&['Motivation','Cognitive Workload'].includes(x.name)).map(x=>x.id):[],measure:'manual',start,end:data.term.end,
  target:Math.min(10*days,data.members*Math.ceil(days/7))};
}

// Keep the portal's historic name for joins and saved goals.
function factorLabel(name){return name==='Tooling & Equipment'?'Equipment':name}
// Keep stored names stable for challenge matching and private weekly plans.
function visibleFactor(f){return f.name!=='Personal Resilience'}
const factorCaptions={
 'Physical Conditioning':['Physical','readiness'],
 Motivation:['Increasing','resolve','(motivation)'],
 Stress:['Coping with','stress'],
 Fatigue:['Resilience','to fatigue'],
 'Environment & Equipment':['Improving','environment','& equipment'],
 Environment:['Improving the','environment'],
 Equipment:['Improving','equipment'],
 'Time Pressure':['Coping with','time pressure'],
 'Cognitive Workload':['Managing','cognitive','workload']
};
function factorLines(name){return factorCaptions[factorLabel(name)]||[factorLabel(name)]}
function factorCaption(name){return factorLines(name).join(' ')}
function factorActions(name){
 switch(factorLabel(name)){
  case 'Environment & Equipment':case 'Equipment':case 'Environment':return ['innovation','safety'];
  case 'Motivation':return ['recognition'];
  default:return [];
 }
}
function factorActivity(name,c){
 const learn=c.unit==='shares'||/^learn (?:&|and) share$/i.test(c.title);
 const move=['minutes','kg','steps','km','strength','strength days','strength minutes','sessions'].includes(c.unit)||['strength','run','cycle','swim','row','steps'].includes(c.activity);
 const mindful=c.unit==='pauses'||c.activity==='pauses';
 switch(factorLabel(name)){
  case 'Environment & Equipment':case 'Equipment':case 'Environment':return false;
  case 'Motivation':return learn;
  case 'Cognitive Workload':return learn||mindful;
  case 'Physical Conditioning':return move;
  default:return move||mindful;
 }
}
// The review bundle chooses the new layout. Historical dashboards retain nine factors.
const connectedGoals=typeof reviewCatalogue!=='undefined'&&reviewCatalogue.connected===true;
const combinedWorkplace=typeof reviewCatalogue!=='undefined'&&reviewCatalogue.combinedEnvironment===true;
const spokeLabels=[
 ['Physical','Conditioning'],['Motivation'],['Stress'],['Fatigue'],
 ...(combinedWorkplace?[['Environment','& Equipment']]:[['Environment'],['Time','Pressure'],['Equipment']]),['Cognitive','Workload']
];
// Weekly counts arrive under the portal's original factor names. Show the Home factors.
function currentFactorName(name){
 if(!combinedWorkplace)return name;
 return name==='Time Pressure'?'Stress':['Tooling & Equipment','Equipment','Environment'].includes(name)?'Environment & Equipment':name;
}
function homeFactors(list){
 const shown=(list||[]).filter(visibleFactor);
 if(!combinedWorkplace)return shown;
 const merged=new Map();
 for(const f of shown){
  const name=currentFactorName(f.name),seen=merged.get(name);
  // One pause counts for both Stress and Time Pressure, so never add those together.
  // Environment and Equipment come from different entries, so they do add up.
  const actions=!seen?f.actions:name==='Stress'?Math.max(seen.actions,f.actions):seen.actions+f.actions;
  merged.set(name,{...f,name,actions});
 }
 const order=spokeLabels.map(lines=>lines.join(' ')),place=f=>(order.indexOf(f.name)+1)||order.length+1;
 return [...merged.values()].sort((a,b)=>place(a)-place(b));
}
function factorScores(goals,counts){
 return spokeLabels.map(lines=>{
  const name=lines.join(' ');
  const links=(connectedGoals?goals.map(connectedMeasure):goals).filter(c=>c.factors?.some(f=>factorLabel(f)===name)&&c.target>0).map(c=>{
   const target=c.personal>0?c.personal:c.target/10;
   const ratio=Math.max(0,Math.min(1,(Number(c.mine)||0)/target));
   return {...c,ratio,personal:target};
  }).sort((a,b)=>a.ratio-b.ratio);
  const extra=counts?.basis>0?(connectedGoals?contributionFactors.map(c=>connectedMeasure(c)):combinedWorkplace?reviewCatalogue.contributions:counts.simplified===true?[{"key": "recognition", "title": "Recognition", "factors": ["Motivation"]}, {"key": "innovation", "title": "Innovation", "factors": ["Environment", "Equipment"]}, {"key": "safety", "title": "Flight Safety", "factors": ["Environment", "Equipment"]}]:contributionFactors).filter(x=>x.factors.some(f=>factorLabel(f)===name)&&counts[x.key]>0).map(x=>({title:x.title,count:counts[x.key]})):[];
  const bonus=extra.length?extra.reduce((n,x)=>n+x.count,0)/counts.basis:0;
  const base=links.length?links.reduce((n,c)=>n+c.ratio,0)/links.length:null;
  const calibrated=counts?.personalPSF?.[name];
  if(calibrated)return {name,lines,links,extra:[],...calibrated};
  return {name,lines,links,extra,value:base===null?(counts?.simplified===true&&['Environment','Equipment','Environment & Equipment'].includes(name)&&counts.basis>0?Math.min(1,bonus):null):Math.min(1,base+bonus)};
 });
}
const spokePct=v=>v===null?'—':v===1?'100%':Math.min(99,Math.round(v*100))+'%';
const mapModes=['My PSF','My goal','My team',...(combinedWorkplace?['Team goal']:[])];
function chartSpokes(goals,counts,mode,day){
 const spokes=factorScores(goals,mode?null:counts);
 if(!mode)return spokes;
 return spokes.map(s=>{
  const active=s.links.filter(c=>(!c.start||c.start<=day)&&(!c.end||c.end>=day));
  if(mode===1){
   const candidates=active.filter(c=>Number.isFinite(c.mine)&&c.mine>=0);
   const nearest=candidates.filter(c=>c.ratio<1).at(-1)||candidates[0];
   return {...s,extra:[],links:nearest?[nearest]:[],value:nearest?.ratio??null};
  }
  const links=active.filter(c=>Number.isFinite(c.actual)&&c.actual>=0).map(c=>({...c,ratio:Math.min(1,c.actual/c.target)})).sort((a,b)=>a.ratio-b.ratio);
  return {...s,extra:[],links,value:links.length?links.reduce((n,c)=>n+c.ratio,0)/links.length:null};
 });
}

function factorCoaching(name,available,routes){
 const has=(...keys)=>available.some(c=>keys.includes(c.activity)||keys.includes(c.unit));
 if(routes.includes('innovation'))return 'Look for something that slows you down or makes a task harder. Suggest a change to your workspace or kit, or log a safety issue if you spot a hazard.';
 if(name==='Cognitive Workload'&&has('shares')){
  const skills='Learn a new skill to make a demanding task easier, or teach a teammate how to do it so you can share the workload.';
  return skills+(has('pauses')?' Between tasks, try three minutes of mindful breathing or meditation.':'');
 }
 const ideas=[];
 if(routes.includes('recognition'))ideas.push('tell a teammate how they helped');
 if(has('shares'))ideas.push('learn a skill or share a useful technique with the team');
 if(has('sleep','nights'))ideas.push('set aside time for sleep tonight');
 if(has('pauses'))ideas.push('try three minutes of mindful breathing or meditation');
 const moves=[];
 if(has('steps'))moves.push('a walk');
 if(has('run','cycle','row','swim','km'))moves.push('cardio');
 if(has('strength','kg','strength days','strength minutes'))moves.push('strength training');
 if(has('workouts','minutes','sessions'))moves.push('a workout','team sport');
 const list=items=>items.length<2?items[0]:items.slice(0,-1).join(', ')+' or '+items.at(-1);
 const burn=has('burn','energy_points','burn points','active kcal');
 if(!ideas.length&&!moves.length&&!burn)return '';
 const lead={
  'Physical Conditioning':'What would you enjoy doing today?',
  Motivation:'Set yourself a small goal you can finish today.',
  Stress:'Give yourself a break between demanding tasks.',
  Fatigue:'Match your plans to your energy today.',
  'Time Pressure':'Plan a break before your day fills up.',
  'Cognitive Workload':'Pause before switching tasks.'
 }[name]||'Pick one option that fits your day.';
 const options=list(ideas);
 const lines=[lead];
 if(name==='Stress')lines.push('When time is tight, agree what needs doing first and what can wait.');
 if(options)lines.push(options[0].toUpperCase()+options.slice(1)+'.');
 if(moves.length)lines.push((name==='Fatigue'?'If rested, try ':options?'Prefer to move? Try ':'Try ')+list(moves)+'.');
 if(burn)lines.push(moves.length?'Recorded calorie burn counts too.':'You can also log your calorie burn.');
 return lines.join(' ');
}

function drawFactorPlot(spokes,selected){
 const xy=(i,k)=>[180+73*k*Math.sin(i*Math.PI*2/spokes.length),173-73*k*Math.cos(i*Math.PI*2/spokes.length)].map(x=>+x.toFixed(2));
 const poly=k=>spokes.map((s,i)=>xy(i,k??s.value??0).join(',')).join(' ');
 const locations=spokes.map((_,i)=>{
  const angle=i*Math.PI*2/spokes.length;
  // Keep 92 × 64 labels inside the viewBox and clear of the progress dots at 100%.
  return [180+Math.max(-128,Math.min(128,146*Math.sin(angle))),166-134*Math.cos(angle)];
 });
 return `<svg viewBox="0 0 360 346" aria-label="Choose a performance factor" role="group">
 ${[1,.75,.5,.25].map(k=>`<polygon class="spoke-ring" points="${poly(k)}"/>`).join('')}
 ${spokes.map((s,i)=>{const [x,y]=xy(i,1);return `<line x1="180" y1="173" x2="${x}" y2="${y}" class="${s.value===null?'unassigned':''}"/>`}).join('')}
 <polygon class="spoke-fill" points="${poly()}"/>
 ${spokes.map((s,i)=>{
  const lines=factorLines(s.name),[x,y]=locations[i],[tx,ty]=xy(i,1),[vx,vy]=xy(i,s.value??0);
  return `<g class="spoke" data-spoke="${i}" role="button" tabindex="0" aria-pressed="${i===selected}" aria-label="${esc(factorCaption(s.name))} · ${s.value===null?'No data':spokePct(s.value)}">
   <path d="M180 173 L${tx} ${ty}" stroke="transparent" stroke-width="16"/>
   <path class="spoke-highlight" d="M180 173 L${tx} ${ty}" pointer-events="none"/>
   <circle class="spoke-tip" cx="${tx}" cy="${ty}" r="3" fill="${s.value===null?'#7d91a2':'#f5d899'}"/>
   ${s.value>0?`<line x1="180" y1="173" x2="${vx}" y2="${vy}" class="spoke-bar"/><circle cx="${vx}" cy="${vy}" r="4.3" fill="#8df3d4" stroke="#102e40" />`:''}
   <rect x="${x-46}" y="${y-25}" width="92" height="64" rx="12"/>
   <text style="font-size:11.5px" x="${x}" y="${y-6*(lines.length-1)}">${lines.map((l,n)=>`<tspan x="${x}" dy="${n?13:0}">${esc(l)}</tspan>`).join('')}
   <tspan class="spoke-rate" x="${x}" dy="16">${spokePct(s.value)}</tspan></text></g>`;
 }).join('')}</svg>`;
}

// Match by stable activity when present. Older dashboards only send title and unit.
function connectedMeasure(c){
 const activity=c.activity==='energy_points'?'burn':c.activity;
 const template=reviewCatalogue.activities.find(a=>a.activity===activity)||
  reviewCatalogue.activities.find(a=>a.title.toLowerCase()===c.title?.trim().toLowerCase());
 const factors=(c.factors||[]).map(f=>f==='Time Pressure'?'Stress':['Tooling & Equipment','Equipment','Environment'].includes(f)?'Environment & Equipment':f);
 if(!template)return {...c,factors:[...new Set(factors)]};
 return {...c,activity:c.unit==='burn points'?'energy_points':template.activity,factors:template.factors};
}

function goalSpokes(measures){
 return spokeLabels.flatMap(lines=>{
  const name=lines.join(' ');
  const links=measures.filter(c=>c.factors.includes(name)).map(c=>({...c,
   ratio:Number.isFinite(c.amount)&&c.amount>=0&&c.target>0?Math.min(1,c.amount/c.target):null}));
  if(!links.length)return [];
  const value=links.some(c=>c.ratio===null)?null:links.reduce((v,c)=>v+c.ratio,0)/links.length;
  return [{name,lines,links,value}];
 });
}

const measureSubtitles={
 steps:'Number of steps',run:'Kilometres run',cycle:'Kilometres cycled',row:'Kilometres rowed',
 strength:'Total kg lifted across all reps',pauses:'Mindful pauses completed',
 shares:'Skills learned or shared',sleep:'Nights meeting the sleep target',
 burn:'Active calories burned',energy_points:'Total calories burned, including rest',
 workouts:'Minutes of exercise, including team sports',
 recognition:'Recognition given',innovation:'Improvements suggested'
};

// One server-authorised window for member Home, Log and the signed-in leader panel.
function goalMeasure(metric,part){
 if(metric==='own')return {title:'My own measure',subtitle:'',factors:part?.factor?[part.factor]:[]};
 if(metric==='reviews')return goalMeasure('shares');
 const match=reviewCatalogue.activities.find(a=>a.activity===(metric==='energy_points'?'burn':metric));
 if(match)return {...match,subtitle:measureSubtitles[metric]};
 const [title,subtitle,factor]=({
  plans:['Plan ahead','Planning sessions','Stress'],
  improvements:['Better workspace','Workspace improvements','Environment & Equipment'],
  checks:['Ready to work','Equipment checks','Environment & Equipment']
 })[metric]||[metric,'',null];
 return {title,subtitle,factors:factor?[factor]:[]};
}

function submissionUI(body,model,run,home,message){
 const {items,options,staff,admin,eligible,start,end}=model;
 const team=staff||home?.team===true,budget=team?100:10;
 const rows=items.filter(x=>!home||x.personal!==team);
 if(admin&&staff&&!home){
  const rank=x=>x.state==='pending'?(x.canReview?0:1):2;
  rows.sort((a,b)=>rank(a)-rank(b));
 }
 const item=rows.find(x=>x.personal!==team&&x.state!=='returned');
 const memory=[model.plan,linkedMember?.id||'staff',team?body.closest('[data-extra]')?.dataset.squad||'team':'me'].join(':');
 const editable=(!team||staff)&&!item&&eligible<=end;
 const date=s=>new Date(s+'T12:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
 const range=date(start)+' – '+date(end);
 const unit=m=>m==='reviews'?'activities':options.find(o=>o.metric===m)?.unit||'';
 const title=m=>esc(goalMeasure(m).title);
 if(home)home.box.querySelector('header small').textContent=range;
 function chart(name,parts){
  if(!home)return;
  const {box}=home,plot=box.querySelector('.factor-plot');
  const spokes=goalSpokes(parts.map(m=>({...goalMeasure(m.metric,m),target:1,amount:m.progress})));
  if(!spokes.length)return;
  box.querySelector('header b').textContent=spokes.filter(s=>s.value===1).length+'/'+spokes.length;
  box.querySelector('.spoke-key').textContent=name;
  plot.innerHTML=spokes.length>2?drawFactorPlot(spokes,0):spokes.map((s,i)=>`<button type="button" class="goal-meter" data-spoke="${i}">${esc(factorCaption(s.name))} · ${spokePct(s.value)}</button>`).join('');
  function select(i){
   const s=spokes[i];
   for(const b of plot.querySelectorAll('[data-spoke]'))b.setAttribute('aria-pressed',String(+b.dataset.spoke===i));
   body.querySelector('[data-selected-factor]').textContent=factorCaption(s.name)+' · '+s.links.map(c=>c.title).join(' · ');
  }
  for(const b of plot.querySelectorAll('[data-spoke]')){
   b.onclick=()=>select(+b.dataset.spoke);
   b.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();b.onclick()}};
  }
  select(0);
 }
 const partLine=(m,x)=>`<div>${m.metric==='own'?esc(guideAmount('own',m.unit||'',m.target)):title(m.metric)+' · '+fmt(m.weekly??m.target)+' '+esc(unit(m.metric))} / week
 ${m.progress==null?'':' · '+spokePct(m.progress)}${typeof updateTag==='function'?'<small>'+updateTag(m.metric)+'</small>':''}
 ${x.state==='pending'&&admin?'<small>Suggested '+fmt(m.suggested)+' · '+Math.round(m.target/m.suggested*100)+'%</small>':''}
 ${burnHelp(unit(m.metric),m.target,x.personal&&!staff)}${headspaceLinks(m)}</div>`;
 body.innerHTML=`${home?'':'<small>'+range+'</small>'}<div data-selected-factor></div>
 ${!home&&admin&&staff&&model.queueLabel?'<b>'+esc(model.queueLabel)+'</b>':''}
 <p role="status" data-extra-message>${esc(message)}</p>
 ${rows.map(x=>`<section class="extra-item"><b>${esc(x.title)}</b><small>${x.personal?esc(x.name||'Personal'):'Team'} · ${esc(x.state)}</small>
 ${x.measures.map(m=>partLine(m,x)).join('')}
 ${x.weeks?weekTable(x.weeks,options,today(),x.measures[0]?.unit):''}
 ${staff?'':ownLogger(x)}
 ${!staff&&x.personal&&x.state==='approved'&&x.measures.some(m=>updateMode(m.metric)!=='auto')?reminderLine():''}
 <small>Up to ${x.personal?10:100} points for a full week${x.measures.length>1?' · Shared equally':''}</small>
 ${x===item&&message?guideNext(memory,team):''}
 ${x.state==='approved'?'<small>Starts '+date(x.starts)+(x.points==null?'':' · '+fmt(x.week)+' pts this week · '+fmt(x.points)+' total')+'</small>':''}
 ${admin&&x.state==='pending'?(x.canReview?`<div class="daily-tabs"><button type="button" class="btn primary" data-review="approve" data-id="${esc(x.id)}">Approve</button><button type="button" class="btn ghost" data-review="return" data-id="${esc(x.id)}">Return</button></div>`:'<small>Independent admin required</small>'):''}</section>`).join('')}
 ${!rows.length&&team&&!staff?'<p>No team challenge yet. Your team leader creates it.</p>':''}
 ${editable?'<div data-guide></div>':!item&&(!team||staff)?'<p>Too late to start a new challenge this term.</p>':''}
 <button type="button" class="btn ghost" data-extra-refresh>Refresh</button>`;
 body.querySelector('[data-extra-refresh]').onclick=()=>run('list');
 for(const b of body.querySelectorAll('[data-review]'))b.onclick=()=>run(b.dataset.review,{id:b.dataset.id});
 if(!staff){bindOwnLogger(body,rows,run);bindUpdates(body)}
 if(item)chart(item.title,item.measures);
 body.querySelector('[data-copy-kickoff]')?.addEventListener('click',async e=>{
  const note=body.querySelector('[data-copied]');
  try{await navigator.clipboard.writeText(e.target.parentElement.querySelector('p').textContent.replace(/[“”]/g,''));note.textContent='Copied'}catch{note.textContent='Press and hold the message to copy it'}
 });
 body.querySelector('.guide-next [data-view]')?.addEventListener('click',()=>{state.view='review';render();window.scrollTo(0,0)});
 if(editable)challengeGuide(body.querySelector('[data-guide]'),model,team,memory,payload=>run('propose',payload));
}

// Count UK calendar days, not elapsed local hours across clock changes.
function goalDays(a,b){return 1+(Date.parse(b)-Date.parse(a))/86400000}
function leaderFactors(data,live){
 const factors=(data.factors||[]).filter(visibleFactor).map(f=>{
  const linked=live.filter(g=>g.psf===f.id||g.extras?.includes(f.id));
  if(!linked.length)return null;
  const ratio=linked.reduce((sum,g)=>sum+Math.min(1,Math.max(0,g.actual/g.target)),0)/linked.length;
  const next=linked.filter(g=>g.actual<g.target).sort((a,b)=>a.actual/a.target-b.actual/b.target)[0];
  return {id:f.id,count:linked.length,name:f.name,ratio,next};
 }).filter(Boolean).sort((a,b)=>a.ratio-b.ratio);
 if(!factors.length)return '';
 // Rank by progress against the elapsed part of each challenge. Keep future and uncovered factors out.
 const pace=f=>live.filter(g=>g.psf===f.id||g.extras?.includes(f.id))
  .reduce((n,g)=>n+(goalDays(g.start,data.day)-1)/goalDays(g.start,g.end),0)/f.count;
 for(const f of factors)f.gap=pace(f)-f.ratio;
 const focus=factors.slice().sort((a,b)=>b.gap-a.gap||a.ratio-b.ratio).find(f=>f.next)||factors[0];
 const behind=factors.filter(f=>f.gap>1e-6);
 const links=g=>factors.filter(f=>f.ratio<1&&(g.psf===f.id||g.extras?.includes(f.id)));
 const pick=live.filter(g=>g.actual<g.target&&(g.psf===focus.id||g.extras?.includes(focus.id)))
  .sort((a,b)=>links(b).filter(f=>behind.includes(f)).length-links(a).filter(f=>behind.includes(f)).length||
   links(b).length-links(a).length||a.actual/a.target-b.actual/b.target)[0];
 const row=f=>`<div class="lead-line"><b>${esc(factorCaption(f.name))}</b><span>${f.ratio===1?100:Math.min(99,Math.round(f.ratio*100))}%${f.gap>1e-6?' · Behind':''}</span></div>`;
 const other=pick?links(pick).filter(f=>f!==focus).map(f=>esc(factorCaption(f.name))):[];
 const next=pick?Math.min(100,(Math.floor(pick.actual*4/pick.target)+1)*25):0;
 const scale=pick?.unit==='km'?100:1;
 const need=pick?Math.ceil((pick.target*next/100-pick.actual)*scale-1e-8)/scale:0;
 return `<section class="my-box factor-pulse"><div class="my-tag">Team factors · ${behind.length} behind pace</div>
 ${row(focus)}${pick?`<a class="pulse-link" href="#lead-goal-${data.goals.indexOf(pick)}">Focus · ${esc(pick.title)}</a>${headspaceLinks(pick)}
 <b>${fmt(need)} ${esc(pick.unit)} to ${next}%</b>
 ${other.length?'<small>Also helps '+other.join(' · ')+'</small>':''}`:'All linked targets met'}
 ${factors.length>1?'<details><summary>All linked factors · '+factors.length+'</summary>'+factors.map(row).join('')+'</details>':''}</section>`;
}
function leadPace(data){
 const live=data.goals.filter(g=>g.active&&g.start<=data.day&&g.end>=data.day&&g.target>0);
 const rows=live.map(g=>{
  const left=goalDays(data.day,g.end),duration=goalDays(g.start,g.end);
  const gap=(duration-left)/duration-g.actual/g.target;
  const need=Math.max(0,(g.target-g.actual)/left);
  return {g,left,gap,need};
 });
 const behind=rows.filter(r=>r.gap>0.000001).sort((a,b)=>a.left-b.left||b.gap-a.gap);
 const week=data.weeks[0],previous=data.weeks.slice(1);
 const baseline=previous.length?Math.round(previous.reduce((sum,w)=>sum+Number(w.contributors),0)/previous.length):null;
 const prompt=behind.length?'Invite the team to join '+behind[0].g.title:!week.recognition?'Recognise a teammate’s contribution':rows.some(r=>r.need)?'Celebrate the next milestone':rows.length?'Celebrate your team’s finish':'Plan the next challenge';
 return `<section class="my-box lead-pulse"><div class="my-tag">Team pulse · This week</div>
 <h2>${data.members?Math.round(100*week.contributors/data.members)+'% participating':'No active members'}</h2>
 <progress max="${Math.max(1,data.members)}" value="${week.contributors}"></progress>
 <small>${week.contributors} active so far${baseline!==null?' · '+baseline+' weekly average over '+previous.length+' prior weeks':''}</small>
 ${engagementTrend(data)}
 <h3>${esc(prompt)}</h3>
 <div class="lead-line"><b>${behind.length} behind pace</b><span>${rows.filter(r=>!r.need).length} of ${live.length} complete</span></div>
 ${behind.map(({g,left,need})=>`<a class="pulse-link" href="#lead-goal-${data.goals.indexOf(g)}"><b>${esc(g.title)}</b><span>${Math.ceil(need*(['run','cycle','row','swim'].includes(g.measure)?100:1))/(['run','cycle','row','swim'].includes(g.measure)?100:1)} ${esc(g.unit)}/day · ${left}d left</span></a>${headspaceLinks(g)}`).join('')}</section>${leaderFactors(data,live)}`;
}
function leadEstimate(data,c){
 const days=goalDays(c.start,c.end),binary=['food','sleep'].includes(c.measure);
 if(!(days>0&&data.members>0)||c.measure==='manual'||(binary&&!(+c.min>0)))return null;
 const rates=[...(data.history||[]),...data.goals].filter(g=>g.active&&(!c.id||g.id!==c.id)&&g.measure===c.measure&&g.actual>0&&g.start<data.day&&
  (!binary||(+g.min===+c.min&&(+g.max||0)===(+c.max||0)))).map(g=>{
   const elapsed=goalDays(g.start,g.end<data.day?g.end:data.day);
   return elapsed>=3?g.actual/(elapsed*(g.members||data.members)):0;
  }).filter(v=>v>0).sort((a,b)=>a-b);
 if(!rates.length)return null;
 const mid=rates.length>>1,rate=(rates[mid]+rates[(rates.length-1)>>1])/2;
 const capacity=days*data.members,raw=rate*capacity;
 const step=raw>=10000?1000:raw>=1000?100:raw>=100?10:raw<10&&['run','cycle','row','swim'].includes(c.measure)?.1:1;
 const value=Math.min(binary?capacity:1e9,Math.max(step,Number((Math.round(raw/step)*step).toFixed(2))));
 return {value,days,samples:rates.length};
}

// Compare completed weeks only. Never project a partial week as a decline.
function engagementTrend(data){
 const full=data.weeks.slice(1).filter(w=>w.week&&(!data.term?.start||w.week>=data.term.start));
 if(full.length<2)return '<small>Trend starts after two full weeks.</small>';
 const [last,prior]=full,diff=last.contributors-prior.contributors;
 const label=diff===0?'Steady participation':Math.abs(diff)+(diff>0?' more':' fewer')+' active last week';
 const idea=diff<0?'Ask which shifts need another way to join in.':!last.recognition?'Thank someone who helped the team.':diff>0?'Ask what helped more people take part.':'Invite a teammate to share a skill.';
 return '<div class="my-row"><span>'+label+'<small>Last two full weeks · current roster</small></span><b>'+Number(prior.contributors)+' → '+Number(last.contributors)+'</b></div><p>'+idea+'</p>';
}

// Session-only. Re-read saved values from the server. Never queue a staff change.
function mountTargets(host,initial,request,signOut){
 let model,team=initial,closed=false,busy=false,personal=false;
 host.dispose=()=>{closed=true;model=null};
 const date=d=>new Date(d+'T12:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
 const btn=(k,text,primary=false)=>`<button type="button" class="btn ${primary?'primary':'ghost'}" data-plan="${k}">${text}</button>`;
 const unit=g=>g.metric==='reviews'?'activities':g.metric==='energy_points'?'Burn points':g.unit;
 const weekly=(base,n,step)=>Math.max(1,Math.round(base*n/(30*step)))*step;
 const back=()=>{list();host.scrollIntoView({block:'start'})};
 const action=(name,fn)=>{const b=host.querySelector('[data-plan="'+name+'"]');if(b)b.onclick=fn};
 function list(message=''){
  const teamRow=model.teams.find(t=>t.id===team);
  host.innerHTML=`<div class="my-box"><div class="my-tag">${date(model.start)} – ${date(model.end)} 2027 · ${model.edit?'Scheduled':'View only'}</div>
  ${model.teams.length>1?`<select aria-label="Planner team" id="plan-team">${model.teams.map(t=>`<option value="${esc(t.id)}" ${team===t.id?'selected':''}>${esc(t.name)}</option>`).join('')}</select>`:`<h2>${esc(teamRow.name)}</h2>`}
  <div class="notice-head"><b>${teamRow.members} members</b>${btn('reload','Refresh')}</div>
  <div class="my-range">${['Team','Personal'].map((v,i)=>`<button aria-pressed="${!!i===personal}" data-plan="scope${i}">${v}</button>`).join('')}</div>
  <div role="status">${esc(message)}</div>
  ${model.edit&&!personal?'<small>Tap a challenge to edit all eight teams.</small>':''}
  <div class="tp-grid"><b>Challenge</b><b>Week</b><b>Term</b></div>
  ${model.goals.map((g,i)=>`<details><summary class="tp-grid"><span><i aria-hidden="true">›</i> ${esc(g.title)}<small>${esc(unit(g))}</small></span><b>${fmt(personal?g.personal:g.weekly)}</b><b>${fmt(personal?g.personal*12:g.term)}</b></summary>${headspaceLinks(g)}
  <p>${(g.factors||[]).map(esc).join(' · ')}</p>
  ${g.metric==='energy_points'?'<small>1 point = 240 kcal for women or 300 kcal for men.</small>':''}
  ${!personal&&model.edit?(g.locked?'<small>Linked team proposal · Locked</small>':btn('edit'+i,'Edit shared target')):''}
  </details>`).join('')}
  <small>Week of ${date(model.week)} · Term assumes the current roster.</small></div>`;
  for(const detail of host.querySelectorAll('details'))detail.ontoggle=()=>{
   if(!detail.open||!detail.isConnected)return;
   const bottom=detail.getBoundingClientRect().bottom;
   if(bottom>window.innerHeight-95)detail.scrollIntoView({block:'center'});
  };
  const selector=host.querySelector('#plan-team');
  if(selector)selector.onchange=()=>{team=selector.value;void load()};
  action('reload',()=>load());action('scope0',()=>{personal=false;list()});action('scope1',()=>{personal=true;list()});
  model.goals.forEach((g,i)=>action('edit'+i,()=>edit(g,g.base)));
 }
 function edit(g,value){
  if(!model.edit||g.locked)return;
  const limit=Math.min(g.daily?210:1e9,Math.floor(1e9*30/(12*Math.max(...model.teams.map(t=>t.members))*g.step))*g.step);
  host.innerHTML=`<form class="my-box"><h2>${esc(g.title)}</h2>${headspaceLinks(g)}
  <label>Weekly ${esc(unit(g))} per 30 members<input required id="plan-base" type="number" inputmode="decimal" min="${g.step}" max="${limit}" step="${g.step}" value="${value}"></label>
  <small>All eight teams · Personal goals unchanged</small>
  <button type="submit" class="btn primary">Review targets</button>${btn('cancel','Cancel')}</form>`;
  const input=host.querySelector('input');
  input.oninput=()=>input.setCustomValidity('');
  host.querySelector('form').onsubmit=e=>{
   e.preventDefault();const next=input.valueAsNumber;
   if(next===g.base){input.setCustomValidity('Enter a different target.');input.reportValidity();return}
   review(g,next);
  };
  action('cancel',back);host.scrollIntoView({block:'start'});
 }
 function review(g,next){
  host.innerHTML=`<section class="my-box"><h2>${esc(g.title)}</h2>${headspaceLinks(g)}<p>${fmt(g.base)} → ${fmt(next)} ${esc(unit(g))} per 30 members each week</p>
  <div class="tp-grid"><b>Team</b><b>Week</b><b>Term</b></div>
  ${model.teams.map(t=>{
   const before=weekly(g.base,t.members,g.step),after=weekly(next,t.members,g.step);
   return `<div class="tp-grid"><span>${esc(t.name)}<small>${t.members} members</small></span>${[1,12].map(n=>`<b><small>${fmt(before*n)}</small>${fmt(after*n)}</b>`).join('')}</div>`
  }).join('')}
  ${btn('save','Save for all 8 teams',true)}${btn('revise','Edit')}${btn('cancel','Cancel')}</section>`;
  action('save',()=>load({base:next,metric:g.metric,revision:model.revision},g.title));
  action('revise',()=>edit(g,next));action('cancel',back);host.scrollIntoView({block:'start'});
 }
 async function load(change,title){
  if(closed||busy)return;
  busy=true;host.setAttribute('aria-busy','true');host.textContent=change?'Saving…':'Loading targets…';
  try{
   const result=await request(change?'save':'list',team,change||{});
   if(closed)return;
   if(result?.team!==team||![10,11,12].includes(result.goals?.length))throw Error('Plan needs review');
   model=result;
   list(change?title+' saved for all 8 teams':'');
   if(change)host.scrollIntoView({block:'start'});
  }catch(e){
   if(closed)return;
   if(e.message==='denied')return signOut();
   const known=['Refresh targets','Plan unavailable','Plan needs review','Empty team','Invalid target','Team proposal linked','Editing closed','Target unchanged'];
   const text=known.includes(e.message)?e.message:change?'Save unconfirmed. Refresh before retrying.':'Unable to load targets.';
   host.innerHTML=`<section class="my-box"><p role="alert">${esc(text)}</p>${btn('reload','Refresh')}</section>`;
   action('reload',()=>load());
  }finally{busy=false;host.removeAttribute('aria-busy')}
 }
 void load();
}

// Mobile version of the portal term manager. No draft or archive is persisted.
const mountMobileTerms=(()=>{
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const fmt=n=>Number(n).toLocaleString('en-GB',{maximumFractionDigits:3});
const date=d=>new Date(d+'T12:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const range=(a,b)=>date(a)+' – '+date(b);
const nextDay=d=>new Date(Date.parse(d)+86400000).toISOString().slice(0,10);
const rule=c=>fmt(c.target)+' '+esc(c.unit)+' · '+(c.mobile_metric?esc(c.mobile_metric)+(c.mobile_min?' ('+c.mobile_min+(c.mobile_max?'–'+c.mobile_max:'+')+(c.mobile_metric==='sleep'?' min':' kcal')+')':''):esc(({recognition:'Recognition',innovation:'Innovation',safety:'Flight Safety'})[c.source_type]||'Manual'));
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
      <details><summary><strong>${esc(rows[0].title)}</strong> <span class="tm-meta" data-count></span></summary>${headspaceLinks(rows[0])}
      ${rows.map(c=>`<label class="tm-item"><input type="checkbox" name="copy" value="${esc(c.id)}"><span>${esc(c.team)} · ${esc(c.title)}<br><span class="tm-meta">${rule(c)}</span></span></label>`).join('')}</details>
    </div>`).join('');
}
function summary(items){
  return grouped(items).map(rows=>`<details class="tm-group-summary"><summary>${esc(rows[0].title)} · ${rows.length} team copies</summary>${headspaceLinks(rows[0])}
    ${rows.map(c=>`<div class="tm-meta">${esc(c.team)} · ${esc(c.title)} · ${rule(c)}</div>`).join('')}</details>`).join('')||'<p>No challenges selected. Add new ones after activation.</p>';
}
function editor(s){
  return `<form class="card" data-editor>
    <h3>Plan the next term</h3>
    <p>All teams · London dates, inclusive.</p>
    <div class="field"><label for="tm-name">Term name</label><input id="tm-name" name="name" required maxlength="100" placeholder="e.g. Spring 2027"></div>
    <div class="tm-dates">
      <div class="field"><label for="tm-start">First day</label><input type="date" id="tm-start" name="start" min="${nextDay(s.current.end_date)}" required></div>
      <div class="field"><label for="tm-end">Last day</label><input type="date" id="tm-end" name="end" min="${s.today}" required></div>
    </div>
    <h4>Carry challenges forward</h4>
    <p>Tick a group or expand to pick teams. Copies keep targets and rules for the full term.</p>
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
async function mountTerms(host,rpc,refresh){
  const find=selector=>host.querySelector(selector);
  let busy=false;
  const focus=el=>el?.scrollIntoView({block:'start'});
  async function perform(action='list',payload={}){
    if(busy)return;
    busy=true;
    host.setAttribute('aria-busy','true');
    const error=find('.tm-error');
    if(error)error.textContent='';
    try{
      const result=await rpc(action,payload);
      if(!host.isConnected)return;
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
          <p>Standings archived. You can add new challenges now.</p>
          <button class="btn primary" data-refresh>Manage challenges</button></div>`;
        find('[data-refresh]').onclick=refresh;
        focus(find('[data-refresh]'));
      }else {draw(result);if(action!=='list'||result.plan)window.scrollTo(0,0)}
    }catch(e){
      if(!host.isConnected)return;
      const correctable=action==='plan'&&/^(Use a unique|Check dates)/.test(e.message);
      if(correctable){
        find('[data-agree]').checked=false;
        find('[data-confirm]').disabled=true;
      }
      if(!error||(!correctable&&['cancel','activate','plan'].includes(action)))host.innerHTML='<div class="card"><p class="tm-error" role="alert"></p><button class="btn ghost" data-retry>Reload terms</button></div>';
      if(find('[data-retry]'))find('[data-retry]').onclick=()=>perform();
      const message=find('.tm-error');
      message.textContent=/^(Use a unique|Check dates|The term or|A term is|The date changed|The plan has|No matching term|Dates or challenges|Review the plan|Check current standings|Only current challenges|Archive unavailable)/.test(e.message)?e.message:e.message==='denied'?'Workspace administrator access required.':'Could not confirm. Reload to check the term.';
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
        </div></aside></div>`;
    host.querySelectorAll('[data-history]').forEach(b=>b.onclick=()=>perform('archive',{id:b.dataset.history}));
    if(s.plan){
      function confirmPlan(action){
        if(busy)return;
        host.innerHTML='<section class="card"><h3>'+esc(s.plan.label)+'</h3><p>'+(action==='cancel'?'Remove the scheduled term? Current scores stay unchanged.':'Archive current standings and start this term for all teams? This cannot be undone.')+'</p><button class="btn ghost" data-back>Back</button><button class="btn primary" data-confirm>'+(action==='cancel'?'Confirm cancellation':'Archive and start term')+'</button></section>';
        find('[data-back]').onclick=()=>{if(!busy)draw(s)};
        find('[data-confirm]').onclick=()=>perform(action,{id:s.plan.id});
        window.scrollTo(0,0);
      }
      find('[data-cancel]').onclick=()=>{confirmPlan('cancel')};
      if(find('[data-activate]'))find('[data-activate]').onclick=()=>{confirmPlan('activate')};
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
        <p class="tm-note">${now?'Confirmation immediately archives':'On the first day, KUDOS will archive'} <strong>${esc(c.name)}</strong> and retire all its challenges. This cannot be undone after activation.</p>
        <p>All teams · Old progress stays in history. Dated recognition, safety and innovation entries in the new term count automatically.</p>
        <h4>${selected.length} team copies · ${new Set(items.map(c=>c.team_id)).size} teams</h4>
        ${summary(items)}
        <label class="tm-item"><input type="checkbox" data-agree>I’ve checked the dates and challenges for all teams.</label>
        <div class="tm-actions"><button class="btn ghost" data-edit>Back to edit</button>
        <button class="btn primary" data-confirm disabled>${now?'Archive and start term':'Schedule term'}</button></div>`;
      focus(review.querySelector('h3'));
      find('[data-edit]').onclick=()=>{if(!busy){review.hidden=true;form.hidden=false;find('.tm-error').textContent='';focus(form.querySelector('h3'))}};
      find('[data-agree]').onchange=e=>find('[data-confirm]').disabled=!e.target.checked;
      find('[data-confirm]').onclick=()=>find('[data-agree]').checked&&perform('plan',{name,start,end,selected,reviewed_on:s.today,revision:s.revision,previous:c.id});
    };
  }
  await perform();
}

return mountTerms;
})();

function challengeLibrary(host,teams,data,request,edit,label,date){
 const btn=(k,t)=>`<button type="button" class="btn ghost" data-tpl="${k}">${esc(t)}</button>`;
 const term=data.term,open=term&&term.end>=data.day;
 const units={steps:'steps',burn:'kcal',sleep:'nights',food:'days',run:'km',cycle:'km',row:'km',swim:'km'};
 const summary=c=>`<h3>${esc(c.title)}</h3><p>${esc(c.description)}</p><b>${esc(label(c.measure))} · ${esc(fmt(c.target))} ${esc(c.unit||units[c.measure]||'entries')}</b>
 <p>${[c.psf,...(c.extras||[])].map(id=>esc(data.factors.find(x=>x.id===id)?.name||'Factor unavailable')).join(' · ')}${c.min?' · '+Number(c.min)+(c.max?'–'+Number(c.max):'+')+(c.measure==='sleep'?' min':' kcal'):''}</p>`;
 let items=[],selected,values;
 const show=html=>{host.innerHTML=html;window.scrollTo(0,0)};
 function list(message=''){
  show(`<p role="status">${esc(message)}</p>${btn('new','＋ New template')}${open?'':'<p>Assignment opens with the next term.</p>'}
  ${items.map((c,i)=>`<article class="my-box">${summary(c)}${open?btn('pick-'+i,'Choose teams'):''}${btn('copy-'+i,'Duplicate')}${btn('delete-'+i,'Remove')}</article>`).join('')||'<p>No saved templates.</p>'}`);
 }
 async function run(op='list',payload={}){
  if(!host.isConnected||host.hasAttribute('aria-busy'))return;
  host.setAttribute('aria-busy','true');show('Checking…');
  try{
   const result=await request(op,payload);
   if(!host.isConnected)return;
   if(op==='list'){items=result;list()}
   else if(op==='assign')list('Assigned to '+result+(result===1?' team.':' teams.'));
   else{items=items.filter(c=>c.id!==payload.id);list('Template removed.')}
  }catch(e){
   if(!host.isConnected)return;
   const message=e.message==='Title in use'?'A team already has this title. Nothing assigned.':'Could not confirm. Refresh Team leader.';
   show('<p role="alert">'+message+'</p>'+btn('reload','Reload templates'));
  }finally{host.removeAttribute('aria-busy')}
 }
 function choose(){
  const first=term.start>data.day?term.start:data.day;
  show(`<form class="my-box">${summary(selected)}
  <label>Starts<input name="start" type="date" required min="${first}" max="${term.end}" value="${values.start||first}"></label>
  <label>Ends<input name="end" type="date" required min="${first}" max="${term.end}" value="${values.end||term.end}"></label>
  ${btn('all','Select all / clear')}
  ${teams.map((t,i)=>`<label style="display:flex;align-items:center;gap:10px;min-height:44px"><input type="checkbox" style="width:22px;height:22px" name="team" value="${i}" ${values.teams.includes(t.id)?'checked':''}>${esc(t.name)}</label>`).join('')}
  <p role="alert"></p><button class="btn primary">Review</button>${btn('cancel','Cancel')}</form>`);
  host.querySelector('form').onsubmit=e=>{
   e.preventDefault();
   const f=new FormData(e.target),chosen=f.getAll('team').map(i=>teams[i]);
   if(!chosen.length||f.get('start')>f.get('end')){host.querySelector('[role=alert]').textContent='Check dates and choose a team.';return}
   values={id:selected.id,term:term.id,start:f.get('start'),end:f.get('end'),teams:chosen.map(t=>t.id)};
   show(`<article class="my-box">${summary(selected)}<p>${date(values.start)} – ${date(values.end)}</p><ul>${chosen.map(t=>'<li>'+esc(t.name)+'</li>').join('')}</ul>
    ${chosen.length>1?'<p>Shared challenges are view only in the app.</p>':''}${btn('assign','Assign to '+chosen.length+(chosen.length===1?' team':' teams'))}${btn('change','Back')}</article>`);
  };
 }
 host.onclick=e=>{
  const key=e.target.closest('[data-tpl]')?.dataset.tpl;
  if(!key||host.hasAttribute('aria-busy'))return;
  const [op,i]=key.split('-');
  if(i!==undefined){selected=items[i];values={teams:[]}}
  if(op==='new')edit({measure:'steps'});
  if(op==='copy')edit({...selected,title:''});
  if(op==='cancel')list();
  if(op==='reload')run();
  if(op==='pick'||op==='change')choose();
  if(op==='all'){const boxes=[...host.querySelectorAll('[name=team]')],all=boxes.every(b=>b.checked);boxes.forEach(b=>b.checked=!all)}
  if(op==='assign')run('assign',values);
  if(op==='delete')show('<article class="my-box">'+summary(selected)+'<p>Assigned challenges stay in place.</p>'+btn('remove','Remove template')+btn('cancel','Cancel')+'</article>');
  if(op==='remove')run('remove',{id:selected.id});
 };
 run();
}

// Only an intentional open contacts the server. No health readings or stored staff session.
function extraPanel(staff=false){
 return '<details class="my-box extra-plan" data-extra="'+(staff?'team':'personal')+'"><summary>'+(staff?'Team challenge':'My challenge')+'</summary><div data-extra-body></div></details>';
}
function bindExtra(staffApi=null,squad=null,home=null){
 const host=home?.host||document.querySelector(staffApi?'[data-extra="team"]':'[data-extra="personal"]');
 if(!host)return;
 if(squad)host.dataset.squad=squad;
 const body=host.querySelector('[data-extra-body]'),owner=null;
 const names={steps:'Steps',run:'Running',cycle:'Cycling',row:'Rowing',sleep:'Recovery nights',energy_points:'Burn Together',pauses:'Reset pauses',reviews:'Learn & Share',checks:'Equipment checks',plans:'Planning sessions',improvements:'Workspace improvements'};
 const label=k=>esc(names[k]||k);
 let model=null,busy=false;
 function draw(op){
  if(!model){body.innerHTML='<p>No upcoming challenge window.</p>';return}
  if(staffApi&&model.admin){
   const pending=model.items.filter(x=>x.state==='pending');
   const review=pending.filter(x=>x.canReview).length;
   host.querySelector('summary').textContent=pending.length?'Team challenge & approvals · '+pending.length+' pending':'Team challenge';
   if(model.version===2)model.queueLabel=review+' for you · '+(pending.length-review)+' need another admin';
  }
  if(model.version===2&&typeof submissionUI==='function'){
   const note=({save:'Draft saved',propose:model.auto?'Challenge created. It starts on '+guideDate(model.eligible,true)+'.':'Sent for approval',log:'Saved',approve:'Goal approved',return:'Returned for revision'})[op]||'';
   submissionUI(body,model,run,home,note);
   if(note)body.querySelector('[data-extra-message]').scrollIntoView({block:'center'});
   return;
  }
  if(home){body.textContent='Goal service update required.';return}
  const {items,options,staff,start,end,eligible,admin}=model;
  const budget=staff?100:10;
  const available=eligible<=end&&!items.some(x=>x.personal!==staff&&x.state!=='returned');
  const date=s=>new Date(s+'T12:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
  body.innerHTML=`<small>${date(start)} – ${date(end)}</small>
  ${items.map((x,i)=>`<div class="extra-item"><b>${esc(x.title)}</b>
    <small>${x.personal?esc(x.name||'Personal'):'Team'} · ${esc(x.state)} · ${label(x.metric)}</small>
    <div>${fmt(x.target)}${x.metric==='energy_points'?' pts':''} / week · ${x.personal?10:100} pts</div>
    ${x.metric==='energy_points'?burnHelp('burn points',x.target,x.personal&&!staff):''}
    ${x.state==='approved'?`<small>Starts ${date(x.starts)}${x.points==null?'':' · '+fmt(x.week)+' pts this week · '+fmt(x.points)+' total'}</small>`:''}
    ${admin&&x.state==='pending'?`<small>Suggested ${fmt(x.suggested)} · ${Math.round(x.target/x.suggested*100)}%</small>
      ${x.canReview?`<div class="daily-tabs"><button type="button" class="btn primary" data-approve="${i}">Approve</button><button type="button" class="btn ghost" data-return="${i}">Return</button></div>`:'<small>Independent linked admin needed</small>'}`:''}</div>`).join('')}
  ${available?`<form class="extra-form">
    <label>${staff?'Team':'Personal'} challenge<input name="title" required minlength="3" maxlength="60" placeholder="Short title · No sensitive details"></label>
    <label>Metric<select name="metric">${options.map(o=>`<option value="${esc(o.metric)}">${label(o.metric)} · ${esc(o.metric==='energy_points'?'pts':o.unit)}</option>`).join('')}</select></label>
    <label>Weekly target<input type="number" name="target" required inputmode="decimal"></label><small data-kcal></small>
    <small data-range-hint></small><div role="status" data-calibration></div>
    <small>One slot per term. Uses existing logs from ${date(eligible)}. ${staff?'One team bonus.':'Admins see your name, title, metric and target.'}</small>
    <button class="btn primary">Submit for approval</button>
  </form>`:''}<p role="status" data-extra-message></p><button class="btn ghost" type="button" data-extra-refresh>Refresh</button>`;
  const form=body.querySelector('form');
  if(form){
   const {target,metric}=form.elements;
   const option=()=>options.find(o=>o.metric===metric.value);
   const check=()=>{
    const o=option(),v=target.valueAsNumber,ok=target.validity.valid&&v>=o.minimum&&v<=o.maximum;
    const kcal=form.querySelector('[data-kcal]');
    kcal.hidden=o.metric!=='energy_points';
    kcal.textContent=kcal.hidden?'':burnHintText(v,!staff);
    form.querySelector('button').disabled=!ok;
    form.querySelector('[data-calibration]').textContent=ok?'Halfway '+budget/2+' pts · Full target '+budget+' pts':'Choose a target within range';
   };
   metric.onchange=()=>{
    const o=option();target.min=o.minimum;target.max=o.maximum;target.step=o.increment;target.value=o.suggested;
    form.querySelector('[data-range-hint]').textContent='Suggested '+fmt(o.suggested)+' · Range '+fmt(o.minimum)+'–'+fmt(o.maximum)+' '+(o.metric==='energy_points'?'pts':o.unit);
    check();
   };
   target.oninput=check;metric.onchange();
   form.onsubmit=e=>{e.preventDefault();const f=Object.fromEntries(new FormData(form));if(form.reportValidity())void run('propose',f)};
  }
  for(const b of body.querySelectorAll('[data-approve],[data-return]')){
   const op=b.hasAttribute('data-approve')?'approve':'return';
   b.onclick=()=>run(op,{id:items[+b.dataset[op]].id});
  }
  body.querySelector('[data-extra-refresh]').onclick=()=>run('list');
 }
 async function run(op,payload={}){
  if(busy||!host.isConnected)return;
  busy=true;body.setAttribute('inert','');
  if(model)payload.plan=model.plan;
  if(typeof submissionUI==='function')payload.version=2;
  try{
   if(!staffApi)throw Error('denied');
   model=await staffApi.extras({secret:null,op,squad,payload});
   if(host.isConnected&&owner===null)draw(op);
  }catch{
   let message=body.querySelector('[data-extra-message]');
   if(!message){body.innerHTML='<p role="alert"></p>';message=body.firstChild}
   message.textContent='Could not confirm. Refresh and check access.';
   message.scrollIntoView({block:'center'});
   if(!body.querySelector('[data-extra-refresh]')){
    const retry=document.createElement('button');retry.type='button';retry.className='btn ghost';retry.textContent='Retry';retry.onclick=()=>run('list');body.append(retry);
   }
  }finally{busy=false;body.removeAttribute('inert')}
 }
 if(home){void run('list');return}
 host.ontoggle=()=>{if(host.open&&!model){body.textContent='Checking…';void run('list')}};
 if(!staffApi&&typeof openChallenge!=='undefined'&&openChallenge){openChallenge=false;host.open=true;requestAnimationFrame(()=>host.scrollIntoView({block:'start'}))}
}

// A team leader's own phone opens the tools directly and stays open.
// Staff sessions never reuse the member device credential. Clear on exit or backgrounding.
function leaderPanel(api,paint,demo=false){
 const measures={manual:'Manual',steps:'Steps',burn:'Active calories (kcal)',run:'Running',cycle:'Cycling',swim:'Swimming',row:'Rowing',sleep:'Recovery nights',food:'Nutrition days',recognition:'Recognition',innovation:'Innovation',safety:'Flight Safety'};
 let admin=false,termHost=null;
 let away=false,teams=[],team='',data=null,draft=null,busy=false,error='',note='',epoch=0,timer;
 const onPhone=()=>!demo&&!!api.phone?.();
 const label=k=>k==='pauses'?'Mindful pause':measures[k]||'Manual';
 const opt=(id,text,choice)=>`<option value="${esc(id)}" ${id===choice?'selected':''}>${esc(text)}</option>`;
 const button=(action,text,main=false)=>`<button type="button" class="btn ${main?'primary':'ghost'}" data-lead="${action}">${text}</button>`;
 const date=s=>new Date(s+'T12:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'Europe/London'});
 function closePanel(){termHost?.dispose?.();termHost?.replaceChildren();termHost=null}
 function clear(){
  admin=false;closePanel();away=false;epoch++;clearTimeout(timer);api.logout();teams=[];team='';data=null;draft=null;busy=false;error='';note='';
 }
 function exit(){document.querySelector('#staff-tools')?.close()}
 async function run(action,fields={}){
  if(busy)return;
  const recheck=action==='return'||action==='open';
  const ticket=++epoch;
  busy=true;error='';note='';paint();
  try{
   if(action==='login'||recheck){
    const list=action==='login'?await api.login(fields):await api.call('teams',null);
    if(action==='login')fields={};
    if(ticket!==epoch)return;
    if(!list?.length){clear();error='No authorised teams.';paint();return}
    if(action==='login')timer=setTimeout(exit,15*60000);
    if(!list.some(t=>t.id===team)){team=list[0].id;draft=null}
    teams=list;
    fields={};action='dashboard';
   }
   const [result,access]=await Promise.all([
    api.call(action,team,fields),
    !demo&&action==='dashboard'&&api.terms?api.terms('list').then(s=>!!s?.current,e=>e.message==='denied'?false:null):admin
   ]);
   if(ticket!==epoch)return;
   admin=access;
   if(draft&&action==='dashboard'){
    if(data?.term?.id!==result.term?.id||data?.day!==result.day||(draft.id&&!result.goals.some(c=>c.id===draft.id&&c.revision===draft.revision&&!c.readonly&&c.locked===draft.locked))){
     draft=null;note='Challenge changed. Review before editing.';
    }
   }else draft=null;
   data=result;
   if(action!=='dashboard')note=({create:'Challenge created',edit:'Changes saved',pause:'Challenge paused',resume:'Challenge resumed'})[action];
  }catch(e){
   if(ticket!==epoch)return;
   if(recheck||e.message==='denied'||!data||!document.querySelector('.lead')){
    const own=onPhone();
    clear();
    if(action==='login')api.useStaff?.();
    error=own?(e.message==='denied'?'You’re not set as a team leader. Ask an admin to check.':'Could not connect. Check your signal and try again.'):e.message==='mfa'?'Use the portal for multi-factor sign-in.':'Check staff access and sign in again.';paint();return
   }
   error=['Refresh challenges','Title in use','Scoring locked','Shared challenge','Check dates, target and factor','Check limits','Whole number required','Term unavailable','Check title and objective','Check unit'].includes(e.message)?e.message:'Could not confirm. Refresh before trying again.';
  }finally{if(ticket===epoch){busy=false;paint()}}
 }
 function form(){
  const c=draft,locked=c.locked;
  const field=(name,title,type='text',attrs='')=>`<label>${title}<input type="${type}" name="${name}" value="${esc(c[name]??'')}" ${attrs}></label>`;
  const binary=['food','sleep'].includes(c.measure);
  const limits=c.measure==='sleep'?'minutes asleep':'logged kcal';
  const earliest=data.term?.start>data.day?data.term.start:data.day;
  return `<form class="my-box" id="leader-form"><h2>${c.template?'New template':c.id?'Edit challenge':'New challenge'}</h2>
   ${field('title','Name','text','required maxlength="80"')}
   <label>Objective<textarea name="description" required maxlength="350" rows="2">${esc(c.description||'')}</textarea></label>
   ${locked?'<p>Scoring settings locked</p>':`
   <label>Measure<select name="measure">${Object.keys(measures).map(k=>opt(k,label(k),c.measure)).join('')}</select></label>
   ${c.measure==='manual'?field('unit','Unit','text','required maxlength="24"'):''}
   ${field('target','Team target'+(['run','cycle','row','swim'].includes(c.measure)?' (km)':c.measure==='burn'?' (kcal)':''),'number','required min="0.01" max="1000000000" step="0.01"')}
   ${c.template?'':'<div data-suggest></div>'}
   ${binary?field('min','Minimum '+limits,'number','required min="1"')+field('max','Maximum '+limits+' (optional)','number','min="1"'):''}
   ${c.template?'':field('start','Starts','date',`required min="${earliest}" max="${data.term.end}"`)}
   ${c.template?'':field('end','Ends','date',`required min="${earliest}" max="${data.term.end}"`)}
   <label>Primary performance factor<select name="psf" required><option value="">Choose a factor</option>${data.factors.filter(f=>visibleFactor(f)||f.id===c.psf).map(f=>opt(f.id,factorCaption(f.name),c.psf)).join('')}</select></label>
   <details class="extra-factors"><summary>Additional factors (${(c.extras||[]).length})</summary>
   ${data.factors.filter(f=>visibleFactor(f)||c.extras?.includes(f.id)).map(f=>`<label style="display:flex;align-items:center;gap:10px;min-height:44px"><input type="checkbox" style="width:22px;height:22px" name="extra" value="${esc(f.id)}" ${f.id===c.psf?'disabled':(c.extras||[]).includes(f.id)?'checked':''}>${esc(factorCaption(f.name))}</label>`).join('')}</details>` }
   <button class="btn primary">${c.template?'Save template':c.id?'Save changes':'Create challenge'}</button>${button('cancel','Cancel')}</form>`;
 }
 function summary(){
  const w=data.weeks[0],peak=Math.max(1,...data.weeks.map(x=>x.contributors));
  return `<section class="my-box"><h2>This week</h2><div class="leader-metrics">
  <div><b>${w.contributors}/${data.members}</b>Active</div><div><b>${w.actions}</b>Actions</div><div><b>${w.recognition}</b>Recognition</div></div>
  <h3>Weekly contributors</h3>
  ${data.weeks.slice().reverse().map((x,i)=>`<div class="lead-bar"><span>${i===3?'So far':date(x.week)}</span><progress max="${peak}" value="${x.contributors}"></progress><b>${x.contributors}</b></div>`).join('')}
  </section>`;
 }
 function goal(c,i){
  const pct=c.target>0?Math.floor(100*c.actual/c.target):0;
  const status=!c.active?'Paused':c.end<data.day?'Ended':c.start>data.day?'Scheduled':pct>=100?'Complete':'Active';
  return `<article id="lead-goal-${i}" class="my-box"><div class="lead-meta">${status} · ${date(c.start)} – ${date(c.end)}</div>
   <h3>${esc(c.title)}</h3>${headspaceLinks(c)}<p>${esc(c.description)}</p>
   <small>${[c.psf,...(c.extras||[])].map(id=>data.factors.find(f=>f.id===id)?.name).filter(Boolean).map(esc).join(' · ')}</small>
   ${burnHelp(c.unit)}<div class="lead-line"><b>${esc(fmt(c.actual))} / ${esc(fmt(c.target))} ${esc(c.unit)}</b><b>${pct}%</b></div>
   <progress max="100" value="${Math.min(100,pct)}"></progress>
   <p>${c.contributors} contributor${c.contributors===1?'':'s'}${c.min?' · '+c.min+(c.max?'–'+c.max:'+')+(['sleep','pauses'].includes(c.measure)?' min':' kcal'):''}</p>
   ${admin&&api.templates&&Object.hasOwn(measures,c.measure)?button('reuse-'+i,'Use as template'):''}
   ${c.readonly||c.measure==='pauses'?'<span class="lead-meta">View only</span>':`<div class="lead-line">${button('edit-'+i,c.locked?'Edit wording':'Edit')}${c.locked?'':button((c.active?'pause-':'resume-')+i,c.active?'Pause':'Resume')}</div>`}</article>`;
 }
 function view(){
  if(away)return '<div class="my lead"><p>Checking teams…</p></div>';
  if(termHost)return `<div class="my lead"><header class="lead-line"><h1>${termHost.className==='target-planner'?'Target planner':termHost.className==='pilot-reports'?'Pilot testing':termHost.className==='templates'?'Challenge templates':termHost.className==='admin-panel'?'Members':'Terms &amp; standings'}</h1>${onPhone()?'':''}</header>${button('back','← Team leader')}<div data-terms-slot></div></div>`;
  const login=button('demo','Retry staff access');
  return `<div class="my lead"><header class="lead-line"><h1>Team leader</h1>${teams.length&&!onPhone()?'':''}</header>
  <div role="status">${esc(error||note)}</div>
  ${busy?'<p>Working…</p>':!data?login:`
   <div class="lead-line"><select aria-label="Team"   id="leader-team" ${draft?'disabled':''}>${teams.map(t=>opt(t.id,t.name,team)).join('')}</select>${draft?'':button('refresh','Refresh')}</div>
   ${!draft&&api.planner?button('planner','Target planner →',true):''}
   ${draft?form():`${api.extras?extraPanel(true):''}${leadPace(data)}${factorCoverage(data)}${summary()}
   ${admin!==false?`<details open class="my-box staff-manage"><summary>Manage workspace</summary>
   ${draft?'':admin?button('terms','Terms &amp; standings →',true):admin===null?'<p>Term access unavailable. Refresh to retry.</p>':''}
   ${admin&&!draft&&api.templates?button('templates','Challenge templates →'):''}

   ${!draft&&api.members?button('members',admin?'Manage members →':'Link phone →'):''}
   </details>`:''}
   <h2>Challenges</h2>
   ${data.term&&data.term.end>=data.day?button('new','＋ New challenge',true):'<p>No open term.</p>'}
   ${data.goals.map(goal).join('')||'<p>No team challenges yet.</p>'}`}`}
   ${onPhone()&&api.staffLogin&&!draft?button('staff','Administrator sign-in'):''}
  ${demo?'':'<button class="btn ghost" hidden></button>'}</div>`;
 }
 function backToTeam(){
  if(!termHost||termHost.hasAttribute('aria-busy'))return;
  closePanel();window.scrollTo(0,0);void run('dashboard');
 }
 function openTerms(){
  if(!admin||busy||draft||termHost)return;
  const host=document.createElement('section');
  termHost=host;host.className='term-manager';host.textContent='Loading terms…';
  paint();window.scrollTo(0,0);
  void mountMobileTerms(host,async(action,payload)=>{
   if(host!==termHost||!host.isConnected||document.hidden)throw Error('denied');
   const result=await api.terms(action,payload);
   if(host!==termHost)throw Error('denied');
   const labels=new Map(teams.map(t=>[t.id,t.name]));
   for(const c of result.choices||[])c.team=labels.get(c.team_id)||c.team;
   return result;
  },backToTeam);
 }
 function editTemplate(c){
  closePanel();draft={...c,id:null,locked:false,template:true};paint();window.scrollTo(0,0);
 }
 async function saveTemplate(fields){
  if(busy)return;
  const ticket=epoch;busy=true;paint();
  try{
   await api.templates('save',team,fields);
   if(ticket!==epoch)return;
   draft=null;note='Template saved';error='';
  }catch(e){
   if(ticket!==epoch)return;
   if(e.message==='denied')return exit();
   error=e.message==='Title in use'?'Name already used.':'Check template details and refresh before retrying.';
  }finally{if(ticket===epoch){busy=false;paint()}}
 }
 function bind(){
  const root=document.querySelector('.lead');
  if(!root){
   closePanel();
   if(teams.length)away=true;
   else if(busy)clear();
   return;
  }
  if(away){
   if(busy)return;
   away=false;
   void run('return');return;
  }
  if(termHost){
   root.querySelector('[data-terms-slot]').append(termHost);

   root.querySelector('[data-lead=back]').onclick=backToTeam;
   return;
  }
  if(onPhone()&&!data&&!busy&&!error){void run('open');return}
  if(api.extras)bindExtra(api,team);
  const login=root.querySelector('#staff-login');
  if(login)login.onsubmit=e=>{e.preventDefault();const f=Object.fromEntries(new FormData(login));login.reset();void run('login',f)};
  const choose=root.querySelector('#leader-team');
  if(choose)choose.onchange=()=>{team=choose.value;data=null;void run('dashboard')};
  const editor=root.querySelector('#leader-form');
  if(editor){
   const fields=()=>{
    const values=new FormData(editor),f=Object.fromEntries(values);
    delete f.extra;
    if(!draft.locked)f.extras=values.getAll('extra').filter(id=>id!==f.psf);
    return f;
   };
   function suggest(){
    const slot=editor.querySelector('[data-suggest]');
    if(!slot)return;
    const guess=leadEstimate(data,draft);
    if(!guess){slot.textContent='';return}
    slot.innerHTML=`<button class="btn ghost" type="button">Use ${guess.value.toLocaleString('en-GB')} · ${data.members} members × ${guess.days} days</button><small>Based on ${guess.samples} matching challenge${guess.samples===1?'':'s'}</small>`;
    slot.firstChild.onclick=()=>{editor.elements.target.value=guess.value;draft.target=guess.value};
   }
   suggest();
   editor.oninput=()=>{
    const primary=editor.elements.psf;
    for(const box of editor.querySelectorAll('[name=extra]')){
     box.disabled=primary.value===box.value;
     if(box.disabled)box.checked=false;
    }
    Object.assign(draft,fields());suggest();
    const summary=editor.querySelector('.extra-factors summary');
    if(summary)summary.textContent='Additional factors ('+draft.extras.length+')';
   };
   const metric=editor.elements.measure;
   if(metric)metric.onchange=()=>{editor.oninput();delete draft.min;delete draft.max;delete draft.unit;paint()};
   editor.onsubmit=e=>{
    e.preventDefault();
    const f=fields();
    if(f.end<f.start||(f.max&&Number(f.max)<Number(f.min))||(f.measure==='sleep'&&Math.max(+f.min,+f.max)>1500)){
      root.querySelector('[role=status]').textContent='Check dates and limits.';return;
    }
    if(!draft.locked&&['steps','burn','sleep','food','recognition','innovation','safety'].includes(f.measure)&&!Number.isInteger(+f.target)){
     root.querySelector('[role=status]').textContent='Choose a whole number.';return
    }
    if(draft.template)return saveTemplate(f);
    const op=draft.id?'edit':'create';
    if(draft.id)Object.assign(f,{id:draft.id,revision:draft.revision});
    void run(op,{...f,term:data.term.id});
   };
  }
  root.querySelectorAll('[data-lead]').forEach(b=>b.onclick=()=>{
   const [op,n]=b.dataset.lead.split('-');
   note=error='';
   if(op==='exit'||op==='own')return exit();
   if(op==='open')return run('open');
   if(op==='staff'){clear();api.useStaff();paint();window.scrollTo(0,0);return}
   if(op==='terms')return openTerms();
   if(op==='planner'&&api.planner&&!termHost&&!draft&&!busy){
    const host=document.createElement('section');
    termHost=host;host.className='target-planner';paint();window.scrollTo(0,0);
    return mountTargets(host,team,(action,squad,payload)=>{
     if(host!==termHost||document.hidden||!host.isConnected)throw Error('denied');
     return api.planner(action,squad,payload);
    },exit);
   }
   if(admin&&api.templates&&!termHost&&!draft&&!busy){
    if(op==='reuse')return editTemplate(data.goals[n]);
    if(op==='templates'){
     const host=document.createElement('section');termHost=host;host.className='templates';paint();
     return challengeLibrary(host,teams,data,(action,payload)=>{
      if(host!==termHost||document.hidden||!host.isConnected)throw Error('denied');
      return api.templates(action,team,payload);
     },editTemplate,label,date);
    }
   }
   if(op==='members'&&api.members&&!termHost&&!draft&&!busy){
    const host=document.createElement('section');
    termHost=host;host.className='admin-panel';paint();window.scrollTo(0,0);
    return memberAdmin(host,teams,team,(...args)=>{
     if(host!==termHost||document.hidden||!host.isConnected)throw Error('denied');
     return api.members(...args);
    },!admin);
   }
   if(op==='demo')return run('login');
   if(op==='refresh')return run('dashboard');
   if(op==='factor'&&!draft&&!busy)draft=factorDraft(data,+n);
   if(op==='new')draft={measure:'steps',start:data.day>data.term.start?data.day:data.term.start,end:data.term.end};
   if(op==='cancel')draft=null;
   if(op==='edit')draft={...data.goals[n]};
   if(['pause','resume'].includes(op)){
    const c=data.goals[n];return run(op,{id:c.id,revision:c.revision,term:data.term.id});
   }
   paint();window.scrollTo(0,0);
  });
 }
 return {view,bind,clear,start:()=>run(onPhone()?'open':'login')};
}

const spring=c=>(c.start_date==='2027-01-04'&&c.end_date==='2027-03-28')||(c.start_date==='2026-12-26'&&c.end_date==='2026-12-31')||(c.start_date==='2026-12-19'&&c.end_date==='2026-12-25');
// Weeks covered by each connected term. The January Trial is six days, scaled as the app does.
const termWeeks=c=>c.start_date==='2026-12-19'?1:c.start_date==='2026-12-26'?6/7:12;
const termShare=(c,a)=>{const n=quotas[a]*termWeeks(c),k=['run','cycle','row'].includes(a)?10:1;return Math.max(1/k,Math.round(n*k+1e-9)/k)};
const quotas={strength:30000,workouts:150,steps:35000,run:5,cycle:20,row:2,energy_points:49,sleep:5,pauses:3,reviews:3,checks:3,improvements:3};
function measure(c){
 const key=({'Lift Together':'strength','Plan ahead':'plans','Better workspace':'improvements','Ready to work':'checks','Learn & Share':'reviews'})[c.title]||c.mobile_metric||connectedMeasure(c).activity||c.unit;
 return c.unit==='burn points'?'energy_points':key;
}
function headspaceLinks(c){
 if(!(c.unit==='pauses'||c.metric==='pauses'||c.measure==='pauses'||/^reset together$/i.test(c.title)))return '';
 return `<details class="pause-help"><summary>Headspace · Free access and logging a Pause</summary>
 <p><a href="https://www.headspace.com/login" target="_blank" rel="noopener noreferrer">Open Headspace ↗</a></p>
 <b>Free for eligible MOD personnel</b>
 <ol><li>Visit <a href="https://work.headspace.com/royal-navy-wellbeing/member-enroll" target="_blank" rel="noopener noreferrer">Royal Navy enrolment ↗</a>. Link an existing account or choose “No, create a new account”. Use your civilian email to sign up.</li>
 <li>Verify your organisation using your <b>@mod.gov.uk</b> address. New members need to confirm both emails, one in each inbox.</li>
 <li>Install Headspace from the <a href="https://apps.apple.com/gb/app/id493145008" target="_blank" rel="noopener noreferrer">App Store</a> or <a href="https://play.google.com/store/apps/details?id=com.getsomeheadspace.android" target="_blank" rel="noopener noreferrer">Google Play</a>. Sign in with your Headspace account.</li></ol>
 <b>Log on the KUDOS website</b>
 <p>Complete a meditation or breathing session of at least three minutes. Headspace is optional. Choose <strong>Log → Reset together</strong>, check the date and submit one Pause. Leave personal details out of the note. One Pause counts per UK day.</p>
 <details><summary>Optional automatic sync in the KUDOS app</summary>
 <p><b>Android</b> · In Health Connect → App permissions, allow Headspace to write mindfulness sessions if available.</p>
 <p><b>iPhone</b> · In Headspace → Profile → Settings → Apple Health, enable Mindful Minutes and allow sharing.</p>
 <p>In KUDOS → Activity, select Mindfulness · Pause and allow reading. Check the completed session appears in Health Connect or Apple Health, then choose Activity sync → Sync now. If it has already counted, skip manual logging. If the session is missing, log it once on the website.</p></details></details>`;
}
function manualHelp(c,input,help){
 if(!c||!help)return;
 const single=['pauses','nights','reviews','shares'].includes(c.unit)||spring(c)&&['plans','checks','improvements'].includes(c.unit);
 const hint=c.unit==='kg'?'Enter total external kilograms across all reps and sets. Exclude body weight.':c.unit==='pauses'?'Complete at least '+(Number(c.mobile_min)||3)+' minutes of meditation or breathing. One Pause per UK day.':
 c.unit==='nights'?'Log one night with at least '+fmt((Number(c.mobile_min)||420)/60)+' hours of sleep.':
 c.title==='Learn & Share'?'Learn a new skill or share a skill with others. Either counts once per day.':
 single?'One qualifying action per day.':c.mobile_metric==='burn'?'Enter active calories only, excluding resting calories.':'';
 if(single){input.value='1';input.readOnly=true;input.min=input.max=input.step='1'}
 help.innerHTML=portalMeasure(c)+'<small>'+esc(hint)+'</small>';
 if(c.unit!=='burn points')return;
 help.insertAdjacentHTML('beforeend',`<div class="manual-energy"><label>Total calories burned (kcal)<input type="number" min="0" step="any" data-energy></label>
 <label>Conversion<select data-rate><option value="">Choose a rate</option><option value="240">Women · 240 kcal per point</option><option value="300">Men · 300 kcal per point</option></select></label><small>Enter points above or use the calculator. Only points are submitted.</small></div>`);
 const kcal=help.querySelector('[data-energy]'),rate=help.querySelector('[data-rate]');
 kcal.oninput=rate.onchange=()=>{input.value=kcal.valueAsNumber>0&&rate.value?String(Math.round(kcal.valueAsNumber*100/Number(rate.value))/100):''};
 input.oninput=()=>{kcal.value='';rate.value=''};
}
function burnHintText(n){return fmt(n*240)+' kcal for women · '+fmt(n*300)+' kcal for men'}
function burnHelp(unit,n=1){return unit==='burn points'?'<small>Total calories including rest · '+burnHintText(n)+'</small>':''}
function portalMeasure(c){
 const key=measure(c);
 const description=goalMeasure(key).subtitle||c.unit;
 return '<div class="measure-label">'+esc(description)+'</div>'+burnHelp(c.unit)+headspaceLinks(c);
}
function memberRows(p){
 return activeTeamChallenges(p.team_id).filter(c=>c.source_type==='progress'&&c.start_date<=today()&&today()<=c.end_date).map(c=>{
  const a=measure(c),s=challengeStats(c);
  return connectedMeasure({...c,activity:a==='reviews'?'shares':a,factors:c.psfs,start:c.start_date,end:c.end_date,actual:s.actual,target:s.target,
    personal:spring(c)&&quotas[a]?termShare(c,a):s.target/10,mine:personalContribution(p.id,c)});
 });
}
let mapMode=0,mapSpoke=0;
function memberProgress(p,teamMode=false){
 const rows=memberRows(p);
 if(teamMode||!rows.length)return chartSpokes(rows,null,teamMode?2:0,today());
 const start=rows.map(c=>c.start).sort()[0],end=rows.map(c=>c.end).sort().at(-1);
 const days={},byId=new Map(rows.map(c=>[c.id,c])),live=state.mode==='supabase';
 function add(date,key,n){
  if(!date||date<start||date>end||date>today()||!Number.isFinite(n)||n<=0)return;
  const day=days[date]??={};
  day[key]=(day[key]||0)+n;
 }
 for(const e of (live?state.data.progressEntryFeed:state.data.progress)||[]){
  const c=byId.get(e.challenge_id),date=e.entry_date||e.date;
  if(e.profile_id!==p.id||!c||date<c.start||date>c.end)continue;
  const key=c.unit==='burn points'?'energy_points':c.activity;
  if(['steps','run','cycle','row','strength','workouts','energy_points','sleep','pauses','shares'].includes(key))add(date,key,Number(e.value));
 }
 for(const key of ['recognition','innovation','safety']){
  if(live){
   if(state.data.psfOwner===p.id)for(const e of state.data.contributionFollowups||[]){
    if(e.contribution_type===key)add(e.entry_date,key,1);
   }
  }else for(const e of state.data[key]||[]){
   if((key==='recognition'?e.submitter_profile_id:e.profile_id)===p.id)add(e.entry_date||e.date,key,1);
  }
 }
 const scores=kudosPsf.compute({start,end,day:today(),days,giving:false,energy:rows.some(c=>c.unit==='burn points')});
 return chartSpokes(rows,{personalPSF:scores?.term},0,today());
}
function weeklyCard(p){
 const week=weekStartISO(),history=profileWeeklyRows(p.id);
 const count=w=>Number(history.find(r=>r.week_start===w)?.action_count||0);
 const active=memberProgress(p).filter(s=>s.value!==null).sort((a,b)=>a.value-b.value);
 const focus=active.find(s=>s.value<1);
 return `<details class="card week-panel"><summary>My week <span>${fmt(count(week))} contributions</span></summary>
 <div class="week-bars">${[-3,-2,-1,0].map(n=>{const w=shiftWeek(week,n);return '<div><span>'+(n?w.slice(8)+'/'+w.slice(5,7):'This week')+'</span><progress max="'+Math.max(1,...[-3,-2,-1,0].map(i=>count(shiftWeek(week,i))))+'" value="'+count(w)+'"></progress><b>'+count(w)+'</b></div>'}).join('')}</div>
 ${focus?`<button class="btn ghost" data-focus-psf="${spokeLabels.findIndex(l=>l.join(' ')===focus.name)}">Term focus · ${esc(factorCaption(focus.name))} →</button>`:''}</details>`;
}
function rankChase(d){
 const mine=d.standings.find(t=>t.mine);
 if(!Number.isFinite(mine?.score))return '';
 const others=d.standings.filter(t=>!t.mine&&Number.isFinite(t.score));
 if(!others.length)return '';
 const tie=others.find(t=>t.score===mine.score);
 const ahead=others.filter(t=>t.score>mine.score).sort((a,b)=>a.score-b.score)[0];
 const rival=ahead||tie||others.sort((a,b)=>b.score-a.score)[0];
 const gap=Math.abs(rival.score-mine.score);
 const heading=ahead?'Next place':tie?'Joint lead':'Out in front';
 const gapLabel=gap>0&&gap<0.01?'Less than 0.01':fmt(gap);
 const line=ahead?`${gapLabel} KUDOS to draw level with ${rival.name}.`:tie?`Level with ${tie.name} on ${fmt(mine.score)} KUDOS.`:`${gapLabel} KUDOS ahead of ${rival.name}.`;
 return `<div class="league-gap"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4q4-3 8 0t7 0v9q-3 3-7 0t-8 0"/></svg><span><strong>${heading}</strong> ${esc(line)}${tie&&ahead?' Level with '+esc(tie.name)+'.':''}</span></div>`;
}
function standingsChart(d){
 const valid=t=>Number.isFinite(t?.score);
 const teams=[...d.standings].sort((a,b)=>Number(valid(b))-Number(valid(a))||(valid(a)?b.score-a.score:0));
 if(!teams.length)return '<p>Awaiting standings.</p>';
 const peak=valid(teams[0])?Math.max(0,teams[0].score):0;
 const complete=teams.every(valid);
 const mine=teams.find(t=>t.mine);
 const rank=t=>1+teams.filter(x=>valid(x)&&x.score>t.score).length;
 const title=valid(mine)&&complete?(teams.some(t=>!t.mine&&t.score===mine.score)?'Joint ':'')+'#'+rank(mine)+' of '+teams.length:'';
 return `<section class="league" aria-label="Current standings by team KUDOS">
  <div class="league-top"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v6a6 6 0 0 1-12 0ZM6 5H2q0 6 5 6m11-6h4q0 6-5 6M12 15v6m-5 0h10"/></svg><strong>Current standings</strong>${title?'<span>'+title+'</span>':''}</div>
  <div class="league-key">Team<span>KUDOS</span></div>
  <ol>${teams.map(t=>{
   const known=valid(t),first=known&&t.score===peak&&peak>0&&complete;
   const width=known&&peak?100*Math.max(0,t.score)/peak:0;
   return `<li class="${first?'leading ':''}${t.mine?'ours':''}">
    <span class="league-place">${known&&complete?rank(t):'–'}</span>
    <div><div class="league-label"><span>${esc(t.name)}${t.mine?' <em>My team</em>':''}</span><strong>${known?fmt(t.score):'Pending'}</strong></div>
    <div class="league-track" aria-hidden="true"><i style="width:${width}%"></i></div></div>
   </li>`;
  }).join('')}</ol>
  ${complete&&peak?rankChase(d):'<div class="league-gap">'+(complete?'Awaiting first points':'Rankings pending remaining scores')+'</div>'}
 </section>`;
}
function standings(team){
 const teams=state.data.teams.filter(t=>t.active!==false);
 const mine=currentProfile()?.team_id;
 const score=portalTeamScore(team);
 return '<details class="card week-panel"><summary>Team standings <span>'+(score==null?'Pending':fmt(score)+' KUDOS')+'</span></summary>'+portalStandings(teams,mine)+'</details>';
}
function portalTeamScore(id){
 if(state.mode==='supabase'&&state.data.teamScores.find(x=>x.team_id===id)?.kudos_score==null)return null;
 return teamScore(id);
}
function portalStandings(teams,mine){
 const standings=teams.map(t=>({name:t.name,score:portalTeamScore(t.id),mine:mine!=null&&t.id===mine}));
 return '<div class="web-scores">'+standingsChart({standings})+'</div>';
}
function scoringGuide(challenges){
 const daily=challenges.some(spring);
 return `<details class="card week-panel"><summary>How points work</summary><p>${daily?'Up to 50 activity points daily. 1,000 steps earn 4 points. Running, cycling and rowing earn 3, 1 and 4 per km respectively. Other exercise earns 1 point per 5 minutes. Count runs, rides and rows by time only if distance is missing. A recovery night earns 10, a qualifying workplace action or Pause earns 5 once per measure per day. One Burn point equals 240 total kcal for women or 300 for men.':'Winter Pilot · Each 1% of the team target earns 10 points, up to 100 per person per challenge. Burn Together uses active calories.'}</p><p>Recognition, improvement and safety contributions earn 20 points each.</p><p>Spring goals · Up to 10 personal and 100 shared team points per week, split equally across approved measures. Each measure stops earning at its target.</p></details>`;
}
function paintMap(reveal=false){
 const box=document.querySelector('#member-map'),p=currentProfile();
 if(!box||!p)return;
 const tabs=['My PSF','My challenge','My team','Team challenge'];
 const spokes=memberProgress(p,mapMode===2),s=spokes[mapSpoke];
 const actions=factorActions(s.name);
 const links=s.links.filter(c=>factorActivity(s.name,c)||['burn','energy_points'].includes(c.activity));
 const prompt=factorCoaching(s.name,links,actions);
 const row=c=>`<button class="factor-row" data-chart-log="${esc(c.id)}"><span>${c.unit==="burn points"?"Total calories · ":""}${esc(c.title)}<small>${fmt(mapMode===2?c.actual:c.mine)} / ${fmt(mapMode===2?c.target:c.personal)} ${esc(c.unit)}</small></span><b>${spokePct(c.ratio)} ›</b></button>${headspaceLinks(c)}`;
 const route=actions.length?'data-special="'+actions[0]+'"':links.length?'data-chart-log="'+esc(links[0].id)+'"':'';
 box.innerHTML=`<div class="map-tabs">${tabs.map((t,i)=>`<button data-mode="${i}" aria-pressed="${mapMode===i}">${t}</button>`).join('')}</div>`+
 (mapMode%2?`<div class="goal-route"><h3>${tabs[mapMode]}</h3><p>${mapMode===1?'Create your challenge in the app, from My challenge on Home. A few questions guide you to a target, and it’s approved automatically.':'See your team’s challenge in the app. Your team leader creates it, here or on their phone.'}</p>${mapMode===3&&staffAvailable()?staffButton():''}</div>`:
 `<div class="map-grid"><div class="factor-plot">${drawFactorPlot(spokes,mapSpoke)}<div class="map-note">${mapMode===2?'Team challenge progress':'Manual activity · Synced readings stay private'}</div></div><div class="map-readout"><div class="eyebrow">Term progress · ${spokePct(s.value)}</div><h3>${esc(factorCaption(s.name))}</h3>
 ${!mapMode&&s.detail?'<p>'+esc(s.detail)+'</p>'+kudosPsf.rules(s.name,s):''}
 ${prompt&&route?`<button class="map-tip" ${route}>${esc(prompt)} →</button>`:''}
 ${actions.map(k=>`<button class="btn ghost" data-special="${k}">${({recognition:'Give recognition',safety:'Log safety issue',innovation:'Suggest improvement'})[k]}</button>`).join('')}
 ${s.extra.map(x=>'<p>'+esc(x.title)+' · '+fmt(x.count)+'</p>').join('')}${s.links.map(row).join('')||'<p>No linked challenge this term.</p>'}</div></div>`);
 previewGoals(box);
 box.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{mapMode=+b.dataset.mode;paintMap();box.querySelector('[data-mode][aria-pressed=true]').focus({preventScroll:true})});
 box.querySelectorAll('[data-spoke]').forEach(b=>{
  b.onclick=()=>{mapSpoke=+b.dataset.spoke;paintMap(true)};
  b.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();b.onclick()}};
 });
 box.querySelectorAll('[data-chart-log]').forEach(b=>b.onclick=()=>{
  history.pushState({chartLog:true},'');state.challengeFilter=b.dataset.chartLog;state.view='log';render();window.scrollTo(0,0);
 });
 box.querySelectorAll('[data-special]').forEach(b=>b.onclick=()=>document.querySelector('.contribution-actions [data-special="'+b.dataset.special+'"]')?.click());
 box.querySelector('[data-open-leader]')?.addEventListener('click',openStaff);
 if(reveal){
  box.querySelector('[aria-pressed=true][data-spoke]')?.focus({preventScroll:true});
  box.querySelector('.map-readout')?.scrollIntoView({block:matchMedia('(max-width:720px)').matches?'start':'nearest',behavior:'smooth'});
 }
}
window.addEventListener('popstate',()=>{if(state.view==='log'&&document.querySelector('[data-chart-back]')){state.view='home';render();document.querySelector('#member-map')?.scrollIntoView({block:'center'})}});
function previewGoals(box){
 const host=box.querySelector('.goal-route');
 if(!host||mapMode!==1||today()>'2027-03-28')return;
 // Same suggestions and range as the app: half to one and a half times the suggestion.
 const units={steps:'steps',run:'km',cycle:'km',row:'km',strength:'kg',workouts:'minutes',energy_points:'Burn points',sleep:'nights',pauses:'pauses',reviews:'activities'};
 const keys=Object.keys(units);
 const days=goalDays('2027-01-04',today());
 const weeks=days<=0?12:Math.max(0,12-Math.ceil(days/7));
 if(!weeks)return;
 host.insertAdjacentHTML('beforeend',`<h3>Try out a Spring target</h3><small>Preview only · ${weeks} eligible weeks · Nothing is saved</small><div class="goal-preview">${keys.map(key=>{
  const step=units[key]==='km'?0.1:1,target=key==='run'?10:quotas[key],daily=['sleep','pauses','reviews'].includes(key)?7:Infinity;
  const min=Math.ceil(target*.5/step-1e-9)*step,max=Math.min(daily,Math.floor(target*1.5/step+1e-9)*step);
  const g=goalMeasure(key);
  return `<div><label><input type="checkbox" data-draft="${key}"> ${esc(g.title)}<small>${esc(g.subtitle)}</small></label><label hidden>Weekly ${units[key]}<input type="number" min="${min.toFixed(1)}" max="${max.toFixed(1)}" step="${step}" required value="${target}"><small>Suggested ${fmt(target)} · ${fmt(min)}–${fmt(max)}</small></label>${headspaceLinks({metric:key})}</div>`;
 }).join('')}</div><div class="draft-summary" role="status"></div>`);
 function update(){
  const rows=[],factors=new Set();let valid=true;
  for(const item of host.querySelectorAll('[data-draft]')){
   const section=item.closest('div'),input=section.querySelector('input[type=number]');
   input.closest('label').hidden=!item.checked;
   if(!item.checked)continue;
   const k=item.dataset.draft,g=goalMeasure(k);
   if(!input.validity.valid){valid=false;continue}
   g.factors.forEach(f=>factors.add(f));
   rows.push(esc(g.title)+' · '+fmt(weeks*input.valueAsNumber)+' '+units[k]+burnHelp(units[k].toLowerCase(),input.valueAsNumber*weeks));
  }
  host.querySelector('.draft-summary').innerHTML=!valid?'Choose a weekly target within each range.':rows.length?`<strong>10 points per week · ${fmt(10/rows.length)} per measure at target</strong><p>${rows.join('<br>')}</p>${[...factors].map(n=>esc(factorCaption(n))).join(' · ')}`:'Choose one or more measures.';
 }
 host.oninput=update;update();
}

const linkedMember=null,leaderReady=()=>false;
const personalIcons={
 lift:'M7 7v10M4 9v6M17 7v10M20 9v6M7 12h10',
 tune:'M3 7h5m4 0h9M3 17h10m4 0h4M8 4h4v6H8ZM13 14h4v6h-4Z',
 cup:'M6 3h12v6a6 6 0 0 1-12 0ZM6 5H2q0 6 5 6m11-6h4q0 6-5 6M12 15v6m-5 0h10',
 compass:'M12 2a10 10 0 1 1-0.1 0ZM16 8l-3 5-5 3 3-5Z',
 flag:'M5 21V4q4-3 8 0t7 0v9q-3 3-7 0t-8 0',
 people:'M9 11a4 4 0 1 1 .1 0ZM2 20a7 7 0 0 1 14 0M16 4a4 4 0 0 1 0 7m1 3q5 1 5 6',
 progress:'M3 20h18M4 15l6-6 4 4 7-9m-6 0h6v6',
 heart:'M12 20C5 15 3 12 3 8.5A4.6 4.6 0 0 1 12 6.8 4.6 4.6 0 0 1 21 8.5C21 12 19 15 12 20Z',
 recognition:'m12 3 2.9 5.9 6.6 1-4.8 4.6 1.1 6.5-5.8-3-5.8 3 1.1-6.5-4.8-4.6 6.6-1Z',
 innovation:'M9 18h6M10 21h4M9 15c0-3-4-3-4-7a7 7 0 0 1 14 0c0 4-4 4-4 7Z',
 safety:'M12 3 2 21h20L12 3Zm0 6v5m0 3v.3',
 offline:'M3 3l18 18M4 17a5 5 0 0 1 1-9m3-3a7 7 0 0 1 11 5 5 5 0 0 1 2 8M7 19h9',
 download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
 check:'m4 12 5 5L20 6',
 info:'M21 12a9 9 0 1 0-18 0 9 9 0 0 0 18 0ZM12 11v5m0-9v.2',
 bell:'M6 9a6 6 0 0 1 12 0c0 5 2 6 2 8H4c0-2 2-3 2-8M10 20q2 3 4 0',
 member:'M12 4v16M4 12h16',
 home:'M3 10 12 3l9 7v11h-6v-7H9v7H3Z',
 review:'M2 12h5l3-9 4 18 3-9h5',
 history:'M4 20V9m8 11V4m8 16v-7',
 sync:'M20 8a9 9 0 0 0-16 0L2 11m0-6v6h6m-4 5a9 9 0 0 0 16 0l2-3m0 6v-6h-6',
 walk:'M8 5c-2 0-3 3-3 5l1 3h5V8c0-2-1-3-3-3Zm-2 11h5v2a2.5 2.5 0 0 1-5 0Zm11-14c2 0 3 3 3 5l-1 3h-5V5c0-2 1-3 3-3Zm2 11h-5v2a2.5 2.5 0 0 0 5 0Z',
 total:'M12 2a10 10 0 1 0 .01 0M13 6l-5 7h4l-1 5 5-7h-4Z',
 burn:'M13 2c1 6-4 6-3 11-2-1-3-3-3-5-6 8-1 14 5 14s11-8 1-20Z',
 sleep:'M19 15A9 9 0 0 1 9 4a9 9 0 1 0 10 11Z',
 food:'M4 3v6q3 4 6 0V3M7 3v18m12 0V3q-5 5-4 11h4',
 time:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l4 2',
 arrow:'m9 6 6 6-6 6',
 lock:'M6 11h12v10H6ZM8 11V7a4 4 0 0 1 8 0v4'
};
function symbolFor(name){
 return `<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${personalIcons[name]}"/></svg>`;
}
// One question at a time, from an aim to a weekly target. The server checks every target again.
const challengeAims={
 // Each aim lists every activity KUDOS can count that genuinely helps with it.
 personal:[
  {key:'move',icon:'walk',label:'Move more',help:'Build more activity into each day',name:'Move more',ways:{
   steps:['Walk','Every step counts, including runs'],
   run:['Run','Distance from recorded runs'],
   cycle:['Cycle','Outdoors or on an indoor bike'],
   row:['Row','On the water or a machine'],
   workouts:['Any exercise','Minutes of any workout, such as swimming, gym or a class']}},
  {key:'fitter',icon:'progress',label:'Get fitter',help:'Improve your stamina',name:'Get fitter',ways:{
   run:['Run','Distance from recorded runs'],
   cycle:['Cycle','Outdoors or on an indoor bike'],
   row:['Row','On the water or a machine'],
   steps:['Walk','A good place to start. Pick up the pace as you improve'],
   workouts:['Do workouts','Minutes of swimming, circuits, classes, gym or other exercise']}},
  {key:'stronger',icon:'lift',label:'Get stronger',help:'Build strength',name:'Get stronger',ways:{
   strength:['Lift weights','Total kg lifted across all your reps'],
   workouts:['Do strength workouts','Minutes of bodyweight, circuits or gym. No need to count weight'],
   row:['Row','Works your legs, back and arms']}},
  {key:'weight',icon:'burn',label:'Lose weight',help:'Burn more energy each week. KUDOS never asks for your weight',name:'Burn more',ways:{
   energy_points:['Burn more calories','Your total daily calories, including rest'],
   steps:['Walk','A steady way to burn more'],
   run:['Run','Distance from recorded runs'],
   cycle:['Cycle','Outdoors or on an indoor bike'],
   row:['Row','On the water or a machine'],
   workouts:['Do workouts','Minutes of any recorded workout'],
   strength:['Lift weights','Helps you keep muscle as you lose weight']}},
  {key:'sport',icon:'people',label:'Play more team sports',help:'Get out and play with others',name:'Play more sport',ways:{
   workouts:['Play team sports','Minutes played. Football, rugby, hockey, netball and more. Other workouts count too'],
   run:['Run to get match fit','Distance from recorded runs'],
   strength:['Lift to get match strong','Total kg lifted across all your reps']}},
  {key:'sleep',icon:'sleep',label:'Sleep better',help:'Get more good nights',name:'Sleep better',ways:{
   sleep:['Get 7 hours or more','Day or night, whenever you sleep'],
   pauses:['Wind down with a pause','A mindful pause of 3 minutes or more'],
   steps:['Walk more while you’re awake','Being active can help you sleep'],
   workouts:['Exercise regularly','Leave time to wind down before you sleep']}},
  {key:'stress',icon:'time',label:'Manage stress',help:'Make time to reset',name:'Time to reset',ways:{
   pauses:['Take mindful pauses','A pause of 3 minutes or more, once a day'],
   sleep:['Protect your sleep','Day or night, whenever you sleep'],
   steps:['Walk it off','Every step counts'],
   run:['Run it off','Distance from recorded runs'],
   cycle:['Get out on a bike','Outdoors or on an indoor bike'],
   row:['Row','On the water or a machine'],
   workouts:['Do a workout','Minutes of sport, gym, swimming, yoga or a class']}},
  {key:'skills',icon:'innovation',label:'Improve skills / leadership',help:'Learn, practise or lead',name:'Build my skills',ways:[
   ['reviews','Learn something new','Study, practise or shadow someone. One a day counts'],
   ['reviews','Teach or coach someone','Pass on a skill or mentor a colleague. One a day counts'],
   ['reviews','Lead something','Run a brief, task or session. One a day counts']]}],
 // CHF works shifts and around crew duty time, so every idea works alone, at any hour, and adds to one total.
 team:[
  {key:'move',icon:'walk',label:'Get everyone moving',help:'Something every member can add to, on any shift',name:'Everyone moving',ways:[
   ['steps','Team step count','Everyone’s daily steps added up. The easiest one to join'],
   ['steps','Walk before or after shift','A short loop whenever yours starts or ends'],
   ['steps','Walk between tasks','Use a gap in the day or night'],
   ['steps','Walk with your crew','Whoever is on with you, when duty allows'],
   ['run','Run when it suits','Any distance, on any shift'],
   ['row','Row when it suits','A few minutes on the machine each visit'],
   ['cycle','Ride to work','Add up everyone’s commute'],
   ['cycle','Bike when it suits','Outdoors or on an indoor bike'],
   ['workouts','Ten-minute mobility','No kit needed. Good after sitting or lifting'],
   ['workouts','Try something new','Pick an activity you haven’t done and tell the team'],
   ['workouts','Any exercise counts','Choose what fits your shift']]},
  {key:'fitter',icon:'progress',label:'Build team fitness',help:'Train in your own time towards one total',name:'Team fitness',ways:[
   ['run','Team distance run','Run whenever you can. Every km adds up'],
   ['run','Relay across shifts','Do your leg, then message the next person'],
   ['run','Same route, own time','Everyone runs one route when it suits them'],
   ['steps','Walk to build up','A good way in for anyone starting out'],
   ['row','Rowing total','Add a few minutes on the machine each visit'],
   ['cycle','Bike total','Outdoors or indoors, at any hour'],
   ['strength','Team lifting total','Add up every kg lifted'],
   ['workouts','Workout of the week','One simple session, done in your own time'],
   ['workouts','Short session','Fifteen minutes around your duty'],
   ['workouts','Swim','Minutes in the pool'],
   ['workouts','Load carry','Record it as a workout. Start light and build up']]},
  {key:'together',icon:'people',label:'Connect across shifts',help:'Stay in touch when you’re rarely in together',name:'Better connected',ways:[
   ['steps','Same route, share a photo','Walk it when you can. Follow site photo rules'],
   ['steps','Walk and call','Catch up with someone on another shift while you walk'],
   ['steps','Walk with a new person','Pick someone on your shift you don’t know well'],
   ['workouts','Sport with who’s around','Any game with the people on your shift'],
   ['workouts','Pass the workout on','Do a session, then pick one for the next shift'],
   ['reviews','Leave a tip for the next shift','Share one useful thing you learned'],
   ['reviews','Swap skills across shifts','Teach or learn something when you overlap'],
   ['reviews','Learn another section’s job','Spend a quiet spell finding out what they do']]},
  {key:'recover',icon:'sleep',label:'Recover better',help:'Look after sleep and energy around shifts',name:'Recover well',ways:[
   ['sleep','Protect 7 hours','Whenever your shift lets you sleep'],
   ['sleep','Plan sleep around duty','Decide your sleep time before the shift starts'],
   ['sleep','Dark, quiet and cool','Set up your room, especially for daytime sleep'],
   ['pauses','Reset after your shift','A mindful pause of 3 minutes or more'],
   ['pauses','Wind down before sleep','Put your phone away and take a pause'],
   ['workouts','Easy stretch','Gentle movement at the end of a shift'],
   ['steps','Recovery walk','An easy pace, in daylight if you can']]},
  {key:'pressure',icon:'time',label:'Handle pressure',help:'Support each other through a busy spell',name:'Steady under pressure',ways:[
   ['pauses','Pause before you start','3 quiet minutes before your shift'],
   ['pauses','Leave work at work','Take a pause before you head home'],
   ['pauses','Pause after a hard task','Once it’s safe to stop, take 3 minutes'],
   ['steps','Fresh air break','Get outside once in each shift'],
   ['steps','Check in on a walk','Walk with someone on shift, or call someone who isn’t'],
   ['workouts','Let off steam','A workout after a busy shift'],
   ['run','Run it off','Any distance, before or after a shift'],
   ['cycle','Ride it off','Outdoors or indoors, whenever you finish'],
   ['sleep','Protect 7 hours','Whenever your shift lets you sleep']]},
  {key:'skills',icon:'innovation',label:'Build skills / leadership',help:'Teach, learn and lead when your shift allows',name:'Learn and lead',ways:[
   ['reviews','Ten-minute skill lesson','Teach whoever is on shift with you'],
   ['reviews','Write a one-page guide','So other shifts can use what you know'],
   ['reviews','Coach a colleague','Help someone with one skill'],
   ['reviews','Lead a task or brief','Give someone new the chance to run it'],
   ['reviews','Learn another role','Shadow someone in a quiet spell'],
   ['reviews','Refresh a core skill','Practise something you rarely use'],
   ['reviews','Share a lesson','Pass on what went well and what you’d change']]},
  {key:'burn',icon:'burn',label:'Burn more energy',help:'A shared calorie goal',name:'Team burn',ways:[
   ['energy_points','Team calorie total','Everyone’s total calories, including rest'],
   ['workouts','Short session','Fifteen minutes around your duty'],
   ['workouts','Any exercise counts','Choose what fits your shift'],
   ['steps','Walk before or after shift','A short loop whenever yours starts or ends'],
   ['run','Team distance run','Run whenever you can'],
   ['cycle','Bike when it suits','Outdoors or indoors'],
   ['row','Row when it suits','On the water or a machine'],
   ['strength','Team lifting total','Add up every kg lifted']]}
 ]
};
const challengeLevels={
 personal:[['Lighter','I’m new to this or getting back into it'],['Standard','I do this now and then'],['Stretch','I already do this most weeks']],
 team:[['Lighter','Most people would be starting fresh'],['Standard','Some people already do this'],['Stretch','Most people already do this']]
};
const kickoffIdeas=[
 ['Do it in your own time','Everyone adds their part around their own shifts.','Add your part whenever it fits your shift. It all goes into one team total.'],
 ['Pass it on','Each person does their bit, then nudges the next.','When you’ve done your bit, message the next person to keep it going.'],
 ['One lead per shift','Ask someone on each shift to remind people.','I’d like one person on each shift to help keep this going. Who’s up for it?'],
 ['Buddy up','Pair people across shifts who can check in by message.','Find a buddy on another shift and check in with each other by message.'],
 ['Weekly update','Send one message each week with the team’s progress.','I’ll send an update each week so every shift can see how we’re doing.']];
// "Something else": the member's own words and their own measure. Same 10 points for a full week as any personal goal.
const ownMeasures=[['times','Times','Count each time you do it',3],['minutes','Minutes','Time spent on it',60],['km','Kilometres','Distance covered',5],['','Something else','Pages, lengths, meals or anything you can count',5]];
const ownFactors=['Physical Conditioning','Motivation','Stress','Fatigue','Environment & Equipment','Cognitive Workload'];
const ownUnit=s=>s.unit===''?(s.word||'').trim().replace(/\s+/g,' '):s.unit;
const validUnit=u=>/^[a-z][a-z -]{0,18}[a-z]$/i.test(u||'');
// Things KUDOS already counts. Its own goals can update from the phone.
const ownMatches=[[/\b(run|runs|running|jog|jogging)\b/i,'move','run','running'],[/\b(walk|walks|walking|steps)\b/i,'move','steps','walking'],[/\b(cycle|cycling|bike|biking)\b/i,'move','cycle','cycling'],[/\b(rowing|rower)\b/i,'move','row','rowing'],[/\b(weights|weightlifting|lifting)\b/i,'stronger','strength','lifting'],[/\b(sleep|sleeping)\b/i,'sleep','sleep','sleep'],[/\b(swim|swimming|gym|yoga|football|rugby|hockey|netball|circuits|workouts?)\b/i,'move','workouts','workouts']];
const phoneMeasures=new Set(['steps','run','cycle','row','workouts','energy_points','sleep','pauses']);
const teamUpdateTag=m=>phoneMeasures.has(m)?'Can update from each person’s phone':'Each person adds this';
const guideMemory=new Map();
function guideAmount(metric,unit,n){
 if(metric==='own')return fmt(n)+' '+(n===1?({times:'time',minutes:'minute'}[unit]||unit):unit);
 const v=fmt(n);
 return metric==='energy_points'?v+' burn points':metric==='reviews'?v+(n===1?' activity':' activities'):metric==='workouts'?v+' minutes':v+' '+(n===1&&/s$/.test(unit)?unit.slice(0,-1):unit);
}
const guideDate=(s,long)=>new Date(s+'T12:00:00Z').toLocaleDateString('en-GB',{...(long?{weekday:'short'}:{}),day:'numeric',month:'short',timeZone:'UTC'});
const guideShift=(s,n)=>new Date(Date.parse(s+'T12:00:00Z')+n*864e5).toISOString().slice(0,10);
// Mirrors kudos_daily.goal_weeks: part weeks scale by the days they cover.
function guideWeeks(model,measures){
 const weeks=[],days=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/864e5)+1;
 for(let from=model.start;from<=model.end;from=guideShift(from,7)){
  const end=[guideShift(from,6),model.end].sort()[0],start=[from,model.eligible].sort()[1];
  if(start>end)continue;
  weeks.push({start,end,share:days(start,end)/days(from,end),targets:Object.fromEntries(Object.entries(measures).map(([m,n])=>{
   const km=(model.options.find(o=>o.metric===m)?.unit||(m==='own'&&model.ownUnit))==='km',step=km?10:1;
   return [m,Math.max(1/step,Math.round(n*days(start,end)/7*step+1e-9)/step)];
  }))});
 }
 return weeks;
}
function weekTable(weeks,options,today,own=''){
 if(!weeks?.length)return '';
 const keys=Object.keys(weeks[0].targets),unit=m=>options.find(o=>o.metric===m)?.unit||(m==='own'?own:'');
 const total=m=>Math.round(weeks.reduce((n,w)=>n+w.targets[m],0)*10)/10;
 const row=(w,i)=>`<li ${today&&w.start<=today&&w.end>=today?'aria-current="date"':''}><span>Week ${i+1}<small>${guideDate(w.start)} – ${guideDate(w.end)}</small></span><b>${keys.map(m=>guideAmount(m,unit(m),w.targets[m])).join('<br>')}</b></li>`;
 const current=Math.max(0,weeks.findIndex(w=>today&&w.start<=today&&w.end>=today));
 return `<div class="guide-weeks"><h3>Your weekly targets</h3><ol>${weeks.length>4?row(weeks[current],current):weeks.map(row).join('')}</ol>
 ${weeks.length>4?`<details><summary>All ${weeks.length} weeks</summary><ol>${weeks.map(row).join('')}</ol></details>`:''}
 ${weeks.length>1?'<p>Total · '+keys.map(m=>guideAmount(m,unit(m),total(m))).join(' · ')+'</p>':''}</div>`;
}
function challengeGuide(box,model,team,key,submit){
 const kind=team?'team':'personal';
 const fresh=()=>({step:0,aim:null,ways:[],level:1,record:'',idea:0,title:'',custom:{},own:'',unit:null,word:'',amount:null,factor:''});
 const s=guideMemory.get(key)||fresh();guideMemory.set(key,s);
 const mine=()=>s.aim==='own';
 const option=m=>model.options.find(o=>o.metric===m);
 const aims=challengeAims[kind].map(a=>({...a,ways:(Array.isArray(a.ways)?a.ways.map(([m,label,help],i)=>({id:m+i,m,label,help})):Object.entries(a.ways).map(([m,[label,help]])=>({id:m,m,label,help}))).filter(w=>option(w.m))})).filter(a=>a.ways.length);
 if(model.own&&!team)aims.push({key:'own',icon:'tune',label:'Something else',help:'Set your own goal and choose how to measure it',name:'My goal',ways:[]});
 const aim=()=>aims.find(a=>a.key===s.aim);
 const picked=()=>aim().ways.filter(w=>s.ways.includes(w.id));
 const metrics=()=>[...new Set(picked().map(w=>w.m))];
 const tidy=(m,n)=>{const o=option(m),k=o.increment<1?10:1;return Math.min(+o.maximum,Math.max(+o.minimum,Math.round(n*k)/k))};
 // Lighter and Stretch are the ends of the range the server allows. Calories stay close to normal use.
 const levels=m=>{const o=option(m),n=+o.suggested,near=m==='energy_points';return [near?n*.9:+o.minimum,n,near?n*1.1:+o.maximum].map(x=>tidy(m,x))};
 const target=m=>tidy(m,s.custom[m]??levels(m)[s.level]);
 // Button size: about a tenth of the suggestion, rounded down to a 1 or a 5.
 const nudge=m=>{const o=option(m),n=o.suggested/10,p=10**Math.floor(Math.log10(n)+1e-9);return Math.max(+o.increment,Math.round((n>=5*p-1e-9?5:1)*p*10)/10)};
 const measures=()=>Object.fromEntries(metrics().map(m=>[m,target(m)]));
 const steps=()=>mine()?['aim','idea','measure','amount','helps','ownCheck']:['aim','way','level',team?'people':aim()&&metrics().some(m=>phoneMeasures.has(m))?'record':null,'check'].filter(Boolean);
 const card=(attr,icon,label,help,on)=>`<button type="button" class="guide-card" ${attr} aria-pressed="${on}">${icon?symbolFor(icon):''}<span><b>${label}</b><small>${help}</small></span></button>`;
 const amount=m=>guideAmount(m,option(m).unit,target(m));
 const isLevel=i=>metrics().every(m=>target(m)===levels(m)[i])&&(s.level===i||metrics().some(m=>target(m)!==levels(m)[s.level]));
 const each=n=>{const x=n/model.members;return x<10?Math.max(.1,Math.round(x*10)/10):Math.round(x)};
 const live=()=>(team&&model.members?'<p>If everyone adds their part, that’s about '+metrics().map(m=>guideAmount(m,option(m).unit,each(target(m)))).join(' + ')+' each a week.</p>':'')+
  (metrics().includes('energy_points')?'<p>'+esc(burnHintText(target('energy_points'),!team))+'</p>':'')+weekTable(guideWeeks(model,measures()),model.options);
 const ownWeeks=()=>guideWeeks({...model,ownUnit:ownUnit(s)},{own:s.amount});
 const ownGood=n=>Number.isFinite(n)&&n>=1&&n<=999999&&(ownUnit(s)==='km'?Math.abs(n*10-Math.round(n*10))<1e-6:Number.isInteger(n));
 const ownLive=()=>{const half=ownUnit(s)==='km'?Math.round(s.amount*5)/10:Math.round(s.amount/2);
  return `<div class="guide-points"><b>How it counts</b><p>A full week earns 10 points for you and your team, like any other goal.${s.amount>1?' '+guideAmount('own',ownUnit(s),half)+' would earn about '+fmt(Math.round(half/s.amount*100)/10)+'.':''} Doing more than your target doesn’t add points.</p></div>`+weekTable(ownWeeks(),model.options,null,ownUnit(s))};
 const ownHint=()=>{const m=ownMatches.find(([re,a,w])=>re.test(s.own)&&aims.find(x=>x.key===a)?.ways.some(x=>x.m===w));
  return m?`<div class="guide-points"><p>KUDOS already counts ${m[3]}. That goal can update from your phone.</p><button type="button" class="btn ghost" data-own-switch="${m[1]}:${m[2]}">Use the ${m[3]} goal</button></div>`:''};
 const views={
  idea:()=>['What’s your goal?',`<label class="guide-name">My goal<input data-own-name maxlength="60" autocomplete="off" placeholder="For example, practise guitar" value="${esc(s.own)}"></label><small>Keep private details out of the name. Admins can see it.</small><div data-own-hint>${ownHint()}</div>`,s.own.trim().length<3],
  measure:()=>['How will you measure it?','<p>You add this yourself. We can remind you on Fridays and Mondays.</p>'+ownMeasures.map(([u,label,help])=>card(`data-unit="${u}"`,'',label,help,s.unit===u)).join('')+
   (s.unit===''?`<label class="guide-name">What are you counting?<input data-word maxlength="20" autocomplete="off" autocapitalize="none" placeholder="For example, pages" value="${esc(s.word)}"></label><small>Letters only, up to 20.</small>`:''),!validUnit(ownUnit(s))],
  amount:()=>['How much each week?',`<div class="guide-own" role="group" aria-label="Weekly target"><span>${esc(s.own)}<small>${esc(ownUnit(s))} a week</small></span><div><button type="button" data-own-step="-1" aria-label="Less">−</button><input data-amount type="number" inputmode="decimal" min="1" max="999999" step="${ownUnit(s)==='km'?.1:1}" value="${s.amount}" aria-label="${esc(ownUnit(s))} a week"><button type="button" data-own-step="1" aria-label="More">+</button></div></div>
   <small>Choose something you can keep up. You can’t change it once it’s created.</small><p class="guide-limit" role="alert"></p><div data-live>${ownLive()}</div>`,!ownGood(s.amount)],
  helps:()=>['What will it help most?',ownFactors.map(f=>card(`data-factor="${esc(f)}"`,'',esc(factorCaption(f)),({'Physical Conditioning':'Fitness, strength or health',Motivation:'Drive, purpose or enjoyment',Stress:'Switching off or feeling calmer',Fatigue:'Rest, sleep or energy','Environment & Equipment':'Where you work and what you use','Cognitive Workload':'Focus, learning or being organised'})[f],s.factor===f)).join(''),!s.factor],
  ownCheck:()=>['Check your goal',`<dl><dt>Goal</dt><dd>${esc(s.own.trim())}</dd><dt>Target</dt><dd>${esc(guideAmount('own',ownUnit(s),s.amount))} a week</dd><dt>Dates</dt><dd>${guideDate(model.eligible,true)} – ${guideDate(model.end,true)}</dd><dt>Supports</dt><dd>${esc(factorCaption(s.factor))}</dd><dt>Worth</dt><dd>Up to ${fmt(Math.round(ownWeeks().reduce((n,w)=>n+w.share,0)*100)/10)} points</dd></dl>
   ${weekTable(ownWeeks(),model.options,null,ownUnit(s))}<p>You add this yourself. By creating it, you agree to KUDOS using what you log for your points and your team’s. It’s approved automatically. You can’t change it once it’s created.</p>`],
  aim:()=>[team?'What does your team need most right now?':'What do you want to work on?',aims.map(a=>card(`data-aim="${a.key}"`,a.icon,a.label,a.help,s.aim===a.key)).join('')],
  way:()=>[team?'What could people do on any shift?':'How would you like to do it?',
   (team?'<p>Nobody needs to be there at the same time. Choose one, or mix up to three.</p>':aim().ways.length>1?'<p>Choose one, or mix up to three.</p>':'')+(aim().ways.some(w=>w.m==='sleep')?'<p>Sleep counts from 6pm to 6pm, so it works after a night shift too.</p>':'')+aim().ways.map(w=>card(`data-way="${w.id}"`,'',w.label,w.help+(team?'<em>'+teamUpdateTag(w.m)+' · Counts '+(w.m==='reviews'?'skill activities':w.m==='sleep'?'nights of good sleep':w.m==='workouts'?'workout minutes':w.m==='energy_points'?'burn points':w.m==='strength'?'kg lifted':w.m==='pauses'?'mindful pauses':w.m==='steps'?'steps':'distance in km')+'</em>':'<em>'+updateTag(w.m)+'</em>'),s.ways.includes(w.id))).join(''),!s.ways.length],
  level:()=>[team?'How much does your team do now?':'How much do you do now?',
   (metrics().every(m=>new Set(levels(m)).size===1)?'':challengeLevels[kind].map(([label,help],i)=>card(`data-level="${i}"`,'',label+' · '+metrics().map(m=>guideAmount(m,option(m).unit,levels(m)[i])).join(' + ')+' a week',help,isLevel(i))).join(''))+
   '<h3>Set your own weekly target</h3>'+metrics().map(m=>{const o=option(m),name=esc(goalMeasure(m).title),unit=guideAmount(m,o.unit,2).replace(/^2 /,'');
    return `<div class="guide-own" role="group" aria-label="${name}"><span>${name}<small>From ${fmt(o.minimum)} to ${fmt(o.maximum)} ${unit}</small></span>
    <div><button type="button" data-less="${m}" aria-label="Less, ${name}">−</button><input data-own="${m}" type="number" inputmode="decimal" min="${o.minimum}" max="${o.maximum}" step="${o.increment}" value="${target(m)}" aria-label="${name}, ${unit} a week"><button type="button" data-more="${m}" aria-label="More, ${name}">+</button></div></div>`}).join('')+
   '<p class="guide-limit" role="alert"></p><div data-live>'+live()+'</div>'],
  record:()=>['How will you record it?',
   card('data-record="phone"','sync','Automatically from my phone','Uses the activities you choose to share. You can stop at any time',s.record==='phone')+
   card('data-record="log"','member','I’ll log it myself','Add it from Log whenever you like',s.record==='log')+
   (metrics().some(m=>!phoneMeasures.has(m))?'<p>Lifting and skills are always logged by you.</p>':''),!s.record],
  people:()=>['How will you get people involved?',kickoffIdeas.map(([label,help],i)=>card(`data-idea="${i}"`,'',label,help,s.idea===i)).join('')],
  check:()=>{
   const weeks=guideWeeks(model,measures()),points=Math.round(weeks.reduce((n,w)=>n+w.share,0)*(team?100:10)*10)/10;
   const factors=[...new Set(metrics().flatMap(m=>goalMeasure(m).factors))].map(factorCaption);
   return [team?'Check your team challenge':'Check your challenge',
    `<label class="guide-name">Name<input data-goal-title maxlength="60" value="${esc(s.title||(team&&s.ways.length===1?picked()[0].label:aim().name))}"></label><small>Keep private details out of the name.</small>
    <dl><dt>${team?'Together':'Goal'}</dt><dd>${metrics().map(m=>esc(goalMeasure(m).title)+' · '+amount(m)+' a week<small>'+(team?teamUpdateTag(m):updateTag(m))+'</small>').join('<br>')}</dd>${team?`<dt>Ideas</dt><dd>${picked().map(w=>w.label).join(' · ')}</dd>`:''}
    <dt>Dates</dt><dd>${guideDate(model.eligible,true)} – ${guideDate(model.end,true)}</dd>
    <dt>Supports</dt><dd>${factors.map(esc).join(' · ')}</dd>
    <dt>Worth</dt><dd>Up to ${fmt(points)} ${team?'team ':''}points${metrics().length>1?', shared equally between activities':''}</dd></dl>
    ${weekTable(weeks,model.options)}
    <p>${model.auto?'It’s approved automatically. You can’t change it once it’s created.':'An admin will check it before it starts.'}${team?' Your whole team will see it.':''}</p>`];
  }
 };
 function draw(focus){
  const list=steps();s.step=Math.min(s.step,list.length-1);
  if(s.step&&!aim())s.step=0;
  const name=list[s.step],[title,content,blocked]=views[name]();
  const last=name==='check'||name==='ownCheck';
  box.innerHTML=`<section class="guide" aria-label="${team?'Create a team challenge':'Create your challenge'}">
  <div class="guide-progress" role="img" aria-label="Step ${s.step+1} of ${list.length}">${list.map((_,i)=>`<i class="${i<=s.step?'on':''}"></i>`).join('')}</div>
  <h2 tabindex="-1">${title}</h2>${content}
  <div class="guide-actions">${s.step?'<button type="button" class="btn ghost" data-guide-back>Back</button>':''}
  ${name==='aim'?'':`<button type="button" class="btn primary" data-guide-next ${blocked?'disabled':''}>${last?(model.auto?'Create challenge':'Send for approval'):'Next'}</button>`}</div></section>`;
  const q=a=>box.querySelectorAll('['+a+']');
  const go=n=>{s.step+=n;draw(true)};
  q('data-aim').forEach(b=>b.onclick=()=>{
   if(s.aim!==b.dataset.aim){s.aim=b.dataset.aim;s.title='';s.record='';s.custom={};s.level=1;s.ways=!mine()&&aim().ways.length===1?[aim().ways[0].id]:[]}
   go(1);
  });
  q('data-way').forEach(b=>b.onclick=()=>{
   const m=b.dataset.way;
   s.ways=s.ways.includes(m)?s.ways.filter(x=>x!==m):[...s.ways,m].slice(-3);keep('data-way',m);
  });
  q('data-level').forEach(b=>b.onclick=()=>{s.level=+b.dataset.level;s.custom={};keep('data-level',s.level)});
  // Typing updates the breakdown without redrawing, so the keyboard stays open.
  const own=()=>{
   const bad=[...q('data-own')].find(x=>{const n=x.value===''?NaN:+x.value,o=option(x.dataset.own),k=o.increment<1?10:1;return !(n>=+o.minimum&&n<=+o.maximum&&Math.abs(n*k-Math.round(n*k))<1e-6)});
   box.querySelector('.guide-limit').textContent=bad?`Choose ${bad.step<1?'a number':'a whole number'} from ${fmt(bad.min)} to ${fmt(bad.max)}.`:'';
   box.querySelector('[data-guide-next]').disabled=!!bad;
   if(!bad){for(const x of q('data-own'))s.custom[x.dataset.own]=+x.value;box.querySelector('[data-live]').innerHTML=live();q('data-level').forEach(b=>b.setAttribute('aria-pressed',isLevel(+b.dataset.level)))}
  };
  q('data-own').forEach(x=>x.oninput=own);
  for(const [attr,sign] of [['data-less',-1],['data-more',1]])q(attr).forEach(b=>b.onclick=()=>{
   const m=b.getAttribute(attr),x=box.querySelector(`[data-own="${m}"]`);x.value=tidy(m,(x.value===''?target(m):+x.value)+sign*nudge(m));own();
  });
  q('data-record').forEach(b=>b.onclick=()=>{s.record=b.dataset.record;keep('data-record',s.record)});
  q('data-idea').forEach(b=>b.onclick=()=>{s.idea=+b.dataset.idea;keep('data-idea',s.idea)});
  const ready=ok=>{box.querySelector('[data-guide-next]').disabled=!ok};
  const named=box.querySelector('[data-own-name]'),word=box.querySelector('[data-word]'),sum=box.querySelector('[data-amount]');
  const hint=()=>{const h=box.querySelector('[data-own-hint]');h.innerHTML=ownHint();h.querySelector('[data-own-switch]')?.addEventListener('click',e=>{const [a,w]=e.currentTarget.dataset.ownSwitch.split(':');Object.assign(s,{aim:a,ways:[w],title:'',record:'',custom:{},level:1,step:1});draw(true)})};
  if(named){hint();named.oninput=()=>{s.own=named.value;ready(s.own.trim().length>=3);hint()}}
  if(word)word.oninput=()=>{s.word=word.value;ready(validUnit(ownUnit(s)))};
  q('data-unit').forEach(b=>b.onclick=()=>{if(s.unit!==b.dataset.unit){s.unit=b.dataset.unit;s.amount=ownMeasures.find(m=>m[0]===s.unit)[3]}keep('data-unit',s.unit);if(s.unit==='')box.querySelector('[data-word]').focus()});
  q('data-factor').forEach(b=>b.onclick=()=>{s.factor=b.dataset.factor;keep('data-factor',s.factor)});
  const sized=()=>{const n=sum.value===''?NaN:+sum.value,ok=ownGood(n);box.querySelector('.guide-limit').textContent=ok?'':ownUnit(s)==='km'?'Choose a number of 1 or more, with up to one decimal place.':'Choose a whole number of 1 or more.';ready(ok);if(ok){s.amount=n;box.querySelector('[data-live]').innerHTML=ownLive()}};
  if(sum)sum.oninput=sized;
  q('data-own-step').forEach(b=>b.onclick=()=>{const n=+sum.value||s.amount,by=n>=1000?100:n>=100?10:n>=20?5:1;sum.value=Math.max(1,Math.min(999999,Math.round((n+b.dataset.ownStep*by)*10)/10));sized()});
  const field=box.querySelector('[data-goal-title]'),next=box.querySelector('[data-guide-next]');
  if(field)field.oninput=()=>{s.title=field.value;next.disabled=field.value.trim().length<3};
  if(next)next.onclick=()=>last&&mine()?submit({title:s.own.trim().replace(/\s+/g,' '),own:{target:s.amount,unit:ownUnit(s),factor:s.factor}}):last?submit({title:(field.value||'').trim(),measures:measures()}):go(1);
  box.querySelector('[data-guide-back]')?.addEventListener('click',()=>go(-1));
  if(focus){const h=box.querySelector('h2');h.focus({preventScroll:true});box.querySelector('.guide').scrollIntoView({block:'nearest'})}
 }
 // Redraw without losing the keyboard position.
 function keep(attr,value){draw();box.querySelector(`[${attr}="${value}"]`)?.focus({preventScroll:true})}
 draw();
}
// What to do next, shown once the challenge exists.
function guideNext(key,team){
 const s=guideMemory.get(key);
 if(!s?.aim)return '';
 if(s.aim==='own')return '';
 if(team){const [label,,message]=kickoffIdeas[s.idea],a=challengeAims.team.find(x=>x.key===s.aim),ideas=a.ways.filter(([m],i)=>s.ways.includes(m+i)).map(w=>w[1]);return `<div class="guide-next"><b>${label}</b><p>“We’ve started a team challenge: ${ideas.join(', ')}. ${message}”</p><button type="button" class="btn ghost" data-copy-kickoff>Copy message</button><span role="status" data-copied></span></div>`}
 if(s.record!=='phone')return '';
 const on=typeof backgroundSelection==='function'&&background.consent?backgroundSelection().map(r=>r.metric):[];
 return s.ways.filter(m=>phoneMeasures.has(m)).every(m=>on.includes(m))?'<p>Your phone already sends this automatically.</p>':'<div class="guide-next"><p>Choose what your phone shares so this updates automatically.</p><button type="button" class="btn ghost" data-view="review">Open Activity</button></div>';
}

const staffAvailable=()=>state.authUser&&state.workspaceAccess?.some(a=>a.active&&['workspace_admin','team_rep','organisation_admin'].includes(a.role));
// A team leader's tools stay open, as they do on their phone. Administrators keep the short session.
const leaderOnly=()=>staffAvailable()&&state.workspaceAccess.filter(a=>a.active).every(a=>a.role==='team_rep');
function staffButton(){return '<button type="button" class="btn navy" data-open-leader>Team leader →</button>'}
function memberAdmin(host,teams,initial,request,pairOnly=false){
 let team=initial,rows=[],query='',busy=false;
 const name=id=>teams.find(t=>t.id===id)?.name||'';
 const btn=(key,text,primary=false)=>`<button type="button" class="btn ${primary?'primary':'ghost'}" data-admin="${key}">${esc(text)}</button>`;
 const on=(key,fn)=>host.querySelector('[data-admin="'+key+'"]').onclick=fn;
 const options=id=>teams.map(t=>`<option value="${esc(t.id)}" ${t.id===id?'selected':''}>${esc(t.name)}</option>`).join('');
 const identity=r=>`<h3>${esc(r.name)}</h3><p>${esc(name(team))} · ${esc(r.code||'')} · ${r.active?'Active':'Disabled'}${r.leader?' · Team leader':''}</p>`;
 async function run(op='list',payload={}){
  if(busy||!host.isConnected)return;
  host.dispose?.();busy=true;host.setAttribute('aria-busy','true');host.textContent='Checking…';
  try{
   const result=await request(pairOnly&&op==='list'?'pair':op,team,payload);
   if(!host.isConnected)return;
   if(op==='list'){rows=result;list();return}
   if(result?.ok!==true)throw Error();
   if(op==='pair')host.innerHTML='<p role="status">Matched. Ask the member to tap Finish linking.</p>'+btn('done','Back to members',true);
   else if(op==='issue'){
    if(!/^[A-F0-9]{20}$/.test(result.pin))throw Error();
    host.innerHTML=`<div class="my-box">${identity(rows.find(r=>r.id===payload.id))}<p>Single use · 10 minutes</p><strong class="admin-pin">${result.pin.match(/.{4}/g).join(' ')}</strong><p>Show only to this member.</p>${btn('done','Hide code',true)}</div>`;
    const pin=host.querySelector('.admin-pin');
    const expiry=setTimeout(()=>{pin.textContent='Expired'},600000);
    host.dispose=()=>{clearTimeout(expiry);pin.textContent='';delete host.dispose};
   }else host.innerHTML='<p role="status">'+(op==='lead'?'Saved. The tools appear next time they open the app. For the website, open them again and add their website sign-in.':'Change saved.')+'</p>'+btn('done','Back to members',true);
   on('done',()=>run());
  }catch(e){
   if(!host.isConnected)return;
   host.innerHTML='<p role="alert">'+(e.message==='denied'?'Administrator access required.':'Could not confirm. Refresh the list before retrying.')+'</p>'+btn('reload','Refresh');
   on('reload',()=>run());
  }finally{busy=false;host.removeAttribute('aria-busy')}
 }
 function list(){
  host.innerHTML=`<label>Team<select id="admin-team">${options(team)}</select></label><label>Find a member<input type="search" autocomplete="off" value="${esc(query)}"></label><div id="admin-results"></div>`;
  host.querySelector('select').onchange=e=>{team=e.target.value;query='';void run()};
  function draw(){
   const box=host.querySelector('#admin-results');
   box.innerHTML=rows.map((r,i)=>(r.name+' '+(r.code||'')).toLowerCase().includes(query.toLowerCase().trim())?
    `<button class="my-line" data-person="${i}"><span><b>${esc(r.name)}</b><small>${r.leader?'Team leader · ':''}${esc(r.code||'')} · ${pairOnly?'Link phone':!r.active?'Disabled':r.linked?'Linked':r.pending?'Code issued':'No phone'}</small></span>›</button>`:'').join('')||'<p>No matching members</p>';
   box.querySelectorAll('[data-person]').forEach(b=>b.onclick=()=>edit(rows[b.dataset.person]));
  }
  host.querySelector('input').oninput=e=>{query=e.target.value;draw()};draw();
 }
 function pair(r){
  host.innerHTML=`<section class="my-box">${identity(r)}
   <form><label>Member’s four digits<input name="digits" type="text" inputmode="numeric" pattern="[0-9]{4}" required maxlength="4" autocomplete="off"></label>
   <button class="btn primary">Check phone</button></form>
   <div role="status"></div>${btn('cancel','Cancel')}</section>`;
  const form=host.querySelector('form'),status=host.querySelector('[role=status]');
  on('cancel',()=>{if(!busy)list()});
  form.onsubmit=async e=>{
   e.preventDefault();
   const pin=form.elements.digits.value;
   if(!/^[0-9]{4}$/.test(pin)||busy)return;
   busy=true;form.querySelector('button').disabled=true;
   try{
    const result=await request('pair',team,{target:r.id,pin,ticket:null});
    if(!form.isConnected)return;
    if(!result?.ticket||!/^[A-F0-9]{6}$/.test(result.label))throw Error();
    form.remove();
    status.innerHTML=`<p>Check identity and match this label on the member’s phone.</p><strong class="admin-pin">${result.label}</strong>
     <p>Finishing on their phone replaces the existing link.</p>${btn('match','Identity and label match',true)}`;
    on('match',()=>run('pair',{target:r.id,pin,ticket:result.ticket}));
   }catch{status.textContent='Check the digits and expiry. Try again.'}
   finally{busy=false;form.querySelector('button').disabled=false}
  };
 }
 // One website sign-in per leader. The server refuses administrators and sign-ins already in use.
 async function website(r){
  if(busy)return;
  busy=true;host.textContent='Checking…';let logins;
  try{logins=await request('logins',team,{})}catch{logins=null}finally{busy=false}
  if(!host.isConnected)return;
  if(!Array.isArray(logins)){host.innerHTML='<p role="alert">Could not load website sign-ins.</p>'+btn('back','Back');on('back',()=>edit(r));return}
  logins.sort((a,b)=>(b.team===team)-(a.team===team)||a.email.localeCompare(b.email));
  host.innerHTML=`<section class="my-box">${identity(r)}
   <p>Choose the email ${esc(r.name)} uses on the KUDOS website. It gets the same team leader tools, for ${esc(name(team))} only.</p>
   <label>Website sign-in<select data-login><option value="">${r.login?'Remove '+esc(r.login):'Choose an email'}</option>${logins.map(l=>`<option value="${esc(l.id)}">${esc(l.email)}${l.team&&l.team!==team?' · now '+esc(name(l.team)):''}</option>`).join('')}</select></label>
   <p>Not listed? Create their account under Admin → Access accounts first. Admins already have these tools.</p>
   ${btn('cancel','Cancel')}${btn('confirm','Save',true)}</section>`;
  window.scrollTo(0,0);
  const pick=host.querySelector('[data-login]'),save=host.querySelector('[data-admin=confirm]');
  pick.onchange=()=>{save.disabled=!pick.value&&!r.login};pick.onchange();
  on('cancel',()=>edit(r));on('confirm',()=>run('login',{id:r.id,rev:r.rev,login:pick.value}));
 }
 function edit(r){
  if(pairOnly)return pair(r);
  const actions={rename:'Save name',move:'Move team',issue:'Link phone',revoke:'Revoke phone',disable:'Disable profile',enable:'Restore profile',lead:'Make team leader',unlead:'Remove as team leader'};
  host.innerHTML=`<section class="my-box">${identity(r)}
   <label>Name<input autocomplete="off" maxlength="100" value="${esc(r.name)}"></label>${btn('rename',actions.rename)}
   ${r.active?`<label>Team<select>${options(team)}</select></label>${btn('move',actions.move)}${btn('pair',actions.issue,true)}${btn('issue','Older app code')}${r.leader==null?'':btn(r.leader?'unlead':'lead',r.leader?actions.unlead:actions.lead)}
   ${r.leader&&r.login!==undefined?`<p>Website sign-in · ${r.login?esc(r.login):'None yet'}</p>${btn('website',r.login?'Change website sign-in':'Add website sign-in')}`:''}`:''}
   ${r.linked||r.pending?btn('revoke',actions.revoke):''}
   ${r.active?btn('disable',actions.disable):btn('enable',actions.enable)}
   <p role="alert"></p>${btn('back','Back to members')}</section>`;
  window.scrollTo(0,0);on('back',list);
  host.querySelectorAll('[data-admin]:not([data-admin=back])').forEach(b=>b.onclick=()=>{
   const op=b.dataset.admin,field=host.querySelector('input').value.trim(),dest=host.querySelector('select')?.value;
   if(op==='pair')return pair(r);
   if(op==='website')return website(r);
   if(op==='move'&&dest===team||op==='rename'&&(!field||field===r.name||/[<>]/.test(field))){
    host.querySelector('[role=alert]').textContent=op==='move'?'Choose another team.':'Enter a different valid name.';return;
   }
   const f={id:r.id,rev:r.rev};
   if(op==='move')f.team=dest;
   if(op==='rename')f.name=field;
   const warnings={move:'Move to '+name(dest)+'? This revokes phone access and may affect standings.',rename:'Change name to '+field+'?',issue:'Create a private code? Using it replaces the current phone.',revoke:'Disconnect the phone and cancel unused codes?',disable:'Hide this profile and revoke phone access? Standings may change.',enable:'Restore this profile? The member must link again.',lead:'Make team leader of '+name(team)+'? They can create and change this team’s challenges from their own phone, with no extra sign-in.',unlead:'Remove as team leader? Their phone loses the team leader tools straight away.'};
   host.innerHTML=`<section class="my-box">${identity(r)}<p>${esc(warnings[op])}</p>${btn('cancel','Cancel')}${btn('confirm',actions[op],true)}</section>`;
   window.scrollTo(0,0);on('cancel',()=>edit(r));on('confirm',()=>run(op,f));
  });
 }
 void run();
}

function openStaff(){
 if(!staffAvailable()||document.querySelector('#staff-tools'))return;
 const host=document.createElement('dialog'),actor=state.authUser.id,own=leaderOnly();
 const hidden=()=>document.hidden&&!own;
 host.id='staff-tools';host.setAttribute('aria-label','Team leader');
 document.body.append(host);host.showModal();
 async function rpc(name,args){
  if(!host.open||hidden()||state.authUser?.id!==actor)throw Error('denied');
  const {data:{session}}=await supabase.auth.getSession();
  if(!host.open||session?.user?.id!==actor)throw Error('denied');
  const {data,error}=await supabase.rpc(name,args);
  if(error)throw Error(error.code==='42501'?'denied':error.message);
  if(!host.open||hidden()||state.authUser?.id!==actor)throw Error('denied');
  return data;
 }
 const call=name=>(op,squad,payload={})=>rpc(name,{op,squad,payload});
 const api={call:call('mobile_leader'),
  members:(op,squad,payload={})=>op==='pair'?rpc('mobile_pair_staff',{squad,target:payload.target??null,pin:payload.pin??null,ticket:payload.ticket??null}):rpc('mobile_member_admin',{op,squad,payload}),templates:call('mobile_templates'),planner:call('mobile_target_planner'),
  terms:(action,payload={})=>rpc('manage_kudos_terms',{action,payload}),
  extras:args=>rpc('mobile_extra_challenge',{...args,secret:null}),logout(){}};
 api.login=()=>api.call('teams',null);
 api.phone=()=>own;
 const panel=leaderPanel(api,()=>{
  if(!host.open)return;
  host.innerHTML='<button class="btn ghost" data-dismiss>Close</button>'+panel.view();
  host.querySelector('[data-dismiss]').onclick=()=>host.close();panel.bind();host.scrollTop=0;
 });
 const hide=()=>{if(hidden())host.close()};
 document.addEventListener('visibilitychange',hide);
 const subscription=supabase.auth.onAuthStateChange((event,session)=>{
  if(event==='SIGNED_OUT'||(session&&session.user.id!==actor))host.close();
 }).data.subscription;
 host.onclose=()=>{document.removeEventListener('visibilitychange',hide);subscription.unsubscribe();panel.clear();host.remove()};
 panel.start();
}
function browserActivityAllowed(){
 try{
  const c=JSON.parse(localStorage.getItem('kudos.manual.choice'));
  return c?.scope==='manual-v2'&&c.profile===state.profileId&&c.notice===privacyVersion&&rememberedParticipant()===state.profileId;
 }catch{return false}
}
function bindPortal(){
 paintMap();
 document.querySelectorAll('[data-open-leader]').forEach(b=>b.onclick=openStaff);
 const jump=document.querySelector('[data-focus-psf]');
 if(jump)jump.onclick=()=>{mapMode=0;mapSpoke=+jump.dataset.focusPsf;paintMap();document.querySelector('#member-map').scrollIntoView({block:'center'})};
 const back=document.querySelector('[data-chart-back]');
 if(back)back.onclick=()=>history.back();
 const withdraw=document.querySelector('[data-stop-manual]');
 if(withdraw)withdraw.onclick=()=>{localStorage.removeItem('kudos.manual.choice');render()};
}

refresh();
