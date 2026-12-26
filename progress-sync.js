import {checkRevision, digest, download, heads, progressText, upload} from './cloud.js';

// Device-local opt-in. The base ID and local hash distinguish changes on either
// device without comparing device clocks or merging independent answer logs.
export function createSync({client, keys, validate, apply, changed, storage=localStorage}) {
  const key = keys.progress+':sync';
  const read = () => storage.getItem(keys.progress);
  const enabled = () => storage.getItem(key)!==null;
  let mode = enabled()?'pending':'off', message='', conflict=null, busy=false;
  let timer, pending=false;
  function show(next,text='') {
    mode=next;
    message=text;
    changed();
  }
  function toggle(on) {
    if (busy) return;
    clearTimeout(timer);
    conflict=null;
    if (on) {
      storage.setItem(key,'{}');
      void run();
    } else {
      storage.removeItem(key);
      show('off');
    }
  }
  function schedule(delay=1500) {
    if (!enabled()) return;
    if (busy) { pending=true; return; }
    clearTimeout(timer);
    if (mode!=='conflict') show('pending');
    timer=setTimeout(()=>void run(),delay);
  }
  function remember(copy,hash) {
    if (!enabled()) return;
    storage.setItem(key,JSON.stringify({id:copy.id,hash}));
    show('ok');
  }
  async function synchronize(choice,selection) {
    if (!enabled()) return;
    const base=JSON.parse(storage.getItem(key));
    const local=read();
    const text=local && progressText(JSON.parse(local));
    const hash=text && await digest(text);
    const remote=await heads(client);
    const only=remote.copies.length===1 ? remote.copies[0] : null;
    const current=()=>enabled() && local===read();
    if (!current()) {pending=true;return;}
    if (choice && (!conflict || selection!==conflict || conflict.local!==local || conflict.remote.revision!==remote.revision)) {
      throw new Error('Данные изменились. Проверьте копии заново.');
    }
    const clean=base.hash===hash || local===null;
    const same=local && only && (only.hash===hash || (only.id===base.id && clean));
    if (!choice && same) {
      // Verify content even when the revision matches. A missing chunk is
      // not a successful sync and must never be treated as an empty profile.
      validate(await download(client,only));
      if (current()) remember(only,hash);
      return;
    }
    if (!choice && !local && !remote.copies.length) {show('empty');return;}
    const push=choice==='local' || (!choice && local && (
      (!remote.copies.length && !base.id) || (only && only.id===base.id && !clean)
    ));
    const pull=choice && choice!=='local' ? remote.copies.find(c=>c.id===choice)
      : !choice && only && clean ? only : null;

    if (!push && !pull) {
      const versions=[];
      for (const copy of remote.copies) {
        const saved=validate(await download(client,copy));
        versions.push({id:copy.id,time:copy.time,summary:summary(saved)});
      }
      conflict={local,remote,versions};
      show('conflict');
      return;
    }
    if (push) {
      if (!text) throw new Error('Нет локальной копии.');
      validate(JSON.parse(text));
      const saved=await upload(client,text,remote,current);
      remember(saved,hash);
      const after=await heads(client);
      if (after.copies.length!==1 || after.copies[0].id!==saved.id) pending=true;
    } else {
      const restored=validate(await download(client,pull));
      await checkRevision(client,remote);
      if (!current()) { pending=true; return; }
      // apply verifies the same raw value again inside the app's Web Lock.
      const saved=await apply(restored,local,current);
      if (!saved) throw new Error('Не удалось заменить прогресс на устройстве. Проверьте настройки.');
      const savedText=progressText(JSON.parse(saved));
      const savedHash=await digest(savedText);
      const winner=remote.copies.length>1 ? await upload(client,savedText,remote,()=>enabled() && saved===read()) : pull;
      remember(winner,savedHash);
    }
    conflict=null;
  }
  async function run(choice=null,selection=conflict) {
    if (!enabled() || busy) return;
    clearTimeout(timer);
    busy=true;
    show('busy');
    try {
      const sync=()=>synchronize(choice,selection);
      if (globalThis.navigator?.locks) await navigator.locks.request(key,sync);
      else await sync();
    } catch (e) {
      const text=e.constructor===Error ? e.message : 'Проверьте соединение и доступное место.';
      show('error',text);
    } finally {
      busy=false;
      if (!enabled()) show('off');
      else changed();
      if (pending) {pending=false;schedule();}
    }
  }
  return {toggle,run,schedule,enabled,key,get mode(){return mode;},get message(){return message;},
    get busy(){return busy;},get comparison(){return conflict;},get versions(){return conflict?.versions || [];}};
}

export function syncControls(sync,esc) {
  const on=sync.enabled();
  const status={
    off:'Прогресс остаётся на этом устройстве.',
    empty:'Синхронизация включена. Первое изменение сохранится в Telegram.',
    ok:'Прогресс синхронизирован.',
    pending:'Изменения на устройстве ожидают синхронизации.',
    busy:'Сверяем прогресс с Telegram…',
    conflict:'Копии различаются. Выберите, какую сохранить.',
    error:'Синхронизация приостановлена. '+sync.message
  };
  return `<label class="sound-setting"><span>Синхронизация с Telegram</span>
      <input id="cloud-enabled" type="checkbox" role="switch" ${on?'checked':''} ${sync.busy?'disabled':''}>
      <span class="switch-track" aria-hidden="true"></span></label>
    <p class="cloud-status" data-mode="${sync.mode}" role="status">${esc(status[sync.mode])}</p>
    ${sync.mode==='conflict'?'<button class="primary" data-action="cloud-compare">Сравнить копии</button>':''}
    ${on?'<button class="text-button" data-action="cloud-check" '+(sync.busy?'disabled':'')+'>Синхронизировать сейчас</button>':''}
    <details class="disclosure"><summary>Какие данные сохраняются</summary>
      <p class="small">Telegram хранит случайный код профиля для этого бота. Если включить синхронизацию, в облако Telegram также попадут уроки, ответы, личные ассоциации, занятия и настройки обучения. Замечания к словам останутся на устройстве.</p>
      <p class="small">Включите синхронизацию на каждом устройстве. Отключение остановит обмен на этом устройстве и сохранит облачную копию. Скачивайте резервные копии отдельно.</p>
    </details>`;
}

function summary(state) {
  return {lessons:state.completed,answers:state.history.length,exercises:state.sentenceHistory.length};
}

export function compareCopies(sync,state,hasLocal,catalog) {
  const describe=ids=>catalog.lessons.filter(l=>ids.includes(l.id)).slice(-4).map(l=>'HSK '+l.level+' · урок '+l.number).join(', ');
  const row=(id,label,{lessons,answers,exercises})=>`<section class="cloud-copy"><h3>${label}</h3>
    <p>Уроков — ${lessons.length}. Ответов — ${answers}. Упражнений — ${exercises}.</p>
    ${lessons.length?`<p class="small muted">${describe(lessons)}${lessons.length>4?' и ещё '+(lessons.length-4):''}</p>`:''}
    <button class="secondary" data-action="cloud-select" data-id="${id}">Выбрать эту копию</button></section>`;
  return `<h2 id="modal-title">Сравните прогресс</h2>
    <p>Занятия на разных устройствах разошлись. Перед заменой можно скачать местную копию в настройках.</p>
    ${hasLocal?row('local','Это устройство',summary(state)):''}
    ${sync.versions.map(v=>row(v.id,'Telegram · '+new Date(v.time).toLocaleString('ru-RU'),v.summary)).join('')}
    <button class="text-button" data-action="settings">Вернуться в настройки</button>`;
}
