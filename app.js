import {bindDialogueDrag} from './dialogue-drag.js';
import {dayAt,shiftDay,completeActivity,nodeProgress,validZone} from './activity.js';
import {freezePlan,createChallenge,challengeSession,advanceChallenge,closeChallenge} from './challenge.js';
import {validatePack,startSentences,placeDialogueToken,moveToken,checkSentence,nextSentence,usableExercises,sentenceCorrect} from './sentences.js';
import {streakButton,calendarView,routeView,sentenceView} from './learning-ui.js';
import {lessonMap,MAP_THEMES} from './lesson-map.js';
import {bindTokenDrag,tokenRects,animateTokenMoves,showSentenceFeedback} from './token-drag.js';
import { bindCardSwipe } from './card-swipe.js';
import { loadSoundPreference, soundEnabled, setSoundEnabled, playCue, stopEffects, setPronunciationActive } from './experience.js';
import { emptyState, personalWords, toggleLesson, statusFor, searchText, selectQuestion, recordAnswer, keyFor, belongsToLevel, quizPlan, FORMATS, FORMAT_LABELS, isAudioFormat, answerField, reviewWords, lessonProgress, wordOfDay, startStudy, revealStudy, moveStudy } from './model.js';
import { visualAids } from './visual-aids.js';
import { TOPICS, topicWords } from './topics.js';
import {connectTelegram} from './telegram.js';
import {createSync, syncControls, compareCopies} from './progress-sync.js';
import { readState, writeState, restoreState, profileKeys } from './storage.js';
const $ = s => document.querySelector(s);
const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icons = {
  home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  lessons:'<path d="M12 6Q8 3 3 4v14q5-1 9 2q4-3 9-2V4q-5-1-9 2Z"/><path d="M12 6v14"/>',
  dictionary:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 3v18M12 8h4M12 12h4"/>',
  review:'<path d="M20 7a9 9 0 1 0 1 8M20 3v5h-5"/><path d="M12 7v5l3 2"/>',
  sound:'<path d="M11 4 6 8H3v8h3l5 4zM15 8a6 6 0 0 1 0 8M18 4a11 11 0 0 1 0 16"/>',
  check:'<path d="m5 12 4 4L19 6"/>', close:'<path d="m6 6 12 12M18 6 6 18"/>',
  settings:'<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>',
  arrow:'<path d="M5 12h14m-6-6 6 6-6 6"/>', search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>'
};
const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[name] || icons.arrow}</svg>`;
const labels = {new:'Ещё не проверяли',weak:'Повторить',learning:'Запоминаю',known:'Узнаю'};
let catalog, state, page='home', level=1, bookPart='', wordLimit=80, dictionaryTab='personal', search='', lessonFilter='', statusFilter='', selectedFormat='mixed', selectedScope='personal', scopeLesson='', downloadBusy=false, storageBroken=false;
let wordIndex=new Map(), selectedTopic=TOPICS[0].id, dictionaryTopic='', dictionaryFiltersOpen=false;
let audioScope='level:1', dictionaryLevel=0, reviewLevel=1, reviewSettingsOpen=false, undoCompleted=null, markSelection=null;
let disposeCardSwipe=null,disposeTokenDrag=null,sentencePack={version:1,exercises:[]},calendarMonth='',lastStoredRaw=null,dialogueGap=0;

const audioWords=()=>{const pool=audioScope==='personal'?myWords():audioScope==='all'?catalog.words:audioScope.startsWith('lesson:')?(catalog.lessons.find(l=>l.id===audioScope.slice(7))?.words || []).map(getWord):catalog.words.filter(w=>belongsToLevel(w,Number(audioScope.split(':')[1])));const lessons=catalog.lessons.filter(l=>audioScope==='all' || (audioScope==='personal'?state.completed.includes(l.id):audioScope.startsWith('lesson:')?l.id===audioScope.slice(7):l.level===Number(audioScope.split(':')[1])));return [...pool.filter(w=>w.audio),...lessons.flatMap(lesson=>sentenceAudio(lesson.id))];};
const sentenceAudio=id=>[...usableExercises(sentencePack,id),...usableExercises(sentencePack,id,false,'dialogues')].map(e=>({audio:e.audio.url,audioBytes:e.audio.bytes || 0}));
let audio = null, audioGeneration=0, audioReady=false, toastTimer, backup=null;
const modal = $('#modal');
function toast(message,undo=false) { $('#toast').innerHTML=esc(message)+(undo?' <button data-action="undo-mark">Отменить</button>':''); $('#toast').classList.add('visible'); clearTimeout(toastTimer); toastTimer=setTimeout(()=>{$('#toast').classList.remove('visible');$('#toast').querySelector('button')?.remove();},undo?10000:4200); }
const isMini=document.documentElement.hasAttribute('data-telegram');
const personalServer=document.documentElement.hasAttribute('data-personal');
const locked=document.documentElement.hasAttribute('data-locked');
let protectedCourse=null,voiceContext=null;
let mini=null,keys=null,sync=null,comparison=null;
function rememberPage(hash) {
  // Telegram puts its launch parameters in the fragment. Leave it intact on reload.
  if (isMini) history.replaceState({page:hash.slice(1)},'');
  else history.replaceState(null,'',hash);
}
function showBack() { mini?.back(modal.open || page!=='home'); }
function telegramBack() {
  if (!state) return;
  if (modal.open) { modal.close(); return; }
  if (page==='review' && state.session) { $('[data-action="exit-quiz"]')?.click(); return; }
  stopAudio();page='home';rememberPage('#home');render();window.scrollTo(0,0);
}
modal.addEventListener('close',showBack);

function commit(next,fromCloud=false) {
  try { if(storageBroken) throw new Error('storage unavailable'); writeState(next,keys);
    lastStoredRaw=localStorage.getItem(keys.progress);state=next;
    if (!fromCloud) sync?.schedule();
    return true; }
  catch { toast('Не удалось сохранить прогресс. Освободите место или восстановите данные в настройках.'); return false; }
}
async function withProgressLock(fn){
  const run=async()=>{
    try{
      const raw=localStorage.getItem(keys.progress);
      if(raw!==lastStoredRaw && !storageBroken){state=readState(catalog,sentencePack,keys);lastStoredRaw=raw;}
      return await fn();
    }catch(e){toast(e.message || 'Не удалось сохранить действие.');}
  };
  return navigator.locks? navigator.locks.request(keys.lock,run):run();
}
const myWords = () => personalWords(catalog,state);
const getWord = id => wordIndex.get(id);
function nav() { return `<nav class="nav" aria-label="Разделы">${[['home','Главная'],['lessons','Уроки'],['dictionary','Словарь'],['review','Повторение']].map(([id,title])=>`<button data-action="nav" data-page="${id}" class="nav-item ${page===id?'active':''}" ${page===id?'aria-current="page"':''}>${icon(id)}<span>${title}</span></button>`).join('')}</nav>`; }
function render() {
  showBack();
  disposeCardSwipe?.();disposeCardSwipe=null;disposeTokenDrag?.();disposeTokenDrag=null;
  if(state.sentenceSession && page==='sentences')return renderSentences();
  if(state.session && page==='review') return renderQuiz();
  if(state.study && page==='study') return renderStudy();
  if(state.result && page==='result') return renderResult();
  $('#app').innerHTML = `<header class="topbar"><a class="brand" href="#home" data-action="nav" data-page="home"><span class="brand-mark" lang="zh">字</span><span>${isMini?'Китайский по шагам':'Мой китайский'}</span></a>${nav()}<div class="topbar-actions">${streakButton(state)}<button class="icon-button" data-action="settings" aria-label="Настройки">${icon('settings')}</button></div></header>
  <main id="main">${storageBroken?'<div class="notice error">Не удалось прочитать сохранённый прогресс. Исходные данные сохранены. Откройте настройки для восстановления.</div>':''}${page==='home'?homeView():page==='lessons'?lessonsView():page==='dictionary'?dictionaryView():reviewView()}</main>
`;
  bindForms();
}
function levels() { return `<div class="level-tabs" role="tablist" aria-label="Уровни HSK">${[1,2,3,4,5,6].map(n=>`<button id="hsk-tab-${n}" role="tab" class="level-tab ${n===level?'active':''}" data-action="level" data-level="${n}" aria-selected="${n===level}" aria-controls="hsk-map" tabindex="${n===level?0:-1}">HSK ${n}</button>`).join('')}</div>`; }
function visibleLessons() {return catalog.lessons.filter(l=>l.level===level && (!bookPart || l.part===bookPart));}
function parts() {return level>=4?`<div class="segmented book-parts" aria-label="Части учебника">${[['','Весь уровень'],['A','Книга A'],['B','Книга B']].map(([id,label])=>`<button data-action="part" data-part="${id}" class="${bookPart===id?'selected':''}" aria-pressed="${bookPart===id}">${label}</button>`).join('')}</div>`:'';}
const artwork = (name, className='') => `<img class="artwork ${className}" src="./art/${name}.png" alt="" aria-hidden="true" width="${name==='journey'?2172:1254}" height="${name==='journey'?724:1254}">`;
const celebration = () => !state.preferences.celebrate?'':`<div class="celebration" aria-hidden="true">${artwork('celebration')}${Array.from({length:9},(_,i)=>`<i style="--i:${i}"></i>`).join('')}</div>`;
function questionLabel(n){const mod=n%100,last=n%10;return `${n} ${mod>=11 && mod<=14?'вопросов':last===1?'вопрос':last>=2 && last<=4?'вопроса':'вопросов'}`;}
function formatLabel() {return FORMAT_LABELS[selectedFormat] || 'Вперемешку';}
function todayPlan() {
  const pool=reviewWords(myWords(),state,'due',selectedFormat);
  return {...quizPlan(pool,selectedFormat,catalog,{lessonIds:state.completed,reviewKind:'due'},state),pool};
}
function lessonLabel(l){return `HSK ${l.level}${l.part || ''} · Урок ${l.number}`;}
function nextLesson() {
  const route=catalog.lessons.filter(l=>l.level===state.preferences.level && (!state.preferences.part || l.part===state.preferences.part));
  const latest=route.filter(l=>state.learning[l.id] && !state.completed.includes(l.id)).sort((a,b)=>(state.learning[b.id].updatedAt || 0)-(state.learning[a.id].updatedAt || 0))[0];
  return latest || route.find(l=>!state.completed.includes(l.id));
}
function lessonTask(l,primary=true) {
  if(!l)return `<p>Все уроки выбранной книги отмечены.</p><button class="${primary?'primary':'text-button'}" data-action="nav" data-page="lessons">Выбрать другой урок</button>`;
  const progress=state.learning[l.id],finished=progress?.position>=l.words.length;
  const nextNode=['meaning','listening','sentences','dialogues'].find(node=>!nodeProgress(state,l.id,node).done && (['sentences','dialogues'].includes(node)?usableExercises(sentencePack,l.id,false,node).length:quizPlan(l.words.map(getWord),node,catalog,{lessonIds:[l.id]},state).total));
  const plan=['sentences','dialogues'].includes(nextNode)?{total:usableExercises(sentencePack,l.id,false,nextNode).length}:quizPlan(l.words.map(getWord),nextNode || 'meaning',catalog,{lessonIds:[l.id]},state);
  return `<section class="home-lesson" aria-label="Обучение"><p class="section-label">${lessonLabel(l)}</p><h2 lang="zh">${esc(l.title)}</h2><p class="muted">${esc(l.ru)}</p><p>${finished?'Карточки просмотрены':progress?`Просмотрено ${progress.seen.length} из ${l.words.length} карточек`:`${l.words.length} слов`}</p><div class="home-lesson-actions">${finished?`${plan.total?`<button class="${primary?'primary':'secondary'}" data-action="route-node" data-node="${nextNode || 'meaning'}" data-id="${l.id}">${nextNode==='dialogues'?'Заполни диалог':nextNode==='sentences'?'Собери фразу':`Проверить себя · ${nextNode==='listening'?'на слух · ':''}${questionLabel(plan.total)}`}</button>`:''}<button class="${primary && !plan.total?'primary':'text-button'}" data-action="restart-lesson" data-id="${l.id}">Посмотреть ещё раз</button><button class="text-button" data-action="toggle" data-id="${l.id}">${state.completed.includes(l.id)?'Снять отметку':'Отметить пройденным'}</button>`:`<button class="${primary?'primary':'secondary'}" data-action="learn-lesson" data-id="${l.id}">${progress?`Продолжить с карточки ${progress.position+1}`:'Начать урок'}</button>`}</div><button class="text-button" data-action="lesson" data-id="${l.id}">Все занятия урока</button></section>`;
}
function repeatTask(plan,primary=true) {
  return `<section class="today-repeat"><h2>Повторить слова</h2><p>${questionLabel(plan.total)} · ${formatLabel()}</p><button class="${primary?'primary':'secondary'}" data-action="quick-review" data-scope="due">Повторить · ${questionLabel(plan.total)}</button><button class="text-button" data-action="edit-review">Изменить</button></section>`;
}
function homeView() {
  const plan=todayPlan(),next=nextLesson(),s=state.study;
  const activeLesson=catalog.lessons.find(l=>l.id===s?.lessonId);
  const recent=s && (!activeLesson || (activeLesson.level===state.preferences.level && (!state.preferences.part || activeLesson.part===state.preferences.part))) && s.index<s.pool.length && Date.now()-(s.updatedAt || 0)<3*86400000;
  const sentence=state.sentenceSession, recentSentence=sentence && !sentence.done && !sentence.blocked && Date.now()-(sentence.updatedAt || 0)<3*86400000;
  const recentQuiz=state.session && (state.session.dailyDay || Date.now()-(state.session.updatedAt || 0)<3*86400000);
  let body;
  if(recentSentence && state.sentenceSession && !state.sentenceSession.done && !state.sentenceSession.blocked){body=`<section class="home-task"><h2>${state.sentenceSession.preview?'Черновой просмотр':sentence.kind==='dialogues'?'Диалог с пропусками':'Сборка фраз'}</h2><p>${sentence.kind==='dialogues'?'Диалог':'Фраза'} ${state.sentenceSession.index+1} из ${state.sentenceSession.tasks.length}</p><button class="primary" data-action="resume-sentences">${sentence.kind==='dialogues'?'Продолжить диалог':'Продолжить сборку'}</button></section>`;}
  else if(recentQuiz){const q=state.session;body=`<section class="home-task"><h2>Незаконченная тренировка</h2><p>Вопрос ${q.index+1} из ${q.total} · ${FORMAT_LABELS[q.format] || 'Вперемешку'}</p><button class="primary" data-action="resume-quiz">Продолжить повторение</button><button class="text-button" data-action="exit-quiz">Закончить тренировку</button></section>`;}
  else if(recent){const l=catalog.lessons.find(l=>l.id===s.lessonId);body=`<section class="home-task"><p class="section-label">${l?lessonLabel(l):'Карточки для повторения'}</p><h2>${l?esc(l.ru):'Продолжить карточки'}</h2><p>Карточка ${s.index+1} из ${s.pool.length}</p><button class="primary" data-action="resume-study">Продолжить с карточки ${s.index+1}</button></section>${plan.total?repeatTask(plan,false):''}`;}
  else if(myWords().length && dailyAvailable())body=dailyTile(true)+lessonTask(next,false)+(plan.total?repeatTask(plan,false):plan.pool.length?'<p>Для этих слов пока нет однозначных вопросов в повторении.</p><button class="secondary" data-action="due-cards">Карточки для повторения</button>':'<p class="small muted">Очередь повторения на сейчас пуста.</p>');
  else if(plan.total)body=repeatTask(plan)+lessonTask(next,false);
  else {
    const status=myWords().length?`<p class="today-status">${plan.pool.length?'Для этих слов пока нет однозначных вопросов. Повторите их в карточках.':'На сейчас всё повторено'}</p>${plan.pool.length?'<button class="secondary" data-action="due-cards">Карточки для повторения</button>':''}`:'';
    body=status+lessonTask(next);
  }
  return `<section class="page-heading"><h1>Сегодня</h1></section><div class="today-content">${body}${sentence && !sentence.done && !sentence.blocked && !recentSentence?'<button class="text-button" data-action="resume-sentences">Вернуться к заданию</button>':''}${state.session && !recentQuiz?'<button class="text-button" data-action="resume-quiz">Вернуться к тренировке</button>':''}${!dailyAvailable() && myWords().length?dailyTile(false):''}${s && s.index<s.pool.length && !recent && !state.session?'<button class="text-button" data-action="resume-study">Вернуться к последним карточкам</button>':''}${next || state.session || recent?`<button class="text-button" data-action="nav" data-page="lessons">${myWords().length || state.study?'Выбрать другой урок':'Выбрать свой урок'}</button>${!myWords().length?'<button class="text-button" data-action="daily-choose">Выбрать урок для испытания</button>':''}`:''}</div>`;
}
function lessonsView() {
  const lessons=visibleLessons(),done=lessons.filter(l=>state.completed.includes(l.id)).length,map=lessonMap(state,catalog,sentencePack,lessons,markSelection);
  return `<section class="page-heading"><h1>Уроки</h1></section><section class="course-panel course-map-panel" data-level="${level}">${levels()}<div id="hsk-map" role="tabpanel" aria-labelledby="hsk-tab-${level}">${parts()}<div class="map-heading"><div><h2>${MAP_THEMES[level-1]}</h2><p>Отмечено ${done} из ${lessons.length} уроков</p></div><span class="map-score" aria-label="Звёзд заработано: ${map.earned} из ${map.total}">★ ${map.earned}<small> / ${map.total}</small></span></div><details class="map-options" ${markSelection?'open':''}><summary>Отметки и задания</summary><p class="small muted">Каждая звезда — завершённое задание: знакомство, узнавание, на слух или сборка фраз, если она доступна. Нажмите на звезду, чтобы начать. Галочка добавляет слова урока в личный словарь независимо от звёзд.</p><div class="course-meta"><button class="text-button" data-action="select-lessons">${markSelection?'Отменить выбор':'Выбрать несколько'}</button><button class="text-button" data-action="mark-all">Отметить все ${lessons.length} уроков ${bookPart?`книги ${bookPart}`:`HSK ${level}`}</button></div></details>${markSelection?`<div class="map-selection"><button class="secondary" data-action="mark-selected" ${markSelection.size?'':'disabled'}>Добавить выбранные · ${markSelection.size}</button></div>`:''}${map.html}</div></section>`;
}
function markLessons(ids,toggle=false) {
  const previous=state.completed,before=myWords().length;
  const next=toggle?toggleLesson(state,ids[0]):{...state,completed:[...new Set([...previous,...ids])]};
  if(commit(next)){
    undoCompleted=previous;markSelection=null;render();
    const difference=myWords().length-before;
    toast(difference>=0?`Добавлено слов в личный словарь: ${difference}.`:`Убрано слов из личного словаря: ${-difference}. История ответов сохранена.`,true);
  }
}
function wordRow(w) {
  const status=statusFor(state,w.id);
  return `<article class="word-row"><button class="word-main" data-action="word" data-id="${w.id}"><span class="hanzi" lang="zh">${esc(w.hanzi)}</span><span class="pinyin">${esc(w.pinyin)}</span><span class="translation">${esc(w.ru)}</span>${status==='weak'?`<span class="word-weakness">Повторить: ${FORMATS.filter(f=>state.records[keyFor(w.id,f)]?.recentError>0.2).map(f=>FORMAT_LABELS[f]).join('; ')}</span>`:''}</button><span class="word-status ${status}">${labels[status]}</span><button class="sound-button" data-action="audio" data-id="${w.id}" aria-label="Послушать ${esc(w.hanzi)}">${icon('sound')}</button></article>`;
}
function filterChips() {
  const l=catalog.lessons.find(l=>l.id===lessonFilter),t=TOPICS.find(t=>t.id===dictionaryTopic);
  return `<div class="filter-chips">${[['level',dictionaryLevel?`HSK ${dictionaryLevel}`:''],['lesson',l?lessonLabel(l):''],['status',labels[statusFilter]],['topic',t?.label]].filter(([,label])=>label).map(([key,label])=>`<button class="filter-chip" data-action="clear-filter" data-key="${key}" aria-label="Убрать фильтр ${esc(label)}">${esc(label)} ×</button>`).join('')}</div>`;
}
function dictionaryView() {
  return `<section class="page-heading"><h1>Словарь</h1></section>
  ${dictionaryTab==='personal'?dailyPanel():''}<div class="dictionary-toolbar"><div class="segmented"><button data-action="dictionary-tab" data-value="personal" class="${dictionaryTab==='personal'?'selected':''}">Мой словарь</button><button data-action="dictionary-tab" data-value="all" class="${dictionaryTab==='all'?'selected':''}">Весь каталог</button></div><label class="search">${icon('search')}<input id="search" aria-label="Поиск слов" placeholder="Иероглиф, пиньинь или перевод" value="${esc(search)}"></label></div>
  <p class="search-scope">Поиск: ${dictionaryTab==='personal'?'мой словарь':'весь каталог'}${dictionaryLevel?` · HSK ${dictionaryLevel}`:''}</p>${filterChips()}<details class="disclosure dictionary-filters" ${dictionaryFiltersOpen?'open':''}><summary>Фильтры${[dictionaryLevel,lessonFilter,statusFilter,dictionaryTopic].filter(Boolean).length?` · ${[dictionaryLevel,lessonFilter,statusFilter,dictionaryTopic].filter(Boolean).length}`:''}</summary><div class="filters"><label>Уровень<select id="dictionary-level"><option value="0" ${dictionaryLevel===0?'selected':''}>Все уровни</option>${[1,2,3,4,5,6].map(n=>`<option value="${n}" ${dictionaryLevel===n?'selected':''}>HSK ${n}</option>`).join('')}</select></label><label>Урок<select id="dictionary-lesson"><option value="">Все уроки</option>${catalog.lessons.filter(l=>!dictionaryLevel || l.level===dictionaryLevel).map(l=>`<option value="${l.id}" ${lessonFilter===l.id?'selected':''}>HSK ${l.level}${l.part || ''} · ${l.number}. ${esc(l.ru)}</option>`).join('')}</select></label><label>Запоминание<select id="dictionary-status"><option value="">Все слова</option>${Object.entries(labels).map(([id,name])=>`<option value="${id}" ${statusFilter===id?'selected':''}>${name}</option>`).join('')}</select></label></div><div class="dictionary-extras"><label>Тема<select id="dictionary-topic"><option value="">Все темы</option>${TOPICS.map(t=>`<option value="${t.id}" ${dictionaryTopic===t.id?'selected':''}>${t.label}</option>`).join('')}</select></label></div></details><button class="secondary dictionary-cards" data-action="dictionary-cards">Карточки</button><div id="word-list">${dictionaryList()}</div>`;
}
function dictionaryWords() {
  let words=dictionaryTab==='personal'?myWords():catalog.words;
  const lesson=catalog.lessons.find(l=>l.id===lessonFilter);
  words=words.filter(w=>(!dictionaryLevel || belongsToLevel(w,dictionaryLevel)) && (!lesson || lesson.words.includes(w.id)) && (!statusFilter || statusFor(state,w.id)===statusFilter) && (!search || searchText(`${w.hanzi} ${w.pinyin} ${w.ru} ${(w.aliases || []).join(' ')} ${(w.additionalMeanings || []).join(' ')}`).includes(searchText(search))));
  return topicWords(words,dictionaryTopic);
}
function dictionaryList() {
  const words=dictionaryWords();
  if(!words.length) return `<div class="empty">${artwork('dictionary','empty-art')}<h2>${dictionaryTab==='personal' && !myWords().length?'Здесь будут ваши слова':'Слова не найдены'}</h2><button class="secondary" data-action="${!myWords().length && dictionaryTab==='personal'?'nav':'clear-filters'}" data-page="lessons">${!myWords().length && dictionaryTab==='personal'?'Выбрать уроки':'Сбросить фильтры'}</button></div>`;
  return `<p class="result-count">Слов: ${words.length}</p><div class="words">${words.slice(0,wordLimit).map(wordRow).join('')}</div>${words.length>wordLimit?`<button class="secondary load-more" data-action="more-words">Показать ещё (${words.length-wordLimit})</button>`:''}`;
}
function reviewView() {
  return `<section class="page-heading"><h1>Повторение</h1></section><div class="review-grid"><section class="setup-panel"><p class="review-summary">${scopeLabel()} · ${formatLabel()}</p><details class="disclosure review-settings" ${reviewSettingsOpen?'open':''}><summary>Изменить</summary><h2>Слова</h2><div class="scope-options">${[['personal','Мой словарь'],['due','Повторить сегодня'],['weak','Сложные слова'],['topic','По теме'],['lesson','Урок'],['level','Уровень HSK'],['all','Весь каталог']].map(([id,title])=>`<label class="radio-card"><input type="radio" name="scope" value="${id}" ${selectedScope===id?'checked':''}><span><b>${title}</b></span></label>`).join('')}</div>
  <div class="scope-detail">${selectedScope==='lesson'?`<label>Урок<select id="scope-lesson">${catalog.lessons.map(l=>`<option value="${l.id}" ${scopeLesson===l.id?'selected':''}>HSK ${l.level}${l.part || ''} · ${l.number}. ${esc(l.ru)}</option>`).join('')}</select></label>`:selectedScope==='level'?`<label>Уровень<select id="scope-level">${[1,2,3,4,5,6].map(n=>`<option value="${n}" ${reviewLevel===n?'selected':''}>HSK ${n}</option>`).join('')}</select></label>`:selectedScope==='topic'?`<label>Тема<select id="scope-topic">${TOPICS.map(t=>`<option value="${t.id}" ${selectedTopic===t.id?'selected':''}>${t.label}</option>`).join('')}</select></label>`:''}</div>
  <h2>Формат</h2><div class="format-options">${[['meaning','Иероглиф → русский'],['listening','Аудио → иероглиф'],['reverse','Русский → иероглиф'],['audioMeaning','Аудио → русский'],['mixed','Вперемешку']].map(([id,title])=>`<button data-action="format" data-format="${id}" aria-pressed="${selectedFormat===id}" class="format-card ${selectedFormat===id?'selected':''}"><b>${title}</b></button>`).join('')}</div>
  </details><div id="quiz-size" aria-live="polite">${quizSizeSummary()}</div>${reviewActions()}${selectedScope==='weak'?'<button class="text-button" data-action="weak-list">Список слов</button>':''}</section>
  </div>`;
}
function scopeLabel(){
  if(selectedScope==='lesson')return lessonLabel(catalog.lessons.find(l=>l.id===scopeLesson) || catalog.lessons[0]);
  if(selectedScope==='level')return `HSK ${reviewLevel}`;
  return {personal:'Мой словарь',due:'Повторить сегодня',weak:'Сложные слова',topic:TOPICS.find(t=>t.id===selectedTopic)?.label,all:'Весь каталог'}[selectedScope];
}
function currentPlan(){return quizPlan(poolForScope(),selectedFormat,catalog,{lessonIds:lessonIdsForScope(),reviewKind:reviewKind()},state);}
function reviewActions(){
  const pool=poolForScope(),total=currentPlan().total;
  return `<div id="review-actions">${total?'<button class="primary start-button" data-action="start">Начать тест</button>':`<button class="primary" data-action="nav" data-page="${!myWords().length?'lessons':'home'}">${!myWords().length?'Выбрать уроки':'На главную'}</button>`}${pool.length?'<button class="secondary cards-button" data-action="review-cards">Карточки</button>':''}</div>`;
}
function refreshReview(){ $('#quiz-size').innerHTML=quizSizeSummary();$('#review-actions').outerHTML=reviewActions();$('.review-summary').textContent=`${scopeLabel()} · ${formatLabel()}`; }
function poolForScope() {
  if(['due','weak'].includes(selectedScope)) return reviewWords(myWords(),state,selectedScope,selectedFormat);
  if(selectedScope==='topic') return topicWords(myWords(),selectedTopic);
  if(selectedScope==='personal') return myWords();
  if(selectedScope==='lesson') {const l=catalog.lessons.find(l=>l.id===(scopeLesson || catalog.lessons[0]?.id)); return catalog.words.filter(w=>l?.words.includes(w.id));}
  if(selectedScope==='level') return catalog.words.filter(w=>belongsToLevel(w,reviewLevel));
  return catalog.words;
}
function lessonIdsForScope() {
  if(selectedScope==='lesson') return [scopeLesson || catalog.lessons[0]?.id].filter(Boolean);
  if(selectedScope==='level') return catalog.lessons.filter(l=>l.level===reviewLevel).map(l=>l.id);
  if(['personal','due','weak','topic'].includes(selectedScope)) return [...state.completed];
  return catalog.lessons.map(l=>l.id);
}
function reviewKind() {return ['due','weak'].includes(selectedScope)?selectedScope:undefined;}
function emptyPoolMessage() {
  if(myWords().length && selectedScope==='weak')return 'Сложных слов пока нет.';
  if(myWords().length && selectedScope==='due')return 'На сейчас всё повторено в этом формате.';
  if(myWords().length && selectedScope==='topic')return 'В этой теме пока нет ваших слов.';
  return 'В личном словаре пока нет слов. Отметьте пройденные уроки.';
}
function quizCountNote(plan,wordCount){
  if(plan.total>=wordCount || !plan.total)return '';
  return `<details class="disclosure"><summary>Почему вопросов меньше, чем слов?</summary>${plan.total<plan.eligibleCount?'<p>Размер тренировки зависит от набора: до 10 слов — по числу слов; 11–50 — до 15 вопросов; 51–200 — 20; больше 200 — 30. Слова внутри теста не повторяются.</p>':''}${plan.eligibleCount<wordCount?'<p>Не для всех слов удалось подобрать четыре однозначных варианта. Все слова остаются в карточках.</p>':''}</details>`;
}
function quizSizeSummary() {
  const pool=poolForScope(),plan=currentPlan();
  return `<p><b>Вопросов: ${plan.total}</b></p>${!plan.total?`<p class="small muted">${!pool.length?emptyPoolMessage():'Не удалось подобрать однозначные варианты. Все слова доступны в карточках.'}</p>`:''}${quizCountNote(plan,pool.length)}`;
}
function chooseQuestion(session, recent=session.recent) {
  return selectQuestion(session.pool.map(getWord).filter(Boolean),session.format,state,catalog,recent,Date.now(),Math.random,{lessonIds:session.lessonIds,reviewKind:session.reviewKind});
}
function startQuiz() {
  const pool=poolForScope();
  if(!pool.length) {toast(emptyPoolMessage()); return;}
  const lessonIds=lessonIdsForScope(), {total}=quizPlan(pool,selectedFormat,catalog,{lessonIds,reviewKind:reviewKind()},state);
  const session={id:crypto.randomUUID(),zone:state.calendar.zone,startedAt:Date.now(),updatedAt:Date.now(),lessonId:selectedScope==='lesson'?(scopeLesson || catalog.lessons[0].id):null,node:selectedScope==='lesson' && ['meaning','listening'].includes(selectedFormat)?selectedFormat:null,format:selectedFormat,pool:pool.map(w=>w.id),lessonIds,reviewKind:reviewKind(),index:0,total,correct:0,recent:[],results:[],question:null,feedback:null};
  session.question=chooseQuestion(session,[]);
  if(!session.question) {toast('В окне текущего и двух предыдущих уроков недостаточно вариантов подходящей длины или аудио. Выберите другой набор.'); return;}
  if(commit({...state,result:null,session})) {audioReady=false; page='review';rememberPage('#quiz');render();}
}
function renderQuiz() {
  const s=state.session;
  if(!s.question) {
    const question=chooseQuestion(s);
    if(!question) {commit({...state,session:null}); render(); return;}
    state={...state,session:{...s,question}};
  }
  const session=state.session, q=session.question, w=getWord(q.wordId), feedback=session.feedback;
  $('#app').innerHTML=`<main class="quiz-page"><div class="quiz-top"><button class="icon-button" data-action="exit-quiz" aria-label="Завершить тренировку">${icon('close')}</button><span>Вопрос ${session.index+1} из ${session.total}</span><span class="quiz-score">${session.correct} верно</span></div><progress max="${session.total}" value="${session.index}"></progress><section class="question"><p class="section-label">${q.format==='reverse'?'Выберите китайское слово':q.format==='meaning'?'Выберите правильный перевод':q.format==='audioMeaning'?'Послушайте и выберите перевод':'Послушайте и выберите слово'}</p>${!isAudioFormat(q.format)?`<h1 class="${q.format==='reverse'?'question-translation':'question-hanzi'}" lang="${q.format==='reverse'?'ru':'zh'}">${esc(q.format==='reverse'?w.ru:w.hanzi)}</h1>`:`<button class="audio-question" data-action="question-audio" aria-label="Воспроизвести слово">${icon('sound')}</button><p id="audio-hint">Нажмите, чтобы послушать</p>`}<div class="answers ${answerField(q.format)==='hanzi'?'chinese-answers':''}">${q.options.map((o,i)=>`<button class="answer ${feedback?(o.id===w.id?'correct':o.id===feedback.selected?'incorrect':'dimmed'):''}" data-action="answer" data-id="${o.id}" ${feedback || (isAudioFormat(q.format) && !audioReady)?'disabled':''}><span class="answer-letter">${['А','Б','В','Г'][i]}</span><span ${answerField(q.format)==='hanzi'?'lang="zh"':''}>${esc(o.label)}</span>${feedback && o.id===w.id?icon('check'):''}</button>`).join('')}</div>${feedback?`<div class="feedback ${feedback.correct?'success':'retry'}" role="status"><div><b>${feedback.correct?'Верно!':'Правильный ответ'}</b><p><span lang="zh">${esc(w.hanzi)}</span> · ${esc(w.pinyin)} · ${esc(w.ru)}</p></div><button class="sound-button" data-action="audio" data-id="${w.id}" aria-label="Послушать правильный ответ">${icon('sound')}</button></div><button class="primary next-button" data-action="next">${session.index+1===session.total?'Посмотреть результат':'Следующий вопрос'}${icon('arrow')}</button>`:''}</section></main>`;
}
function answer(id) {
  const s=state.session;
  if(!s || s.feedback || (isAudioFormat(s.question.format) && !audioReady) || !s.question.options.some(o=>o.id===id)) return;
  const correct=id===s.question.wordId;
  const next=recordAnswer(state,{token:`${s.id}:${s.index}`,wordId:s.question.wordId,format:s.question.format,correct});
  if(next===state) return;
  next.session={...s,updatedAt:Date.now(),correct:s.correct+Number(correct),feedback:{correct,selected:id},recent:[...s.recent,s.question.wordId],results:[...s.results,{wordId:s.question.wordId,correct}]};
  if(commit(next)) {renderQuiz();playCue(correct?'correct':'incorrect');}
}
function nextQuestion() {
  const s=state.session;
  if(!s?.feedback) return;
  if(s.dailyDay){const next=advanceChallenge(state,catalog);if(commit(next)){page=next.session?'review':'result';rememberPage(next.session?'#quiz':'#result');render();if(!next.session)playCue('complete');}return;}
  stopAudio(); audioReady=false;
  if(s.index+1===s.total) {
    if(!commit(completeActivity({...state,session:null,result:{id:s.id,total:s.total,correct:s.correct,results:s.results}},{id:s.id,type:'quiz',lessonId:s.lessonId || null,node:s.node || null,total:s.total,correct:s.correct,zone:s.zone})))return;
    page='result';rememberPage('#result');render();playCue('complete');return;
  }
  const question=chooseQuestion(s);
  if(commit({...state,session:{...s,updatedAt:Date.now(),index:s.index+1,question,feedback:null}})) renderQuiz();
}
function renderResult(){
  const r=state.result,wrong=r.results.filter(x=>!x.correct);
  $('#app').innerHTML=`<main class="result-page">${celebration()}<h1>Тренировка завершена</h1><p class="result-number">${r.correct}<span> / ${r.total}</span></p><p>правильных ответов</p><p class="small muted">${state.activities.some(e=>e.id===r.id)?'Занятие сохранено в календаре.':''}${r.dailyDay?' Испытание не заменяет всю очередь повторения.':''}</p><p>${wrong.length?`Стоит закрепить слов: ${wrong.length}. Они появятся в следующих повторениях.`:'Ответы сохранены. Следующее повторение — по расписанию.'}</p><div class="result-words">${wrong.map(x=>`<button class="word-chip" data-action="word" data-id="${x.wordId}"><span lang="zh">${esc(getWord(x.wordId).hanzi)}</span> ${esc(getWord(x.wordId).pinyin)}</button>`).join('')}</div><button class="primary" data-action="nav" data-page="home">На главную</button>${wrong.length?'<button class="secondary" data-action="mistake-cards">Карточки слов с ошибками</button>':''}</main>`;
}
function dailyPanel() {
  const word=wordOfDay(myWords());if(!word)return '';
  return `<details class="disclosure word-of-day"><summary>Слово дня</summary>${wordRow(word).replace('class="word-row"','class="day-word"')}</details>`;
}
function progressDetails(lesson) {
  const p=lessonProgress(lesson,state);
  return `<p class="small muted">Просмотрено ${p.viewed} из ${p.total} карточек</p><div class="lesson-stats">${Object.entries(labels).map(([id,label])=>`<span><b>${p[id]}</b>${label}</span>`).join('')}</div>`;
}
function memoryAids(word) {
  const aids=visualAids(word.hanzi);
  if(!aids.length)return '';
  return `<div class="memory-aids"><p class="small muted">Образы отдельных знаков, не происхождение иероглифов и не перевод целого слова.</p><div>${aids.map(a=>`<figure><svg viewBox="0 0 64 64" role="img" aria-label="${a.label}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="${a.path}"/></svg><figcaption><b lang="zh">${a.character}</b>${a.label}</figcaption></figure>`).join('')}</div></div>`;
}
function noteEditor(word) {
  return `<div class="note-editor"><label for="mnemonic">Моя ассоциация</label><textarea id="mnemonic" rows="2" maxlength="500" placeholder="Что помогает вам запомнить это слово?">${esc(state.notes[word.id] || '')}</textarea><button class="text-button" data-action="save-note" data-id="${word.id}">Сохранить</button></div>`;
}
function openStudy(lessonId, pool, restart=false) {
  const lesson=catalog.lessons.find(l=>l.id===lessonId);
  const words=lesson?lesson.words.map(getWord):pool;
  if(!words?.length){toast('В этом наборе пока нет слов. Выберите другой набор.');return;}
  stopAudio();if(commit(startStudy(state,words,lesson,restart))){modal.close();page='study';rememberPage('#study');render();window.scrollTo(0,0);}
}
function studyFace(w, preview=false) {
  return `<h1 lang="zh">${esc(w.hanzi)}</h1><div class="${preview?'preview-details':'study-reveal'}"><p class="detail-pinyin">${esc(w.pinyin)}</p><p class="detail-translation">${esc(w.ru)}</p></div>${preview?`<span class="secondary preview-audio">${icon('sound')}Послушать слово</span>`:`<button class="secondary" data-action="audio" data-id="${w.id}" ${w.audio?'':'disabled'}>${icon('sound')}Послушать слово</button>`}`;
}
function renderStudy() {
  disposeCardSwipe?.();disposeCardSwipe=null;
  // Also open cards restored from the previous, hidden-answer version.
  const opened=revealStudy(state);if(opened!==state)state=opened;
  const s=state.study, lesson=catalog.lessons.find(l=>l.id===s.lessonId), done=s.index>=s.pool.length;
  const title=lesson?`HSK ${lesson.level}${lesson.part || ''} · Урок ${lesson.number}`:'Карточки для повторения';
  if(done){
    const plan=lesson?quizPlan(s.pool.map(getWord),selectedFormat,catalog,{lessonIds:[lesson.id]}):null;
    $('#app').innerHTML=`<main class="study-page study-finish">${celebration()}<p class="section-label">${title}</p><h1>Карточки просмотрены</h1>${s.completed?'<p class="small muted">Занятие сохранено в календаре.</p>':''}<p>Просмотрено ${s.pool.length} из ${s.pool.length}</p>${lesson?`<p>Вопросов: ${plan.total}</p>${quizCountNote(plan,s.pool.length)}`:''}<div class="study-actions">${lesson?`${plan.total?'<button class="primary" data-action="study-quiz">Проверить себя</button>':''}<button class="secondary" data-action="study-complete" data-id="${lesson.id}" ${state.completed.includes(lesson.id)?'disabled':''}>${state.completed.includes(lesson.id)?'Урок отмечен как пройденный':'Отметить урок пройденным'}</button>`:''}<button class="secondary" data-action="study-restart">Карточки сначала</button><button class="text-button" data-action="study-exit">Вернуться</button></div></main>`;return;
  }
  const w=getWord(s.pool[s.index]);
  $('#app').innerHTML=`<main class="study-page study-live"><div class="study-header"><div class="quiz-top"><button class="icon-button" data-action="study-exit" aria-label="Закрыть карточки">${icon('close')}</button><span>${title}</span><span aria-live="polite">${s.index+1} / ${s.pool.length}</span></div><progress aria-label="Прогресс просмотра" max="${s.pool.length}" value="${s.index}"></progress></div><div class="study-center"><div class="swipe-stage"><div class="card-deck"><div class="stack-layer stack-far" aria-hidden="true" inert></div><div class="stack-layer stack-preview study-card-face" aria-hidden="true" inert></div><section tabindex="0" role="group" aria-roledescription="карточка" aria-label="Слово ${s.index+1} из ${s.pool.length}" aria-describedby="swipe-hint" aria-keyshortcuts="ArrowLeft ArrowRight" class="study-card study-card-face swipe-card ${s.revealed?'is-revealed':''}">${studyFace(w)}</section></div></div></div><div class="study-footer"><p id="swipe-hint" class="swipe-hint">${s.index===0?'Смахните влево к следующему слову':s.index+1===s.pool.length?'Смахните влево, чтобы завершить':'Влево — дальше · вправо — предыдущее'}</p><details class="disclosure study-hints"><summary>${visualAids(w.hanzi).length?'Ассоциации':'Моя ассоциация'}</summary>${memoryAids(w)}${noteEditor(w)}</details><div class="swipe-accessibility" aria-label="Перелистывание карточек"><button class="secondary" data-action="study-prev" ${s.index===0?'disabled':''}>Назад</button><button class="primary" data-action="study-next" ${s.revealed?'':'disabled'}>${s.index+1===s.pool.length?'Завершить карточки':'Следующее слово'}</button></div></div></main>`;
  const preview=step=>{
    const next=getWord(s.pool[s.index+step]),layer=$('.stack-preview');
    layer.hidden=!next;layer.innerHTML=next?studyFace(next,true):'';
    $('.stack-far').hidden=!s.pool[s.index+step*2];
  };
  preview(1);
  disposeCardSwipe=bindCardSwipe($('.swipe-card'),{
    canMove:step=>step>0 || s.index>0,
    onPreview:preview,
    onMove:step=>withProgressLock(()=>{if(state.study===s)advanceStudy(step);})
  });
}
function advanceStudy(step) {
  const s=state.study;if(!s || s.index>=s.pool.length || (step<0 && s.index===0))return;
  stopAudio();
  let next=moveStudy(state,step);
  if(next.study.index===next.study.pool.length && next.study.runSeen?.length===next.study.pool.length && !next.study.completed){
    next={...next,study:{...next.study,completed:true}};
    next=completeActivity(next,{id:next.study.id,type:'cards',lessonId:next.study.lessonId,node:'cards',total:next.study.pool.length,zone:next.study.zone});
  }
  if(commit(next)){
    renderStudy();
    if(state.study.index>=state.study.pool.length){
      playCue('complete');const heading=$('.study-finish h1');heading.tabIndex=-1;heading.focus({preventScroll:true});
    }else $('.swipe-card')?.focus({preventScroll:true});
  }
}
function openModal(html) {modal.innerHTML=`<button class="icon-button modal-close" data-action="close-modal" aria-label="Закрыть">${icon('close')}</button>${html}`; if(!modal.open) modal.showModal();showBack();}
function showLesson(id) {
  const l=catalog.lessons.find(l=>l.id===id); if(!l)return;
  openModal(`<p class="section-label">HSK ${l.level}${l.part || ''} / Урок ${l.number}</p><h2 id="modal-title" lang="zh">${esc(l.title)}</h2><p>${esc(l.ru)}</p>${routeView(state,catalog,sentencePack,l)}<div class="lesson-actions"><button class="secondary" data-action="learn-lesson" data-id="${l.id}">${state.learning[l.id]?.position>=l.words.length?'Карточки просмотрены':state.learning[l.id]?.seen.length?'Продолжить обучение':'Учить слова'}</button><button class="secondary" data-action="practice-lesson" data-id="${l.id}">Тест по этому уроку</button><button class="text-button" data-action="toggle-modal" data-id="${l.id}">${state.completed.includes(l.id)?'Снять отметку':'Отметить пройденным'}</button></div><p class="small muted">Отметка добавляет слова в личный словарь. Просмотр карточек и ответы учитываются отдельно.</p>${personalServer || locked?'':`<button class="text-button" data-action="lesson-audio" data-id="${l.id}">Скачать аудио урока</button><p id="lesson-offline" class="small muted"></p>`}<details class="disclosure"><summary>Слова · ${l.words.length}</summary><div class="modal-words">${l.words.map(id=>wordRow(getWord(id))).join('')}</div></details><details class="disclosure"><summary>Прогресс</summary>${progressDetails(l)}</details>`);if(!personalServer && !locked)checkLessonAudio(l);
}
function showWord(id) {
  const w=getWord(id); if(!w)return;
  const records=FORMATS.map(f=>({format:f,r:state.records[keyFor(id,f)]}));
  openModal(`<div class="word-detail"><p class="section-label">HSK ${(w.levels || [w.level]).join(', ')}</p><h2 id="modal-title" lang="zh">${esc(w.hanzi)}</h2><p class="detail-pinyin">${esc(w.pinyin)}</p><p class="detail-translation">${esc(w.ru)}</p><button class="secondary" data-action="audio" data-id="${w.id}">${icon('sound')}Послушать</button></div><details class="disclosure"><summary>${visualAids(w.hanzi).length?'Ассоциации':'Моя ассоциация'}</summary>${memoryAids(w)}${noteEditor(w)}</details><details class="disclosure"><summary>Статистика</summary><div class="record-grid">${records.map(({format,r})=>`<div><b>${FORMAT_LABELS[format]}</b><p>${r?`${r.attempts-r.errors} верно из ${r.attempts}`:'Ещё не проверяли'}</p><small>${r?`Следующее повторение: ${new Date(r.due).toLocaleDateString('ru-RU')}`:''}</small></div>`).join('')}</div></details><button class="text-button" data-action="report-word" data-id="${w.id}">Сообщить о неточности</button>`);
}
function sources() {openModal(`<h2 id="modal-title">О материалах</h2><p>${esc(catalog.notice)}</p><h3>Учебник</h3><p>${esc(catalog.edition)}</p><p><a href="${esc(catalog.source)}" target="_blank" rel="noopener">Страница официального издателя BLCUP</a></p><p>Обучающие карточки собраны из словаря уроков. Полные тексты учебника не включены. Короткие примеры заданий указаны ниже.</p><h3>Фразы и диалоги</h3><p>${esc(sentencePack.notice)}</p><p>Доступны все 146 уроков HSK 1–6: ${sentencePack.exercises.filter(e=>e.kind!=='dialogues').length} фразы и ${sentencePack.exercises.filter(e=>e.kind==='dialogues').length} диалогов. Перевод реплик помогает однозначно выбрать слова для пропусков. В каждом упражнении используются слова текущего и предыдущих уроков; отметки будущих уроков не расширяют этот набор.</p><details class="disclosure"><summary>Источники заданий и грамматики</summary><p class="small muted">Официальные примеры отмечены в разборе. Банк слов в диалогах адаптирован к уроку; остальные задания составлены для приложения.</p>${(sentencePack.officialReferences || []).map(r=>`<p><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)}</a></p>`).join('')}${(sentencePack.references || []).map(r=>`<p><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)}</a></p>`).join('')}</details><h3>Произношение</h3><p>${esc(catalog.audioNotice)}</p><p>Записи первого урока: Wei Gao, Vion Nicolas (Shtooka), <a href="https://creativecommons.org/licenses/by/2.0/fr/deed.en" target="_blank" rel="noopener">CC BY 2.0 France</a>. Использованы MP3-копии Wikimedia без редактирования.</p><div class="source-links">${catalog.words.filter(w=>w.audioCredit).map(w=>`<a href="${esc(w.audioCredit.sourcePage)}" target="_blank" rel="noopener">${esc(w.hanzi)}</a>`).join(' · ')}</div><h3>Списки по урокам</h3><p>HSK 1–3: открытые оглавления издателя. HSK 4–6: вторичные словарные указатели; полная сверка с печатными книгами ещё не завершена.</p><div class="source-links">${(catalog.books || []).map(b=>`<a href="${esc(b.publisherUrl)}" target="_blank" rel="noopener">HSK ${b.level}${b.part || ''}</a>`).join(' · ')}</div><h3>Переводы</h3><p>${esc(catalog.translationNotice || 'Переводы требуют проверки преподавателем.')}</p><p><a href="${protectedCourse?.sourcesUrl || './data-attribution.json'}" target="_blank" rel="noopener">Источники и условия использования словарных данных</a></p>`);}
function applyPreferences(){level=state.preferences.level;reviewLevel=level;bookPart=state.preferences.part;selectedFormat=state.preferences.format;}
function reportWord(id){
  const w=getWord(id);
  openModal(`<h2 id="modal-title">Неточность в слове ${esc(w.hanzi)}</h2><p>${esc(w.pinyin)} · ${esc(w.ru)}</p><label for="report-text">Что исправить?</label><textarea id="report-text" maxlength="1000" rows="4"></textarea><p class="small muted">Замечание сохранится в этом браузере. Скачайте файл для передачи редактору; автоматической отправки нет.</p><button class="primary" data-action="save-report" data-id="${id}">Сохранить замечание</button>`);
}
function saveReport(id){
  const text=$('#report-text').value.trim();if(!text){$('#report-text').focus();return;}
  if(state.reports.length>=1000){toast('Сначала сохраните замечания в файл: достигнут лимит 1000.');return;}
  if(commit({...state,reports:[...state.reports,{wordId:id,text,at:Date.now()}]})){
    openModal('<h2 id="modal-title">Замечание сохранено</h2><button class="primary" data-action="export-reports">Скачать замечания</button><button class="text-button" data-action="close-modal">Закрыть</button>');
  }
}
function updateSync() {
  const panel=$('#cloud-panel');
  if (panel && sync) {
    const focused=panel.contains(document.activeElement);
    panel.innerHTML=syncControls(sync,esc);
    if (focused) $('#cloud-enabled')?.focus({preventScroll:true});
  }
  if (sync && !sync.busy && !modal.open) {
    if (sync.mode==='conflict') toast('Прогресс различается. Сравните копии в настройках.');
    if (sync.mode==='error') toast('Синхронизация приостановлена. Откройте настройки.');
  }
}
function setupSync() {
  sync=createSync({
    keys,client:mini,changed:updateSync,
    validate:input=>restoreState(input,catalog,sentencePack),
    apply:(restored,raw,current)=>withProgressLock(()=>{
      if (!current() || raw!==lastStoredRaw || storageBroken || (modal.open && !$('#cloud-panel'))) return false;
      const next={...restored,reports:state.reports,lastExport:state.lastExport};
      if (!commit(next,true)) return false;
      stopAudio();undoCompleted=null;markSelection=null;applyPreferences();
      page='home';rememberPage('#home');render();
      if (modal.open) settings();
      toast('Прогресс загружен из Telegram.');
      return lastStoredRaw;
    })
  });
  const initial=storageBroken?Promise.resolve():sync.run();
  window.addEventListener('online',()=>{if(!storageBroken)sync.schedule(0);});
  document.addEventListener('visibilitychange',()=>{
    if (!storageBroken && (!document.hidden || sync.mode==='pending')) sync.schedule(0);
  });
  window.addEventListener('storage',e=>{if(e.key===sync.key)updateSync();});
  window.Telegram.WebApp.onEvent('deactivated',()=>{
    stopAudio();
    if(!storageBroken && sync.mode==='pending')sync.schedule(0);
  });
  window.Telegram.WebApp.onEvent('activated',()=>{
    if(!storageBroken && !sync.busy)sync.schedule(0);
  });
  return initial;
}
modal.addEventListener('change',event=>{
  if (event.target.id!=='cloud-enabled' || !sync) return;
  const on=event.target.checked;
  if (on) {
    event.target.checked=false;
    openModal(`<h2 id="modal-title">Сохранять прогресс в Telegram?</h2>
      <p>Ваши отметки, история ответов, личные ассоциации, занятия и настройки обучения будут доступны в облаке Telegram для этого бота.</p>
      <p>Если копии различаются, вы сможете выбрать, какую сохранить. Отключить синхронизацию можно в настройках.</p>
      <div class="settings-actions"><button class="primary" data-action="cloud-enable">Включить</button>
      <button class="secondary" data-action="settings">Отмена</button></div>`);
  } else void withProgressLock(()=>sync.toggle(false));
});
function settings() {
  openModal(`<h2 id="modal-title">Настройки</h2><label class="sound-setting"><span>${icon('sound')}Звуки интерфейса</span><input id="sound-effects" type="checkbox" role="switch" ${soundEnabled()?'checked':''}><span class="switch-track" aria-hidden="true"></span></label><label class="sound-setting"><span>Анимация завершения</span><input id="celebrate" type="checkbox" role="switch" ${state.preferences.celebrate?'checked':''}><span class="switch-track" aria-hidden="true"></span></label><details class="disclosure"><summary>Учебный календарь</summary><label>Часовой пояс<input id="calendar-zone" value="${esc(state.calendar.zone)}" placeholder="Europe/Moscow"></label><p class="small muted">Новый пояс применяется к новым занятиям. Прошлые дни не пересчитываются.</p><button class="secondary" data-action="set-zone">Применить пояс</button></details><h3>Прогресс</h3>
    ${mini ? (storageBroken?'<p>Синхронизация приостановлена до восстановления данных.</p>':'<div id="cloud-panel"></div>') : '<p>Прогресс хранится в этом браузере.</p>'}
    <p class="small muted">${state.lastExport?`Скачивание запрошено: ${new Date(state.lastExport).toLocaleString('ru-RU')}. Проверьте, что файл сохранён.`:'Скачайте копию, чтобы перенести прогресс или восстановить его при потере данных.'}</p><p class="small muted">Восстановление заменит текущие отметки, историю, ассоциации и незаконченные занятия.</p><div class="settings-actions"><button class="secondary" data-action="export">${icon('download')}Скачать прогресс</button><button class="secondary" data-action="import">Восстановить из файла</button>${storageBroken?'<button class="secondary" data-action="recover">Сохранить повреждённые данные и начать заново</button>':''}</div>
    ${locked?'<h3>Личный доступ</h3><p class="small muted">Для загрузки аудио нужен интернет. Сохраните код доступа, чтобы открыть курс в новом сеансе.</p>':personalServer?'<h3>Личный доступ</h3><p class="small muted">Для загрузки уроков и аудио держите Mac включённым и подключитесь к частной сети. Если сеанс закончится, заново откройте приложение через бота.</p>':`<h3>${mini?'Аудио на устройстве':'Без интернета'}</h3><p>${mini?'Для запуска в Telegram нужен интернет. Аудио можно сохранить заранее.':'Скачайте аудио для работы без сети.'}</p><label>Аудио для сохранения<select id="audio-scope">${[...(audioScope.startsWith('lesson:')?[[audioScope,lessonLabel(catalog.lessons.find(l=>l.id===audioScope.slice(7)))]]:[]),['personal','Мой словарь'],...[1,2,3,4,5,6].map(n=>[`level:${n}`,`HSK ${n}`]),['all','Весь каталог']].map(([value,label])=>`<option value="${value}" ${audioScope===value?'selected':''}>${label}</option>`).join('')}</select></label><button class="secondary" data-action="download-audio" ${downloadBusy?'disabled':''}>${icon('download')}${downloadBusy?'Загрузка…':'Скачать выбранное аудио'}</button><p id="download-status" class="small muted"></p>`}
    ${mini?'':'<details class="disclosure"><summary>Установить на iPhone</summary><p>Откройте приложение в Safari, нажмите «Поделиться», затем «На экран Домой».</p></details>'}<details class="disclosure"><summary>Общая статистика</summary><p>Отмечено уроков: ${state.completed.length} из ${catalog.lessons.length}</p><p>Слов в личном словаре: ${myWords().length}</p><p>Ответов: ${state.history.length}</p></details>${state.reports.length?`<button class="text-button" data-action="export-reports">Скачать замечания к словам · ${state.reports.length}</button>`:''}<button class="text-button" data-action="sources">О материалах</button>${localStorage.getItem(keys.legacy)?'<button class="text-button" data-action="export-before-migration">Скачать копию до обновления</button>':''}`);
  updateSync();
  $('#celebrate')?.addEventListener('change',e=>{const checked=e.target.checked;withProgressLock(()=>commit({...state,preferences:{...state.preferences,celebrate:checked}}));});
  $('#sound-effects')?.addEventListener('change',e=>{setSoundEnabled(e.target.checked);if(e.target.checked)playCue('reveal');});
  $('#audio-scope')?.addEventListener('change',e=>{audioScope=e.target.value;checkAudioCache();});
  if(!personalServer && !locked)checkAudioCache();
}
function downloadFile(data, name) { const blob=new Blob([data],{type:'application/json'}),url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000); }
async function shellReady(){
  if(mini)return false;
  if(!navigator.serviceWorker?.controller)return false;
  return new Promise(resolve=>{
    const channel=new MessageChannel(),timeout=setTimeout(()=>{channel.port1.close();resolve(false);},2500);
    channel.port1.onmessage=e=>{clearTimeout(timeout);channel.port1.close();resolve(e.data?.ready===true);};
    navigator.serviceWorker.controller.postMessage({type:'offline-status'},[channel.port2]);
  });
}
async function cachedAudioCount(pool){
  if(!('caches' in window))return 0;
  const cache=await caches.open('hanzi-audio-v1');
  const entries=await Promise.all(pool.map(async w=>{if(!w.audio)return false;const r=await cache.match(new URL(w.audio,location.href).href);return !!r?.ok && !!r.headers.get('content-type')?.startsWith('audio/');}));
  return entries.filter(Boolean).length;
}
async function checkLessonAudio(l){
  try{const pool=[...l.words.map(getWord),...sentenceAudio(l.id)];const [count,ready]=await Promise.all([cachedAudioCount(pool),shellReady()]);
    const label=$('#lesson-offline');if(label && modal.querySelector(`[data-action="lesson-audio"][data-id="${l.id}"]`))label.textContent=count===pool.length && ready?'Урок готов без интернета':`Аудио: ${count} из ${pool.length}. ${mini?'':ready?'Оболочка приложения сохранена.':'Оболочка приложения ещё не сохранена для офлайна.'}`;
  }catch{if($('#lesson-offline'))$('#lesson-offline').textContent='Не удалось проверить загрузки.';}
}
async function checkAudioCache() {
  const scope=audioScope,pool=audioWords();
  try{const [count,ready]=await Promise.all([cachedAudioCount(pool),shellReady()]);
    const bytes=pool.reduce((sum,w)=>sum+(w.audioBytes || 0),0),label=$('#download-status');
    if(label && scope===audioScope)label.textContent=`На устройстве: ${count} из ${pool.length} аудиозаписей выбранного набора.${bytes?` Объём набора: ${(bytes/1048576).toFixed(1)} МБ.`:''} ${mini?'':ready?(count===pool.length && pool.length?'Набор готов без интернета.':'Оболочка приложения сохранена.'):'Оболочка приложения ещё не сохранена для офлайна.'}`;
  }catch{if($('#download-status'))$('#download-status').textContent='Не удалось проверить загрузки.';}
}
async function downloadAudio() {
  if(downloadBusy)return;
  if(!navigator.serviceWorker?.controller){toast('Офлайн-режим ещё готовится. Повторите после перезагрузки страницы.');return;}
  const pool=audioWords();if(!pool.length){toast('В выбранном наборе пока нет аудио.');return;}
  downloadBusy=true;let downloaded=0;settings();$('#audio-scope').disabled=true;
  try {const cache=await caches.open('hanzi-audio-v1');for(const w of pool){
    const url=new URL(w.audio,location.href).href;if(await cache.match(url))continue;
    const response=await fetch(url);if(!response.ok || !response.headers.get('content-type')?.startsWith('audio/'))throw new Error('audio');
    await cache.put(url,response);const label=$('#download-status');if(label)label.textContent=`Загружено: ${++downloaded} аудиозаписей.`;
  }toast('Аудио сохранено для прослушивания без сети.');}
  catch {toast('Не всё аудио удалось скачать. Уже загруженные записи сохранены — попробуйте ещё раз.');}
  finally {downloadBusy=false;if(modal.open && $('#download-status'))settings();}
}
function recording(url) {
  if(!protectedCourse)return new Audio(url);
  // Start the audio context in the tap handler before fetching the sealed pack.
  let source,cancelled=false;
  return {
    pause(){cancelled=true;if(source){source.onended=null;source.stop();}},
    async play(){
      voiceContext ||= new (window.AudioContext || window.webkitAudioContext)();
      const ready=voiceContext.resume();
      const [,blob]=await Promise.all([ready,protectedCourse.audioFile(url)]);
      const buffer=await voiceContext.decodeAudioData(await blob.arrayBuffer());
      if(cancelled)return;
      source=voiceContext.createBufferSource();
      source.buffer=buffer;
      source.connect(voiceContext.destination);
      source.onended=()=>{if(!cancelled)this.onended?.();};
      source.start();
    }
  };
}
function stopAudio() {stopEffects();setPronunciationActive(false);audioGeneration++;if(audio){audio.pause();audio.src='';audio=null;}}
async function playWord(id, question=false) {
  const w=getWord(id);if(!w?.audio){toast('Для этого слова аудио ещё не добавлено.');return;}
  stopAudio();setPronunciationActive(true);const generation=audioGeneration;
  const token=state.session?`${state.session.id}:${state.session.index}`:null;
  audio=recording(w.audio);audio.preload='auto';
  if(question){audioReady=false;document.querySelectorAll('.answer').forEach(b=>b.disabled=true);$('#audio-hint').textContent='Слушаем…';}
  const fail=()=>{if(generation!==audioGeneration)return;setPronunciationActive(false);if(question && $('#audio-hint'))$('#audio-hint').textContent='Не удалось воспроизвести. Нажмите, чтобы повторить.';toast('Аудио недоступно. Проверьте интернет или скачайте записи в настройках.');};
  audio.onerror=fail;
  audio.onended=()=>{if(generation!==audioGeneration)return;setPronunciationActive(false);if(!question || !state.session || `${state.session.id}:${state.session.index}`!==token)return;audioReady=true;$('#audio-hint').textContent='Можно прослушать ещё раз';if(!state.session.feedback)document.querySelectorAll('.answer').forEach(b=>b.disabled=false);};
  try{await audio.play();}catch{fail();}
}
function bindForms() {
  $('.level-tabs')?.addEventListener('keydown',e=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    e.preventDefault();const tabs=[...document.querySelectorAll('.level-tab')],i=tabs.indexOf(e.target);
    const next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
    tabs[next].click();
  });
  $('.review-settings')?.addEventListener('toggle',e=>{reviewSettingsOpen=e.target.open;});
  $('.dictionary-filters')?.addEventListener('toggle',e=>{dictionaryFiltersOpen=e.target.open;});
  $('#dictionary-topic')?.addEventListener('change',e=>{dictionaryTopic=e.target.value;wordLimit=80;render();});
  $('#scope-topic')?.addEventListener('change',e=>{selectedTopic=e.target.value;refreshReview();});
  $('#search')?.addEventListener('input',e=>{search=e.target.value;wordLimit=80;$('#word-list').innerHTML=dictionaryList();});
  $('#dictionary-level')?.addEventListener('change',e=>{dictionaryLevel=Number(e.target.value);lessonFilter='';wordLimit=80;render();});
  $('#dictionary-lesson')?.addEventListener('change',e=>{lessonFilter=e.target.value;wordLimit=80;render();});
  $('#dictionary-status')?.addEventListener('change',e=>{statusFilter=e.target.value;wordLimit=80;render();});
  document.querySelectorAll('[name="scope"]').forEach(el=>el.addEventListener('change',e=>{selectedScope=e.target.value;render();}));
  $('#scope-lesson')?.addEventListener('change',e=>{scopeLesson=e.target.value;refreshReview();});
  $('#scope-level')?.addEventListener('change',e=>{reviewLevel=Number(e.target.value);refreshReview();});
}
function activeDaily(){return Object.values(state.challenges).find(d=>d.status==='active');}
function todayDaily(){return state.challenges[dayAt(Date.now(),state.calendar.zone)];}
function dailyAvailable(){const d=activeDaily() || todayDaily();return d?d.status==='active':quizPlan(myWords(),selectedFormat,catalog,{lessonIds:state.completed},state).total>0;}
function dailyTile(primary){
  const d=activeDaily() || todayDaily(),type=primary?'primary':'secondary';
  if(d && d.status!=='active')return `<section class="daily-challenge compact"><h2>Испытание дня</h2><p>${d.status==='complete'?d.late?'Завершено с опозданием':'Выполнено':d.status==='closed'?'Закрыто. Ответы сохранены.':'Материал изменился. Старый набор недоступен.'}</p><button class="text-button" data-action="daily-result" data-id="${d.day}">Посмотреть разбор</button></section>`;
  const total=d?d.plan.length:quizPlan(myWords(),selectedFormat,catalog,{lessonIds:state.completed},state).total;
  if(!total)return '';
  return `<section class="daily-challenge"><p class="section-label">${d?.day || dayAt(Date.now(),state.calendar.zone)}</p><h2>Испытание дня</h2><p>${questionLabel(total)} · ${d?(FORMAT_LABELS[d.format] || 'Вперемешку'):formatLabel()}</p><button class="${type}" data-action="daily-start">${d?'Продолжить испытание':'Начать испытание'}</button>${d?'<button class="text-button" data-action="daily-close">Закрыть испытание</button>':'<button class="text-button" data-action="edit-review">Изменить формат</button>'}</section>`;
}
async function audioAvailable(plan){
  const ids=[...new Set(plan.filter(q=>isAudioFormat(q.format)).map(q=>q.wordId))];if(!ids.length)return true;
  try{
    if(protectedCourse){
      for(const id of ids)await protectedCourse.audioFile(getWord(id).audio);
      return true;
    }
    const cache=personalServer?null:await caches.open('hanzi-audio-v1');
    for(const id of ids){const url=new URL(getWord(id).audio,location.href).href,cached=await cache?.match(url);
      if(cached?.ok && cached.headers.get('content-type')?.startsWith('audio/'))continue;
      if(!navigator.onLine)return false;
      const r=await fetch(url,{signal:AbortSignal.timeout(12000)});if(!r.ok || !r.headers.get('content-type')?.startsWith('audio/'))return false;
      if(cache)await cache.put(url,r);else await r.arrayBuffer();
    }
    return true;
  }catch{return false;}
}
async function startDaily(lessonId=null){
  const d=activeDaily() || todayDaily();
  if(d){
    if(d.status!=='active'){showDailyResult(d.day);return;}
    const session=challengeSession(d,state,catalog);if(!session){toast('Материал испытания изменился. Сохранённые ответы остаются в истории.');return;}
    if(commit({...state,session})){modal.close();page='review';rememberPage('#quiz');render();}return;
  }
  const lesson=catalog.lessons.find(l=>l.id===lessonId),pool=lesson?lesson.words.map(getWord):myWords(),lessonIds=lesson?[lesson.id]:state.completed;
  const plan=freezePlan(pool,selectedFormat,state,catalog,lessonIds);
  if(!plan.length){toast('Для этого набора нет допустимых вопросов. Откройте карточки урока.');return;}
  if(!await audioAvailable(plan)){
    openModal(`<h2 id="modal-title">Аудио пока недоступно</h2><p>Испытание ещё не создано. Загрузите записи или выберите формат без прослушивания.</p><button class="primary" data-action="daily-silent" data-id="${lessonId || ''}">Иероглиф → перевод</button><button class="secondary" data-action="close-modal">Вернуться</button>`);return;
  }
  let next=createChallenge(state,plan,selectedFormat,catalog);const created=next.challenges[dayAt(Date.now(),next.calendar.zone)];
  if(!created)return;next={...next,session:challengeSession(created,next,catalog)};
  if(commit(next)){modal.close();page='review';rememberPage('#quiz');render();}
}
function showDailyResult(day){
  const d=state.challenges[day];if(!d)return;
  openModal(`<h2 id="modal-title">Испытание ${esc(day)}</h2><p>${d.status==='incompatible' || d.blocked?'Материал изменился; исходный результат сохранён, разбор старых заданий недоступен.':d.status==='active'?'Начато':d.status==='closed'?'Закрыто':d.late?`Завершено ${esc(d.completedDay)}, с опозданием`:'Выполнено вовремя'}</p><p class="small muted">Это результат испытания, а не всей очереди повторения.</p>${d.plan.map((q,i)=>{
    const e=state.history.find(e=>e.token===`${d.id}:${i}`),w=getWord(q.wordId);return e && w && !d.blocked?`<div class="daily-answer"><b>${e.correct?'Верно':'Стоит повторить'}</b><p>${esc(w.hanzi)} · ${esc(w.pinyin)} · ${esc(w.ru)}</p><small>${FORMAT_LABELS[q.format]}</small><button class="sound-button" data-action="audio" data-id="${w.id}" aria-label="Послушать ${esc(w.hanzi)}">${icon('sound')}</button></div>`:'';
  }).join('')}`);
}
function renderSentences(){
  disposeTokenDrag?.();disposeTokenDrag=null;$('#app').innerHTML=sentenceView(state,sentencePack,dialogueGap);
  const root=$('.sentence-page'),sessionToken=`${state.sentenceSession.id}:${state.sentenceSession.index}`;if(!state.sentenceSession.done && !state.sentenceSession.blocked)disposeTokenDrag=(state.sentenceSession.kind==='dialogues'?bindDialogueDrag:bindTokenDrag)(root,(id,index,before)=>withProgressLock(()=>{if(sessionToken===`${state.sentenceSession?.id}:${state.sentenceSession?.index}`)placeToken(id,index,before);}));
}
function placeToken(id,index=null,before=tokenRects($('.sentence-page'))){
  const next=state.sentenceSession?.kind==='dialogues'?placeDialogueToken(state,id,index):moveToken(state,id,index);if(next===state)return;
  if(commit(next)){dialogueGap=Math.max(0,state.sentenceSession.tasks[state.sentenceSession.index].order.indexOf(null));renderSentences();animateTokenMoves($('.sentence-page'),before);const b=document.querySelector(`[data-token="${CSS.escape(id)}"]`);b?.focus({preventScroll:true});const live=$('#sentence-live');if(live)live.textContent=b?.getAttribute('aria-label') || 'Слово перемещено';}
}
function beginSentences(lessonId,preview=false,kind='sentences'){
  const saved=state.sentenceSession;
  const next=saved?.lessonId===lessonId && (saved.kind || 'sentences')===kind && saved.preview===preview && !saved.done && !saved.blocked?state:startSentences(state,sentencePack,lessonId,preview,kind);
  if(!next.sentenceSession || next.sentenceSession.lessonId!==lessonId){toast('Фразы для этого урока ещё не подготовлены.');return;}
  if(commit(next)){dialogueGap=Math.max(0,next.sentenceSession.tasks[next.sentenceSession.index].order.indexOf(null));modal.close();page='sentences';rememberPage('#sentences');render();}
}
async function learningAction(a,id,b){
  if(a==='resume-sentences'){page='sentences';rememberPage('#sentences');render();}
  else if(a==='calendar'){calendarMonth=dayAt(Date.now(),state.calendar.zone).slice(0,7);openModal(calendarView(state,calendarMonth));}
  else if(a==='calendar-month'){const date=new Date(`${calendarMonth}-01T12:00Z`);date.setUTCMonth(date.getUTCMonth()+Number(b.dataset.step));calendarMonth=date.toISOString().slice(0,7);openModal(calendarView(state,calendarMonth));}
  else if(a==='calendar-day'){
    const events=state.activities.filter(e=>e.day===id);openModal(`<h2 id="modal-title">${esc(id)}</h2>${events.length?events.map(e=>`<p>${e.type==='cards'?'Карточки':e.type==='quiz'?'Тест':e.type==='dialogues'?'Диалог':'Сборка фраз'} · ${e.total}${e.correct!==null?` · верно: ${e.correct}`:''}</p>`).join(''):'<p>Завершённых занятий нет.</p>'}${Object.values(state.challenges).filter(d=>d.day===id || d.completedDay===id).map(d=>`<button class="text-button" data-action="daily-result" data-id="${d.day}">Испытание ${d.day}${d.late?' · позднее завершение':''}</button>`).join('')}<button class="secondary" data-action="calendar">Календарь</button>`);
  }
  else if(a==='set-zone'){const zone=$('#calendar-zone').value.trim();if(!validZone(zone)){toast('Неизвестный часовой пояс. Например: Europe/Moscow.');return true;}if(commit({...state,calendar:{zone}})){settings();toast('Новый пояс будет использоваться для новых занятий.');}}
  else if(a==='daily-start')await startDaily();
  else if(a==='daily-silent'){selectedFormat='meaning';if(commit({...state,preferences:{...state.preferences,format:'meaning'}}))await startDaily(id || null);}
  else if(a==='daily-choose')openModal(`<h2 id="modal-title">Испытание по уроку</h2><p>Выбор не отмечает урок пройденным.</p><label>Урок<select id="daily-lesson">${catalog.lessons.map(l=>`<option value="${l.id}">${lessonLabel(l)} · ${esc(l.ru)}</option>`).join('')}</select></label><button class="primary" data-action="daily-confirm">Начать испытание</button>`);
  else if(a==='daily-confirm')await startDaily($('#daily-lesson').value);
  else if(a==='daily-result')showDailyResult(id);
  else if(a==='daily-close'){const d=activeDaily();if(d)openModal(`<h2 id="modal-title">Закрыть испытание ${d.day}?</h2><p>Ответы сохранятся. Закрытое испытание не продлевает серию и повторно не оценивается.</p><button class="primary" data-action="daily-confirm-close" data-id="${d.day}">Закрыть испытание</button><button class="secondary" data-action="close-modal">Продолжить позже</button>`);}
  else if(a==='daily-confirm-close'){if(commit(closeChallenge(state,id))){modal.close();page='home';rememberPage('#home');render();}}
  else if(a==='route-node'){
    const node=b.dataset.node;if(node==='cards'){const done=state.learning[id]?.position>=catalog.lessons.find(l=>l.id===id).words.length;openStudy(id,undefined,done);}
    else if(['sentences','dialogues'].includes(node))beginSentences(id,false,node);
    else if(state.session?.lessonId===id && state.session.node===node){modal.close();page='review';rememberPage('#quiz');render();}
    else{selectedScope='lesson';scopeLesson=id;selectedFormat=node;modal.close();startQuiz();}
    if(['study','review','sentences'].includes(page))window.scrollTo(0,0);
  }
  else if(a==='sentence-preview')beginSentences(id,true);
  else if(a==='sentence-token')placeToken(id);
  else if(a==='dialogue-slot'){const index=Number(b.dataset.slot),token=state.sentenceSession.tasks[state.sentenceSession.index].order[index];if(token)placeToken(token,null);dialogueGap=index;renderSentences();document.querySelector(`[data-slot="${index}"]`)?.focus({preventScroll:true});}
  else if(a==='dialogue-token')placeToken(id,dialogueGap);
  else if(a==='sentence-check' || a==='sentence-explain'){
    const next=checkSentence(state,sentencePack,a==='sentence-explain');
    if(next!==state && commit(next)){
      renderSentences();
      const task=state.sentenceSession.tasks[state.sentenceSession.index],exercise=sentencePack.exercises.find(e=>e.id===task.exerciseId);
      if(a==='sentence-check'){
        const correct=sentenceCorrect(exercise,task.order);
        showSentenceFeedback($('.sentence-page'),correct);playCue(correct?'correct':'incorrect');
      }
    }
  }
  else if(a==='sentence-next'){const next=nextSentence(state);if(commit(next)){renderSentences();if(next.sentenceSession.done)playCue('complete');}}
  else if(a==='sentence-exit'){stopAudio();page='home';rememberPage('#home');render();}
  else if(a==='sentence-audio'){
    const s=state.sentenceSession,t=s.tasks[s.index],e=sentencePack.exercises.find(e=>e.id===t.exerciseId);if(!t.first || !e.audio?.url)return true;
    stopAudio();setPronunciationActive(true);const generation=audioGeneration,player=recording(e.audio.url);audio=player;const fail=()=>{if(generation!==audioGeneration)return;setPronunciationActive(false);toast('Запись недоступна. Результат ответа сохранён.');};player.onended=()=>{if(generation===audioGeneration)setPronunciationActive(false);};player.onerror=fail;try{await player.play();}catch{fail();}
  }
  else if(a==='export-before-migration')downloadFile(localStorage.getItem(keys.legacy),'hanzi-progress-before-v2.json');
  else return false;
  return true;
}

async function handleAction(event,b){
  const a=b.dataset.action,id=b.dataset.id;
  if (sync && a.startsWith('cloud-')) {
    if (sync.busy || storageBroken) return;
    if (a==='cloud-enable') { sync.toggle(true);settings(); }
    if (a==='cloud-check') void sync.run();
    if (a==='cloud-compare') {
      comparison=sync.comparison;
      openModal(compareCopies(sync,state,!!lastStoredRaw,catalog));
    }
    if (a==='cloud-select') {
      if (comparison!==sync.comparison) {settings();toast('Данные изменились. Сравните копии ещё раз.');return;}
      const version=sync.versions.find(v=>v.id===id);
      if (!version && id!=='local') return;
      const label=version?'из Telegram от '+new Date(version.time).toLocaleString('ru-RU'):'с этого устройства';
      openModal(`<h2 id="modal-title">Оставить копию ${label}?</h2>
        <p>Выбранная копия заменит прогресс на этом устройстве и в Telegram. Остальные изменения будут потеряны.</p>
        <div class="settings-actions"><button class="primary" data-action="cloud-confirm" data-id="${id}">Заменить прогресс</button>
        <button class="secondary" data-action="settings">Отмена</button></div>`);
    }
    if (a==='cloud-confirm') {settings();void sync.run(id,comparison);comparison=null;}
    return;
  }
  if(await learningAction(a,id,b))return;
  if(a==='nav'){event.preventDefault();stopAudio();page=b.dataset.page;rememberPage(`#${page}`);render();window.scrollTo(0,0);}
  else if(a==='home-dictionary'){stopAudio();dictionaryTab='personal';wordLimit=80;page='dictionary';rememberPage('#dictionary');render();window.scrollTo(0,0);}
  else if(a==='level'){if(isMini)rememberPage('#lessons');level=Number(b.dataset.level);bookPart='';markSelection=null;commit({...state,preferences:{...state.preferences,level,part:''}});render();$(`#hsk-tab-${level}`)?.focus({preventScroll:true});}
  else if(a==='part'){if(isMini)rememberPage('#lessons');bookPart=b.dataset.part;markSelection=null;commit({...state,preferences:{...state.preferences,part:bookPart}});render();}
  else if(a==='more-words'){wordLimit+=80;$('#word-list').innerHTML=dictionaryList();}
  else if(a==='toggle' || a==='toggle-modal'){markLessons([id],true);if(a==='toggle-modal')showLesson(id);}
  else if(a==='mark-all')markLessons(visibleLessons().map(l=>l.id));
  else if(a==='undo-mark'){if(undoCompleted && commit({...state,completed:undoCompleted})){undoCompleted=null;render();if(modal.open)modal.close();toast('Изменение отметок отменено.');}}
  else if(a==='select-lessons'){markSelection=markSelection?null:new Set();render();}
  else if(a==='select-lesson'){markSelection.has(id)?markSelection.delete(id):markSelection.add(id);render();}
  else if(a==='mark-selected')markLessons([...markSelection]);
  else if(a==='lesson')showLesson(id);
  else if(a==='word')showWord(id);
  else if(a==='audio')playWord(id);
  else if(a==='question-audio')playWord(state.session.question.wordId,true);
  else if(a==='close-modal')modal.close();
  else if(a==='settings')settings();
  else if(a==='sources')sources();
  else if(a==='dictionary-tab'){dictionaryTab=b.dataset.value;wordLimit=80;render();}
  else if(a==='clear-filters'){search='';dictionaryLevel=0;lessonFilter='';statusFilter='';dictionaryTopic='';wordLimit=80;render();}
  else if(a==='format'){selectedFormat=b.dataset.format;commit({...state,preferences:{...state.preferences,format:selectedFormat}});render();}
  else if(a==='practice-lesson'){selectedScope='lesson';scopeLesson=id;page='review';rememberPage('#review');modal.close();render();}
  else if(a==='learn-lesson')openStudy(id);
  else if(a==='restart-lesson')openStudy(id,undefined,true);
  else if(a==='resume-study'){page='study';rememberPage('#study');render();}
  else if(a==='resume-quiz'){page='review';rememberPage('#quiz');render();}
  else if(a==='lesson-quiz'){selectedScope='lesson';scopeLesson=id;modal.close();startQuiz();}
  else if(a==='study-next' || a==='study-prev')advanceStudy(a==='study-next'?1:-1);
  else if(a==='study-exit'){stopAudio();page='home';rememberPage('#home');render();}
  else if(a==='study-restart'){const s=state.study;openStudy(s.lessonId,s.pool.map(getWord),true);}
  else if(a==='study-quiz'){const id=state.study?.lessonId;if(id){selectedScope='lesson';scopeLesson=id;page='review';startQuiz();if(!state.session)render();}}
  else if(a==='study-complete'){if(!state.completed.includes(id))markLessons([id]);}
  else if(a==='review-cards')openStudy(null,poolForScope());
  else if(a==='dictionary-cards')openStudy(null,dictionaryWords());
  else if(a==='weak-list'){dictionaryTab='personal';statusFilter='weak';dictionaryLevel=0;lessonFilter='';dictionaryTopic='';search='';wordLimit=80;page='dictionary';render();}
  else if(a==='quick-review'){selectedScope=b.dataset.scope;startQuiz();}
  else if(a==='edit-review'){selectedScope='due';reviewSettingsOpen=true;page='review';rememberPage('#review');render();}
  else if(a==='due-cards')openStudy(null,todayPlan().pool);
  else if(a==='mistake-cards')openStudy(null,state.result.results.filter(r=>!r.correct).map(r=>getWord(r.wordId)));
  else if(a==='clear-filter'){if(b.dataset.key==='level')dictionaryLevel=0;if(b.dataset.key==='lesson')lessonFilter='';if(b.dataset.key==='status')statusFilter='';if(b.dataset.key==='topic')dictionaryTopic='';wordLimit=80;render();}
  else if(a==='save-note'){const note=$('#mnemonic').value.trim();if(commit({...state,notes:{...state.notes,[id]:note}}))toast('Ассоциация сохранена.');}
  else if(a==='start')startQuiz();
  else if(a==='answer')answer(id);
  else if(a==='next')nextQuestion();
  else if(a==='exit-quiz')openModal('<h2 id="modal-title">Закончить тренировку?</h2><p>Уже записанные ответы сохранятся.</p><button class="secondary" data-action="pause-quiz">На главную, продолжить позже</button><div class="settings-actions"><button class="primary" data-action="finish-quiz">Закончить</button><button class="secondary" data-action="close-modal">Продолжить</button></div>');
  else if(a==='pause-quiz'){stopAudio();modal.close();page='home';rememberPage('#home');render();}
  else if(a==='finish-quiz'){if(commit(state.session?.dailyDay?closeChallenge(state,state.session.dailyDay):{...state,session:null})){stopAudio();modal.close();page='home';rememberPage('#home');render();}}
  else if(a==='export'){const next={...state,lastExport:Date.now()};if(commit(next)){downloadFile(JSON.stringify(state,null,2),`hanzi-progress-${new Date().toISOString().slice(0,10)}.json`);settings();}}
  else if(a==='import')$('#import-file').click();
  else if(a==='confirm-import'){if(backup){const old=storageBroken;storageBroken=false;if(commit(backup)){backup=null;modal.close();applyPreferences();page='home';rememberPage('#home');render();toast('Прогресс восстановлен.');}else storageBroken=old;}}
  else if(a==='download-audio')downloadAudio();
  else if(a==='lesson-audio'){audioScope=`lesson:${id}`;downloadAudio();}
  else if(a==='report-word')reportWord(id);
  else if(a==='save-report')saveReport(id);
  else if(a==='export-reports')downloadFile(JSON.stringify({edition:catalog.edition,reports:state.reports.map(r=>({...r,word:getWord(r.wordId),lessons:catalog.lessons.filter(l=>l.words.includes(r.wordId)).map(l=>l.id)}))},null,2),'hanzi-content-reports.json');
  else if(a==='recover'){downloadFile(localStorage.getItem(keys.progress) || '{}','hanzi-recovery.json');storageBroken=false;if(commit(emptyState(),true)){sync?.toggle(false);modal.close();render();}}
}
document.addEventListener('click',event=>{const b=event.target.closest('[data-action]');if(!b || b.disabled)return;event.preventDefault();
  if(['audio','question-audio','sentence-audio'].includes(b.dataset.action)){void handleAction(event,b);return;}
  const expectedQuiz=state.session?`${state.session.id}:${state.session.index}`:null,expectedStudy=state.study?`${state.study.id}:${state.study.index}`:null;
  const expectedSentence=state.sentenceSession?`${state.sentenceSession.id}:${state.sentenceSession.index}`:null;
  const action=b.dataset.action,expectedMark=b.getAttribute('aria-pressed')==='true';
  void withProgressLock(()=>{
    if((['answer','next'].includes(action) && expectedQuiz!==`${state.session?.id}:${state.session?.index}`) || (['study-next','study-prev'].includes(action) && expectedStudy!==`${state.study?.id}:${state.study?.index}`)){render();toast('Это действие уже выполнено в другой вкладке.');return;}
    if(['dialogue-token','dialogue-slot','sentence-token','sentence-check','sentence-explain','sentence-next'].includes(action) && expectedSentence!==`${state.sentenceSession?.id}:${state.sentenceSession?.index}`){render();toast('Задание уже изменилось в другой вкладке.');return;}
    if(action==='toggle' && state.completed.includes(b.dataset.id)!==expectedMark){render();return;}
    return handleAction(event,b);
  });
});
$('#import-file').addEventListener('change',async event=>{
  const file=event.target.files[0];event.target.value='';if(!file)return;
  try{if(file.size>10*1024*1024)throw new Error('Файл слишком большой. Максимум — 10 МБ.');backup=restoreState(JSON.parse(await file.text()),catalog,sentencePack);openModal(`<h2 id="modal-title">Восстановить прогресс?</h2><p>В файле: ${backup.completed.length} отмеченных уроков и ${backup.history.length} ответов. Они заменят текущий прогресс на этом устройстве.${sync?.enabled()?' Изменения также будут синхронизированы с Telegram.':''}</p><div class="settings-actions"><button class="primary" data-action="confirm-import">Восстановить</button><button class="secondary" data-action="close-modal">Отмена</button></div>`);}catch(e){backup=null;toast(e instanceof SyntaxError?'Это не файл прогресса JSON.':e.message);}
});
modal.addEventListener('click',event=>{if(event.target===modal){const r=modal.getBoundingClientRect();if(event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom)modal.close();}});
// Connectivity changes must not rebuild a card during its gesture/transition.
for(const event of ['online','offline'])window.addEventListener(event,()=>{if($('#download-status'))checkAudioCache();});
window.addEventListener('storage',event=>{if(event.key===keys?.progress && state){try{stopAudio();state=readState(catalog,sentencePack,keys);lastStoredRaw=localStorage.getItem(keys.progress);render();toast('Прогресс обновлён из другой вкладки.');}catch{storageBroken=true;render();}}});
try {
  if (isMini) mini=await connectTelegram(window.Telegram?.WebApp,telegramBack);
  keys=profileKeys(mini?.suffix);
  loadSoundPreference(keys.sound);
  if(locked){
    const version=document.documentElement.dataset.packVersion;
    const {unlock}=await import('./unlock.js?v='+encodeURIComponent(version));
    protectedCourse=await unlock(keys.progress);
  }
  const [words,exercises]=protectedCourse?[protectedCourse.catalog,protectedCourse.pack]:await Promise.all(['./catalog.json','./sentences.json'].map(async url=>{
    const response=await fetch(url);
    if(!response.ok)throw new Error('catalog');
    return response.json();
  }));
  catalog=words;
  wordIndex=new Map(catalog.words.map(w=>[w.id,w]));
  sentencePack=validatePack(exercises,catalog);
  try{state=readState(catalog,sentencePack,keys);}catch{state=emptyState();storageBroken=true;}
  lastStoredRaw=localStorage.getItem(keys.progress);
  applyPreferences();
  const route=isMini ? history.state?.page : location.hash.slice(1);
  const target=mini && new URLSearchParams(window.Telegram.WebApp.initData).get('start_param');
  const linkedLesson=target && catalog.lessons.find(l=>l.id===target);
  if (route==='lessons' && linkedLesson && history.state?.launchHandled) {
    level=linkedLesson.level;
    bookPart='';
  }
  page=['home','lessons','dictionary','review'].includes(route)?route:route==='result' && state.result?'result':route==='sentences' && state.sentenceSession?'sentences':state.session?'review':state.study?'study':'home';
  render();
  if (mini) {
    const initial=setupSync();
    // Start parameters can only navigate to an existing lesson. They never
    // authorize a session, write an answer or start a new exercise.
    if (linkedLesson && !route && !storageBroken) {
      const firstPage=page;
      await initial;
      if (!modal.open && (page===firstPage || page==='home') && !history.state?.launchHandled) {
        level=linkedLesson.level; bookPart=''; page='lessons';
        history.replaceState({page,launchHandled:true},'');
        render();showLesson(linkedLesson.id);
      }
    }
  }
  if(!personalServer && !locked && 'serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>toast('Офлайн-режим недоступен. Приложение продолжает работать с интернетом.'));
} catch (error) {
  if(isMini && !mini) {
    $('#app').innerHTML='<main class="empty"><h1>Не удалось открыть профиль</h1><p></p><button class="primary">Повторить</button></main>';
    $('#app button').onclick=()=>location.reload();
    if(locked && !window.Telegram?.WebApp?.initData){
      $('#app h1').textContent='Китайский по шагам';
      $('#app button').outerHTML='<a class="primary" href="https://t.me/HanziStepsBot?startapp">Открыть в Telegram</a>';
    }
    $('#app p').textContent=error.constructor===Error?error.message:'Откройте приложение через бота в Telegram.';
  } else {
    $('#app').innerHTML='<main class="empty"><h1>Не удалось открыть словарь</h1><p>Проверьте соединение и обновите страницу.</p><button class="primary">Повторить</button></main>';
    $('#app button').onclick=()=>location.reload();
  }
}

let homeDay=dayAt(Date.now(),state?.calendar?.zone);
setInterval(()=>{if(!state)return;const next=dayAt(Date.now(),state.calendar.zone);if(next!==homeDay){homeDay=next;if(page==='home' && !modal.open)render();}},30000);
