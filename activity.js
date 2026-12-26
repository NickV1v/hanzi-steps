// Calendar arithmetic uses civil dates, never elapsed 24-hour periods.
export const deviceZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
export function validZone(zone){try{new Intl.DateTimeFormat('en',{timeZone:zone});return typeof zone==='string';}catch{return false;}}
export function dayAt(at=Date.now(),zone=deviceZone()){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(at)).map(p=>[p.type,p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
export function shiftDay(day,amount){const d=new Date(`${day}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+amount);return d.toISOString().slice(0,10);}
export const validDay=day=>typeof day==='string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(`${day}T12:00:00Z`)) && shiftDay(day,0)===day;
export const gameDefaults=()=>({calendar:{zone:deviceZone()},activities:[],challenges:{},sentenceHistory:[],sentenceSession:null,pausedSentenceSession:null});
export function completeActivity(state,{id,type,lessonId=null,node=null,total,correct=null,zone=state.calendar.zone},at=Date.now()){
  if(!id || !total || state.activities.some(e=>e.id===id))return state;
  return {...state,activities:[...state.activities,{id,type,lessonId,node,total,correct,at,zone,day:dayAt(at,zone)}]};
}
export function streak(events,today){
  const days=[...new Set(events.map(e=>e.day).filter(d=>d<=today))].sort();let best=0,run=0,previous;
  for(const day of days){run=previous && shiftDay(previous,1)===day?run+1:1;best=Math.max(best,run);previous=day;}
  const set=new Set(days);let cursor=set.has(today)?today:shiftDay(today,-1),current=0;
  while(set.has(cursor)){current++;cursor=shiftDay(cursor,-1);}
  return {current,best,today:set.has(today)};
}
export function nodeProgress(state,lessonId,node){
  const completed=state.activities.filter(e=>e.lessonId===lessonId && e.node===node).sort((a,b)=>a.at-b.at);
  const active=node==='cards'?state.study?.lessonId===lessonId && state.study.index<state.study.pool.length:
    ['sentences','dialogues'].includes(node)?[state.sentenceSession,state.pausedSentenceSession].some(s=>s && (s.kind || 'sentences')===node && s.lessonId===lessonId && !s.done && !s.preview):
    state.session?.lessonId===lessonId && state.session.node===node;
  return {done:!!completed.length,last:completed.at(-1),active:!!active};
}
export function validateGame(input,catalog){
  const safe=gameDefaults(),fail=()=>{throw new Error('Повреждены данные занятий или календаря. Исходная история не заменена.');};
  if(input.version===1)return safe;
  if(!input.calendar || !validZone(input.calendar.zone) || !Array.isArray(input.activities))fail();
  safe.calendar={zone:input.calendar.zone};
  const ids=new Set(),lessonIds=new Set(catalog.lessons.map(l=>l.id));
  for(const e of input.activities){
    if(!e || typeof e.id!=='string' || !e.id || e.id.length>150 || ids.has(e.id) || !['cards','quiz','sentences','dialogues'].includes(e.type)
      || !Number.isFinite(e.at) || !validZone(e.zone) || !validDay(e.day) || dayAt(e.at,e.zone)!==e.day
      || (e.lessonId!==null && !lessonIds.has(e.lessonId)) || ![null,'cards','meaning','listening','sentences','dialogues'].includes(e.node)
      || !Number.isInteger(e.total) || e.total<1 || (e.correct!==null && (!Number.isInteger(e.correct) || e.correct<0 || e.correct>e.total)))fail();
    if(e.type==='cards' && (e.node!=='cards' || e.correct!==null))fail();
    if(['sentences','dialogues'].includes(e.type) && e.node!==e.type)fail();
    if(e.type==='quiz' && ![null,'meaning','listening'].includes(e.node))fail();
    ids.add(e.id);safe.activities.push({id:e.id,type:e.type,lessonId:e.lessonId,node:e.node,total:e.total,correct:e.correct,at:e.at,zone:e.zone,day:e.day});
  }
  return safe;
}
