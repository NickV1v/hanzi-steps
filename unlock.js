// Only the encrypted phone build imports this module. The key stays in this
// WebView session. It never travels in URLs, analytics or Telegram storage.
import {derivePhoneKey} from './access-key.js';
const utf8=new TextEncoder();
const version=document.documentElement.dataset.packVersion;
async function openPack(name,key){
  const response=await fetch('./packs/'+name+'.bin?v='+version);
  if(!response.ok)throw new Error('Не удалось загрузить материалы. Проверьте подключение.');
  const bytes=new Uint8Array(await response.arrayBuffer());
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:utf8.encode(name)},key,bytes.slice(12));
  return new Uint8Array(data);
}
async function loadCourse(raw){
  const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);
  const data=await openPack('course',key);
  const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
  const {catalog,pack,sources}=await new Response(stream).json();
  const cache=new Map();
  async function audioFile(address){
    const [group,offset,length]=address.split('/');
    if(!/^\d{3}$/.test(group))throw new Error('Запись недоступна');
    if(!cache.has(group)){
      if(cache.size>=6)cache.delete(cache.keys().next().value);
      const pending=openPack(group,key);
      cache.set(group,pending);
      pending.catch(()=>{if(cache.get(group)===pending)cache.delete(group);});
    }
    const audio=await cache.get(group);
    const clip=audio.subarray(Number(offset),Number(offset)+Number(length));
    if(clip.length!==Number(length))throw new Error('Неполная запись');
    return new Blob([clip],{type:'audio/mpeg'});
  }
  const sourcesUrl=URL.createObjectURL(new Blob([JSON.stringify(sources,null,2)],{type:'application/json'}));
  return {catalog,pack,audioFile,sourcesUrl};
}
export async function unlock(profile){
  const id='hanzi-phone-session'+profile;
  try {
    const saved=sessionStorage.getItem(id);
    if(saved?.startsWith(version+':')){
      const bytes=Uint8Array.from(atob(saved.slice(version.length+1)),c=>c.charCodeAt(0));
      return await loadCourse(bytes);
    }
    if(saved)sessionStorage.removeItem(id);
  } catch { /* Retry manually after network failure or a new release. */ }
  const root=document.querySelector('#app');
  root.innerHTML=`<main class="empty" style="max-width:440px;margin:6vh auto;text-align:left">
    <img alt="" src="./icons/icon.svg" width="56" height="56">
    <h1 style="margin-top:24px">Китайский по шагам</h1>
    <p>Введите личный код доступа. Учитываются регистр и пробелы между словами.</p>
    <form><label for="course-code">Код доступа</label>
    <input type="password" id="course-code" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" required style="width:100%;margin:8px 0 16px;font-size:16px">
    <button class="primary" type="submit" style="width:100%">Открыть уроки</button>
    <p role="status" style="margin-top:12px"></p></form></main>`;
  const form=root.querySelector('form'),input=form.querySelector('input'),status=form.querySelector('[role=status]'),button=form.querySelector('button');
  return new Promise(resolve=>form.addEventListener('submit',async e=>{
    e.preventDefault();if(button.disabled)return;
    const value=input.value.trim();
    button.disabled=true;status.textContent='Открываем уроки…';
    try{
      const bytes=await derivePhoneKey(value,version);
      const data=await loadCourse(bytes);
      try{sessionStorage.setItem(id,version+':'+btoa(String.fromCharCode(...bytes)));}catch{}
      input.value='';
      resolve(data);
    }catch(error){
      status.textContent=error.name==='OperationError'?'Код не подошёл. Проверьте его и повторите.':
        typeof DecompressionStream==='undefined'?'Обновите iOS или Telegram для открытия уроков.':
        error.constructor===Error?error.message:'Не удалось загрузить уроки. Проверьте интернет.';
      button.disabled=false;input.focus();
    }
  }));
}
