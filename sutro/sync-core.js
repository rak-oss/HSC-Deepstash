// Conservative snapshot synchronization. Never silently discard concurrent edits.
export const MAX_BYTES = 350000;
const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const integer = x => Number.isSafeInteger(x) && x >= 0;
const id = x => /^(?:b\d+|q\d+-\d+|u\d+)$/.test(x);
const keys = (x, allowed) => record(x) && Object.keys(x).every(k => allowed.includes(k));
const str = x => typeof x === 'string';
const fail = () => { throw new Error('invalid-progress'); };
function map(value, parse) {
  if (!record(value)) fail();
  const out = {};
  for (const k of Object.keys(value).sort()) {
    if (!id(k)) fail();
    out[k] = parse(value[k]);
  }
  return out;
}
export function snapshot(value, today) {
  if (!record(value) || !integer(today) || !integer(value.day) ||
      !integer(value.intro) || !integer(value.extra ?? 0)) fail();
  const cards = map(value.cards, c => {
    if (!keys(c, ['l','due','w','hc']) || !integer(c.l) || c.l > 5 ||
        !integer(c.due) || !integer(c.w ?? 0) ||
        !(c.hc === undefined || c.hc === 1)) fail();
    return {l:c.l,due:c.due,w:c.w??0,...(c.hc===1?{hc:1}:{})};
  });
  const pr = map(value.pr, p => {
    if (!keys(p,['n','ok']) || !integer(p.n) || !integer(p.ok) || p.ok>p.n) fail();
    return {n:p.n,ok:p.ok};
  });
  if (!Array.isArray(value.custom) || !Array.isArray(value.qh) || value.qh.length>5) fail();
  const ids=new Set();
  const custom=value.custom.map(c=>{
    if (!keys(c,['id','s','n','f','v']) || !str(c.id) || !/^u\d+$/.test(c.id) ||
        ids.has(c.id) || !['p','c','m','i','o'].includes(c.s) ||
        !str(c.n) || !str(c.f) || !str(c.v??'')) fail();
    ids.add(c.id);
    return {id:c.id,s:c.s,n:c.n,f:c.f,v:c.v??''};
  });
  const qh=value.qh.map(q=>{
    if (!keys(q,['s','n']) || !integer(q.s) || !integer(q.n) || q.s>q.n) fail();
    return {s:q.s,n:q.n};
  });
  const result = {cards,custom,pr,qh,day:today,intro:value.day===today?value.intro:0,extra:value.day===today?(value.extra??0):0};
  if (new TextEncoder().encode(JSON.stringify(result)).length > MAX_BYTES) fail();
  return result;
}
export const encode = (value,today) => JSON.stringify(snapshot(value,today));
export function decode(payload,today) {
  if (typeof payload !== 'string' || new TextEncoder().encode(payload).length > MAX_BYTES) fail();
  return encode(JSON.parse(payload),today);
}
export function isEmpty(payload) {
  const x=JSON.parse(payload);
  return !Object.keys(x.cards).length&&!Object.keys(x.pr).length&&!x.custom.length&&!x.qh.length&&!x.intro&&!x.extra;
}
// base, local and remote are validated canonical strings. No last-write-wins.
export function decide({base,local,remote}) {
  if (remote===null) return base===null?'push':'conflict';
  if (local===remote) return 'same';
  if (base!==null) {
    if (local===base) return 'pull';
    if (remote===base) return 'push';
    return 'conflict';
  }
  // A fresh device may safely receive progress, never overwrite an existing cloud snapshot.
  return isEmpty(local)?'pull':'conflict';
}
