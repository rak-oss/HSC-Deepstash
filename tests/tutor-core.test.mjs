import assert from 'node:assert/strict';
import {normalizeCard,makePrompt,activationReady,authorized} from '../sutro/tutor-core.js';
import {tutorConfig} from '../sutro/ai-tutor-config.js';
const card={id:'q1-1',name:'গড়',formula:'x̄ = Σxᵢ/n',notes:'n বার',page:1,privateProgress:'NEVER_SEND',email:'NEVER_SEND'};
for(const mode of ['explain','example','why']){
  const prompt=makePrompt(card,mode);
  assert(prompt.includes(card.formula));
  assert(!prompt.includes('NEVER_SEND'));
  assert(prompt.includes('"bookPage":1'));
}
assert.throws(()=>makePrompt(card,'other'));
assert.throws(()=>normalizeCard({...card,id:'u123'}));
assert.throws(()=>normalizeCard({...card,page:128}));
assert.throws(()=>normalizeCard({...card,formula:'a'.repeat(3001)}));
assert(!activationReady(tutorConfig,tutorConfig.origin));
const c={...tutorConfig,enabled:true,ownerUid:'synthetic-adult-uid',appCheckSiteKey:'synthetic-public-key-12345'};
assert(activationReady(c,c.origin));
assert(!activationReady(c,'https://other.example'));
assert(!authorized(c,c.origin,{uid:'not-owner',emailVerified:true}));
assert(!authorized(c,c.origin,{uid:c.ownerUid,emailVerified:false}));
assert(authorized(c,c.origin,{uid:c.ownerUid,emailVerified:true}));
console.log('AI tutor core: 18 assertions passed; config fails closed.');
