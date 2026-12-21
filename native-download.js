// Populate only after each official GB member listing has been verified.
// No staff builds, installer URLs, profile IDs or phone credentials.
(()=>{
 const listings={android:false,appleId:''};
 const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
 if(!standalone||window.top!==window)return;
 const ios=/iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 const android=/Android/i.test(navigator.userAgent);
 const url=ios&&/^\d{8,12}$/.test(listings.appleId)?'https://apps.apple.com/gb/app/id'+listings.appleId:
  android&&listings.android===true?'https://play.google.com/store/apps/details?id=app.kudos.pilot.members':'';
 if(!url)return;
 const key='kudos.native.offer.'+url;
 try{if(Number(localStorage.getItem(key))>Date.now())return}catch{}
 const box=document.getElementById('kudos-install-prompt');
 if(!box)return;
 box.setAttribute('aria-label','Get the KUDOS app');
 box.querySelector('strong').textContent='Get KUDOS for '+(ios?'iOS':'Android');
 box.querySelector('small').textContent='Create a new account and choose your team. Your web history stays here.';
 const a=document.createElement('a');
 a.href=url;a.rel='noopener noreferrer';a.target='_blank';
 a.textContent=ios?'App Store':'Google Play';
 a.style.cssText='background:white;color:#0c2338;padding:12px;border-radius:11px;font-weight:800;white-space:nowrap';
 box.querySelector('#kudos-install-button').replaceWith(a);
 box.style.flexWrap='wrap';box.style.display='flex';
 function close(days){
  box.style.display='none';
  try{localStorage.setItem(key,String(Date.now()+days*86400000))}catch{}
 }
 a.addEventListener('click',()=>close(30));
 box.querySelector('#kudos-install-dismiss').addEventListener('click',()=>close(7));
})();
