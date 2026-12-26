// Short, locally synthesized cues. Pronunciation always takes priority.
let soundKey;
let enabled = true;
export function loadSoundPreference(key) {
  soundKey = key;
  try { enabled = localStorage.getItem(key) !== 'false'; } catch {}
}
let context, speaking = false, generation = 0;
const voices = new Set();
export const soundEnabled = () => enabled;
export function stopEffects() {
  generation++;
  for (const {oscillator, gain} of voices) {
    try { oscillator.stop(); } catch {}
    oscillator.disconnect(); gain.disconnect();
  }
  voices.clear();
}
export function setSoundEnabled(value) {
  enabled = Boolean(value);
  if (!enabled) stopEffects();
  try { localStorage.setItem(soundKey, String(enabled)); } catch {}
}
export function setPronunciationActive(value) {
  speaking = value;
  if (value) stopEffects();
}
const scores = {
  correct: [[659, 0, .12], [880, .10, .20]],
  incorrect: [[294, 0, .12], [247, .12, .17]],
  complete: [[523, 0, .15], [659, .13, .15], [784, .26, .15], [1047, .39, .30]],
  reveal: [[740, 0, .09]],
};
export async function playCue(name) {
  if (!enabled || speaking || document.hidden || !scores[name]) return;
  stopEffects();
  const token = generation;
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    context ||= new AudioContext();
    if (context.state === 'suspended') await context.resume();
    if (token !== generation || !enabled || speaking || document.hidden || context.state !== 'running') return;
    const start = context.currentTime + .01;
    for (const [frequency, offset, duration] of scores[name]) {
      const oscillator = context.createOscillator(), gain = context.createGain();
      const voice = {oscillator, gain}, at = start + offset;
      oscillator.type = 'sine'; oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(.055, at + .012);
      gain.gain.exponentialRampToValueAtTime(.0001, at + duration);
      oscillator.connect(gain); gain.connect(context.destination); voices.add(voice);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); voices.delete(voice); };
      oscillator.start(at); oscillator.stop(at + duration + .02);
    }
  } catch { /* Sound is optional, including browsers blocking Web Audio. */ }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) stopEffects(); });
window.addEventListener('storage', event => { if (event.key === KEY) setSoundEnabled(event.newValue !== 'false'); });
