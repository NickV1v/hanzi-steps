// Only telegram.html loads the official SDK. No bot token or user data in URLs we construct.
const PROFILE = 'hanzi_profile_v1';
export const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

export function telegramCall(storage, method, ...args) {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error('Telegram не ответил. Проверьте соединение.'));
    const timer = setTimeout(fail, 10000);
    try {
      storage[method](...args, (error, value) => {
        clearTimeout(timer);
        if (error || value === false) fail();
        else resolve(value);
      });
    } catch { clearTimeout(timer); fail(); }
  });
}

export async function connectTelegram(app, onBack) {
  if (!app?.initData || !app.CloudStorage || !app.isVersionAtLeast?.('6.9')) {
    throw new Error('Откройте мини-приложение через бота в обновлённом Telegram.');
  }
  app.ready();
  app.expand();
  app.BackButton.onClick(onBack);
  if (app.isVersionAtLeast('7.7')) app.disableVerticalSwipes();
  app.setHeaderColor?.('#fbfcff');
  app.setBackgroundColor?.('#fbfcff');
  const insets = () => {
    for (const edge of ['top','right','bottom','left']) {
      const px = (app.safeAreaInset?.[edge] || 0) + (app.contentSafeAreaInset?.[edge] || 0);
      document.documentElement.style.setProperty('--mini-'+edge, Math.max(0,px)+'px');
    }
  };
  insets();
  app.onEvent('safeAreaChanged', insets);
  app.onEvent('contentSafeAreaChanged', insets);

  // The client scopes CloudStorage to this bot and account. A random namespace,
  // never a user ID supplied by the URL, selects the local copy. Fail closed.
  const call = (method, ...args) => telegramCall(app.CloudStorage, method, ...args);
  const readProfile = () => call('getItem', PROFILE);
  let profile = await readProfile();
  if (profile === '' || profile == null) {
    // The SDK may return undefined when the response omits a missing key.
    // Never mint a new namespace if Telegram still lists an existing profile.
    if ((await call('getKeys')).includes(PROFILE)) throw new Error('Профиль недоступен. Повторите позже.');
    await call('setItem', PROFILE, crypto.randomUUID());
    profile = await readProfile();
  }
  if (!uuid.test(profile)) throw new Error('Не удалось определить профиль. Откройте приложение заново.');
  return {
    suffix: ':tg:'+profile,
    back: visible => visible ? app.BackButton.show() : app.BackButton.hide(),
    call,
    async checkProfile() {
      if (await readProfile() !== profile) throw new Error('Профиль изменился. Откройте приложение заново.');
    }
  };
}
