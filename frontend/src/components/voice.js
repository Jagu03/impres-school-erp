/*
 * Voice for the assistant, with the browser's own speech features (no extra software, nothing to pay):
 *   listen(): speech to text with SpeechRecognition (Chrome and Edge; not Firefox). The browser may send the audio to its
 *             own speech service to turn it into text. Needs https or localhost and the user's OK for the microphone.
 *   speak():  text to speech with speechSynthesis (all modern browsers), in English (en-IN) or Tamil (ta-IN).
 */
const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

export const canListen = () => !!Recognition && (window.isSecureContext ?? true);
export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

const ERRORS = {
  'not-allowed': 'The microphone is blocked. Allow it for this site (the lock or mic icon in the address bar) and try again.',
  'service-not-allowed': 'Voice input is not allowed in this browser. Use Chrome or Edge, or type the question.',
  'no-speech': 'I did not hear anything. Click the mic and speak after the beep.',
  'audio-capture': 'No microphone was found. Check that one is connected.',
  network: 'Voice input needs the internet (the browser turns speech into text online). Check the connection or type the question.',
  'language-not-supported': 'This browser cannot hear that language. Switch the language or type the question.',
};

/**
 * Listens once. onText(text) gets the words while speaking; onEnd(finalText, errorMessage) when it stops.
 * Returns { stop } to stop early.
 */
export function listen(lang, { onText, onEnd }) {
  if (!Recognition) { onEnd('', 'Voice input works in Chrome and Edge. Please type the question.'); return null; }
  const r = new Recognition();
  r.lang = lang; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
  let text = ''; let error = null; let ended = false;
  r.onresult = (e) => {
    text = Array.from(e.results).map((x) => x[0].transcript).join(' ').trim();
    onText?.(text);
  };
  r.onerror = (e) => { if (e.error !== 'aborted') error = ERRORS[e.error] ?? 'Voice input stopped. Please try again or type the question.'; };
  r.onend = () => { if (ended) return; ended = true; onEnd(text, text ? null : error); };
  try { r.start(); } catch { ended = true; onEnd('', 'Voice input could not start. Please try again.'); return null; }
  return { stop: () => { try { r.stop(); } catch { /* already stopped */ } } };
}

/** Plain words to read: no Markdown marks, table rows read as "a, b, c", Rs read as rupees. */
export function speakable(md) {
  return String(md ?? '')
    .split('\n')
    .filter((l) => !/^\s*\|[\s:|-]+\|\s*$/.test(l))
    .map((l) => (/^\s*\|.*\|\s*$/.test(l) ? l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()).filter(Boolean).join(', ') : l)
      .replace(/^\s*([-*•]|\d+[.)])\s+/, '').replace(/^#+\s*/, '').trim())
    .filter(Boolean)
    .map((l) => (/[.!?:]$/.test(l) ? l : `${l}.`))
    .join(' ')
    .replace(/\*\*|__|`/g, '')
    .replace(/₹\s?|\bRs\.?\s?/g, 'rupees ')
    .replace(/(\d),(?=\d)/g, '$1')
    .replace(/\s*\.\s*\./g, '.')
    .replace(/\s+/g, ' ')
    .trim();
}

let current = null;
/** Reads the text aloud in the language (a voice of that language when the device has one). onDone when finished. */
export function speak(md, lang, onDone) {
  if (!canSpeak()) { onDone?.(); return; }
  stopSpeaking();
  const text = speakable(md).slice(0, 1200);
  if (!text) { onDone?.(); return; }
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang; u.rate = 1;
  const voices = window.speechSynthesis.getVoices();
  const base = lang.split('-')[0];
  u.voice = voices.find((v) => v.lang === lang) ?? voices.find((v) => v.lang?.startsWith(base)) ?? null;
  u.onend = () => { if (current === u) current = null; onDone?.(); };
  u.onerror = u.onend;
  current = u;
  window.speechSynthesis.speak(u);
}

export function stopSpeaking() {
  if (!canSpeak()) return;
  current = null;
  window.speechSynthesis.cancel();
}
