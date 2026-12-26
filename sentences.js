import {completeActivity,validZone} from './activity.js';
export const approved=exercise=>exercise.review?.status==='approved' && !!exercise.review.reviewer && !!exercise.review.date && !!exercise.audio?.url && exercise.audio?.reviewed===true;
// Local release is distinct from teacher approval. Never relabel TTS as reviewed.
export const published=e=>approved(e) || (e.release==='local' && e.review?.status==='editorial' && !!e.review.reviewer && !!e.review.date && !!e.audio?.url && e.audio.status==='synthetic-unreviewed');
export function usableExercises(pack,lessonId,preview=false,kind='sentences'){return pack.exercises.filter(e=>e.lessonId===lessonId && (e.kind || 'sentences')===kind && (preview || published(e)));}
const courseIndexes=new WeakMap();
function courseIndex(catalog){
  if(!courseIndexes.has(catalog)){
    const lessons=[...catalog.lessons].sort((a,b)=>a.level-b.level || a.number-b.number),words=new Map(catalog.words.map(w=>[w.id,w])),first=new Map();
    lessons.forEach((l,i)=>l.words.forEach(id=>{if(!first.has(id))first.set(id,i);}));
    const spelling=new Map(),characters=new Map();
    for(const [id,index] of first){
      const text=words.get(id)?.hanzi;
      if(!text)continue;
      if(!spelling.has(text))spelling.set(text,index);
      for(const char of text)if(!characters.has(char))characters.set(char,index);
    }
    courseIndexes.set(catalog,{lessons,words,first,spelling,characters});
  }
  return courseIndexes.get(catalog);
}
export function lessonVocabulary(catalog,lessonId){
  const {lessons,words,first}=courseIndex(catalog),end=lessons.findIndex(l=>l.id===lessonId);
  const ids=new Set([...first].filter(([,i])=>i<=end).map(([id])=>id));
  const characters=new Set([...ids].flatMap(id=>[...(words.get(id)?.hanzi || '').matchAll(/\p{Script=Han}/gu)].map(m=>m[0])));
  return {ids,characters};
}
export function sentenceVocabularyErrors(exercise,catalog){
  // The same course is checked at startup for every exercise. Reuse first
  // occurrences rather than constructing thousands of overlapping word sets.
  const {words,lessons,first,spelling,characters}=courseIndex(catalog),errors=[];
  const end=lessons.findIndex(l=>l.id===exercise.lessonId);
  const known=id=>first.get(id)<=end;
  if(end<0)return ['Неизвестный урок'];
  for(const token of exercise.tokens || []){
    const word=words.get(token.wordId);
    if(!word || word.hanzi!==token.text)errors.push(`Нет точного словарного слова: ${token.text}`);
    else if(!known(word.id))errors.push(`Слово из будущего урока: ${word.hanzi}`);
  }
  for(const id of exercise.wordIds || [])if(!known(id))errors.push(`Недоступное слово: ${words.get(id)?.hanzi || id}`);
  for(const char of exercise.hanzi || '')if(/\p{Script=Han}/u.test(char) && !(characters.get(char)<=end))errors.push(`Незнакомый иероглиф: ${char}`);
  // Check only substrings delimited by whole tokens. A spelling is allowed
  // once one reading has been taught, but each token still needs its exact ID.
  for(const order of exercise.orders || []){
    for(let start=0;start<order.length;start++){
      let text='';
      for(let stop=start;stop<order.length;stop++){
        text+=order[stop];
        if(text.length<2 || !(spelling.get(text)>end))continue;
        // A numeral followed by 个 and 人 is a counter construction.
        const counted=text==='个人' && order[start]==='个' && /[这那哪几一二两三四五六七八九十]$/u.test(order[start-1] || '');
        if(!counted)errors.push(`Составное слово из будущего урока: ${text}`);
      }
    }
  }
  return [...new Set(errors)];
}
export function validatePack(pack,catalog){
  if(pack?.version!==1 || !Array.isArray(pack.exercises))throw new Error('Некорректный набор предложений.');
  const seen=new Set(),{words,lessons}=courseIndex(catalog);
  for(const e of pack.exercises){
    if(e.kind==='dialogues'){validateDialogue(e,catalog);if(seen.has(e.id))throw new Error('Повтор ID: '+e.id);seen.add(e.id);continue;}
    if(e.kind && e.kind!=='sentences')throw new Error('Неизвестный вид задания: '+e.id);
    if(!e.id || seen.has(e.id) || !Number.isInteger(e.version) || e.version<1 || !lessons.some(l=>l.id===e.lessonId)
      || !e.ru || !e.hanzi || !e.pinyin || !e.explanation || !e.source || !e.license || !Array.isArray(e.wordIds) || e.wordIds.some(id=>!words.has(id))
      || !Array.isArray(e.tokens) || e.tokens.length<2 || new Set(e.tokens.map(t=>t.id)).size!==e.tokens.length || e.tokens.some(t=>!t.id || !t.text || !words.has(t.wordId))
      || !Array.isArray(e.orders) || !e.orders.length)throw new Error('Некорректное упражнение: '+e.id);
    const bag=e.tokens.map(t=>t.text).sort().join('\u0000');
    if(e.orders.some(o=>!Array.isArray(o) || [...o].sort().join('\u0000')!==bag))throw new Error('Некорректный порядок: '+e.id);
    // Full sentence cannot hide a name, number, or another word outside the tokens.
    const plain=e.hanzi.replace(/[\p{P}\p{Z}\s]/gu,'');
    if(plain!==e.orders[0].join('') || !/^[\p{Script=Han}]+$/u.test(plain))throw new Error('Текст не совпадает со словами: '+e.id);
    const tokenWords=new Set(e.tokens.map(t=>t.wordId));
    if(new Set(e.wordIds).size!==e.wordIds.length || tokenWords.size!==e.wordIds.length || e.wordIds.some(id=>!tokenWords.has(id)))throw new Error('Список слов не совпадает с элементами: '+e.id);
    const errors=sentenceVocabularyErrors(e,catalog);
    if(errors.length)throw new Error(`${e.id}: ${errors.join('; ')}`);
    seen.add(e.id);
  }
  return pack;
}
function validateDialogue(e,catalog){
  const fail=message=>{throw new Error(`${e.id}: ${message}`);};
  if(!e.id || !Number.isInteger(e.version) || e.version<1 || !e.ru || !e.pinyin || !e.explanation || !e.source || !e.license || !Array.isArray(e.turns) || e.turns.length<2)fail('Некорректный диалог');
  const all=e.turns.flatMap(t=>t.tokens || []);
  if(e.turns.some(t=>!['A','B'].includes(t.speaker) || !t.ru || !t.pinyin || !Array.isArray(t.tokens) || !t.tokens.length || !['。','？','！'].includes(t.punctuation)) || all.some(t=>!t.id || !t.text || !t.wordId || typeof t.gap!=='boolean' || !['','，','；','：'].includes(t.after)) || new Set(all.map(t=>t.id)).size!==all.length)fail('Некорректные реплики');
  const gaps=all.filter(t=>t.gap);
  if(gaps.length<1 || !Array.isArray(e.tokens) || e.tokens.length<2 || new Set(e.tokens.map(t=>t.id)).size!==e.tokens.length || JSON.stringify(e.tokens.slice(0,gaps.length))!==JSON.stringify(gaps.map(({id,text,wordId})=>({id,text,wordId}))))fail('Пропуски не совпадают с набором слов');
  const distractors=e.tokens.slice(gaps.length);
  if(distractors.some(t=>!t.id || !t.text || !t.wordId || all.some(a=>a.id===t.id || a.text===t.text)) || new Set(distractors.map(t=>t.text)).size!==distractors.length)fail('Некорректные лишние слова');
  if(!Array.isArray(e.orders) || e.orders.length!==1 || JSON.stringify(e.orders[0])!==JSON.stringify(gaps.map(t=>t.text)))fail('Ответ не совпадает с пропусками');
  if(e.hanzi!==e.turns.map(t=>t.tokens.map(t=>t.text+t.after).join('')+t.punctuation).join(''))fail('Текст диалога не совпадает с репликами');
  const ids=[...new Set([...all,...distractors].map(t=>t.wordId))];
  if(!Array.isArray(e.wordIds) || new Set(e.wordIds).size!==e.wordIds.length || ids.length!==e.wordIds.length || ids.some(id=>!e.wordIds.includes(id)))fail('Список слов не совпадает с диалогом');
  const errors=sentenceVocabularyErrors({...e,tokens:[...all,...distractors],orders:e.turns.map(t=>t.tokens.map(t=>t.text))},catalog);
  if(errors.length)fail(errors.join('; '));
}
export const answerLength=exercise=>exercise.kind==='dialogues'?exercise.orders[0].length:exercise.tokens.length;
export function sentenceCorrect(exercise,ids){
  const tokens=new Map(exercise.tokens.map(t=>[t.id,t.text]));
  if(ids.length!==answerLength(exercise) || new Set(ids).size!==ids.length || ids.some(id=>!tokens.has(id)))return false;
  const texts=ids.map(id=>tokens.get(id));return exercise.orders.some(o=>o.every((text,i)=>text===texts[i]));
}
const shuffled=ids=>{const out=[...ids];for(let i=out.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[out[i],out[j]]=[out[j],out[i]];}return out;};
function shuffledBank(exercise){
  const bank=shuffled(exercise.tokens.map(t=>t.id));
  if(!sentenceCorrect(exercise,bank))return bank;
  // With two-token greetings an ordinary shuffle exposes the answer half the time.
  for(let i=0;i<bank.length;i++)for(let j=i+1;j<bank.length;j++){
    const candidate=[...bank];[candidate[i],candidate[j]]=[candidate[j],candidate[i]];
    if(!sentenceCorrect(exercise,candidate))return candidate;
  }
  return bank;
}
export function startSentences(state,pack,lessonId,preview=false,kind='sentences'){
  const exercises=usableExercises(pack,lessonId,preview,kind);if(!exercises.length)return state;
  const other=state.sentenceSession && (state.sentenceSession.kind || 'sentences')!==kind;
  const pausedSentenceSession=other?state.sentenceSession:state.pausedSentenceSession || null,saved=other?state.pausedSentenceSession:null;
  if(saved && (saved.kind || 'sentences')===kind && saved.lessonId===lessonId && saved.preview===preview && !saved.done && !saved.blocked)return {...state,pausedSentenceSession,sentenceSession:{...saved,updatedAt:Date.now()}};
  return {...state,pausedSentenceSession,sentenceSession:{id:crypto.randomUUID(),zone:state.calendar.zone,lessonId,preview,kind,index:0,done:false,updatedAt:Date.now(),
    tasks:exercises.map(e=>({exerciseId:e.id,version:e.version,bank:shuffledBank(e),order:kind==='dialogues'?Array(answerLength(e)).fill(null):[],first:null,checked:false}))}};
}
// Fixed gap positions: moving a placed word swaps occupied slots; a bank word
// replaces the occupant, which returns to the bank. Identical words are interchangeable.
export function placeDialogueToken(state,id,index=null){
  const s=state.sentenceSession;if(!s || s.kind!=='dialogues' || s.done || s.blocked)return state;
  const tasks=s.tasks.map(t=>({...t,order:[...t.order]})),t=tasks[s.index],from=t.order.indexOf(id);
  if(!t.bank.includes(id) || (index!==null && (!Number.isInteger(index) || index<0 || index>=t.order.length)))return state;
  if(index===null){if(from<0)return state;t.order[from]=null;}
  else{const old=t.order[index];if(from>=0)t.order[from]=old;t.order[index]=id;}
  t.checked=false;return {...state,sentenceSession:{...s,tasks,updatedAt:Date.now()}};
}
export function moveToken(state,id,index=null){
  const s=state.sentenceSession;if(!s || s.kind==='dialogues' || s.done || s.blocked)return state;
  const tasks=s.tasks.map(t=>({...t,order:[...t.order]})),t=tasks[s.index];
  if(!t.bank.includes(id))return state;
  const was=t.order.includes(id);t.order=t.order.filter(x=>x!==id);
  if(index!==null || !was)t.order.splice(index===null?t.order.length:Math.max(0,Math.min(index,t.order.length)),0,id);
  t.checked=false;return {...state,sentenceSession:{...s,tasks,updatedAt:Date.now()}};
}
export function checkSentence(state,pack,assisted=false,now=Date.now()){
  const s=state.sentenceSession;if(!s || s.done || s.blocked)return state;
  const tasks=s.tasks.map(t=>({...t})),t=tasks[s.index],e=pack.exercises.find(e=>e.id===t.exerciseId);
  if(!e || (!assisted && (t.order.length!==answerLength(e) || t.order.some(id=>id===null))))return state;
  if(!t.first)t.first={order:[...t.order],correct:!assisted && sentenceCorrect(e,t.order),assisted,at:now};
  t.checked=true;
  const token=`${s.id}:${s.index}`,history=state.sentenceHistory;
  return {...state,sentenceHistory:s.preview || history.some(h=>h.token===token)?history:[...history,{token,exerciseId:e.id,version:e.version,...t.first}],sentenceSession:{...s,tasks,updatedAt:Date.now()}};
}
export function nextSentence(state,at=Date.now()){
  const s=state.sentenceSession;if(!s || s.done || s.blocked || !s.tasks[s.index].first)return state;
  if(s.index+1<s.tasks.length)return {...state,sentenceSession:{...s,index:s.index+1,updatedAt:at}};
  const next={...state,sentenceSession:{...s,done:true,updatedAt:at}},correct=s.tasks.filter(t=>t.first.correct).length;
  const kind=s.kind || 'sentences';
  return s.preview?next:completeActivity(next,{id:s.id,type:kind,lessonId:s.lessonId,node:kind,total:s.tasks.length,correct,zone:s.zone},at);
}
export function restoreSentences(input,pack){
  if(input.version===1)return {sentenceHistory:[],sentenceSession:null};
  const fail=()=>{throw new Error('Повреждены данные предложений. Исходный прогресс не заменён.');};
  const first=(f,e)=>{
    if(!f || !Array.isArray(f.order) || f.order.some(id=>typeof id!=='string' && id!==null) || typeof f.correct!=='boolean' || typeof f.assisted!=='boolean' || !Number.isFinite(f.at))fail();
    const placed=f.order.filter(id=>id!==null);
    if(new Set(placed).size!==placed.length || (e && placed.some(id=>!e.tokens.some(t=>t.id===id))))fail();
    if(e && e.kind!=='dialogues' && placed.length!==f.order.length)fail();
    if(e?.kind==='dialogues' && (f.order.length!==answerLength(e) || (!f.assisted && placed.length!==f.order.length)))fail();
    if(e && f.correct!==(!f.assisted && sentenceCorrect(e,f.order)))fail();
    return {order:[...f.order],correct:f.correct,assisted:f.assisted,at:f.at};
  };
  if(!Array.isArray(input.sentenceHistory))fail();const ids=new Set();
  const sentenceHistory=input.sentenceHistory.map(h=>{
    if(!h || typeof h.token!=='string' || ids.has(h.token) || typeof h.exerciseId!=='string' || !Number.isInteger(h.version))fail();ids.add(h.token);
    const e=pack.exercises.find(e=>e.id===h.exerciseId && e.version===h.version);
    return {token:h.token,exerciseId:h.exerciseId,version:h.version,...first(h,e)};
  });
  const s=input.sentenceSession;if(!s)return {sentenceHistory,sentenceSession:null};
  if(!validZone(s.zone) || typeof s.id!=='string' || typeof s.lessonId!=='string' || typeof s.preview!=='boolean' || typeof s.done!=='boolean' || !Array.isArray(s.tasks) || !s.tasks.length || s.tasks.length>100 || !Number.isInteger(s.index) || s.index<0 || s.index>=s.tasks.length)fail();
  const kind=s.kind || 'sentences';if(!['sentences','dialogues'].includes(kind))fail();
  let blocked=false;
  const tasks=s.tasks.map((t,i)=>{
    if(!t || typeof t.exerciseId!=='string' || !Number.isInteger(t.version) || !Array.isArray(t.order) || !Array.isArray(t.bank) || typeof t.checked!=='boolean' || new Set(t.bank).size!==t.bank.length || new Set(t.order.filter(id=>id!==null)).size!==t.order.filter(id=>id!==null).length || t.order.some(id=>!(kind==='dialogues' && id===null) && !t.bank.includes(id)) || t.bank.some(id=>typeof id!=='string') || (kind==='dialogues' && (!t.order.length || t.order.length>t.bank.length)))fail();
    const e=pack.exercises.find(e=>e.id===t.exerciseId && e.version===t.version && e.lessonId===s.lessonId);
    if(!e || (!s.preview && !published(e)))blocked=true;
    if(e && ((e.kind || 'sentences')!==kind || (kind==='dialogues' && t.order.length!==answerLength(e)) || t.bank.length!==e.tokens.length || t.bank.some(id=>!e.tokens.some(t=>t.id===id))))fail();
    const answer=t.first?first(t.first,e):null;
    if((i<s.index || s.done || t.checked) && !answer)fail();
    if(answer && !s.preview){const h=sentenceHistory.find(h=>h.token===`${s.id}:${i}`);if(!h || h.exerciseId!==t.exerciseId || h.version!==t.version || JSON.stringify(first(h,e))!==JSON.stringify(answer))fail();}
    return {exerciseId:t.exerciseId,version:t.version,bank:[...t.bank],order:[...t.order],first:answer,checked:t.checked};
  });
  if(new Set(tasks.map(t=>t.exerciseId)).size!==tasks.length)fail();
  return {sentenceHistory,sentenceSession:{id:s.id,zone:s.zone,lessonId:s.lessonId,preview:s.preview,kind,index:s.index,done:s.done,tasks,blocked,updatedAt:Number.isFinite(s.updatedAt)?s.updatedAt:0}};
}
