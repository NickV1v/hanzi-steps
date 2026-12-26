import {uuid} from './telegram.js';

// Telegram has 1024 keys per bot/user, at most 4096 characters each.
// Publish immutable copies under separate IDs. A manifest is a commit marker,
// written only after every chunk can be read back. Two writers can both win:
// retain both manifests and let the learner decide instead of picking a clock.
const HEAD = 'hanzi_v1_copy_';
const PART = 'hanzi_v1_part_';
const LIMIT = 10 * 1024 * 1024;
const MAX_PARTS = 500;
const invalid = () => new Error('Не удалось проверить облачную копию. Данные на устройстве сохранены.');
const full = () => new Error('Недостаточно места в Telegram. Скачайте прогресс в файл.');
const encode = text => new TextEncoder().encode(text);
const base64 = bytes => {
  let binary = '';
  for (let i=0; i<bytes.length; i+=8192) binary += String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(binary);
};
export async function digest(text) {
  return base64(new Uint8Array(await crypto.subtle.digest('SHA-256',encode(text))));
}
async function convert(bytes,stream) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const parts = [];
  let size = 0;
  while (true) {
    const {value,done} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size>LIMIT) { await reader.cancel(); throw full(); }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

export function progressText(state) {
  // Editorial feedback and download information are device-local.
  const {reports,lastExport,...progress} = state;
  return JSON.stringify(progress);
}

function partKeys({id,count}) {
  return Array.from({length:count}, (_,i)=>PART+id+'_'+i);
}

async function batch(call,method,keys) {
  const result = {};
  for (let i=0; i<keys.length; i+=32) {
    const values = await call(method,keys.slice(i,i+32));
    if (method==='getItems') Object.assign(result,values);
  }
  return result;
}

export async function heads(client) {
  await client.checkProfile();
  const keys = await client.call('getKeys');
  const names = keys.filter(k=>k.startsWith(HEAD)).sort();
  const values = await batch(client.call,'getItems',names);
  const copies = names.map(name=>{
    const item = JSON.parse(values[name]);
    if (!item || !uuid.test(item.id) || name!==HEAD+item.id ||
        !Number.isSafeInteger(item.time) || item.time<=0 || !Number.isInteger(item.count) ||
        item.count<0 || item.count>MAX_PARTS || !['gzip','plain'].includes(item.format) ||
        typeof item.hash!=='string' || (item.count===0 && typeof item.data!=='string')) throw invalid();
    return item;
  });
  return {copies,used:keys.length,revision:names.join(',')};
}

async function parts(client,copy) {
  if (!copy.count) return copy.data;
  const keys = partKeys(copy);
  const values = await batch(client.call,'getItems',keys);
  if (keys.some(key=>!values[key])) throw invalid();
  return keys.map(key=>values[key]).join('');
}

export async function download(client,copy) {
  const bytes = Uint8Array.from(atob(await parts(client,copy)), c=>c.charCodeAt(0));
  const content = copy.format==='gzip' ? await convert(bytes,new DecompressionStream('gzip')) : bytes;
  const text = new TextDecoder('utf-8',{fatal:true}).decode(content);
  if (await digest(text)!==copy.hash) throw invalid();
  return JSON.parse(text);
}

export async function checkRevision(client,expected) {
  const latest = await heads(client);
  if (latest.revision!==expected.revision) throw new Error('Облачная копия изменилась. Проверьте ещё раз.');
  return latest;
}

async function discard(client,copy) {
  // Never delete chunks if the manifest might still be visible.
  await client.call('removeItem',HEAD+copy.id);
  if (copy.count) await batch(client.call,'removeItems',partKeys(copy));
}

export async function upload(client,text,expected,canPublish=()=>true) {
  const original = encode(text);
  if (original.length>LIMIT) throw full();
  const gzip = original.length>2400 && typeof CompressionStream==='function' && typeof DecompressionStream==='function';
  const data = base64(gzip ? await convert(original,new CompressionStream('gzip')) : original);
  const chunks = data.length>3700 ? data.match(/.{1,4096}/g) : [];
  const copy = {id:crypto.randomUUID(),time:Date.now(),hash:await digest(text),
    format:gzip?'gzip':'plain',count:chunks.length,...(chunks.length?{}:{data})};
  if (copy.count>MAX_PARTS || expected.used+copy.count+1>1024) throw full();
  const keys = partKeys(copy);
  let publishing = false;
  try {
    for (const [i,key] of keys.entries()) {
      if (!canPublish()) throw new Error('Сохранение приостановлено.');
      await client.call('setItem',key,chunks[i]);
    }
    if (copy.count && await parts(client,copy)!==data) throw invalid();
    await checkRevision(client,expected);
    if (!canPublish()) throw new Error('Сохранение приостановлено.');
    const manifest = JSON.stringify(copy);
    publishing = true;
    // A timeout does not mean the write failed. Verify it without resending.
    try { await client.call('setItem',HEAD+copy.id,manifest); } catch {}
    if (await client.call('getItem',HEAD+copy.id)!==manifest) throw invalid();
    await client.checkProfile();
    for (const old of expected.copies) await discard(client,old);
    return copy;
  } catch (error) {
    if (!publishing && keys.length) {
      try { await batch(client.call,'removeItems',keys); } catch {}
    }
    throw error;
  }
}
