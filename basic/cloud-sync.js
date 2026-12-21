import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {getFirestore, doc, runTransaction, serverTimestamp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import {encode, decode, decide} from './sync-core.js';
import {createSessionManager, STATES, STATE_TEXT} from './session-recovery.js';

const app=initializeApp({
  apiKey:'AIzaSyDNVzJRImiJOyHxbojd9ZvOOCMPVCd13FA',
  authDomain:'hsc-deepstash.firebaseapp.com',
  projectId:'hsc-deepstash',
  storageBucket:'hsc-deepstash.firebasestorage.app',
  messagingSenderId:'1066762144279',
  appId:'1:1066762144279:web:0c12b0ccb3a3da06e8ea52'
});
const auth=getAuth(app), db=getFirestore(app), bridge=window.sutroSyncBridge;
// Basic page: Firebase may still be signed in while the AI session cookie has
// expired. Restore it silently and open the full app; otherwise say why.
const aiBar=document.createElement('p');
aiBar.className='notice';aiBar.id='aiSessionBar';aiBar.setAttribute('role','status');aiBar.hidden=true;
const aiText=document.createElement('span'),aiRetry=document.createElement('button'),aiLogin=document.createElement('a');
aiRetry.type='button';aiRetry.className='chip';aiRetry.textContent='আবার চেষ্টা';aiRetry.hidden=true;
aiLogin.href='/sutro/login';aiLogin.className='chip';aiLogin.textContent='লগইন';aiLogin.hidden=true;
aiBar.append(aiText,' ',aiRetry,' ',aiLogin);
document.querySelector('main')?.prepend(aiBar);
const session=createSessionManager({auth,onState(state,detail){
  aiBar.hidden=state===STATES.READY;
  aiText.textContent=STATE_TEXT[state]+(detail?' ('+detail+')':'')+(state===STATES.ERROR?'। সাধারণ পড়া চালু আছে।':'');
  aiRetry.hidden=!(state===STATES.ERROR||state===STATES.OFFLINE);
  aiLogin.hidden=!(state===STATES.SIGNED_OUT||state===STATES.DENIED||state===STATES.LOGGED_OUT);
}});
aiRetry.addEventListener('click',async()=>{if(await session.ensure({manual:true})==='ready')location.replace('/sutro/')});
const el=id=>document.getElementById(id);
const login=el('cloudLogin'), sync=el('cloudSync'), logout=el('cloudLogout');
const download=el('cloudDownload'), recovery=el('cloudRecovery');
const OWNER='sutro-cloud-owner-v1', RECOVERY='sutro-cloud-recovery-v1';
const anchorKey=uid=>'sutro-cloud-anchor-v1:'+uid;
let busy=false, timer, interacted=false, pendingRemote=null, activeUid=null;
for(const type of ['pointerdown','keydown','input']) document.addEventListener(type,()=>{interacted=true},{capture:true,passive:true});

function status(message,alert=false) {
  el('cloudStatus').textContent=message;
  el('cloudNoticeText').textContent=message;
  el('cloudNotice').hidden=!alert;
}
function owned(uid) { return localStorage.getItem(OWNER)===uid; }
function controls() {
  const uid=auth.currentUser?.uid;
  login.hidden=!!uid;
  sync.hidden=!uid;
  logout.hidden=!uid;
  login.disabled=busy;
  logout.disabled=busy;
  try { sync.disabled=busy||!uid||!owned(uid); recovery.hidden=!localStorage.getItem(RECOVERY); }
  catch { sync.disabled=true; recovery.hidden=true; }
  download.hidden=!pendingRemote||!uid||pendingRemote.uid!==uid;
}
function schedule() {
  clearTimeout(timer);
  timer=setTimeout(()=>{void synchronize(false)},2000);
}
function anchorFor(uid,today) {
  const raw=localStorage.getItem(anchorKey(uid));
  if(raw===null)return null;
  const a=JSON.parse(raw);
  if(!Number.isSafeInteger(a.revision)||a.revision<1)throw Error('invalid-anchor');
  return {...a,payload:decode(a.payload,today)};
}
function setAnchor(uid,payload,revision) {
  localStorage.setItem(anchorKey(uid),JSON.stringify({payload,revision}));
}
function backup(raw,name) {
  const url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
}
async function synchronize(manual) {
  const uid=auth.currentUser?.uid;
  if(!uid||busy)return;
  try {
    if(!owned(uid)) {status('এই ডিভাইসের লোকাল অগ্রগতি অন্য অ্যাকাউন্টের হতে পারে। সিঙ্ক বন্ধ।',true);return}
    if(!navigator.onLine) {status('অফলাইন। অগ্রগতি এই ডিভাইসে সেভ হচ্ছে।');return}
    busy=true;controls();
    const before=bridge.read(), today=before.today;
    const local=encode(before.data,today), base=anchorFor(uid,today);
    status('সিঙ্ক যাচাই হচ্ছে…');
    const ref=doc(db,'users',uid,'sync','sutro');
    const result=await runTransaction(db,async tx=>{
      if(auth.currentUser?.uid!==uid)throw Error('account-changed');
      const s=await tx.get(ref);
      let remote=null, revision=0;
      if(s.exists()){
        const d=s.data();
        if(d.schema!==1||!Number.isSafeInteger(d.revision)||d.revision<1)throw Error('invalid-cloud');
        remote=decode(d.payload,today);revision=d.revision;
      }
      // A revision regression indicates a replaced/deleted server record, not a safe update.
      const action=(base&&revision<base.revision)?'conflict':decide({base:base?.payload??null,local,remote});
      if(action==='push'){
        if(auth.currentUser?.uid!==uid||!owned(uid)||bridge.read().raw!==before.raw)throw Error('local-changed');
        tx.set(ref,{schema:1,revision:revision+1,payload:local,updatedAt:serverTimestamp()});
        return {action,payload:local,revision:revision+1};
      }
      return {action,payload:remote,revision};
    }, {maxAttempts:3});
    if(auth.currentUser?.uid!==uid||!owned(uid))return;
    if(result.action==='conflict'){
      pendingRemote=result.payload===null?null:{uid,payload:result.payload};
      status('দুই কপিতে আলাদা পরিবর্তন আছে। কোনো কপিই বদলানো হয়নি। লোকাল ও ক্লাউড ব্যাকআপ রেখে মিলিয়ে নাও।',true);return;
    }
    if(result.action==='pull'){
      pendingRemote={uid,payload:result.payload};
      // Never reset an ongoing activity in the background.
      if(!(manual&&el('preferences').open)&&interacted){
        status('অন্য ডিভাইসে নতুন অগ্রগতি আছে। সেটিংস খুলে এখন সিঙ্ক করো।',true);return;
      }
      if(!bridge.apply(JSON.parse(result.payload),before.raw)){
        status('এই ডিভাইসে নতুন পরিবর্তন হয়েছে বা ব্যাকআপ রাখা যায়নি। কোনো অগ্রগতি বদলানো হয়নি।',true);return;
      }
    }
    setAnchor(uid,result.payload,result.revision);
    pendingRemote=null;
    status('সিঙ্ক হয়েছে।');
    // Changes while a network request was in flight must not be discarded.
    if(encode(bridge.read().data,today)!==result.payload)schedule();
  }catch(e){
    const code=e?.code||e?.message;
    if(code==='local-changed'){status('নতুন অগ্রগতি আবার সিঙ্ক করা হবে।');schedule()}
    else if(code==='local-unsaved')status('লোকাল ডেটা সেভ হয়নি। ব্যাকআপ নাও ও অন্য ট্যাব বন্ধ করে রিলোড করো।',true);
    else if(code==='permission-denied')status('ক্লাউড সিঙ্ক অনুমোদিত নয়। লোকাল অগ্রগতি অক্ষত আছে।',true);
    else status('এখন সিঙ্ক করা যায়নি। লোকাল অগ্রগতি অক্ষত আছে। আবার চেষ্টা করো।',true);
  } finally {busy=false;controls()}
}
el('cloudOpen').addEventListener('click',()=>bridge.open());
sync.addEventListener('click',()=>void synchronize(true));
download.addEventListener('click',()=>{
  if(pendingRemote?.uid===auth.currentUser?.uid)backup(pendingRemote.payload,'sutro-cloud-progress.json');
});
recovery.addEventListener('click',()=>{
  try{const raw=localStorage.getItem(RECOVERY);if(raw)backup(raw,'sutro-before-cloud-sync.json')}catch{}
});
login.addEventListener('click',async()=>{
  if(busy)return;
  busy=true;controls();
  try{
    const user=(await signInWithPopup(auth,new GoogleAuthProvider())).user;
    session.resume();
    const owner=localStorage.getItem(OWNER);
    if(owner&&owner!==user.uid){
      status('এই ডিভাইসে অন্য Google অ্যাকাউন্টের অগ্রগতি আছে। সাইন আউট করো।',true);return;
    }
    bridge.read(); // do not bind if local data is unsafe to read
    localStorage.setItem(OWNER,user.uid);
    busy=false;controls();
    await synchronize(true);
  }catch{status('Google দিয়ে সাইন ইন সম্পন্ন হয়নি। লোকাল পড়া চালু আছে।',true)}
  finally{busy=false;controls()}
});
logout.addEventListener('click',async()=>{
  if(busy)return;
  busy=true;controls();
  try{await session.logout();pendingRemote=null;status('সাইন আউট হয়েছে। লোকাল অগ্রগতি এই ডিভাইসে আছে।')}
  catch{status('সাইন আউট করা যায়নি। আবার চেষ্টা করো।',true)}
  finally{busy=false;controls()}
});
onAuthStateChanged(auth,user=>{
  const uid=user?.uid||null;
  if(uid!==activeUid)pendingRemote=null;
  activeUid=uid;controls();
  if(busy)return;
  if(!uid){status('Google দিয়ে সাইন ইন করলে অগ্রগতি সিঙ্ক হবে।');return}
  try {
    if(owned(uid))void synchronize(false);
    else status('অ্যাকাউন্টটি এই ডিভাইসের সঙ্গে যুক্ত নয়। সাইন আউট করে Google দিয়ে সিঙ্ক চালু করো।',true);
  }catch{status('লোকাল স্টোরেজ পাওয়া যাচ্ছে না। সিঙ্ক বন্ধ।',true)}
});
window.addEventListener('sutro-progress-changed',()=>{if(auth.currentUser)schedule()});
window.addEventListener('online',()=>{void synchronize(false);if(session.state!==STATES.DENIED)void session.recoverToApp()});
onAuthStateChanged(auth,user=>{if(user)void session.recoverToApp();else if(session.state!==STATES.LOGGED_OUT)session.ensure()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){void synchronize(false);if(auth.currentUser&&session.state!==STATES.DENIED)void session.recoverToApp()}});
setInterval(()=>{if(!document.hidden&&auth.currentUser&&navigator.onLine)void synchronize(false)},60000);
controls();
