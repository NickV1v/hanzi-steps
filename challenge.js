import {quizPlan,selectQuestion,restoreQuestion,FORMATS} from './model.js';
import {dayAt,completeActivity,validDay,validZone} from './activity.js';
const versions=new WeakMap();
export function contentVersion(catalog){
  if(!versions.has(catalog)){
    const text=JSON.stringify([catalog.words,catalog.lessons]);let a=2166136261,b=5381;
    for(let i=0;i<text.length;i++){a=Math.imul(a^text.charCodeAt(i),16777619);b=Math.imul(b,33)^text.charCodeAt(i);}
    versions.set(catalog,`${(a>>>0).toString(16)}-${(b>>>0).toString(16)}`);
  }
  return versions.get(catalog);
}
export function freezePlan(pool,format,state,catalog,lessonIds,rng=Math.random){
  const total=quizPlan(pool,format,catalog,{lessonIds},state).total,used=[],plan=[];
  for(let i=0;i<total;i++){
    const q=selectQuestion(pool,format,state,catalog,used,Date.now(),rng,{lessonIds});if(!q)break;
    used.push(q.wordId);plan.push({wordId:q.wordId,lessonId:q.lessonId,format:q.format,optionIds:q.options.map(o=>o.id)});
  }
  return plan;
}
export function createChallenge(state,plan,format,catalog,at=Date.now()){
  const day=dayAt(at,state.calendar.zone);
  if(!plan.length || state.challenges[day] || Object.values(state.challenges).some(d=>d.status==='active'))return state;
  const d={id:crypto.randomUUID(),day,zone:state.calendar.zone,startedAt:at,contentVersion:contentVersion(catalog),format,plan,cursor:0,status:'active'};
  return {...state,challenges:{...state.challenges,[day]:d}};
}
export function challengeSession(d,state,catalog){
  if(d.status!=='active' || d.contentVersion!==contentVersion(catalog))return null;
  const question=restoreQuestion(d.plan[d.cursor],catalog);if(!question)return null;
  const results=state.history.filter(e=>e.token.startsWith(`${d.id}:`));
  const event=results.find(e=>e.token===`${d.id}:${d.cursor}`);
  return {id:d.id,dailyDay:d.day,format:d.format,pool:d.plan.map(q=>q.wordId),lessonIds:[...new Set(d.plan.map(q=>q.lessonId))],index:d.cursor,total:d.plan.length,
    correct:results.filter(e=>e.correct).length,recent:results.map(e=>e.wordId),results:results.map(e=>({wordId:e.wordId,correct:e.correct})),question,
    feedback:event?{correct:event.correct,selected:event.correct?event.wordId:null}:null};
}
export function advanceChallenge(state,catalog,at=Date.now()){
  const s=state.session,d=state.challenges[s?.dailyDay];if(!d || !s.feedback || d.status!=='active')return state;
  if(d.cursor+1<d.plan.length){
    const next={...d,cursor:d.cursor+1},updated={...state,challenges:{...state.challenges,[d.day]:next}};
    return {...updated,session:challengeSession(next,updated,catalog)};
  }
  const events=d.plan.map((q,i)=>state.history.find(e=>e.token===`${d.id}:${i}`));if(events.some(e=>!e))return state;
  const correct=events.filter(e=>e.correct).length,day=dayAt(at,d.zone);
  const next={...d,status:'complete',completedAt:at,completedDay:day,late:day!==d.day};
  const updated=completeActivity({...state,challenges:{...state.challenges,[d.day]:next},session:null,result:{id:d.id,total:d.plan.length,correct,results:events.map(e=>({wordId:e.wordId,correct:e.correct})),dailyDay:d.day}},
    {id:d.id,type:'quiz',total:d.plan.length,correct,zone:d.zone},at);
  return updated;
}
export function closeChallenge(state,day){const d=state.challenges[day];return !d || d.status!=='active'?state:{...state,challenges:{...state.challenges,[day]:{...d,status:'closed'}},session:state.session?.dailyDay===day?null:state.session};}
export function validateChallenges(input,state,catalog){
  if(input.version===1)return {};
  const fail=()=>{throw new Error('Повреждено испытание дня. Исходная история не заменена.');};
  if(!input.challenges || typeof input.challenges!=='object' || Array.isArray(input.challenges))fail();
  const out={},ids=new Set();let active=0;
  for(const [day,d] of Object.entries(input.challenges)){
    if(!validDay(day) || !d || d.day!==day || typeof d.id!=='string' || d.id.length>100 || !validZone(d.zone) || !Number.isFinite(d.startedAt) || dayAt(d.startedAt,d.zone)!==day
      || ![...FORMATS,'mixed'].includes(d.format) || !['active','complete','closed','incompatible'].includes(d.status) || !Array.isArray(d.plan) || !d.plan.length || d.plan.length>30
      || !Number.isInteger(d.cursor) || d.cursor<0 || d.cursor>=d.plan.length || typeof d.contentVersion!=='string')fail();
    if(d.plan.some(q=>!q || typeof q.wordId!=='string' || typeof q.lessonId!=='string' || !FORMATS.includes(q.format) || !Array.isArray(q.optionIds) || q.optionIds.length!==4 || q.optionIds.some(id=>typeof id!=='string')))fail();
    if(new Set(d.plan.map(q=>q.wordId)).size!==d.plan.length)fail();
    if(!d.id || ids.has(d.id))fail();ids.add(d.id);
    const compatible=d.contentVersion===contentVersion(catalog) && d.plan.every(q=>(d.format==='mixed' || d.format===q.format) && restoreQuestion(q,catalog));
    const next={id:d.id,day,zone:d.zone,startedAt:d.startedAt,contentVersion:d.contentVersion,format:d.format,plan:d.plan.map(q=>({wordId:q.wordId,lessonId:q.lessonId,format:q.format,optionIds:[...q.optionIds]})),cursor:d.cursor,status:d.status==='complete'?'complete':compatible?d.status:'incompatible',blocked:!compatible};
    for(let i=0;i<d.plan.length;i++){
      const event=state.history.find(e=>e.token===`${d.id}:${i}`);
      if(event && (event.wordId!==d.plan[i].wordId || event.format!==d.plan[i].format))fail();
      if((i<d.cursor || d.status==='complete') && !event)fail();
    }
    if(d.status==='complete'){
      if(!Number.isFinite(d.completedAt) || d.completedAt<d.startedAt)fail();
      const completion=state.activities.find(e=>e.id===d.id);
      if(!completion || completion.type!=='quiz' || completion.at!==d.completedAt || completion.zone!==d.zone || completion.total!==d.plan.length)fail();
      next.completedAt=d.completedAt;next.completedDay=dayAt(d.completedAt,d.zone);next.late=next.completedDay!==day;
    }
    if(next.status==='active')active++;out[day]=next;
  }
  if(active>1)fail();return out;
}
