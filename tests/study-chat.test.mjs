import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mount,promptFor,readTurns} from '../study-chat.js';
import {createSessionManager,STATES} from '../sutro/session-recovery.js';
const data=new Map(),listeners={};
class Element{
  constructor(){this.children=[];this.value=''}
  append(node){this.children.push(node)}
  replaceChildren(){this.children=[]}
  querySelector(k){return this[k]??=new Element()}
  attachShadow(){return this}
  showModal(){this.open=true}
  close(){this.open=false}
  addEventListener(){}
  focus(){}
}
Object.assign(globalThis,{
 document:{body:new Element(),createElement:()=>new Element()},
 window:{dispatchEvent(e){if(e.type==='study-chat-context')e.detail({title:'Personal',text:'Secret',personal:true})}},
 addEventListener:(k,f)=>listeners[k]=f,confirm:()=>true,BroadcastChannel:undefined,
 localStorage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}
});
const calls=[],key='test:owner',auth={currentUser:{uid:'owner'},onAuthStateChanged:()=>()=>{}};
let respond=()=>'<img onerror=bad>';
const client={key,auth,ask:async p=>{calls.push(p);return respond()}};
const root=mount(async()=>client),$=k=>root.querySelector(k);
const open=()=>$('#launch').onclick(),send=q=>{$('textarea').value=q;return $('form').onsubmit({preventDefault(){}})};
await open();assert.equal($('input').checked,false);
await send('first');assert(!calls[0].includes('Secret'));
assert.equal($('#log').children.at(-1).textContent,'<img onerror=bad>');
$('input').checked=true;await send('again');assert(calls[1].includes('Secret'));assert(calls[1].includes('first'));
$('#close').onclick();await open();assert.equal($('#log').children.length,4);
assert.equal(readTurns(data.get(key)).length,2);
$('#clear').onclick();assert(!data.has(key));
let resolve;respond=()=>new Promise(r=>resolve=r);
const pending=send('late');await send('duplicate');assert.equal(calls.length,3);
listeners['study-signout']();resolve('late');await pending;
assert(!data.has(key));assert.equal($('#log').children.length,0);
assert.equal(readTurns('bad').length,0);
const many=Array.from({length:52},(_,i)=>({q:'item-'+i,a:'a'}));
assert.equal(readTurns(JSON.stringify(many)).length,40);
assert.equal(JSON.parse(promptFor(many,'q',null).split('\n').at(-1)).history.length,6);
const locked=mount(async()=>{throw Error('login')});await locked['#launch'].onclick();
assert(locked.textarea.disabled);assert.equal(locked['#login'].hidden,false);
for(const phase of ['init','token']){
 data.clear();let unblock,entered;
 const ready=new Promise(r=>entered=r);
 function delay(){entered();return new Promise(r=>unblock=r)}
 const user={uid:'owner',getIdTokenResult:delay,getIdToken:async()=>'mock'};
 const a={currentUser:user,authStateReady:phase==='init'?delay:async()=>{},signOut:async()=>{a.currentUser=null}};
 const requests=[],session=createSessionManager({auth:a,online:()=>true,fetcher:async url=>{requests.push(url);return {status:204,ok:true}}});
 const work=session.ensure();await ready;const logout=session.logout();unblock({token:'test',expirationTime:new Date(Date.now()+3600000).toISOString()});
 assert.equal(await work,'stale');await logout;assert.deepEqual(requests,['/sutro/logout']);assert.equal(session.state,STATES.LOGGED_OUT);
 assert.equal(await createSessionManager({auth:a}).ensure(),'stale')
}
for(const f of ['sutro/private-login.js','sutro/ai-tutor.js','study-chat.js'])assert(!readFileSync(f,'utf8').includes("fetch('/sutro/session'"));
for(const f of ['index.html','sutro/index.html','basic/index.html','1-minute/index.html'])assert(readFileSync(f,'utf8').includes('src="/study-chat.js"'));
console.log('Chat and logout regression checks passed (mock DOM, auth and model)');
const {streamAnswer,timed}=await import('../study-chat.js');
const partial=[];
const model={generateContentStream:async()=>({stream:(async function*(){for(const t of ['২+৩',' = ৫'])yield {text:()=>t}})(),response:Promise.resolve({text:()=>'২+৩ = ৫'})})};
assert.equal(await streamAnswer(model,'q',()=>true,x=>partial.push(x)),'২+৩ = ৫');
assert.deepEqual(partial,['২+৩','২+৩ = ৫']);
assert.equal(await streamAnswer(model,'q',()=>false,()=>assert.fail()),undefined);
await assert.rejects(timed(new Promise(()=>{}),5,'gemini'),/gemini-timeout/);
console.log('Streaming, cancellation and timeout checks passed');
const {deliver}=await import('../study-chat.js');
let retries=0,checks=0,live=true;
const transport=Object.assign(Error('network'),{code:'fetch-error'});
const cfg={stream:model,full:{async generateContent(){retries++;return {response:{text:()=>'fallback'}}}},alive:()=>live,prompt:'test',progress:()=>{},partial:()=>{},recheck:async()=>{checks++}};
assert.equal(await deliver(cfg),'২+৩ = ৫');assert.equal(retries,0);
const failWith=e=>({generateContentStream:async()=>{throw e}});
assert.equal(await deliver({...cfg,stream:failWith(transport)}),'fallback');
assert.equal(checks,1);assert.equal(retries,1);
for(const status of [401,403,429])await assert.rejects(deliver({...cfg,stream:failWith({code:'fetch-error',status})}));
assert.equal(retries,1);
let late;const chunks=[];
const delayed={generateContentStream:()=>new Promise(r=>late=r)};
assert.equal(await deliver({...cfg,stream:delayed,partial:x=>chunks.push(x),limit:5}),'fallback');
late(await model.generateContentStream());await new Promise(r=>setTimeout(r,10));
assert.deepEqual(chunks,['']);assert.equal(retries,2);
await deliver({...cfg,stream:failWith(transport),recheck:async()=>live=false});assert.equal(retries,2);
console.log('Transport recovery, no retries on 401/403/429, stale chunks and logout passed');
