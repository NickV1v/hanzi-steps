import {gameDefaults} from './activity.js';
export const DAY = 86400000;
export const FORMAT_LABELS = {meaning:'Иероглиф → перевод',listening:'Аудио → иероглиф',reverse:'Перевод → иероглиф',audioMeaning:'Аудио → перевод'};
export const FORMATS = Object.keys(FORMAT_LABELS);
export const isAudioFormat = format => ['listening','audioMeaning'].includes(format);
export const answerField = format => ['meaning','audioMeaning'].includes(format) ? 'ru' : 'hanzi';
export const MAX_QUIZ_QUESTIONS = 30;
export const questionCount = count => Math.min(count, count <= 10 ? count : count <= 50 ? 15 : count <= 200 ? 20 : MAX_QUIZ_QUESTIONS);
export const emptyState = () => ({ ...gameDefaults(), version: 2, completed: [], records: {}, history: [], answered: [], learning: {}, notes: {}, study: null, session: null, preferences: {level:1,part:"",format:"mixed",celebrate:true}, reports: [], lastExport: null, result: null });
export const keyFor = (id, format) => `${id}:${format}`;
export const belongsToLevel = (word, level) => (word.levels || [word.level]).includes(level);
export function personalWords(catalog, state) {
  const ids = new Set(catalog.lessons.filter(l => state.completed.includes(l.id)).flatMap(l => l.words));
  return catalog.words.filter(w => ids.has(w.id));
}
export function toggleLesson(state, id) {
  return { ...state, completed: state.completed.includes(id) ? state.completed.filter(x => x !== id) : [...state.completed, id] };
}
export function updateRecord(old = {}, correct, now = Date.now()) {
  const sameDay = old.lastSuccess && Math.floor(old.lastSuccess / DAY) === Math.floor(now / DAY);
  const successes = correct ? (old.successDays || 0) + (sameDay ? 0 : 1) : 0;
  const interval = correct ? Math.min(60, sameDay ? Math.max(1, old.interval || 1) : Math.max(1, (old.interval || 0.4) * 2.4)) : 0;
  return { attempts: (old.attempts || 0) + 1, errors: (old.errors || 0) + Number(!correct),
    recentError: (old.recentError || 0) * 0.65 + (correct ? 0 : 0.35), successDays: successes,
    lastSuccess: correct ? now : (old.lastSuccess || 0), last: now, interval,
    due: now + (correct ? interval * DAY : 10 * 60000) };
}
export function recordAnswer(state, { token, wordId, format, correct }, now = Date.now()) {
  if (state.answered.includes(token)) return state;
  const key = keyFor(wordId, format);
  return { ...state, records: { ...state.records, [key]: updateRecord(state.records[key], correct, now) },
    answered: [...state.answered, token], history: [...state.history, { token, wordId, format, correct, at: now }] };
}
export function priority(record, now = Date.now()) {
  if (!record) return 3;
  const overdue = Math.max(0, (now - record.due) / DAY);
  return 0.3 + (record.due <= now ? 3 : 0) + Math.min(overdue, 5) + (record.recentError || 0) * 6;
}
export function statusFor(state, id) {
  const records = FORMATS.map(f => state.records[keyFor(id, f)]).filter(Boolean);
  if (!records.length) return 'new';
  if (records.some(r => r.recentError > 0.2)) return 'weak';
  if (['meaning','listening'].every(f => state.records[keyFor(id,f)]?.successDays >= 3)) return 'known';
  return 'learning';
}
function needsReview(word, format, state, kind, now) {
  if (isAudioFormat(format) && !word.audio) return false;
  const r = state.records[keyFor(word.id,format)];
  return kind === 'weak' ? r?.recentError > 0.2 : !r || r.due <= now;
}
export function reviewWords(pool, state, kind, format = 'mixed', now = Date.now()) {
  const formats = format === 'mixed' ? FORMATS : [format];
  return pool.filter(w => formats.some(f => needsReview(w,f,state,kind,now)));
}
export function lessonProgress(lesson, state) {
  const counts = {new:0,weak:0,learning:0,known:0};
  lesson.words.forEach(id=>counts[statusFor(state,id)]++);
  return {...counts,viewed:state.learning?.[lesson.id]?.seen.length || 0,total:lesson.words.length};
}
export function wordOfDay(pool, date = new Date()) {
  if (!pool.length) return null;
  // Use the user's local day, not UTC; keep the choice stable within that day.
  const day = `${date.getFullYear()}-${date.getMonth()+1}-${date.getDate()}`;
  let hash=0;for(const c of day) hash=(Math.imul(hash,31)+c.charCodeAt(0))>>>0;
  return [...pool].sort((a,b)=>a.id.localeCompare(b.id))[hash % pool.length];
}
export function startStudy(state, pool, lesson = null, restart = false) {
  const ids = [...new Set(pool.map(w=>w.id))];
  if (!ids.length) return state;
  if(lesson && !restart && state.study?.lessonId===lesson.id && state.study.index<state.study.pool.length && ids.every((id,i)=>state.study.pool[i]===id))return revealStudy({...state,session:null});
  const index = lesson && !restart ? Math.min(state.learning?.[lesson.id]?.position || 0,ids.length) : 0;
  return revealStudy({...state,session:null,preferences:{...state.preferences,...(lesson?{level:lesson.level,part:lesson.part || ""}:{})},study:{id:crypto.randomUUID(),zone:state.calendar.zone,lessonId:lesson?.id || null,pool:ids,index,revealed:false,updatedAt:Date.now(),runSeen:[],completed:false}});
}
export function revealStudy(state) {
  const s=state.study;if(!s || s.index>=s.pool.length || (s.revealed && s.runSeen?.includes(s.pool[s.index]))) return state;
  const learning={...state.learning};
  if(s.lessonId){const old=learning[s.lessonId];learning[s.lessonId]={seen:[...new Set([...(old?.seen || []),s.pool[s.index]])],position:s.index,updatedAt:Date.now()};}
  return {...state,learning,study:{...s,revealed:true,runSeen:[...new Set([...(s.runSeen || []),s.pool[s.index]])]}};
}
export function moveStudy(state, step) {
  state=revealStudy(state);
  const s=state.study;if(!s)return state;
  const index=Math.max(0,Math.min(s.pool.length,s.index+step));
  const learning={...state.learning};
  if(s.lessonId) learning[s.lessonId]={seen:learning[s.lessonId]?.seen || [],position:index,updatedAt:Date.now()};
  return revealStudy({...state,learning,study:{...s,index,revealed:false,updatedAt:Date.now()}});
}
export const searchText = text => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, '');
export function shuffle(items, rng = Math.random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [result[i], result[j]] = [result[j], result[i]]; }
  return result;
}
// Catalogs are immutable after loading. Index lesson membership once, not per question.
const courseIndexes = new WeakMap();
function courseIndex(catalog) {
  if (!courseIndexes.has(catalog)) {
    const lessons = [...(catalog.lessons || [])].sort((a,b) => a.level-b.level || a.number-b.number);
    const memberships = new Map();
    lessons.forEach((lesson,index) => lesson.words.forEach(id => {
      if (!memberships.has(id)) memberships.set(id,[]);
      memberships.get(id).push(index);
    }));
    courseIndexes.set(catalog,{lessons,memberships,words:new Map(catalog.words.map(w=>[w.id,w])),eligibility:new Map()});
  }
  return courseIndexes.get(catalog);
}
export const hanziLength = text => (text.match(/\p{Script=Han}/gu) || []).length;

// The anchor is the selected lesson, or the earliest occurrence in the test's scope.
export function distractorWindow(word, catalog, context = {}) {
  const {lessons,memberships} = courseIndex(catalog);
  const anchor = (memberships.get(word.id) || []).find(index =>
    context.lessonId ? lessons[index].id === context.lessonId :
      !context.lessonIds || context.lessonIds.includes(lessons[index].id));
  return anchor === undefined ? [] : lessons.slice(Math.max(0,anchor-2),anchor+1);
}

// Exact length first, then +/-1 only to fill remaining slots. Never leave the window.
export function makeQuestion(word, format, catalog, rng = Math.random, context = {}) {
  if (isAudioFormat(format) && !word.audio) return null;
  const window = distractorWindow(word,catalog,context);
  if (!window.length) return null;
  const current = window.at(-1);
  const currentIds = new Set(current.words);
  const previousIds = new Set(window.slice(0,-1).flatMap(l=>l.words).filter(id=>!currentIds.has(id)));
  const index = courseIndex(catalog);
  const length = hanziLength(word.hanzi);
  const field = answerField(format);
  const seen = new Set([word[field]]);
  const meanings = w => [w.ru,...(w.additionalMeanings || [])].join(';').toLowerCase().split(/[;,]/).map(s => s.trim()).filter(Boolean);
  const answerMeanings = new Set(meanings(word));
  const candidates = [];
  for (const difference of [0,1]) {
    for (const ids of [currentIds,previousIds]) {
      const pool = [...ids].map(id=>index.words.get(id)).filter(w=>w && w.id!==word.id && Math.abs(hanziLength(w.hanzi)-length)===difference);
      const ordered=shuffle(pool,rng);
      if(context.preferredOptionIds)ordered.sort((a,b)=>Number(context.preferredOptionIds.includes(b.id))-Number(context.preferredOptionIds.includes(a.id)));
      for (const w of ordered) {
        if (seen.has(w[field]) || w.hanzi === word.hanzi || (w.meaningGroup && w.meaningGroup === word.meaningGroup) || (meanings(w).some(m => answerMeanings.has(m))) || (isAudioFormat(format) && w.sound === word.sound)) continue;
        seen.add(w[field]); candidates.push(w);
        if (candidates.length === 3) return {wordId:word.id,lessonId:current.id,format,
          options:shuffle([word,...candidates],rng).map(w=>({id:w.id,label:w[field]}))};
      }
    }
  }
  return null;
}
// Count each word once in mixed mode, provided at least one format is usable.
// Cache by actual anchor lesson: changing scope can change a word's eligibility.
export function quizPlan(pool, format, catalog, context = {}, state = emptyState()) {
  const {eligibility} = courseIndex(catalog);
  const formats = format === 'mixed' ? FORMATS : [format];
  const seen = new Set();
  let eligibleCount = 0;
  for (const word of pool) {
    if (seen.has(word.id)) continue;
    seen.add(word.id);
    const lessonId = distractorWindow(word,catalog,context).at(-1)?.id;
    if (!lessonId) continue;
    if (formats.some(f => {
      if(context.reviewKind && !needsReview(word,f,state,context.reviewKind,Date.now())) return false;
      const key = JSON.stringify([word.id,lessonId,f]);
      if (!eligibility.has(key)) eligibility.set(key,!!makeQuestion(word,f,catalog,()=>0.5,{lessonId}));
      return eligibility.get(key);
    })) eligibleCount++;
  }
  return {eligibleCount,total:questionCount(eligibleCount)};
}
export function selectQuestion(pool, format, state, catalog, recent = [], now = Date.now(), rng = Math.random, context = {}) {
  const formats = format === 'mixed' ? FORMATS : [format];
  // Select a word before constructing distractors: linear work for a large catalog.
  const used = new Set(recent);
  const candidates = pool.filter(w => !used.has(w.id)).flatMap(w => formats.filter(f => (!isAudioFormat(f) || w.audio) && (!context.reviewKind || needsReview(w,f,state,context.reviewKind,now))).map(f => ({wordId:w.id,format:f,word:w})));
  // Every fourth question uses the least recently checked word, keeping coverage broad.
  const coverage = recent.length % 4 === 3;
  if (coverage) candidates.sort((a,b) => (state.records[keyFor(a.wordId,a.format)]?.last || 0) - (state.records[keyFor(b.wordId,b.format)]?.last || 0));
  while (candidates.length) {
    let selected = 0;
    if (!coverage) {
      const weights = candidates.map(q => priority(state.records[keyFor(q.wordId,q.format)],now));
      let ticket = rng() * weights.reduce((a,b) => a+b,0);
      selected = weights.length-1;
      for (let i=0;i<weights.length;i++) {ticket-=weights[i];if(ticket<=0){selected=i;break;}}
    }
    const candidate = candidates[selected];
    const question = makeQuestion(candidate.word,candidate.format,catalog,rng,context);
    if (question) return question;
    candidates.splice(selected,1);
  }
  return null;
}
export function validateState(input, catalog) {
  const fail = () => { throw new Error('Файл прогресса повреждён или имеет неподдерживаемый формат.'); };
  if (!input || ![1,2].includes(input.version) || !Array.isArray(input.completed) || !input.records || typeof input.records !== 'object' || Array.isArray(input.records) || !Array.isArray(input.history) || !Array.isArray(input.answered)) fail();
  const wordIds = new Set(catalog.words.map(w => w.id)), lessonIds = new Set(catalog.lessons.map(l => l.id));
  const safe = emptyState();
  if (input.completed.some(x => typeof x !== 'string' || !lessonIds.has(x))) fail();
  safe.completed = [...new Set(input.completed)];
  for (const [key, r] of Object.entries(input.records)) {
    const i = key.lastIndexOf(':'), id = key.slice(0, i), format = key.slice(i + 1);
    if (!wordIds.has(id) || !FORMATS.includes(format) || !r || typeof r !== 'object') fail();
    const fields = ['attempts','errors','recentError','successDays','lastSuccess','last','interval','due'];
    if (fields.some(f => typeof r[f] !== 'number' || !Number.isFinite(r[f]) || r[f] < 0) || r.errors > r.attempts || r.recentError > 1) fail();
    safe.records[key] = Object.fromEntries(fields.map(f => [f, r[f]]));
  }
  if (input.answered.some(x => typeof x !== 'string' || x.length > 200)) fail();
  safe.answered = [...new Set(input.answered)];
  for (const e of input.history) {
    if (!e || !wordIds.has(e.wordId) || !FORMATS.includes(e.format) || typeof e.correct !== 'boolean' || !Number.isFinite(e.at) || typeof e.token !== 'string') fail();
    safe.history.push({token:e.token, wordId:e.wordId, format:e.format, correct:e.correct, at:e.at});
  }
  if(input.learning !== undefined) {
    if(!input.learning || typeof input.learning!=='object' || Array.isArray(input.learning)) fail();
    for(const [id,entry] of Object.entries(input.learning)) {
      const lesson=catalog.lessons.find(l=>l.id===id);
      if(!lesson || !entry || !Array.isArray(entry.seen) || entry.seen.some(id=>!lesson.words.includes(id)) || !Number.isInteger(entry.position) || entry.position<0 || entry.position>lesson.words.length) fail();
      safe.learning[id]={seen:[...new Set(entry.seen)],position:entry.position,...(Number.isFinite(entry.updatedAt)?{updatedAt:entry.updatedAt}:{})};
    }
  }
  if(input.notes !== undefined) {
    if(!input.notes || typeof input.notes!=='object' || Array.isArray(input.notes)) fail();
    for(const [id,note] of Object.entries(input.notes)) {
      if(!wordIds.has(id) || typeof note!=='string' || note.length>500) fail();
      safe.notes[id]=note;
    }
  }
  const prefs=input.preferences;
  if(prefs && typeof prefs==='object') {
    if([1,2,3,4,5,6].includes(prefs.level))safe.preferences.level=prefs.level;
    if(['','A','B'].includes(prefs.part))safe.preferences.part=prefs.part;
    if([...FORMATS,'mixed'].includes(prefs.format))safe.preferences.format=prefs.format;
    if(typeof prefs.celebrate==='boolean')safe.preferences.celebrate=prefs.celebrate;
  }
  if(Number.isFinite(input.lastExport) && input.lastExport>0)safe.lastExport=input.lastExport;
  if(input.reports!==undefined){
    if(!Array.isArray(input.reports) || input.reports.length>1000)fail();
    safe.reports=input.reports.map(r=>{
      if(!r || !wordIds.has(r.wordId) || typeof r.text!=='string' || !r.text.trim() || r.text.length>1000 || !Number.isFinite(r.at))fail();
      return {wordId:r.wordId,text:r.text,at:r.at};
    });
  }
  // Session payloads are restored separately, from validated catalog and answer history.
  return safe;
}

// Validate a frozen plan by replaying the same candidate rules with its choices preferred.
export function restoreQuestion(saved,catalog){
  if(!saved || !FORMATS.includes(saved.format) || !Array.isArray(saved.optionIds) || saved.optionIds.length!==4 || new Set(saved.optionIds).size!==4)return null;
  const word=catalog.words.find(w=>w.id===saved.wordId);if(!word || !saved.optionIds.includes(word.id))return null;
  const q=makeQuestion(word,saved.format,catalog,()=>.5,{lessonId:saved.lessonId,preferredOptionIds:saved.optionIds});
  if(!q || q.options.some(o=>!saved.optionIds.includes(o.id)))return null;
  return {...q,options:saved.optionIds.map(id=>q.options.find(o=>o.id===id))};
}
