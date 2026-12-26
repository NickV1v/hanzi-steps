import {validateGame,validZone} from './activity.js';
import {validateChallenges,challengeSession} from './challenge.js';
import {restoreSentences} from './sentences.js';
import { emptyState, validateState, FORMATS, MAX_QUIZ_QUESTIONS, quizPlan, makeQuestion } from './model.js';
export const STORAGE_KEY = 'hanzi-progress-v1';
export function profileKeys(suffix='') {
  return {
    progress: STORAGE_KEY+suffix,
    legacy: 'hanzi-progress-before-v2'+suffix,
    lock: 'hanzi-progress-write'+suffix,
    sound: 'hanzi-sound-enabled'+suffix
  };
}
export function readState(catalog,pack={exercises:[]},keys=profileKeys()) {
  const raw = localStorage.getItem(keys.progress);
  return raw ? restoreState(JSON.parse(raw),catalog,pack) : emptyState();
}
// Local reloads and backups share the same validation. Never trust option labels or feedback.
export function restoreState(parsed,catalog,pack={exercises:[]}) {
  const safe=validateState(parsed,catalog), words=new Map(catalog.words.map(w=>[w.id,w]));
  Object.assign(safe,validateGame(parsed,catalog),restoreSentences(parsed,pack));
  if(parsed.version!==1 && parsed.pausedSentenceSession){
    const paused=restoreSentences({...parsed,sentenceSession:parsed.pausedSentenceSession},pack).sentenceSession;
    if(safe.sentenceSession && (paused.id===safe.sentenceSession.id || paused.kind===safe.sentenceSession.kind))throw new Error('Повреждены сохранённые занятия.');
    safe.pausedSentenceSession=paused;
  }
  safe.challenges=validateChallenges(parsed,safe,catalog);
  const lessons=new Map(catalog.lessons.map(l=>[l.id,l]));
  const validId=id=>words.has(id), s=parsed.session;
  if(s && typeof s.id==='string' && s.id.length<100 && [...FORMATS,'mixed'].includes(s.format)
    && Array.isArray(s.pool) && s.pool.length && s.pool.every(validId)
    && Number.isInteger(s.index) && s.index>=0 && s.index<MAX_QUIZ_QUESTIONS
    && Number.isInteger(s.total) && s.total>s.index && s.total<=MAX_QUIZ_QUESTIONS
    && Array.isArray(s.recent) && s.recent.every(validId)
    && Array.isArray(s.results) && s.results.every(r=>r && validId(r.wordId) && typeof r.correct==='boolean')) {
    const lessonIds=Array.isArray(s.lessonIds)?[...new Set(s.lessonIds.filter(id=>lessons.has(id)))]:undefined;
    const events=safe.history.filter(e=>e.token.startsWith(`${s.id}:`) && s.pool.includes(e.wordId));
    const answered=events.find(e=>e.token===`${s.id}:${s.index}`);
    const recent=[...new Set([...s.recent,...s.results.map(r=>r.wordId),...events.map(e=>e.wordId)])];
    const reviewKind=['due','weak'].includes(s.reviewKind)?s.reviewKind:undefined;
    const context={lessonIds,reviewKind};
    let question=null,feedback=null;
    if(answered){
      question=makeQuestion(words.get(answered.wordId),answered.format,catalog,Math.random,{lessonIds});
      // Even if edited course data no longer permits four options, preserve the answer explanation.
      question ||= {wordId:answered.wordId,format:answered.format,options:[]};
      const selected=s.feedback?.selected;
      feedback={correct:answered.correct,selected:answered.correct?answered.wordId:(selected!==answered.wordId && question.options.some(o=>o.id===selected)?selected:null)};
    } else if(s.question && s.pool.includes(s.question.wordId) && !recent.includes(s.question.wordId)
      && (s.format==='mixed'?FORMATS.includes(s.question.format):s.question.format===s.format)) {
      question=makeQuestion(words.get(s.question.wordId),s.question.format,catalog,Math.random,{lessonIds});
    }
    const remaining=catalog.words.filter(w=>s.pool.includes(w.id) && !recent.includes(w.id));
    const total=Math.min(s.total,s.index+Number(!!answered)+quizPlan(remaining,s.format,catalog,context,safe).eligibleCount);
    const results=events.map(e=>({wordId:e.wordId,correct:e.correct}));
    if(s.index<total) safe.session={id:s.id,updatedAt:Number.isFinite(s.updatedAt)?s.updatedAt:Number.isFinite(s.startedAt)?s.startedAt:0,zone:validZone(s.zone)?s.zone:safe.calendar.zone,format:s.format,pool:[...new Set(s.pool)],lessonIds,reviewKind,index:s.index,total,
      correct:results.filter(r=>r.correct).length,recent,results,question,feedback,lessonId:lessons.has(s.lessonId)?s.lessonId:null,node:['meaning','listening'].includes(s.node) && s.node===s.format && s.lessonIds?.length===1 && s.lessonIds[0]===s.lessonId?s.node:null};
  }
  const study=parsed.study;
  if(study && Array.isArray(study.pool) && study.pool.length && study.pool.every(validId)
    && new Set(study.pool).size===study.pool.length && Number.isInteger(study.index)
    && study.index>=0 && study.index<=study.pool.length && typeof study.revealed==='boolean') {
    const lesson=lessons.get(study.lessonId);
    if(study.lessonId===null || (lesson && lesson.words.length===study.pool.length && lesson.words.every((id,i)=>id===study.pool[i])))
      safe.study={zone:validZone(study.zone)?study.zone:safe.calendar.zone,lessonId:study.lessonId,pool:[...study.pool],index:study.index,revealed:study.revealed,
        updatedAt:Number.isFinite(study.updatedAt)?study.updatedAt:0,id:typeof study.id==='string'?study.id:crypto.randomUUID(),runSeen:Array.isArray(study.runSeen)?[...new Set(study.runSeen.filter(id=>study.pool.includes(id)))]:[],completed:study.completed===true};
  }
  if(parsed.result && typeof parsed.result.id==='string'){
    const events=safe.history.filter(e=>e.token.startsWith(`${parsed.result.id}:`));
    if(events.length) safe.result={id:parsed.result.id,total:events.length,correct:events.filter(e=>e.correct).length,
      results:events.map(e=>({wordId:e.wordId,correct:e.correct}))};
  }
  for(const e of safe.activities){
    const events=e.type==='quiz'?safe.history.filter(h=>h.token.startsWith(`${e.id}:`)):['sentences','dialogues'].includes(e.type)?safe.sentenceHistory.filter(h=>h.token.startsWith(`${e.id}:`)):null;
    if(events && (events.length!==e.total || events.filter(h=>h.correct).length!==e.correct || new Set(events.map(h=>h.token)).size!==e.total))throw new Error('Результат занятия не совпадает с историей.');
    if(['sentences','dialogues'].includes(e.type) && events.some(h=>{const exercise=pack.exercises.find(x=>x.id===h.exerciseId && x.version===h.version);return exercise && (exercise.lessonId!==e.lessonId || (exercise.kind || 'sentences')!==e.type);}))throw new Error('Результат относится к другому заданию.');
    if(e.type==='quiz' && (new Set(events.map(h=>h.wordId)).size!==e.total || (e.node && events.some(h=>h.format!==e.node || !lessons.get(e.lessonId)?.words.includes(h.wordId)))))throw new Error('Некорректный результат узла урока.');
  }
  if(s?.dailyDay){
    const d=safe.challenges[s.dailyDay];safe.session=d?challengeSession(d,safe,catalog):null;
  }
  if(parsed.result?.dailyDay && safe.result)safe.result.dailyDay=parsed.result.dailyDay;
  return safe;
}
export function writeState(state,keys=profileKeys()) {
  const raw=localStorage.getItem(keys.progress);
  let legacy=false;try{legacy=raw && JSON.parse(raw).version===1;}catch{}
  if(legacy && !localStorage.getItem(keys.legacy))localStorage.setItem(keys.legacy,raw);
  localStorage.setItem(keys.progress, JSON.stringify(state));
}
