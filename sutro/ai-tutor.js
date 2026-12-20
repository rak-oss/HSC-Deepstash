import {tutorConfig} from './ai-tutor-config.js';
import {activationReady,authorized,normalizeCard,makePrompt} from './tutor-core.js';
const $=id=>document.getElementById(id);
const dialog=$('aiTutor'),status=$('aiTutorStatus'),answer=$('aiTutorAnswer');
const actions=[...dialog.querySelectorAll('[data-tutor-mode]')];
let activeCard=null,busy=false,generation=0;
const available=activationReady(tutorConfig,location.origin);
function controls(){
  actions.forEach(b=>{b.disabled=busy||!activeCard||!available});
}
function say(value){status.textContent=value}
function clear(){generation++;activeCard=null;answer.textContent='';controls()}
dialog.addEventListener('close',clear);
$('aiTutorClose').addEventListener('click',()=>dialog.close());
window.addEventListener('sutro-tutor-open',e=>{
  if(dialog.open)return;
  try{
    activeCard=normalizeCard(e.detail);
    generation++;
    $('aiTutorName').textContent=activeCard.name;
    $('aiTutorFormula').textContent=activeCard.formula;
    $('aiTutorSource').textContent=activeCard.page?'বইয়ের পৃষ্ঠা '+activeCard.page:'আগের সূত্রের কার্ড';
    answer.textContent='';
    say(available?(busy?'আগের অনুরোধ শেষ হচ্ছে…':'কীভাবে বুঝতে চাও?'):'AI সংযোগ এখনও চালু করা হয়নি। যাচাই শেষ হলে এই অপশনগুলো সক্রিয় হবে।');
    controls();
    dialog.showModal();
  }catch{clear()}
});
actions.forEach(button=>button.addEventListener('click',async()=>{
  if(busy||!activeCard||!available||!dialog.open)return;
  const c=activeCard, run=generation, mode=button.dataset.tutorMode;
  busy=true;controls();answer.textContent='';say('AI Tutor ব্যাখ্যা তৈরি করছে…');
  let nextStatus='';
  try{
    const {app,appCheck}=await import('./firebase-init.js');
    const {getAuth}=await import('https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js');
    const auth=getAuth(app);
    await auth.authStateReady();
    if(!authorized(tutorConfig,location.origin,auth.currentUser))throw new Error('tutor-auth');
    const gate=await fetch('/sutro/session',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',cache:'no-store',body:JSON.stringify({idToken:await auth.currentUser.getIdToken()})});
    if(!gate.ok)throw new Error('tutor-auth');
    if(!appCheck)throw new Error('tutor-app-check');
    const {getToken}=await import('https://www.gstatic.com/firebasejs/13.5.1/firebase-app-check.js');
    await getToken(appCheck);
    if(run!==generation||!dialog.open)return;
    // Re-check immediately before making the only request.
    if(!authorized(tutorConfig,location.origin,auth.currentUser))throw new Error('tutor-auth');
    const {getAI,getGenerativeModel,GoogleAIBackend,ThinkingLevel}=await import('https://www.gstatic.com/firebasejs/13.5.1/firebase-ai.js');
    if(run!==generation||!dialog.open)return;
    if(!authorized(tutorConfig,location.origin,auth.currentUser))throw new Error('tutor-auth');
    const model=getGenerativeModel(getAI(app,{backend:new GoogleAIBackend()}),{
      model:tutorConfig.model,
      // Gemini 3.x thinking tokens share the output limit; with the old 1536 cap and default
      // thinking the visible answer could be cut off or empty. MINIMAL is rejected by
      // gemini-3.8-flash, so use LOW plus a larger cap.
      generationConfig:{maxOutputTokens:4096,thinkingConfig:{thinkingLevel:ThinkingLevel.LOW}}
    });
    const result=await model.generateContent(makePrompt(c,mode));
    if(run!==generation||!dialog.open||!authorized(tutorConfig,location.origin,auth.currentUser))return;
    const finish=result.response.candidates?.[0]?.finishReason;
    const message=result.response.text().trim();
    if(!message)throw new Error(finish==='MAX_TOKENS'?'tutor-too-long':finish?'tutor-finish-'+finish:'empty-answer');
    answer.textContent=message; // Never inject model-generated HTML.
    nextStatus='AI উত্তর · বইয়ের সঙ্গে মিলিয়ে নাও।';
  }catch(err){
    if(run!==generation||!dialog.open)return;
    nextStatus=err?.message==='tutor-auth'?'এই Tutor শুধু অনুমোদিত Google অ্যাকাউন্টের জন্য। সেটিংসে সাইন ইন করো।':
      err?.message==='tutor-app-check'?'AI নিরাপত্তা যাচাই সম্পন্ন হয়নি। কোনো প্রশ্ন পাঠানো হয়নি।':
      // Short non-secret code (e.g. AI/fetch-error, appCheck/...) so the real failure is visible.
      'এখন উত্তর পাওয়া যায়নি ('+String(err?.code||err?.message||'unknown').replace(/[^a-z0-9/_.-]/gi,'').slice(0,60)+')। কিছুক্ষণ পরে চেষ্টা করো। সাধারণ রিভিশন চালু আছে।';
  }finally{
    busy=false;controls();
    if(run===generation&&dialog.open&&nextStatus)say(nextStatus);
    else if(dialog.open&&activeCard)say('কীভাবে বুঝতে চাও?');
  }
}));
