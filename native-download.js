// Only enable native destinations after the public UK member listings are verified.
(()=>{
 const listings={android:false,appleId:''};
 const ua=navigator.userAgent,ios=/iPhone|iPod/i.test(ua),android=/Android/i.test(ua)&&/Mobile/i.test(ua);
 if(window.top!==window||(!ios&&!android))return;
 const url=ios&&/^\d{8,12}$/.test(listings.appleId)?'https://apps.apple.com/gb/app/id'+listings.appleId:
  android&&listings.android?'https://play.google.com/store/apps/details?id=app.kudos.pilot.members':'';
 const box=document.getElementById('kudos-install-prompt');
 if(!box)return;
 const key='kudos.install.next.'+(url||'web'),day=86400000;
 const phone=matchMedia('(max-width: 767px) and (pointer: coarse)');
 const installed=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
 const button=box.querySelector('#kudos-install-button');
 let deferred=null,shown=false,done=false;
 function hide(){box.style.display='none'}
 function delay(days){
  try{localStorage.setItem(key,String(Date.now()+day*days))}catch{}
 }
 function close(days){done=true;delay(days);hide()}
 function update(){
  if(done||!phone.matches||document.hidden||!document.querySelector('#member-map')||
     document.querySelector('#modal,dialog[open]')||(!url&&(installed()||(!ios&&!deferred))))return hide();
  if(!shown){
   try{
    if(Number(localStorage.getItem(key))>Date.now()||
       (!url&&ios&&Number(localStorage.getItem('kudos_ios_install_dismissed'))+7*day>Date.now()))return;
   }catch{return}
   shown=true;delay(7);
   box.querySelector('strong').textContent=url?'Get the KUDOS app':'Add KUDOS to your home screen';
   box.querySelector('small').textContent=url?'Optional. Manual logging stays available on the website.':
    ios?'In Safari, tap Share → Add to Home Screen → Add.':'Keep the website one tap away. Installation is optional.';
   button.textContent=url?(ios?'App Store':'Google Play'):ios?'Got it':'Install website';
   box.style.flexWrap='wrap';
  }
  box.style.display='flex';
 }
 box.querySelector('#kudos-install-dismiss').onclick=()=>close(7);
 button.onclick=async()=>{
  if(url){window.open(url,'_blank','noopener,noreferrer');close(30);return}
  const event=deferred;deferred=null;close(7);
  if(event)try{await event.prompt();if((await event.userChoice).outcome==='accepted')close(30)}catch{hide()}
 };
 window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;update()});
 window.addEventListener('appinstalled',()=>close(30));
 phone.addEventListener('change',update);
 document.addEventListener('visibilitychange',update);
 window.addEventListener('pageshow',update);
 new MutationObserver(update).observe(document.getElementById('app'),{childList:true,subtree:true});
 update();
})();
