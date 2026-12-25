const KUDOS_REP_TOOLS_VERSION = '2026-12-25.1';

const CFG = window.KUDOS_CONFIG || {};
const SUPABASE_KEY = CFG.SUPABASE_PUBLISHABLE_KEY || CFG.SUPABASE_ANON_KEY || '';
const READY = !!(CFG.SUPABASE_URL && SUPABASE_KEY && window.supabase);

if (!READY) {
  console.info('KUDOS Rep Tools: Supabase is not configured; rep controls are disabled.');
} else {
  const db = window.KUDOS_SUPABASE || window.supabase.createClient(CFG.SUPABASE_URL, SUPABASE_KEY);

  const esc = (value = '') => String(value).replace(/[&<>'"]/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#039;',
    '"': '&quot;'
  }[c]));

  const fmt = n => Number(n || 0).toLocaleString('en-GB', { maximumFractionDigits: 2 });
  let running = false;
  let scheduled = null;

  function isRepPage() {
    const main = document.querySelector('#app main');
    if (!main) return null;
    const headings = [...main.querySelectorAll('.section-title h2, h2')];
    const found = headings.some(h => /Team leader\s*\/\s*Admin/i.test(h.textContent || ''));
    return found ? main : null;
  }

  async function getContext() {
    const { data: { session } } = await db.auth.getSession();
    const user = session?.user || null;
    if (!user) return { user: null, appUser: null, workspaceAccess: [], organisations: [], isWorkspaceAdmin: false };

    const [appUserRes, accessRes, orgRes] = await Promise.all([
      db.from('app_users').select('*').eq('auth_user_id', user.id).maybeSingle(),
      db.from('workspace_access').select('*').eq('auth_user_id', user.id).eq('active', true),
      db.from('organisations').select('id,workspace_id,parent_organisation_id,name,short_name,organisation_type,active').eq('active', true)
    ]);
    const err = [appUserRes, accessRes, orgRes].find(r => r.error)?.error;
    if (err) throw err;

    const access = accessRes.data || [];
    const legacy = appUserRes.data || null;
    const workspaceAdmin = access.find(a => a.role === 'workspace_admin');
    const orgAdmin = access.find(a => a.role === 'organisation_admin');
    const scopedRep = access.find(a => a.role === 'team_rep');
    const viewer = access.find(a => a.role === 'report_viewer');
    const managerAccess = access.filter(a => ['safety_manager','innovation_manager','recognition_manager'].includes(a.role));
    const managerTypes = managerAccess.map(a => a.role.replace('_manager',''));

    let appUser = null;
    if (legacy?.role === 'admin' || workspaceAdmin) {
      appUser = { auth_user_id:user.id, role:'admin', team_id:null, platform_role:'workspace_admin', workspace_id:workspaceAdmin?.workspace_id||null };
    } else if (legacy?.role === 'rep') appUser = legacy;
    else if (orgAdmin) appUser = { auth_user_id:user.id, role:'org_admin',team_id:null,platform_role:'organisation_admin',organisation_id:orgAdmin.organisation_id,workspace_id:orgAdmin.workspace_id };
    else if (scopedRep) appUser = { auth_user_id:user.id,role:'rep',team_id:scopedRep.team_id,platform_role:'team_rep',workspace_id:scopedRep.workspace_id };
    else if (managerAccess.length) appUser = { auth_user_id:user.id,role:'manager',team_id:null,platform_role:'contribution_manager',manager_types:managerTypes,workspace_id:managerAccess[0].workspace_id };
    else if (viewer) appUser = { auth_user_id:user.id,role:'viewer',team_id:null,platform_role:'report_viewer',organisation_id:viewer.organisation_id,workspace_id:viewer.workspace_id };

    const isWorkspaceAdmin = legacy?.role === 'admin' || Boolean(workspaceAdmin);
    return {
      user,
      appUser: appUser || null,
      workspaceAccess: access,
      organisations: orgRes.data || [],
      isWorkspaceAdmin
    };
  }

  async function getSelectedProfileContext() {
    const profileId = localStorage.getItem('kudos_profile') || '';
    if (!profileId) return null;
    const { data, error } = await db
      .from('profiles')
      .select('id,name,profile_code,team_id,active')
      .eq('id', profileId)
      .maybeSingle();
    if (error) throw error;
    return data || null;
  }

  function getActingMode(ctx) {
    if (ctx.appUser?.role === 'manager') return 'manager';
    const stored = localStorage.getItem('kudos_acting_mode_v4') || '';
    if (['admin','org_admin'].includes(ctx.appUser?.role)) {
      return ['individual','rep','admin'].includes(stored) ? stored : 'admin';
    }
    if (ctx.appUser?.role === 'rep') {
      return stored === 'individual' ? 'individual' : 'rep';
    }
    return 'individual';
  }

  function resolvedRepTeamId(ctx, profile, teams) {
    const candidate = ctx.appUser?.team_id || profile?.team_id || '';
    return teams.some(t => t.id === candidate) ? candidate : '';
  }

  function organisationWithinScope(organisationId, scopeId, organisations) {
    let current = organisations.find(o => o.id === organisationId);
    const seen = new Set();
    while (current && !seen.has(current.id)) {
      if (current.id === scopeId) return true;
      seen.add(current.id);
      current = organisations.find(o => o.id === current.parent_organisation_id);
    }
    return false;
  }

  function managementTeamsForContext(ctx, teams) {
    if (ctx.isWorkspaceAdmin || ctx.appUser?.role === 'manager') return teams;
    const orgScopes = (ctx.workspaceAccess || []).filter(a => a.active !== false && a.role === 'organisation_admin').map(a => a.organisation_id);
    const teamScopes = new Set((ctx.workspaceAccess || []).filter(a => a.active !== false && a.role === 'team_rep').map(a => a.team_id));
    if (ctx.appUser?.role === 'rep' && ctx.appUser.team_id) teamScopes.add(ctx.appUser.team_id);
    return teams.filter(t =>
      teamScopes.has(t.id) ||
      orgScopes.some(orgId => organisationWithinScope(t.organisation_id, orgId, ctx.organisations || []))
    );
  }

  function hideCoreRepPage(main) {
    [...main.children].forEach(el => {
      if (el.id === 'kudos-rep-tools') return;
      el.style.display = 'none';
      el.setAttribute('data-kudos-core-rep-hidden', 'true');
    });
  }

  function modeLabel(mode) {
    if (mode === 'admin') return 'Administrator';
    if (mode === 'rep') return 'Team leader';
    return 'Individual';
  }

  function actingModeBar(ctx, profile, teams, mode, repTeamId) {
    const repTeam = teams.find(t => t.id === repTeamId);
    const buttons = [
      `<button class="btn ${mode==='individual'?'primary':'ghost'} acting-mode-btn" data-kudos-acting-mode="individual">Individual</button>`,
      `<button class="btn ${mode==='rep'?'primary':'ghost'} acting-mode-btn" data-kudos-acting-mode="rep" ${repTeamId?'':'disabled'}>Team leader</button>`,
      ['admin','org_admin'].includes(ctx.appUser?.role)
        ? `<button class="btn ${mode==='admin'?'primary':'ghost'} acting-mode-btn" data-kudos-acting-mode="admin">${ctx.appUser?.role==='org_admin'?'Organisation Admin':'Admin'}</button>`
        : ''
    ].join('');

    let context = '';
    if (mode === 'individual') {
      context = profile
        ? `Normal KUDOS member view • ${esc(profile.name)} • ${esc(teams.find(t=>t.id===profile.team_id)?.name || 'Team')}`
        : 'Normal KUDOS member view • choose an individual profile from the profile button.';
    } else if (mode === 'rep') {
      context = repTeam
        ? `Team leader view • ${esc(repTeam.name)}`
        : 'No team is assigned. An Admin can set the team in Access accounts.';
    } else {
      context = 'Global Administrator context • not tied to your individual profile or team.';
    }

    return `
      <div class="card acting-shell">
        <div class="acting-head">
          <div>
            <h2 style="margin:0">Acting as: ${esc(modeLabel(mode))}</h2>
            <div class="acting-modes">${buttons}</div>
            <div class="acting-context">${context}</div>
          </div>
          <div class="mode-actions">
            ${mode!=='individual' ? `<button class="btn navy" data-kudos-create-challenge>Create challenge</button>` : ''}
            <button class="btn ghost" data-kudos-signout>Sign out</button>
          </div>
        </div>
      </div>
    `;
  }

  async function getTeams() {
    const { data, error } = await db
      .from('teams')
      .select('id,name,nickname,display_order,active,workspace_id,organisation_id')
      .eq('active', true)
      .order('display_order')
      .order('name');
    if (error) throw error;
    return (data || []).map(t => ({
      ...t,
      canonical_name: t.name,
      name: t.nickname && t.nickname !== t.name ? `${t.name} — ${t.nickname}` : t.name
    }));
  }

  async function loadPlatformAdminData() {
    const [workspaceRes, orgRes, accessRes, directoryRes] = await Promise.all([
      db.from('workspaces').select('*').eq('slug','chf-performance').maybeSingle(),
      db.from('organisations').select('*').order('display_order').order('name'),
      db.from('workspace_access').select('*').eq('active', true).order('created_at'),
      db.from('access_directory').select('*').order('email')
    ]);
    const err = [workspaceRes, orgRes, accessRes, directoryRes].find(r => r.error)?.error;
    if (err) throw err;
    return {
      workspace: workspaceRes.data || null,
      organisations: orgRes.data || [],
      access: accessRes.data || [],
      directory: directoryRes.data || []
    };
  }

  function platformSlug(value) {
    return String(value || '')
      .trim()
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80);
  }

  // One active administration section at a time; preserve all existing controls
  // in the DOM so their established event handlers continue to work unchanged.

  function renderNotificationRoutingSection() {
    const types=[
      ['safety','Flight Safety','Emails contain the full Flight Safety report, contributor details and reference.'],
      ['rewards','Recognition','Emails contain the person recognised, the full reason and contributor details.'],
      ['innovation','Innovation','Emails contain the complete idea, title, description and contributor details.']
    ];
    return `
      <div class="section-title"><h2>Contribution notifications</h2>
        <p>Manage alert recipients without adding people to the Netlify hosting team</p></div>
      <div class="card rep-tool-card">
        <h3 style="margin-top:0">Delivery readiness</h3>
        <div id="kudos-notify-readiness" class="notice" aria-live="polite">Checking the email configuration…</div>
         <button type="button" id="kudos-notify-refresh" class="btn ghost compact" style="margin-top:10px">Refresh live recipients and delivery status</button>
        <p class="help" style="margin-top:9px">Emails now include the complete submission, including names, narratives and references. The email is HTML with KUDOS branding and a full plain-text alternative. Test emails use clearly marked example details. Flight Safety reporting must still follow authorised procedures.</p>
      </div>
      <div class="card rep-tool-card">
        <h3 style="margin-top:0">Recipient routing</h3>
        <p class="help">One address per line, or separate addresses with commas. Maximum 20 addresses per category. Changes take effect for future verified submissions.</p>
        <form id="kudos-notification-routes-form">
          ${types.map(([id,label,help])=>`
            <div class="field" style="margin-bottom:16px">
              <label for="kudos-route-${id}">${label} recipients</label>
              <textarea id="kudos-route-${id}" data-kudos-route="${id}" rows="3"
                placeholder="recipient@mod.gov.uk" autocapitalize="none" spellcheck="false"></textarea>
              <div class="help">${help}</div>
              <button class="btn ghost compact" type="button" data-kudos-notify-test="${id}" disabled>Send test notification</button>
              <div class="help" data-kudos-notify-availability="${id}" aria-live="polite">Checking saved recipients…</div>
            </div>
          `).join('')}
          <button type="submit" class="btn primary" id="kudos-notify-save" disabled>Save notification recipients</button>
        </form>
        <div id="kudos-notify-save-status" class="rep-tool-status" role="status" aria-live="polite"></div>
      </div>
      <div class="card rep-tool-card">
        <h3 style="margin-top:0">Latest delivery checks</h3>
        <div id="kudos-notify-last-status" class="help">No delivery information loaded.</div>
        <p class="help" style="margin-top:9px">Notifications run only after Netlify verifies a submission. The sender requires SMTP credentials in Netlify Functions and KUDOS_EMAIL_DELIVERY_ENABLED=true. You cannot configure sender credentials in this browser.</p>
      </div>`;
  }

  async function bindNotificationRouting(root, legacyRoutes) {
    const form=root.querySelector('#kudos-notification-routes-form');
    if(!form)return;
    const readiness=root.querySelector('#kudos-notify-readiness');
    const saveStatus=root.querySelector('#kudos-notify-save-status');
    const lastStatus=root.querySelector('#kudos-notify-last-status');
    const saveBtn=root.querySelector('#kudos-notify-save');
    const refreshBtn=root.querySelector('#kudos-notify-refresh');
    const types=['safety','rewards','innovation'];
    const legacy=Object.fromEntries((legacyRoutes||[]).map(x=>[x.contribution_type,x.recipients||[]]));
    const field=type=>root.querySelector('[data-kudos-route="'+type+'"]');
    let ready=false;
    let hasUnsavedRecipientEdits=false;
    let lastSuccessfulRefresh=0;
    let refreshInProgress=false;
    for(const box of root.querySelectorAll('[data-kudos-route]')){
      box.addEventListener('input',()=>{hasUnsavedRecipientEdits=true;});
    }
    const showStatus=(message,error=false)=>{
      if(saveStatus)saveStatus.textContent=(error?'Error: ':'')+message;
    };
    const addresses=value=>{
      const values=String(value||'').split(/[\n,;]+/).map(s=>s.trim().toLowerCase()).filter(Boolean);
      if(values.length>20)throw new Error('Maximum 20 addresses per category.');
      if(values.some(email=>email.length>254||!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email)))
        throw new Error('Enter valid email addresses, separated by new lines or commas.');
      return [...new Set(values)];
    };
    const routeData=()=>Object.fromEntries(types.map(type=>[type,addresses(field(type)?.value)]));
    async function request(method,body){
      const {data:{session},error}=await db.auth.getSession();
      if(error||!session?.access_token)throw new Error('Please sign in as Workspace Admin again.');
      // Cache-bust each GET: older KUDOS service workers mistakenly cached
      // authenticated responses and replayed obsolete PAUSED / 1-1-2 values.
      const endpoint=method==='GET'
        ? '/api/contribution-routing?live='+encodeURIComponent(String(Date.now()))
        : '/api/contribution-routing';
      const response=await fetch(endpoint,{
        method,
        cache:'no-store',
        headers:{
          'authorization':'Bearer '+session.access_token,
          'cache-control':'no-store',
          'pragma':'no-cache',
          ...(body?{'content-type':'application/json'}:{})
        },...(body?{body:JSON.stringify(body)}:{})
      });
      let result={};
      try{result=await response.json();}catch{}
      if(!response.ok)throw new Error(result?.error||'Notification service HTTP '+response.status);
      return result;
    }
    const display=data=>{
      ready=Boolean(data.deliveryEnabled);
      if(readiness)readiness.textContent=ready
        ? 'READY — new contributions send full-detail KUDOS-branded HTML emails.'
        : (data.smtpConfigured
          ? 'PAUSED — the SMTP service is configured, but delivery has not been approved and enabled.'
          : 'NOT CONFIGURED — recipient lists can be saved, but no email will be sent until an approved SMTP service is connected.');
      root.querySelectorAll('[data-kudos-notify-test]').forEach(btn=>{
        const type=btn.dataset.kudosNotifyTest;
        const count=Array.isArray(data.routes?.[type])?data.routes[type].length:0;
        // Do not grey out the test because recipients are missing: explain how
        // to resolve it, and allow a click to import the existing approved list.
        btn.disabled=!data.smtpConfigured;
        const info=root.querySelector('[data-kudos-notify-availability="'+type+'"]');
        if(info)info.textContent=count
          ? count+' saved recipient'+(count===1?'':'s')+' ready for a branded sample HTML test.'
          : (Array.isArray(legacy[type])&&legacy[type].length
            ? 'No active recipients in this category. Send test will restore the previously saved recipient list before testing.'
            : 'No recipients saved. Enter an email address above; Send test will save it first.');
      });
      if(lastStatus){
        const displayNames={safety:'Flight Safety',rewards:'Recognition',innovation:'Innovation'};
        const smoke=data.smokeTest;
        const statusMessages={
          accepted_by_smtp:'Amazon SES accepted the test message (inbox arrival still needs confirmation).',
          smtp_failed:'SES test failed. Check SMTP credentials, sender identity and IAM permissions.',
          missing_configuration:'SES test could not run because a setting was missing.',
          started:'SES connection test began; no delivery confirmation is available.'
        };
        lastStatus.innerHTML=types.map(type=>{
          const record=data.health?.[type]||{};
          const kind=String(record.lastResult||'No delivery attempt recorded').replace(/_/g,' ');
          const date=record.lastAttemptAt||record.lastTestAt||'';
          return '<div style="padding:5px 0"><strong>'+esc(displayNames[type])+':</strong> '+
            esc(kind)+(date?' — '+esc(new Date(date).toLocaleString('en-GB')):'')+'</div>';
        }).join('')+(smoke?'<div style="padding:8px 0"><strong>SES connection test:</strong> '+
          esc(statusMessages[smoke.status]||'No confirmed delivery status')+'</div>':'');
      }
    };
    async function refreshLiveSettings(manual=false){
      if(!root.isConnected || refreshInProgress)return;
      if(hasUnsavedRecipientEdits){
        if(!manual)return;
        if(!window.confirm('Discard unsaved edits and reload the latest recipients?'))return;
      }
      refreshInProgress=true;
      if(refreshBtn){
        refreshBtn.disabled=true;
        refreshBtn.textContent='Refreshing live settings…';
      }
      try{
        const response=await request('GET');
        const initial=response.routesSaved?response.routes:legacy;
        for(const type of types)
          if(field(type))field(type).value=(initial?.[type]||[]).join('\n');
        hasUnsavedRecipientEdits=false;
        lastSuccessfulRefresh=Date.now();
        const counts=types.map(type=>(initial?.[type]||[]).length);
        display(response);
        if(saveBtn)saveBtn.disabled=false;
        showStatus('Confirmed live server recipients — Flight Safety: '+counts[0]+
          ', Recognition: '+counts[1]+', Innovation: '+counts[2]+
          '. Delivery: '+(response.deliveryEnabled?'READY':'PAUSED')+'.');
      }catch(error){
        if(readiness)readiness.textContent='Unable to load live notification routing: '+(error.message||error);
        showStatus('Live settings could not be loaded: '+(error.message||error)+
          '. Use Refresh live recipients to retry.',true);
      }finally{
        refreshInProgress=false;
        if(refreshBtn){
          refreshBtn.disabled=false;
          refreshBtn.textContent='Refresh live recipients and delivery status';
        }
      }
    }
    refreshBtn?.addEventListener('click',()=>{void refreshLiveSettings(true);});
    const onReturn=()=>{
      if(!root.isConnected){
        window.removeEventListener('focus',onReturn);
        document.removeEventListener('visibilitychange',onReturn);
        return;
      }
      if(!document.hidden && Date.now()-lastSuccessfulRefresh>10000)
        void refreshLiveSettings(false);
    };
    window.addEventListener('focus',onReturn);
    document.addEventListener('visibilitychange',onReturn);
    void refreshLiveSettings(false);

    form.addEventListener('submit',async event=>{
      event.preventDefault();
      try{
        if(saveBtn)saveBtn.disabled=true;
        const routes=routeData();
        const saved=await request('POST',{action:'save',routes});
        hasUnsavedRecipientEdits=false;
        lastSuccessfulRefresh=Date.now();
        display(saved);
        showStatus('Recipients saved for future verified contributions.'+
          (saved.deliveryEnabled?' Sending is enabled.':' Sending remains disabled until an approved SMTP service is configured.'));
        // Keep the existing SQL settings in sync for audit and older admin tooling.
        const {data:{session}}=await db.auth.getSession();
        const mirror=types.map(type=>({contribution_type:type,recipients:routes[type],updated_by:session?.user?.id||null,updated_at:new Date().toISOString()}));
        const {error}=await db.from('contribution_email_routes').upsert(mirror,{onConflict:'contribution_type'});
        if(error)showStatus('Delivery routes saved, but the legacy settings mirror could not be updated: '+error.message,true);
      }catch(error){showStatus(String(error?.message||error),true);}
      finally{if(saveBtn)saveBtn.disabled=false;}
    });
    root.querySelectorAll('[data-kudos-notify-test]').forEach(btn=>btn.addEventListener('click',async()=>{
      btn.disabled=true;
      try{
        const type=btn.dataset.kudosNotifyTest;
        const current=await request('GET');
        if(!(current.routes?.[type]||[]).length){
          // Existing SQL recipients are a safe fallback when an older Netlify
          // Blobs route was empty; never send to an arbitrary invisible address.
          const typed=addresses(field(type)?.value);
          const previous=addresses((legacy[type]||[]).join('\n'));
          const recipients=typed.length?typed:previous;
          if(!recipients.length)throw new Error(
            'No recipients are configured for '+type+'. Enter an email address in the box above and try again.'
          );
          const updated=Object.fromEntries(types.map(key=>[key,current.routes?.[key]||[]]));
          updated[type]=recipients;
          await request('POST',{action:'save',routes:updated});
          field(type).value=recipients.join('\n');
          // Retain the recipient mirror for existing administration tools.
          const {data:{session}}=await db.auth.getSession();
          const {error:mirrorError}=await db.from('contribution_email_routes').upsert(
            [{contribution_type:type,recipients,updated_by:session?.user?.id||null,updated_at:new Date().toISOString()}],
            {onConflict:'contribution_type'}
          );
          if(mirrorError)console.warn('KUDOS recipient mirror not updated');
        }
        const result=await request('POST',{action:'test',type});
        showStatus('Amazon SES accepted a KUDOS-branded sample HTML test email for '+result.recipientCount+
          ' recipient(s). Please check the inbox to confirm the layout.');
        display(await request('GET'));
      }catch(error){showStatus('Test not sent: '+String(error?.message||error),true);}
      finally{
        try {
          const current=await request('GET');
          display(current);
        } catch {btn.disabled=true;}
      }
    }));
  }

  function kudosAdminSections(globalAdmin, accountAdmin, repMode=false) {
    if(repMode) {
      // Only the controls that were already available in Team leader mode.
      return [
        {id:'overview',label:'Overview',icon:'⌂',description:'Choose a team management area'},
        {id:'teams',label:'Teams',icon:'♧',description:'Team details and member phone linking'},
        {id:'challenges',label:'Challenges',icon:'◎',description:'Your team challenges'},
        {id:'moderation',label:'Moderation',icon:'⚑',description:'Review and moderate your team entries'},
        {id:'contributions',label:'Contributions',icon:'★',description:'Safety, Innovation and Recognition updates and Excel exports'},
        {id:'points',label:'KUDOS points',icon:'＋',description:'Team-scoped audited point deductions'}
      ];
    }
    const tabs=[
      {id:'overview',label:'Overview',icon:'⌂',description:'Choose a management area'},
      ...(globalAdmin?[{id:'displays',label:'TV setup',icon:'▣',description:'Copy the installer link and check Fire OS or Vega OS instructions'}]:[]),
      ...(globalAdmin?[{id:'structure',label:'Organisation',icon:'▦',description:'Organisation hierarchy and scoped platform roles'}]:[]),
      {id:'teams',label:'Teams',icon:'♧',description:'Team names and identities'},
      ...(globalAdmin?[{id:'terms',label:'Terms & standings',icon:'▤',description:'Plan the next term and view archived scores'}]:[]),
      {id:'challenges',label:'Challenges',icon:'◎',description:'Create, edit and remove challenges'},
      {id:'moderation',label:'Moderation',icon:'⚑',description:'Review, edit and delete logged entries'},
      {id:'contributions',label:'Contributions',icon:'★',description:'Safety, Innovation and Recognition follow-ups and exports'},
      ...(accountAdmin?[{id:'notifications',label:'Notifications',icon:'✉',description:'Manage email recipients and test alert delivery'}]:[]),
      {id:'points',label:'KUDOS points',icon:'＋',description:'Audited point additions and deductions'},
      {id:'profiles',label:'Profiles',icon:'♙',description:'Find and manage member profiles'},
      ...(accountAdmin?[{id:'access',label:'Access',icon:'⚿',description:'Management accounts, permissions and audit'}]:[])
    ];
    return tabs;
  }

  function tvDownloads() {
    return `
      <div class="section-title"><h2>TV setup</h2><p>Check Settings → My Fire TV → About on each stick before installing.</p></div>
      <div class="card">
        <h3>Fire OS 6 or later · KUDOS Display 1.0</h3>
        <p>Open live Reports full screen with automatic refresh about once a minute. Use an approved display where names and scores can be shown.</p>
        <div class="actions">
          <a class="btn navy" download="KUDOS-Display.apk" href="https://chfkudos.netlify.app/tv.apk">Download Fire OS APK</a>
          <button class="btn ghost" type="button" data-copy-tv>Copy installer link</button>
        </div>
        <div class="field"><label for="tv-link">Public installer link</label>
          <input id="tv-link" readonly value="https://chfkudos.netlify.app/tv.apk">
          <span class="help" role="status" data-tv-status></span>
        </div>
        <h3>Install at another location</h3>
        <ol style="padding-left:1.3em;line-height:1.6">
          <li>Send the link to someone at the screen. They can enter it in Downloader on the Fire Stick without signing in to Admin.</li>
          <li>If permitted, allow Downloader to install unknown apps, confirm installation, then turn that permission off.</li>
          <li>Open KUDOS Display. Check the refresh time advances and leave it running past the usual standby time. Select reloads and Back exits.</li>
        </ol>
        <p class="help">The app requests that Fire OS stay awake. Check the TV’s own sleep timer if the picture goes blank.</p>
        <details><summary>Verify installer (SHA-256)</summary><code style="overflow-wrap:anywhere">8f441e2bbc0b534705b72699e86cca8af1eb3d4006b5a23ff2d1f013021546d0</code></details>
      </div>
      <div class="card">
        <h3>Vega OS · Separate installation</h3>
        <p>Vega sticks cannot install the Fire OS APK. A Vega test build needs Amazon’s developer tools or distribution through Amazon. Vega does not offer a keep-awake control for this dashboard.</p>
        <a href="https://developer.amazon.com/docs/vega/latest/run-apps" target="_blank" rel="noopener noreferrer">Amazon’s Vega testing guide ↗</a>
      </div>`;
  }

  function bindTVDownloads(root) {
    const button = root.querySelector('[data-copy-tv]');
    if(!button) return;
    button.addEventListener('click', async () => {
      const link = root.querySelector('#tv-link');
      const status = root.querySelector('[data-tv-status]');
      try {
        await navigator.clipboard.writeText(link.value);
        status.textContent = 'Installer link copied.';
      } catch {
        link.focus();
        link.select();
        status.textContent = 'Copy the selected link to share it.';
      }
    });
  }

  function kudosAdminPanel(id, content) {
    const back = id === 'overview' ? '' : `
      <div class="kudos-admin-breadcrumb">
        <button type="button" class="btn ghost kudos-admin-back" data-kudos-admin-back>← Back to overview</button>
      </div>`;
    return `<section class="kudos-admin-panel" id="kudos-admin-panel-${id}" data-kudos-admin-panel="${id}"
      role="region" aria-label="${esc(id === 'overview' ? 'Administration overview' : id)}" hidden>
      ${back}${content}</section>`;
  }

  function kudosAdminOverview(tabs, globalAdmin, repMode=false) {
    const shortcuts=tabs.filter(t=>t.id!=='overview').map(tab=>`
      <button class="kudos-admin-shortcut" type="button" data-kudos-admin-tab="${tab.id}">
        <span class="kudos-admin-shortcut-icon" aria-hidden="true">${tab.icon}</span>
        <span><strong>${esc(tab.label)}</strong><small>${esc(tab.description)}</small></span>
        <span class="kudos-admin-shortcut-chevron" aria-hidden="true">›</span>
      </button>`).join('');
    return `
      <div class="card kudos-admin-intro">
        <h3>${repMode ? 'Team leader overview' : 'Administration overview'}</h3>
        <p>Select an area below to manage ${repMode ? 'your team' : 'KUDOS'}. Use Back to overview to choose another section.</p>
        <div class="kudos-admin-shortcut-grid">
          ${globalAdmin && !repMode ? `<a class="kudos-admin-shortcut" href="./tv.apk" download="KUDOS-Display.apk" style="text-decoration:none">
            <span class="kudos-admin-shortcut-icon" aria-hidden="true">↓</span>
            <span><strong>Download KUDOS Display</strong><small>Fire OS 6 or later · APK · 45 KB</small></span>
          </a>` : ''}
          ${shortcuts}
        </div>
        ${globalAdmin?`<a class="btn navy kudos-admin-weekly-link" href="./engagement.html">Open Thursday weekly engagement report</a>`:''}
      </div>`;
  }

  function bindKudosAdminOverview(root, tabs) {
    const allowed = new Set(tabs.map(tab => tab.id));
    const heading = root.querySelector('.rep-tools-head');
    const show = (key, shouldScroll = false) => {
      const chosen = allowed.has(key) ? key : 'overview';
      root.querySelectorAll('[data-kudos-admin-panel]').forEach(panel => {
        panel.hidden = panel.dataset.kudosAdminPanel !== chosen;
      });
      if (shouldScroll) {
        (heading || root.querySelector('#kudos-admin-panel-' + chosen))
          ?.scrollIntoView?.({behavior:'smooth',block:'start'});
      }
    };
    root.querySelectorAll('.kudos-admin-shortcut[data-kudos-admin-tab]').forEach(button => {
      button.addEventListener('click', () => show(button.dataset.kudosAdminTab,true));
    });
    root.querySelectorAll('[data-kudos-admin-back]').forEach(button => {
      button.addEventListener('click', () => show('overview',true));
    });
    // Every new Admin visit opens the overview rather than restoring an old tab.
    show('overview');
  }

  function renderPlatformOrganisationSection(platform, teams) {
    if (!platform?.workspace) return '';
    const orgMap = Object.fromEntries(platform.organisations.map(o => [o.id, o]));
    const counts = {};
    teams.forEach(t => { counts[t.organisation_id] = (counts[t.organisation_id] || 0) + 1; });

    const rows = platform.organisations.map(o => `
      <tr>
        <td><strong>${esc(o.name)}</strong><div class="help">${esc(o.short_name || '')}</div></td>
        <td>${esc(o.organisation_type)}</td>
        <td>${esc(orgMap[o.parent_organisation_id]?.short_name || orgMap[o.parent_organisation_id]?.name || '—')}</td>
        <td class="num">${counts[o.id] || 0}</td>
      </tr>
    `).join('');

    const parentOptions = platform.organisations.map(o =>
      `<option value="${esc(o.id)}">${esc(o.short_name || o.name)} — ${esc(o.organisation_type)}</option>`
    ).join('');

    const unitOptions = platform.organisations
      .filter(o => ['unit','department','group','network','force'].includes(o.organisation_type))
      .map(o => `<option value="${esc(o.id)}">${esc(o.short_name || o.name)}</option>`)
      .join('');

    const roleCounts = platform.access.reduce((acc,a)=>{
      acc[a.role]=(acc[a.role]||0)+1;
      return acc;
    },{});

    return `
      <div class="section-title"><h2>KUDOS platform structure</h2><p>${esc(platform.workspace.name)} • organisation hierarchy and scoped access foundation</p></div>

      <div class="card rep-tool-card">
        <div class="admin-access-grid">
          <div class="admin-access-metric"><b>${platform.organisations.length}</b><span>Organisations</span></div>
          <div class="admin-access-metric"><b>${teams.length}</b><span>Teams</span></div>
          <div class="admin-access-metric"><b>${roleCounts.workspace_admin || 0}</b><span>Workspace admins</span></div>
          <div class="admin-access-metric"><b>${roleCounts.team_rep || 0}</b><span>Team leaders</span></div>
        </div>
        <div class="notice">The hierarchy is now separate from team identity. 846, 845, 847 and CHF HQ can each contain their own teams, while higher-level reporting can roll up through CHF and FAA.</div>
        <div class="table-wrap" style="margin-top:12px">
          <table class="rep-tool-table">
            <thead><tr><th>Organisation</th><th>Type</th><th>Parent</th><th>Teams</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>

      <div class="grid two" style="margin-top:14px">
        <div class="card rep-tool-card">
          <h3 style="margin-top:0">Add organisation</h3>
          <form id="kudos-platform-org-form">
            <div class="field"><label>Parent</label><select name="parent_organisation_id" required><option value="">Choose parent…</option>${parentOptions}</select></div>
            <div class="grid two">
              <div class="field"><label>Name</label><input name="name" required maxlength="160" placeholder="e.g. 848 Naval Air Squadron"></div>
              <div class="field"><label>Short name</label><input name="short_name" required maxlength="60" placeholder="e.g. 848 NAS"></div>
            </div>
            <div class="grid two">
              <div class="field"><label>Type</label><select name="organisation_type" required>
                <option value="unit">Unit</option>
                <option value="department">Department</option>
                <option value="group">Group</option>
                <option value="network">Network</option>
                <option value="force">Force</option>
                <option value="other">Other</option>
              </select></div>
              <div class="field"><label>Display order</label><input name="display_order" type="number" step="1" value="50"></div>
            </div>
            <button class="btn navy" type="submit">Add organisation</button>
          </form>
        </div>

        <div class="card rep-tool-card">
          <h3 style="margin-top:0">Add team</h3>
          <form id="kudos-platform-team-form">
            <div class="field"><label>Organisation</label><select name="organisation_id" required><option value="">Choose organisation…</option>${unitOptions}</select></div>
            <div class="grid two">
              <div class="field"><label>Permanent team identity</label><input name="name" required maxlength="100" placeholder="e.g. Team 1"></div>
              <div class="field"><label>Display name <span class="help">optional</span></label><input name="nickname" maxlength="100" placeholder="e.g. Buccaneer"></div>
            </div>
            <div class="field"><label>Display order</label><input name="display_order" type="number" step="1" value="1"></div>
            <button class="btn navy" type="submit">Add team</button>
          </form>
        </div>
      </div>
      <div class="section-title" style="margin-top:22px"><h2>Scoped platform access</h2><p>Assign management or reporting scope without giving global access</p></div>
      <div class="card rep-tool-card">
        <form id="kudos-platform-access-form" class="admin-invite-form">
          <div class="field"><label>Account</label><select name="auth_user_id" required>
            <option value="">Choose account…</option>
            ${platform.directory.map(d=>`<option value="${esc(d.auth_user_id)}">${esc(d.email)}</option>`).join('')}
          </select></div>
          <div class="field"><label>Role</label><select name="role" id="kudos-platform-access-role" required>
            <option value="team_rep">Team leader</option>
            <option value="organisation_admin">Organisation Admin</option>
            <option value="workspace_admin">Workspace Admin</option>
            <option value="safety_manager">Safety Manager</option>
            <option value="innovation_manager">Innovation Manager</option>
            <option value="recognition_manager">Recognition Manager</option>
          </select></div>
          <div class="field"><label>Organisation</label><select name="organisation_id" id="kudos-platform-access-org">
            <option value="">Choose organisation…</option>${parentOptions}
          </select></div>
          <div class="field"><label>Team</label><select name="team_id" id="kudos-platform-access-team">
            <option value="">Choose team…</option>
            ${teams.map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}
          </select></div>
          <button class="btn navy" type="submit">Add scope</button>
        </form>
        <div class="help" style="margin-top:10px">Workspace Admin = all CHF Performance data. Organisation Admin = selected organisation and all child units. Team leader = selected team only. Report Viewer = read-only reporting scope.</div>
      </div>

      <div class="card rep-tool-card admin-scroll-card">
        <div class="table-wrap">
          <table class="rep-tool-table">
            <thead><tr><th>Account</th><th>Role</th><th>Scope</th><th></th></tr></thead>
            <tbody>${platform.access.map(a=>{
              const email=platform.directory.find(d=>d.auth_user_id===a.auth_user_id)?.email || a.auth_user_id;
              const scope=a.team_id
                ? (teams.find(t=>t.id===a.team_id)?.name || 'Team')
                : a.organisation_id
                  ? (orgMap[a.organisation_id]?.short_name || orgMap[a.organisation_id]?.name || 'Organisation')
                  : platform.workspace.name;
              return `<tr>
                <td><strong>${esc(email)}</strong></td>
                <td>${esc(a.role.replaceAll('_',' '))}</td>
                <td>${esc(scope)}</td>
                <td class="num"><button class="btn danger compact rep-tool-danger" data-remove-platform-access="${esc(a.id)}">Remove</button></td>
              </tr>`;
            }).join('') || '<tr><td colspan="4"><div class="empty compact-empty">No scoped access records.</div></td></tr>'}</tbody>
          </table>
        </div>
      </div>
      <div id="kudos-platform-status" class="rep-tool-status"></div>
    `;
  }

  async function savePlatformAccess(platform, form) {
    if (!platform?.workspace?.id) throw new Error('CHF Performance workspace was not found.');
    const fd = new FormData(form);
    const authUserId = String(fd.get('auth_user_id') || '').trim();
    const role = String(fd.get('role') || '').trim();
    const organisationId = String(fd.get('organisation_id') || '').trim() || null;
    const teamId = String(fd.get('team_id') || '').trim() || null;
    if (!authUserId) throw new Error('Choose an account.');
    if (!['workspace_admin','organisation_admin','team_rep','report_viewer','safety_manager','innovation_manager','recognition_manager'].includes(role)) throw new Error('Choose a valid platform role.');
    if (role === 'team_rep' && !teamId) throw new Error('Choose a team for a Team leader.');
    if (['organisation_admin','report_viewer'].includes(role) && !organisationId) throw new Error('Choose an organisation for this role.');
    const record = {
      auth_user_id: authUserId,
      workspace_id: platform.workspace.id,
      role,
      organisation_id: ['organisation_admin','report_viewer'].includes(role) ? organisationId : null,
      team_id: role === 'team_rep' ? teamId : null,
      active: true,
      updated_at: new Date().toISOString()
    };
    const { error } = await db.from('workspace_access').insert(record);
    if (error) {
      if (error.code === '23505') throw new Error('That account already has this access scope.');
      throw error;
    }
  }

  async function removePlatformAccess(id) {
    const { error } = await db.from('workspace_access').delete().eq('id', id);
    if (error) throw error;
  }

  async function createPlatformOrganisation(platform, form) {
    if (!platform?.workspace?.id) throw new Error('CHF Performance workspace was not found.');
    const fd = new FormData(form);
    const name = String(fd.get('name') || '').trim();
    const shortName = String(fd.get('short_name') || '').trim();
    const parentId = String(fd.get('parent_organisation_id') || '').trim();
    const type = String(fd.get('organisation_type') || 'unit').trim();
    const order = Number(fd.get('display_order') || 0);
    if (!name || !shortName || !parentId) throw new Error('Complete the organisation name, short name and parent.');
    const slug = platformSlug(shortName || name);
    const { error } = await db.from('organisations').insert({
      workspace_id: platform.workspace.id,
      parent_organisation_id: parentId,
      slug,
      name,
      short_name: shortName,
      organisation_type: type,
      display_order: Number.isFinite(order) ? order : 0,
      active: true
    });
    if (error) throw error;
  }

  async function createPlatformTeam(platform, form) {
    if (!platform?.workspace?.id) throw new Error('CHF Performance workspace was not found.');
    const fd = new FormData(form);
    const organisationId = String(fd.get('organisation_id') || '').trim();
    const name = String(fd.get('name') || '').trim();
    const nickname = String(fd.get('nickname') || '').trim();
    const order = Number(fd.get('display_order') || 0);
    if (!organisationId || !name) throw new Error('Choose an organisation and enter the permanent team identity.');
    const { error } = await db.from('teams').insert({
      workspace_id: platform.workspace.id,
      organisation_id: organisationId,
      name,
      nickname,
      display_order: Number.isFinite(order) ? order : 0,
      active: true
    });
    if (error) throw error;
  }

  async function loadTeamData(teamId) {
    const [profilesRes, challengesRes, scoresRes, adjustmentsRes] = await Promise.all([
      db.from('profiles').select('id,name,profile_code,team_id,active').eq('team_id', teamId).eq('active', true).order('name'),
      db.from('challenges').select('id,title,description,target,unit,source_type,start_date,end_date,active,team_id,challenge_group_id,mobile_metric,mobile_min,mobile_max').eq('team_id', teamId).eq('active', true).order('start_date'),
      db.from('profile_scores').select('profile_id,name,team_id,kudos_score,adjustment_points').eq('team_id', teamId).order('name'),
      db.from('kudos_point_adjustments').select('id,profile_id,team_id,points_delta,reason,created_at,created_by').eq('team_id', teamId).order('created_at', { ascending: false })
    ]);

    const firstError = [profilesRes, challengesRes, scoresRes, adjustmentsRes].find(r => r.error)?.error;
    if (firstError) throw firstError;

    const profiles = profilesRes.data || [];
    const challenges = challengesRes.data || [];
    const profileIds = profiles.map(p => p.id);

    let progress = [], recognition = [], innovation = [], safety = [];

    if (profileIds.length) {
      const [pRes, rRes, iRes, sRes] = await Promise.all([
        db.from('progress_entries').select('*').in('profile_id', profileIds).order('created_at', { ascending: false }),
        db.from('recognition_entries').select('*').in('submitter_profile_id', profileIds).order('created_at', { ascending: false }),
        db.from('innovation_entries').select('*').in('profile_id', profileIds).order('created_at', { ascending: false }),
        db.from('safety_entries').select('*').in('profile_id', profileIds).order('created_at', { ascending: false })
      ]);
      const entryError = [pRes, rRes, iRes, sRes].find(r => r.error)?.error;
      if (entryError) throw entryError;
      progress = pRes.data || [];
      recognition = rRes.data || [];
      innovation = iRes.data || [];
      safety = sRes.data || [];
    }

    return {
      profiles,
      challenges,
      scores: scoresRes.data || [],
      adjustments: adjustmentsRes.data || [],
      entries: { progress, recognition, innovation, safety }
    };
  }

  function entryRows(data) {
    const profileMap = Object.fromEntries(data.profiles.map(p => [p.id, p]));
    const challengeMap = Object.fromEntries(data.challenges.map(c => [c.id, c]));
    const rows = [];

    data.entries.progress.forEach(x => rows.push({
      id: x.id,
      type: 'progress',
      label: 'Progress',
      profileId: x.profile_id,
      person: profileMap[x.profile_id]?.name || 'Unknown profile',
      date: x.entry_date || String(x.created_at || '').slice(0, 10),
      title: challengeMap[x.challenge_id]?.title || 'Challenge progress',
      detail: `${fmt(x.value)} ${challengeMap[x.challenge_id]?.unit || ''}${x.note ? ` • ${x.note}` : ''}`
    }));

    data.entries.recognition.forEach(x => rows.push({
      id: x.id,
      type: 'recognition',
      label: 'Recognition',
      profileId: x.submitter_profile_id,
      person: profileMap[x.submitter_profile_id]?.name || 'Unknown profile',
      date: x.entry_date || String(x.created_at || '').slice(0, 10),
      title: `Nominee: ${x.nominated_person || 'Not recorded'}`,
      detail: x.reason || ''
    }));

    data.entries.innovation.forEach(x => rows.push({
      id: x.id,
      type: 'innovation',
      label: 'Innovation',
      profileId: x.profile_id,
      person: profileMap[x.profile_id]?.name || 'Unknown profile',
      date: x.entry_date || String(x.created_at || '').slice(0, 10),
      title: x.title || 'Innovation',
      detail: `${x.category ? `[${x.category}] ` : ''}${x.description || ''}`
    }));

    data.entries.safety.forEach(x => rows.push({
      id: x.id,
      type: 'safety',
      label: 'Flight Safety',
      profileId: x.profile_id,
      person: profileMap[x.profile_id]?.name || 'Unknown profile',
      date: x.entry_date || String(x.created_at || '').slice(0, 10),
      title: x.category || 'Flight Safety',
      detail: x.description || ''
    }));

    return rows
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }

  function styles() {
    if (document.getElementById('kudos-rep-tools-styles')) return;
    const style = document.createElement('style');
    style.id = 'kudos-rep-tools-styles';
    style.textContent = `
      #kudos-rep-tools{margin-top:24px}
      #kudos-rep-tools .rep-tools-head{display:flex;gap:12px;align-items:flex-end;justify-content:space-between;flex-wrap:wrap}
      #kudos-rep-tools [hidden]{display:none!important}
      #kudos-rep-tools .kudos-admin-breadcrumb{display:flex;align-items:center;justify-content:flex-start;margin:13px 0 6px}
      #kudos-rep-tools .kudos-admin-back{font-size:12px;padding:10px 13px;border-radius:10px}
      #kudos-rep-tools .rep-tools-head{scroll-margin-top:74px}
      #kudos-rep-tools .kudos-admin-panel{min-width:0}
      #kudos-rep-tools .kudos-admin-panel>.section-title:first-child{margin-top:16px}
      #kudos-rep-tools .kudos-admin-intro{margin-top:12px}
      #kudos-rep-tools .kudos-admin-intro h3{margin:0 0 8px;color:var(--navy);font-size:20px}
      #kudos-rep-tools .kudos-admin-intro p{margin:0 0 15px;color:var(--muted);font-size:13px;line-height:1.5}
      #kudos-rep-tools .kudos-admin-shortcut-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
      #kudos-rep-tools .kudos-admin-shortcut{display:flex;align-items:center;text-align:left;gap:12px;min-width:0;padding:15px 13px;background:#f8faf8;border:1px solid var(--line);color:var(--navy);border-radius:12px;cursor:pointer}
      #kudos-rep-tools .kudos-admin-shortcut:hover{border-color:#879f88;background:var(--soft)}
      #kudos-rep-tools .kudos-admin-shortcut:focus-visible,#kudos-rep-tools .kudos-admin-back:focus-visible{outline:3px solid var(--sand);outline-offset:2px}
      #kudos-rep-tools .kudos-admin-shortcut-icon{font-size:23px;color:var(--green);line-height:1}
      #kudos-rep-tools .kudos-admin-shortcut strong,#kudos-rep-tools .kudos-admin-shortcut small{display:block}
      #kudos-rep-tools .kudos-admin-shortcut strong{font-size:13px}
      #kudos-rep-tools .kudos-admin-shortcut small{font-size:11px;color:var(--muted);margin-top:5px;line-height:1.3}
      #kudos-rep-tools .kudos-admin-shortcut-chevron{margin-left:auto;font-size:24px;color:var(--green)}
      #kudos-rep-tools .kudos-admin-weekly-link{margin-top:16px;text-decoration:none;display:inline-block}
      @media(max-width:850px){#kudos-rep-tools .kudos-admin-shortcut-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
      @media(max-width:550px){#kudos-rep-tools .kudos-admin-shortcut-grid{grid-template-columns:1fr}}

      #kudos-rep-tools .rep-tools-head .field{min-width:220px;margin:0}
      #kudos-rep-tools .rep-tool-card{margin-top:14px}
      #kudos-rep-tools .admin-scroll-card{display:flex;flex-direction:column;max-height:560px;overflow:hidden}
      #kudos-rep-tools .admin-scroll-card .table-wrap{overflow:auto;min-height:0;flex:1}
      #kudos-rep-tools .profile-search-row{display:flex;gap:10px;align-items:end;justify-content:space-between;flex-wrap:wrap;margin-top:12px}
      #kudos-rep-tools .profile-search-row .field{margin:0;min-width:min(320px,100%);flex:1}
      #kudos-rep-tools .profile-search-count{font-size:.84rem;opacity:.72;white-space:nowrap}
      #kudos-rep-tools .rep-tool-actions{display:flex;gap:8px;flex-wrap:wrap}
      #kudos-rep-tools .rep-tool-table td,#kudos-rep-tools .rep-tool-table th{vertical-align:top}
      #kudos-rep-tools .rep-tool-table .detail{max-width:420px;white-space:normal}
      #kudos-rep-tools .rep-tool-table .num{text-align:right;white-space:nowrap}
      #kudos-rep-tools .rep-tool-muted{opacity:.72}
      #kudos-rep-tools .rep-tool-danger{background:#8d1f1f;color:#fff;border-color:#8d1f1f}
      #kudos-rep-tools .rep-tool-danger:hover{filter:brightness(.95)}
      #kudos-rep-tools .rep-tool-form{display:grid;grid-template-columns:1.2fr .7fr 2fr auto;gap:10px;align-items:end}\n      #kudos-rep-tools .rep-tool-form.admin-adjustment-form{grid-template-columns:1.2fr .8fr .7fr 2fr auto}
      #kudos-rep-tools .rep-tool-form .field{margin:0}
      #kudos-rep-tools .rep-tool-status{margin-top:10px}
      #kudos-rep-tools .adjustment-negative,#kudos-rep-tools .adjustment-positive{font-weight:800}
      #kudos-rep-tools .admin-access-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:14px 0}
      #kudos-rep-tools .admin-access-metric{padding:16px;border-radius:14px;background:rgba(12,35,56,.05)}
      #kudos-rep-tools .admin-access-metric b{display:block;font-size:1.7rem;line-height:1}
      #kudos-rep-tools .admin-access-metric span{display:block;margin-top:7px;font-size:.86rem;opacity:.72}
      #kudos-rep-tools .admin-invite-form{display:grid;grid-template-columns:1.6fr 1.2fr .8fr 1.2fr auto;gap:10px;align-items:end}
      #kudos-rep-tools .admin-invite-form .field{margin:0}
      #kudos-rep-tools .access-row-actions{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
      #kudos-rep-tools .access-role-select{min-width:110px}
      #kudos-rep-tools .access-team-select{min-width:150px}
      #kudos-rep-tools .access-password-input{min-width:150px;max-width:190px}
      #kudos-rep-tools .access-current-user{font-size:.74rem;font-weight:800;letter-spacing:.05em;text-transform:uppercase;opacity:.65}
      #kudos-rep-tools .access-audit{font-size:.88rem}
      #kudos-rep-tools .magic-link-card{margin-top:14px}
      #kudos-rep-tools .acting-shell{margin-bottom:18px}
      #kudos-rep-tools .acting-head{display:flex;gap:14px;justify-content:space-between;align-items:flex-start;flex-wrap:wrap}
      #kudos-rep-tools .acting-modes{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
      #kudos-rep-tools .acting-mode-btn{min-width:110px}
      #kudos-rep-tools .acting-context{margin-top:10px;font-size:.9rem;opacity:.78}
      #kudos-rep-tools .admin-global-badge{display:inline-block;padding:5px 9px;border-radius:999px;background:rgba(12,35,56,.08);font-weight:800;font-size:.78rem;letter-spacing:.04em}
      #kudos-rep-tools .mode-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
      @media(max-width:900px){
        #kudos-rep-tools .admin-access-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
        #kudos-rep-tools .admin-invite-form{grid-template-columns:1fr 1fr}
      }
      @media(max-width:760px){
        #kudos-rep-tools .rep-tool-form{grid-template-columns:1fr}
        #kudos-rep-tools .rep-tool-table{min-width:760px}
        #kudos-rep-tools .admin-access-grid{grid-template-columns:1fr 1fr}
        #kudos-rep-tools .admin-invite-form{grid-template-columns:1fr}
      }
    `;
    document.head.appendChild(style);
  }

  function renderTeamNamesSection(teams, ctx, teamId, isFullAdmin=false) {
    const visibleTeams = isFullAdmin ? teams : teams.filter(t => t.id === teamId);
    if (!visibleTeams.length) return '';
    const rows = visibleTeams.map(t => `
      <tr>
        <td><strong>${esc(t.canonical_name || t.name)}</strong></td>
        <td>
          <input
            class="access-password-input"
            style="max-width:none;min-width:220px"
            data-team-nickname="${esc(t.id)}"
            value="${esc(t.nickname || '')}"
            placeholder="Add team name"
          >
        </td>
        <td class="num">
          <button class="btn primary compact" data-save-team-nickname="${esc(t.id)}">Save</button>
        </td>
      </tr>
    `).join('');

    return `
      <div class="section-title"><h2>Team names</h2><p>${isFullAdmin ? 'Manage display names for all teams' : 'Manage your team display name'}</p></div>
      <div class="card rep-tool-card">
        <div class="notice">The underlying Team 1–8 identity is retained for profiles, challenges and reporting. ${isFullAdmin ? 'Admins can edit all team display names.' : 'Team leaders can edit only their assigned team.'}</div>
        <div class="table-wrap" style="margin-top:12px">
          <table class="rep-tool-table">
            <thead><tr><th>Team</th><th>Display name</th><th></th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        <div id="kudos-team-name-status" class="rep-tool-status"></div>
      </div>
    `;
  }

  async function saveTeamNickname(teamId, nickname) {
    const ctx = await getContext();
    const role = ctx.appUser?.role;
    if (!['admin','org_admin','rep'].includes(role)) throw new Error('Team leader or Administrator permission is required.');
    if (role === 'rep' && ctx.appUser?.team_id !== teamId) throw new Error('Team leaders can only rename their own team.');
    const clean = String(nickname || '').trim();
    const { data, error } = await db
      .from('teams')
      .update({ nickname: clean })
      .eq('id', teamId)
      .select('id,nickname');
    if (error) throw error;
    if (!data?.length) throw new Error('Team name was not updated.');
    return data[0];
  }

  function renderChallengeSection(data, canEdit=false, canGlobal=false) {
    const rows = data.challenges.map(c => `
      <tr>
        <td><strong>${esc(c.title)}</strong><div class="help">${esc(c.source_type)} • ${esc(c.start_date)} to ${esc(c.end_date)}</div></td>
        <td>${fmt(c.target)} ${esc(c.unit)}</td>
        <td class="num">
          <div class="rep-tool-actions" style="justify-content:flex-end">
            ${canEdit ? `<button class="btn ghost compact" data-admin-edit-challenge="${esc(c.id)}">Edit</button>` : ''}
            <button class="btn danger compact rep-tool-danger" data-rep-remove-challenge="${esc(c.id)}" data-title="${esc(c.title)}">Delete from this team</button>
            ${canGlobal && c.challenge_group_id ? `<button class="btn danger compact rep-tool-danger" data-admin-remove-challenge-group="${esc(c.challenge_group_id)}" data-title="${esc(c.title)}">Delete from all teams</button>` : ''}
          </div>
        </td>
      </tr>
      ${canEdit ? `<tr data-challenge-edit-row="${esc(c.id)}" style="display:none"><td colspan="3">${challengeEditForm(c)}</td></tr>` : ''}
    `).join('');

    return `
      <div class="section-title"><h2>Challenge management</h2><p>Permanent deletion • term-based challenge reset</p></div>
      <div class="card rep-tool-card">
        <div class="notice">${canEdit
          ? (canGlobal ? 'Admins can edit challenge details without losing existing entries. For shared challenges, you can apply an edit to the selected team only or to every team copy. Delete from this team permanently removes that team copy; Delete from all teams removes every copy in the shared challenge group.' : 'Organisation Admins can edit challenge details for teams in their scope. Shared edits are limited by database permissions to the teams they administer.')
          : 'Deleting a challenge permanently removes it from your team. Challenge progress entries and PSF links are deleted with it and scores/reports are recalculated.'}</div>
        <div class="table-wrap" style="margin-top:12px">
          <table class="rep-tool-table">
            <thead><tr><th>Challenge</th><th>Target</th><th></th></tr></thead>
            <tbody>${rows || '<tr><td colspan="3"><div class="empty compact-empty">No active challenges for this team.</div></td></tr>'}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderEntrySection(data, teams=[], global=false) {
    const profileMap = Object.fromEntries(data.profiles.map(p => [p.id, p]));
    const teamMap = Object.fromEntries(teams.map(t => [t.id, t.name]));
    const rows = entryRows(data).map(r => {
      const teamId = profileMap[r.profileId]?.team_id;
      const teamName = teamMap[teamId] || 'Team';
      return `
      <tr>
        <td><input type="checkbox" class="moderation-entry-check" data-entry-id="${esc(r.id)}" data-entry-type="${esc(r.type)}" aria-label="Select entry"></td>
        <td><strong>${esc(r.label)}</strong></td>
        <td>${esc(r.person)}</td>
        ${global ? `<td>${esc(teamName)}</td>` : ''}
        <td>${esc(r.date)}</td>
        <td><strong>${esc(r.title)}</strong></td>
        <td class="detail">${esc(r.detail)}</td>
        <td class="num">
          <div class="rep-tool-actions" style="justify-content:flex-end">
            <button class="btn ghost compact" data-rep-edit-entry="${esc(r.id)}" data-entry-type="${esc(r.type)}">Edit</button>
            <button class="btn danger compact rep-tool-danger" data-rep-delete-entry="${esc(r.id)}" data-entry-type="${esc(r.type)}">Remove</button>
          </div>
        </td>
      </tr>`;
    }).join('');

    const headers = global
      ? ['','Type','Submitted by','Team','Date','Entry','Detail','']
      : ['','Type','Submitted by','Date','Entry','Detail',''];

    return `
      <div class="section-title"><h2>Entry moderation</h2><p>${global ? 'Edit or remove entries across all teams' : 'Edit or remove entries from your team'}</p></div>
      <div class="card rep-tool-card admin-scroll-card">
        <div class="notice">${global ? 'Showing entries from all teams. ' : ''}Edits and removals immediately recalculate challenge progress and KUDOS scores. Any email notification already sent cannot be recalled.</div>
        <div class="rep-tool-actions" style="margin-top:12px;align-items:center">
          <label class="btn ghost compact" style="display:inline-flex;gap:7px;align-items:center">
            <input type="checkbox" id="moderation-select-all"> Select all
          </label>
          <button class="btn danger compact rep-tool-danger" id="moderation-delete-selected" disabled>Delete selected</button>
          <span class="help" id="moderation-selection-count">0 selected</span>
        </div>
        <div class="table-wrap" style="margin-top:12px">
          <table class="rep-tool-table">
            <thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead>
            <tbody>${rows || `<tr><td colspan="${headers.length}"><div class="empty compact-empty">No entries to moderate.</div></td></tr>`}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  async function loadGlobalModerationData() {
    const [profilesRes, challengesRes, progressRes, rewardsRes, innovationRes, safetyRes] = await Promise.all([
      db.from('profiles').select('id,name,team_id').eq('active', true).order('name'),
      db.from('challenges').select('id,title,unit,team_id').order('start_date', {ascending:false}),
      db.from('progress_entries').select('*').order('created_at', {ascending:false}).limit(1000),
      db.from('recognition_entries').select('*').order('created_at', {ascending:false}).limit(1000),
      db.from('innovation_entries').select('*').order('created_at', {ascending:false}).limit(1000),
      db.from('safety_entries').select('*').order('created_at', {ascending:false}).limit(1000)
    ]);
    const err = [profilesRes, challengesRes, progressRes, rewardsRes, innovationRes, safetyRes].find(r => r.error)?.error;
    if (err) throw err;
    return {
      profiles: profilesRes.data || [],
      challenges: challengesRes.data || [],
      entries: {
        progress: progressRes.data || [],
        recognition: rewardsRes.data || [],
        innovation: innovationRes.data || [],
        safety: safetyRes.data || []
      }
    };
  }

  async function loadGlobalContributionData() {
    const [profilesRes, safetyRes, innovationRes, rewardsRes] = await Promise.all([
      db.from('profiles').select('id,name,team_id').eq('active', true).order('name'),
      db.from('safety_entries').select('*').order('created_at', {ascending:false}),
      db.from('innovation_entries').select('*').order('created_at', {ascending:false}),
      db.from('recognition_entries').select('*').order('created_at', {ascending:false})
    ]);
    const err = [profilesRes, safetyRes, innovationRes, rewardsRes].find(r => r.error)?.error;
    if (err) throw err;
    return {
      profiles: profilesRes.data || [],
      entries: {
        safety: safetyRes.data || [],
        innovation: innovationRes.data || [],
        recognition: rewardsRes.data || []
      }
    };
  }

  async function loadGlobalProfileData() {
    const [profilesRes, scoresRes] = await Promise.all([
      db.from('profiles').select('id,name,profile_code,team_id,active').eq('active', true).order('name'),
      db.from('profile_scores').select('profile_id,name,team_id,kudos_score,adjustment_points').order('name')
    ]);
    const err = [profilesRes, scoresRes].find(r => r.error)?.error;
    if (err) throw err;
    return {
      profiles: profilesRes.data || [],
      scores: scoresRes.data || []
    };
  }

  function followupEditor(type,item,recordMap){
  const f=recordMap[`${type}:${item.id}`]||{};
  const options=[['submitted','Submitted'],['under_review','Under review'],['actioning','Actioning'],['resolved','Resolved'],['closed','Closed']];
  const profileId=type==='recognition'?item.submitter_profile_id:item.profile_id;
  return `<td style="min-width:290px">
    <form class="kudos-followup-form" data-type="${esc(type)}" data-id="${esc(item.id)}" data-profile="${esc(profileId)}">
      <label class="help">Status</label>
      <select name="status" style="width:100%;margin-bottom:8px">${options.map(([val,label])=>`<option value="${val}" ${val===(f.status||'submitted')?'selected':''}>${label}</option>`).join('')}</select>
      <label class="help">Update to contributor</label>
      <textarea name="update" maxlength="4000" rows="3" style="width:100%;min-height:74px" placeholder="Actions taken, current position and next steps">${esc(f.manager_update||'')}</textarea>
      <button class="btn primary compact" type="submit">Save update</button>
    </form>
    ${f.manager_updated_at?`<div class="help">Updated ${esc(String(f.manager_updated_at).replace('T',' ').slice(0,16))}</div>`:''}
  </td>`;
}

  async function pagedContributions(table,column=null,ids=null) {
  if(column && (!ids || !ids.length))return [];
  const all=[];
  for(let from=0;from<50000;from+=500) {
    let query=db.from(table).select('*').order('created_at',{ascending:false}).range(from,from+499);
    if(column)query=query.in(column,ids);
    const {data,error}=await query;
    if(error)throw error;
    all.push(...(data||[]));
    if(!data||data.length<500)return all;
  }
  throw Error('The contribution export is too large. Please contact an administrator.');
}

  async function attachContributionFollowups(data,scopeIds=null) {
  const follows=await pagedContributions('contribution_followups',scopeIds?'contributor_profile_id':null,scopeIds);
  return {...data,followups:follows};
}

  async function kudosLoadXlsx() {
  if(window.XLSX?.utils?.aoa_to_sheet)return window.XLSX;
  if(!window.__kudosXlsxPromise){
    window.__kudosXlsxPromise=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
      script.async=true;
      script.onload=()=>window.XLSX?.utils?resolve(window.XLSX):reject(Error('Excel export library unavailable'));
      script.onerror=()=>reject(Error('Could not load Excel export library'));
      document.head.appendChild(script);
    }).catch(error=>{window.__kudosXlsxPromise=null;throw error});
  }
  return window.__kudosXlsxPromise;
}

  async function kudosExcelExport(type,contributionData,teams,global) {
  const names=Object.fromEntries((contributionData.profiles||[]).map(p=>[p.id,p]));
  const teamNames=Object.fromEntries((teams||[]).map(t=>[t.id,t.name]));
  const ids=(contributionData.profiles||[]).map(p=>p.id);
  const table=type==='safety'?'safety_entries':type==='innovation'?'innovation_entries':'recognition_entries';
  const ownerCol=type==='recognition'?'submitter_profile_id':'profile_id';
  const items=await pagedContributions(table,global?null:ownerCol,global?null:ids);
  const followups=await pagedContributions('contribution_followups',global?null:'contributor_profile_id',global?null:ids);
  const map=Object.fromEntries(followups.map(f=>[`${f.contribution_type}:${f.contribution_id}`,f]));
  const headers=['Date','ID','Contributor','Team','Category','Title / Recognised person','Details','External reference','Status','Follow-up update','Last updated'];
  const rows=items.map(item=>{
    const p=names[item[ownerCol]]||{};
    const f=map[`${type}:${item.id}`]||{};
    return [
      contributionDate(item),String(item.id||''),String(p.name||''),String(teamNames[p.team_id]||''),
      type==='recognition'?'Recognition':String(item.category||''),
      type==='recognition'?String(item.nominated_person||''):String(item.title||item.category||''),
      type==='recognition'?String(item.reason||''):String(item.description||''),
      type==='safety'?String(item.external_reference||''):'',
      String(f.status||'submitted'),String(f.manager_update||''),String(f.manager_updated_at||'')
    ];
  });
  const XLSX=await kudosLoadXlsx();
  const sheet=XLSX.utils.aoa_to_sheet([headers,...rows]);
  sheet['!cols']=[14,37,25,24,22,32,65,25,18,65,24].map(wch=>({wch}));
  const book=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book,sheet,type==='safety'?'Safety':type==='innovation'?'Innovation':'Recognition');
  XLSX.writeFile(book,`KUDOS-${type}-${new Date().toISOString().slice(0,10)}.xlsx`);
}

  function bindContributionUpdates(root,contributionData,teams,global) {
  root.querySelectorAll('.kudos-followup-form').forEach(form=>{
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const button=form.querySelector('button[type="submit"]');
      if(button)button.disabled=true;
      const statusBox=root.querySelector('#kudos-followup-notice');
      try {
        const fd=new FormData(form);
        const {data,error}=await db.from('contribution_followups').update({
          status:String(fd.get('status')||'submitted'),
          manager_update:String(fd.get('update')||'').trim(),
          manager_updated_at:new Date().toISOString()
        }).eq('contribution_type',form.dataset.type)
          .eq('contribution_id',form.dataset.id)
          .eq('contributor_profile_id',form.dataset.profile)
          .select('id');
        if(error)throw error;
        if(!data?.length)throw Error('No follow-up row was updated. Check your permissions.');
        if(statusBox)statusBox.textContent='Update saved and visible to contributor.';
        refreshToolsInPlace();
      } catch(error) {
        if(statusBox)statusBox.textContent=`Could not save update: ${error.message||error}`;
        if(button)button.disabled=false;
      }
    });
  });
  root.querySelectorAll('[data-export-contributions]').forEach(button=>{
    button.addEventListener('click',async()=>{
      const statusBox=root.querySelector('#kudos-followup-notice');
      button.disabled=true;
      try {
        await kudosExcelExport(button.dataset.exportContributions,contributionData,teams,global);
        if(statusBox)statusBox.textContent='Excel file downloaded.';
      } catch(error) {
        if(statusBox)statusBox.textContent=`Download failed: ${error.message||error}`;
      } finally {button.disabled=false;}
    });
  });
}

  function contributionDate(x) {
    return x.entry_date || String(x.created_at || '').slice(0, 10) || '—';
  }

  function renderContributionQueues(data, teams=[], global=false) {
    const followupMap=Object.fromEntries((data.followups||[]).map(f=>[`${f.contribution_type}:${f.contribution_id}`,f]));
    const profileMap = Object.fromEntries(data.profiles.map(p => [p.id, p]));
    const teamMap = Object.fromEntries(teams.map(t => [t.id, t.name]));
    const teamCell = profileId => {
      const teamId = profileMap[profileId]?.team_id;
      return esc(teamMap[teamId] || 'Team');
    };

    const safetyRows = [...data.entries.safety]
      .sort((a,b)=>String(b.created_at||b.entry_date||'').localeCompare(String(a.created_at||a.entry_date||'')))
      .map(x => `<tr>
        <td>${esc(contributionDate(x))}</td>
        <td><strong>${esc(profileMap[x.profile_id]?.name || 'Profile')}</strong></td>
        ${global ? `<td>${teamCell(x.profile_id)}</td>` : ''}
        <td>${esc(x.category || 'Flight Safety')}</td>
        <td class="detail">${esc(x.description || '')}${x.external_reference ? `<div class="help">Ref: ${esc(x.external_reference)}</div>` : ''}</td>
        ${followupEditor('safety',x,followupMap)}
        ${global ? `<td class="num"><button class="btn danger compact rep-tool-danger" data-rep-delete-entry="${esc(x.id)}" data-entry-type="safety">Delete</button></td>` : ''}
      </tr>`).join('');

    const innovationRows = [...data.entries.innovation]
      .sort((a,b)=>String(b.created_at||b.entry_date||'').localeCompare(String(a.created_at||a.entry_date||'')))
      .map(x => `<tr>
        <td>${esc(contributionDate(x))}</td>
        <td><strong>${esc(profileMap[x.profile_id]?.name || 'Profile')}</strong></td>
        ${global ? `<td>${teamCell(x.profile_id)}</td>` : ''}
        <td>${esc(x.category || 'Uncategorised')}</td>
        <td>${esc(x.title || 'Innovation')}</td>
        <td class="detail">${esc(x.description || '')}</td>
        ${followupEditor('innovation',x,followupMap)}
        ${global ? `<td class="num"><button class="btn danger compact rep-tool-danger" data-rep-delete-entry="${esc(x.id)}" data-entry-type="innovation">Delete</button></td>` : ''}
      </tr>`).join('');

    const rewardRows = [...data.entries.recognition]
      .sort((a,b)=>String(b.created_at||b.entry_date||'').localeCompare(String(a.created_at||a.entry_date||'')))
      .map(x => `<tr>
        <td>${esc(contributionDate(x))}</td>
        <td><strong>${esc(profileMap[x.submitter_profile_id]?.name || 'Profile')}</strong></td>
        ${global ? `<td>${teamCell(x.submitter_profile_id)}</td>` : ''}
        <td>${esc(x.nominated_person || 'Not recorded')}</td>
        <td class="detail">${esc(x.reason || '')}</td>
        ${followupEditor('recognition',x,followupMap)}
        ${global ? `<td class="num"><button class="btn danger compact rep-tool-danger" data-rep-delete-entry="${esc(x.id)}" data-entry-type="recognition">Delete</button></td>` : ''}
      </tr>`).join('');

    const table = (headers, rows, empty) => `
      <div class="table-wrap">
        <table class="rep-tool-table">
          <thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead>
          <tbody>${rows || `<tr><td colspan="${headers.length}"><div class="empty compact-empty">${esc(empty)}</div></td></tr>`}</tbody>
        </table>
      </div>`;

    const scopeText = global ? 'All teams' : 'Team-scoped';

    return `
      <div class="section-title"><h2>Contribution areas</h2><p>${scopeText} Safety, Innovation and Rewards</p></div>
      <div class="notice">Follow-up narratives and statuses are visible to contributors. Do not include sensitive or protectively marked information.</div>

      <div class="card rep-tool-card admin-scroll-card">
        <div class="eyebrow">FLIGHT SAFETY</div>
        <h3 style="margin:.25rem 0 12px">Safety contributions <button type="button" class="btn ghost compact" data-export-contributions="safety">Download Excel</button></h3>
        ${table(global ? ['Date','Submitted by','Team','Category','Contribution','Update',''] : ['Date','Submitted by','Category','Contribution','Update'], safetyRows, 'No Flight Safety contributions found.')}
      </div>

      <div class="card rep-tool-card admin-scroll-card">
        <div class="eyebrow">INNOVATION</div>
        <h3 style="margin:.25rem 0 12px">Innovation contributions <button type="button" class="btn ghost compact" data-export-contributions="innovation">Download Excel</button></h3>
        ${table(global ? ['Date','Submitted by','Team','Category','Idea','Detail','Update',''] : ['Date','Submitted by','Category','Idea','Detail','Update'], innovationRows, 'No Innovation contributions found.')}
      </div>

      <div class="card rep-tool-card admin-scroll-card">
        <div class="eyebrow">REWARDS</div>
        <h3 style="margin:.25rem 0 12px">Recognition / rewards <button type="button" class="btn ghost compact" data-export-contributions="recognition">Download Excel</button></h3>
        ${table(global ? ['Date','Submitted by','Team','Recognised person','Reason','Update',''] : ['Date','Submitted by','Recognised person','Reason','Update'], rewardRows, 'No Recognition / Reward contributions found.')}
      </div>
      <div id="kudos-followup-notice" class="rep-tool-status" role="status" aria-live="polite"></div>
    `;
  }

  function renderPointsSection(data, canAdd=false) {
    const scoreMap = Object.fromEntries(data.scores.map(s => [s.profile_id, s]));
    const profileOptions = data.profiles.map(p => {
      const score = scoreMap[p.id];
      const label = `${p.name} — ${fmt(score?.kudos_score || 0)} KUDOS`;
      return `<option value="${esc(p.id)}">${esc(label)}</option>`;
    }).join('');

    const adjustmentRows = data.adjustments.map(a => {
      const p = data.profiles.find(x => x.id === a.profile_id);
      const delta = Number(a.points_delta || 0);
      const displayDelta = delta > 0 ? `+${fmt(delta)}` : fmt(delta);
      return `
        <tr>
          <td>${esc(p?.name || 'Profile')}</td>
          <td class="num ${delta > 0 ? 'adjustment-positive' : 'adjustment-negative'}">${displayDelta}</td>
          <td>${esc(a.reason)}</td>
          <td>${esc(String(a.created_at || '').replace('T', ' ').slice(0, 16))}</td>
        </tr>
      `;
    }).join('');

    const actionField = canAdd
      ? `<div class="field">
          <label>Adjustment</label>
          <select name="action" required>
            <option value="">Choose…</option>
            <option value="add">Add points</option>
            <option value="deduct">Deduct points</option>
          </select>
        </div>`
      : '<input type="hidden" name="action" value="deduct">';

    return `
      <div class="section-title"><h2>KUDOS point adjustments</h2><p>${canAdd ? 'Audited additions and deductions' : 'Audited deductions only'}</p></div>
      <div class="card rep-tool-card">
        <div class="notice">${canAdd
          ? 'Admins can add or deduct KUDOS points when a manual correction or award is required. Every adjustment requires a reason and is retained in the audit history.'
          : 'Team leaders can deduct points for their own team when a correction is required. Additions are restricted to Administrators.'}</div>
        <form id="kudos-point-adjustment-form" class="rep-tool-form ${canAdd ? 'admin-adjustment-form' : ''}" style="margin-top:14px">
          <div class="field">
            <label>Person</label>
            <select name="profile_id" required>
              <option value="">Choose person…</option>
              ${profileOptions}
            </select>
          </div>
          ${actionField}
          <div class="field">
            <label>Points</label>
            <input name="points" type="number" min="0.01" step="0.01" required placeholder="e.g. 20">
          </div>
          <div class="field">
            <label>Reason</label>
            <input name="reason" minlength="3" maxlength="500" required placeholder="Why is this adjustment being made?">
          </div>
          <button class="btn ${canAdd ? 'navy' : 'danger rep-tool-danger'}" type="submit">${canAdd ? 'Apply adjustment' : 'Remove points'}</button>
        </form>
        <div id="kudos-rep-tool-status" class="rep-tool-status"></div>
        <div class="section-title" style="margin-top:20px"><h2>Recent adjustments</h2><p>${data.adjustments.length} shown</p></div>
        <div class="table-wrap">
          <table class="rep-tool-table">
            <thead><tr><th>Person</th><th>Points</th><th>Reason</th><th>Date</th></tr></thead>
            <tbody>${adjustmentRows || '<tr><td colspan="4"><div class="empty compact-empty">No point adjustments recorded for this team.</div></td></tr>'}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function phoneControls(p,teamName){
    return `<small>${esc(p.profile_code)}</small> ${['issue','revoke'].map(action=>`<button class="btn ghost compact" data-phone-link="${action}" data-target="${esc(p.id)}" data-member="${esc(p.name+' · '+teamName+' · '+p.profile_code)}">${action==='issue'?'Link phone':'Revoke phone'}</button>`).join('')}`;
  }
  function renderProfileManagementSection(data, teams=[], global=false) {
    const scoreMap = Object.fromEntries(data.scores.map(s => [s.profile_id, s]));
    const teamMap = Object.fromEntries(teams.map(t => [t.id, t.name]));
    const sortedProfiles = [...data.profiles]
      .sort((a,b) => String(a.name||'').localeCompare(String(b.name||''), 'en-GB', {sensitivity:'base'}));
    const rows = sortedProfiles
      .map(p => {
        const teamName = teamMap[p.team_id] || 'Team';
        return `
        <tr data-admin-profile-row data-search-text="${esc(`${p.name} ${teamName}`.toLowerCase())}">
          <td><strong>${esc(p.name)}</strong></td>
          <td>${esc(teamName)}</td>
          <td class="num">${fmt(scoreMap[p.id]?.kudos_score || 0)}</td>
          <td class="num">
            ${phoneControls(p,teamName)}
            <button class="btn danger compact rep-tool-danger"
              data-admin-delete-profile="${esc(p.id)}"
              data-profile-name="${esc(p.name)}">Delete profile</button>
          </td>
        </tr>
      `;
      }).join('');

    return `
      <div class="section-title"><h2>Profile management</h2><p>${global ? 'Workspace Admin • all active profiles across KUDOS' : 'Organisation Admin • selected team profiles'}</p></div>
      <div class="card rep-tool-card admin-scroll-card">
        <div class="notice">Showing ${data.profiles.length} active profile${data.profiles.length===1?'':'s'} ${global ? 'across every team' : 'for the selected team'}. Deleting a profile permanently removes that person's challenge progress, innovation and Flight Safety submissions, submitted recognition and point adjustments. Recognition of that person is retained by name.</div>
        <div class="profile-search-row">
          <div class="field">
            <label for="kudos-admin-profile-search">Search profiles</label>
            <input id="kudos-admin-profile-search" type="search" placeholder="Search by name or team…" autocomplete="off">
          </div>
          <div class="profile-search-count" id="kudos-admin-profile-search-count">${data.profiles.length} profiles</div>
        </div>
        <div class="table-wrap" style="margin-top:12px">
          <table class="rep-tool-table">
            <thead><tr><th>Name</th><th>Team</th><th>KUDOS</th><th></th></tr></thead>
            <tbody>
              ${rows || '<tr><td colspan="4"><div class="empty compact-empty">No active profiles found.</div></td></tr>'}
              <tr id="kudos-admin-profile-no-results" style="display:none"><td colspan="4"><div class="empty compact-empty">No profiles match your search.</div></td></tr>
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  async function deleteProfile(profileId, profileName) {
    const ctx = await getContext();
    if (!['admin','org_admin'].includes(ctx.appUser?.role)) throw new Error('Administrator permission is required.');

    const [
      progressRes,
      recognitionSubmittedRes,
      recognitionReceivedRes,
      innovationRes,
      safetyRes,
      adjustmentRes
    ] = await Promise.all([
      db.from('progress_entries').select('id', {count:'exact', head:true}).eq('profile_id', profileId),
      db.from('recognition_entries').select('id', {count:'exact', head:true}).eq('submitter_profile_id', profileId),
      db.from('recognition_entries').select('id', {count:'exact', head:true}).eq('recognised_profile_id', profileId),
      db.from('innovation_entries').select('id', {count:'exact', head:true}).eq('profile_id', profileId),
      db.from('safety_entries').select('id', {count:'exact', head:true}).eq('profile_id', profileId),
      db.from('kudos_point_adjustments').select('id', {count:'exact', head:true}).eq('profile_id', profileId)
    ]);

    const err = [progressRes, recognitionSubmittedRes, recognitionReceivedRes, innovationRes, safetyRes, adjustmentRes]
      .find(r => r.error)?.error;
    if (err) throw err;

    const submitted =
      Number(progressRes.count || 0) +
      Number(recognitionSubmittedRes.count || 0) +
      Number(innovationRes.count || 0) +
      Number(safetyRes.count || 0);

    const received = Number(recognitionReceivedRes.count || 0);
    const adjustments = Number(adjustmentRes.count || 0);
    const isCurrentProfile = (localStorage.getItem('kudos_profile') || '') === profileId;

    const ok = window.confirm(
      `Permanently delete the KUDOS profile for "${profileName}"?\n\n` +
      `${submitted} submitted contribution${submitted === 1 ? '' : 's'} and ${adjustments} point adjustment${adjustments === 1 ? '' : 's'} will be deleted.\n` +
      `${received} recognition entr${received === 1 ? 'y' : 'ies'} naming this person will be retained, but the profile link will be removed.\n` +
      (isCurrentProfile ? '\nThis is the profile currently selected on this device; KUDOS will ask you to choose another profile after deletion.\n' : '') +
      '\nThis cannot be undone.'
    );
    if (!ok) return;

    const {data, error} = await db
      .from('profiles')
      .delete()
      .eq('id', profileId)
      .select('id');

    if (error) throw error;
    if (!data?.length) throw new Error('No profile was deleted.');

    if (isCurrentProfile) {
      localStorage.removeItem('kudos_profile');
      window.location.reload();
      return;
    }
    refreshToolsInPlace();
  }

  function setStatus(message, isError = false) {
    const el = document.getElementById('kudos-rep-tool-status');
    if (!el) return;
    el.innerHTML = `<div class="notice ${isError ? '' : 'success'}">${esc(message)}</div>`;
  }

  function refreshToolsInPlace(delay=120) {
    const run = async () => {
      try {
        if (typeof window.KUDOS_REFRESH === 'function') {
          await window.KUDOS_REFRESH();
        }
      } catch (err) {
        console.error('KUDOS main refresh after admin change failed', err);
      } finally {
        const root = document.getElementById('kudos-rep-tools');
        if (root) root.remove();
        clearTimeout(scheduled);
        scheduled = setTimeout(enhance, delay);
      }
    };
    run();
  }

  const mobileMeasures={none:'Manual only',steps:'Steps',run:'Running distance (km)',cycle:'Cycling distance (km)',row:'Rowing distance (km)',swim:'Swimming distance (km)',sleep:'Sleep per night (minutes)',food:'Food diary per day (kcal)'};
  function mobileFields(c){
    if(c.source_type!=='progress') return '';
    return `<fieldset class="field"><legend>Phone contributions</legend>
      <label>Measure<select name="mobile_metric">${Object.entries(mobileMeasures).map(([id,name])=>`<option value="${id}" ${id===c.mobile_metric?'selected':''}>${name}</option>`).join('')}</select></label>
      <p class="help">Distance and steps use the existing team target. Sleep earns one night and nutrition earns one day when the member meets the agreed range. Leave the optional upper limit blank for a minimum only. A missing reading earns nothing.</p>
      <label>Daily minimum (minutes asleep or kcal logged)<input type="number" name="mobile_min" min="1" step="1" value="${esc(c.mobile_min??'')}"></label>
      <label>Optional upper limit<input type="number" name="mobile_max" min="1" step="1" value="${esc(c.mobile_max??'')}"></label>
      <p class="help">Sleep uses 6pm yesterday to 6pm today. Food uses a completed calendar day. Both use London time. The team target above is the total qualifying nights or days, separate from each person's daily threshold.</p>
    </fieldset>`;
  }
  function mobileChanges(fd,unit){
    const metric=fd.get('mobile_metric');
    if(!metric)return {};
    const units={steps:'steps',run:'km',cycle:'km',row:'km',swim:'km',sleep:'nights',food:'days'};
    if(metric!=='none'&&unit.trim().toLowerCase()!==units[metric]) throw Error('Set the challenge unit to '+units[metric]+'.');
    const threshold=['sleep','food'].includes(metric);
    const min=threshold?Number(fd.get('mobile_min')):null;
    const max=threshold&&fd.get('mobile_max')?Number(fd.get('mobile_max')):null;
    if(threshold&&(!Number.isInteger(min)||min<=0||(max!==null&&(!Number.isInteger(max)||max<min))))
      throw Error('Set a positive daily minimum and check the optional upper limit.');
    return {mobile_metric:metric==='none'?null:metric,mobile_min:min,mobile_max:max};
  }

  async function editChallenge(id, form) {
    const ctx = await getContext();
    if (ctx.appUser?.role !== 'admin') throw new Error('Administrator permission is required.');

    const { data: challenge, error: loadError } = await db
      .from('challenges')
      .select('*')
      .eq('id', id)
      .single();
    if (loadError) throw loadError;

    const fd = new FormData(form);
    const title = String(fd.get('title') || '').trim();
    const description = String(fd.get('description') || '').trim();
    const target = Number(fd.get('target'));
    const unit = String(fd.get('unit') || '').trim();
    const startDate = String(fd.get('start_date') || '');
    const endDate = String(fd.get('end_date') || '');
    const scope = String(fd.get('scope') || 'team');

    if (!title) throw new Error('Challenge title is required.');
    if (!Number.isFinite(target) || target <= 0) throw new Error('Target must be a number greater than zero.');
    if (!unit) throw new Error('Unit is required.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      throw new Error('Start and end dates must use YYYY-MM-DD.');
    }
    if (endDate < startDate) throw new Error('End date cannot be before the start date.');

    const updates = {
      title,
      description,
      target,
      unit,
      start_date: startDate,
      end_date: endDate,
      ...mobileChanges(fd,unit)
    };

    let q = db.from('challenges').update(updates);
    if (scope === 'all' && challenge.challenge_group_id) {
      q = q.eq('challenge_group_id', challenge.challenge_group_id);
    } else {
      q = q.eq('id', id);
    }

    const { data, error } = await q.select('id,title,target,unit,start_date,end_date');
    if (error) throw error;
    if (!data?.length) throw new Error('No challenge was updated.');

    return data.length;
  }

  function challengeEditForm(challenge) {
    const shared = Boolean(challenge.challenge_group_id);
    return `
      <form class="challenge-edit-form" data-challenge-edit-form="${esc(challenge.id)}" style="display:none;margin-top:12px;padding:14px;border:1px solid rgba(12,35,56,.12);border-radius:12px">
        <div class="grid two">
          <div class="field"><label>Title</label><input name="title" required value="${esc(challenge.title || '')}"></div>
          <div class="field"><label>Target</label><input name="target" type="number" step="any" min="0.0001" required value="${esc(challenge.target)}"></div>
          <div class="field"><label>Unit</label><input name="unit" required value="${esc(challenge.unit || '')}"></div>
          <div class="field"><label>Start date</label><input name="start_date" type="date" required value="${esc(challenge.start_date || '')}"></div>
          <div class="field"><label>End date</label><input name="end_date" type="date" required value="${esc(challenge.end_date || '')}"></div>
        </div>
        <div class="field"><label>Description</label><textarea name="description">${esc(challenge.description || '')}</textarea></div>
        ${mobileFields(challenge)}
        ${shared ? `<div class="field">
          <label>Apply changes to</label>
          <select name="scope">
            <option value="all" selected>All teams using this shared challenge</option>
            <option value="team">Selected team only</option>
          </select>
        </div>` : '<input type="hidden" name="scope" value="team">'}
        <div class="rep-tool-actions">
          <button class="btn primary compact" type="submit">Save changes</button>
          <button class="btn ghost compact" type="button" data-cancel-challenge-edit="${esc(challenge.id)}">Cancel</button>
        </div>
        <div class="rep-tool-status" data-challenge-edit-status="${esc(challenge.id)}"></div>
      </form>
    `;
  }

  async function removeChallenge(id, title) {
    const { count: progressCount, error: countError } = await db
      .from('progress_entries')
      .select('id', { count: 'exact', head: true })
      .eq('challenge_id', id);
    if (countError) throw countError;

    const entries = Number(progressCount || 0);
    const ok = window.confirm(
      `Permanently delete "${title}" from this team?\n\n` +
      `This will delete the challenge${entries ? ` and ${entries} logged progress entr${entries === 1 ? 'y' : 'ies'}` : ''}. ` +
      `Its PSF links will also be removed and KUDOS scores/reports will be recalculated.\n\nThis cannot be undone.`
    );
    if (!ok) return;

    const { data, error } = await db
      .from('challenges')
      .delete()
      .eq('id', id)
      .select('id');

    if (error) throw error;
    if (!data?.length) throw new Error('No challenge was deleted. Check that you have permission for this team.');
    refreshToolsInPlace();
  }

  async function removeChallengeGroup(groupId, title) {
    const ctx = await getContext();
    if (ctx.appUser?.role !== 'admin') throw new Error('Administrator permission is required.');

    const { data: copies, error: copyError } = await db
      .from('challenges')
      .select('id,team_id')
      .eq('challenge_group_id', groupId);

    if (copyError) throw copyError;
    if (!copies?.length) throw new Error('No copies of this challenge were found.');

    const challengeIds = copies.map(x => x.id);
    const { count: progressCount, error: progressError } = await db
      .from('progress_entries')
      .select('id', { count: 'exact', head: true })
      .in('challenge_id', challengeIds);

    if (progressError) throw progressError;

    const entries = Number(progressCount || 0);
    const copyCount = copies.length;

    const ok = window.confirm(
      `Permanently delete "${title}" from all teams?\n\n` +
      `${copyCount} challenge cop${copyCount === 1 ? 'y' : 'ies'} will be deleted` +
      `${entries ? ` together with ${entries} logged progress entr${entries === 1 ? 'y' : 'ies'}` : ''}. ` +
      `PSF links will also be removed and KUDOS scores/reports will be recalculated.\n\nThis cannot be undone.`
    );
    if (!ok) return;

    const { data, error } = await db
      .from('challenges')
      .delete()
      .eq('challenge_group_id', groupId)
      .select('id,team_id');

    if (error) throw error;
    if (!data?.length) throw new Error('No challenge copies were deleted.');
    refreshToolsInPlace();
  }

  function entryTable(type) {
    return {
      progress: 'progress_entries',
      recognition: 'recognition_entries',
      innovation: 'innovation_entries',
      safety: 'safety_entries'
    }[type] || '';
  }

  async function deleteEntry(type, id, confirmFirst=true) {
    const table = entryTable(type);
    if (!table) throw new Error('Unknown entry type.');

    if (confirmFirst) {
      const ok = window.confirm('Remove this entry from KUDOS? Challenge progress and scores will be recalculated immediately.');
      if (!ok) return false;
    }

    const { data, error } = await db
      .from(table)
      .delete()
      .eq('id', id)
      .select('id');

    if (error) throw error;
    if (!data?.length) throw new Error('No entry was removed. Check that it belongs to your team and that you have permission.');
    return true;
  }

  async function deleteEntriesBulk(items) {
    if (!items.length) return false;
    const ok = window.confirm(
      `Permanently remove ${items.length} selected entr${items.length === 1 ? 'y' : 'ies'} from KUDOS?\n\nChallenge progress and KUDOS scores will be recalculated immediately. This cannot be undone.`
    );
    if (!ok) return false;

    const grouped = {};
    items.forEach(item => {
      (grouped[item.type] ||= []).push(item.id);
    });

    let removed = 0;
    for (const [type, ids] of Object.entries(grouped)) {
      const table = entryTable(type);
      if (!table) continue;
      const { data, error } = await db
        .from(table)
        .delete()
        .in('id', ids)
        .select('id');
      if (error) throw error;
      removed += data?.length || 0;
    }

    if (!removed) throw new Error('No selected entries were removed. Check your permissions.');
    return true;
  }

  async function editEntry(type, id) {
    const table = entryTable(type);
    if (!table) throw new Error('Unknown entry type.');

    const { data: row, error: loadError } = await db
      .from(table)
      .select('*')
      .eq('id', id)
      .single();
    if (loadError) throw loadError;

    let updates = {};

    if (type === 'progress') {
      const valueRaw = window.prompt('Progress value:', String(row.value ?? ''));
      if (valueRaw === null) return false;
      const value = Number(valueRaw);
      if (!Number.isFinite(value) || value < 0) throw new Error('Progress value must be a valid number of zero or more.');

      const date = window.prompt('Entry date (YYYY-MM-DD):', String(row.entry_date || ''));
      if (date === null) return false;
      const note = window.prompt('Comment / note:', String(row.note || ''));
      if (note === null) return false;
      updates = { value, entry_date: date, note: note.trim() };
    }

    if (type === 'recognition') {
      const person = row.recognised_profile_id ? row.nominated_person : window.prompt('Recognised person:', String(row.nominated_person || ''));
      if (person === null) return false;
      const date = window.prompt('Entry date (YYYY-MM-DD):', String(row.entry_date || ''));
      if (date === null) return false;
      const reason = window.prompt('Reason / comment:', String(row.reason || ''));
      if (reason === null) return false;
      updates = { nominated_person: person.trim(), entry_date: date, reason: reason.trim() };
    }

    if (type === 'innovation') {
      const category = window.prompt(
        'Innovation category:\n\nProcess Improvement\nPower Platform\nTool Improvement (3D Printing)',
        String(row.category || 'Process Improvement')
      );
      if (category === null) return false;
      const allowedCategories = ['Process Improvement','Power Platform','Tool Improvement (3D Printing)'];
      if (!allowedCategories.includes(category.trim())) throw new Error('Choose one of the listed Innovation categories exactly.');
      const title = window.prompt('Innovation title:', String(row.title || ''));
      if (title === null) return false;
      const date = window.prompt('Entry date (YYYY-MM-DD):', String(row.entry_date || ''));
      if (date === null) return false;
      const description = window.prompt('Description:', String(row.description || ''));
      if (description === null) return false;
      updates = { category: category.trim(), title: title.trim(), entry_date: date, description: description.trim() };
    }

    if (type === 'safety') {
      const category = window.prompt('Safety category:', String(row.category || ''));
      if (category === null) return false;
      const date = window.prompt('Entry date (YYYY-MM-DD):', String(row.entry_date || ''));
      if (date === null) return false;
      const description = window.prompt('Description:', String(row.description || ''));
      if (description === null) return false;
      const externalReference = window.prompt('External reference (optional):', String(row.external_reference || ''));
      if (externalReference === null) return false;
      updates = {
        category: category.trim(),
        entry_date: date,
        description: description.trim(),
        external_reference: externalReference.trim()
      };
    }

    const ok = window.confirm('Save these changes to the KUDOS entry? Scores and progress will be recalculated immediately.');
    if (!ok) return false;

    const { data, error } = await db
      .from(table)
      .update(updates)
      .eq('id', id)
      .select('id');

    if (error) throw error;
    if (!data?.length) throw new Error('No entry was updated. Check that it belongs to your team and that you have permission.');
    return true;
  }

  async function submitPointAdjustment(form, ctx, teamId, data) {
    const fd = new FormData(form);
    const profileId = String(fd.get('profile_id') || '');
    const action = String(fd.get('action') || 'deduct');
    const points = Number(fd.get('points') || 0);
    const reason = String(fd.get('reason') || '').trim();

    if (!profileId || !['add','deduct'].includes(action) || !Number.isFinite(points) || points <= 0 || reason.length < 3) {
      throw new Error('Choose a person and adjustment type, enter a positive number of points and provide a reason.');
    }

    if (action === 'add' && !['admin','org_admin'].includes(ctx.appUser?.role)) {
      throw new Error('Only Administrators can add KUDOS points.');
    }

    const profile = data.profiles.find(p => p.id === profileId);
    if (!profile || profile.team_id !== teamId) {
      throw new Error('That profile is not part of the selected team.');
    }

    const currentScore = Number(data.scores.find(s => s.profile_id === profileId)?.kudos_score || 0);
    if (action === 'deduct' && points > currentScore) {
      throw new Error(`You cannot deduct ${fmt(points)} points because ${profile.name} currently has ${fmt(currentScore)} KUDOS.`);
    }

    const delta = action === 'add' ? Math.abs(points) : -Math.abs(points);
    const verb = action === 'add' ? 'Add' : 'Deduct';
    const resultingScore = Math.max(currentScore + delta, 0);

    const ok = window.confirm(
      `${verb} ${fmt(points)} KUDOS points ${action === 'add' ? 'to' : 'from'} ${profile.name}?\n\n` +
      `Current score: ${fmt(currentScore)}\n` +
      `Resulting score: ${fmt(resultingScore)}\n` +
      `Reason: ${reason}\n\nThis adjustment will be recorded in the audit history.`
    );
    if (!ok) return;

    const { data: inserted, error } = await db
      .from('kudos_point_adjustments')
      .insert({
        profile_id: profileId,
        team_id: teamId,
        points_delta: delta,
        reason,
        created_by: ctx.user.id
      })
      .select('id');

    if (error) throw error;
    if (!inserted?.length) throw new Error('The adjustment was not recorded.');
    refreshToolsInPlace();
  }


  const dt = value => {
    if (!value) return 'Never';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleString('en-GB', {dateStyle:'medium', timeStyle:'short'});
  };

  async function loadAccessAdminData() {
    const [directoryRes, accessRes, pendingRes, auditRes, routesRes] = await Promise.all([
      db.from('access_directory').select('*').order('email'),
      db.from('app_users').select('*'),
      db.from('pending_access_invites').select('*').order('invited_at', {ascending:false}),
      db.from('access_role_audit').select('*').order('changed_at', {ascending:false}),
      db.from('contribution_email_routes').select('*').order('contribution_type')
    ]);
    const err = [directoryRes, accessRes, pendingRes, auditRes, routesRes].find(r => r.error)?.error;
    if (err) throw err;
    return {
      directory: directoryRes.data || [],
      access: accessRes.data || [],
      pending: pendingRes.data || [],
      audit: auditRes.data || [],
      routes: routesRes.data || []
    };
  }

  function teamSelectHtml(teams, selected='', disabled=false, attr='') {
    return `<select class="access-team-select" ${attr} ${disabled?'disabled':''}>
      <option value="">Choose team…</option>
      ${teams.map(t=>`<option value="${esc(t.id)}" ${t.id===selected?'selected':''}>${esc(t.name)}</option>`).join('')}
    </select>`;
  }

  function renderAccessAdminSection(ctx, teams, data, platformData=null) {
    if (ctx.appUser?.role !== 'admin') return '';

    const accessMap = Object.fromEntries(data.access.map(a => [a.auth_user_id, a]));
    const teamMap = Object.fromEntries(teams.map(t => [t.id, t.name]));
    const admins = data.access.filter(a => a.role === 'admin').length;
    const reps = data.access.filter(a => a.role === 'rep').length;
    const unassigned = data.directory.filter(d => !accessMap[d.auth_user_id]).length;
    const platformOrgOptions = (platformData?.organisations || [])
      .map(o => `<option value="${esc(o.id)}">${esc(o.short_name || o.name)}</option>`)
      .join('');

    const directoryRows = data.directory.map(d => {
      const a = accessMap[d.auth_user_id];
      const role = a?.role || '';
      const teamId = a?.team_id || '';
      const isCurrent = d.auth_user_id === ctx.user.id;
      return `<tr data-kudos-access-email="${esc(String(d.email||'').toLowerCase())}">
        <td>
          <strong>${esc(d.email)}</strong>
          ${isCurrent?'<div class="access-current-user">Current account</div>':''}
        </td>
        <td>${esc(dt(d.last_sign_in_at))}</td>
        <td>
          <select class="access-role-select" data-access-role="${esc(d.auth_user_id)}">
            <option value="" ${!role?'selected':''}>No access</option>
            <option value="rep" ${role==='rep'?'selected':''}>Team leader</option>
            <option value="admin" ${role==='admin'?'selected':''}>Admin</option>
          </select>
        </td>
        <td>${teamSelectHtml(teams, teamId, !role, `data-access-team="${esc(d.auth_user_id)}"`)}</td>
        <td>
          <div class="access-row-actions">
            <button class="btn primary compact" data-access-save="${esc(d.auth_user_id)}">${a?'Save':'Grant'}</button>
            <input class="access-password-input" data-access-password-input="${esc(d.auth_user_id)}" type="password" minlength="10" placeholder="New password">
            <button class="btn ghost compact" data-access-password="${esc(d.auth_user_id)}" data-email="${esc(d.email)}">Set password</button>
            <button class="btn ghost compact" data-access-reset-email="${esc(d.email)}">Email reset</button>
            ${a?`<button class="btn danger compact rep-tool-danger" data-access-revoke="${esc(d.auth_user_id)}" data-email="${esc(d.email)}">Revoke</button>`:''}
          </div>
        </td>
      </tr>`;
    }).join('');



    const auditRows = data.audit.map(a => {
      const oldRole = a.old_role ? String(a.old_role).toUpperCase() : '—';
      const newRole = a.new_role ? String(a.new_role).toUpperCase() : '—';
      const oldTeam = a.old_team_id ? (teamMap[a.old_team_id] || 'Team') : '—';
      const newTeam = a.new_team_id ? (teamMap[a.new_team_id] || 'Team') : '—';
      return `<tr>
        <td>${esc(dt(a.changed_at))}</td>
        <td><strong>${esc(a.target_email || '')}</strong></td>
        <td>${esc(String(a.action||'').toUpperCase())}</td>
        <td>${esc(oldRole)} ${oldTeam!=='—'?`• ${esc(oldTeam)}`:''}</td>
        <td>${esc(newRole)} ${newTeam!=='—'?`• ${esc(newTeam)}`:''}</td>
      </tr>`;
    }).join('');

    return `
      <div class="section-title"><h2>Admin dashboard</h2><p>Manage Team leader and Admin access inside KUDOS</p></div>
      <div class="card rep-tool-card">
        <div class="admin-access-grid">
          <div class="admin-access-metric"><b>${admins}</b><span>Administrators</span></div>
          <div class="admin-access-metric"><b>${reps}</b><span>Team leaders</span></div>
          <div class="admin-access-metric"><b>${unassigned}</b><span>Unassigned access accounts</span></div>
        </div>

        <h3>Create a Team leader or Admin account</h3>
        <div class="notice">Use this form only for a new email address. If the person already has a KUDOS login, find the email under <strong>Access accounts</strong> below, choose <strong>Admin</strong> or <strong>Team leader</strong>, then select <strong>Save</strong>. Share new account passwords securely.</div>
        <form id="kudos-access-invite-form" class="admin-invite-form" style="margin-top:14px">
          <div class="field"><label>Email</label><input name="email" type="email" required autocomplete="email" placeholder="name@example.com"></div>
          <div class="field"><label>Temporary password</label><input name="password" type="password" minlength="10" required autocomplete="new-password" placeholder="At least 10 characters"></div>
          <div class="field"><label>Role</label><select name="role" id="kudos-invite-role">
            <option value="rep">Team leader</option>
            <option value="organisation_admin">Organisation Admin</option>
            <option value="admin">Workspace Admin</option>
            <option value="safety_manager">Safety Manager</option>
            <option value="innovation_manager">Innovation Manager</option>
            <option value="recognition_manager">Recognition Manager</option>
          </select></div>
          <div class="field"><label>Organisation</label><select name="organisation_id" id="kudos-invite-org">
            <option value="">Choose organisation…</option>${platformOrgOptions}
          </select></div>
          <div class="field"><label>Team</label>${teamSelectHtml(teams,'',false,'name="team_id" id="kudos-invite-team"')}</div>
          <button class="btn navy" type="submit">Create account</button>
        </form>
        <div id="kudos-access-status" class="rep-tool-status"></div>
      </div>

      <div class="section-title"><h2>Access accounts</h2><p>Grant, change or revoke KUDOS management access</p></div>
      <div class="card rep-tool-card">
        <div class="notice">To upgrade an existing login, choose its role and select Save. You can also set or reset its password here. Revoking access removes its KUDOS role but not the login.</div>
        <div class="help" style="margin-top:10px">A team leader has the same role in the app and here. Open <strong>Team leader → Manage members</strong>, choose the person, select <strong>Make team leader</strong>, then add their website sign-in. Removing either one ends both.</div>
        <div class="field" style="margin-top:12px;margin-bottom:0">
          <label for="kudos-access-search">Find an existing account</label>
          <input id="kudos-access-search" type="search" autocomplete="off" placeholder="Search by email address" aria-controls="kudos-access-account-rows">
        </div>
        <div class="help" id="kudos-access-search-count" aria-live="polite" style="margin:7px 0">Showing ${data.directory.length} accounts</div>
        <div class="table-wrap" style="margin-top:12px">
          <table class="rep-tool-table">
            <thead><tr><th>Email</th><th>Last sign-in</th><th>Role</th><th>Team</th><th></th></tr></thead>
            <tbody id="kudos-access-account-rows">${directoryRows || '<tr><td colspan="5"><div class="empty compact-empty">No access accounts found.</div></td></tr>'}</tbody>
          </table>
        </div>
      </div>

      <div class="section-title"><h2>Access audit</h2><p>Recent grants, role changes and revocations</p></div>
      <div class="card rep-tool-card">
        <div class="table-wrap">
          <table class="rep-tool-table access-audit">
            <thead><tr><th>Date</th><th>Account</th><th>Action</th><th>Previous</th><th>New</th></tr></thead>
            <tbody>${auditRows || '<tr><td colspan="5"><div class="empty compact-empty">No access changes recorded yet.</div></td></tr>'}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function setAccessStatus(message, isError=false) {
    const el = document.getElementById('kudos-access-status');
    if (!el) return;
    el.innerHTML = `<div class="notice ${isError?'':'success'}">${esc(message)}</div>`;
  }

  async function sendPasswordReset(email) {
    const redirect = 'https://chfkudos.netlify.app/?kudos=password-reset';
    const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: redirect });
    if (error) throw error;
  }


  async function saveAccessRecord(userId, role, teamId) {
    if (!['rep','admin'].includes(role)) throw new Error('Choose Team leader or Admin.');
    if (role === 'rep' && !teamId) throw new Error('Choose a team.');
    const record = {
      auth_user_id: userId,
      role,
      team_id: teamId || null
    };
    if (role === 'rep') {
      const [current, team] = await Promise.all([
        db.from('workspace_access').select('*').eq('auth_user_id', userId).eq('role', 'team_rep').eq('active', true),
        db.from('teams').select('id,workspace_id').eq('id', teamId).single()
      ]);
      if (current.error || team.error) throw current.error || team.error;
      if (current.data.length !== 1 || current.data[0].team_id !== teamId) {
        const cleared = await db.from('workspace_access').delete().eq('auth_user_id', userId).eq('role', 'team_rep');
        if (cleared.error) throw cleared.error;
        const added = await db.from('workspace_access').insert({auth_user_id:userId, workspace_id:team.data.workspace_id, role:'team_rep', team_id:teamId, active:true});
        if (added.error) throw added.error;
      }
    }
    const {error} = await db.from('app_users').upsert(record, {onConflict:'auth_user_id'});
    if (error) throw error;
  }

  async function revokeAccessRecord(userId, email) {
    const ok = window.confirm(`Revoke KUDOS management access for ${email}?\n\nTheir authentication account will remain, but they will no longer have Team leader/Admin controls.`);
    if (!ok) return false;
    const {error} = await db.from('app_users').delete().eq('auth_user_id', userId);
    if (error) throw error;
    const scopes = await db.from('workspace_access').delete().eq('auth_user_id', userId);
    if (scopes.error) throw scopes.error;
    return true;
  }

  async function explainKudosAccountError(error) {
    // FunctionsHttpError wraps a Response; error.message omits the JSON error body.
    const context = error?.context || null;
    const status = Number(context?.status || 0);
    let details = '';
    if (context && typeof context.json === 'function') {
      try {
        const body = await (typeof context.clone === 'function' ? context.clone() : context).json();
        details = String(body?.error || body?.message || '').trim();
      } catch { /* Fallback to status-specific guidance. */ }
    }
    if (status === 409) return new Error(
      'An account already exists for this email. Find it in Access accounts below, select Admin (or the appropriate role), then Save. Use Set password or Email reset if required.'
    );
    if (status === 401) return new Error('Your administrator session has expired. Sign out and back in, then retry.');
    if (status === 403) return new Error(details || 'Your login does not have permission to create KUDOS accounts.');
    if (status >= 500) return new Error(details || 'The account service encountered an error. Contact the KUDOS administrator if it persists.');
    return new Error(details || error?.message || 'The account service could not complete the request.');
  }

  async function createAccessAccount(email, password, role, teamId, organisationId) {
    email = String(email || '').trim().toLowerCase();
    password = String(password || '');
    role = String(role || '').trim();
    teamId = String(teamId || '').trim();
    organisationId = String(organisationId || '').trim();
    if (!email) throw new Error('Enter an email address.');
    if (password.length < 10) throw new Error('Temporary password must be at least 10 characters.');
    if (!['rep','admin','organisation_admin','report_viewer','safety_manager','innovation_manager','recognition_manager'].includes(role)) throw new Error('Choose a valid access role.');
    if (role === 'rep' && !teamId) throw new Error('Choose a team for the Team leader.');
    if (['organisation_admin','report_viewer'].includes(role) && !organisationId) throw new Error('Choose an organisation for this role.');

    const {data, error} = await db.functions.invoke('manage-kudos-account', {
      body: {
        action: 'create',
        email,
        password,
        role,
        team_id: role === 'rep' ? teamId : null,
        organisation_id: ['organisation_admin','report_viewer'].includes(role) ? organisationId : null
      }
    });

    if (error) throw await explainKudosAccountError(error);
    if (data?.error) throw new Error(data.error);
    return 'Account created. The user can now sign in with their email address and password.';
  }

  async function setAccountPassword(userId, password) {
    password = String(password || '');
    if (password.length < 10) throw new Error('Password must be at least 10 characters.');
    const {data, error} = await db.functions.invoke('manage-kudos-account', {
      body: { action: 'set_password', user_id: userId, password }
    });
    if (error) throw await explainKudosAccountError(error);
    if (data?.error) throw new Error(data.error);
  }


  function bindAccessAdmin(ctx, teams, adminData, root, platformData=null) {
    if (ctx.appUser?.role !== 'admin') return;

    const accountSearch = root.querySelector('#kudos-access-search');
    const accountRows = [...root.querySelectorAll('tr[data-kudos-access-email]')];
    const searchCount = root.querySelector('#kudos-access-search-count');
    const filterAccounts = () => {
      const needle = String(accountSearch?.value || '').trim().toLowerCase();
      let visible=0;
      accountRows.forEach(row => {
        const match = !needle || row.dataset.kudosAccessEmail.includes(needle);
        row.hidden = !match;
        if (match) visible++;
      });
      if (searchCount) searchCount.textContent = needle
        ? `${visible} matching account${visible === 1 ? '' : 's'}`
        : `Showing ${visible} accounts`;
    };
    accountSearch?.addEventListener('input', filterAccounts);
    filterAccounts();

    const inviteRole = document.getElementById('kudos-invite-role');
    const inviteTeam = document.getElementById('kudos-invite-team');
    const inviteOrg = document.getElementById('kudos-invite-org');
    const syncInviteScope = () => {
      const role = inviteRole?.value || '';
      if (inviteTeam) {
        inviteTeam.disabled = role !== 'rep';
        if (role !== 'rep') inviteTeam.value = '';
      }
      if (inviteOrg) {
        inviteOrg.disabled = !['organisation_admin','report_viewer'].includes(role);
        if (!['organisation_admin','report_viewer'].includes(role)) inviteOrg.value = '';
      }
    };
    inviteRole?.addEventListener('change', syncInviteScope);
    syncInviteScope();

    root.querySelectorAll('[data-access-role]').forEach(sel => {
      const userId = sel.dataset.accessRole;
      const teamSel = root.querySelector(`[data-access-team="${CSS.escape(userId)}"]`);
      const sync = () => {
        if (!teamSel) return;
        const hasAccess = ['rep','admin'].includes(sel.value);
        teamSel.disabled = !hasAccess;
        if (!hasAccess) teamSel.value = '';
      };
      sel.addEventListener('change', sync);
      sync();
    });

    document.getElementById('kudos-access-invite-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const button = e.target.querySelector('button[type="submit"]');
      const fd = new FormData(e.target);
      try {
        if (button) button.disabled = true;
        setAccessStatus('Creating account…');
        const message = await createAccessAccount(
          fd.get('email'),
          fd.get('password'),
          String(fd.get('role') || ''),
          String(fd.get('team_id') || ''),
          String(fd.get('organisation_id') || '')
        );
        setAccessStatus(message);
        setTimeout(() => refreshToolsInPlace(), 350);
      } catch (err) {
        if (button) button.disabled = false;
        setAccessStatus(`Could not create account: ${err.message || err}`, true);
      }
    });

    root.querySelectorAll('[data-access-save]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const userId = btn.dataset.accessSave;
        const role = root.querySelector(`[data-access-role="${CSS.escape(userId)}"]`)?.value || '';
        const teamId = root.querySelector(`[data-access-team="${CSS.escape(userId)}"]`)?.value || '';
        try {
          btn.disabled = true;
          await saveAccessRecord(userId, role, teamId);
          setAccessStatus('Access saved.');
          setTimeout(() => refreshToolsInPlace(), 250);
        } catch (err) {
          btn.disabled = false;
          setAccessStatus(`Could not save access: ${err.message || err}`, true);
        }
      });
    });

    root.querySelectorAll('[data-access-revoke]').forEach(btn => {
      btn.addEventListener('click', async () => {
        try {
          btn.disabled = true;
          const changed = await revokeAccessRecord(btn.dataset.accessRevoke, btn.dataset.email || 'this account');
          if (changed) refreshToolsInPlace();
          else btn.disabled = false;
        } catch (err) {
          btn.disabled = false;
          setAccessStatus(`Could not revoke access: ${err.message || err}`, true);
        }
      });
    });

    root.querySelectorAll('[data-access-password]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const userId = btn.dataset.accessPassword;
        const input = root.querySelector(`[data-access-password-input="${CSS.escape(userId)}"]`);
        const password = String(input?.value || '');
        try {
          btn.disabled = true;
          await setAccountPassword(userId, password);
          if (input) input.value = '';
          setAccessStatus(`Password updated for ${btn.dataset.email}.`);
        } catch (err) {
          setAccessStatus(`Could not set password: ${err.message || err}`, true);
        } finally {
          btn.disabled = false;
        }
      });
    });

    root.querySelectorAll('[data-access-reset-email]').forEach(btn => {
      btn.addEventListener('click', async () => {
        try {
          btn.disabled = true;
          await sendPasswordReset(btn.dataset.accessResetEmail);
          setAccessStatus(`Password reset email requested for ${btn.dataset.accessResetEmail}.`);
        } catch (err) {
          setAccessStatus(`Could not send password reset email: ${err.message || err}`, true);
        } finally {
          btn.disabled = false;
        }
      });
    });


  }

  function renderPasswordSignin(main) {
    if (document.getElementById('kudos-rep-tools')) return;
    const root = document.createElement('section');
    root.id = 'kudos-rep-tools';
    root.innerHTML = `
      <div class="card magic-link-card">
        <h3 style="margin-top:0">Team leader / Admin sign in</h3>
        <p class="challenge-desc">Sign in with the email address and password assigned to your KUDOS management account.</p>
        <form id="kudos-password-login-form" class="admin-invite-form">
          <div class="field"><label>Email</label><input name="email" type="email" required autocomplete="username" placeholder="name@example.com"></div>
          <div class="field"><label>Password</label><input name="password" type="password" required autocomplete="current-password"></div>
          <div></div><div></div>
          <button class="btn navy" type="submit">Sign in</button>
        </form>
        <div style="margin-top:10px"><button class="btn ghost compact" id="kudos-forgot-password" type="button">Forgot password</button></div>
        <div id="kudos-password-login-status" class="rep-tool-status"></div>
      </div>
    `;
    main.appendChild(root);

    const form = root.querySelector('#kudos-password-login-form');
    const status = root.querySelector('#kudos-password-login-status');
    form?.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = e.target.querySelector('button[type="submit"]');
      const fd = new FormData(e.target);
      try {
        if (btn) btn.disabled = true;
        const { error } = await db.auth.signInWithPassword({
          email: String(fd.get('email') || '').trim(),
          password: String(fd.get('password') || '')
        });
        if (error) throw error;
        window.location.reload();
      } catch (err) {
        if (status) status.innerHTML = `<div class="notice">${esc(err.message || err)}</div>`;
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    root.querySelector('#kudos-forgot-password')?.addEventListener('click', async () => {
      const email = String(new FormData(form).get('email') || '').trim();
      if (!email) {
        if (status) status.innerHTML = '<div class="notice">Enter your email address first, then choose Forgot password.</div>';
        return;
      }
      try {
        await sendPasswordReset(email);
        if (status) status.innerHTML = '<div class="notice success">Password reset email requested. Check your inbox.</div>';
      } catch (err) {
        if (status) status.innerHTML = `<div class="notice">${esc(err.message || err)}</div>`;
      }
    });
  }

  async function renderTools(main, ctx, teams, teamId, mode, profile, repTeamId) {
    const existing = document.getElementById('kudos-rep-tools');
    if (existing) existing.remove();

    hideCoreRepPage(main);

    const root = document.createElement('section');
    root.id = 'kudos-rep-tools';

    if (mode === 'manager') {
      const types=ctx.appUser?.manager_types||[];
      const contributionData=await attachContributionFollowups(await loadGlobalContributionData(),null);
      root.innerHTML = `
        <div class="card acting-shell">
          <h2>Acting as: Contribution Manager</h2>
          <p>Manage ${types.map(type=>type.charAt(0).toUpperCase()+type.slice(1)).join(', ')} contributions across all teams</p>
          <button class="btn ghost" data-kudos-signout>Sign out</button>
        </div>
        ${renderContributionQueues(contributionData,teams,true)}
      `;
      main.appendChild(root);
      root.querySelectorAll('[data-export-contributions]').forEach(button=>{
        if (!types.includes(button.dataset.exportContributions)) button.closest('.rep-tool-card')?.remove();
      });
      root.querySelectorAll('[data-rep-delete-entry]').forEach(button=>button.remove());
      bindContributionUpdates(root,contributionData,teams,true);
    } else if (mode === 'individual') {
      root.innerHTML = `
        ${actingModeBar(ctx, profile, teams, mode, repTeamId)}
        <div class="card">
          <h3 style="margin-top:0">Individual mode</h3>
          <p class="challenge-desc">Elevated Team leader and Admin controls are hidden. KUDOS now behaves as your normal team-member profile.</p>
          <button class="btn primary" data-kudos-go-home>Go to My KUDOS</button>
        </div>
      `;
      main.appendChild(root);
    } else {
      if (!teamId) {
        root.innerHTML = `
          ${actingModeBar(ctx, profile, teams, mode, repTeamId)}
          <div class="notice">A team is required for Team leader mode. Switch to Admin mode and assign a team to this account, or select an individual profile attached to a team.</div>
        `;
        main.appendChild(root);
      } else {
        const data = await loadTeamData(teamId);
        const isGlobalAdmin = mode === 'admin' && ctx.isWorkspaceAdmin;
        const [adminData, contributionData, globalProfileData, moderationData, platformData] = isGlobalAdmin
          ? await Promise.all([loadAccessAdminData(), loadGlobalContributionData(), loadGlobalProfileData(), loadGlobalModerationData(), loadPlatformAdminData()])
          : [null, data, null, data, null];
        const scopedContributionData=await attachContributionFollowups(contributionData,isGlobalAdmin?null:data.profiles.map(p=>p.id));
        const selectedTeam = teams.find(t => t.id === teamId);
        const sectionTiles = kudosAdminSections(isGlobalAdmin,Boolean(adminData),mode === 'rep');

        root.innerHTML = `
          ${actingModeBar(ctx, profile, teams, mode, repTeamId)}
          <div class="section-title rep-tools-head">
            <div>
              <h2>${mode === 'admin' ? (isGlobalAdmin ? 'Administrator controls' : 'Organisation Admin controls') : 'Team leader controls'}</h2>
              <p>${mode === 'admin'
                ? `${isGlobalAdmin ? '<span class="admin-global-badge">WORKSPACE ADMIN</span>' : '<span class="admin-global-badge">SCOPED ADMIN</span>'} • selected management view: ${esc(selectedTeam?.name || 'Team')}`
                : `${esc(selectedTeam?.name || 'Team')} • team-scoped`}</p>
            </div>
            ${mode === 'admin' ? `
              <div class="field">
                <label>View / manage team</label>
                <select id="kudos-rep-tools-team">
                  ${teams.map(t => `<option value="${esc(t.id)}" ${t.id === teamId ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
                </select>
              </div>` : ''}
          </div>
          ${kudosAdminPanel('overview',kudosAdminOverview(sectionTiles,isGlobalAdmin,mode==='rep')+'<p class="help">Contribution history can include entries outside the scoring term. Only activity within the term counts towards challenge points. Phone points also require an open challenge. A manual entry for the same member, challenge and date takes priority.</p>')}
          ${isGlobalAdmin ? kudosAdminPanel('terms','<div class="term-manager"></div>') : ''}
          ${isGlobalAdmin ? kudosAdminPanel('displays',tvDownloads()) : ''}
          ${isGlobalAdmin ? kudosAdminPanel('structure',renderPlatformOrganisationSection(platformData, teams)) : ''}
          ${kudosAdminPanel('teams',renderTeamNamesSection(teams,ctx,teamId,isGlobalAdmin)+(mode==='rep'?`<details class="card"><summary>Link member phones</summary><p>Verify each person and team before issuing a code. A profile code alone does not prove identity.</p>${data.profiles.map(p=>`<p><strong>${esc(p.name)}</strong> ${phoneControls(p,selectedTeam?.name||'Team')}</p>`).join('')}</details>`:''))}
          ${kudosAdminPanel('challenges',renderChallengeSection(data,mode==='admin',isGlobalAdmin))}
          ${kudosAdminPanel('moderation',renderEntrySection(moderationData,teams,isGlobalAdmin))}
          ${kudosAdminPanel('contributions',renderContributionQueues(scopedContributionData,teams,isGlobalAdmin))}
          ${adminData ? kudosAdminPanel('notifications',renderNotificationRoutingSection()) : ''}
          ${kudosAdminPanel('points',renderPointsSection(data,mode==='admin'))}
          ${mode==='admin'?kudosAdminPanel('profiles',renderProfileManagementSection(globalProfileData||data,teams,isGlobalAdmin)):''}
          ${adminData ? kudosAdminPanel('access',renderAccessAdminSection(ctx,teams,adminData,platformData)) : ''}
        `;
        main.appendChild(root);
        bindKudosAdminOverview(root,sectionTiles);
        if(isGlobalAdmin) {
          bindTVDownloads(root);
          const host=root.querySelector('.term-manager');
          root.querySelector('[data-kudos-admin-tab="terms"]').addEventListener('click',async()=>{
            if(host.childElementCount)return;
            host.textContent='Loading terms…';
            try {
              const {mountTerms}=await import('./terms.js?v=1');
              await mountTerms(host,async(action,payload={})=>{
                const {data,error}=await db.rpc('manage_kudos_terms',{action,payload});
                if(error)throw error;
                return data;
              },()=>refreshToolsInPlace());
            }catch(e){host.textContent='Could not load term management. Return to overview and try again.'}
          });
        }
        if(adminData)bindNotificationRouting(root,adminData.routes);
        bindContributionUpdates(root,scopedContributionData,teams,isGlobalAdmin);

        document.getElementById('kudos-rep-tools-team')?.addEventListener('change', e => {
          localStorage.setItem('kudos_rep_tools_team', e.target.value);
          document.getElementById('kudos-rep-tools')?.remove();
          schedule();
        });

        const platformAccessRole = root.querySelector('#kudos-platform-access-role');
        const platformAccessOrg = root.querySelector('#kudos-platform-access-org');
        const platformAccessTeam = root.querySelector('#kudos-platform-access-team');
        const syncPlatformAccessFields = () => {
          const role = platformAccessRole?.value || '';
          if (platformAccessOrg) platformAccessOrg.disabled = !['organisation_admin','report_viewer'].includes(role);
          if (platformAccessTeam) platformAccessTeam.disabled = role !== 'team_rep';
        };
        platformAccessRole?.addEventListener('change', syncPlatformAccessFields);
        syncPlatformAccessFields();

        root.querySelector('#kudos-platform-access-form')?.addEventListener('submit', async e => {
          e.preventDefault();
          const status = root.querySelector('#kudos-platform-status');
          const button = e.target.querySelector('button[type="submit"]');
          try {
            if (button) button.disabled = true;
            if (status) status.innerHTML = '<div class="notice">Adding access scope…</div>';
            await savePlatformAccess(platformData, e.target);
            if (status) status.innerHTML = '<div class="notice success">Access scope added.</div>';
            setTimeout(() => refreshToolsInPlace(), 250);
          } catch (err) {
            if (button) button.disabled = false;
            if (status) status.innerHTML = `<div class="notice">${esc(err.message || err)}</div>`;
          }
        });

        root.querySelectorAll('[data-remove-platform-access]').forEach(btn => {
          btn.addEventListener('click', async () => {
            if (!window.confirm('Remove this platform access scope?')) return;
            const status = root.querySelector('#kudos-platform-status');
            try {
              btn.disabled = true;
              await removePlatformAccess(btn.dataset.removePlatformAccess);
              if (status) status.innerHTML = '<div class="notice success">Access scope removed.</div>';
              setTimeout(() => refreshToolsInPlace(), 250);
            } catch (err) {
              btn.disabled = false;
              if (status) status.innerHTML = `<div class="notice">${esc(err.message || err)}</div>`;
            }
          });
        });

        root.querySelector('#kudos-platform-org-form')?.addEventListener('submit', async e => {
          e.preventDefault();
          const status = root.querySelector('#kudos-platform-status');
          const button = e.target.querySelector('button[type="submit"]');
          try {
            if (button) button.disabled = true;
            if (status) status.innerHTML = '<div class="notice">Adding organisation…</div>';
            await createPlatformOrganisation(platformData, e.target);
            if (status) status.innerHTML = '<div class="notice success">Organisation added.</div>';
            setTimeout(() => refreshToolsInPlace(), 250);
          } catch (err) {
            if (button) button.disabled = false;
            if (status) status.innerHTML = `<div class="notice">${esc(err.message || err)}</div>`;
          }
        });

        root.querySelector('#kudos-platform-team-form')?.addEventListener('submit', async e => {
          e.preventDefault();
          const status = root.querySelector('#kudos-platform-status');
          const button = e.target.querySelector('button[type="submit"]');
          try {
            if (button) button.disabled = true;
            if (status) status.innerHTML = '<div class="notice">Adding team…</div>';
            await createPlatformTeam(platformData, e.target);
            if (status) status.innerHTML = '<div class="notice success">Team added.</div>';
            setTimeout(() => refreshToolsInPlace(), 250);
          } catch (err) {
            if (button) button.disabled = false;
            if (status) status.innerHTML = `<div class="notice">${esc(err.message || err)}</div>`;
          }
        });

        root.querySelectorAll('[data-save-team-nickname]').forEach(btn => {
          btn.addEventListener('click', async () => {
            const id = btn.dataset.saveTeamNickname;
            const input = root.querySelector(`[data-team-nickname="${CSS.escape(id)}"]`);
            const status = root.querySelector('#kudos-team-name-status');
            try {
              btn.disabled = true;
              if (status) status.innerHTML = '<div class="notice">Saving team name…</div>';
              await saveTeamNickname(id, input?.value || '');
              if (status) status.innerHTML = '<div class="notice success">Team name saved.</div>';
              setTimeout(() => refreshToolsInPlace(), 250);
            } catch (err) {
              btn.disabled = false;
              if (status) status.innerHTML = `<div class="notice">${esc(err.message || err)}</div>`;
            }
          });
        });

        root.querySelectorAll('[data-admin-edit-challenge]').forEach(btn => {
          btn.addEventListener('click', () => {
            const id = btn.dataset.adminEditChallenge;
            const row = root.querySelector(`[data-challenge-edit-row="${CSS.escape(id)}"]`);
            const form = root.querySelector(`[data-challenge-edit-form="${CSS.escape(id)}"]`);
            if (row) row.style.display = '';
            if (form) form.style.display = '';
          });
        });

        root.querySelectorAll('[data-cancel-challenge-edit]').forEach(btn => {
          btn.addEventListener('click', () => {
            const id = btn.dataset.cancelChallengeEdit;
            const row = root.querySelector(`[data-challenge-edit-row="${CSS.escape(id)}"]`);
            const form = root.querySelector(`[data-challenge-edit-form="${CSS.escape(id)}"]`);
            if (row) row.style.display = 'none';
            if (form) form.style.display = 'none';
          });
        });

        root.querySelectorAll('[data-challenge-edit-form]').forEach(form => {
          form.addEventListener('submit', async e => {
            e.preventDefault();
            const id = form.dataset.challengeEditForm;
            const status = root.querySelector(`[data-challenge-edit-status="${CSS.escape(id)}"]`);
            const button = form.querySelector('button[type="submit"]');
            try {
              if (button) button.disabled = true;
              if (status) status.innerHTML = '<div class="notice">Saving challenge…</div>';
              const count = await editChallenge(id, form);
              if (status) status.innerHTML = `<div class="notice success">Saved. Updated ${count} challenge cop${count === 1 ? 'y' : 'ies'}.</div>`;
              setTimeout(() => refreshToolsInPlace(), 350);
            } catch (err) {
              if (button) button.disabled = false;
              if (status) status.innerHTML = `<div class="notice">${esc(err.message || err)}</div>`;
            }
          });
        });

        root.querySelectorAll('[data-rep-remove-challenge]').forEach(btn => {
          btn.addEventListener('click', async () => {
            try {
              btn.disabled = true;
              await removeChallenge(btn.dataset.repRemoveChallenge, btn.dataset.title || 'challenge');
            } catch (err) {
              btn.disabled = false;
              setStatus(`Could not delete challenge: ${err.message || err}`, true);
            }
          });
        });

        root.querySelectorAll('[data-admin-remove-challenge-group]').forEach(btn => {
          btn.addEventListener('click', async () => {
            try {
              btn.disabled = true;
              await removeChallengeGroup(btn.dataset.adminRemoveChallengeGroup, btn.dataset.title || 'challenge');
            } catch (err) {
              btn.disabled = false;
              setStatus(`Could not delete challenge from all teams: ${err.message || err}`, true);
            }
          });
        });

        root.querySelectorAll('[data-rep-delete-entry]').forEach(btn => {
          btn.addEventListener('click', async () => {
            try {
              btn.disabled = true;
              const changed = await deleteEntry(btn.dataset.entryType, btn.dataset.repDeleteEntry);
              if (changed) refreshToolsInPlace();
              else btn.disabled = false;
            } catch (err) {
              btn.disabled = false;
              setStatus(`Could not remove entry: ${err.message || err}`, true);
            }
          });
        });

        root.querySelectorAll('[data-rep-edit-entry]').forEach(btn => {
          btn.addEventListener('click', async () => {
            try {
              btn.disabled = true;
              const changed = await editEntry(btn.dataset.entryType, btn.dataset.repEditEntry);
              if (changed) refreshToolsInPlace();
              else btn.disabled = false;
            } catch (err) {
              btn.disabled = false;
              setStatus(`Could not edit entry: ${err.message || err}`, true);
            }
          });
        });

        const moderationChecks = [...root.querySelectorAll('.moderation-entry-check')];
        const moderationSelectAll = root.querySelector('#moderation-select-all');
        const moderationDeleteSelected = root.querySelector('#moderation-delete-selected');
        const moderationSelectionCount = root.querySelector('#moderation-selection-count');

        const syncModerationSelection = () => {
          const selected = moderationChecks.filter(x => x.checked);
          if (moderationSelectionCount) moderationSelectionCount.textContent = `${selected.length} selected`;
          if (moderationDeleteSelected) moderationDeleteSelected.disabled = selected.length === 0;
          if (moderationSelectAll) {
            moderationSelectAll.checked = moderationChecks.length > 0 && selected.length === moderationChecks.length;
            moderationSelectAll.indeterminate = selected.length > 0 && selected.length < moderationChecks.length;
          }
        };

        moderationChecks.forEach(check => check.addEventListener('change', syncModerationSelection));
        moderationSelectAll?.addEventListener('change', () => {
          moderationChecks.forEach(check => { check.checked = moderationSelectAll.checked; });
          syncModerationSelection();
        });

        moderationDeleteSelected?.addEventListener('click', async () => {
          const items = moderationChecks
            .filter(x => x.checked)
            .map(x => ({ id: x.dataset.entryId, type: x.dataset.entryType }));
          try {
            moderationDeleteSelected.disabled = true;
            const changed = await deleteEntriesBulk(items);
            if (changed) refreshToolsInPlace();
            else syncModerationSelection();
          } catch (err) {
            moderationDeleteSelected.disabled = false;
            setStatus(`Could not remove selected entries: ${err.message || err}`, true);
          }
        });

        syncModerationSelection();

        const profileSearch = root.querySelector('#kudos-admin-profile-search');
        if (profileSearch) {
          const profileRows = [...root.querySelectorAll('[data-admin-profile-row]')];
          const countEl = root.querySelector('#kudos-admin-profile-search-count');
          const noResults = root.querySelector('#kudos-admin-profile-no-results');
          const applyProfileSearch = () => {
            const query = String(profileSearch.value || '').trim().toLowerCase();
            let visible = 0;
            profileRows.forEach(row => {
              const show = !query || String(row.dataset.searchText || '').includes(query);
              row.style.display = show ? '' : 'none';
              if (show) visible++;
            });
            if (countEl) countEl.textContent = query
              ? `${visible} of ${profileRows.length} profiles`
              : `${profileRows.length} profiles`;
            if (noResults) noResults.style.display = visible === 0 ? '' : 'none';
          };
          profileSearch.addEventListener('input', applyProfileSearch);
        }

        root.querySelectorAll('[data-phone-link]').forEach(btn=>btn.addEventListener('click',async()=>{
          const operation=btn.dataset.phoneLink;
          const who=btn.dataset.member;
          if(!confirm(operation==='issue'?'Have you verified '+who+' in person? Only show the code to this member. A successful claim replaces the previous phone.':'Disconnect the phone and cancel outstanding codes for '+who+'?'))return;
          btn.disabled=true;
          try{
            const {data,error}=await db.rpc('manage_mobile_link',{target:btn.dataset.target,operation});
            if(error)throw error;
            if(operation==='issue'){
              const dialog=document.createElement('dialog');
              const title=document.createElement('h3'),code=document.createElement('strong'),close=document.createElement('button');
              title.textContent=who+' · one use within 10 minutes';
              code.textContent=data.match(/.{4}/g).join('-');
              close.textContent='Hide code';close.className='btn primary';
              close.onclick=()=>dialog.close();
              dialog.append(title,code,document.createElement('br'),close);
              document.body.append(dialog);dialog.showModal();
              const timer=setTimeout(()=>dialog.close(),60000);
              dialog.onclose=()=>{clearTimeout(timer);dialog.remove()};
            }else alert('Phone disconnected.');
          }catch{alert('Could not change this phone link. Check your access and try again.')}
          finally{btn.disabled=false}
        }));
        root.querySelectorAll('[data-admin-delete-profile]').forEach(btn => {
          btn.addEventListener('click', async () => {
            try {
              btn.disabled = true;
              await deleteProfile(btn.dataset.adminDeleteProfile, btn.dataset.profileName || 'profile');
            } catch (err) {
              btn.disabled = false;
              setStatus(`Could not delete profile: ${err.message || err}`, true);
            }
          });
        });

        document.getElementById('kudos-point-adjustment-form')?.addEventListener('submit', async e => {
          e.preventDefault();
          const button = e.target.querySelector('button[type="submit"]');
          try {
            if (button) button.disabled = true;
            setStatus('Saving adjustment…');
            await submitPointAdjustment(e.target, ctx, teamId, data);
          } catch (err) {
            if (button) button.disabled = false;
            setStatus(`Could not save adjustment: ${err.message || err}`, true);
          }
        });

        if (adminData) bindAccessAdmin(ctx, teams, adminData, root, platformData);
      }
    }

    root.querySelectorAll('[data-kudos-acting-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        localStorage.setItem('kudos_acting_mode_v4', btn.dataset.kudosActingMode);
        document.getElementById('kudos-rep-tools')?.remove();
        schedule();
      });
    });

    root.querySelector('[data-kudos-go-home]')?.addEventListener('click', () => {
      document.querySelector('[data-view="home"]')?.click();
    });

    root.querySelector('[data-kudos-signout]')?.addEventListener('click', async () => {
      await db.auth.signOut();
      localStorage.removeItem('kudos_acting_mode_v4');
      window.location.reload();
    });
  }

  async function enhance() {
    if (running) return;
    const main = isRepPage();
    if (!main) return;
    if (document.getElementById('kudos-rep-tools')) return;

    running = true;
    try {
      styles();
      const ctx = await getContext();
      if (!ctx.user) {
        renderPasswordSignin(main);
        return;
      }
      if (!ctx.appUser || !['rep', 'admin', 'org_admin', 'manager'].includes(ctx.appUser.role)) return;

      const [allTeams, profile] = await Promise.all([getTeams(), getSelectedProfileContext()]);
      const teams = managementTeamsForContext(ctx, allTeams);
      const mode = getActingMode(ctx);
      const repTeamId = resolvedRepTeamId(ctx, profile, teams);

      let teamId = '';
      if (mode === 'manager') {
        teamId = '';
      } else if (mode === 'rep') {
        teamId = repTeamId;
      } else if (mode === 'admin') {
        teamId = localStorage.getItem('kudos_rep_tools_team') || teams[0]?.id || '';
        if (!teams.some(t => t.id === teamId)) teamId = teams[0]?.id || '';
      } else {
        teamId = profile?.team_id || '';
      }

      await renderTools(main, ctx, teams, teamId, mode, profile, repTeamId);
    } catch (err) {
      console.error('KUDOS Rep Tools', err);
      const root = document.getElementById('kudos-rep-tools') || document.createElement('section');
      root.id = 'kudos-rep-tools';
      root.innerHTML = `<div class="notice">Team leader/Admin controls could not be loaded: ${esc(err.message || err)}</div>`;
      if (!root.parentNode && main) main.appendChild(root);
    } finally {
      running = false;
    }
  }

  function schedule() {
    clearTimeout(scheduled);
    scheduled = setTimeout(enhance, 120);
  }

  const app = document.getElementById('app');
  if (app) {
    const observer = new MutationObserver(schedule);
    observer.observe(app, { childList: true, subtree: true });
  }

  window.addEventListener('load', schedule);
  schedule();
}
