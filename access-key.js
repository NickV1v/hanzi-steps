// The salt is public and unique to each release. Use the same Web Crypto
// implementation for the Node build and the browser, including UTF-8 input.
export async function derivePhoneKey(code, salt) {
  if (!/^[a-f0-9]{32}$/.test(salt)) throw new Error('Обновите приложение и попробуйте снова.');
  const normalized=code.trim().normalize('NFC');
  if (!normalized) throw new Error('Введите код доступа.');
  const utf8=new TextEncoder();
  const material=await crypto.subtle.importKey('raw',utf8.encode(normalized),'PBKDF2',false,['deriveBits']);
  const bits=await crypto.subtle.deriveBits({
    name:'PBKDF2',hash:'SHA-256',salt:utf8.encode(salt),iterations:600000
  },material,256);
  return new Uint8Array(bits);
}
