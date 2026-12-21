import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {getAuth,GoogleAuthProvider,signInWithPopup,signOut} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
const app=initializeApp({
  apiKey:'AIzaSyDNVzJRImiJOyHxbojd9ZvOOCMPVCd13FA',
  authDomain:'hsc-deepstash.firebaseapp.com',
  projectId:'hsc-deepstash',
  storageBucket:'hsc-deepstash.firebasestorage.app',
  messagingSenderId:'1066762144279',
  appId:'1:1066762144279:web:0c12b0ccb3a3da06e8ea52'
});
const auth=getAuth(app), button=document.querySelector('#login'),status=document.querySelector('#status');
import {createSessionManager} from './session-recovery.js';
const session=createSessionManager({auth});
async function enter(user){
  if(!user||auth.currentUser?.uid!==user.uid||!session.resume()){
    status.textContent='লগআউট চলছে। একটু পরে আবার চেষ্টা করো।';return false
  }
  const result=await session.ensure({manual:true});
  if(result==='ready'){location.replace('/sutro/');return true}
  if(result==='denied'){status.textContent='এই অ্যাকাউন্টটি অনুমোদিত নয়।';await signOut(auth)}
  else status.textContent='প্রবেশ করা যায়নি ('+(session.detail||result)+')। আবার চেষ্টা করো।';
  return false;
}
function start(){
  status.textContent='তোমার Google অ্যাকাউন্ট বেছে নাও।';
  button.disabled=false;
}
button.addEventListener('click',async()=>{
  button.disabled=true;status.textContent='অ্যাকাউন্ট যাচাই হচ্ছে…';
  try{const provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'});if(await enter((await signInWithPopup(auth,provider)).user))return}
  catch(e){
    const code=String(e?.code||'unknown').replace(/[^a-z0-9/_-]/gi,'');
    status.textContent=code==='auth/unauthorized-domain'?'এই ঠিকানাটি Firebase-এ অনুমোদিত ডোমেইন নয় (auth/unauthorized-domain)।':
      code==='auth/popup-blocked'||code==='auth/popup-closed-by-user'||code==='auth/cancelled-popup-request'?'Google-এর জানালা বন্ধ বা আটকে গেছে ('+code+')। আবার চাপো।':
      'Google দিয়ে প্রবেশ করা যায়নি ('+code+')। আবার চেষ্টা করো।';
  }
  button.disabled=false;
});
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sutro/sw.js').catch(()=>{});
void start();
