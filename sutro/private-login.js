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
async function enter(user){
  const response=await fetch('/sutro/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:await user.getIdToken(true)}),credentials:'same-origin',cache:'no-store'});
  if(response.ok){location.replace('/sutro/');return true}
  if(response.status===403){status.textContent='এই Google অ্যাকাউন্টটি অনুমোদিত নয়। সঠিক অ্যাকাউন্ট বেছে নাও।';await signOut(auth)}
  // Not an account problem: keep the user signed in and show the server's short code.
  else status.textContent='সার্ভার যাচাই করতে পারেনি ('+response.status+((response.headers.get('X-Sutro-Error')||response.headers.get('X-Sutro-Reason'))?' · '+String(response.headers.get('X-Sutro-Error')||response.headers.get('X-Sutro-Reason')).replace(/[^a-z0-9_ :-]/gi,'').slice(0,80):'')+')। আবার চেষ্টা করো।';
  return false;
}
async function start(){
  try{await auth.authStateReady();if(auth.currentUser&&await enter(auth.currentUser))return}
  catch(e){status.textContent='সাইন ইন যাচাই হয়নি ('+String(e?.code||'network').replace(/[^a-z0-9/_-]/gi,'')+')। আবার চেষ্টা করো।'}
  if(!auth.currentUser&&status.textContent==='সাইন ইন যাচাই হচ্ছে…')status.textContent='তোমার Google অ্যাকাউন্ট বেছে নাও।';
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
